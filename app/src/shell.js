/*
The desktop shell: wiki windows, the windows of the backstage wiki, menus, dialogs, and the messages between them.
*/
"use strict";
const {app, BrowserWindow, Menu, Tray, clipboard, dialog, globalShortcut, ipcMain, nativeImage, nativeTheme, net, session, shell: os} = require("electron"),
	crypto = require("crypto"), fs = require("fs"), path = require("path"), {pathToFileURL, fileURLToPath} = require("url"),
	{format, written} = require("./brain/address"), saving = require("./brain/save"), files = require("./brain/files"), wikis = require("./brain/wikis"),
	{FolderServer, stopAll} = require("./brain/folder-server"), finishSyncing = require("./shim/finish-syncing"), askPage = require("./ask-page"),
	{ask, settled, historyOf} = require("./brain/helper"), {wikiAt} = require("./brain/answers"), {split} = require("./brain/links"), createView = require("./view");

const SCHEME = "http-wiki", TW_BOOT = require.resolve("tiddlywiki/boot/boot.js"), EMPTY = path.join(__dirname, "..", "resources", "empty.html"),
	ICON = path.join(__dirname, "icon.png"), BACKSTAGE_PAGE = pathToFileURL(path.join(__dirname, "backstage", "backstage.html")).href, BACKSTAGE = "backstage", LIST = "backstage://WikiListWindow",
	OPEN_ELSEWHERE = /^(?:https?|mailto|tel):/i,
	// Harmless permissions are granted. Anything that reaches the user's surroundings is asked for.
	GRANTED = new Set(["fullscreen", "pointerLock", "clipboard-sanitized-write", "clipboard-read", "keyboardLock"]);

let state, trace, createList, own, care, answers, view;
const windows = new Map(); // path of a wiki -> its record
const byContents = new Map(); // webContents id -> the same record

// ---- Wiki windows ----

const idOf = target => crypto.createHash("sha256").update(target).digest("hex").slice(0, 16);
const rootOf = record => record.kind === "folder" ? record.path : path.dirname(record.path);

// `listed` is the address the wiki has in the list, if it is there already
function openWiki(target, listed) {
	target = path.resolve(target);
	if(path.basename(target) === "tiddlywiki.info") { target = path.dirname(target); }
	const already = windows.get(target);
	if(already) {
		if(already.win.isMinimized()) { already.win.restore(); }
		if(!already.win.isVisible()) { already.win.show(); }
		already.win.focus();
		return already;
	}
	const found = files.inspect(target);
	if(!found) {
		dialog.showErrorBox("This wiki could not be opened", target + "\n\n" + (fs.existsSync(target) ? "Choose a TiddlyWiki .html file, or a folder that contains a tiddlywiki.info file." :
			"It has been moved, renamed or deleted, or its drive is not connected."));
		return null;
	}
	const {kind} = found, id = idOf(target), url = listed || format(kind, target), ses = session.fromPartition("persist:wiki-" + id),
		record = {path: target, url, kind, id, twice: found.twice, encrypted: found.encrypted, title: path.basename(target), server: null, saves: 0, remove: false, kept() {}, asking: new Map()};
	const win = record.win = new BrowserWindow(Object.assign({width: 1100, height: 800}, state.data.bounds[url], {
		title: record.title, show: true, autoHideMenuBar: true, backgroundColor: nativeTheme.shouldUseDarkColors ? "#16181d" : "#ffffff",
		icon: ICON, webPreferences: Object.assign({session: ses, zoomFactor: view.factor(url), additionalArguments: ["--td-kind=" + kind]}, SANDBOX)
	}));
	trace("wiki window");
	const contents = win.webContents, contentsId = contents.id;
	windows.set(target, record);
	byContents.set(contentsId, record);
	serve(ses, record);
	guard(contents, record);
	contents.on("did-finish-load", () => { record.closing = record.flushed = false; });
	contents.on("page-title-updated", (event, title) => {
		if(record.asleep) { return event.preventDefault(); }
		record.title = title;
		tell("wiki-title", {url, kind, title});
	});
	contents.on("page-favicon-updated", (event, icons) => {
		const icon = icons.map(iconFields).find(Boolean);
		if(icon) { tell("wiki-favicon", Object.assign({url}, icon)); }
	});
	win.on("close", () => {
		record.closing = true;
		state.setBounds(url, win.getNormalBounds());
	});
	win.on("closed", () => {
		windows.delete(target);
		byContents.delete(contentsId);
		if(record.server) { record.server.stop(); }
		if(record.remove) { forget(url); }
	});
	care.attach(record);
	tell("wiki-opened", {url, kind});
	win.loadURL(record.address).catch(e => { if(e.code !== "ERR_ABORTED") { console.error(target, e.message); } });
	return record;
}

// A wiki has been taken off the list. Its versions stay, in case that was a mistake: the wiki is still there, too.
function forget(url) {
	const wiki = wikiAt(url);
	if(wiki) { care.forget({id: idOf(wiki.path)}); }
	tell("wiki-removed", url);
}

