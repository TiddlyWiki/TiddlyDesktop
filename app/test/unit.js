// The save engine on its own
"use strict";
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), {save, writeWiki, resolveTarget} = require("../src/brain/save"), files = require("../src/brain/files"), {parse} = require("../src/brain/address"), {State} = require("../src/brain/state");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "td-unit-")), file = path.join(dir, "wiki ü.html"), posix = process.platform !== "win32";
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
	console.log("unit tests passed");
} finally {
	fs.rmSync(dir, {recursive: true, force: true});
}
