/*
The desktop shell: wiki windows, the windows of the backstage wiki, menus, dialogs, and the messages between them.
*/
"use strict";
const {app, BrowserWindow, Menu, Tray, clipboard, ClipboardItem, dialog, globalShortcut, ipcMain, nativeImage, nativeTheme, net, session, shell: os} = require("electron"),
	crypto = require("crypto"), fs = require("fs"), path = require("path"), {hostname} = require("os"), {pathToFileURL, fileURLToPath} = require("url"),
	{format, written} = require("./brain/address"), saving = require("./brain/save"), files = require("./brain/files"), wikis = require("./brain/wikis"),
	{FolderServer, stopAll, release, edited} = require("./brain/folder-server"), finishSyncing = require("./shim/finish-syncing"), publish = require("./shim/publish"), askPage = require("./ask-page"),
	{ask, settled, historyOf} = require("./brain/helper"), {wikiAt} = require("./brain/answers"), {iconAt} = require("./brain/icon"), {split} = require("./brain/links"), library = require("./brain/library"), pick = require("./pick"), earlier = require("./brain/earlier"), portable = require("./portable"), createView = require("./view"), outside = require("./brain/outside-links"), scheme = require("./scheme"), texts = require("./brain/texts"), {say} = texts;

const SCHEME = "http-wiki", TW_BOOT = require.resolve("tiddlywiki/boot/boot.js"), EMPTY = path.join(__dirname, "..", "resources", "empty.html"),
	ICON = path.join(__dirname, "icon.png"), BACKSTAGE_PAGE = pathToFileURL(path.join(__dirname, "backstage", "backstage.html")).href, BACKSTAGE = "backstage", LIST = "backstage://WikiListWindow",
	OPEN_ELSEWHERE = /^(?:https?|mailto|tel):/i,
	// Harmless permissions are granted. Anything that reaches the user's surroundings is asked for.
	GRANTED = new Set(["fullscreen", "pointerLock", "clipboard-sanitized-write", "clipboard-read", "keyboardLock"]);

