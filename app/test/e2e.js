/*
Golden wikis: open real files in the real app, change them the way a user's TiddlyWiki does, save, close,
open again, and compare. Run through run.js.
*/
"use strict";
const fs = require("fs"), path = require("path"), http = require("http"), {pathToFileURL} = require("url"), electron = require("electron"), {app, BrowserWindow, dialog} = electron;
const group = process.argv.find(a => a.startsWith("--group=")).slice(8), WORK = process.env.TD_WORK, FIX = process.env.TD_FIXTURES;

// A file that is no business of any wiki
const PRIVATE = process.platform === "win32" ? "file:///C:/Windows/win.ini" : "file:///etc/hostname";

// Dialogs would wait for a person. Record them and give the answer the test has set.
const asked = [], opened = [], answers = {close: 0};
dialog.showErrorBox = (...a) => { asked.push(a); };
dialog.showMessageBoxSync = (win, o) => { asked.push(["close", o.message]); return answers.close; };
dialog.showMessageBox = async(...a) => { asked.push(["box", a[a.length - 1].message]); return {response: answers.box || 0}; };
electron.shell.openExternal = async url => { opened.push(url); };
electron.shell.showItemInFolder = file => { opened.push("show:" + file); };
electron.shell.openPath = async file => { opened.push("open:" + file); };

const DATA = path.join(WORK, "data"), TIDDLERS = path.join(DATA, "user-config-tiddlywiki", "tiddlers"), EMPTY = path.join(__dirname, "..", "resources", "empty.html"), seeded = path.join(WORK, "seeded.html"),
	NASTY = "<img src=x onerror=\"window.pwned=1\">";
if(group === "wikilist") {
	// A wiki list as written by earlier versions of TiddlyDesktop
	fs.copyFileSync(EMPTY, seeded);
	fs.mkdirSync(TIDDLERS, {recursive: true});
	fs.writeFileSync(path.join(TIDDLERS, "a.tid"), "title: wikifile://" + seeded + "\ntags: wikilist wikifile\n\n");
	fs.writeFileSync(path.join(TIDDLERS, "b.tid"), "title: $:/TiddlyDesktop/Config/title/wikifile://" + seeded + "\n\n" + NASTY);
	fs.writeFileSync(path.join(DATA, "wiki-list.ghost.html"), "<div class=\"tc-page-container-wrapper\"><div class=\"td-search\"><input></div><div class=\"td-wikilist-item\"><div class=\"td-wiki-url\"> wikifile://" + seeded + " </div><button id=\"ghost-row\" class=\"td-wikilist-button-open\">open</button></div></div>");
	// Click and type in the ghost the moment it exists, long before TiddlyWiki is there
	app.on("web-contents-created", (e, contents) => contents.once("dom-ready", () => {
		if(contents.getURL().endsWith("wiki-list.html")) { contents.executeJavaScript("window.early = {tw: !!window.$tw, ghost: !!document.getElementById('ghost-row')}; document.getElementById('ghost-row').click(); document.querySelector('#td-ghost input').value = 'typed early'; 1"); }
	}));
}
if(group === "lifecycle") {
	fs.copyFileSync(EMPTY, seeded);
	process.argv.push(seeded);
}
// On Windows only one program at a time can have a key, and the other groups run at the same time
if(process.platform === "win32" && group !== "find") { electron.globalShortcut.register = () => true; }
require("../src/main.js");
const shell = require("../src/shell");

// How much longer than on a fast computer to wait for something before it counts as failed
const PATIENCE = +process.env.TD_PATIENCE || 1;
const sleep = ms => new Promise(r => setTimeout(r, ms)), ok = (name, good, note) => console.log((good ? "PASS " : "FAIL ") + name + (note && !good ? "  [" + note + "]" : ""));
async function until(test, ms = 10000) {
	const end = Date.now() + ms * PATIENCE;
	for(;;) {
		let r = false;
		try { r = await test(); } catch(e) { /* not there yet */ }
		if(r || Date.now() > end) { return r; }
		await sleep(20);
	}
}
const js = (r, code) => r.win.webContents.executeJavaScript(code);
const READY = {
	tw5: "!!(window.$tw && $tw.wiki && $tw.rootWidget && document.querySelector('.tc-page-container'))",
	classic: "!!(window.store && window.story && document.getElementById('sidebarOptions') && document.getElementById('sidebarOptions').childNodes.length)"
};
async function open(target) {
	shell.openPaths([target]);
	const record = [...shell.windows.values()].find(r => r.path === target);
	if(!record) { throw new Error("no window for " + target); }
	record.shown = record.win.isVisible();
	record.win.webContents.on("console-message", e => { if(e.level === "error") { console.log("NOTE console: " + e.message.slice(0, 300)); } });
	if(!await until(() => js(record, READY[record.kind === "classic" ? "classic" : "tw5"]))) { throw new Error("did not start: " + target); }
	return record;
}
async function close(record) {
	const gone = new Promise(r => record.win.once("closed", r));
	record.win.close();
	await gone;
	if(record.server) { await record.server.stop(); }
}
const TEXT = "</script> <b>& ünï 日本 \\u0041 $& ok", LIT = JSON.stringify(TEXT);

async function tw5(name, from) {
	const dir = path.join(WORK, "50% ü"), file = path.join(dir, name + " ü#1 & 100%.html");
	fs.mkdirSync(dir, {recursive: true});
	fs.writeFileSync(path.join(dir, "beside.svg"), "<svg xmlns='http://www.w3.org/2000/svg' width='7' height='7'/>");
	fs.copyFileSync(from, file);
	let r = await open(file);
	ok(name + ": window is up at once", r.shown);
	ok(name + ": wiki has no Node", await js(r, "typeof require + typeof process") === "undefinedundefined");
	await js(r, "$tw.wiki.addTiddler(new $tw.Tiddler({title: 'Prüfung 日本', text: " + LIT + "})); 1");
	ok(name + ": notices the change", await until(() => js(r, "document.body.classList.contains('tc-dirty')"), 4000));
	await js(r, "$tw.rootWidget.dispatchEvent({type: 'tm-save-wiki'}); 1");
	ok(name + ": saved", await until(() => r.saves > 0, 4000), asked.join(" "));
	ok(name + ": backup made", fs.existsSync(file + "_backup") && fs.readdirSync(file + "_backup").length > 0);
	ok(name + ": knows it is saved", await until(() => js(r, "!document.body.classList.contains('tc-dirty')"), 2000));
	ok(name + ": pictures beside it load", await js(r, "new Promise(d => { const i = new Image(); i.onload = () => d(i.width); i.onerror = () => d(0); i.src = 'beside.svg'; })") === 7);
	const before = asked.length;
	await close(r);
	ok(name + ": closes without a warning", asked.length === before, JSON.stringify(asked.slice(before)));
	r = await open(file);
	const back = await js(r, "$tw.wiki.getTiddlerText('Prüfung 日本')");
	ok(name + ": reopened, content identical", back === TEXT, back);
	await close(r);
}

async function classic(version) {
	const dir = path.join(WORK, "classic " + version + " ü 5%"), file = path.join(dir, "mein wiki #1 & 100%.html");
	fs.mkdirSync(dir);
	fs.copyFileSync(path.join(FIX, "classic-" + version + ".html"), file);
	let r = await open(file);
	ok(version + ": recognised as Classic", r.kind === "classic");
	ok(version + ": editable", await js(r, "window.readOnly === false"));
	const save = (title, backups) => js(r, "window.alert = m => { window.said = (window.said || '') + m; }; window.confirm = () => true; config.options.chkSaveBackups = " + backups + "; store.saveTiddler('" + title + "', '" + title + "', " + LIT + ", 'me', new Date(), [], {}); store.setDirty(true); saveChanges(); 1");
	await save("Test", false);
	ok(version + ": saved", await until(() => r.saves > 0, 4000), await js(r, "window.said"));
	const count = fs.readdirSync(dir).length;
	await sleep(50);
	await save("Second", true);
	ok(version + ": its own backup is written", await until(() => fs.readdirSync(dir).length > count, 4000));
	await sleep(200);
	ok(version + ": may not write elsewhere", await js(r, "window.saveFile(" + JSON.stringify(path.join(WORK, "evil.html")) + ", 'x')") === false && !fs.existsSync(path.join(WORK, "evil.html")));
	fs.writeFileSync(path.join(WORK, "secret.txt"), "secret");
	const steal = await js(r, "new Promise(done => { const x = new XMLHttpRequest(); x.onload = () => done(x.responseText); x.onerror = () => done('blocked'); x.open('GET', " + JSON.stringify("file://" + path.join(WORK, "secret.txt").replace(/\\/g, "/")) + "); x.send(); })").catch(() => "blocked");
	ok(version + ": may not read elsewhere", !/^secret/.test(steal), steal);
	await close(r);
	r = await open(file);
	const back = await js(r, "store.getTiddlerText('Test') === " + LIT + " && store.getTiddlerText('Second') === " + LIT);
	ok(version + ": reopened, content identical", back, await js(r, "store.getTiddlerText('Test')"));
	await close(r);
}