// What is on the disk has to be what is in the window before something is made from it
async function saved(record) {
	if(!record || record.asleep) { return; }
	await care.live(record);
	if(record.server) { await askPage(record.win.webContents, "(" + finishSyncing + ")()"); }
	if(record.kind !== "folder" && await care.inPage(record, "dirty")) { throw new Error("“" + record.title + "” has changes that are not saved. Save it first."); }
}

// The window of a wiki in the list, opened if need be, once the wiki can be worked with
async function opened(url) {
	const wiki = wikiAt(url), record = wiki && openWiki(wiki.path, url);
	if(!record) { throw new Error("The wiki could not be opened."); }
	await care.live(record);
	return record;
}

// A data: icon as TiddlyWiki stores pictures: SVG as text, everything else as base64
function iconFields(icon) {
	const match = icon.length < 500000 && /^data:(image\/[\w.+-]+)(?:;[^,;]*)*?(;base64)?,(.*)$/s.exec(icon);
	if(!match) { return null; }
	const bytes = match[2] ? Buffer.from(match[3], "base64") : Buffer.from(decodeURIComponent(match[3]));
	return {type: match[1], text: match[1] === "image/svg+xml" ? bytes.toString("utf8") : bytes.toString("base64")};
}

const SANDBOX = {sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true, plugins: true, preload: path.join(__dirname, "shim", "preload.js")};

/*
Video sites want to know who embeds them, and YouTube plays nothing for a page that does not say (its error 153).
A page at file:// or on our own scheme says nothing, so name the app, in the form YouTube asks of apps:
https://developers.google.com/youtube/terms/required-minimum-functionality
Only for what a page embeds, and never with anything about the wiki.
*/
const IDENTITY = "https://com.tiddlywiki.tiddlydesktop";
function introduce(ses) {
	ses.webRequest.onBeforeSendHeaders({urls: ["http://*/*", "https://*/*"], types: ["subFrame"]}, ({requestHeaders, resourceType}, answer) => {
		if(resourceType === "subFrame" && !requestHeaders.Referer) { requestHeaders.Referer = IDENTITY; }
		answer({requestHeaders});
	});
}

// Give a wiki its address, and answer for it
function serve(ses, record) {
	const {kind} = record, root = rootOf(record);
	introduce(ses);
	for(const scheme of [SCHEME, "file"]) { if(ses.protocol.isProtocolHandled(scheme)) { ses.protocol.unhandle(scheme); } }
	ses.setPermissionRequestHandler((contents, permission, answer) => {
		if(GRANTED.has(permission)) { return answer(true); }
		dialog.showMessageBox({type: "question", message: "Allow “" + record.title + "” to use: " + permission + "?", buttons: ["Don't allow", "Allow"], defaultId: 0, cancelId: 0})
			.then(r => answer(r.response === 1));
	});
	/*
	A single-file wiki lives at its real file:// address, as it always has: Classic only saves there, and
	TiddlyWiki 5 only offers external attachments there. What it may read is decided here.
	TW5 before 5.1.23 decodes its address twice, so a % in the path makes its saver throw. Such a wiki sees
	an address without it. Only the address differs: saves go to the window's own file regardless.
	*/
	const seen = record.twice ? record.path.replace(/%/g, "_") : record.path, seenRoot = path.dirname(seen);
	ses.protocol.handle("file", async request => {
		let file = null;
		try { file = fileURLToPath(request.url); } catch(e) { /* not a local file */ }
		if(kind === "folder" || !file) { return new Response("Not available", {status: 403}); }
		file = file === seen ? record.path : path.join(root, path.relative(seenRoot, file));
		return files.contains(root, file) || await mayShow(record, file) ? files.serveFile(file, request) : new Response("Outside this wiki's folder", {status: 403});
	});
	if(kind !== "folder") {
		record.address = files.fileUrl(seen);
		return;
	}
	record.address = SCHEME + "://" + record.id + "/";
	record.server = new FolderServer(record.path, {bootPath: TW_BOOT, data: app.getPath("userData"), network: networkOf(record),
		onNetworkError: message => dialog.showErrorBox("“" + record.title + "” is not reachable for other computers", message)});
	record.server.start().catch(() => { /* reported by the page request below */ });
	ses.protocol.handle(SCHEME, async request => {
		try {
			return await record.server.handle(request);
		} catch(e) {
			return new Response("<!doctype html><meta charset=utf-8><title>Could not start</title><style>:root{color-scheme:light dark}body{font:15px system-ui;margin:3em}</style><h1>This folder wiki could not start</h1><pre>" +
				String(e.message).replace(/[&<]/g, c => c === "&" ? "&amp;" : "&lt;") + "</pre>", {status: 500, headers: {"content-type": "text/html; charset=utf-8"}});
		}
	});
}

