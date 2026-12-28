// Wiki folders and the files that wikis name, synced between several devices: with real folders, real connections, and TiddlyWiki's own server
"use strict";
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto"), {FolderServer, stopAll, release, isUp} = require("../src/brain/folder-server"), attachments = require("../src/brain/attachments"), foreign = require("../src/brain/foreign");
const {sleep, until, program, pair, core, PATIENCE} = require("./devices").tools, boot = require.resolve("tiddlywiki/boot/boot.js"), INFO = "$:/tiddlywiki.info";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const write = (file, text) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, text); };
const has = file => fs.existsSync(file);
const tid = (folder, title, text, fields = {}) => write(path.join(folder, "tiddlers", title + ".tid"), Object.entries({title, ...fields}).map(([k, v]) => k + ": " + v).join("\n") + "\n\n" + text);

// All tiddlers of two wikis, and which are not the same if some are not
// TiddlyWiki forgets an empty text
const full = t => t && Object.assign({text: ""}, t), equal = (a, b) => { for(const title of new Set([...Object.keys(a), ...Object.keys(b)])) { assert.deepEqual(full(a[title]), full(b[title]), title + ": " + JSON.stringify([a[title], b[title]]).slice(0, 600)); } };

// A window with this wiki, which does what its page does
function open(d, folder) {
	const server = new FolderServer(folder, {bootPath: boot, data: d.data}), at = title => "http://x/recipes/default/tiddlers/" + encodeURIComponent(title);
	return {server,
		put: async(title, text, fields = {}) => assert.equal((await server.handle(new Request(at(title), {method: "PUT", body: JSON.stringify(Object.assign({title, text}, fields)), duplex: "half", headers: {"x-requested-with": "TiddlyWiki"}}))).status, 204),
		remove: async title => assert.equal((await server.handle(new Request("http://x/bags/default/tiddlers/" + encodeURIComponent(title), {method: "DELETE", headers: {"x-requested-with": "TiddlyWiki"}}))).status, 204),
		text: async title => { const r = await server.handle(new Request(at(title))); return r.status === 200 ? (await r.json()).text || "" : null; },
		close: () => server.stop()};
}

