// Several devices that sync, brain/devices.js, with real files and real connections
"use strict";
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), wire = require("../src/brain/wire"), createDevices = require("../src/brain/devices"), createKeeper = require("../src/brain/keeper"), {read, toJson} = require("../src/brain/tiddlers"), {ask, historyOf} = require("../src/brain/helper"), {sumOf} = require("../src/brain/sync");
const sleep = ms => new Promise(done => setTimeout(done, ms)), host = "127.0.0.1", PATIENCE = +process.env.TD_PATIENCE || 1;
async function until(f, what, ms = 8000 * PATIENCE) { for(const end = Date.now() + ms; Date.now() < end;) { const r = await f(); if(r) { return r; } await sleep(15); } throw new assert.AssertionError({message: "Waited in vain: " + what}); }

const wikiWith = tiddlers => "<!doctype html>\n<html><body>\n<script class=\"tiddlywiki-tiddler-store\" type=\"application/json\">" + toJson(tiddlers) + "</script><div id=\"storeArea\" style=\"display:none;\"></div>\n</body></html>";
const core = {title: "$:/core", type: "application/json", version: "5.4.0", text: "{}"};
const textsIn = file => Object.fromEntries([...read(fs.readFileSync(file, "utf8")).tiddlers.values()].filter(t => t.title !== "$:/core").map(t => [t.title, t.text]));
const kept = async(d, file) => (await ask("list", {folder: historyOf(d.data, file)})).length;

// One program with its own data. Its wiki list does what the backstage wiki does. at: where the others find it.
function program(root, name, at = [host]) {
	const data = path.join(root, name), docs = path.join(data, "docs"), list = new Map(), told = [], arrived = [], pictures = [];
	fs.mkdirSync(docs, {recursive: true});
	const d = {name, data, docs, list, told, arrived, pictures, state: null};
	const tell = (event, value) => {
		told.push([event, value]);
		if(event === "sync") { d.state = value; }
		if(event === "wiki-opened") { list.set(value.url, ""); setImmediate(() => d.report()); }
		if(event === "wiki-title") { list.set(value.url, value.title); setImmediate(() => d.report()); }
	};
	d.keeper = createKeeper({data, tell, settings: () => ({noBackups: [], backupPath: "", quicksilver: {}}), saved: p => d.devices.saved(p), arrived: (p, how) => arrived.push(how ? [p, how] : p), pictures: (p, places) => pictures.push(...places)});
	d.open = () => {
		d.devices = createDevices({data, keeper: d.keeper, tell, name: () => name, folder: () => path.join(docs, "Synced"), platform: "test", hosts: () => at, times: {look: 200, folders: 400, fresh: 1500 * PATIENCE, again: [30, 60, 100], refused: 100, connect: 1000}});
		d.ask = (what, ...args) => d.devices.answers["sync-" + what](...args);
		d.devices.wikis([...list].map(([url, title]) => ({url, title})));
		d.devices.start();
	};
	d.report = () => d.devices.wikis([...list].map(([url, title]) => ({url, title})));
	d.add = (file, tiddlers, title = "") => { const target = path.join(docs, file); fs.writeFileSync(target, wikiWith([core, ...tiddlers])); list.set("wikifile://" + target, title); d.report(); return target; };
	// As the page of a wiki does it when somebody saves
	d.save = (target, change) => {
		const wiki = read(fs.readFileSync(target, "utf8"));
		for(const [title, text] of Object.entries(change)) { if(text === null) { wiki.tiddlers.delete(title); } else { wiki.tiddlers.set(title, {title, text, modified: String(20260101000000000 + ++clock)}); } }
		assert.equal(d.keeper.save({id: "x", path: target, url: "wikifile://" + target, kind: "tw5"}, target, wiki.build(wiki.tiddlers)), true);
	};
	d.links = () => d.devices.now().links;
	d.open();
	return d;
}
let clock = 0;
// Where a wiki goes that comes from another device
const arrivesAt = (d, name) => path.join(d.docs, "Synced", name, name + ".html");

