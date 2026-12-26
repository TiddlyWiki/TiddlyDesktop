/*
Golden wikis: open real files in the real app, change them the way a user's TiddlyWiki does, save, close,
open again, and compare. Run through run.js.
*/
"use strict";
const fs = require("fs"), path = require("path"), http = require("http"), electron = require("electron"), {app, BrowserWindow, dialog} = electron;
const group = process.argv.find(a => a.startsWith("--group=")).slice(8), WORK = process.env.TD_WORK, FIX = process.env.TD_FIXTURES;

// Dialogs would wait for a person. Record them and give the answer the test has set.
const asked = [], opened = [], answers = {close: 0};
dialog.showErrorBox = (...a) => { asked.push(a); };
dialog.showMessageBoxSync = (win, o) => { asked.push(["close", o.message]); return answers.close; };
dialog.showMessageBox = async(...a) => { asked.push(["box", a[a.length - 1].message]); return {response: 0}; };
electron.shell.openExternal = async url => { opened.push(url); };
electron.shell.showItemInFolder = file => { opened.push("show:" + file); };

const seed = (name, value) => { fs.mkdirSync(path.join(WORK, "data"), {recursive: true}); fs.writeFileSync(path.join(WORK, "data", name), value); };
if(group === "landing") {
	const {idOf} = require("../src/brain/registry"), wiki = path.join(WORK, "seeded.html");
	fs.copyFileSync(path.join(__dirname, "..", "resources", "empty.html"), wiki);
	seed("wikis.json", JSON.stringify({version: 1, wikis: [{id: idOf(wiki), path: wiki, title: "<img src=x onerror=\"window.pwned=1\">", kind: "tw5", opened: 1}]}));
	seed("ghost.html", "<div class=\"td-landing\"><span data-td-action=\"open\" data-td-id=\"" + idOf(wiki) + "\"><button id=\"ghost-row\">Seeded</button></span></div>");
	// Click in the ghost the moment it exists, long before TiddlyWiki is there
	app.on("web-contents-created", (e, contents) => contents.once("dom-ready", () => {
		if(contents.getURL().endsWith("landing.html")) { contents.executeJavaScript("window.early = {tw: !!(window.$tw && $tw.wiki), ghost: !!document.getElementById('ghost-row')}; document.getElementById('ghost-row') && document.getElementById('ghost-row').click()"); }
	}));
}
require("../src/main.js");
const shell = require("../src/shell");

const sleep = ms => new Promise(r => setTimeout(r, ms)), ok = (name, good, note) => console.log((good ? "PASS " : "FAIL ") + name + (note && !good ? "  [" + note + "]" : ""));
async function until(test, ms = 10000) {
	const end = Date.now() + ms;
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
	const record = [...shell.windows.values()].find(r => r.wiki.path === target);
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
	const r = await open(dir);
	ok("server code runs", fs.existsSync(inside));
	ok("server code may not write outside the wiki", !fs.existsSync(outside));
	ok("syncs through TiddlyWiki's own adaptor", await js(r, "!!$tw.syncadaptor && $tw.syncadaptor.name === 'tiddlyweb'"));
	ok("serves files/", await js(r, "fetch('files/a.txt').then(x => x.text())") === "attachment");
	const edit = title => js(r, "$tw.wiki.addTiddler(new $tw.Tiddler($tw.wiki.getCreationFields(), {title: '" + title + "', text: " + LIT + "}, $tw.wiki.getModificationFields())); 1");
	await edit("Notiz 日本");
	const file = path.join(dir, "tiddlers", "Notiz 日本.tid");
	ok("tiddler saved to disk", await until(() => fs.existsSync(file) && fs.readFileSync(file, "utf8").endsWith(TEXT), 8000));
	ok("knows it is saved", await until(() => js(r, "!$tw.syncer.isDirty()"), 5000));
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
	ok("files elsewhere do not", await js(r, "fetch('/%2e%2e/%2e%2e/etc/hostname').then(x => x.status)") === 404);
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
	ok("links go to the browser", await until(() => opened.includes("https://example.com/x") && opened.includes("https://example.com/y"), 3000) && r.win.webContents.getURL().startsWith("http-wiki:"));
	// prompt()
	const answer = js(r, "prompt('Name?', 'you')");
	const box = await until(() => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("prompt.html") && !w.webContents.isLoading()), 4000);
	if(box) { await box.webContents.executeJavaScript("document.querySelector('input').value += ' too'; document.querySelector('form').requestSubmit(); 1").catch(() => {}); }
	ok("prompt()", await Promise.race([answer, sleep(3000)]) === "you too");
	// Closing with unsaved changes. Chromium only honours the warning after a real key press or click.
	await js(r, "$tw.wiki.addTiddler({title: 'unsaved', text: 'x'}); 1");
	r.win.webContents.sendInputEvent({type: "mouseDown", x: 5, y: 5, button: "left", clickCount: 1});
	r.win.webContents.sendInputEvent({type: "mouseUp", x: 5, y: 5, button: "left", clickCount: 1});
	await sleep(400);
	r.win.close();
	ok("asks before losing changes", await until(() => asked.some(a => a[0] === "close"), 3000) && !r.win.isDestroyed());
	answers.close = 1;
	r.win.close();
	ok("closes when told to", await until(() => r.win.isDestroyed(), 3000));
	ok("damaged list is kept, not overwritten", (() => {
		const {Registry} = require("../src/brain/registry"), f = path.join(WORK, "list.json");
		fs.writeFileSync(f, "{broken");
		new Registry(f);
		return fs.readdirSync(WORK).some(x => x.startsWith("list.json.unreadable"));
	})());
}