let state, trace, createList, own, isPortable, care, answers, view, newer;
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
		dialog.showErrorBox(say("Wiki/NotOpened"), target + "\n\n" + say(fs.existsSync(target) ? "Wiki/NotAWiki" : "Wiki/Missing"));
		return null;
	}
	const {kind} = found, id = idOf(target), url = listed || format(kind, target), ses = session.fromPartition("persist:wiki-" + id),
		record = {path: target, url, kind, id, twice: found.twice, encrypted: found.encrypted, title: path.basename(target), server: null, saves: 0, remove: false, kept() {}, asking: new Map(), icon: null, parts: new Set()};
	spelling(ses);
	const win = record.win = new BrowserWindow(Object.assign({width: 1100, height: 800}, state.data.bounds[url], {
		title: record.title, show: true, autoHideMenuBar: true, minWidth: 320, minHeight: 240, backgroundColor: nativeTheme.shouldUseDarkColors ? "#16181d" : "#ffffff",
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
	if(wiki) {
		care.forget({id: idOf(wiki.path)});
		state.password(wiki.path, null);
	}
	tell("wiki-removed", url);
}

// What is on the disk has to be what is in the window before something is made from it
async function saved(record) {
	if(!record || record.asleep) { return; }
	await care.live(record);
	if(record.server) { await askPage(record.win.webContents, "(" + finishSyncing + ")()"); }
	if(record.kind !== "folder" && await care.inPage(record, "dirty")) { throw new Error(say("Wiki/SaveFirst", record.title)); }
}

// The window of a wiki in the list, opened if need be, once the wiki can be worked with
function windowOf(url) {
	const wiki = wikiAt(url), record = wiki && openWiki(wiki.path, url);
	if(!record) { throw new Error(say("Wiki/OpenFailed")); }
	return record;
}
async function opened(url) {
	const record = windowOf(url);
	await care.live(record);
	return record;
}
// The same, and with its password if it has one. null: the user has closed it instead.
async function unlocked(url) {
	const record = windowOf(url);
	return await care.unlocked(record) ? record : null;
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

// Whether words that may be wrong are underlined. Chromium fetches its dictionary with the first window all the same.
function spelling(ses) {
	const {Spelling, SpellingLanguages = ""} = state.data.settings.own, known = ses.availableSpellCheckerLanguages, wanted = SpellingLanguages.split(" ").filter(l => known.includes(l));
	ses.setSpellCheckerEnabled(Spelling !== "no");
	// Until somebody chooses, it is the language of the system. A Mac finds out by itself, and knows none here.
	if(wanted.length) { ses.setSpellCheckerLanguages(wanted); }
}

// Give a wiki its address, and answer for it
function serve(ses, record) {
	const {kind} = record, root = rootOf(record);
	introduce(ses);
	for(const scheme of [SCHEME, "file"]) { if(ses.protocol.isProtocolHandled(scheme)) { ses.protocol.unhandle(scheme); } }
	ses.setPermissionRequestHandler((contents, permission, answer) => {
		if(GRANTED.has(permission)) { return answer(true); }
		dialog.showMessageBox({type: "question", message: say("Wiki/Permission", record.title, permission), buttons: [say("DontAllow"), say("Allow")], defaultId: 0, cancelId: 0})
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
		onNetworkError: message => dialog.showErrorBox(say("Wiki/NotReachable", record.title), message),
		outside: state.data.outside[record.path], onOutside: async(folders, names, needed) => {
			if(record.win.isDestroyed()) { return false; }
			const {response} = await dialog.showMessageBox(record.win, {type: "question", message: say("Wiki/SaveOutside", record.title), detail: needed ? say("Wiki/NoSaveOutside", folders.join(", ")) : folders.join("\n") + "\n\n" + say("Wiki/SaveOutsideHint"),
				buttons: [say("DontAllow"), say("Allow")], defaultId: 0, cancelId: 0});
			if(response === 1) { state.letOut(record.path, names.concat(folders)); tell("allowed"); }
			return response === 1;
		}});
	record.server.start().catch(() => { /* reported by the page request below */ });
	ses.protocol.handle(SCHEME, async request => {
		try {
			return await record.server.handle(request);
		} catch(e) {
			return new Response("<!doctype html><html dir=" + texts.now.direction + "><meta charset=utf-8><title>" + record.title.replace(/[&<]/g, " ") + "</title><style>:root{color-scheme:light dark}body{font:15px system-ui;margin:3em}</style><h1>" + say("Wiki/NotOpened") + "</h1><pre dir=ltr>" +
				String(e.message).replace(/[&<]/g, c => c === "&" ? "&amp;" : "&lt;") + "</pre>", {status: 500, headers: {"content-type": "text/html; charset=utf-8"}});
		}
	});
}

function networkOf(record) {
	try {
		return wikis.networkOf(record.path, state.data.settings.network[record.url]);
	} catch(e) {
		dialog.showErrorBox(say("Wiki/NotReachable", record.title), e.message);
		return null;
	}
}

// For pictures and the like from elsewhere, the user is asked once per folder
async function mayShow(record, file) {
	const answer = wikis.mayShow(state, record.path, file), folder = path.dirname(file) + path.sep;
	if(answer !== "ask" || record.refused) { return answer === "yes"; }
	if(!record.asking.has(folder)) {
		record.asking.set(folder, dialog.showMessageBox(record.win, {type: "question", message: say("Wiki/ShowFiles", record.title), detail: folder,
			buttons: [say("DontAllow"), say("Allow")], defaultId: 0, cancelId: 0}).then(r => {
			if(r.response === 1) { state.grant(record.path, folder); tell("allowed"); } else { record.refused = true; }
		}));
	}
	await record.asking.get(folder);
	return wikis.mayShow(state, record.path, file) === "yes";
}

// The favicon of a wiki is the icon of its windows. A Mac has none on its windows.
function wear(record, image) {
	const {width, height} = image && !image.isEmpty() ? image.getSize() : {width: 0};
	record.icon = !width ? null : Math.max(width, height) > 256 ? image.resize(width > height ? {width: 256} : {height: 256}) : image;
	if(process.platform !== "darwin") { for(const win of [record.win, ...record.parts]) { if(!win.isDestroyed()) { win.setIcon(record.icon || ICON); } } }
}

// Links, pop-up windows, closing, and the context menu
function guard(contents, record) {
	const own = url => record.address.split("#")[0] === url.split("#")[0] || (record.kind === "folder" && url.startsWith(record.address));
	contents.setWindowOpenHandler(({url}) => {
		// TiddlyWiki's "open in new window" writes into an empty window
		if(!url || url === "about:blank") {
			return {action: "allow", overrideBrowserWindowOptions: {autoHideMenuBar: true, icon: record.icon || ICON, webPreferences: Object.assign({}, SANDBOX, {preload: undefined})}};
		}
		if(url.startsWith("blob:")) { return {action: "allow", overrideBrowserWindowOptions: {autoHideMenuBar: true, webPreferences: Object.assign({}, SANDBOX, {preload: undefined})}}; }
		openLink(url, record);
		return {action: "deny"};
	});
	view.attach(contents, record.url);
	contents.on("did-create-window", child => {
		guard(child.webContents, record);
		record.parts.add(child);
		child.once("closed", () => record.parts.delete(child));
	});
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
		const choice = dialog.showMessageBoxSync(BrowserWindow.fromWebContents(contents), {type: "warning", message: say("Close/Question", record.title),
			detail: say("Close/Hint"), buttons: [say("Close/Keep"), say("Close/Anyway")], defaultId: 0, cancelId: 0});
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
		// On a Mac, a program is a folder with an ending
		const folder = fs.statSync(file).isDirectory() && !(process.platform === "darwin" && path.extname(file));
		if(!folder && !files.isDocument(file)) { return os.showItemInFolder(file); }
		return os.openPath(file).then(problem => { if(problem) { os.showItemInFolder(file); } });
	}
	dialog.showMessageBox({type: "question", message: say("Wiki/OpenLink"), detail: url.slice(0, 500), buttons: [say("Cancel"), say("Open")], defaultId: 0, cancelId: 0})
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
	// What the address may become that somebody is writing. at: see page-tasks.js. all: also the tiddlers of all wikis, see brain/suggest.js
	suggest: (at, from, all) => new Promise(done => {
		const n = ++looked;
		looking.set(n, (hits, {encrypted, more}) => done({hits, encrypted, more}));
		startBackstage();
		tell("link-suggest", {n, at, from, all});
	}),
	quiet: (contents, on) => care.inPage({win: {webContents: contents}}, "quiet", on).catch(() => { /* the page has gone */ }),
	/*
	And write it there. Editors that the page can not write in get the keys that somebody would press: those that take the address away, and
	once it has gone, the link as if it had been typed.
	*/
	async complete(contents, link, at, whole) {
		const page = {win: {webContents: contents}}, press = (keyCode, n) => { for(; n > 0; n--) { for(const type of ["keyDown", "keyUp"]) { contents.sendInputEvent({type, keyCode}); } } };
		contents.focus();
		try {
			const todo = await care.inPage(page, "complete", link, at, whole);
			if(typeof todo === "boolean") { return todo; }
			press("Delete", todo.ahead);
			press("Backspace", todo.back);
			for(const end = Date.now() + 2000; await care.inPage(page, "address") && Date.now() < end;) { await new Promise(done => setTimeout(done, 10)); }
			await contents.insertText(link);
			await care.inPage(page, "wrote", link);
			return true;
		} catch(e) { return false; }
	},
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
		if(await care.unlocked(record)) { await care.inPage(record, "open", title); }
	} catch(e) { /* closed again, or it has not started and says so itself */ }
}

// Which tiddler is this about: the one the link leads to, or else the one the mouse is on?
async function pointed(contents, p, record) {
	const page = p.linkURL && p.linkURL.split("#")[0] === contents.getURL().split("#")[0], factor = contents.getZoomFactor();
	if(page && p.linkURL.includes("#")) { return split(p.linkURL).title; }
	return p.linkURL ? null : care.inPage({win: {webContents: contents}}, "pointed", p.x / factor, p.y / factor).catch(() => null);
}

// What the system can do by itself, with its name in our language
const ROLES = {undo: "Undo", redo: "Redo", cut: "Cut", copy: "Copy", paste: "Paste", pasteAndMatchStyle: "PasteAndMatchStyle", delete: "Delete", selectAll: "SelectAll", close: "CloseWindow", quit: "Quit", togglefullscreen: "FullScreen", toggleDevTools: "DevTools",
	minimize: "Minimize", zoom: "Zoom", front: "Front", about: "About", services: "Services", hide: "Hide", hideOthers: "HideOthers", unhide: "ShowAll"};
const role = (name, more) => Object.assign({role: name, label: say("Menu/" + ROLES[name], app.name)}, more);

async function contextMenu(contents, p, record) {
	const items = [], title = record ? await pointed(contents, p, record) : null, add = (label, click) => items.push({label, click});
	for(const word of p.dictionarySuggestions) { add(word, () => contents.replaceMisspelling(word)); }
	if(p.misspelledWord) { add(say("Page/AddWord"), () => contents.session.addWordToSpellCheckerDictionary(p.misspelledWord)); items.push({type: "separator"}); }
	if(p.linkURL && OPEN_ELSEWHERE.test(p.linkURL)) { add(say("Page/OpenLink"), () => os.openExternal(p.linkURL)); add(say("Page/CopyLink"), () => clipboard.writeText(p.linkURL)); }
	if(p.mediaType === "image") { add(say("Page/CopyImage"), () => contents.copyImageAt(p.x, p.y)); add(say("Page/SaveImage"), () => contents.downloadURL(p.srcURL)); }
	if(p.isEditable) { items.push(role("undo"), role("redo"), {type: "separator"}, role("cut")); }
	if(p.isEditable || p.selectionText) { items.push(role("copy")); }
	if(p.isEditable) { items.push(role("paste"), role("pasteAndMatchStyle")); }
	items.push(role("selectAll"));
	if(p.isEditable) { items.push({type: "separator"}); add(say("Page/Link"), () => view.link(BrowserWindow.fromWebContents(contents))); }
	if(title) {
		const name = title.length > 40 ? title.slice(0, 40) + "…" : title;
		items.push({type: "separator"});
		add(say("Page/CopyLinkTo", name), () => clipboard.writeText(written(record.path, title, record.kind === "classic")));
		add(say("Page/Links"), () => { startBackstage(); tell("links", {url: record.url, title}); });
	}
	items.push({type: "separator"});
	add(say("Page/Inspect"), () => contents.inspectElement(p.x, p.y));
	if(contents.isDestroyed()) { return; }
	Menu.buildFromTemplate(items).popup({window: BrowserWindow.fromWebContents(contents)});
}

// ---- Adding, creating and cloning wikis ----

const openPaths = targets => targets.forEach(target => openWiki(target));

function createWiki(target, kind) {
	try { target = wikis.create(target, kind, EMPTY); } catch(e) { return dialog.showErrorBox(say("Wiki/NotCreated"), e.message); }
	openWiki(target);
}

async function clone(source, dest) {
	try {
		const made = await wikis.copy(source, dest, {empty: EMPTY, version: require("tiddlywiki/package.json").version, backupPath: state.data.settings.backupPath,
			isOpen: p => windows.has(p), fetch: url => net.fetch(url)});
		if(made.note) { dialog.showMessageBox({type: "info", message: made.note}); }
		openWiki(made.path);
	} catch(e) {
		dialog.showErrorBox(say("Wiki/NotCreated"), e.message);
	}
}

// about: "wikis", or "files" that go into one. On Linux the dialog begins where the last one about these was. Other systems see to that themselves.
async function choose(options, saveAs, about = "wikis") {
	const parent = BrowserWindow.getFocusedWindow() || (family.get(LIST) || {}).win, last = state.data.folders[about], remembers = process.platform === "linux" && !saveAs;
	if(remembers && !options.defaultPath && last && fs.existsSync(last)) { options.defaultPath = last; }
	const args = parent && parent.isVisible() ? [parent, options] : [options], r = await (saveAs ? dialog.showSaveDialog(...args) : dialog.showOpenDialog(...args)), chosen = (saveAs ? [r.filePath] : r.filePaths || []).filter(Boolean);
	if(remembers && chosen.length) { state.set("folders", Object.assign({}, state.data.folders, {[about]: path.dirname(chosen[0])})); }
	return chosen;
}
// Where new things go, unless the user says otherwise. Those of a program on a USB stick stay on it.
const documents = name => path.join(isPortable ? portable.home() : app.getPath("documents"), name), HTML = [{name: "TiddlyWiki", extensions: files.EXTENSIONS}];

// ---- The backstage wiki and its windows ----

/*
"backstage" boots the wiki; "backstage://<tiddler>" show parts of it. They share one process and are only
ever hidden, never closed: they open again at once, and on Electron 32 Node's file access dies in all of
them together with whichever was first.
*/
const family = new Map(); // name -> {win, shown}
const queue = []; // messages for a backstage that has not booted yet
const OLD_ELECTRON = parseInt(process.versions.electron, 10) < 33;
let ready = false, finished = false, restarting = false, drained = () => {};

const isOwn = contents => [...family.values()].some(r => r.win.webContents === contents);

function tell(event, value) {
	if(ready && family.has(BACKSTAGE)) { family.get(BACKSTAGE).win.webContents.send("desktop", event, value); } else { queue.push([event, value]); }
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
	"internal-page": url => { dialog.showMessageBox({type: "info", message: say("NoPage", url),
		detail: say("NoPageHint")}); },
	clone,
	create: (kind, target) => createWiki(target, kind),
	settings(settings) {
		state.set("settings", settings);
		if(library.use({picked: settings.library})) { tell("library"); }
		[session.defaultSession, ...[...windows.values()].map(r => r.win.webContents.session)].forEach(spelling);
		hotkeys();
		showTray();
	},
	// The backstage wiki has started, or speaks another language now
	language(speech) {
		const before = texts.now, {tag, direction, texts: own} = texts.use(speech);
		state.set("language", {tag, direction, texts: own});
		if(JSON.stringify(before) === JSON.stringify(texts.now)) { return; }
		menu();
		if(tray) { tray.menu = trayMenu(); tray.icon.setContextMenu(tray.menu); }
	},
	// A link to a wiki that is not in the list. The user may know where it is.
	async "no-wiki"({name, title}) {
		const r = await dialog.showMessageBox({type: "info", message: say("Wiki/NotInList", name), detail: say("Wiki/NotInListHint"), buttons: [say("Wiki/FindIt"), say("Cancel")], defaultId: 0, cancelId: 1});
		if(r.response !== 0) { return; }
		const [file] = await choose(files.isPage(name) ? {properties: ["openFile"], filters: HTML} : {properties: ["openDirectory"]});
		if(file) { openAt(file, title); }
	},
	"link-found"({n, hits, encrypted, more}) {
		const done = looking.get(n);
		looking.delete(n);
		if(done) { done(hits, {encrypted: !!encrypted, more: !!more}); }
	},
	// The wikis in the list, each time it has changed
	wikis(list) {
		const first = !devices;
		syncing().wikis(list);
		if(first) { devices.start(); }
	},
	// These two are for the phone
	"tiddlydesktop-x-ready"() {}, searching() {},
	hide: name => { if(family.has(name)) { hide(name); } },
	background: colour => state.set("background", colour)
};

/*
What the backstage wiki asks and waits for. What needs no window is in brain/answers.js, and Android has it, too.
*/
const windowAnswers = {
	// Show a tiddler that was found by a search
	"open-at": async(url, title) => {
		const record = await unlocked(url);
		if(record) { await care.inPage(record, "open", title); }
		return null;
	},
	// Put notes or restored tiddlers into a wiki. Returns the titles they have there.
	put: async(url, tiddlers, replace) => {
		const record = await unlocked(url);
		if(!record) { throw new Error(say("Wiki/OpenFailed")); }
		const titles = await care.inPage(record, "put", tiddlers, !!replace);
		if(!titles) { throw new Error(say("Wiki/NoTiddlers")); }
		return titles;
	},
	decide: async(url, choices) => care.decide(await opened(url), choices),
	// Put the TiddlyWiki that comes with the app into a wiki. Returns {from, to, plugins, own}.
	update: async url => {
		const wiki = wikiAt(url), open = windows.get(path.resolve(wiki.path)), found = files.inspect(wiki.path);
		if(!found || found.kind !== "tw5") { throw new Error(say("Make/OnlyTiddlyWiki5")); }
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
		if(made.note) { dialog.showMessageBox({type: "info", message: say("Wiki/NewReady"), detail: made.note}); }
		return made.path;
	},
	// Put plugins, themes and languages into a wiki, and take others out, by their titles
	"change-plugins": async(url, add, remove) => {
		const target = path.resolve(wikiAt(url).path), open = windows.get(target), {kind} = files.inspect(target) || {};
		await saved(open);
		if(kind === "folder") { await release(target); await ask("plugins-in-folder", {folder: target, boot: TW_BOOT, add, remove}); edited(target); } else {
			await care.keeper.plugins(open || {id: idOf(target), path: target, url, kind}, {boot: TW_BOOT, add, remove});
		}
		if(open && open.asleep) { await care.wake(open); } else if(open) {
			// It has read its plugins when it started
			if(open.server) { await open.server.stop(); }
			open.win.webContents.reload();
		}
		return null;
	},
	// A new wiki from an edition. kind: "file" or "folder".
	edition: async(edition, kind, target) => {
		const made = await (kind === "folder" ? ask("folder-from", {edition, dest: target}) : ask("to-file", {folder: edition, dest: target, boot: TW_BOOT}));
		openWiki(made.path);
		if(made.note) { dialog.showMessageBox({type: "info", message: say("Wiki/NewReady"), detail: made.note}); }
		return made.path;
	},
	// The list of an earlier TiddlyDesktop, see brain/earlier.js: {folder, wikis: how many}, or null
	earlier: async() => {
		const folder = earlierList();
		return folder && {folder, wikis: (await ask("earlier", {folder, boot: TW_BOOT})).wikis};
	},
	// What is in it, or in the folder that somebody has chosen. `again`: our backstage wiki has more plugins now, and has to start anew.
	"earlier-take": async chosen => {
		const data = app.getPath("userData"), folder = chosen ? earlier.find([chosen], data) : earlierList();
		if(!folder) { throw new Error(say("Copy/NoList")); }
		const {tiddlers, more} = await ask("earlier", {folder, boot: TW_BOOT});
		return {tiddlers, again: earlier.add(data, more)};
	},
	// A wiki as a website: see brain/website.js. Its own page makes it, so it has to be open.
	website: async(url, chosen, tag) => {
		const there = windows.has(path.resolve(wikiAt(url).path)), record = await unlocked(url);
		if(!record) { throw new Error(say("Website/Interrupted")); }
		// Typing the password is not yet doing something with the wiki
		const {win} = record, before = record.guard && record.guard.encrypted ? record.input : 0;
		const page = (step, options) => askPage(win.webContents, "(" + publish + ")(" + JSON.stringify(step) + "," + JSON.stringify(options || {}) + ")").catch(e => { throw new Error(win.isDestroyed() || !record.isLive ? say("Website/Interrupted") : e.message); });
		if(!record.kind || record.kind === "classic") { throw new Error(say("Make/OnlyTiddlyWiki5")); }
		const {pages: all} = await page("start", await answers["website-start"](url, chosen, tag));
		if(!all) { throw new Error(say("Website/Nothing")); }
		for(let part; (part = await page("next"));) { tell("website", {url, n: await answers["website-take"](url, part), all}); }
		const made = await answers["website-end"](url, all);
		// Opened only for this, and nobody has done anything with it
		if(!there && record.input === before && !win.isDestroyed()) { win.close(); }
		return made;
	},
	"website-look": folder => { os.openPath(path.join(folder, "index.html")); return null; },
	// The languages whose spelling can be checked, and those that are
	spelling: async() => ({all: session.defaultSession.availableSpellCheckerLanguages, now: session.defaultSession.getSpellCheckerLanguages()}),
	"copy-text": text => { clipboard.writeText(String(text)); return null; },
	// For other programs. Those that know more than plain text get a link with the name of the tiddler.
	"copy-address": async(url, title) => {
		const text = answers["address-text"](url, title), safe = s => s.replace(/[&<>"]/g, c => "&#" + c.charCodeAt(0) + ";");
		const html = "<a href=\"" + safe(text) + "\">" + safe(title || path.basename(wikiAt(url).path)) + "</a>";
		// From Electron 45 on, as in the browser
		await clipboard.write(ClipboardItem ? [new ClipboardItem({"text/plain": text, "text/html": html})] : {text, html});
		return null;
	},
	// Whether links from other programs open here. For that, Windows would need an entry which stays when the stick has gone, so there is no switch then.
	outside: () => isPortable ? "" : scheme.state(),
	"outside-set": async on => {
		state.set("links", !!on);
		return scheme.set(!!on);
	},
	"copy-bookmark": async() => { await clipboard.writeText(outside.BOOKMARK); return null; },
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
		if(windows.has(path.resolve(target))) { throw new Error(say("Wiki/IsOpen")); }
		saving.writeWiki(target, text);
		return target;
	}
};

const earlierList = () => {
	const data = app.getPath("userData");
	return earlier.find(earlier.places({data, custom: app.commandLine.hasSwitch("user-data-dir"), appData: app.getPath("appData"), local: process.platform === "win32" && process.env.LOCALAPPDATA, portable: isPortable}), data);
};

// ---- Sync with other devices ----

// Loaded once the backstage wiki has said which wikis there are. Nobody waits for it, and most people do not use it.
let devices = null;
function syncing() {
	if(!devices) {
		const options = () => state.data.settings.own;
		devices = require("./brain/devices")({data: app.getPath("userData"), keeper: care.keeper, tell, platform: process.platform,
			name: () => options().DeviceName || hostname().replace(/\.(?:local|lan|home|fritz\.box)$/i, ""), folder: () => options().SyncFolder || documents("TiddlyDesktop")});
	}
	return devices;
}

// ---- Search and notes from anywhere ----

const NOTE = "backstage://$:/TiddlyDesktop-X/Note", everywhere = {
	search() { showWikiList(); tell("search"); },
	note(more) { startBackstage(); tell("open", NOTE); tell("note", more); }
};
// Another program has opened a link with this one. Which wikis there are, the backstage wiki knows.
async function fromOutside(address) {
	const {link, note} = outside.read(address) || {};
	// Electron gives it at once, and from version 45 on after a moment
	if(note) { everywhere.note(outside.compose(note, note.clipboard ? await clipboard.readText() : "")); }
	if(link) { startBackstage(); tell("link", {link, from: null}); }
}
let keys = "";
// The system decides whether we get a key, so the settings say what has become of it
function hotkeys() {
	const {SearchKey: search, NoteKey: note} = state.data.settings.own, wanted = JSON.stringify([search, note]);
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
		const known = isOwn(event.sender) && (Object.hasOwn(windowAnswers, name) ? windowAnswers[name] : Object.hasOwn(answers, name) ? answers[name] : devices && Object.hasOwn(devices.answers, name) && devices.answers[name]);
		if(!known) { return {error: "Nobody knows how to answer " + name}; }
		try { return {result: await known(...args)}; } catch(e) { return {error: e.message || String(e)}; }
	});
	ipcMain.on("trace", (event, name, at) => trace(name, at));
	ipcMain.handle("desktop-choose", async(event, {saveAs, accept}) => {
		if(!isOwn(event.sender)) { return null; }
		const html = accept === ".html";
		return (await (saveAs === null ? choose({properties: ["openDirectory", "createDirectory"]}) :
			choose({defaultPath: documents(saveAs + (html ? ".html" : "")), filters: html ? HTML : [], buttonLabel: html ? undefined : say("Choose/CreateFolder"), properties: ["showOverwriteConfirmation", "createDirectory"]}, true)))[0];
	});

	// On Linux, a field for files in a page, see pick.js. name: which of our own windows it is in. Resolves with whether something has been chosen.
	ipcMain.handle("pick", async(event, name, accept, multiple) => {
		const r = isOwn(event.sender) ? family.get(name) : mine(event);
		if(!r) { return false; }
		const chosen = await choose({properties: ["openFile"].concat(multiple ? "multiSelections" : []), filters: pick.filters(accept)}, false, isOwn(event.sender) ? "wikis" : "files");
		return !!chosen.length && !r.win.isDestroyed() && pick.give(r.win.webContents, chosen);
	});

	// Synchronous on purpose: when TiddlyWiki is told "saved", the bytes are on the disk
	const mine = event => event.senderFrame === event.sender.mainFrame ? byContents.get(event.sender.id) : null;
	ipcMain.on("wiki-save", (event, claimed, text) => {
		const r = mine(event);
		event.returnValue = r && r.kind !== "folder" ? care.save(r, claimed, text) : say("Wiki/NoFile");
	});
	ipcMain.on("wiki-load", (event, file) => {
		const r = mine(event);
		try { event.returnValue = r && path.resolve(file) === r.path ? fs.readFileSync(r.path, "utf8") : null; } catch(e) { event.returnValue = null; }
	});
	ipcMain.on("wiki-draft", (event, text) => {
		const r = mine(event);
		if(r && r.kind !== "folder" && (text === null || typeof text === "string")) { care.draft(r, text); }
	});
	ipcMain.on("wiki-icon", (event, address) => {
		const r = mine(event), found = r && iconAt(state, r, address);
		if(!r) { return; }
		tell("wiki-favicon", Object.assign({url: r.url}, found));
		wear(r, found && /^image\/(?:png|jpeg)$/.test(found.type) ? nativeImage.createFromBuffer(Buffer.from(found.text, "base64")) : null);
	});
	// The same as a PNG, if it is something else
	ipcMain.on("wiki-picture", (event, address) => { const r = mine(event); if(r && typeof address === "string" && address.length < 1000000 && /^data:image\/png;base64,/.test(address)) { wear(r, nativeImage.createFromDataURL(address)); } });
	ipcMain.on("wiki-watched", event => { const r = mine(event); if(r) { care.offer(r).catch(e => console.error("What was not saved could not be looked at: " + e.message)); } });
	ipcMain.on("wiki-path", event => { const r = byContents.get(event.sender.id); event.returnValue = r ? r.path : null; });
	// The user has dropped or picked this file in the wiki, so the wiki may show it from now on
	ipcMain.on("wiki-given", (event, file) => {
		const r = mine(event);
		if(r && r.kind !== "folder" && !files.contains(rootOf(r), file)) { state.grant(r.path, file); tell("allowed"); }
		event.returnValue = true;
	});
	// In a wiki folder, it goes where the wiki can show it
	ipcMain.handle("wiki-attach", async(event, file) => {
		const r = mine(event);
		if(!r || r.kind !== "folder" || typeof file !== "string") { return null; }
		try { return await require("./brain/attachments").take(r.path, file); } catch(e) {
			dialog.showMessageBox(r.win, {type: "warning", message: say("Wiki/NotAttached", path.basename(file)), detail: e.message});
			return null;
		}
	});
	// The password of an encrypted wiki
	const passwords = require("./passwords")(state, say, record => { if(!record.win.isDestroyed()) { dialog.showMessageBox(record.win, {type: "warning", message: say("Password/NotKept")}); } });
	for(const name of ["offer", "give", "keep"]) {
		ipcMain.handle("wiki-password-" + name, (event, text) => { const r = mine(event); return r && r.guard && r.guard.encrypted ? passwords[name](r, text) : name === "offer" ? {} : ""; });
	}
	// The address of another wiki that somebody is writing, and where in the window. It comes from the page, so nothing in it is taken for granted.
	ipcMain.on("wiki-writing", (event, at) => {
		const r = mine(event), texts = ["address", "how", "kind", "label", "closing"], numbers = ["row", "start", "end", "from", "to", "x", "top", "bottom"];
		if(r && (at === null || (typeof at === "object" && texts.every(k => typeof at[k] === "string" && at[k].length <= 1000) && numbers.every(k => Number.isFinite(at[k]))))) { view.suggest(event.sender, at).catch(() => { /* the window has been closed */ }); }
	});
	ipcMain.on("wiki-not-saved", event => { event.returnValue = say("Wiki/NotSaved"); });
	ipcMain.on("wiki-prompt", (event, message, value) => {
		const box = new BrowserWindow({parent: BrowserWindow.fromWebContents(event.sender), modal: true, width: 420, height: 170, useContentSize: true, resizable: false, minimizable: false, title: "",
			webPreferences: {sandbox: true, preload: path.join(__dirname, "shim", "prompt-preload.js")}});
		let answer = null;
		box.setMenu(null);
		box.webContents.ipc.once("prompt-answer", (e, v) => { answer = v; box.close(); });
		box.once("closed", () => { event.returnValue = answer; });
		box.loadFile(path.join(__dirname, "shim", "prompt.html"), {hash: encodeURIComponent(JSON.stringify([message, value, say("OK"), say("Cancel"), texts.now.direction]))});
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
		...(mac ? [{label: app.name, submenu: [role("about"), {type: "separator"}, role("services"), {type: "separator"}, role("hide"), role("hideOthers"), role("unhide"), {type: "separator"}, role("quit", {label: say("Menu/QuitApp", app.name)})]}] : []),
		{label: say("Menu/File"), submenu: [
			{label: say("Menu/WikiList"), click: showWikiList},
			{type: "separator"},
			{label: say("Menu/NewWiki"), click: async() => { for(const f of await choose({title: say("Choose/NewWiki"), defaultPath: documents(say("Choose/MyWiki") + ".html"), filters: HTML}, true)) { createWiki(f, "file"); } }},
			{label: say("Menu/NewFolderWiki"), click: async() => { for(const f of await choose({title: say("Choose/NewFolderWiki"), defaultPath: documents(say("Choose/MyWiki")), buttonLabel: say("Choose/CreateFolder")}, true)) { createWiki(f, "folder"); } }},
			{label: say("Menu/OpenFile"), accelerator: "CmdOrCtrl+O", click: async() => openPaths(await choose({properties: ["openFile", "multiSelections"], filters: HTML}))},
			{label: say("Menu/OpenFolder"), click: async() => openPaths(await choose({properties: ["openDirectory"]}))},
			{type: "separator"}, {label: say("Menu/Print"), accelerator: "CmdOrCtrl+P", click: focused(win => win.webContents.print())},
			{type: "separator"}, role("close"), ...(mac ? [] : [role("quit")])
		]},
		{label: say("Menu/Edit"), submenu: [
			role("undo"), role("redo"), {type: "separator"}, role("cut"), role("copy"), role("paste"), role("pasteAndMatchStyle"), role("delete"), role("selectAll"), {type: "separator"},
			{label: say("Menu/Link"), accelerator: "CmdOrCtrl+K", click: focused(win => view.link(win))}, {type: "separator"},
			find(say("Menu/Find"), 0, "CmdOrCtrl+F"), find(say("Menu/FindNext"), 1, mac ? "Cmd+G" : "F3"), find(say("Menu/FindPrevious"), -1, mac ? "Shift+Cmd+G" : "Shift+F3")
		]},
		{label: say("Menu/View"), submenu: [
			{label: say("Menu/Reload"), accelerator: "F5", click: focused(win => { if(isOwn(win.webContents)) { restart(); } else { win.webContents.reload(); } })},
			{type: "separator"}, ...zoom(say("Menu/ActualSize"), 0, "0", "num0"), ...zoom(say("Menu/ZoomIn"), 1, "Plus", "=", "numadd"), ...zoom(say("Menu/ZoomOut"), -1, "-", "numsub"),
			{type: "separator"}, role("togglefullscreen"), role("toggleDevTools", {accelerator: "F12"})
		]},
		{role: "window", label: say("Menu/Window"), submenu: [role("minimize"), role("zoom"), ...(mac ? [{type: "separator"}, role("front")] : [role("close")])]}
	]));
}