let pairs = 0;
async function pair(middle, other) {
	const code = await middle.ask("invite");
	assert.match(middle.devices.now().pairing.picture, /^<svg /);
	const joining = other.ask("join", code);
	await until(() => middle.devices.now().pairing.step === "digits" && other.devices.now().pairing.step === "compare", "the digits");
	const [a, b] = [middle, other].map(d => d.devices.now().pairing);
	assert.match(a.digits, /^\d{4}$/);
	assert.equal(a.digits, b.digits);
	assert.equal(a.name, other.name);
	await joining;
	// Both have to say yes, and it does not matter who is first
	const [first, second] = ++pairs % 2 ? [middle, other] : [other, middle], saying = first.ask("allow", true);
	await until(() => /^(?:there|agreed)$/.test(first.devices.now().pairing.step), "it waits for the other one");
	await sleep(60);
	assert(!middle.devices.now().devices.some(d => d.name === other.name) && !other.devices.now().hub, "one yes is not enough");
	assert(!fs.existsSync(path.join(other.data, "sync", "devices.json")) || !JSON.parse(fs.readFileSync(path.join(other.data, "sync", "devices.json"), "utf8")).hub);
	await second.ask("allow", true);
	await saying;
	await until(() => other.devices.now().hub && other.devices.now().hub.here && !middle.devices.now().pairing, "the first connection");
	await until(() => !other.devices.now().pairing, "it is over on both sides");
	return middle.devices.now().devices.find(d => d.name === other.name).id;
}