async function landing() {
	const page = c => shell.landing.webContents.executeJavaScript(c);
	ok("real TiddlyWiki 5 on Node and the DOM", await until(() => page("!!($tw.node && $tw.browser && $tw.pageContainer && $tw.version)")));
	ok("the window keeps its name", shell.landing.getTitle() === "TiddlyDesktop", shell.landing.getTitle());
	ok("the ghost was up before TiddlyWiki", await page("window.early.ghost && !window.early.tw"));
	ok("a click in the ghost opens the wiki", await until(() => shell.windows.size === 1, 5000));
	ok("the ghost is gone", await page("!document.getElementById('td-ghost') && !!document.querySelector('.td-landing')"));
	ok("wiki titles are only text", await page("!window.pwned && !document.querySelector('.td-title img')"));
	const id = shell.registry.wikis[0].id, ghost = path.join(WORK, "data", "ghost.html");
	ok("the ghost follows the list", await until(() => fs.readFileSync(ghost, "utf8").includes("td-is-open"), 4000));
	ok("the title comes from the wiki", await until(() => page("document.querySelector('.td-title').textContent.includes('My TiddlyWiki')"), 8000), await page("document.querySelector('.td-title').textContent"));
	await page("document.querySelector('.td-quiet').click(); 1");
	const item = "[...document.querySelectorAll('.td-item')].find(b => /backups off/.test(b.textContent))";
	ok("row menu opens", await until(() => page("!!" + item), 2000), await page("document.querySelector('.td-row').outerHTML"));
	await page("(" + item + " || document.body).click(); 1");
	ok("menu: turn backups off", await until(() => shell.registry.get(id).backups === false, 2000));
	await page("$tw.wiki.addTiddler({title: '$:/temp/td/search', text: 'nothing like it'}); 1");
	ok("search", await until(() => page("!document.querySelector('.td-row') && /No wiki matches/.test(document.body.innerText)"), 2000));
	await page("$tw.wiki.deleteTiddler('$:/temp/td/search'); $tw.wiki.addTiddler({title: '$:/layout', text: ''}); 1");
	ok("the full TiddlyWiki interface is one switch away", await until(() => page("!!document.querySelector('.tc-sidebar-header')"), 3000));
	ok("own changes to the landing page are kept on disk", await until(() => fs.readdirSync(path.join(WORK, "data", "landing", "tiddlers")).some(f => /layout/.test(f)), 5000));
	ok("the list itself is not", !fs.readdirSync(path.join(WORK, "data", "landing", "tiddlers")).some(f => /temp/.test(f)));
	await page("$tw.wiki.addTiddler({title: '$:/layout', text: '$:/plugins/tiddlydesktop/landing/layout'}); $tw.rootWidget.dispatchEvent({type: 'td-action', param: 'remove', paramObject: {id: '" + id + "'}}); 1");
	ok("remove from list", await until(() => page("!document.querySelector('.td-row') && /Open a wiki/.test(document.body.innerText)"), 3000) && fs.existsSync(path.join(WORK, "seeded.html")));
}

const NEW = path.join(__dirname, "..", "resources", "empty.html"), fixture = v => path.join(FIX, "tw5-" + v + ".html");
const GROUPS = {
	landing, folder, windows,
	"tw5-old": async() => { for(const v of ["5.1.0", "5.1.11", "5.1.17", "5.1.22"]) { await tw5(v, fixture(v)); } },
	"tw5-new": async() => { for(const v of ["5.1.23", "5.2.7", "5.3.6"]) { await tw5(v, fixture(v)); } await tw5("current", NEW); },
	classic: async() => { for(const v of ["2.4.1", "2.6.5", "2.10.2"]) { await classic(v); } }
};
app.whenReady().then(async() => {
	await until(() => shell.registry && shell.landing);
	try { await GROUPS[group](); } catch(e) { ok(group, false, e.stack); }
	console.log("DONE");
	app.exit(0);
});
