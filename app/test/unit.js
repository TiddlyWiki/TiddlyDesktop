// The save engine on its own
"use strict";
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), {save, writeWiki, resolveTarget} = require("../src/brain/save"), files = require("../src/brain/files"), {parse} = require("../src/brain/address"), {State} = require("../src/brain/state");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "td-unit-")), file = path.join(dir, "wiki ü.html"), posix = process.platform !== "win32";
const {Guard} = require("../src/brain/guard"), {History, keep} = require("../src/brain/history"), {read, inOrder, titleOf} = require("../src/brain/tiddlers"), {merge} = require("../src/brain/merge");
const EMPTY = fs.readFileSync(path.join(__dirname, "..", "resources", "empty.html"), "utf8");
// The same wiki with these texts, in the format of TiddlyWiki 5 or of Classic
const json = texts => { const w = read(EMPTY), all = new Map(w.tiddlers); for(const [title, text] of Object.entries(texts)) { all.set(title, {title, text}); } return w.build(all); };
const div = texts => read("<html><div id=\"shadowArea\">\n<div title=\"A\">\n<pre>shadow</pre>\n</div>\n</div>\n<div id=\"storeArea\">\n</div>\n<!--POST-STOREAREA--></html>").build(new Map(Object.entries(texts).map(([title, text]) => [title, {title, text}])));
const textsOf = file => Object.fromEntries([...read(fs.readFileSync(file, "utf8")).tiddlers].filter(([t]) => !t.startsWith("$:/")).map(([t, f]) => [t, f.text]));

// What people have reported for the earlier TiddlyDesktop
function issues() {
	const {refusal} = require("../src/brain/save"), place = path.join(dir, "issues"), wiki = path.join(place, "a.b ü.html");
	fs.mkdirSync(place);
	// A file that is write-protected stays as it is, and the reason has its name. For the superuser nothing is.
	if(!process.getuid || process.getuid()) {
		fs.writeFileSync(wiki, "version 9");
		fs.chmodSync(wiki, 0o444);
		const why = save({own: wiki, claimed: wiki, text: EMPTY, kind: "tw5", backups: true});
		assert(refusal(wiki) && why === refusal(wiki) && why.includes(wiki) && /write-protected/.test(why), String(why));
		assert.throws(() => writeWiki(wiki, EMPTY), /write-protected/);
		assert(!fs.existsSync(wiki + "_backup"), "no backup of what is not saved");
		assert.equal(fs.readFileSync(wiki, "utf8"), "version 9");
		fs.chmodSync(wiki, 0o644);
		assert.equal(save({own: wiki, claimed: wiki, text: EMPTY, kind: "tw5"}), true);
	}
	assert.equal(refusal(path.join(place, "new.html")), null);
	// What a wiki may be called
	for(const name of ["a.html", "a.HTM", "a.hta", "a.tw", "a.TWD"]) {
		const file = path.join(place, name);
		assert(files.isPage(file), name);
		fs.writeFileSync(file, EMPTY);
		assert.equal((files.inspect(file) || {}).kind, "tw5", name);
	}
	for(const name of ["a.txt", "a.twx", "html", "a.html.bak"]) { assert(!files.isPage(name), name); }
	for(const name of ["story.tw", "story.twd"]) { fs.writeFileSync(path.join(place, name), ":: Start\nA story of Twine"); assert.equal(files.inspect(path.join(place, name)), null, name); }
	// Which files a link in a wiki opens
	for(const name of ["b.PDF", "b.docx", "b.png", "b.mp3", "b.txt", "b.odt", "b.epub"]) { fs.writeFileSync(path.join(place, name), "x"); assert(files.isDocument(path.join(place, name)), name); }
	for(const name of ["b.sh", "b.exe", "b.bat", "b.desktop", "b.lnk", "b.url", "b.js", "b.docm", "b.jar", "b.app", "b.html", "b.pdf.exe", "b", "b.command", "b.scr", "b.ps1", "b.AppImage"]) { fs.writeFileSync(path.join(place, name), "x"); assert(!files.isDocument(path.join(place, name)), name); }
	fs.mkdirSync(path.join(place, "c.pdf"));
	assert(!files.isDocument(path.join(place, "c.pdf")), "a folder is not a document");
	if(posix) { fs.symlinkSync(path.join(place, "b.sh"), path.join(place, "d.pdf")); assert(!files.isDocument(path.join(place, "d.pdf")), "it is what a link leads to that counts"); }
}

// How many backups there are, and how often
function limits() {
	const {backup} = require("../src/brain/save"), place = path.join(dir, "limits"), wiki = path.join(place, "a.b ü.html"), folder = wiki + "_backup", kept = () => fs.readdirSync(folder).sort();
	fs.mkdirSync(place);
	const at = n => { fs.writeFileSync(wiki, "version " + n); fs.utimesSync(wiki, 1700000000 + n, 1700000000 + n); };
	// All of them stay, unless there is a limit
	for(let n = 0; n < 5; n++) { at(n); backup(wiki); }
	assert.equal(kept().length, 5);
	for(const limits of [undefined, {}, {keep: "", pause: ""}, {keep: "0", pause: "0"}, {keep: "x", pause: "-3"}]) { at(5); assert(backup(wiki, "", limits)); }
	assert.equal(kept().length, 10, "no limit takes anything away");
	// The same moment twice gets a number, and ten comes after nine
	for(const strange of ["a.b ü.html", "a.20240101000000000.html", "a.b ü.20240101000000000.txt", "a.b ü.2024.html", "a.b ü.20240101000000000 mine.html", "notes.txt"]) { fs.writeFileSync(path.join(folder, strange), "not ours"); }
	at(6);
	backup(wiki, "", {keep: "3"});
	const ours = kept().filter(n => fs.readFileSync(path.join(folder, n), "utf8") !== "not ours");
	assert.deepEqual(ours.map(n => fs.readFileSync(path.join(folder, n), "utf8")).sort(), ["version 5", "version 5", "version 6"], String(ours));
	assert.equal(kept().length, 9, "nothing but backups of this wiki is taken away");
	// A wiki that is older than all backups, as somebody has put an old one back
	at(-9);
	assert.equal(fs.readFileSync(backup(wiki, "", {keep: "1"}), "utf8"), "version -9", "the backup that has just been made stays");
	assert.equal(kept().length, 7);
	// Only so often
	const aged = () => { const last = path.join(folder, kept().filter(n => /^a\.b ü\.\d{17}\.html$/.test(n)).pop()), then = Date.now() / 1000 - 601; fs.utimesSync(last, then, then); };
	at(7);
	aged();
	assert(backup(wiki, "", {pause: "10"}));
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); // not within the same millisecond
	at(8);
	assert.equal(backup(wiki, "", {pause: "10"}), null);
	aged();
	assert(backup(wiki, "", {pause: "10"}));
}