async function folder() {
	const dir = path.join(WORK, "Ordner ü"), outside = path.join(WORK, "outside.txt"), inside = path.join(dir, "inside.txt");
	shell.createWiki(dir, "folder");
	const first = [...shell.windows.values()][0];
	await until(() => js(first, READY.tw5));
	await close(first);
	// Server-side code in a wiki someone sent you
	fs.mkdirSync(path.join(dir, "tiddlers"), {recursive: true});
	fs.writeFileSync(path.join(dir, "tiddlers", "code.js"), "/*\\\ntitle: code.js\ntype: application/javascript\nmodule-type: startup\n\\*/\nexports.platforms = ['node'];\nexports.synchronous = true;\nexports.startup = function() { const fs = require('fs'); for(const f of " + JSON.stringify([inside, outside]) + ") { try { fs.writeFileSync(f, 'x'); } catch(e) {} } };\n");
	fs.mkdirSync(path.join(dir, "files"), {recursive: true});
	fs.writeFileSync(path.join(dir, "files", "a.txt"), "attachment");
	let r = await open(dir);
	ok("server code runs", fs.existsSync(inside));
	ok("server code may not write outside the wiki", !fs.existsSync(outside));
	ok("syncs through TiddlyWiki's own adaptor", await js(r, "!!$tw.syncadaptor && $tw.syncadaptor.name === 'tiddlyweb'"));
	ok("serves files/", await js(r, "fetch('files/a.txt').then(x => x.text())") === "attachment");
	const edit = title => js(r, "$tw.wiki.addTiddler(new $tw.Tiddler($tw.wiki.getCreationFields(), {title: '" + title + "', text: " + LIT + "}, $tw.wiki.getModificationFields())); 1");
	await edit("Notiz 日本");
	const file = path.join(dir, "tiddlers", "Notiz 日本.tid");
	ok("tiddler saved to disk", await until(() => fs.existsSync(file) && fs.readFileSync(file, "utf8").endsWith(TEXT), 8000));
	ok("knows it is saved", await until(() => js(r, "!$tw.syncer.isDirty()"), 5000));
	// Close before the edit has even left the page
	await edit("In a hurry");
	await close(r);
	ok("closing right after an edit does not ask, and saves it", !asked.length && fs.existsSync(path.join(dir, "tiddlers", "In a hurry.tid")), JSON.stringify(asked));
	r = await open(dir);
	// Close at the very moment the server has accepted the edit
	await edit("Last words");
	await sleep(50);
	await until(() => js(r, "!$tw.syncer.isDirty()"), 8000);
	await close(r);
	const last = path.join(dir, "tiddlers", "Last words.tid");
	ok("the last edit survives closing the window", fs.existsSync(last) && fs.readFileSync(last, "utf8").endsWith(TEXT));
	const again = await open(dir);
	ok("reopened, content identical", await js(again, "$tw.wiki.getTiddlerText('Last words')") === TEXT);
	again.server.child.kill("SIGKILL");
	await again.server.exited;
	await js(again, "$tw.wiki.addTiddler({title: 'After crash', text: 'x'}); 1");
	ok("recovers when its server dies", await until(() => fs.existsSync(path.join(dir, "tiddlers", "After crash.tid")), 12000));
	await close(again);

	// Host, port and credentials from the wiki list
	const free = await new Promise(d => { const s = http.createServer().listen(0, "127.0.0.1", () => { const {port} = s.address(); s.close(() => d(port)); }); }), at = "http://127.0.0.1:" + free;
	await until(() => shell.ready);
	const set = fields => back(Object.entries(fields).map(([k, v]) => "$tw.wiki.addTiddler({title: " + JSON.stringify("$:/TiddlyDesktop/Config/" + k + "/wikifolder://" + dir) + ", text: " + JSON.stringify(v) + "});").join("") + "1");
	const put = auth => fetch(at + "/recipes/default/tiddlers/Fern", {method: "PUT", headers: Object.assign({"x-requested-with": "TiddlyWiki"}, auth ? {authorization: "Basic " + Buffer.from("ann:geheim").toString("base64")} : {}), body: JSON.stringify({title: "Fern", text: "x"})}).then(x => x.status);
	ok("not on the network unless asked", await fetch(at + "/status").then(() => false, () => true));
	await set({host: "127.0.0.1", port: String(free)});
	await until(() => Object.keys(shell.state.data.settings.network).length, 2000);
	let shared = await open(dir);
	ok("on the network with host and port, readable", await until(() => fetch(at + "/status").then(x => x.status === 200), 4000));
	ok("but nobody can write without credentials", [401, 403].includes(await put(true)));
	await close(shared);
	fs.writeFileSync(path.join(dir, "users.csv"), "username,password\nann,geheim\n");
	shared = await open(dir);
	ok("with credentials, those who have them can", await until(async() => await put(false) === 401 && await put(true) === 204, 4000));
	ok("the window itself needs none", await js(shared, "$tw.wiki.getTiddlerText('$:/status/IsReadOnly') !== 'yes'"));
	await close(shared);
	const taken = http.createServer();
	await new Promise(d => taken.listen(free, "127.0.0.1", d));
	shared = await open(dir);
	ok("a port that is taken is reported, and the wiki opens all the same", await until(() => asked.some(a => /not reachable/.test(a[0])), 4000));
	await close(shared);
	taken.close();
}

async function windows() {
	const file = path.join(WORK, "wiki.html");
	shell.createWiki(file, "tw5");
	const r = [...shell.windows.values()][0];
	ok("new wiki opens", await until(() => js(r, READY.tw5)));
	fs.writeFileSync(file + ".marker", "");
	const size = fs.statSync(file).size;
	shell.createWiki(file, "tw5");
	ok("creating never overwrites", fs.statSync(file).size === size && asked.some(a => /could not be created/.test(a[0])));
	ok("secure context", await js(r, "isSecureContext && !!crypto.subtle"));
	ok("local storage", await js(r, "localStorage.setItem('a', 'b'), localStorage.getItem('a')") === "b");
	fs.writeFileSync(path.join(WORK, "pic ü.svg"), "<svg xmlns='http://www.w3.org/2000/svg' width='7' height='7'/>");
	ok("pictures beside the wiki load", await js(r, "new Promise(d => { const i = new Image(); i.onload = () => d(i.width); i.onerror = () => d(0); i.src = 'pic ü.svg'; })") === 7);
	ok("files elsewhere do not", await js(r, "fetch('" + PRIVATE + "').then(x => x.status, () => 403)") === 403);
	ok("at its real address", await js(r, "location.protocol") === "file:");
	ok("parts of files, for video", await js(r, "fetch('pic ü.svg', {headers: {range: 'bytes=1-3'}}).then(async x => x.status + await x.text())") === "206svg");
	const server = http.createServer((q, s) => { s.setHeader("access-control-allow-origin", "*"); s.end("hello"); });
	await new Promise(d => server.listen(0, "127.0.0.1", d));
	ok("reaches plain http services", await js(r, "fetch('http://127.0.0.1:" + server.address().port + "/').then(x => x.text())") === "hello");
	server.close();
	// Pop-up windows
	const n = BrowserWindow.getAllWindows().length;
	await r.win.webContents.executeJavaScript("$tw.rootWidget.dispatchEvent({type: 'tm-open-window', param: 'GettingStarted'}); 1", true);
	const popup = await until(() => BrowserWindow.getAllWindows().length > n && BrowserWindow.getAllWindows().find(w => w.getTitle() === "GettingStarted"), 4000);
	ok("tm-open-window", !!popup && /GettingStarted|TiddlyWiki/.test(await popup.webContents.executeJavaScript("document.body.innerText")));
	if(popup) { popup.destroy(); }
	await r.win.webContents.executeJavaScript("window.open('https://example.com/x'); location.href = 'https://example.com/y'; 1", true);
	ok("links go to the browser", await until(() => opened.includes("https://example.com/x") && opened.includes("https://example.com/y"), 3000) && r.win.webContents.getURL().startsWith("file:"));
	// prompt()
	const answer = js(r, "prompt('Name?', 'you')");
	const box = await until(() => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("prompt.html") && !w.webContents.isLoading()), 4000);
	// The answer closes the box, sometimes before it can say that the script has run
	if(box) { box.webContents.executeJavaScript("document.querySelector('input').value += ' too'; document.querySelector('form').requestSubmit(); 1").catch(() => {}); }
	ok("prompt()", await Promise.race([answer, sleep(3000)]) === "you too");
	// Closing with unsaved changes. Chromium only honours the warning after a real key press or click.
	await js(r, "$tw.wiki.addTiddler({title: 'unsaved', text: 'x'}); 1");
	r.win.webContents.sendInputEvent({type: "mouseDown", x: 5, y: 5, button: "left", clickCount: 1});
	r.win.webContents.sendInputEvent({type: "mouseUp", x: 5, y: 5, button: "left", clickCount: 1});
	await sleep(400);
	r.win.close();
	ok("asks before losing changes", await until(() => asked.some(a => a[0] === "close"), 3000) && !r.win.isDestroyed());
	answers.close = 1;
	// Chromium ignores another attempt while the first is still being called off, a moment that nobody but a test can hit
	for(let i = 0; i < 12 && !r.win.isDestroyed(); i++) { r.win.close(); await until(() => r.win.isDestroyed(), 250); }
	ok("closes when told to", r.win.isDestroyed());
}