const tools = {sleep, host, PATIENCE, until, core, program, pair, wikiWith, textsIn};
module.exports = async() => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "td-devices-")), [pc, phone, tablet] = ["pc", "phone", "tablet"].map(name => program(root, name)), all = [pc, phone, tablet];
	const same = (files, wanted) => until(() => files.every(f => { try { assert.deepEqual(textsIn(f), wanted); return true; } catch(e) { return false; } }), "the same in " + files.join(", ") + ": " + JSON.stringify(wanted)).catch(e => { console.error(files.map(f => JSON.stringify(textsIn(f)))); for(const d of all) { console.error(d.name, JSON.stringify(d.links())); } throw e; });
	try {
		// Nobody listens as long as nobody has asked for it
		assert.deepEqual([pc.devices.now().role, pc.devices.now().port], ["", 0]);
		assert.equal(fs.existsSync(path.join(pc.data, "sync")), false);

		// ---- Two that do not know each other ----
		await assert.rejects(phone.ask("join", "nonsense"), /not a code/);
		// Not allowed
		{
			const code = await pc.ask("invite");
			await phone.ask("join", code);
			await until(() => pc.devices.now().pairing.step === "digits", "digits");
			await pc.ask("allow", false);
			await until(() => phone.devices.now().pairing.step === "failed", "refused");
			assert.match(phone.devices.now().pairing.why, /computer has not allowed/);
			assert.equal(phone.devices.now().hub, null);
			// Not allowed on the other side, before and after the computer has said yes
			for(const early of [true, false]) {
				await phone.ask("join", await pc.ask("invite"));
				await until(() => pc.devices.now().pairing.step === "digits", "digits");
				const saying = early ? null : pc.ask("allow", true);
				if(saying) { await sleep(50); }
				await phone.ask("allow", false);
				await until(() => pc.devices.now().pairing.step === "failed", "refused there");
				await saying;
				assert.match(pc.devices.now().pairing.why, /other device has not allowed/);
				assert.deepEqual([pc.devices.now().devices, phone.devices.now().hub, phone.devices.now().pairing], [[], null, null]);
			}
			// The code has been used, and nobody listens any more
			await phone.ask("join", code);
			assert.equal(phone.devices.now().pairing.step, "failed");
			assert.equal(pc.devices.now().port, 0);
			// Called off
			await pc.ask("invite");
			await pc.ask("cancel");
			assert.equal(pc.devices.now().port, 0);
			// Once somebody has it, it is worth nothing for the next
			const again = await pc.ask("invite");
			await phone.ask("join", again);
			await tablet.ask("join", again);
			assert.match(tablet.devices.now().pairing.why, /used already/);
			await until(() => pc.devices.now().pairing.step === "digits", "digits");
			await pc.ask("cancel");
		}
		const phoneId = await pair(pc, phone);
		assert.deepEqual([pc.devices.now().role, phone.devices.now().role], ["middle", "device"]);
		assert.equal(pc.devices.now().port, wire.usualPort(pc.data), "the one that the installer for Linux has opened");
		// Never a circle
		await assert.rejects(phone.ask("invite"), /syncs with “pc”/);
		await assert.rejects(pc.ask("join", wire.writeCode({port: 1, name: "010203040506", key: Buffer.alloc(32), hosts: []})), /already/);
		if(process.platform !== "win32") { assert.equal(fs.statSync(path.join(pc.data, "sync", "devices.json")).mode & 0o777, 0o600); }

		// ---- From the computer to the phone ----
		const ICON = "$:/favicon.ico", icons = d => d.told.filter(([event]) => event === "wiki-favicon").map(([, value]) => value);
		const notes = pc.add("Notes.html", [{title: "A", text: "1"}, {title: "B", text: "1"}, {title: ICON, type: "image/png", text: "AAAA"}], "My notes");
		assert.deepEqual(await pc.ask("link", "wikifile://" + notes, phoneId), []);
		const notesThere = arrivesAt(phone, "Notes");
		await until(() => fs.existsSync(notesThere), "the wiki arrives");
		await same([notes, notesThere], {A: "1", B: "1", [ICON]: "AAAA"});
		assert.equal(phone.list.get("wikifile://" + notesThere), "My notes");
		assert.deepEqual(icons(phone), [{url: "wikifile://" + notesThere, type: "image/png", text: "AAAA"}]);
		await until(() => phone.links()[0].time && !pc.links()[0].working, "both know that it is the same");
		// Written on either side
		pc.save(notes, {A: "from the computer", [ICON]: null});
		await same([notes, notesThere], {A: "from the computer", B: "1"});
		assert.deepEqual(icons(phone).slice(1), [{url: "wikifile://" + notesThere}], "the list hears that its favicon has gone, though nobody has opened the wiki");
		assert.deepEqual(phone.arrived.slice(-1), [notesThere]);
		phone.save(notesThere, {B: null, C: "from the phone"});
		await same([notes, notesThere], {A: "from the computer", C: "from the phone"});
		assert.deepEqual(pc.arrived, [notes]);
		// What it was before can be found again on both sides
		await until(async() => await kept(pc, notes) >= 2 && await kept(phone, notesThere) >= 3, "the versions from before");
		// Even if somebody saves in the moment in which something arrives
		{
			const file = path.join(root, "moment.html"), url = "wikifile://" + file, written = text => wikiWith([core, {title: "A", text}]), copy = pc.keeper.copyOf({path: file, url});
			fs.writeFileSync(file, written("one"));
			await copy.apply((await copy.list()).sum, {set: [{title: "A", text: "arrived"}]});
			fs.writeFileSync(file, written("three"));
			await pc.keeper.keep({path: file, url}, file, true);
			const folder = historyOf(pc.data, file), all = await Promise.all((await ask("list", {folder})).map(({n}) => ask("text", {folder, n})));
			assert.deepEqual(all.map(t => /"A","text":"(\w+)"/.exec(t)[1]).sort(), ["arrived", "one", "three"]);
		}
		// Something else has written to the file
		fs.writeFileSync(notes, wikiWith([core, {title: "A", text: "from elsewhere"}, {title: "C", text: "from the phone"}]));
		await same([notes, notesThere], {A: "from elsewhere", C: "from the phone"});
		// Also right after both have been compared, on either side, before anybody has looked at the files again
		for(const [i, file] of [notesThere, notes, notesThere, notes].entries()) {
			fs.writeFileSync(file, wikiWith([core, {title: "A", text: "from elsewhere " + i}, {title: "C", text: "from the phone"}]));
			await same([notes, notesThere], {A: "from elsewhere " + i, C: "from the phone"});
		}
		fs.writeFileSync(notes, wikiWith([core, {title: "A", text: "from elsewhere"}, {title: "C", text: "from the phone"}]));
		await same([notes, notesThere], {A: "from elsewhere", C: "from the phone"});

		// ---- Changed on both sides while there was no connection ----
		await until(() => !pc.links()[0].working, "quiet");
		await phone.devices.close();
		await until(() => !pc.links()[0].here, "the phone has gone");
		pc.save(notes, {A: "pc", D: "pc"});
		phone.save(notesThere, {A: "phone", E: "phone"});
		phone.open();
		await same([notes], {A: "pc", C: "from the phone", D: "pc", E: "phone"});
		await same([notesThere], {A: "phone", C: "from the phone", D: "pc", E: "phone"});
		await until(() => pc.links()[0].waiting === 1 && phone.links()[0].waiting === 1, "one is waiting");
		const link = pc.links()[0], shown = await phone.ask("rows", link.n), here = await pc.ask("rows", link.n);
		assert.deepEqual([shown.name, shown.rows.map(r => [r.title, r.mine.text, r.theirs.text])], ["pc", [["A", "phone", "pc"]]]);
		assert.deepEqual(here.rows.map(r => [r.title, r.mine.text, r.theirs.text]), [["A", "pc", "phone"]]);
		// Meanwhile somebody goes on writing. What has been decided was about another version.
		phone.save(notesThere, {A: "phone, later"});
		await until(async() => (await pc.ask("rows", link.n)).rows[0].theirs.text === "phone, later", "the new version is shown");
		await phone.ask("decide", link.n, [{title: "A", id: shown.rows[0].id, choice: "mine"}]);
		assert.equal(textsIn(notes).A, "pc");
		const later = await phone.ask("rows", link.n);
		await phone.ask("decide", link.n, [{title: "A", id: later.rows[0].id, choice: "mine"}]);
		await same([notes, notesThere], {A: "phone, later", C: "from the phone", D: "pc", E: "phone"});
		await until(() => !pc.links()[0].waiting && !phone.links()[0].waiting, "nothing is waiting");

		// ---- A third one ----
		const tabletId = await pair(pc, tablet);
		// It has a wiki of this name already, so somebody has to say whether it is the same
		const own = tablet.add("notes.html", [{title: "A", text: "phone, later"}, {title: "T", text: "tablet"}]);
		await until(() => (pc.devices.store.devices.find(d => d.id === tabletId).wikis || []).length === 1, "its wikis are known");
		const [found] = await pc.ask("link", "wikifile://" + notes, tabletId);
		assert.deepEqual([found.name, found.title], ["notes.html", ""]);
		assert.equal(pc.links().length, 1);
		await pc.ask("link", "wikifile://" + notes, tabletId, found.ref);
		// Nothing of it goes there or comes from there before somebody has said yes on the tablet
		await until(() => tablet.links().length === 1 && tablet.links()[0].asked, "the tablet asks");
		assert(pc.links()[1].waits && !pc.links()[1].asked);
		pc.save(notes, {A: "phone, later"});
		tablet.report();
		await sleep(300);
		assert.deepEqual(textsIn(own), {A: "phone, later", T: "tablet"});
		assert(!("T" in textsIn(notes)));
		{
			// Not even if the computer does not keep to that
			const far = [...pc.devices.guests.values()].find(g => g.device.id === tabletId).line, {n} = tablet.links()[0];
			for(const args of [["list", n, ""], ["whole", n, ""], ["get", n, "x", ["T"]], ["apply", n, "x", {n: 1}], ["status", n, {}]]) { await assert.rejects(far.ask(...args), /not synced/, args[0]); }
		}
		// No, and later yes
		assert.equal(pc.devices.store.devices.find(d => d.id === tabletId).wikis.length, 0, "a wiki that has a link is not offered");
		await tablet.ask("stop", tablet.links()[0].n);
		await until(() => pc.devices.store.devices.find(d => d.id === tabletId).wikis.length === 1, "the computer knows that it is free again");
		await until(() => pc.links().length === 1, "the computer knows that it is not allowed");
		await pc.ask("link", "wikifile://" + notes, tabletId, found.ref);
		await until(() => tablet.links().length === 1 && tablet.links()[0].asked, "the tablet asks again");
		// The number comes from the other side. A yes counts only for the wiki that the question was about.
		await tablet.ask("agree", tablet.links()[0].n, true, "wikifile:///another.html");
		await tablet.ask("agree", tablet.links()[0].n, true);
		assert(tablet.links()[0].asked);
		await tablet.ask("agree", tablet.links()[0].n, true, "wikifile://" + own);
		const everything = {A: "phone, later", C: "from the phone", D: "pc", E: "phone", T: "tablet"};
		await same([notes, notesThere, own], everything);
		// From one device to the other, through the one in the middle
		tablet.save(own, {T: "tablet, again"});
		await same([notes, notesThere, own], Object.assign(everything, {T: "tablet, again"}));

		// ---- From the phone to the computer ----
		const recipes = phone.add("Recipes.html", [{title: "Soup", text: "water"}], "Recipes");
		assert.deepEqual(await phone.ask("link", "wikifile://" + recipes, "hub"), []);
		const recipesThere = arrivesAt(pc, "Recipes");
		await same([recipes, recipesThere], {Soup: "water"});
		pc.save(recipesThere, {Soup: "water and salt"});
		await same([recipes, recipesThere], {Soup: "water and salt"});
		// Somebody writes to it in the moment in which it arrives. It is synced nevertheless.
		{
			const {copyOf} = pc.keeper, quick = phone.add("Quick.html", [{title: "Q", text: "1"}]);
			pc.keeper.copyOf = (...args) => Object.assign(copyOf(...args), {list: async() => { pc.keeper.copyOf = copyOf; throw Object.assign(new Error("changed"), {changed: true}); }});
			await phone.ask("link", "wikifile://" + quick, "hub");
			await same([quick, arrivesAt(pc, "Quick")], {Q: "1"});
			pc.save(arrivesAt(pc, "Quick"), {Q: "2"});
			await same([quick, arrivesAt(pc, "Quick")], {Q: "2"});
			await phone.ask("stop", phone.links().find(l => l.url.endsWith("Quick.html")).n);
			await until(() => pc.links().length === 3, "stopped");
			// What went wrong there is told in words
			const {answers} = [...pc.devices.guests.values()].find(g => g.device.id === phoneId).line, was = answers.offer;
			for(const [error, words] of [[{changed: true}, /saved at the same moment/], [{}, /went wrong on “pc”/], [{told: "in these words"}, /^Error: in these words$/]]) {
				answers.offer = () => { throw Object.assign(new Error("secret"), error); };
				await assert.rejects(phone.ask("link", "wikifile://" + quick, "hub"), words);
			}
			answers.offer = was;
			phone.list.delete("wikifile://" + quick);
			phone.report();
		}
		// The same one on another computer: it is offered, and nothing happens before somebody has chosen
		const mine = tablet.add("Recipes.html", [{title: "Cake", text: "flour"}]), [offer] = await tablet.ask("link", "wikifile://" + mine, "hub");
		assert.equal(offer.name, "Recipes.html");
		assert.equal(tablet.links().length, 1);
		await tablet.ask("link", "wikifile://" + mine, "hub", "new");
		await until(() => fs.existsSync(arrivesAt(pc, "Recipes 2")), "a new one beside it");
		await until(() => tablet.links()[1].time, "it is synced");
		// Stopped there: both keep their files
		await tablet.ask("stop", tablet.links()[1].n);
		await until(() => pc.links().length === 3, "stopped on both sides");
		pc.save(arrivesAt(pc, "Recipes 2"), {Cake: "eggs"});
		await sleep(150);
		assert.deepEqual(textsIn(mine), {Cake: "flour"});
		// Or it is the same one. Then somebody has to say yes on the computer.
		const wish = async() => { await tablet.ask("link", "wikifile://" + mine, "hub", offer.ref); await until(() => pc.links().some(l => l.asked), "the computer asks"); return pc.links().find(l => l.asked); };
		const first = await wish();
		assert(tablet.links()[1].waits && first.url === "wikifile://" + recipesThere && first.name === "tablet");
		tablet.save(mine, {Cake: "milk"});
		await sleep(150);
		assert.deepEqual([textsIn(mine), textsIn(recipesThere)], [{Cake: "milk"}, {Soup: "water and salt"}]);
		await pc.ask("stop", first.n);
		await until(() => tablet.links().length === 1, "the tablet knows that it is not allowed");
		await pc.ask("agree", (await wish()).n, "yes", first.url);
		await same([mine, recipes, recipesThere], {Cake: "milk", Soup: "water and salt"});
		await tablet.ask("stop", tablet.links()[1].n);
		await until(() => pc.links().length === 3, "stopped");
		// Taken off the list
		pc.list.delete("wikifile://" + recipesThere);
		pc.report();
		await until(() => phone.links().length === 1, "it is not synced any more");
		assert(fs.existsSync(recipes) && fs.existsSync(recipesThere));

		// ---- No other device makes another kind of wiki out of one ----
		{
			const classic = wikiWith([core]).replace("<div id=\"storeArea\"", "<div id=\"shadowArea\"></div><div id=\"storeArea\""), before = fs.readFileSync(notesThere, "utf8"), l = pc.links().find(l => l.device === phoneId), far = [...pc.devices.guests.values()].find(g => g.device.id === phoneId).line;
			const {sum} = await far.ask("list", l.n, "");
			for(const change of [{n: 999, text: classic}, {n: 999, frame: classic}]) { await assert.rejects(far.ask("apply", l.n, sum, change), /another kind of wiki/); }
			await assert.rejects(far.ask("apply", l.n, sum, {n: 999, text: "<html>no wiki</html>"}), /not a TiddlyWiki/);
			assert.equal(fs.readFileSync(notesThere, "utf8"), before);
		}

		// ---- Things that go wrong ----
		fs.renameSync(own, own + ".away");
		pc.save(notes, {A: "while it was away"});
		await until(() => tablet.links()[0].why, "it says that the file is missing");
		await same([notesThere], Object.assign(everything, {A: "while it was away"}));
		fs.renameSync(own + ".away", own);
		await same([own], everything);
		await until(() => !tablet.links()[0].why && !pc.links().find(l => l.device === tabletId).why, "it works again");
		// Everything is still known after a new start, of either side
		await pc.devices.close();
		phone.save(notesThere, {F: "while the computer was off"});
		pc.open();
		await same([notes, notesThere, own], Object.assign(everything, {F: "while the computer was off"}));

		// Nobody looks at the phone, and it sleeps
		phone.devices.pause();
		const isHere = () => pc.devices.now().devices.find(d => d.id === phoneId).here;
		await until(() => !isHere(), "the phone has gone");
		phone.save(notesThere, {G: "just before it was put away"});
		pc.save(notes, {H: "while it was away"});
		await sleep(400);
		assert(!isHere());
		assert.equal(textsIn(notes).G, undefined);
		phone.devices.start();
		await same([notes, notesThere, own], Object.assign(everything, {G: "just before it was put away", H: "while it was away"}));

		// A device may only ask for what is meant for it, and only what there is to ask
		{
			const store = tablet.devices.store.hub, theirs = pc.links().find(l => l.device === phoneId).n;
			await tablet.devices.close();
			const socket = await wire.connect({host, port: store.port, name: store.id, key: Buffer.from(store.key, "base64")}), line = new wire.Line(socket, {limit: 1e8, answers: {links: () => null, list: () => ({sum: 5}), status: () => null}});
			const links = [pc.links().find(l => l.device === tabletId).n];
			await assert.rejects(line.ask("hello", {protocol: 99, links}), /different versions/);
			await line.ask("hello", {protocol: 2, name: "x\n\u202ey".repeat(99), links, wikis: [{ref: 1}, {ref: "a", name: "b", title: "c"}, null]});
			assert(pc.devices.now().devices.every(d => !/[\n\u202e]/.test(d.name) && d.name.length <= 60));
			for(const what of ["whole", "rows", "stop", "ready", "saved"]) { for(const n of [theirs, 999, "1", null, "../../x"]) { await assert.rejects(line.ask(what, n), /not synced|failed/, what + " " + n); } }
			await assert.rejects(line.ask("give", {name: "x.html", title: ""}, "no wiki"), /not a TiddlyWiki/);
			await line.ask("give", {name: "../../../evil.hta", title: ""}, wikiWith([core]));
			assert(fs.existsSync(arrivesAt(pc, "evil")));
			// A wiki that is there: its name is not enough to get it, and what it gets is no more than a question here
			const others = [...pc.list.keys()].find(url => url.endsWith("Recipes 2.html"));
			for(const ref of [sumOf(others), others, "", null, {}]) { await assert.rejects(line.ask("join", ref), /not synced/); }
			const [offered] = await line.ask("offer", {name: "Recipes 2.html", title: ""}), asked = await line.ask("join", offered.ref);
			for(const what of ["whole", "rows", "ready", "saved"]) { await assert.rejects(line.ask(what, asked), /not synced/, what); }
			await assert.rejects(line.ask("decide", asked, []), /not synced/);
			assert(pc.links().find(l => l.n === asked).asked);
			await line.ask("stop", asked);
			// Not a hundred questions a day
			let times = 0;
			await assert.rejects((async() => { for(; times < 200; times++) { await line.ask("stop", await line.ask("join", offered.ref)); } })(), /too much for one day/);
			assert(times <= 100);
			await assert.rejects((async() => { for(let i = 0; i < 600; i++) { await line.ask("offer", {name: "a", title: ""}); } })(), /too much for one day/);
			assert.equal(pc.links().filter(l => l.device === phoneId).length, 1);
			line.close();
			const before = fs.readFileSync(notes, "utf8");
			await sleep(100);
			assert.equal(fs.readFileSync(notes, "utf8"), before);
			tablet.open();
			await until(() => tablet.devices.now().hub.here, "it is back");
		}

		// ---- The end ----
		{
			// Whoever has been removed gets nothing any more, even if it does not hang up
			const far = tablet.devices.hub, {n} = tablet.links()[0];
			far.answers = {forgotten: () => new Promise(() => {})};
			await pc.ask("forget", tabletId);
			for(const args of [["whole", n], ["wikis", []], ["give", {name: "late.html", title: ""}, wikiWith([core])]]) { await assert.rejects(far.ask(...args), e => e.gone || /not synced/.test(e.message)); }
			await until(() => !far.open, "it is cut off", 1000);
			assert(!fs.existsSync(arrivesAt(pc, "late")));
			await tablet.ask("leave");
		}
		await until(() => tablet.devices.now().role === "", "the tablet knows");
		await phone.ask("leave");
		await until(() => pc.devices.now().role === "" && !pc.devices.now().port, "nobody listens any more");
		assert.deepEqual(fs.readdirSync(path.join(pc.data, "sync")), ["devices.json"]);
		assert.deepEqual(textsIn(notes), everything);
		// Its key is worth nothing now
		assert(!/"key"/.test(fs.readFileSync(path.join(pc.data, "sync", "devices.json"), "utf8")));

		// ---- Everything at the worst moment ----
		{
			const saved = d => JSON.parse(fs.readFileSync(path.join(d.data, "sync", "devices.json"), "utf8"));
			// The line breaks while the last yes is on its way: the phone does not go on believing in a computer that does not know it
			await phone.ask("join", await pc.ask("invite"));
			await until(() => pc.devices.now().pairing.step === "digits" && phone.devices.now().pairing.step === "compare", "the digits");
			const saying = pc.ask("allow", true);
			await until(() => pc.devices.now().pairing.step === "there", "it waits for the phone");
			await sleep(60);
			phone.ask("allow", true);
			pc.ask("cancel");
			await saying;
			await until(() => phone.devices.now().hub, "the phone knows the computer");
			assert.deepEqual(pc.devices.now().devices, []);
			await until(() => !phone.devices.now().hub, "but not for long");
			assert.match(phone.devices.now().pairing.why, /connection has been lost/);
			await phone.ask("cancel");

			let id = await pair(pc, phone);
			// Stopped while a change is on its way
			assert.equal((await pc.ask("link", "wikifile://" + notes, id)).length, 1);
			await pc.ask("link", "wikifile://" + notes, id, "new");
			await until(() => phone.links().length === 1 && phone.links()[0].time && !pc.links()[0].working, "it is synced");
			const {n, url} = phone.links()[0], copy = url.slice("wikifile://".length), far = phone.devices.hub, {get} = far.answers;
			let asked = 0;
			far.answers = Object.assign({}, far.answers, {get: async(...args) => { const found = await get(...args); asked++; await pc.ask("stop", n); return found; }});
			phone.save(copy, {Late: "too late"});
			await until(() => asked, "the computer asks for it");
			await until(() => !phone.links().length, "the phone knows that it is over");
			await sleep(200);
			assert(!("Late" in textsIn(notes)), "nothing is written any more");
			// Too many new ones: the computer says why, and they are not sent again and again
			let sent = 0;
			const line = [...pc.devices.guests.values()][0].line, {whole} = line.answers;
			line.answers = Object.assign({}, line.answers, {whole: (...args) => { sent++; return whole(...args); }});
			phone.devices.store.hub.today = {day: Math.floor(Date.now() / 86400000), make: 300};
			await pc.ask("link", "wikifile://" + arrivesAt(pc, "evil"), id, "new");
			await until(() => /too much for one day/.test((pc.links()[0] || {}).why), "the computer says why");
			assert.deepEqual([sent, phone.links().length], [0, 0]);
			delete phone.devices.store.hub.today;
			await pc.ask("stop", pc.links()[0].n);
			// Disconnected while a wiki is on its way from the phone, by either side: no link that nobody can stop any more
			const during = (d, what, action) => { const {copyOf} = d.keeper; let once = true; d.keeper.copyOf = (...args) => { const c = copyOf(...args), f = c[what]; return Object.assign(c, {[what]: async(...a) => { const r = await f(...a); if(once) { once = false; await action(); } return r; }}); }; return () => { d.keeper.copyOf = copyOf; }; };
			const one = phone.add("One.html", [{title: "One", text: "1"}]), other = phone.add("Other.html", [{title: "Other", text: "1"}]);
			let back = during(pc, "list", () => pc.ask("forget", id));
			await assert.rejects(phone.ask("link", "wikifile://" + one, "hub"), /cannot be reached|not synced/);
			back();
			await until(() => !phone.devices.now().role && !pc.devices.now().role, "both are on their own");
			assert.deepEqual([saved(pc).links, saved(phone).links, pc.links(), phone.links()], [[], [], [], []]);
			id = await pair(pc, phone);
			back = during(phone, "whole", () => phone.ask("leave"));
			await assert.rejects(phone.ask("link", "wikifile://" + other, "hub"), /not synced|cannot be reached/);
			back();
			await until(() => !pc.devices.now().role, "both are on their own");
			assert.deepEqual([saved(pc).links, saved(phone).links], [[], []]);
			// If there is one nevertheless, it does no harm
			await pc.devices.close();
			fs.writeFileSync(path.join(pc.data, "sync", "devices.json"), JSON.stringify(Object.assign(saved(pc), {links: [{n: 5, url: "wikifile://" + notes, path: notes}, {n: 6, device: "gone", url: "wikifile://" + notes, path: notes}]})));
			pc.open();
			assert.deepEqual(pc.links(), []);
			await pair(pc, phone);
			await phone.ask("leave");
		}
	} finally {
		await Promise.all(all.map(d => d.devices.close()));
		await sleep(50);
		await require("../src/brain/helper").settled();
		fs.rmSync(root, {recursive: true, force: true, maxRetries: 5});
	}
};
/*
Everybody writes for a while, each into tiddlers of its own, so that nobody has to be asked. Meanwhile connections break and programs are started again.
In the end all have what was written last everywhere, and nobody has been asked.
*/
module.exports.storm = async(ms, seed = 1) => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "td-storm-")), all = ["pc", "phone", "tablet"].map(name => program(root, name)), [pc, ...others] = all, wanted = {}, count = {saves: 0, broken: 0, restarts: 0};
	const random = n => { seed = (seed * 48271) % 2147483647; return seed % n; };
	try {
		const wiki = pc.add("Notes.html", [{title: "start", text: "x"}]), files = new Map([[pc, wiki]]);
		for(const d of others) { await pc.ask("link", "wikifile://" + wiki, await pair(pc, d)); const file = arrivesAt(d, "Notes"); await until(() => d.links().length === 1 && fs.existsSync(file), "it arrives"); files.set(d, file); }
		for(const end = Date.now() + ms; Date.now() < end;) {
			const d = all[random(3)], what = random(12);
			if(what < 8) {
				const title = d.name + " " + random(4), text = random(5) ? "text " + count.saves : null;
				d.save(files.get(d), {[title]: text});
				if(text === null) { delete wanted[title]; } else { wanted[title] = text; }
				count.saves++;
			} else if(what < 11) { const far = others[random(2)]; far.devices.pause(); far.devices.start(); count.broken++; } else if(d !== pc || !random(3)) { await d.devices.close(); d.open(); count.restarts++; }
			await sleep(random(40));
		}
		await until(() => all.every(d => { try { assert.deepEqual(textsIn(files.get(d)), Object.assign({start: "x"}, wanted)); return true; } catch(e) { return false; } }), "all have everything", 20000).catch(e => { for(const d of all) { console.error(d.name, JSON.stringify(textsIn(files.get(d))), JSON.stringify(d.links())); } console.error("wanted", JSON.stringify(wanted)); throw e; });
		await until(() => pc.links().every(l => !l.working), "quiet");
		assert(pc.links().every(l => !l.waiting && !l.why), "somebody has been asked: " + JSON.stringify(pc.links()));
		return count;
	} finally {
		await Promise.all(all.map(d => d.devices.close()));
		await sleep(50);
		await require("../src/brain/helper").settled();
		fs.rmSync(root, {recursive: true, force: true, maxRetries: 5});
	}
};
Object.assign(module.exports, {program, textsIn, wikiWith, arrivesAt, tools});
if(require.main === module && process.argv[2] === "storm") { module.exports.storm(+process.argv[3], +process.argv[4]).then(c => { console.log(JSON.stringify(c)); process.exit(0); }, e => { console.error(e); process.exit(1); }); } else if(require.main === module) { module.exports().then(() => { console.log("devices passed"); process.exit(0); }, e => { console.error(e); process.exit(1); }); }