// The texts of TiddlyDesktop: every one that is asked for is there, and every translation has the same things in it as the English one
function translations() {
	const {pick, own, list, speech} = require("../src/brain/languages"), {speaker, OURS} = require("../src/brain/speak"), root = path.join(__dirname, "..", ".."), english = own("en-GB"), keys = Object.keys(english);
	for(const [wished, name] of [["de-AT,en", "de-AT"], ["de", "de-DE"], ["de-CH", "de-CH"], ["de-LI", "de-DE"], ["en-US", "en-US"], ["en-AU", "en-GB"], ["en", "en-GB"], ["pt-BR", "pt-BR"], ["pt", "pt-PT"], ["zh-TW", "zh-TW"], ["zh-MO", "zh-Hant"], ["zh-Hant-HK", "zh-HK"], ["zh-CN", "zh-CN"], ["zh-SG", "zh-Hans"], ["zh", "zh-Hans"], ["fr-CA", "fr-FR"],
		["ar", "ar-PS"], ["xx,ja", "ja-JP"], ["he_IL.UTF-8".split(".")[0], "he-IL"], ["tlh", "en-GB"], ["", "en-GB"]]) {
		const names = ["en-GB"].concat(list().map(f => f.name)), found = pick(wished.split(","));
		assert(names.includes(found), found);
		if(names.includes(name)) { assert.equal(found, name, wished); }
	}
	const say = (tag, texts) => speaker(key => texts[key], () => tag);
	assert.equal(say("de", {"n/one": "$1 Tag", "n/other": "$1 Tage"})("n", 1), "1 Tag");
	assert.equal(say("de", {"n/one": "$1 Tag", "n/other": "$1 Tage"})("n", 0), "0 Tage");
	const polish = say("pl", {"n/one": "$1 dzień", "n/few": "$1 dni", "n/many": "$1 dni!", "n/other": "$1 dnia"});
	assert.deepEqual([1, 3, 5, 22].map(n => polish("n", n)), ["1 dzień", "3 dni", "5 dni!", "22 dni"]);
	assert.equal(say("en", {a: "$1 of $2, $3 $&"})("a", "$2", "x"), "$2 of x, $3 $&", "what is put in is not looked at again");
	assert.equal(say("en", {})("nothing", 1), "nothing");
	assert.equal(say("he-IL", {a: "$1: $2"})("a", "Wiki", 3), "\u2068Wiki\u2069: 3", "a name stays together where the text goes the other way");

	// Everything the pages and the program say
	const folders = ["app/plugins/tiddlydesktop", "app/plugins/tiddlydesktop-x", "app/src"], asked = new Map(), read = [];
	for(const folder of folders) { for(const f of fs.readdirSync(path.join(root, folder), {recursive: true})) { if(/\.(?:tid|js|html|css)$/.test(f)) { read.push([path.join(folder, f), fs.readFileSync(path.join(root, folder, f), "utf8")]); } } }
	for(const [file, text] of read) {
		for(const m of text.matchAll(/\$:\/language\/TiddlyDesktop\/([\w/]+)(?=[\]}"'!|\s])/g)) { if(!m[1].endsWith("/")) { asked.set(m[1], file); } }
		for(const m of text.matchAll(/\bsay\("([A-Z][\w/]*)"/g)) { if(!m[1].endsWith("/")) { asked.set((file.includes("bar-preload") ? "App/Bar/" : file.startsWith(path.join("app", "src")) && !file.includes("backstage") ? "App/" : "") + m[1], file); } }
	}
	// The Android app hands some keys on before it looks for their text
	const kotlin = path.join(root, "android", "app", "src", "main", "java", "com", "tiddlywiki", "tiddlydesktop"), phone = fs.readdirSync(kotlin).map(f => path.join(kotlin, f)).concat(["node/main.js", "scripts/prepare.js"].map(f => path.join(root, "android", f))).map(f => fs.readFileSync(f, "utf8")).join("\n");
	for(const m of phone.matchAll(/\bsay\("([A-Z][\w/]*)"|"(?:App\/)?((?:Phone|Wiki|Changed|Unsaved|Close|Bar|Page|Choose)\/\w+)"/g)) { asked.set("App/" + (m[1] || m[2]), "the Android app"); }
	assert.equal(keys.filter(key => key.startsWith("App/Phone/") && !asked.has(key)).join("\n"), "", "texts for Android that it does not use");
	assert(asked.size > 200, "found only " + asked.size + " texts in the code");
	const known = key => key in english || key + "/other" in english, missing = [...asked].filter(([key]) => !known(key));
	assert.equal(missing.map(m => m.join(" in ")).join("\n"), "", "texts that nobody has written");

	// A form for more than one number, such as the Russian "one" for 21, has to say which, and the others may leave it out
	const marks = (text, few) => ((few ? text.replace(/\$1 ?/g, "") : text).match(/\$\d|<<[\w-]+>>|`[^`]*`|\{\{[^}]*\}\}|^!+|^\*+|```/gm) || []).sort().join(" ");
	const plurals = keys.filter(key => key.endsWith("/other")).map(key => key.slice(0, -6)), label = text => text.replace(/\s*[…:：]$/, "").toLowerCase();
	// Texts that tell the user to press something have to call it by its name
	const named = {"Merge/WholeHint": ["Merge/KeepBoth", "Merge/KeepMine"], "List/EmptyPhone": ["Toolbar/AddWiki", "Toolbar/CreateWiki"], "Links/HintComputer": ["App/Page/Link"], "Links/HintPhone": ["App/Phone/LinkToWiki", "App/Page/CopyLink"], "Settings/Keys/PhoneNote": ["App/Phone/NewNote"], "Settings/Folders/Text": ["Row/Advanced"], "Settings/Folders/Editions": ["Toolbar/CreateWiki"],
		"Sync/NoDevice": ["Settings/Devices"], "Sync/UseBothHint": ["Sync/UseBoth"], "Settings/Devices/JoinHint": ["Settings/Devices/Add"], "Settings/Devices/Scan": ["Toolbar/Settings", "Settings/Devices", "Settings/Devices/Join"], "Settings/Devices/How": ["Row/Advanced", "Sync/Button"], "App/Sync/ScanHint": ["Toolbar/Settings", "Settings/Devices", "Settings/Devices/Add"],
		"Help/Usage/Text": ["Toolbar/AddWiki", "Toolbar/AddWikiFile", "Toolbar/AddWikiFolder", "Toolbar/CreateWiki", "Row/Open", "Row/Reveal", "Row/History", "Row/Remove", "Row/Advanced", "Advanced/EnableBackups", "Advanced/RevealBackups", "Advanced/Links", "Advanced/Plugins", "Advanced/ToFolder", "Advanced/ToFile", "Advanced/Host", "Advanced/Port", "Advanced/Credentials", "Advanced/Readers", "Advanced/Writers"]};
	for(const name of fs.readdirSync(path.join(root, "translations")).filter(f => fs.statSync(path.join(root, "translations", f)).isDirectory())) {
		// Some have only what is different from the language they build on
		const texts = Object.assign({}, list().find(f => f.name === name).dependents ? Object.assign({}, name.startsWith("en") ? english : {}, speech(name).texts) : own(name)), base = key => english[key] === undefined ? english[key.replace(/[^/]*$/, "other")] : english[key];
		const lacks = keys.filter(key => !(key in texts) && !/\/one$/.test(key));
		assert.equal(lacks.join("\n"), "", name + " lacks these");
		for(const key of Object.keys(texts)) {
			assert(typeof base(key) === "string", name + " has a text that English has not: " + key);
			const few = /\/(?:zero|one|two)$/.test(key);
			assert.equal(marks(texts[key], few), marks(base(key), few), name + ": " + key);
		}
		// In TiddlyWiki, MMM is the whole name of a month, and there is no MMMM: that would be shown as "MarchM"
		for(const key of ["History/Date", "History/DateAndYear"]) { assert(/DD/.test(texts[key]) && /MM|mmm/.test(texts[key]) && !/MMMM|mmmm/.test(texts[key]) && texts[key].includes("0hh:0mm"), name + ": " + key + " is not a format for dates, " + texts[key]); }
		const rules = new Intl.PluralRules(name), numbers = {};
		for(let n = 0; n <= 200; n++) { (numbers[rules.select(n)] = numbers[rules.select(n)] || []).push(n); }
		for(const key of plurals) {
			for(const form of Object.keys(numbers)) {
				const text = texts[key + "/" + form];
				// Where the English text is the same for one and for several, the form for one may be missing
				assert(text || numbers[form].every(n => n < 2) && !(key + "/one" in english) || form === "other", name + " lacks " + key + "/" + form + ", for " + numbers[form].slice(0, 5));
				assert(!text || text.includes("$1") || numbers[form].length === 1, name + ": " + key + "/" + form + " needs $1, it is for " + numbers[form].slice(0, 5));
			}
		}
		for(const [key, others] of Object.entries(named)) { for(const other of others) { assert(texts[key].toLowerCase().includes(label(texts[other])), name + ": " + key + " does not call " + other + " by its name, " + texts[other]); } }
		const file = path.join(root, "translations", name, "TiddlyDesktop.multids"), lines = (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "").split("\n").filter(l => /^\w[\w/]*:/.test(l)).map(l => l.split(":")[0]);
		assert.equal(lines.filter((key, i) => lines.indexOf(key) !== i).join("\n"), "", name + " has these twice");
	}
	// Swiss German is written without ß, and with other quotation marks
	const german = own("de-DE"), swiss = speech("de-CH").texts;
	for(const key of Object.keys(german)) { assert.equal(swiss[key], german[key].replace(/ß/g, "ss").replace(/„/g, "«").replace(/“/g, "»"), "de-CH: " + key); }
	assert(OURS.startsWith("$:/language/"));
	return everyLanguage();
}

// Choose each of them once in a wiki, wait until it is quiet again, and see that only the chosen ones are filled in
async function everyLanguage() {
	const {install} = require("../src/brain/speak"), {list, loader} = require("../src/brain/languages"), boot = require.resolve("tiddlywiki/boot/boot.js"), $tw = require(boot).TiddlyWiki(), resources = path.join(__dirname, "..", "resources", "plugins", "tiddlywiki");
	let told = 0, rounds = 0;
	$tw.boot.argv = ["++" + path.join(resources, "tiddlydesktop"), "++" + path.join(resources, "tiddlydesktop-x"), path.join(path.dirname(boot), "..", "editions", "empty")];
	const {say, current} = install($tw, {list: list(), load: loader(boot, $tw), first: "de-DE", changed: () => { told++; }});
	await new Promise(done => $tw.boot.boot(done));
	assert.equal(say("Toolbar/Settings"), "Einstellungen");
	$tw.wiki.addEventListener("change", () => { rounds++; });
	const quiet = async() => { for(let before = -1; before !== rounds;) { before = rounds; assert(rounds < 1000, "never quiet after " + current().tag); for(let i = 0; i < 5; i++) { await new Promise(done => setImmediate(done)); } } };
	await quiet();
	for(const {title, name, dependents} of list()) {
		const before = [told, rounds];
		$tw.wiki.addTiddler({title: "$:/language", text: title});
		await quiet();
		assert(told - before[0] === 1 && rounds - before[1] < 6, name + " told " + (told - before[0]) + " times in " + (rounds - before[1]) + " rounds");
		assert.equal(current().tag, name);
		if(name.startsWith("de")) { assert.equal(say("Toolbar/Settings"), "Einstellungen", name); }
		for(const needed of [title].concat($tw.utils.parseStringArray(dependents || ""))) { assert(!$tw.wiki.getTiddlerText(needed).endsWith("{} }"), needed + " is empty for " + name); }
	}
	// A newer version of the user's own in front of ours, and away again
	$tw.wiki.addTiddler({title: "$:/languages/zh-TW", name: "zh-TW", "plugin-type": "language", type: "application/json", text: "{\"tiddlers\":{}}"});
	await quiet();
	assert.equal($tw.wiki.getTiddler("$:/languages/zh-TW").fields.bundled, undefined);
	$tw.wiki.deleteTiddler("$:/languages/zh-TW");
	await quiet();
	assert.equal($tw.wiki.getTiddler("$:/languages/zh-TW").fields.bundled, "yes", "ours is back");
	// The same while TiddlyWiki is still writing it to the disk. If ours were back before the file is gone, the file would stay.
	const there = () => $tw.wiki.tiddlerExists("$:/languages/ko-KR"), wait = () => new Promise(done => setTimeout(done, 250));
	$tw.wiki.addTiddler({title: "$:/languages/ko-KR", name: "ko-KR", "plugin-type": "language", type: "application/json", text: "{\"tiddlers\":{}}"});
	await quiet();
	const syncer = $tw.syncer = {tiddlerInfo: {}, numTasksInProgress: 1};
	$tw.wiki.deleteTiddler("$:/languages/ko-KR");
	await wait();
	assert(!there(), "it is still being saved");
	Object.assign(syncer, {tiddlerInfo: {"$:/languages/ko-KR": {}}, numTasksInProgress: 0});
	await wait();
	assert(!there(), "it is saved and not yet deleted");
	syncer.tiddlerInfo = {};
	await wait();
	assert.equal($tw.wiki.getTiddler("$:/languages/ko-KR").fields.bundled, "yes", "the file is gone, ours is back");
	delete $tw.syncer;
}

// What is not saved yet outlives the program
// What other programs and web pages may ask for
async function fromOutside() {
	const {read, compose} = require("../src/brain/outside-links"), {target} = require("../src/brain/links"), {format} = require("../src/brain/address"), file = format("file", path.join(dir, "Koch buch.html")), folder = format("folder", path.join(dir, "note")), list = [file, folder];
	assert.equal(read("https://example.org/"), null);
	assert.equal(read("tiddlydesktop://note?text=" + "a".repeat(200001)), null);
	assert.deepEqual(read("tiddlydesktop:note#Pancakes"), {link: "tiddlydesktop:note#Pancakes"}, "a wiki may be called that");
	assert.deepEqual(read("TiddlyDesktop://NOTE/?title=%0Aa%00%0A%20b&text=1%0D%0A2&url=HTTPS://x.org/%23a%20b"), {note: {caption: "a b", text: "1\n2", url: "", clipboard: false}});
	assert.deepEqual(compose(read("tiddlydesktop:note?url=https%3A%2F%2Fx.org%2F&clipboard=1").note, "\u0007 copied\r\n"), {caption: "", text: "copied\n\nhttps://x.org/"});
	assert.deepEqual(compose(read("tiddlydesktop:note?text=a&clipboard=1").note, "secret"), {caption: "", text: "a"});
	for(const url of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "https:", " https://a b"]) { assert.equal(read("tiddlydesktop:note?" + new URLSearchParams({url})).note.url, "", url); }
	// From nowhere, a link goes by the name, and only to what is in the list
	assert.deepEqual(target("tiddlydesktop:KOCH%20buch.html#A%23b", null, list), {url: file, title: "A#b"});
	assert.deepEqual(target("tiddlydesktop://somewhere/else/note#x", null, list), {url: folder, title: "x"});
	for(const link of ["Koch%20buch.html#x", "file:///home/a/Koch%20buch.html", "tiddlydesktop:Other.html", "tiddlydesktop:", "tiddlydesktop:%", "tiddlydesktop:" + encodeURIComponent(process.execPath)]) { assert.equal(target(link, null, list).url, null, link); }
}

async function versions() {
	const {newest, parse} = require("../src/brain/newer"), at = "https://github.com/a/b/releases/tag/", all = (...tags) => tags.map(tag => ({tag_name: tag, html_url: at + tag})), best = (own, ...tags) => (newest(own, all(...tags), "a/b") || {}).version;
	assert.equal(best("0.1.0-preview.18", "v0.0.22", "v0.0.21"), undefined);
	assert.equal(best("0.1.0-preview.9", "tiddlydesktop-x-preview-10", "tiddlydesktop-x-preview-8", "v0.0.23"), "0.1.0-preview.10");
	assert.equal(best("0.1.0-preview.18", "tiddlydesktop-x-preview-19", "tiddlydesktop-x-v0.1.0"), "0.1.0", "the release comes after all of its previews");
	assert.equal(best("0.1.0", "tiddlydesktop-x-preview-19", "tiddlydesktop-x-v0.1.0", "preview", "tiddlydesktop-x-v1", "nonsense"), undefined, "who has a release hears of no previews");
	assert.equal(best("0.9.0", "tiddlydesktop-x-v0.10.0", "tiddlydesktop-x-v0.9.9"), "0.10.0");
	assert.equal(best("0.1.0", "v0.2.0", "v1.0.0", "tiddlydesktop-v1.0.0"), undefined, "the old TiddlyDesktop is another program, whatever its number");
	assert.equal(newest("0.1.0", [{tag_name: "tiddlydesktop-x-v2.0.0", html_url: "https://example.org/x"}, {tag_name: "tiddlydesktop-x-v2.0.0", html_url: at + "x", draft: true}, null, {}], "a/b"), null, "only pages of this repository, and no drafts");
	assert.equal(newest("0.1.0", {message: "too many questions"}, "a/b"), null);
	assert.equal(parse("1.2"), null);
	// Once a day, and only if it is wanted
	const state = {data: {}, set(name, value) { this.data[name] = value; }}, told = [], asked = [];
	let wanted = true, there = all("tiddlydesktop-x-v0.2.0"), works = true;
	const make = (version, releases = "a/b") => require("../src/brain/newer")({program: {version, releases}, state, on: () => wanted, tell: (event, value) => told.push([event, value]), fetch: async url => { asked.push(url); if(!works) { throw new Error("no network"); } return {ok: true, json: async() => there}; }});
	let n = make("0.1.0");
	works = false;
	assert.equal((await n.look()).version, "");
	works = true;
	assert.deepEqual(await n.look(), {possible: true, version: "0.2.0", url: at + "tiddlydesktop-x-v0.2.0"}, "after a failure it tries again");
	assert.deepEqual(told, [["newer", {possible: true, version: "0.2.0", url: at + "tiddlydesktop-x-v0.2.0"}]]);
	await n.look();
	assert.equal(asked.length, 2);
	state.data.newer.time -= 86500000;
	await n.look();
	assert.equal(asked.length, 3);
	n.answers["newer-skip"]("0.2.0");
	assert.equal(n.now().version, "");
	there = all("tiddlydesktop-x-v0.3.0", "tiddlydesktop-x-v0.2.0");
	assert.equal((await n.look(true)).version, "0.3.0");
	wanted = false;
	assert.equal((await n.look(true)).version, "");
	assert.equal(asked.length, 4);
	wanted = true;
	n.stop();
	n = make("0.3.0");
	assert.equal(n.now().version, "", "it has been installed");
	n.stop();
	n = make("0.1.0", undefined);
	n.stop();
	n = make("0.1.0", "");
	assert.deepEqual(await n.look(true), {possible: false, version: "", url: ""}, "from the source, it asks nobody");
	n.stop();
}

// The settings of a preview that had another name
async function renamed() {
	const {place, folder, inside, NOW} = require("../src/renamed"), {State} = require("../src/brain/state"), root = path.join(dir, "renamed"), was = path.join(root, "TiddlyDesktop-Quicksilver"), now = path.join(root, NOW);
	fs.mkdirSync(root);
	assert.equal(folder(root), now, "nobody has had one");
	const put = (name, text) => { fs.mkdirSync(path.dirname(path.join(was, name)), {recursive: true}); fs.writeFileSync(path.join(was, name), text); }, list = "user-config-tiddlywiki/", read = name => fs.readFileSync(path.join(now, name), "utf8");
	put(list + "tiddlywiki.info", JSON.stringify({plugins: ["tiddlywiki/filesystem", "tiddlywiki/tiddlydesktop", "tiddlywiki/quicksilver", "me/own"]}, null, 4));
	put(list + "tiddlers/look.tid", "title: $:/config/Quicksilver/Look\n\ndark");
	put(list + "tiddlers/note.tid", "title: A note about Quicksilver/x\ntags: $:/Quicksilver/Inbox\n\nQuicksilver is $:/state/Quicksilver/y");
	put(list + "tiddlers/other.tid", "title: other\n\nQuicksilver");
	put(list + "tiddlers/picture.png.meta", "title: p\ntags: $:/Quicksilver/Inbox");
	put("state.json", JSON.stringify({zoom: {a: 1}, settings: {backupPath: "b", quicksilver: {Tray: "no"}}}, null, "\t"));
	put("sync/devices.json", JSON.stringify({port: 12345}));
	assert.equal(place(root), was);
	if(process.platform !== "win32") {
		const lock = path.join(was, "SingletonLock");
		fs.symlinkSync(os.hostname() + "-" + process.pid, lock);
		assert.equal(folder(root), was, "it still runs");
		fs.unlinkSync(lock);
		fs.symlinkSync(os.hostname() + "-999999999", lock);
	}
	assert.equal(folder(root), now);
	assert.ok(!fs.existsSync(was) && place(root) === now);
	inside(now);
	assert.deepEqual(JSON.parse(read(list + "tiddlywiki.info")).plugins, ["tiddlywiki/filesystem", "tiddlywiki/tiddlydesktop", "tiddlywiki/tiddlydesktop-x", "me/own"]);
	assert.equal(read(list + "tiddlers/look.tid"), "title: $:/config/TiddlyDesktop-X/Look\n\ndark");
	assert.equal(read(list + "tiddlers/note.tid"), "title: A note about Quicksilver/x\ntags: $:/TiddlyDesktop-X/Inbox\n\nQuicksilver is $:/state/TiddlyDesktop-X/y");
	assert.equal(read(list + "tiddlers/other.tid"), "title: other\n\nQuicksilver");
	assert.equal(read(list + "tiddlers/picture.png.meta"), "title: p\ntags: $:/TiddlyDesktop-X/Inbox");
	assert.deepEqual(new State(path.join(now, "state.json")).data.settings, {backupPath: "b", noBackups: [], atStart: [], network: {}, own: {Tray: "no"}, library: {}});
	const before = fs.statSync(path.join(now, "state.json")).mtimeMs;
	inside(now);
	assert.equal(fs.statSync(path.join(now, "state.json")).mtimeMs, before, "only once");
	fs.mkdirSync(was);
	assert.equal(folder(root), now, "what is there under the new name stays");
}

async function drafts() {
	const folder = path.join(dir, "drafts"), make = () => require("../src/brain/drafts")(folder), first = make();
	first.keep("w", "one"); first.keep("w", "two"); first.keep("w", "three");
	await first.settled();
	assert.deepEqual(fs.readdirSync(folder), ["w.json"]);
	await first.keep("w", null);
	assert.deepEqual(fs.readdirSync(folder), []);
	await first.keep("w", "three");
	assert.deepEqual(fs.readdirSync(folder), ["w.json"], "again after everything was saved");
	const second = make();
	assert.deepEqual(second.earlier("w"), []);
	second.loaded("w");
	assert.deepEqual(second.earlier("w"), ["three"], "what the last page has left behind");
	second.keep("w", "four");
	await second.settled();
	const third = make();
	third.loaded("w");
	assert.deepEqual(third.earlier("w"), ["three", "four"], "nothing is dropped before the user has decided");
	third.keep("w", "five");
	third.keep("w", null);
	await third.settled();
	assert.deepEqual(make().earlier("w"), ["three", "four"], "saving does not decide about earlier ones");
	await third.decided("w");
	assert.deepEqual(fs.readdirSync(folder), []);
	fs.writeFileSync(path.join(folder, "x.json"), "{broken");
	assert.deepEqual(make().earlier("x"), []);
}

// What the address of another wiki may become while somebody writes it
async function suggestions() {
	const suggest = require("../src/brain/suggest"), {titles, search} = require("../src/brain/search"), at = (...p) => path.join(dir, "suggest", ...p), file = (name, tiddlers) => { fs.mkdirSync(path.dirname(name), {recursive: true}); fs.writeFileSync(name, "<script class=\"tiddlywiki-tiddler-store\" type=\"application/json\">" + JSON.stringify(tiddlers).replace(/</g, "\\u003C") + "</script>"); };
	const day = n => "202701" + String(n).padStart(2, "0") + "000000000";
	file(at("Notes.html"), [{title: "Mine", text: ""}]);
	file(at("Cook book.html"), [{title: "Apple pie", text: "", modified: day(3)}, {title: "Pancakes", text: "apple", modified: day(9)}, {title: "My pan", text: "", modified: day(1)}, {title: "Japan", text: ""}, {title: "$:/config/pan", text: ""}, {title: "Draft of 'Pan'", "draft.of": "Pan", text: ""}]);
	file(at("other", "Notes.html"), [{title: "A: twin", text: ""}]);
	fs.mkdirSync(at("Folder", "tiddlers", "deep"), {recursive: true});
	fs.writeFileSync(at("Folder", "tiddlers", "deep", "Quince.tid"), "title: Quince jam\nmodified: " + day(2) + "\n\nSugar");
	fs.writeFileSync(at("Secret.html"), "<pre id=\"encryptedStoreArea\" type=\"text/plain\" style=\"display:none;\">{&quot;iv&quot;:1}</pre>");
	const wikis = [["Notes.html", "Notes"], ["Cook book.html", "My recipes"], [path.join("other", "Notes.html"), "Notes of old"], ["Folder", "Folder"], ["Secret.html", "Diary"]].map(([p, title]) => ({path: at(p), kind: p === "Folder" ? "folder" : "file", url: p, title}));
	const ask = (address, more, all = false) => suggest(Object.assign({address, how: "tw5", kind: "link", label: "", closing: ""}, more), wikis, at("Notes.html"), {titles: async(query, wiki) => titles(query, wiki), search: async(query, list) => search(query, list, 300)}, all), names = async(address, all) => (await ask(address, {}, all)).hits.map(h => h.title || h.wiki).join("~");
	assert.equal(await names("tiddlydesktop:"), "My recipes~Notes of old~Folder~Diary", "all but the one somebody is writing in");
	assert.equal(await names("tiddlydesktop:cook"), "My recipes", "by the name of its file");
	assert.equal(await names("tiddlydesktop:rec"), "My recipes", "or by its title");
	assert.equal(await names("tiddlydesktop:f"), "Folder~Notes of old", "those that begin with it come first");
	assert.equal(await names("tiddlydesktop:nowhere"), "");
	assert.equal(await names("tiddlydesktop:Cook%20book.html"), "", "nothing is left to choose");
	assert.deepEqual((await ask("tiddlydesktop:cook")).hits, [{title: "", wiki: "My recipes", file: "Cook book.html", link: "tiddlydesktop:Cook%20book.html", whole: false}]);
	assert.equal(await names("tiddlydesktop:Cook%20book.html#"), "My recipes~Pancakes~Apple pie~My pan~Japan", "the wiki itself, then what was changed last");
	for(const wiki of ["Cook%20book.html", "Cook book.html", "cook book", "recip"]) { assert.equal(await names("tiddlydesktop:" + wiki + "#pan"), "Pancakes~My pan~Japan", wiki); }
	assert.equal(await names("tiddlydesktop:Cook book#$:/"), "$:/config/pan");
	assert.equal(await names("tiddlydesktop:Cook book#pie%20app"), "Apple pie");
	assert.equal(await names("tiddlydesktop:Folder#q"), "Quince jam");
	// Everywhere: first the wikis of that name, then the tiddlers, those of one wiki together, by title before by text
	assert.deepEqual([(await ask("tiddlydesktop:a")).more, (await ask("tiddlydesktop:")).more, (await ask("tiddlydesktop:cook#a")).more, (await ask("tiddlydesktop:#a")).more, (await ask("tiddlydesktop:a", {}, true)).more], [true, false, false, true, false]);
	assert.equal(await names("tiddlydesktop:pan", true), "Pancakes~My pan~Japan");
	assert.equal(await names("tiddlydesktop:o", true), "My recipes~Notes of old~Folder");
	assert.equal(await names("tiddlydesktop:apple", true), "Apple pie~Pancakes");
	assert.equal(await names("tiddlydesktop:#apple", true), "Apple pie~Pancakes");
	assert.equal(await names("tiddlydesktop:#sugar", true), "Quince jam");
	assert.equal(await names("tiddlydesktop:#", true), "");
	assert.equal(await names("tiddlydesktop:diary", true), "Diary", "and no tiddler when none has it");
	assert.equal(await names("tiddlydesktop:mine", true), "", "nothing from the wiki somebody is writing in");
	const text = (await ask("tiddlydesktop:apple", {}, true)).hits;
	assert.deepEqual([text[0].match, text[1].match, text[1].link, text[1].whole], [undefined, "apple", "[ext[Pancakes|tiddlydesktop:Cook%20book.html#Pancakes]]", true]);
	const link = async(address, more) => { const {hits} = await ask(address, more); return [hits[0].link, hits[0].whole]; };
	assert.deepEqual(await link("tiddlydesktop:cook#apple"), ["[ext[Apple pie|tiddlydesktop:Cook%20book.html#Apple%20pie]]", true]);
	assert.deepEqual(await link("tiddlydesktop:cook#apple", {label: "this one"}), ["[ext[this one|tiddlydesktop:Cook%20book.html#Apple%20pie]]", true]);
	assert.deepEqual(await link("tiddlydesktop:cook#"), ["[ext[Cook book|tiddlydesktop:Cook%20book.html]]", true]);
	assert.deepEqual(await link("tiddlydesktop:cook#apple", {how: "classic"}), ["[[Apple pie|tiddlydesktop:Cook%20book.html#Apple%20pie]]", true]);
	assert.deepEqual(await link("tiddlydesktop:cook#apple", {how: "markdown"}), ["[Apple pie](tiddlydesktop:Cook%20book.html#Apple%20pie)", true]);
	assert.deepEqual(await link("tiddlydesktop:cook#apple", {kind: "address", closing: "]]"}), ["tiddlydesktop:Cook%20book.html#Apple%20pie]]", true]);
	// Its name alone would lead to the wiki somebody is writing in. Its whole address goes on working as what has been written.
	const [twin] = (await ask("tiddlydesktop:old")).hits;
	assert.ok(twin.link.startsWith("file:///") && (await names(twin.link + "#")) === "Notes of old~A: twin", twin.link);
	assert.deepEqual((await ask("tiddlydesktop:other")).hits, []);
	const secret = await ask("tiddlydesktop:Secret#");
	assert.deepEqual([secret.encrypted, secret.hits.map(h => h.wiki + h.title)], [true, ["Diary"]], "of an encrypted wiki nothing but itself");
}

function links() {
	const {linkTo, written, compose} = require("../src/brain/address"), {find, addressOf, split, target, inText} = require("../src/brain/links"), {links} = require("../src/brain/search");
	assert.equal(linkTo("/a/My cook book.html", "Pan [cakes] | 100% (süß)"), "tiddlydesktop:My%20cook%20book.html#Pan%20%5Bcakes%5D%20%7C%20100%25%20%28süß%29");
	assert.deepEqual(split(linkTo("/a/My cook book.html", "Pan [cakes] | 100% (süß)")), {name: "My cook book.html", title: "Pan [cakes] | 100% (süß)"});
	assert.equal(split("file:///a/B.html#One%20two:[tag[x]]").title, "One two");
	assert.equal(split("file:///a/B.html#$:/config/x").title, "$:/config/x");
	assert.equal(split("tiddlydesktop:B.html#a:b").title, "a:b");
	assert.equal(written("C:\\x\\Book.html", "A|b", false), "[ext[A b|tiddlydesktop:Book.html#A%7Cb]]");
	assert.equal(written("/x/Folder/", "", true), "[[Folder|tiddlydesktop:Folder]]");
	assert.equal(compose("tiddlydesktop:B.html#A%20%28b%29", "A [b]", "markdown"), "[A \\[b\\]](tiddlydesktop:B.html#A%20%28b%29)");
	// A link leads to the wiki that was meant, whatever others there are of that name
	const W = [{path: path.resolve("/w/Notes.html"), url: "1"}, {path: path.resolve("/w/deep (x)/[a]/Notes.html"), url: "2"}, {path: path.resolve("/w/deep (x)/Book.html"), url: "3"}, {path: path.resolve("/w/Folder"), url: "4"}];
	for(const from of W) {
		for(const to of W.filter(w => w !== from)) {
			for(const title of ["Plain", "a: b #c", "$:/config: x", ""]) {
				const address = addressOf(to, title, from.path, W), got = find(address, from.path, W);
				assert.ok(got && got.wiki === to && got.title === title, address + " in " + from.path + " leads to " + JSON.stringify(got));
				assert.ok(!/[\s|[\]()]/.test(address), address);
			}
		}
	}
	assert.equal(addressOf(W[2], "Pie", W[0].path, W), "tiddlydesktop:Book.html#Pie");
	const at = (...p) => path.join(dir, "links", ...p), wikis = [at("far", "Book.html"), at("near", "Book.html"), at("near", "Notes.html"), at("Folder")].map(p => ({path: p, url: "wikifile://" + p}));
	assert.equal(find("tiddlydesktop:book.HTML#A", at("near", "Notes.html"), wikis).wiki, wikis[1], "the one that is closer");
	assert.equal(find("tiddlydesktop://Folder", at("near", "Notes.html"), wikis).wiki, wikis[3]);
	assert.equal(find("../far/Book.html#A%20b", at("near", "Notes.html"), wikis).wiki, wikis[0]);
	assert.equal(find("https://example.com/Book.html#A", at("near", "Notes.html"), wikis), null);
	assert.equal(find("tiddlydesktop:Other.html#A", at("near", "Notes.html"), wikis), null);
	assert.deepEqual(inText("see [ext[A|tiddlydesktop:Book.html#A]] and [[B|../far/Book.html#B%20c]] and <a href=\"tiddlydesktop:Folder\">x</a>, https://tiddlywiki.com/#C"), ["tiddlydesktop:Book.html#A", "../far/Book.html#B%20c", "tiddlydesktop:Folder"]);
	for(const [w, texts] of [[wikis[0], {}], [wikis[1], {A: "[ext[n|tiddlydesktop:Notes.html#N]]"}], [wikis[2], {N: "[[x|../far/Book.html#A]] and [ext[y|tiddlydesktop:Book.html#A%20b]]"}]]) {
		fs.mkdirSync(path.dirname(w.path), {recursive: true});
		fs.writeFileSync(w.path, json(texts));
	}
	assert.deepEqual(links(wikis.slice(0, 3).map(w => Object.assign({kind: "tw5"}, w))), [
		{from: wikis[1].url, tiddler: "A", to: wikis[2].url, title: "N"},
		{from: wikis[2].url, tiddler: "N", to: wikis[0].url, title: "A"}, {from: wikis[2].url, tiddler: "N", to: wikis[1].url, title: "A b"}
	]);
	// A wiki beside this one that is not in the list, and one that does not exist
	assert.deepEqual(target("tiddlydesktop:Book.html#A", wikis[2].url, [wikis[2].url]), {url: "wikifile://" + at("near", "Book.html"), title: "A"});
	assert.deepEqual(target(files.fileUrl(at("far", "Book.html")) + "#A%20b", wikis[2].url, []), {url: "wikifile://" + at("far", "Book.html"), title: "A b"});
	assert.deepEqual(target("tiddlydesktop:Nowhere.html#A", wikis[2].url, wikis.map(w => w.url)), {url: null, name: "Nowhere.html", title: "A"});
}

function versions() {
	const fixture = name => files.versionOf(path.join(__dirname, "fixtures", name + ".html"));
	assert.deepEqual(fixture("tw5-5.1.0"), {kind: "tw5", version: "5.1.0"});
	assert.deepEqual(fixture("tw5-5.3.6"), {kind: "tw5", version: "5.3.6"});
	assert.deepEqual(fixture("classic-2.4.1"), {kind: "classic", version: "2.4.1"});
	assert.deepEqual(fixture("classic-2.3.0"), {kind: "classic", version: "2.3.0"});
	assert.deepEqual(fixture("classic-2.10.2"), {kind: "classic", version: "2.10.2"});
	assert.equal(fixture("missing"), null);
	for(const [a, b, old] of [["5.4.1", "5.5.0-prerelease", true], ["5.5.0-prerelease", "5.5.0", true], ["5.5.0", "5.5.0-prerelease", false], ["5.5.0-prerelease", "5.5.0-prerelease", false], ["5.10.0", "5.9.9", false], ["5.1.9", "5.1.10", true], ["1.2", "1.3", true], ["1.2", "1.2.0", false], ["1.2", "1.2.1", true]]) { assert.equal(files.older(a, b), old, a + " " + b); }
}

// The server of a folder wiki dies or hangs. What it has accepted reaches the disk all the same, and nobody waits for ever.
async function servers() {
	const {FolderServer} = require("../src/brain/folder-server"), real = require.resolve("tiddlywiki/boot/boot.js"), place = path.join(dir, "servers"), data = path.join(place, "data"), quiet = console.error, patience = +process.env.TD_PATIENCE || 1;
	const make = (name, bootPath, limits) => {
		const folder = path.join(place, name);
		fs.mkdirSync(path.join(folder, "tiddlers"), {recursive: true});
		fs.writeFileSync(path.join(folder, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: []}));
		return new FolderServer(folder, {bootPath, data, keep: false, limits});
	};
	const ask = (server, method, title, text) => server.handle(new Request("http://wiki/" + (method === "DELETE" ? "bags" : "recipes") + "/default/tiddlers/" + encodeURIComponent(title), {method, headers: {"x-requested-with": "TiddlyWiki", "content-type": "application/json"}, body: text === undefined ? undefined : JSON.stringify({title, text})}));
	console.error = () => {}; // it says that a server has ended
	try {
		const dying = make("dying", real), file = title => path.join(dying.folder, "tiddlers", title + ".tid"), on = title => fs.existsSync(file(title)) ? fs.readFileSync(file(title), "utf8") : "";
		for(let i = 0; i < 4; i++) {
			assert.equal((await ask(dying, "PUT", "Twice " + i, "first")).status, 204);
			assert.equal((await ask(dying, "PUT", "Twice " + i, "second")).status, 204);
			assert.equal((await ask(dying, "PUT", "Gone " + i, "x")).status, 204);
			assert.equal((await ask(dying, "DELETE", "Gone " + i)).status, 204);
			const {exited} = dying;
			dying.child.kill("SIGKILL");
			await exited;
			assert.equal(JSON.parse(await (await ask(dying, "GET", "Twice " + i)).text()).text, "second", "the new server has what the old one had accepted");
			// The old one may have written the first of the two already
			for(let n = 0; n < 200 * patience && !/second$/.test(on("Twice " + i)); n++) { await new Promise(done => setTimeout(done, 20)); }
			assert.match(on("Twice " + i), /second$/);
			assert.equal((await ask(dying, "GET", "Gone " + i)).status, 404);
		}
		// It dies between making a file and writing into it. Files that are empty for another reason stay.
		assert.equal((await ask(dying, "PUT", "Half", "all of it")).status, 204);
		fs.writeFileSync(file("Of the user"), "");
		fs.utimesSync(file("Of the user"), 1e9, 1e9);
		const {exited: over} = dying;
		dying.child.kill("SIGKILL");
		await over;
		fs.writeFileSync(file("Half"), "");
		assert.equal(JSON.parse(await (await ask(dying, "GET", "Half")).text()).text, "all of it");
		for(let n = 0; n < 200 * patience && !on("Half"); n++) { await new Promise(done => setTimeout(done, 20)); }
		assert.match(on("Half"), /all of it$/);
		assert.equal(fs.readdirSync(path.dirname(file("Half"))).filter(f => /^Half/.test(f)).join(), "Half.tid", "one file for one tiddler");
		assert(fs.existsSync(file("Of the user")));
		// A page that got no answer when it asked where to save
		const lost = (method, what, text) => dying.handle(new Request("http://wiki/recipes/undefined/tiddlers" + what, {method, headers: {"x-requested-with": "TiddlyWiki", "content-type": "application/json"}, body: text && JSON.stringify({title: "Lost", text}), ...text ? {duplex: "half"} : {}}));
		assert.equal((await lost("PUT", "/Lost", "found /recipes/undefined/")).status, 204);
		assert.equal(JSON.parse(await (await ask(dying, "GET", "Lost")).text()).text, "found /recipes/undefined/");
		assert.ok(JSON.parse(await (await lost("GET", ".json")).text()).some(t => t.title === "Lost"));
		await dying.stop();
		assert.match(on("Lost"), /found/);
		assert.equal(dying.written.size, 0);

		// A TiddlyWiki that hangs, the first time or always
		const fake = path.join(place, "fake", "boot", "boot.js"), once = "if(!require('fs').existsSync(flag)) { require('fs').writeFileSync(flag, ''); for(;;); }", start = code => {
			fs.mkdirSync(path.dirname(fake), {recursive: true});
			fs.writeFileSync(path.join(place, "fake", "package.json"), JSON.stringify({version: "0.0.0"}));
			fs.writeFileSync(fake, "const flag = process.argv[3] + '/hung'; " + code + " module.exports = require(" + JSON.stringify(real) + ");");
		};
		start(once);
		const hanging = make("hanging", fake, {ready: 3000 * patience});
		assert.equal((await ask(hanging, "PUT", "After it hung", "x")).status, 204);
		assert.ok(fs.existsSync(path.join(hanging.folder, "hung")));
		await hanging.stop();
		// One that is ended before it has begun, as the app for Android does with one that hangs there
		const early = make("early", real), begun = early.start();
		for(let n = 0; n < 500 && !early.child; n++) { await new Promise(done => setTimeout(done, 1)); }
		const ended = early.child;
		ended.kill("SIGKILL");
		await begun;
		assert.notEqual(early.child, ended);
		await early.stop();
		// One that hangs later, and one that is only slow
		start("const {existsSync, writeFileSync} = require('fs'), end = Date.now(); setInterval(() => { const at = t => process.argv[3] + '/tiddlers/' + t + '.tid'; if(existsSync(at('Hang')) && !existsSync(flag)) { writeFileSync(flag, ''); for(;;); } if(existsSync(at('Slow')) && !existsSync(flag + '2')) { writeFileSync(flag + '2', ''); const t = Date.now(); while(Date.now() - t < " + 700 * patience + ") {} } }, 10);");
		const later = make("later", fake, {silent: 1500 * patience}), seen = async name => { for(let i = 0; i < 500 * patience && !fs.existsSync(path.join(later.folder, name)); i++) { await new Promise(done => setTimeout(done, 10)); } };
		await ask(later, "PUT", "Slow", "x");
		const first = later.child;
		await seen("hung2");
		assert.equal((await ask(later, "GET", "Slow")).status, 200, "one that is only slow is left alone");
		assert.equal(later.child, first);
		await ask(later, "PUT", "Hang", "x");
		await seen("hung");
		await assert.rejects(ask(later, "GET", "Hang"));
		assert.ok(later.hung);
		await later.exited;
		assert.equal((await ask(later, "GET", "Hang")).status, 200);
		assert.notEqual(later.child, first);
		await later.stop();
		start("for(;;);");
		const stuck = make("stuck", fake, {early: 300});
		stuck.start().catch(() => {});
		await new Promise(done => setTimeout(done, 200));
		await stuck.stop();
		const never = make("never", fake, {ready: 300});
		await assert.rejects(never.start(), /It hung before it was ready/);
		await never.stop();
	} finally { console.error = quiet; }
}

// Older wikis get the TiddlyWiki of the app, and a file becomes a folder and a file again. Nothing gets lost on the way.
async function rebuilding() {
	const rebuild = require("../src/brain/rebuild"), boot = require.resolve("tiddlywiki/boot/boot.js"), now = require("tiddlywiki/package.json").version, place = path.join(dir, "rebuild"), old = path.join(place, "Old wiki.html");
	const plugin = {title: "$:/plugins/me/thing", type: "application/json", "plugin-type": "plugin", version: "0.1.0", name: "Thing", text: JSON.stringify({tiddlers: {"$:/plugins/me/thing/run.js": {title: "$:/plugins/me/thing/run.js", type: "application/javascript", "module-type": "startup", text: "global.pluginOfAWikiHasRun = true;"}, "$:/plugins/me/thing/text": {title: "$:/plugins/me/thing/text", text: "from the plugin"}}})};
	const mine = {
		"Größe / 100%: <b>\"x\"</b>": {text: "line\nline </script> <!-- & ü €\n\n", tags: "[[a b]] c", "my-field": " spaces "}, "con": {text: "a name Windows does not like"}, "CON": {text: "and the same in capitals"},
		"run.js": {text: "global.wikiHasRun = true;", type: "application/javascript", "module-type": "startup"}, "$:/DefaultTiddlers": {text: "[[Mine]]"}, "Draft of 'Mine'": {text: "draft", "draft.of": "Mine", "draft.title": "Mine"},
		"picture": {text: "", type: "image/png", _canonical_uri: "pictures/p%201.png"}, "shown": {text: "[img width=20 [Title|pictures/p 1.png]] [img[picture]] [img[https://example.com/x.png]]"}, "gone": {text: "", type: "image/png", _canonical_uri: "pictures/nothing.png"},
		"data": {text: "iVBORw0KGgo=", type: "image/png"}, "$:/state/x": {text: "open"}
	};
	fs.mkdirSync(path.join(place, "pictures"), {recursive: true});
	fs.writeFileSync(path.join(place, "pictures", "p 1.png"), "PNG");
	const start = read(fs.readFileSync(path.join(__dirname, "fixtures", "tw5-5.1.22.html"), "utf8")), all = new Map(start.tiddlers).set(plugin.title, plugin);
	for(const [title, fields] of Object.entries(mine)) { all.set(title, Object.assign({title}, fields)); }
	fs.writeFileSync(old, start.build(all));
	const before = fs.readFileSync(old), pick = (map, titles) => Object.fromEntries(titles.map(t => { const {title, bag, revision, created, modified, ...rest} = map.get(t) || {title: "missing"}; if(!rest.text) { delete rest.text; } return [t, rest]; }));

	const made = await rebuild.update({file: old, boot}), updated = read(made.text).tiddlers, titles = Object.keys(mine).filter(t => t !== "$:/state/x");
	assert.deepEqual([made.from, made.to, made.plugins.sort()], ["5.1.22", now, ["snowwhite", "vanilla"]]);
	assert.deepEqual(pick(updated, titles), pick(all, titles));
	assert.equal(updated.get("$:/core").version, now);
	assert.deepEqual(JSON.parse(updated.get(plugin.title).text), JSON.parse(plugin.text));
	assert.ok(!global.wikiHasRun && !global.pluginOfAWikiHasRun, "nothing in the wiki has run");
	assert.ok(fs.readFileSync(old).equals(before));
	fs.writeFileSync(path.join(place, "New.html"), made.text);
	await assert.rejects(rebuild.update({file: path.join(place, "New.html"), boot}), /already has TiddlyWiki/);
	assert.deepEqual(files.versionOf(path.join(place, "New.html")), {kind: "tw5", version: now});

	const dest = path.join(place, "Folder"), folder = await rebuild.toFolder({file: old, dest, boot}), info = JSON.parse(fs.readFileSync(path.join(dest, "tiddlywiki.info"), "utf8"));
	assert.equal(folder.path, dest);
	assert.match(folder.note, /1 picture or other file is now in the folder/);
	assert.match(folder.note, /1 tiddler shows a file that could not/);
	assert.deepEqual([info.plugins, info.themes], [["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], ["tiddlywiki/snowwhite", "tiddlywiki/vanilla"]]);
	assert.equal(fs.readFileSync(path.join(dest, "files", "pictures", "p 1.png"), "utf8"), "PNG");
	assert.ok(fs.existsSync(path.join(dest, "plugins", "thing", "plugin.info")));
	assert.deepEqual(fs.readdirSync(place).sort(), ["Folder", "New.html", "Old wiki.html", "pictures"], "nothing half made is left");
	await assert.rejects(rebuild.toFolder({file: old, dest, boot}), /already exists/);

	fs.mkdirSync(path.join(place, "back"));
	const file = await rebuild.toFile({folder: dest, dest: path.join(place, "back", "Again"), boot, write: writeWiki}), again = read(fs.readFileSync(file.path, "utf8")).tiddlers, moved = ["picture", "shown"], same = titles.filter(t => !moved.includes(t));
	assert.equal(file.path, path.join(place, "back", "Again.html"));
	assert.deepEqual(pick(again, same), pick(all, same));
	assert.equal(again.get("picture")._canonical_uri, "files/pictures/p%201.png");
	assert.equal(again.get("shown").text, "[img width=20 [Title|files/pictures/p%201.png]] [img[picture]] [img[https://example.com/x.png]]");
	assert.ok(fs.existsSync(path.join(place, "back", "files", "pictures", "p 1.png")));
	assert.ok(again.has(plugin.title) && !again.has("$:/plugins/tiddlywiki/filesystem") && !again.has("$:/plugins/tiddlywiki/tiddlyweb"));
	assert.ok(!global.wikiHasRun && !global.pluginOfAWikiHasRun, "nothing in the wiki has run");
	await assert.rejects(rebuild.toFile({folder: dest, dest: file.path, boot, write: writeWiki}), /already exists/);
}

// What a sync has written into the file of an open wiki, for its page
async function arrives() {
	const file = path.join(dir, "arrives.html"), wiki = {id: "arrives", path: file, url: "wikifile://" + file, kind: "tw5"}, options = {settings: () => ({noBackups: [], backupPath: "", own: {}}), tell() {}, data: path.join(dir, "arrives")};
	const keeper = require("../src/brain/keeper")(options), outside = texts => fs.writeFileSync(file, json(texts)), titles = news => news && [news.set.map(t => t.title + "=" + t.text), news.remove];
	outside({A: "a", B: "b", C: "c"});
	keeper.loaded(wiki);
	const {guard} = wiki;
	outside({A: "a 2", C: "c", D: "d"});
	assert.deepEqual(titles(await keeper.news(wiki)), [["A=a 2", "D=d"], ["B"]]);
	assert.equal(await keeper.news(wiki), await keeper.news(wiki), "looked at once");
	assert.equal(keeper.took(wiki), true);
	assert.deepEqual([guard.changed(), textsOf(guard.copy), titles(await keeper.news(wiki))], [false, {A: "a 2", C: "c", D: "d"}, [[], []]]);
	// The page has not been given the second change
	outside({A: "a 3", C: "c", D: "d"});
	await keeper.news(wiki);
	outside({A: "a 3", C: "c 3", D: "d"});
	assert.equal(keeper.took(wiki), false, "there is more");
	assert.deepEqual(titles(await keeper.news(wiki)), [["C=c 3"], []]);
	assert.equal(keeper.took(wiki), true);
	// The page has saved before that was known here
	outside({A: "a 4", C: "c 3", D: "d"});
	await keeper.news(wiki);
	assert.equal(keeper.save(wiki, file, json({A: "a 4", C: "c 3", D: "d", E: "mine"})), true);
	keeper.took(wiki);
	assert.deepEqual([textsOf(guard.copy).E, textsOf(file).E, guard.changed()], ["mine", "mine", false], "the later one counts");
	// After a save that has brought both together, the page gets what it does not have
	outside({A: "a 4", C: "there", D: "d", E: "mine"});
	assert.equal(keeper.save(wiki, file, json({A: "a 5", C: "c 3", D: "d", E: "mine"})), true);
	assert.deepEqual([guard.stale, titles(await keeper.news(wiki))], [true, [["C=there"], []]]);
	assert.deepEqual([keeper.took(wiki), guard.stale], [true, false]);
	assert.equal(keeper.save(wiki, file, json({A: "a 6", C: "there", D: "d", E: "mine"})), true);
	assert.deepEqual([wiki.taken, textsOf(file).C], [[], "there"]);
	// Only by loading it again
	for(const more of [{"$:/SiteTitle": "x"}, {"$:/plugins/x": "x"}]) {
		outside(Object.assign({A: "a 7"}, more));
		assert.equal(await keeper.news(wiki), null);
	}
	keeper.loaded(wiki);
	fs.writeFileSync(file, "<pre id=\"encryptedStoreArea\" type=\"text/plain\" style=\"display:none;\">{secret}</pre>");
	assert.equal(await keeper.news(wiki), null);
	guard.close();
	assert.deepEqual(fs.readdirSync(path.dirname(guard.copy)), []);
	await require("../src/brain/helper").settled();
}

function saveGuard() {
	for(const [kind, make] of [["tw5", json], ["classic", div]]) {
		const own = path.join(dir, "guard-" + kind + ".html"), copy = path.join(dir, "open", kind), options = {backups: false}, outside = texts => fs.writeFileSync(own, make(texts));
		outside({A: "a", B: "b", C: "c </div> & \"x\" \\n"});
		const g = new Guard(own, kind, copy);
		assert.equal(g.save(own, make({A: "a1", B: "b", C: "c"}), options), true);
		assert.ok(!g.stale && !g.taken.length && !fs.existsSync(own + "_backup"), "an ordinary save is an ordinary save");
		fs.utimesSync(own, new Date(), new Date(Date.now() - 5000));
		assert.equal(g.changed(), false, "only touched");
		// Both sides have changed different tiddlers
		outside({A: "a1", B: "b2 <there> & \"q\"", D: "new there"});
		assert.equal(g.changed(), true);
		assert.equal(g.save(own, make({A: "a3", B: "b", C: "c", E: "new here"}), options), true);
		assert.deepEqual(textsOf(own), {A: "a3", B: "b2 <there> & \"q\"", D: "new there", E: "new here"});
		assert.deepEqual(g.taken.sort(), ["B", "C", "D"]);
		assert.equal(fs.readdirSync(own + "_backup").length, 1, "their version is kept");
		// The page still does not know any of that, and saves again
		assert.equal(g.save(own, make({A: "a4", B: "b", C: "c", E: "new here"}), options), true);
		assert.deepEqual(textsOf(own), {A: "a4", B: "b2 <there> & \"q\"", D: "new there", E: "new here"});
		// The same tiddler on both sides
		outside({A: "a there", B: "b there", E: "new here"});
		const before = fs.readFileSync(own);
		assert.match(g.save(own, make({A: "a here", B: "b here", C: "c", E: "new here"}), options), /2 tiddlers have/);
		assert.deepEqual(g.conflict.rows.map(r => [r.title, r.mine.text, r.theirs.text]).sort(), [["A", "a here", "a there"], ["B", "b here", "b there"]]);
		assert.ok(fs.readFileSync(own).equals(before), "nothing is written before the user has decided");
		g.decide({A: "mine", B: "theirs"});
		assert.equal(g.save(own, make({A: "a here!", B: "b here", C: "c", E: "new here"}), options), true);
		assert.deepEqual(textsOf(own), {A: "a here!", B: "b there", E: "new here"});
		g.loaded();
		assert.ok(!g.stale);
		// Something whose tiddlers can not be seen
		fs.writeFileSync(own, "<pre id=\"encryptedStoreArea\" type=\"text/plain\" style=\"display:none;\">{secret}</pre>");
		assert.match(g.save(own, make({A: "mine"}), options), /which version to keep/);
		assert.ok(g.conflict.whole);
		const beside = g.keepBeside();
		assert.deepEqual([path.basename(beside), textsOf(beside)], ["guard-" + kind + " 2.html", {A: "mine"}]);
		g.decide({whole: "mine"});
		assert.equal(g.save(own, make({A: "mine"}), options), true);
		assert.deepEqual(textsOf(own), {A: "mine"});
		g.close();
		assert.deepEqual(fs.readdirSync(path.join(dir, "open")), []);
	}
	// An upgrade by the other side survives a save by this one, and where the reader was is not a conflict
	const b = json({A: "a", "$:/StoryList": "1"}), t = json({A: "a", "$:/StoryList": "2"}).replace("<body", "<!-- upgraded --><body"), m = json({A: "b", "$:/StoryList": "3"}), both = merge(b, t, m);
	assert.ok(both.text.includes("<!-- upgraded -->") && read(both.text).tiddlers.get("A").text === "b" && read(both.text).tiddlers.get("$:/StoryList").text === "3");
}

function timeMachine() {
	for(const [name, make] of [["json", json], ["div", div]]) {
		const folder = path.join(dir, "history", name), many = Object.fromEntries(Array.from({length: 300}, (_, i) => ["T" + i, "text " + i + " <b> \"&\\ " + "x".repeat(500)])), texts = [];
		let h = new History(folder);
		texts.push(make(many), make(Object.assign({}, many, {T7: "changed", New: "new"})), make(Object.assign({}, many, {T7: "changed again", T8: undefined})));
		texts.forEach((t, i) => assert.equal(h.add(t, 1000 + i), true));
		assert.equal(h.add(texts[2]), false, "the same again is not a version");
		h = new History(folder);
		texts.forEach((t, i) => assert.equal(h.text(i), t));
		assert.ok(fs.statSync(path.join(folder, "pieces")).size < texts[0].length, "three versions take less than one");
		assert.deepEqual(h.list().slice(1).map(v => [v.changed, v.added, v.deleted]), [[["T7"], ["New"], []], [["T7", "T8"], [], ["New"]]]);
		assert.deepEqual([h.tiddler(0, "T7").text, h.tiddler(1, "T7").text, h.tiddler(2, "New")], [many.T7, "changed", null]);
		assert.deepEqual(h.of("New").map(v => v.fields && v.fields.text), ["new", null]);
		// The power goes while a version is being written
		fs.appendFileSync(path.join(folder, "pieces"), "half a block");
		fs.appendFileSync(path.join(folder, "index"), "{\"time\":5,\"si");
		h = new History(folder);
		assert.equal(h.add(make({A: "after"}), 9), true);
		h = new History(folder);
		assert.deepEqual([h.versions.length, h.text(3), h.text(0)], [4, make({A: "after"}), texts[0]]);
		if(name === "div") {
			assert.equal(h.add(div({A: "mine"}), 10), true);
			assert.equal(h.tiddler(4, "A").text, "mine", "not the shadow of the same name");
		}
	}
	// Thinning
	const HOUR = 3600000, now = 1000 * 24 * HOUR, times = [];
	for(let t = now - 60 * 24 * HOUR; t <= now; t += HOUR / 4) { times.push(t); }
	const left = keep(times, now).map(i => times[i]);
	assert.ok(left.filter(t => now - t < 48 * HOUR).length === 192 && left.length < 1000 && left.includes(times[times.length - 1]));
	const h = new History(path.join(dir, "history", "thin"));
	for(let i = 0; i < 30; i++) { h.add(json({A: "v" + i}), now - (60 * 24 - i) * HOUR / 6 * 6 + i); }
	const thin = h.thin(now, 20);
	assert.ok(thin.versions.length < 5 && thin.tiddler(thin.versions.length - 1, "A").text === "v29");
	assert.deepEqual(fs.readdirSync(path.join(dir, "history")).sort(), ["div", "json", "thin"]);
	// A folder wiki that was only closed and opened again
	assert.equal(JSON.stringify(inOrder({title: "Leaf", text: "green", modified: "1"})), JSON.stringify(inOrder({title: "Leaf", modified: "1", text: "green"})));
	assert.equal(titleOf(JSON.stringify(inOrder({title: "Leaf", text: "\"title\":\"no\"", subtitle: "x"}))), "Leaf");
}
// As TiddlyWiki itself would write it, and still the way to the same file
for(const name of ["RUNNER~1", "a [b] ^c^ {d}", "50% ü & b+c, d;e='f' (g)!", "x@y$z", "日本"].concat(posix ? ["a|b\"<c>*", "back\\slash", "q?u#e"] : [])) {
	const at = path.join(dir, name, "wiki.html"), url = files.fileUrl(at);
	assert.equal(require("url").fileURLToPath(url), at);
	assert.equal(new URL(url).pathname.split("/").slice(-2)[0], encodeURI(name).replace("?", "%3F").replace("#", "%23"), name);
}
// Something that can not be deleted right now is no reason to stop
if(posix && process.getuid() !== 0) {
	const held = path.join(dir, "held");
	fs.mkdirSync(held);
	fs.writeFileSync(path.join(held, "copy"), "x");
	fs.chmodSync(held, 0o500);
	assert.throws(() => fs.rmSync(path.join(held, "copy"), {force: true}));
	files.tidy(path.join(held, "copy"));
	fs.chmodSync(held, 0o700);
	files.tidy(held);
	assert.ok(!fs.existsSync(held));
}
// New wikis, which never take the place of something
const {create} = require("../src/brain/wikis"), blank = path.join(__dirname, "..", "resources", "empty.html"), full = path.join(dir, "full"), bare = path.join(dir, "bare");
assert.equal(create(path.join(dir, "new"), "file", blank), path.join(dir, "new.html"));
assert.equal(fs.readFileSync(path.join(dir, "new.html"), "utf8"), EMPTY);
assert.throws(() => create(path.join(dir, "new.html"), "file", blank), /already exists/);
for(const f of [full, bare]) { fs.mkdirSync(f); }
fs.writeFileSync(path.join(full, "letter.txt"), "precious");
assert.throws(() => create(full, "folder"), /already exists/);
assert.deepEqual(fs.readdirSync(full), ["letter.txt"]);
assert.throws(() => create(path.join(dir, "new.html"), "folder"), /already exists/);
assert.equal(create(bare, "folder"), bare);
assert.equal(files.inspect(bare).kind, "folder");
const reset = () => fs.writeFileSync(file, "old"), left = () => fs.readdirSync(dir).filter(n => n.endsWith(".tdsave"));
// Plugins, themes and languages: what is there, what is in a wiki, and putting some in and taking others out
async function plugins() {
	const library = require("../src/brain/library"), boot = require.resolve("tiddlywiki/boot/boot.js"), now = require("tiddlywiki/package.json").version, place = path.join(dir, "library"), at = (...p) => path.join(place, ...p);
	const put = (file, text) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, typeof text === "string" ? text : JSON.stringify(text)); }, names = Object.keys(process.env).filter(n => /^TIDDLYWIKI_/.test(n)), before = Object.fromEntries(names.map(n => [n, process.env[n]]));
	const info = (name, version, more) => Object.assign({title: "$:/plugins/me/" + name, name, description: "About " + name, version}, more);
	put(at("given", "me", "tool", "plugin.info"), info("tool", "1.3", {dependents: ["$:/plugins/me/base", "$:/plugins/me/nowhere"]}));
	put(at("given", "me", "tool", "a.tid"), "title: $:/plugins/me/tool/a\n\n</script> new & ü");
	put(at("given", "me", "base", "plugin.info"), info("base", "0.1.0"));
	put(at("given", "me", "part", "plugin.info"), info("part", "0.1.0", {"parent-plugin": "$:/plugins/me/tool"}));
	put(at("given", "me", "broken", "plugin.info"), "{");
	put(at("given", "node_modules", "me", "no", "plugin.info"), info("no", "1"));
	// The same plugin twice: the newer one is what a file gets. A folder wiki can only name the first.
	put(at("chosen", "me", "base", "plugin.info"), info("base", "0.2.0"));
	put(at("themes", "me", "dark", "plugin.info"), {title: "$:/themes/me/dark", name: "Dark", "plugin-type": "theme", version: "1.0.0", dependents: []});
	put(at("languages", "xx-XX", "plugin.info"), {title: "$:/languages/xx-XX", name: "xx-XX", description: "Xish", "plugin-type": "language"});
	put(at("editions", "start", "tiddlywiki.info"), "{\n  \"description\": \"To begin with\",\n  \"plugins\": [\"me/tool\"],\n  \"includeWikis\": [\"../other\"]\n}\n");
	put(at("editions", "start", "tiddlers", "Hello.tid"), "title: Hello\n\nWorld");
	put(at("editions", "start", ".git", "x"), "x");
	try {
		for(const n of names) { delete process.env[n]; }
		process.env.TIDDLYWIKI_PLUGIN_PATH = at("given");
		process.env.TIDDLYWIKI_EDITION_PATH = at("editions");
		assert.equal(library.use({}), false, "nothing is chosen yet");
		assert.equal(library.use({picked: {plugins: [at("chosen"), "relative", 5, at("given")], themes: [at("themes")], languages: at("languages")}}), true);
		assert.equal(library.use({picked: {plugins: [at("chosen")], themes: [at("themes")], languages: [at("languages")]}}), false, "the same again");
		assert.equal(process.env.TIDDLYWIKI_PLUGIN_PATH, [at("given"), at("chosen")].join(path.delimiter), "what was given comes first");
		assert.deepEqual(library.folders().map(f => [f.kind, path.basename(f.path), f.variable]), [["plugins", "given", "TIDDLYWIKI_PLUGIN_PATH"], ["plugins", "chosen", ""], ["themes", "themes", ""], ["languages", "languages", ""], ["editions", "editions", "TIDDLYWIKI_EDITION_PATH"]]);
		assert.deepEqual([library.look("plugins", at("given")), library.look("plugins", at("nothing")), library.look("editions", at("editions"))], [{there: true, found: 4}, {there: false, found: 0}, {there: true, found: 1}]);
		assert.deepEqual(library.editions(), [{name: "start", path: at("editions", "start"), text: "To begin with"}]);

		// Files, with the TiddlyWiki of every time
		const wanted = ["$:/plugins/me/part", "$:/plugins/tiddlywiki/markdown", "$:/themes/me/dark", "$:/languages/de-DE", "$:/languages/xx-XX"], file = at("wiki.html"), item = (list, title) => list.items.find(i => i.title === title);
		const olds = ["5.1.0", "5.1.11", "5.1.17", "5.1.22", "5.1.23", "5.2.7", "5.3.6"].map(v => [v, path.join(__dirname, "fixtures", "tw5-" + v + ".html")]);
		for(const [version, from] of [...olds, [now, path.join(__dirname, "..", "resources", "empty.html")]]) {
			const start = read(fs.readFileSync(from, "utf8")), all = new Map(start.tiddlers).set("Mine", {title: "Mine", text: "</script> <b>& ü"}).set("$:/plugins/me/base", {title: "$:/plugins/me/base", type: "application/json", "plugin-type": "plugin", version: "0.1", text: "{\"tiddlers\":{}}"});
			fs.writeFileSync(file, start.build(all));
			const list = await library.forWiki({path: file, folder: false, boot}), base = item(list, "$:/plugins/me/base");
			assert.equal(list.version, version);
			assert.equal(list.older, version !== now, version);
			assert.deepEqual([base.there, base.version, base.newer, base.fixed], ["0.1", "0.2.0", true, false], version);
			assert.ok(list.items.length > 90 && !item(list, "$:/plugins/tiddlywiki/tiddlyweb") && !item(list, "$:/plugins/tiddlywiki/tiddlydesktop-x") && !item(list, "$:/plugins/me/no"), version);
			assert.deepEqual(["$:/languages/de-DE", "$:/languages/xx-XX", "$:/themes/me/dark"].map(t => item(list, t)).map(i => [i.section, i.there, i.core]), [["languages", "", true], ["languages", "", false], ["themes", "", false]]);
			assert.deepEqual(["$:/languages/xx-XX", "$:/themes/me/dark"].map(t => item(list, t).label), ["Xish", "Dark"]);
			assert.deepEqual(item(list, "$:/plugins/me/tool").needs, ["$:/plugins/me/base"], "only what is there");
			assert.equal(list.updates, list.items.filter(i => i.newer).length);

			fs.writeFileSync(file, (await library.inFile({file, boot, add: wanted.concat("$:/plugins/me/base")})).text);
			const made = read(fs.readFileSync(file, "utf8")).tiddlers, again = await library.forWiki({path: file, folder: false, boot});
			for(const title of wanted.concat("$:/plugins/me/tool")) { assert.equal(item(again, title).there, item(again, title).version, version + ": " + title); }
			assert.equal(made.get("$:/plugins/me/base").version, "0.2.0", version + ": the older one is replaced");
			assert.equal(JSON.parse(made.get("$:/plugins/me/tool").text).tiddlers["$:/plugins/me/tool/a"].text, "</script> new & ü");
			for(const [title, fields] of all) { if(title !== "$:/plugins/me/base") { assert.deepEqual(made.get(title), fields, version + ": " + title); } }
			fs.writeFileSync(file, (await library.inFile({file, boot, remove: wanted.concat("$:/plugins/me/tool", "$:/plugins/me/base", "$:/core", "Mine")})).text);
			assert.equal(fs.readFileSync(file, "utf8"), start.build(new Map([...all].filter(([title]) => title !== "$:/plugins/me/base"))), version + ": without them it is what it was, to the byte. Neither the core nor a note can be taken out.");
		}
		await assert.rejects(library.inFile({file, boot, add: ["$:/plugins/me/none"]}), /me\/none/);
		await assert.rejects(library.forWiki({path: path.join(__dirname, "fixtures", "classic-2.10.2.html"), folder: false, boot}));

		// A folder wiki, with a plugin of its own in a tiddler, and one that is being written in it
		const folder = at("wiki"), infoFile = path.join(folder, "tiddlywiki.info"), INFO = "{\n    \"description\": \"Mine\",\n    \"plugins\": [\n        \"tiddlywiki/tiddlyweb\"\n    ],\n    \"mine\": {\n        \"a\": 1\n    }\n}\n";
		put(infoFile, INFO);
		put(path.join(folder, "tiddlers", "note.tid"), "title: Note\n\nText");
		put(path.join(folder, "tiddlers", "tool.json"), {title: "$:/plugins/me/tool", type: "application/json", "plugin-type": "plugin", version: "1.2.9", text: "{\"tiddlers\":{}}"});
		put(path.join(folder, "plugins", "part", "plugin.info"), info("part", "0.0.1"));
		const first = await library.forWiki({path: folder, folder: true, boot}), tool = item(first, "$:/plugins/me/tool"), part = item(first, "$:/plugins/me/part");
		assert.deepEqual([tool.there, tool.newer, tool.fixed, part.there, part.newer, part.fixed], ["1.2.9", true, false, "0.0.1", false, true]);
		assert.equal(item(first, "$:/plugins/me/base").version, "0.1.0", "the first is the one that can be named");
		assert.ok(!item(first, "$:/plugins/tiddlywiki/tiddlyweb") && item(first, "$:/plugins/tiddlywiki/filesystem"), "what it can not save without is only offered where it is missing");
		await library.inFolder({folder, boot, add: ["$:/plugins/me/tool", "$:/themes/me/dark", "$:/languages/de-DE"]});
		assert.equal(fs.readFileSync(infoFile, "utf8"), JSON.stringify({description: "Mine", plugins: ["tiddlywiki/tiddlyweb", "me/base"], mine: {a: 1}, themes: ["me/dark"], languages: ["de-DE"]}, null, 4) + "\n", "as the user has written it");
		const second = await library.forWiki({path: folder, folder: true, boot});
		assert.deepEqual(["$:/plugins/me/tool", "$:/plugins/me/base", "$:/themes/me/dark", "$:/languages/de-DE"].map(t => item(second, t).there), ["1.3", "0.1.0", "1.0.0", now]);
		await library.inFolder({folder, boot, remove: ["$:/plugins/me/tool", "$:/plugins/me/part", "$:/plugins/me/base", "$:/themes/me/dark", "$:/languages/de-DE", "Note"]});
		assert.deepEqual(JSON.parse(fs.readFileSync(infoFile, "utf8")), {description: "Mine", plugins: ["tiddlywiki/tiddlyweb"], mine: {a: 1}, themes: [], languages: []});
		assert.deepEqual([fs.readdirSync(path.join(folder, "tiddlers")), fs.existsSync(path.join(folder, "plugins", "part", "plugin.info"))], [["note.tid"], true], "the tiddler is gone, and nothing else");
		await assert.rejects(library.inFolder({folder: at("given"), boot}), /given/);

		// An edition becomes a folder that can save
		const dest = at("made");
		assert.equal((await library.folderFrom({edition: at("editions", "start"), dest})).path, dest);
		assert.equal(fs.readFileSync(path.join(dest, "tiddlywiki.info"), "utf8"), JSON.stringify({description: "To begin with", plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem", "me/tool"]}, null, 2) + "\n");
		assert.deepEqual([fs.readdirSync(dest).sort(), fs.existsSync(at("editions", "start", ".git")), fs.existsSync(dest + ".making")], [["tiddlers", "tiddlywiki.info"], true, false]);
		assert.throws(() => library.folderFrom({edition: at("editions", "start"), dest}), "a folder with something in it is not touched");
	} finally {
		library.use({picked: {}});
		for(const n of ["PLUGIN", "THEME", "LANGUAGE", "EDITION"].map(k => "TIDDLYWIKI_" + k + "_PATH")) { if(n in before) { process.env[n] = before[n]; } else { delete process.env[n]; } }
	}
}

// The list of an earlier TiddlyDesktop: where it is, and what is read from it
async function earlierList() {
	const {places, find, read, add} = require("../src/brain/earlier"), boot = require.resolve("tiddlywiki/boot/boot.js"), root = path.join(dir, "earlier"), at = (...p) => path.join(root, ...p), LIST = "user-config-tiddlywiki";
	const wiki = (folder, info, files = {}) => { fs.mkdirSync(path.join(folder, "tiddlers", "sub"), {recursive: true}); fs.writeFileSync(path.join(folder, "tiddlywiki.info"), typeof info === "string" ? info : JSON.stringify(info)); for(const [name, text] of Object.entries(files)) { fs.writeFileSync(path.join(folder, "tiddlers", name), text); } return folder; }, OF = {plugins: ["tiddlywiki/filesystem", "tiddlywiki/tiddlydesktop"]};
	assert.deepEqual(places({data: "d", custom: false, appData: at("config"), local: false}), [at("config", "TiddlyDesktop")]);
	assert.deepEqual(places({data: "d", custom: false, appData: at("Roaming"), local: at("Local")}), [at("Roaming", "TiddlyDesktop"), at("Local", "TiddlyDesktop")]);
	assert.deepEqual(places({data: "d", custom: true, appData: at("config"), local: at("Local")}), ["d"], "a folder of its own for the data has nothing to do with the usual one");
	const own = at("config", "TiddlyDesktop-X"), look = (...folders) => find(folders, own);
	assert.equal(look(at("nowhere")), null);
	// Where 0.0.22 has been seen to put it, on Linux and on Windows, and where the first ones did
	for(const inside of [["linux", "Default", LIST], ["windows", "User Data", "Default", LIST], ["first", LIST]]) { assert.equal(look(at("nowhere"), at(inside[0])), null); const made = wiki(at(...inside), OF); assert.equal(look(at("nowhere"), at(inside[0])), made); }
	assert.equal(look(at("linux", "Default", LIST)), at("linux", "Default", LIST), "the folder itself");
	wiki(path.join(own, LIST), OF);
	assert.equal(look(own), null, "not our own");
	if(posix) { fs.symlinkSync(own, at("alias")); assert.equal(look(at("alias")), null, "not our own by another name either"); }
	const both = wiki(path.join(own, "Default", LIST), OF);
	assert.equal(look(own), both, "one that had the same folder for its data");
	for(const [name, info] of [["another", {plugins: ["tiddlywiki/filesystem"]}], ["damaged", "{"], ["odd", "null"], ["bare", "{}"]]) { wiki(at(name, LIST), info); assert.equal(look(at(name)), null, name); }

	const C = "$:/TiddlyDesktop/Config/", svg = "<svg/>", from = wiki(at("full", LIST), {plugins: ["tiddlywiki/filesystem", "tiddlywiki/tiddlydesktop", "me/tool"], themes: ["tiddlywiki/vanilla", "tiddlywiki/centralised"], languages: ["de-DE", "xx-XX"]}, {
		"a.tid": "title: wikifile:///a ü.html\ntags: wikilist wikifile\nmodified: 20240101120000000\n\n", "sub/b.tid": "title: wikifolder:///b\ntags: [[a b]] wikilist\n\n", "c.tid": "title: not one\ntags: [[a wikilist]]\n\nText",
		"d.png": Buffer.from("PNG"), "d.png.meta": "title: " + C + "favicon/wikifile:///a ü.html\ntype: image/png\n", "e.tid": "title: " + C + "favicon/none\ntype: \n\nfavicon.ico", "f.tid": "title: " + C + "favicon/svg\ntype: image/svg+xml\n\n" + Buffer.from(svg).toString("base64"), "g.tid": "title: " + C + "favicon/text\ntype: image/svg+xml\n\n" + svg,
		"h.tid": "title: $:/StoryList\nlist: x\n\n", "i.tid": "title: $:/state/x\n\nx", "j.tid": "title: $:/temp/x\n\nx", "k.tid": "title: $:/StoryListOfMine\n\nx", "l.js": "/*\\\ntitle: evil.js\ntype: application/javascript\nmodule-type: startup\n\\*/\nglobal.earlierHasRun = true;"
	});
	const {wikis, tiddlers, more, folder} = await read({folder: from, boot}), named = new Map(tiddlers.map(f => [f.title, f]));
	assert.equal(folder, from);
	assert.equal(wikis, 2);
	assert.deepEqual([...named.keys()].filter(t => !t.startsWith(C)).sort(), ["$:/StoryListOfMine", "evil.js", "not one", "wikifile:///a ü.html", "wikifolder:///b"]);
	assert.equal(named.get("wikifile:///a ü.html").modified, "20240101120000000");
	assert.deepEqual([...named].filter(([t]) => t.startsWith(C)).map(([t, f]) => [t.slice(C.length + 8), f.text]).sort(), [["svg", svg], ["text", svg], ["wikifile:///a ü.html", Buffer.from("PNG").toString("base64")]]);
	assert.equal(global.earlierHasRun, undefined, "nothing in it runs");
	assert.deepEqual(more, {plugins: ["me/tool"], themes: ["tiddlywiki/centralised"], languages: ["xx-XX"]});
	assert.deepEqual([(await read({folder: at("first", LIST), boot})).wikis, fs.existsSync(at("first", LIST, "tiddlers"))], [0, true]);
	fs.rmSync(at("first", LIST, "tiddlers"), {recursive: true});
	assert.equal((await read({folder: at("first", LIST), boot})).wikis, 0, "without any tiddlers");
	const info = () => JSON.parse(fs.readFileSync(path.join(own, LIST, "tiddlywiki.info"), "utf8"));
	assert.equal(add(own, {plugins: [], themes: [], languages: []}), false);
	assert.deepEqual(info(), OF);
	assert.equal(add(own, more), true);
	assert.deepEqual(info(), {plugins: [...OF.plugins, "me/tool"], themes: ["tiddlywiki/centralised"], languages: ["xx-XX"]});
	assert.equal(add(own, more), false, "it is there already");
}

// The program on a USB stick, which is found somewhere else on each computer
// What the install.sh for Linux gets to know about the firewall
function firewall() {
	const {networks, portOf, active, lines} = require("../src/firewall"), {usualPort} = require("../src/brain/wire"), i = (address, netmask, bits, more) => Object.assign({address, netmask, cidr: address + "/" + bits, family: "IPv4", internal: false}, more);
	const nets = networks({lo: [i("127.0.0.1", "255.0.0.0", 8, {internal: true})], wlan0: [i("192.168.7.9", "255.255.255.0", 24), {address: "fe80::1", family: "IPv6"}], eth0: [i("192.168.7.10", "255.255.255.0", 24)], eth1: [i("10.1.2.3", "255.255.252.0", 22)],
		docker0: [i("172.17.0.1", "255.255.0.0", 16)], tun0: [i("10.8.0.2", "255.255.255.255", 32)], ppp0: [i("84.1.2.3", "255.255.255.0", 24)]});
	assert.deepEqual(nets, [{name: "wlan0", net: "192.168.7.0/24"}, {name: "eth1", net: "10.1.0.0/22"}]);
	const data = path.join(dir, "firewall"), kept = path.join(data, "sync", "devices.json"), usual = usualPort(data);
	assert(usual >= 21000 && usual < 30000 && usualPort(data + path.sep) === usual && portOf(data) === usual);
	fs.mkdirSync(path.dirname(kept), {recursive: true});
	fs.writeFileSync(kept, JSON.stringify({port: 0, hub: {port: 23456}}));
	assert.equal(portOf(data), usual, "that of another computer is not ours");
	fs.writeFileSync(kept, JSON.stringify({port: 26000}));
	assert.equal(portOf(data), 26000);
	const which = (ufw, ...running) => active({read: () => { if(ufw === null) { throw new Error("no such file"); } return ufw; }, runs: name => running.includes(name)});
	assert.deepEqual([which("# ENABLED=yes\nENABLED=yes\n"), which("# ENABLED=yes\nENABLED=no\n"), which("ENABLED=no", "firewalld", "nftables"), which(null, "nftables"), which(null)], ["ufw", "", "firewalld", "other", ""]);
	assert.deepEqual(lines("ufw", 26000, nets.slice(0, 1)), ["name ufw", "port 26000", "network 192.168.7.0/24", "open sudo ufw allow from 192.168.7.0/24 to any port 26000", "close sudo ufw delete allow from 192.168.7.0/24 to any port 26000"]);
	const wall = lines("firewalld", 26000, [{net: "10.1.0.0/22", zone: "home"}]);
	assert(wall.length === 11 && wall[4] === "open sudo firewall-cmd -q --permanent --zone=home --add-rich-rule='rule family=\"ipv4\" source address=\"10.1.0.0/22\" port port=\"26000\" protocol=\"tcp\" accept'", wall[4]);
	assert.deepEqual([lines("", 26000, nets).slice(0, 2), lines("other", 26000, []), lines("ufw", 26000, [])], [["port 26000", "network 192.168.7.0/24"], ["name other", "port 26000"], ["name ufw", "port 26000"]]);
}
function stick() {
	assert.deepEqual(require("../src/brain/earlier").places({data: "d", appData: "a", portable: true}), [path.join("a", "TiddlyDesktop-X"), path.join("a", "TiddlyDesktop")]);
	const {folder, moves, inText, arrive} = require("../src/portable"), {createHash} = require("crypto"), idOf = target => createHash("sha256").update(target).digest("hex").slice(0, 16);
	// As on Windows, wherever this runs
	const there = new Set(["F:\\My wikis\\a ü.html", "F:\\My wikis\\İ b.html", "F:\\TD\\c.html", "F:\\My"]), found = [];
	const windows = (was, now) => { const change = moves(was, now, {sep: "\\", windows: true, exists: p => there.has(p)}); return text => inText(text, change, (from, to) => found.push([from, to])); };
	const f = windows("E:\\TD", "F:\\TD");
	assert.equal(f("title: wikifile://E:\\My wikis\\a ü.html\ntags: wikilist"), "title: wikifile://F:\\My wikis\\a ü.html\ntags: wikilist");
	assert.deepEqual(found, [["E:\\My wikis\\a ü.html", "F:\\My wikis\\a ü.html"]]);
	assert.equal(f("list: İ [[wikifile://e:\\My wikis\\İ b.html]] wikifile://E:\\TD\\c.html x"), "list: İ [[wikifile://F:\\My wikis\\İ b.html]] wikifile://F:\\TD\\c.html x");
	assert.equal(f("wikifile://C:\\My wikis\\a ü.html"), "wikifile://C:\\My wikis\\a ü.html", "not on the stick");
	assert.equal(f("wikifile://E:\\Other\\a.html"), "wikifile://E:\\Other\\a.html", "nothing is there");
	assert.equal(f("[[wikifile://E:\\TD\\gone.html]]"), "[[wikifile://F:\\TD\\gone.html]]", "in the folder of the program all the same");
	there.add("E:\\TD\\left.html");
	assert.equal(f("[[wikifile://E:\\TD\\left.html]]"), "[[wikifile://E:\\TD\\left.html]]", "it has not come along");
	assert.equal(f("NOTE:\\My wikis\\a ü.html"), "NOTE:\\My wikis\\a ü.html");
	there.add("F:\\TD\\x.html").add("F:\\x.html");
	assert.equal(windows("E:\\", "F:\\")("wikifile://E:\\x.html"), "wikifile://F:\\x.html", "the program lies on the stick itself");
	assert.equal(windows("E:\\", "F:\\TD")("wikifile://E:\\x.html"), "wikifile://F:\\TD\\x.html");
	assert.equal(windows("E:\\TD", "F:\\")("wikifile://E:\\TD\\x.html"), "wikifile://F:\\x.html");
	// And with everything the program keeps
	const place = path.join(dir, "stick"), one = path.join(place, "E", "TiddlyDesktop"), two = path.join(place, "F", "TiddlyDesktop"), at = root => [path.join(root, "data"), path.join(root, "in it.html"), path.join(root, "..", "beside ü.html")], [data, inside, beside] = at(one);
	fs.mkdirSync(one, {recursive: true});
	assert.equal(folder(one), null, "without the folder it is like any other");
	for(const sub of ["user-config-tiddlywiki/tiddlers", "history/" + idOf(beside), "pictures", "sync", "Partitions/wiki-" + idOf(beside)]) { fs.mkdirSync(path.join(data, sub), {recursive: true}); }
	assert.equal(folder(one), data);
	assert.deepEqual(fs.readdirSync(data).includes("probe.tmp"), false);
	const elsewhere = path.join(dir, "on the computer.html"), tid = path.join("user-config-tiddlywiki", "tiddlers", "wikilist.tid"), listed = files => "title: List\nlist: " + files.map(f => "[[wikifile://" + f + "]]").join(" ") + "\n\n" + files[0];
	for(const wiki of [inside, beside, elsewhere]) { fs.writeFileSync(wiki, "x"); }
	fs.writeFileSync(path.join(data, tid), listed([beside, inside, elsewhere]));
	fs.writeFileSync(path.join(data, "state.json"), JSON.stringify({bounds: {["wikifile://" + beside]: {x: 1}}, passwords: {[inside]: "p"}, settings: {backupPath: elsewhere, atStart: [{path: beside}]}}));
	fs.writeFileSync(path.join(data, "sync", "folders.json"), JSON.stringify([beside]));
	fs.writeFileSync(path.join(data, "sync", "list-" + idOf(beside) + ".json"), "{}");
	fs.writeFileSync(path.join(data, "pictures", idOf(inside) + ".jpg"), "picture");
	fs.writeFileSync(path.join(data, "wiki-list.ghost.html"), beside);
	arrive(data);
	assert.equal(fs.readFileSync(path.join(data, tid), "utf8"), listed([beside, inside, elsewhere]), "the first start changes nothing");
	fs.renameSync(path.join(place, "E"), path.join(place, "F"));
	const [data2, inside2, beside2] = at(two), json = name => JSON.parse(fs.readFileSync(path.join(data2, name), "utf8")), has = (...name) => fs.existsSync(path.join(data2, ...name));
	arrive(data2);
	assert.equal(fs.readFileSync(path.join(data2, tid), "utf8"), listed([beside2, inside2, elsewhere]));
	assert.deepEqual(json("state.json"), {bounds: {["wikifile://" + beside2]: {x: 1}}, passwords: {[inside2]: "p"}, settings: {backupPath: elsewhere, atStart: [{path: beside2}]}});
	assert.deepEqual(json("sync/folders.json"), [beside2]);
	assert(has("history", idOf(beside2)) && has("Partitions", "wiki-" + idOf(beside2)) && has("pictures", idOf(inside2) + ".jpg") && has("sync", "list-" + idOf(beside2) + ".json"), "what is named after a path");
	assert(!has("history", idOf(beside)) && !has("wiki-list.ghost.html"));
	assert.equal(json("place.json").program, two);
}

// One of several tiddlers in a file is changed or deleted. TiddlyWiki deletes the file then, and the others have to be somewhere else by that time
async function several() {
	const {FolderServer} = require("../src/brain/folder-server"), bootPath = require.resolve("tiddlywiki/boot/boot.js"), home = path.join(dir, "several"), titles = ["One", "Two", "Three"], patience = +process.env.TD_PATIENCE || 1;
	const list = odd => titles.map((title, i) => Object.assign({title, text: "Text of " + title}, odd.includes(i) ? {note: "with a space at the end "} : {})), retain = {"retain-original-tiddler-path": true}, json = {"ext.tid": "title: $:/config/FileSystemExtensions\n\n[!is[system]then[.json]]"};
	const kinds = {plain: [[]], odd: [[0, 1, 2]], kept: [[], retain], "kept, odd": [[0, 1, 2], retain], "kept, one odd": [[1], retain], "kept, the first odd": [[0], retain], "kept, json for all": [[], retain, json], "one name for all": [[], {}, {"path.tid": "title: $:/config/FileSystemPaths\n\n[!is[system]then[all]]"}]};
	const texts = folder => { const $tw = require(bootPath).TiddlyWiki(); $tw.boot.argv = [folder]; $tw.boot.boot(); return titles.map(title => $tw.wiki.getTiddlerText(title, "-")).join(); };
	await Promise.all(Object.entries(kinds).flatMap(([name, [odd, config, more]]) => ["PUT", "DELETE"].map(async method => {
		const folder = path.join(home, name + " " + method), tiddlers = path.join(folder, "tiddlers"), [first] = list(odd), want = (method === "PUT" ? "changed" : "-") + ",Text of Two,Text of Three";
		fs.mkdirSync(tiddlers, {recursive: true});
		fs.writeFileSync(path.join(folder, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: [], config}));
		for(const [file, text] of Object.entries(Object.assign({"several.json": JSON.stringify(list(odd))}, more))) { fs.writeFileSync(path.join(tiddlers, file), text); }
		const server = new FolderServer(folder, {bootPath, data: path.join(home, "data"), keep: false}), body = method === "PUT" ? JSON.stringify({title: "One", text: "changed", fields: first.note ? {note: first.note} : {}}) : undefined;
		assert.equal((await server.handle(new Request("http://wiki/" + (body ? "recipes" : "bags") + "/default/tiddlers/One", {method, headers: {"x-requested-with": "TiddlyWiki", "content-type": "application/json"}, body}))).status, 204);
		for(let i = 0; i < 40 * patience && (fs.existsSync(path.join(tiddlers, "several.json")) || texts(folder) !== want); i++) { await new Promise(done => setTimeout(done, 100)); }
		await server.stop();
		assert.equal(texts(folder), want, name + ", " + method);
	})));
}

// Tiddlers that a wiki folder takes from other folders: may it write there, and what if not?
async function elsewhere() {
	const {FolderServer} = require("../src/brain/folder-server"), {contains} = files, bootPath = require.resolve("tiddlywiki/boot/boot.js"), home = path.join(fs.realpathSync(dir), "elsewhere"), data = path.join(home, "data"), patience = +process.env.TD_PATIENCE || 1;
	const until = async f => { for(let i = 0; i < 100 * patience; i++) { if(f()) { return true; } await new Promise(done => setTimeout(done, 50)); } return false; }, read = file => { try { return fs.readFileSync(file, "utf8"); } catch(e) { return ""; } };
	const ask = (server, method, title, text) => server.handle(new Request("http://wiki/" + (method === "DELETE" ? "bags" : "recipes") + "/default/tiddlers/" + title, {method, headers: {"x-requested-with": "TiddlyWiki", "content-type": "application/json"}, body: text && JSON.stringify({title, text})}));
	const textOf = async(server, title) => { const r = await ask(server, "GET", title); return r.ok ? JSON.parse(await r.text()).text : null; };
	const kinds = {
		included: (wiki, other) => ({info: {includeWikis: ["../" + path.basename(other)]}, asks: [other]}),
		// "far" comes after "One.tid", so TiddlyWiki alone would read the old one last
		files: (wiki, other) => ({far: {directories: [{path: other + "/tiddlers", filesRegExp: ".*\\.tid$", isTiddlerFile: true, isEditableFile: true, fields: {}}]}, asks: [path.join(other, "tiddlers")]}),
		// TiddlyWiki reads only what this names, so it would never see a file beside it
		only: (wiki, other) => ({near: {directories: [{path: other + "/tiddlers", filesRegExp: ".*\\.tid$", isTiddlerFile: true, isEditableFile: true, fields: {}}]}, info: {config: {"default-tiddler-location": "../" + path.basename(other) + "/tiddlers"}}, asks: [path.join(other, "tiddlers")], needed: true}),
		// The same, but with a folder in the wiki for its own
		both: (wiki, other) => ({near: {directories: [{path: other + "/tiddlers", filesRegExp: ".*\\.tid$", isTiddlerFile: true, isEditableFile: true, fields: {}}, {path: "own", isTiddlerFile: true, isEditableFile: true, fields: {}}]}, info: {config: {"default-tiddler-location": "tiddlers/own"}}, asks: [path.join(other, "tiddlers")], place: "own"}),
		private: (wiki, other) => ({info: {includeWikis: ["../data/" + path.basename(other)]}, asks: null, other: path.join(data, path.basename(other))})
	};
	await Promise.all(Object.keys(kinds).flatMap(kind => [true, false].map(async allowed => {
		const name = kind + " " + allowed, wiki = path.join(home, name), {info, far, near, needed, place = "", asks, other = path.join(home, "other " + name)} = kinds[kind](wiki, path.join(home, "other " + name)), own = path.join(wiki, "tiddlers", place), theirs = title => path.join(other, "tiddlers", title + ".tid"), basics = {plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: []};
		for(const folder of [own, path.join(other, "tiddlers", "deep"), data]) { fs.mkdirSync(folder, {recursive: true}); }
		fs.writeFileSync(path.join(wiki, "tiddlywiki.info"), JSON.stringify(Object.assign({}, basics, info)));
		fs.writeFileSync(path.join(other, "tiddlywiki.info"), JSON.stringify(basics));
		for(const title of ["One", "Two"]) { fs.writeFileSync(theirs(title), "title: " + title + "\n\nold"); }
		if(near) { fs.writeFileSync(path.join(wiki, "tiddlers", "tiddlywiki.files"), JSON.stringify(near)); }
		if(far) { fs.mkdirSync(path.join(own, "far")); fs.writeFileSync(path.join(own, "far", "tiddlywiki.files"), JSON.stringify(far)); }
		const asked = [], start = outside => new FolderServer(wiki, {bootPath, data, keep: false, outside, onOutside: async folders => { asked.push(folders); return allowed; }}), server = start([]);
		if(needed && !allowed) {
			await assert.rejects(server.start(), e => e.message.includes(asks[0]));
			await assert.rejects(server.start(), e => e.message.includes(asks[0]));
			assert.equal(asked.length, 2, "whoever loads the page again is asked again");
			return;
		}
		assert.equal((await ask(server, "PUT", "One", "new")).status, 204);
		assert.equal((await ask(server, "DELETE", "Two")).status, 204);
		// In the order of their titles, this one comes after the one that may be refused
		assert.equal((await ask(server, "PUT", "Zebra", "mine")).status, 204);
		assert.deepEqual(asked, asks ? [asks] : [], name + ": asked once, about the right folder");
		const yes = allowed && !!asks;
		assert(await until(() => /new$/.test(read(yes ? theirs("One") : path.join(own, "One.tid"))) && /mine$/.test(read(needed ? theirs("Zebra") : path.join(own, "Zebra.tid"))) && fs.existsSync(theirs("Two")) !== yes), name + ": " + fs.readdirSync(own) + " and " + fs.readdirSync(path.join(other, "tiddlers")));
		assert.equal(/old$/.test(read(theirs("One"))), !yes, name);
		const before = Date.now();
		await server.stop();
		assert(Date.now() - before < 5000 * patience, "nothing holds up the end");
		assert.deepEqual(server.outside, yes ? asks : []);
		const again = start(server.outside);
		assert.deepEqual([await textOf(again, "One"), await textOf(again, "Two"), await textOf(again, "Zebra")], ["new", yes ? null : "old", "mine"], name + ", opened again");
		assert.equal(asked.length, !asks ? 0 : yes ? 1 : 2);
		await again.stop();
		assert(!contains(data, wiki));
	})));
	// Taken back in the settings, while the wiki is open
	{
		const {State} = require("../src/brain/state"), wiki = path.join(home, "taken"), other = path.join(home, "taken from"), third = path.join(home, "third"), state = new State(path.join(home, "taken.json")), told = [], asked = [];
		for(const place of [wiki, other, third]) { fs.mkdirSync(path.join(place, "tiddlers"), {recursive: true}); fs.writeFileSync(path.join(place, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: [], includeWikis: place === wiki ? ["../taken from", "../third"] : []})); if(place !== wiki) { fs.writeFileSync(path.join(place, "tiddlers", "x.tid"), "title: " + (place === other ? "One" : "Three") + "\n\nold"); } }
		// Without this one, nothing would come from there any more in the end, and nobody would have to be asked
		fs.writeFileSync(path.join(other, "tiddlers", "y.tid"), "title: Four\n\nold");
		const start = () => new FolderServer(wiki, {bootPath, data, keep: false, outside: state.data.outside[wiki], onOutside: async(folders, names) => { asked.push(folders); state.letOut(wiki, names.concat(folders)); return true; }}), at = place => read(path.join(place, "tiddlers", "x.tid"));
		let server = start();
		const {allowed, "take-back": takeBack} = require("../src/brain/permissions")(state, event => told.push(event), folder => folder === wiki ? server : undefined);
		await ask(server, "PUT", "One", "first");
		state.grant(wiki, path.join(home, "shown") + path.sep);
		for(const name of ["a.png", "b.png"]) { state.grant(wiki, path.join(home, name)); }
		assert.deepEqual(allowed(["wikifolder://" + wiki]), [{wiki, url: "wikifolder://" + wiki, Save: [other, third], Show: [path.join(home, "shown") + path.sep], files: 2, password: false}]);
		// What was accepted a moment before is still written there
		await ask(server, "PUT", "One", "second");
		const {child} = server;
		await takeBack(wiki, "Save", other);
		assert(child.exitCode !== null && told.length === 1, "it is said to be taken back when it is");
		await ask(server, "PUT", "Three", "still");
		assert(/second$/.test(at(other)), at(other));
		await ask(server, "PUT", "One", "kept");
		assert(await until(() => /kept$/.test(read(path.join(wiki, "tiddlers", "One.tid"))) && /still$/.test(at(third))), "one is taken back, the other is not");
		assert(/second$/.test(at(other)) && asked.length === 1, "nobody is asked while it is open");
		await server.stop();
		server = start();
		assert.equal(await textOf(server, "One"), "kept");
		assert.deepEqual([asked.length, asked[1]], [2, [other]], "but when it is opened again");
		await server.stop();
		await takeBack(wiki, "Show", path.join(home, "shown") + path.sep);
		assert.deepEqual([allowed([])[0].Show, allowed([])[0].files, allowed([])[0].url], [[], 2, ""]);
		await takeBack(wiki, "Files", "");
		for(const folder of [other, third]) { await takeBack(wiki, "Save", folder); }
		assert.deepEqual([allowed([]), state.data.outside, state.data.granted, told.length], [[], {}, {}, 5]);
		state.flush();
	}
	// One that has no place of its own goes on as it is until it is closed
	{
		const wiki = path.join(home, "only true"), other = path.join(home, "other only true", "tiddlers"), server = new FolderServer(wiki, {bootPath, data, keep: false, outside: [other]});
		await server.start();
		await server.takeBack([]);
		await ask(server, "PUT", "One", "goes on");
		assert(await until(() => /goes on$/.test(read(path.join(other, "One.tid")))), "nothing is lost");
		await server.stop();
	}
	if(!posix) { return; }
	// The name of a link says nothing about where it leads
	const wiki = path.join(home, "linked"), link = path.join(home, "Harmless"), places = ["first", "second"].map(name => path.join(home, name)), asked = [];
	for(const place of [wiki, ...places]) { fs.mkdirSync(path.join(place, "tiddlers"), {recursive: true}); fs.writeFileSync(path.join(place, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: [], includeWikis: place === wiki ? ["../Harmless"] : []})); if(place !== wiki) { fs.writeFileSync(path.join(place, "tiddlers", "One.tid"), "title: One\n\nold"); } }
	fs.symlinkSync(places[0], link);
	const start = (outside, yes) => new FolderServer(wiki, {bootPath, data, keep: false, outside, onOutside: async(folders, names) => { asked.push([folders, names]); return yes; }}), one = place => read(path.join(place, "tiddlers", "One.tid"));
	let server = start([], true);
	await ask(server, "PUT", "One", "new");
	assert(await until(() => /new$/.test(one(places[0]))), "through a link that is allowed");
	await server.stop();
	assert.deepEqual([asked, server.outside], [[[[places[0]], [link]]], [link, places[0]]]);
	fs.unlinkSync(link);
	fs.symlinkSync(places[1], link);
	server = start(server.outside, false);
	await ask(server, "PUT", "One", "newer");
	assert(await until(() => /newer$/.test(one(wiki))), "the link leads elsewhere by now");
	await server.stop();
	assert(/old$/.test(one(places[1])) && asked.length === 2 && asked[1][0][0] === places[1]);
	fs.unlinkSync(link);
	fs.symlinkSync(data, link);
	fs.mkdirSync(path.join(data, "tiddlers"), {recursive: true});
	fs.writeFileSync(path.join(data, "tiddlywiki.info"), "{}");
	fs.writeFileSync(path.join(data, "tiddlers", "One.tid"), "title: Theirs\n\nold");
	server = start([], true);
	await server.start();
	await server.stop();
	assert.equal(asked.length, 2, "what the program keeps for itself is never asked about");
}

// The same for files with several tiddlers in them, which other wikis may use as well: they stay, with all the others in them
async function shared() {
	const {FolderServer} = require("../src/brain/folder-server"), bootPath = require.resolve("tiddlywiki/boot/boot.js"), home = path.join(fs.realpathSync(dir), "shared"), data = path.join(home, "data"), patience = +process.env.TD_PATIENCE || 1;
	const until = async f => { for(let i = 0; i < 100 * patience; i++) { if(f()) { return true; } await new Promise(done => setTimeout(done, 50)); } return false; }, basics = {plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: []}, titles = ["One", "Two", "Three"];
	const ask = (server, method, title, text) => server.handle(new Request("http://wiki/" + (method === "DELETE" ? "bags" : "recipes") + "/default/tiddlers/" + title, {method, headers: {"x-requested-with": "TiddlyWiki", "content-type": "application/json"}, body: text && JSON.stringify({title, text})}));
	const files = {"list.json": JSON.stringify(titles.map(title => ({title, text: "old", note: "ends with a space "})), null, 4), "list.multids": "title: \n\n" + titles.map(title => title + ": old").join("\n") + "\n", "alone.json": JSON.stringify([{title: "One", text: "old"}])};
	const named = other => ({directories: [{path: other + "/tiddlers", isTiddlerFile: true, isEditableFile: true, fields: {}}]});
	// "locked": the user allows it, but the file is write-protected
	await Promise.all(Object.keys(files).flatMap(file => ["included", "named"].flatMap(how => [true, false, ...(posix && file === "list.json" ? ["locked"] : [])].map(async answer => {
		const allowed = answer === true, name = [file, how, answer].join(" "), wiki = path.join(home, name), other = path.join(home, "other " + name), own = path.join(wiki, "tiddlers"), theirs = path.join(other, "tiddlers", file), yes = allowed && file.endsWith(".json"), all = file === "alone.json" ? ["One"] : titles;
		for(const folder of [path.join(own, "far"), path.dirname(theirs)]) { fs.mkdirSync(folder, {recursive: true}); }
		fs.writeFileSync(path.join(wiki, "tiddlywiki.info"), JSON.stringify(Object.assign({}, basics, how === "included" ? {includeWikis: ["../other " + name]} : {})));
		fs.writeFileSync(path.join(other, "tiddlywiki.info"), JSON.stringify(basics));
		fs.writeFileSync(theirs, files[file]);
		if(answer === "locked") { fs.chmodSync(theirs, 0o444); }
		if(how === "named") { fs.writeFileSync(path.join(own, "far", "tiddlywiki.files"), JSON.stringify(named(other))); }
		const start = () => new FolderServer(wiki, {bootPath, data, keep: false, onOutside: async() => !!answer}), then = async want => {
			const server = start(), got = await Promise.all(titles.map(async title => { const r = await ask(server, "GET", title); return r.ok ? JSON.parse(await r.text()).text : null; }));
			await server.stop();
			assert.deepEqual(got, want.map((text, i) => all.includes(titles[i]) ? text : null), name);
		};
		let server = start();
		await ask(server, "PUT", "One", "new");
		assert(await until(() => yes ? fs.readFileSync(theirs, "utf8").includes('"new"') : fs.existsSync(path.join(own, "One.tid"))), name);
		const before = Date.now();
		await server.stop();
		assert(Date.now() - before < 5000 * patience, name + ": nothing holds up the end");
		assert.equal(fs.readdirSync(own).filter(one => !/^(?:far|\$__StoryList\.tid|One\.tid)$/.test(one)).join(), "", name);
		if(yes) { assert(!fs.existsSync(path.join(own, "One.tid")), name); } else { assert.equal(fs.readFileSync(theirs, "utf8"), files[file], name); }
		await then(["new", "old", "old"]);
		if(all.length === 1) { return; }
		server = start();
		await ask(server, "DELETE", "Two");
		if(yes) { assert(await until(() => !fs.readFileSync(theirs, "utf8").includes('"Two"')), name); }
		await server.stop();
		await then(["new", yes ? null : "old", "old"]);
		if(yes) { assert.deepEqual(JSON.parse(fs.readFileSync(theirs, "utf8"))[1], JSON.parse(files[file])[2], "nobody has touched this one"); }
	}))));
}

// Files that somebody brings into a wiki folder, and the kinds that a field for files accepts
async function attachments() {
	const {take} = require("../src/brain/attachments"), {filters} = require("../src/pick"), wiki = path.join(dir, "book ü"), store = path.join(wiki, "files"), put = (name, text) => { const f = path.join(dir, "from", ...name.split("/")); fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, text); return f; };
	fs.mkdirSync(wiki);
	// At the same time, as when several are dropped at once
	const all = await Promise.all([put("a/x.png", "one"), put("b/x.png", "two"), put("c/x.png", "one"), put("a/y (1).png", "three")].map(f => take(wiki, f)));
	assert.deepEqual(all, ["files/x.png", "files/x%202.png", "files/x.png", "files/y%20(1).png"]);
	assert.deepEqual(fs.readdirSync(store).sort(), ["x 2.png", "x.png", "y (1).png"]);
	assert.deepEqual(["x.png", "x 2.png"].map(f => fs.readFileSync(path.join(store, f), "utf8")), ["one", "two"]);
	fs.mkdirSync(path.join(store, "deep"));
	fs.writeFileSync(path.join(store, "deep", "z#?.png".replace("?", posix ? "?" : "")), "four");
	assert.equal(await take(wiki, path.join(store, "deep", "z#?.png".replace("?", posix ? "?" : ""))), "files/deep/z%23" + (posix ? "%3F" : "") + ".png", "what is there already stays");
	await assert.rejects(take(wiki, path.join(dir, "from", "a")), /not a file/);
	await assert.rejects(take(wiki, path.join(dir, "from", "none.png")), /ENOENT/);
	if(posix) {
		assert.equal(await take(wiki, put("a/what: \"a|b\".png", "five")), "files/what_%20_a_b_.png", "a name that every system can have");
		// The folder may be a link to where somebody keeps the pictures
		const other = path.join(dir, "book 2"), pictures = path.join(dir, "from", "b");
		fs.mkdirSync(other);
		fs.symlinkSync(pictures, path.join(other, "files"));
		assert.equal(await take(other, path.join(pictures, "x.png")), "files/x.png");
		assert.deepEqual(fs.readdirSync(pictures), ["x.png"]);
	}
	assert(!fs.readdirSync(store).some(f => f.startsWith(".")), "nothing half done is left");
	assert.deepEqual(filters(""), []);
	assert.deepEqual(filters(".tid, .JSON")[0].extensions, ["tid", "json"]);
	assert(filters("image/*")[0].extensions.includes("png") && !filters("image/*")[0].extensions.includes("pdf"));
	assert.deepEqual(filters("application/pdf,application/x-nobody-knows"), [], "rather all files than too few");
}

// Web pages of a wiki: where they are written, and what never is. What is in them, e2e.js tests.
async function website() {
	const site = require("../src/brain/website"), {State} = require("../src/brain/state"), home = path.join(dir, "site ü"), file = path.join(home, "Küche.html"), url = "wikifile://" + file, folder = path.join(home, "Ordner"), at = "wikifolder://" + folder;
	fs.mkdirSync(path.join(folder, "tiddlers"), {recursive: true});
	for(const name of ["Küche.html", "Bild.png", "secret.txt", path.join("Ordner", "tiddlywiki.info")]) { fs.writeFileSync(path.join(home, name), name); }
	const state = new State(path.join(home, "state.json")), wikiAt = u => ({url: u, path: u.replace(/^wikif\w+:\/\//, ""), kind: u === at ? "folder" : "file"}), answers = site(state, wikiAt),
		page = (title, name, html = title) => ({title, name: name + ".html", html}), part = (pages, files = [], places = []) => ({pages, files, places}), read = (...way) => fs.readFileSync(path.join(...way), "utf8");
	const make = async(which, chosen, parts, all) => { const {names} = answers["website-start"](which, chosen, ""); for(const p of parts) { await answers["website-take"](which, p); } return Object.assign(await answers["website-end"](which, all), {names}); };
	const first = await make(url, "", [part([page("Eins", "eins", "<img src=\"td-place:0\"> <img alt=\"a > b\" src=\"td-place:1\"> <a href=\"td-place:2\">x</a>"), page("Zwei", "zwei")], [{name: "files/a.png", base64: "AAAA"}], ["Bild.png", "../outside.png", "secret.txt"]), part([page("", "index"), page("", "contents")])], 2),
		place = path.join(home, "Küche website");
	assert.deepEqual([first.folder, first.pages, first.left, first.names], [place, 2, ["../outside.png", "secret.txt"], {}]);
	assert.equal(read(place, "eins.html"), "<img src=\"files/Bild.png\">  <a>x</a>");
	assert.deepEqual(answers.websites([url, at]), [{folder: place, tag: ""}, null]);
	// The next time: the same place, the same names, and only what is different
	fs.writeFileSync(path.join(place, "mine.txt"), "mine");
	const second = await make(url, "", [part([page("Eins", "eins", "neu"), page("", "index"), page("", "contents")])], 1);
	assert.deepEqual([second.folder, second.pages, second.names, second.changed], [place, 1, {Eins: "eins", Zwei: "zwei"}, 4]);
	assert.deepEqual(fs.readdirSync(place).sort(), ["contents.html", "eins.html", "files", "index.html", "mine.txt", "tiddlydesktop-website.json"]);
	assert.deepEqual(fs.readdirSync(path.join(place, "files")), []);
	// Half a website is an error, and the whole one stays
	await assert.rejects(make(url, "", [part([page("Eins", "eins", "neu")])], 2), /before its website was ready/);
	assert.ok(fs.existsSync(path.join(place, "index.html")));
	// A name from a wiki leads nowhere else
	for(const name of ["../x.html", "..", "a/b.html", "files/../../x", "C:x", "a\\b", "/etc/x", ".htaccess", "files/.htaccess", "x.html.", "a\u0000b"]) {
		answers["website-start"](url, "", "");
		await assert.rejects(answers["website-take"](url, part([], [{name, base64: "AAAA"}])), /no name for a file/, name);
	}
	// Not even if the note in the folder says so
	const note = JSON.parse(read(place, "tiddlydesktop-website.json"));
	fs.writeFileSync(path.join(place, "tiddlydesktop-website.json"), JSON.stringify(Object.assign(note, {files: note.files.concat("../secret.txt", "../../state.json")})));
	await make(url, "", [part([page("Eins", "eins")])], 1);
	assert.ok(fs.existsSync(path.join(home, "secret.txt")));
	// Another folder: that one if it is empty, a new one in it if it is not, and one beside the website of another wiki
	const empty = path.join(home, "leer"), full = path.join(home, "voll");
	fs.mkdirSync(empty);
	fs.mkdirSync(full);
	fs.writeFileSync(path.join(full, "x"), "x");
	const one = [part([page("Eins", "eins")])], where = async(which, chosen) => (await make(which, chosen, one, 1)).folder;
	assert.equal(await where(url, empty), empty);
	assert.equal(await where(url, ""), empty);
	assert.equal(await where(url, full), path.join(full, "Küche website"));
	assert.equal(await where(at, empty), path.join(home, "Ordner website"));
	assert.equal(await where(at, empty), path.join(home, "Ordner website"));
	// Never in a wiki folder, whose server would take the pages for tiddlers
	assert.equal(await where(at, path.join(folder, "tiddlers")), path.join(home, "Ordner website"));
	fs.mkdirSync(path.join(home, "Neu website"));
	fs.writeFileSync(path.join(home, "Neu website", "x"), "x");
	fs.writeFileSync(path.join(home, "Neu.html"), "x");
	assert.equal(await where("wikifile://" + path.join(home, "Neu.html"), ""), path.join(home, "Neu website 2"));
	// Moved, or on another device: still the same website, unless there is another wiki with this name that has it
	const twin = path.join(home, "zwei", "Küche.html");
	fs.mkdirSync(path.dirname(twin));
	fs.writeFileSync(twin, "x");
	assert.equal(await where("wikifile://" + twin, full), path.join(full, "Küche website 2"));
	const moved = path.join(home, "umgezogen");
	fs.mkdirSync(moved);
	fs.renameSync(file, path.join(moved, "Küche.html"));
	fs.renameSync(path.join(full, "Küche website"), path.join(moved, "Küche website"));
	const there = await make("wikifile://" + path.join(moved, "Küche.html"), "", one, 1);
	assert.deepEqual([there.folder, there.names, there.changed], [path.join(moved, "Küche website"), {Eins: "eins"}, 0]);
	// Where nothing can be read, that is what the user is told
	await assert.rejects(where("wikifile://" + path.join(home, "secret.txt", "x.html"), ""), /ENOTDIR|EEXIST|ENOENT/); // Windows says it in another way
	state.flush();
}

(async() => {
try {
	// The old wikis that some of these read. On a new computer they are not there yet.
	await require("./fixtures")();
	reset();
	writeWiki(file, "new 日本");
	assert.equal(fs.readFileSync(file, "utf8"), "new 日本");
	assert.deepEqual(left(), []);
	assert.throws(() => writeWiki(file, ""));
	if(posix) {
		fs.chmodSync(file, 0o600);
		writeWiki(file, "private");
		assert.equal(fs.statSync(file).mode & 0o777, 0o600, "keeps permissions");
		const link = path.join(dir, "link.html");
		fs.symlinkSync(file, link);
		writeWiki(link, "through link");
		assert.ok(fs.lstatSync(link).isSymbolicLink(), "the link is still a link");
		assert.equal(fs.readFileSync(file, "utf8"), "through link");
	}
	{
		// A second name for the same file, as people make for their backups, stays one
		reset();
		const other = path.join(dir, "second name.html"), full = Object.assign(new Error("ENOSPC: no space left"), {code: "ENOSPC"}), put = fs.writeSync;
		fs.linkSync(file, other);
		for(const text of ["longer than before ü", "short"]) {
			writeWiki(file, text);
			assert.deepEqual([fs.readFileSync(file, "utf8"), fs.readFileSync(other, "utf8"), fs.statSync(file).nlink], [text, text, 2]);
		}
		let calls = 0;
		fs.writeSync = (fd, bytes, from, length, at) => { if(calls++ === 0) { return put(fd, bytes, from, 4, at); } if(calls === 2) { throw full; } return put(fd, bytes, from, length, at); };
		assert.throws(() => writeWiki(file, "much longer than the one before"), /ENOSPC/);
		fs.writeSync = put;
		assert.deepEqual([calls, fs.readFileSync(file, "utf8"), fs.readFileSync(other, "utf8")], [3, "short", "short"], "and a full disk does no harm there either");
		fs.unlinkSync(other);
		assert.deepEqual(left(), []);
	}
	// A disk that fills up half way must leave the old wiki whole
	reset();
	const write = fs.writeFileSync;
	fs.writeFileSync = target => { if(typeof target === "string") { write(target, ""); } throw Object.assign(new Error("ENOSPC: no space left"), {code: "ENOSPC"}); };
	const result = save({own: file, claimed: null, text: "new", kind: "tw5", backups: false});
	fs.writeFileSync = write;
	assert.match(result, /ENOSPC/);
	assert.equal(fs.readFileSync(file, "utf8"), "old", "a full disk does not harm the wiki");
	assert.deepEqual(left(), []);
	// Backups
	assert.equal(save({own: file, claimed: null, text: "one", kind: "tw5", backups: true}), true);
	assert.equal(fs.readFileSync(path.join(file + "_backup", fs.readdirSync(file + "_backup")[0]), "utf8"), "old");
	// Who may write where
	const own = path.join(dir, "w.html"), at = (...p) => path.join(dir, ...p);
	assert.equal(resolveTarget(own, at("..", "evil.html"), "tw5"), own);
	assert.equal(resolveTarget(own, at("backup", "w.2026.html"), "classic"), at("backup", "w.2026.html"));
	assert.equal(resolveTarget(own, at("..", "backups", "w.2026.html"), "classic"), at("..", "backups", "w.2026.html"));
	assert.equal(resolveTarget(own, at("..", "w.html"), "classic"), null);
	assert.equal(resolveTarget(own, at("..", "evil.html"), "classic"), null);
	assert.equal(resolveTarget(own, at("run.sh"), "classic"), null);
	{
		// What is there already and is another wiki stays as it is. What Classic writes itself does not.
		const folder = path.join(dir, "beside"), wiki = "<html><div id=\"storeArea\"></div></html>", mine = path.join(folder, "w.html");
		fs.mkdirSync(path.join(folder, "sub"), {recursive: true});
		for(const name of ["other.html", "sub/w.html", "w.html", "w.xml", "empty.html", "w.2026.html", "sub/w.old.html", "sub/empty.html"]) { fs.writeFileSync(path.join(folder, name), wiki); }
		for(const name of ["feed.xml", "page.html", "sub/page.html"]) { fs.writeFileSync(path.join(folder, name), "<rss/>"); }
		const may = name => resolveTarget(mine, path.join(folder, name), "classic") === path.join(folder, name);
		assert.deepEqual(["w.html", "w.xml", "empty.html", "w.2026.html", "sub/w.old.html", "page.html", "new.html", "new.xml", "sub/new.html"].filter(name => !may(name)), []);
		assert.deepEqual(["other.html", "sub/w.html", "sub", "feed.xml", "sub/new.xml", "sub/page.html", "sub/empty.html"].filter(may), []);
		// Outside of its folder, only new pages that are named after it
		fs.mkdirSync(path.join(dir, "away"));
		for(const name of ["w.old.html", "w.xml"]) { fs.writeFileSync(path.join(dir, "away", name), "x"); }
		assert.deepEqual(["w.old.html", "w.xml", "w.new.xml", "w.new.html", "new.html"].map(name => resolveTarget(mine, path.join(dir, "away", name), "classic") !== null), [false, false, false, true, false]);
		// No page of TiddlyWiki 5 makes a Classic wiki out of itself
		const before = fs.readFileSync(mine, "utf8"), disguised = "<html><div id=\"shadowArea\"></div><div id=\"storeArea\"></div></html>", {Guard} = require("../src/brain/guard");
		assert.match(save({own: mine, claimed: null, text: disguised, kind: "tw5", backups: false}), /may not write/);
		const guard = new Guard(mine, "tw5", path.join(folder, "open"));
		assert.match(guard.save(null, disguised, {backups: false}), /may not write/);
		guard.close();
		assert.equal(fs.readFileSync(mine, "utf8"), before);
		assert.equal(save({own: mine, claimed: null, text: disguised, kind: "classic", backups: false}), true);
		// Which kind: only what is really in the page counts, not what somebody has written
		assert.deepEqual([wiki, "<div id=shadowArea>", "<div title='x' id=\"shadowArea\">", "id=\"shadowArea\"", "&lt;div id=\"shadowArea\"&gt;<div id=\"storeArea\">"].map(files.kindIn), ["tw5", "classic", "classic", "tw5", "tw5"]);
		assert.deepEqual([wiki, "<div id=\"encryptedStoreArea\">", "<script class=\"tiddlywiki-tiddler-store\">", "id=\"storeArea\"", ""].map(files.isWiki), [true, true, true, false, false]);
	}
	assert.equal(files.inside(dir, "/../../etc/passwd"), null);
	assert.equal(files.inside(dir, "/%2e%2e/%2e%2e/etc/passwd"), null);
	assert.equal(files.inside(dir, "/a%20b.png"), at("a b.png"));
	// Backups where $:/TiddlyDesktop/BackupPath says
	reset();
	assert.equal(save({own: file, claimed: null, text: "two", kind: "tw5", backups: true, backupPath: "./b/$filename$/$&"}), true);
	assert.equal(fs.readdirSync(path.join(dir, "b", path.basename(file), "$&")).length, 1);
	// Addresses of the wiki list, on every system
	const folder = () => true, no = () => false;
	assert.deepEqual(parse("wikifile:///a/b c%#.html"), {type: "file", pathname: "/a/b c%#.html"});
	assert.deepEqual(parse("wikifile://C:\\a\\b.html", no, true), {type: "file", pathname: "C:\\a\\b.html"});
	assert.deepEqual(parse("file:///C:/a", folder, true), {type: "folder", pathname: "C:/a"});
	assert.deepEqual(parse("file://C:\\a", no, true), {type: "file", pathname: "C:\\a"});
	assert.deepEqual(parse("file:///a", no, false), {type: "file", pathname: "/a"});
	assert.deepEqual(parse("backstage://$:/TiddlyDesktop/Help"), {type: "backstage", tiddler: "$:/TiddlyDesktop/Help"});
	assert.equal(parse("javascript:alert(1)"), null);
	// Damaged state must not stop the program, and backups stay on
	fs.writeFileSync(path.join(dir, "state.json"), "{broken");
	assert.deepEqual(new State(path.join(dir, "state.json")).data.settings.noBackups, []);
	assert.ok(files.isMedia("/x/a.PNG") && files.isMedia("/x/a.pdf") && !files.isMedia("/etc/passwd") && !files.isMedia("/x/a.html") && !files.isMedia("/x/.env"));
	await translations();
	issues();
	limits();
	saveGuard();
	await arrives();
	timeMachine();
	await fromOutside();
	await versions();
	await renamed();
	await drafts();
	links();
	await suggestions();
	await attachments();
	versions();
	await rebuilding();
	await plugins();
	stick();
	firewall();
	await earlierList();
	await require("./sync")();
	await require("./wire")();
	await require("./devices")();
	await require("./devices").storm(3000, 7);
	await require("./folders")();
	await servers();
	await several();
	await elsewhere();
	await website();
	await shared();
	console.log("unit tests passed");
} finally {
	fs.rmSync(dir, {recursive: true, force: true});
}
})().catch(e => { console.error(e); process.exit(1); });