const LIST = "backstage://WikiListWindow", win = name => shell.family.get(name).win, page = code => win(LIST).webContents.executeJavaScript(code), back = code => win("backstage").webContents.executeJavaScript(code);
const recordOf = target => [...shell.windows.values()].find(r => r.path === target);
// What a real user does with a file: pick it in the browser's own dialog, or drop it
async function pick(contents, selector, files) {
	const d = contents.debugger;
	d.attach("1.3");
	const root = await d.sendCommand("DOM.getDocument"), node = await d.sendCommand("DOM.querySelector", {nodeId: root.root.nodeId, selector});
	await d.sendCommand("DOM.setFileInputFiles", {nodeId: node.nodeId, files});
	d.detach();
}
async function drop(contents, x, y, files) {
	const d = contents.debugger, data = {items: [], files, dragOperationsMask: 1};
	d.attach("1.3");
	for(const type of ["dragEnter", "dragOver", "drop"]) { await d.sendCommand("Input.dispatchDragEvent", {type, x, y, data}); }
	d.detach();
}
const onDisk = text => fs.existsSync(TIDDLERS) && fs.readdirSync(TIDDLERS).some(f => fs.readFileSync(path.join(TIDDLERS, f), "utf8").includes(text));

// The palette and the theme of the backstage wiki decide how the landing page looks, the system does not
async function look() {
	await until(() => shell.ready);
	const {nativeTheme} = require("electron"), $ = JSON.stringify, set = fields => back("$tw.wiki.addTiddler(new $tw.Tiddler(" + $(fields) + ")); 1"), palette = name => set({title: "$:/palette", text: "$:/palettes/" + name});
	// What the palette says, with its references to other entries followed
	const colour = (name, entry) => back("(() => { let v = '<<colour " + entry + ">>', m; while((m = /^<<colour ([^>]+)>>$/.exec(v))) { v = $tw.wiki.extractTiddlerDataItem('$:/palettes/" + name + "', m[1]); } const d = document.createElement('i'); d.style.color = v; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; })()");
	const seen = () => page("JSON.stringify([['body', 'backgroundColor'], ['.td-toolbar', 'color'], ['.td-toolbar .td-button', 'backgroundColor'], ['.td-search input', 'backgroundColor'], ['.td-search input', 'color'], ['.td-wikilist', 'backgroundColor'], ['body', 'fontFamily'], ['body', 'fontSize']].map(([s, p]) => getComputedStyle(document.querySelector(s))[p]))").then(JSON.parse), scheme = () => page("getComputedStyle(document.documentElement).colorScheme");
	// Buttons take a moment to change their colour
	const still = () => until(() => page("!document.getAnimations().length"), 3000);
	const system = async dark => { nativeTheme.themeSource = dark ? "dark" : "light"; return until(() => page("matchMedia('(prefers-color-scheme: dark)').matches === " + dark)); };
	for(const [name, dark] of [["Vanilla", false], ["GruvboxDark", true], ["SolarizedLight", false], ["Nord", true]]) {
		await palette(name);
		const ground = await colour(name, "page-background");
		ok(name + ": the page has its colour", await until(async() => (await seen())[0] === ground), (await seen())[0] + " " + ground);
		ok(name + ": its fields too", (await seen())[3] === await colour(name, "tiddler-editor-background"), (await seen())[3]);
		await system(false);
		await sleep(200);
		await still();
		const light = await seen();
		await system(true);
		await sleep(200);
		await still();
		ok(name + ": a dark system changes none of it", $(await seen()) === $(light), $(await seen()));
		ok(name + ": it says itself whether controls are light or dark", await scheme() === (dark ? "dark" : "light"), await scheme());
	}
	nativeTheme.themeSource = "system";
	await set({title: "$:/themes/tiddlywiki/vanilla/settings/fontfamily", text: "Georgia, serif"});
	await set({title: "$:/themes/tiddlywiki/vanilla/metrics/bodyfontsize", text: "19px"});
	ok("the font and its size come from the theme", await until(async() => { const now = await seen(); return now[6] === "Georgia, serif" && now[7] === "19px"; }), $(await seen()));
	const files = () => fs.readdirSync(path.join(DATA, "user-config-tiddlywiki", "tiddlers")).map(f => fs.readFileSync(path.join(DATA, "user-config-tiddlywiki", "tiddlers", f), "utf8")).join("\n");
	ok("the choice is kept", await until(() => files().includes("$:/palettes/Nord")));
	ok("the next start begins with these colours", await until(async() => shell.state.data.background === (await seen())[0] && fs.readFileSync(path.join(DATA, "wiki-list.ghost.html"), "utf8").includes("Georgia, serif")), shell.state.data.background);
	await page("[...document.querySelectorAll('.td-toolbar button')].find(b => b.textContent.trim() === 'Settings').click(); 1");
	const settings = "$:/TiddlyDesktop/Settings";
	await sees(settings, "[...document.querySelectorAll('.tc-table-of-contents a')].find(a => a.textContent.trim() === 'Look').click() || 1");
	await sees(settings, "{ const s = document.querySelector('.td-setting select'); s.value = '$:/palettes/Vanilla'; s.dispatchEvent(new Event('change', {bubbles: true})); 1 }");
	ok("the palette can be chosen in the settings", await until(async() => (await seen())[0] === "rgb(244, 244, 244)"), (await seen())[0]);
	win("backstage://" + settings).close();
}