function networkOf(record) {
	try {
		return wikis.networkOf(record.path, state.data.settings.network[record.url]);
	} catch(e) {
		dialog.showErrorBox("“" + record.title + "” is not reachable for other computers", e.message);
		return null;
	}
}

// For pictures and the like from elsewhere, the user is asked once per folder
async function mayShow(record, file) {
	const answer = wikis.mayShow(state, record.path, file), folder = path.dirname(file) + path.sep;
	if(answer !== "ask" || record.refused) { return answer === "yes"; }
	if(!record.asking.has(folder)) {
		record.asking.set(folder, dialog.showMessageBox(record.win, {type: "question", message: "Let “" + record.title + "” show files from this folder?", detail: folder,
			buttons: ["Don't allow", "Allow"], defaultId: 0, cancelId: 0}).then(r => {
			if(r.response === 1) { state.grant(record.path, folder); } else { record.refused = true; }
		}));
	}
	await record.asking.get(folder);
	return wikis.mayShow(state, record.path, file) === "yes";
}

// Links, pop-up windows, closing, and the context menu
function guard(contents, record) {
	const own = url => record.address.split("#")[0] === url.split("#")[0] || (record.kind === "folder" && url.startsWith(record.address));
	contents.setWindowOpenHandler(({url}) => {
		// TiddlyWiki's "open in new window" writes into an empty window
		if(!url || url === "about:blank") {
			return {action: "allow", overrideBrowserWindowOptions: {autoHideMenuBar: true, icon: ICON, webPreferences: Object.assign({}, SANDBOX, {preload: undefined})}};
		}
		if(url.startsWith("blob:")) { return {action: "allow", overrideBrowserWindowOptions: {autoHideMenuBar: true, webPreferences: Object.assign({}, SANDBOX, {preload: undefined})}}; }
		openLink(url, record);
		return {action: "deny"};
	});
	view.attach(contents, record.url);
	contents.on("did-create-window", child => guard(child.webContents, record));
	contents.on("will-navigate", event => {
		if(!own(event.url)) { event.preventDefault(); openLink(event.url, record); }
	});
	contents.on("will-prevent-unload", event => {
		// The user has already said that this page may go
		if(record.discard) {
			record.discard = false;
			record.lost = true;
			return event.preventDefault();
		}
		// A folder wiki saves by itself a moment after each change. Let it do so instead of asking about it.
		if(record.kind === "folder" && !record.flushed && contents === record.win.webContents) {
			const again = record.closing ? () => record.win.close() : () => contents.reload();
			record.flushed = true;
			askPage(contents, "(" + finishSyncing + ")()").catch(() => { /* then we ask */ }).then(() => { if(!record.win.isDestroyed()) { again(); } });
			return;
		}
		record.closing = record.flushed = false;
		const choice = dialog.showMessageBoxSync(BrowserWindow.fromWebContents(contents), {type: "warning", message: "“" + record.title + "” has unsaved changes.",
			detail: "If you close it now, they are lost.", buttons: ["Keep it open", "Close without saving"], defaultId: 0, cancelId: 0});
		if(choice === 1) {
			record.lost = contents === record.win.webContents;
			return event.preventDefault();
		}
		record.remove = false;
		record.kept();
	});
	contents.on("context-menu", (event, p) => contextMenu(contents, p, record));
}

function openLink(url, record) {
	if(OPEN_ELSEWHERE.test(url)) { return os.openExternal(url); }
	// To a tiddler in another wiki. The backstage wiki knows which wikis there are, see links.js.
	if(/^tiddlydesktop:/i.test(url)) {
		startBackstage();
		return tell("link", {link: url, from: record.url});
	}
	const root = rootOf(record);
	let file = null;
	try {
		if(url.startsWith(SCHEME + "://" + record.id + "/")) { file = files.inside(root, new URL(url).pathname); }
		if(url.startsWith("file:")) { file = fileURLToPath(url); }
	} catch(e) { /* not an address we understand */ }
	if(file && fs.existsSync(file)) {
		if(files.inspect(file)) { return openAt(file, split(url).title); }
		// Show rather than run: a wiki must not be able to start programs
		return os.showItemInFolder(file);
	}
	dialog.showMessageBox({type: "question", message: "Open this link with another program?", detail: url.slice(0, 500), buttons: ["Cancel", "Open"], defaultId: 0, cancelId: 0})
		.then(r => { if(r.response === 1 && !file && !/^(?:javascript|data|file|http-wiki):/i.test(url)) { os.openExternal(url); } });
}

