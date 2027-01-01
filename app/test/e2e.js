/*
Golden wikis: open real files in the real app, change them the way a user's TiddlyWiki does, save, close,
open again, and compare. Run through run.js.
*/
"use strict";
const fs = require("fs"), path = require("path"), http = require("http"), {pathToFileURL} = require("url"), electron = require("electron"), {app, BrowserWindow, Menu, dialog} = electron;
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
electron.shell.openPath = async file => { opened.push("open:" + file); return answers.unknown || ""; };

const DATA = path.join(WORK, "data"), TIDDLERS = path.join(DATA, "user-config-tiddlywiki", "tiddlers"), EMPTY = path.join(__dirname, "..", "resources", "empty.html"), seeded = path.join(WORK, "seeded.html"),
	NASTY = "<img src=x onerror=\"window.pwned=1\">";
// The keychain of the system. Electron 32 has only the older way to ask it.
const keychain = {works: true, version: "v11"};
// The Touch ID of a Mac. real: what this computer says itself. answer: what comes of the next finger, or a promise of it.
const finger = {there: false, answer: true, reasons: [], real: null};
if(["passwords", "locked", "touch", "touch-two"].includes(group)) {
	const {systemPreferences} = electron;
	if(process.platform === "darwin") { finger.real = systemPreferences.canPromptTouchID(); }
	Object.assign(systemPreferences, {canPromptTouchID: () => finger.there, promptTouchID: async reason => { finger.reasons.push(reason); if(!await finger.answer) { throw new Error("Canceled by user."); } }});
	const turn = b => Buffer.from(b.map(x => x ^ 90)), seal = text => { if(!keychain.works) { throw new Error("locked"); } return Buffer.concat([Buffer.from(keychain.version), turn(Buffer.from(text))]); },
		open = bytes => { if(!keychain.works) { throw new Error("locked"); } return turn(bytes.subarray(3)).toString(); };
	Object.assign(electron.safeStorage, electron.safeStorage.encryptStringAsync ? {encryptStringAsync: async text => seal(text), decryptStringAsync: async bytes => ({result: open(bytes), shouldReEncrypt: false})} : {encryptString: seal, decryptString: open});
}
// GitHub, as far as the program asks it for newer versions
const releases = [];
if(group === "newer") {
	require("../package.json").releases = "somebody/program";
	electron.net.fetch = async url => { opened.push(url); return {ok: true, json: async() => releases}; };
}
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
	// As the file managers of Linux write it
	process.argv.push(pathToFileURL(seeded).href);
}
// Started by a link in another program
const COOKBOOK = path.join(WORK, "Kochbuch ü.html"), SECRET = path.join(WORK, "Secret.html");
if(group === "called") {
	fs.mkdirSync(TIDDLERS, {recursive: true});
	for(const file of [COOKBOOK, SECRET]) { fs.copyFileSync(EMPTY, file); }
	fs.writeFileSync(path.join(TIDDLERS, "a.tid"), "title: " + require("../src/brain/address").format("file", COOKBOOK) + "\ntags: wikilist wikifile\n\n");
	process.env.XDG_DATA_HOME = path.join(WORK, "share");
	process.argv.push("tiddlydesktop:Kochbuch%20%C3%BC.html#Pancakes%20%26%20more", SECRET);
}
// Two of them in a group that was folded the last time. The last one is in a group that is gone.
const GROUPED = ["Brot", "Suppe", "Tagebuch", "Reisen", "Ideen"].map(name => "wikifile://" + path.join(WORK, name + ".html"));
if(group === "groups") {
	fs.mkdirSync(TIDDLERS, {recursive: true});
	GROUPED.forEach((url, i) => {
		fs.copyFileSync(EMPTY, url.slice(11));
		fs.writeFileSync(path.join(TIDDLERS, i + ".tid"), "title: " + url + "\ntags: wikilist wikifile\n\n");
		fs.writeFileSync(path.join(TIDDLERS, i + "t.tid"), "title: $:/TiddlyDesktop/Config/title/" + url + "\n\n" + path.basename(url, ".html"));
		if(i < 2 || i === 4) { fs.writeFileSync(path.join(TIDDLERS, i + "g.tid"), "title: $:/TiddlyDesktop/Config/group/" + url + "\n\n$:/TiddlyDesktop-X/Group/" + (i < 2 ? "one" : "gone")); }
	});
	fs.writeFileSync(path.join(TIDDLERS, "o.tid"), "title: wikilist\nlist: " + GROUPED.map(url => "[[" + url + "]]").join(" ") + "\n\n");
	fs.writeFileSync(path.join(TIDDLERS, "g.tid"), "title: $:/TiddlyDesktop-X/Group/one\ntags: $:/tags/TiddlyDesktop-X/Group\ncaption: Küche\nfolded: yes\n\n");
}
// Two wikis that open at the start, and one that is not there any more
const DAILY = ["Täglich", "Auch", "Weg"].map(name => path.join(WORK, name + ".html"));
if(group === "start" || group === "start-alone") {
	fs.mkdirSync(TIDDLERS, {recursive: true});
	DAILY.forEach((file, i) => {
		const url = require("../src/brain/address").format("file", file);
		if(i < 2) { fs.copyFileSync(EMPTY, file); }
		fs.writeFileSync(path.join(TIDDLERS, i + ".tid"), "title: " + url + "\ntags: wikilist wikifile\n\n");
		fs.writeFileSync(path.join(TIDDLERS, i + "s.tid"), "title: $:/TiddlyDesktop/Config/open-at-start/" + url + "\n\nyes");
	});
	if(group === "start-alone") { fs.writeFileSync(path.join(TIDDLERS, "l.tid"), "title: $:/config/TiddlyDesktop-X/ListAtStart\n\nno"); }
	// As the last run has left it
	fs.writeFileSync(path.join(DATA, "state.json"), JSON.stringify({settings: {atStart: DAILY.map(file => ({path: file, url: require("../src/brain/address").format("file", file)})), own: {ListAtStart: group === "start-alone" ? "no" : "yes"}}}));
}
// What an earlier TiddlyDesktop 0.0.22 has left behind: its files, as it writes them. With a folder of its own for the data, it had it in "Default".
const OLD = path.join(DATA, "Default", "user-config-tiddlywiki"), oldWikis = ["Tagebuch ü #1", "zwei 100%", "bild"].map(name => "wikifile://" + path.join(WORK, name + ".html")), oldFolder = "wikifolder://" + path.join(WORK, "Notizen ü");
function writeEarlier(folder, tiddlers, info = {}) {
	fs.mkdirSync(path.join(folder, "tiddlers"), {recursive: true});
	fs.writeFileSync(path.join(folder, "tiddlywiki.info"), JSON.stringify({description: "TiddlyDesktop backstage user configuration wiki", plugins: ["tiddlywiki/filesystem", "tiddlywiki/tiddlydesktop"].concat(info.plugins || []), themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"].concat(info.themes || []), includeWikis: []}, null, 4));
	tiddlers.forEach(({text = "", ...fields}, i) => fs.writeFileSync(path.join(folder, "tiddlers", i + ".tid"), Object.entries(Object.assign({created: "20240101120000000", modified: "20240101120000000"}, fields)).map(([k, v]) => k + ": " + v + "\n").join("") + "\n" + text));
}
if(group === "earlier") {
	const CONFIG = "$:/TiddlyDesktop/Config/", [diary, two, picture] = oldWikis;
	for(const url of oldWikis) { fs.copyFileSync(EMPTY, url.slice(11)); }
	fs.mkdirSync(oldFolder.slice(13));
	writeEarlier(OLD, [
		...oldWikis.map(title => ({title, tags: "wikilist wikifile"})), {title: oldFolder, tags: "wikilist wikifolder"}, {title: "wikilist", list: [picture, oldFolder, two].map(t => "[[" + t + "]]").join(" ")},
		{title: CONFIG + "title/" + diary, text: "Mein Tagebuch"}, {title: CONFIG + "title/" + two, text: "The title from then"}, {title: CONFIG + "wiki-tags/" + diary, tags: "Privat [[Garten und Haus]]"}, {title: CONFIG + "disable-backups/" + two, text: "yes"},
		{title: CONFIG + "favicon/" + diary, type: "", text: "favicon.ico"}, {title: CONFIG + "favicon/" + picture, type: "image/svg+xml", text: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/>").toString("base64")},
		{title: "$:/palette", text: "$:/palettes/SolarizedDark"}, {title: "$:/language", text: "$:/languages/de-DE"}, {title: "$:/TiddlyDesktop/BackupPath", text: "./sicher/$filename$"}, {title: "WikiListWindow", "page-title": "Meine Wikis", text: "a window from then"},
		{title: "WikiListRow", text: "a row from then"}, {title: "$:/StoryList", list: "Weg"}, {title: "$:/state/tab", text: "gone"}, {title: "Eine Notiz", text: "Text"}, {title: "Meine Farben", tags: "$:/tags/Stylesheet", type: "text/css", text: ".td-toolbar { outline: 3px solid rgb(1, 2, 3); }"}
	]);
	// The second wiki is in our list already
	fs.mkdirSync(TIDDLERS, {recursive: true});
	fs.writeFileSync(path.join(TIDDLERS, "a.tid"), "title: " + two + "\ntags: wikilist wikifile\n\n");
	fs.writeFileSync(path.join(TIDDLERS, "b.tid"), "title: " + CONFIG + "title/" + two + "\n\nThe title here");
}
// Folders with plugins and an edition, in the environment of the program
const LIBRARY = path.join(WORK, "library ü");
if(group === "plugins") {
	const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(LIBRARY, file)), {recursive: true}); fs.writeFileSync(path.join(LIBRARY, file), text); };
	put("given/me/tool/plugin.info", JSON.stringify({title: "$:/plugins/me/tool", name: "Tool", description: "It is mine", version: "1.3", dependents: ["$:/plugins/me/base"]}));
	put("given/me/tool/shown.tid", "title: $:/plugins/me/tool/shown\ntags: $:/tags/PageTemplate\n\n<div id='tool-is-there'>1.3</div>");
	put("given/me/base/plugin.info", JSON.stringify({title: "$:/plugins/me/base", name: "Groundwork", description: "", version: "0.1.0"}));
	put("chosen/me/night/plugin.info", JSON.stringify({title: "$:/themes/me/night", name: "Night", "plugin-type": "theme", version: "1.0.0"}));
	put("editions/start/tiddlywiki.info", JSON.stringify({description: "To begin with", plugins: ["me/tool", "me/base"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}));
	put("editions/start/tiddlers/Hello.tid", "title: Hello\n\nWorld");
	process.env.TIDDLYWIKI_PLUGIN_PATH = path.join(LIBRARY, "given");
	process.env.TIDDLYWIKI_EDITION_PATH = path.join(LIBRARY, "editions");
}
// What is on the screen first
let first = null;
if(group === "languages") {
	app.on("web-contents-created", (e, contents) => contents.once("dom-ready", () => {
		if(contents.getURL().endsWith("wiki-list.html")) { contents.executeJavaScript("({tw: !!window.$tw, lang: document.documentElement.lang, text: document.getElementById('td-ghost').innerText})").then(r => { first = r; }, () => {}); }
	}));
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
const askPage = require("../src/ask-page");
// What the test is waiting for, so that one that gets stuck can say so
let doing = "";
const js = (r, code) => { doing = "asks " + path.basename(r.path || "a page") + ": " + code.slice(0, 160); return askPage(r.win.webContents, code); };
setTimeout(() => {
	const windows = [...shell.windows.values()].map(r => path.basename(r.path) + (r.win.isDestroyed() ? " destroyed" : " live " + r.isLive + ", watched " + r.watched + ", loading " + r.win.webContents.isLoadingMainFrame() + ", crashed " + r.win.webContents.isCrashed()));
	console.log("NOTE stuck: " + JSON.stringify({doing, windows, asked: asked.slice(-4)}));
}, 50000 * PATIENCE).unref();
const READY = {
	tw5: "!!(window.$tw && $tw.wiki && $tw.rootWidget && document.querySelector('.tc-page-container'))",
	classic: "!!(window.store && window.story && document.getElementById('sidebarOptions') && document.getElementById('sidebarOptions').childNodes.length)"
};
async function open(target) {
	doing = "opens " + target;
	shell.openPaths([target]);
	const record = [...shell.windows.values()].find(r => r.path === target);
	if(!record) { throw new Error("no window for " + target); }
	record.shown = record.win.isVisible();
	record.win.webContents.on("console-message", e => { if(e.level === "error") { console.log("NOTE console: " + e.message.slice(0, 300)); } });
	if(!await until(() => js(record, READY[record.kind === "classic" ? "classic" : "tw5"])) || !await until(() => record.watched || record.kind === "folder")) { throw new Error("did not start: " + target); }
	return record;
}
async function close(record) {
	const gone = new Promise(r => record.win.once("closed", () => r(true))), before = asked.length;
	doing = "closes " + record.path;
	record.win.close();
	if(!await Promise.race([gone, sleep(15000 * PATIENCE)])) {
		const dirty = await Promise.race([shell.care.inPage(record, "dirty").catch(e => e.message), sleep(2000)]);
		record.win.destroy();
		throw new Error("did not close: " + record.path + " " + JSON.stringify({dirty, asked: asked.slice(before), kept: kept().slice(0, 300)}));
	}
	doing = "waits for the server of " + record.path;
	if(record.server) { await record.server.stop(); }
	doing = "";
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
	ok("recovers when its server dies", await until(() => fs.existsSync(path.join(dir, "tiddlers", "After crash.tid")), 12000), JSON.stringify({up: again.server.up, hung: again.server.hung, exit: again.server.child.exitCode, log: again.server.log.slice(-400)}));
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
// The same with a click on the field and time to think, in which the menu around the field closes and the browser clears up
async function pickSlowly(contents, selector, files, meanwhile) {
	const d = contents.debugger;
	// There the app has a dialog of its own, see pick.js
	if(process.platform === "linux") {
		const {showOpenDialog} = dialog;
		let there = false;
		dialog.showOpenDialog = async() => {
			await meanwhile();
			d.attach("1.3");
			for(let i = 0; i < 3; i++) { await d.sendCommand("HeapProfiler.collectGarbage"); await sleep(50); }
			d.detach();
			there = true;
			return {filePaths: files};
		};
		await contents.executeJavaScript("document.querySelector(" + JSON.stringify(selector) + ").click()", true);
		const asked = await until(() => there, 4000);
		dialog.showOpenDialog = showOpenDialog;
		return asked ? "" : "no file was asked for";
	}
	d.attach("1.3");
	await d.sendCommand("Page.enable");
	await d.sendCommand("Page.setInterceptFileChooserDialog", {enabled: true});
	const asked = new Promise(done => d.on("message", (e, method, params) => { if(method === "Page.fileChooserOpened") { done(params.backendNodeId); } }));
	await d.sendCommand("Runtime.evaluate", {expression: "document.querySelector(" + JSON.stringify(selector) + ").click()", userGesture: true});
	const field = await Promise.race([asked, sleep(3000)]);
	await meanwhile();
	for(let i = 0; i < 3; i++) { await d.sendCommand("HeapProfiler.collectGarbage"); await sleep(50); }
	const error = field ? await d.sendCommand("DOM.setFileInputFiles", {backendNodeId: field, files}).then(() => "", e => e.message) : "no file was asked for";
	await d.sendCommand("Page.setInterceptFileChooserDialog", {enabled: false});
	d.removeAllListeners("message");
	d.detach();
	return error;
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
	// TiddlyWiki has changed how it builds these entries before, and then two areas lit up inside each other
	const inset = "[...document.querySelectorAll('.tc-table-of-contents li')].map(li => { const a = li.querySelector('a').getBoundingClientRect(), w = li.getBoundingClientRect(); return Math.round(Math.max(w.width - a.width, w.height - a.height)); })";
	ok("every entry of the settings is one area, up to its frame", await sees(settings, inset + ".every(n => n <= 2) && " + inset + ".length > 4"), await win("backstage://" + settings).webContents.executeJavaScript(inset + ".join()"));
	await sees(settings, "{ const s = [...document.querySelectorAll('.td-setting select')].find(e => e.value.startsWith('$:/palettes/')); s.value = '$:/palettes/Vanilla'; s.dispatchEvent(new Event('change', {bubbles: true})); 1 }");
	ok("the palette can be chosen in the settings", await until(async() => (await seen())[0] === "rgb(244, 244, 244)"), (await seen())[0]);
	win("backstage://" + settings).close();
	// The line below the name of a wiki has the buttons beside it. It once went on below them, when a wiki was synced with two devices.
	const far = "wikifile:///home/somebody/Documents/Wikis/Everything about the garden/Garden.html", link = n => ({title: "$:/temp/TiddlyDesktop-X/sync-link/" + n, n: String(n), wiki: far, device: "d" + n, name: "Work computer " + n, short: "synced with Work computer " + n, state: "here", waiting: n === 3 ? "2" : "0", decide: "2 tiddlers to decide", asked: "no"});
	await set({title: far, tags: "wikilist wikifile", text: ""});
	const outside = "((l, b) => l.children.length > 3 ? [...l.children].map(e => e.getBoundingClientRect()).filter(q => q.width && (q.right > b.right + 1 || q.left < b.left - 15)).length : 'not there')(...(l => [l, l.getBoundingClientRect()])(" + rowOf("garden") + ".querySelector('.td-wiki-where')))";
	const list = win("backstage://WikiListWindow"), [width, height] = list.getContentSize();
	// The real sync says once, a moment after the start, that there is none
	await until(async() => { for(const n of [1, 2, 3]) { await set(link(n)); } await sleep(300); return await page(outside) !== "not there"; });
	for(const wide of [1200, 980, 700, 430]) {
		list.setContentSize(wide, height);
		await until(() => page("Math.abs(innerWidth - " + wide + ") < 3"), 3000);
		ok("what a wiki is synced with stays beside its buttons, at " + wide, await until(async() => await page(outside) === 0, 3000), String(await page(outside)));
	}
	list.setContentSize(width, height);
}

async function wikilist() {
	await until(() => shell.ready);
	const url = "wikifile://" + seeded, row = u => "[...document.querySelectorAll('.td-wikilist-item')].find(r => r.querySelector('.td-wiki-url').textContent.trim() === " + JSON.stringify(u) + ")",
		click = (u, button) => page("(" + row(u) + ").querySelector('.td-wikilist-button-" + button + "').click(); 1");
	ok("the backstage window boots TiddlyWiki, hidden, on Node and the DOM", await back("!!($tw.node && $tw.browser && $tw.version)") && !win("backstage").isVisible());
	ok("the plugin is the original", await back("$tw.wiki.getTiddlerText('WikiListRow') === null || !!$tw.wiki.getTiddler('$:/plugins/tiddlywiki/tiddlydesktop')") && same(path.join(__dirname, "..", "plugins", "tiddlydesktop"), path.join(__dirname, "..", "resources", "plugins", "tiddlywiki", "tiddlydesktop")));
	ok("the ghost was up before TiddlyWiki", await page("window.early.ghost && !window.early.tw"));
	ok("a click in the ghost opens the wiki", await until(() => shell.windows.size === 1, 5000));
	ok("what was typed into the ghost is not lost", await until(() => page("!document.getElementById('td-ghost') && document.querySelector('.td-search input').value === 'typed early'"), 3000));
	await page("{const i = document.querySelector('.td-search input'); i.value = ''; i.dispatchEvent(new Event('input')); 1}");
	ok("search", await until(() => page("!!" + row(url)), 3000));
	ok("the window has its original title, with the name of this program", await until(() => win(LIST).getTitle() === "TiddlyDesktop X – Main", 2000), win(LIST).getTitle());
	ok("wiki titles are only text", await page("!window.pwned && !document.querySelector('.td-wiki-title img')"));
	ok("the title comes from the wiki", await until(() => page("(" + row(url) + ").querySelector('.td-wiki-title').textContent.includes('My TiddlyWiki')"), 8000));
	{
		const look = text => page("{const i = document.querySelector('.td-search input'); i.value = " + JSON.stringify(text) + "; i.dispatchEvent(new Event('input')); 1}"), names = () => page("[...document.querySelectorAll('.td-wikilist-item .td-wiki-title')].map(e => e.textContent.trim()).join()");
		await back("for(const [url, name] of [[" + JSON.stringify(url) + ", 'Quitten eins'], ['wikifile:///gone/Gone.html', 'Quitten zwei']]) { $tw.wiki.addTiddler({title: '$:/TiddlyDesktop/Config/title/' + url, text: name}); } 1");
		await look("Quitten");
		ok("a search finds no wiki that was taken off the list", await until(async() => await names() === "Quitten eins", 3000), await names());
		await look("");
		await until(() => page("!!" + row(url)), 3000);
		await back("$tw.wiki.addTiddler({title: '$:/TiddlyDesktop/Config/title/' + " + JSON.stringify(url) + ", text: 'My TiddlyWiki'}); $tw.wiki.deleteTiddler('$:/TiddlyDesktop/Config/title/wikifile:///gone/Gone.html'); 1");
	}
	const first = recordOf(seeded);
	await until(() => js(first, READY.tw5));
	await js(first, "{const l = document.getElementById('faviconLink') || document.head.appendChild(Object.assign(document.createElement('link'), {rel: 'icon'})); l.href = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='; 1}");
	ok("so does the icon", await until(() => page("((" + row(url) + ").querySelector('.td-wikilist-thumbnail img') || {}).src.startsWith('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB')"), 4000));
	ok("the ghost follows the list", await until(() => /iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB/.test(fs.readFileSync(path.join(DATA, "wiki-list.ghost.html"), "utf8")), 4000));

	// Adding wikis, the way File.path makes possible
	const one = path.join(WORK, "Eins ü #1.html"), slow = path.join(WORK, "langsam.html"), two = path.join(WORK, "zwei 100%.html"), three = path.join(WORK, "drei.html"), folder = path.join(WORK, "Ordner ü");
	fs.copyFileSync(EMPTY, one);
	fs.copyFileSync(EMPTY, slow);
	fs.copyFileSync(EMPTY, two);
	fs.copyFileSync(EMPTY, three);
	fs.mkdirSync(folder);
	fs.writeFileSync(path.join(folder, "tiddlywiki.info"), '{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}');
	const add = () => page("document.querySelector('.td-add-wiki-dropdown') || [...document.querySelectorAll('.td-toolbar button')].find(b => b.textContent.trim() === 'Add wiki').click(); 1").then(() => until(() => page("document.querySelectorAll('.td-add-wiki-dropdown input[type=file]').length === 2"), 2000)),
		addClosed = () => until(async() => !await page("!!document.querySelector('.td-add-wiki-dropdown')"), 2000);
	ok("one button adds a file or a folder", await add() && await page("[...document.querySelectorAll('.td-toolbar-item > button, .td-toolbar-item > .td-file-input-wrapper > button')].map(b => b.textContent.trim()).join()") === "Add wiki,Create new wiki,Settings,Help,Backstage");
	await pick(win(LIST).webContents, ".td-add-wiki-dropdown input[type=file]:not([nwdirectory])", [one]);
	ok("Add wiki file", await until(() => recordOf(one) && page("!!" + row("wikifile://" + one)), 4000));
	await add();
	const lost = await pickSlowly(win(LIST).webContents, ".td-add-wiki-dropdown input[type=file]:not([nwdirectory])", [slow], addClosed);
	ok("also when choosing it takes a while", !lost && await until(() => recordOf(slow) && page("!!" + row("wikifile://" + slow)), 4000), lost);
	const middle = selector => page("(b => [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)])(document.querySelector('" + selector + "').getBoundingClientRect())");
	await drop(win(LIST).webContents, ...await middle(".td-logo"), [two]);
	ok("dropping a file on the page", await until(() => recordOf(two) && page("!!" + row("wikifile://" + two)), 4000));
	await page("document.querySelector('.tc-droplink').scrollTop = 0; 1");
	await drop(win(LIST).webContents, ...await middle(".td-wiki-url"), [three]);
	ok("dropping a file on a wiki in the list", await until(() => recordOf(three) && page("!!" + row("wikifile://" + three)), 4000));
	ok("leaves no trace in the list's order", await back("!($tw.wiki.getTiddler('wikilist') && $tw.wiki.getTiddler('wikilist').fields.list || []).some(t => !/^wiki(file|folder):/.test(t))") && await page("!document.querySelector('.tc-dragover')"));
	dialog.showOpenDialog = async() => ({filePaths: [folder]});
	await add();
	await page("document.querySelector('input[nwdirectory]').click(); 1");
	ok("Add wiki folder", await until(() => recordOf(folder) && page("!!" + row("wikifolder://" + folder)), 4000));
	ok("and its menu closes", await addClosed());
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

	// The tags of a wiki, with the pointer and the keyboard. The buttons beside the field must not move or go away when one of them is pressed.
	{
		const c = win(LIST).webContents, tagsOf = u => back("($tw.wiki.getTiddler('$:/TiddlyDesktop/Config/wiki-tags/' + " + JSON.stringify(u) + ") || {fields: {}}).fields.tags || []"), field = "(" + row(url) + ").querySelector('.tc-edit-add-tag')",
			at = what => page("(b => [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)])((" + what + ").getBoundingClientRect())"),
			press = async what => {
				// TiddlyWiki makes the buttons anew after each letter. If that happens while one of them is held down, the click is lost.
				await until(() => back("!$tw.wiki.eventsTriggered"), 5000);
				await until(() => page("!document.getAnimations().length"), 1500);
				let [x, y] = await at(what);
				c.sendInputEvent({type: "mouseMove", x, y});
				await sleep(60);
				c.sendInputEvent({type: "mouseDown", x, y, button: "left", clickCount: 1});
				await sleep(120);
				c.sendInputEvent({type: "mouseUp", x, y, button: "left", clickCount: 1});
				await sleep(60);
			},
			type = async text => { for(const keyCode of text) { c.sendInputEvent({type: "char", keyCode}); } return until(() => page(field + ".querySelector('input').value === " + JSON.stringify(text)), 2000); },
			arrow = field + ".querySelector('.tc-btn-dropdown:not(.tc-small-gap)')", seesArrow = () => page("getComputedStyle(" + arrow + ").display !== 'none'"), offers = () => page("[...(" + field + ").querySelectorAll('.tc-block-dropdown .tc-tag-label')].map(e => e.textContent.trim()).join()");
		// Another window may be in front, and then no field has the cursor
		c.debugger.attach("1.3");
		await c.debugger.sendCommand("Emulation.setFocusEmulationEnabled", {enabled: true});
		await page("(" + row(url) + ").scrollIntoView({block: 'center'}); 1");
		const TAGS = "$:/TiddlyDesktop/Config/wiki-tags/", cloud = () => page("[...document.querySelectorAll('.td-tags .tc-tag-label')].map(e => e.textContent.trim()).join()");
		await back("$tw.wiki.addTiddler({title: '" + TAGS + "a', tags: ['Zebra', 'birne']}); $tw.wiki.addTiddler({title: '" + TAGS + "b', tags: ['Ärmel', 'Zebra', 'Apfel']}); 1");
		ok("the tags below the search field are in the order of their names", await until(async() => await cloud() === "Apfel,Ärmel,birne,Zebra", 2000), await cloud());
		// Coloured as TiddlyWiki colours them everywhere: by the tiddler of that name, with a text that can be read on it
		const colours = (name, where = ".td-tags") => page("(e => { if(!e) { return ''; } const s = getComputedStyle(e); return [s.backgroundColor, s.color, s.fill].join(' ').replace(/rgb/g, ''); })([...document.querySelectorAll('" + where + " .tc-tag-label')].find(e => e.textContent.trim() === '" + name + "'))"),
			coloured = async(what, name, wanted, where) => ok(what, await until(async() => await colours(name, where) === wanted, 2000), await colours(name, where));
		await coloured("a tag without a tiddler has the colour of the palette", "Apfel", "(238, 204, 102) (51, 51, 51) (51, 51, 51)");
		await back("$tw.wiki.addTiddler({title: 'Zebra', color: '#102040'}); $tw.wiki.addTiddler({title: 'Ärmel', color: 'lightyellow'}); $tw.wiki.addTiddler({title: 'birne', text: 'no colour'}); 1");
		await coloured("a tag with a tiddler has the colour of that, and a light text on a dark one", "Zebra", "(16, 32, 64) (255, 255, 255) (255, 255, 255)");
		await coloured("and a dark text on a light one", "Ärmel", "(255, 255, 224) (51, 51, 51) (51, 51, 51)");
		await coloured("without a colour it stays as it is", "birne", "(238, 204, 102) (51, 51, 51) (51, 51, 51)");
		await back("$tw.wiki.addTiddler({title: '$:/TiddlyDesktop/Config/wiki-tags/' + " + JSON.stringify(url) + ", tags: ['Zebra']}); 1");
		await coloured("the same as at the entry of a wiki", "Zebra", "(16, 32, 64) (255, 255, 255) (255, 255, 255)", ".td-wikilist .tc-edit-tags");
		await back("$tw.wiki.addTiddler({title: 'Zebra', color: '#f0f0f0'}); $tw.wiki.addTiddler({title: 'probe-palette', type: 'application/x-tiddler-dictionary', text: 'foreground: #eeeeee\\nbackground: #222222\\ntag-background: #553300'}); $tw.wiki.addTiddler({title: '$:/palette', text: 'probe-palette'}); 1");
		await coloured("another colour is there at once, and in a dark palette the text is its dark one", "Zebra", "(240, 240, 240) (34, 34, 34) (34, 34, 34)");
		await coloured("there the others are light on dark", "Apfel", "(85, 51, 0) (238, 238, 238) (238, 238, 238)");
		await back("for(const t of ['Zebra', 'Ärmel', 'birne', 'probe-palette', '$:/palette', '$:/TiddlyDesktop/Config/wiki-tags/' + " + JSON.stringify(url) + "]) { $tw.wiki.deleteTiddler(t); } 1");
		await back("for(const t of ['a', 'b']) { $tw.wiki.deleteTiddler('" + TAGS + "' + t); } 1");
		ok("without tags in the list there is no arrow to choose one", !await seesArrow());
		await back("$tw.wiki.addTiddler({title: '$:/TiddlyDesktop/Config/wiki-tags/wikifile://" + JSON.stringify(three).slice(1, -1) + "', tags: ['Garten', 'Arbeit']}); 1");
		ok("the arrow is there before anybody types", await until(seesArrow, 2000));
		const gap = await page("(" + arrow + ").getBoundingClientRect().left - (" + field + ").querySelector('input').getBoundingClientRect().right");
		ok("with a space before it", gap >= 4 && gap <= 12, gap);
		await press(arrow);
		ok("it offers the tags of the other wikis, and none of ours", await until(async() => await offers() === "Arbeit,Garten", 2000), await offers());
		await press(field + ".querySelector('.tc-block-dropdown .tc-tag-label')");
		ok("one of them is chosen", await until(async() => (await tagsOf(url)).join() === "Arbeit", 2000), await tagsOf(url));
		await press(field + ".querySelector('input')");
		ok("while the list is open because somebody types, the arrow is gone", await until(async() => await offers() === "Garten" && !await seesArrow(), 2000), await offers());
		await type("Neu ü");
		await press(field + ".querySelector('.tc-add-tag-button button')");
		ok("a new one, with the button", await until(async() => (await tagsOf(url)).join() === "Arbeit,Neu ü", 2000), await tagsOf(url));
		await press(field + ".querySelector('input')");
		await type("Nicht");
		await press(field + ".querySelector('.tc-small-gap.tc-btn-dropdown')");
		ok("what was typed can be cleared", await until(() => page("(" + field + ").querySelector('input').value === ''"), 2000) && (await tagsOf(url)).length === 2);
		await press("document.querySelector('.td-logo')");
		await press("(" + row(url) + ").querySelector('.tc-edit-tags .tc-remove-tag-button')");
		ok("and a tag removed", await until(async() => (await tagsOf(url)).join() === "Neu ü", 2000), await tagsOf(url));
		c.debugger.detach();
	}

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
	const settings = code => win(SETTINGS).webContents.executeJavaScript(code), checked = () => [electron.session.defaultSession, recordOf(first.path).win.webContents.session].map(ses => ses.isSpellCheckerEnabled()).join();
	ok("spelling is checked", checked() === "true,true", checked());
	await settings("[...document.querySelectorAll('a')].find(a => a.textContent.trim() === 'Writing').click(); 1");
	const spelling = "[...document.querySelectorAll('label')].find(l => l.textContent.trim() === 'Check spelling')";
	await until(() => settings("!!" + spelling));
	await settings(spelling + ".querySelector('input').click(); 1");
	ok("until somebody does not want it, in open wikis as well", await until(() => checked() === "false,false", 3000), checked());
	ok("and in those that are opened later", !(await open(one)).win.webContents.session.isSpellCheckerEnabled());
	recordOf(one).win.close();
	await until(() => !recordOf(one), 2000);
	await settings(spelling + ".querySelector('input').click(); 1");
	ok("it can come back", await until(() => checked() === "true,true", 3000), checked());
	await press("Help");
	ok("Help", await until(() => shell.family.has("backstage://$:/TiddlyDesktop/Help") && win("backstage://$:/TiddlyDesktop/Help").webContents.executeJavaScript("/Introduction/.test(document.body.innerText)"), 4000));
	const help = code => win("backstage://$:/TiddlyDesktop/Help").webContents.executeJavaScript("(t => " + code + ")(document.querySelector('.tc-tabbed-table-of-contents-content'))"), chosen = "document.querySelector('.tc-tabbed-table-of-contents .toc-item-selected').textContent.trim()";
	ok("it starts with the introduction", await until(() => help("!!t.querySelector('iframe[src*=youtube]')"), 2000) && await help(chosen) === "Introduction", await help("t.innerText"));
	await help("[...document.querySelectorAll('.tc-tabbed-table-of-contents .tc-table-of-contents a')].find(a => a.textContent.trim() === 'Internals').click()");
	ok("and goes on to another topic", await until(() => help("!t.querySelector('iframe') && t.innerText.length > 100"), 2000) && await help(chosen) === "Internals", await help("t.innerText"));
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

// Everything in the language of the backstage wiki, from the first moment on. This group starts on a computer that is set to German.
async function languages() {
	// On a Mac, the program's own menu comes before the others
	const tray = () => shell.tray ? shell.tray.menu.items.map(i => i.label).join() : "", menu = () => Menu.getApplicationMenu().items.slice(process.platform === "darwin" ? 1 : 0).map(i => i.label).join();
	ok("the first menu speaks it", await until(() => Menu.getApplicationMenu(), 5000) && menu().startsWith("Datei,Bearbeiten,Ansicht"), menu());
	await until(() => shell.ready && win(LIST));
	ok("the first picture as well, before TiddlyWiki is there", first && !first.tw && first.lang === "de-DE" && /Neues Wiki erstellen/.test(first.text), JSON.stringify(first));
	const bar = () => page("document.querySelector('.td-toolbar').innerText.replace(/\\s+/g, ' ').trim()"), html = () => page("document.documentElement.lang + ' ' + document.documentElement.dir");
	const choose = name => back("$tw.wiki.addTiddler({title: '$:/language', text: '$:/languages/" + name + "'}); 1"), GERMAN = "Wiki hinzufügen Neues Wiki erstellen Einstellungen Hilfe Backstage", BRITISH = "Add wiki Create new wiki Settings Help Backstage";
	ok("the wiki list", await until(async() => await bar() === GERMAN), await bar());
	ok("a screen reader knows which", await html() === "de-DE ltr", await html());
	ok("the choice is made in the backstage wiki", await back("$tw.wiki.getTiddlerText('$:/language')") === "$:/languages/de-DE");
	ok("which is in it itself", await back("$tw.wiki.getTiddlerText('$:/language/ControlPanel/Palette/Editor/Clone/Caption')") === "Palette klonen");
	ok("TiddlyWiki's languages are there to choose, and only one of them is filled in", await back("$tw.wiki.filterTiddlers('[plugin-type[language]]').length") > 30 && await back("$tw.wiki.filterTiddlers('[plugin-type[language]]').filter(t => $tw.wiki.getTiddlerText(t).length > 100).join()") === "$:/languages/de-DE");
	ok("the choice is on the disk", await until(() => onDisk("$:/languages/de-DE"), 5000));
	const S = "$:/TiddlyDesktop/Settings";
	await page("[...document.querySelectorAll('.td-toolbar button')].find(b => b.textContent.trim() === 'Einstellungen').click(); 1");
	ok("the settings", await sees(S, "/Sicherungen/.test(document.body.innerText) && document.documentElement.lang === 'de-DE'"));
	ok("and their title", await until(() => win("backstage://" + S).getTitle() === "TiddlyDesktop-X-Einstellungen", 2000), win("backstage://" + S).getTitle());
	ok("the menu of the tray icon", await until(() => /Einstellungen/.test(tray()), 3000), tray());
	await sees(S, "[...document.querySelectorAll('.tc-table-of-contents a')].find(a => a.textContent.trim() === 'Aussehen').click() || 1");
	await sees(S, "{ const s = [...document.querySelectorAll('.td-setting select')].find(e => e.value.startsWith('$:/languages/')); s.value = '$:/languages/en-GB'; s.dispatchEvent(new Event('change', {bubbles: true})); 1 }");
	ok("another one can be chosen there, and everything follows", await until(async() => await bar() === BRITISH && await html() === "en-GB ltr"), await bar());
	ok("the menus, too", await until(() => menu().startsWith("File,Edit,View") && /Settings/.test(tray()), 2000), menu() + " " + tray());
	ok("and the open settings", await sees(S, "/Backups/.test(document.body.innerText) && !/Sicherungen/.test(document.body.innerText)"));
	await choose("he-IL");
	ok("Hebrew goes from right to left", await until(async() => await html() === "he-IL rtl"), await html());
	await back("$tw.wiki.addTiddler({title: '$:/temp/setings/toc/selectedTiddler', text: '$:/TiddlyDesktop/Settings/Earlier'}); 1");
	ok("but not a command in it", await sees(S, "{ const c = [...document.querySelectorAll('code')].find(c => c.textContent === '--user-data-dir'); !!c && getComputedStyle(c).direction === 'ltr' && getComputedStyle(c).unicodeBidi === 'isolate' }"));
	// A menu begins at its own end of its button, and takes the whole width where there is no room for that
	const usual = win(LIST).getContentSize(), menus = "document.querySelectorAll('.td-toolbar .tc-drop-down')", outside = [];
	for(const [name, look] of [["fr-FR", "original"], ["fr-FR", "automatic"], ["he-IL", "original"], ["he-IL", "automatic"]]) {
		await choose(name);
		await back("$tw.wiki.addTiddler({title: '$:/config/TiddlyDesktop-X/Look', text: '" + look + "'}); 1");
		await until(async() => await page("getComputedStyle(document.querySelector('.td-toolbar')).display === 'flex'") === (look !== "original"), 3000);
		await until(async() => (await html()).startsWith(name));
		for(const width of [980, 430]) {
			win(LIST).setContentSize(width, usual[1]);
			await until(() => page("Math.abs(innerWidth - " + width + ") < 3"), 2000);
			for(const n of [0, 1]) {
				await page("document.querySelectorAll('.td-toolbar-item > button.td-button')[" + n + "].click(); 1");
				if(!await until(() => page(menus + ".length === 1 && (b => b.left >= 0 && b.right <= innerWidth && b.width > 250)(" + menus + "[0].getBoundingClientRect())"), 2000)) { outside.push(name + " " + look + " " + width + " menu " + n); }
				await page("document.body.click(); 1");
				await until(() => page(menus + ".length === 0"), 2000);
			}
		}
	}
	win(LIST).setContentSize(...usual);
	ok("the menus stay inside the window, in both directions and when it is narrow", !outside.length, outside.join(", "));
	ok("where the logo is at the right", await until(() => page("document.querySelector('.td-logo').getBoundingClientRect().left > innerWidth / 2"), 2000));
	ok("and everything in the bar has a text", await until(async() => { const now = await bar(); return now.length > 10 && !/TiddlyDesktop\/|undefined/.test(now); }), await bar());
	// Languages that say only what is different from another one
	await choose("de-AT");
	ok("Austria has the German texts", await until(async() => await bar() === GERMAN), await bar());
	await back("$tw.wiki.addTiddler({title: '$:/language/TiddlyDesktop/Toolbar/Help', text: 'Zu Hilfe'}); 1");
	ok("a text can be corrected", await until(async() => /Zu Hilfe/.test(await bar()), 3000), await bar());
	await back("$tw.wiki.deleteTiddler('$:/language/TiddlyDesktop/Toolbar/Help'); 1");
	ok("and taken back", await until(async() => await bar() === GERMAN, 3000), await bar());
	// A language somebody has made, like one that is dropped into the backstage window
	await back("$tw.wiki.addTiddler({title: '$:/languages/tlh', name: 'tlh', type: 'application/json', 'plugin-type': 'language', description: 'Klingon', text: JSON.stringify({tiddlers: {'$:/language/TiddlyDesktop/Toolbar/Help': {title: '$:/language/TiddlyDesktop/Toolbar/Help', text: 'QaH'}, '$:/language/TiddlyDesktop/App/Menu/File': {title: '$:/language/TiddlyDesktop/App/Menu/File', text: 'teywI'}}})}); 1");
	await choose("tlh");
	ok("a language that is added works like ours", await until(async() => await bar() === BRITISH.replace("Help", "QaH")), await bar());
	ok("in the menus as well", await until(() => menu().startsWith("teywI,Edit"), 2000), menu());
	await until(() => onDisk("title: $:/languages/tlh"), 5000);
	// A newer German from the plugin library, and back to ours
	await back("$tw.wiki.addTiddler({title: '$:/languages/de-DE', name: 'de-DE', type: 'application/json', 'plugin-type': 'language', description: 'Neuer', version: '99.0.0', text: JSON.stringify({tiddlers: {'$:/language/Search/Search': {title: '$:/language/Search/Search', text: 'suche!'}}})}); 1");
	await choose("de-DE");
	ok("a newer version of a language keeps our texts", await until(async() => await bar() === GERMAN && await back("$tw.wiki.getTiddlerText('$:/language/Search/Search')") === "suche!"), await bar());
	await back("$tw.wiki.deleteTiddler('$:/languages/de-DE'); 1");
	ok("without it, ours is back", await until(() => back("$tw.wiki.getTiddler('$:/languages/de-DE').fields.description !== 'Neuer' && $tw.wiki.getTiddlerText('$:/languages/de-DE').length > 1000"), 3000) && await until(async() => await bar() === GERMAN, 3000), await bar());
	ok("the program remembers it for its next start", await until(() => shell.state.data.language && shell.state.data.language.tag === "de-DE" && Object.keys(shell.state.data.language.texts).length > 50, 3000));
	ok("so does the picture of the list", await until(() => { const ghost = fs.readFileSync(path.join(DATA, "wiki-list.ghost.html"), "utf8"); return ghost.includes("lang=\"de-DE\"") && ghost.includes("Neues Wiki erstellen"); }, 6000));
	await sleep(1500);
	const saved = fs.readdirSync(TIDDLERS).map(f => /^title: (.*)$/m.exec(fs.readFileSync(path.join(TIDDLERS, f), "utf8"))).filter(Boolean).map(m => m[1]), size = fs.readdirSync(TIDDLERS).reduce((n, f) => n + fs.statSync(path.join(TIDDLERS, f)).size, 0);
	ok("nothing but the choice and what the user has added is in the user's folder", !saved.some(t => /texts$|^\$:\/languages\/(?!tlh)|language\/TiddlyDesktop/.test(t)) && size < 20000, saved.join() + " " + size);
	ok("no question and no error came up", asked.length === 0, JSON.stringify(asked));
	// The one question that the system itself shows
	const file = path.join(WORK, "Frage.html");
	fs.copyFileSync(EMPTY, file);
	const r = await open(file), closing = [];
	await add(r, "Neu", "x");
	await until(() => js(r, "$tw.saverHandler.isDirty()"));
	dialog.showMessageBoxSync = (w, o) => { closing.push([o.message, o.detail, ...o.buttons].join("|")); return closing.length - 1; };
	r.win.close();
	const question = "|Wenn du es jetzt schließt, gehen sie verloren.|Offen lassen|Ohne Speichern schließen";
	ok("the question about unsaved changes speaks German, too", await until(() => closing.length === 1, 5000) && /^„.+“ hat ungespeicherte Änderungen\.\|/.test(closing[0]) && closing[0].endsWith(question) && !r.win.isDestroyed(), closing[0]);
	await close(r);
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
	ok("the tray has its menu", await until(() => shell.tray, 3000) && shell.tray.menu.items.map(i => i.type === "separator" ? "-" : i.label).join("|") === "TiddlyDesktop X v" + app.getVersion() + "|Wiki List|Search|New Note|Settings|-|Help|-|Quit");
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

// Where the dialogs for files begin. Only on Linux, as the others have that from the system.
async function choosing() {
	const file = path.join(WORK, "Wiki.html"), far = path.join(WORK, "weit", "weg ü"), near = path.join(WORK, "nah"), wikis = path.join(WORK, "Wikis"), seen = [], one = path.join(far, "eins.txt"), two = path.join(far, "zwei.json"), three = path.join(near, "drei.txt");
	fs.copyFileSync(EMPTY, file);
	for(const dir of [far, near, wikis]) { fs.mkdirSync(dir, {recursive: true}); }
	for(const f of [one, two, three]) { fs.writeFileSync(f, f.endsWith("json") ? "[]" : "Inhalt von " + path.basename(f)); }
	fs.copyFileSync(EMPTY, path.join(wikis, "Neu.html"));
	let answer = [];
	dialog.showOpenDialog = async(...args) => { seen.push(args.pop()); await sleep(100); return {canceled: !answer.length, filePaths: answer}; };
	const r = await open(file), click = async(selector, ...files) => {
		const before = seen.length;
		answer = files;
		await js(r, "window.got = null; 1");
		await r.win.webContents.executeJavaScript("document.querySelector(" + JSON.stringify(selector) + ").click()", true);
		await until(async() => seen.length > before && await js(r, "!!window.got"), 4000);
		return js(r, "window.got");
	};
	await js(r, `{
		const box = document.createElement("div");
		box.innerHTML = "<input type=file id=plain><input type=file id=some multiple accept='.tid, image/*'><label id=label>x<input type=file accept='.xyz,application/x-unknown'></label>";
		document.body.appendChild(box);
		for(const i of box.querySelectorAll("input")) {
			i.addEventListener("change", async() => { const f = [...i.files]; window.got = ["change", f.map(x => x.path), await Promise.all(f.map(x => x.text()))]; });
			i.addEventListener("cancel", () => { window.got = ["cancel", i.files.length]; });
		}
	} 1`);
	let got = await click("#plain", one);
	ok("a wiki gets the file, its path and what is in it", JSON.stringify(got) === JSON.stringify(["change", [one], ["Inhalt von eins.txt"]]), JSON.stringify(got));
	ok("the first time, the system decides where the dialog begins", seen.length === 1 && !seen[0].defaultPath && seen[0].properties.join() === "openFile" && !seen[0].filters.length, JSON.stringify(seen));
	got = await click("#some", two, three);
	ok("then it is where one was last", seen[1].defaultPath === far, JSON.stringify(seen[1]));
	ok("several files, and of the kinds the page wants", JSON.stringify(got) === JSON.stringify(["change", [two, three], ["[]", "Inhalt von drei.txt"]]) && seen[1].properties.includes("multiSelections") && seen[1].filters[0].extensions.includes("tid") &&
		seen[1].filters[0].extensions.includes("webp") && !seen[1].filters[0].extensions.includes("pdf") && seen[1].filters[1].extensions.join() === "*", JSON.stringify([got, seen[1]]));
	got = await click("#label");
	ok("nothing chosen: the page hears of it, and the place stays", JSON.stringify(got) === "[\"cancel\",0]" && seen[2].defaultPath === far && !seen[2].filters.length, JSON.stringify([got, seen[2]]));
	fs.rmSync(far, {recursive: true});
	got = await click("#label", three);
	ok("a folder that is gone is forgotten", got[1][0] === three && !seen[3].defaultPath, JSON.stringify(seen[3]));
	// TiddlyWiki's own button, whose menu closes
	await js(r, "$tw.wiki.addTiddler({title: 'B', text: '<$browse/>'}); $tw.wiki.addTiddler({title: '$:/StoryList', list: 'B'}); 1");
	await until(() => js(r, "!!document.querySelector('[data-tiddler-title=B] input[type=file]')"));
	answer = [three];
	await r.win.webContents.executeJavaScript("document.querySelector('[data-tiddler-title=B] input[type=file]').click()", true);
	ok("TiddlyWiki imports what was chosen", await until(() => js(r, "($tw.wiki.getTiddlerText('$:/Import') || '').includes('Inhalt von drei.txt')"), 4000));
	// A click counts for some seconds
	await until(() => js(r, "!navigator.userActivation.isActive"), 9000);
	const quiet = seen.length;
	await js(r, "document.getElementById('plain').click(); 1");
	await sleep(300);
	ok("a page can not ask by itself", seen.length === quiet);
	// The wiki list, which remembers its own place
	await until(() => shell.ready);
	const add = async() => { await page("document.querySelector('.td-add-wiki-dropdown') || [...document.querySelectorAll('.td-toolbar button')].find(b => b.textContent.trim() === 'Add wiki').click(); 1"); await until(() => page("!!document.querySelector('.td-add-wiki-dropdown input[type=file]')"), 3000); },
		field = "document.querySelector('.td-add-wiki-dropdown input[type=file]:not([nwdirectory])').click(); 1";
	await until(() => page("!!document.querySelector('.td-toolbar button')"));
	await add();
	answer = [path.join(wikis, "Neu.html")];
	let count = seen.length;
	await win(LIST).webContents.executeJavaScript(field, true);
	ok("the wiki list does not begin among the files for a wiki", await until(() => recordOf(answer[0]), 5000) && !seen[count].defaultPath, JSON.stringify(seen[count]));
	await add();
	count = seen.length;
	answer = [];
	await win(LIST).webContents.executeJavaScript(field, true);
	ok("but where the last wiki was", await until(() => seen.length > count, 3000) && seen[count].defaultPath === wikis, JSON.stringify(seen[count]));
	shell.state.flush();
	ok("both are remembered for the next time", JSON.stringify(JSON.parse(fs.readFileSync(path.join(DATA, "state.json"), "utf8")).folders) === JSON.stringify({files: near, wikis}), JSON.stringify(shell.state.data.folders));
	answers.close = 1;
	await close(r);
	await close(recordOf(path.join(wikis, "Neu.html")));
}

// Attachments of a wiki folder, which shows only what is in its "files"
async function attached() {
	const dir = path.join(WORK, "Ordner ü"), at = (...way) => path.join(WORK, ...way), store = path.join(dir, "files"), NAME = "Bild ü 50% #1.png", png = n => electron.nativeImage.createFromBitmap(Buffer.alloc(n * 4 * 7, 200), {width: n, height: 7}).toPNG();
	const pictures = [[at("anderswo", NAME), 11], [at("auch dort", NAME), 12], [path.join(store, "schon da", "nah.png"), 13]], [one, two, three] = pictures.map(p => p[0]), FIRST = "files/Bild%20%C3%BC%2050%25%20%231.png", SECOND = "files/Bild%20%C3%BC%2050%25%20%231%202.png";
	for(const [f, n] of pictures) { fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, png(n)); }
	fs.writeFileSync(at("auch dort", "Text.txt"), "nur Text");
	fs.writeFileSync(path.join(dir, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem", "tiddlywiki/external-attachments"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}));
	const r = await open(dir);
	await until(() => js(r, "!!$tw.boot.executedStartupModules['external-attachments'] && $tw.hooks.names['th-importing-file'][0].toString().includes('others')"));
	const brought = () => js(r, "Object.values(JSON.parse($tw.wiki.getTiddlerText('$:/Import', '{\"tiddlers\":{}}')).tiddlers).map(t => [t.title, t._canonical_uri || null, (t.text || '').length])"),
		bring = async(files, count) => {
			await js(r, "$tw.wiki.deleteTiddler('$:/Import'); 1");
			await until(async() => !(await brought()).length, 2000);
			// The whole page takes them
			await drop(r.win.webContents, 300, 300, files);
			await until(async() => (await brought()).length === count, 5000);
			return JSON.stringify((await brought()).sort());
		}, width = src => js(r, "new Promise(d => { const i = new Image(); i.onload = () => d(i.width); i.onerror = () => d(0); i.src = " + JSON.stringify(src) + "; })"), listed = () => fs.readdirSync(store).sort().join();
	let now = await bring([one], 1);
	ok("a picture dropped on a wiki folder becomes an attachment", now === JSON.stringify([[NAME, FIRST, 0]]), now);
	ok("it is in the folder of the wiki, and shows", listed() === NAME + ",schon da" && await width(FIRST) === 11, listed());
	now = await bring([two], 1);
	ok("another one of the same name takes nothing away", now === JSON.stringify([[NAME, SECOND, 0]]) && await width(SECOND) === 12 && await width(FIRST) === 11, now);
	await bring([one], 1);
	now = await bring([two], 1);
	ok("the same one again is no other file", now === JSON.stringify([[NAME, SECOND, 0]]) && listed() === "Bild ü 50% #1 2.png," + NAME + ",schon da", now + listed());
	now = await bring([three, at("auch dort", "Text.txt")], 2);
	ok("one that is there already stays where it is, and text is still taken in", now === JSON.stringify([["Text.txt", null, 8], ["nah.png", "files/schon%20da/nah.png", 0]]) && listed().split(",").length === 3, now);
	await js(r, "[...document.querySelectorAll('[data-tiddler-title=\"$:/Import\"] button')].find(b => /^import$/i.test(b.textContent.trim())).click(); 1");
	const kept = () => fs.readdirSync(path.join(dir, "tiddlers")).filter(f => f.startsWith("nah")).map(f => fs.readFileSync(path.join(dir, "tiddlers", f), "utf8")).join("\n");
	ok("the tiddler on the disk only names it", await until(() => /^_canonical_uri: files\/schon%20da\/nah\.png$/m.test(kept()), 8000), kept());
	// Nothing can be written there
	fs.renameSync(store, store + " 2");
	fs.writeFileSync(store, "");
	const inside = text => { const [[title, address, length] = []] = JSON.parse(text); return title === NAME && address === null && length > 50; };
	now = await bring([one], 1);
	ok("what can not be copied becomes a part of the wiki, and the user hears of it", inside(now) && asked.some(a => a[0] === "box" && a[1].includes(NAME)), now + JSON.stringify(asked));
	fs.unlinkSync(store);
	fs.renameSync(store + " 2", store);
	await js(r, "$tw.wiki.addTiddler({title: '$:/config/ExternalAttachments/Enable', text: 'no'}); 1");
	now = await bring([two], 1);
	ok("so it does without the setting, as TiddlyWiki has it", inside(now) && listed().split(",").length === 3, now);
	await until(() => js(r, "!$tw.syncer.isDirty()"), 5000);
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
const add = (r, title, text) => js(r, ((t, x) => r.kind === "classic" ? "store.saveTiddler(" + t + ", " + t + ", " + x + ", 'me', new Date(), [], {}); store.setDirty(true); 1" : "$tw.wiki.addTiddler(new $tw.Tiddler({title: " + t + ", text: " + x + ", modified: new Date()})); 1")(JSON.stringify(title), JSON.stringify(text)));
// TiddlyWiki counts a change a moment after it was made. If it has been saved by then, faster than anybody can, it still counts as not saved.
const saveNow = async r => {
	if(r.kind !== "classic") { await until(() => js(r, "!$tw.wiki.getSizeOfTiddlerEventQueue()")); }
	return js(r, r.kind === "classic" ? "config.options.chkSaveBackups = false; window.alert = m => { window.said = (window.said || '') + m; }; saveChanges(); 1" : "$tw.rootWidget.dispatchEvent({type: 'tm-save-wiki'}); 1");
};
const textIn = (r, title) => js(r, r.kind === "classic" ? "(store.fetchTiddler(" + JSON.stringify(title) + ") || {}).text" : "$tw.wiki.getTiddlerText(" + JSON.stringify(title) + ")");
const sees = (name, code, ms = 5000) => until(() => win("backstage://" + name).webContents.executeJavaScript(code), ms);

// What a sync brings goes into the open page
async function arriving() {
	await until(() => shell.ready);
	const {care} = shell, fields = set => Object.entries(set).map(([title, what]) => Object.assign({title, created: "20261229120000000", modified: "20261229120000000"}, typeof what === "string" ? {text: what} : what));
	const send = async(r, set, remove = []) => { const copy = care.keeper.copyOf({path: r.path, url: r.url}); await copy.apply((await copy.list()).sum, {set: fields(set), remove}); };
	const same = r => js(r, "window.sameAsBefore === true"), seen = (r, text) => js(r, "document.body.innerText.includes(" + JSON.stringify(text) + ")"), dirty = r => care.inPage(r, "dirty"), wait = (r, title, text) => until(async() => await textIn(r, title) === text, 8000);
	const start = async(name, from) => {
		const file = path.join(WORK, name + ".html");
		fs.copyFileSync(from, file);
		elsewhere(file, t => { for(const [title, text] of [["A", "a"], ["B", "b"], ["C", "c"], ["$:/DefaultTiddlers", "A B"]]) { t.set(title, {title, text}); } });
		const r = await open(file);
		await until(() => r.isLive);
		await js(r, "window.sameAsBefore = true; 1");
		return r;
	};
	let r = null;
	for(const [v, from] of [["now", EMPTY], ...["5.3.6", "5.2.7", "5.1.23", "5.1.22", "5.1.17", "5.1.11", "5.1.0"].map(v => [v, fixture(v)])]) {
		const said = asked.length;
		r = await start("Arriving " + v, from);
		await send(r, {A: "a there", New: {text: "new there", tags: "[[two words]] x"}}, ["B"]);
		ok(v + ": what comes is in the open page", await wait(r, "A", "a there") && await textIn(r, "New") === "new there" && await js(r, "!$tw.wiki.tiddlerExists('B') && $tw.wiki.getTiddler('New').fields.tags.join() === 'two words,x'"));
		ok(v + ": which is not loaded again for it", await same(r));
		ok(v + ": and shows it", await until(() => seen(r, "a there"), 3000));
		await sleep(150);
		ok(v + ": there is nothing to save", !await dirty(r) && !r.guard.stale && !r.guard.changed());
		await add(r, "Mine", "m");
		ok(v + ": what is written then is", await until(() => dirty(r), 3000));
		await saveNow(r);
		ok(v + ": the next save is like any other", await until(() => texts(r.path).Mine === "m", 5000) && (t => t.A === "a there" && t.New === "new there" && !("B" in t) && t.C === "c")(texts(r.path)) && !r.taken.length && !r.guard.stale && asked.length === said, JSON.stringify([r.taken, asked.slice(said)]));
		if(v !== "now") { await until(async() => !await dirty(r), 3000); await close(r); }
	}

	r = recordOf(path.join(WORK, "Arriving now.html"));
	const said = asked.length;
	await until(async() => !await dirty(r), 3000);
	await js(r, "window.sameAsBefore = true; 1");
	await Promise.all([send(r, {A: "a 1"}).then(() => send(r, {A: "a 2"})).then(() => send(r, {C: "c 2"}, ["New"]))]);
	ok("several changes, one right after the other", await wait(r, "C", "c 2") && await textIn(r, "A") === "a 2" && !await textIn(r, "New") && await same(r) && await until(() => !r.guard.changed(), 5000));
	// Somebody writes at the very same moment
	await until(async() => !await dirty(r) && r.watched, 3000);
	await js(r, "{const {wiki} = $tw, add = wiki.addTiddler; wiki.addTiddler = function(t) { add.call(wiki, t); if(t.fields && t.fields.title === 'A') { wiki.addTiddler = add; add.call(wiki, new $tw.Tiddler({title: 'Mine', text: 'at the same moment'})); } }; 1}");
	await send(r, {A: "a 3"});
	ok("what is written at the same moment counts as not saved", await wait(r, "A", "a 3") && await textIn(r, "Mine") === "at the same moment" && await until(() => dirty(r), 2000));
	ok("and is kept until it is", await until(() => /at the same moment/.test(kept()), 5000));
	// With something unsaved, what comes waits for the save
	await send(r, {C: "c 3"});
	await sleep(2300);
	ok("a page with unsaved changes stays as it is", await textIn(r, "C") === "c 2" && await dirty(r));
	await saveNow(r);
	ok("saved, it gets the rest", await wait(r, "C", "c 3") && await same(r) && await textIn(r, "Mine") === "at the same moment");
	ok("and the file has all", (t => t.A === "a 3" && t.C === "c 3" && t.Mine === "at the same moment")(texts(r.path)) && await until(async() => !r.guard.stale && !await dirty(r), 3000));
	// A tiddler that is being written is not taken away from under the writer
	await js(r, "$tw.wiki.addTiddler({title: \"Draft of 'A'\", 'draft.of': 'A', 'draft.title': 'A', text: 'my own'}); $tw.wiki.addTiddler({title: '$:/StoryList', list: [\"Draft of 'A'\", 'C']}); 1");
	await saveNow(r);
	await until(async() => !await dirty(r) && await js(r, "!!document.querySelector('.tc-tiddler-edit-frame')"), 4000);
	await send(r, {A: "a 4"});
	await sleep(2300);
	ok("nor one that somebody is writing", await textIn(r, "A") === "a 3" && await same(r));
	await js(r, "$tw.wiki.deleteTiddler(\"Draft of 'A'\"); $tw.wiki.addTiddler({title: '$:/StoryList', list: ['A', 'C']}); 1");
	await saveNow(r);
	ok("until that is over", await wait(r, "A", "a 4") && await same(r), JSON.stringify([await textIn(r, "A"), await same(r), await dirty(r), r.guard.stale]));
	ok("all of it without a question", asked.length === said, JSON.stringify(asked.slice(said)));
	// Settings and plugins
	await until(async() => !await dirty(r) && !r.guard.stale, 4000);
	await send(r, {"$:/SiteTitle": "from there", C: "c 4"});
	ok("for a setting of the wiki it is loaded again", await wait(r, "$:/SiteTitle", "from there") && !await same(r) && await textIn(r, "C") === "c 4");
	await until(() => r.isLive && !r.cover);
}

// Another program writes into a wiki that is open, and nobody does anything for it
async function others() {
	await until(() => shell.ready);
	const same = r => js(r, "window.sameAsBefore === true"), stay = r => js(r, "window.sameAsBefore = true; 1"), is = (r, title, text) => until(async() => await textIn(r, title) === text, 8000), said = asked.length, {care} = shell;
	const start = async(name, from) => {
		const file = path.join(WORK, name + ".html");
		fs.copyFileSync(from, file);
		elsewhere(file, t => { for(const [title, text] of [["A", "a"], ["B", "b"]]) { t.set(title, {title, text}); } });
		const r = await open(file);
		await until(() => r.isLive);
		await stay(r);
		return r;
	};
	const [r, old, classic] = await Promise.all([start("Other", EMPTY), start("Older", fixture("5.1.17")), start("Other classic", path.join(FIX, "classic-2.10.2.html"))]);
	for(const one of [r, old, classic]) { elsewhere(one.path, t => { set(t, "A", "from an editor"); t.set("New", {title: "New", text: "new"}); t.delete("B"); }); }
	ok("what another program writes is in the page", await is(r, "A", "from an editor") && await textIn(r, "New") === "new" && await js(r, "!$tw.wiki.tiddlerExists('B')"));
	ok("which is not loaded again for it", await same(r));
	ok("in an older TiddlyWiki as well", await is(old, "A", "from an editor") && await same(old));
	ok("TiddlyWiki Classic is loaded again", await is(classic, "A", "from an editor") && !await same(classic));
	const past = r => back("$tw.desktop.ask('history-list'," + JSON.stringify("wikifile://" + r.path) + ").then(l => l.length)");
	ok("it is a version of its own", await until(async() => await past(r) >= 2, 4000), String(await past(r)));
	// Not a wiki any more, for a moment
	const whole = fs.readFileSync(r.path);
	fs.writeFileSync(r.path, whole.subarray(0, whole.length / 2));
	await sleep(2600);
	ok("half a file changes nothing", await textIn(r, "A") === "from an editor" && await same(r));
	fs.writeFileSync(r.path, whole);
	elsewhere(r.path, t => { set(t, "A", "whole again"); });
	ok("the whole one does", await is(r, "A", "whole again") && await same(r));
	await add(r, "Mine", "mine");
	elsewhere(r.path, t => { set(t, "A", "meanwhile"); });
	await sleep(2600);
	ok("a page with something unsaved waits", await textIn(r, "A") === "whole again");
	await saveNow(r);
	ok("and has both when it is saved", await is(r, "A", "meanwhile") && await textIn(r, "Mine") === "mine" && texts(r.path).A === "meanwhile" && texts(r.path).Mine === "mine" && await same(r));
	ok("nobody was asked anything", asked.length === said, JSON.stringify(asked.slice(said)));
	await close(old);
	await close(classic);

	// It would have to ask for its password again
	const locked = await start("Locked", EMPTY);
	await js(locked, "$tw.crypto.setPassword('x'); $tw.wiki.addTiddler({title: 'Hidden', text: 'x'}); 1");
	await saveNow(locked);
	await until(() => /encryptedStoreArea/.test(fs.readFileSync(locked.path, "utf8")) && locked.saves > 0);
	await until(async() => !await care.inPage(locked, "dirty"), 3000);
	const focused = locked.win.isFocused;
	locked.win.isFocused = () => false;
	fs.appendFileSync(locked.path, "\n<!-- somebody else --></html>");
	await sleep(3200);
	ok("a wiki with a password is left alone while nobody uses it", asked.length === said && await same(locked), JSON.stringify(asked.slice(said)));
	answers.box = 1;
	locked.win.emit("focus");
	ok("and asks when the user comes back", await until(() => asked.length === said + 1, 4000) && /outside/.test(asked[said][1]), JSON.stringify(asked.slice(said)));
	locked.win.emit("focus");
	await sleep(500);
	ok("once", asked.length === said + 1 && await same(locked));
	locked.win.isFocused = () => true;
	locked.input = 0;
	fs.appendFileSync(locked.path, "\n<!-- somebody else --></html>");
	ok("or at once, if it is in use", await until(() => asked.length === said + 2, 8000), JSON.stringify(asked.slice(said)));
	locked.win.isFocused = focused;
	answers.box = 0;
	await close(locked);

	// A wiki folder
	const dir = path.join(WORK, "Others"), at = name => path.join(dir, "tiddlers", name + ".tid"), put = (name, text, title = name) => fs.writeFileSync(at(name), "title: " + title + "\n\n" + text);
	fs.mkdirSync(path.join(dir, "tiddlers"), {recursive: true});
	fs.writeFileSync(path.join(dir, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}));
	for(const [name, text] of [["A", "a"], ["B", "b"]]) { put(name, text); }
	put("start", "A B", "$:/DefaultTiddlers");
	const f = await open(dir), before = asked.length;
	await until(() => f.isLive);
	await stay(f);
	await sleep(1800);
	const from = Date.now();
	put("A", "from an editor");
	ok("in a wiki folder, too", await until(() => js(f, "document.body.innerText.includes('from an editor')"), 8000) && await same(f), String(Date.now() - from) + " ms");
	console.log("NOTE after " + (Date.now() - from) + " ms");
	put("New", "new");
	fs.unlinkSync(at("B"));
	ok("new files and deleted ones", await is(f, "New", "new") && await until(() => js(f, "!$tw.wiki.tiddlerExists('B')"), 8000) && await same(f));
	await js(f, "$tw.wiki.addTiddler(new $tw.Tiddler($tw.wiki.getTiddler('A'), {text: 'and by me'})); 1");
	ok("the page saves into the same file", await until(() => /and by me$/.test(fs.readFileSync(at("A"), "utf8")), 8000));
	await sleep(800);
	ok("and that is no news", await textIn(f, "A") === "and by me" && await same(f));
	put("title", "Named by an editor", "$:/SiteTitle");
	ok("for a setting of the wiki it is loaded again", await is(f, "$:/SiteTitle", "Named by an editor") && !await same(f));
	await until(() => f.isLive && !f.cover);
	fs.writeFileSync(path.join(dir, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem", "tiddlywiki/markdown"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}));
	ok("and for another plugin, with a new server", await until(() => js(f, "!!window.$tw && !!$tw.wiki && $tw.wiki.tiddlerExists('$:/plugins/tiddlywiki/markdown')"), 15000));
	ok("nobody was asked anything about that", asked.length === before, JSON.stringify(asked.slice(before)));
	await until(() => f.isLive && !f.cover);
}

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
		const said = asked.length;
		// The page does not learn about it for a while
		r.refreshing = true;
		await saveNow(r);
		ok(name + ": changes from both sides are in the file", await until(() => { const t = texts(file); return t.A === "a here" && t.B === "b there" && t.C === "c there"; }, 5000), JSON.stringify(texts(file)).slice(-300));
		await sleep(300);
		ok(name + ": but not in the page yet", !await textIn(r, "C") && await textIn(r, "B") === "b");
		await add(r, "D", "d here");
		await saveNow(r);
		ok(name + ": a page that has not been loaded again does no harm", await until(() => { const t = texts(file); return t.D === "d here" && t.B === "b there" && t.C === "c there"; }, 5000));
		r.refreshing = false;
		ok(name + ": a moment later it shows both", await until(async() => await textIn(r, "C") === "c there" && await textIn(r, "D") === "d here", 8000));
		ok(name + ": without a question", asked.length === said, JSON.stringify(asked.slice(said)));
		await until(() => r.isLive && !r.cover && !r.guard.stale);
		// The same tiddler
		elsewhere(file, t => { set(t, "A", "a changed there"); set(t, "D", "d changed there"); });
		const there = fs.readFileSync(file, "utf8");
		await add(r, "A", "a changed here");
		await add(r, "D", "d changed here");
		await saveNow(r);
		const MERGE = "$:/TiddlyDesktop-X/Merge";
		ok(name + ": the user is asked", await until(() => win("backstage://" + MERGE).isVisible(), 5000) && await sees(MERGE, "document.querySelectorAll('.td-conflict').length === 2"));
		ok(name + ": and nothing is written before", fs.readFileSync(file, "utf8") === there);
		await sees(MERGE, "{const c = [...document.querySelectorAll('.td-conflict')], pick = (t, side) => c.find(x => x.querySelector('h2').textContent === t).querySelectorAll('input')[side].click(); pick('A', 0); setTimeout(() => pick('D', 1), 100); 1}");
		await sees(MERGE, "document.querySelectorAll('.td-side.td-selected').length === 2 && [...document.querySelectorAll('.td-conflict')].every(c => c.querySelector('.td-selected') === c.querySelectorAll('.td-side')[c.querySelector('h2').textContent === 'A' ? 0 : 1])");
		await sees(MERGE, "document.querySelector('.td-primary').click() || 1");
		ok(name + ": the choice is what is saved", await until(() => { const t = texts(file); return t.A === "a changed here" && t.D === "d changed there" && t.B === "b there"; }, 6000), JSON.stringify(texts(file)).slice(0, 300));
		ok(name + ": and what the page shows", await until(async() => await textIn(r, "D") === "d changed there", 8000));
		await until(() => r.isLive);
		// Nobody has to come back to the window for it
		elsewhere(file, t => { set(t, "B", "b once more"); });
		ok(name + ": what another program writes is in the page", await until(async() => await textIn(r, "B") === "b once more", 8000));
		ok(name + ": the question goes when it is answered", !win("backstage://" + MERGE).isVisible());
		// Nothing agreed to before may let later changes go
		ok(name + ": a wiki that has been loaded again asks about new changes", !r.discard);
		await close(r);
	}
}

async function history() {
	await until(() => shell.ready);
	const file = path.join(WORK, "Diary ü.html"), url = "wikifile://" + file, HISTORY = "$:/TiddlyDesktop-X/History", dir = path.join(WORK, "Folder"), ask = (...args) => back("$tw.desktop.ask(" + args.map(a => JSON.stringify(a)).join(",") + ")");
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
	const NOTE = "$:/TiddlyDesktop-X/Note";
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
	await back("$tw.rootWidget.dispatchEvent({type: 'tiddlydesktop-x-note-put', param: $tw.wiki.getTiddlersWithTag('$:/TiddlyDesktop-X/Inbox')[0], paramObject: {wiki: " + JSON.stringify("wikifile://" + one) + "}}); 1");
	ok("where it is a tiddler", await until(async() => await textIn(r, "Remember") === "Remember\nthe <i>milk</i>", 4000));
	ok("it stays until that wiki is saved", await until(() => page("(e => !!e && e.textContent.includes('is saved'))(document.querySelector('.td-note-tools'))"), 3000));
	await saveNow(r);
	ok("and goes then", await until(() => page("!document.querySelector('.td-note')"), 5000) && texts(one).Remember.includes("milk"));
	app.emit("second-instance", {}, [process.execPath, "--search"], WORK);
	ok("--search goes to the search field", await until(() => page("document.activeElement === document.querySelector('.td-search input')"), 3000));
}

// What is in the middle of the window on the screen: [red, green, blue]. Only where a program may look at the screen without a question, and where no other test is on it.
async function onScreen(r) {
	const {size} = electron.screen.getPrimaryDisplay(), [{thumbnail}] = await electron.desktopCapturer.getSources({types: ["screen"], thumbnailSize: size}), at = r.win.getContentBounds(), {width, height} = thumbnail.getSize();
	const x = Math.round((at.x + at.width / 2) * width / size.width), y = Math.round((at.y + at.height / 2) * height / size.height);
	return [...thumbnail.crop({x, y, width: 1, height: 1}).toBitmap()].slice(0, 3).reverse();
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
	ok("the next start shows it at once", !!r.cover && r.win.isVisible() && !r.isLive, JSON.stringify({cover: !!r.cover, visible: r.win.isVisible(), live: r.isLive, bytes: fs.statSync(picture(r)).size, bounds: r.win.getContentBounds(), picture: electron.nativeImage.createFromPath(picture(r)).getSize()}));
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
	const contents = r.win.webContents, {width, height} = r.win.getContentBounds(), red = async() => { const [x, y, z] = await onScreen(r); return x > 200 && y < 60 && z < 60; };
	// The Electron for older Macs can not do it
	const FRONT = process.platform === "linux" && "setBackgroundBlur" in new electron.ImageView();
	let inFront = null;
	if(FRONT) {
		r.win.moveTop();
		// Red, so that it can not be mistaken for the page or the window behind it
		contents.capturePage = async() => electron.nativeImage.createFromBitmap(Buffer.alloc(width * height * 4, Buffer.from([0, 0, 255, 255])), {width, height});
		// The page is still there. Electron would paint it over the picture, and that would only be seen when it goes: as a black window, if the system is dark.
		contents.loadURL = async(...a) => { delete contents.loadURL; inFront = await until(red, 4000) ? "red" : String(await onScreen(r)); return contents.loadURL(...a); };
	}
	ok("an unused wiki goes to sleep", await until(() => care.sleep(r), 5000) && !!r.cover);
	delete contents.capturePage;
	if(FRONT) { ok("and its picture can be seen, in front of the page", inFront === "red", inFront); }
	ok("and gives its memory back", await until(() => memory() === 0, 4000), before + " MB, then " + memory());
	console.log("NOTE " + Math.round(before) + " MB freed");
	ok("its window looks the same", r.win.getTitle() === title && !r.win.isDestroyed());
	const slept = Date.now();
	r.win.emit("focus");
	ok("it wakes when it is used", await until(() => !r.asleep && r.isLive && !r.cover, 10000));
	console.log("NOTE awake after " + (Date.now() - slept) + " ms");
	if(FRONT) { ok("then the page can be seen again", await until(async() => !await red(), 4000), String(await onScreen(r))); }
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

// On a system that makes everything half as large again, see run.js. There, a picture of a page has more pixels than the page.
async function scaled() {
	await until(() => shell.ready);
	const {care} = shell, file = path.join(WORK, "Large.html"), {ImageView} = electron, real = ImageView.prototype.setImage, shown = [];
	fs.copyFileSync(EMPTY, file);
	elsewhere(file, t => { t.set("Long", {title: "Long", text: "Some words to read. ".repeat(400)}); t.set("$:/DefaultTiddlers", {title: "$:/DefaultTiddlers", text: "Long"}); });
	ImageView.prototype.setImage = function(image) { shown.push(image); return real.call(this, image); };
	const fits = r => { const {width, height} = r.win.getContentBounds(), size = shown.length ? shown[shown.length - 1].getSize() : {}; return Math.abs(size.width - width) <= 1 && Math.abs(size.height - height) <= 1 ? "" : JSON.stringify([size, width, height]); };
	let r = await open(file);
	const {scaleFactor} = electron.screen.getDisplayMatching(r.win.getBounds());
	ok("the system makes everything larger", scaleFactor === 1.5, scaleFactor);
	// What the window looks like on the screen, in its real pixels
	const FRONT = process.platform === "linux" && "setBackgroundBlur" in new ImageView(), look = async() => {
		const {size} = electron.screen.getPrimaryDisplay(), all = {width: Math.floor(size.width * scaleFactor), height: Math.floor(size.height * scaleFactor)}, [{thumbnail}] = await electron.desktopCapturer.getSources({types: ["screen"], thumbnailSize: all}), at = r.win.getContentBounds();
		return thumbnail.crop({x: Math.ceil(at.x * scaleFactor), y: Math.ceil(at.y * scaleFactor), width: Math.floor(at.width * scaleFactor) - 2, height: Math.floor(at.height * scaleFactor) - 2}).toBitmap();
	};
	// How many of a thousand pixels are not the same
	const differs = (a, b) => { let n = 0; for(let i = 0; i < a.length; i += 4) { if(Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) { n++; } } return a.length === b.length ? Math.round(n * 4000 / a.length) : 1000; };
	const nap = async(name, width, height) => {
		r.win.setBounds({x: 10, y: 10, width, height});
		await until(() => js(r, "innerWidth === " + r.win.getContentBounds().width), 4000);
		await sleep(800);
		const before = FRONT ? await look() : null;
		ok(name + ": it goes to sleep", await until(() => care.sleep(r), 5000) && !!r.cover);
		ok(name + ": its picture is as large as the window", !fits(r), fits(r));
		if(FRONT) {
			await sleep(400);
			const n = differs(before, await look());
			ok(name + ": and looks exactly as the page did", n < 3, n + " of 1000 pixels are different");
		}
	};
	await nap("a wiki", 600, 420);
	r.win.setBounds({x: 10, y: 10, width: 451, height: 383});
	ok("in a window of another size it wakes", await until(() => !r.asleep && r.isLive && !r.cover, 10000));
	ok("and fills it", await until(async() => await js(r, "innerWidth") === r.win.getContentBounds().width, 3000), await js(r, "innerWidth"));
	await nap("an odd size", 451, 383);
	r.win.emit("resize");
	await sleep(700);
	ok("it sleeps on when its size is still the same", !!r.asleep && !r.waking);
	await care.wake(r);
	await close(r);
	// The picture for the start is taken a moment after the wiki has been opened, and only fits a window of the size it had then
	const picture = path.join(DATA, "pictures", r.id + ".jpg");
	fs.rmSync(picture, {force: true});
	r = await open(file);
	await until(() => fs.existsSync(picture), 8000);
	await close(r);
	shell.openPaths([file]);
	r = recordOf(file);
	ok("at the start the picture has the right size, too", !!r.cover && !fits(r), !!r.cover + " " + fits(r));
	await until(() => r.isLive && !r.cover, 10000);
	ImageView.prototype.setImage = real;
	r.win.destroy();
}

const fixture = v => path.join(FIX, "tw5-" + v + ".html");
// ---- What was not saved ----

const DRAFTS = path.join(DATA, "drafts"), kept = () => { try { return fs.readdirSync(DRAFTS).filter(f => f.endsWith(".json")).map(f => fs.readFileSync(path.join(DRAFTS, f), "utf8")).join(""); } catch(e) { return ""; } };
const offers = () => asked.filter(a => /before everything was saved/.test(a[1])).length;
// The way it ends when the memory runs out. The window stays, and loads its wiki again.
async function crash(r, back = () => r.isLive && r.watched) {
	const before = offers();
	r.isLive = false;
	process.kill(r.win.webContents.getOSProcessId(), "SIGKILL");
	await until(back, 15000);
	return Object.assign(() => until(() => offers() > before, 6000), {before});
}
async function unsaved() {
	for(const [name, from] of [["5.1.0", fixture("5.1.0")], ["current", EMPTY]]) {
		const file = path.join(WORK, "unsaved " + name + ".html");
		fs.copyFileSync(from, file);
		let r = await open(file);
		await add(r, "New one", "never saved " + TEXT);
		await js(r, "$tw.wiki.addTiddler({title: \"Draft of 'Written'\", text: 'half a sent', 'draft.of': 'Written', 'draft.title': 'Written'}); $tw.wiki.addTiddler({title: \"Draft of 'Idle'\", text: '', 'draft.of': 'Idle', 'draft.title': 'Idle'}); 1");
		ok(name + ": what is not saved is kept outside the page", await until(() => kept().includes("half a sent")) && kept().includes("never saved") && !kept().includes("Idle"), kept().slice(0, 300));
		answers.box = 1;
		await (await crash(r))();
		ok(name + ": a page that has crashed comes back, and says what it had not saved", asked[asked.length - 1][1].includes("before everything was saved"));
		ok(name + ": “Not now” keeps it", !await textIn(r, "New one") && kept().includes("never saved"));
		answers.box = 0;
		await (await crash(r))();
		ok(name + ": it can be brought back", await until(async() => await textIn(r, "New one") === "never saved " + TEXT, 5000) && await textIn(r, "Draft of 'Written'") === "half a sent", JSON.stringify([await textIn(r, "New one"), await textIn(r, "Draft of 'Written'"), asked.slice(-3)]));
		ok(name + ": with the open editor", await until(() => js(r, "!!document.querySelector('.tc-tiddler-edit-frame')"), 4000));
		await saveNow(r);
		ok(name + ": and nothing is left once it is saved", await until(() => !kept()) && texts(file)["New one"] === "never saved " + TEXT, kept().slice(0, 200));
		await close(r);
		r = await open(file);
		await sleep(400);
		const before = offers();
		// The user says that it may be lost
		await add(r, "Unwanted", "x");
		ok(name + ": what comes after a save is kept as well", await until(() => kept().includes("Unwanted")));
		answers.close = 1;
		// Chromium asks nothing if nobody has ever touched the page
		await r.win.webContents.executeJavaScript("1", true);
		await close(r);
		answers.close = 0;
		r = await open(file);
		await sleep(900);
		ok(name + ": closing without saving is meant so", asked[asked.length - 1][0] === "close" && offers() === before && !kept(), JSON.stringify(asked.slice(-2)) + kept().slice(0, 200));
		// Deleted and changed here, and one of them somewhere else as well
		await js(r, "$tw.wiki.deleteTiddler('New one'); $tw.wiki.addTiddler({title: 'Both', text: 'from here'}); 1");
		await until(() => kept().includes("from here"));
		const w = read(fs.readFileSync(file, "utf8")), all = new Map(w.tiddlers).set("Both", {title: "Both", text: "from there"});
		answers.box = 0;
		fs.writeFileSync(file, w.build(all));
		await (await crash(r))();
		ok(name + ": what has been changed elsewhere since then stays, and the other comes beside it", await until(async() => await textIn(r, "Both (recovered)") === "from here", 5000) && await textIn(r, "Both") === "from there" && !await textIn(r, "New one"));
		await saveNow(r);
		await until(() => !kept());
		await close(r);
	}

	// Whoever asks a page something that is just going away has to hear about it
	const plain = path.join(WORK, "going.html"), told = async act => {
		const p = await open(plain), after = async ms => { await sleep(ms); return "nothing"; }, wait = code => Promise.race([(async() => js(p, code))().then(() => "answer", () => "error"), after(8000)]);
		const waiting = wait("new Promise(() => {})");
		await sleep(100);
		act(p);
		const next = wait("1"), all = [await waiting, await next];
		if(!p.win.isDestroyed()) {
			await until(() => p.isLive && p.watched);
			all.push(await wait("1"));
			await close(p);
		}
		return all.join();
	};
	fs.copyFileSync(EMPTY, plain);
	const crashed = await told(p => { p.isLive = false; process.kill(p.win.webContents.getOSProcessId(), "SIGKILL"); });
	ok("whoever asks a page that crashes is told so", /^error,(error|answer),answer$/.test(crashed), crashed);
	const reloaded = await told(p => { p.isLive = false; p.win.webContents.reload(); });
	ok("the same when it is loaded again", /^error,(error|answer),answer$/.test(reloaded), reloaded);
	const closed = await told(p => p.win.destroy());
	ok("and when it is closed", closed === "error,error", closed);

	const secret = path.join(WORK, "unsaved secret.html");
	fs.copyFileSync(EMPTY, secret);
	let r = await open(secret);
	await js(r, "$tw.crypto.setPassword('x'); 1");
	await add(r, "Hidden", "nobody may read this");
	await saveNow(r);
	await until(() => /encryptedStoreArea/.test(fs.readFileSync(secret, "utf8")));
	await add(r, "Hidden", "nor this");
	ok("of an encrypted wiki, it is encrypted", await until(kept) && !/Hidden|nor this/.test(kept()), kept().slice(0, 200));
	const locked = () => js(r, "!!document.querySelector('.tc-password-wrapper')"), offered = await crash(r, locked);
	ok("and nothing is asked before the password is there", await until(locked) && (await sleep(700), kept() && offers() === offered.before));
	await js(r, "document.querySelector('.tc-password-wrapper input[type=password]').value = 'x'; document.querySelector('.tc-password-wrapper button[type=submit], .tc-password-wrapper form button').click(); 1");
	ok("but then it comes back", await offered() && await until(async() => await textIn(r, "Hidden") === "nor this", 5000));
	await saveNow(r);
	await close(r);

	for(const v of ["2.4.1", "2.10.2"]) {
		const file = path.join(WORK, "unsaved classic " + v + ".html");
		fs.copyFileSync(path.join(FIX, "classic-" + v + ".html"), file);
		r = await open(file);
		await js(r, "config.options.chkAutoSave = false; store.saveTiddler('New one', 'New one', 'never saved', 'me', new Date(), 'a [[b c]]', {}); story.displayTiddler(null, 'New one', DEFAULT_EDIT_TEMPLATE); 1");
		await js(r, "(() => { const e = [...document.querySelectorAll('textarea')].find(t => t.getAttribute('edit') === 'text'); e.value = 'typed, not done'; e.dispatchEvent(new Event('input', {bubbles: true})); })(); 1");
		ok("Classic " + v + ": keeps tiddlers and what is in an editor", await until(() => kept().includes("typed, not done")) && kept().includes("never saved"), kept().slice(0, 300));
		answers.box = 0;
		await (await crash(r))();
		ok("Classic " + v + ": brings them back", await until(() => js(r, "store.getTiddlerText('New one') === 'never saved' && store.getTiddler('New one').tags.join() === 'a,b c' && store.getTiddlerText('New one (recovered)') === 'typed, not done'"), 5000));
		await js(r, "saveChanges(); 1");
		ok("Classic " + v + ": and is done with them once they are saved", await until(() => !kept()) && fs.readFileSync(file, "utf8").includes("typed, not done"));
		await close(r);
	}
}

// ---- Larger and smaller, and finding text in a page ----

async function view() {
	const one = path.join(WORK, "one.html"), two = path.join(WORK, "two.html"), item = label => { for(const m of Menu.getApplicationMenu().items) { const i = m.submenu && m.submenu.items.find(i => i.label === label); if(i) { return i; } } return null; };
	const press = (label, w) => item(label).click(item(label), w), factor = r => r.win.webContents.getZoomFactor(), near = (a, b) => Math.abs(a - b) < 0.01, width = r => js(r, "innerWidth");
	for(const f of [one, two]) { fs.copyFileSync(EMPTY, f); }
	let r = await open(one);
	const other = await open(two), full = await width(r);
	press("Zoom In", r.win);
	press("Zoom In", r.win);
	ok("a wiki can be made larger", await until(async() => near(factor(r), 1.25) && near(await width(r) * 1.25 / full, 1), 4000), factor(r) + " " + await width(r) + " of " + full);
	ok("without the others", near(factor(other), 1));
	const bar = () => shell.view.bars.get(r.win), inBar = code => bar().view.webContents.executeJavaScript(code);
	ok("and says how large it is", await until(async() => await inBar("document.body.className + document.getElementById('percent').textContent") === "size125 %", 4000));
	ok("for a moment", await until(() => !bar(), 6000));
	await close(r);
	r = await open(one);
	ok("it stays that large", near(factor(r), 1.25) && near(await width(r) * 1.25 / full, 1));
	r.win.webContents.reload();
	await until(() => js(r, READY.tw5));
	ok("also when it is loaded again", near(factor(r), 1.25));
	press("Zoom Out", r.win);
	ok("smaller", near(factor(r), 1.1));
	r.win.moveTop();
	// Not on a Mac: Chromium leaves this to two fingers there, because a scroll that is running out would become a zoom when Ctrl is pressed
	if(process.platform !== "darwin") {
		r.win.webContents.sendInputEvent({type: "mouseWheel", x: 200, y: 200, deltaY: 120, wheelTicksY: 1, modifiers: ["control"], canScroll: true});
		ok("with the wheel and Ctrl", await until(() => factor(r) > 1.2, 4000), factor(r));
	}
	const scale = () => js(r, "visualViewport.scale"), contents = r.win.webContents;
	contents.debugger.attach();
	await contents.debugger.sendCommand("Input.synthesizePinchGesture", {x: 100, y: 100, scaleFactor: 2, relativeSpeed: 2000, gestureSourceType: "mouse"});
	ok("with two fingers", await until(async() => await scale() > 1.5, 4000), await scale());
	contents.debugger.detach();
	press("Actual Size", r.win);
	ok("and back to how it was made", await until(async() => near(await scale(), 1) && near(factor(r), 1), 4000) && !Object.keys(shell.state.data.zoom).length, await scale() + " " + factor(r));
	const child = await new Promise(done => { app.once("browser-window-created", (e, w) => done(w)); js(r, "window.open('', 'part').document.body.textContent = 'part'; 1"); });
	press("Zoom In", child);
	ok("windows that a wiki opens go with it", await until(() => near(child.webContents.getZoomFactor(), 1.1) && near(factor(r), 1.1), 4000));
	child.destroy();
	press("Actual Size", r.win);

	// Find
	const count = () => inBar("document.getElementById('count').textContent");
	// A tiddler is unfolded for 0.4 s, and whoever searches it meanwhile gets no further than the page is long at that moment
	await add(r, "$:/config/AnimationDuration", "0");
	await add(r, "Text", "needle one\n\nneedle two\n\nNeedle three\n\n" + "line\n\n".repeat(80) + "needle four");
	await js(r, "$tw.wiki.addTiddler({title: '$:/StoryList', list: 'Text'}); 1");
	await until(() => js(r, "document.body.textContent.includes('needle four')"));
	r.win.moveTop();
	r.win.focus();
	press("Find…", r.win);
	ok("Ctrl+F opens a field to type into", await until(() => inBar("document.body.className === 'find' && document.activeElement.id === 'text'"), 4000));
	await bar().view.webContents.insertText("needle");
	ok("finds all places", await until(async() => /^1 of 4$/.test(await count()), 4000), await count());
	const key = (keyCode, modifiers = []) => { for(const type of ["keyDown", "char", "keyUp"]) { bar().view.webContents.sendInputEvent({type, keyCode, modifiers}); } };
	press("Find Next", r.win);
	ok("goes to the next", await until(async() => await count() === "2 of 4", 4000), await count());
	key("Enter", ["shift"]);
	key("Enter", ["shift"]);
	ok("and to the previous, round to the last, which comes into view", await until(async() => await count() === "4 of 4" && await js(r, "scrollY") > 300, 4000), await count() + " " + await js(r, "scrollY"));
	await inBar("const i = document.getElementById('text'); i.value = 'nowhere to be found'; i.dispatchEvent(new Event('input')); 1");
	ok("says when there is nothing", await until(async() => await count() === "not found", 4000), await count());
	key("Escape");
	ok("Escape closes it", await until(() => !bar(), 4000));
	await js(r, "getSelection().selectAllChildren(document.querySelector('.tc-title')); 1");
	press("Find…", r.win);
	ok("what is selected is looked for", await until(async() => await inBar("document.getElementById('text').value") === "Text" && /^\d+ of \d+$/.test(await count()), 4000), bar() && await inBar("document.getElementById('text').value"));
	await saveNow(r);
	await until(() => js(r, "!$tw.saverHandler.isDirty()"));
	r.win.webContents.reload();
	ok("another page closes it", await until(() => !bar(), 4000));
	await until(() => js(r, READY.tw5));
	await until(() => shell.ready);
	const list = await until(() => shell.family.get("backstage://WikiListWindow"));
	await until(() => list.win.isVisible());
	press("Zoom In", list.win);
	ok("the wiki list has a size of its own", await until(() => near(list.win.webContents.getZoomFactor(), 1.1) && near(factor(r), 1), 4000) && shell.state.data.zoom.backstage === 110);
	press("Find…", list.win);
	// It looks for the last word again, which the list does not have
	const inList = () => shell.view.bars.get(list.win).view.webContents.executeJavaScript("(c => c.contains('find') && !c.contains('size') && document.getElementById('text').value + ': ' + document.getElementById('count').textContent)(document.body.classList)");
	ok("and can be searched as well", await until(async() => await inList() === "Text: not found", 4000), await inList());
	for(const w of [r, other]) { await close(w); }
}

// ---- A newer TiddlyWiki, a file as a folder, and a folder as a file ----

const askList = (...args) => back("$tw.desktop.ask(" + args.map(a => JSON.stringify(a)).join(",") + ")"), rowOf = name => "[...document.querySelectorAll('.td-wikilist-item')].find(r => r.textContent.includes(" + JSON.stringify(name) + "))";
async function renew() {
	await until(() => shell.ready);
	const NOW = require("tiddlywiki/package.json").version, file = path.join(WORK, "Old one ü.html"), url = "wikifile://" + file, classic = path.join(WORK, "Classic.html"), row = rowOf("Old one");
	const start = read(fs.readFileSync(fixture("5.1.22"), "utf8"));
	fs.writeFileSync(file, start.build(new Map(start.tiddlers).set("Mine", {title: "Mine", text: TEXT, tags: "[[a b]] c", field: "x"}).set("Picture", {title: "Picture", type: "image/png", text: "", _canonical_uri: "shots/p 1.png"})));
	fs.mkdirSync(path.join(WORK, "shots"));
	fs.writeFileSync(path.join(WORK, "shots", "p 1.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
	fs.copyFileSync(path.join(FIX, "classic-2.10.2.html"), classic);
	await close(await open(classic));
	let r = await open(file);
	ok("the list says which TiddlyWiki a wiki has", await until(async() => /5\.1\.22/.test(await page(row + ".querySelector('.td-wiki-version').textContent")), 6000) && /Classic 2\.10\.2/.test(await page(rowOf("Classic") + ".querySelector('.td-wiki-version').textContent")));
	ok("and offers to update the old one only", await page("document.querySelectorAll('.td-wiki-update').length === 1 && !!" + row + ".querySelector('.td-wiki-update')"));
	await add(r, "Not saved", "x");
	await until(() => js(r, "$tw.saverHandler.isDirty()"));
	await page(row + ".querySelector('.td-wiki-update').click(); 1");
	await until(() => page(row + ".querySelector('.td-is-ask .td-primary').click(); 1"));
	ok("not with unsaved changes", await until(async() => /changes that are not saved/.test(await page(row + ".querySelector('.td-is-failed').textContent")), 6000));
	await page(row + ".querySelector('.td-is-failed button').click(); 1");
	await saveNow(r);
	await until(() => texts(file)["Not saved"] === "x");
	await until(() => page(row + ".querySelector('.td-wiki-update').click(); 1"));
	await until(() => page(row + ".querySelector('.td-is-ask .td-primary').click(); 1"));
	ok("updates it", await until(async() => (await page(row + ".querySelector('.td-is-done').textContent")).includes(NOW), 15000));
	ok("and shows the new one in its window", await until(async() => await js(r, "$tw.version") === NOW, 15000) && await until(() => js(r, READY.tw5)) && await textIn(r, "Mine") === TEXT, await js(r, "$tw.version"));
	ok("with the tiddlers as they were", await js(r, "(t => t.fields.tags.join() + t.fields.field)($tw.wiki.getTiddler('Mine'))") === "a b,cx" && await textIn(r, "Not saved") === "x");
	ok("which can be saved", await (async() => { await add(r, "After", "y"); await saveNow(r); return until(() => texts(file).After === "y", 6000); })());
	ok("the list knows about it", await until(async() => (await page(row + ".querySelector('.td-wiki-version').textContent")).includes(NOW) && !await page("!!document.querySelector('.td-wiki-update')"), 6000));
	const versions = await askList("history-list", url), old = versions.length - 2;
	await askList("history-back", url, versions[old].n - (versions[old].n > 0 && texts(file).After ? 1 : 0));
	ok("its history leads back to the old TiddlyWiki", await until(async() => await js(r, "$tw.version") === "5.1.22", 15000), await js(r, "$tw.version"));
	await until(() => js(r, READY.tw5));
	ok("a Classic wiki is not touched", await askList("update", "wikifile://" + classic).then(() => false, e => /Only a file with TiddlyWiki 5/.test(e.message || e)));

	// A file as a folder
	const dir = path.join(WORK, "As folder"), back2 = path.join(WORK, "again", "As file.html");
	await askList("convert", url, dir);
	const f = recordOf(dir);
	ok("a file becomes a folder, which opens", !!f && f.kind === "folder" && await until(() => js(f, READY.tw5), 15000) && await textIn(f, "Mine") === TEXT);
	ok("with every tiddler in a file of its own", fs.readdirSync(path.join(dir, "tiddlers")).some(n => /^Mine/.test(n)));
	await js(f, "$tw.wiki.addTiddler({title: '$:/StoryList', list: 'Picture'}); 1");
	ok("with its pictures", await until(() => js(f, "[...document.querySelectorAll('.tc-tiddler-body img')].some(i => i.naturalWidth > 0)"), 5000), await js(f, "[...document.querySelectorAll('.tc-tiddler-body img')].map(i => i.src).join()"));
	await add(f, "In the folder", "z");
	fs.mkdirSync(path.dirname(back2));
	// What has just been written is not on the disk yet
	await askList("convert", "wikifolder://" + dir, back2);
	const g = recordOf(back2);
	ok("a folder becomes a file, which opens", !!g && await until(() => js(g, READY.tw5), 15000) && await textIn(g, "Mine") === TEXT && await textIn(g, "In the folder") === "z");
	ok("without the parts of a server", await js(g, "!$tw.syncadaptor && !$tw.wiki.tiddlerExists('$:/plugins/tiddlywiki/tiddlyweb')"));
	await js(g, "$tw.wiki.addTiddler({title: '$:/StoryList', list: 'Picture'}); 1");
	ok("with its pictures, too", await until(() => js(g, "[...document.querySelectorAll('.tc-tiddler-body img')].some(i => i.naturalWidth > 0)"), 5000));
	ok("both wikis they were made from are still there", fs.existsSync(file) && fs.existsSync(path.join(dir, "tiddlywiki.info")));
	for(const w of [r, f, g]) { await close(w); }
}

// ---- Plugins, themes and languages in a wiki, and editions for new ones ----

async function plugins() {
	await until(() => shell.ready);
	const file = path.join(WORK, "Neu.html"), old = path.join(WORK, "Alt.html"), classic = path.join(WORK, "Classic.html"), dir = path.join(WORK, "Ordner"), infoFile = path.join(dir, "tiddlywiki.info"), info = () => JSON.parse(fs.readFileSync(infoFile, "utf8"));
	const start = read(fs.readFileSync(EMPTY, "utf8"));
	fs.writeFileSync(file, start.build(new Map(start.tiddlers).set("Mine", {title: "Mine", text: TEXT}).set("$:/plugins/me/tool", {title: "$:/plugins/me/tool", type: "application/json", "plugin-type": "plugin", version: "1.2", text: "{\"tiddlers\":{}}"})));
	fs.copyFileSync(fixture("5.3.6"), old);
	fs.copyFileSync(path.join(FIX, "classic-2.10.2.html"), classic);
	fs.mkdirSync(dir);
	fs.writeFileSync(infoFile, '{\n  "plugins": ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"],\n  "themes": ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]\n}\n');
	for(const w of [old, classic]) { await close(await open(w)); }
	let r = await open(file), f = await open(dir);
	// The buttons of an entry, and the rows in its list of plugins
	const LISTED = "document.querySelector('.td-plugins')", item = name => "[...document.querySelectorAll('.td-plugin')].find(p => p.innerText.trim().startsWith(" + JSON.stringify(name) + "))", foot = () => page("(document.querySelector('.td-plugins-foot') || {innerText: ''}).innerText"),
		press = what => until(() => page("(" + what + ").click(); 1"), 6000), ticked = name => page("(" + item(name) + ").querySelector('input').checked"), tick = name => press("(" + item(name) + ").querySelector('input')"),
		badge = name => page("(b => b ? b.textContent : '')(" + rowOf(name) + ".querySelector('.td-wikilist-button-plugins .td-count'))"), apply = () => press("document.querySelector('.td-plugins-foot .td-primary')"),
		idle = () => until(() => back("$tw.wiki.getTiddlerText('$:/temp/TiddlyDesktop-X/plugins') === ''"), 15000), section = n => press("document.querySelectorAll('.td-plugins-section')[" + n + "]"),
		advanced = async(name, open = true) => { const now = () => page("!!" + rowOf(name) + ".querySelector('.td-wiki-advanced')"); if(await now() !== open) { await press(rowOf(name) + ".querySelector('.td-wikilist-button-advanced')"); await until(async() => await now() === open, 3000); } },
		list = async name => { await page("document.body.click(); 1"); await until(() => page("!" + LISTED), 3000); await advanced(name); await press(rowOf(name) + ".querySelector('.td-wikilist-button-plugins')"); return until(() => page("document.querySelectorAll('.td-plugin').length > 5"), 15000); };

	await advanced("Neu");
	ok("the button says how many can be updated", await until(async() => await badge("Neu") === "1", 8000), await badge("Neu"));
	ok("and lists what there is", await list("Neu"), await page(LISTED + ".innerText"));
	ok("in three parts, the one with something new first", (await page("[...document.querySelectorAll('.td-plugins-section')].map(b => b.innerText.replace(/\\s+/g, ' ').trim()).join()")) === "Plugins 1,Themes,Languages" && /^Tool/.test(await page("document.querySelector('.td-plugin').innerText.trim()")));
	ok("from TiddlyWiki and from the folder", await page("!!" + item("Markdown") + " && !!" + item("Groundwork") + " && /1\\.2.*1\\.3/.test(" + item("Tool") + ".innerText)"));
	ok("without what would do nothing in a file", !await page("!!" + item("TiddlyWeb") + " || !!" + item("TiddlyDesktop X")));
	await section(1);
	ok("themes", await until(() => page("!!" + item("Vanilla") + " && !" + item("Markdown")), 3000) && await ticked("Vanilla"));
	await section(2);
	ok("languages, called what people call them", await until(() => page("!!" + item("Deutsch")), 3000) && await page("document.querySelectorAll('.td-plugin').length > 30"));
	await section(0);

	await add(r, "Not saved", "x");
	await until(() => js(r, "$tw.saverHandler.isDirty()"));
	await press("(" + item("Tool") + ").querySelector('button')");
	ok("nothing happens to a wiki with unsaved changes", await until(() => page("/changes that are not saved/.test(" + LISTED + ".innerText)"), 6000) && read(fs.readFileSync(file, "utf8")).tiddlers.get("$:/plugins/me/tool").version === "1.2", await page(LISTED + ".innerText.slice(0, 200)"));
	await saveNow(r);
	await until(() => texts(file)["Not saved"] === "x");
	await press("(" + item("Tool") + ").querySelector('button')");
	ok("one can be updated", await until(() => read(fs.readFileSync(file, "utf8")).tiddlers.get("$:/plugins/me/tool").version === "1.3", 15000));
	ok("with what it needs", !!read(fs.readFileSync(file, "utf8")).tiddlers.get("$:/plugins/me/base"));
	ok("the open wiki has it at once", await until(() => js(r, "(document.getElementById('tool-is-there') || {}).textContent"), 15000) === "1.3" && await textIn(r, "Mine") === TEXT && await textIn(r, "Not saved") === "x");
	await idle();
	ok("and nothing is left to update", await until(async() => await badge("Neu") === "" && await foot() === "", 5000), await foot());

	await tick("CodeMirror Close Brackets");
	ok("choosing one chooses what it needs", await until(async() => await ticked("CodeMirror Close Brackets") && await page("[...document.querySelectorAll('.td-plugin')].filter(p => p.querySelector('input').checked && p.innerText.startsWith('CodeMirror')).length >= 2"), 4000));
	ok("and says how much is going to change", await until(async() => /Apply changes \((?:[2-9])\)/.test(await foot()), 3000), await foot());
	await press("[...document.querySelectorAll('.td-plugins-foot button')][1]");
	ok("which can be called off", await until(async() => await foot() === "" && !await ticked("CodeMirror Close Brackets"), 4000), await foot());
	// Opened again, nothing of it is left, however it was called off. With a real mouse, as what is under it is what closes the list.
	const mouse = async what => {
		const at = await page("(e => { e.scrollIntoView({block: 'center'}); const b = e.getBoundingClientRect(); return {x: Math.round(b.left + Math.min(b.width, 40) / 2), y: Math.round(b.top + b.height / 2)}; })(" + what + ")");
		for(const type of ["mouseDown", "mouseUp"]) { win(LIST).webContents.sendInputEvent(Object.assign({type, button: "left", clickCount: 1}, at)); }
	};
	const PLUGINS = rowOf("Neu") + ".querySelector('.td-wikilist-button-plugins')", chosen = () => page("[...document.querySelectorAll('.td-plugin')].filter(p => /^(Markdown|CodeMirror)/.test(p.innerText.trim()) && p.querySelector('input').checked).length"), closed = () => until(() => page("!" + LISTED), 3000);
	for(const [how, leave] of [["with the button", () => mouse("[...document.querySelectorAll('.td-plugins-foot button')][1]")], ["by a click beside the list", () => mouse("document.querySelector('.td-wikilist-button-open, .td-wikilist h2, .td-title, body')")], ["with the button of the list", () => mouse(PLUGINS)]]) {
		for(const name of ["Markdown", "CodeMirror Close Brackets"]) { await mouse("(" + item(name) + ").querySelector('input')"); await until(() => ticked(name), 3000); }
		const before = await chosen();
		await leave();
		await sleep(300);
		if(await page("!!" + LISTED)) { await mouse(PLUGINS); await closed(); }
		await advanced("Neu");
		await mouse(PLUGINS);
		await until(() => page("document.querySelectorAll('.td-plugin').length > 5"), 15000);
		await idle();
		ok("nothing is left of it after it was opened again, called off " + how, before >= 3 && await until(async() => await chosen() === 0, 1500) && await foot() === "", before + ", " + await chosen() + ", " + await foot());
	}
	await tick("Groundwork");
	ok("taking out what another one needs says so", await until(() => page("/Needed by Tool/.test(" + item("Groundwork") + ".innerText)"), 4000), await page(item("Groundwork") + ".innerText"));
	await tick("Tool");
	await tick("Markdown");
	await until(async() => /\(3\)/.test(await foot()), 3000);
	await apply();
	ok("several at once", await until(() => { const t = read(fs.readFileSync(file, "utf8")).tiddlers; return !t.get("$:/plugins/me/tool") && !t.get("$:/plugins/me/base") && t.get("$:/plugins/tiddlywiki/markdown"); }, 15000), await foot());
	ok("the open wiki follows", await until(() => js(r, "!document.getElementById('tool-is-there') && $tw.wiki.tiddlerExists('$:/plugins/tiddlywiki/markdown')"), 15000));
	await idle();
	ok("all of it is in the history", (await askList("history-list", "wikifile://" + file)).length >= 3);
	ok("the wiki can still be saved", await (async() => { await until(() => js(r, READY.tw5)); await add(r, "After", "y"); await saveNow(r); return until(() => texts(file).After === "y", 6000); })());
	{
		const field = "document.querySelector('.td-plugins-head input')", look = text => page("{ const i = " + field + "; i.value = " + JSON.stringify(text) + "; i.dispatchEvent(new Event('input')); 1 }"), shown = () => page("[...document.querySelectorAll('.td-plugins-list h3, .td-plugin')].map(e => e.tagName === 'H3' ? '#' + e.innerText.trim() : e.innerText.trim().split('\\n')[0]).join()");
		await look("DEUTSCH");
		ok("the search looks in all three parts", await until(async() => /^#Languages,Deutsch/.test(await shown()), 3000), await shown());
		await look("nothing like this");
		ok("and says when there is nothing", await until(() => page("/Nothing was found/.test(" + LISTED + ".innerText)"), 3000));
		await look("");
	}

	// A folder wiki only names them
	ok("a folder wiki has the same list", await list("Ordner") && await until(() => page("!!" + item("Tool")), 5000) && await back("$tw.wiki.getTiddlerText('$:/temp/TiddlyDesktop-X/plugins') === ''"));
	ok("but not what it saves with, which it has already", !await page("!!" + item("TiddlyWeb")));
	await js(f, "$tw.wiki.addTiddler({title: 'Just now', text: 'z'}); 1");
	await tick("Tool");
	await until(async() => /\(2\)/.test(await foot()), 3000);
	await apply();
	ok("they are named in its file", await until(() => info().plugins.slice().sort().join() === "me/base,me/tool,tiddlywiki/filesystem,tiddlywiki/tiddlyweb", 15000), fs.readFileSync(infoFile, "utf8"));
	ok("its server starts again with them, and has what was just written", await until(() => js(f, "!!document.getElementById('tool-is-there') && $tw.wiki.getTiddlerText('Just now') === 'z'"), 20000));
	await idle();
	await close(f);
	await tick("Tool");
	await tick("Groundwork");
	await until(async() => /\(2\)/.test(await foot()), 3000);
	await apply();
	ok("it need not be open for that", await until(() => info().plugins.join() === "tiddlywiki/tiddlyweb,tiddlywiki/filesystem", 15000) && !recordOf(dir));
	await idle();

	// With an older TiddlyWiki
	ok("an older wiki has a list as well", await list("Alt"));
	ok("which says that TiddlyWiki comes first", await until(() => page("/This wiki has TiddlyWiki 5\\.3\\.6/.test(" + LISTED + ".innerText)"), 5000) && await page("!document.querySelector('.td-plugins-all')"));
	await press("document.querySelector('.td-plugins-note button')");
	ok("and leads to the question", await until(() => page("!!" + rowOf("Alt") + ".querySelector('.td-is-ask') && !" + LISTED), 4000));
	await advanced("Classic");
	ok("a Classic wiki has no such button", await page("!" + rowOf("Classic") + ".querySelector('.td-wikilist-button-plugins')"));

	// More folders, chosen in the settings
	const S = "$:/TiddlyDesktop/Settings", night = path.join(LIBRARY, "chosen"), settings = code => win("backstage://" + S).webContents.executeJavaScript(code), folders = () => settings("[...document.querySelectorAll('.td-folder')].map(e => e.innerText.replace(/\\s+/g, ' ')).join('|')");
	await press("[...document.querySelectorAll('.td-toolbar button')].find(b => b.textContent.trim() === 'Settings')");
	await sees(S, "[...document.querySelectorAll('.tc-table-of-contents a')].find(a => a.textContent.trim() === 'Plugins and editions').click() || 1");
	ok("the settings show where they come from", await until(async() => { const t = await folders(); return t.includes(path.join(LIBRARY, "given") + " Found: 2 · from TIDDLYWIKI_PLUGIN_PATH") && t.includes("Found: 1 · from TIDDLYWIKI_EDITION_PATH"); }, 5000), await folders());
	ok("which can not be taken away there", await settings("!document.querySelector('.td-folder button')"));
	dialog.showOpenDialog = async() => ({filePaths: [night]});
	await settings("document.querySelectorAll('.td-file-input-wrapper input')[1].click(); 1");
	ok("a folder can be added", await until(async() => (await folders()).includes(night + " Found: 1 remove"), 6000), await folders());
	ok("everything that starts TiddlyWiki gets it", process.env.TIDDLYWIKI_THEME_PATH === night, process.env.TIDDLYWIKI_THEME_PATH);
	await list("Ordner");
	await section(1);
	await tick("Night");
	await until(async() => /\(1\)/.test(await foot()), 3000);
	await apply();
	await until(() => (info().themes || []).includes("me/night"), 15000);
	await idle();
	f = await open(dir);
	ok("a folder wiki finds what is in it", await js(f, "$tw.wiki.getTiddler('$:/themes/me/night').fields.version") === "1.0.0", JSON.stringify(info()));
	await until(async() => await settings("!!document.querySelector('.td-folder button')"));
	await settings("document.querySelector('.td-folder button').click(); 1");
	ok("and taken away again", await until(async() => !(await folders()).includes(night) && !process.env.TIDDLYWIKI_THEME_PATH, 6000), await folders());

	// Editions
	await page("document.body.click(); 1");
	const create = async(n, dest) => {
		dialog.showSaveDialog = async() => ({filePath: dest});
		await press("document.querySelector('.td-create-wiki-dropdown') || [...document.querySelectorAll('.td-toolbar button')].find(b => /Create new wiki/.test(b.textContent))");
		await until(() => page("!!document.querySelector('.td-edition')"), 4000);
		ok("editions are among the templates", await page("/^start\\s+To begin with/.test(document.querySelector('.td-edition').innerText.trim())"), await page("document.querySelector('.td-edition').innerText"));
		await press("document.querySelectorAll('.td-edition input')[" + n + "]");
		return until(() => recordOf(dest), 15000);
	};
	const madeFile = await create(0, path.join(WORK, "From an edition.html")), madeFolder = await create(1, path.join(WORK, "From an edition")), has = "$tw.wiki.getTiddlerText('Hello') === 'World' && !!document.getElementById('tool-is-there')";
	ok("one becomes a file", !!madeFile && madeFile.kind === "tw5" && await until(() => js(madeFile, has), 15000));
	ok("or a folder", !!madeFolder && madeFolder.kind === "folder" && await until(() => js(madeFolder, has), 15000));
	await js(madeFolder, "$tw.wiki.addTiddler({title: 'First', text: '1'}); 1");
	ok("which can save", await until(() => fs.existsSync(path.join(WORK, "From an edition", "tiddlers", "First.tid")), 6000));
	ok("and the edition is as it was", fs.readdirSync(path.join(LIBRARY, "editions", "start", "tiddlers")).join() === "Hello.tid");
	for(const w of [r, f, madeFile, madeFolder]) { await close(w); }
	ok("without a word about any of it", !asked.length, JSON.stringify(asked));
}

// ---- Links between wikis ----

async function links() {
	await until(() => shell.ready);
	const place = path.join(WORK, "Links"), book = path.join(place, "Cook book ü.html"), notes = path.join(place, "Notes.html"), old = path.join(place, "Classic.html"), TITLE = "Pan [cakes] | 100% (süß)";
	fs.mkdirSync(place);
	const make = (file, tiddlers) => { const w = read(fs.readFileSync(EMPTY, "utf8")), all = new Map(w.tiddlers); for(const [t, text] of Object.entries(tiddlers)) { all.set(t, {title: t, text}); } fs.writeFileSync(file, w.build(all)); };
	make(book, {[TITLE]: "Flour", Plain: "Salt"});
	let b = await open(book);
	// The menu that a right click opens
	let items = [];
	Menu.prototype.popup = function() { items = this.items; };
	await js(b, "$tw.wiki.addTiddler({title: '$:/StoryList', list: [" + JSON.stringify(TITLE) + "]}); 1");
	await until(() => js(b, "document.querySelectorAll('.tc-title').length === 1"));
	const at = await until(() => js(b, "(e => { const r = e.getBoundingClientRect(); return e.textContent.includes('Pan') && {x: Math.round(r.left + 20), y: Math.round(r.top + 10)}; })(document.querySelector('.tc-title'))"));
	b.win.moveTop();
	for(const type of ["mouseDown", "mouseUp"]) { b.win.webContents.sendInputEvent({type, button: "right", clickCount: 1, ...at}); }
	const copy = await until(() => items.find(i => /^Copy link to/.test(i.label)), 4000);
	ok("a right click offers a link to the tiddler", !!copy && copy.label.includes(TITLE), items.map(i => i.label).join());
	electron.clipboard.writeText("");
	if(copy) { copy.click(); }
	const link = await electron.clipboard.readText();
	ok("written the way TiddlyWiki writes it", /^\[ext\[Pan \[cakes {4}100% \(süß\)\|tiddlydesktop:Cook%20book%20ü\.html#Pan%20%5Bcakes%5D/.test(link) || link.startsWith("[ext["), link);
	// The tools open at the element itself
	const wc = b.win.webContents, inspect = items.find(i => i.label === "Inspect element"), chosen = [], real = wc.inspectElement;
	wc.inspectElement = (...place) => { chosen.push(place.join()); return real.apply(wc, place); };
	ok("and to look at the element itself, at the very end", !!inspect && inspect === items[items.length - 1]);
	if(inspect) { inspect.click(); }
	ok("which opens the developer tools there", chosen.join() === at.x + "," + at.y && await until(() => wc.isDevToolsOpened(), 8000), chosen.join());
	wc.closeDevTools();
	await until(() => !wc.isDevToolsOpened(), 4000);
	await close(b);
	make(notes, {Linking: "See " + link + " and [[Plain|./Cook%20book%20ü.html#Plain]] and [ext[lost|tiddlydesktop:Nowhere.html#X]]", "$:/DefaultTiddlers": "Linking"});
	const n = await open(notes), click = async i => { n.win.focus(); await js(n, "document.querySelectorAll('.tc-tiddler-body a')[" + i + "].click(); 1"); };
	await click(0);
	ok("a link opens the other wiki at the tiddler", await until(async() => { b = recordOf(book); return b && await js(b, "[...document.querySelectorAll('.tc-title')].some(e => e.textContent.trim() === " + JSON.stringify(TITLE) + ")"); }, 12000));
	await js(n, "Object.assign(document.body.appendChild(document.createElement('a')), {id: 'file-link', href: './Cook%20book%20ü.html#Plain'}).click(); 1");
	ok("a plain link to its file does so, too", await until(() => js(b, "[...document.querySelectorAll('.tc-title')].some(e => e.textContent.trim() === 'Plain')"), 8000));
	const river = await js(b, "$tw.wiki.getTiddlerList('$:/StoryList').join('~')");
	ok("beside what was open, and nothing else", river.includes(TITLE) && river.includes("Plain") && !river.includes("Filter"), river);
	answers.box = 1;
	await js(n, "[...document.querySelectorAll('.tc-tiddler-body a')].find(a => a.textContent === 'lost').click(); 1");
	ok("a link to a wiki that is not there says so", await until(() => asked.some(a => /“Nowhere\.html” is not in the list/.test(a[1])), 6000), JSON.stringify(asked.slice(-2)));

	fs.copyFileSync(path.join(FIX, "classic-2.10.2.html"), old);
	const c = await open(old);
	await js(c, "store.saveTiddler('From Classic', 'From Classic', '[[Title|tiddlydesktop:Cook%20book%20ü.html#Plain]]', 'me', new Date(), '', {}); story.displayTiddler(null, 'From Classic'); saveChanges(); 1");
	await until(() => fs.readFileSync(old, "utf8").includes("From Classic"));
	await js(b, "$tw.wiki.addTiddler({title: '$:/StoryList', list: ''}); 1");
	await js(c, "[...document.querySelectorAll('.viewer a')].find(a => a.textContent === 'Title').click(); 1");
	ok("a link in a Classic wiki works, too", await until(() => js(b, "[...document.querySelectorAll('.tc-title')].some(e => e.textContent.trim() === 'Plain')"), 8000));
	ok("none of this has asked another program", !opened.length, opened.join());

	const row = rowOf("Cook book");
	await until(() => page(row + ".querySelector('.td-wikilist-button-advanced').click(); 1"));
	await until(() => page(row + ".querySelector('.td-wikilist-button-links').click(); 1"));
	const LINKS = "$:/TiddlyDesktop-X/Links";
	ok("the list shows who links to a wiki", await until(() => win("backstage://" + LINKS).isVisible(), 6000) && await sees(LINKS, "/From Classic/.test(document.body.textContent) && /Linking/.test(document.body.textContent) && document.querySelectorAll('.td-found').length === 3"), await sees(LINKS, "document.body.innerText"));
	await js(c, "story.closeAllTiddlers(); 1");
	await sees(LINKS, "[...document.querySelectorAll('.td-found')].find(e => /From Classic/.test(e.textContent)).click() || 1");
	ok("and leads there", await until(() => js(c, "!!document.querySelector('[tiddler=\"From Classic\"]')"), 6000));
	await page("Object.assign(document.querySelector('.td-search input'), {value: 'Flour'}).dispatchEvent(new Event('input', {bubbles: true})); 1");
	await until(() => page("document.querySelector('.td-found-row .td-copy-link').click() || 1"), 6000);
	ok("a search result gives its link", await until(async() => (await electron.clipboard.readText()).startsWith("[ext[Pan"), 4000));
	await page("document.querySelectorAll('.td-found-row')[0].querySelectorAll('.td-copy-link')[1].click(); 1");
	ok("or its address, for other programs", await until(async() => /^tiddlydesktop:[^\s"]+#Pan[^\s"]*$/.test(await electron.clipboard.readText()), 4000), await electron.clipboard.readText());
	const html = electron.ClipboardItem ? await (await electron.clipboard.read())[0].getType("text/html").then(b => b.text()) : electron.clipboard.readHTML();
	ok("which is a link with a name in an e-mail", /<a href="tiddlydesktop:[^"]+#Pan[^"]*">Pan[^<]*<\/a>/.test(html), html);
	for(const w of [n, b, c]) { await close(w); }
}

// A link to a tiddler in another wiki, from the text that somebody is writing
async function writing() {
	await until(() => shell.ready);
	const place = path.join(WORK, "Writing"), notes = path.join(place, "Notes.html"), book = path.join(place, "Cook book.html"), twin = path.join(place, "other", "Notes.html"), old = path.join(place, "Classic.html"), dir = path.join(place, "Folder");
	const make = (file, tiddlers) => { const w = read(fs.readFileSync(EMPTY, "utf8")), all = new Map(w.tiddlers); for(const [t, text] of Object.entries(tiddlers)) { all.set(t, Object.assign({title: t}, typeof text === "string" ? {text} : text)); } fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, w.build(all)); };
	make(notes, {Today: "We ate well.", Mark: {text: "Read ", type: "text/x-markdown"}, "Apple of my own": "here"});
	make(book, {"Apple pie [old]": "Peel them", "Apple: crumble": "Butter", Pancakes: "with apple sauce"});
	make(twin, {"A: twin": "of the same name"});
	fs.copyFileSync(path.join(FIX, "classic-2.10.2.html"), old);
	fs.mkdirSync(path.join(dir, "tiddlers"), {recursive: true});
	fs.writeFileSync(path.join(dir, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}));
	fs.writeFileSync(path.join(dir, "tiddlers", "Quince.tid"), "title: Quince jam\n\nSugar");
	for(const file of [book, twin, dir]) { await close(await open(file)); }

	const n = await open(notes), c = await open(old), item = Menu.getApplicationMenu().items.find(i => i.label === "Edit").submenu.items.find(i => i.label.startsWith("Link to a Tiddler"));
	const bar = r => shell.view.bars.get(r.win), inBar = (r, code) => askPage(bar(r).view.webContents, code);
	const start = async r => { r.win.moveTop(); item.click(item, r.win); await until(() => inBar(r, "document.body.className === 'link' && document.activeElement.id === 'query'")); };
	const type = (r, text) => inBar(r, "Object.assign(document.getElementById('query'), {value: " + JSON.stringify(text) + "}).dispatchEvent(new Event('input')); 1");
	const rows = r => inBar(r, "[...document.querySelectorAll('#hits li')].map(li => li.querySelector('b').textContent).join('~')");
	// This may close the bar, and then it can be gone before it has answered
	const act = (r, code) => { const b = bar(r); return inBar(r, code).catch(e => { if(bar(r) === b) { throw e; } }); };
	const key = (r, name) => act(r, "document.getElementById('query').dispatchEvent(new KeyboardEvent('keydown', {key: '" + name + "', bubbles: true, cancelable: true})); 1");
	const edit = async(title, from, to) => {
		await js(n, "$tw.wiki.addTiddler({title: '$:/StoryList', list: [" + JSON.stringify(title) + "]}); 1");
		await until(() => js(n, "document.querySelectorAll('.tc-title').length === 1"));
		await js(n, "[...document.querySelectorAll('.tc-tiddler-controls button')].find(b => /edit/i.test(b.getAttribute('aria-label'))).click(); 1");
		return until(() => js(n, "(f => { const t = f.contentDocument.querySelector('textarea'); f.contentWindow.focus(); t.focus(); t.setSelectionRange(" + from + ", " + to + "); return document.activeElement === f; })(document.querySelector('.tc-tiddler-edit-frame iframe'))"));
	};
	const text = () => js(n, "document.querySelector('.tc-tiddler-edit-frame iframe').contentDocument.querySelector('textarea').value"), gone = r => until(() => !bar(r), 4000);

	ok("there are keys for it", item.accelerator === "CmdOrCtrl+K");
	await edit("Today", 6, 7);
	await start(n);
	await type(n, "apple");
	const all = await until(() => rows(n));
	ok("tiddlers of the other wikis are found, best first, and none of this one", all === "Apple: crumble~Apple pie [old]~Pancakes" || all === "Apple pie [old]~Apple: crumble~Pancakes", all);
	await type(n, "apple pie");
	await key(n, "Enter");
	ok("Enter takes the first, even before it is shown", await gone(n));
	ok("the link is where the cursor was, and the space that was selected has stayed", await until(async() => await text() === "We ate [ext[Apple pie [old |tiddlydesktop:Cook%20book.html#Apple%20pie%20%5Bold%5D]]well."), await text());
	ok("and TiddlyWiki has noticed", await until(() => js(n, "$tw.wiki.getTiddlerText(\"Draft of 'Today'\").includes('tiddlydesktop:Cook')")));
	await js(n, "document.querySelector('.tc-tiddler-edit-frame iframe').contentDocument.execCommand('undo'); 1");
	ok("one step back takes it away", await text() === "We ate well.", await text());

	// The words that are selected become the text of the link
	await js(n, "document.querySelector('.tc-tiddler-edit-frame iframe').contentDocument.querySelector('textarea').setSelectionRange(3, 7); 1");
	await start(n);
	ok("what is selected is looked for", await inBar(n, "document.getElementById('query').value") === "ate");
	await type(n, "quince");
	ok("in folder wikis, too", await until(async() => await rows(n) === "Quince jam"), await rows(n));
	await key(n, "ArrowDown");
	await key(n, "Enter");
	await gone(n);
	ok("and becomes the text of the link", await text() === "We [ext[ate|tiddlydesktop:Folder#Quince%20jam]] well.", await text());

	let items = [];
	Menu.prototype.popup = function() { items = this.items; };
	const at = await js(n, "(r => ({x: Math.round(r.left + 60), y: Math.round(r.top + 14)}))(document.querySelector('.tc-tiddler-edit-frame iframe').getBoundingClientRect())");
	n.win.moveTop();
	for(const what of ["mouseDown", "mouseUp"]) { n.win.webContents.sendInputEvent({type: what, button: "right", clickCount: 1, ...at}); }
	const entry = await until(() => items.find(i => /^Link to a tiddler/.test(i.label)), 4000);
	ok("a right click on a text offers it", !!entry, items.map(i => i.label).join());
	if(entry) {
		entry.click();
		ok("and opens it", !!await until(() => inBar(n, "document.body.className === 'link'")));
		await key(n, "Escape");
		await gone(n);
	}

	// A wiki of the same name is closer than the one that is meant: this one itself
	await js(n, "(t => { t.value = ''; t.dispatchEvent(new Event('input')); })(document.querySelector('.tc-tiddler-edit-frame iframe').contentDocument.querySelector('textarea')); 1");
	await start(n);
	await type(n, "twin");
	await until(async() => await rows(n) === "A: twin");
	await act(n, "(li => { li.click(); li.click(); })(document.querySelector('#hits li')); 1");
	await gone(n);
	const far = /^\[ext\[A: twin\|(file:.*#A%3A%20twin)\]\]$/.exec(await text());
	ok("another wiki of the same name gets its whole address, once for a double click", !!far && far[1].includes("/other/Notes.html"), await text());
	const before = asked.length;
	if(far) { await js(n, "Object.assign(document.body.appendChild(document.createElement('a')), {href: " + JSON.stringify(far[1]) + "}).click(); 1"); }
	const t = await until(() => [...shell.windows.values()].find(r => r.path === twin), 6000);
	ok("which leads there", !!t && await until(() => js(t, "[...document.querySelectorAll('.tc-title')].some(e => e.textContent.trim() === 'A: twin')"), 12000), t ? await js(t, "document.title + ' ' + document.readyState + ' ' + location.href + ' ' + (window.$tw && $tw.wiki.getTiddlerText('$:/HistoryList')) + ' ' + document.querySelectorAll('.tc-title').length") + " live " + t.isLive : "not open " + asked.concat(opened).join());
	// A link by hand has no target. The wiki has changes that are not saved, and stays.
	ok("without a question about the wiki it is in", asked.length === before, JSON.stringify(asked.slice(before)));
	if(t) { await close(t); }

	await start(n);
	await type(n, "cook book");
	ok("a wiki itself can be linked to", await until(async() => /The wiki itself, Cook book\.html/.test(await inBar(n, "document.getElementById('hits').textContent"))));
	await type(n, "nowhere to be found");
	ok("nothing found is said", await until(async() => /^No tiddler/.test(await inBar(n, "document.getElementById('say').textContent"))));
	await key(n, "Enter");
	const seen = await text();
	await key(n, "Escape");
	ok("Escape leaves everything as it is", await gone(n) && await text() === seen);

	await edit("Mark", 5, 5);
	await start(n);
	await type(n, "pancakes");
	await until(() => rows(n));
	await key(n, "Enter");
	await gone(n);
	ok("Markdown gets a link of its own kind", await text() === "Read [Pancakes](tiddlydesktop:Cook%20book.html#Pancakes)", await text());

	await js(n, "$tw.wiki.addTiddler({title: '$:/StoryList', list: ''}); document.querySelector('.tc-sidebar-search input').focus(); 1");
	ok("the field that TiddlyWiki searches with has the cursor", await until(() => js(n, "document.activeElement.type === 'search'")));
	electron.clipboard.writeText("");
	await start(n);
	ok("which is no place for a link, and it says what will happen", /will be copied/.test(await inBar(n, "document.getElementById('say').textContent")));
	await type(n, "pancakes");
	await until(() => rows(n));
	await key(n, "Enter");
	ok("and copies the link", await until(async() => await electron.clipboard.readText() === "[ext[Pancakes|tiddlydesktop:Cook%20book.html#Pancakes]]", 4000), await electron.clipboard.readText());
	await until(() => inBar(n, "/copied/.test(document.getElementById('say').textContent)"));
	const page = n.win.webContents, focus = page.focus;
	let taken = 0;
	page.focus = () => { taken++; };
	ok("then goes by itself, without coming to the front again", await until(() => !bar(n), 6000) && !taken, taken);
	page.focus = focus;

	await js(c, "story.displayTiddler(null, 'GettingStarted', DEFAULT_EDIT_TEMPLATE); (t => { t.value = 'See '; t.focus(); t.setSelectionRange(4, 4); })(document.querySelector('.editor textarea')); 1");
	await start(c);
	await type(c, "pancakes");
	await until(() => rows(c));
	await key(c, "Enter");
	await gone(c);
	ok("Classic gets a link of its own kind", await js(c, "document.querySelector('.editor textarea').value") === "See [[Pancakes|tiddlydesktop:Cook%20book.html#Pancakes]]", await js(c, "document.querySelector('.editor textarea').value"));
	answers.close = 1;
	for(const r of [n, c]) { await close(r); }
}

// What the address of another wiki may become, while somebody writes it. All of it is typed, as by a person.
async function suggesting() {
	await until(() => shell.ready);
	const place = path.join(WORK, "Suggesting"), notes = path.join(place, "Notes.html"), book = path.join(place, "Cook book.html"), secret = path.join(place, "Diary.html"), trips = path.join(place, "Trips.html"), old = path.join(place, "Classic.html"), mirror = path.join(place, "Mirror.html"), {TiddlyWiki} = require("tiddlywiki");
	const make = (file, tiddlers) => { const w = read(fs.readFileSync(EMPTY, "utf8")), all = new Map(w.tiddlers); for(const t of tiddlers) { all.set(t.title, Object.assign({text: ""}, t)); } fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, w.build(all)); };
	make(notes, [{title: "Today"}, {title: "Mark", type: "text/x-markdown"}, {title: "Long", text: "line\n".repeat(60)}]);
	make(book, [{title: "Apple pie [old]", modified: "20270103000000000"}, {title: "Pancakes", modified: "20270102000000000"}, {title: "Pan fried fish", text: "With lemon and a little butter."}, {title: "$:/state/pan"}, {title: "$:/SiteTitle", text: "My recipes"}, {title: "$:/SiteSubtitle"}]);
	make(trips, [{title: "Lemon trees", text: "In Sicily"}, {title: "$:/SiteTitle", text: "Travel"}, {title: "$:/SiteSubtitle"}]);
	make(secret, [{title: "$:/SiteTitle", text: "Diary"}, {title: "$:/SiteSubtitle"}]);
	fs.copyFileSync(path.join(FIX, "classic-2.10.2.html"), old);
	const $tw = TiddlyWiki(), plugin = (() => { $tw.boot.argv = []; $tw.boot.boot(); return $tw.loadPluginFolder(path.join(path.dirname(require.resolve("tiddlywiki/package.json")), "plugins", "tiddlywiki", "codemirror")); })();
	make(mirror, [{title: "Today"}, plugin]);
	for(const file of [book, trips, secret]) { await close(await open(file)); }
	// Nobody can open it without its password
	fs.writeFileSync(secret, fs.readFileSync(EMPTY, "utf8").replace(/<script class="tiddlywiki-tiddler-store"[^]*?<\/script>/, "<pre id=\"encryptedStoreArea\" type=\"text/plain\" style=\"display:none;\">{&quot;iv&quot;:1}</pre>"));
	await until(() => page("document.body.textContent.includes('My recipes')"), 5000);

	const bar = r => { const b = shell.view.bars.get(r.win); return b && b.suggests() ? b : null; }, inBar = (r, code) => bar(r) ? askPage(bar(r).view.webContents, code).catch(() => "") : "", gone = r => until(() => !shell.view.bars.get(r.win), 4000);
	const rows = r => inBar(r, "[...document.querySelectorAll('#hits li')].map(li => li.querySelector('b').textContent).join('~')"), shows = (r, wanted) => until(async() => await rows(r) === wanted, 5000);
	const key = (r, keyCode) => { for(const type of ["keyDown", ...(keyCode === "Enter" ? ["char"] : []), "keyUp"]) { r.win.webContents.sendInputEvent({type, keyCode}); } };
	const type = (r, text) => { for(const keyCode of text) { for(const t of ["keyDown", "char", "keyUp"]) { r.win.webContents.sendInputEvent({type: t, keyCode}); } } };
	const edit = async(r, title, start) => {
		r.win.moveTop();
		r.win.webContents.focus();
		await js(r, "$tw.wiki.addTiddler({title: '$:/StoryList', list: [" + JSON.stringify(title) + "]}); 1");
		await until(() => js(r, "document.querySelectorAll('.tc-title').length === 1"));
		await js(r, "[...document.querySelectorAll('.tc-tiddler-controls button')].find(b => /edit/i.test(b.getAttribute('aria-label'))).click(); 1");
		return until(() => js(r, start));
	};
	const AREA = "document.querySelector('.tc-tiddler-edit-frame iframe').contentDocument.querySelector('textarea')", n = await open(notes), text = () => js(n, AREA + ".value");
	const clear = async(before = "") => { await js(n, "(t => { t.focus(); t.value = " + JSON.stringify(before) + "; t.setSelectionRange(t.value.length, t.value.length); t.dispatchEvent(new Event('input', {bubbles: true})); })(" + AREA + "); 1"); await sleep(50); };
	const IN_FRAME = "(f => { const t = f && f.contentDocument.querySelector('textarea'); if(!t) { return false; } f.contentWindow.focus(); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return document.activeElement === f; })(document.querySelector('.tc-tiddler-edit-frame iframe'))";
	await edit(n, "Today", IN_FRAME);

	// TiddlyWiki hands the keys of its framed editor to the page once more, as events that only have a few properties
	const hold = (...codes) => { for(const type of ["keyDown", "keyUp"]) { for(const keyCode of codes) { n.win.webContents.sendInputEvent({type, keyCode, modifiers: ["control"]}); } } };
	await js(n, "window.problems = []; window.addEventListener('error', e => { problems.push(e.message); }); 1");
	await clear("tiddlydesktop:Cook%20book.html bold");
	await js(n, "(t => t.setSelectionRange(t.value.length - 4, t.value.length))(" + AREA + "); 1");
	hold("Control");
	hold("Control", "B");
	ok("TiddlyWiki's keys still work in its framed editor", await until(async() => (await text()).endsWith(" ''bold''"), 4000), await text());
	ok("and Ctrl brings no error", await js(n, "problems.join() + (document.querySelector('.tc-error-form') || {textContent: ''}).textContent") === "", await js(n, "problems.join()"));
	await clear();
	type(n, "See tiddlydesktop:");
	ok("the other wikis are offered", await until(async() => { const r = await rows(n); return r.includes("My recipes") && r.includes("Diary") && !r.includes("TiddlyWiki"); }, 6000), await rows(n));
	ok("the page keeps the cursor", await js(n, "document.hasFocus() && " + AREA + " === document.querySelector('.tc-tiddler-edit-frame iframe').contentDocument.activeElement") && !bar(n).view.webContents.isFocused());
	const at = bar(n).view.getBounds(), frame = await js(n, "(r => ({x: r.left, y: r.top}))(document.querySelector('.tc-tiddler-edit-frame iframe').getBoundingClientRect())");
	ok("beside the line, where the address begins", ((at.y > frame.y && at.y < frame.y + 50) || Math.abs(at.y + at.height - frame.y) < 30) && at.x > frame.x && at.x < frame.x + 60, JSON.stringify([at, frame]));
	type(n, "coo");
	ok("what is written narrows them down", await shows(n, "My recipes"), await rows(n));
	key(n, "Enter");
	ok("Enter writes the name of one", await gone(n) && await text() === "See tiddlydesktop:Cook%20book.html", await text());
	type(n, "#");
	ok("# leads to its tiddlers, the latest first", await shows(n, "My recipes~Apple pie [old]~Pancakes~Pan fried fish"), await rows(n));
	type(n, "pan");
	ok("they are narrowed down as well", await shows(n, "Pan fried fish~Pancakes"), await rows(n));
	key(n, "Down");
	key(n, "Enter");
	ok("and the one that is chosen becomes a link", await gone(n) && await text() === "See [ext[Pancakes|tiddlydesktop:Cook%20book.html#Pancakes]]", await text());
	ok("which TiddlyWiki has noticed", await until(() => js(n, "$tw.wiki.getTiddlerText(\"Draft of 'Today'\") === 'See [ext[Pancakes|tiddlydesktop:Cook%20book.html#Pancakes]]'"), 3000));
	await js(n, "document.querySelector('.tc-tiddler-edit-frame iframe').contentDocument.execCommand('undo'); 1");
	ok("one step back takes the link away again", await text() === "See tiddlydesktop:Cook%20book.html#pan", await text());

	await clear();
	type(n, "tiddlydesktop:cook#");
	await until(() => rows(n));
	type(n, "apple");
	key(n, "Enter");
	ok("a part of the name is enough, and Enter is for what is written by then", await until(async() => await text() === "[ext[Apple pie [old |tiddlydesktop:Cook%20book.html#Apple%20pie%20%5Bold%5D]]", 5000), await text());
	// What is written is looked for everywhere, and the wikis of that name come first
	await clear();
	type(n, "tiddlydesktop:lemon");
	ok("tiddlers of all wikis are found, by title and by text", await until(async() => /^(?:Lemon trees~Pan fried fish|Pan fried fish~Lemon trees)$/.test(await rows(n)), 6000), await rows(n));
	ok("with their wiki, and the place in the text", await inBar(n, "[...document.querySelectorAll('#hits li')].map(li => [...li.children].map(e => e.textContent).join('|')).sort().join('~')") === "Lemon trees|Travel~Pan fried fish|My recipes|With lemon and a little butter.", await inBar(n, "document.getElementById('hits').innerText"));
	for(let i = 0; i < 2 && !await inBar(n, "/^Pan/.test(document.querySelector('#hits li[aria-selected=true]').textContent)"); i++) { key(n, "Down"); await sleep(100); }
	key(n, "Enter");
	ok("and the link leads to the right one", await gone(n) && await text() === "[ext[Pan fried fish|tiddlydesktop:Cook%20book.html#Pan%20fried%20fish]]", await text());
	await clear();
	type(n, "tiddlydesktop:tri");
	ok("a wiki by its name", await shows(n, "Travel"), await rows(n));
	await clear();
	type(n, "Tiddlydesktop:tri");
	ok("also when it begins with a capital letter, as on a phone", await shows(n, "Travel"), await rows(n));
	await clear();
	type(n, "See #lemon and #pan");
	await sleep(500);
	ok("nothing of this without the address", !bar(n));
	await clear();
	type(n, "[ext[so|tiddlydesktop:cook#pancakes");
	await shows(n, "Pancakes");
	key(n, "Tab");
	ok("within a link only the address is missing", await gone(n) && await text() === "[ext[so|tiddlydesktop:Cook%20book.html#Pancakes]]", await text());
	await clear();
	type(n, "[[so|tiddlydesktop:cook#pancakes");
	await shows(n, "Pancakes");
	key(n, "Enter");
	ok("a link of the wrong kind becomes the right one", await gone(n) && await text() === "[ext[so|tiddlydesktop:Cook%20book.html#Pancakes]]", await text());
	await clear();
	// A field that shows its text counts as what it shows, and not as what has been typed there before something else emptied it
	type(n, "[[so|tiddlydesktop:cook#pan");
	await until(async() => (await rows(n)).includes("Pancakes"), 5000);
	await clear();
	type(n, "c");
	await sleep(700);
	ok("a field that has been emptied has no list for what was in it", !bar(n) && await text() === "c", await rows(n));
	await clear();
	type(n, "tiddlydesktop:cook#$:/");
	ok("system tiddlers only for somebody who asks for them", await until(async() => (await rows(n)).includes("$:/state/pan"), 4000), await rows(n));
	key(n, "Escape");
	ok("Escape takes the list away, and TiddlyWiki does not hear of it", await gone(n) && await js(n, "$tw.wiki.tiddlerExists(\"Draft of 'Today'\")"));
	type(n, "p");
	await sleep(400);
	ok("and it stays away", !bar(n) && await text() === "tiddlydesktop:cook#$:/p", await text());
	key(n, "Enter");
	ok("so that Enter is for the text again", await until(async() => await text() === "tiddlydesktop:cook#$:/p\n", 2000), JSON.stringify(await text()));
	type(n, "tiddlydesktop:nowhere at all");
	await sleep(400);
	key(n, "Enter");
	ok("as it is when nothing fits", await until(async() => (await text()).endsWith("nowhere at all\n"), 2000) && !bar(n), JSON.stringify(await text()));

	await clear();
	type(n, "tiddlydesktop:diary#");
	ok("an encrypted wiki has only itself to offer, and says why", await shows(n, "Diary") && /encrypted/.test(await inBar(n, "document.getElementById('say').textContent")), await rows(n));
	await clear();
	type(n, "tiddlydesktop:cook#");
	await shows(n, "My recipes~Apple pie [old]~Pancakes~Pan fried fish");
	// Its page learns of its size a moment later, and the lines are somewhere else before that
	await until(() => inBar(n, "innerHeight > 100"), 4000);
	const where = bar(n).view.getBounds(), {x, y} = await inBar(n, "(r => ({x: r.left + 20, y: r.top + 8}))(document.querySelectorAll('#hits li')[2].getBoundingClientRect())");
	ok("the list fits into the window", where.y + where.height <= n.win.getContentBounds().height, JSON.stringify(where));
	for(const t of ["mouseMove", "mouseDown", "mouseUp"]) { bar(n).view.webContents.sendInputEvent({type: t, x: Math.round(x), y: Math.round(y), button: "left", clickCount: t === "mouseMove" ? 0 : 1}); }
	ok("a click does it, too", await gone(n) && await text() === "[ext[Pancakes|tiddlydesktop:Cook%20book.html#Pancakes]]", await text());
	type(n, "!");
	ok("and writing goes on behind it", await until(async() => (await text()).endsWith("]]!"), 2000), await text());

	await edit(n, "Long", IN_FRAME);
	// TiddlyWiki itself goes to the top of it first
	await sleep(600);
	await js(n, "window.scrollTo(0, 1e6); 1");
	type(n, "tiddlydesktop:");
	await until(() => rows(n));
	await until(async() => { const b = bar(n).view.getBounds(); return b.height > 60; }, 2000);
	const low = bar(n).view.getBounds(), line = await js(n, "document.querySelector('.tc-tiddler-edit-frame iframe').getBoundingClientRect().bottom");
	ok("at the end of a long text it is still beside the line, and in the window", low.y >= 0 && low.y + low.height <= n.win.getContentBounds().height && Math.min(Math.abs(low.y - line), Math.abs(low.y + low.height - line)) < 60, JSON.stringify([low, line, n.win.getContentBounds()]));
	await js(n, "document.querySelector('.tc-sidebar-search input').focus(); 1");
	ok("it goes with the cursor", await gone(n));

	await edit(n, "Mark", IN_FRAME);
	type(n, "[so](tiddlydesktop:cook#pancakes");
	await shows(n, "Pancakes");
	key(n, "Enter");
	await gone(n);
	type(n, " tiddlydesktop:cook#pancakes");
	await shows(n, "Pancakes");
	key(n, "Enter");
	ok("Markdown gets links of its own kind", await gone(n) && await text() === "[so](tiddlydesktop:Cook%20book.html#Pancakes) [Pancakes](tiddlydesktop:Cook%20book.html#Pancakes)", await text());

	// Other places for a text: a field with one line, and editors of plugins. The first of these shows its text, the second one nothing but a picture of it.
	const other = async(name, start, value, wanted) => {
		await js(n, start + "; 1");
		type(n, "So tiddlydesktop:cook#panc");
		await shows(n, "Pancakes");
		const b = bar(n) && bar(n).view.getBounds(), e = await js(n, "(r => ({x: r.left, y: r.bottom, w: r.width}))(document.activeElement.getBoundingClientRect())");
		ok(name + ": the list is there", !!b && Math.abs(b.y - e.y) < 60, JSON.stringify([b, e]));
		key(n, "Enter");
		ok(name + ": and writes the link", await until(async() => await js(n, value) === wanted, 4000), await js(n, value));
		await gone(n);
	};
	const LINK = "So [ext[Pancakes|tiddlydesktop:Cook%20book.html#Pancakes]]", FIRST = "(e => { e.style.cssText += 'position:fixed;left:200px;top:100px;width:600px;min-height:30px;z-index:9999'; document.body.append(e); e.focus(); })";
	await other("a field", "window.field = Object.assign(document.createElement('input'), {type: 'text'}); " + FIRST + "(window.field)", "window.field.value", "So tiddlydesktop:Cook%20book.html#Pancakes");
	await other("a part of the page", "window.part = Object.assign(document.createElement('div'), {contentEditable: 'true'}); " + FIRST + "(window.part)", "window.part.textContent.replace(/\\u00a0/g, ' ')", LINK);
	await other("an editor of its own", "(" + function() {
		const box = document.createElement("div"), shown = box.appendChild(document.createElement("canvas")), small = box.appendChild(document.createElement("textarea"));
		window.model = "";
		small.style.cssText = "position:absolute;left:5px;top:5px;width:1px;height:16px;padding:0;border:0;opacity:0";
		shown.height = 30;
		small.addEventListener("input", () => { window.model += small.value; small.value = ""; });
		small.addEventListener("keydown", event => { if(event.key === "Backspace") { event.preventDefault(); window.model = window.model.slice(0, -1); } });
		box.style.cssText = "position:fixed;left:200px;top:100px;width:600px;height:40px;z-index:9999";
		document.body.append(box);
		small.focus();
	} + ")()", "window.model", LINK);

	const m = await open(mirror), code = () => js(m, "document.querySelector('.CodeMirror').CodeMirror.getValue()");
	await edit(m, "Today", "(e => { if(!e) { return false; } e.CodeMirror.focus(); return true; })(document.querySelector('.CodeMirror'))");
	type(m, "One");
	key(m, "Enter");
	type(m, "See tiddlydesktop:cook");
	ok("CodeMirror: the wikis are offered", await shows(m, "My recipes"), await rows(m));
	// The editor can move without any event, for example while the page is still being built. The list follows within half a second.
	const caret = () => js(m, "(c => ({x: c.charCoords({line: 1, ch: 4}, 'window').left, y: c.cursorCoords(null, 'window').bottom, top: c.cursorCoords(null, 'window').top}))(document.querySelector('.CodeMirror').CodeMirror)");
	let last = null;
	const beside = async() => { const line = await caret(), spot = bar(m).view.getBounds(); last = [spot, line]; return Math.abs(spot.x - line.x) < 20 && (Math.abs(spot.y - line.y) < 20 || Math.abs(spot.y + spot.height - line.top) < 20); };
	ok("CodeMirror: beside the line", await until(beside, 1500), JSON.stringify(last));
	const before = await caret();
	await js(m, "document.body.style.paddingTop = '60px'; 1");
	ok("CodeMirror: and it follows when the page moves", await until(async() => Math.abs((await caret()).y - before.y) > 30, 1000) && await until(beside, 1500), JSON.stringify([before, last]));
	await js(m, "document.body.style.paddingTop = ''; 1");
	key(m, "Enter");
	await gone(m);
	type(m, "#panc");
	await shows(m, "Pancakes");
	key(m, "Enter");
	ok("CodeMirror: and one becomes a link", await gone(m) && await code() === "One\nSee [ext[Pancakes|tiddlydesktop:Cook%20book.html#Pancakes]]", await code());

	const c = await open(old);
	c.win.moveTop();
	c.win.webContents.focus();
	await js(c, "story.displayTiddler(null, 'GettingStarted', DEFAULT_EDIT_TEMPLATE); (t => { t.value = ''; t.focus(); })(document.querySelector('.editor textarea')); 1");
	type(c, "tiddlydesktop:cook#panc");
	await shows(c, "Pancakes");
	key(c, "Enter");
	ok("Classic gets a link of its own kind", await gone(c) && await js(c, "document.querySelector('.editor textarea').value") === "[[Pancakes|tiddlydesktop:Cook%20book.html#Pancakes]]", await js(c, "document.querySelector('.editor textarea').value"));
	answers.close = 1;
	for(const r of [n, m, c]) { await close(r); }
}

/*
The sync, in the windows and with a wiki that is open. The other device is another instance of brain/devices.js in this process, with its own
data, that talks to the program over a real connection. What can go wrong between the two is tested in devices.js.
*/
async function sync() {
	const {program, textsIn, arrivesAt} = require("./devices"), DECIDE = "$:/TiddlyDesktop-X/Decide", SETTINGS = "$:/TiddlyDesktop/Settings", state = () => shell.devices.now(), row = name => rowOf(name);
	const press = (name, code) => until(() => win(name).webContents.executeJavaScript("(e => { if(!e) { return false; } e.click(); return true; })(" + code + ")"), 6000), shown = name => win("backstage://" + name).webContents.executeJavaScript("document.body.innerText");
	const send = (type, param) => back("$tw.rootWidget.dispatchEvent({type: 'tiddlydesktop-x-" + type + "', param: " + JSON.stringify(param || "") + "}); 1"), IN_SETTINGS = "backstage://" + SETTINGS, button = text => "[...document.querySelectorAll('button')].find(b => b.innerText.trim() === " + JSON.stringify(text) + ")";
	await until(() => shell.ready);
	await back("$tw.wiki.addTiddler({title: '$:/config/TiddlyDesktop-X/SyncFolder', text: " + JSON.stringify(path.join(WORK, "Synced")) + "}); $tw.wiki.addTiddler({title: '$:/config/TiddlyDesktop-X/DeviceName', text: 'Desk'}); 1");
	const file = path.join(WORK, "Notes.html"), start = read(fs.readFileSync(EMPTY, "utf8")), long = Array.from({length: 200}, (_, i) => "Line " + i).join("\n\n");
	fs.writeFileSync(file, start.build(new Map(start.tiddlers).set("Mine", {title: "Mine", text: TEXT}).set("Long", {title: "Long", text: long}).set("$:/DefaultTiddlers", {title: "$:/DefaultTiddlers", text: "Mine"})));
	let r = await open(file);
	const phone = program(WORK, "Phone");
	try {
		ok("nobody listens before somebody asks for it", await until(() => shell.devices, 5000) && !state().port && !fs.existsSync(path.join(DATA, "sync")));
		await send("sync-settings");
		ok("the settings have a page for devices", await until(async() => win(IN_SETTINGS).isVisible() && /Add a device/.test(await shown(SETTINGS)), 6000));
		await press(IN_SETTINGS, button("Add a device…"));
		ok("a code to scan", await until(() => win(IN_SETTINGS).webContents.executeJavaScript("(i => !!i && i.complete && i.naturalWidth > 0)(document.querySelector('.td-sync-code img'))"), 6000));
		await press(IN_SETTINGS, button("Copy the code"));
		ok("or to copy", await until(async() => await electron.clipboard.readText() === state().pairing.code, 3000));
		await phone.ask("join", state().pairing.code, "127.0.0.1");
		ok("both show the same digits", await until(async() => (await shown(SETTINGS)).includes(phone.devices.now().pairing.digits) && /“Phone” wants to sync/.test(await shown(SETTINGS)), 5000));
		ok("nothing is allowed yet", !state().devices.length && !phone.devices.now().hub);
		await press(IN_SETTINGS, button("Yes, allow it"));
		ok("one yes is not enough", await until(async() => /Now confirm it on the other device/.test(await shown(SETTINGS)), 4000) && !state().devices.length && !phone.devices.now().hub);
		await phone.ask("allow", true);
		ok("now they know each other", await until(async() => phone.devices.now().hub && phone.devices.now().hub.here && /Phone\s+connected · 0 wikis/.test(await shown(SETTINGS)), 6000), await shown(SETTINGS));
		ok("this one by the name in its settings", phone.devices.now().hub.name === "Desk");

		// A wiki goes to the phone. A click beside them closes the panel with the button, and the list of devices.
		const devices = async() => {
			await page("document.body.click(); 1");
			await until(() => page("!document.querySelector('.td-sync') && !document.querySelector('.td-wiki-advanced')"), 3000);
			await press(LIST, row("Notes") + ".querySelector('.td-wikilist-button-advanced')");
			return press(LIST, row("Notes") + ".querySelector('.td-wikilist-button-sync')");
		};
		await devices();
		const tick = "document.querySelector('.td-sync input[type=checkbox]')", there = arrivesAt(phone, "Notes");
		phone.add("notes.html", [{title: "X", text: "x"}]);
		await until(() => (shell.devices.store.devices[0].wikis || []).length === 1);
		await press(LIST, tick);
		ok("a wiki of the same name is not taken for the same one", await until(() => page("/Is it the same wiki/.test(document.querySelector('.td-sync').innerText)"), 5000) && !state().links.length);
		await press(LIST, "[...document.querySelectorAll('.td-sync button')].find(b => b.innerText.trim() === 'Cancel')");
		ok("called off, there is no tick any more", await until(() => page("!" + tick + ".checked && !document.querySelector('.td-sync .td-plugins-note')"), 3000));
		await press(LIST, tick);
		await press(LIST, "[...document.querySelectorAll('.td-sync button')].find(b => /make a new one/.test(b.innerText))");
		ok("it arrives on the phone", await until(() => fs.existsSync(there) && textsIn(there).Mine === TEXT, 8000));
		ok("the list of wikis says so", await until(() => page("/synced with Phone/.test(" + row("Notes") + ".innerText) && " + tick + ".checked"), 5000), await page(row("Notes") + ".innerText"));
		await page("document.body.click(); 1");

		// Written here
		await add(r, "Here", "from the desk");
		await saveNow(r);
		ok("what is saved here is there", await until(() => textsIn(there).Here === "from the desk", 8000));
		// Written there, while the wiki is open here
		await js(r, "$tw.wiki.addTiddler({title: '$:/StoryList', list: 'Long Here'}); 1");
		await until(() => js(r, "document.querySelectorAll('.tc-tiddler-frame').length === 2"));
		await until(() => js(r, "!$tw.saverHandler.isDirty()"));
		await js(r, "document.activeElement.blur(); window.scrollTo(0, 1500); window.sameAsBefore = true; 1");
		const said = asked.length;
		phone.save(there, {There: "from the phone"});
		ok("what is saved there is in the open window", await until(async() => await textIn(r, "There") === "from the phone", 10000));
		ok("which has not been loaded again for that", await js(r, "window.sameAsBefore === true"));
		ok("which shows the same place", await until(() => js(r, "Math.abs(window.scrollY - 1500) < 5 && [...document.querySelectorAll('.tc-title')].map(t => t.innerText.trim()).join().startsWith('Long')"), 5000), await js(r, "window.scrollY + ' ' + $tw.wiki.getTiddlerText('$:/StoryList') + $tw.wiki.getTiddlerList('$:/StoryList')"));
		ok("without a question", asked.length === said, JSON.stringify(asked.slice(said)));
		ok("and without a picture left in front of it", await until(() => !r.cover, 4000) && !r.asleep);

		// With unsaved changes, and while somebody is writing
		await add(r, "Unsaved", "still here");
		await until(() => js(r, "$tw.saverHandler.isDirty()"));
		await js(r, "window.sameAsBefore = true; 1");
		phone.save(there, {There: "from the phone, again"});
		await until(() => texts(file).There === "from the phone, again", 8000);
		await sleep(2500);
		ok("a page with unsaved changes stays as it is", await js(r, "window.sameAsBefore === true") && await textIn(r, "Unsaved") === "still here");
		await saveNow(r);
		ok("saved, both are in the file", await until(() => { const t = texts(file); return t.Unsaved === "still here" && t.There === "from the phone, again"; }, 6000));
		ok("in the window", await until(async() => await textIn(r, "There") === "from the phone, again" && await textIn(r, "Unsaved") === "still here", 10000));
		ok("and on the phone", await until(() => textsIn(there).Unsaved === "still here", 8000));
		ok("still without a question", asked.length === said, JSON.stringify(asked.slice(said)));
		await until(() => r.isLive && r.watched);

		// The same tiddler on both sides, while there is no connection
		await phone.devices.close();
		phone.save(there, {Here: "phone", Mine: "phone"});
		ok("the list says that it is not connected", await until(async() => { await page("1"); return !state().links[0].here; }, 5000));
		await add(r, "Here", "desk");
		await saveNow(r);
		await until(() => texts(file).Here === "desk");
		phone.open();
		ok("everything but that one is synced", await until(() => texts(file).Mine === "phone", 8000) && texts(file).Here === "desk" && textsIn(there).Here === "phone");
		ok("which the list has a button for", await until(() => page("/1 tiddler to decide/.test(" + row("Notes") + ".innerText)"), 5000));
		await press(LIST, row("Notes") + ".querySelector('.td-sync-decide')");
		ok("it shows both", await until(async() => win("backstage://" + DECIDE).isVisible() && /On this device\s+desk/.test(await shown(DECIDE)) && /On Phone\s+phone/.test(await shown(DECIDE)), 6000), await shown(DECIDE));
		await sees(DECIDE, "document.querySelectorAll('.td-side input')[1].click() || 1");
		await sees(DECIDE, "document.querySelectorAll('.td-side')[1].classList.contains('td-selected')");
		// Somebody goes on writing on the phone
		phone.save(there, {Here: "phone, later"});
		ok("something newer comes into the open window", await until(async() => /phone, later/.test(await shown(DECIDE)) && /changed meanwhile/.test(await shown(DECIDE)), 8000), await shown(DECIDE));
		await sees(DECIDE, "document.querySelectorAll('.td-side input')[1].click() || 1");
		await sees(DECIDE, "document.querySelectorAll('.td-side')[1].classList.contains('td-selected')");
		await press("backstage://" + DECIDE, button("Use what I have chosen"));
		ok("both have what was chosen", await until(() => texts(file).Here === "phone, later" && textsIn(there).Here === "phone, later", 8000));
		ok("and the window goes", await until(() => !win("backstage://" + DECIDE).isVisible(), 5000));
		ok("so does the button", await until(() => page("!document.querySelector('.td-sync-decide')"), 4000));

		// One that comes from the phone
		const recipes = phone.add("Recipes.html", [{title: "Soup", text: "water"}], "Recipes");
		await phone.ask("link", "wikifile://" + recipes, "hub");
		ok("a wiki from the phone comes into the list", await until(() => page("!!" + row("Recipes") + " && /synced with Phone/.test(" + row("Recipes") + ".innerText)"), 8000) && texts(path.join(WORK, "Synced", "Recipes", "Recipes.html")).Soup === "water");
		// The phone wants to have one that is here already
		await phone.ask("stop", phone.links().find(l => l.url.endsWith("Recipes.html")).n);
		await until(() => state().links.length === 1, 4000);
		phone.save(recipes, {Bread: "flour"});
		const wish = async() => { const [found] = await phone.ask("link", "wikifile://" + recipes, "hub"); return phone.ask("link", "wikifile://" + recipes, "hub", found.ref); };
		await wish();
		const asks = "(" + row("Recipes") + ".querySelector('.td-sync-asks') || {innerText: ''})", answer = text => "[..." + row("Recipes") + ".querySelectorAll('.td-sync-asks button')].find(b => b.innerText.trim() === " + JSON.stringify(text) + ")";
		ok("a wiki that is here already needs a yes", await until(() => page("/“Phone” wants to keep this wiki the same there, too/.test(" + asks + ".innerText)"), 5000) && !texts(path.join(WORK, "Synced", "Recipes", "Recipes.html")).Bread, await page(row("Recipes") + ".innerText"));
		await press(LIST, answer("Do not allow"));
		ok("without it, nothing happens", await until(() => phone.links().length === 1 && state().links.length === 1, 5000) && await until(() => page("!" + asks + ".innerText"), 3000) && !texts(path.join(WORK, "Synced", "Recipes", "Recipes.html")).Bread);
		await wish();
		await press(LIST, answer("Allow"));
		ok("with it, both are brought together", await until(() => texts(path.join(WORK, "Synced", "Recipes", "Recipes.html")).Bread === "flour", 8000) && await until(() => page("/synced with Phone/.test(" + row("Recipes") + ".innerText) && !" + asks + ".innerText"), 5000));
		await close(r);
		r = null;
		phone.save(there, {There: "while it was closed"});
		ok("a wiki that is closed is synced as well", await until(() => texts(file).There === "while it was closed", 8000));

		// No tick, no sync
		await devices();
		await press(LIST, tick);
		ok("without the tick it is not synced any more", await until(() => phone.links().length === 1 && state().links.length === 1, 5000), await page("(document.querySelector('.td-sync') || {innerText: 'closed'}).innerText + ' ' + !!" + tick) + JSON.stringify(state().links));
		await press(IN_SETTINGS, "document.querySelector('.td-folder button')");
		ok("a device that is removed is told", await until(() => !phone.devices.now().role, 5000));
		ok("and nobody listens any more", await until(() => !state().port && !state().role, 5000));

		// The other way round: this one connects to another computer
		const code = await phone.ask("invite");
		await until(async() => /Connect to a computer/.test(await shown(SETTINGS)));
		await press(IN_SETTINGS, button("Connect to a computer…"));
		await until(() => win(IN_SETTINGS).webContents.executeJavaScript("!!document.querySelector('.td-sync-paste')"));
		await back("$tw.wiki.addTiddler({title: '$:/temp/TiddlyDesktop-X/sync-code', text: " + JSON.stringify(code) + "}); $tw.wiki.addTiddler({title: '$:/temp/TiddlyDesktop-X/sync-address', text: '127.0.0.1'}); 1");
		await press(IN_SETTINGS, button("Connect"));
		ok("with a code that was pasted", await until(async() => { const {pairing} = phone.devices.now(); return pairing && pairing.step === "digits" && (await shown(SETTINGS)).includes(pairing.digits); }, 6000) && /Does the computer show this number, too/.test(await shown(SETTINGS)), await shown(SETTINGS));
		const allowed = phone.ask("allow", true);
		await sleep(300);
		ok("not before somebody has compared it here", !state().hub);
		await press(IN_SETTINGS, button("Yes, it does"));
		await allowed;
		ok("it syncs with the other computer", await until(async() => state().hub && state().hub.here && /This device syncs with “Phone”/.test(await shown(SETTINGS)), 6000), await shown(SETTINGS));
		await devices();
		await press(LIST, tick);
		ok("a wiki goes there", await until(() => fs.existsSync(arrivesAt(phone, "Notes 2")) || page("/Is it the same wiki/.test(document.querySelector('.td-sync').innerText)"), 6000));
		await press(LIST, "[...document.querySelectorAll('.td-sync button')].find(b => /make a new one/.test(b.innerText))");
		const beside = arrivesAt(phone, "Notes 2");
		ok("beside the one that is there", await until(() => textsIn(beside).Mine === "phone", 6000));
		phone.save(beside, {Here: "from the other computer"});
		ok("and back", await until(() => texts(file).Here === "from the other computer", 8000));
		// What the other device says went wrong is text, and nothing that this wiki, which may do everything, does
		const wikitext = "<$text text='made'/> <b>bold</b> [[Mine]] {{$:/SiteTitle}} <script>window.bad = 1;</script>";
		for(const g of phone.devices.guests.values()) { g.line.answers = Object.assign({}, g.line.answers, {offer: () => { throw Object.assign(new Error(), {told: wikitext}); }}); }
		await send("sync-link", state().links.length ? "wikifile://" + path.join(WORK, "Synced", "Recipes", "Recipes.html") : "");
		const alarm = "document.querySelector('.tc-alert-body')";
		ok("a message from another device is nothing but text", await until(() => page("!!" + alarm), 5000) && await page(alarm + ".textContent.trim()") === wikitext && await page("!" + alarm + ".querySelector('b, a, script') && !window.bad"), await page(alarm + " && " + alarm + ".innerHTML"));
		await send("sync-link", "wikifile://" + path.join(WORK, "Synced", "Recipes", "Recipes.html"));
		ok("the same one again is counted", await until(() => page("document.querySelectorAll('.tc-alert').length === 1 && /2/.test((document.querySelector('.tc-alert-highlight') || {innerText: ''}).innerText)"), 4000), await page("[...document.querySelectorAll('.tc-alert')].map(a => a.innerText).join()"));
		await press(IN_SETTINGS, button("Disconnect"));
		ok("disconnected on both sides", await until(() => !state().role && !phone.devices.now().role, 5000));
	} finally { await phone.devices.close(); }
}

/*
Wiki folders and pictures in the sync, with real windows. That everything gets to the other side, and that nothing else does, is tested in folders.js.
*/
async function syncFolders() {
	const {program, pair} = {program: require("./devices").program, pair: require("./devices").tools.pair}, {release, edited} = require("../src/brain/folder-server"), state = () => shell.devices.now(), press = code => until(() => page("(e => { if(!e) { return false; } e.click(); return true; })(" + code + ")"), 6000);
	const picture = colour => electron.nativeImage.createFromBitmap(Buffer.from(Array.from({length: 40 * 30}, () => colour).flat()), {width: 40, height: 30}).toPNG(), put = (file, data) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, data); };
	await until(() => shell.ready && shell.devices);
	await back("$tw.wiki.addTiddler({title: '$:/config/TiddlyDesktop-X/SyncFolder', text: " + JSON.stringify(path.join(WORK, "Synced")) + "}); 1");
	const phone = program(WORK, "Phone"), desk = {name: undefined, data: DATA, devices: shell.devices, ask: (what, ...args) => shell.devices.answers["sync-" + what](...args)};
	desk.name = state().name;
	// What is in the wiki on the phone, and what somebody writes there
	const there = path.join(phone.docs, "Synced", "Garden"), copy = () => phone.keeper.folders.copyOf({path: there}), textThere = async title => { const {sum, list} = await copy().list(); return list.some(([t]) => t === title) ? (await copy().get(sum, [title]))[0].text : null; };
	const writeThere = async(set, remove = []) => { for(let i = 0; ; i++) { try { return await copy().apply((await copy().list()).sum, {set, remove}); } catch(e) { if(!e.changed || i > 5) { throw e; } await sleep(200); } } };
	try {
		await pair(desk, phone);
		const folder = path.join(WORK, "Garden"), plugins = ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"];
		put(path.join(folder, "tiddlywiki.info"), JSON.stringify({plugins, themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}));
		put(path.join(folder, "tiddlers", "Mine.tid"), "title: Mine\n\n" + TEXT);
		put(path.join(folder, "tiddlers", "$__DefaultTiddlers.tid"), "title: $:/DefaultTiddlers\n\nMine");
		let r = await open(folder);
		await until(() => js(r, "!!document.querySelector('[data-tiddler-title=\"Mine\"]')"));
		await press(rowOf("Garden") + ".querySelector('.td-wikilist-button-advanced')");
		await press(rowOf("Garden") + ".querySelector('.td-wikilist-button-sync')");
		await press("document.querySelector('.td-sync input[type=checkbox]')");
		ok("a wiki folder goes to the phone while it is open", await until(async() => phone.links().some(l => l.time) && await textThere("Mine") === TEXT, 20000), JSON.stringify([state().links, phone.links()]));
		ok("the list of wikis says so", await until(() => page("/synced with Phone/.test(" + rowOf("Garden") + ".innerText)"), 5000), await page(rowOf("Garden") + ".innerText"));
		await page("document.body.click(); 1");

		await add(r, "Here", "from the desk");
		ok("what is written here is there a moment later", await until(async() => await textThere("Here") === "from the desk", 10000));
		await js(r, "window.sameAsBefore = true; 1");
		await writeThere([{title: "There", text: "from the phone"}, {title: "Mine", text: "changed on the phone"}]);
		ok("what is written there is in the open window", await until(async() => await textIn(r, "There") === "from the phone" && await js(r, "/changed on the phone/.test(document.body.innerText)"), 10000));
		ok("which has not been loaded again for that", await js(r, "window.sameAsBefore === true"));

		// A picture that arrives after the tiddler that shows it
		put(path.join(there, "files", "red.png"), picture([0, 0, 255, 255]));
		const slow = phone.devices.hub.answers.file;
		phone.devices.hub.answers.file = async(...args) => { await sleep(3000); return slow(...args); };
		await writeThere([{title: "Red", text: "", type: "image/png", _canonical_uri: "files/red.png"}, {title: "Mine", text: "look: [img[Red]] and [img[files/red.png]]"}]);
		const images = "[...document.querySelectorAll('.tc-tiddler-body img')].map(i => i.complete && i.naturalWidth)";
		ok("a tiddler with a picture is there before the picture", await until(async() => String(await js(r, images)) === "0,0", 8000), String(await js(r, images)));
		ok("the list says that one is on its way", await until(() => state().links[0].fetching === 1, 4000));
		ok("the picture appears in the open page by itself", await until(async() => String(await js(r, images)) === "40,40", 9000), String(await js(r, images)) + fs.existsSync(path.join(folder, "files", "red.png")));
		ok("also without loading it again", await js(r, "window.sameAsBefore === true"));

		// What TiddlyWiki only sees when the page is loaded
		await js(r, "document.activeElement.blur(); 1");
		await writeThere([{title: "$:/SiteTitle", text: "Our garden"}]);
		ok("a setting of the wiki needs the page to be loaded again", await until(async() => await textIn(r, "$:/SiteTitle") === "Our garden" && await js(r, "window.sameAsBefore !== true"), 15000));
		await until(() => r.isLive && !r.cover);
		ok("which still shows the pictures", await until(async() => String(await js(r, images)) === "40,40", 8000), String(await js(r, images)));
		await js(r, "window.sameAsBefore = true; 1");
		await sleep(5000);
		ok("and is loaded only once for that", await js(r, "window.sameAsBefore === true"));
		// As the button for plugins does it
		await release(there);
		await require("../src/brain/helper").ask("plugins-in-folder", {folder: there, boot: require.resolve("tiddlywiki/boot/boot.js"), add: ["$:/plugins/tiddlywiki/markdown"], remove: []});
		edited(there);
		ok("a plugin that was added on the phone is in the open wiki", await until(async() => await js(r, "!!$tw.wiki.getTiddler('$:/plugins/tiddlywiki/markdown')"), 20000), fs.readFileSync(path.join(folder, "tiddlywiki.info"), "utf8"));
		await until(() => r.isLive && !r.cover);
		await add(r, "After", "still works");
		ok("and what is written after that goes along", await until(async() => await textThere("After") === "still works", 15000));

		await close(r);
		await writeThere([{title: "There", text: "while it was closed"}]);
		await until(() => /while it was closed/.test(fs.readFileSync(path.join(folder, "tiddlers", "There.tid"), "utf8")), 15000);
		r = await open(folder);
		ok("a folder that is closed is synced as well, and opens in the middle of it", await until(async() => await textIn(r, "There") === "while it was closed", 8000));
		await close(r);

		// Pictures beside a file
		const file = path.join(WORK, "Album.html"), start = read(fs.readFileSync(EMPTY, "utf8"));
		put(path.join(WORK, "pictures", "one.png"), picture([255, 0, 0, 255]));
		fs.writeFileSync(file, start.build(new Map(start.tiddlers).set("One", {title: "One", text: "", type: "image/png", _canonical_uri: "pictures/one.png"}).set("Far", {title: "Far", text: "", type: "image/png", _canonical_uri: "../elsewhere.png"}).set("Show", {title: "Show", text: "[img[One]] [img[pictures/two.png]]"}).set("$:/DefaultTiddlers", {title: "$:/DefaultTiddlers", text: "Show"})));
		r = await open(file);
		await until(async() => String(await js(r, images)) === "40,0");
		await desk.ask("link", "wikifile://" + file, state().devices[0].id);
		const album = path.join(phone.docs, "Synced", "Album");
		ok("a picture beside a file goes along", await until(() => fs.existsSync(path.join(album, "pictures", "one.png")), 10000) && fs.readFileSync(path.join(album, "pictures", "one.png")).equals(fs.readFileSync(path.join(WORK, "pictures", "one.png"))));
		await press(rowOf("Album") + ".querySelector('.td-wikilist-button-advanced')");
		await press(rowOf("Album") + ".querySelector('.td-wikilist-button-sync')");
		ok("the list says what stays", await until(() => page("/1 attachment stays on the device it is on/.test(document.querySelector('.td-sync').innerText)"), 5000), await page("(document.querySelector('.td-sync') || {}).innerText"));
		put(path.join(album, "pictures", "two.png"), picture([0, 255, 0, 255]));
		const text = path.join(album, "Album.html"), wiki = read(fs.readFileSync(text, "utf8"));
		phone.keeper.save({id: "x", path: text, url: "wikifile://" + text, kind: "tw5"}, text, wiki.build(new Map(wiki.tiddlers).set("Two", {title: "Two", text: "", type: "image/png", _canonical_uri: "pictures/two.png"})));
		ok("one from the phone appears in the open file", await until(async() => r.isLive && String(await js(r, images)) === "40,40", 15000), String(await js(r, images)));
		await close(r);

		// One that does not work
		const family = path.join(WORK, "Family"), tick = "document.querySelector('.td-sync input[type=checkbox]')";
		put(path.join(family, "tiddlywiki.info"), JSON.stringify({plugins, includeWikis: ["../Garden"]}));
		await back("$tw.wiki.addTiddler({title: " + JSON.stringify("wikifolder://" + family) + ", tags: 'wikilist wikifolder', text: ''}); 1");
		await page("document.body.click(); 1");
		await until(() => page("!document.querySelector('.td-sync') && !!" + rowOf("Family")), 4000);
		await press(rowOf("Family") + ".querySelector('.td-wikilist-button-advanced')");
		await press(rowOf("Family") + ".querySelector('.td-wikilist-button-sync')");
		await press(tick);
		ok("a folder that includes others says why it can not be synced", await until(() => page("/includes other wikis/.test((document.querySelector('.tc-alert-body') || {}).innerText)"), 6000) && !state().links.some(l => l.url.endsWith("Family")));
		ok("and there is no tick that stays", await until(() => page("!!" + tick + " && !" + tick + ".checked"), 3000));
		await release(folder);
	} finally { await phone.devices.close(); await release(there); }
}

// The list shows the favicon of each wiki, and nothing once the wiki has none any more
// The list of an earlier TiddlyDesktop
const everything = folder => fs.readdirSync(folder, {recursive: true}).sort().map(name => path.join(folder, name)).map(file => { const s = fs.statSync(file); return [file, s.mtimeMs, s.isFile() ? fs.readFileSync(file, "base64") : ""]; });
async function earlier() {
	await until(() => shell.ready);
	const CONFIG = "$:/TiddlyDesktop/Config/", [diary, two, picture] = oldWikis, before = everything(OLD), card = () => page("!!document.querySelector('.td-earlier')"), text = title => back("$tw.wiki.getTiddlerText(" + JSON.stringify(title) + ") || null"), there = title => back("$tw.wiki.tiddlerExists(" + JSON.stringify(title) + ")");
	const list = () => back("$tw.wiki.filterTiddlers('[list[wikilist]tag[wikilist]] [all[tiddlers]tag[wikilist]] +[unique[]]')"), ghost = () => fs.readFileSync(path.join(DATA, "wiki-list.ghost.html"), "utf8"), again = async() => { const old = win("backstage"); await shell.actions.restart(); await until(() => shell.ready && win("backstage") !== old); await sleep(700); };
	const button = main => page("document.querySelector('.td-earlier .td-row button" + (main ? ".td-primary" : ":not(.td-primary)") + "').click(); 1"), SETTINGS = "backstage://$:/TiddlyDesktop/Settings", inSettings = code => win(SETTINGS).webContents.executeJavaScript(code);
	ok("it is found, and the user is asked", await until(card, 5000));
	ok("says how much there is, and where", await page("(t => t.includes('4 wikis, with titles') && t.includes(" + JSON.stringify(OLD) + "))(document.querySelector('.td-earlier').textContent)"));
	ok("nothing has been taken yet", (await list()).join() === two && await text("$:/palette") !== "$:/palettes/SolarizedDark");
	ok("the question is not in what the next start shows first", await until(() => ghost().includes("The title here"), 5000) && !ghost().includes("Take it over"));
	await again();
	ok("without an answer, it is asked again", await until(card, 5000));
	await button(false);
	ok("no: the question is gone", await until(async() => !await card(), 3000) && (await list()).join() === two && await until(() => onDisk("title: $:/config/TiddlyDesktop-X/Earlier"), 5000));
	await again();
	ok("and it does not come back", !await card());

	// Later, in the settings
	await back("$tw.desktop.windowList.openTiddler('$:/TiddlyDesktop/Settings'); 1");
	await until(() => inSettings("[...document.querySelectorAll('.tc-table-of-contents a')].find(a => a.textContent.trim() === 'Earlier TiddlyDesktop').click(); 1"), 4000);
	ok("it is in the settings as well", await until(() => inSettings("(e => !!e && e.textContent.includes('4 wikis') && e.textContent.includes(" + JSON.stringify(OLD) + "))(document.querySelector('.td-folder'))"), 5000));
	ok("the button is locked while it works", await inSettings("new Promise(done => { const button = () => document.querySelector('.td-folder button'); button().click(); const look = setInterval(() => { if(button() && button().disabled) { clearInterval(look); done(true); } }, 1); setTimeout(() => { clearInterval(look); done(false); }, 3000); })"));
	ok("yes: the wikis are in the list", await until(async() => (await list()).length === 4, 5000), JSON.stringify(await list()));
	ok("in their order, and with what was here already first", (await list()).join() === [picture, oldFolder, two, diary].join(), JSON.stringify(await list()));
	ok("with titles, tags and settings", await text(CONFIG + "title/" + diary) === "Mein Tagebuch" && await back("$tw.wiki.getTiddler(" + JSON.stringify(CONFIG + "wiki-tags/" + diary) + ").fields.tags.join()") === "Privat,Garten und Haus" && await text("$:/TiddlyDesktop/BackupPath") === "./sicher/$filename$");
	ok("the main process knows the settings", await until(() => shell.state.data.settings.backupPath === "./sicher/$filename$" && shell.state.data.settings.noBackups.includes(two), 3000));
	ok("what is here stays as it is", await text(CONFIG + "title/" + two) === "The title here");
	ok("with the pictures", await until(() => page("(i => !!i && i.naturalWidth === 9)(" + rowOf(path.basename(picture)) + ".querySelector('.td-wikilist-thumbnail img'))"), 3000));
	ok("a wiki without a picture has its initials", !await there(CONFIG + "favicon/" + diary) && await page("!!" + rowOf(path.basename(diary)) + ".querySelector('.td-monogram')"));
	ok("the palette and own styles", await text("$:/palette") === "$:/palettes/SolarizedDark" && await until(() => page("getComputedStyle(document.querySelector('.td-toolbar')).outlineColor === 'rgb(1, 2, 3)'"), 3000));
	ok("the language, which nobody had chosen here", await until(() => page("[...document.querySelectorAll('.td-toolbar button')].some(b => b.textContent.trim() === 'Wiki hinzufügen')"), 4000));
	ok("the title of the window", await until(() => win(LIST).getTitle() === "Meine Wikis", 3000), win(LIST).getTitle());
	ok("but not the window itself, nor other parts of the program", await text("WikiListWindow") !== "a window from then" && !await there("WikiListRow"));
	ok("other tiddlers, but nothing that passes", await text("Eine Notiz") === "Text" && !await there("$:/state/tab") && !(await back("$tw.wiki.getTiddlerList('$:/StoryList')")).includes("Weg"));
	ok("says what it has done", await until(() => inSettings("document.body.textContent.includes('Neu in der Liste: 3 Wikis') || document.body.textContent.includes('New in the list: 3 wikis')"), 3000), await inSettings("document.body.innerText.slice(-400)"));
	ok("all of it is on the disk", await until(() => onDisk("title: " + diary) && onDisk("Mein Tagebuch") && onDisk("title: " + oldFolder) && onDisk("SolarizedDark"), 5000));
	ok("the settings are not saved as a tiddler", !onDisk("$:/TiddlyDesktop/Settings/Earlier"));
	await inSettings("document.querySelector('.td-folder button').click(); 1");
	ok("and free again", await until(() => inSettings("!document.querySelector('.td-folder button').disabled"), 3000));
	ok("a second time there is nothing new", await until(() => inSettings("document.body.textContent.includes('Es waren keine neuen Wikis darin.')"), 3000) && (await list()).length === 4);
	const opened = await open(two.slice(11));
	ok("a wiki that has been taken over opens", opened.url === two);
	await close(opened);

	// From a folder that somebody chooses, with a plugin of its own and a program in it
	const other = path.join(WORK, "copy ü"), wrong = path.join(WORK, "wrong"), late = "wikifile://" + path.join(WORK, "late.html"), choose = async folder => { dialog.showOpenDialog = async() => ({filePaths: [folder]}); await inSettings("document.querySelector('input[nwdirectory]').click(); 1"); };
	fs.mkdirSync(wrong);
	fs.writeFileSync(path.join(wrong, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/filesystem"]}));
	await choose(wrong);
	ok("a folder with something else in it is refused", await until(() => inSettings("document.body.textContent.includes('In diesem Ordner ist keine Wiki-Liste')"), 3000));
	await choose(DATA + path.sep + "user-config-tiddlywiki");
	await sleep(300);
	ok("so is our own", await inSettings("document.body.textContent.includes('In diesem Ordner ist keine Wiki-Liste')"));
	writeEarlier(path.join(other, "user-config-tiddlywiki"), [{title: late, tags: "wikilist wikifile"}, {title: "$:/palette", text: "$:/palettes/Blanca"}, {title: "$:/language", text: "$:/languages/fr-FR"}, {title: "$:/mine/started.js", type: "application/javascript", "module-type": "startup", text: "exports.startup = function() { $tw.mineHasStarted = true; };"}], {plugins: ["tiddlywiki/highlight"]});
	const old = win("backstage");
	await choose(other);
	ok("programs and plugins start with the backstage wiki, so it starts anew", await until(() => shell.ready && win("backstage") !== old && back("!!$tw.mineHasStarted && $tw.wiki.tiddlerExists('$:/plugins/tiddlywiki/highlight')"), 8000));
	ok("with the wiki in the list", await until(async() => (await list()).includes(late), 3000) && (await list()).length === 5);
	ok("what has been taken over before stays", await text("$:/palette") === "$:/palettes/SolarizedDark" && await text("$:/language") === "$:/languages/de-DE");
	ok("the earlier list is as it was", JSON.stringify(everything(OLD)) === JSON.stringify(before));
	ok("without an error", !asked.length, JSON.stringify(asked));
}

async function icons() {
	await until(() => shell.ready);
	const ICON = "$:/favicon.ico", png = (colour, size = 16) => electron.nativeImage.createFromBitmap(Buffer.concat(Array(size * size).fill(Buffer.from(colour))), {width: size, height: size}).toPNG(), RED = png([0, 0, 255, 255]), BLUE = png([255, 0, 0, 255]);
	const row = r => rowOf(path.basename(r.path)), shown = r => page("(r => (i => i ? i.src : r.querySelector('.td-monogram') ? 'none' : '?')(r.querySelector('.td-wikilist-thumbnail img')))(" + row(r) + ")"), stored = r => back("$tw.wiki.tiddlerExists('$:/TiddlyDesktop/Config/favicon/' + " + JSON.stringify(r.url) + ")");
	const is = (r, bytes) => until(async() => await shown(r) === "data:image/png;base64," + bytes.toString("base64"), 5000), none = r => until(async() => await shown(r) === "none" && !await stored(r), 5000);
	const set = (r, fields) => js(r, "$tw.wiki.addTiddler(new $tw.Tiddler(" + JSON.stringify(Object.assign({title: ICON, type: "image/png", text: ""}, fields)) + ")); 1"), remove = r => js(r, "$tw.wiki.deleteTiddler('" + ICON + "'); 1");
	const ghost = () => fs.readFileSync(path.join(DATA, "wiki-list.ghost.html"), "utf8");
	// The colour in the middle of what the list shows, and how large that is
	const looks = r => page("(i => i.decode().then(() => { const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = c.height = 1; x.drawImage(i, 0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].join() + ' ' + i.naturalWidth; }))(" + row(r) + ".querySelector('.td-wikilist-thumbnail img'))").catch(e => e.message);

	const fixture5 = path.join(FIX, "tw5-5.1.0.html"), files = {Now: EMPTY, Old: fixture5}, before = asked.length;
	for(const [name, from] of Object.entries(files)) {
		const file = path.join(WORK, name + ".html");
		fs.copyFileSync(from, file);
		let r = await open(file);
		ok(name + ": without a favicon there are its initials", await none(r), await shown(r));
		await set(r, {text: RED.toString("base64")});
		ok(name + ": a favicon comes into the list", await is(r, RED), await shown(r));
		await set(r, {text: BLUE.toString("base64")});
		ok(name + ": so does another one", await is(r, BLUE), await shown(r));
		await remove(r);
		ok(name + ": and it goes when it is deleted", await none(r), await shown(r));
		await set(r, {text: RED.toString("base64")});
		ok(name + ": it can come again", await is(r, RED), await shown(r));
		await saveNow(r);
		await until(() => r.saves > 0);
		await close(r);
		ok(name + ": a wiki that is closed keeps it", await is(r, RED) && await until(() => ghost().includes(RED.toString("base64")), 5000));
		// As it was with those who have deleted one before
		elsewhere(file, t => t.delete(ICON));
		r = await open(file);
		ok(name + ": one that has been deleted elsewhere goes when the wiki is opened", await none(r), await shown(r));
		ok(name + ": also from what the next start shows first", await until(() => !ghost().includes(RED.toString("base64")), 5000));
		await close(r);
	}

	// Windows does not let go of a file while somebody reads it
	await back("{const fs = require('fs'), own = fs.rename; let left = 3; fs.rename = (from, to, done) => left-- > 0 ? done(Object.assign(new Error('busy'), {code: 'EPERM'})) : own(from, to, done); $tw.wiki.addTiddler({title: 'wikifile:///busy.html', tags: 'wikilist wikifile', text: ''}); 1}");
	ok("what the next start shows first is written, even if that fails at first", await until(() => ghost().includes("busy.html"), 6000));
	await back("$tw.wiki.deleteTiddler('wikifile:///busy.html'); 1");

	const file = path.join(WORK, "Now.html");
	let r = await open(file);
	// More than fits into the list
	await js(r, "{const c = document.createElement('canvas'), x = c.getContext('2d'), d = x.createImageData(c.width = 700, c.height = 700); for(let i = 0; i < d.data.length; i++) { d.data[i] = i % 4 === 3 ? 255 : Math.random() * 256; } x.putImageData(d, 0, 0); window.large = c.toDataURL('image/png').split(',')[1]; $tw.wiki.addTiddler({title: '" + ICON + "', type: 'image/png', text: window.large}); 1}");
	ok("a large picture becomes a small one", await until(async() => / 240$/.test(await looks(r)), 6000) && await js(r, "window.large.length") > 1000000, await looks(r));
	await set(r, {type: "image/svg+xml", text: "<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'><rect width='9' height='9' fill='#0f0'/></svg>"});
	ok("a drawing is shown", await until(async() => await looks(r) === "0,255,0,255 9", 5000), await looks(r));
	// A picture in a file, as the external attachments leave it
	fs.mkdirSync(path.join(WORK, "pictures ü"));
	fs.writeFileSync(path.join(WORK, "pictures ü", "a #1.png"), RED);
	const far = path.join(path.dirname(WORK), path.basename(WORK) + "-far.png");
	fs.writeFileSync(far, BLUE);
	try {
		await set(r, {_canonical_uri: "pictures%20%C3%BC/a%20%231.png"});
		ok("a picture beside the wiki is shown", await until(async() => await looks(r) === "255,0,0,255 16", 5000), await looks(r));
		await set(r, {_canonical_uri: "../" + path.basename(far)});
		ok("one that the wiki may not read is not, and the one before goes", await none(r), await shown(r));
		shell.state.grant(file, far);
		await set(r, {text: RED.toString("base64")});
		await is(r, RED);
		await set(r, {_canonical_uri: "../" + path.basename(far)});
		ok("one that the user has given to it is", await is(r, BLUE), await shown(r));
	} finally { fs.unlinkSync(far); }
	ok("nobody is asked about any of this", asked.length === before, JSON.stringify(asked.slice(before)));
	await set(r, {text: RED.toString("base64")});
	await is(r, RED);
	await saveNow(r);
	await until(() => js(r, "!document.body.classList.contains('tc-dirty')"));
	if(electron.ImageView) {
		ok("a wiki that sleeps keeps its favicon", await until(() => shell.care.sleep(r), 5000) && (await sleep(700), await is(r, RED)), await shown(r));
		await shell.care.live(r);
	}
	await js(r, "$tw.crypto.setPassword('x'); $tw.wiki.addTiddler({title: 'Hidden', text: 'x'}); 1");
	await saveNow(r);
	await until(() => /encryptedStoreArea/.test(fs.readFileSync(file, "utf8")));
	await close(r);
	shell.openPaths([file]);
	r = recordOf(file);
	await until(() => js(r, "!!document.querySelector('.tc-password-wrapper')"), 6000);
	await sleep(1000);
	ok("so does one that still asks for its password", await is(r, RED), await shown(r));
	r.win.destroy();

	// A wiki folder
	const dir = path.join(WORK, "Folder");
	fs.mkdirSync(path.join(dir, "files"), {recursive: true});
	fs.writeFileSync(path.join(dir, "tiddlywiki.info"), '{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}');
	fs.writeFileSync(path.join(dir, "files", "blue.png"), BLUE);
	r = await open(dir);
	await set(r, {text: RED.toString("base64")});
	ok("a folder shows its favicon", await is(r, RED), await shown(r));
	await set(r, {_canonical_uri: "files/blue.png"});
	ok("and one in its files", await until(async() => await looks(r) === "0,0,255,255 16", 5000), await looks(r));
	await remove(r);
	ok("and none when it is deleted", await none(r), await shown(r));
	await close(r);

	// Classic has it in the head of its page
	const old = path.join(WORK, "Classic.html"), plain = fs.readFileSync(path.join(FIX, "classic-2.10.2.html"), "utf8");
	fs.writeFileSync(old, plain.replace(/<head>/i, () => "<head>\n<link rel=\"shortcut icon\" href=\"data:image/png;base64," + RED.toString("base64") + "\" />"));
	r = await open(old);
	ok("Classic shows its favicon", await is(r, RED), await shown(r));
	await close(r);
	const older = path.join(WORK, "Older.html");
	fs.writeFileSync(older, fs.readFileSync(path.join(FIX, "classic-2.6.5.html"), "utf8").replace(/<head>/i, () => "<head>\n<link rel=\"icon\" href=\"nowhere.ico\" />\n<link rel=\"shortcut icon\" href=\"data:image/png;base64," + RED.toString("base64") + "\" />"));
	r = await open(older);
	ok("also one that has two", await is(r, RED), await shown(r));
	await close(r);
	fs.writeFileSync(old, plain);
	r = await open(old);
	ok("and none when it has none any more", await none(r), await shown(r));
	await close(r);
}

// What people have reported for the earlier TiddlyDesktop: names, documents and write-protected files
async function reports() {
	await until(() => shell.ready);
	const OLD_ONE = path.join(FIX, "classic-2.6.5.html"), res = path.join(WORK, "res ü");
	for(const [name, from] of [["Five.hta", EMPTY], ["Old.hta", OLD_ONE], ["Five.tw", EMPTY], ["Old.twd", OLD_ONE]]) {
		const file = path.join(WORK, name);
		fs.copyFileSync(from, file);
		const r = await open(file);
		await add(r, "Neu", TEXT);
		await saveNow(r);
		ok(name + ": opens and is saved", await until(() => texts(file).Neu === TEXT, 6000));
		await close(r);
	}
	const story = path.join(WORK, "story.tw"), before = asked.length;
	fs.writeFileSync(story, ":: Start\nA story of Twine");
	shell.openPaths([story]);
	ok("a .tw file of another program is refused", await until(() => asked.length > before, 3000) && !recordOf(story));

	// Links to files
	const names = ["中文 ü.pdf", "a#b.txt", "run.sh", "start.desktop", "folder"], file = path.join(WORK, "Links.html");
	fs.mkdirSync(path.join(res, "folder"), {recursive: true});
	for(const name of names.slice(0, 4)) { fs.writeFileSync(path.join(res, name), "x"); }
	fs.copyFileSync(EMPTY, file);
	const r = await open(file), click = async name => {
		opened.length = 0;
		await r.win.webContents.executeJavaScript("[...document.querySelectorAll('.tc-tiddlylink-external')].find(a => a.textContent === " + JSON.stringify(name) + ").click(); 1", true);
		await until(() => opened.length, 3000);
		await sleep(100);
		return opened.join().split(WORK + path.sep).join("").replace(/\\/g, "/");
	};
	await js(r, "$tw.wiki.addTiddler({title: 'L', text: " + JSON.stringify(names.map(n => "[ext[" + n + "|res ü/" + n.replace("#", "%23") + "]]").join(" ")) + "}); $tw.wiki.addTiddler({title: '$:/StoryList', list: ['L']}); 1");
	await until(() => js(r, "document.querySelectorAll('.tc-tiddlylink-external').length === " + names.length));
	for(const [name, how] of [[names[0], "open"], [names[1], "open"], [names[2], "show"], [names[3], "show"], [names[4], "open"]]) {
		const did = await click(name);
		ok("a link to " + name + (how === "open" ? " opens it" : " only shows it"), did === how + ":res ü/" + name, did);
	}
	answers.unknown = "No application knows this file";
	const did = await click(names[0]);
	ok("without a program for it, it is shown", did === "open:res ü/" + names[0] + ",show:res ü/" + names[0], did);
	answers.unknown = "";
	r.win.destroy();

	// Write-protected files. For the superuser there are none.
	if(!process.getuid || process.getuid()) {
		for(const [name, from] of [["Locked", EMPTY], ["Locked old", fixture("5.1.0")], ["Locked classic", OLD_ONE]]) {
			const file = path.join(WORK, name + ".html");
			fs.copyFileSync(from, file);
			const r = await open(file), was = fs.readFileSync(file, "utf8");
			await js(r, "window.alert = m => { window.said = (window.said || '') + m; }; 1");
			fs.chmodSync(file, 0o444);
			await add(r, "Neu", "locked");
			await saveNow(r);
			const told = await until(() => js(r, "/write-protected/.test(document.body.innerText + (window.said || ''))"), 5000);
			ok(name + ": a write-protected file stays as it is, and the user is told", told && fs.readFileSync(file, "utf8") === was && r.saves === 0, JSON.stringify({told, same: fs.readFileSync(file, "utf8") === was}));
			ok(name + ": the change counts as not saved", await until(() => shell.care.inPage(r, "dirty"), 3000));
			ok(name + ": and there is no backup of it", !fs.existsSync(file + "_backup"));
			fs.chmodSync(file, 0o644);
			await add(r, "Neu", "free again");
			await saveNow(r);
			ok(name + ": it is saved once it may be written", await until(() => texts(file).Neu === "free again", 5000));
			await close(r);
		}
	}

}

// The options of Classic
async function options() {
	for(const version of ["2.3.0", "2.4.1", "2.6.5", "2.10.2"]) {
		const file = path.join(WORK, "options " + version + ".html"), other = path.join(WORK, "other " + version + ".html"), now = r => js(r, "config.options.txtUserName + ' ' + config.options.chkAutoSave");
		for(const f of [file, other]) { fs.copyFileSync(path.join(FIX, "classic-" + version + ".html"), f); }
		let r = await open(file);
		const usual = await now(r);
		await js(r, "config.options.txtUserName = 'Änne & Bö'; config.options.chkAutoSave = !config.options.chkAutoSave; saveOptionCookie('txtUserName'); saveOptionCookie('chkAutoSave'); document.cookie = 'passing=1'; 1");
		const changed = await now(r);
		await close(r);
		r = await open(file);
		ok(version + ": the options are kept", changed !== usual && await now(r) === changed, usual + " | " + changed + " | " + await now(r));
		ok(version + ": but not what is only for this once", !/passing/.test(await js(r, "document.cookie")));
		const jar = await js(r, "document.cookie = 'mine=a=b; Max-Age=600'; document.cookie");
		await js(r, "document.cookie = 'mine=; expires=Thu, 01-Jan-1970 00:00:01 UTC; path=/;'; 1");
		ok(version + ": one can be taken away", /(?:^|; )mine=a=b(?:;|$)/.test(jar) && !/mine/.test(await js(r, "document.cookie")) && /chkAutoSave/.test(await js(r, "document.cookie")), jar);
		await close(r);
		r = await open(other);
		ok(version + ": another wiki has its own", await now(r) === usual, await now(r));
		await close(r);
	}
}

// What other programs and web pages can do with links to this one
async function called() {
	const NOTE = "$:/TiddlyDesktop-X/Note", INBOX = "$tw.wiki.getTiddlersWithTag('$:/TiddlyDesktop-X/Inbox')", from = (...args) => app.emit("second-instance", {}, [process.execPath, ...args], WORK), wiki = () => shell.windows.get(COOKBOOK),
		at = (title, ms = 8000) => until(async() => wiki() && await js(wiki(), "$tw.wiki.getTiddlerList('$:/StoryList')[0]") === title, ms), note = () => sees(NOTE, "[document.querySelector('input').value, document.querySelector('textarea').value]");
	// The first start of all takes its time when many groups run at once
	ok("a link starts the program, and opens the tiddler", await at("Pancakes & more", 20000), [shell.ready, !!wiki(), wiki() && wiki().isLive].join());
	ok("the wiki list is there, too", shell.family.has(LIST) && win(LIST).isVisible());
	from("TIDDLYDESKTOP://kochbuch%20u%CC%88.html#Waffles", "--note", SECRET);
	ok("the next one goes to the same window", await at("Waffles") && shell.windows.size === 1);
	await sleep(300);
	ok("nothing beside a link counts", !shell.windows.has(SECRET) && !shell.family.has("backstage://" + NOTE));
	answers.box = 1;
	for(const link of ["Secret.html#x", "../Secret.html", encodeURIComponent(SECRET), pathToFileURL(SECRET).href, "", "//", "wiki/"]) {
		const before = asked.length;
		from("tiddlydesktop:" + link);
		ok("a wiki that is not in the list stays closed: " + link.slice(0, 20), await until(() => asked.length > before, 3000) && shell.windows.size === 1, JSON.stringify(asked.slice(before)));
	}
	answers.box = 0;

	const make = o => "tiddlydesktop://note?" + new URLSearchParams(o);
	from(make({title: "A  page\n&", text: NASTY + "\n\u0000second", url: "https://example.org/a?b=1&c=2#d"}));
	ok("a page comes into a new note", await until(async() => shell.family.has("backstage://" + NOTE) && win("backstage://" + NOTE).isVisible() && (await note()).join() === "A page &," + NASTY + "\nsecond\n\nhttps://example.org/a?b=1&c=2#d", 5000), JSON.stringify(await note()));
	ok("nobody but the user keeps it", await page(INBOX + ".length") === 0);
	from("tiddlydesktop:note?text=1%2B1&url=javascript:alert(1)&title=Other");
	ok("what is written there already stays", await until(async() => (await note())[1].endsWith("\n\nOther\n\n1+1"), 3000) && (await note())[0] === "A page &", JSON.stringify(await note()));
	await sees(NOTE, "document.querySelector('.td-primary').click() || 1");
	ok("then it is in the inbox", await until(async() => await page(INBOX + ".length") === 1, 3000) && await until(() => page("(e => !!e && e.innerText.includes('<img src=x') && !e.querySelector('img') && !window.pwned)(document.querySelector('.td-inbox'))"), 3000));
	await electron.clipboard.writeText("a long text");
	from(make({title: "Long", url: "https://example.org/", clipboard: "1"}));
	ok("a long text comes in the clipboard", await until(async() => (await note()).join() === "Long,a long text\n\nhttps://example.org/", 4000), JSON.stringify(await note()));
	await sees(NOTE, "document.querySelector('.td-primary').click() || 1");

	// The bookmark, in a page of its own
	const browser = new BrowserWindow({show: true}), {read, BOOKMARK} = require("../src/brain/outside-links"), gone = [];
	browser.webContents.on("will-navigate", (event, url) => { event.preventDefault(); gone.push(url); });
	const server = http.createServer((q, r) => r.end("<!doctype html><meta charset=utf-8><title>Ein Blatt & mehr</title><p id=a>Grüße\n<b>aus</b> 50%</p><p id=b>" + "wörter ".repeat(600) + "</p>"));
	await new Promise(done => server.listen(0, "127.0.0.1", done));
	const place = "http://127.0.0.1:" + server.address().port + "/x?y=%20z#t";
	await browser.loadURL(place);
	browser.focus();
	browser.webContents.focus();
	const click = id => browser.webContents.executeJavaScript((id ? "getSelection().selectAllChildren(" + id + ");" : "getSelection().removeAllRanges();") + BOOKMARK.replace("javascript:", ""), true), last = async n => { await until(() => gone.length === n, 3000); return JSON.stringify((read(gone[n - 1] || "") || {}).note); };
	await click("");
	ok("the bookmark sends the page", await last(1) === JSON.stringify({caption: "Ein Blatt & mehr", text: "", url: place, clipboard: false}), gone.join());
	await click("a");
	ok("and what is selected", await last(2) === JSON.stringify({caption: "Ein Blatt & mehr", text: "Grüße aus 50%", url: place, clipboard: false}), gone.join());
	await click("b");
	ok("a long one through the clipboard, for Windows passes no long addresses on", await last(3) === JSON.stringify({caption: "Ein Blatt & mehr", text: "", url: place, clipboard: true}) && gone[2].length < 2000 && await until(async() => (await electron.clipboard.readText()).trim() === "wörter ".repeat(600).trim(), 3000), gone[2] + " | " + (await electron.clipboard.readText()).slice(0, 80));
	browser.destroy();
	server.close();

	// The settings, and what the system is told
	const SETTINGS = "$:/TiddlyDesktop/Settings", tick = "document.querySelector('.tc-checkbox input')";
	await page("[...document.querySelectorAll('.td-toolbar button')].find(b => b.textContent.trim() === 'Settings').click(); 1");
	await sees(SETTINGS, "!!document.querySelector('.tc-table-of-contents') || document.links.length > 5");
	await back("$tw.wiki.addTiddler({title: '$:/temp/setings/toc/selectedTiddler', text: '$:/TiddlyDesktop/Settings/Outside'}); 1");
	await sees(SETTINGS, "[...document.querySelectorAll('button')].find(b => /for the bookmark/.test(b.textContent)).click() || 1");
	ok("the bookmark can be copied", await until(async() => await electron.clipboard.readText() === BOOKMARK, 3000));
	if(process.platform === "linux" && require("child_process").spawnSync("xdg-mime", ["--version"]).status === 0) {
		const file = path.join(WORK, "share", "applications", "tiddlydesktop-x-links.desktop");
		if(await until(() => sees(SETTINGS, "!!" + tick), 3000)) {
			ok("nothing is changed in the system without the user", !fs.existsSync(file) && await sees(SETTINGS, "!" + tick + ".checked"));
			await sees(SETTINGS, tick + ".click() || 1");
			ok("the system sends the links here", await until(() => sees(SETTINGS, tick + ".checked"), 6000) && /^Exec=\S.+ %u$/m.test(fs.readFileSync(file, "utf8")) && shell.state.data.links === true);
			if(process.env.PICTURES) { await sleep(400); fs.writeFileSync(path.join(process.env.PICTURES, "outside.png"), (await win("backstage://" + SETTINGS).webContents.capturePage()).toPNG()); }
			await sees(SETTINGS, tick + ".click() || 1");
			ok("until the user takes it back", await until(async() => !fs.existsSync(file) && await sees(SETTINGS, "!" + tick + ".checked"), 6000));
		} else { if(process.env.PICTURES) { fs.writeFileSync(path.join(process.env.PICTURES, "outside-none.png"), (await win("backstage://" + SETTINGS).webContents.capturePage()).toPNG()); } console.log("NOTE another program has these links here"); }
	}
	await wiki() && close(wiki());
}

// Encrypted wikis whose password is remembered
async function passwords() {
	const file = path.join(WORK, "Tagebuch ü.html"), other = path.join(WORK, "Other.html"), kept = () => shell.state.data.passwords[file] || "", BOX = "document.querySelector('.tc-password-wrapper form input[type=checkbox]')", FIELD = "document.querySelector('.tc-password-wrapper form input[type=password]')",
		show = target => { shell.openPaths([target]); return [...shell.windows.values()].find(r => r.path === target); }, asks = r => until(() => js(r, "!!" + BOX + " && " + BOX + ".getClientRects().length > 0 && getComputedStyle(" + BOX + ").visibility === 'visible'"), 6000),
		type = (r, text, tick) => js(r, "if(" + BOX + ".checked !== " + tick + ") { " + BOX + ".click(); } " + FIELD + ".value = " + JSON.stringify(text) + "; document.querySelector('.tc-password-wrapper form button[type=submit]').click(); 1"),
		isOpen = r => until(() => js(r, "!!(window.$tw && $tw.rootWidget && document.querySelector('.tc-page-container')) && $tw.wiki.getTiddlerText('Hidden') === 'x'"), 8000);
	for(const target of [file, other]) {
		fs.copyFileSync(EMPTY, target);
		const r = await open(target);
		await js(r, "$tw.crypto.setPassword('Schlüssel 1'); $tw.wiki.addTiddler({title: 'Hidden', text: 'x'}); 1");
		await saveNow(r);
		await until(() => /encryptedStoreArea/.test(fs.readFileSync(target, "utf8")));
		await close(r);
	}
	let r = show(file);
	ok("the form offers to remember the password, and does not insist", await asks(r) && await js(r, "!" + BOX + ".checked && " + BOX + ".parentElement.textContent.trim() === 'Remember the password on this computer'"));
	if(process.env.PICTURES) { await sleep(500); fs.writeFileSync(path.join(process.env.PICTURES, "password.png"), (await r.win.webContents.capturePage()).toPNG()); }
	await type(r, "wrong", true);
	await sleep(300);
	ok("a wrong one is not kept", kept() === "" && await js(r, "!!" + FIELD));
	await type(r, "Schlüssel 1", false);
	ok("nor a right one, if the user does not want it", await isOpen(r) && (await sleep(200), kept() === ""));
	await close(r);
	r = show(file);
	await asks(r);
	await type(r, "Schlüssel 1", true);
	ok("it is kept if the user wants it", await isOpen(r) && await until(() => kept() !== "", 3000));
	shell.state.flush();
	ok("not in a way that can be read", !/Schl/.test(fs.readFileSync(path.join(DATA, "state.json"), "utf8")) && !/Schl/.test(Buffer.from(kept(), "base64").toString("latin1")));
	await close(r);
	r = show(file);
	ok("from then on the wiki opens by itself", await isOpen(r));
	ok("nothing in the wiki can ask for it later on", await js(r, "tiddlydesktop.password.give()") === "");
	r.win.webContents.reload();
	await sleep(300);
	ok("also when it is loaded again", await isOpen(r));
	const o = show(other);
	ok("another wiki does not get it", await asks(o) && await js(o, "tiddlydesktop.password.give()") === "" && await js(o, "!" + BOX + ".checked"));
	await close(o);

	await js(r, "$tw.crypto.setPassword('Schlüssel 2'); $tw.wiki.addTiddler({title: 'Zwei', text: 'x'}); 1");
	const before = kept(), saves = r.saves;
	await saveNow(r);
	await until(() => r.saves > saves);
	await close(r);
	r = show(file);
	ok("with another password, the wiki asks", await asks(r) && await js(r, BOX + ".checked && !" + FIELD + ".value"));
	await type(r, "Schlüssel 2", true);
	ok("and that one is kept", await isOpen(r) && await until(() => kept() !== before && kept() !== "", 3000));
	await close(r);
	r = show(file);
	ok("and opens it", await isOpen(r));
	await close(r);
	keychain.works = false;
	r = show(file);
	ok("without the keychain the wiki asks", await asks(r));
	const said = asked.length;
	await type(r, "Schlüssel 2", true);
	ok("and says that it could not keep it", await isOpen(r) && await until(() => asked.length > said && /could not be remembered/.test(asked[asked.length - 1][1]), 3000), JSON.stringify(asked.slice(said)));
	keychain.works = true;
	await close(r);

	const SETTINGS = "$:/TiddlyDesktop/Settings";
	await until(() => shell.ready);
	await until(() => page("!!document.querySelector('.td-toolbar')"));
	await page("[...document.querySelectorAll('.td-toolbar button')].find(b => b.textContent.trim() === 'Settings').click(); 1");
	await sees(SETTINGS, "document.links.length > 5 || 1");
	await back("$tw.wiki.addTiddler({title: '$:/temp/setings/toc/selectedTiddler', text: '$:/TiddlyDesktop/Settings/Permissions'}); 1");
	ok("the settings show whose password is remembered", await sees(SETTINGS, "[...document.querySelectorAll('.td-allowed.td-line')].filter(e => /Its password is remembered/.test(e.textContent)).length === 1"));
	if(process.env.PICTURES) { await sleep(300); fs.writeFileSync(path.join(process.env.PICTURES, "password-settings.png"), (await win("backstage://" + SETTINGS).webContents.capturePage()).toPNG()); }
	await sees(SETTINGS, "document.querySelector('.td-allowed.td-line button').click() || 1");
	ok("and forget it", await until(() => kept() === "", 3000));
	r = show(file);
	ok("then the wiki asks again", await asks(r) && await js(r, "!" + BOX + ".checked"));
	if(process.platform === "linux") {
		keychain.version = "v10";
		const told = asked.length;
		await type(r, "Schlüssel 2", true);
		ok("nothing is kept with a key that everybody knows", await isOpen(r) && await until(() => asked.length > told, 3000) && kept() === "");
		keychain.version = "v11";
		await close(r);
		r = show(file);
		await asks(r);
	}
	await type(r, "Schlüssel 2", true);
	await isOpen(r) && await until(() => kept() !== "", 3000);
	await js(r, "$tw.crypto.setPassword(null); $tw.wiki.addTiddler({title: 'Drei', text: 'x'}); 1");
	await saveNow(r);
	await until(() => !/<pre id="encryptedStoreArea"[^>]*>\{/.test(fs.readFileSync(file, "utf8")));
	await close(r);
	r = show(file);
	ok("a wiki without a password needs none", await isOpen(r) && await until(() => kept() === "", 3000));
	await close(r);
}

// The same on a Mac with Touch ID
// In two parts, as it takes long: one wiki, and several
async function touch() {
	const [file, other] = ["Tagebuch ü.html", "Other.html"].map(name => path.join(WORK, name)), kept = (target = file) => shell.state.data.passwords[target] || "", FORM = ".tc-password-wrapper form", BOX = "document.querySelector('" + FORM + " input[type=checkbox]')", FIELD = "document.querySelector('" + FORM + " input[type=password]')", LABEL = "From now on, open with Touch ID",
		show = target => { shell.openPaths([target]); return [...shell.windows.values()].find(r => r.path === target); }, asks = r => until(() => js(r, "!!" + BOX + " && getComputedStyle(" + BOX + ").visibility === 'visible'"), 6000), label = r => js(r, BOX + ".parentElement.textContent.trim()"),
		type = (r, tick) => js(r, "if(" + BOX + ".checked !== " + tick + ") { " + BOX + ".click(); } " + FIELD + ".value = 'Schlüssel 1'; document.querySelector('" + FORM + " button[type=submit]').click(); 1"),
		isOpen = r => until(() => js(r, "!!(window.$tw && $tw.rootWidget && document.querySelector('.tc-page-container')) && $tw.wiki.getTiddlerText('Hidden') === 'x'"), 8000), reasons = finger.reasons, wait = () => { let say; finger.answer = new Promise(done => { say = done; }); return say; };
	if(process.platform === "darwin") { ok("macOS says whether it can recognise a finger", typeof finger.real === "boolean", finger.real); }
	for(const target of [file, other]) {
		fs.copyFileSync(EMPTY, target);
		const r = await open(target);
		await js(r, "$tw.crypto.setPassword('Schlüssel 1'); $tw.wiki.addTiddler({title: 'Hidden', text: 'x'}); $tw.wiki.addTiddler({title: '$:/SiteTitle', text: " + JSON.stringify(path.basename(target, ".html")) + "}); 1");
		await saveNow(r);
		await until(() => /encryptedStoreArea/.test(fs.readFileSync(target, "utf8")));
		await close(r);
	}
	finger.there = true;
	if(group === "touch") {
		let r = show(file);
		ok("the form offers Touch ID, and does not insist", await asks(r) && await label(r) === LABEL && !await js(r, BOX + ".checked"));
		if(process.env.PICTURES) { await sleep(500); fs.writeFileSync(path.join(process.env.PICTURES, "touch.png"), (await r.win.webContents.capturePage()).toPNG()); }
		await type(r, true);
		ok("the password is kept if the user wants it", await isOpen(r) && await until(() => kept() !== "", 3000) && !reasons.length);
		const before = kept();
		shell.state.flush();
		ok("not in a way that can be read", !/Schl/.test(fs.readFileSync(path.join(DATA, "state.json"), "utf8")) && !/Schl/.test(Buffer.from(before.replace(/^.*:/, ""), "base64").toString("latin1")));
		await close(r);

		let answer = wait();
		r = show(file);
		await until(() => reasons.length);
		await sleep(400);
		ok("from then on, a finger is asked for", reasons.length === 1 && /^open “Tagebuch ü.*”$/.test(reasons[0]) && await js(r, "!!" + FIELD + " && !" + FIELD + ".value"), JSON.stringify(reasons));
		ok("and the form can be seen meanwhile", await asks(r) && await label(r) === LABEL && await js(r, BOX + ".checked"));
		answer(true);
		ok("it opens the wiki", await isOpen(r));
		ok("nothing in the wiki can ask for the password later on", await js(r, "tiddlydesktop.password.give()") === "" && reasons.length === 1);
		r.win.webContents.reload();
		await until(() => reasons.length === 2);
		ok("a wiki that is loaded again asks for the finger again", reasons.length === 2 && await isOpen(r));
		await close(r);

		finger.answer = false;
		r = show(file);
		await until(() => reasons.length === 3);
		ok("without the right finger, the password can be typed", await asks(r) && (await sleep(300), await js(r, "!!" + FIELD + " && !" + FIELD + ".value && document.activeElement === " + FIELD)));
		await type(r, true);
		ok("and all stays as it was", await isOpen(r) && (await sleep(300), kept() === before));
		await close(r);
		finger.answer = true;
		finger.there = false;
		r = show(file);
		ok("so it is while the lid of the Mac is closed", await asks(r) && await label(r) === LABEL && (await sleep(300), reasons.length === 3) && await js(r, "!" + FIELD + ".value"));
		await type(r, true);
		ok("and Touch ID stays on", await isOpen(r) && (await sleep(300), kept() === before));
		await close(r);
		finger.there = true;

		shell.state.password(file, before.replace(/^[^:]*:/, ""));
		answer = wait();
		r = show(file);
		await until(() => reasons.length === 4);
		await sleep(300);
		ok("nobody gets around the finger by a change in our own files", reasons.length === 4 && await js(r, "!!" + FIELD));
		answer(false);
		await sleep(300);
		ok("nor without the right one", await js(r, "!!" + FIELD + " && !" + FIELD + ".value"));
		await close(r);
		return;
	}

	let r;
	for(const target of [file, other]) {
		r = show(target);
		await asks(r);
		await type(r, true);
		await isOpen(r) && await until(() => kept(target) !== "", 3000);
		await close(r);
	}
	let answer = wait();
	const two = [show(file), show(other)];
	await until(() => reasons.length === 1);
	await sleep(1200);
	ok("two wikis ask one after the other", reasons.length === 1, JSON.stringify(reasons));
	const first = /Tagebuch/.test(reasons[0]) ? 0 : 1;
	answer(true);
	finger.answer = true;
	ok("and both open", await isOpen(two[first]) && await isOpen(two[1 - first]) && reasons.length === 2 && reasons[1] !== reasons[0], JSON.stringify(reasons));
	await close(two[0]);
	await close(two[1]);

	answer = wait();
	const three = [show(file), show(other)];
	await until(() => reasons.length === 3);
	const later = /Tagebuch/.test(reasons[2]) ? 1 : 0;
	await asks(three[later]);
	await type(three[later], true);
	await isOpen(three[later]) && await until(() => three[later].isLive && !three[later].locked);
	await close(three[1 - later]);
	answer(true);
	await sleep(500);
	ok("no finger is asked for when the password has been typed meanwhile", reasons.length === 3, JSON.stringify(reasons));
	await close(three[later]);
	finger.answer = true;

	r = show(file);
	await isOpen(r);
	await js(r, "$tw.crypto.setPassword(null); $tw.wiki.addTiddler({title: 'Zwei', text: 'x'}); 1");
	await saveNow(r);
	await until(() => !/<pre id="encryptedStoreArea"[^>]*>\{/.test(fs.readFileSync(file, "utf8")));
	await close(r);
	const count = reasons.length;
	r = show(file);
	ok("a wiki without a password needs no finger", await isOpen(r) && await until(() => kept() === "", 3000) && reasons.length === count);
	await close(r);

	// Remembered before there was a finger that macOS knows
	shell.state.password(other, null);
	finger.there = false;
	r = show(other);
	ok("a Mac without Touch ID offers what other computers do", await asks(r) && await label(r) === "Remember the password on this computer");
	await type(r, true);
	await isOpen(r) && await until(() => kept(other) !== "", 3000);
	await close(r);
	finger.there = true;
	r = show(other);
	ok("and what was remembered there stays as it is", await isOpen(r) && reasons.length === count);
	await close(r);
}

// A wiki becomes a folder of web pages
async function website() {
	const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"), dir = path.join(WORK, "Küche"), file = path.join(dir, "Rezepte 1.html"), url = "wikifile://" + file, secret = "Geheimer Entwurf", SITE = path.join(dir, "Rezepte 1 website"), read = (name, at = SITE) => { try { return fs.readFileSync(path.join(at, name), "utf8"); } catch(e) { return ""; } };
	fs.mkdirSync(path.join(dir, "bilder"), {recursive: true});
	fs.copyFileSync(EMPTY, file);
	fs.writeFileSync(path.join(dir, "bilder", "Brot & Käse.png"), PNG);
	fs.copyFileSync(EMPTY, path.join(dir, "Tagebuch.html"));
	fs.writeFileSync(path.join(WORK, "outside.png"), PNG);
	const r = await open(file), BASE = PNG.toString("base64");
	await js(r, `[
		{title: "Brot & Käse", tags: "Rezepte", text: "Mit [[Butter]], [[${secret}]] und [[Nirgends]].\\n\\n<script>window.bad=1</script><a href='javascript:alert(1)' onclick='alert(2)'>x</a><$button>Knopf</$button>\\n\\n[img[bilder/Brot%20&%20K%C3%A4se.png]] [img[../outside.png]] [ext[Tagebuch|Tagebuch.html]] {{Bild}}"},
		{title: "Butter", tags: "Rezepte", text: "!Weich"}, {title: "Bild", type: "image/png", text: "${BASE}"}, {title: "Entwurf", "draft.of": "${secret}", "draft.title": "${secret}", text: "nicht fertig"},
		{title: "$:/DefaultTiddlers", text: "[[Brot & Käse]]"}, {title: "$:/SiteTitle", text: "Meine Küche"}, {title: "$:/privat", text: "System"}
	].forEach(t => $tw.wiki.addTiddler(new $tw.Tiddler(t))); 1`);
	await saveNow(r);
	await until(() => shell.ready);
	await until(() => page("!!document.querySelector('.td-wikilist-item')"), 8000);
	const TEMP = "$:/temp/TiddlyDesktop-X/website/" + url, state = () => back("JSON.stringify(($tw.wiki.getTiddler(" + JSON.stringify(TEMP) + ") || {fields: {}}).fields)").then(JSON.parse),
		row = "[...document.querySelectorAll('.td-wikilist-item')].find(e => /Rezepte 1/.test(e.textContent))", click = text => page("(b => !!b && (b.click(), true))([..." + row + ".querySelectorAll('.td-site button, .td-wikilist-button-website')].find(b => b.textContent.trim() === '" + text + "'))"),
		done = () => until(async() => { const s = await state(); return s.text === "" && (s.why || /Ready/.test(s.said)) && s; }, 15000);
	await page(row + ".querySelector('.td-wikilist-button-advanced').click(); 1");
	await until(() => page("!!" + row + ".querySelector('.td-wikilist-button-website')"), 4000);
	await click("website");
	ok("the wiki list says what a website is", await until(() => page("/web page for each tiddler/.test((" + row + ".querySelector('.td-site') || {}).textContent)"), 4000));
	if(process.env.PICTURES) { await sleep(400); fs.writeFileSync(path.join(process.env.PICTURES, "website-first.png"), (await win(LIST).webContents.capturePage()).toPNG()); }
	await click("Make the website");
	let s = await done();
	ok("one click makes it, beside the wiki", s && s.folder === SITE && fs.existsSync(path.join(SITE, "index.html")) && fs.existsSync(path.join(SITE, "style.css")), JSON.stringify(s));
	const bread = read("brot-kase.html"), index = read("index.html");
	ok("each tiddler has a page, with an address that every server can have", bread && read("butter.html") && read("bild.html") && read("contents.html"), fs.readdirSync(SITE).join());
	ok("it begins with what the wiki begins with", /Meine Küche/.test(index) && /Butter<\/a>/.test(index));
	ok("links lead to the other pages, and never to one that is not there", /href="butter\.html"/.test(bread) && /Nirgends/.test(bread) && !/href="[^"]*(?:[Nn]irgends|td-|#)/.test(bread));
	ok("drafts and what belongs to the wiki itself stay at home", !fs.readdirSync(SITE).some(f => /entwurf|privat/i.test(f)) && !/nicht fertig/.test(bread));
	ok("there is no program in it", !/<script|javascript:|onclick|Knopf/i.test(bread));
	ok("pictures come along, from the wiki and from beside it", (bread.match(/ src="(?:files\/[^"]+|data:image\/png;base64,[^"]+)"/g) || []).length === 2 && fs.existsSync(path.join(SITE, "files", "Brot-Käse.png")), (bread.match(/ src="[^"]{0,60}/g) || []).join());
	ok("other files and wikis do not, and the user knows", s && /outside\.png/.test(s.left) && /Tagebuch\.html/.test(s.left) && !fs.readdirSync(path.join(SITE, "files")).some(f => /outside|Tagebuch/.test(f)) && !/outside|Tagebuch\.html/.test(bread));
	const win2 = new electron.BrowserWindow({show: false, webPreferences: {sandbox: true}});
	await win2.loadURL(pathToFileURL(path.join(SITE, "brot-kase.html")).href);
	ok("a browser shows it, as the wiki looks", await win2.webContents.executeJavaScript("document.querySelector('.tc-title').textContent.trim() === 'Brot & Käse' && [...document.images].every(i => i.naturalWidth > 0) && getComputedStyle(document.querySelector('.tc-tiddler-frame')).backgroundColor !== 'rgba(0, 0, 0, 0)' && !window.bad"));
	if(process.env.PICTURES) { win2.setSize(900, 700); win2.showInactive(); await sleep(500); fs.writeFileSync(path.join(process.env.PICTURES, "website-page.png"), (await win2.webContents.capturePage()).toPNG()); }
	win2.destroy();

	// The second time
	const time = name => fs.statSync(path.join(SITE, name)).mtimeMs, was = [time("butter.html"), time("style.css")];
	fs.writeFileSync(path.join(SITE, "CNAME"), "example.org");
	await js(r, "$tw.wiki.deleteTiddler('Bild'); $tw.wiki.addTiddler({title: '(brot) käse', text: 'Same address'}); $tw.wiki.addTiddler(new $tw.Tiddler($tw.wiki.getTiddler('Brot & Käse'), {text: 'Neu'})); 1");
	await sleep(50);
	await click("Bring it up to date");
	s = await done();
	ok("the next time, only what is different is written", s && !s.why && /Neu/.test(read("brot-kase.html")) && time("butter.html") === was[0] && time("style.css") === was[1], JSON.stringify(s));
	ok("pages keep their addresses", /Same address/.test(read("brot-kase-2.html")));
	ok("what is gone is taken away, and what others have put there stays", !fs.existsSync(path.join(SITE, "bild.html")) && read("CNAME") === "example.org");
	if(process.env.PICTURES) { await sleep(400); fs.writeFileSync(path.join(process.env.PICTURES, "website-again.png"), (await win(LIST).webContents.capturePage()).toPNG()); }

	// The text and the buttons begin at the same place, in the original look, too
	const LOOK = "$:/config/TiddlyDesktop-X/Look", aligned = () => page("(() => { const site = " + row + ".querySelector('.td-site'), range = document.createRange(); range.selectNodeContents(site.querySelector('p')); return Math.abs(range.getBoundingClientRect().left - site.querySelector('.td-row button').getBoundingClientRect().left); })()");
	ok("the buttons are below the text", await aligned() <= 2, await aligned());
	await back("$tw.wiki.addTiddler({title: '" + LOOK + "', text: 'original'}); 1");
	ok("in the original look as well", await until(async() => await aligned() <= 2, 3000), await aligned());
	if(process.env.PICTURES) { await sleep(400); fs.writeFileSync(path.join(process.env.PICTURES, "website-original.png"), (await win(LIST).webContents.capturePage()).toPNG()); }
	await back("$tw.wiki.deleteTiddler('" + LOOK + "'); 1");

	// Only some of them, and at another place
	const elsewhere = path.join(WORK, "Web");
	fs.mkdirSync(elsewhere);
	fs.writeFileSync(path.join(elsewhere, "mine.txt"), "x");
	await back("$tw.wiki.addTiddler(new $tw.Tiddler($tw.wiki.getTiddler(" + JSON.stringify(TEMP) + "), {tag: 'Rezepte'})); $tw.rootWidget.dispatchEvent({type: 'tiddlydesktop-x-website-in', param: " + JSON.stringify(url) + ", files: [{path: " + JSON.stringify(elsewhere) + "}]}); 1");
	s = await done();
	const other = path.join(elsewhere, "Rezepte 1 website");
	ok("in a folder with something in it, it gets one of its own", s && s.folder === other && read("mine.txt", elsewhere) === "x", JSON.stringify(s));
	ok("with a tag, only those tiddlers are in it", read("butter.html", other) && !fs.existsSync(path.join(other, "brot-kase-2.html")) && !/\(brot\) käse/.test(read("contents.html", other)), fs.existsSync(other) && fs.readdirSync(other).join());
	await back("$tw.wiki.addTiddler(new $tw.Tiddler($tw.wiki.getTiddler(" + JSON.stringify(TEMP) + "), {tag: 'Nobody'})); $tw.rootWidget.dispatchEvent({type: 'tiddlydesktop-x-website', param: " + JSON.stringify(url) + "}); 1");
	s = await done();
	ok("without any tiddlers there is no website, and the old one stays", s && /no tiddlers/.test(s.why) && read("butter.html", other), JSON.stringify(s));
	await saveNow(r);
	await until(() => js(r, "!$tw.saverHandler.isDirty()"), 5000);
	await close(r);

	// A wiki folder that is not open
	const folder = path.join(WORK, "Ordner"), at = "wikifolder://" + folder;
	fs.mkdirSync(path.join(folder, "tiddlers"), {recursive: true});
	fs.mkdirSync(path.join(folder, "files"));
	fs.writeFileSync(path.join(folder, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}));
	fs.writeFileSync(path.join(folder, "tiddlers", "Eins.tid"), "title: Eins\n\n[img[files/a.png]] [[Zwei]]");
	fs.writeFileSync(path.join(folder, "tiddlers", "Zwei.tid"), "title: Zwei\n\nzwei");
	fs.writeFileSync(path.join(folder, "files", "a.png"), PNG);
	const made = await back("$tw.desktop.ask('website', " + JSON.stringify(at) + ", " + JSON.stringify(path.join(folder, "tiddlers")) + ", '').then(JSON.stringify)").then(JSON.parse), page1 = read("eins.html", made.folder);
	ok("a wiki folder becomes a website, too, but never in itself", made.folder === path.join(WORK, "Ordner website") && made.pages === 2 && /href="zwei\.html"/.test(page1) && /src="files\/a\.png"/.test(page1), JSON.stringify(made));
	ok("a wiki that was opened only for that is closed again", await until(() => !shell.windows.has(folder), 8000));

	// Interrupted: the pages that are missing are still pages of the website
	const again = await open(folder), half = back("$tw.desktop.ask('website', " + JSON.stringify(at) + ", '', '').then(JSON.stringify, e => e.message)");
	shell.answers["website-take"] = (take => async(...args) => { const n = await take(...args); if(n === 1) { again.win.webContents.reload(); await until(() => !again.isLive); await until(() => again.isLive); } return n; })(shell.answers["website-take"]);
	await half;
	ok("half a website takes nothing away", page1 === read("eins.html", made.folder) && read("zwei.html", made.folder));
	await close(again);

	// An encrypted wiki
	const locked = path.join(WORK, "Verschlossen.html"), lockedAt = "wikifile://" + locked;
	fs.writeFileSync(locked, fs.readFileSync(EMPTY, "utf8").replace(/(<body[^>]*>)/, "$1<pre id=\"encryptedStoreArea\" type=\"text/plain\" style=\"display:none;\">{&quot;iv&quot;:1}</pre>"));
	await back("$tw.wiki.addTiddler({title: " + JSON.stringify(lockedAt) + ", tags: 'wikilist wikifile'}); $tw.wiki.addTiddler({title: " + JSON.stringify("$:/TiddlyDesktop/Config/advanced/" + lockedAt) + ", text: 'yes'}); 1");
	await until(() => back("($tw.wiki.getTiddler(" + JSON.stringify("$:/temp/TiddlyDesktop-X/version/" + lockedAt) + ") || {fields: {}}).fields.encrypted === 'yes'"), 5000);
	await back("$tw.wiki.addTiddler({title: " + JSON.stringify("$:/state/popup/website/" + lockedAt) + ", text: '(0,0,10,10)'}); 1");
	ok("with an encrypted wiki, the list says that its website is not", await until(() => page("[...document.querySelectorAll('.td-site-encrypted')].some(e => /its website is not/.test(e.textContent))"), 4000));
}

// An encrypted wiki shows a form for its password first. What is to be done with the wiki waits until the user has opened it.
async function locked() {
	const file = path.join(WORK, "Geheim ü.html"), url = "wikifile://" + file, SITE = path.join(WORK, "Geheim ü website"), FORM = ".tc-password-wrapper form", record = () => shell.windows.get(file);
	const asks = () => until(() => record() && js(record(), "!!document.querySelector('" + FORM + "')").catch(() => false), 8000), isOpen = () => until(() => js(record(), "!!(window.$tw && $tw.rootWidget && document.querySelector('.tc-page-container'))"), 8000);
	const type = (text, keep) => js(record(), (keep ? "document.querySelector('" + FORM + " input[type=checkbox]').click(); " : "") + "document.querySelector('" + FORM + " input[type=password]').value = " + JSON.stringify(text) + "; document.querySelector('" + FORM + " button').click(); 1");
	// {done, why} as soon as there is an answer
	const asked = (...args) => { const state = {}; back("$tw.desktop.ask(..." + JSON.stringify(args) + ").then(made => JSON.stringify({made}), e => JSON.stringify({why: e.message || String(e)}))").then(text => Object.assign(state, {over: true}, JSON.parse(text))); return state; };
	const over = state => until(() => state.over, 10000), closed = () => until(() => !record(), 5000), shown = title => until(() => js(record(), "$tw.wiki.getTiddlerList('$:/StoryList').includes(" + JSON.stringify(title) + ")"), 5000);
	fs.copyFileSync(EMPTY, file);
	const r = await open(file);
	await js(r, "$tw.crypto.setPassword('Schlüssel 1'); [{title: 'Brot', text: '[[Butter]]'}, {title: 'Butter', text: 'weich'}].forEach(t => $tw.wiki.addTiddler(t)); 1");
	await saveNow(r);
	await until(() => /encryptedStoreArea/.test(fs.readFileSync(file, "utf8")));
	await until(() => shell.ready);

	let s = asked("website", url, "", "");
	await over(s);
	ok("a website from an encrypted wiki that is open", s.made && /weich/.test(fs.readFileSync(path.join(SITE, "butter.html"), "utf8")), JSON.stringify(s));
	await close(r);
	fs.rmSync(SITE, {recursive: true, force: true});

	s = asked("website", url, "", "");
	ok("one that is closed asks for its password", await asks());
	await sleep(1500);
	ok("until then, nothing happens", !s.over && !fs.existsSync(SITE), JSON.stringify(s));
	await type("wrong");
	await sleep(300);
	ok("nor with a wrong one", !s.over && !fs.existsSync(SITE), JSON.stringify(s));
	// As somebody does it who types
	record().win.webContents.sendInputEvent({type: "keyDown", keyCode: "A"});
	await until(() => record().input);
	await type("Schlüssel 1");
	await over(s);
	ok("then the website is made", s.made && /weich/.test(fs.readFileSync(path.join(SITE, "butter.html"), "utf8")), JSON.stringify(s));
	ok("and the wiki that was opened for it is closed again", await closed());

	s = asked("website", url, "", "");
	await asks();
	record().win.close();
	await over(s);
	ok("whoever closes it instead gets to know that there is no new website", /was closed/.test(s.why), JSON.stringify(s));

	s = asked("open-at", url, "Butter");
	await asks();
	await sleep(1200);
	await type("Schlüssel 1");
	ok("a link to a tiddler waits for the password, too", await isOpen() && await shown("Butter"), JSON.stringify(s));
	await close(record());

	s = asked("put", url, [{title: "Notiz", text: "von unterwegs"}], false);
	await asks();
	await sleep(1200);
	const early = !!s.over;
	await type("Schlüssel 1", true);
	await over(s);
	ok("and so does a note", !early && s.made && s.made[0] === "Notiz" && await js(record(), "$tw.wiki.getTiddlerText('Notiz')") === "von unterwegs", JSON.stringify(s));
	await saveNow(record());
	await until(() => js(record(), "!$tw.saverHandler.isDirty()"), 5000);
	await until(() => shell.state.data.passwords[file], 3000);
	await close(record());

	s = asked("website", url, "", "");
	await over(s);
	ok("with a password that is remembered, nobody has to do anything", s.made && fs.existsSync(path.join(SITE, "notiz.html")) && await closed(), JSON.stringify(s));

	// The form is there already when somebody asks for something
	shell.state.password(file, null);
	shell.openPaths([file]);
	await asks();
	await until(() => record().isLive);
	s = asked("website", url, "", "");
	await sleep(600);
	ok("a wiki that stands there with its form is asked about, too", !s.over);
	await type("Schlüssel 1");
	await over(s);
	await sleep(400);
	ok("and stays open", s.made && !!record(), JSON.stringify(s));
	await close(record());
}

// The wiki list says when there is a newer version of the program
async function newer() {
	await until(() => shell.ready);
	const says = () => page("(e => e ? e.innerText : '')(document.querySelector('.td-newer'))"), press = n => page("document.querySelectorAll('.td-newer button')[" + n + "].click(); 1"), SETTINGS = "$:/TiddlyDesktop/Settings", put = n => releases.unshift({tag_name: "tiddlydesktop-x-v" + n, html_url: "https://github.com/somebody/program/releases/tag/tiddlydesktop-x-v" + n, draft: false});
	await until(() => page("!!document.querySelector('.td-toolbar')"));
	ok("nothing is said without news", await says() === "");
	await shell.newer.look(true);
	ok("one question to GitHub", opened.length === 1 && opened[0].startsWith("https://api.github.com/repos/somebody/program/releases"), opened.join());
	ok("and still nothing", await says() === "");
	put("97.0.0");
	await shell.newer.look(true);
	ok("a newer version is in the wiki list", await until(async() => /TiddlyDesktop X 97\.0\.0 is available/.test(await says()), 3000), await says());
	if(process.env.PICTURES) { await sleep(400); fs.writeFileSync(path.join(process.env.PICTURES, "newer.png"), (await win(LIST).webContents.capturePage()).toPNG()); }
	await press(0);
	ok("a button leads to its page, and nothing is downloaded", await until(() => opened[opened.length - 1] === "https://github.com/somebody/program/releases/tag/tiddlydesktop-x-v97.0.0", 3000), opened.join());
	await press(1);
	ok("this version can be skipped", await until(async() => await says() === "", 3000));
	await shell.newer.look(true);
	await sleep(300);
	ok("for good", await says() === "");
	put("98.0.0");
	await shell.newer.look(true);
	ok("but not the next one", await until(async() => /98\.0\.0/.test(await says()), 3000));
	await page("[...document.querySelectorAll('.td-toolbar button')].find(b => b.textContent.trim() === 'Settings').click(); 1");
	ok("the settings have a switch", await sees(SETTINGS, "/new version of TiddlyDesktop/.test(document.body.innerText) && !!document.querySelector('.tc-checkbox input:checked')"));
	if(process.env.PICTURES) { await sleep(400); fs.writeFileSync(path.join(process.env.PICTURES, "newer-settings.png"), (await win("backstage://" + SETTINGS).webContents.capturePage()).toPNG()); }
	await sees(SETTINGS, "document.querySelector('.tc-checkbox input').click() || 1");
	ok("off, nothing is said", await until(async() => await says() === "", 3000) && await until(() => shell.state.data.settings.own.Newer === "no", 3000));
	const questions = opened.length;
	await shell.newer.look(true);
	ok("nor asked", opened.length === questions);
}

// A wiki folder with folders in it
// Tiddlers that a wiki folder takes from another one. The user is asked whether it may save there.
async function including() {
	for(const allow of [true, false]) {
		const name = "Including " + allow, dir = path.join(WORK, name), other = path.join(WORK, "Included " + allow), basics = {plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]};
		for(const place of [dir, other]) {
			fs.mkdirSync(path.join(place, "tiddlers"), {recursive: true});
			fs.writeFileSync(path.join(place, "tiddlywiki.info"), JSON.stringify(Object.assign({}, basics, place === dir ? {includeWikis: ["../Included " + allow]} : {})));
		}
		for(const title of ["Near", "Gone", "Untouched"]) { fs.writeFileSync(path.join(other, "tiddlers", title + ".tid"), "title: " + title + "\n\nold"); }
		const text = (place, title) => { try { return fs.readFileSync(path.join(place, "tiddlers", title + ".tid"), "utf8"); } catch(e) { return ""; } }, edit = (r, title) => js(r, "$tw.wiki.addTiddler(new $tw.Tiddler($tw.wiki.getTiddler('" + title + "'), {title: '" + title + "', text: 'new'}, $tw.wiki.getModificationFields())); 1");
		asked.length = 0;
		answers.box = allow ? 1 : 0;
		const r = await open(dir), questions = () => asked.filter(a => a[0] === "box").map(a => a[1]);
		ok("the user is asked whether the wiki may save in another folder", questions().length === 1 && questions()[0].includes(name), JSON.stringify(asked));
		await edit(r, "Near");
		await edit(r, "Own");
		await js(r, "$tw.wiki.deleteTiddler('Gone'); 1");
		ok(allow ? "what is allowed is saved there" : "what is not allowed is kept in the wiki", await until(() => /new$/.test(text(allow ? other : dir, "Near")) && /new$/.test(text(dir, "Own")) && !!text(other, "Gone") === !allow, 10000), JSON.stringify([text(other, "Near"), text(dir, "Near"), text(dir, "Own")]));
		ok(allow ? "and not in the wiki as well" : "and the other folder is as it was", allow ? !text(dir, "Near") : /old$/.test(text(other, "Near")));
		const before = Date.now();
		await close(r);
		ok("closing it does not take long", Date.now() - before < 8000, Date.now() - before);
		const again = await open(dir);
		ok("opened again, " + (allow ? "nobody is asked again" : "the question is there again"), questions().length === (allow ? 1 : 2), JSON.stringify(asked));
		ok("and all of it is there", await js(again, "['Near','Own','Gone'].map(t => $tw.wiki.getTiddlerText(t, '-')).join()") === "new,new," + (allow ? "-" : "old"));
		if(!allow) { await close(again); continue; }
		// The settings show it, and take it back while the wiki is open
		const S = "$:/TiddlyDesktop/Settings", settings = code => win("backstage://" + S).webContents.executeJavaScript(code), shown = () => settings("document.querySelector('.tc-tabbed-table-of-contents-content').innerText.replace(/\\s+/g, ' ')");
		await until(() => shell.family.has("backstage") && back("!!(window.$tw && $tw.desktop && $tw.desktop.windowList)"), 15000);
		await back("$tw.desktop.windowList.openTiddler('" + S + "'); 1");
		await sees(S, "(a => { if(!a) { return false; } a.click(); return true; })([...document.querySelectorAll('.tc-table-of-contents a')].find(a => a.textContent.trim() === 'Permissions'))", 15000);
		ok("the settings show what is allowed", await until(async() => { const t = await shown(); return t.includes(dir) && t.includes(other + " May save in this folder Take back"); }, 8000), await shown());
		await settings("document.querySelector('.td-allowed button').click(); 1");
		ok("and take it back", await until(async() => /You have not allowed anything yet/.test(await shown()), 6000), await shown());
		await js(again, "$tw.wiki.addTiddler(new $tw.Tiddler($tw.wiki.getTiddler('Near'), {text: 'later'}, $tw.wiki.getModificationFields())); 1");
		ok("what comes after that is kept in the wiki", await until(() => /later$/.test(text(dir, "Near")), 12000) && /new$/.test(text(other, "Near")), JSON.stringify([text(dir, "Near"), text(other, "Near")]));
		ok("without a question", questions().length === 1);
		await close(again);
		const third = await open(dir);
		ok("which comes when it is opened again", questions().length === 2 && await js(third, "$tw.wiki.getTiddlerText('Near')") === "later", JSON.stringify(asked));
		await close(third);
		win("backstage://" + S).close();
	}
	// Leaving while the question is there: nothing hangs, and nothing is allowed
	const dir = path.join(WORK, "Including false"), show = dialog.showMessageBox;
	let answer = null;
	dialog.showMessageBox = () => new Promise(done => { answer = done; });
	shell.openPaths([dir]);
	const r = [...shell.windows.values()].find(one => one.path === dir);
	ok("the question waits", await until(() => !!answer, 10000));
	r.win.close();
	ok("the window can be closed all the same", await until(() => r.win.isDestroyed(), 10000));
	answer({response: 0});
	ok("and its server ends", await until(() => !r.server.child || r.server.child.exitCode !== null || r.server.child.signalCode !== null, 10000));
	dialog.showMessageBox = show;
	answers.box = 0;
}

async function subfolders() {
	for(const keep of [undefined, false]) {
		const dir = path.join(WORK, "Folders " + keep), at = (...p) => path.join(dir, "tiddlers", ...p), put = (name, text) => fs.writeFileSync(at("meta", name), text), all = () => fs.readdirSync(at(), {recursive: true}).filter(f => !f.includes("$__")).map(f => f.replace(/\\/g, "/")).sort().join("|");
		fs.mkdirSync(at("meta"), {recursive: true});
		fs.writeFileSync(path.join(dir, "tiddlywiki.info"), JSON.stringify(Object.assign({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}, keep === undefined ? {} : {config: {"retain-original-tiddler-path": keep}})));
		put("Home.tid", "title: Home\n\nold");
		put("note.md", "old");
		put("note.md.meta", "title: Note\ntype: text/markdown\n");
		put("two.json", JSON.stringify([{title: "One", text: "old"}, {title: "Two", text: "old"}]));
		fs.writeFileSync(at("Top.tid"), "title: Top\n\nold");
		const r = await open(dir), edit = title => js(r, "$tw.wiki.addTiddler(new $tw.Tiddler($tw.wiki.getTiddler('" + title + "'), {title: '" + title + "', text: 'new'}, $tw.wiki.getModificationFields())); 1"), has = (...p) => { try { return /new/.test(fs.readFileSync(at(...p), "utf8")); } catch(e) { return false; } };
		for(const title of ["Home", "Note", "Top", "Fresh"]) { await edit(title); }
		if(keep === undefined) {
			ok("what is changed stays in its folder", await until(() => has("meta", "Home.tid") && has("meta", "note.md") && has("Top.tid") && has("Fresh.tid"), 8000), all());
			await until(() => js(r, "!$tw.syncer.isDirty()"), 5000);
			ok("and nowhere else", all() === "Fresh.tid|Top.tid|meta|meta/Home.tid|meta/note.md|meta/note.md.meta|meta/two.json", all());
			await edit("One");
			ok("a tiddler that shares its file gets one of its own, and the others are not lost", await until(() => has("One.tid") && !fs.existsSync(at("meta", "two.json")), 8000) && /old$/.test(fs.readFileSync(at("Two.tid"), "utf8")), all());
			await js(r, "$tw.wiki.deleteTiddler('Home'); 1");
			ok("one that is deleted is gone", await until(() => !fs.existsSync(at("meta", "Home.tid")), 8000) && !fs.existsSync(at("Home.tid")), all());
			await close(r);
			const again = await open(dir);
			ok("opened again, everything is there once", await js(again, "['Home','Note','Top','Fresh','One','Two'].map(t => $tw.wiki.getTiddlerText(t, '-')).join()") === "-,new,new,new,new,old");
			await close(again);
		} else {
			ok("unless the wiki wants it otherwise", await until(() => has("Home.tid") && !fs.existsSync(at("meta", "Home.tid")), 8000), all());
			await js(r, "$tw.wiki.deleteTiddler('One'); 1");
			ok("deleting one of several in a file leaves the others", await until(() => fs.existsSync(at("Two.tid")) && !fs.existsSync(at("meta", "two.json")), 8000) && !fs.existsSync(at("One.tid")), all());
			await edit("Two");
			ok("which can be changed after that", await until(() => has("Two.tid"), 8000), all());
			await until(() => js(r, "!$tw.syncer.isDirty()"), 5000);
			await close(r);
		}
	}
}

// Printing, the smallest window, backups, the languages of the spelling, the tray and the icons of windows
async function groups() {
	await until(() => shell.ready);
	// The files in the list, those in a group with a space before them, and the groups in brackets
	const list = () => page("[...document.querySelectorAll('.td-group, .td-wikilist-item')].map(e => e.matches('.td-group') ? '[' + (e.querySelector('.td-group-name') || {textContent: '…'}).textContent + (e.querySelector('.td-group-count') || {textContent: ''}).textContent.padStart(2) + ']' : (e.closest('.td-group') ? ' ' : '') + e.querySelector('.td-wiki-path').textContent.split(/[\\\\/]/).pop().replace('.html', '')).join()"),
		is = async(name, wanted) => ok(name, await until(async() => await list() === wanted, 4000), await list());
	const headOf = name => "[...document.querySelectorAll('.td-group')].find(g => (g.querySelector('.td-group-name') || {}).textContent === " + JSON.stringify(name) + ")", click = async code => { await until(() => page("!!" + code), 4000); await page(code + ".click(); 1"); },
		// The way TiddlyWiki's own widgets hear of it
		drag = async(from, to) => { await page("(async() => { const [a, b] = [" + from + ", " + to + "], dataTransfer = new DataTransfer(), fire = (type, node) => node.dispatchEvent(new DragEvent(type, {dataTransfer, bubbles: true, cancelable: true})); fire('dragstart', a); await new Promise(d => setTimeout(d, 30)); fire('dragenter', b); fire('dragover', b); fire('drop', b); fire('dragend', a); return 1; })()"); },
		rowDrag = (name, to) => drag(rowOf(name), to), title = name => rowOf(name) + ".querySelector('.td-wiki-title')", head = name => headOf(name) + ".querySelector('.td-group-head')";
	const named = async(name, key = "Enter") => {
		await until(() => page("document.activeElement === document.querySelector('.td-group-naming input')"), 4000);
		await win(LIST).webContents.insertText(name);
		await until(() => page("document.querySelector('.td-group-naming input').value.endsWith(" + JSON.stringify(name) + ")"), 3000);
		await page("document.querySelector('.td-group-naming input').dispatchEvent(new KeyboardEvent('keydown', {key: '" + key + "', keyCode: " + (key === "Enter" ? 13 : 27) + ", bubbles: true, cancelable: true})); 1");
		return until(() => page("!document.querySelector('.td-group-naming')"), 3000);
	};
	await is("a folded group shows its name and how many wikis are in it, and those of a group that is gone are below", "[Küche 2],Tagebuch,Reisen,Ideen");
	await click(headOf("Küche") + ".querySelector('.td-group-fold')");
	await is("a click unfolds it", "[Küche 2], Brot, Suppe,Tagebuch,Reisen,Ideen");
	ok("which is remembered", await until(() => onDisk("folded: no"), 5000));
	ok("the next start begins with this picture", await until(() => /td-group-name[\s\S]*Brot/.test(fs.readFileSync(path.join(DATA, "wiki-list.ghost.html"), "utf8")), 5000));

	// A new one
	await click("[...document.querySelectorAll('.td-toolbar button')].find(b => b.textContent.trim() === 'Add wiki')");
	await click("document.querySelector('.td-new-group button')");
	ok("a new group asks for its name", await named("Unterwegs"));
	await is("and comes after the others", "[Küche 2], Brot, Suppe,[Unterwegs 0],Tagebuch,Reisen,Ideen");
	ok("an empty one says what to do", await page(headOf("Unterwegs") + ".querySelector('.td-group-empty').textContent") === "Drag wikis here, or choose them.");
	await click(headOf("Unterwegs") + ".querySelector('.td-group-choose')");
	const boxes = "[...document.querySelectorAll('.td-group-wikis .td-plugin')]";
	ok("its wikis can be chosen from all of them", await until(() => page(boxes + ".map(b => b.querySelector('bdi').textContent + (b.querySelector('.td-plugin-version') ? ' in ' + b.querySelector('.td-plugin-version').textContent : '')).join()").then(t => t === "Brot in Küche,Ideen,Reisen,Suppe in Küche,Tagebuch"), 4000), await page(boxes + ".map(b => b.textContent).join()"));
	for(const name of ["Reisen", "Suppe"]) { await click(boxes + ".find(b => b.querySelector('bdi').textContent === '" + name + "').querySelector('input')"); await sleep(60); }
	await is("a wiki is in one group at the most", "[Küche 1], Brot,[Unterwegs 2], Suppe, Reisen,Tagebuch,Ideen");
	await click(boxes + ".find(b => b.querySelector('bdi').textContent === 'Suppe').querySelector('input')");
	await is("and out of it again", "[Küche 1], Brot,[Unterwegs 1], Reisen,Suppe,Tagebuch,Ideen");
	ok("the list to choose from stays while one chooses", await page(boxes + ".length") === 5);
	await page("{const i = document.querySelector('.td-group-wikis input[type=search]'); i.value = 'tAge'; i.dispatchEvent(new Event('input', {bubbles: true})); 1}");
	ok("and can be searched", await until(async() => await page(boxes + ".map(b => b.querySelector('bdi').textContent).join()") === "Tagebuch", 3000));
	await page("document.querySelector('.td-toolbar').click(); 1");
	ok("a click elsewhere closes it", await until(() => page("!document.querySelector('.td-group-wikis')"), 3000));

	// Dragging
	await rowDrag("Suppe", head("Küche"));
	await is("a wiki dropped on a group goes into it", "[Küche 2], Brot, Suppe,[Unterwegs 1], Reisen,Tagebuch,Ideen");
	await rowDrag("Ideen", title("Brot"));
	await is("and before the wiki that it is dropped on", "[Küche 3], Ideen, Brot, Suppe,[Unterwegs 1], Reisen,Tagebuch");
	await rowDrag("Ideen", title("Tagebuch"));
	await is("also out of a group", "[Küche 2], Brot, Suppe,[Unterwegs 1], Reisen,Ideen,Tagebuch");
	await drag(head("Unterwegs"), head("Küche"));
	await is("groups have an order, too", "[Unterwegs 1], Reisen,[Küche 2], Brot, Suppe,Ideen,Tagebuch");
	await drag(head("Unterwegs"), title("Tagebuch"));
	await page("(() => { const dataTransfer = new DataTransfer(); dataTransfer.setData('text/plain', 'Some text'); " + title("Brot") + ".dispatchEvent(new DragEvent('drop', {dataTransfer, bubbles: true, cancelable: true})); return 1; })()");
	await sleep(150);
	await is("a group on a wiki, or a text, changes nothing", "[Unterwegs 1], Reisen,[Küche 2], Brot, Suppe,Ideen,Tagebuch");
	ok("nor does it leave anything behind", await back("$tw.wiki.getTiddlersWithTag('wikilist').length") === 5 && !await page("!!document.querySelector('.tc-dragover')"));
	await drag(head("Unterwegs"), "document.querySelector('.td-group:last-of-type + .tc-droppable, .td-group ~ .tc-droppable')");
	await is("a group can go to the end", "[Küche 2], Brot, Suppe,[Unterwegs 1], Reisen,Ideen,Tagebuch");

	// The menu of a wiki, for those who do not drag
	const menu = async(name, entry) => {
		await click(rowOf(name) + ".querySelector('.td-wikilist-button-advanced')");
		await click(rowOf(name) + ".querySelector('.td-wikilist-button-group')");
		await until(() => page("!!document.querySelector('.td-group-menu')"), 3000);
		const entries = await page("[...document.querySelectorAll('.td-group-menu button')].map(b => b.textContent.trim() + (b.matches('.td-selected') ? '*' : '')).join()");
		await click("[...document.querySelectorAll('.td-group-menu button')].find(b => b.textContent.trim() === '" + entry + "')");
		return entries;
	};
	const [outside, inside] = [await menu("Ideen", "Küche"), await menu("Brot", "No group")];
	ok("the menu of a wiki has all groups", outside === "Küche,Unterwegs,New group" && inside === "Küche*,Unterwegs,No group,New group", outside + " | " + inside);
	await is("and puts it there, where it was in the order of the list", "[Küche 2], Ideen, Suppe,[Unterwegs 1], Reisen,Brot,Tagebuch");
	await menu("Brot", "New group");
	ok("or into a new one", await named("Bäckerei"));
	await is("which has it at once", "[Küche 2], Ideen, Suppe,[Unterwegs 1], Reisen,[Bäckerei 1], Brot,Tagebuch");

	// Its name
	await click(headOf("Bäckerei") + ".querySelector('.td-group-rename')");
	await until(() => page("document.querySelector('.td-group-naming input').value === 'Bäckerei'"), 3000);
	await named("Etwas anderes", "Escape");
	ok("Escape leaves the name as it was", await until(() => page("!!" + headOf("Bäckerei")), 3000));
	await click(headOf("Bäckerei") + ".querySelector('.td-group-rename')");
	await until(() => page("document.querySelector('.td-group-naming input').value === 'Bäckerei'"), 3000);
	// All of the old name is selected
	await named("Bäckerei <b>&</b> $1");
	ok("a name is only text", await until(() => page("!!" + headOf("Bäckerei <b>&</b> $1")), 3000));

	// Searching goes past the groups
	const search = text => page("{const i = document.querySelector('.td-search input'); i.value = '" + text + "'; i.dispatchEvent(new Event('input', {bubbles: true})); 1}");
	await click(headOf("Küche") + ".querySelector('.td-group-fold')");
	await is("folding hides the wikis", "[Küche 2],[Unterwegs 1], Reisen,[Bäckerei <b>&</b> $1 1], Brot,Tagebuch");
	await search("Sup");
	await is("a search finds what is in a folded group", "Suppe");
	await search("küche");
	await is("and all that is in a group with this name", "Ideen,Suppe");
	await search("");
	await is("then the groups are back", "[Küche 2],[Unterwegs 1], Reisen,[Bäckerei <b>&</b> $1 1], Brot,Tagebuch");

	// A question must not wait in there
	await back("$tw.wiki.addTiddler({title: '$:/temp/TiddlyDesktop-X/sync-link/7', wiki: " + JSON.stringify(GROUPED[1]) + ", asked: 'yes', n: '7', waiting: '0', name: 'Phone', text: 'Phone wants to sync'}); 1");
	await is("a wiki with a question is shown in a folded group", "[Küche 2], Suppe,[Unterwegs 1], Reisen,[Bäckerei <b>&</b> $1 1], Brot,Tagebuch");
	ok("with the question", await page("document.querySelector('.td-sync-asks').textContent.includes('Phone wants to sync')"));
	await back("$tw.wiki.deleteTiddler('$:/temp/TiddlyDesktop-X/sync-link/7'); 1");
	await is("until it is answered", "[Küche 2],[Unterwegs 1], Reisen,[Bäckerei <b>&</b> $1 1], Brot,Tagebuch");

	// A wiki that is taken off the list and comes back
	await click(rowOf("Reisen") + ".querySelector('.td-wikilist-button-remove')");
	await is("a wiki can be taken off the list", "[Küche 2],[Unterwegs 0],[Bäckerei <b>&</b> $1 1], Brot,Tagebuch");
	app.emit("second-instance", {}, [process.execPath, ".", GROUPED[3].slice(11)], WORK);
	await is("and is in its group when it comes back", "[Küche 2],[Unterwegs 1], Reisen,[Bäckerei <b>&</b> $1 1], Brot,Tagebuch");

	// Without the group
	await click(headOf("Küche") + ".querySelector('.td-group-remove')");
	ok("a group with wikis asks before it goes", await until(() => page("(e => !!e && e.textContent.includes('The wikis stay on the list.'))(" + headOf("Küche") + ".querySelector('.td-group-asks'))"), 3000));
	await click("[..." + headOf("Küche") + ".querySelectorAll('button')].find(b => b.textContent === 'Cancel')");
	ok("and stays", await until(() => page("!" + headOf("Küche") + ".querySelector('.td-group-asks')"), 3000));
	for(let i = 0; i < 2; i++) { await click(headOf("Küche") + ".querySelector('.td-group-remove')"); await sleep(80); }
	await is("its wikis stay on the list", "[Unterwegs 1], Reisen,[Bäckerei <b>&</b> $1 1], Brot,Ideen,Tagebuch,Suppe");
	ok("nothing of it is left", await until(() => !onDisk("$:/TiddlyDesktop-X/Group/one"), 5000));

	// In a narrow window, in a language with longer words. Long paths are cut off.
	const w = win(LIST), OUTSIDE = "(r => [...document.querySelectorAll('.td-wikilist *')].filter(e => { const b = e.getBoundingClientRect(); return b.width && !e.closest('bdi') && (b.right > r.right + 1 || b.left < r.left - 1); }).map(e => e.className || e.tagName).join())(document.querySelector('.td-wikilist').getBoundingClientRect())";
	w.setMinimumSize(200, 200);
	w.setContentSize(380, 640);
	await back("$tw.wiki.addTiddler({title: '$:/language', text: '$:/languages/de-DE'}); 1");
	ok("a narrow window has its buttons below the name", await until(() => page("innerWidth < 500 && (g => g.querySelector('.td-group-choose').textContent === 'Wikis auswählen' && g.querySelector('.td-group-tools').getBoundingClientRect().top >= g.querySelector('.td-group-name').getBoundingClientRect().bottom)(document.querySelector('.td-group'))"), 6000), await page("innerWidth + ' ' + document.querySelector('.td-group').textContent"));
	ok("and nothing is wider than the list", await page(OUTSIDE) === "", await page(OUTSIDE));
	await back("$tw.wiki.addTiddler({title: '$:/language', text: '$:/languages/en-GB'}); 1");
	w.setContentSize(900, 640);

	// Without any wikis, the same notice with a group above it and without one
	const notice = () => page("(n => !n ? '' : [...n.querySelectorAll('h2, p')].map(e => e.textContent).join('|'))(document.querySelector('.td-no-wikis'))"), NOTICE = /^No wikis yet\|Add a TiddlyWiki file or folder to get started\./;
	ok("as long as there are wikis, no notice says how to add one", await notice() === "");
	await back("$tw.wiki.getTiddlersWithTag('wikilist').forEach(t => $tw.wiki.deleteTiddler(t)); 1");
	ok("without wikis there is one, also below groups", NOTICE.test(await until(notice, 4000)) && await page("!!document.querySelector('.td-group')"), await notice());
	ok("with some space around it", await page("(() => { const a = document.querySelector('.td-no-wikis p').getBoundingClientRect(), b = document.querySelector('.td-wikilist').getBoundingClientRect(); return a.left - b.left > 20 && b.right - a.right > 20 && b.bottom - a.bottom > 20; })()"));
	ok("and the groups do not offer what is not there", await page("!document.querySelector('.td-group-choose, .td-group-empty') && !!document.querySelector('.td-group-rename')"));
	await back("$tw.wiki.getTiddlersWithTag('$:/tags/TiddlyDesktop-X/Group').forEach(t => $tw.wiki.deleteTiddler(t)); 1");
	ok("it is the same without them", await until(() => page("!document.querySelector('.td-group')"), 4000) && NOTICE.test(await notice()), await notice());
	const lost = asked.filter(a => a[0] !== "close");
	ok("without any errors", !lost.length && !await page("!!document.querySelector('.tc-alerts').children.length"), JSON.stringify(lost));
}

async function choices() {
	await until(() => shell.ready);
	const file = path.join(WORK, "Choices.html"), SETTINGS = "backstage://$:/TiddlyDesktop/Settings", settings = code => win(SETTINGS).webContents.executeJavaScript(code), chosen = () => shell.state.data.settings.own;
	fs.copyFileSync(EMPTY, file);
	let r = await open(file);
	const item = Menu.getApplicationMenu().items.flatMap(m => m.submenu ? m.submenu.items : []).find(i => i.label === "Print…"), printed = [];
	r.win.webContents.print = () => { printed.push("wiki"); };
	item.click(undefined, r.win);
	ok("a wiki can be printed", printed.length === 1 && item.accelerator === "CmdOrCtrl+P");
	r.win.setSize(10, 10);
	await sleep(200);
	const [w, h] = r.win.getSize();
	ok("a window stays large enough to be found", r.win.getMinimumSize().join() === "320,240" && w >= 320 && h >= 240, w + " " + h);

	const tab = async name => { await settings("[...document.querySelectorAll('a')].find(a => a.textContent.trim() === " + JSON.stringify(name) + ").click(); 1"); };
	await back("$tw.desktop.windowList.openTiddler('$:/TiddlyDesktop/Settings'); 1");
	await until(() => win(SETTINGS).isVisible());
	const type = (label, value) => settings("(i => { i.focus(); i.value = " + JSON.stringify(value) + "; i.dispatchEvent(new Event('input', {bubbles: true})); return 1; })([...document.querySelectorAll('label')].find(l => l.textContent.trim() === " + JSON.stringify(label) + ").querySelector('input'))");
	const press = label => settings("[...document.querySelectorAll('label')].find(l => l.textContent.trim() === " + JSON.stringify(label) + ").querySelector('input').click(); 1"), labels = () => settings("[...document.querySelectorAll('.tc-tabbed-table-of-contents-content label')].map(l => l.textContent.trim()).join('|')");

	// Backups
	const backups = () => { try { return fs.readdirSync(file + "_backup").length; } catch(e) { return 0; } }, save = async n => { const was = r.saves; await add(r, "Neu", "text " + n); await saveNow(r); return until(() => r.saves > was, 5000); };
	for(let n = 0; n < 4; n++) { await save(n); }
	ok("without a limit there is a backup for each time", backups() === 4, String(backups()));
	await tab("Backups");
	await until(() => labels());
	await type("How many backups of each wiki to keep", "2");
	await until(() => chosen().BackupsKept === "2", 3000);
	await save(5);
	ok("with a limit the oldest go", await until(() => backups() === 2, 2000), backups() + " " + JSON.stringify(chosen()));
	await type("How many backups of each wiki to keep", "");
	await type("Minutes between two backups, at least", "5");
	await until(() => chosen().BackupsPause === "5" && !chosen().BackupsKept, 3000);
	await save(6);
	const now = backups();
	await save(7);
	ok("and not more often than wanted", backups() === now && now <= 3, now + " " + backups());

	// The languages of the spelling
	const checked = () => [electron.session.defaultSession, r.win.webContents.session].map(ses => ses.getSpellCheckerLanguages().join("+")).join(), ENGLISH = checked().split(",")[0];
	await tab("Writing");
	if(electron.session.defaultSession.availableSpellCheckerLanguages.length) {
		const rows = () => settings("[...document.querySelectorAll('.td-folder')].map(e => e.innerText.replace(/\\s+/g, ' ').trim()).join('|')"), pick = code => settings("(s => { s.value = " + JSON.stringify(code) + "; s.dispatchEvent(new Event('change', {bubbles: true})); return s.value; })(document.querySelector('.td-setting select'))");
		ok("the language that is checked is shown", await until(async() => /^\S.*English.*$/.test(await rows()), 4000) && !(await rows()).includes("|"), await rows().catch(e => e.message));
		ok("others are offered with their names", await until(() => settings("[...document.querySelectorAll('.td-setting option')].some(o => o.value === 'fr' && o.textContent === 'French')"), 3000));
		await pick("fr");
		ok("a second one is checked as well, in open wikis too", await until(() => checked() === ENGLISH + "+fr," + ENGLISH + "+fr", 4000), checked());
		ok("and is on the list", await until(async() => /French remove/.test(await rows()) && /English.* remove/.test(await rows()), 3000), await rows());
		await settings("[...document.querySelectorAll('.td-folder')].find(e => /English/.test(e.textContent)).querySelector('button').click(); 1");
		ok("one can be removed", await until(() => checked() === "fr,fr", 4000), checked());
		ok("but not the last", await until(async() => await rows() === "French", 3000), await rows());
	} else {
		await until(() => labels());
		ok("where the system finds the language by itself, there is nothing to choose", !await settings("!!document.querySelector('.td-setting select')"));
	}

	// The tray
	await tab("Start and tray");
	const TRAY = "Show an icon in the tray, or in the menu bar of a Mac", STAY = "Keep TiddlyDesktop X running in the tray when its last window is closed";
	ok("the tray has its settings", await until(async() => (await labels()).includes(TRAY + "|" + STAY), 3000), await labels());
	ok("and an icon", await until(() => shell.tray, 3000));
	const icon = shell.tray.icon;
	await press(TRAY);
	ok("which can be hidden", await until(() => !shell.tray && icon.isDestroyed(), 3000));
	ok("then nothing can stay there", await until(async() => !(await labels()).includes(STAY), 3000), await labels());
	await press(TRAY);
	ok("and shown again", await until(() => shell.tray && !shell.tray.icon.isDestroyed(), 3000));
	win(SETTINGS).close();

	// The icon of a window
	if(process.platform !== "darwin") {
		const ICON = "$:/favicon.ico", RED = electron.nativeImage.createFromBitmap(Buffer.concat(Array(256).fill(Buffer.from([0, 0, 255, 255]))), {width: 16, height: 16}).toPNG().toString("base64");
		const wears = () => r.icon ? r.icon.getSize().width + " " + [...r.icon.toBitmap().subarray(-4)].join() : "ours", give = fields => js(r, "$tw.wiki.addTiddler(new $tw.Tiddler(" + JSON.stringify(Object.assign({title: ICON}, fields)) + ")); 1");
		ok("a window has our icon", wears() === "ours", wears());
		await give({type: "image/png", text: RED});
		ok("or the favicon of its wiki", await until(() => wears() === "16 0,0,255,255", 5000), wears());
		await give({type: "image/svg+xml", text: "<svg xmlns='http://www.w3.org/2000/svg' width='40' height='40'><rect width='40' height='40' fill='#0f0'/></svg>"});
		ok("a drawing as well", await until(() => / 0,255,0,255$/.test(wears()), 5000), wears());
		const set = [], n = BrowserWindow.getAllWindows().length;
		await r.win.webContents.executeJavaScript("$tw.rootWidget.dispatchEvent({type: 'tm-open-window', param: 'GettingStarted'}); 1", true);
		const part = await until(() => BrowserWindow.getAllWindows().length > n && [...r.parts][0], 4000);
		part.setIcon = image => set.push(image);
		await js(r, "$tw.wiki.deleteTiddler('" + ICON + "'); 1");
		ok("without one it has ours again, and so have its other windows", await until(() => wears() === "ours" && typeof set[0] === "string", 5000), wears() + " " + set.length);
		part.destroy();
		ok("which are forgotten when they are closed", await until(() => !r.parts.size, 2000));
	}
	r.win.destroy();

	// Open at the start
	const url = r.url, wish = () => shell.state.data.settings.atStart.map(a => a.url + " " + a.path).join(), box = rowOf("Choices.html") + ".querySelector('.td-wiki-advanced')";
	await until(() => page("!!" + rowOf("Choices.html")));
	await page(rowOf("Choices.html") + ".querySelector('.td-wikilist-button-advanced').click(); 1");
	await until(() => page("!!" + box));
	const start = "[..." + box + ".querySelectorAll('label')].find(l => l.textContent.trim() === 'open at the start').querySelector('input')";
	ok("no wiki opens at the start by itself", wish() === "" && await page("!" + start + ".checked"));
	await page(start + ".click(); 1");
	ok("one can be chosen to", await until(() => wish() === url + " " + file, 3000), wish());
	await until(() => onDisk("open-at-start"), 4000);
	await page(rowOf("Choices.html") + ".querySelector('.td-wikilist-button-remove').click(); 1");
	const entry = "$tw.wiki.tiddlerExists(" + JSON.stringify("$:/TiddlyDesktop/Config/open-at-start/" + url) + ")";
	ok("and no longer when it is taken off the list", await until(async() => wish() === "" && !await back(entry), 4000), wish());
}

async function start() {
	const [daily, also, gone] = DAILY;
	ok("the chosen wikis open at the start", await until(() => recordOf(daily) && recordOf(also), 4000));
	ok("one that is gone is left out without a word", !recordOf(gone) && !asked.length, JSON.stringify(asked));
	if(group === "start") { ok("the wiki list as well", shell.family.has(LIST) && await until(() => win(LIST).isVisible(), 4000)); } else { ok("but not the wiki list", !shell.family.has(LIST)); }
	ok("they work", await until(() => js(recordOf(daily), READY.tw5), 10000) && await until(() => js(recordOf(also), READY.tw5), 10000));
	ok("the backstage is there", await until(() => shell.ready, 15000));
	await sleep(500);
	ok("everything is remembered for the next start", shell.state.data.settings.atStart.length === 3, JSON.stringify(shell.state.data.settings.atStart));
	if(group === "start-alone") {
		app.emit("second-instance", {}, [process.execPath], WORK);
		ok("starting it again brings the wiki list", await until(() => shell.family.has(LIST) && win(LIST).isVisible(), 5000));
	}
	ok("and no wiki has two windows", shell.windows.size === 2);
}

const GROUPS = {
	scaled, reports, options, newer, called, passwords, touch, "touch-two": touch, website, locked, subfolders, including, arriving, others, choices, start, "start-alone": start, suggesting, icons, earlier, sync, "sync-folders": syncFolders, look, wikilist, groups, lifecycle, attachments, attached, choosing, folder, windows, embeds, guard, history, find, rest, unsaved, view, renew, plugins, links, writing, languages,
	"tw5-old": async() => { for(const v of ["5.1.0", "5.1.11", "5.1.17", "5.1.22"]) { await tw5(v, fixture(v)); } },
	"tw5-new": async() => { for(const v of ["5.1.23", "5.2.7", "5.3.6"]) { await tw5(v, fixture(v)); } await tw5("current", EMPTY); },
	classic: async() => { for(const v of ["2.3.0", "2.4.1", "2.6.5", "2.10.2"]) { await classic(v); } }
};
app.whenReady().then(async() => {
	await until(() => shell.state && (shell.family.size || shell.windows.size));
	try { await GROUPS[group](); } catch(e) { ok(group, false, e.stack); }
	console.log("DONE");
	// As the program itself does, see leave() in shell.js
	if(parseInt(process.versions.electron, 10) < 33) { await sleep(500); }
	app.exit(0);
});