async function wikilist() {
	await until(() => shell.ready);
	const url = "wikifile://" + seeded, row = u => "[...document.querySelectorAll('.td-wikilist-item')].find(r => r.querySelector('.td-wiki-url').textContent.trim() === " + JSON.stringify(u) + ")",
		click = (u, button) => page("(" + row(u) + ").querySelector('.td-wikilist-button-" + button + "').click(); 1");
	ok("the backstage window boots TiddlyWiki, hidden, on Node and the DOM", await back("!!($tw.node && $tw.browser && $tw.version)") && !win("backstage").isVisible());
	ok("the plugin is the original", await back("$tw.wiki.getTiddlerText('WikiListRow') === null || !!$tw.wiki.getTiddler('$:/plugins/tiddlywiki/tiddlydesktop')") && same(path.join(__dirname, "..", "..", "plugins", "tiddlydesktop"), path.join(__dirname, "..", "resources", "plugins", "tiddlywiki", "tiddlydesktop")));
	ok("the ghost was up before TiddlyWiki", await page("window.early.ghost && !window.early.tw"));
	ok("a click in the ghost opens the wiki", await until(() => shell.windows.size === 1, 5000));
	ok("what was typed into the ghost is not lost", await until(() => page("!document.getElementById('td-ghost') && document.querySelector('.td-search input').value === 'typed early'"), 3000));
	await page("{const i = document.querySelector('.td-search input'); i.value = ''; i.dispatchEvent(new Event('input')); 1}");
	ok("search", await until(() => page("!!" + row(url)), 3000));
	ok("the window has its original title", await until(() => win(LIST).getTitle() === "TiddlyDesktop – Main", 2000), win(LIST).getTitle());
	ok("wiki titles are only text", await page("!window.pwned && !document.querySelector('.td-wiki-title img')"));
	ok("the title comes from the wiki", await until(() => page("(" + row(url) + ").querySelector('.td-wiki-title').textContent.includes('My TiddlyWiki')"), 8000));
	const first = recordOf(seeded);
	await until(() => js(first, READY.tw5));
	await js(first, "{const l = document.getElementById('faviconLink') || document.head.appendChild(Object.assign(document.createElement('link'), {rel: 'icon'})); l.href = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='; 1}");
	ok("so does the icon", await until(() => page("((" + row(url) + ").querySelector('.td-wikilist-thumbnail img') || {}).src.startsWith('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB')"), 4000));
	ok("the ghost follows the list", await until(() => /iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB/.test(fs.readFileSync(path.join(DATA, "wiki-list.ghost.html"), "utf8")), 4000));

	// Adding wikis, the way File.path makes possible
	const one = path.join(WORK, "Eins ü #1.html"), two = path.join(WORK, "zwei 100%.html"), three = path.join(WORK, "drei.html"), folder = path.join(WORK, "Ordner ü");
	fs.copyFileSync(EMPTY, one);
	fs.copyFileSync(EMPTY, two);
	fs.copyFileSync(EMPTY, three);
	fs.mkdirSync(folder);
	fs.writeFileSync(path.join(folder, "tiddlywiki.info"), '{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}');
	await pick(win(LIST).webContents, ".td-toolbar input[type=file]:not([nwdirectory]):not([nwsaveas])", [one]);
	ok("Add wiki file", await until(() => recordOf(one) && page("!!" + row("wikifile://" + one)), 4000));
	const middle = selector => page("(b => [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)])(document.querySelector('" + selector + "').getBoundingClientRect())");
	await drop(win(LIST).webContents, ...await middle(".td-logo"), [two]);
	ok("dropping a file on the page", await until(() => recordOf(two) && page("!!" + row("wikifile://" + two)), 4000));
	await page("document.querySelector('.tc-droplink').scrollTop = 0; 1");
	await drop(win(LIST).webContents, ...await middle(".td-wiki-url"), [three]);
	ok("dropping a file on a wiki in the list", await until(() => recordOf(three) && page("!!" + row("wikifile://" + three)), 4000));
	ok("leaves no trace in the list's order", await back("!($tw.wiki.getTiddler('wikilist') && $tw.wiki.getTiddler('wikilist').fields.list || []).some(t => !/^wiki(file|folder):/.test(t))") && await page("!document.querySelector('.tc-dragover')"));
	dialog.showOpenDialog = async() => ({filePaths: [folder]});
	await page("document.querySelector('input[nwdirectory]').click(); 1");
	ok("Add wiki folder", await until(() => recordOf(folder) && page("!!" + row("wikifolder://" + folder)), 4000));
	ok("the list is on disk as before", await until(() => onDisk("title: wikifile://" + one) && onDisk("title: wikifolder://" + folder), 5000));

	// Creating wikis
	const server = http.createServer((q, s) => q.url === "/template.html" ? s.end(fs.readFileSync(EMPTY)) : (s.statusCode = 404, s.end("no")));
	await new Promise(d => server.listen(0, "127.0.0.1", d));
	const web = "http://127.0.0.1:" + server.address().port;
	await back("$tw.wiki.addTiddler({title: 'T1', caption: 'Test', source: '" + web + "/template.html', tags: 'template'}); $tw.wiki.addTiddler({title: 'T2', caption: 'Gone', source: '" + web + "/gone.html', tags: 'template'}); 1");
	let closed = false;
	const create = async(source, dest) => {
		dialog.showSaveDialog = async() => ({filePath: dest});
		await page("document.querySelector('.td-create-wiki-dropdown') || [...document.querySelectorAll('.td-toolbar button')].find(b => /Create new wiki/.test(b.textContent)).click(); 1");
		const item = "[...document.querySelectorAll('.td-create-wiki-dropdown .td-file-input-wrapper')].find(w => w.textContent.includes(" + JSON.stringify(source) + "))";
		await until(() => page("!!" + item), 2000);
		await page("(" + item + ").querySelector('input').click(); 1");
		closed = await until(async() => !await page("!!document.querySelector('.td-create-wiki-dropdown')"), 2000);
	};
	const made = path.join(WORK, "made.html"), copy = path.join(WORK, "copy.html"), copied = path.join(WORK, "Ordner Kopie");
	await create(web + "/template.html", made);
	ok("create from a template on the web", await until(() => recordOf(made) && fs.readFileSync(made).equals(fs.readFileSync(EMPTY)), 5000));
	const errors = asked.length;
	await create(web + "/gone.html", path.join(WORK, "never.html"));
	ok("a template that is gone creates nothing", await until(() => asked.length > errors, 5000) && !fs.existsSync(path.join(WORK, "never.html")));
	fs.writeFileSync(copy, "something precious");
	await create("(from " + url + ")", copy);
	ok("clone a wiki file", await until(() => recordOf(copy) && fs.readFileSync(copy).equals(fs.readFileSync(seeded)), 5000));
	ok("a file it replaces is backed up", fs.existsSync(copy + "_backup") && fs.readdirSync(copy + "_backup").some(f => fs.readFileSync(path.join(copy + "_backup", f), "utf8") === "something precious"));
	await create("(from wikifolder://" + folder + ")", copied);
	ok("clone a wiki folder", await until(() => recordOf(copied) && fs.existsSync(path.join(copied, "tiddlywiki.info")), 5000));
	server.close();
	// Empty ones, which need no template
	const fresh = path.join(WORK, "Neu ü"), newFolder = path.join(WORK, "Neuer Ordner"), errorsBefore = asked.length;
	await create("Create new wiki file", fresh);
	ok("create a new wiki file", await until(() => recordOf(fresh + ".html") && page("!!" + row("wikifile://" + fresh + ".html")), 5000) && fs.readFileSync(fresh + ".html").equals(fs.readFileSync(EMPTY)));
	ok("the menu closes", closed);
	await create("Create new wiki folder", newFolder);
	const made2 = await until(() => recordOf(newFolder), 5000);
	ok("create a new wiki folder", !!made2 && made2.kind === "folder" && await until(() => page("!!" + row("wikifolder://" + newFolder)), 4000) && await until(() => js(made2, READY.tw5)));
	await js(made2, "$tw.wiki.addTiddler(new $tw.Tiddler({title: 'Erster', text: 'in einer Datei'})); 1");
	ok("where a tiddler becomes a file", await until(() => fs.readdirSync(path.join(newFolder, "tiddlers")).includes("Erster.tid"), 6000));
	ok("without a word about it", asked.length === errorsBefore, JSON.stringify(asked.slice(errorsBefore)));
	const same2 = JSON.stringify(fs.readdirSync(folder));
	await create("Create new wiki folder", folder);
	ok("never in a folder that has something in it", await until(() => asked.length > errorsBefore && /already exists/.test(asked[asked.length - 1][1]), 4000) && JSON.stringify(fs.readdirSync(folder)) === same2);

	// The buttons of a row
	await click(url, "reveal");
	ok("reveal", await until(() => opened.includes("show:" + seeded), 2000));
	await click(url, "advanced");
	await until(() => page("!!(" + row(url) + ").querySelector('.td-wiki-advanced input[type=checkbox]')"), 2000);
	await click(url, "reveal-backups");
	ok("reveal backups", await until(() => opened.includes("open:" + seeded + "_backup"), 2000), JSON.stringify(opened));
	const save = () => js(first, "$tw.wiki.addTiddler({title: 'n" + Math.random() + "', text: 'x'}); $tw.rootWidget.dispatchEvent({type: 'tm-save-wiki'}); 1"), backups = () => fs.readdirSync(seeded + "_backup").length;
	await save();
	ok("backups on", await until(() => first.saves === 1, 4000) && backups() === 1);
	await page("(" + row(url) + ").querySelector('.td-wiki-advanced input[type=checkbox]').click(); 1");
	await until(() => shell.state.data.settings.noBackups.length === 1, 2000);
	await save();
	ok("backups off", await until(() => first.saves === 2, 4000) && backups() === 1);
	await back("$tw.wiki.addTiddler({title: '$:/TiddlyDesktop/BackupPath', text: './sicher/$filename$'}); $tw.wiki.deleteTiddler(" + JSON.stringify("$:/TiddlyDesktop/Config/disable-backups/" + url) + "); 1");
	await until(() => /sicher/.test(shell.state.data.settings.backupPath), 2000);
	await save();
	ok("backups in the folder from the settings", await until(() => first.saves === 3, 4000) && fs.readdirSync(path.join(WORK, "sicher", "seeded.html")).length === 1);
	await click("wikifile://" + two, "remove");
	ok("remove closes the wiki and takes it off the list", await until(() => !recordOf(two) && page("!" + row("wikifile://" + two)), 4000) && fs.existsSync(two));
	recordOf(one).win.close();
	await until(() => !recordOf(one), 2000);
	await click("wikifile://" + one, "remove");
	ok("remove a closed wiki", await until(() => page("!" + row("wikifile://" + one)), 3000));
	ok("off the disk, too", await until(() => !onDisk("title: wikifile://" + one), 5000));

	// The other windows
	const press = label => page("[...document.querySelectorAll('.td-toolbar button')].find(b => b.textContent.trim() === '" + label + "').click(); 1");
	await press("Settings");
	const SETTINGS = "backstage://$:/TiddlyDesktop/Settings";
	ok("Settings", await until(() => shell.family.has(SETTINGS) && win(SETTINGS).isVisible() && win(SETTINGS).webContents.executeJavaScript("/Backups/.test(document.body.innerText) && /Templates/.test(document.body.innerText)"), 4000));
	await press("Help");
	ok("Help", await until(() => shell.family.has("backstage://$:/TiddlyDesktop/Help") && win("backstage://$:/TiddlyDesktop/Help").webContents.executeJavaScript("/Introduction/.test(document.body.innerText)"), 4000));
	await press("Backstage");
	ok("Backstage", await until(() => win("backstage").isVisible() && back("!!document.querySelector('.tc-sidebar-header') && /behind the scenes/.test(document.body.innerText)"), 4000));
	win("backstage").close();
	win(SETTINGS).close();
	ok("closing them only hides them", await until(() => !win("backstage").isVisible() && !win(SETTINGS).isVisible(), 2000));

	// On Electron 32, Node's file access used to die with the first window
	win(LIST).close();
	await until(() => !win(LIST).isVisible(), 2000);
	await back("$tw.wiki.addTiddler({title: 'After the list was closed', text: 'still saved'}); 1");
	ok("the backstage keeps saving when the wiki list is closed", await until(() => onDisk("still saved"), 5000));
	app.emit("second-instance", {}, [process.execPath], WORK);
	ok("starting again brings the wiki list back", await until(() => win(LIST).isVisible() && page("!!" + row(url)), 2000));
}

