/*
The desktop shell: wiki windows, menus, dialogs, and the messages between them and the brain.
*/
"use strict";
const {app, BrowserWindow, Menu, clipboard, dialog, ipcMain, nativeTheme, session, shell: os} = require("electron"),
	fs = require("fs"), path = require("path"), {pathToFileURL, fileURLToPath} = require("url"),
	{Registry} = require("./brain/registry"), saving = require("./brain/save"), files = require("./brain/files"),
	{FolderServer, running, stopAll} = require("./brain/folder-server");

const SCHEME = "http-wiki", TW_BOOT = require.resolve("tiddlywiki/boot/boot.js"), EMPTY = path.join(__dirname, "..", "resources", "empty.html"),
	OPEN_ELSEWHERE = /^(?:https?|mailto|tel):/i,
	// Harmless permissions are granted. Anything that reaches the user's surroundings is asked for.
	GRANTED = new Set(["fullscreen", "pointerLock", "clipboard-sanitized-write", "clipboard-read", "keyboardLock"]);

let registry, showLanding, trace, landing = null;
const windows = new Map(); // wiki id -> {win, wiki, server, kind}
const byContents = new Map(); // webContents id -> the same record

// ---- Wiki windows ----

function openWiki(id) {
	const wiki = registry.get(id), already = windows.get(id);
	if(!wiki) { return null; }
	if(already) {
		if(already.win.isMinimized()) { already.win.restore(); }
		already.win.focus();
		return already;
	}
	const found = files.inspect(wiki.path);
	if(!found) {
		registry.update(id, {missing: true});
		dialog.showErrorBox("This wiki could not be opened", wiki.path + "\n\nIt has been moved, renamed or deleted, or its drive is not connected.");
		return null;
	}
	const ses = session.fromPartition("persist:wiki-" + id), kind = found.kind, record = {wiki, kind, atHome: found.atHome, server: null, saves: 0};
	const win = record.win = new BrowserWindow(Object.assign({width: 1100, height: 800}, wiki.bounds, {
		title: wiki.title, show: true, autoHideMenuBar: true, backgroundColor: nativeTheme.shouldUseDarkColors ? "#16181d" : "#ffffff",
		icon: path.join(__dirname, "landing", "icon.png"),
		webPreferences: Object.assign({session: ses, additionalArguments: ["--td-kind=" + kind]}, SANDBOX)
	}));
	trace("wiki window");
	const contents = win.webContents, contentsId = contents.id;
	windows.set(id, record);
	byContents.set(contentsId, record);
	serve(ses, record);
	guard(contents, record);
	contents.on("page-title-updated", (event, title) => registry.update(id, {title}));
	contents.on("page-favicon-updated", (event, icons) => {
		const icon = icons.find(i => i.startsWith("data:image/") && i.length < 100000);
		if(icon) { registry.update(id, {icon}); }
	});
	win.on("close", () => registry.update(id, {bounds: win.getNormalBounds()}));
	win.on("closed", () => {
		windows.delete(id);
		byContents.delete(contentsId);
		if(record.server) { record.server.stop(); }
		publish();
	});
	registry.update(id, {kind, missing: false, opened: Date.now()});
	win.loadURL(record.url).catch(e => { if(e.code !== "ERR_ABORTED") { console.error(wiki.path, e.message); } });
	publish();
	return record;
}

const SANDBOX = {sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true, preload: path.join(__dirname, "shim", "preload.js")};

