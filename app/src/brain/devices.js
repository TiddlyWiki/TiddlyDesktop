/*
Keeps wikis the same on several devices. SYNC.md says how it works and why. The same on the desktop and on Android.

A program is either the computer in the middle, which the others connect to, or one of the others, or none of both. So there is never a circle.
In the middle:  it listens, and compares and merges (sync.js) whenever something has been saved on one of the two sides.
Another device: it connects whenever it can, and hands over or changes a wiki as it is asked to. It never shows anything but the wikis that have
been chosen for this, neither their names nor where they are, apart from what the user needs to see to find "the same wiki" again.

A link is one wiki that is kept the same with one device. Its number is what both call it by; where the file is, each knows only for itself.

Nobody trusts the other side more than it has to, as one of the devices may be stolen or taken over. Whoever is asked for a wiki that is there already asks its own
user first: until then the link is `asked` here and `waits` there, and nothing goes over it. A new wiki comes without a question, but only into a folder of its own.
*/
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), wire = require("./wire"), {meet, agreed, survey, sumOf} = require("./sync"), {format} = require("./address"), {writeWiki} = require("./save"), {stampOf, tidy, isWiki, kindIn} = require("./files"), {say} = require("./texts");
const {Line, LIMITS, plain: line} = wire, PROTOCOL = 1, NOWHERE = {role: "", port: 0, counter: 0, devices: [], hub: null, links: []};
// How often in a day: new wikis from one device, its wishes for one that is there already, and its questions for those of the same name
const MOST = {make: 300, join: 100, offer: 500};
// look: how often to see whether something else has written to a file, code: how long a code is good for, again: the pauses between two tries to connect
// fresh: how long the first connection after a pairing may take. If there is none, the computer does not know this device.
const TIMES = {look: 15000, fresh: 60000, code: 300000, again: [1000, 2000, 5000, 10000, 20000, 30000, 60000], refused: 300000, connect: 2500};

const told = message => Object.assign(new Error(message), {told: message}), random = n => crypto.randomBytes(n);
const isStrings = o => !!o && typeof o === "object" && !Array.isArray(o) && Object.values(o).every(v => typeof v === "string");
const tiddlersOf = list => { if(!Array.isArray(list) || !list.every(f => isStrings(f) && f.title)) { throw new Error("These are no tiddlers"); } return list; };
const text = value => { if(typeof value !== "string" || !value) { throw new Error("This is no text"); } return value; };