// The icon in the system tray, with the pictures and the menu it has always had
let tray = null;
function trayMenu() {
	const open = url => () => { startBackstage(); tell("open", url); };
	return Menu.buildFromTemplate([
		{label: "TiddlyDesktop X v" + app.getVersion(), enabled: false},
		{label: say("Menu/WikiList"), click: showWikiList},
		{label: say("Tray/Search"), click: everywhere.search},
		{label: say("Tray/NewNote"), click: () => everywhere.note()},
		{label: say("Tray/Settings"), click: open("backstage://$:/TiddlyDesktop/Settings")},
		{type: "separator"},
		{label: say("Tray/Help"), click: open("backstage://$:/TiddlyDesktop/Help")},
		{type: "separator"},
		{label: say("Menu/Quit"), click: () => app.quit()}
	]);
}
function createTray() {
	const mac = process.platform === "darwin", image = nativeImage.createFromPath(path.join(__dirname, "tray", mac ? "tray_icon_mono.png" : "tray_icon_color.png")), menu = trayMenu();
	image.setTemplateImage(mac);
	// Without a tray to go to, as on some Linux desktops, there is simply no icon
	try {
		tray = {icon: new Tray(image), menu};
		tray.icon.setToolTip("TiddlyDesktop X");
		tray.icon.setContextMenu(menu);
	} catch(e) { console.error("No tray icon: " + e.message); }
	trace("tray");
}
// There, or not, as the user wants it. Not before the start is over: nobody waits for it.
let started = false;
function showTray() {
	const wanted = state.data.settings.own.Tray !== "no";
	if(!started || wanted === !!tray) { return; }
	if(wanted) { return createTray(); }
	tray.icon.destroy();
	tray = null;
}