// Give a wiki its address, and answer for it
function serve(ses, record) {
	const {wiki, kind, atHome} = record, root = kind === "folder" ? wiki.path : path.dirname(wiki.path);
	for(const scheme of [SCHEME, "file"]) { if(ses.protocol.isProtocolHandled(scheme)) { ses.protocol.unhandle(scheme); } }
	ses.setPermissionRequestHandler((contents, permission, answer) => {
		if(GRANTED.has(permission)) { return answer(true); }
		dialog.showMessageBox({type: "question", message: "Allow “" + wiki.title + "” to use: " + permission + "?", buttons: ["Don't allow", "Allow"], defaultId: 0, cancelId: 0})
			.then(r => answer(r.response === 1));
	});	// TW5 before 5.1.23 decodes its address twice, so a % in the path makes its saver throw. Such a wiki
	// sees an address without it. Only the address differs: saves go to the window's own file regardless.
	const seen = kind === "tw5" ? wiki.path.replace(/%/g, "_") : wiki.path, seenRoot = path.dirname(seen);
	// No wiki reads files outside its own folder. Some live on file://, so that has to be enforced here.
	ses.protocol.handle("file", request => {
		let file = null;
		try { file = fileURLToPath(request.url); } catch(e) { /* not a local file */ }
		if(file) { file = file === seen ? wiki.path : path.join(root, path.relative(seenRoot, file)); }
		return file && atHome && files.contains(root, file) ? files.serveFile(file, request) : new Response("Outside this wiki's folder", {status: 403});
	});
	if(atHome) {
		record.url = pathToFileURL(seen).href;
		return;
	}
	const origin = SCHEME + "://" + wiki.id;
	if(kind === "folder") {
		record.url = origin + "/";
		record.server = new FolderServer(wiki.path, TW_BOOT);
		record.server.start().catch(() => { /* reported by the page request below */ });
	} else {
		record.url = origin + "/" + encodeURIComponent(path.basename(wiki.path));
	}
	ses.protocol.handle(SCHEME, async request => {
		if(record.server) {
			try {
				return await record.server.handle(request);
			} catch(e) {
				return new Response("<!doctype html><meta charset=utf-8><title>Could not start</title><style>:root{color-scheme:light dark}body{font:15px system-ui;margin:3em}</style><h1>This folder wiki could not start</h1><pre>" +
					String(e.message).replace(/[&<]/g, c => c === "&" ? "&amp;" : "&lt;") + "</pre>", {status: 500, headers: {"content-type": "text/html; charset=utf-8"}});
			}
		}
		const file = request.method === "GET" || request.method === "HEAD" ? files.inside(root, new URL(request.url).pathname) : null;
		return file ? files.serveFile(file, request) : new Response("Not available", {status: 404});
	});

}

// Links, pop-up windows, closing, and the context menu
function guard(contents, record) {
	const own = url => record.url.split("#")[0] === url.split("#")[0] || (record.kind === "folder" && url.startsWith(record.url));
	contents.setWindowOpenHandler(({url}) => {
		// TiddlyWiki's "open in new window" writes into an empty window
		if(!url || url === "about:blank") {
			return {action: "allow", overrideBrowserWindowOptions: {autoHideMenuBar: true, icon: path.join(__dirname, "landing", "icon.png"), webPreferences: Object.assign({}, SANDBOX, {preload: undefined})}};
		}
		if(url.startsWith("blob:")) { return {action: "allow", overrideBrowserWindowOptions: {autoHideMenuBar: true, webPreferences: Object.assign({}, SANDBOX, {preload: undefined})}}; }
		openLink(url, record);
		return {action: "deny"};
	});
	contents.on("did-create-window", child => guard(child.webContents, record));
	contents.on("will-navigate", event => {
		if(!own(event.url)) { event.preventDefault(); openLink(event.url, record); }
	});
	contents.on("will-prevent-unload", event => {
		const choice = dialog.showMessageBoxSync(BrowserWindow.fromWebContents(contents), {type: "warning", message: "“" + record.wiki.title + "” has unsaved changes.",
			detail: "If you close it now, they are lost.", buttons: ["Keep it open", "Close without saving"], defaultId: 0, cancelId: 0});
		if(choice === 1) { event.preventDefault(); }
	});
	contents.on("context-menu", (event, p) => contextMenu(contents, p));
}

function openLink(url, record) {
	if(OPEN_ELSEWHERE.test(url)) { return os.openExternal(url); }
	const {wiki, kind} = record, root = kind === "folder" ? wiki.path : path.dirname(wiki.path);
	let file = null;
	try {
		if(url.startsWith(SCHEME + "://" + wiki.id + "/")) { file = files.inside(root, new URL(url).pathname); }
		if(url.startsWith("file:")) { file = fileURLToPath(url); }
	} catch(e) { /* not an address we understand */ }
	if(file && fs.existsSync(file)) {
		if(files.inspect(file)) { return openPaths([file]); }
		// Show rather than run: a wiki must not be able to start programs
		return os.showItemInFolder(file);
	}
	dialog.showMessageBox({type: "question", message: "Open this link with another program?", detail: url.slice(0, 500), buttons: ["Cancel", "Open"], defaultId: 0, cancelId: 0})
		.then(r => { if(r.response === 1 && !file && !/^(?:javascript|data|file|http-wiki):/i.test(url)) { os.openExternal(url); } });
}

