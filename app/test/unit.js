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
try {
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
	saveGuard();
	timeMachine();
	console.log("unit tests passed");
} finally {
	fs.rmSync(dir, {recursive: true, force: true});
}