/*
A link that somebody is writing, see view.js: where it goes, what it may lead to, and the link itself. The backstage wiki knows which
wikis there are, and what they are called.
*/
const looking = new Map(); // number of a question -> who waits for the answer
let looked = 0;
const linking = {
	writing: contents => care.inPage({win: {webContents: contents}}, "writing").catch(() => ({field: false, how: "tw5", selected: "", start: 0, end: 0})),
	search: (query, from, writing) => new Promise(done => {
		const n = ++looked;
		looking.set(n, done);
		startBackstage();
		tell("link-search", {n, query, from, writing});
	}),
	async type(contents, link, writing) {
		const page = {win: {webContents: contents}};
		contents.focus();
		try {
			for(const end = Date.now() + 1000; !await care.inPage(page, "focused") && Date.now() < end;) { await new Promise(done => setTimeout(done, 20)); }
			return await care.inPage(page, "type", link, writing);
		} catch(e) { return false; }
	}
};

// Open a wiki, and a tiddler in it
async function openAt(file, title) {
	const record = openWiki(file);
	if(!record || !title) { return; }
	try {
		await care.live(record);
		await care.inPage(record, "open", title);
	} catch(e) { /* closed again, or it has not started and says so itself */ }
}

// Which tiddler is this about: the one the link leads to, or else the one the mouse is on?
async function pointed(contents, p, record) {
	const page = p.linkURL && p.linkURL.split("#")[0] === contents.getURL().split("#")[0], factor = contents.getZoomFactor();
	if(page && p.linkURL.includes("#")) { return split(p.linkURL).title; }
	return p.linkURL ? null : care.inPage({win: {webContents: contents}}, "pointed", p.x / factor, p.y / factor).catch(() => null);
}

async function contextMenu(contents, p, record) {
	const items = [], title = record ? await pointed(contents, p, record) : null, add = (label, click) => items.push({label, click});
	for(const word of p.dictionarySuggestions) { add(word, () => contents.replaceMisspelling(word)); }
	if(p.misspelledWord) { add("Add to dictionary", () => contents.session.addWordToSpellCheckerDictionary(p.misspelledWord)); items.push({type: "separator"}); }
	if(p.linkURL && OPEN_ELSEWHERE.test(p.linkURL)) { add("Open link in browser", () => os.openExternal(p.linkURL)); add("Copy link", () => clipboard.writeText(p.linkURL)); }
	if(p.mediaType === "image") { add("Copy image", () => contents.copyImageAt(p.x, p.y)); add("Save image as…", () => contents.downloadURL(p.srcURL)); }
	if(p.isEditable) { items.push({role: "undo"}, {role: "redo"}, {type: "separator"}, {role: "cut"}); }
	if(p.isEditable || p.selectionText) { items.push({role: "copy"}); }
	if(p.isEditable) { items.push({role: "paste"}, {role: "pasteAndMatchStyle"}); }
	items.push({role: "selectAll"});
	if(p.isEditable) { items.push({type: "separator"}); add("Link to a tiddler in another wiki…", () => view.link(BrowserWindow.fromWebContents(contents))); }
	if(title) {
		const name = title.length > 40 ? title.slice(0, 40) + "…" : title;
		items.push({type: "separator"});
		add("Copy link to “" + name + "”", () => clipboard.writeText(written(record.path, title, record.kind === "classic")));
		add("Links to it from other wikis", () => { startBackstage(); tell("links", {url: record.url, title}); });
	}
	if(contents.isDestroyed()) { return; }
	Menu.buildFromTemplate(items).popup({window: BrowserWindow.fromWebContents(contents)});
}

// ---- Adding, creating and cloning wikis ----

const openPaths = targets => targets.forEach(target => openWiki(target));

function createWiki(target, kind) {
	try { target = wikis.create(target, kind, EMPTY); } catch(e) { return dialog.showErrorBox("The wiki could not be created", e.message); }
	openWiki(target);
}

async function clone(source, dest) {
	try {
		const made = await wikis.copy(source, dest, {empty: EMPTY, version: require("tiddlywiki/package.json").version, backupPath: state.data.settings.backupPath,
			isOpen: p => windows.has(p), fetch: url => net.fetch(url)});
		if(made.note) { dialog.showMessageBox({type: "info", message: made.note}); }
		openWiki(made.path);
	} catch(e) {
		dialog.showErrorBox("The wiki could not be created", e.message);
	}
}

async function choose(options, saveAs) {
	const parent = BrowserWindow.getFocusedWindow() || (family.get(LIST) || {}).win, args = parent && parent.isVisible() ? [parent, options] : [options];
	const r = await (saveAs ? dialog.showSaveDialog(...args) : dialog.showOpenDialog(...args));
	return (saveAs ? [r.filePath] : r.filePaths || []).filter(Boolean);
}
const documents = name => path.join(app.getPath("documents"), name), HTML = [{name: "TiddlyWiki", extensions: ["html", "htm", "hta"]}];

// ---- The backstage wiki and its windows ----

/*
"backstage" boots the wiki; "backstage://<tiddler>" show parts of it. They share one process and are only
ever hidden, never closed: they open again at once, and on Electron 32 Node's file access dies in all of
them together with whichever was first.
*/
const family = new Map(); // name -> {win, shown}
const queue = []; // messages for a backstage that has not booted yet
let ready = false, finished = false, restarting = false, drained = () => {};