// ---- Start and finish ----

function maybeQuit() {
	// With this setting and an icon to come back with, the program stays for its keys
	if(tray && state.data.settings.own.Background === "yes") { return; }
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
	await Promise.all([drain(), stopAll(), devices && Promise.race([devices.close(), new Promise(done => setTimeout(done, 3000))])]);
	await Promise.race([Promise.all([settled(), care.keeper.drafts.settled()]), new Promise(done => setTimeout(done, 5000))]);
	state.flush();
	finished = true;
	// Not closed: the backstage answers an attempt to unload it with a restart
	for(const r of family.values()) { r.win.destroy(); }
	// Electron 32, for older Macs, sometimes crashes when it ends right after its windows, and then runs on at full load with nothing to be seen
	if(OLD_ELECTRON) { await new Promise(done => setTimeout(done, 500)); }
	app.quit();
}

function start(options) {
	({state, trace, createList, own, portable: isPortable} = options);
	const data = app.getPath("userData");
	library.use({picked: state.data.settings.library});
	answers = Object.assign(require("./brain/answers")(data, TW_BOOT), require("./brain/permissions")(state, tell, wiki => (windows.get(wiki) || {}).server), require("./brain/website")(state, wikiAt));
	// Before anything is said: the language of the last time, or of the system at the very first start
	texts.use(state.data.language || require("./brain/languages").speech(options.first));
	care = require("./care")({state, data, tell, byContents, saved: file => { if(devices) { devices.saved(file); } }});
	newer = require("./brain/newer")({program: require("../package.json"), fetch: (url, how) => net.fetch(url, how), state, tell, on: () => state.data.settings.own.Newer !== "no"});
	Object.assign(answers, newer.answers);
	view = createView(state, linking);
	listen();
	menu();
	introduce(session.defaultSession);
	spelling(session.defaultSession);
	app.on("browser-window-created", (event, win) => win.on("closed", () => setImmediate(maybeQuit)));
	app.on("window-all-closed", () => { if(finished && !OLD_ELECTRON) { app.quit(); } });
	app.on("activate", () => { if(!windows.size) { showWikiList(); } });
	app.on("before-quit", event => {
		if(finished) { return; }
		event.preventDefault();
		leave();
	});
	if(options.list) { adopt(options.list, LIST); }
	openPaths(options.targets);
	for(const wiki of options.atStart) { openWiki(wiki.path, wiki.url); }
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
	setTimeout(() => { started = true; showTray(); }, 400);
	setTimeout(hotkeys, 1000);
	if(state.data.links && !isPortable) { setTimeout(() => scheme.again().catch(e => console.error(e.message)), 5000); }
	return {openPaths, showWikiList, everywhere, fromOutside};
}

module.exports = {start, openPaths, createWiki, clone, actions, everywhere, windows, family, get care() { return care; }, get newer() { return newer; }, get answers() { return answers; }, get view() { return view; }, get tray() { return tray; }, get state() { return state; }, get devices() { return devices; }, get ready() { return ready; }};
