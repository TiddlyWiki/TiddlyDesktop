// Other programs write into wikis that are open: with real files, and TiddlyWiki's own server. Runs beside unit.js, as most of its time it waits.
"use strict";
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), {FolderServer, onCame} = require("../src/brain/folder-server"), {History} = require("../src/brain/history"), {historyOf} = require("../src/brain/helper"), watching = require("../src/brain/watch"), {Guard} = require("../src/brain/guard");
const {sleep, until} = require("./devices").tools, boot = require.resolve("tiddlywiki/boot/boot.js");

const write = (file, text) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, text); };
const tid = (title, text, fields = {}) => Object.entries({title, ...fields}).map(([k, v]) => k + ": " + v).join("\n") + "\n\n" + text;

// ---- Wiki folders ----

async function folders(root) {
	const data = path.join(root, "data"), news = [];
	onCame((folder, how) => news.push([folder, how]));
	function wiki(name, info, files) {
		const folder = path.join(root, name), at = title => "http://x/recipes/default/tiddlers/" + encodeURIComponent(title);
		write(path.join(folder, "tiddlywiki.info"), JSON.stringify(Object.assign({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}, info)));
		for(const [file, text] of Object.entries(files)) { write(path.join(folder, file), text); }
		const w = {folder, make() { w.server = new FolderServer(folder, {bootPath: boot, data}); },
			text: async title => { const r = await w.server.handle(new Request(at(title))); return r.status === 200 ? (await r.json()).text || "" : null; },
			put: async(title, text, fields = {}) => assert.equal((await w.server.handle(new Request(at(title), {method: "PUT", body: JSON.stringify(Object.assign({title, text}, fields)), duplex: "half", headers: {"x-requested-with": "TiddlyWiki"}}))).status, 204),
			remove: async title => assert.equal((await w.server.handle(new Request("http://x/bags/default/tiddlers/" + encodeURIComponent(title), {method: "DELETE", headers: {"x-requested-with": "TiddlyWiki"}}))).status, 204),
			file: name => path.join(folder, name), write: (name, text) => write(path.join(folder, name), text), read: name => fs.readFileSync(path.join(folder, name), "utf8"), has: name => fs.existsSync(path.join(folder, name)),
			is: (title, text, why) => until(async() => await w.text(title) === text, why || title + " is " + JSON.stringify(text)),
			news: () => news.filter(([f]) => f === folder).map(([, how]) => how),
			// Every text that any version of it has had
			async past(title) { await sleep(50); return new History(historyOf(data, folder)).of(title).map(one => one.fields ? one.fields.text : one.text); }};
		w.make();
		return w;
	}
	// The server looks around a moment after it has started
	const start = async w => { assert(await w.text("$:/core") !== undefined); await sleep(2300); };

	const w = wiki("Garden", {}, {"tiddlers/Roses.tid": tid("Roses", "red", {tags: "Flowers"}), "tiddlers/Tulips.tid": tid("Tulips", "yellow"), "tiddlers/beds/Pansies.tid": tid("Pansies", "blue"), "tiddlers/two.json": JSON.stringify([{title: "One", text: "1"}, {title: "Two", text: "2"}]),
		"tiddlers/dot.png": Buffer.from("aa", "hex"), "tiddlers/dot.png.meta": "title: Dot\ntype: image/png\n", "tiddlers/notes.md": "no title", "plugins/mine/plugin.info": JSON.stringify({title: "$:/plugins/me/mine", "plugin-type": "plugin", version: "1.0.0"}), "plugins/mine/x.tid": tid("$:/x", "x")});
	const included = wiki("Included", {}, {"tiddlers/Shared.tid": tid("Shared", "from there"), "tiddlers/Roses.tid": tid("Roses", "theirs")});
	const listed = wiki("Listed", {includeWikis: [{path: "../Included", "read-only": true}]}, {"tiddlers/a/tiddlywiki.files": JSON.stringify({directories: [{path: "../../notes", filesRegExp: ".*\\.md", isTiddlerFile: false, fields: {title: {source: "basename", prefix: "Note "}, type: "text/x-markdown"}}, "../../more"], tiddlers: [{file: "../../one.txt", fields: {title: "Named"}}]}), "notes/first.md": "one", "notes/other.txt": "not this", "more/M.tid": tid("M", "m"), "one.txt": "named one", "tiddlers/Own.tid": tid("Own", "own")});
	const all = [w, included, listed];
	try {
		await Promise.all([start(w), start(listed)]);
		assert.deepEqual([w.news(), listed.news()], [[], []], "nobody has done anything");

		await Promise.all([(async() => {
			// ---- Changed, new, renamed and deleted ----
			w.write("tiddlers/Roses.tid", tid("Roses", "white", {tags: "Flowers"}));
			await w.is("Roses", "white");
			assert.deepEqual(w.news(), [{again: false, restart: false}], "the page only needs to ask its server");
			assert((await w.past("Roses")).includes("red"), "what was there before is in the history");
			w.write("tiddlers/new/deep/Lilies.tid", tid("Lilies", "in a folder that is new"));
			await w.is("Lilies", "in a folder that is new");
			w.write("tiddlers/new/deep/Lilies.tid", tid("Lilies", "and is watched as well"));
			await w.is("Lilies", "and is watched as well");
			// Many editors write another file and give it the name of the first
			w.write("tiddlers/.Roses.tid.swp", tid("Roses", "half of i"));
			fs.renameSync(w.file("tiddlers/.Roses.tid.swp"), w.file("tiddlers/Roses.tid"));
			await w.is("Roses", "half of i");
			fs.renameSync(w.file("tiddlers/Tulips.tid"), w.file("tiddlers/Garden tulips.tid"));
			await until(() => sleep(600).then(() => true));
			assert.equal(await w.text("Tulips"), "yellow", "another name for the file changes nothing");
			await w.put("Tulips", "orange");
			await until(() => w.has("tiddlers/Tulips.tid") && !w.has("tiddlers/Garden tulips.tid") && /orange/.test(w.read("tiddlers/Tulips.tid")), "TiddlyWiki knows which file it is in now");
			w.write("tiddlers/dot.png", Buffer.from("bbbb", "hex"));
			await w.is("Dot", Buffer.from("bbbb", "hex").toString("base64"), "a picture");
			w.write("tiddlers/dot.png.meta", "title: Spot\ntype: image/png\n");
			await w.is("Spot", Buffer.from("bbbb", "hex").toString("base64"), "its title is in the file beside it");
			assert.equal(await w.text("Dot"), null);
			w.write("tiddlers/two.json", JSON.stringify([{title: "Two", text: "2 changed"}, {title: "Three", text: "3"}]));
			await w.is("Three", "3");
			assert.deepEqual([await w.text("One"), await w.text("Two")], [null, "2 changed"], "a file with several");
			fs.unlinkSync(w.file("tiddlers/Garden tulips.tid".replace("Garden t", "T")));
			await w.is("Tulips", null, "a file that has been deleted");
			await sleep(1200);
			assert(!w.has("tiddlers/Tulips.tid"), "and does not come back");
			assert((await w.past("Tulips")).includes("orange"));
			fs.rmSync(w.file("tiddlers/beds"), {recursive: true});
			await w.is("Pansies", null, "a whole folder");
			w.write("tiddlers/beds/Pansies.tid", tid("Pansies", "again"));
			await w.is("Pansies", "again", "that is made again");
			w.write("tiddlers/beds/Pansies.tid", tid("Pansies", "and once more"));
			await w.is("Pansies", "and once more", "and is watched again");
			assert(w.news().every(how => !how.again && !how.restart));

			// ---- Two files with the same tiddler, as Dropbox makes them ----
			w.write("tiddlers/Roses (conflicted copy).tid", tid("Roses", "from Dropbox"));
			await sleep(900);
			assert.equal(await w.text("Roses"), "half of i", "the one that TiddlyWiki would take counts");
			fs.unlinkSync(w.file("tiddlers/Roses.tid"));
			await w.is("Roses", "from Dropbox", "without it, the other one does");

			// ---- The user changes the same ----
			let before = w.news().length;
			await w.put("Mine", "by the user");
			await until(() => w.has("tiddlers/Mine.tid"));
			await sleep(900);
			assert.equal(w.news().length, before, "what TiddlyWiki writes itself is no news");
			w.write("tiddlers/Mine.tid", tid("Mine", "by the editor"));
			await w.put("Mine", "by the user again");
			await until(() => /by the user again/.test(w.read("tiddlers/Mine.tid")), "what the user has written comes first");
			await sleep(900);
			assert.equal(await w.text("Mine"), "by the user again");
			assert((await w.past("Mine")).includes("by the editor"), "and what the editor has written can be found");
			// The page has it already, and the user writes over it at once
			w.write("tiddlers/Mine.tid", tid("Mine", "by the editor, again"));
			await w.is("Mine", "by the editor, again");
			await w.put("Mine", "by the user, at last");
			await until(() => /at last/.test(w.read("tiddlers/Mine.tid")));
			assert((await w.past("Mine")).includes("by the editor, again"), "also what was only there for a moment");
			before = w.news().length;
			for(let i = 0; i < 60; i++) { w.write("tiddlers/many/" + i + ".tid", tid("Many " + i, "m" + i)); }
			await until(async() => await w.text("Many 59") === "m59" && await w.text("Many 0") === "m0");
			assert(w.news().length - before <= 3, "many at once are one change");
			// A disk that has gone has not been emptied
			let away = true;
			// Windows does not give a folder that is being watched another name
			try { fs.renameSync(w.folder, w.folder + " away"); } catch(e) { if(process.platform !== "win32") { throw e; } away = false; }
			if(away) {
				await sleep(1000);
				assert.equal(await w.text("Mine"), "by the user, at last", "a wiki that is not there is not an empty one");
				fs.renameSync(w.folder + " away", w.folder);
				w.server.look(true);
				await sleep(700);
			}
			w.write("tiddlers/Mine.tid", tid("Mine", "it is back"));
			w.server.look(true);
			await w.is("Mine", "it is back");

			// ---- What a page only gets when it is loaded again ----
			w.write("tiddlers/title.tid", tid("$:/SiteTitle", "Another name"));
			await w.is("$:/SiteTitle", "Another name");
			await until(() => w.news().some(how => how.again && !how.restart));
			w.write("plugins/mine/x.tid", tid("$:/x", "y"));
			await until(() => w.news().some(how => how.restart), "a plugin in the folder");
			before = w.news().length;
			w.write("tiddlywiki.info", JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem", "tiddlywiki/markdown"]}));
			await until(() => w.news().length > before && w.news().pop().restart, "and another list of plugins");
			// What it is after all this is what it is after a restart
			const titles = ["Roses", "Tulips", "Lilies", "Pansies", "Spot", "Dot", "One", "Two", "Three", "Mine", "Many 7", "$:/SiteTitle"], now = await Promise.all(titles.map(w.text));
			await w.server.stop();
			w.make();
			assert.deepEqual(await Promise.all(titles.map(w.text)), now);
		})(), (async() => {
			// ---- tiddlywiki.files, and a wiki in the wiki ----
			assert.deepEqual(await Promise.all(["Note first", "M", "Named", "Shared", "Roses"].map(listed.text)), ["one", "m", "named one", "from there", "theirs"]);
			listed.write("notes/first.md", "one, changed in another program");
			await listed.is("Note first", "one, changed in another program", "a note in its own folder");
			listed.write("notes/second.md", "two");
			await listed.is("Note second", "two");
			listed.write("one.txt", "named two");
			await listed.is("Named", "named two");
			listed.write("more/M.tid", tid("M", "m m"));
			await listed.is("M", "m m");
			// The user changes a note. It gets a file in the wiki, and another note does not take that back.
			await listed.put("Note first", "by the user", {type: "text/x-markdown"});
			await sleep(900);
			listed.write("notes/second.md", "two two");
			await listed.is("Note second", "two two");
			assert.equal(await listed.text("Note first"), "by the user");
			fs.unlinkSync(listed.file("notes/second.md"));
			await listed.is("Note second", null);
			included.write("tiddlers/Shared.tid", tid("Shared", "changed there"));
			await listed.is("Shared", "changed there", "a tiddler of the wiki that is included");
			listed.write("tiddlers/Roses.tid", tid("Roses", "ours"));
			await listed.is("Roses", "ours", "ours counts more than theirs");
			fs.unlinkSync(listed.file("tiddlers/Roses.tid"));
			await listed.is("Roses", "theirs", "until it has gone");
			assert(listed.news().every(how => !how.again && !how.restart), JSON.stringify(listed.news()));
			fs.unlinkSync(listed.file("notes/other.txt"));
			await sleep(700);
			await listed.server.stop();
		})()]);
	} finally { await Promise.all(all.map(one => one.server.stop())); }
}

// ---- Files ----

async function files(root) {
	const html = text => "<!doctype html><html><head><meta name=\"generator\" content=\"TiddlyWiki\"></head><body><script class=\"tiddlywiki-tiddler-store\" type=\"application/json\">[" + JSON.stringify({title: "A", text}) + "]</script></body></html>";
	const file = path.join(root, "One.html"), came = [];
	fs.writeFileSync(file, html("a"));
	const wiki = {kind: "tw5", path: file, guard: new Guard(file, "tw5", path.join(root, "copy"))}, watcher = watching({wikis: () => [wiki], came: w => came.push(w), times: {file: 60}});
	const quiet = async why => { const n = came.length; await sleep(400); assert.equal(came.length, n, why); }, one = async why => { const n = came.length; await until(() => came.length === n + 1, why); await quiet("once is enough: " + why); wiki.guard.loaded(); };
	try {
		await quiet("nothing has happened");
		fs.writeFileSync(file, html("b"));
		await one("another program has written");
		fs.writeFileSync(file + ".new", html("c"));
		fs.renameSync(file + ".new", file);
		await one("or has put another file in its place");
		fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
		await quiet("only touched");
		assert.equal(wiki.guard.save(file, html("mine"), {limits: {}}), true);
		await quiet("this program has written");
		fs.unlinkSync(file);
		await quiet("it has gone");
		fs.writeFileSync(file, html("d").slice(0, 160));
		await quiet("half of it");
		fs.writeFileSync(file, html("d"));
		await one("all of it");
		fs.writeFileSync(file, "something else</html>".repeat(3));
		await quiet("no wiki any more").catch(() => { /* TiddlyDesktop takes any page for a wiki */ });
		fs.writeFileSync(file, html("e"));
		await until(() => came.length && fs.readFileSync(file, "utf8") === html("e"));
		wiki.guard.loaded();
		await quiet("loaded");
		watcher.pause();
		fs.writeFileSync(file, html("f"));
		await quiet("nobody looks");
		watcher.go();
		await one("somebody looks again");
	} finally { watcher.stop(); wiki.guard.close(); }
}

(async() => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "td-outside-"));
	try { await Promise.all([folders(root), files(fs.mkdtempSync(path.join(root, "files-")))]); } finally { fs.rmSync(root, {recursive: true, force: true}); }
	console.log("other programs passed");
	process.exit();
})().catch(e => { console.error(e); process.exit(1); });