const isOwn = contents => [...family.values()].some(r => r.win.webContents === contents);

function tell(event, value) {
	if(ready) { family.get(BACKSTAGE).win.webContents.send("desktop", event, value); } else { queue.push([event, value]); }
}

function adopt(win, name) {
	const contents = win.webContents;
	view.attach(contents, BACKSTAGE);
	family.set(name, {win, shown: win.isVisible()});
	win.on("close", event => {
		if(finished) { return; }
		event.preventDefault();
		hide(name);
	});
	// These windows have Node, so they never show anything but our own pages
	win.on("closed", () => { if(family.has(name) && family.get(name).win === win) { family.delete(name); } });
	contents.on("will-navigate", event => { if(event.url !== BACKSTAGE_PAGE || contents.getURL() === BACKSTAGE_PAGE) { event.preventDefault(); } });
	contents.setWindowOpenHandler(({url, frameName}) => {
		const blank = !url || url === "about:blank", look = {show: false, autoHideMenuBar: true, icon: ICON, backgroundColor: state.data.background, webPreferences: own()};
		if(frameName === BACKSTAGE || (frameName.startsWith("backstage://") && blank)) {
			return {action: "allow", outlivesOpener: true, overrideBrowserWindowOptions: Object.assign(frameName === NOTE ? {width: 560, height: 380, alwaysOnTop: true, minimizable: false, maximizable: false} : {width: 980, height: 700}, state.data.bounds[frameName], look)};
		}
		if(blank) { return {action: "allow", overrideBrowserWindowOptions: Object.assign(look, {show: true})}; }
		if(OPEN_ELSEWHERE.test(url)) { os.openExternal(url); }
		return {action: "deny"};
	});
	contents.on("did-create-window", (child, {frameName}) => { if(frameName === BACKSTAGE || frameName.startsWith("backstage://")) { adopt(child, frameName); } });
	contents.on("context-menu", (event, p) => contextMenu(contents, p));
	contents.on("render-process-gone", () => { if(family.has(name) && family.get(name).win === win && !finished) { restart(true); } });
}

function show(name) {
	const r = family.get(name);
	if(!r) { return; }
	r.shown = true;
	if(r.win.isMinimized()) { r.win.restore(); }
	r.win.show();
	r.win.focus();
}

function hide(name) {
	const r = family.get(name);
	state.setBounds(name, r.win.getNormalBounds());
	r.shown = false;
	r.win.hide();
	setImmediate(maybeQuit);
}

// Boots the backstage wiki without a wiki list, when the program was started with a wiki
function startBackstage() {
	if(family.has(LIST) || family.has(BACKSTAGE)) { return; }
	const win = new BrowserWindow({show: false, width: 980, height: 700, icon: ICON, autoHideMenuBar: true, webPreferences: own()});
	adopt(win, BACKSTAGE);
	win.loadFile(path.join(__dirname, "backstage", "backstage.html"));
}

function showWikiList() {
	if(family.has(LIST)) { return show(LIST); }
	startBackstage();
	tell("open", LIST);
}

// A fresh backstage, after a reload or a crash. The new wiki list is up before the old one goes.
async function restart(crashed) {
	if(restarting) { return; }
	restarting = true;
	if(!crashed) { await drain(); }
	const old = [...family];
	family.clear();
	ready = false;
	for(const [name, r] of old.filter(([, r]) => r.shown)) {
		state.setBounds(name, r.win.getNormalBounds());
		if(name === LIST) { adopt(createList(), LIST); } else { queue.push(["open", name]); }
	}
	startBackstage();
	for(const [, r] of old) { r.win.destroy(); }
	restarting = false;
}

// Resolves when every change to the backstage wiki is on the disk
function drain() {
	if(!ready && !queue.length) { return Promise.resolve(); }
	startBackstage();
	return Promise.race([new Promise(done => { drained = done; tell("drain"); }), new Promise(done => setTimeout(done, 6000))]);
}