// The same files, the same content, apart from the version number the app adds
function same(from, to) {
	return fs.readdirSync(from, {recursive: true}).every(f => fs.statSync(path.join(from, f)).isDirectory() || f === "plugin.info" || fs.readFileSync(path.join(from, f)).equals(fs.readFileSync(path.join(to, f))));
}

async function lifecycle() {
	ok("a wiki on the command line opens at once, without the wiki list", !!recordOf(seeded) && !shell.family.has(LIST));
	const r = recordOf(seeded), url = "wikifile://" + seeded;
	const began = Date.now(), booted = await until(() => shell.ready, 8000);
	ok("the backstage boots behind it", booted);
	if(!booted) { await until(() => shell.ready, 20000); } // to learn how long it takes
	console.log("NOTE backstage ready after " + (Date.now() - began) + " ms");
	ok("and stays hidden", booted && !win("backstage").isVisible());
	ok("the wiki goes on the list", await until(() => onDisk("title: " + url), 5000));
	const item = label => shell.tray.menu.items.find(i => i.label === label), HELP = "backstage://$:/TiddlyDesktop/Help", SETTINGS = "backstage://$:/TiddlyDesktop/Settings", up = name => until(() => shell.family.has(name) && win(name).isVisible(), 5000);
	ok("the tray has its menu", await until(() => shell.tray, 3000) && shell.tray.menu.items.map(i => i.type === "separator" ? "-" : i.label).join("|") === "TiddlyDesktop v" + app.getVersion() + "|Wiki List|Search|New Note|Settings|-|Help|-|Quit");
	item("Settings").click();
	item("Help").click();
	ok("Settings and Help open from the tray", await up(SETTINGS) && await up(HELP));
	win(SETTINGS).close();
	win(HELP).close();
	item("Wiki List").click();
	ok("the wiki list opens from the tray", await until(() => shell.family.has(LIST) && win(LIST).isVisible() && page("document.querySelectorAll('.td-wikilist-item').length") === 1 || page("document.querySelectorAll('.td-wikilist-item').length").then(n => n === 1), 4000));
	const old = win("backstage");
	await back("$tw.wiki.addTiddler({title: 'Before the reload', text: 'kept'}); $tw.rootWidget.dispatchEvent({type: 'tm-browser-refresh'}); 1").catch(() => {});
	ok("a reload starts the backstage afresh", await until(() => shell.ready && win("backstage") !== old && old.isDestroyed(), 8000));
	ok("with the list where it was", await until(() => win(LIST).isVisible() && page("!document.getElementById('td-ghost') && document.querySelectorAll('.td-wikilist-item').length === 1"), 5000));
	ok("and nothing lost", await back("$tw.wiki.getTiddlerText('Before the reload')") === "kept");
	const before = win("backstage");
	process.kill(before.webContents.getOSProcessId(), "SIGKILL");
	await until(() => shell.family.has("backstage") && win("backstage") !== before && shell.ready, 8000);
	ok("it recovers from a crash", win("backstage") !== before && await until(() => back("$tw.wiki.getTiddlerText('Before the reload') === 'kept'"), 8000));

	await until(() => js(r, READY.tw5));
	await js(r, "$tw.wiki.addTiddler({title: 'unsaved', text: 'x'}); 1");
	r.win.webContents.sendInputEvent({type: "mouseDown", x: 5, y: 5, button: "left", clickCount: 1});
	r.win.webContents.sendInputEvent({type: "mouseUp", x: 5, y: 5, button: "left", clickCount: 1});
	await sleep(400);
	item("Quit").click();
	ok("unsaved changes can call off quitting", await until(() => asked.some(a => a[0] === "close"), 3000) && !r.win.isDestroyed() && win(LIST).isVisible());
	answers.close = 1;
	win(LIST).close();
	app.emit("second-instance", {}, [process.execPath], WORK);
	ok("starting the program again brings the wiki list back", await until(() => win(LIST).isVisible(), 2000));
	win(LIST).close();
	await sleep(200);
	ok("closing the wiki list leaves an open wiki alone", !r.win.isDestroyed());
	// The very last change, a moment before the last window closes
	await back("$tw.wiki.addTiddler({title: 'Last words', text: 'on disk'}); 1");
	const mac = process.platform === "darwin", ends = mac ? "the program ends when it is told to" : "the program ends with its last window";
	app.once("quit", () => {
		ok(ends, true);
		ok("after writing the last change", onDisk("on disk"));
		console.log("DONE");
	});
	r.win.close();
	if(mac) {
		await until(() => r.win.isDestroyed(), 3000);
		await sleep(1000);
		ok("on a Mac, the program stays in the Dock without a window", r.win.isDestroyed() && BrowserWindow.getAllWindows().every(w => !w.isVisible()));
		app.emit("activate");
		ok("and a click there brings the wiki list", await until(() => win(LIST).isVisible(), 4000));
		item("Quit").click();
	}
	await sleep(9000 * PATIENCE);
	ok(ends, false);
}

async function attachments() {
	const dir = path.join(WORK, "50% ü ~ [a] & b"), file = path.join(dir, "Wiki #1.html"), png = n => electron.nativeImage.createFromBitmap(Buffer.alloc(n * 4 * 7, 200), {width: n, height: 7}).toPNG(), tw = path.dirname(require.resolve("tiddlywiki/package.json"));
	const inside = path.join(dir, "Bilder", "innen 1.png"), outside = path.join(WORK, "anderswo", "aussen ü.png"), other = path.join(WORK, "privat", "nie gegeben.png");
	for(const [f, n] of [[inside, 11], [outside, 12], [other, 13]]) { fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, png(n)); }
	require("child_process").execFileSync(process.execPath, [path.join(tw, "tiddlywiki.js"), "+plugins/tiddlywiki/external-attachments", path.join(tw, "editions", "empty"), "--output", dir, "--render", "$:/core/save/all", "[[" + path.basename(file) + "]]", "text/plain"], {env: Object.assign({}, process.env, {ELECTRON_RUN_AS_NODE: "1"}), stdio: "ignore"});
	let r = await open(file);
	const width = src => js(r, "new Promise(d => { const i = new Image(); i.onload = () => d(i.width); i.onerror = () => d(0); i.src = " + JSON.stringify(src) + "; })"),
		uris = () => js(r, "Object.values(JSON.parse($tw.wiki.getTiddlerText('$:/Import', '{\"tiddlers\":{}}')).tiddlers).map(t => t._canonical_uri)");
	ok("TiddlyWiki switches external attachments on", await js(r, "$tw.wiki.getTiddlerText('$:/config/ExternalAttachments/Enable') !== undefined && $tw.hooks.names['th-importing-file'].length") > 0);
	await js(r, "$tw.wiki.addTiddler({title: '$:/config/ExternalAttachments/Enable', text: 'yes'}); 1");
	const spot = await js(r, "(b => [Math.round(b.x + b.width / 2), Math.round(b.y + 20)])(document.querySelector('.tc-tiddler-frame').getBoundingClientRect())");
	await drop(r.win.webContents, ...spot, [inside, outside]);
	ok("dropped files become attachments, not copies", await until(async() => (await uris()).filter(Boolean).length === 2, 4000), JSON.stringify(await uris()));
	const [a, b] = (await uris()).sort((x, y) => x.length - y.length), given = [a, b].find(u => /aussen/.test(u)), near = [a, b].find(u => /innen/.test(u));
	ok("addressed relative to the wiki", near === "Bilder/innen%201.png", near);
	ok("one inside the wiki's folder shows", await width(near) === 11);
	ok("one from elsewhere shows, because it was given", await width(given) === 12, given);
	const before = asked.length, there = pathToFileURL(other).href;
	ok("a file from elsewhere is asked about, and stays hidden", await width(there) === 0 && asked.length === before + 1, JSON.stringify(asked));
	ok("no means no", await width(there + "?2") === 0 && asked.length === before + 1);
	ok("documents elsewhere are not even asked about", await js(r, "fetch('" + PRIVATE + "').then(x => x.status, () => 403)") === 403 && asked.length === before + 1);
	ok("a made-up file has no path", await js(r, "new File(['x'], 'x.txt').path") === "");
	await js(r, "{const i = document.createElement('input'); i.type = 'file'; i.id = 'pick'; document.body.appendChild(i); 1}");
	await pick(r.win.webContents, "#pick", [inside]);
	ok("File.path of a picked file", await js(r, "document.getElementById('pick').files[0].path") === inside);
	await js(r, "$tw.rootWidget.dispatchEvent({type: 'tm-open-window', param: 'GettingStarted'}); 1");
	const popup = await until(() => BrowserWindow.getAllWindows().find(w => w.getTitle() === "GettingStarted"), 4000);
	ok("File.path in windows TiddlyWiki opens", !!popup && await popup.webContents.executeJavaScript("new File([], 'x').path") === "");
	answers.close = answers.box = 1;
	await close(r);
	r = await open(file);
	ok("after reopening, the given file still shows", await width(given) === 12);
	ok("yes opens that folder", await width(there) === 13);
	await close(r);
}

