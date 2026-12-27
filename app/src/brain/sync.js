/*
Brings the copies of a wiki on two devices together, tiddler by tiddler. SYNC.md says why it is done this way.

One of the two is the computer in the middle. It alone compares, merges, and remembers what both last had in common, which is no more than
a short sum for each tiddler. The other device only lists what it has, hands over what it is asked for, and takes the result.

A copy, here or there, is an object with these functions. All of them may take their time, and those of the other device may fail at any moment:
  list()              {sum, kind, secret, engine: {id, version}, list: [[title, sum]…], seen}: what is in the file, and the number of the last offer it has taken
  get(sum, titles)    the fields of these tiddlers, in the same order
  whole(sum)          the whole text
  apply(sum, change)  {sum}, the new one, after it has made the change; change is what `make` takes, and the number n of the offer
All but the first throw a Changed if the file is not the one with this sum any more.
*/
"use strict";
const crypto = require("crypto"), {read, inOrder} = require("./tiddlers"), {older} = require("./files"), {PASSING} = require("./merge");
const CORE = "$:/core", TRIES = 5;

class Changed extends Error { constructor() { super("The wiki has been changed meanwhile"); this.changed = true; } }

const sumOf = data => crypto.createHash("sha256").update(data).digest("base64").slice(0, 22);
// TiddlyWiki forgets an empty text when it saves, and has the fields in another order after it has read them
const tiddlerSum = ({text, ...fields}) => sumOf(JSON.stringify(inOrder(text ? Object.assign(fields, {text}) : fields)));
// Where somebody was, and what is just being written, belongs to one device
const goesAlong = fields => !PASSING.test(fields.title) && !("draft.of" in fields) && fields.title !== CORE;
const WHEN = new Set(["modified", "modifier", "created", "creator"]);
const contentOf = fields => fields && tiddlerSum(Object.fromEntries(Object.entries(fields).filter(([name]) => !WHEN.has(name))));