const actions = {
	ready() {
		ready = true;
		trace("backstage");
		for(const [event, value] of queue.splice(0)) { tell(event, value); }
	},
	drained: () => drained(),
	restart: () => restart(),
	open: (pathname, listed) => { openWiki(pathname, listed); },
	drop: openPaths,
	show,
	remove(url) {
		const r = [...windows.values()].find(w => w.url === url);
		if(!r) { return forget(url); }
		r.remove = true;
		r.win.close();
	},
	reveal: pathname => os.showItemInFolder(path.resolve(pathname)),
	backups(pathname) {
		const folder = saving.backupFolder(pathname, state.data.settings.backupPath);
		fs.mkdirSync(folder, {recursive: true});
		os.openPath(folder);
	},
	"open-item": item => { os.openPath(item); },
	external: url => { if(OPEN_ELSEWHERE.test(url)) { os.openExternal(url); } },
	"internal-page": url => { dialog.showMessageBox({type: "info", message: "This version has no page for " + url,
		detail: "Chromium's switches still work: add them to the command line when you start TiddlyDesktop, for example --force-device-scale-factor=1.5"}); },
	clone,
	create: (kind, target) => createWiki(target, kind),
	settings(settings) {
		state.set("settings", settings);
		hotkeys();
	},
	// A link to a wiki that is not in the list. The user may know where it is.
	async "no-wiki"({name, title}) {
		const r = await dialog.showMessageBox({type: "info", message: "“" + name + "” is not in the list of wikis.", detail: "Once it has been opened, links to it work.", buttons: ["Find it…", "Cancel"], defaultId: 0, cancelId: 1});
		if(r.response !== 0) { return; }
		const [file] = await choose(/\.(?:html?|hta)$/i.test(name) ? {properties: ["openFile"], filters: HTML} : {properties: ["openDirectory"]});
		if(file) { openAt(file, title); }
	},
	"link-found"({n, hits}) {
		const done = looking.get(n);
		looking.delete(n);
		if(done) { done(hits); }
	},
	// These two are for the phone
	"quicksilver-ready"() {}, searching() {},
	hide: name => { if(family.has(name)) { hide(name); } },
	background: colour => state.set("background", colour)
};

/*
What the backstage wiki asks and waits for. What needs no window is in brain/answers.js, and Android has it, too.
*/
const windowAnswers = {
	// Show a tiddler that was found by a search
	"open-at": async(url, title) => { await care.inPage(await opened(url), "open", title); return null; },
	// Put notes or restored tiddlers into a wiki. Returns the titles they have there.
	put: async(url, tiddlers, replace) => {
		const titles = await care.inPage(await opened(url), "put", tiddlers, !!replace);
		if(!titles) { throw new Error("This is not a TiddlyWiki that can take tiddlers."); }
		return titles;
	},
	decide: async(url, choices) => care.decide(await opened(url), choices),
	// Put the TiddlyWiki that comes with the app into a wiki. Returns {from, to, plugins, own}.
	update: async url => {
		const wiki = wikiAt(url), open = windows.get(path.resolve(wiki.path)), found = files.inspect(wiki.path);
		if(!found || found.kind !== "tw5") { throw new Error("Only a file with TiddlyWiki 5 can be updated."); }
		await saved(open);
		const made = await care.keeper.update(open || {id: idOf(path.resolve(wiki.path)), path: path.resolve(wiki.path), url, kind: found.kind}, TW_BOOT);
		if(open && open.asleep) { await care.wake(open); } else if(open) { open.win.webContents.reload(); }
		return made;
	},
	// A file becomes a folder, or the other way round. The wiki stays as it is, this makes another one.
	convert: async(url, target) => {
		const wiki = wikiAt(url), open = windows.get(path.resolve(wiki.path)), folder = /^wikifolder:/.test(url);
		await saved(open);
		const made = await (folder ? ask("to-file", {folder: wiki.path, dest: target, boot: TW_BOOT}) : ask("to-folder", {file: wiki.path, dest: target, boot: TW_BOOT}));
		openWiki(made.path);
		if(made.note) { dialog.showMessageBox({type: "info", message: "The new wiki is ready.", detail: made.note}); }
		return made.path;
	},
	"copy-link": async(url, title) => { clipboard.writeText(answers["link-text"](url, title)); return null; },
	"history-back": async(url, n) => {
		const record = await opened(url);
		await care.goBack(record, n);
		return null;
	},
	"history-save": async(url, n, name) => {
		const wiki = wikiAt(url), text = await ask("text", {folder: historyOf(app.getPath("userData"), wiki.path), n}),
			[target] = await choose({defaultPath: path.join(path.dirname(wiki.path), name), filters: HTML, properties: ["showOverwriteConfirmation", "createDirectory"]}, true);
		if(!target) { return null; }
		if(windows.has(path.resolve(target))) { throw new Error("This wiki is open. Choose another name."); }
		saving.writeWiki(target, text);
		return target;
	}
};

// ---- Search and notes from anywhere ----

const NOTE = "backstage://$:/Quicksilver/Note", everywhere = {
	search() { showWikiList(); tell("search"); },
	note() { startBackstage(); tell("open", NOTE); tell("note"); }
};
let keys = "";
// The system decides whether we get a key, so the settings say what has become of it
function hotkeys() {
	const {SearchKey: search, NoteKey: note} = state.data.settings.quicksilver, wanted = JSON.stringify([search, note]);
	if(wanted === keys) { return; }
	keys = wanted;
	globalShortcut.unregisterAll();
	const register = (key, action) => {
		if(!key) { return ""; }
		try { return globalShortcut.register(key, action) ? "works" : "taken"; } catch(e) { return "unknown"; }
	};
	tell("hotkeys", {SearchKey: register(search, everywhere.search), NoteKey: register(note, everywhere.note)});
}