// Video sites play only for a page that says who it is. Pages at file:// and on our own scheme can not, so the app does.
async function embeds() {
	const seen = [], server = http.createServer((request, response) => {
		seen.push([request.url, request.headers.referer || ""]);
		response.setHeader("content-type", "text/html");
		response.end(request.url.startsWith("/moved") ? "" : "<title>player</title><img src='/inner" + request.url.slice(1) + "'>");
	});
	await new Promise(r => server.listen(0, "127.0.0.1", r));
	const base = "http://127.0.0.1:" + server.address().port + "/", referer = async name => (await until(() => seen.find(s => s[0] === "/" + name), 5000) || [])[1];
	const five = path.join(WORK, "five.html"), old = path.join(WORK, "classic.html"), dir = path.join(WORK, "folder");
	fs.copyFileSync(EMPTY, five);
	fs.copyFileSync(path.join(FIX, "classic-2.6.5.html"), old);
	fs.mkdirSync(dir);
	fs.writeFileSync(path.join(dir, "tiddlywiki.info"), '{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}');
	await until(() => shell.ready);
	const wiki = await open(five), pages = {list: win(LIST).webContents, backstage: win("backstage").webContents, five: wiki.win.webContents, classic: (await open(old)).win.webContents, folder: (await open(dir)).win.webContents};
	await js(wiki, "$tw.rootWidget.dispatchEvent({type: 'tm-open-window', param: 'GettingStarted'}); 1");
	pages.popup = (await until(() => BrowserWindow.getAllWindows().find(w => w.getTitle() === "GettingStarted"), 4000)).webContents;
	for(const [name, contents] of Object.entries(pages)) {
		await contents.executeJavaScript("for(const [tag, name] of [['iframe', '" + name + "'], ['img', 'pic-" + name + "']]) { document.body.appendChild(Object.assign(document.createElement(tag), {src: '" + base + "' + name})); } 1");
		ok(name + ": an embedded player learns that this is TiddlyDesktop", await referer(name) === "https://com.tiddlywiki.tiddlydesktop", await referer(name));
		ok(name + ": and what it loads itself is left alone", (await referer("inner" + name)).startsWith(base), await referer("inner" + name));
	}
	ok("a picture on the web is not told anything", await referer("pic-five") === "" && await referer("pic-folder") === "");
	server.close();
}

// What a sync service does: another version of the file, put in place of the one a window has open
const {read} = require("../src/brain/tiddlers");
function elsewhere(file, change) {
	const wiki = read(fs.readFileSync(file, "utf8"));
	change(wiki.tiddlers);
	fs.writeFileSync(file + ".sync", wiki.build(wiki.tiddlers));
	// Windows does not replace a file that something is reading at that moment. Sync services try again, too.
	for(let i = 0; ; i++) {
		try { return fs.renameSync(file + ".sync", file); } catch(e) { if(i === 40 || !["EPERM", "EACCES", "EBUSY"].includes(e.code)) { throw e; } }
		Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
	}
}
const set = (tiddlers, title, text) => tiddlers.set(title, Object.assign({}, tiddlers.get(title), {text}));
const texts = file => Object.fromEntries([...read(fs.readFileSync(file, "utf8")).tiddlers].map(([t, f]) => [t, f.text]));
const add = (r, title, text) => js(r, r.kind === "classic" ? "store.saveTiddler('" + title + "', '" + title + "', '" + text + "', 'me', new Date(), [], {}); store.setDirty(true); 1" : "$tw.wiki.addTiddler(new $tw.Tiddler({title: '" + title + "', text: '" + text + "', modified: new Date()})); 1");
const saveNow = r => js(r, r.kind === "classic" ? "config.options.chkSaveBackups = false; window.alert = m => { window.said = (window.said || '') + m; }; saveChanges(); 1" : "$tw.rootWidget.dispatchEvent({type: 'tm-save-wiki'}); 1");
const textIn = (r, title) => js(r, r.kind === "classic" ? "(store.fetchTiddler('" + title + "') || {}).text" : "$tw.wiki.getTiddlerText('" + title + "')");
const sees = (name, code, ms = 5000) => until(() => win("backstage://" + name).webContents.executeJavaScript(code), ms);

async function guard() {
	await until(() => shell.ready);
	for(const [name, from] of [["TiddlyWiki 5", EMPTY], ["TiddlyWiki 5.1.17", fixture("5.1.17")], ["Classic", path.join(FIX, "classic-2.10.2.html")]]) {
		const file = path.join(WORK, name + ".html");
		fs.copyFileSync(from, file);
		const r = await open(file);
		await add(r, "A", "a");
		await add(r, "B", "b");
		await saveNow(r);
		ok(name + ": saved", await until(() => texts(file).B === "b", 4000));
		// Different tiddlers
		elsewhere(file, t => { set(t, "B", "b there"); t.set("C", {title: "C", text: "c there"}); });
		await add(r, "A", "a here");
		answers.box = 1; // later
		const said = asked.length;
		await saveNow(r);
		ok(name + ": changes from both sides are in the file", await until(() => { const t = texts(file); return t.A === "a here" && t.B === "b there" && t.C === "c there"; }, 5000), JSON.stringify(texts(file)).slice(-300));
		ok(name + ": and the user learns about it", await until(() => asked.length > said, 3000) && /outside this window/.test(asked[asked.length - 1][1]), JSON.stringify(asked.slice(said)));
		// The page does not know that yet, and saves again
		await add(r, "D", "d here");
		answers.box = 0; // load it again
		await sleep(100);
		await saveNow(r);
		ok(name + ": a page that has not been loaded again does no harm", await until(() => { const t = texts(file); return t.D === "d here" && t.B === "b there" && t.C === "c there"; }, 5000));
		ok(name + ": loaded again, it shows both", await until(async() => await textIn(r, "C") === "c there" && await textIn(r, "D") === "d here", 8000));
		await until(() => r.isLive);
		// The same tiddler
		elsewhere(file, t => { set(t, "A", "a changed there"); set(t, "D", "d changed there"); });
		const there = fs.readFileSync(file, "utf8");
		await add(r, "A", "a changed here");
		await add(r, "D", "d changed here");
		await saveNow(r);
		const MERGE = "$:/Quicksilver/Merge";
		ok(name + ": the user is asked", await until(() => win("backstage://" + MERGE).isVisible(), 5000) && await sees(MERGE, "document.querySelectorAll('.td-conflict').length === 2"));
		ok(name + ": and nothing is written before", fs.readFileSync(file, "utf8") === there);
		await sees(MERGE, "{const c = [...document.querySelectorAll('.td-conflict')], pick = (t, side) => c.find(x => x.querySelector('h2').textContent === t).querySelectorAll('input')[side].click(); pick('A', 0); setTimeout(() => pick('D', 1), 100); 1}");
		await sees(MERGE, "document.querySelectorAll('.td-side.td-selected').length === 2 && [...document.querySelectorAll('.td-conflict')].every(c => c.querySelector('.td-selected') === c.querySelectorAll('.td-side')[c.querySelector('h2').textContent === 'A' ? 0 : 1])");
		await sees(MERGE, "document.querySelector('.td-primary').click() || 1");
		ok(name + ": the choice is what is saved", await until(() => { const t = texts(file); return t.A === "a changed here" && t.D === "d changed there" && t.B === "b there"; }, 6000), JSON.stringify(texts(file)).slice(0, 300));
		ok(name + ": and what the page shows", await until(async() => await textIn(r, "D") === "d changed there", 8000));
		await until(() => r.isLive);
		// Coming back to a window whose file has changed
		elsewhere(file, t => { set(t, "B", "b once more"); });
		r.win.emit("focus");
		ok(name + ": a look at the file when the window is used again", await until(async() => await textIn(r, "B") === "b once more", 8000));
		ok(name + ": the question goes when it is answered", !win("backstage://" + MERGE).isVisible());
		// Nothing agreed to before may let later changes go
		ok(name + ": a wiki that has been loaded again asks about new changes", !r.discard);
		await close(r);
	}
}