// The name for a file that somebody else has given a name to, which may be anything
function fileName(name) {
	const base = line(name, 200).split(/[\\/]/).pop().replace(/[<>:"|?*]/g, " ").replace(/\.(?:html?|hta)$/i, "").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 80).trim();
	return (/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(base) ? "_" + base : base || "Wiki") + ".html";
}

/*
data      the folder with the user's data
keeper    see keeper.js
tell      tell(event, value) reaches the backstage wiki
name      () => what this device is called for others
folder    () => where new wikis go
platform  such as "linux" or "android"
*/
module.exports = ({data, keeper, tell, name, folder, platform, times = {}, limits = {}, hosts = wire.addresses}) => {
	const own = path.join(data, "sync"), file = path.join(own, "devices.json"), T = Object.assign({}, TIMES, times), L = Object.assign({}, LIMITS, limits);
	let store = Object.assign({id: random(8).toString("hex"), salt: random(16).toString("hex")}, structuredClone(NOWHERE)), wikis = [], ended = false, announced = false, problem = "";
	try { store = Object.assign(store, JSON.parse(fs.readFileSync(file, "utf8"))); } catch(e) { if(e.code !== "ENOENT") { console.error("Sync: " + e.message); try { fs.renameSync(file, file + ".damaged"); } catch(e2) { /* it stays */ } } }

	// A link without the other side would be one that nobody can stop
	store.links = store.links.filter(l => store.hub ? !l.device : store.devices.some(d => d.id === l.device));

	// What others call a wiki that is not a link yet. It says nothing about where it is, and nobody can guess it.
	const refOf = url => sumOf(store.salt + " " + url).slice(0, 24);

	// ---- What is remembered ----

	// Only for this user: there are keys in it, and tiddlers that wait for a decision
	function write(target, value) {
		fs.mkdirSync(own, {recursive: true, mode: 0o700});
		const fresh = target + ".new", handle = fs.openSync(fresh, "w", 0o600);
		try { fs.writeFileSync(handle, JSON.stringify(value)); fs.fsyncSync(handle); } finally { fs.closeSync(handle); }
		fs.renameSync(fresh, target);
	}
	const save = () => write(file, store), memoryOf = n => path.join(own, n + ".json");
	const read = n => { try { return JSON.parse(fs.readFileSync(memoryOf(n), "utf8")); } catch(e) { return {}; } };
	const isMiddle = () => store.role === "middle", linksAt = target => store.links.filter(l => l.path === target), has = link => store.links.includes(link);

	// The windows show what is going on, but not every step of it
	function changed() {
		if(announced || ended) { return; }
		announced = true;
		setTimeout(() => {
			announced = false;
			// Whatever is wrong here, saving goes on
			try { if(!ended) { tell("sync", now()); tellWikis(); } } catch(e) { console.error("Sync: " + e.message); }
		}, 30);
	}
	const now = () => ({
		role: store.role, id: store.id, name: name(), port: server ? server.port : 0, hosts: isMiddle() || pairing ? hosts() : [], problem, folder: folder(),
		pairing: pairing && {step: pairing.step, code: pairing.code || "", picture: pairing.picture || "", until: pairing.until || 0, name: pairing.name || "", digits: pairing.digits || "", why: pairing.why || ""},
		devices: store.devices.map(d => ({id: d.id, name: d.name, platform: d.platform, time: d.time || 0, here: guests.has(d.id)})),
		hub: store.hub && {name: store.hub.name, time: store.hub.time || 0, here: !!hub, typed: store.hub.typed || "", refused},
		links: store.links.map(l => ({n: l.n, url: l.url, device: l.device || "", name: ((isMiddle() ? deviceOf(l) : store.hub) || {}).name || "", here: isMiddle() ? guests.has(l.device) : !!hub, ready: !!(l.ready || !isMiddle()), time: l.time || 0, waiting: l.waiting || 0,
			whole: !!l.whole, why: l.why || "", working: working.has(l.n), asked: !!l.asked, waits: !!l.waits || (isMiddle() && !l.ready && !l.asked && !!l.same)}))
	});
	const deviceOf = link => store.devices.find(d => d.id === link.device);

	function drop(link) {
		store.links = store.links.filter(l => l !== link);
		tidy(memoryOf(link.n));
		stamps.delete(link.n);
		for(const guest of guests.values()) { guest.lists.delete(link.n); }
	}

	// ---- Wikis that come from another device ----

	function make(wanted, content, title) {
		if(!isWiki(text(content))) { throw told(say("Sync/NotAWiki")); }
		const {name: stem, ext} = path.parse(fileName(wanted)), where = folder();
		fs.mkdirSync(where, {recursive: true});
		for(let n = 1; ; n++) {
			// A wiki may read what is in its folder, and has its pictures there. So each gets one of its own.
			const called = stem + (n > 1 ? " " + n : ""), own = path.join(where, called), target = path.join(own, called + ext);
			try { fs.mkdirSync(own); } catch(e) { if(e.code === "EEXIST") { continue; } throw e; }
			try { writeWiki(target, content); } catch(e) { tidy(own); throw e; }
			return enlist(target, title, kindIn(content));
		}
	}
	// from: the device in the store that wants something, or the computer in the middle. Nobody can fill the disk, or ask until somebody says yes by mistake.
	function may(from, what) {
		const day = Math.floor(Date.now() / 86400000);
		if(!from.today || from.today.day !== day) { from.today = {day}; }
		if((from.today[what] || 0) >= MOST[what]) { throw told(say("Sync/TooMany", MOST[what])); }
	}
	function count(from, what) { may(from, what); from.today[what] = (from.today[what] || 0) + 1; }
	function enlist(target, title, kind) {
		const url = format("file", target);
		tell("wiki-opened", {url, kind});
		if(title) { tell("wiki-title", {url, kind, title: line(title, 200)}); }
		return {url, path: target};
	}
	// A wiki of the same name may well be the same wiki, but only the user knows
	const stemOf = s => s.toLowerCase().replace(/\.html?$/, ""), nameIn = url => url.split(/[\\/]/).pop();
	const alike = (list, {name, title}) => list.filter(w => stemOf(w.name) === stemOf(name) || (title && w.title === title));
	const about = ({url, title}) => ({ref: refOf(url), name: nameIn(url), title: title || ""});
	const aboutAll = list => Array.isArray(list) ? list.slice(0, 2000).filter(isStrings).map(w => ({ref: line(w.ref, 30), name: line(w.name, 200), title: line(w.title, 200)})) : [];
	const pathOf = url => path.resolve(url.replace(/^wikifile:\/\//, ""));
	// known(found): called with what list() says about the text
	const wholeOf = async(link, known = () => {}) => { const copy = keeper.copyOf(link), found = await copy.list(), content = await copy.whole(found.sum); known(found); return content; };

	// ---- In the middle ----

	let server = null, calls = null, starting = null;
	const guests = new Map(); // id of a device -> {line, lists, ready}

	async function listen() {
		if(server || ended || !(store.devices.length || pairing)) { return; }
		starting = starting || (async() => {
			// The same port always, as the others remember it. Which one it is does not matter, only that it is not one the system gives away by itself.
			for(let i = 0; i < 20; i++) {
				const port = store.port || 21000 + random(2).readUInt16BE(0) % 9000;
				try {
					server = await wire.listen({port, keyOf, onGuest, limits: L});
					problem = "";
					if(store.port !== port) { store.port = port; save(); }
					calls = wire.answerCalls({port, keys: () => store.devices.map(d => Buffer.from(d.key, "base64"))});
					break;
				} catch(e) {
					problem = store.port ? say("Sync/PortTaken", store.port) : e.message;
					if(store.port || e.code !== "EADDRINUSE") { break; }
				}
			}
			starting = null;
			changed();
		})();
		await starting;
		// It has been called off meanwhile
		if(server && !store.devices.length && !pairing) { silence(); }
	}
	function silence() {
		if(calls) { calls.close(); }
		if(server) { server.close(); }
		server = calls = null;
	}
	function keyOf(who) {
		if(pairing && pairing.key && who === "pair:" + pairing.id) { return !pairing.used && Date.now() < pairing.until ? pairing.key : null; }
		const device = store.devices.find(d => d.id === who);
		return device ? Buffer.from(device.key, "base64") : null;
	}
	function onGuest(socket, who) {
		if(who.startsWith("pair:")) { return stranger(socket); }
		const device = store.devices.find(d => d.id === who), old = guests.get(who);
		if(!device) { return socket.destroy(); }
		// It has lost the connection before we have noticed
		if(old) { old.line.close(); }
		const guest = {lists: new Map(), device, ready: false};
		guest.line = new Line(socket, {limit: L.large, limits: L, answers: forGuest(guest), onClose: () => { if(guests.get(who) === guest) { guests.delete(who); device.time = Date.now(); if(!ended) { save(); } changed(); } }});
		guests.set(who, guest);
		changed();
	}

	// What a device can ask, about its own links only
	function forGuest(guest) {
		const {device} = guest, known = () => { if(!store.devices.includes(device)) { throw told(say("Sync/NoLink")); } };
		// even: also one that nobody has allowed yet
		const linkOf = (n, even) => { const link = store.links.find(l => l.n === n && l.device === device.id); if(!link || (link.asked && !even)) { throw told(say("Sync/NoLink")); } return link; };
		const free = () => { const taken = new Set(store.links.filter(l => l.device === device.id).map(l => l.url)); return wikis.filter(w => !taken.has(w.url)); };
		const link = (wiki, how) => { const made = Object.assign({n: ++store.counter, device: device.id}, wiki, how); store.links.push(made); save(); changed(); return made.n; };
		const all = {
			// links: the numbers of those it has. One that it does not have any more has been stopped there while nobody was listening.
			hello({protocol, name: called, platform: kind, links, wikis: list}) {
				if(protocol !== PROTOCOL) { throw told(say("Sync/OtherVersion")); }
				const there = new Set(Array.isArray(links) ? links : []);
				for(const l of store.links.filter(l => l.device === device.id && (l.ready || l.asked) && !there.has(l.n))) { drop(l); }
				Object.assign(device, {name: line(called) || device.name, platform: line(kind, 20), time: Date.now(), wikis: aboutAll(list)});
				guest.ready = true;
				save();
				changed();
				setImmediate(() => store.links.filter(l => l.device === device.id).forEach(l => wish(l)));
				return {protocol: PROTOCOL, name: name(), hosts: hosts(), links: linksFor(device)};
			},
			wikis(list) { device.wikis = aboutAll(list); save(); changed(); return null; },
			// It has the file of this link now
			ready(n) { const l = linkOf(n); l.ready = true; delete l.same; delete l.why; save(); changed(); wish(l); return null; },
			// Or it could not make it
			failed(n, why) { const said = line(why, 300); linkOf(n).why = !said || said === "failed" ? say("Sync/WrongThere", device.name) : said; save(); changed(); return null; },
			saved(n) { wish(linkOf(n)); return null; },
			// It wants to have one of its wikis here as well. First, is there one that may be the same? Then it goes to that one, or a new one is made.
			// How often it may ask is limited, as it learns something about the names here.
			offer: wiki => { count(device, "offer"); return alike(free().map(w => Object.assign(about(w))), {name: line(wiki.name, 200), title: line(wiki.title, 200)}).slice(0, 20); },
			// Somebody has to say yes to that here
			join(ref) { const wiki = free().find(w => refOf(w.url) === ref); if(!wiki) { throw told(say("Sync/NoLink")); } count(device, "join"); return link({url: wiki.url, path: pathOf(wiki.url)}, {ready: false, asked: true}); },
			async give(wiki, content) {
				count(device, "make");
				const made = make(line(wiki.name, 200), content, line(wiki.title, 200)), found = await keeper.copyOf(made).list().catch(() => null);
				// It may have been removed meanwhile. The wiki stays, but nothing is synced.
				known();
				const n = link(made, {ready: true});
				// From now on it is known what both have had, even if somebody writes something before they meet for the first time
				write(memoryOf(n), agreed(found && found.sum === sumOf(content) ? found : survey(content)));
				return n;
			},
			// For the file it is going to make
			whole: async n => { const l = linkOf(n); return wholeOf(l, found => { if(!l.ready && has(l)) { write(memoryOf(n), agreed(found)); } }); },
			stop(n) { drop(linkOf(n, true)); save(); changed(); return null; },
			rows: n => turned(rowsOf(linkOf(n))),
			decide: (n, choices) => decideHere(linkOf(n), turnedChoices(choices)),
			forget() { setImmediate(() => forget(device)); return null; }
		};
		// Nothing for one that has just been removed, even if it is still on the line
		return Object.fromEntries(Object.entries(all).map(([what, f]) => [what, async(...args) => { known(); const answer = await f(...args); known(); return answer; }]));
	}
	const linksFor = device => store.links.filter(l => l.device === device.id).map(l => { const {name, title} = about(wikis.find(w => w.url === l.url) || l); return {n: l.n, name, title, ready: !!l.ready, same: l.same || "", asked: !!l.asked}; });
	const tellLinks = device => { const guest = guests.get(device.id); if(guest && guest.ready) { guest.line.ask("links", linksFor(device)).catch(() => { /* it hears of them the next time */ }); } };
	function forget(device) {
		const guest = guests.get(device.id);
		for(const l of store.links.filter(l => l.device === device.id)) { drop(l); }
		store.devices = store.devices.filter(d => d !== device);
		if(!store.devices.length) { store.role = ""; }
		save();
		if(guest) { guest.line.ask("forgotten").catch(() => {}); setTimeout(() => guest.line.close(), 300); }
		if(!store.devices.length && !pairing) { setTimeout(() => { if(!store.devices.length && !pairing) { silence(); changed(); } }, 500); }
		changed();
	}

	/*
	One meeting after the other for each wiki, as one may change what the next is about. Several wishes for the same are one.
	*/
	const lines = new Map(), wished = new Set(), working = new Set(), stamps = new Map();
	// How the file is right before it is read. Whatever something else writes from then on is noticed the next time that somebody looks.
	const mark = link => { try { stamps.set(link.n, stampOf(link.path)); } catch(e) { /* it is missing, and whoever reads it says so */ } };
	// from: the name of the other side
	const wordsFor = (e, from) => e.changed ? say("Save/SameMoment") : e.gone ? say("Sync/Away", from) : e.code === "ENOENT" ? say("Sync/Missing") : e.there && e.message === "failed" ? say("Sync/WrongThere", from) : e.message;
	function inTurn(target, action) {
		const next = (lines.get(target) || Promise.resolve()).then(action);
		const quiet = next.catch(() => {}).then(() => { if(lines.get(target) === quiet) { lines.delete(target); } });
		lines.set(target, quiet);
		return next;
	}
	function wish(link) {
		const guest = guests.get(link.device);
		if(!guest || !guest.ready || !link.ready || wished.has(link.n)) { return; }
		wished.add(link.n);
		inTurn(link.path, () => { wished.delete(link.n); return hold(link); }).catch(e => { console.error("Sync: " + e.message); });
	}
	async function hold(link, decided) {
		const guest = guests.get(link.device);
		if(!guest || !guest.ready || !has(link) || ended) { return null; }
		const memory = read(link.n), far = guest.line, known = guest.lists;
		// A link that has been stopped meanwhile must not leave anything behind
		const still = () => { if(!has(link)) { throw Object.assign(new Error("This is over"), {gone: true}); } };
		const there = {
			async list() {
				const before = known.get(link.n), answer = await far.ask("list", link.n, before ? before.sum : "");
				if(before && answer && answer.same === true) { return Object.assign({}, before, {seen: answer.seen}); }
				const {sum, kind = "", secret, engine = {id: "", version: ""}, list = [], seen = 0} = answer;
				if(typeof sum !== "string" || !sum || !isStrings(engine) || !Array.isArray(list) || !list.every(e => Array.isArray(e) && e.length === 2 && e.every(s => typeof s === "string"))) { throw new Error("This is no list"); }
				const found = {sum, kind, secret: !!secret, engine, list, seen};
				known.set(link.n, found);
				return found;
			},
			get: async(sum, titles) => { const found = await far.ask("get", link.n, sum, titles); return tiddlersOf(found); },
			whole: async sum => { const found = text(await far.ask("whole", link.n, sum)); if(sumOf(found) !== sum || !isWiki(found)) { throw new Error("Something has been damaged on the way"); } return found; },
			async apply(sum, change) { const {sum: fresh} = await far.ask("apply", link.n, sum, change); known.delete(link.n); return {sum: text(fresh)}; }
		};
		working.add(link.n);
		changed();
		mark(link);
		let result = null;
		try {
			result = await meet({here: keeper.copyOf(link, still), there, memory, decided, save: () => { still(); write(memoryOf(link.n), memory); }});
			Object.assign(link, {time: Date.now(), waiting: result.waiting.length, whole: result.waiting.some(w => w.whole), why: ""});
			// What has come from this one is news for the others
			if(result.taken.length || result.engine === "taken") { linksAt(link.path).filter(l => l !== link).forEach(wish); }
		} catch(e) {
			known.delete(link.n);
			if(e.gone || !has(link) || ended) { return null; }
			link.why = wordsFor(e, guest.device.name);
			if(e.changed) { setTimeout(() => { if(has(link)) { wish(link); } }, 2000).unref(); }
			if(decided) { throw told(link.why); }
		} finally {
			working.delete(link.n);
			if(has(link) && !ended) {
				save();
				far.ask("status", link.n, {time: link.time || 0, waiting: link.waiting || 0, whole: !!link.whole, why: link.why || ""}).catch(() => { /* it has gone */ });
			}
			changed();
		}
		return result;
	}

	// ---- What somebody has to decide ----

	// From the side of the computer in the middle. `id` says which two versions are shown, as they may change while somebody is still reading.
	const rowsOf = link => (read(link.n).waiting || []).map(({title, mine, theirs, sums, whole}) => ({title, mine: mine || null, theirs: theirs || null, whole: !!whole, id: String(sums)}));
	const turned = rows => rows.map(r => Object.assign({}, r, {mine: r.theirs, theirs: r.mine})), OTHER = {mine: "theirs", theirs: "mine", both: "both"};
	const turnedChoices = choices => choices.map(c => Object.assign({}, c, {choice: OTHER[c.choice]}));
	// choices: [{title, id, choice: "mine" | "theirs" | "both"}]. "both" is for whole wikis: the version of the device gets a file of its own here. Returns where that is, or null.
	const decideHere = (link, choices) => inTurn(link.path, async() => {
		const guest = guests.get(link.device);
		if(!guest || !guest.ready) { throw told(say("Sync/Away", (deviceOf(link) || {}).name || "")); }
		const waiting = new Map(rowsOf(link).map(r => [r.title, r.id])), fit = choices.filter(c => isStrings(c) && waiting.get(c.title) === c.id), decided = new Map();
		let beside = null;
		for(const {title, choice} of fit) {
			if(choice === "both" && title === "") {
				const {name: stem} = path.parse(link.path), content = await guest.line.ask("whole", link.n, "").catch(e => { throw told(wordsFor(e, guest.device.name)); });
				if(!has(link)) { throw told(say("Sync/NoLink")); }
				beside = make(stem + " (" + guest.device.name + ")", content, "").path;
			}
			decided.set(title, choice === "theirs" ? "theirs" : "mine");
		}
		await hold(link, decided);
		return beside && path.basename(beside);
	});

	// ---- Another device ----

	let hub = null, reaching = null, timer = null, tries = 0, refused = false, paused = false;
	const mine = n => { const link = store.links.find(l => l.n === n); if(!link) { throw told(say("Sync/NoLink")); } return link; };
	// What the computer may touch: not what nobody has allowed here yet
	const granted = n => { const link = mine(n); if(link.asked) { throw told(say("Sync/NoLink")); } return link; };
	const forHub = {
		links: list => take(list).then(() => null),
		async list(n, known) {
			const link = granted(n);
			mark(link);
			const found = await keeper.copyOf(link).list();
			// The program was ended right after a change has been written, and has not said so any more
			if(link.noted) { if(link.noted.sum === found.sum) { link.seen = link.noted.n; } delete link.noted; save(); }
			return known === found.sum ? {same: true, seen: link.seen || 0} : Object.assign({}, found, {seen: link.seen || 0});
		},
		get: (n, sum, titles) => keeper.copyOf(granted(n)).get(sum, titles),
		whole: (n, sum) => sum ? keeper.copyOf(granted(n)).whole(sum) : wholeOf(granted(n)),
		async apply(n, sum, {n: number, set = [], remove = [], frame = null, text: instead = null}) {
			const link = granted(n), change = {n: number, set: tiddlersOf(set), remove: remove.map(String), frame: frame && text(frame), text: instead && text(instead)};
			if((change.frame && !isWiki(change.frame)) || (change.text && !isWiki(change.text))) { throw told(say("Sync/NotAWiki")); }
			const made = await keeper.copyOf(link, (c, fresh) => { if(!has(link)) { throw told(say("Sync/NoLink")); } link.noted = {n: number, sum: fresh}; save(); }).apply(sum, change);
			link.seen = number;
			delete link.noted;
			save();
			return made;
		},
		status(n, {time, waiting, whole, why}) { Object.assign(granted(n), {time: +time || 0, waiting: +waiting || 0, whole: !!whole, why: line(why, 300)}); save(); changed(); return null; },
		forgotten() { leaveHub(); return null; }
	};

	function connectSoon(at = T.again[Math.min(tries, T.again.length - 1)]) {
		clearTimeout(timer);
		if(!store.hub || ended || paused) { return; }
		timer = setTimeout(connect, at);
		timer.unref();
	}
	const split = (host, port) => { const m = /^(.+?):(\d{1,5})$/.exec(host); return m && !m[1].includes(":") ? [m[1], +m[2]] : [host, port]; };
	// One address after the other, as two connections at once would throw each other out
	async function reach(list, port, who, key) {
		let last = null;
		for(const at of [...new Set(list.filter(Boolean))]) {
			const [host, own] = split(at, port);
			try { return {at, socket: await wire.connect({host, port: own, name: who, key, wait: T.connect})}; } catch(e) { if(!last || e.refused) { last = e; } }
		}
		throw last || new Error(say("Sync/NotReached"));
	}
	function connect() {
		if(reaching || hub || !store.hub || ended || paused) { return reaching; }
		clearTimeout(timer);
		return reaching = (async() => {
			const to = store.hub, key = Buffer.from(to.key, "base64");
			try {
				let found = await reach([to.good, to.typed, ...to.hosts], to.port, to.id, key).catch(e => { if(e.refused) { throw e; } return null; });
				if(!found) {
					const host = await wire.call({port: to.port, key});
					found = await reach([host], to.port, to.id, key);
				}
				if(store.hub !== to || ended || paused) { return found.socket.destroy(); }
				const far = new Line(found.socket, {limit: L.large, limits: L, answers: forHub, onClose: () => { if(hub === far) { hub = null; if(store.hub) { store.hub.time = Date.now(); if(!ended) { save(); } } } changed(); connectSoon(); }});
				const list = free().map(about);
				toldWikis = JSON.stringify(list);
				const {name: called, hosts: others, links} = await far.ask("hello", {protocol: PROTOCOL, name: name(), platform, links: store.links.map(l => l.n), wikis: list});
				Object.assign(to, {good: found.at, name: line(called) || to.name, hosts: Array.isArray(others) ? others.map(h => line(h)).slice(0, 5) : to.hosts, time: Date.now(), why: ""});
				hub = far;
				delete to.fresh;
				tries = 0;
				refused = false;
				save();
				changed();
				await take(links);
			} catch(e) {
				tries++;
				// Our key is worth nothing there any more. It may still be another computer at the old address, so go on, but not every minute.
				refused = !!e.refused;
				if(e.there) { to.why = e.message; }
				// The line has broken while both were saying yes, and the computer has not written down who we are
				if(to.fresh && store.hub === to && !e.there && Date.now() - to.fresh > T.fresh) { leaveHub(); pairing = {step: "failed", why: say("Sync/Broken")}; }
				else { connectSoon(refused && !to.fresh ? T.refused : undefined); }
				changed();
			} finally { reaching = null; }
		})();
	}
	// The links as the computer in the middle has them now
	let taking = Promise.resolve(), toldWikis = "";
	// The computer knows which wikis are here that are not synced, to find those that may be the same. That changes with the list and with the links.
	function tellWikis() {
		if(!hub) { return; }
		const list = free().map(about), text = JSON.stringify(list);
		if(text !== toldWikis) { toldWikis = text; hub.ask("wikis", list).catch(() => { /* with the next hello */ }); }
	}
	const take = list => {
		// One that is made while this list waits for its turn is not in it
		const before = [...store.links];
		return taking = taking.catch(() => {}).then(() => takeNow(list, before));
	};
	async function takeNow(list, before) {
		if(!Array.isArray(list)) { return; }
		for(const link of before.filter(l => has(l) && !list.some(o => o && o.n === l.n))) { drop(link); }
		// One that does not work does not keep the others from coming. The computer shows why.
		for(const l of list) { try { await takeOne(l || {}); } catch(e) { if(!hub) { throw e; } console.error("Sync: " + e.message); hub.ask("failed", l.n, e.told || (e.there ? e.message : "failed")).catch(() => { /* it is gone */ }); } }
		save();
		changed();
	}
	async function takeOne({n, name: called, title, ready, same, asked}) {
		if(!Number.isInteger(n) || !hub) { return; }
		const known = store.links.find(l => l.n === n), wiki = !known && same && free().find(w => refOf(w.url) === same);
		// Somebody has to say yes, there or here
		if(asked) { if(known) { known.waits = true; } return; }
		if(known) { delete known.waits; if(ready || known.asked) { return; } }
		if(wiki) { store.links.push({n, url: wiki.url, path: pathOf(wiki.url), asked: true}); save(); changed(); return; }
		if(!known) {
			const from = store.hub;
			may(from, "make");
			const content = await hub.ask("whole", n);
			if(store.hub !== from) { return; }
			count(from, "make");
			store.links.push(Object.assign({n}, make(called, content, title)));
		}
		save();
		changed();
		await hub.ask("ready", n);
	}
	const free = () => wikis.filter(w => !store.links.some(l => l.url === w.url));
	function leaveHub() {
		for(const link of [...store.links]) { drop(link); }
		Object.assign(store, {role: "", hub: null, links: []});
		save();
		clearTimeout(timer);
		if(hub) { const far = hub; hub = null; setTimeout(() => far.close(), 200); }
		changed();
	}

	// ---- Two that do not know each other ----

	let pairing = null;
	function endPairing(why = "") {
		if(!pairing) { return; }
		const {line: far, timer} = pairing;
		clearTimeout(timer);
		pairing = why ? {step: "failed", why} : null;
		if(far) { far.close(); }
		if(!store.devices.length) { silence(); }
		changed();
	}
	async function invite() {
		if(store.hub) { throw new Error(say("Sync/IsDevice", store.hub.name)); }
		endPairing();
		const mine = pairing = {step: "starting", id: random(6).toString("hex"), key: random(32), until: Date.now() + T.code, used: false};
		mine.timer = setTimeout(() => { if(pairing === mine) { endPairing(say("Sync/TooLate")); } }, T.code);
		mine.timer.unref();
		await listen();
		if(pairing !== mine) { return null; }
		if(!server) { endPairing(problem || say("Sync/NotReached")); return null; }
		mine.code = wire.writeCode({port: server.port, name: mine.id, key: mine.key, hosts: hosts()});
		mine.picture = picture(mine.code);
		mine.step = "code";
		changed();
		return mine.code;
	}
	// Somebody has the code
	async function stranger(socket) {
		const mine = pairing;
		if(!mine || mine.used) { return socket.destroy(); }
		mine.used = true;
		const far = mine.line = new Line(socket, {limits: L, onClose: () => { if(pairing === mine) { endPairing(say("Sync/Broken")); } }, answers: {no() { setImmediate(() => { if(pairing === mine) { endPairing(say("Sync/RefusedThere")); } }); return null; }}});
		try {
			const {id, name: called, platform: kind} = await far.ask("who"), digits = await wire.compareAsHost(far);
			if(pairing !== mine) { return; }
			Object.assign(mine, {step: "digits", digits, other: line(id, 40), name: line(called) || "?", platform: line(kind, 20)});
			changed();
		} catch(e) { if(pairing === mine) { endPairing(say("Sync/Broken")); } }
	}
	async function allow(yes) {
		const mine = pairing;
		if(!mine || !/^(?:digits|compare)$/.test(mine.step)) { return; }
		if(!yes) { await mine.line.ask("no").catch(() => {}); return endPairing(); }
		if(mine.step === "compare") { return mine.agree(); }
		mine.step = "there";
		changed();
		const device = {id: random(8).toString("hex"), other: mine.other, name: mine.name, platform: mine.platform, key: random(32).toString("base64"), time: Date.now(), wikis: []};
		// The other side answers as soon as somebody has said yes there, too
		try { await mine.line.askFor(T.code, "welcome", {id: device.id, key: device.key, port: server.port, hosts: hosts(), name: name()}); } catch(e) { if(pairing === mine) { endPairing(say("Sync/Broken")); } return; }
		if(pairing !== mine) { return; }
		// It has forgotten us, and has come again
		for(const old of store.devices.filter(d => d.other && d.other === device.other)) { forget(old); }
		store.devices.push(device);
		store.role = "middle";
		save();
		endPairing();
	}
	// The other side, with the code. address: where to look for the computer, if somebody knows better
	async function join(code, address = "") {
		const found = wire.readCode(String(code));
		if(!found) { throw new Error(say("Sync/NoCode")); }
		if(store.devices.length) { throw new Error(say("Sync/IsMiddle")); }
		if(store.hub) { leaveHub(); }
		endPairing();
		const mine = pairing = {step: "connecting"};
		changed();
		let socket;
		try { ({socket} = await reach([address, ...found.hosts], found.port, "pair:" + found.name, found.key)); } catch(e) {
			if(pairing === mine) { endPairing(e.refused ? say("Sync/CodeUsed") : say("Sync/NotReached")); }
			return;
		}
		if(pairing !== mine) { return socket.destroy(); }
		/*
		Both sides have to say yes. The number only helps if somebody has compared it before this device trusts the computer: whoever has seen the
		code could be at the other end of the line.
		*/
		const over = () => { if(pairing === mine) { endPairing(); connect(); } };
		const finish = () => {
			if(!mine.agreed || !mine.welcome || pairing !== mine) { return; }
			const {hub: found, done} = mine.welcome;
			Object.assign(store, {hub: found, role: "device"});
			save();
			tries = 0;
			mine.step = "finishing";
			// It hangs up when it has written down who we are
			mine.timer = setTimeout(over, 3000);
			done(null);
		};
		mine.agree = () => { mine.agreed = true; mine.step = "agreed"; changed(); finish(); };
		// The computer hangs up as soon as everything has been said
		const far = mine.line = new Line(socket, {limits: L, onClose: () => { if(mine.step === "finishing") { over(); } else if(pairing === mine) { endPairing(say("Sync/Broken")); } }, answers: Object.assign(wire.compareAsGuest(() => far, digits => { Object.assign(mine, {step: "compare", digits}); changed(); }), {
			who: () => ({id: store.id, name: name(), platform}),
			no() { setImmediate(() => { if(pairing === mine) { endPairing(say("Sync/Refused")); } }); return null; },
			welcome({id, key, port, hosts: others, name: called}) {
				if(!/^(?:compare|agreed)$/.test(mine.step) || mine.welcome || typeof id !== "string" || typeof key !== "string" || Buffer.from(key, "base64").length !== 32) { throw new Error("Not now"); }
				const answer = new Promise(done => { mine.welcome = {done, hub: {id, key, port: +port || found.port, hosts: Array.isArray(others) ? others.map(h => line(h)).slice(0, 5) : found.hosts, typed: address, good: "", name: line(called) || "?", time: Date.now(), fresh: Date.now()}}; });
				finish();
				return answer;
			}
		})});
	}

	// ---- What the windows ask for ----

	const wikiOf = url => { const wiki = wikis.find(w => w.url === url); if(!wiki) { throw new Error(say("Copy/NoWikiAt", url)); } return wiki; }, linkOf = n => mine(+n), linking = new Set();
	const online = () => { if(!hub) { throw new Error(say("Sync/Away", store.hub ? store.hub.name : "")); } return hub; };
	const answers = {
		"sync-now": () => { if(store.hub && !hub) { tries = 0; connect(); } store.links.forEach(trigger); return now(); },
		"sync-invite": () => invite(),
		"sync-allow": yes => allow(yes === true || yes === "yes"),
		"sync-cancel": () => { endPairing(); return null; },
		"sync-join": (code, address) => join(code, address),
		// The computer can also be reached at this address, for example in a VPN
		"sync-address"(address) { if(store.hub) { Object.assign(store.hub, {typed: line(address, 200), good: ""}); save(); tries = 0; connect(); changed(); } return null; },
		"sync-forget"(id) { const device = store.devices.find(d => d.id === id); if(device) { forget(device); } return null; },
		async "sync-leave"() { if(hub) { await hub.ask("forget").catch(() => {}); } if(store.hub) { leaveHub(); } return null; },
		/*
		Keep this wiki the same with that device, or with the computer in the middle. Returns the wikis there that may be the same one, and does
		nothing yet if there are any. The answer comes as `same`: the ref of one of them, or "new".
		*/
		async "sync-link"(url, id, same = "") {
			const wiki = wikiOf(url), info = about(wiki);
			if(isMiddle()) {
				const device = store.devices.find(d => d.id === id);
				if(!device || store.links.some(l => l.url === url && l.device === id)) { return []; }
				const taken = new Set(store.links.filter(l => l.device === id).map(l => l.same)), found = same ? [] : alike((device.wikis || []).filter(w => !taken.has(w.ref)), info);
				if(found.length) { return found; }
				store.links.push({n: ++store.counter, device: id, url, path: pathOf(url), ready: false, same: same === "new" ? "" : same});
				save();
				changed();
				tellLinks(device);
				return [];
			}
			if(store.links.some(l => l.url === url) || linking.has(url)) { return []; }
			const to = store.hub;
			linking.add(url);
			try {
				if(!same) { const found = aboutAll(await online().ask("offer", info)); if(found.length) { return found; } }
				const link = {url, path: pathOf(url)}, n = same && same !== "new" ? await online().ask("join", same) : await online().ask("give", info, await wholeOf(link));
				if(!Number.isInteger(n) || store.links.some(l => l.n === n)) { throw new Error("This is no number"); }
				// Disconnected meanwhile, or taken off the list
				if(store.hub !== to || !wikis.some(w => w.url === url)) { if(store.hub === to && hub) { hub.ask("stop", n).catch(() => { /* it notices the next time */ }); } throw new Error(say("Sync/NoLink")); }
				store.links.push(Object.assign({n}, link, same && same !== "new" ? {waits: true} : {}));
				save();
				changed();
				trigger(mine(n));
				return [];
			} finally { linking.delete(url); }
		},
		// The other side wants to have this wiki, too. url: the wiki that the question was about, as the number comes from the other side
		async "sync-agree"(n, yes, url) {
			const link = linkOf(n);
			if(!link.asked || link.url !== url) { return null; }
			if(yes !== true && yes !== "yes") { return answers["sync-stop"](n); }
			delete link.asked;
			if(isMiddle()) { link.ready = true; }
			save();
			changed();
			if(isMiddle()) { tellLinks(deviceOf(link)); wish(link); } else if(hub) { await hub.ask("ready", link.n).catch(() => { /* the next time, see take() */ }); }
			return null;
		},
		"sync-stop"(n) {
			const link = linkOf(n);
			drop(link);
			save();
			changed();
			if(isMiddle()) { const device = deviceOf(link); if(device) { tellLinks(device); } } else if(hub) { hub.ask("stop", link.n).catch(() => { /* it notices the next time */ }); }
			return null;
		},
		async "sync-rows"(n) { const link = linkOf(n), rows = isMiddle() ? rowsOf(link) : await online().ask("rows", link.n); return {url: link.url, name: isMiddle() ? (deviceOf(link) || {}).name : store.hub.name, rows}; },
		"sync-decide": (n, choices) => { const link = linkOf(n); return isMiddle() ? decideHere(link, choices) : online().ask("decide", link.n, choices); }
	};

	// What went wrong is for the user, also if it went wrong on the other side or in between
	for(const [what, f] of Object.entries(answers)) {
		answers[what] = (...args) => {
			const to = store.hub && store.hub.name, clear = e => { throw to ? Object.assign(new Error(wordsFor(e, to)), {told: e.told}) : e; };
			let result;
			try { result = f(...args); } catch(e) { clear(e); }
			return result && typeof result.then === "function" ? result.catch(clear) : result;
		};
	}

	// Something has been saved on this side
	function trigger(link) {
		if(isMiddle()) { return wish(link); }
		if(hub && !link.asked && !link.waits) { hub.ask("saved", link.n).catch(() => { /* all wikis are compared when the connection is there again */ }); }
	}
	// Something else may write to the files, too: another program, or another sync
	const looking = setInterval(() => {
		if(paused) { return; }
		for(const link of store.links) {
			let stamp = "";
			try { stamp = stampOf(link.path); } catch(e) { continue; }
			const before = stamps.get(link.n);
			stamps.set(link.n, stamp);
			if((before && before !== stamp) || link.why) { trigger(link); }
		}
		if(isMiddle() && !server) { listen(); }
	}, T.look);
	looking.unref();

	return {
		answers, now,
		// The wikis in the list: [{url, title}]. One that has been taken off the list is not synced any more.
		wikis(list) {
			const fresh = list.filter(w => w.url.startsWith("wikifile://")), there = new Set(fresh.map(w => w.url)), gone = wikis.filter(w => !there.has(w.url)).map(w => w.url);
			wikis = fresh;
			for(const link of store.links.filter(l => gone.includes(l.url))) { answers["sync-stop"](link.n); }
			changed();
		},
		saved(target) { for(const link of linksAt(target)) { trigger(link); } },
		start() { paused = false; tries = 0; if(store.devices.length) { listen(); } if(store.hub) { connect(); } changed(); },
		// Nobody looks at the app any more, and a phone wants to sleep. Until the next start() nothing connects.
		pause() { paused = true; clearTimeout(timer); if(hub) { hub.close(); } },
		async close() {
			ended = true;
			clearInterval(looking);
			clearTimeout(timer);
			if(pairing && pairing.line) { pairing.line.close(); }
			for(const guest of [...guests.values()]) { guest.line.close(); }
			if(hub) { hub.close(); }
			silence();
			await Promise.all([...lines.values()]);
		},
		get store() { return store; },
		// For the tests
		guests, get hub() { return hub; }
	};
};
// The code as a picture for the camera of a phone. TiddlyWiki has what is needed for it.
function picture(code) {
	const qrcode = require("tiddlywiki/plugins/tiddlywiki/qrcode/files/qrcode/qrcode.js");
	for(let type = 4; type < 20; type++) {
		try {
			const qr = qrcode(type, "M");
			qr.addData(code);
			qr.make();
			const n = qr.getModuleCount(), rows = [];
			for(let y = 0; y < n; y++) { for(let x = 0; x < n; x++) { if(qr.isDark(y, x)) { rows.push("M" + (x + 4) + " " + (y + 4) + "h1v1h-1z"); } } }
			// White around it and black on it, also in a dark palette
			return "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 " + (n + 8) + " " + (n + 8) + "\" shape-rendering=\"crispEdges\"><path fill=\"#fff\" d=\"M0 0h" + (n + 8) + "v" + (n + 8) + "h-" + (n + 8) + "z\"/><path d=\"" + rows.join("") + "\"/></svg>";
		} catch(e) { /* too long for this size */ }
	}
	return "";
}
Object.assign(module.exports, {fileName, picture});