// ---- Messages ----

function listen() {
	ipcMain.on("desktop", (event, action, ...args) => { if(isOwn(event.sender) && Object.hasOwn(actions, action)) { actions[action](...args); } });
	ipcMain.handle("desktop-ask", async(event, name, ...args) => {
		const known = isOwn(event.sender) && (Object.hasOwn(windowAnswers, name) ? windowAnswers[name] : Object.hasOwn(answers, name) && answers[name]);
		if(!known) { return {error: "Nobody knows how to answer " + name}; }
		try { return {result: await known(...args)}; } catch(e) { return {error: e.message || String(e)}; }
	});
	ipcMain.on("trace", (event, name, at) => trace(name, at));
	ipcMain.handle("desktop-choose", async(event, {saveAs, accept}) => {
		if(!isOwn(event.sender)) { return null; }
		const html = accept === ".html";
		return (await (saveAs === null ? choose({properties: ["openDirectory", "createDirectory"]}) :
			choose({defaultPath: documents(saveAs + (html ? ".html" : "")), filters: html ? HTML : [], buttonLabel: html ? undefined : "Create folder", properties: ["showOverwriteConfirmation", "createDirectory"]}, true)))[0];
	});

	// Synchronous on purpose: when TiddlyWiki is told "saved", the bytes are on the disk
	const mine = event => event.senderFrame === event.sender.mainFrame ? byContents.get(event.sender.id) : null;
	ipcMain.on("wiki-save", (event, claimed, text) => {
		const r = mine(event);
		event.returnValue = r && r.kind !== "folder" ? care.save(r, claimed, text) : "This window has no wiki file";
	});
	ipcMain.on("wiki-load", (event, file) => {
		const r = mine(event);
		try { event.returnValue = r && path.resolve(file) === r.path ? fs.readFileSync(r.path, "utf8") : null; } catch(e) { event.returnValue = null; }
	});
	ipcMain.on("wiki-draft", (event, text) => {
		const r = mine(event);
		if(r && r.kind !== "folder" && (text === null || typeof text === "string")) { care.draft(r, text); }
	});
	ipcMain.on("wiki-watched", event => { const r = mine(event); if(r) { care.offer(r).catch(e => console.error("What was not saved could not be looked at: " + e.message)); } });
	ipcMain.on("wiki-path", event => { const r = byContents.get(event.sender.id); event.returnValue = r ? r.path : null; });
	// The user has dropped or picked this file in the wiki, so the wiki may show it from now on
	ipcMain.on("wiki-given", (event, file) => {
		const r = mine(event);
		if(r && r.kind !== "folder" && !files.contains(rootOf(r), file)) { state.grant(r.path, file); }
		event.returnValue = true;
	});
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

function menu() {
	const mac = process.platform === "darwin", focused = action => (item, win) => {
		win = win || BrowserWindow.getFocusedWindow();
		if(win) { action(win); }
	};
	// The same with other keys. A key with a + on it has it in different places, depending on the language of the keyboard.
	const zoom = (label, step, key, ...others) => [key, ...others].map((accelerator, i) => ({label, accelerator: "CmdOrCtrl+" + accelerator, visible: !i, click: focused(win => view.zoom(win.webContents, step))}));
	const find = (label, step, accelerator) => ({label, accelerator, click: focused(win => view.find(win, step))});
	Menu.setApplicationMenu(Menu.buildFromTemplate([
		...(mac ? [{role: "appMenu"}] : []),
		{label: "File", submenu: [
			{label: "Wiki List", click: showWikiList},
			{type: "separator"},
			{label: "New Wiki…", click: async() => { for(const f of await choose({title: "New wiki", defaultPath: documents("My Wiki.html"), filters: HTML}, true)) { createWiki(f, "file"); } }},
			{label: "New Folder Wiki…", click: async() => { for(const f of await choose({title: "New folder wiki", defaultPath: documents("My Wiki"), buttonLabel: "Create folder"}, true)) { createWiki(f, "folder"); } }},
			{label: "Open File…", accelerator: "CmdOrCtrl+O", click: async() => openPaths(await choose({properties: ["openFile", "multiSelections"], filters: HTML}))},
			{label: "Open Folder…", click: async() => openPaths(await choose({properties: ["openDirectory"]}))},
			{type: "separator"}, {role: "close"}, ...(mac ? [] : [{role: "quit"}])
		]},
		{label: "Edit", submenu: [
			{role: "undo"}, {role: "redo"}, {type: "separator"}, {role: "cut"}, {role: "copy"}, {role: "paste"}, {role: "pasteAndMatchStyle"}, {role: "delete"}, {role: "selectAll"}, {type: "separator"},
			{label: "Link to a Tiddler in Another Wiki…", accelerator: "CmdOrCtrl+K", click: focused(win => view.link(win))}, {type: "separator"},
			find("Find…", 0, "CmdOrCtrl+F"), find("Find Next", 1, mac ? "Cmd+G" : "F3"), find("Find Previous", -1, mac ? "Shift+Cmd+G" : "Shift+F3")
		]},
		{label: "View", submenu: [
			{label: "Reload", accelerator: "F5", click: focused(win => { if(isOwn(win.webContents)) { restart(); } else { win.webContents.reload(); } })},
			{type: "separator"}, ...zoom("Actual Size", 0, "0", "num0"), ...zoom("Zoom In", 1, "Plus", "=", "numadd"), ...zoom("Zoom Out", -1, "-", "numsub"),
			{type: "separator"}, {role: "togglefullscreen"}, {role: "toggleDevTools", accelerator: "F12"}
		]},
		{role: "windowMenu"}
	]));
}

// The icon in the system tray, with the pictures and the menu it has always had
let tray = null;
function createTray() {
	const mac = process.platform === "darwin", image = nativeImage.createFromPath(path.join(__dirname, "tray", mac ? "tray_icon_mono.png" : "tray_icon_color.png")),
		open = url => () => { startBackstage(); tell("open", url); };
	image.setTemplateImage(mac);
	const menu = Menu.buildFromTemplate([
		{label: "TiddlyDesktop v" + app.getVersion(), enabled: false},
		{label: "Wiki List", click: showWikiList},
		{label: "Search", click: everywhere.search},
		{label: "New Note", click: everywhere.note},
		{label: "Settings", click: open("backstage://$:/TiddlyDesktop/Settings")},
		{type: "separator"},
		{label: "Help", click: open("backstage://$:/TiddlyDesktop/Help")},
		{type: "separator"},
		{label: "Quit", click: () => app.quit()}
	]);
	// Without a tray to go to, as on some Linux desktops, there is simply no icon
	try {
		tray = {icon: new Tray(image), menu};
		tray.icon.setToolTip("TiddlyDesktop");
		tray.icon.setContextMenu(menu);
	} catch(e) { console.error("No tray icon: " + e.message); }
	trace("tray");
}

// ---- Start and finish ----

function maybeQuit() {
	// With this setting and an icon to come back with, the program stays for its keys
	if(tray && state.data.settings.quicksilver.Background === "yes") { return; }
	const hidden = new Set([...family.values()].filter(r => !r.shown).map(r => r.win));
	if(process.platform !== "darwin" && !restarting && !finished && BrowserWindow.getAllWindows().every(w => hidden.has(w))) { app.quit(); }
}

// Wikis first, as any of them may have unsaved changes and call it off. Then wait for the last writes.
let leaving = false;
async function leave() {
	if(leaving) { return; }
	leaving = true;
	for(const r of [...windows.values()]) {
		const gone = await new Promise(done => {
			r.win.once("closed", () => done(true));
			r.kept = () => done(false);
			r.win.close();
		});
		if(!gone) {
			leaving = false;
			return;
		}
	}
	for(const [name, r] of family) { if(r.shown) { state.setBounds(name, r.win.getNormalBounds()); r.win.hide(); } }
	globalShortcut.unregisterAll();
	await Promise.all([drain(), stopAll()]);
	await Promise.race([Promise.all([settled(), care.keeper.drafts.settled()]), new Promise(done => setTimeout(done, 5000))]);
	state.flush();
	finished = true;
	// Not closed: the backstage answers an attempt to unload it with a restart
	for(const r of family.values()) { r.win.destroy(); }
	app.quit();
}

function start(options) {
	({state, trace, createList, own} = options);
	const data = app.getPath("userData");
	answers = require("./brain/answers")(data);
	care = require("./care")({state, data, tell, byContents});
	view = createView(state, linking);
	listen();
	menu();
	introduce(session.defaultSession);
	app.on("browser-window-created", (event, win) => win.on("closed", () => setImmediate(maybeQuit)));
	app.on("window-all-closed", () => { if(finished) { app.quit(); } });
	app.on("activate", () => { if(!windows.size) { showWikiList(); } });
	app.on("before-quit", event => {
		if(finished) { return; }
		event.preventDefault();
		leave();
	});
	if(options.list) { adopt(options.list, LIST); }
	openPaths(options.targets);
	if(!options.list) {
		const [first] = windows.values();
		if(!first) {
			adopt(createList(), LIST);
		} else {
			// Let the wiki the user is waiting for go first
			first.win.webContents.once("did-finish-load", startBackstage);
			setTimeout(startBackstage, 2000);
		}
	}
	// Nobody waits for the tray icon, so it comes after the window
	setTimeout(createTray, 400);
	setTimeout(hotkeys, 1000);
	return {openPaths, showWikiList, everywhere};
}

module.exports = {start, openPaths, createWiki, clone, actions, everywhere, windows, family, get care() { return care; }, get view() { return view; }, get tray() { return tray; }, get state() { return state; }, get ready() { return ready; }};