function contextMenu(contents, p) {
	const items = [], add = (label, click) => items.push({label, click});
	for(const word of p.dictionarySuggestions) { add(word, () => contents.replaceMisspelling(word)); }
	if(p.misspelledWord) { add("Add to dictionary", () => contents.session.addWordToSpellCheckerDictionary(p.misspelledWord)); items.push({type: "separator"}); }
	if(p.linkURL && OPEN_ELSEWHERE.test(p.linkURL)) { add("Open link in browser", () => os.openExternal(p.linkURL)); add("Copy link", () => clipboard.writeText(p.linkURL)); }
	if(p.mediaType === "image") { add("Copy image", () => contents.copyImageAt(p.x, p.y)); add("Save image as…", () => contents.downloadURL(p.srcURL)); }
	if(p.isEditable) { items.push({role: "undo"}, {role: "redo"}, {type: "separator"}, {role: "cut"}); }
	if(p.isEditable || p.selectionText) { items.push({role: "copy"}); }
	if(p.isEditable) { items.push({role: "paste"}, {role: "pasteAndMatchStyle"}); }
	items.push({role: "selectAll"});
	Menu.buildFromTemplate(items).popup({window: BrowserWindow.fromWebContents(contents)});
}

// ---- Adding and creating wikis ----

function openPaths(targets) {
	for(let target of targets) {
		if(path.basename(target) === "tiddlywiki.info") { target = path.dirname(target); }
		const found = files.inspect(target);
		if(found) {
			openWiki(registry.add(target, found.kind).id);
		} else {
			dialog.showErrorBox("This is not a wiki TiddlyDesktop can open", target + "\n\nChoose a TiddlyWiki .html file, or a folder that contains a tiddlywiki.info file.");
		}
	}
}

const actions = {
	open: id => openWiki(id),
	remove: id => { registry.remove(id); },
	reveal: id => { const w = registry.get(id); if(w) { os.showItemInFolder(w.path); } },
	backups: id => { const w = registry.get(id); if(w) { const f = saving.backupFolder(w.path); os.openPath(fs.existsSync(f) ? f : path.dirname(w.path)); } },
	"toggle-backups": id => { const w = registry.get(id); if(w) { registry.update(id, {backups: w.backups === false}); } },
	drop: targets => openPaths(targets),
	"open-file": async() => {
		const r = await dialog.showOpenDialog(landing, {properties: ["openFile", "multiSelections"], filters: [{name: "TiddlyWiki", extensions: ["html", "htm", "hta"]}]});
		openPaths(r.filePaths);
	},
	"open-folder": async() => {
		const r = await dialog.showOpenDialog(landing, {properties: ["openDirectory"]});
		openPaths(r.filePaths);
	},
	"new-file": async() => {
		const r = await dialog.showSaveDialog(landing, {title: "New wiki", defaultPath: path.join(app.getPath("documents"), "My Wiki.html"), filters: [{name: "TiddlyWiki", extensions: ["html"]}]});
		if(r.filePath) { createWiki(/\.html?$/i.test(r.filePath) ? r.filePath : r.filePath + ".html", "tw5"); }
	},
	"new-folder": async() => {
		const r = await dialog.showSaveDialog(landing, {title: "New folder wiki", defaultPath: path.join(app.getPath("documents"), "My Wiki"), buttonLabel: "Create folder"});
		if(r.filePath) { createWiki(r.filePath, "folder"); }
	}
};

// Never writes over something that is already there, even if the system's dialog offered to
function createWiki(target, kind) {
	try {
		if(kind === "folder") {
			fs.mkdirSync(target);
			fs.writeFileSync(path.join(target, "tiddlywiki.info"), JSON.stringify({description: path.basename(target),
				plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}, null, "\t"));
		} else {
			fs.copyFileSync(EMPTY, target, fs.constants.COPYFILE_EXCL);
		}
	} catch(e) {
		return dialog.showErrorBox("The wiki could not be created", e.code === "EEXIST" ? target + " already exists. Choose another name, or open it instead." : e.message);
	}
	openPaths([target]);
}

// ---- The landing page ----

const isLanding = event => landing && event.sender === landing.webContents;

function publish() {
	if(landing) { landing.webContents.send("wikis", registry.wikis, [...windows.keys()]); }
}

