/*
node test/run.js <device> [group…]   e.g. node test/run.js emulator-5554
Installs nothing: run `gradlew installDebug` first. Works in a folder of its own on the phone and clears the app's data.
*/
"use strict";
const fs = require("fs"), path = require("path"), {Phone, until, sleep, APP} = require("./phone");
const [serial, ...only] = process.argv.slice(2), phone = new Phone(serial), HOME = "/storage/emulated/0/Documents/TiddlyDesktop test", FIX = path.join(__dirname, "..", "..", "app", "test", "fixtures"), EMPTY = path.join(__dirname, "..", "..", "app", "resources", "empty.html");
let failed = 0, passed = 0;
// After a failure: is it our app that has the focus?
function whatElse() {
	try {
		const focus = phone.focus();
		if(!focus.startsWith(APP + "/")) { console.log("  NOTE the focus is on " + (focus || "nothing")); }
	} catch(e) { console.log("  NOTE " + e.message.split("\n")[0]); }
}
const ok = (name, good, note) => { console.log("  " + (good ? "PASS " : "FAIL ") + name + (good || note === undefined ? "" : "  [" + String(note).slice(0, 300) + "]")); if(good) { passed++; } else { failed++; whatElse(); } };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const TEXT = "</script> <b>& ünï 日本 \\u0041 $& ok", LIT = JSON.stringify(TEXT);
const READY = {tw5: "!!(window.$tw&&$tw.wiki&&$tw.rootWidget&&document.querySelector('.tc-page-container'))", classic: "!!(window.store&&window.story&&document.getElementById('sidebarOptions')&&document.getElementById('sidebarOptions').childNodes.length)"};

const backstage = () => phone.page(/backstage\.tiddlydesktop\.internal\/(?:backstage\.html)?$/), list = () => phone.page(/wiki-list\.html/);
const back = async code => phone.js(await backstage(), code), page = async code => phone.js(await list(), code);
// The menu of "Add wiki" has a field for a file and one for a folder
const adding = async selector => {
	await page("document.querySelector('.td-add-wiki-dropdown')||[...document.querySelectorAll('.td-toolbar button')].find(b=>b.textContent.trim()==='Add wiki').click();1");
	await until(() => page("!!document.querySelector('.td-add-wiki-dropdown " + selector + "')"), 4000);
	await page("document.querySelector('.td-add-wiki-dropdown " + selector + "').click();1");
};
const live = () => until(() => page("!document.getElementById('td-ghost')&&!!document.querySelector('.td-toolbar')"), 20000);
async function open(file, kind) {
	await back("$tw.desktop.windowList.openByPathname(" + JSON.stringify(file) + ");1");
	return opened(file, kind);
}
async function opened(file, kind) {
	const seen = p => kind === "folder" ? /^https:\/\/[0-9a-f]{16}\.tiddlydesktop\.internal\/$/.test(p.url) : p.url.startsWith("file:") && [file, file.replace(/%/g, "_")].includes(decodeURIComponent(p.url.slice(7).split("#")[0])),
		found = await until(async() => (await phone.pages()).find(seen), 12000);
	if(!found) { throw new Error("no window for " + file + " but " + (await phone.pages()).map(p => p.url)); }
	if(!await until(() => phone.js(found, READY[kind === "classic" ? "classic" : "tw5"]), 15000)) { throw new Error("did not start: " + file); }
	return found;
}
const gone = file => until(async() => !(await phone.pages()).some(p => decodeURIComponent(p.url).replace(/%/g, "_").includes(path.posix.basename(file).replace(/%/g, "_")) || (/^https:\/\/[0-9a-f]{16}\./.test(p.url) && !/\.html$/.test(file))), 8000);

async function tw5(name, from) {
	const dir = HOME + "/50% ü", file = dir + "/" + name + " ü#1 & 100%.html";
	phone.push(from, file);
	let wiki = await open(file, "tw5");
	const inode = () => phone.sh("stat -c %i " + Phone.q(file)).trim(), before = inode();
	await phone.js(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler({title:'Prüfung 日本',text:" + LIT + "}));1");
	ok(name + ": notices the change", await until(() => phone.js(wiki, "document.body.classList.contains('tc-dirty')"), 4000));
	await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1");
	ok(name + ": saves", await until(() => phone.read(file).includes("Prüfung 日本")));
	ok(name + ": knows it is saved", await until(() => phone.js(wiki, "!document.body.classList.contains('tc-dirty')"), 4000));
	ok(name + ": replaces the file in one step, so it is never half written", inode() !== before && !phone.sh("ls -a " + Phone.q(dir)).includes(".tdsave"), before + " " + inode());
	ok(name + ": keeps the old one as a backup", phone.sh("ls " + Phone.q(file + "_backup") + " | wc -l").trim() === "1");
	const saved = phone.read(file), rendered = await phone.js(wiki, "$tw.wiki.renderTiddler('text/plain','$:/core/save/all')");
	ok(name + ": the file is exactly what TiddlyWiki has made", saved === rendered, saved.length + " " + rendered.length + " " + [...saved].findIndex((c, i) => c !== rendered[i]));
	phone.back();
	ok(name + ": closes", await gone(file));
	wiki = await open(file, "tw5");
	ok(name + ": everything is there after reopening", await phone.js(wiki, "$tw.wiki.getTiddlerText('Prüfung 日本')") === TEXT);
	phone.back();
	await gone(file);
}

// A wiki with many tiddlers and one with a text, and what the groups that make links between them need
async function twoWikis() {
	phone.fresh();
	// Android explains once how to get the bars back, and covers the page for it
	phone.sh("settings put secure immersive_mode_confirmations confirmed");
	phone.start();
	await live();
	const {read} = require("../../app/src/brain/tiddlers"), tmp = "/tmp/td-writing-" + process.pid, book = HOME + "/Koch buch.html", notes = HOME + "/Zettel.html", many = {"$:/DefaultTiddlers": "Anfang", Anfang: "x", "Pflaumen kuchen": "Mehl und Zucker"};
	for(let i = 0; i < 300; i++) { many["Rezept " + i] = "Nummer " + i; }
	const make = (file, tiddlers) => { const w = read(fs.readFileSync(EMPTY, "utf8")), all = new Map(w.tiddlers); for(const [t, x] of Object.entries(tiddlers)) { all.set(t, {title: t, text: x}); } fs.writeFileSync(tmp, w.build(all)); phone.push(tmp, file); fs.unlinkSync(tmp); };
	make(book, many);
	make(notes, {Zettel: "Kuchen essen", "$:/DefaultTiddlers": "Zettel"});
	const [, w, h] = /(\d+)x(\d+)/.exec(phone.sh("wm size").trim().split("\n").pop()), all = () => phone.screen().map(i => i.text).filter(Boolean).join("|"), shot = name => { if(process.env.PICTURES) { phone.picture(process.env.PICTURES + "/writing-" + name + ".png"); } };
	const pull = () => phone.sh("input swipe " + (w >> 1) + " " + Math.round(h * .35) + " " + (w >> 1) + " " + Math.round(h * .75) + " 500"), typed = text => { phone.sh("input text " + text.replace(/ /g, "%s")); };
	await back("$tw.wiki.addTiddler({title:'wikifile://'+" + JSON.stringify(book) + ",tags:['wikilist','wikifile'],text:''});1");
	return {book, notes, all, shot, pull, typed, w: +w, h: +h};
}
// Holds a finger on one place of the screen and moves it to another. Android 10 has no command for that.
const fingers = () => +phone.sh("getprop ro.build.version.sdk") >= 30;
function drag(from, to) {
	const finger = (what, part) => "input motionevent " + what + " " + Math.round(from.x + (to.x - from.x) * part) + " " + Math.round(from.y + (to.y - from.y) * part);
	phone.sh([finger("DOWN", 0), "sleep 1.5", ...[1, 2, 3, 4, 5, 6, 7, 8].map(n => finger("MOVE", n / 8) + ";sleep 0.05"), "sleep 0.5", finger("UP", 1)].join(";"));
}
// The text of the first tiddler, in TiddlyWiki's own editor
async function editor(wiki) {
	const FIELD = "document.querySelector('.tc-tiddler-edit-frame iframe').contentDocument.querySelector('textarea')";
	await phone.js(wiki, "[...document.querySelectorAll('.tc-tiddler-controls button')].find(b=>/edit/i.test(b.getAttribute('aria-label'))).click();1");
	await until(() => phone.js(wiki, "!!" + FIELD));
	await sleep(1500);
	return {FIELD, text: () => phone.js(wiki, FIELD + ".value"),
		reset: value => phone.js(wiki, "(t=>{t.value=" + JSON.stringify(value) + ";t.dispatchEvent(new Event('input'));document.querySelector('.tc-tiddler-edit-frame iframe').contentWindow.focus();t.focus();t.setSelectionRange(" + value.length + "," + value.length + ");return 1})(" + FIELD + ")")};
}
const LINKED = "|tiddlydesktop:Koch%20buch.html#Pflaumen%20kuchen]]";

// Brings files into a wiki through Android's own list of files, as somebody does with TiddlyWiki's button for it. wikiOf(): the page of the wiki
function attaching(wikiOf) {
	// Through Android's list. root: where to look, or null for what it shows first.
	const pick = async(label, root, ...folders) => {
		await phone.js(wikiOf(), "$tw.wiki.deleteTiddler('$:/Import');(i=>{i.value='';i.click()})(document.querySelector('.tc-file-input-wrapper input,input[type=file]'));1");
		await until(() => phone.focus().includes("documentsui"), 10000);
		await sleep(1200);
		await phone.tap(/^Show roots$/);
		await sleep(700);
		// "Images" and "Documents" are also the names of filters
		for(const place of [root, ...folders]) {
			const entry = await until(() => phone.screen().filter(i => place.test(i.text) && /:id\/title$/.test(i.id)).pop(), 8000);
			if(!entry) { throw new Error("Not in the list: " + place + " " + phone.screen().map(i => i.text).filter(Boolean).join("|")); }
			phone.tapAt(entry.x, entry.y);
			if(place === root) { await until(() => !phone.see(/^Open from$/), 4000); }
			await sleep(700);
		}
		await sleep(900);
		await phone.tap(label);
		const IMPORT = "[...document.querySelectorAll('[data-tiddler-title=\"$:/Import\"] button')].find(b=>/^import$/i.test(b.textContent.trim()))";
		if(!await until(() => phone.js(wikiOf(), "!!" + IMPORT), 10000)) { throw new Error("nothing to import"); }
		await phone.js(wikiOf(), IMPORT + ".click();1");
	};
	const uri = title => phone.js(wikiOf(), "(t=>t?JSON.stringify([t.fields._canonical_uri,t.fields.text||'']):null)($tw.wiki.getTiddler(" + JSON.stringify(title) + "))"), refers = async(title, to) => await until(async() => await uri(title) === JSON.stringify([to, ""]), 5000),
		shows = title => until(() => phone.js(wikiOf(), "new Promise(d=>{const i=new Image();i.onload=()=>d(i.width===7);i.onerror=()=>d(false);i.src=$tw.wiki.getTiddler(" + JSON.stringify(title) + ").fields._canonical_uri})"), 5000);
	const step = async(what, title, to, ...way) => {
		try { await pick(...way); } catch(e) { ok(what, false, e.message); phone.back(); return; }
		ok(what + " is referred to where it is", await refers(title, to), await uri(title));
		ok(what + " shows, without a question", await uri(title) !== null && await shows(title) && !phone.see(/^Let “/));
	};
	const ready = async() => {
		await phone.js(wikiOf(), "$tw.wiki.addTiddler({title:'$:/state/tab/sidebar--595412856',text:'$:/core/ui/SideBar/Tools'});1");
		if(!await until(() => phone.js(wikiOf(), "!!document.querySelector('input[type=file]')"), 3000)) { await phone.js(wikiOf(), "[...document.querySelectorAll('.tc-sidebar-lists .tc-tab-buttons button')].find(b=>/tools/i.test(b.textContent)).click();1"); }
		await until(() => phone.js(wikiOf(), "!!document.querySelector('input[type=file]')"), 4000);
	};
	return {pick, uri, refers, shows, step, ready};
}

// A real tap in the middle of something in the page
async function tapOn(wiki, element, w) {
	const view = phone.screen().find(i => i.kind === "android.webkit.WebView"), [x, y] = await phone.js(wiki, "(e=>{e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect(),v=visualViewport,k=v.scale*" + w + "/innerWidth;return [(b.left+b.width/2-v.offsetLeft)*k,(b.top+b.height/2-v.offsetTop)*k]})(" + element + ")");
	await sleep(300);
	phone.tapAt(view.left + x, view.top + y);
}

// Links to other wikis while somebody writes, also when the wiki has the whole screen
async function writes(whole) {
	const {notes, all, shot, pull, typed, w, h} = await twoWikis(), wiki = await open(notes, "tw5"), {FIELD, text, reset} = await editor(wiki);
	if(whole) {
		await phone.js(wiki, "document.documentElement.requestFullscreen().then(()=>1)");
		await sleep(1500);
	}
	const still = () => phone.js(wiki, "document.fullscreenElement===document.documentElement");
	await reset("Es gab ");
	await phone.js(wiki, "scrollTo(0,0);1");
	pull();
	ok("while somebody writes, the panel offers a link to another wiki", !!await until(() => phone.see(/^Link to other wiki$/), 5000) && !phone.see(/^Copy link$/), all());
	await phone.tap(/^Link to other wiki$/);
	await until(() => phone.see(/^Search your other wikis$/), 6000);
	await sleep(700);
	typed("pflaumen");
	ok("tiddlers of other wikis are found", !!await until(() => phone.see(/^Pflaumen kuchen$/), 15000) && !!phone.see(/Mehl und Zucker/), all());
	shot("link");
	await phone.tap(/^Pflaumen kuchen$/);
	ok("and the link is where the cursor was", await until(async() => await text() === "Es gab [ext[Pflaumen kuchen" + LINKED, 5000), await text());
	ok("TiddlyWiki has noticed", await until(() => phone.js(wiki, "$tw.wiki.getTiddlerText(\"Draft of 'Zettel'\").includes('Pflaumen')"), 4000));
	await sleep(600);
	typed("!");
	ok("and the writing goes on after it", await until(async() => (await text()).endsWith("]]!"), 4000), await text());

	// A long press on a word
	await reset("Kuchen essen");
	await sleep(500);
	const view = await until(() => phone.screen().find(i => i.kind === "android.webkit.WebView"), 6000), [cx, cy] = await phone.js(wiki, "((f,t)=>{const a=f.getBoundingClientRect(),b=t.getBoundingClientRect(),k=visualViewport.scale*" + w + "/innerWidth;return [(a.left+b.left+30)*k,(a.top+b.top+14)*k]})(document.querySelector('.tc-tiddler-edit-frame iframe')," + FIELD + ")");
	const x = Math.round(view.left + cx), y = Math.round(view.top + cy);
	phone.sh("input swipe " + [x, y, x, y].join(" ") + " 900");
	await sleep(900);
	shot("menu");
	const there = await phone.tapInMenu(/^Link to other wiki$/);
	ok("a word that is held down offers it, too", there);
	if(there) {
		ok("and is what is looked for", !!await until(() => phone.screen().find(i => i.kind === "android.widget.EditText" && i.text === "Kuchen"), 6000), all());
		await phone.tap(/^Pflaumen kuchen$/);
		ok("the word becomes the text of the link", await until(async() => await text() === "[ext[Kuchen" + LINKED + " essen", 5000), await text());
	}
	if(whole) {
		ok("all this on the whole screen", await still());
		// The keyboard comes back a moment after the search
		const keys = () => phone.js(wiki, "innerHeight*visualViewport.scale*" + w + "/innerWidth");
		ok("where the keyboard covers nothing", await until(async() => await keys() < h - 200, 4000), await keys() + " of " + h);
	}
}

// A change, and a save once TiddlyWiki has noticed it
async function write(wiki, title, text) {
	await phone.js(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler({title:" + JSON.stringify(title) + ",text:" + JSON.stringify(text) + "},$tw.wiki.getModificationFields()));1");
	await until(() => phone.js(wiki, "document.body.classList.contains('tc-dirty')"), 4000);
	await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1");
}