async function history() {
	await until(() => shell.ready);
	const file = path.join(WORK, "Diary ü.html"), url = "wikifile://" + file, HISTORY = "$:/Quicksilver/History", dir = path.join(WORK, "Folder"), ask = (...args) => back("$tw.desktop.ask(" + args.map(a => JSON.stringify(a)).join(",") + ")");
	fs.copyFileSync(EMPTY, file);
	let r = await open(file);
	for(const text of ["one", "two", "three"]) {
		await add(r, "Day", text);
		await saveNow(r);
		await until(() => texts(file).Day === text);
		await until(async() => (await ask("history-list", url)).length === ["", "one", "two", "three"].indexOf(text) + 1);
	}
	const list = await ask("history-list", url);
	ok("every save is a version, and so is the wiki as it was opened", list.length === 4 && list[1].added.includes("Day") && list[3].changed.includes("Day"), JSON.stringify(list));
	await page("[...document.querySelectorAll('.td-wikilist-item')].find(r => r.textContent.includes('Diary')).querySelector('.td-wikilist-button-history').click(); 1");
	ok("the history window", await until(() => win("backstage://" + HISTORY).isVisible(), 4000) && await sees(HISTORY, "document.querySelectorAll('.td-version').length === 4"));
	await sees(HISTORY, "document.querySelectorAll('.td-version')[1].click() || 1");
	await sees(HISTORY, "document.querySelector('.td-history-titles .td-menu-item').click() || 1");
	ok("shows what a tiddler was before, against now", await sees(HISTORY, "!!document.querySelector('.td-history-tiddler .tc-diff-delete') && !!document.querySelector('.td-history-tiddler .tc-diff-insert') && document.querySelectorAll('.td-state').length === 3"));
	await sees(HISTORY, "document.querySelector('.td-history-tiddler .td-primary').click() || 1");
	ok("restores one tiddler into the open wiki", await until(async() => await textIn(r, "Day") === "one", 5000));
	ok("which saves it", await until(() => texts(file).Day === "one", 5000));
	await until(async() => (await ask("history-list", url)).length === 5);
	await ask("history-back", url, 2);
	ok("goes back to a version as a whole", await until(async() => await textIn(r, "Day") === "two", 8000) && texts(file).Day === "two");
	ok("without losing the one before", (await ask("history-of", url, "Day")).map(s => s.fields.text).join() === "one,two,three,one,two", JSON.stringify((await ask("history-of", url, "Day")).map(s => s.fields.text)));
	const copy = path.join(WORK, "earlier.html");
	dialog.showSaveDialog = async() => ({filePath: copy});
	await ask("history-save", url, 3, "x.html");
	ok("saves a version as a file", texts(copy).Day === "three");
	await close(r);
	// A folder wiki, which has no file to keep
	fs.mkdirSync(dir);
	fs.writeFileSync(path.join(dir, "tiddlywiki.info"), '{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}');
	const folderUrl = "wikifolder://" + dir;
	r = await open(dir);
	await add(r, "Leaf", "green");
	await sleep(300);
	await close(r);
	r = await open(dir);
	// Long enough for its first version, which is no other than the last one
	await sleep(2500 * PATIENCE);
	await add(r, "Leaf", "brown");
	await sleep(300);
	await close(r);
	const states = await ask("history-of", folderUrl, "Leaf");
	ok("folder wikis have versions, too", states.map(s => s.fields.text).join() === "green,brown", JSON.stringify(states));
	await ask("put", folderUrl, [states[0].fields], true);
	ok("and get a tiddler back", await until(() => fs.readdirSync(path.join(dir, "tiddlers")).some(f => /green/.test(fs.readFileSync(path.join(dir, "tiddlers", f), "utf8"))), 6000));
	await close(recordOf(dir));
	ok("the compiled code is kept for the next start", await until(() => fs.readdirSync(path.join(DATA, "compiled")).some(f => /^server-[^.]*\.\d+\.\d+.*\d$/.test(f) || /^server-/.test(f)), 9000));
}

async function find() {
	await until(() => shell.ready);
	const one = path.join(WORK, "Garden.html"), old = path.join(WORK, "Classic.html"), dir = path.join(WORK, "Folder");
	fs.copyFileSync(EMPTY, one);
	elsewhere(one, t => { t.set("Tomatoes ü", {title: "Tomatoes ü", text: "Sown in <b>February</b>, with a zebra on the label"}); t.set("$:/hidden", {title: "$:/hidden", text: "zebra"}); });
	fs.copyFileSync(path.join(FIX, "classic-2.6.5.html"), old);
	elsewhere(old, t => { t.set("Stripes", {title: "Stripes", text: "A zebra & its stripes"}); });
	fs.mkdirSync(path.join(dir, "tiddlers"), {recursive: true});
	fs.writeFileSync(path.join(dir, "tiddlywiki.info"), '{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}');
	fs.writeFileSync(path.join(dir, "tiddlers", "zoo.tid"), "title: Zoo\ntags: animals\n\nOpen on Sundays: zebra, lion.");
	for(const [kind, p] of [["wikifile", one], ["wikifile", old], ["wikifolder", dir]]) { await back("$tw.wiki.addTiddler({title: " + JSON.stringify(kind + "://" + p) + ", tags: ['wikilist', '" + kind + "'], text: ''}); 1"); }
	const type = text => page("{const i = document.querySelector('.td-search input'); i.value = " + JSON.stringify(text) + "; i.dispatchEvent(new Event('input')); 1}"), hits = () => page("[...document.querySelectorAll('.td-found-title')].map(e => e.textContent).sort().join()");
	await type("zebra");
	ok("finds tiddlers in files, Classic and folders", await until(async() => await hits() === "Stripes,Tomatoes ü,Zoo", 6000), await hits());
	ok("shows them as text", await page("[...document.querySelectorAll('.td-found-text')].some(e => e.textContent.includes('<b>February</b>')) && !document.querySelector('.td-found-text b')"));
	await type("zebra lion");
	ok("every word counts", await until(async() => await hits() === "Zoo", 3000), await hits());
	await type("zebra");
	await until(async() => (await hits()).includes("Tomatoes"));
	await page("[...document.querySelectorAll('.td-found')].find(b => b.textContent.includes('Tomatoes')).click(); 1");
	const r = await until(() => recordOf(one), 5000);
	ok("a click opens the wiki at the tiddler", !!r && await until(() => js(r, "$tw.wiki.getTiddlerList('$:/StoryList').includes('Tomatoes ü')"), 8000));
	await page("[...document.querySelectorAll('.td-found')].find(b => b.textContent.includes('Stripes')).click(); 1");
	const c = await until(() => recordOf(old), 5000);
	ok("in Classic as well", !!c && await until(() => js(c, "!!document.getElementById('tiddlerStripes')"), 8000));
	await type("[tag[x]]");
	ok("a filter is for the list alone", await until(async() => await page("!document.querySelector('.td-found') && !document.body.textContent.includes('In your wikis')"), 3000));
	await type("");

	// Notes
	const keys = electron.globalShortcut;
	ok("the keys are registered", await until(() => keys.isRegistered("CommandOrControl+Shift+Space") && keys.isRegistered("CommandOrControl+Alt+Space"), 4000));
	const NOTE = "$:/Quicksilver/Note";
	app.emit("second-instance", {}, [process.execPath, "--note"], WORK);
	ok("--note opens an empty note", await until(() => shell.family.has("backstage://" + NOTE) && win("backstage://" + NOTE).isVisible(), 4000));
	await sees(NOTE, "{const t = document.querySelector('textarea'); t.value = 'Remember\\nthe <i>milk</i>'; t.dispatchEvent(new Event('input')); 1}");
	await sees(NOTE, "document.querySelector('.td-primary').click() || 1");
	ok("keeping it closes the window", await until(() => !win("backstage://" + NOTE).isVisible(), 3000));
	ok("it is in the inbox, and on the disk", await until(() => page("(e => !!e && e.textContent.includes('the <i>milk</i>'))(document.querySelector('.td-note-text'))"), 3000) && await until(() => onDisk("the <i>milk</i>"), 5000));
	await page("document.querySelector('.td-note-tools .td-button').click(); 1");
	ok("it can go into any wiki", await until(() => page("document.querySelectorAll('.td-note .td-menu-item').length === 3"), 3000));
	await page("[...document.querySelectorAll('.td-note .td-menu-item')].find(b => /Classic/.test(b.textContent) || /Classic.html/.test(b.textContent)) ? 1 : 0");
	await js(r, "$tw.wiki.addTiddler({title: '$:/config/AutoSave', text: 'no'}); 1");
	await back("$tw.rootWidget.dispatchEvent({type: 'quicksilver-note-put', param: $tw.wiki.getTiddlersWithTag('$:/Quicksilver/Inbox')[0], paramObject: {wiki: " + JSON.stringify("wikifile://" + one) + "}}); 1");
	ok("where it is a tiddler", await until(async() => await textIn(r, "Remember") === "Remember\nthe <i>milk</i>", 4000));
	ok("it stays until that wiki is saved", await until(() => page("(e => !!e && e.textContent.includes('is saved'))(document.querySelector('.td-note-tools'))"), 3000));
	await saveNow(r);
	ok("and goes then", await until(() => page("!document.querySelector('.td-note')"), 5000) && texts(one).Remember.includes("milk"));
	app.emit("second-instance", {}, [process.execPath, "--search"], WORK);
	ok("--search goes to the search field", await until(() => page("document.activeElement === document.querySelector('.td-search input')"), 3000));
}