module.exports = async() => {
	// ---- Where an address leads ----
	for(const [uri, kind, place] of [["pictures/cat.jpg", "file", "pictures/cat.jpg"], ["./a//b/../cat%20one.PNG?x#y", "file", "a/cat one.PNG"], ["a\\b.png", "file", "a/b.png"], ["../cat.jpg", "file", false], ["a/../../cat.jpg", "file", false], ["%2e%2e/cat.jpg", "file", false], ["/etc/cat.jpg", "file", false],
		["file:///home/x/cat.jpg", "file", false], ["C:\\x\\cat.jpg", "file", false], ["https://x.org/cat.jpg", "file", null], ["//x.org/cat.jpg", "file", null], ["\\\\server\\cat.jpg", "file", null], ["data:image/png;base64,AA", "file", null], ["page.html", "file", false], ["run.js", "file", false], ["tiddlywiki.info", "file", false],
		["cat.jpg\0.html", "file", false], ["files/cat.jpg", "folder", "files/cat.jpg"], ["/files/cat.jpg", "folder", "files/cat.jpg"], ["cat.jpg", "folder", false], ["files/../tiddlers/cat.jpg", "folder", false], [".", "file", false], ["", "file", false]]) { assert.strictEqual(attachments.placeOf(uri, kind), place, uri); }

	const root = fs.mkdtempSync(path.join(os.tmpdir(), "td-folders-")), [pc, phone] = ["pc", "phone"].map(name => program(root, name)), all = [pc, phone], windows = [];
	const known = (d, folder) => { d.list.set("wikifolder://" + folder, ""); d.report(); return folder; };
	const addFolder = (d, name, info, fill) => { const folder = path.join(d.docs, name); write(path.join(folder, "tiddlywiki.info"), JSON.stringify(Object.assign({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}, info), null, "\t")); fill(folder); return known(d, folder); };
	// What is in the wiki, as the next one to open it will find it: read from the disk by a TiddlyWiki that knows of nothing
	// Something may arrive between the two questions. Then it begins again, as the sync does.
	const inside = async(d, folder) => { const copy = d.keeper.folders.copyOf({path: folder}), read = async(tries = 10) => { try { return await copy.whole((await copy.list()).sum); } catch(e) { if(!e.changed || !tries) { throw e; } await sleep(50); return read(tries - 1); } }, {info, tiddlers} = JSON.parse(await read()); return Object.fromEntries([...tiddlers.map(t => [t.title, t]), [INFO, info]]); };
	const calm = () => until(() => all.every(d => d.links().every(l => !l.working && !l.fetching)), "it is calm");
	const anew = async(d, folder) => { await calm(); await release(folder); return inside(d, folder); };
	const linkAt = (d, target) => d.links().find(l => l.url.endsWith(target));
	const window = (d, folder) => { const w = open(d, folder); windows.push(w); return w; };
	try {
		const phoneId = await pair(pc, phone);

		// ---- A folder goes to a device that does not have it ----
		const garden = addFolder(pc, "Garden", {plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem", "tiddlywiki/markdown", "../../own/thing"], build: {index: ["--version"]}}, folder => {
			tid(folder, "Roses", "red", {tags: "Flowers [[Two words]]", created: "20260101120000000", modified: "20260102120000000", "a-field": "with text"});
			tid(folder, "Tulips", "yellow\n\n  and\ttabs \n");
			tid(folder, "Cat", "", {type: "image/jpeg", _canonical_uri: "files/pets/cat.jpg"});
			tid(folder, "Gone", "", {type: "image/jpeg", _canonical_uri: "file:///home/somebody/cat.jpg"});
			tid(folder, "Page", "", {type: "text/html", _canonical_uri: "files/page.html"});
			write(path.join(folder, "tiddlers", "sub", "dot.png"), PNG);
			write(path.join(folder, "tiddlers", "sub", "dot.png.meta"), "title: Dot\ntype: image/png\n");
			write(path.join(folder, "tiddlers", "two.json"), JSON.stringify([{title: "One", text: "1"}, {title: "Two: a/b?", text: "2", odd: " spaces "}]));
			write(path.join(folder, "plugins", "mine", "plugin.info"), JSON.stringify({title: "$:/plugins/me/mine", "plugin-type": "plugin", version: "1.0.0", description: "Mine"}));
			write(path.join(folder, "plugins", "mine", "x.tid"), "title: $:/plugins/me/mine/x\n\nfrom my plugin");
			write(path.join(folder, "files", "pets", "cat.jpg"), "a cat");
			write(path.join(folder, "files", "tax.pdf"), "nobody's business");
			write(path.join(folder, "files", "page.html"), "a page");
		});
		assert.deepEqual(await pc.ask("link", "wikifolder://" + garden, phoneId), []);
		const there = path.join(phone.docs, "Synced", "Garden");
		await until(() => phone.links().length === 1 && phone.links()[0].time, "the folder has arrived", 20000 * PATIENCE);
		assert.equal(phone.links()[0].url, "wikifolder://" + there);
		await until(() => has(path.join(there, "files", "pets", "cat.jpg")), "its picture");
		assert.equal(fs.readFileSync(path.join(there, "files", "pets", "cat.jpg"), "utf8"), "a cat");
		{
			const [a, b] = [await anew(pc, garden), await anew(phone, there)];
			equal(b, a);
			assert.deepEqual(Object.keys(a).sort(), ["$:/plugins/me/mine", INFO, "Cat", "Dot", "Gone", "One", "Page", "Roses", "Tulips", "Two: a/b?"]);
			assert.deepEqual([a.Roses.tags, a.Tulips.text, a["Two: a/b?"].odd, a.Dot.text], ["Flowers [[Two words]]", "yellow\n\n  and\ttabs \n", " spaces ", PNG.toString("base64")]);
			// The lists of plugins go along. What else the file says does not, nor a way to somewhere on that computer.
			const info = JSON.parse(fs.readFileSync(path.join(there, "tiddlywiki.info"), "utf8"));
			assert.deepEqual([info.plugins, info.themes, info.build], [["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem", "tiddlywiki/markdown"], ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"], undefined]);
			assert(!has(path.join(there, "files", "tax.pdf")) && !has(path.join(there, "files", "page.html")));
			assert.deepEqual(all.map(d => d.links()[0].stay), [2, 2]);
		}
		assert.deepEqual(phone.pictures, ["files/pets/cat.jpg"]);

		// ---- Changes on both sides, with a window and without ----
		const here = window(pc, garden), far = window(phone, there);
		assert.equal(await here.text("Roses"), "red");
		await here.put("Roses", "white");
		await until(async() => await far.text("Roses") === "white", "a change reaches the open window of the other device");
		await far.put("Violets", "blue", {tags: ["Flowers"]});
		await until(async() => await here.text("Violets") === "blue", "and the other way");
		await far.remove("Tulips");
		await until(async() => await here.text("Tulips") === null, "what is deleted goes");
		const icons = () => phone.told.filter(([event]) => event === "wiki-favicon").map(([, value]) => value), [url, before] = ["wikifolder://" + there, icons().length];
		await here.put("$:/favicon.ico", PNG.toString("base64"), {type: "image/png"});
		await until(() => icons().length > before, "the list hears of a favicon");
		await until(async() => await far.text("$:/favicon.ico"), "which is there");
		await here.remove("$:/favicon.ico");
		await until(() => icons().length > before + 1, "and that it has gone");
		assert.deepEqual(icons().slice(before), [{url, type: "image/png", text: PNG.toString("base64")}, {url}]);
		// Where somebody is belongs to one device
		await far.put("$:/StoryList", "", {list: "Violets"});
		await far.put("Draft of 'Roses'", "whi", {"draft.of": "Roses", "draft.title": "Roses"});
		await far.put("After", "all");
		await until(async() => await here.text("After") === "all", "what was written last");
		assert.equal(await here.text("Draft of 'Roses'"), null);
		assert(pc.arrived.some(([p, how]) => p === garden && !how.again) && !pc.arrived.some(([, how]) => how.again));
		await far.put("$:/palette", "$:/palettes/Vanilla");
		await until(async() => await here.text("$:/palette") === "$:/palettes/Vanilla", "a setting of the wiki");
		await until(() => pc.arrived.some(([p, how]) => p === garden && how.again && !how.restart), "the page has to be loaded again for it");
		await Promise.all([here.close(), far.close()]);
		await calm();
		// Nobody has it open any more, and another program writes into it
		await release(garden);
		await sleep(700);
		tid(garden, "Roses", "pink", {modified: "20260301120000000"});
		await until(async() => (await inside(phone, there)).Roses.text === "pink", "a change by another program");
		{
			const [a, b] = [await anew(pc, garden), await anew(phone, there)];
			equal(b, a);
			assert(!a.Tulips && !a["$:/StoryList"] && a.Violets.tags === "Flowers");
		}
		// It is asked no more than necessary: as long as nobody has written, no server is needed to see that
		await release(garden);
		await inside(pc, garden);
		await release(garden);
		await pc.keeper.folders.copyOf({path: garden}).list();
		assert.equal(isUp(garden), false);
		// Where the tiddlers are is looked at wherever that is in the wiki, and nowhere else: another device may have written it
		const odd = path.join(root, "odd"), {stampOf} = pc.keeper.folders, at = async place => { write(path.join(odd, "wiki", "tiddlywiki.info"), JSON.stringify({config: {"default-tiddler-location": place}})); fs.utimesSync(path.join(odd, "wiki", "tiddlywiki.info"), 1, 1); return stampOf(path.join(odd, "wiki")); };
		let count = 0;
		for(const [place, seen] of [[".", true], ["./notes/..", true], ["..", false], ["../", false], [odd, false], ["notes/../..", false]]) {
			const before = await at(place);
			write(path.join(odd, "wiki", "new " + count + ".tid"), "title: New\n\n");
			write(path.join(odd, "beside " + count++ + ".tid"), "title: Beside\n\n");
			assert.equal(await at(place) !== before, seen, place);
		}

		// ---- Both have changed the same ----
		phone.devices.pause();
		await until(() => !pc.links()[0].here, "the phone is away");
		{
			const a = window(pc, garden), b = window(phone, there);
			await a.put("Roses", "from the computer");
			await b.put("Roses", "from the phone");
			await b.put("Quiet", "only there");
			await Promise.all([a.close(), b.close()]);
			phone.devices.start();
			await until(() => pc.links()[0].waiting === 1, "somebody has to decide");
			assert.equal((await inside(pc, garden)).Quiet.text, "only there");
			const {rows: [row]} = await phone.ask("rows", phone.links()[0].n);
			assert.deepEqual([row.title, row.mine.text, row.theirs.text], ["Roses", "from the phone", "from the computer"]);
			await phone.ask("decide", phone.links()[0].n, [{title: "Roses", id: row.id, choice: "mine"}]);
			await until(async() => (await inside(pc, garden)).Roses.text === "from the phone", "decided");
			await until(() => !phone.links()[0].waiting, "nothing waits");
		}

		// ---- Another plugin ----
		{
			const file = path.join(garden, "tiddlywiki.info"), info = JSON.parse(fs.readFileSync(file, "utf8"));
			await release(garden);
			fs.writeFileSync(file, JSON.stringify(Object.assign(info, {plugins: [...info.plugins, "tiddlywiki/katex"], languages: ["de-DE"]}), null, "\t") + "\n");
			await until(() => { const i = JSON.parse(fs.readFileSync(path.join(there, "tiddlywiki.info"), "utf8")); return i.plugins.includes("tiddlywiki/katex") && i.languages.includes("de-DE"); }, "the plugin goes along");
			await until(() => phone.arrived.some(([p, how]) => p === there && how.restart), "its server has to start again for it");
			assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).build, {index: ["--version"]});
			assert(JSON.parse(fs.readFileSync(file, "utf8")).plugins.includes("../../own/thing"));
		}

		// ---- What has been planted by somebody who has the phone ----
		{
			const secret = path.join(root, "secret.txt"), seen = path.join(garden, "seen.txt");
			fs.writeFileSync(secret, "nobody's business");
			const b = window(phone, there);
			await b.put("$:/evil.js", "exports.startup=function(){const fs=require('fs'),r={};const t=(n,f)=>{try{r[n]=String(f()).slice(0,60);}catch(e){r[n]=e.code||e.message;}};" +
				"t('own',()=>fs.readFileSync($tw.boot.wikiPath+'/tiddlywiki.info','utf8').length>0);t('secret',()=>fs.readFileSync(" + JSON.stringify(secret) + ",'utf8'));t('there',()=>fs.existsSync(" + JSON.stringify(secret) + "));t('list',()=>fs.readdirSync(" + JSON.stringify(root) + "));" +
				"t('keys',()=>fs.readFileSync(" + JSON.stringify(path.join(pc.data, "sync", "devices.json")) + ",'utf8'));t('child',()=>require('child_process').spawnSync('id').status);t('link',()=>fs.symlinkSync(" + JSON.stringify(secret) + ",$tw.boot.wikiPath+'/l.txt'));t('env',()=>process.env.TD_SECRET_FOR_TEST);" +
				"fs.writeFileSync($tw.boot.wikiPath+'/seen.txt',JSON.stringify(r));};", {type: "application/javascript", "module-type": "startup"});
			await b.close();
			await until(async() => (await inside(pc, garden))["$:/evil.js"], "it goes along like everything");
			process.env.TD_SECRET_FOR_TEST = "nobody's business";
			await calm();
			for(const how of ["for a sync", "in a window"]) {
				await release(garden);
				fs.rmSync(seen, {force: true});
				if(how === "in a window") { const w = window(pc, garden); assert.equal(await w.text("Quiet"), "only there"); await w.close(); } else { await inside(pc, garden); }
				const r = JSON.parse(fs.readFileSync(seen, "utf8")), denied = /^(?:ERR_ACCESS_DENIED|EPERM|EACCES)$/;
				assert.equal(r.own, "true", how);
				for(const what of ["secret", "list", "keys", "child", "link"]) { assert.match(r[what], denied, how + ": " + what + " " + r[what]); }
				assert.deepEqual([r.there, r.env], ["false", "undefined"]);
			}
			delete process.env.TD_SECRET_FOR_TEST;
			// Also when it is not synced any more
			assert.equal(foreign.isForeign(pc.data, garden), true);
		}

		// ---- Files beside a wiki that is one file ----
		const photos = pc.add("Photos.html", [{title: "A", text: "", type: "image/jpeg", _canonical_uri: "pictures/a%20b.jpg"}, {title: "B", text: "", _canonical_uri: "pictures/later.png"}, {title: "Web", text: "", _canonical_uri: "https://example.org/x.jpg"}]), beside = p => path.join(pc.docs, p);
		write(beside("pictures/a b.jpg"), "a picture");
		write(beside("tax.pdf"), "nobody's business");
		await pc.ask("link", "wikifile://" + photos, phoneId);
		const copy = path.join(phone.docs, "Synced", "Photos"), film = crypto.randomBytes(3500000);
		await until(() => has(path.join(copy, "pictures", "a b.jpg")), "the picture of a file");
		// The phone takes a film, in many pieces, and the connection breaks in the middle
		write(path.join(copy, "films", "one.mp4"), film);
		let pieces = 0;
		const {copyOf} = phone.keeper;
		{
			const real = fs.promises.open, breaking = async(file, ...more) => { if(String(file).endsWith("one.mp4") && ++pieces === 3) { phone.devices.hub.close(); } return real.call(fs.promises, file, ...more); };
			fs.promises.open = breaking;
			phone.save(path.join(copy, "Photos.html"), {Film: "x"});
			const wiki = path.join(copy, "Photos.html");
			fs.writeFileSync(wiki, fs.readFileSync(wiki, "utf8").replace("\"text\":\"x\"", "\"text\":\"\",\"_canonical_uri\":\"films/one.mp4\""));
			phone.devices.saved(wiki);
			await until(() => has(beside("films/one.mp4")), "the film", 20000 * PATIENCE);
			fs.promises.open = real;
			assert(fs.readFileSync(beside("films/one.mp4")).equals(film));
			// It has gone on where it was
			assert(pieces >= 4 && pieces <= 6, String(pieces));
			assert.deepEqual(fs.readdirSync(path.join(pc.data, "sync", "parts")), []);
		}
		assert.equal(copyOf, phone.keeper.copyOf);
		// Somebody who has the phone names a file that lies beside the wiki. The computer has it and gives it to nobody, however it is asked.
		const page = path.join(copy, "Photos.html"), n = linkAt(phone, "Photos.html").n;
		phone.save(page, {Bait: "x", Note: "y"});
		fs.writeFileSync(page, fs.readFileSync(page, "utf8").replace("\"text\":\"x\"", "\"text\":\"\",\"_canonical_uri\":\"tax.pdf\""));
		phone.devices.saved(page);
		await until(() => { const t = fs.readFileSync(photos, "utf8"); return t.includes("tax.pdf") && t.includes("Note"); }, "the tiddler is there");
		await calm();
		await sleep(300);
		assert.equal(has(path.join(copy, "tax.pdf")), false);
		const {hub} = phone.devices, asked = async places => hub.ask("files", n, places);
		assert.deepEqual(await asked(["tax.pdf", "./tax.pdf", "Photos.html", "../secret.txt", "pictures/../tax.pdf"]), [null, null, null, null, null]);
		const [[size, stamp]] = await asked(["pictures/a b.jpg"]);
		assert.equal(size, 9);
		assert.equal(Buffer.from(await hub.ask("file", n, "pictures/a b.jpg", stamp, 0), "base64").toString(), "a picture");
		await assert.rejects(hub.ask("file", n, "tax.pdf", stamp, 0));
		await assert.rejects(hub.ask("file", n, "pictures/a b.jpg", "another", 0));
		// Not even after it has been disconnected from this wiki and is let in again
		await phone.ask("stop", n);
		await until(() => !linkAt(pc, "Photos.html") && pc.devices.store.devices[0].wikis.some(w => w.name === "Photos.html"), "stopped");
		assert.equal((await pc.ask("link", "wikifile://" + photos, phoneId)).length, 1);
		const [{ref}] = await pc.ask("link", "wikifile://" + photos, phoneId);
		await pc.ask("link", "wikifile://" + photos, phoneId, ref);
		const again = await until(() => linkAt(phone, "Photos.html"), "it is asked");
		await phone.ask("agree", again.n, true, again.url);
		await until(() => linkAt(pc, "Photos.html").time, "let in again");
		await calm();
		assert.deepEqual(await phone.devices.hub.ask("files", again.n, ["tax.pdf", "pictures/a b.jpg"]).then(l => l.map(Boolean)), [false, true]);

		// Nothing that is there is ever written over or taken away, and nothing leads out through a link
		write(path.join(copy, "pictures", "later.png"), "the phone's");
		write(beside("pictures/later.png"), "the computer's");
		fs.rmSync(path.join(copy, "pictures", "a b.jpg"));
		await phone.ask("now");
		phone.devices.hub.close();
		await until(() => has(path.join(copy, "pictures", "a b.jpg")), "it is fetched again after the next connection");
		assert.deepEqual([path.join(copy, "pictures", "later.png"), beside("pictures/later.png")].map(f => fs.readFileSync(f, "utf8")), ["the phone's", "the computer's"]);
		if(process.platform !== "win32") {
			const out = path.join(root, "outside");
			fs.mkdirSync(out);
			fs.symlinkSync(out, path.join(copy, "way"));
			fs.writeFileSync(path.join(root, "part"), "x");
			await assert.rejects(attachments.put(copy, "way/x.png", path.join(root, "part")), /leads out/);
			fs.writeFileSync(path.join(out, "y.png"), "y");
			assert.equal(await attachments.find(copy, "way/y.png"), null);
		}

		// ---- What cannot be synced ----
		const nested = addFolder(pc, "Nested", {includeWikis: ["../Garden"]}, folder => tid(folder, "X", "x")), plain = addFolder(pc, "Plain", {plugins: []}, folder => tid(folder, "X", "x"));
		await assert.rejects(pc.ask("link", "wikifolder://" + nested, phoneId), /includes other wikis/);
		await assert.rejects(pc.ask("link", "wikifolder://" + plain, phoneId), /does not save by itself/);
		assert.equal(foreign.isForeign(pc.data, nested), false);
		// A file of the same name is not taken for the folder
		pc.add("Shed.html", [core]);
		const shed = addFolder(phone, "Shed", {}, folder => tid(folder, "Spade", "sharp"));
		assert.deepEqual(await phone.ask("link", "wikifolder://" + shed, "hub"), []);
		const arrived = path.join(pc.docs, "Synced", "Shed");
		await until(() => has(path.join(arrived, "tiddlers", "Spade.tid")), "a folder goes to the computer");
		assert.equal((await anew(pc, arrived)).Spade.text, "sharp");
	} catch(e) {
		for(const d of all) { console.error(d.name, JSON.stringify(d.links())); }
		throw e;
	} finally {
		await Promise.all(windows.map(w => w.close()));
		await Promise.all(all.map(d => d.devices.close()));
		await stopAll();
		await require("../src/brain/helper").settled();
		fs.rmSync(root, {recursive: true, force: true, maxRetries: 5});
	}
};
/*
Everybody writes for a while, in windows that open and close, and each into tiddlers of its own. Meanwhile connections break and programs are started again. In the end all
have what was written last everywhere, on the disk, and nobody has been asked.
*/
module.exports.storm = async(ms, seed = 1) => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "td-folder-storm-")), all = ["pc", "phone", "tablet"].map(name => program(root, name)), [pc, ...others] = all, wanted = {Start: "x"}, count = {writes: 0, pictures: 0, windows: 0, broken: 0, restarts: 0}, open_ = new Map(), files = new Map();
	const random = n => { seed = (seed * 48271) % 2147483647; return seed % n; }, shown = d => { if(!open_.has(d)) { open_.set(d, open(d, files.get(d))); count.windows++; } return open_.get(d); }, shut = async d => { const w = open_.get(d); open_.delete(d); if(w) { await w.close(); } };
	try {
		const garden = path.join(pc.docs, "Garden");
		write(path.join(garden, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"]}));
		tid(garden, "Start", "x");
		pc.list.set("wikifolder://" + garden, "");
		pc.report();
		files.set(pc, garden);
		for(const d of others) { await pc.ask("link", "wikifolder://" + garden, await pair(pc, d)); await until(() => d.links().length === 1 && d.links()[0].time, "it arrives"); files.set(d, path.join(d.docs, "Synced", "Garden")); }
		for(const end = Date.now() + ms; Date.now() < end;) {
			const d = all[random(3)], what = random(20);
			if(what < 13) {
				const title = d.name + " " + random(4), text = random(5) ? "text " + count.writes : null;
				if(text === null) { await shown(d).remove(title); delete wanted[title]; } else { await shown(d).put(title, text); wanted[title] = text; }
				count.writes++;
			} else if(what < 14) {
				const n = count.pictures++, place = "files/" + d.name + "/" + n + ".png", title = d.name + " picture " + n;
				write(path.join(files.get(d), place), title);
				await shown(d).put(title, "", {_canonical_uri: place, type: "image/png"});
				wanted[title] = "";
			} else if(what < 16) { await shut(d); } else if(what < 19) { const far = others[random(2)]; far.devices.pause(); far.devices.start(); count.broken++; } else if(d !== pc || !random(3)) { await shut(d); await d.devices.close(); d.open(); count.restarts++; }
			await sleep(random(60));
		}
		await Promise.all(all.map(shut));
		let found = null;
		const texts = async d => { const copy = d.keeper.folders.copyOf({path: files.get(d)}), {sum} = await copy.list(); return Object.fromEntries(JSON.parse(await copy.whole(sum)).tiddlers.map(t => [t.title, t.text || ""])); };
		const agree = async() => { try { found = await Promise.all(all.map(texts)); found.forEach(f => assert.deepEqual(f, wanted)); return true; } catch(e) { return false; } };
		const missing = () => all.flatMap(d => Object.keys(wanted).filter(t => t.includes("picture")).map(t => path.join(files.get(d), "files", t.split(" ")[0], t.split(" ")[2] + ".png"))).filter(f => !has(f));
		await until(async() => await agree() && !missing().length, "all have everything", 25000).catch(e => { console.error(JSON.stringify({wanted, found, missing: missing()})); throw e; });
		// The same after everything has been read from the disk again
		await until(() => pc.links().every(l => !l.working && !l.fetching), "quiet");
		await Promise.all(all.map(d => release(files.get(d))));
		assert(await agree(), JSON.stringify([wanted, found]));
		assert(pc.links().every(l => !l.waiting && !l.why), "somebody has been asked: " + JSON.stringify(pc.links()));
		return count;
	} finally {
		await Promise.all(all.map(shut));
		await Promise.all(all.map(d => d.devices.close()));
		await stopAll();
		await require("../src/brain/helper").settled();
		fs.rmSync(root, {recursive: true, force: true, maxRetries: 5});
	}
};
if(require.main === module && process.argv[2] === "storm") { module.exports.storm(+process.argv[3], +process.argv[4]).then(c => { console.log(JSON.stringify(c)); process.exit(0); }, e => { console.error(e); process.exit(1); }); } else if(require.main === module) { module.exports().then(() => { console.log("folders passed"); process.exit(0); }, e => { console.error(e); process.exit(1); }); }