function adoptLanding(win) {
	if(landing === win) { return; }
	landing = win;
	win.on("closed", () => { landing = null; });
	// This window has Node, so it never shows anything but our own page
	win.webContents.on("will-navigate", event => event.preventDefault());
	win.webContents.setWindowOpenHandler(({url}) => { if(OPEN_ELSEWHERE.test(url)) { os.openExternal(url); } return {action: "deny"}; });
	win.webContents.on("context-menu", (event, p) => contextMenu(win.webContents, p));
}

// ---- Start ----

function listen() {
	ipcMain.on("landing", (event, action, value) => { if(isLanding(event) && Object.hasOwn(actions, action)) { actions[action](value); } });
	ipcMain.on("landing-live", event => { if(isLanding(event)) { publish(); checkMissing(); } });
	ipcMain.on("trace", (event, name, at) => trace(name, at));

	// Synchronous on purpose: when TiddlyWiki is told "saved", the bytes are on the disk
	const mine = event => event.senderFrame === event.sender.mainFrame ? byContents.get(event.sender.id) : null;
	ipcMain.on("wiki-save", (event, claimed, text) => {
		const r = mine(event),
			result = r && r.kind !== "folder" ? saving.save({own: r.wiki.path, claimed, text, kind: r.kind, backups: r.wiki.backups !== false}) : "This window has no wiki file";
		if(result === true) { r.saves++; }
		event.returnValue = result;
	});
	ipcMain.on("wiki-load", (event, file) => {
		const r = mine(event);
		try { event.returnValue = r && path.resolve(file) === path.resolve(r.wiki.path) ? fs.readFileSync(r.wiki.path, "utf8") : null; } catch(e) { event.returnValue = null; }
	});
	ipcMain.on("wiki-path", event => { const r = byContents.get(event.sender.id); event.returnValue = r ? r.wiki.path : null; });
	ipcMain.on("wiki-prompt", (event, message, value) => {
		const box = new BrowserWindow({parent: BrowserWindow.fromWebContents(event.sender), modal: true, width: 420, height: 170, useContentSize: true, resizable: false, minimizable: false, title: "",
			webPreferences: {sandbox: true, preload: path.join(__dirname, "shim", "prompt-preload.js")}});
		let answer = null;
		box.setMenu(null);
		box.webContents.ipc.once("prompt-answer", (e, v) => { answer = v; box.close(); });
		box.once("closed", () => { event.returnValue = answer; });
		box.loadFile(path.join(__dirname, "shim", "prompt.html"), {hash: encodeURIComponent(JSON.stringify([message, value]))});
	});
}

function checkMissing() {
	for(const w of registry.wikis) { fs.access(w.path, error => registry.update(w.id, {missing: !!error})); }
}

function menu() {
	const mac = process.platform === "darwin";
	Menu.setApplicationMenu(Menu.buildFromTemplate([
		...(mac ? [{role: "appMenu"}] : []),
		{label: "File", submenu: [
			{label: "Wiki List", click: () => showLanding()},
			{type: "separator"},
			{label: "New Wiki…", click: () => actions["new-file"]()},
			{label: "New Folder Wiki…", click: () => actions["new-folder"]()},
			{label: "Open File…", accelerator: "CmdOrCtrl+O", click: () => actions["open-file"]()},
			{label: "Open Folder…", click: () => actions["open-folder"]()},
			{type: "separator"}, {role: "close"}, ...(mac ? [] : [{role: "quit"}])
		]},
		{role: "editMenu"},
		{label: "View", submenu: [
			{role: "reload", accelerator: "F5"}, {type: "separator"}, {role: "resetZoom"}, {role: "zoomIn"}, {role: "zoomOut"},
			{type: "separator"}, {role: "togglefullscreen"}, {role: "toggleDevTools", accelerator: "F12"}
		]},
		{role: "windowMenu"}
	]));
}

function start(options) {
	({showLanding, trace} = options);
	registry = new Registry(path.join(app.getPath("userData"), "wikis.json"));
	registry.on("change", publish);
	listen();
	menu();
	app.on("window-all-closed", () => { if(process.platform !== "darwin") { app.quit(); } });
	app.on("activate", () => { if(!BrowserWindow.getAllWindows().length) { showLanding(); } });
	let drained = false;
	app.on("will-quit", event => {
		registry.flush();
		// Folder wikis may still be writing their last tiddlers
		if(running.size && !drained) {
			event.preventDefault();
			stopAll().then(() => { drained = true; app.quit(); });
		}
	});
	return {openPaths, adoptLanding};
}

module.exports = {start, openPaths, createWiki, actions, windows, get registry() { return registry; }, get landing() { return landing; }};