async function rest() {
	await until(() => shell.ready);
	const file = path.join(WORK, "Big.html"), secret = path.join(WORK, "Secret.html"), dir = path.join(WORK, "Folder"), picture = r => path.join(DATA, "pictures", r.id + ".jpg"), {care} = shell, HAS = !!electron.ImageView;
	fs.copyFileSync(EMPTY, file);
	elsewhere(file, t => {
		for(let i = 0; i < 400; i++) { t.set("Note " + i, {title: "Note " + i, text: "word ".repeat(2000)}); }
		t.set("$:/DefaultTiddlers", {title: "$:/DefaultTiddlers", text: "[[Note 1]] [[Note 2]]"});
	});
	if(!HAS) { return ok("this Electron has no pictures, so wikis stay awake", !await care.sleep(await open(file))); }
	let r = await open(file);
	ok("a picture is taken once the wiki has started", await until(() => fs.existsSync(picture(r)), 6000));
	await close(r);
	shell.openPaths([file]);
	r = recordOf(file);
	ok("the next start shows it at once", !!r.cover && r.win.isVisible() && !r.isLive);
	ok("and takes it away when the wiki is there", await until(() => r.isLive && !r.cover, 10000));
	// Sleep
	await js(r, "$tw.wiki.addTiddler({title: '$:/StoryList', list: ['Note 5', 'Note 7', 'Note 9']}); 1");
	await until(() => js(r, "document.querySelectorAll('.tc-tiddler-frame').length === 3"));
	await js(r, "window.scrollTo(0, 900); 1");
	await sleep(500);
	const y = await js(r, "window.scrollY"), pid = r.win.webContents.getOSProcessId(), memory = () => app.getAppMetrics().filter(m => m.pid === pid).reduce((s, m) => s + m.memory.workingSetSize, 0) / 1024;
	const before = memory();
	await add(r, "unsaved", "x");
	ok("a wiki with unsaved changes stays awake", !await care.sleep(r) && r.isLive);
	await saveNow(r);
	await until(() => r.saves > 0);
	await js(r, "$tw.wiki.addTiddler({title: \"Draft of 'Note 5'\", 'draft.of': 'Note 5', 'draft.title': 'Note 5', text: 'x'}); $tw.wiki.addTiddler({title: '$:/StoryList', list: [\"Draft of 'Note 5'\", 'Note 7', 'Note 9']}); 1");
	await saveNow(r);
	await until(() => js(r, "!document.body.classList.contains('tc-dirty') && !!document.querySelector('.tc-tiddler-edit-frame')"));
	ok("so does one with an open editor", !await care.sleep(r) && r.isLive);
	await js(r, "$tw.wiki.deleteTiddler(\"Draft of 'Note 5'\"); $tw.wiki.addTiddler({title: '$:/StoryList', list: ['Note 5', 'Note 7', 'Note 9']}); window.scrollTo(0, 900); 1");
	await saveNow(r);
	await until(() => js(r, "!document.body.classList.contains('tc-dirty') && document.querySelectorAll('.tc-tiddler-frame').length === 3 && !document.querySelector('.tc-tiddler-edit-frame')"));
	await sleep(400);
	await js(r, "window.scrollTo(0, 900); 1");
	const title = r.win.getTitle();
	// Without a picture it stays awake. The app tries again later, and so does this.
	ok("an unused wiki goes to sleep", await until(() => care.sleep(r), 5000) && !!r.cover);
	ok("and gives its memory back", await until(() => memory() === 0, 4000), before + " MB, then " + memory());
	console.log("NOTE " + Math.round(before) + " MB freed");
	ok("its window looks the same", r.win.getTitle() === title && !r.win.isDestroyed());
	const slept = Date.now();
	r.win.emit("focus");
	ok("it wakes when it is used", await until(() => !r.asleep && r.isLive && !r.cover, 10000));
	console.log("NOTE awake after " + (Date.now() - slept) + " ms");
	ok("with the same tiddlers at the same place", await until(async() => await js(r, "$tw.wiki.getTiddlerList('$:/StoryList').join()") === "Note 5,Note 7,Note 9" && Math.abs(await js(r, "window.scrollY") - y) < 5, 3000) && (await sleep(1500), Math.abs(await js(r, "window.scrollY") - y) < 5), await js(r, "$tw.wiki.getTiddlerList('$:/StoryList').join() + ' ' + window.scrollY") + " was " + y);
	ok("and nothing to save", !await js(r, "document.body.classList.contains('tc-dirty')"));
	await add(r, "After", "sleep");
	await saveNow(r);
	ok("it still saves", await until(() => texts(file).After === "sleep", 4000));
	// A computer that stands still for a moment, and TiddlyWiki glides to the first tiddler only after that
	await js(r, "window.scrollTo(0, 0); 1");
	const held = care.inPage(r, "back", {story: "", y: 900});
	await js(r, "for(const t = Date.now() + 1200; Date.now() < t;); $tw.pageScroller.scrollIntoView(document.querySelector('.tc-tiddler-frame')); 1");
	await held;
	await sleep(1500);
	ok("a slow computer finds the place, too", await until(async() => { r.win.moveTop(); return Math.abs(await js(r, "window.scrollY") - 900) < 5; }, 1000), await js(r, "window.scrollY"));
	await until(() => care.sleep(r), 5000);
	await back("$tw.desktop.ask('open-at', " + JSON.stringify(r.url) + ", 'Note 9').then(() => 1)");
	const off = () => js(r, "Math.round([...document.querySelectorAll('.tc-tiddler-frame')].find(f => f.dataset.tiddlerTitle === 'Note 9').getBoundingClientRect().top)");
	// Nothing moves in a window that another one covers, as those of other tests do on Windows
	const seen = async() => { r.win.moveTop(); return Math.abs(await off()) < 60; };
	ok("a search result in a sleeping wiki comes into view", await until(seen, 4000) && (await sleep(1200), await until(seen, 1000)), await off());
	await js(r, "window.scrollTo(0, 900); 1");
	await until(() => care.sleep(r), 5000);
	const woken = care.wake(r);
	await until(() => r.isLive, 10000);
	r.win.hide();
	await sleep(1500);
	r.win.show();
	await woken;
	await sleep(1200);
	ok("one that is covered while it wakes finds its place later", await until(async() => { r.win.moveTop(); return Math.abs(await js(r, "window.scrollY") - 900) < 5; }, 2000), await js(r, "window.scrollY"));
	await until(() => care.sleep(r), 5000);
	await close(r);
	ok("a sleeping wiki can be closed", !recordOf(file));
	// A folder wiki lets go of its server, too
	fs.mkdirSync(dir);
	fs.writeFileSync(path.join(dir, "tiddlywiki.info"), '{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}');
	r = await open(dir);
	await add(r, "Leaf", "green");
	ok("a folder wiki sleeps", await until(() => care.sleep(r), 5000) && r.server.child.exitCode === 0);
	await care.live(r);
	ok("and wakes", await textIn(r, "Leaf") === "green");
	await close(r);
	// What a password protects must not be seen in a picture
	fs.copyFileSync(EMPTY, secret);
	r = await open(secret);
	await until(() => fs.existsSync(picture(r)), 6000);
	await js(r, "$tw.crypto.setPassword('x'); $tw.wiki.addTiddler({title: 'Hidden', text: 'x'}); 1");
	await saveNow(r);
	await until(() => /encryptedStoreArea/.test(fs.readFileSync(secret, "utf8")) && r.saves > 0);
	ok("an encrypted wiki does not sleep", !await care.sleep(r));
	await close(r);
	shell.openPaths([secret]);
	r = recordOf(secret);
	ok("and its picture has gone", !r.cover && !fs.existsSync(picture(r)));
	await until(() => js(r, "!!document.querySelector('.tc-password-wrapper')"), 6000);
	await sleep(2000);
	ok("for good", !fs.existsSync(picture(r)));
	r.win.destroy();
}

const fixture = v => path.join(FIX, "tw5-" + v + ".html");
const GROUPS = {
	look, wikilist, lifecycle, attachments, folder, windows, embeds, guard, history, find, rest,
	"tw5-old": async() => { for(const v of ["5.1.0", "5.1.11", "5.1.17", "5.1.22"]) { await tw5(v, fixture(v)); } },
	"tw5-new": async() => { for(const v of ["5.1.23", "5.2.7", "5.3.6"]) { await tw5(v, fixture(v)); } await tw5("current", EMPTY); },
	classic: async() => { for(const v of ["2.4.1", "2.6.5", "2.10.2"]) { await classic(v); } }
};
app.whenReady().then(async() => {
	await until(() => shell.state && (shell.family.size || shell.windows.size));
	try { await GROUPS[group](); } catch(e) { ok(group, false, e.stack); }
	console.log("DONE");
	app.exit(0);
});