// Classic 2.0 and later say it in a script, TiddlyWiki 5 in its core, which is a tiddler
function engineOf({tiddlers, frame}) {
	const core = tiddlers.get(CORE);
	if(core) { return {id: tiddlerSum(core), version: core.version || ""}; }
	const m = /\bversion ?= ?\{ ?title: ?"TiddlyWiki", ?major: ?(\d+), ?minor: ?(\d+), ?revision: ?(\d+)/.exec(frame), version = m ? m.slice(1).join(".") : "";
	return {id: version, version};
}

// What list() returns for a file with this text
function survey(text) {
	const wiki = read(text), sum = sumOf(text);
	if(!wiki) { return {sum, secret: true}; }
	return {sum, secret: false, kind: /\bid=["']?shadowArea\b/.test(wiki.frame) ? "classic" : "tw5", engine: engineOf(wiki),
		list: [...wiki.tiddlers.values()].filter(goesAlong).map(fields => [fields.title, tiddlerSum(fields)])};
}
// The memory for two files that are one and the same, as one has just been made from the other. `found` is what list() has said about it.
const agreed = ({sum, secret, engine, list}) => secret ? {here: sum, there: sum} : {base: list, engine: engine.id, here: sum, there: sum};
function pick(text, titles) {
	const {tiddlers} = read(text);
	return titles.map(title => tiddlers.get(title));
}
/*
The text of the file after a change:
  set: fields of tiddlers to put in, remove: titles to take out
  frame: the whole text of the other file, if that one has the TiddlyWiki to use from now on
  text: the whole text to write instead, for wikis that nobody can look into
*/
function make(text, {set = [], remove = [], frame = null, text: instead = null}) {
	if(instead) { return instead; }
	const own = read(text), other = frame ? read(frame) : own, all = new Map(own.tiddlers);
	for(const title of remove) { all.delete(title); }
	for(const fields of set) { all.set(fields.title, fields); }
	if(frame && other.tiddlers.has(CORE)) { all.set(CORE, other.tiddlers.get(CORE)); }
	return other.build(all);
}

/*
memory: what the computer in the middle keeps about this wiki and that device, an object that can be written as JSON. Empty at first.
  base    [[title, sum]…], what both are known to have had, or null
  engine  the TiddlyWiki both had
  here, there   the sums of the files after the last meeting
  n, offered    the number of the last offer, and {n, list, engine} or {n, text} as long as nobody knows whether it has arrived
  waiting [{title, mine, theirs, sums}], what has to be decided. For a wiki that nobody can look into it is {title: "", whole: true, sums}
save(): writes the memory down. It is called before anything that must not be forgotten.
decided: Map of title -> "mine" | "theirs", for those that are waiting; "" is the whole wiki
Returns {taken, given: titles that came or went, waiting, engine: "taken" | "given" | null}.
*/
async function meet({here, there, memory, save = () => {}, decided = new Map(), log = () => {}}) {
	const total = {taken: new Set(), given: new Set(), waiting: null, engine: null};
	// What somebody has decided counts for the two versions they have seen, and for no later one
	const seen = new Map((memory.waiting || []).map(w => [w.title, String(w.sums)])), choose = (title, sums) => decided.has(title) && seen.get(title) === String(sums) ? decided.get(title) : null;
	for(let n = 0; n < TRIES; n++) {
		try {
			await round({here, there, memory, save, choose, total, log, again: n > 0 || decided.size > 0});
			total.waiting = memory.waiting || [];
			return Object.assign(total, {taken: [...total.taken], given: [...total.given]});
		} catch(e) {
			// Somebody has saved one of the two while they were talking
			if(!e.changed) { throw e; }
		}
	}
	throw new Changed();
}

async function round({here, there, memory, save, choose, total, log, again}) {
	const [mine, theirs] = await Promise.all([here.list(), there.list()]);
	// The last offer has arrived, only nobody has heard of it
	if(memory.offered) {
		if(theirs.seen === memory.offered.n) { memory.there = null; settle(memory, memory.offered); }
		memory.offered = null;
	}
	if(!again && mine.sum === memory.here && theirs.sum === memory.there) { return; }
	if(mine.secret || theirs.secret) { return whole({here, there, memory, save, choose, total, mine, theirs}); }
	if(mine.kind !== theirs.kind) { throw new Error("These are two kinds of wikis"); }

	const base = new Map(memory.base || []), ours = new Map(mine.list), other = new Map(theirs.list), take = [], give = [], both = [];
	for(const title of new Set([...ours.keys(), ...other.keys(), ...base.keys()])) {
		const b = base.get(title), h = ours.get(title), t = other.get(title);
		if(h === t) { if(h) { base.set(title, h); } else { base.delete(title); } }
		else if(h === b) { take.push(title); }
		else if(t === b) { give.push(title); }
		else { both.push(title); }
	}

	// Which TiddlyWiki? By the same rule, but nobody wants to be asked about that: the newer one
	const e = memory.engine, side = mine.engine.id === theirs.engine.id ? null : mine.engine.id === e ? "theirs" : theirs.engine.id === e ? "mine" : older(mine.engine.version, theirs.engine.version) ? "theirs" : "mine";

	const wanted = [...take, ...both].filter(t => other.has(t)), got = new Map(), shown = both.filter(t => ours.has(t)), own = new Map();
	if(wanted.length) { check(await there.get(theirs.sum, wanted), wanted, other, got); }
	if(shown.length) { check(await here.get(mine.sum, shown), shown, ours, own); }
	const waiting = [], chosen = [];
	for(const title of both) {
		const h = own.get(title) || null, t = got.get(title) || null, sums = [ours.get(title) || null, other.get(title) || null];
		// Written twice, or saved once more: only the time is different
		const choice = h && t && contentOf(h) === contentOf(t) ? ((t.modified || "") > (h.modified || "") ? "theirs" : "mine") : choose(title, sums);
		if(choice) { chosen.push(title); }
		if(choice === "theirs") { take.push(title); }
		else if(choice === "mine") { give.push(title); base.set(title, sums[1]); if(!sums[1]) { base.delete(title); } }
		else { waiting.push({title, mine: h, theirs: t, sums}); }
	}
	log({take, give, waiting, chosen});

	// First here. From the moment it is written, both are known to have what has been taken.
	let hereSum = mine.sum;
	if(take.length || side === "theirs") {
		const change = {set: take.filter(t => got.has(t)).map(t => got.get(t)), remove: take.filter(t => !got.has(t))};
		if(side === "theirs") { change.frame = await there.whole(theirs.sum); }
		hereSum = (await here.apply(mine.sum, change)).sum;
	}
	for(const title of take) { if(other.has(title)) { base.set(title, other.get(title)); } else { base.delete(title); } total.taken.add(title); }
	if(side === "theirs") { total.engine = "taken"; }
	const offer = {n: (memory.n || 0) + 1, list: give.map(t => [t, ours.get(t) || null]), engine: side === "mine" ? mine.engine.id : null};
	Object.assign(memory, {base: [...base], engine: side === "theirs" || !side ? theirs.engine.id : memory.engine, waiting, here: hereSum, there: theirs.sum});
	// Whatever goes wrong from here on, this is known
	save();
	if(!give.length && side !== "mine") { return; }

	// Then there
	const present = give.filter(t => ours.has(t)), change = {n: offer.n, set: present.length ? await here.get(hereSum, present) : [], remove: give.filter(t => !ours.has(t))};
	if(side === "mine") { change.frame = await here.whole(hereSum); }
	Object.assign(memory, {n: offer.n, offered: offer, there: null});
	save();
	const {sum} = await there.apply(theirs.sum, change);
	settle(memory, offer);
	Object.assign(memory, {offered: null, there: sum});
	save();
	for(const title of give) { total.given.add(title); }
	if(side === "mine") { total.engine = "given"; }
}

function check(fields, titles, sums, into) {
	titles.forEach((title, i) => {
		if(!fields[i] || fields[i].title !== title || tiddlerSum(fields[i]) !== sums.get(title)) { throw new Error("Something has been damaged on the way: " + title); }
		into.set(title, fields[i]);
	});
}
// Both have what has been offered
function settle(memory, {list, engine, text}) {
	if(text) { Object.assign(memory, {here: text, there: text}); return; }
	const base = new Map(memory.base);
	for(const [title, sum] of list) { if(sum) { base.set(title, sum); } else { base.delete(title); } }
	memory.base = [...base];
	if(engine) { memory.engine = engine; }
}

/*
One of the two is encrypted, so there is only the whole file. If one side has not been changed since the last meeting, it gets the
other one. If both have, somebody has to decide.
*/
async function whole({here, there, memory, save, choose, total, mine, theirs}) {
	const done = (a, b) => { Object.assign(memory, {base: null, engine: null, here: a, there: b, waiting: [], offered: null}); save(); };
	if(mine.sum === theirs.sum) { return done(mine.sum, theirs.sum); }
	const sums = [mine.sum, theirs.sum], choice = memory.here && mine.sum === memory.here ? "theirs" : memory.there && theirs.sum === memory.there ? "mine" : choose("", sums);
	if(!choice) { memory.waiting = [{title: "", whole: true, sums}]; return save(); }
	if(choice === "theirs") {
		const {sum} = await here.apply(mine.sum, {text: await there.whole(theirs.sum)});
		total.taken.add("");
		return done(sum, theirs.sum);
	}
	const n = (memory.n || 0) + 1, text = await here.whole(mine.sum);
	Object.assign(memory, {n, offered: {n, text: mine.sum}, there: null});
	save();
	const {sum} = await there.apply(theirs.sum, {n, text});
	total.given.add("");
	done(mine.sum, sum);
}

module.exports = {meet, survey, agreed, pick, make, sumOf, tiddlerSum, goesAlong, Changed};