const afterwards = []; // what a group has changed on the phone, to be undone also when it fails
const groups = {
	async list() {
		phone.fresh();
		phone.start();
		ok("the wiki list goes live", await live());
		ok("TiddlyWiki runs on Node and in the backstage page", await back("$tw.version+' '+!!$tw.syncadaptor") === require("../../app/node_modules/tiddlywiki/package.json").version + " true", await back("$tw.version+' '+!!$tw.syncadaptor"));
		ok("the title is the original, with the name of this app", await until(() => page("document.title==='TiddlyDesktop X – Main'")), await page("document.title"));
		// TiddlyWiki asks its server once where to save. When that answer was lost, nothing was saved until the next start.
		const lost = await back("new Promise(done=>{let left=1500,going=0,lost=0;(function next(){while(going<4&&left>0){left--;going++;const x=new XMLHttpRequest();x.open('GET','/status');x.onloadend=()=>{if(x.status!==200){lost++}going--;if(!left&&!going){done(lost)}next()};x.send('')}})()})");
		ok("no answer of its server gets lost", lost === 0, lost + " of 1500");
		const one = HOME + "/eins ü.html";
		phone.push(EMPTY, one);
		await open(one, "tw5");
		phone.start();
		ok("a wiki goes on the list", await until(() => page("[...document.querySelectorAll('.td-wiki-url')].some(e=>e.textContent.trim()===" + JSON.stringify("wikifile://" + one) + ")")));
		ok("with its title", await until(() => page("document.querySelector('.td-wiki-title').textContent.includes('My TiddlyWiki')")));
		const wiki = await opened(one, "tw5"), icon = fields => phone.js(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler(" + JSON.stringify(Object.assign({title: "$:/favicon.ico", type: "image/png", text: ""}, fields)) + "));1"), PIXEL = PNG.toString("base64");
		const shown = () => page("(i=>i?i.src:document.querySelector('.td-monogram')?'none':'?')(document.querySelector('.td-wikilist-thumbnail img'))"), none = () => until(async() => await shown() === "none", 5000), picture = () => until(async() => await shown() === "data:image/png;base64," + PIXEL, 5000);
		ok("without a favicon there are its initials", await none(), await shown());
		await icon({text: PIXEL});
		ok("a favicon comes into the list", await picture(), await shown());
		await phone.js(wiki, "$tw.wiki.deleteTiddler('$:/favicon.ico');1");
		ok("and goes when it is deleted", await none(), await shown());
		const small = "/tmp/td-icon-" + process.pid + ".png";
		fs.writeFileSync(small, PNG);
		phone.push(small, HOME + "/bild ü/a #1.png");
		fs.unlinkSync(small);
		await icon({_canonical_uri: "bild%20%C3%BC/a%20%231.png"});
		ok("a picture beside the wiki can be one as well", await until(async() => /^data:image\/png/.test(await shown()), 5000), await shown());
		await phone.js(wiki, "$tw.wiki.deleteTiddler('$:/favicon.ico');1");
		await none();
		ok("and on the disk, in the original format", await until(() => phone.own("cat files/user-config-tiddlywiki/tiddlers/wikifile*").includes("title: wikifile://" + one)),
			JSON.stringify([await back("(s=>({dirty:s.isDirty(),busy:s.numTasksInProgress,now:Date.now(),changed:(s.tiddlerInfo[$tw.wiki.getTiddlersWithTag('wikilist')[0]]||{}).timestampLastSaved,waits:!!s.taskTimerId}))($tw.syncer)").catch(e => e.message), phone.own("ls -la files/user-config-tiddlywiki/tiddlers; date +%s").slice(-160)]));
		const plugin = await back("JSON.stringify($tw.wiki.getTiddlerData('$:/plugins/tiddlywiki/tiddlydesktop').tiddlers)"), $tw = require("../../app/node_modules/tiddlywiki/boot/boot.js").TiddlyWiki();
		$tw.boot.argv = [path.join(__dirname, "..", "..", "app", "node_modules", "tiddlywiki", "editions", "empty")];
		$tw.boot.boot();
		const original = JSON.parse($tw.loadPluginFolder(path.join(__dirname, "..", "..", "app", "plugins", "tiddlydesktop")).text).tiddlers, here = JSON.parse(plugin);
		ok("the plugin is the original", Object.keys(original).every(t => JSON.stringify(original[t]) === JSON.stringify(here[t]) || t === "$:/TiddlyDesktop/version"), Object.keys(original).filter(t => JSON.stringify(original[t]) !== JSON.stringify(here[t])));
		for(const [button, tiddler, text] of [["Settings", "$:/TiddlyDesktop/Settings", /Backups[^]*Version\s*\d/], ["Help", "$:/TiddlyDesktop/Help", /Introduction/]]) {
			await page("[...document.querySelectorAll('.td-toolbar button')].find(b=>b.textContent.trim()===" + JSON.stringify(button) + ").click();1");
			ok(button + " opens", await until(() => phone.sh("dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'; true").includes("PartActivity"), 5000));
			const shown = await back("$tw.desktop.windowList.windows.get(" + JSON.stringify(tiddler) + ").container.innerText");
			ok(button + " has its content", text.test(shown), shown);
			if(button === "Settings") { ok("nothing about an earlier TiddlyDesktop on a phone", /Backups/.test(shown) && !/Earlier TiddlyDesktop/.test(shown) && !await page("!!document.querySelector('.td-earlier')")); }
			const width = await back("$tw.desktop.windowList.windows.get(" + JSON.stringify(tiddler) + ").container.ownerDocument.defaultView.innerWidth");
			ok(button + " is as wide as the phone", width > 200 && width < 600, width);
			phone.back();
			await until(() => phone.sh("dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'; true").includes("MainActivity"), 4000);
		}
		await page("[...document.querySelectorAll('.td-toolbar button')].find(b=>b.textContent.trim()==='Backstage').click();1");
		ok("Backstage shows the full TiddlyWiki", await until(() => back("!!document.querySelector('.tc-page-container .tc-sidebar-header')&&document.visibilityState==='visible'"), 6000));
		phone.back();
		await sleep(500);
		// The next start: the picture first, then the same list
		phone.sh("am force-stop " + APP);
		phone.start();
		ok("the next start shows the list as it was", await until(() => page("document.body.textContent.includes(" + JSON.stringify("wikifile://" + one) + ")")));
		ok("and it goes live again", await live() && await page("document.querySelectorAll('.td-wikilist-item').length") === 1);
		await page("document.querySelector('.td-wikilist-button-remove').click();1");
		ok("remove takes it off the list, not off the disk", await until(() => page("!document.querySelector('.td-wikilist-item')")) && phone.exists(one));
	},
	async old() { phone.fresh(); phone.start(); await live(); for(const v of ["5.1.0", "5.1.22"]) { await tw5(v, path.join(FIX, "tw5-" + v + ".html")); } },
	async current() { phone.fresh(); phone.start(); await live(); for(const v of ["5.1.23", "5.3.6"]) { await tw5(v, path.join(FIX, "tw5-" + v + ".html")); } await tw5("current", EMPTY); },
	async classic() {
		phone.fresh(); phone.start(); await live();
		for(const v of ["2.3.0", "2.4.1", "2.6.5", "2.10.2"]) {
			const file = HOME + "/50% ü/classic " + v + " ü#1.html";
			phone.push(path.join(FIX, "classic-" + v + ".html"), file);
			let wiki = await open(file, "classic");
			await phone.js(wiki, "config.options.chkSaveBackups=true;store.saveTiddler('Test','Test'," + LIT + ",'me',new Date(),[],{});store.setDirty(true);saveChanges();1");
			ok(v + ": saves", await until(() => /title="Test"/.test(phone.read(file))));
			// Classic takes its old file and replaces only the tiddlers in it, the title and the markup from its MarkupPre… tiddlers
			const around = text => [text.slice(0, text.search(/<title>|<!--PRE-HEAD-START-->/)), text.slice(text.indexOf("<!--POST-STOREAREA-->"))].join("|").replace(/\n+/g, "\n"), was = fs.readFileSync(path.join(FIX, "classic-" + v + ".html"), "utf8"), now = phone.read(file);
			ok(v + ": nothing of ours is in the file", !/TDBridge|__td\b/.test(now) && around(now) === around(was), around(now).length + " " + around(was).length);
			ok(v + ": makes its own backup", phone.sh("ls " + Phone.q(path.posix.dirname(file))).split("\n").filter(n => n.startsWith("classic " + v) && /\.\d+\.html$/.test(n.trim())).length === 1, phone.sh("ls " + Phone.q(path.posix.dirname(file))));
			phone.back();
			ok(v + ": closes", await gone(file));
			wiki = await open(file, "classic");
			ok(v + ": everything is there after reopening", await phone.js(wiki, "store.getTiddlerText('Test')") === TEXT);
			phone.back();
			await gone(file);
		}
	},
	// What people have reported for the earlier TiddlyDesktop: names, documents, the options of Classic, folders in a folder, too many backups
	async reports() {
		phone.fresh(); phone.start(); await live();
		const tmp = "/tmp/td-reports-" + process.pid, put = (text, to) => { fs.writeFileSync(tmp, text); phone.push(tmp, to); fs.unlinkSync(tmp); }, front = () => phone.sh("dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'"), dir = HOME + "/Berichte ü";
		// TiddlyWiki counts a change a moment after it was made
		const write = async(wiki, text) => { await phone.js(wiki, "$tw.wiki.addTiddler({title:'Neu',text:'" + text + "'});1"); await until(() => phone.js(wiki, "!$tw.wiki.getSizeOfTiddlerEventQueue()")); await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1"); };
		for(const [name, from, kind] of [["fünf.tw", EMPTY, "tw5"], ["alt.hta", path.join(FIX, "classic-2.6.5.html"), "classic"]]) {
			const file = dir + "/" + name;
			phone.push(from, file);
			const wiki = await open(file, kind);
			if(kind === "tw5") { await write(wiki, "gespeichert"); } else { await phone.js(wiki, "store.saveTiddler('Neu','Neu','gespeichert','me',new Date(),[],{});store.setDirty(true);saveChanges();1"); }
			ok(name + " opens and is saved", await until(() => /gespeichert/.test(phone.read(file))));
			phone.back();
			await gone(file);
		}
		// The options of Classic. All wikis of the phone share one storage, so another one must not get them.
		const one = dir + "/eins.html", two = dir + "/zwei.html", options = wiki => phone.js(wiki, "config.options.txtUserName+' '+config.options.chkAutoSave");
		for(const file of [one, two]) { phone.push(path.join(FIX, "classic-2.6.5.html"), file); }
		let wiki = await open(one, "classic");
		const usual = await options(wiki);
		await phone.js(wiki, "config.options.txtUserName='Änne';config.options.chkAutoSave=!config.options.chkAutoSave;saveOptionCookie('txtUserName');saveOptionCookie('chkAutoSave');1");
		const changed = await options(wiki);
		phone.back();
		await gone(one);
		wiki = await open(one, "classic");
		ok("Classic keeps its options", changed !== usual && await options(wiki) === changed, usual + " | " + changed + " | " + await options(wiki));
		phone.back();
		await gone(one);
		wiki = await open(two, "classic");
		ok("each wiki has its own", await options(wiki) === usual, await options(wiki));
		phone.back();
		await gone(two);

		// Links to files
		const links = dir + "/links.html", knows = type => /\//.test(phone.sh("cmd package query-activities --brief -a android.intent.action.VIEW -d content://x/y -t " + type + " | grep / || true"));
		phone.push(EMPTY, links);
		put("Ein Text aus dem Wiki", dir + "/res/Notiz ü.tex");
		put("Ein Text im Fenster", dir + "/res/Kurz.txt");
		// One that is whole: an app that can not read it closes by itself
		const PDF = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n";
		put(PDF, dir + "/res/中文 ü.pdf");
		put("#!/bin/sh\n", dir + "/res/run.sh");
		wiki = await open(links, "tw5");
		await phone.js(wiki, "$tw.wiki.addTiddler({title:'L',text:'[ext[a|res/Notiz ü.tex]] [ext[b|res/中文 ü.pdf]] [ext[c|res/run.sh]] [ext[d|res]] [ext[e|res/Kurz.txt]]'});$tw.wiki.addTiddler({title:'$:/StoryList',list:['L']});1");
		await until(() => phone.js(wiki, "document.querySelectorAll('.tc-tiddlylink-external').length===5"));
		const follow = async n => {
			await phone.js(wiki, "document.querySelectorAll('.tc-tiddlylink-external')[" + n + "].click();1");
			await until(() => !front().includes(APP), 6000);
			await sleep(1200);
			return front();
		}, home = async() => {
			// The file manager goes up through all folders. One step too many would close the wiki, so each has its time.
			for(let i = 0; i < 9 && !front().includes(APP); i++) { phone.back(); await until(() => front().includes(APP), 1800); }
		};
		// Two apps for a text: Android asks which one
		let at = await follow(0);
		if(/ResolverActivity|ChooserActivity|intentresolver/i.test(at)) {
			// The one that was used before stands above the others
			if(!phone.see(/^Open with HTML Viewer$/)) { await phone.tap(/^HTML Viewer$/); await sleep(800); }
			if(!/HTMLViewer/.test(front())) { await phone.tap(/^just once$/i); }
		}
		ok("a link to a text opens it in another app, which can read it", !!await until(() => phone.see(/Ein Text aus dem Wiki/), 8000), front() + phone.screen().map(i => i.text).filter(Boolean).join("|").slice(0, 200));
		await home();
		ok("and behind it is the wiki, not an empty window", await until(() => front().includes("WikiActivity"), 5000), front());
		at = await follow(1);
		const pdf = knows("application/pdf");
		ok(pdf ? "a PDF opens in the app for it" : "without an app for PDFs, the folder is shown", pdf ? !/documentsui/.test(at) && !at.includes(APP) : /documentsui/.test(at), at);
		if(process.env.PICTURES) { phone.picture(process.env.PICTURES + "/pdf.png"); }
		await home();
		at = await follow(2);
		ok("a program is only shown in its folder", /documentsui/.test(at) && !!await until(() => phone.see(/run\.sh/), 5000), at);
		await home();
		at = await follow(3);
		ok("a folder is shown", /documentsui/.test(at) && !!await until(() => phone.see(/Notiz/), 5000), at);
		await home();
		await phone.js(wiki, "document.querySelectorAll('.tc-tiddlylink-external')[4].click();1");
		ok("a text that a page can show is shown in a window of the wiki", !!await until(() => phone.see(/Ein Text im Fenster/), 8000) && front().includes(APP), front());
		phone.back();
		ok("which closes with one step back", await until(() => front().includes("WikiActivity"), 5000), front());
		let refused = "";
		try { refused = phone.sh("content read --uri 'content://" + APP + ".documents" + encodeURI(links) + "' 2>&1 | head -c 300"); } catch(e) { refused = String(e.stderr || e.message); }
		ok("nobody can read a file that has not been given to them", /Permission Denial|SecurityException|not exported/i.test(refused), refused);

		// Backups
		await back("$tw.wiki.addTiddler({title:'$:/config/TiddlyDesktop-X/BackupsKept',text:'2'});1");
		await sleep(1200);
		for(let i = 0; i < 4; i++) {
			await write(wiki, "Stand " + i);
			await until(() => phone.read(links).includes("Stand " + i));
			await sleep(300);
		}
		const backups = () => phone.sh("ls " + Phone.q(links + "_backup") + " | wc -l").trim();
		ok("no more backups than wanted", await until(() => backups() === "2", 4000), backups());
		phone.back();
		await gone(links);

		// A wiki folder with folders in it
		const folder = HOME + "/Ordner mit Ordnern", saved = name => { try { return phone.read(folder + "/tiddlers/" + name); } catch(e) { return ""; } };
		put('{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}', folder + "/tiddlywiki.info");
		put("title: Home\n\nold", folder + "/tiddlers/meta/Home.tid");
		put(JSON.stringify([{title: "One", text: "old"}, {title: "Two", text: "old"}]), folder + "/tiddlers/meta/two.json");
		wiki = await open(folder, "folder");
		await phone.js(wiki, "for(const t of ['Home','One'])$tw.wiki.addTiddler(new $tw.Tiddler($tw.wiki.getTiddler(t),{text:'neu'},$tw.wiki.getModificationFields()));1");
		ok("what is changed stays in its folder", await until(() => /neu/.test(saved("meta/Home.tid")), 10000) && !phone.exists(folder + "/tiddlers/Home.tid"), phone.sh("find " + Phone.q(folder)));
		ok("and one tiddler of several in a file does not take the others with it", await until(() => /neu/.test(saved("One.tid")) && !phone.exists(folder + "/tiddlers/meta/two.json"), 8000) && /old/.test(saved("Two.tid")), phone.sh("find " + Phone.q(folder)));
		put(PDF, folder + "/files/a b.pdf");
		await phone.js(wiki, "{const a=document.createElement('a');a.href='files/a%20b.pdf';a.target='_blank';a.rel='noopener';document.body.appendChild(a);a.click();1}");
		ok("its documents open the same way", await until(() => !front().includes(APP), 6000), front());
		await home();
		ok("with nothing left behind", await until(() => front().includes("WikiActivity"), 5000), front());
		phone.back();
		await gone(folder);

		// What a phone has no use for
		await back("$tw.desktop.windowList.openTiddler('$:/TiddlyDesktop/Settings');1");
		const S = "$tw.desktop.windowList.windows.get('$:/TiddlyDesktop/Settings').container";
		ok("the settings have the limits, but no tray", await until(() => back("/Backups/.test(" + S + ".innerText)"), 6000) && !await back("/Start and tray/.test(" + S + ".innerText)"));
		await back("$tw.wiki.addTiddler({title:'$:/temp/setings/toc/selectedTiddler',text:'$:/TiddlyDesktop/Settings/Backups'});1");
		ok("which can be changed there", await until(() => back(S + ".querySelector('input[type=number]').value==='2'"), 5000));
		ok("and are not outside the screen", await back("(b => { const d = b.ownerDocument, i = b.querySelector('input[type=number]').getBoundingClientRect(); return i.width > 30 && i.right <= d.documentElement.clientWidth && d.scrollingElement.scrollWidth <= d.documentElement.clientWidth + 1; })(" + S + ")"),
			await back("JSON.stringify([" + S + ".ownerDocument.documentElement.clientWidth, " + S + ".ownerDocument.scrollingElement.scrollWidth, " + S + ".querySelector('input[type=number]').getBoundingClientRect().right])"));
		if(process.env.PICTURES) { await sleep(800); phone.picture(process.env.PICTURES + "/backups.png"); }
	},
	async folder() {
		phone.fresh(); phone.start(); await live();
		const dir = HOME + "/Ordner ü";
		phone.sh("mkdir -p " + Phone.q(dir));
		fs.writeFileSync("/tmp/td-info-" + process.pid, '{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}');
		phone.adb("push", "/tmp/td-info-" + process.pid, dir + "/tiddlywiki.info");
		fs.unlinkSync("/tmp/td-info-" + process.pid);
		let wiki = await open(dir, "folder");
		await phone.js(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler({title:'Prüfung 日本',text:" + LIT + "}));1");
		const saved = () => phone.sh("cat " + Phone.q(dir) + "/tiddlers/*日本* 2>/dev/null");
		ok("Node writes the tiddler", await until(() => saved().includes(TEXT)), saved());
		await phone.js(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler({title:'Last words',text:'a moment before closing'}));1");
		phone.back();
		ok("closing right after an edit saves without asking", await gone(dir) && await until(() => phone.exists(dir + "/tiddlers/Last words.tid")));
		wiki = await open(dir, "folder");
		ok("everything is there after reopening", await phone.js(wiki, "$tw.wiki.getTiddlerText('Prüfung 日本')") === TEXT && await phone.js(wiki, "$tw.wiki.getTiddlerText('Last words')") === "a moment before closing");
		await phone.js(wiki, "$tw.wiki.deleteTiddler('Last words');1");
		ok("deleting works", await until(() => !phone.exists(dir + "/tiddlers/Last words.tid")));
		const shown = () => page("(i=>i?i.src:document.querySelector('.td-monogram')?'none':'?')(document.querySelector('.td-wikilist-thumbnail img'))");
		await phone.js(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler({title:'$:/favicon.ico',type:'image/png',text:" + JSON.stringify(PNG.toString("base64")) + "}));1");
		ok("its favicon comes into the list", await until(async() => await shown() === "data:image/png;base64," + PNG.toString("base64"), 5000), await shown());
		await phone.js(wiki, "$tw.wiki.deleteTiddler('$:/favicon.ico');1");
		ok("and goes when it is deleted", await until(async() => await shown() === "none", 5000), await shown());
		phone.endNode();
		await phone.js(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler({title:'After the crash',text:'still here'}));1");
		ok("it goes on after Android has ended Node", await until(() => phone.exists(dir + "/tiddlers/After the crash.tid"), 25000));
		phone.back();
		await gone(dir);
	},
	// Through Android's own screens, from an app that may not touch any file yet
	async choose() {
		const sdk = phone.fresh(false), name = "Gewählt ü #1.html", file = "/storage/emulated/0/Download/" + name;
		phone.sh("rm -rf /sdcard/Download/*ewählt* /sdcard/Download/*Neu*");
		// Android 10 goes on listing files that are gone, which would push this one out of sight
		phone.sh("content delete --uri content://media/external/file --where \"_data LIKE '%/Download/Export %'\"; true");
		phone.push(EMPTY, file);
		phone.start();
		await live();
		await adding("input:not([nwdirectory])");
		if(sdk >= 30) {
			ok("the app explains why it needs access", !!await until(() => phone.see(/^Access to your files$/)));
			await phone.tap(/^Go to settings$/i);
			await phone.tap(/^Allow access to manage all files$/);
			await sleep(500);
			phone.back();
		} else { await phone.tap(/^Allow$/i); }
		const pickFile = async label => {
			if(!await until(() => phone.see(label), 5000)) {
				await phone.tap(/^Show roots$/);
				await phone.tap(/^Downloads$/);
			}
			await phone.tap(label);
		};
		await pickFile(/^Gewählt/);
		const wiki = await opened(file, "tw5");
		ok("Add wiki file opens the file itself", !!wiki);
		ok("which goes on the list with its path", await until(() => back("$tw.wiki.tiddlerExists(" + JSON.stringify("wikifile://" + file) + ")")));
		await phone.js(wiki, "{const i=document.createElement('input');i.type='file';i.id='pick';i.onchange=()=>window.got=i.files[0].path;document.body.appendChild(i);i.click();1}");
		await pickFile(/^Gewählt/);
		ok("File.path inside a wiki", await until(() => phone.js(wiki, "window.got")) === file, await phone.js(wiki, "window.got"));
		ok("a made-up file has no path", await phone.js(wiki, "new File(['x'],'x.txt').path") === "");
		phone.back();
		await gone(file);
		// Create new wiki, from the wiki in the list
		phone.start();
		await until(() => page("!!document.querySelector('.td-wikilist-item')"));
		await page("[...document.querySelectorAll('.td-toolbar button')].find(b=>b.textContent.trim()==='Create new wiki').click();1");
		ok("Create new wiki offers a clone", await until(() => page("[...document.querySelectorAll('.td-create-wiki-dropdown .td-file-input-wrapper')].some(e=>e.textContent.includes('Gewählt'))")));
		await page("[...document.querySelectorAll('.td-create-wiki-dropdown .td-file-input-wrapper')].find(e=>e.textContent.includes('Gewählt')).querySelector('input').click();1");
		const field = await until(() => phone.screen().find(i => /EditText/.test(i.kind) && /documentsui/.test(i.pkg)));
		ok("Android asks where to", !!field && field.text === "index.html", field && field.text);
		await phone.tap(/^Save$/i);
		const made = await until(async() => (await phone.pages()).find(p => /index(?:%20\(\d+\))?\.html$/.test(p.url)), 12000), where = made && decodeURIComponent(made.url.slice(7));
		ok("the copy opens", !!made && await until(() => phone.js(made, READY.tw5)), where);
		ok("and is complete, without a backup of the empty file Android had made", !!where && phone.read(where).length === fs.readFileSync(EMPTY, "utf8").length && !phone.exists(where + "_backup"));
		if(where) { phone.back(); await gone(where); phone.sh("rm " + Phone.q(where)); }
		phone.sh("rm " + Phone.q(file));
	},
	async attachments() {
		phone.fresh(); phone.start(); await live();
		const dir = HOME + "/Bilder ~ [a] & b+c", file = dir + "/wiki.html", png = "/tmp/td-pic-" + process.pid + ".png", other = "/storage/emulated/0/Pictures/td test/andere ü.png";
		fs.writeFileSync(png, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAcAAAAHCAIAAABLMMCEAAAADklEQVR42mNgGAWDEwAAAZQAAZ4k4esAAAAASUVORK5CYII=", "base64"));
		phone.push(EMPTY, file);
		phone.push(png, dir + "/neben ü.png");
		phone.push(png, other);
		fs.unlinkSync(png);
		let wiki = await open(file, "tw5");
		const load = src => "new Promise(d=>{const i=new Image();i.onload=()=>d(i.width);i.onerror=()=>d(0);i.src=" + JSON.stringify(src) + "})";
		ok("the wiki runs at its real address", await phone.js(wiki, "location.protocol") === "file:");
		ok("written as TiddlyWiki writes it, so it finds the way to other files", await phone.js(wiki, "location.pathname") === encodeURI(file), await phone.js(wiki, "location.pathname"));
		ok("pictures beside it show", await phone.js(wiki, load("neben ü.png")) === 7);
		ok("the app's private files are out of reach", await phone.js(wiki, load("file:///data/data/" + APP + "/files/state.json")) === 0 && await phone.js(wiki, "fetch('file:///data/data/" + APP + "/files/state.json').then(r=>r.status,()=>0)") !== 200);
		phone.js(wiki, "window.shown=null;" + load("file://" + encodeURI(other)) + ".then(w=>window.shown=w);1");
		ok("for a picture from elsewhere it asks", !!await until(() => phone.see(/^Let “/)));
		await phone.tap(/^Allow$/i);
		ok("and shows it after a yes", await until(() => phone.js(wiki, "window.shown===7")));
		phone.back();
		await gone(file);
		wiki = await open(file, "tw5");
		ok("also the next time, without asking", await phone.js(wiki, load("file://" + encodeURI(other))) === 7);
		// Leaving with changes that are not saved
		await phone.js(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler({title:'unsaved',text:'x'}));1");
		phone.tapAt(20, 400); // TiddlyWiki puts the cursor into its search box
		const keyboard = () => /mInputShown=true/.test(phone.sh("dumpsys input_method | grep mInputShown"));
		if(await until(keyboard, 3000)) {
			phone.back();
			ok("back closes the keyboard first", await until(() => !keyboard(), 3000) && await phone.js(wiki, "$tw.wiki.getTiddlerText('unsaved')") === "x");
		}
		phone.back();
		ok("unsaved changes are not lost silently", !!await until(() => phone.see(/has unsaved changes/)));
		await phone.tap(/^Keep it open$/i);
		await sleep(600);
		ok("keep it open keeps it", await phone.js(wiki, "$tw.wiki.getTiddlerText('unsaved')") === "x");
		phone.back();
		await phone.tap(/^Close without saving$/i);
		ok("close without saving closes it", await gone(file) && !phone.read(file).includes('"unsaved"'));
		phone.sh("rm -r " + Phone.q(path.posix.dirname(other)));
	},
	// TiddlyWiki's plugin for external attachments, with files from everywhere that Android's own list offers them
	async external() {
		// "Images" in Android 10's list stays hidden for a while after the first picture. The phone's own storage has its name.
		const sdk = phone.fresh(), STORAGE = new RegExp("^" + phone.sh("getprop ro.product.model").trim() + "$");
		phone.start(); await live();
		const PLUGIN = "$:/plugins/tiddlywiki/external-attachments", {TiddlyWiki} = require("../../app/node_modules/tiddlywiki"), $tw = TiddlyWiki(), {read} = require("../../app/src/brain/tiddlers");
		$tw.boot.argv = ["+plugins/tiddlywiki/external-attachments"];
		$tw.boot.boot();
		const w = read(fs.readFileSync(EMPTY, "utf8")), tiddlers = new Map(w.tiddlers), tmp = "/tmp/td-external-" + process.pid, dir = HOME + "/Reise ü", file = dir + "/Tagebuch.html", camera = "/storage/emulated/0/DCIM/Camera/";
		tiddlers.set(PLUGIN, $tw.wiki.getTiddler(PLUGIN).getFieldStrings());
		tiddlers.set("$:/config/ExternalAttachments/Enable", {title: "$:/config/ExternalAttachments/Enable", text: "yes"});
		const put = (content, to) => { fs.writeFileSync(tmp, content); phone.push(tmp, to); fs.unlinkSync(tmp); phone.sh("am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d " + Phone.q("file://" + encodeURI(to)) + " >/dev/null"); };
		put(w.build(tiddlers), file);
		// A photo that says where it was taken. Android tells that only to a few, and gives everybody else another file.
		const plain = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAHAAcDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABAb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCYAAq3/9k=", "base64");
		const entry = (tag, type, count, value) => { const b = Buffer.alloc(12); b.writeUInt16LE(tag, 0); b.writeUInt16LE(type, 2); b.writeUInt32LE(count, 4); if(typeof value === "string") { b.write(value, 8, "latin1"); } else { b.writeUInt32LE(value, 8); } return b; },
			number = (size, value) => { const b = Buffer.alloc(size); if(size === 2) { b.writeUInt16LE(value); } else { b.writeUInt32LE(value); } return b; }, place = (...parts) => Buffer.concat(parts.flatMap(p => [number(4, p), number(4, 1)]));
		const tiff = Buffer.concat([Buffer.from("II*\0", "latin1"), number(4, 8), number(2, 1), entry(0x8825, 4, 1, 26), number(4, 0), number(2, 4), entry(1, 2, 2, "N\0"), entry(2, 5, 3, 80), entry(3, 2, 2, "E\0"), entry(4, 5, 3, 104), number(4, 0), place(48, 12, 30), place(16, 22, 15)]),
			exif = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]), length = Buffer.alloc(2);
		length.writeUInt16BE(exif.length + 2);
		put(Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe1]), length, exif, plain.subarray(2)]), camera + "TD Foto ü.jpg");
		put(plain, dir + "/bilder/TD neben.jpg");
		// Its list learns about the first picture on a phone only when it starts
		phone.sh("for a in $(pm list packages documentsui | cut -d: -f2); do am force-stop $a; done");
		await sleep(1500);
		let wiki = await open(file, "tw5");
		const {pick, uri, shows, step, ready} = attaching(() => wiki);
		await ready();
		await step("a photo from the camera", "TD Foto ü.jpg", "../../../DCIM/Camera/TD%20Foto%20%C3%BC.jpg", /^TD Foto ü/, ...(sdk < 30 ? [STORAGE, /^DCIM$/, /^Camera$/] : [/^Images$/, /^Camera$/]));
		await step("a picture beside the wiki", "TD neben.jpg", "bilder/TD%20neben.jpg", /^TD neben/, ...(sdk < 30 ? [STORAGE, /^Documents$/, /^TiddlyDesktop test$/, /^Reise ü$/, /^bilder$/] : [/^Images$/, /^bilder$/]));
		if(phone.sh("pm list packages " + APP + ".test").trim()) {
			await step("a file from a cloud, as a copy beside the wiki,", "aus der Wolke ü.png", "files/aus%20der%20Wolke%20%C3%BC.png", /^aus der Wolke/, /^Testwolke$/);
			await pick(/^aus der Wolke/, /^Testwolke$/);
			await sleep(1500);
			ok("which is made only once", phone.sh("ls -A " + Phone.q(dir + "/files")).trim() === "aus der Wolke ü.png", phone.sh("ls -A " + Phone.q(dir + "/files")));
			await phone.js(wiki, "$tw.wiki.addTiddler({title:'$:/config/ExternalAttachments/Enable',text:'no'});$tw.wiki.deleteTiddler('aus der Wolke ü.png');1");
			phone.sh("rm -r " + Phone.q(dir + "/files"));
			await pick(/^aus der Wolke/, /^Testwolke$/);
			ok("with the plugin switched off it goes into the wiki, and nowhere else", await until(async() => { const t = JSON.parse(await uri("aus der Wolke ü.png")); return t && !t[0] && t[1].length > 90; }, 5000) && !phone.exists(dir + "/files"), await uri("aus der Wolke ü.png"));
			phone.sh("rm -rf " + Phone.q(dir + "/files"));
		} else { console.log("  NOTE the app that acts as a cloud is not installed: gradlew installDebugAndroidTest"); }
		await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1");
		await until(() => phone.read(file).includes("DCIM/Camera"));
		await until(() => phone.js(wiki, "!document.body.classList.contains('tc-dirty')"), 4000);
		phone.back();
		await gone(file);
		wiki = await open(file, "tw5");
		ok("after opening the wiki again they are all there", await shows("TD Foto ü.jpg") && await shows("TD neben.jpg") && !phone.see(/^Let “/));
		phone.back();
		await gone(file);
		// A wiki folder, which shows only what is in its "files"
		const book = HOME + "/Reisebuch ü";
		put('{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem","tiddlywiki/external-attachments"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}', book + "/tiddlywiki.info");
		wiki = await open(book, "folder");
		await until(() => phone.js(wiki, "!!$tw.boot.executedStartupModules['external-attachments']"), 8000);
		await ready();
		const listed = () => phone.sh("ls -A " + Phone.q(book + "/files") + " 2>/dev/null; true").trim(), PHOTO = "TD Foto ü.jpg", tid = () => phone.sh("cat " + Phone.q(book + "/tiddlers/") + "TD*.tid 2>/dev/null; true"); // TiddlyWiki makes an u of the ü in the name
		await step("a photo, in a wiki folder,", PHOTO, "files/TD%20Foto%20%C3%BC.jpg", /^TD Foto ü/, ...(sdk < 30 ? [STORAGE, /^DCIM$/, /^Camera$/] : [/^Images$/, /^Camera$/]));
		ok("because it has been copied there", listed() === PHOTO && phone.exists(camera + PHOTO), listed());
		ok("the tiddler on the disk only names it", await until(() => /^_canonical_uri: files\/TD%20Foto%20%C3%BC\.jpg$/m.test(tid()), 8000), tid());
		if(phone.sh("pm list packages " + APP + ".test").trim()) {
			await step("a file from a cloud, in a wiki folder,", "aus der Wolke ü.png", "files/aus%20der%20Wolke%20%C3%BC.png", /^aus der Wolke/, /^Testwolke$/);
			ok("which is there only once", listed().split("\n").sort().join() === PHOTO + ",aus der Wolke ü.png", listed());
		}
		phone.back();
		await gone(book);
		phone.sh("rm -rf " + Phone.q(book));
		phone.sh("rm -f " + Phone.q(camera + "TD Foto ü.jpg"));
	},
	// What other apps and the system have to do with it
	async system() {
		phone.fresh();
		const file = HOME + "/von außen.html", top = () => phone.sh("dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'; true"), down = "/storage/emulated/0/Download/";
		phone.push(EMPTY, file);
		// Another app hands over a wiki while TiddlyDesktop is not running
		phone.sh("am start -a android.intent.action.VIEW -t text/html -d " + Phone.q("content://com.android.externalstorage.documents/document/primary%3A" + encodeURIComponent("Documents/TiddlyDesktop test/von außen.html")) + " -n " + APP + "/com.tiddlywiki.tiddlydesktop.OpenActivity");
		const wiki = await opened(file, "tw5");
		ok("a wiki opens from another app, before the list has started", !!wiki);
		// Dialogs of a page
		await phone.js(wiki, "setTimeout(()=>{window.said=prompt('Dein Name?','vor')},50);1");
		ok("prompt() asks", !!await until(() => phone.see(/Dein Name\?/)));
		await phone.tap(/^OK$/i);
		ok("and answers", await until(() => phone.js(wiki, "window.said")) === "vor");
		await phone.js(wiki, "setTimeout(()=>{window.sure=confirm('Sicher?')},50);1");
		await until(() => phone.see(/Sicher\?/));
		await phone.tap(/^Cancel$/i);
		ok("confirm() can be declined", await until(async() => await phone.js(wiki, "window.sure") === false));
		// Exports. The second time the file has been deleted behind Android's back, the third time it is still there.
		const exports = () => phone.sh("cd " + Phone.q(down) + "; for f in Export*; do [ -e \"$f\" ] && echo \"$f\"; done; true").trim().split("\n").filter(Boolean), clear = () => phone.sh("rm -f " + Phone.q(down) + "Export*"), forget = () => phone.sh("content delete --uri content://media/external/file --where \"_data LIKE '%/Download/Export %'\"; true");
		clear();
		for(const [what, before, count] of [["a download arrives in Downloads with its name and content", clear, 1], ["also when the last one has been deleted", clear, 1], ["and never replaces one", () => 0, 2]]) {
			before();
			await phone.js(wiki, "{const a=document.createElement('a');a.download='Export ü 1.txt';a.href=URL.createObjectURL(new Blob([" + LIT + "],{type:'text/plain'}));document.body.appendChild(a);a.click();a.remove();1}");
			ok(what, await until(() => { const files = exports(); return files.length === count && files.every(f => /^Export ü 1(?: \(\d+\))*\.txt$/.test(f) && phone.read(down + f) === TEXT); }), exports().join());
		}
		clear();
		forget();
		// A window that TiddlyWiki opens and fills
		await phone.js(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler({title:'Fenster',text:'Inhalt im eigenen Fenster'}));$tw.rootWidget.dispatchEvent({type:'tm-open-window',param:'Fenster',event:{}});1");
		ok("a tiddler opens in a window of its own", !!await until(() => /PartActivity/.test(top()) && phone.see(/Inhalt im eigenen Fenster/)), top());
		phone.back();
		ok("and back leads to the wiki", await until(() => /WikiActivity/.test(top()), 4000), top());
		// Links
		await phone.js(wiki, "{const a=document.createElement('a');a.href='http://127.0.0.1:9/';a.target='_blank';a.rel='noopener noreferrer';a.textContent='x';document.body.appendChild(a);a.click();1}");
		ok("a link opens in the browser", await until(() => /\/./.test(top()) && !top().includes(APP), 8000), top());
		const parts = () => +phone.sh("dumpsys activity activities | grep 'Hist.*PartActivity' | grep -vc ' f}'; true").trim();
		let none = await until(() => parts() === 0, 3000);
		// When the browser is faster, Android creates the window only as the user comes back, and then it closes itself at once
		if(!none) { phone.back(); none = await until(() => /WikiActivity/.test(top()) && parts() === 0, 6000); }
		ok("and leaves no empty window behind", none, parts());
		phone.start();
		await live();
		const behind = async() => (await phone.pages()).filter(p => /backstage\.tiddlydesktop\.internal\/(?:backstage\.html)?$/.test(p.url)).length;
		ok("only one backstage is running", await until(async() => await behind() === 1, 3000), await behind());
		ok("the wiki is on the list, which has started meanwhile", await until(() => page("[...document.querySelectorAll('.td-wiki-url')].some(e=>e.textContent.trim()===" + JSON.stringify("wikifile://" + file) + ")")));
		await page("document.querySelector('.td-wikilist-button-reveal').click();1");
		ok("reveal shows the folder", await until(() => /documentsui|files/i.test(top()), 8000), top());
	},
	// Closing a wiki and opening it again at once: the old screen is still on its way out
	async quick() {
		phone.fresh(); phone.start(); await live();
		const file = HOME + "/quick.html", dir = HOME + "/quick folder", info = "/tmp/td-info-" + process.pid;
		phone.push(EMPTY, file);
		fs.writeFileSync(info, '{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}');
		phone.push(info, dir + "/tiddlywiki.info");
		fs.unlinkSync(info);
		for(const [target, kind] of [[file, "tw5"], [dir, "folder"]]) {
			phone.sh("logcat -c -b events");
			await open(target, kind);
			let good = 0;
			const pauses = [0, 100, 250, 400, 900];
			for(const pause of pauses) {
				// A page that takes its time to leave, so that the wiki is really asked for in between
				await phone.js(await opened(target, kind), "addEventListener('beforeunload',()=>{const t=Date.now();while(Date.now()-t<700);});1");
				if(kind === "folder") { await phone.js(await opened(target, kind), "$tw.wiki.addTiddler(new $tw.Tiddler({title:'Round " + pause + "',text:'x'}));1"); }
				// In one go on the phone, so that the pause is what it says. `cmd` answers at once, `am` would take its time to start.
				phone.sh("input keyevent BACK; sleep " + pause / 1000 + "; cmd activity start-activity -a android.intent.action.VIEW -t text/html -d " + Phone.q("content://com.android.externalstorage.documents/document/primary%3A" + encodeURIComponent(target.slice("/storage/emulated/0/".length))) + " -n " + APP + "/com.tiddlywiki.tiddlydesktop.OpenActivity");
				await sleep(1500);
				if(await opened(target, kind).then(() => true, () => false)) { good++; }
			}
			const between = +phone.sh("logcat -d -b events | grep -E '(am|wm)_new_intent' | grep -c WikiActivity; true").trim();
			ok(kind + ": was asked for while it was closing", between > 0, between);
			ok(kind + ": is there again each time", good === pauses.length, good + " of " + pauses.length);
			if(kind === "folder") { ok("and nothing was lost", await until(() => pauses.every(p => phone.exists(dir + "/tiddlers/Round " + p + ".tid")), 4000)); }
			phone.back();
			await gone(target);
		}
	},
	// Links in other apps and in web pages, see outside-links.js
	async called() {
		phone.fresh();
		phone.start();
		await live();
		const file = HOME + "/Koch buch.html", secret = HOME + "/Geheim.html", INBOX = "$tw.wiki.getTiddlersWithTag('$:/TiddlyDesktop-X/Inbox')";
		const follow = link => phone.sh("am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d " + Phone.q(link)), at = title => until(async() => await phone.js(await opened(file, "tw5"), "$tw.wiki.getTiddlerList('$:/StoryList')[0]") === title, 15000);
		for(const f of [file, secret]) { phone.push(EMPTY, f); }
		await open(file, "tw5");
		ok("it is in the list", await until(() => back("$tw.wiki.getTiddlersWithTag('wikilist').length===1"), 5000));
		follow("tiddlydesktop:Koch%20buch.html#Eins%20%26%20zwei");
		ok("a link opens the tiddler", await at("Eins & zwei"));
		await sleep(1500);
		phone.sh("am force-stop " + APP);
		phone.pid = null;
		follow("tiddlydesktop://KOCH%20BUCH.HTML#Drei");
		ok("also when the app does not run", await at("Drei"));
		ok("with its wiki in front", await until(() => phone.focus().includes("WikiActivity"), 5000), phone.focus());
		for(const link of ["Geheim.html#x", "../Geheim.html", encodeURIComponent(secret), "file://" + encodeURI(secret)]) {
			follow("tiddlydesktop:" + link);
			ok("a wiki that is not in the list stays closed: " + link.slice(0, 16), !!await until(() => phone.see(/is not in the list of wikis/), 8000) && !await phone.page(/Geheim/).catch(() => null), phone.screen().map(i => i.text).filter(Boolean).join("|"));
			phone.back();
			await sleep(700);
		}

		const kept = () => back(INBOX + ".length");
		follow("tiddlydesktop://note?title=Eine%20Seite&text=Gr%C3%BC%C3%9Fe%20%26+mehr&url=https%3A%2F%2Fexample.org%2F%3Fa%3D1%23b");
		ok("a page comes into a new note", !!await until(() => phone.see(/^Grüße & mehr\s+https:\/\/example\.org\/\?a=1#b$/), 8000) && !!phone.see(/^Eine Seite$/), phone.screen().map(i => i.text).filter(Boolean).join("|"));
		ok("nobody but the user keeps it", await kept() === 0);
		await phone.tap(/^Keep$/);
		ok("then it is in the inbox", await until(async() => await kept() === 1, 8000));
		follow("tiddlydesktop:note?text=Nur+das&url=javascript%3Aalert(1)");
		ok("only addresses of web pages come along", !!await until(() => phone.see(/^Nur das$/), 8000), phone.screen().map(i => i.text).filter(Boolean).join("|"));
		phone.back();
		await sleep(500);

		await back("$tw.wiki.addTiddler({title:'$:/temp/setings/toc/selectedTiddler',text:'$:/TiddlyDesktop/Settings/Outside'});1");
		ok("nothing has to be set up", await until(() => back("$tw.wiki.getTiddlerText('$:/temp/TiddlyDesktop-X/outside')==='installed'"), 5000));
	},
	// Encrypted wikis that are opened with a fingerprint. For an emulator with a screen lock and one finger, the first one.
	async fingers() {
		if(!/"count":[1-9]/.test(phone.sh("dumpsys fingerprint")) || phone.sh("locksettings get-disabled").trim() === "true") { console.log("  NOTE left out, there is no finger or no screen lock in the settings of this device"); return; }
		const file = HOME + "/Tagebuch ü.html", other = HOME + "/Other.html", BOX = "document.querySelector('.tc-password-wrapper form input[type=checkbox]')", FIELD = "document.querySelector('.tc-password-wrapper form input[type=password]')";
		const kept = () => { try { return (JSON.parse(phone.own("cat files/state.json")).passwords || {})[file] || ""; } catch(e) { return ""; } }, words = () => phone.dump().map(i => i.text).filter(Boolean).join("|");
		const show = async target => { await back("$tw.desktop.windowList.openByPathname(" + JSON.stringify(target) + ");1"); return phone.page(new RegExp("^file:.*" + path.posix.basename(target).slice(-9))); };
		const asks = wiki => until(() => phone.js(wiki, "!!" + BOX), 10000), isOpen = wiki => until(() => phone.js(wiki, READY.tw5 + "&&$tw.wiki.getTiddlerText('Hidden')==='x'"), 10000), prompt = match => until(() => match.test(words()), 9000);
		const type = (wiki, text, tick) => phone.js(wiki, "if(" + BOX + ".checked!==" + tick + "){" + BOX + ".click();}" + FIELD + ".value=" + JSON.stringify(text) + ";document.querySelector('.tc-password-wrapper form button').click();1");
		phone.fresh();
		phone.start();
		await live();
		for(const target of [file, other]) {
			phone.push(EMPTY, target);
			const wiki = await open(target, "tw5");
			await phone.js(wiki, "$tw.crypto.setPassword('Schlüssel 1');$tw.wiki.addTiddler({title:'Hidden',text:'x'});1");
			await until(() => phone.js(wiki, "document.body.classList.contains('tc-dirty')"), 4000);
			await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1");
			await until(() => phone.js(wiki, "!document.body.classList.contains('tc-dirty')"), 8000);
			phone.back();
			await gone(target);
		}
		let wiki = await show(file);
		ok("the form offers the fingerprint, and does not insist", await asks(wiki) && await phone.js(wiki, "!" + BOX + ".checked&&" + BOX + ".parentElement.textContent.trim()==='From now on, open with fingerprint or face'"));
		await type(wiki, "Schlüssel 1", true);
		ok("with the right password, the wiki is open", await isOpen(wiki));
		ok("then it wants to see the finger", await prompt(/From now on, open with fingerprint or face/), words());
		ok("before that nothing is kept", kept() === "");
		await phone.finger(1);
		ok("the password is kept", await until(() => kept() !== "", 6000));
		ok("not in a way that can be read", !/Schl/.test(phone.own("cat files/state.json") + Buffer.from(kept(), "base64").toString("latin1")));
		await sleep(800);
		phone.back();
		await gone(file);
		wiki = await show(file);
		ok("the next time the wiki asks for the finger", await prompt(/^(?:.*\|)?Open “.+”/), words());
		await phone.finger(2);
		await sleep(1200);
		ok("another finger does not open it", !await phone.js(wiki, READY.tw5));
		await phone.finger(1);
		ok("the right one does", await isOpen(wiki));
		ok("nothing in the wiki can ask for the password later on", await phone.js(wiki, "tiddlydesktop.password.give()") === "");
		await sleep(800);
		phone.back();
		await gone(file);
		const before = kept();
		wiki = await show(file);
		await prompt(/Open “/);
		{ const b = phone.dump().find(i => /^use the password$/i.test(i.text)); phone.sh("input tap " + b.x + " " + b.y); }
		ok("one can also type it", await until(() => phone.js(wiki, "!!" + BOX + "&&" + BOX + ".checked&&!" + FIELD + ".value"), 5000));
		await sleep(500);
		await type(wiki, "Schlüssel 1", true);
		ok("and nothing changes", await isOpen(wiki) && (await sleep(1000), kept() === before));
		phone.back();
		await gone(file);
		await back("window.tdMade=null;$tw.desktop.ask('website'," + JSON.stringify("wikifile://" + file) + ",'','').then(made=>{window.tdMade=JSON.stringify(made)},e=>{window.tdMade=e.message});1");
		await prompt(/Open “/);
		await sleep(600);
		const waits = await back("window.tdMade") === null;
		await phone.finger(1);
		ok("the finger is enough for making a website from it", waits && /"folder"/.test(await until(() => back("window.tdMade"), 20000)) && await gone(file), await back("window.tdMade"));
		wiki = await show(other);
		ok("another wiki does not get it", await asks(wiki) && await phone.js(wiki, "tiddlydesktop.password.give()") === "" && await phone.js(wiki, "!" + BOX + ".checked"));
		phone.back();
		await gone(other);
		await back("$tw.desktop.ask('take-back'," + JSON.stringify(file) + ",'Password','').then(()=>{window.taken=true;});1");
		ok("it can be taken back", await until(() => kept() === "", 6000));
		wiki = await show(file);
		ok("then the wiki asks for the password again", await asks(wiki) && await phone.js(wiki, "!" + BOX + ".checked"));
		phone.back();
		await gone(file);
	},
	// A newer version of the app. The page of the release is in the browser, nothing is downloaded.
	async newer() {
		phone.fresh();
		phone.start();
		await live();
		const note = () => page("(e=>e?e.innerText:'')(document.querySelector('.td-newer'))");
		ok("an app from the source asks nobody", await until(() => back("$tw.wiki.getTiddler('$:/temp/TiddlyDesktop-X/newer').fields.possible==='no'"), 8000) && await note() === "");
		await back("$tw.wiki.addTiddler({title:'$:/temp/TiddlyDesktop-X/newer',possible:'yes',version:'97.0.0',url:'https://github.com/x/y/releases/tag/v97.0.0'});1");
		ok("a newer version is in the wiki list", await until(async() => /97\.0\.0 is available/.test(await note()), 5000));
		ok("and fits on the screen", await page("[...document.querySelectorAll('.td-newer .td-card,.td-newer button')].every(e=>e.getBoundingClientRect().right<=innerWidth+1)&&document.documentElement.scrollWidth<=innerWidth+1"));
		await page("document.querySelectorAll('.td-newer button')[0].click();1");
		ok("a button leads to its page", await until(() => !phone.focus().startsWith(APP + "/"), 8000), phone.focus());
	},
	// Android ends or loses parts of the app. None of it may cost the user anything that was saved.
	// The palette of the backstage wiki decides about the colours, not the system
	async look() {
		phone.fresh();
		phone.start();
		await live();
		const ground = () => page("getComputedStyle(document.body).backgroundColor"), system = async night => { phone.sh("cmd uimode night " + night); await until(() => page("matchMedia('(prefers-color-scheme: dark)').matches===" + (night === "yes")), 3000); };
		await system("yes");
		ok("a dark system does not change the page", await ground() === "rgb(244, 244, 244)", await ground());
		await back("$tw.wiki.addTiddler({title:'$:/palette',text:'$:/palettes/GruvboxDark'});1");
		ok("the palette does", await until(async() => await ground() === "rgb(40, 40, 40)"), await ground());
		await system("no");
		ok("and keeps it", await ground() === "rgb(40, 40, 40)");
		ok("the space around the pages has its colour", await until(() => phone.own("cat shared_prefs/options.xml").includes("ground\" value=\"" + (0xff282828 | 0) + "\"")), phone.own("cat shared_prefs/options.xml"));
	},
	// Something else changes the file of an open wiki
	async guard() {
		const {read} = require("../../app/src/brain/tiddlers"), tmp = "/tmp/td-guard-" + process.pid, one = HOME + "/geteilt ü.html",
			// Sets tiddlers in the file the way another program would
			elsewhere = tiddlers => {
				const file = read(phone.read(one)), map = new Map(file.tiddlers);
				for(const t of tiddlers) { map.set(t.title, Object.assign({modified: "20300101000000000"}, t)); }
				fs.writeFileSync(tmp, file.build(map));
				phone.push(tmp, one);
				fs.unlinkSync(tmp);
			}, inFile = title => { return (read(phone.read(one)).tiddlers.get(title) || {}).text; };
		phone.fresh();
		phone.start();
		await live();
		phone.push(EMPTY, one);
		let wiki = await open(one, "tw5");
		const set = (title, text) => write(wiki, title, text), here = title => phone.js(wiki, "$tw.wiki.getTiddlerText(" + JSON.stringify(title) + ")");
		await set("Beide", "Anfang");
		await until(() => phone.read(one).includes("Beide"));
		await sleep(1200);
		elsewhere([{title: "Von drüben", text: "hallo"}]);
		await set("Von hier", "auch hallo");
		ok("different tiddlers from both sides are both saved", await until(() => inFile("Von drüben") === "hallo" && inFile("Von hier") === "auch hallo"), inFile("Von drüben") + " " + inFile("Von hier"));
		ok("and in the page", await until(() => here("Von drüben").then(t => t === "hallo")) && await here("Von hier") === "auch hallo");
		ok("without a question", !phone.see(/^(?:Load it again|Later)$/i));
		await until(() => phone.js(wiki, "!$tw.saverHandler.isDirty()"), 4000);
		await sleep(1200);
		// While something is not saved, nothing comes into the page
		await phone.js(wiki, "$tw.wiki.addTiddler({title:'Beide',text:'von hier'});1");
		await until(() => phone.js(wiki, "$tw.saverHandler.isDirty()"), 4000);
		elsewhere([{title: "Beide", text: "von drüben"}]);
		await sleep(2500);
		ok("while something is not saved, the page stays as it is", await here("Beide") === "von hier");
		await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1");
		const merge = "$tw.desktop.windowList.windows.get('$:/TiddlyDesktop-X/Merge')", rows = await until(() => back(merge + "&&" + merge + ".container.innerText.includes('von drüben')&&" + merge + ".container.innerText.includes('von hier')"));
		ok("a tiddler changed on both sides is shown twice", rows);
		ok("and nothing is overwritten before the user has decided", inFile("Beide") === "von drüben");
		ok("the question is on the screen", !!await until(() => phone.see(/^Save the wiki$/), 8000), phone.screen().map(i => i.text).filter(Boolean).join("|"));
		if(process.env.PICTURES) { phone.picture(process.env.PICTURES + "/merge.png"); }
		await back("(()=>{const c=" + merge + ".container;c.querySelector('.td-side input[type=radio]').click();return 1;})()");
		await sleep(300);
		// Where it is drawn. The WebView of Android 10 says where it has been before.
		const place = await back("(b=>[(b.left+b.width/2)/innerWidth,(b.top+b.height/2)/innerWidth])(" + merge + ".container.querySelector('.td-primary').getBoundingClientRect())"), view = phone.screen().find(i => i.kind === "android.webkit.WebView"), width = (view.x - view.left) * 2;
		phone.tapAt(view.left + place[0] * width, view.top + place[1] * width);
		ok("the chosen one is saved", await until(() => inFile("Beide") === "von hier"), inFile("Beide"));
		ok("the question goes, and the wiki is there and knows it is saved", await until(() => phone.sh("dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'; true").includes("WikiActivity") && phone.js(wiki, "!document.body.classList.contains('tc-dirty')")));
		await sleep(1200);
		phone.sh("input keyevent HOME");
		await sleep(700);
		elsewhere([{title: "Unterwegs", text: "neu"}]);
		phone.start(); // from the background, Android lets no app open a window
		await sleep(700);
		await back("$tw.desktop.windowList.openByPathname(" + JSON.stringify(one) + ");1");
		ok("coming back to a wiki whose file has changed, the change is there", await until(() => here("Unterwegs").then(t => t === "neu"), 8000));
		ok("also without a question", !phone.see(/^(?:Load it again|Later)$/i));
		phone.back();
		ok("back closes the wiki", await gone(one));
		ok("the copy for comparing goes with the wiki", await until(() => phone.own("ls files/open 2>/dev/null | wc -l").trim() === "0"));
	},
	// Another app writes into a wiki that is on the screen
	async others() {
		const {read} = require("../../app/src/brain/tiddlers"), tmp = "/tmp/td-others-" + process.pid, one = HOME + "/Andere ü.html", folder = HOME + "/Ordner ü", put = (text, to) => { fs.writeFileSync(tmp, text); phone.push(tmp, to); fs.unlinkSync(tmp); };
		phone.fresh();
		phone.start();
		await live();
		phone.push(EMPTY, one);
		phone.sh("mkdir -p " + Phone.q(folder + "/tiddlers"));
		put(JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}), folder + "/tiddlywiki.info");
		put("title: A\n\na", folder + "/tiddlers/A.tid");
		put("title: B\n\nb", folder + "/tiddlers/B.tid");
		put("title: $:/DefaultTiddlers\n\nA B", folder + "/tiddlers/start.tid");
		let wiki = await open(one, "tw5");
		const here = title => phone.js(wiki, "$tw.wiki.getTiddlerText(" + JSON.stringify(title) + ")"), same = () => phone.js(wiki, "window.same===true");
		await phone.js(wiki, "window.same=true;1");
		await sleep(1200);
		const file = read(phone.read(one)), map = new Map(file.tiddlers);
		map.set("Neu", {title: "Neu", text: "von einer anderen App"});
		put(file.build(map), one);
		ok("what another app writes is in the page", await until(() => here("Neu").then(t => t === "von einer anderen App"), 8000));
		ok("which is not loaded again for it, and asks nothing", await same() && !phone.see(/^(?:Load it again|Later)$/i));
		// It would have to ask for its password again
		await phone.js(wiki, "$tw.crypto.setPassword('x');$tw.wiki.addTiddler({title:'Hidden',text:'x'});1");
		await sleep(600);
		await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1");
		await until(() => phone.read(one).includes("encryptedStoreArea"), 8000);
		await sleep(1200);
		put(phone.read(one) + "\n<!-- somebody else --></html>", one);
		ok("a wiki with a password asks first", !!await until(() => phone.see(/^Load it again$/i), 10000) && await same());
		await phone.tap(/^Keep going$|^Go on$|^Continue$|^Not now$/i).catch(() => phone.back());
		phone.back();
		await gone(one);

		wiki = await open(folder, "folder");
		await phone.js(wiki, "window.same=true;1");
		await sleep(2500);
		const from = Date.now();
		put("title: A\n\nfrom another app", folder + "/tiddlers/A.tid");
		ok("the same in a wiki folder", await until(() => phone.js(wiki, "document.body.innerText.includes('from another app')"), 40000) && await same());
		console.log("NOTE after " + (Date.now() - from) + " ms");
		put("title: C\n\nc", folder + "/tiddlers/C.tid");
		phone.sh("rm " + Phone.q(folder + "/tiddlers/B.tid"));
		ok("new files and deleted ones", await until(() => phone.js(wiki, "$tw.wiki.getTiddlerText('C')==='c'&&!$tw.wiki.tiddlerExists('B')"), 40000) && await same());
		phone.sh("input keyevent HOME");
		await sleep(1000);
		put("title: A\n\nmeanwhile", folder + "/tiddlers/A.tid");
		phone.start();
		await sleep(700);
		await back("$tw.desktop.windowList.openByPathname(" + JSON.stringify(folder) + ");1");
		ok("what was written while the app was away", await until(() => here("A").then(t => t === "meanwhile"), 8000));
		await phone.js(wiki, "$tw.wiki.addTiddler({title:'A',text:'and by me'});1");
		ok("the page saves into the same file", await until(() => /and by me$/.test(phone.read(folder + "/tiddlers/A.tid")), 10000));
		phone.back();
		await gone(folder);
	},
	async history() {
		phone.fresh();
		phone.start();
		await live();
		const one = HOME + "/früher ü.html", url = "wikifile://" + one, ask = (...args) => back("$tw.desktop.ask(..." + JSON.stringify(args) + ")");
		phone.push(EMPTY, one);
		const wiki = await open(one, "tw5"), here = title => phone.js(wiki, "$tw.wiki.getTiddlerText(" + JSON.stringify(title) + ")"),
			save = async text => { await write(wiki, "Text", text); await until(() => phone.read(one).includes(text)); };
		await save("Fassung eins");
		const count = async() => (await ask("history-list", url)).length;
		await until(async() => await count() === 2);
		await save("Fassung zwei");
		ok("every saved version is kept", await until(async() => await count() === 3), await count());
		const all = await ask("history-list", url), first = all.map(v => v.n).sort((a, b) => a - b)[1];
		ok("one tiddler of an earlier version can be read", JSON.stringify(await ask("history-tiddler", url, first, "Text")).includes("Fassung eins"));
		await ask("put", url, [{title: "Text", text: "Fassung eins"}], true);
		ok("and put back into the open wiki", await until(() => here("Text").then(t => t === "Fassung eins")));
		await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1");
		await until(async() => await count() === 4);
		await ask("history-back", url, all.map(v => v.n).sort((a, b) => a - b)[0]);
		ok("the whole wiki can go back", await until(async() => !phone.read(one).includes("Fassung")) && await until(() => phone.js(wiki, READY.tw5 + "&&!$tw.wiki.tiddlerExists('Text')")));
		ok("and that is a version as well", await until(async() => await count() >= 5), await count());
		phone.back();
		await gone(one);
		await page("document.querySelector('.td-wikilist-button-history').click();1");
		ok("its page opens from the wiki list", await until(() => back("!!$tw.desktop.windowList.windows.get('$:/TiddlyDesktop-X/History')&&$tw.desktop.windowList.windows.get('$:/TiddlyDesktop-X/History').container.innerText.includes('My')")));
		if(process.env.PICTURES) { await sleep(1500); phone.picture(process.env.PICTURES + "/history.png"); }
	},
	// A wiki becomes a folder of web pages, see brain/website.js. What is in them is tested on the desktop.
	async website() {
		phone.fresh();
		const one = HOME + "/Küche 1.html", url = "wikifile://" + one, site = HOME + "/Küche 1 website", dir = HOME + "/Ordner ü", at = "wikifolder://" + dir, TEMP = "$:/temp/TiddlyDesktop-X/website/" + url, tmp = "/tmp/td-website-" + process.pid,
			state = () => back("JSON.stringify(($tw.wiki.getTiddler(" + JSON.stringify(TEMP) + ")||{fields:{}}).fields)").then(JSON.parse), files = where => phone.sh("ls " + Phone.q(where)).split(/\s+/).filter(Boolean),
			click = text => page("(b=>!!b&&(b.click(),true))([...document.querySelectorAll('.td-site button,.td-wikilist-button-website')].find(b=>b.textContent.trim()==='" + text + "'&&b.offsetParent))"),
			done = () => until(async() => { const s = await state(); return s.text === "" && (s.why || /Ready/.test(s.said)) && s; }, 30000);
		fs.writeFileSync(tmp, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
		phone.push(tmp, HOME + "/Bild.png");
		phone.push(EMPTY, one);
		phone.start();
		await live();
		const wiki = await open(one, "tw5");
		await phone.js(wiki, "[{title:'Brot & Käse',text:'[[Butter]] [img[Bild.png]]\\n\\n'+'ü '.repeat(30000)}].forEach(t=>$tw.wiki.addTiddler(t));1");
		await write(wiki, "Butter", "weich");
		await until(() => phone.read(one).includes("weich"));
		phone.back();
		await gone(one);
		await page("document.querySelector('.td-wikilist-button-advanced').click();1");
		await until(() => page("!!document.querySelector('.td-wikilist-button-website')"));
		await click("website");
		ok("the wiki list says what a website is", await until(() => page("/web page for each tiddler/.test((document.querySelector('.td-site')||{}).textContent)")));
		if(process.env.PICTURES) { await sleep(900); phone.picture(process.env.PICTURES + "/website-first.png"); }
		await click("Make the website");
		const first = await done(), bread = phone.read(site + "/brot-kase.html");
		ok("one tap makes it, beside the wiki", first && first.folder === site && ["index.html", "contents.html", "style.css", "butter.html"].every(f => files(site).includes(f)), JSON.stringify(first));
		ok("pages may be long, and pictures come along", bread.length > 60000 && /href="butter\.html"/.test(bread) && /src="files\/Bild\.png"/.test(bread) && files(site + "/files").includes("Bild.png"), bread.length);
		ok("the wiki that was opened for it is closed again", await gone(one));
		ok("the list is there, and has the result", await until(() => page("/Ready/.test((document.querySelector('.td-site-said')||{}).textContent)")));
		ok("what a phone cannot do is not offered", await page("(t=>t.includes('Show the folder')&&!t.includes('Look at it'))(document.querySelector('.td-site').textContent)"));
		if(process.env.PICTURES) { await sleep(900); phone.picture(process.env.PICTURES + "/website-again.png"); }
		await click("Bring it up to date");
		const second = await done();
		ok("the next time, nothing has to be written", second && / 0$/.test(second.said) && second.folder === site, JSON.stringify(second));
		// This one comes first in the alphabet, and would get the same name
		await write(await open(one, "tw5"), "(Brot) Käse", "anders");
		await until(() => phone.read(one).includes("anders"));
		await back("$tw.desktop.ask('website'," + JSON.stringify(url) + ",'','').then(()=>1)");
		ok("pages keep their addresses", phone.read(site + "/brot-kase.html").includes("ü ü") && phone.read(site + "/brot-kase-2.html").includes("anders"), files(site).join());

		// A wiki folder that is open stays so
		fs.writeFileSync(tmp, JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}));
		phone.push(tmp, dir + "/tiddlywiki.info");
		fs.writeFileSync(tmp, "title: Eins\n\n[[Zwei]]");
		phone.push(tmp, dir + "/tiddlers/Eins.tid");
		fs.rmSync(tmp);
		await open(dir, "folder");
		const made = JSON.parse(await back("$tw.desktop.ask('website'," + JSON.stringify(at) + ",'','').then(JSON.stringify)"));
		ok("a wiki folder becomes a website, too", made.pages === 1 && made.folder === dir + " website" && phone.read(made.folder + "/eins.html").includes("Zwei"), JSON.stringify(made));
		ok("and stays open", (await phone.pages()).some(p => /^https:\/\/[0-9a-f]{16}\./.test(p.url)));
	},
	// An encrypted wiki first asks for its password. What is to be done with it waits for that.
	async locked() {
		phone.fresh();
		const file = HOME + "/Geheim ü.html", url = "wikifile://" + file, site = HOME + "/Geheim ü website", TEMP = "$:/temp/TiddlyDesktop-X/website/" + url, FORM = "document.querySelector('.tc-password-wrapper form')";
		const state = () => back("JSON.stringify(($tw.wiki.getTiddler(" + JSON.stringify(TEMP) + ")||{fields:{}}).fields)").then(JSON.parse), files = () => phone.sh("ls " + Phone.q(site) + " 2>/dev/null || true").split(/\s+/).filter(Boolean),
			click = text => page("(b=>!!b&&(b.click(),true))([...document.querySelectorAll('.td-site button,.td-wikilist-button-website')].find(b=>b.textContent.trim()==='" + text + "'&&b.offsetParent))"),
			done = () => until(async() => { const s = await state(); return s.text === "" && (s.why || /Ready/.test(s.said)) && s; }, 20000);
		// Resolves with the page once it shows the form
		const asks = () => until(async() => { const p = (await phone.pages()).find(p => p.url.startsWith("file:") && decodeURIComponent(p.url).includes("Geheim")); return p && await phone.js(p, "!!" + FORM).catch(() => false) && p; }, 12000);
		const type = (wiki, text) => phone.js(wiki, FORM + ".querySelector('input[type=password]').value=" + JSON.stringify(text) + ";" + FORM + ".querySelector('button').click();1");
		const ask = (...args) => back("window.tdAsked=null;$tw.desktop.ask(..." + JSON.stringify(args) + ").then(made=>{window.tdAsked={made}},e=>{window.tdAsked={why:e.message||String(e)}});1"), asked = () => back("JSON.stringify(window.tdAsked)").then(JSON.parse);
		phone.push(EMPTY, file);
		phone.start();
		await live();
		let wiki = await open(file, "tw5");
		await phone.js(wiki, "$tw.crypto.setPassword('Schlüssel 1');$tw.wiki.addTiddler({title:'Brot',text:'[[Butter]]'});1");
		await write(wiki, "Butter", "weich");
		await until(() => phone.read(file).includes("encryptedStoreArea"));
		await ask("website", url, "", "");
		ok("a website from an encrypted wiki that is open", await until(asked, 20000) && files().includes("butter.html"), JSON.stringify(await asked()));
		phone.back();
		await gone(file);
		phone.sh("rm -r " + Phone.q(site));

		await page("document.querySelector('.td-wikilist-button-advanced').click();1");
		await until(() => page("!!document.querySelector('.td-wikilist-button-website')"));
		await click("website");
		await until(() => page("!!document.querySelector('.td-site')"));
		await click("Make the website");
		wiki = await asks();
		ok("one that is closed asks for its password", !!wiki);
		await sleep(2500);
		ok("until then, nothing happens", (await state()).text === "working" && !files().length, JSON.stringify(await state()));
		await type(wiki, "wrong");
		await sleep(400);
		await type(wiki, "Schlüssel 1");
		const s = await done();
		ok("then the website is made", s && s.folder === site && phone.read(site + "/butter.html").includes("weich"), JSON.stringify(s));
		ok("and the list is back, with the result", await gone(file) && await until(() => page("/Ready/.test((document.querySelector('.td-site-said')||{}).textContent)")));

		await click("Bring it up to date");
		await asks();
		await sleep(600);
		phone.back();
		const none = await done();
		ok("whoever closes it instead gets to know that there is no new website", none && /was closed/.test(none.why), JSON.stringify(none));
		await gone(file);

		await ask("put", url, [{title: "Notiz", text: "von unterwegs"}], false);
		wiki = await asks();
		await sleep(1500);
		const early = await asked();
		await type(wiki, "Schlüssel 1");
		ok("a note waits for the password, too", !early && await until(asked) && await phone.js(wiki, "$tw.wiki.getTiddlerText('Notiz')") === "von unterwegs", JSON.stringify([early, await asked()]));
		await until(() => phone.js(wiki, "document.body.classList.contains('tc-dirty')"), 4000);
		await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1");
		await until(() => phone.js(wiki, "!document.body.classList.contains('tc-dirty')"), 8000);
		phone.back();
		await gone(file);
		await ask("open-at", url, "Butter");
		wiki = await asks();
		await sleep(1500);
		await type(wiki, "Schlüssel 1");
		ok("and so does a link to a tiddler", await until(() => phone.js(wiki, "!!$tw.rootWidget&&$tw.wiki.getTiddlerList('$:/StoryList').includes('Butter')"), 8000));
	},
	// Search in all wikis, and notes from everywhere
	async find() {
		phone.fresh();
		phone.start();
		await live();
		const one = HOME + "/suche ü.html";
		phone.push(EMPTY, one);
		let wiki = await open(one, "tw5");
		await write(wiki, "Rezept Käsekuchen", "Quark und Eier");
		await until(() => phone.read(one).includes("Rezept"));
		phone.back();
		await gone(one);
		phone.sh("am start -W -a search -n " + APP + "/com.tiddlywiki.tiddlydesktop.MainActivity");
		ok("the search entry of the app's icon goes to the search field", await until(() => page("!!document.activeElement&&document.activeElement.tagName==='INPUT'")), await page("document.activeElement.outerHTML.slice(0,200)"));
		phone.sh("input text quark");
		ok("a wiki that is closed is searched", await until(() => page("[...document.querySelectorAll('.td-found')].some(e=>e.innerText.includes('Rezept Käsekuchen'))")));
		if(process.env.PICTURES) { phone.picture(process.env.PICTURES + "/search.png"); }
		await page("[...document.querySelectorAll('.td-found')][0].click();1");
		wiki = await opened(one, "tw5");
		ok("a result opens the wiki at the tiddler", await until(() => phone.js(wiki, "$tw.wiki.getTiddlerList('$:/StoryList')[0]==='Rezept Käsekuchen'")));

		const inbox = () => back("JSON.stringify($tw.wiki.filterTiddlers('[tag[$:/TiddlyDesktop-X/Inbox]sort[created]]').map(t=>$tw.wiki.getTiddler(t).fields))").then(JSON.parse), spool = () => phone.own("ls files/inbox 2>/dev/null | wc -l").trim();
		phone.sh("am start -W -n " + APP + "/com.tiddlywiki.tiddlydesktop.NoteActivity");
		await until(() => phone.see(/:id\/text$/));
		phone.sh("input text Milch%skaufen");
		await sleep(500);
		if(process.env.PICTURES) { phone.picture(process.env.PICTURES + "/note.png"); }
		await phone.tap(/^Keep$/);
		ok("a note goes to the inbox", await until(async() => (await inbox()).some(t => t.text === "Milch kaufen")), JSON.stringify(await inbox()));
		ok("and to the disk, before it leaves its waiting place", await until(() => spool() === "0") && phone.own("grep -rl 'Milch kaufen' files/user-config-tiddlywiki/tiddlers | wc -l").trim() === "1");
		phone.sh("am force-stop " + APP);
		phone.pid = null;
		phone.sh("am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.SUBJECT Geteilt --es android.intent.extra.TEXT https://tiddlywiki.com/ -n " + APP + "/com.tiddlywiki.tiddlydesktop.NoteActivity");
		ok("what another app shares is in the note", !!await until(() => phone.see(/^https:\/\/tiddlywiki\.com\/$/)) && !!phone.see(/^Geteilt$/));
		await phone.tap(/^Keep$/);
		await until(() => spool() === "1", 3000);
		ok("it waits while the wiki list is not running", spool() === "1");
		phone.start();
		await live();
		ok("and arrives when it is", await until(async() => (await inbox()).some(t => t.caption === "Geteilt" && t.text === "https://tiddlywiki.com/")), JSON.stringify(await inbox()));
		const icon = path.join(__dirname, "..", "..", "app", "src", "icon.png"), there = HOME + "/bild ü.png";
		phone.push(icon, there);
		phone.sh("am start -W -a android.intent.action.SEND -t image/png --eu android.intent.extra.STREAM " + Phone.q("file://" + encodeURI(there)) + " -n " + APP + "/com.tiddlywiki.tiddlydesktop.NoteActivity");
		await phone.tap(/^Keep$/);
		ok("a picture can be shared as well", await until(async() => (await inbox()).some(t => t.type === "image/png" && t.text === fs.readFileSync(icon).toString("base64"))));
		phone.start();
		ok("and is shown in the inbox", await until(() => page("[...document.querySelectorAll('.td-note img')].some(i => i.naturalWidth > 0)")));
		await back("$tw.wiki.deleteTiddler($tw.wiki.filterTiddlers('[tag[$:/TiddlyDesktop-X/Inbox]type[image/png]]')[0]);1");
		ok("the widget is offered", phone.sh("dumpsys appwidget").includes("NoteWidget"));
		ok("the inbox shows both", await until(() => page("document.querySelectorAll('.td-note').length===2")), await page("document.querySelectorAll('.td-note').length"));
		if(process.env.PICTURES) { phone.picture(process.env.PICTURES + "/inbox.png"); }
		await page("document.querySelector('.td-note .td-button').click();1");
		await until(() => page("!!document.querySelector('.td-note .td-menu-item')"));
		await page("document.querySelector('.td-note .td-menu-item').click();1");
		wiki = await opened(one, "tw5");
		ok("a note can be put into a wiki", await until(() => phone.js(wiki, "$tw.wiki.filterTiddlers('[!is[system]]').some(t=>/tiddlywiki.com|Milch/.test($tw.wiki.getTiddlerText(t)))")));
		await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1");
		ok("and leaves the inbox once that wiki is saved", await until(async() => (await inbox()).length === 1), JSON.stringify(await inbox()));
	},
	// The picture that stands in for a wiki while it starts
	// What was not saved when Android ended a page or the whole app
	async unsaved() {
		phone.fresh();
		phone.start();
		await live();
		const one = HOME + "/verloren ü.html", old = HOME + "/verloren classic.html", kept = () => phone.own("cat files/drafts/*.json 2>/dev/null; true"), draft = "Draft of 'Angefangen'";
		phone.push(EMPTY, one);
		let wiki = await open(one, "tw5");
		const here = title => phone.js(wiki, "$tw.wiki.getTiddlerText(" + JSON.stringify(title) + ")||''"),
			lose = () => phone.js(wiki, "$tw.wiki.addTiddler({title:'Nie gesichert',text:" + LIT + "});$tw.wiki.addTiddler({title:" + JSON.stringify(draft) + ",text:'halber Sa',\"draft.of\":'Angefangen',\"draft.title\":'Angefangen'});1");
		await sleep(500);
		await lose();
		ok("what is not saved is kept outside the page", await until(() => kept().includes("halber Sa")), kept().slice(0, 200));
		phone.cdp(wiki, "Page.crash").catch(() => 0);
		ok("after a crash, the wiki says so", !!await until(() => phone.see(/was closed before everything was saved/), 20000), phone.screen().map(i => i.text).filter(Boolean).join("|"));
		ok("and what it is", !!phone.see(/Nie gesichert[\s\S]*Angefangen \(being edited\)/));
		if(process.env.PICTURES) { phone.picture(process.env.PICTURES + "/unsaved.png"); }
		await phone.tap(/^Bring them back$/i);
		wiki = await opened(one, "tw5");
		ok("it comes back", await until(async() => await here("Nie gesichert") === TEXT && await here(draft) === "halber Sa"), await here("Nie gesichert"));
		ok("with the open editor", await until(() => phone.js(wiki, "!!document.querySelector('.tc-tiddler-edit-frame')")));
		await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1");
		ok("and nothing is left once it is saved", await until(() => phone.read(one).includes("Nie gesichert") && !kept()), kept().slice(0, 200));
		// The whole app, while it is in the background
		await phone.js(wiki, "$tw.wiki.addTiddler({title:'Unterwegs',text:'noch nicht gesichert'});1");
		phone.sh("input keyevent HOME");
		ok("leaving the app keeps it at once", await until(() => kept().includes("Unterwegs"), 3000));
		const pid = phone.sh("pidof " + APP).trim();
		await until(async() => { phone.sh("am kill " + APP); await sleep(400); return phone.sh("pidof " + APP + "; true").trim() !== pid; }, 12000);
		phone.start();
		await live();
		wiki = await open(one, "tw5");
		ok("after Android has ended the app, it is offered", !!await until(() => phone.see(/was closed before everything was saved/), 10000));
		await phone.tap(/^Throw them away$/i);
		ok("and thrown away if nobody wants it", await until(() => !kept()) && !await here("Unterwegs"));
		phone.back();
		await gone(one);

		wiki = await open(one, "tw5");
		await until(() => phone.js(wiki, READY.tw5));
		await phone.js(wiki, "$tw.wiki.addTiddler({title:'Egal',text:'weg damit'});1");
		await until(() => kept().includes("weg damit"));
		phone.back();
		await phone.tap(/^Close without saving$/i);
		ok("what the user closes without saving is not kept", await gone(one) && await until(() => !kept()), kept().slice(0, 200));

		phone.push(path.join(FIX, "classic-2.10.2.html"), old);
		wiki = await open(old, "classic");
		await sleep(500);
		await phone.js(wiki, "config.options.chkAutoSave=false;store.saveTiddler('Neu','Neu','nie gesichert','ich',new Date(),'a',{});1");
		await until(() => kept().includes("nie gesichert"));
		phone.cdp(wiki, "Page.crash").catch(() => 0);
		await phone.tap(/^Bring them back$/i, 20000);
		wiki = await opened(old, "classic");
		ok("the same with Classic", await until(() => phone.js(wiki, "store.getTiddlerText('Neu')==='nie gesichert'")));
		await phone.js(wiki, "saveChanges();1");
		ok("which can save it then", await until(() => phone.read(old).includes("nie gesichert") && !kept()));
		phone.back();
		await gone(old);
	},
	// Larger with two fingers and with the panel, and finding text
	async view() {
		phone.fresh();
		phone.start();
		await live();
		const one = HOME + "/groß ü.html", two = HOME + "/fest.html", {read} = require("../../app/src/brain/tiddlers"), tmp = "/tmp/td-view-" + process.pid;
		const file = read(fs.readFileSync(EMPTY, "utf8")), text = "Nadel eins\n\nNadel zwei\n\n" + "Zeile\n\n".repeat(60) + "nadel drei";
		fs.writeFileSync(tmp, file.build(new Map(file.tiddlers).set("Text", {title: "Text", text}).set("$:/DefaultTiddlers", {title: "$:/DefaultTiddlers", text: "Text"})));
		phone.push(tmp, one);
		// As older templates have it
		fs.writeFileSync(tmp, fs.readFileSync(EMPTY, "utf8").replace(/(<meta name="viewport" content=")[^"]*/, "$1width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"));
		phone.push(tmp, two);
		fs.unlinkSync(tmp);
		const scale = w => phone.js(w, "visualViewport.scale"), pinch = async w => { await phone.cdp(w, "Input.synthesizePinchGesture", {x: 150, y: 250, scaleFactor: 2, relativeSpeed: 800, gestureSourceType: "touch"}); return until(async() => await scale(w) > 1.5, 4000); };
		let wiki = await open(two, "tw5");
		ok("two fingers enlarge a wiki, also one that forbids it", await pinch(wiki), await scale(wiki));
		phone.back();
		await gone(two);
		wiki = await open(one, "tw5");
		await until(() => phone.js(wiki, "document.body.innerText.includes('nadel drei')"));
		await sleep(2500);
		ok("and an ordinary one", await pinch(wiki), await scale(wiki));
		phone.sh("input keyevent KEYCODE_WAKEUP");
		await phone.cdp(wiki, "Input.synthesizePinchGesture", {x: 150, y: 250, scaleFactor: 0.3, relativeSpeed: 800, gestureSourceType: "touch"});
		await until(async() => Math.abs(await scale(wiki) - 1) < 0.02, 4000);
		const top = () => until(async() => await phone.js(wiki, "scrollTo(0,0);scrollY+visualViewport.offsetTop") === 0, 3000);
		await top();
		await sleep(300);
		await top();

		// From the middle downwards, like a thumb
		const [, w, h] = /(\d+)x(\d+)/.exec(phone.sh("wm size").trim().split("\n").pop()), pull = () => phone.sh("input swipe " + (w >> 1) + " " + Math.round(h * .35) + " " + (w >> 1) + " " + Math.round(h * .75) + " 500");
		pull();
		ok("pulling a wiki down brings the panel", !!await until(() => phone.see(/^Find in this wiki$/), 5000), await phone.js(wiki, "[visualViewport.scale,scrollY,visualViewport.offsetTop].join()"));
		const body = () => phone.js(wiki, "parseFloat(getComputedStyle(document.querySelector('.tc-tiddler-body')).fontSize)"), before = await body();
		await phone.tap(/^Larger text$/);
		await phone.tap(/^Larger text$/);
		ok("the text can be made larger", await until(async() => await body() / before > 1.2, 4000), await body() + " " + before);
		ok("the panel says how large", !!await until(() => phone.screen().some(i => /Size of the text|125 %/.test(i.text)), 3000));
		await phone.tap(/^Find in this wiki$/);
		phone.sh("input text nadel");
		ok("finds all places", !!await until(() => phone.screen().some(i => i.text === "1 of 3"), 6000), phone.screen().map(i => i.text).filter(Boolean).join("|"));
		if(process.env.PICTURES) { phone.picture(process.env.PICTURES + "/panel.png"); }
		await phone.tap(/^Previous$/);
		ok("goes to the last, which comes into view", !!await until(async() => phone.screen().some(i => i.text === "3 of 3") && await phone.js(wiki, "scrollY") > 300, 6000), await phone.js(wiki, "scrollY"));
		phone.back(); // the keyboard, if there is one
		await sleep(500);
		if(phone.see(/^Previous$/)) { phone.back(); }
		ok("back closes the panel, not the wiki", await until(() => !phone.screen().some(i => i.text === "Previous"), 4000) && (await phone.pages()).some(p => decodeURIComponent(p.url).includes("groß")));
		phone.back();
		await gone(one);
		wiki = await open(one, "tw5");
		ok("the size stays with the wiki", await until(async() => await body() / before > 1.2, 4000), await body());
		if(+phone.sh("getprop ro.build.version.sdk") >= 31) { phone.sh("input keycombination CTRL_LEFT F"); ok("Ctrl+F on a keyboard opens the panel", !!await until(() => phone.see(/^Previous$/), 5000)); phone.back(); await sleep(500); if(phone.see(/^Previous$/)) { phone.back(); } }
		phone.back();
		await gone(one);
	},
	// A newer TiddlyWiki for an old wiki, a file as a folder and a folder as a file
	async renew() {
		phone.fresh();
		phone.start();
		await live();
		const NOW = await back("$tw.version"), one = HOME + "/alt ü.html", url = "wikifile://" + one, ask = (...args) => back("$tw.desktop.ask(..." + JSON.stringify(args) + ")"), {read} = require("../../app/src/brain/tiddlers"), row = "document.querySelector('.td-wikilist-item')";
		phone.push(path.join(FIX, "tw5-5.1.22.html"), one);
		let wiki = await open(one, "tw5");
		await write(wiki, "Mein Text", TEXT);
		await until(() => phone.read(one).includes("Mein Text"));
		phone.back();
		await gone(one);
		ok("the list says which TiddlyWiki a wiki has", await until(() => page(row + ".querySelector('.td-wiki-version').textContent.includes('5.1.22')")));
		await page(row + ".querySelector('.td-wiki-update').click();1");
		await until(() => page(row + ".querySelector('.td-is-ask .td-primary').click()||1"));
		ok("updates it", await until(() => page(row + ".querySelector('.td-is-done').textContent.includes(" + JSON.stringify(NOW) + ")"), 60000), await page(row + ".innerText"));
		const now = read(phone.read(one)).tiddlers;
		ok("with the tiddlers as they were", now.get("$:/core").version === NOW && now.get("Mein Text").text === TEXT);
		wiki = await open(one, "tw5");
		ok("and the wiki starts with it", await phone.js(wiki, "$tw.version") === NOW);
		const versions = await ask("history-list", url);
		await ask("history-back", url, versions[versions.length - 2].n);
		ok("its history leads back to the old one", await until(() => phone.js(wiki, "$tw.version==='5.1.22'"), 15000));
		await until(() => phone.js(wiki, READY.tw5));
		await ask("update", url);
		ok("an open wiki is updated in place", await until(() => phone.js(wiki, "$tw.version===" + JSON.stringify(NOW)), 60000));
		await until(() => phone.js(wiki, READY.tw5));
		const dir = HOME + "/als Ordner", again = HOME + "/wieder Datei.html";
		await ask("convert", url, dir);
		let other = await opened(dir, "folder");
		ok("a file becomes a folder, which opens", await phone.js(other, "$tw.wiki.getTiddlerText('Mein Text')") === TEXT && phone.sh("ls " + Phone.q(dir + "/tiddlers")).includes("Mein Text.tid"));
		await phone.js(other, "$tw.wiki.addTiddler({title:'Im Ordner',text:'x'});1");
		await ask("convert", "wikifolder://" + dir, again);
		other = await opened(again, "tw5");
		ok("a folder becomes a file, which opens", await phone.js(other, "$tw.wiki.getTiddlerText('Mein Text')+$tw.wiki.getTiddlerText('Im Ordner')") === TEXT + "x");
	},
	// Plugins, themes and languages in a wiki, from TiddlyWiki and from folders that are chosen in the settings, and editions
	async plugins() {
		const sdk = phone.fresh(), {read} = require("../../app/src/brain/tiddlers"), SHELF = "/storage/emulated/0/Documents/Aa ü", tmp = "/tmp/td-plugins-" + process.pid, put = (file, text) => { fs.writeFileSync(tmp, text); phone.push(tmp, file); fs.unlinkSync(tmp); };
		phone.sh("rm -rf " + Phone.q(SHELF));
		afterwards.push(() => phone.sh("rm -rf " + Phone.q(SHELF)));
		put(SHELF + "/me/tool/plugin.info", JSON.stringify({title: "$:/plugins/me/tool", name: "Werkzeug", description: "Meins", version: "1.3", dependents: ["$:/plugins/me/base"]}));
		put(SHELF + "/me/tool/shown.tid", "title: $:/plugins/me/tool/shown\ntags: $:/tags/PageTemplate\n\n<div id='tool-is-there'>1.3</div>");
		put(SHELF + "/me/base/plugin.info", JSON.stringify({title: "$:/plugins/me/base", name: "Grundlage", version: "0.1.0"}));
		put(SHELF + "/start/tiddlywiki.info", JSON.stringify({description: "Zum Anfangen", plugins: ["me/tool", "me/base"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}));
		put(SHELF + "/start/tiddlers/Hallo.tid", "title: Hallo\n\nWelt");
		const start = read(fs.readFileSync(EMPTY, "utf8")), one = HOME + "/neu ü.html", dir = HOME + "/Ordner ü", info = dir + "/tiddlywiki.info", of = file => read(phone.read(file)).tiddlers;
		put(one, start.build(new Map(start.tiddlers).set("Mein Text", {title: "Mein Text", text: TEXT}).set("$:/plugins/me/tool", {title: "$:/plugins/me/tool", type: "application/json", "plugin-type": "plugin", version: "1.2", text: "{\"tiddlers\":{}}"})));
		put(info, '{\n  "plugins": ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"],\n  "themes": ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]\n}\n');
		phone.start();
		await live();
		const url = "wikifile://" + one, shot = name => { if(process.env.PICTURES) { phone.picture(process.env.PICTURES + "/plugins-" + name + ".png"); } }, row = u => "[...document.querySelectorAll('.td-wikilist-item')].find(r=>r.querySelector('.td-wiki-url').textContent.trim()===" + JSON.stringify(u) + ")",
			LISTED = "document.querySelector('.td-plugins')", item = name => "[...document.querySelectorAll('.td-plugin')].find(p=>p.innerText.trim().startsWith(" + JSON.stringify(name) + "))", press = what => until(() => page("(" + what + ").click();1")), count = () => page("document.querySelectorAll('.td-plugin').length"),
			idle = () => until(() => back("$tw.wiki.getTiddlerText('$:/temp/TiddlyDesktop-X/plugins')===''"), 40000), foot = () => page("(document.querySelector('.td-plugins-foot')||{innerText:''}).innerText"),
			advanced = async u => { await press("document.body"); await until(() => page("!" + LISTED), 3000); if(!await page("!!" + row(u) + ".querySelector('.td-wiki-advanced')")) { await press(row(u) + ".querySelector('.td-wikilist-button-advanced')"); } },
			choosing = async u => { await advanced(u); await press(row(u) + ".querySelector('.td-wikilist-button-plugins')"); return until(async() => await count() > 5, 30000); };
		await back("for(const [u,t] of [[" + JSON.stringify(url) + ",'wikilist wikifile'],[" + JSON.stringify("wikifolder://" + dir) + ",'wikilist wikifolder']]){$tw.wiki.addTiddler({title:u,tags:t,text:''})}1");
		await until(() => page("!!" + row(url)));
		ok("an entry lists TiddlyWiki's own plugins", await choosing(url) && await page("!!" + item("Markdown") + "&&!" + item("Werkzeug") + "&&!" + item("TiddlyWeb")), await page(LISTED + ".innerText.slice(0,200)"));

		// A folder with more of them, chosen the way a person does it
		await press("[...document.querySelectorAll('.td-toolbar button')].find(b=>b.textContent.trim()==='Settings')");
		const settings = await phone.page(/Settings/), set = code => phone.js(settings, code);
		await until(() => set("[...document.querySelectorAll('.tc-table-of-contents a')].find(a=>a.textContent.trim()==='Plugins and editions').click()||1"));
		await until(() => set("document.querySelectorAll('.td-file-input-wrapper input').length===4"));
		for(const [n, what, found] of [[0, "plugins", "Found: 2"], [3, "editions", "Found: 1"]]) {
			await set("document.querySelectorAll('.td-file-input-wrapper input')[" + n + "].click();1");
			if(!n) { await phone.tap(/^Aa ü$/); }
			if(n) { await until(() => phone.see(/^Use this folder$|^Allow access to|^Aa ü$/i)); if(!phone.see(sdk < 30 ? /^Allow access to.*Aa/i : /^Files in Aa/i)) { await phone.tap(/^Aa ü$/); } }
			await phone.tap(/^Use this folder$|^Allow access to/i);
			if(await until(() => phone.see(/^Allow$/i), 4000)) { await phone.tap(/^Allow$/i); }
			ok("a folder with " + what + " can be chosen in the settings", await until(() => set("[...document.querySelectorAll('.td-folder')].filter(e=>e.innerText.includes(" + JSON.stringify(SHELF) + ")&&e.innerText.includes(" + JSON.stringify(found) + ")).length===" + (n ? 2 : 1)), 15000) || await set("[...document.querySelectorAll('.td-folder')].map(e=>e.innerText).join('|')").then(t => t.includes(found)), await set("[...document.querySelectorAll('.td-folder')].map(e=>e.innerText).join('|')"));
		}
		shot("settings");
		await set("[...document.querySelectorAll('.tc-table-of-contents a')].find(a=>a.textContent.trim()==='Writing').click()||1");
		ok("the settings say who checks the spelling here", await until(() => set("/Android checks the spelling/.test(document.body.innerText)&&!/Check spelling/.test(document.body.innerText)"), 4000));
		phone.back();
		await until(async() => !(await phone.pages()).some(p => /Settings/.test(p.title)), 5000);
		await advanced(url);
		ok("the button says how many can be updated", await until(() => page(row(url) + ".querySelector('.td-wikilist-button-plugins .td-count').textContent==='1'"), 15000), await page(row(url) + ".querySelector('.td-wikilist-button-plugins').innerText"));
		ok("the list has what is in that folder", await choosing(url) && await until(() => page("/^Werkzeug/.test(document.querySelector('.td-plugin').innerText.trim())"), 10000), await page(LISTED + ".innerText.slice(0,200)"));
		shot("list");
		ok("the list stays inside the screen", await page("(b=>b.left>=0&&b.right<=innerWidth+1&&b.width>200)(" + LISTED + ".getBoundingClientRect())"), await page("JSON.stringify(" + LISTED + ".getBoundingClientRect())+innerWidth"));
		await press("(" + item("Werkzeug") + ").querySelector('button')");
		ok("one can be updated", await until(() => { const t = of(one); return t.get("$:/plugins/me/tool").version === "1.3" && t.get("$:/plugins/me/base") && t.get("Mein Text").text === TEXT; }, 40000), await page(LISTED + ".innerText.slice(0,300)"));
		await idle();
		await press("(" + item("Markdown") + ").querySelector('input')");
		await until(async() => /\(1\)/.test(await foot()), 4000);
		await press("document.body");
		await until(() => page("!" + LISTED), 3000);
		ok("closing the list calls off what was chosen", await choosing(url) && await idle() && !await page("(" + item("Markdown") + ").querySelector('input').checked") && await foot() === "", await foot());
		await press("(" + item("Markdown") + ").querySelector('input')");
		await until(async() => /\(1\)/.test(await foot()), 4000);
		await press("document.querySelector('.td-plugins-foot .td-primary')");
		ok("and another one put in", await until(() => !!of(one).get("$:/plugins/tiddlywiki/markdown"), 40000), await foot());
		await idle();
		let wiki = await open(one, "tw5");
		ok("the wiki works with them", await phone.js(wiki, "document.getElementById('tool-is-there').textContent+$tw.wiki.tiddlerExists('$:/plugins/tiddlywiki/markdown')") === "1.3true");
		await until(() => back("$tw.desktop.ask('change-plugins'," + JSON.stringify(url) + ",[],['$:/plugins/tiddlywiki/markdown']).then(()=>1)"), 40000);
		ok("an open wiki follows", await until(() => phone.js(wiki, "!$tw.wiki.tiddlerExists('$:/plugins/tiddlywiki/markdown')&&!!document.getElementById('tool-is-there')"), 30000));
		await write(wiki, "Danach", "y");
		ok("and can be saved", await until(() => (of(one).get("Danach") || {}).text === "y"));
		phone.back();
		await gone(one);

		wiki = await open(dir, "folder");
		await phone.js(wiki, "$tw.wiki.addTiddler({title:'Gerade eben',text:'z'});1");
		await back("$tw.desktop.ask('change-plugins'," + JSON.stringify("wikifolder://" + dir) + ",['$:/plugins/me/tool','$:/languages/de-DE'],[]).then(()=>1)");
		const now = JSON.parse(phone.read(info));
		ok("a folder wiki names them in its file", now.plugins.join() === "tiddlywiki/tiddlyweb,tiddlywiki/filesystem,me/tool,me/base" && now.languages.join() === "de-DE", JSON.stringify(now));
		ok("its server starts again with them, and has what was just written", await until(() => phone.js(wiki, "!!document.getElementById('tool-is-there')&&$tw.wiki.tiddlerExists('$:/languages/de-DE')&&$tw.wiki.getTiddlerText('Gerade eben')==='z'"), 30000));
		phone.back();
		await gone(dir);

		phone.start();
		await until(() => page("!!document.querySelector('.td-wikilist-item')"));
		await press("document.body");
		await press("[...document.querySelectorAll('.td-toolbar button')].find(b=>b.textContent.trim()==='Create new wiki')");
		ok("editions are among the templates", await until(() => page("/^start\\s+Zum Anfangen/.test(document.querySelector('.td-edition').innerText.trim())"), 6000));
		await sleep(400);
		shot("create");
		const made = HOME + "/aus Edition";
		await until(() => back("$tw.desktop.ask('edition'," + JSON.stringify(SHELF + "/start") + ",'folder'," + JSON.stringify(made) + ").then(()=>1)"), 30000);
		wiki = await opened(made, "folder");
		ok("one becomes a wiki, which can save", await phone.js(wiki, "$tw.wiki.getTiddlerText('Hallo')==='Welt'&&!!document.getElementById('tool-is-there')") && await phone.js(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler({title:'Erster',text:'x'}));1") === 1 && await until(() => phone.exists(made + "/tiddlers/Erster.tid")));
	},
	// Copying a link: from a list that can be searched
	async pick() {
		const {book, notes, all, shot, pull, typed} = await twoWikis();
		await open(book, "tw5");
		await sleep(2500);
		pull();
		await phone.tap(/^Copy link$/);
		ok("the open tiddlers come first", !!await until(() => phone.see(/^Anfang$/), 5000) && !phone.see(/^Rezept/), all());
		await phone.tap(/^Search all tiddlers of this wiki$/);
		typed("rezept 27");
		ok("all others can be searched", !!await until(() => phone.see(/^Rezept 27$/), 6000) && !phone.see(/^Anfang$/), all());
		shot("search");
		typed("999");
		ok("nothing found is said", !!await until(() => phone.see(/^No title has this in it/), 5000), all());
		phone.sh("input keyevent 67 67 67 67 67 67 67 67 67 67 67 67");
		typed("kuchen");
		await phone.tap(/^Pflaumen kuchen$/);
		await until(() => !phone.see(/^Copy link$/), 4000);
		phone.back();
		await gone(book);

		const wiki = await open(notes, "tw5"), {text, reset} = await editor(wiki);
		await reset("Hier: ");
		const field = await until(() => phone.screen().find(i => i.kind === "android.widget.EditText" && i.text.startsWith("Hier:")), 6000);
		phone.tapAt(field.x, field.y);
		await sleep(700);
		await reset("Hier: ");
		phone.sh("input keyevent 279");
		ok("the copied link leads to the one that was found", await until(async() => await text() === "Hier: [ext[Pflaumen kuchen" + LINKED, 4000), await text());
	},
	// Making a link where somebody is writing
	async writing() { await writes(false); },
	// What the address of another wiki may become, while somebody writes it: the list beside the line
	async suggesting() {
		const {notes, all, shot, typed, w} = await twoWikis(), wiki = await open(notes, "tw5"), {FIELD, text, reset} = await editor(wiki), q = t => t.replace(/[#|[\]&;()<>$*]/g, "\\$&"), is = wanted => until(async() => await text() === wanted, 6000), key = name => phone.sh("input keyevent KEYCODE_" + name), ENTRY = /^Pflaumen kuchen$/;
		const list = () => phone.screen().filter(i => /^(?:Pflaumen kuchen|Mehl und Zucker|Anfang|Koch buch\.html)$/.test(i.text)), keyboard = () => /mInputShown=true/.test(phone.sh("dumpsys input_method"));
		// A real tap, which brings the keyboard
		await tapOn(wiki, "document.querySelector('.tc-tiddler-edit-frame iframe')", w);
		await until(keyboard, 6000);
		await sleep(600);
		await reset("Es gab ");
		typed(q("tiddlydesktop:"));
		ok("the other wikis are offered", !!await until(() => phone.see(/^Koch buch\.html$/), 12000), all());
		await sleep(600);
		shot("suggest-wikis");
		const first = phone.see(/^Koch buch\.html$/), view = phone.screen().find(i => i.kind === "android.webkit.WebView"), line = await phone.js(wiki, "(f=>{const t=f.contentDocument.querySelector('textarea').getBoundingClientRect(),b=f.getBoundingClientRect(),v=visualViewport,k=v.scale*" + w + "/innerWidth;return [(b.top+t.top-v.offsetTop)*k,(b.top+t.top+24-v.offsetTop)*k]})(document.querySelector('.tc-tiddler-edit-frame iframe'))");
		ok("beside the line, not over it", !!first && (first.top > view.top + line[0] || first.bottom < view.top + line[1]), JSON.stringify([first, view, line]));
		ok("while the keyboard stays", keyboard());
		await phone.tap(/^Koch buch\.html$/);
		ok("a tap writes the name of one", await is("Es gab tiddlydesktop:Koch%20buch.html"), await text());
		typed(q("#pfl"));
		ok("# leads to its tiddlers", !!await until(() => phone.see(ENTRY), 8000) && !phone.see(/^Anfang$/), all());
		shot("suggest-tiddlers");
		await phone.tap(ENTRY);
		ok("and a tap makes the link", await is("Es gab [ext[Pflaumen kuchen" + LINKED), await text());
		ok("TiddlyWiki has noticed", await until(() => phone.js(wiki, "$tw.wiki.getTiddlerText(\"Draft of 'Zettel'\").includes('Pflaumen')"), 4000));
		await sleep(300);
		typed("!");
		ok("and the writing goes on after it", await until(async() => (await text()).endsWith("]]!"), 4000) && keyboard(), await text());

		await reset("");
		// As the keyboard writes it at the beginning of a text
		typed(q("Tiddlydesktop:zucker"));
		ok("what is written is looked for in all wikis, and the place in the text is shown", !!await until(() => phone.see(ENTRY), 12000) && !!phone.see(/Mehl und Zucker/), all());
		shot("suggest-everywhere");
		// On the screen Enter is for the text, until one is chosen. With keys, it takes the first.
		key("ESCAPE");
		ok("Escape takes the list away", await until(() => !phone.see(ENTRY), 5000) && /^tiddlydesktop:zucker$/i.test(await text()), await text());
		typed("x");
		await sleep(700);
		ok("and it stays away", !list().length, all());
		await reset("");
		typed(q("[ext[so|tiddlydesktop:koch#pfl"));
		await until(() => phone.see(ENTRY), 8000);
		if(!/keyboard=QWERTY|qwerty/i.test(phone.sh("am get-config")) || /keyshidden/.test(phone.sh("am get-config"))) { key("DPAD_DOWN"); }
		key("ENTER");
		ok("with keys it works as well, and within a link only the address is missing", await is("[ext[so" + LINKED), await text());
		await reset("");
		typed(q("tiddlydesktop:koch"));
		await until(() => phone.see(/^Koch buch\.html$/), 8000);
		if(keyboard()) { phone.back(); await until(() => !keyboard(), 4000); }
		await until(() => phone.see(/^Koch buch\.html$/), 4000);
		phone.back();
		ok("Back takes the list away, and nothing else", await until(() => !phone.see(/^Koch buch\.html$/), 5000) && !!phone.see(/^Draft of 'Zettel'$/) && /koch$/.test(await text()), all());
		await reset("");
		typed(q("tiddlydesktop:koch"));
		await until(() => phone.see(/^Koch buch\.html$/), 8000);
		await phone.js(wiki, FIELD + ".blur();document.activeElement.blur();1");
		ok("the list goes with the cursor", await until(() => !phone.see(/^Koch buch\.html$/), 6000), all());
	},
	// TiddlyWiki's button for the whole screen. Everything has to work there as it does with the bars.
	async whole() {
		// With a camera in the screen, as most phones have it, and Android can pretend to
		const camera = phone.sh("cmd overlay list | grep -o 'com.android.internal.display.cutout.emulation.tall'").trim();
		if(camera) {
			phone.sh("cmd overlay enable --user 0 " + camera);
			afterwards.push(() => phone.sh("cmd overlay disable --user 0 " + camera));
			await sleep(2500);
		} else { console.log("  NOTE this phone can not pretend to have a camera in its screen"); }
		const {notes, all, pull, w, h} = await twoWikis(), wiki = await open(notes, "tw5"), size = () => phone.js(wiki, "Math.round(innerHeight*visualViewport.scale*" + w + "/innerWidth)");
		// Within a few pixels: the page counts in larger ones
		const usual = await size(), near = async what => Math.abs(await size() - what) < 5, is = yes => until(() => phone.js(wiki, "!!document.fullscreenElement===" + yes + "&&!!document.webkitFullscreenElement===" + yes), 4000), filled = () => until(() => near(h), 5000), normal = () => until(() => near(usual), 5000);
		await phone.js(wiki, "window.seen=[];for(const n of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(n,()=>seen.push(n+!!document.fullscreenElement));$tw.wiki.addTiddler({title:'$:/config/PageControlButtons/Visibility/$:/core/ui/Buttons/full-screen',text:'show'});1");
		const BUTTON = "[...document.querySelectorAll('.tc-page-controls button')].find(b=>b.querySelector('.tc-image-full-screen-button'))", press = () => tapOn(wiki, BUTTON, w);
		await until(() => phone.js(wiki, "!!" + BUTTON));
		await sleep(1500);
		await press();
		ok("TiddlyWiki's button gives the wiki the whole screen", !!await filled(), await size() + " of " + h + ", before " + usual);
		if(process.env.PICTURES) { phone.picture(process.env.PICTURES + "/whole.png"); }
		ok("the page knows it", await is(true) && await phone.js(wiki, "document.fullscreenElement===document.documentElement&&document.fullscreen&&seen.join()") === "fullscreenchangetrue,webkitfullscreenchangetrue", await phone.js(wiki, "seen.join()"));
		await phone.js(wiki, "scrollTo(0,0);1");
		await sleep(600);
		pull();
		ok("a pull still brings the panel", !!await until(() => phone.see(/^Copy link$/), 5000), all());
		phone.back();
		await until(() => !phone.see(/^Copy link$/), 4000);
		ok("Back closes the panel first", !phone.see(/^Copy link$/) && await is(true), all());
		await write(wiki, "Neu", "im Vollbild");
		ok("saving works, and changes nothing about it", await until(() => phone.read(notes).includes("im Vollbild")) && await until(() => phone.js(wiki, "!document.body.classList.contains('tc-dirty')"), 4000) && !!await filled(), await size());
		// Beside the camera as well, if the phone has one in its screen. The page may think it is there while something covers it.
		await phone.js(wiki, "document.body.insertAdjacentHTML('beforeend','<div id=rand style=\"position:fixed;z-index:9999;top:0;left:0;right:0;height:12px;background:#ff0000\"></div>');scrollTo(0,0);1");
		ok("nothing covers the page at its upper edge", await until(() => phone.pixel(Math.round(w / 4), 4) === "ff0000", 4000), phone.pixel(Math.round(w / 4), 4));
		await phone.js(wiki, "document.getElementById('rand').remove();1");
		// A single element, such as a video, gets the screen for itself, and then the wiki has it again
		await phone.js(wiki, "document.body.insertAdjacentHTML('beforeend','<div id=allein style=\"background:#080\">Allein</div>');document.getElementById('allein').requestFullscreen().then(()=>1)");
		ok("a single element can have it as well", await until(() => phone.js(wiki, "document.fullscreenElement&&document.fullscreenElement.id==='allein'&&innerHeight*visualViewport.scale*" + w + "/innerWidth>" + (h - 4)), 5000), await phone.js(wiki, "document.fullscreenElement&&document.fullscreenElement.outerHTML.slice(0,80)"));
		phone.back();
		ok("Back ends that, and the wiki has the whole screen again", await until(() => phone.js(wiki, "document.fullscreenElement===document.documentElement"), 4000) && !!await filled(), await size());
		await phone.js(wiki, "document.getElementById('allein').remove();1");
		await phone.js(wiki, "scrollTo(0,0);1");
		await press();
		ok("the button ends it, too", await is(false) && !!await normal(), await size() + " instead of " + usual);
		await press();
		ok("and starts it again", await is(true) && !!await filled(), await size());
		phone.back();
		ok("Back ends it, and the wiki stays open", await is(false) && !!await normal() && (await phone.pages()).some(p => p.id === wiki.id), await size() + " instead of " + usual);
		await press();
		await filled();
		await phone.js(wiki, "location.reload();1").catch(() => {});
		await sleep(800);
		await opened(notes, "tw5");
		ok("a wiki that is loaded again begins with the bars", !!await normal() && await is(false), await size() + " instead of " + usual);
		phone.back();
		await gone(notes);
	},
	async wholewriting() { await writes(true); },
	// TiddlyWiki's button for printing. Android's own screen for it can make a PDF file, which shows what would be on the paper.
	// Groups in the wiki list, with fingers. What they do is tested on the desktop.
	async groups() {
		phone.fresh();
		phone.start();
		await live();
		const shot = name => { if(process.env.PICTURES) { phone.picture(process.env.PICTURES + "/groups-" + name + ".png"); } }, CONFIG = "$:/TiddlyDesktop/Config/title/";
		// In German, where the words are longer
		const inside = () => page("(r=>[...document.querySelectorAll('.td-wikilist *')].filter(e=>{const b=e.getBoundingClientRect();return b.width&&!e.closest('bdi')&&(b.right>r.right+1||b.left<r.left-1)}).map(e=>e.className||e.tagName).join())(document.querySelector('.td-wikilist').getBoundingClientRect())");
		await back("$tw.wiki.addTiddler({title:'$:/TiddlyDesktop-X/Group/probe',tags:['$:/tags/TiddlyDesktop-X/Group'],caption:'Küche'});$tw.wiki.addTiddler({title:'$:/language',text:'$:/languages/de-DE'});1");
		ok("without wikis, a notice below the group says which buttons to tap", await until(() => page("/Noch keine Wikis.*„Wiki hinzufügen“.*„Neues Wiki erstellen“/s.test((document.querySelector('.td-group ~ * .td-no-wikis,.td-no-wikis')||{}).textContent)&&!!document.querySelector('.td-group')"), 8000), await page("document.querySelector('.td-wikilist').textContent"));
		await sleep(500);
		shot("none");
		await back("$tw.wiki.addTiddler({title:'wikifile:///probe.html',tags:['wikilist','wikifile'],text:''});1");
		await until(() => page("!!document.querySelector('.td-group-choose')"), 5000);
		ok("nothing of a group is wider than the list", await inside() === "" && await page("document.querySelector('.td-group-choose').textContent") === "Wikis auswählen", await inside());
		await sleep(500);
		shot("german");
		await back("$tw.wiki.addTiddler({title:'$:/language',text:'$:/languages/en-GB'});for(const t of ['wikifile:///probe.html','$:/TiddlyDesktop-X/Group/probe'])$tw.wiki.deleteTiddler(t);1");
		await until(() => phone.see(/^Add wiki$/), 8000);
		await back(JSON.stringify(["Brot", "Reisen", "Suppe"].map(name => [name, "wikifile://" + HOME + "/" + name + ".html"])) + ".forEach(([name,url])=>{$tw.wiki.addTiddler({title:url,tags:['wikilist','wikifile'],text:''});$tw.wiki.addTiddler({title:'" + CONFIG + "'+url,text:name})});1");
		const list = () => page("[...document.querySelectorAll('.td-group,.td-wikilist-item')].map(e=>e.matches('.td-group')?'['+(e.querySelector('.td-group-name')||{textContent:'…'}).textContent+(e.querySelector('.td-group-count')||{textContent:''}).textContent.padStart(2)+']':(e.closest('.td-group')?' ':'')+e.querySelector('.td-wiki-title').textContent.trim()).join()"),
			is = async(name, wanted) => ok(name, await until(async() => await list() === wanted, 6000), await list());
		await is("the wikis are there", "Brot,Reisen,Suppe");
		await phone.tap(/^Add wiki$/);
		shot("menu");
		await phone.tap(/^New group/);
		ok("a new group asks for its name", await until(() => page("document.activeElement===document.querySelector('.td-group-naming input')"), 5000));
		phone.sh("input text Essen");
		await until(() => page("document.querySelector('.td-group-naming input').value==='Essen'"), 5000);
		shot("naming");
		phone.sh("input keyevent ENTER");
		await is("the key of the keyboard is enough", "[Essen 0],Brot,Reisen,Suppe");
		await phone.tap(/^choose wikis$/);
		for(const name of ["Brot", "Suppe"]) {
			const box = await until(() => phone.screen().find(i => /CheckBox/.test(i.kind) && (i.text + i.name).includes(name)), 6000);
			if(box) { phone.tapAt(box.x, box.y); }
			await until(() => page("[...document.querySelectorAll('.td-group .td-wiki-title')].some(e=>e.textContent.trim()==='" + name + "')"), 4000);
		}
		await is("wikis can be ticked", "[Essen 2], Brot, Suppe,Reisen");
		shot("choosing");
		// Beside the settings, where nothing is
		const beside = phone.see(/^Settings$/);
		phone.tapAt(beside.x / 2, beside.y);
		ok("a tap elsewhere closes the list", await until(() => page("!document.querySelector('.td-group-wikis')"), 4000));
		await sleep(700);
		const put = name => "$tw.rootWidget.dispatchEvent({type:'tiddlydesktop-x-group-" + name + "',param:$tw.wiki.filterTiddlers('[tag[wikilist]suffix[Reisen.html]]')[0],paramObject:{into:$tw.wiki.getTiddlersWithTag('$:/tags/TiddlyDesktop-X/Group')[0]}});1";
		if(fingers()) { drag(phone.see(/^Reisen$/), phone.see(/^Essen/)); } else { await page(put("put")); }
		await is("a wiki can be dragged into it", "[Essen 3], Brot, Suppe, Reisen");
		shot("dragged");
		const name = phone.see(/^Essen/);
		phone.tapAt(name.x, name.y);
		await is("a tap folds the group", "[Essen 3]");
		shot("folded");
		ok("all of it is on the disk", await until(() => /folded: yes/.test(phone.own("cat files/user-config-tiddlywiki/tiddlers/*")), 6000),
			await back("(s=>JSON.stringify({dirty:s.isDirty(),busy:s.numTasksInProgress,waits:!!s.taskTimerId,log:($tw.utils.getLoggerBuffer?'':'')+Object.keys(s.titlesInProgress||{})}))($tw.syncer)").catch(e => e.message));
		phone.sh("am force-stop " + APP);
		phone.start();
		await live();
		await is("the next start has it as it was", "[Essen 3]");
		if(!fingers()) { return; }
		// The same inside a wiki. Names with a space are what goes wrong when only the text of a drag arrives.
		const file = HOME + "/Ziehen.html", w = require("../../app/src/brain/tiddlers").read(fs.readFileSync(EMPTY, "utf8")), all = new Map(w.tiddlers), tmp = "/tmp/td-drag-" + process.pid;
		for(const t of [{title: "Liste", list: "[[Erste Sache]] [[Zweite Sache]]", text: "<<list-links-draggable tiddler:Liste>>"}, {title: "$:/DefaultTiddlers", text: "Liste"}]) { all.set(t.title, t); }
		fs.writeFileSync(tmp, w.build(all));
		phone.push(tmp, file);
		fs.unlinkSync(tmp);
		const wiki = await open(file, "tw5"), sorted = () => phone.js(wiki, "$tw.wiki.getTiddler('Liste').fields.list.join()");
		await until(() => phone.see(/^Zweite Sache$/));
		drag(phone.see(/^Zweite Sache$/), phone.see(/^Erste Sache$/));
		ok("and tiddlers inside a wiki", await until(async() => await sorted() === "Zweite Sache,Erste Sache", 5000), await sorted());
	},
	async printing() {
		const {notes, all, w} = await twoWikis(), wiki = await open(notes, "tw5"), SPOOLER = "com.android.printspooler", asks = () => until(() => phone.focus().includes(SPOOLER), 10000), over = () => until(() => phone.focus().startsWith(APP), 8000);
		const pdfs = () => phone.sh("find /storage/emulated/0 -name '*.pdf' 2>/dev/null").trim().split("\n").filter(Boolean);
		for(const file of pdfs().filter(f => /My TiddlyWiki/.test(f))) { phone.sh("rm " + Phone.q(file)); }
		const before = pdfs(), BUTTON = "[...document.querySelectorAll('.tc-page-controls button')].find(b=>b.querySelector('.tc-image-print-button'))";
		await phone.js(wiki, "window.seen=[];for(const n of ['beforeprint','afterprint'])addEventListener(n,()=>seen.push(n));$tw.wiki.addTiddler({title:'$:/config/PageControlButtons/Visibility/$:/core/ui/Buttons/print',text:'show'});1");
		await until(() => phone.js(wiki, "!!" + BUTTON));
		await sleep(1500);
		await tapOn(wiki, BUTTON, w);
		ok("TiddlyWiki's button opens Android's screen for printing", !!await asks(), phone.focus());
		await sleep(1500);
		if(process.env.PICTURES) { phone.picture(process.env.PICTURES + "/print.png"); }
		if(await until(() => phone.see(/^Select a printer$/), 3000)) {
			await phone.tap(/^Select a printer$/);
			await phone.tap(/^Save as PDF$/);
		}
		const button = await until(() => phone.screen().find(i => /:id\/print_button$/.test(i.id)), 15000);
		if(button) { phone.tapAt(button.x, button.y); }
		await phone.tap(/^save$/i, 15000);
		const made = await until(() => pdfs().find(f => !before.includes(f)), 15000), tmp = "/tmp/td-print-" + process.pid + ".pdf";
		ok("it makes a PDF file with the name of the wiki", !!made && path.posix.basename(made).startsWith("My TiddlyWiki"), made || all());
		if(made) {
			await until(() => +phone.sh("stat -c %s " + Phone.q(made)) > 1000, 8000);
			phone.adb("pull", made, tmp);
			const start = fs.readFileSync(tmp).subarray(0, 5).toString();
			let text = null;
			try { text = require("child_process").execFileSync("pdftotext", ["-layout", tmp, "-"], {encoding: "utf8"}); } catch(e) { console.log("  NOTE without pdftotext nobody looks into it"); }
			ok("with what is in the wiki", start === "%PDF-" && (text === null || /Kuchen essen/.test(text)), start + " " + text);
			// Where the first letter is, in points
			if(text !== null) {
				const [, x, y] = /xMin="([\d.]+)" yMin="([\d.]+)"/.exec(require("child_process").execFileSync("pdftotext", ["-bbox", tmp, "-"], {encoding: "utf8"})) || [];
				ok("and a margin of a centimetre", +x > 25 && +x < 60 && +y > 25 && +y < 75, x + " " + y);
			}
			phone.sh("rm " + Phone.q(made));
			fs.unlinkSync(tmp);
		}
		ok("afterwards the wiki is there as before", !!await over() && /^(?:beforeprint,afterprint,?)+$/.test(await phone.js(wiki, "seen.join()")), phone.focus() + " " + await phone.js(wiki, "seen.join()"));
		// A window that the wiki opens has no scripts of its own, and some are closed as soon as they are printed
		const parts = async() => (await phone.pages()).filter(p => !p.url || p.url === "about:blank").length; // Android 10 says nothing
		await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-open-window',param:'Zettel',paramObject:{}});1");
		await until(async() => await parts() === 1, 6000);
		await sleep(1500);
		await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-print',event:{view:Object.values($tw.windows)[0]}});1");
		ok("a window of the wiki can be printed", !!await asks(), phone.focus());
		await until(() => phone.see(/^1\/1$/), 15000);
		phone.back();
		ok("or not, and it is still there", !!await over() && await parts() === 1, phone.focus() + " " + await parts());
		await phone.js(wiki, "Object.values($tw.windows)[0].close();1");
		await until(async() => await parts() === 0, 6000);
		await phone.js(wiki, "(v=>{v.document.write('<p>Hallo</p>');v.document.close();v.close()})(window.open('','_blank'));1");
		await sleep(1500);
		ok("a window that is closed at once does not stay", await parts() === 0 && phone.focus().endsWith("WikiActivity"), phone.focus() + " " + await parts());
		await phone.js(wiki, "(v=>{v.document.write('<title>Zettel für alle</title><p>Hallo</p>');v.document.close();v.print();v.close()})(window.open('','_blank'));1");
		ok("so can one that is closed at once", !!await asks(), phone.focus());
		await until(() => phone.see(/^1\/1$/), 15000);
		phone.back();
		ok("which goes when that is done", !!await over() && await until(async() => await parts() === 0, 6000), phone.focus() + " " + await parts());
		phone.back();
		await gone(notes);
	},
	// Links from one wiki to a tiddler in another
	async links() {
		phone.fresh();
		phone.start();
		await live();
		const {read} = require("../../app/src/brain/tiddlers"), tmp = "/tmp/td-links-" + process.pid, book = HOME + "/Koch buch.html", notes = HOME + "/Zettel.html", TITLE = "Pfann [kuchen] | süß";
		const make = (file, tiddlers) => { const w = read(fs.readFileSync(EMPTY, "utf8")), all = new Map(w.tiddlers); for(const [t, x] of Object.entries(tiddlers)) { all.set(t, {title: t, text: x}); } fs.writeFileSync(tmp, w.build(all)); phone.push(tmp, file); fs.unlinkSync(tmp); };
		make(book, {[TITLE]: "Mehl", "$:/DefaultTiddlers": "[prefix[Pfann]]"});
		make(notes, {Zettel: "[ext[Kuchen|tiddlydesktop:Koch%20buch.html#Pfann%20%5Bkuchen%5D%20%7C%20süß]] [ext[Nirgends|tiddlydesktop:Nirgends.html#X]]", "$:/DefaultTiddlers": "Zettel"});
		let wiki = await open(book, "tw5");
		const [, w, h] = /(\d+)x(\d+)/.exec(phone.sh("wm size").trim().split("\n").pop());
		await sleep(2500);
		phone.sh("input swipe " + (w >> 1) + " " + Math.round(h * .35) + " " + (w >> 1) + " " + Math.round(h * .75) + " 500");
		await phone.tap(/^Copy link$/);
		ok("the panel offers the open tiddlers", !!await until(() => phone.see(/^Pfann \[kuchen\] \| süß$/), 5000), phone.screen().map(i => i.text).filter(Boolean).join("|"));
		await phone.tap(/^Pfann /);
		await sleep(500);
		phone.back();
		await gone(book);
		wiki = await open(notes, "tw5");
		await until(() => phone.js(wiki, "document.querySelectorAll('.tc-tiddler-body a').length===2"));
		await phone.js(wiki, "document.querySelectorAll('.tc-tiddler-body a')[0].click();1");
		const other = await opened(book, "tw5");
		ok("a link opens the other wiki at the tiddler", await until(() => phone.js(other, "[...document.querySelectorAll('.tc-title')].some(e=>e.textContent.trim()===" + JSON.stringify(TITLE) + ")")));
		const river = await phone.js(other, "$tw.wiki.getTiddlerList('$:/StoryList').join('~')");
		ok("and opens nothing else", river === TITLE, river);
		await sleep(1500);
		phone.sh("input swipe " + (w >> 1) + " " + Math.round(h * .35) + " " + (w >> 1) + " " + Math.round(h * .75) + " 500");
		await phone.tap(/^Links$/);
		ok("the panel shows who links to a wiki", await until(() => back("(w=>!!w&&w.container.innerText.includes('Zettel'))($tw.desktop.windowList.windows.get('$:/TiddlyDesktop-X/Links'))"), 10000));
		ok("and how to make a link on a phone", await until(() => back("$tw.desktop.windowList.windows.get('$:/TiddlyDesktop-X/Links').container.innerText.includes('pull a wiki down')"), 4000));
		ok("in front of the wiki", !!await until(() => phone.see(/Linked from other wikis/), 6000));
		if(process.env.PICTURES) { phone.picture(process.env.PICTURES + "/links.png"); }
		phone.back();
		await until(() => !phone.see(/Linked from other wikis/), 4000);
		phone.back();
		ok("which closes with one step back", await gone(book), phone.screen().map(i => i.text).filter(Boolean).join("|"));
		await phone.js(wiki, "document.querySelectorAll('.tc-tiddler-body a')[1].click();1");
		ok("one to a wiki that is not there says so", !!await until(() => phone.see(/“Nirgends\.html” is not in the list/), 8000));
		await phone.tap(/^OK$/);
	},
	async picture() {
		phone.fresh();
		const one = HOME + "/bild ü.html", pictures = () => phone.own("ls files/pictures 2>/dev/null | wc -l").trim();
		phone.start();
		await live();
		phone.push(EMPTY, one);
		let wiki = await open(one, "tw5");
		ok("a picture is taken once the wiki is there", await until(() => pictures() === "1"));
		await write(wiki, "Etwas Neues", "x");
		await until(() => phone.read(one).includes("Etwas Neues"));
		phone.back();
		await gone(one);
		phone.sh("logcat -c");
		wiki = await open(one, "tw5");
		ok("the next start shows it first", await until(() => /picture shown/.test(phone.sh("logcat -d -s TDTRACE:I")), 4000), phone.sh("logcat -d -s TDTRACE:I").slice(-250));
		ok("and it goes when the wiki is there", await until(() => !phone.screen().some(i => i.kind === "android.widget.ImageView" && i.pkg === APP)));
		await phone.js(wiki, "$tw.crypto.setPassword('geheim');1");
		await write(wiki, "$:/isEncrypted", "yes");
		await until(() => phone.read(one).includes("tiddlywiki-encrypted\"") || phone.read(one).includes("encryptedStoreArea"));
		ok("an encrypted wiki keeps none", await until(() => pictures() === "0"), pictures());
		phone.back();
		await gone(one);
	},
	async crash() {
		phone.fresh(); phone.start(); await live();
		const file = HOME + "/crash.html";
		phone.push(EMPTY, file);
		const wiki = await open(file, "tw5"), pid = phone.sh("pidof " + APP).trim();
		await phone.js(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler({title:'Saved',text:'x'}));$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1");
		await until(() => phone.read(file).includes('"Saved"'));
		// With a window of a wiki in front, while the list is out of sight
		await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-open-window',param:'GettingStarted',event:{}});1");
		const parts = () => +phone.sh("dumpsys activity activities | grep 'Hist.*PartActivity' | grep -vc ' f}'; true").trim();
		await until(() => parts() === 1);
		phone.cdp(wiki, "Page.crash").catch(() => 0);
		await sleep(1500);
		ok("no empty window stays", await until(() => parts() === 0, 4000), parts());
		ok("the app survives when the browser engine crashes", phone.sh("pidof " + APP).trim() === pid);
		phone.start();
		ok("the list comes back", await until(async() => { const l = (await phone.pages()).find(p => /wiki-list/.test(p.url)); return l && await phone.js(l, "!document.getElementById('td-ghost')&&!!document.querySelector('.td-wikilist-item')"); }, 20000));
		await sleep(300);
		const again = await open(file, "tw5");
		ok("and the wiki opens again with what was saved", await phone.js(again, "$tw.wiki.getTiddlerText('Saved')") === "x");
		// The whole app, as when memory runs out
		phone.sh("input keyevent HOME");
		// It does so only once the app has been out of sight for a few seconds
		ok("Android can end the app in the background", await until(async() => { phone.sh("am kill " + APP); await sleep(400); return phone.sh("pidof " + APP + "; true").trim() !== pid; }, 12000));
		phone.start();
		ok("after Android has ended everything, the list is complete", await live() && await until(() => page("[...document.querySelectorAll('.td-wiki-url')].some(e=>e.textContent.includes('crash.html'))")));
		ok("no Node process is left behind", +phone.own("pidof libnode.so | wc -w").trim() === 2, phone.own("pidof libnode.so"));
	},
	// Everything in the language of the backstage wiki, also what the app says itself, and before that wiki has started
	async languages() {
		const sdk = phone.fresh(false), file = HOME + "/sprache.html", bar = () => page("document.querySelector('.td-toolbar').textContent.replace(/\\s+/g,' ').trim()"), html = () => page("document.documentElement.lang+' '+document.documentElement.dir"),
			choose = name => back("$tw.wiki.addTiddler({title:'$:/language',text:'$:/languages/" + name + "'});1"), GERMAN = /^Wiki hinzufügen ?Neues Wiki erstellen/, ENGLISH = /^Add wiki ?Create new wiki/;
		// From Android 13 on, an app can have a language of its own. Before, only the whole phone has one.
		const own = sdk >= 33, access = on => phone.sh(sdk >= 30 ? "appops set --uid " + APP + " MANAGE_EXTERNAL_STORAGE " + (on ? "allow" : "default") : "pm " + (on ? "grant " : "revoke ") + APP + " android.permission.WRITE_EXTERNAL_STORAGE; true");
		phone.push(EMPTY, file);
		if(own) { phone.sh("cmd locale set-app-locales " + APP + " --locales de-AT"); }
		try {
			phone.start();
			await live();
			if(own) {
				ok("the first start is in the language of the phone", await until(async() => GERMAN.test(await bar())), await bar());
				ok("which the backstage wiki has chosen", await back("$tw.wiki.getTiddlerText('$:/language')") === "$:/languages/de-AT");
			} else {
				ok("the first start is in English on a phone that is", await until(async() => ENGLISH.test(await bar())), await bar());
				await choose("de-AT");
				ok("another language can be chosen", await until(async() => GERMAN.test(await bar())), await bar());
			}
			ok("a screen reader knows which", await html() === "de-AT ltr", await html());
			ok("only what is needed is filled in", await back("$tw.wiki.filterTiddlers('[plugin-type[language]]').length") > 30 && await back("$tw.wiki.filterTiddlers('[plugin-type[language]]').filter(t=>$tw.wiki.getTiddlerText(t).length>100).sort().join()") === "$:/languages/de-AT,$:/languages/de-DE" + (own ? "" : ",$:/languages/en-US"), await back("$tw.wiki.filterTiddlers('[plugin-type[language]]').filter(t=>$tw.wiki.getTiddlerText(t).length>100).sort().join()"));
			if(sdk >= 30) {
				await back("$tw.desktop.windowList.openByPathname(" + JSON.stringify(file) + ");1");
				ok("the app asks for access in German", !!await until(() => phone.see(/^Zugriff auf deine Dateien$/)) && !!phone.see(/^Zu den Einstellungen$/i));
				await phone.tap(/^Jetzt nicht$/i);
				ok("and says why a wiki can not be opened", !!await until(() => phone.see(/keinen Zugriff auf deine Dateien/)));
				await phone.tap(/^OK$/i);
			}
			access(true);
			phone.start();
			await until(() => phone.own("cat files/speech.json").includes("de-AT"));
			const wiki = await open(file, "tw5");
			await phone.js(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler({title:'offen',text:'x'}));1");
			phone.back();
			ok("so is the question about unsaved changes", !!await until(() => phone.see(/hat ungespeicherte Änderungen/)));
			await phone.tap(/^Ohne Speichern schlie(?:ß|ss)en$/i);
			await gone(file);
			phone.start();
			await back("$tw.desktop.windowList.openByPathname(" + JSON.stringify(HOME + "/gibt es nicht.html") + ");1");
			ok("and what Node says", !!await until(() => phone.see(/verschoben, umbenannt oder gelöscht/)));
			await phone.tap(/^OK$/i);
			phone.start();
			await choose("en-GB");
			ok("English can be chosen", await until(async() => ENGLISH.test(await bar()) && await html() === "en-GB ltr"), await bar());
			ok("the app hears of it", await until(() => phone.own("cat files/speech.json").includes("en-GB")));
			await choose("fa-IR");
			ok("Persian goes from right to left", await until(async() => await html() === "fa-IR rtl" && await page("document.querySelector('.td-logo').getBoundingClientRect().left>innerWidth/2")), await html());
			const still = await open(file, "tw5"); // and stays open while the language changes
			await choose("de-DE");
			ok("the app hears of the next one, too", await until(() => phone.own("cat files/speech.json").includes("de-DE")));
			await phone.js(still, "document.activeElement.blur();scrollTo(0,0);1");
			await sleep(300);
			const [, w, h] = /(\d+)x(\d+)/.exec(phone.sh("wm size").trim().split("\n").pop());
			phone.sh("input swipe " + (w >> 1) + " " + Math.round(h * .35) + " " + (w >> 1) + " " + Math.round(h * .75) + " 500");
			ok("the panel of an open wiki is in the new language", !!await until(() => phone.see(/^In diesem Wiki suchen$/), 5000), phone.screen().map(i => i.text).filter(Boolean).join("|"));
			phone.back();
			await until(() => !phone.see(/^In diesem Wiki suchen$/), 4000);
			phone.back();
			await gone(file);
			phone.start();
			await until(async() => GERMAN.test(await bar()));
			ok("the choice is on the disk", await until(() => /\$:\/languages\/de-DE/.test(phone.own("cat files/user-config-tiddlywiki/tiddlers/*language*"))));
			await sleep(1500);
			const names = phone.own("ls files/user-config-tiddlywiki/tiddlers").trim().split("\n");
			ok("and nothing else of it", !names.some(n => /languages_|texts|language_TiddlyDesktop/.test(n)), names.join());
			// The app speaks before the backstage wiki is there, also when only a wiki is opened
			phone.sh("am force-stop " + APP);
			phone.start();
			ok("the next start begins with it", await until(() => page("/Neues Wiki erstellen/.test(document.body.textContent)")) && await live() && GERMAN.test(await bar()), await bar());
			ok("in the server as well", (await back("fetch('/recipes/default/tiddlers/%24%3A%2Flanguage',{headers:{'x-requested-with':'TiddlyWiki'}}).then(r=>r.text())")).includes("de-DE"));
		} finally { if(own) { phone.sh("cmd locale set-app-locales " + APP + " --locales ''; true"); } }
	},
	// Where the phone is, asked for with the message of TiddlyWiki's plugin for maps. Only an emulator can be told where it is.
	async location() {
		const local = /^localhost:(\d+)$/.exec(serial), told = local ? "emulator-" + (local[1] - 1) : serial;
		if(!told.startsWith("emulator-")) { return console.log("  NOTE this is no emulator, so it can not be told where it is"); }
		phone.fresh();
		const PLUGIN = "$:/plugins/tiddlywiki/geospatial", {TiddlyWiki} = require("../../app/node_modules/tiddlywiki"), $tw = TiddlyWiki(), {read} = require("../../app/src/brain/tiddlers"), tmp = "/tmp/td-location-" + process.pid,
			dir = HOME + "/Orte ü", first = dir + "/Reise.html", second = dir + "/Garten.html", folder = dir + "/Karte", mode = phone.sh("settings get secure location_mode").trim(),
			turn = value => phone.sh("settings put secure location_mode " + value), stand = (latitude, longitude) => new Phone(told).adb("emu", "geo", "fix", String(longitude), String(latitude));
		$tw.boot.argv = ["+plugins/tiddlywiki/geospatial"];
		$tw.boot.boot();
		const w = read(fs.readFileSync(EMPTY, "utf8")), called = name => new Map(w.tiddlers).set(PLUGIN, $tw.wiki.getTiddler(PLUGIN).getFieldStrings()).set("$:/SiteTitle", {title: "$:/SiteTitle", text: name});
		for(const [text, to] of [[w.build(called("Reise")), first], [w.build(called("Garten")), second], ["title: $:/SiteTitle\n\nKarte", folder + "/tiddlers/title.tid"], ['{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem","tiddlywiki/geospatial"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}', folder + "/tiddlywiki.info"]]) {
			fs.writeFileSync(tmp, text); phone.push(tmp, to); fs.unlinkSync(tmp);
		}
		const ask = wiki => phone.js(wiki, "$tw.wiki.deleteTiddler('$:/temp/here');$tw.rootWidget.dispatchEvent({type:'tm-request-geolocation',widget:$tw.rootWidget,paramObject:{actionsSuccess:'<$action-setfield $tiddler=\"$:/temp/here\" text={{{ [<latitude>] [<longitude>] +[join[ ]] }}}/>',actionsError:'<$action-setfield $tiddler=\"$:/temp/here\" text={{{ [[no: ]addsuffix<error>] }}}/>'}});1"),
			answer = wiki => phone.js(wiki, "$tw.wiki.getTiddlerText('$:/temp/here','')"), said = (wiki, ms) => until(() => answer(wiki), ms),
			// Just after it has moved, a phone may still know the place before
			learns = (wiki, latitude, longitude) => until(async() => {
				const [a, b] = String(await said(wiki, 15000)).split(" ").map(Number);
				if(Math.abs(a - latitude) < .001 && Math.abs(b - longitude) < .001) { return true; }
				await sleep(500);
				await ask(wiki);
			}, 40000),
			question = name => until(() => phone.see(new RegExp("^Let “" + name + "[^”]*” see where you are\\?$")), 8000), named = async(file, kind, name) => {
				// The question has the name of the wiki, and TiddlyWiki only gives itself that one a moment after it has started
				const wiki = await open(file, kind);
				await until(() => phone.js(wiki, "document.title.startsWith(" + JSON.stringify(name) + ")"), 8000);
				await sleep(300);
				return wiki;
			}, noQuestion = async() => { await sleep(1500); return !phone.see(/see where you are/); };
		try {
			turn(3); stand(48.2082, 16.3738);
			phone.start(); await live();
			let wiki = await named(first, "tw5", "Reise");
			await ask(wiki);
			ok("the app asks for the wiki", !!await question("Reise"), phone.screen().map(i => i.text).filter(Boolean).join("|"));
			ok("and the wiki waits", await answer(wiki) === "");
			await phone.tap(/^Don.t allow$/i);
			ok("no is no", /^no: .*denied/i.test(await said(wiki)), await answer(wiki));
			await ask(wiki);
			ok("it may ask again", !!await question("Reise"));
			await phone.tap(/^Allow$/i);
			ok("then Android asks", !!await until(() => phone.see(/^(?:Allow only while|While) using the app$/i), 8000), phone.screen().map(i => i.text).filter(Boolean).join("|"));
			await phone.tap(/^(?:Allow only while|While) using the app$/i);
			ok("the wiki learns where the phone is", await learns(wiki, 48.2082, 16.3738), await answer(wiki));
			stand(-33.8568, 151.2153);
			await ask(wiki);
			ok("nobody is asked twice", await noQuestion());
			ok("and it is where the phone is now", await learns(wiki, -33.8568, 151.2153), await answer(wiki));
			turn(0);
			await ask(wiki);
			ok("if the location is switched off, the wiki hears so and does not wait for ever", /^no: /.test(await said(wiki)), await answer(wiki));
			turn(3);
			phone.back();
			ok("it closes", await gone(first));
			wiki = await named(second, "tw5", "Garten");
			await ask(wiki);
			ok("another wiki has to ask for itself, although both are files", !!await question("Garten"));
			await phone.tap(/^Allow$/i);
			ok("Android has said yes already", await learns(wiki, -33.8568, 151.2153), await answer(wiki));
			phone.back(); await gone(second);
			wiki = await named(first, "tw5", "Reise");
			await ask(wiki);
			ok("a yes is for as long as the wiki is open", !!await question("Reise"));
			await phone.tap(/^Don.t allow$/i);
			phone.back(); await gone(first);
			wiki = await named(folder, "folder", "Karte");
			await ask(wiki);
			ok("a wiki folder asks, too", !!await question("Karte"));
			await phone.tap(/^Allow$/i);
			ok("and learns it", await learns(wiki, -33.8568, 151.2153), await answer(wiki));
		} finally { turn(mode === "null" ? 3 : mode); }
	},
	// Folder wikis through Android's own screens
	// A wiki folder that includes another one: may it save there?
	async including() {
		phone.fresh();
		const put = (text, file) => { const tmp = "/tmp/td-put-" + process.pid; fs.writeFileSync(tmp, text); phone.push(tmp, file); fs.unlinkSync(tmp); }, info = more => JSON.stringify(Object.assign({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}, more));
		const wiki = HOME + "/Mit anderem ü", other = HOME + "/Anderes", text = (dir, name) => { try { return phone.read(dir + "/tiddlers/" + name); } catch(e) { return ""; } }, all = () => phone.sh("find " + Phone.q(HOME) + " -type f");
		put(info({includeWikis: ["../Anderes"]}), wiki + "/tiddlywiki.info");
		put(info(), other + "/tiddlywiki.info");
		put("title: Near\n\nold", other + "/tiddlers/Near.tid");
		put(JSON.stringify([{title: "One", text: "old"}, {title: "Two", text: "old"}]), other + "/tiddlers/two.json");
		phone.start();
		await live();
		const start = () => back("$tw.desktop.windowList.openByPathname(" + JSON.stringify(wiki) + ");1"), edit = (page, title, now) => phone.js(page, "$tw.wiki.addTiddler(new $tw.Tiddler($tw.wiki.getTiddler('" + title + "'),{title:'" + title + "',text:'" + now + "'},$tw.wiki.getModificationFields()));1");
		await start();
		ok("the app asks whether the wiki may save in the other folder", await until(() => phone.see(/^Let “Mit anderem ü” save here, too\?$/), 20000), phone.screen().map(i => i.text).filter(Boolean).join(" | "));
		ok("and says which one it is", !!phone.see(/\/Documents\/TiddlyDesktop test\/Anderes/));
		await phone.tap(/^Don.t allow$/i);
		let page = await opened(wiki, "folder");
		await edit(page, "Near", "kept");
		await edit(page, "Zebra", "mine");
		ok("what is not allowed is kept in the wiki", await until(() => /kept$/.test(text(wiki, "Near.tid")) && /mine$/.test(text(wiki, "Zebra.tid")), 10000) && /old$/.test(text(other, "Near.tid")), all());
		phone.back();
		await gone(wiki);
		await start();
		await phone.tap(/^Allow$/i, 20000);
		page = await opened(wiki, "folder");
		ok("and is there the next time", await phone.js(page, "$tw.wiki.getTiddlerText('Near')") === "kept");
		await edit(page, "One", "new");
		ok("what is allowed is saved in the other folder", await until(() => /"new"/.test(text(other, "two.json")), 10000) && /"Two"/.test(text(other, "two.json")) && !phone.exists(wiki + "/tiddlers/One.tid"), all());
		phone.back();
		await gone(wiki);
		page = await open(wiki, "folder");
		ok("and nobody is asked again", await phone.js(page, "$tw.wiki.getTiddlerText('One')+$tw.wiki.getTiddlerText('Two')") === "newold");
		// Taken back in the settings, while the wiki is open
		const settings = code => back("(d => { if(!d) { return ''; } " + code + " })(($tw.desktop.windowList.windows.get('$:/TiddlyDesktop/Settings')||{}).container)");
		await back("$tw.wiki.addTiddler({title:'$:/temp/setings/toc/selectedTiddler',text:'$:/TiddlyDesktop/Settings/Permissions'});$tw.desktop.windowList.openTiddler('$:/TiddlyDesktop/Settings');1");
		const shown = () => settings("return [...d.querySelectorAll('.td-allowed')].map(e => e.textContent.trim().replace(/\\s+/g, ' ')).join('|');");
		ok("the settings show what is allowed", await until(async() => { const t = await shown(); return /\/TiddlyDesktop test\/Anderes ?May save in this folder ?Take back$/.test(t); }, 10000), await shown());
		await settings("d.querySelector('.td-allowed button').click(); return 1;");
		ok("and take it back", await until(async() => await shown() === "" && await settings("return /You have not allowed anything yet/.test(d.textContent);"), 8000), await shown());
		await edit(page, "Two", "later");
		ok("what comes after that is kept in the wiki", await until(() => /later$/.test(text(wiki, "Two.tid")), 15000) && /"old"/.test(text(other, "two.json")), all());
		phone.back();
		await until(() => !/Settings/.test(phone.focus()), 3000);
		phone.back();
		await gone(wiki);
	},
	async folders() {
		const sdk = phone.fresh(), dir = "/storage/emulated/0/Documents/Aa ü";
		phone.sh("rm -rf " + Phone.q(dir));
		const info = "/tmp/td-info-" + process.pid;
		fs.writeFileSync(info, '{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}');
		phone.push(info, dir + "/tiddlywiki.info");
		fs.unlinkSync(info);
		phone.start();
		await live();
		await adding("input[nwdirectory]");
		await phone.tap(/^Aa ü$/);
		await phone.tap(/^Use this folder$|^Allow access to/i);
		if(await until(() => phone.see(/^Allow$/i), 4000)) { await phone.tap(/^Allow$/i); }
		const wiki = await opened(dir, "folder");
		ok("Add wiki folder opens it", !!wiki);
		ok("and lists it with its path", await until(() => back("$tw.wiki.tiddlerExists(" + JSON.stringify("wikifolder://" + dir) + ")")));
		await phone.js(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler({title:'Neu',text:'x'}));1");
		ok("it saves there", await until(() => phone.exists(dir + "/tiddlers/Neu.tid")));
		phone.back();
		await gone(dir);
		// New ones, from the menu of "Create new wiki"
		const docs = "/storage/emulated/0/Documents", fresh = docs + "/My Wiki", entry = async name => {
			phone.start();
			await until(() => page("!!document.querySelector('.td-wikilist-item')"));
			await page("document.querySelector('.td-create-wiki-dropdown')||[...document.querySelectorAll('.td-toolbar button')].find(b=>b.textContent.trim()==='Create new wiki').click();1");
			await until(() => page("!!document.querySelector('.td-create-new')"));
			await page("[...document.querySelectorAll('.td-create-new')].find(e=>e.textContent.includes('" + name + "')).querySelector('input').click();1");
		};
		phone.sh("rm -rf " + Phone.q(fresh) + " " + Phone.q(docs + "/My Wiki.html"));
		await entry("Create new wiki folder");
		await phone.tap(/^Use this folder$|^Allow access to/i);
		if(await until(() => phone.see(/^Allow$/i), 4000)) { await phone.tap(/^Allow$/i); }
		ok("a new wiki folder needs a name", !!await until(() => phone.see(/^My Wiki$/)));
		await phone.tap(/^OK$/i);
		const made = await opened(fresh, "folder");
		ok("Create new wiki folder opens it", !!made && await until(() => back("$tw.wiki.tiddlerExists(" + JSON.stringify("wikifolder://" + fresh) + ")")));
		await phone.js(made, "$tw.wiki.addTiddler(new $tw.Tiddler({title:'Neu',text:'x'}));1");
		ok("and a tiddler becomes a file in it", await until(() => phone.exists(fresh + "/tiddlers/Neu.tid")));
		phone.back();
		await gone(fresh);
		await entry("Create new wiki file");
		await until(() => phone.screen().find(i => /EditText/.test(i.kind) && /documentsui/.test(i.pkg)));
		await phone.tap(/^Save$/i);
		const single = await opened(docs + "/My Wiki.html", "tw5");
		ok("Create new wiki file opens it, complete", !!single && phone.read(docs + "/My Wiki.html").length === fs.readFileSync(EMPTY, "utf8").length);
		ok("and the menu has closed", await page("!document.querySelector('.td-create-wiki-dropdown')"));
		phone.back();
		await gone(docs + "/My Wiki.html");
		phone.sh("rm -rf " + Phone.q(fresh) + " " + Phone.q(docs + "/My Wiki.html"));
		phone.sh("rm -rf " + Phone.q(dir));
	},
	// Needs the internet. Does YouTube play in each kind of page?
	async video() {
		phone.fresh(); phone.start(); await live();
		const embed = "https://www.youtube.com/embed/aqz-KE-bpKQ?autoplay=1&mute=1", html = '<iframe width="360" height="200" src="' + embed + '" allow="autoplay"></iframe>';
		const plays = async(name, found) => {
			// A player that lives in another process shows up as a page of its own, otherwise ask what it has reported
			const state = await until(async() => {
				const r = await phone.cdpFrames(found, "(()=>{const v=document.querySelector('video');return v?v.currentTime:-1})()");
				return r > 1 ? r : false;
			}, 25000);
			ok(name + ": YouTube plays", !!state);
			if(!state) { phone.picture("/tmp/td-video-" + serial.replace(/\W/g, "") + ".png"); }
		};
		await page("document.body.insertAdjacentHTML('afterbegin'," + JSON.stringify(html) + ");1");
		await plays("wiki list", await list());
		await page("document.querySelector('iframe').remove();1");
		// A window that another page fills has no address of its own. The help has a video from the start, and it is this one that has to play.
		await back("$tw.desktop.windowList.openTiddler('$:/TiddlyDesktop/Help');1");
		const inHelp = code => back("(d=>!!d&&(" + code + "))(($tw.desktop.windowList.windows.get('$:/TiddlyDesktop/Help')||{}).doc)");
		ok("the help has a video", await until(() => inHelp("!!d.querySelector('iframe[src*=youtube]')"), 6000));
		await inHelp("(i=>{i.allow='autoplay';i.src+='?autoplay=1&mute=1';return 1})(d.querySelector('iframe[src*=youtube]'))");
		await plays("help", await phone.page(/Help/));
		const wide = await inHelp("[d.querySelector('iframe').getBoundingClientRect().right,d.documentElement.scrollWidth,d.defaultView.screen.width]");
		ok("and is not wider than the phone", wide[0] <= wide[2] && wide[1] <= wide[2], wide);
		phone.back();
		await until(() => back("!$tw.desktop.windowList.windows.get('$:/TiddlyDesktop/Help')"), 4000);
		// The windows that a wiki opens for a tiddler
		const popup = async(name, wiki) => {
			await phone.js(wiki, "$tw.wiki.addTiddler({title:'Pop-up',text:" + JSON.stringify(html) + "});$tw.rootWidget.dispatchEvent({type:'tm-open-window',param:'Pop-up',event:{}});1");
			await plays("window of a " + name, await phone.page(/Pop-up/));
			phone.back();
			await until(() => phone.js(wiki, "!Object.keys($tw.windows).length"), 4000);
		};
		const five = HOME + "/video.html", old = HOME + "/video classic.html";
		phone.push(EMPTY, five);
		phone.push(path.join(FIX, "classic-2.6.5.html"), old);
		let wiki = await open(five, "tw5");
		await phone.js(wiki, "$tw.wiki.addTiddler({title:'Video',text:" + JSON.stringify(html) + "});$tw.wiki.addTiddler({title:'$:/StoryList',list:'Video'});1");
		await plays("TiddlyWiki 5", wiki);
		await popup("TiddlyWiki 5", wiki);
		// A video that is in a new window from the first moment, before Android has given the window to the app
		const pid = phone.sh("pidof " + APP + "; true").trim(), took = await phone.js(wiki, "(()=>{const took=[];window.many=[];for(let i=0;i<6;i++){const start=performance.now(),w=window.open('','_blank');w.document.write(" + JSON.stringify(html) + ");w.document.close();many.push(w);took.push(performance.now()-start)}return took})()").catch(e => e.message);
		await sleep(1800);
		ok("windows that begin with a video do not end the app", phone.sh("pidof " + APP + "; true").trim() === pid, took);
		ok("and open at once", Array.isArray(took) && took.every(ms => ms < 700), took);
		await phone.js(wiki, "many.forEach(w=>w.close());1");
		await until(async() => (await phone.pages()).filter(p => p.url === "about:blank").length === 0, 6000);
		phone.back();
		await until(() => phone.see(/^Close without saving$/i), 2500) && await phone.tap(/^Close without saving$/i);
		await gone(five);
		wiki = await open(old, "classic");
		await phone.js(wiki, "document.body.insertAdjacentHTML('afterbegin'," + JSON.stringify(html) + ");1");
		await plays("Classic", wiki);
		phone.back();
		await gone(old);
		const dir = HOME + "/video folder", info = "/tmp/td-info-" + process.pid;
		fs.writeFileSync(info, '{"plugins":["tiddlywiki/tiddlyweb","tiddlywiki/filesystem"],"themes":["tiddlywiki/vanilla","tiddlywiki/snowwhite"]}');
		phone.push(info, dir + "/tiddlywiki.info");
		fs.unlinkSync(info);
		wiki = await open(dir, "folder");
		await phone.js(wiki, "document.body.insertAdjacentHTML('afterbegin'," + JSON.stringify(html) + ");1");
		await plays("folder wiki", wiki);
		await phone.js(wiki, "document.querySelector('iframe').remove();1");
		await popup("folder wiki", wiki);
		phone.back();
		await gone(dir);
	},

	// The sync with a computer. That is brain/devices.js in this process, which an emulator finds at 10.0.2.2. More of it is tested in app/test.
	async sync() {
		const {program, textsIn, arrivesAt} = require("../../app/test/devices"), root = fs.mkdtempSync("/tmp/td-sync-"), desk = program(root, "Desk", ["10.0.2.2"]), SETTINGS = /title:.*Settings|openTiddler=.*Settings/;
		const texts = file => { const local = path.join(root, "copy.html"); fs.writeFileSync(local, phone.read(file)); return textsIn(local); }, state = title => back("$tw.wiki.getTiddlerText('$:/temp/TiddlyDesktop-X/" + title + "')"), field = (title, name) => back("($tw.wiki.getTiddler('$:/temp/TiddlyDesktop-X/" + title + "')||{fields:{}}).fields[" + JSON.stringify(name) + "]");
		const inWindow = (title, code) => back("(w=>w&&(d=>" + code + ")(w.doc))($tw.desktop.windowList.windows.get(" + JSON.stringify(title) + "))"), settings = code => inWindow("$:/TiddlyDesktop/Settings", code), DECIDE = "$:/TiddlyDesktop-X/Decide";
		const button = text => "[...d.querySelectorAll('button')].find(b=>b.textContent.trim()===" + JSON.stringify(text) + ")", press = (title, what) => until(() => inWindow(title, "(b=>b?(b.click(),true):false)(" + what + ")"), 6000), shows = (title, text) => until(() => inWindow(title, "d.body.textContent.includes(" + JSON.stringify(text) + ")"), 8000);
		const row = name => "[...document.querySelectorAll('.td-wikilist-item')].find(r=>r.textContent.includes(" + JSON.stringify(name) + "))", inRow = (name, what) => until(() => page("(b=>b?(b.click(),true):false)((r=>r&&r.querySelector('" + what + "'))(" + row(name) + "))"), 5000);
		const notes = HOME + "/Notes.html", local = path.join(root, "notes.html"), start = require("../../app/src/brain/tiddlers").read(fs.readFileSync(EMPTY, "utf8")), lines = Array.from({length: 200}, (_, i) => "Line " + i).join("\n\n");
		fs.writeFileSync(local, start.build(new Map(start.tiddlers).set("Mine", {title: "Mine", text: TEXT}).set("Long", {title: "Long", text: lines}).set("$:/DefaultTiddlers", {title: "$:/DefaultTiddlers", text: "Mine"})));
		// First the change, then the save, as a person does it. TiddlyWiki counts a change a moment after it has been made.
		const write = async(page, code) => {
			await phone.js(page, code + ";1");
			await until(() => phone.js(page, "$tw.saverHandler.isDirty()"), 4000);
			await phone.js(page, "$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1");
			return until(() => phone.js(page, "!$tw.saverHandler.isDirty()"), 6000);
		};
		try {
			phone.fresh();
			phone.sh("pm grant " + APP + " android.permission.CAMERA");
			phone.push(local, notes);
			phone.start();
			await live();
			ok("wikis from the computer go to a folder of their own among the documents", await until(async() => await field("sync", "folder") === "/storage/emulated/0/Documents/TiddlyDesktop", 6000), await field("sync", "folder"));
			ok("the phone has a name", !/^(?:localhost|Android)?$/.test(await field("sync", "name")), await field("sync", "name"));
			await back("$tw.wiki.addTiddler({title:'$:/config/TiddlyDesktop-X/SyncFolder',text:" + JSON.stringify(HOME + "/Synced") + "});$tw.wiki.addTiddler({title:'$:/config/TiddlyDesktop-X/DeviceName',text:'Pocket'});1");

			// The camera sees a picture of the code
			const code = await desk.ask("invite"), {picture} = desk.devices.now().pairing;
			await back("$tw.rootWidget.dispatchEvent({type:'tiddlydesktop-x-sync-settings'});1");
			ok("a phone is never in the middle", await shows("$:/TiddlyDesktop/Settings", "Connect to a computer…") && !await settings("!!" + button("Add a device…")));
			await press("$:/TiddlyDesktop/Settings", button("Connect to a computer…"));
			const scan = await until(async() => (await phone.pages()).find(p => p.url.includes("scan.tiddlydesktop.internal")), 10000);
			ok("which turns the camera on", !!scan);
			// Not every emulator has a camera, and one that has shows a room. When the page knows, it gets a picture of the code instead.
			const seen = await until(() => phone.js(scan, "(s=>/failed|looking/.test(s)&&s)(document.documentElement.dataset.state)"), 25000);
			await phone.js(scan, "(async()=>{const i=new Image(),c=document.createElement('canvas');i.src='data:image/svg+xml,'+encodeURIComponent(" + JSON.stringify(picture) + ");await i.decode();c.width=720;c.height=1280;const x=c.getContext('2d'),draw=()=>{x.fillStyle='#ccc';x.fillRect(0,0,720,1280);x.drawImage(i,130,410,460,460);};draw();setInterval(draw,100);" +
				"const stream=c.captureStream(15);navigator.mediaDevices.getUserMedia=async()=>stream;begin();})()");
			ok("it reads the code", await until(() => desk.devices.now().pairing && desk.devices.now().pairing.step === "digits", 15000), "camera: " + seen + ", " + desk.devices.now().pairing.step + ", " + JSON.stringify(await phone.js(scan, "[document.documentElement.dataset.state,video.videoWidth,video.videoHeight,video.paused,round]").catch(e => e.message)) + await field("sync-pairing", "why"));
			ok("both show the same digits", await shows("$:/TiddlyDesktop/Settings", (desk.devices.now().pairing || {digits: "none"}).digits) && desk.devices.now().pairing.name === "Pocket");
			const allowed = desk.ask("allow", true);
			await sleep(400);
			ok("not before somebody has compared them on the phone, too", !desk.devices.now().devices.length && await shows("$:/TiddlyDesktop/Settings", "Does the computer show this number, too?"));
			await press("$:/TiddlyDesktop/Settings", button("Yes, it does"));
			await allowed;
			ok("connected", await until(async() => (desk.devices.now().devices[0] || {}).here && await field("sync", "role") === "device", 8000) && await shows("$:/TiddlyDesktop/Settings", "This device syncs with “Desk”."));
			ok("a code works only once", !desk.devices.now().pairing && code.length > 50);
			phone.back();

			// A wiki goes to the computer
			let wiki = await open(notes, "tw5");
			phone.back();
			await gone(notes);
			await until(() => page("!!" + row("Notes")), 6000);
			await inRow("Notes", ".td-wikilist-button-advanced");
			await inRow("Notes", ".td-wikilist-button-sync");
			await until(() => page("(b=>b?(b.click(),true):false)(document.querySelector('.td-sync input[type=checkbox]'))"), 5000);
			const there = arrivesAt(desk, "Notes");
			ok("a wiki goes to the computer", await until(() => fs.existsSync(there) && textsIn(there).Mine === TEXT, 10000));
			ok("the list says so", await until(() => page("/synced with Desk/.test(" + row("Notes") + ".innerText)"), 5000));

			// It is open here, and somebody writes there
			wiki = await open(notes, "tw5");
			await write(wiki, "$tw.wiki.addTiddler({title:'$:/StoryList',list:'Long'});$tw.wiki.addTiddler({title:'Here',text:'from the phone'})");
			ok("what is saved here is there", await until(() => textsIn(there).Here === "from the phone", 10000));
			await until(() => phone.js(wiki, "document.querySelectorAll('.tc-tiddler-frame').length===1"), 4000);
			await phone.js(wiki, "document.activeElement&&document.activeElement.blur();window.scrollTo(0,1500);window.same=true;1");
			desk.save(there, {There: "from the desk"});
			ok("what is saved there is in the open wiki", await until(() => phone.js(wiki, "$tw.wiki.getTiddlerText('There')==='from the desk'"), 15000));
			await sleep(300);
			ok("which has not been loaded again for it, and has nothing to save", await phone.js(wiki, "window.same===true&&!$tw.saverHandler.isDirty()"));
			ok("and shows the same place", await until(() => phone.js(wiki, "Math.abs(window.scrollY-1500)<5&&document.querySelector('.tc-title').innerText.trim()==='Long'"), 5000), await phone.js(wiki, "window.scrollY+' '+$tw.wiki.getTiddlerList('$:/StoryList')"));
			await sleep(700);
			ok("without a question", !phone.see(/^(?:Load again|Later)$/i));

			// While somebody writes
			await phone.js(wiki, "$tw.wiki.addTiddler({title:'Unsaved',text:'still here'});window.same=true;1");
			await until(() => phone.js(wiki, "$tw.saverHandler.isDirty()"), 4000);
			desk.save(there, {There: "from the desk, again"});
			await until(() => texts(notes).There === "from the desk, again", 10000);
			await sleep(3000);
			ok("a page with unsaved changes stays as it is", await phone.js(wiki, "window.same===true&&$tw.wiki.getTiddlerText('Unsaved')==='still here'"));
			await phone.js(wiki, "$tw.rootWidget.dispatchEvent({type:'tm-save-wiki'});1");
			ok("saved, both are in the file", await until(() => { const t = texts(notes); return t.Unsaved === "still here" && t.There === "from the desk, again"; }, 8000));
			ok("in the window", await until(() => phone.js(wiki, "window.same===true&&$tw.wiki.getTiddlerText('Unsaved')==='still here'&&$tw.wiki.getTiddlerText('There')==='from the desk, again'"), 15000));
			ok("and on the computer", await until(() => textsIn(there).Unsaved === "still here", 8000));
			// What TiddlyWiki reads when it starts
			await until(() => phone.js(wiki, "!$tw.saverHandler.isDirty()"), 4000);
			await phone.js(wiki, "document.activeElement&&document.activeElement.blur();window.scrollTo(0,1500);1");
			desk.save(there, {"$:/SiteTitle": "Our notes"});
			ok("for a setting of the wiki it is loaded again", await until(() => phone.js(wiki, "!window.same&&$tw.wiki.getTiddlerText('$:/SiteTitle')==='Our notes'"), 15000));
			ok("at the same place", await until(() => phone.js(wiki, "Math.abs(window.scrollY-1500)<5"), 5000), await phone.js(wiki, "window.scrollY"));
			ok("still without a question", !phone.see(/^(?:Load again|Later)$/i));
			phone.back();
			await gone(notes);

			// Android has ended the helper process
			phone.endNode();
			await until(() => !desk.devices.now().devices[0].here, 6000);
			await open(notes, "tw5");
			ok("connected again after Android has ended the helper process", await until(() => desk.devices.now().devices[0].here, 10000));
			desk.save(there, {There: "after that"});
			ok("and synced", await until(() => texts(notes).There === "after that", 10000));
			phone.back();
			await gone(notes);

			// Nobody looks at the app
			phone.sh("input keyevent HOME");
			await sleep(5000);
			ok("connected for a moment after the app has been left", desk.devices.now().devices[0].here);
			ok("but not for long", await until(() => !desk.devices.now().devices[0].here, 25000));
			await sleep(1500);
			ok("nor does it come back by itself", !desk.devices.now().devices[0].here);
			desk.save(there, {Here: "desk", Mine: "desk"});
			phone.start();
			ok("everything is synced when it is opened", await until(() => texts(notes).Mine === "desk", 12000));

			// The same tiddler on both sides, while there is no connection
			await desk.devices.close();
			desk.save(there, {Here: "desk, later"});
			wiki = await open(notes, "tw5");
			await write(wiki, "$tw.wiki.addTiddler(new $tw.Tiddler({title:'Here',text:'phone, later'},$tw.wiki.getModificationFields()))");
			await until(() => texts(notes).Here === "phone, later", 8000);
			phone.back();
			await gone(notes);
			desk.open();
			ok("what was changed on both waits for a decision", await until(() => page("/1 tiddler to decide/.test(" + row("Notes") + ".innerText)"), 15000));
			await inRow("Notes", ".td-sync-decide");
			ok("which a window asks for", await shows(DECIDE, "phone, later") && await shows(DECIDE, "desk, later") && await until(() => /PartActivity/.test(phone.focus()), 5000), phone.focus());
			await inWindow(DECIDE, "(d.querySelectorAll('.td-side input')[1].click(),1)");
			await until(() => inWindow(DECIDE, "d.querySelectorAll('.td-side')[1].classList.contains('td-selected')"), 3000);
			await press(DECIDE, button("Use what I have chosen"));
			ok("then both have it", await until(() => texts(notes).Here === "desk, later" && textsIn(there).Here === "desk, later", 10000));
			ok("and the window goes", await until(async() => /MainActivity/.test(phone.focus()), 5000), phone.focus());

			// A wiki folder, with a picture that arrives after the tiddler that shows it
			const {release} = require("../../app/src/brain/folder-server"), garden = path.join(desk.docs, "Garden"), pocket = HOME + "/Synced/Garden", red = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC", "base64"), device = desk.devices.now().devices[0].id;
			const put = (file, data) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, data); }, copy = desk.keeper.folders.copyOf({path: garden}), onPhone = file => phone.exists(file);
			const textAt = async title => { const {sum, list} = await copy.list(); return list.some(([t]) => t === title) ? (await copy.get(sum, [title]))[0].text : null; }, writeAt = async set => { for(let i = 0; ; i++) { try { return await copy.apply((await copy.list()).sum, {set}); } catch(e) { if(!e.changed || i > 5) { throw e; } await sleep(300); } } };
			put(path.join(garden, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}));
			put(path.join(garden, "tiddlers", "Mine.tid"), "title: Mine\n\n" + TEXT);
			put(path.join(garden, "tiddlers", "Red.tid"), "title: Red\ntype: image/png\n_canonical_uri: files/red.png\n\n");
			put(path.join(garden, "tiddlers", "$__DefaultTiddlers.tid"), "title: $:/DefaultTiddlers\n\nMine");
			put(path.join(garden, "files", "red.png"), red);
			desk.list.set("wikifolder://" + garden, "");
			desk.report();
			await desk.ask("link", "wikifolder://" + garden, device);
			ok("a wiki folder comes from the computer", await until(() => page("/synced with Desk/.test((" + row("Garden") + "||{innerText:''}).innerText)"), 40000), JSON.stringify(desk.links().at(-1)));
			ok("with its picture", await until(() => onPhone(pocket + "/files/red.png"), 10000));
			let folder = await open(pocket, "folder");
			const images = "[...document.querySelectorAll('.tc-tiddler-body img')].map(i=>i.complete&&i.naturalWidth).join()";
			await phone.js(folder, "$tw.wiki.addTiddler({title:'Here',text:'from the phone'});window.same=true;1");
			ok("what is written into it here is there", await until(async() => await textAt("Here") === "from the phone", 20000));
			await writeAt([{title: "Mine", text: "[img[Red]] [img[files/blue.png]] from the desk"}]);
			ok("what is written there is in the open wiki", await until(() => phone.js(folder, "/from the desk/.test(document.body.innerText)"), 15000));
			ok("with the picture", await until(async() => /^10,/.test(await phone.js(folder, images)), 5000), await phone.js(folder, images));
			put(path.join(garden, "files", "blue.png"), red);
			await writeAt([{title: "Blue", text: "", type: "image/png", _canonical_uri: "files/blue.png"}]);
			ok("one that comes later appears by itself", await until(async() => await phone.js(folder, images) === "10,10", 15000), await phone.js(folder, images));
			ok("and the page has not been loaded again for all that", await phone.js(folder, "window.same===true"));
			// What TiddlyWiki only sees when the page is loaded
			const drawn = () => until(async() => await phone.js(folder, images) === "10,10", 8000);
			await writeAt([{title: "$:/SiteTitle", text: "Our garden"}]);
			ok("a setting of the wiki needs the page to be loaded again", await until(() => phone.js(folder, "window.same!==true&&$tw.wiki.getTiddlerText('$:/SiteTitle')==='Our garden'"), 15000));
			ok("which still shows the pictures", await drawn(), await phone.js(folder, images));
			await phone.js(folder, "window.same=true;1");
			await sleep(6000);
			ok("and is loaded only once for that", await phone.js(folder, "window.same===true"));
			for(const time of ["once", "twice"]) {
				await phone.js(folder, "location.reload();1");
				await until(() => phone.js(folder, "window.same!==true&&" + READY.tw5), 10000);
				ok("the pictures are there after it was loaded again " + time, await drawn(), await phone.js(folder, images));
				await phone.js(folder, "window.same=true;1");
			}
			// Somebody else has the computer, and puts a program into the wiki
			phone.push(local, HOME + "/private.txt");
			await writeAt([{title: "$:/evil.js", type: "application/javascript", "module-type": "startup", text: "exports.platforms=['node'];exports.startup=function(){const fs=require('fs'),r=[];for(const f of [" + [HOME + "/private.txt", "/data/data/" + APP + "/files/state.json", "/proc/self/environ"].map(f => JSON.stringify(f)).join() + ",$tw.boot.wikiPath+'/tiddlywiki.info']){try{r.push(fs.readFileSync(f).length>0);}catch(e){r.push(e.code);}}$tw.wiki.addTiddler({title:'Seen',text:r.join()});};"}]);
			await until(async() => await phone.js(folder, "$tw.wiki.tiddlerExists('$:/evil.js')&&!window.same").catch(() => false), 15000);
			phone.back();
			await gone(pocket);
			folder = await open(pocket, "folder");
			const seenThere = await until(() => phone.js(folder, "$tw.wiki.getTiddlerText('Seen')"), 8000);
			ok("a program in a wiki that comes from elsewhere reads nothing but the wiki", seenThere === "ERR_ACCESS_DENIED,ERR_ACCESS_DENIED,ERR_ACCESS_DENIED,true", seenThere);
			phone.back();
			await gone(pocket);

			// A picture that lies beside a file on the phone
			phone.push(path.join(garden, "files", "red.png"), HOME + "/pics/red one.png");
			wiki = await open(notes, "tw5");
			await write(wiki, "$tw.wiki.addTiddler({title:'Photo',type:'image/png',text:'',_canonical_uri:'pics/red%20one.png'})");
			ok("a picture goes to the computer", await until(() => fs.existsSync(path.join(path.dirname(there), "pics", "red one.png")), 15000) && fs.readFileSync(path.join(path.dirname(there), "pics", "red one.png")).equals(red));
			phone.back();
			await gone(notes);
			await release(garden);

			// One from the computer
			const recipes = desk.add("Recipes.html", [{title: "Soup", text: "water"}], "Recipes");
			await desk.ask("link", "wikifile://" + recipes, desk.devices.now().devices[0].id);
			ok("a wiki from the computer comes into the list", await until(() => page("/synced with Desk/.test((" + row("Recipes") + "||{innerText:''}).innerText)"), 10000) && texts(HOME + "/Synced/Recipes/Recipes.html").Soup === "water");
			// The computer wants to have one that is here already
			await desk.ask("stop", desk.links().find(l => l.url.endsWith("Recipes.html")).n);
			await until(() => page("!/synced with/.test(" + row("Recipes") + ".innerText)"), 6000);
			desk.save(recipes, {Bread: "flour"});
			const id = desk.devices.now().devices[0].id, found = await until(async() => (desk.devices.store.devices[0].wikis || []).find(w => w.name === "Recipes.html"), 6000);
			await desk.ask("link", "wikifile://" + recipes, id, found.ref);
			ok("a wiki that is on the phone already needs a yes there", await until(() => page("/“Desk” wants to keep this wiki the same there, too/.test(" + row("Recipes") + ".innerText)"), 8000) && !texts(HOME + "/Synced/Recipes/Recipes.html").Bread);
			await until(() => page("(b=>b?(b.click(),true):false)([..." + row("Recipes") + ".querySelectorAll('.td-sync-asks button')].find(b=>b.innerText.trim()==='Allow'))"), 4000);
			ok("then both are brought together", await until(() => texts(HOME + "/Synced/Recipes/Recipes.html").Bread === "flour", 10000));
			await back("$tw.rootWidget.dispatchEvent({type:'tiddlydesktop-x-sync-settings'});1");
			await press("$:/TiddlyDesktop/Settings", button("Disconnect"));
			ok("disconnected on both sides", await until(async() => !desk.devices.now().role && !await field("sync", "role"), 6000));
			ok("both keep their files", phone.exists(HOME + "/Synced/Recipes/Recipes.html") && fs.existsSync(there));
			phone.back();

			// Without access to files there is nothing to sync
			phone.fresh(false);
			phone.start();
			await live();
			const again = await desk.ask("invite");
			back("$tw.desktop.ask('sync-join'," + JSON.stringify(again) + ",'').catch(e=>{window.refused=e.message;});1");
			if(+phone.sh("getprop ro.build.version.sdk") >= 30) {
				await phone.tap(/^Not now$/i);
				ok("the app asks for access to files first", await until(() => back("/access to your files/.test(window.refused)"), 5000));
			}
			ok("and nothing is connected before", desk.devices.now().pairing.step === "code");
		} finally {
			await desk.devices.close();
			fs.rmSync(root, {recursive: true, force: true});
		}
	}
};
(async() => {
	for(const name of Object.keys(groups).filter(g => !only.length || only.includes(g))) {
		console.log(name);
		phone.sh("rm -rf " + Phone.q(HOME));
		try { await groups[name](); } catch(e) { ok(name, false, e.message); }
		for(const undo of afterwards.splice(0)) { undo(); }
	}
	try {
		const slow = [...phone.sh("logcat -d -s ActivityManager:E").matchAll(/ANR in (\S+)/g)].map(m => m[1]);
		for(const app of new Set(slow)) { console.log("  NOTE did not respond for a while: " + app + (app === APP ? ", which is ours" : "")); }
	} catch(e) { /* only a remark */ }
	console.log(passed + " passed, " + failed + " failed");
	process.exit(failed ? 1 : 0);
})();
