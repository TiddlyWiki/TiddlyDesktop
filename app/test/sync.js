/*
The engine of the sync, brain/sync.js: some cases by hand, then a computer and three devices with random edits, deletions and decisions, and
connections that break off at any point. Every version of a tiddler says what it was made from, so this test can tell a question that has to
be asked from a needless one, and an edit that was replaced on purpose from one that was lost.

node sync.js [runs] [seed]
*/
"use strict";
const assert = require("assert"), {read} = require("../src/brain/tiddlers"), {meet, survey, pick, make, Changed} = require("../src/brain/sync");

// A file of TiddlyWiki 5 as small as can be, in one of its two formats, or of Classic
const frames = {
	json: v => "<html><meta name=\"tiddlywiki-version\" content=\"" + v + "\"><script class=\"tiddlywiki-tiddler-store\" type=\"application/json\">[]</script><p>" + v + "</p></html>",
	div: v => "<html><meta name=\"tiddlywiki-version\" content=\"" + v + "\"><div id=\"storeArea\" style=\"display:none;\"></div><p>" + v + "</p></html>",
	classic: v => "<html><script>version = {title: \"TiddlyWiki\", major: " + v.split(".").join(", x: ").replace("x", "minor").replace("x", "revision") + "}</script><div id=\"shadowArea\"></div><div id=\"storeArea\"></div></html>"
};
const file = (tiddlers, version = "5.3.6", format = "json") => {
	const all = Object.entries(tiddlers).map(([title, fields]) => [title, Object.assign({title}, typeof fields === "string" ? {text: fields} : fields)]);
	const text = make(frames[format](version), {set: all.map(([, f]) => f)});
	// An empty store says nothing about its format, so begin with something in it
	return format === "json" && !text.includes("[\n{") ? frames.json(version).replace("[]", "[\n" + all.concat([["$:/core", {title: "$:/core", version, text: "core " + version}]]).map(([, f]) => JSON.stringify(f)).join(",\n") + "\n]") : text;
};
const texts = text => Object.fromEntries([...read(text).tiddlers].filter(([t]) => t !== "$:/core").map(([t, f]) => [t, f.text]));

// The copy of a wiki on one device. `trouble` is called before and after every request, and may throw.
class Copy {
	constructor(text, trouble = () => {}) { Object.assign(this, {text, trouble, seen: null, listed() {}, watch: (change, write) => write()}); }
	async ask(what, f) { this.trouble(what, "before"); const answer = JSON.parse(JSON.stringify(f())); this.trouble(what, "after"); return answer; }
	same(sum) { if(survey(this.text).sum !== sum) { throw new Changed(); } }
	list() { return this.ask("list", () => { this.listed(); return Object.assign(survey(this.text), {seen: this.seen}); }); }
	get(sum, titles) { return this.ask("get", () => { this.same(sum); return pick(this.text, titles); }); }
	whole(sum) { return this.ask("whole", () => { this.same(sum); return this.text; }); }
	apply(sum, change) { return this.ask("apply", () => { this.same(sum); this.watch(change, () => { this.text = make(this.text, change); }); if(change.n) { this.seen = change.n; } return {sum: survey(this.text).sum}; }); }
}

async function byHand() {
	for(const [format, version, newer] of [["json", "5.3.6", "5.5.0"], ["div", "5.1.0", "5.1.22"], ["classic", "2.9.0", "2.10.2"]]) {
		const start = {A: "a", B: "b", C: "c", D: "d", "$:/StoryList": "somewhere"}, here = new Copy(file(start, version, format)), there = new Copy(here.text), memory = {}, go = decided => meet({here, there, memory, decided: decided && new Map(decided)});
		const put = (copy, set, remove = []) => { copy.text = make(copy.text, {set: Object.entries(set).map(([title, f]) => Object.assign({title}, typeof f === "string" ? {text: f} : f)), remove}); };
		assert.deepEqual((await go()).waiting, []);
		put(here, {A: "a2", New: "from here", "$:/StoryList": "here"}, ["C"]);
		put(there, {B: "b2", Other: "from there </script></div> & \"'<", "$:/StoryList": "there"});
		let r = await go();
		assert.deepEqual([r.taken.sort(), r.given.sort(), r.waiting], [["B", "Other"], ["A", "C", "New"], []], format);
		const both = {A: "a2", B: "b2", D: "d", New: "from here", Other: "from there </script></div> & \"'<"};
		assert.deepEqual(texts(here.text), Object.assign({"$:/StoryList": "here"}, both), "what is open stays with its device");
		assert.deepEqual(texts(there.text), Object.assign({"$:/StoryList": "there"}, both));
		// Nothing new, nothing done
		const before = [here.text, there.text];
		r = await go();
		assert.deepEqual([r.taken, r.given, [here.text, there.text]], [[], [], before]);
		// The same one on both sides, and another one
		put(here, {A: "mine", D: "d2"});
		put(there, {A: "theirs", B: "b3"});
		r = await go();
		assert.deepEqual([r.waiting.map(w => [w.title, w.mine.text, w.theirs.text]), r.taken, r.given], [[["A", "mine", "theirs"]], ["B"], ["D"]]);
		assert.deepEqual([texts(here.text).A, texts(there.text).A], ["mine", "theirs"], "both keep their own");
		// Decided, but one of them has been changed again since
		put(there, {A: "theirs again"});
		r = await go([["A", "mine"]]);
		assert.equal(r.waiting[0].theirs.text, "theirs again");
		assert.equal(texts(there.text).A, "theirs again");
		r = await go([["A", format === "div" ? "mine" : "theirs"]]);
		assert.deepEqual(r.waiting, []);
		assert.deepEqual([texts(here.text).A, texts(there.text).A], Array(2).fill(format === "div" ? "mine" : "theirs again"));
		// Decided about two versions, while here somebody wrote a third one. That one has to wait until it has been seen, however often they begin again.
		put(here, {A: "seen here"});
		put(there, {A: "seen there"});
		await go();
		let lists = 0;
		there.trouble = (what, when) => { if(what === "list" && when === "before" && ++lists < 4) { put(here, lists === 1 ? {A: "not seen"} : {["More " + lists]: "x"}); } };
		r = await go([["A", "theirs"]]);
		there.trouble = () => {};
		assert.deepEqual([lists > 2, r.waiting.map(w => w.mine.text), texts(here.text).A], [true, ["not seen"], "not seen"]);
		await go([["A", "mine"]]);
		assert.equal(texts(there.text).A, "not seen");
		// Changed here and deleted there
		put(here, {D: "still wanted"});
		put(there, {}, ["D"]);
		r = await go();
		assert.deepEqual([r.waiting[0].mine.text, r.waiting[0].theirs], ["still wanted", null]);
		r = await go([["D", "theirs"]]);
		assert.deepEqual([r.waiting, "D" in texts(here.text)], [[], false]);
		// Only saved once more, or the same thing written twice
		put(here, {A: {text: "same", modified: "20260101000000000"}});
		put(there, {A: {text: "same", modified: "20270101000000000"}, "Draft of 'A'": {text: "just being written", "draft.of": "A"}});
		r = await go();
		assert.deepEqual([r.waiting, read(here.text).tiddlers.get("A").modified], [[], "20270101000000000"]);
		assert(!("Draft of 'A'" in texts(here.text)), "what is being written stays with its device");
		// One side gets a newer TiddlyWiki
		if(format !== "div") {
			const engine = copy => (format === "json" ? read(copy.text).tiddlers.get("$:/core").version + " " : "") + new RegExp(format === "json" ? "<p>(.*?)</p>" : "major: (.*?)\\}").exec(copy.text)[1], old = engine(here);
			there.text = make(there.text, {frame: file({X: "not this"}, newer, format)});
			put(here, {E: "e"});
			r = await go();
			assert.equal(r.engine, "taken");
			assert.notEqual(engine(here), old);
			assert.equal(engine(here), engine(there));
			assert(texts(here.text).E === "e" && texts(there.text).E === "e" && !("X" in texts(here.text)));
			// Going back is a change as well
			here.text = make(here.text, {frame: file({}, version, format)});
			assert.equal((await go()).engine, "given");
			assert.equal(engine(there), old);
		}
	}
	// Both had the wiki before they knew each other
	{
		const here = new Copy(file({A: "a", B: "b", Here: "h"})), there = new Copy(file({A: "a", B: "other", There: "t"}, "5.5.0-prerelease")), memory = {}, r = await meet({here, there, memory});
		assert.deepEqual([r.taken, r.given, r.waiting.map(w => w.title), r.engine], [["There"], ["Here"], ["B"], "taken"]);
	}
	// A wiki with a password
	{
		const secret = word => "<html><pre id=\"encryptedStoreArea\" type=\"text/plain\">{\"" + word + "\":1}</pre></html>", here = new Copy(file({A: "a"})), there = new Copy(here.text), memory = {}, go = decided => meet({here, there, memory, decided: decided && new Map(decided)});
		await go();
		there.text = secret("one");
		await go();
		assert.equal(here.text, there.text, "the whole file goes over");
		here.text = secret("two");
		await go();
		assert.equal(there.text, here.text);
		here.text = secret("three");
		there.text = secret("four");
		let r = await go();
		assert.deepEqual([r.waiting.length, r.waiting[0].whole, here.text === there.text], [1, true, false]);
		r = await go([["", "mine"]]);
		assert.deepEqual([r.waiting, there.text], [[], secret("three")]);
		// The answer is lost, and then the other side writes something
		here.text = secret("five");
		there.trouble = (what, when) => { if(what === "apply" && when === "after") { throw new Error("gone"); } };
		await assert.rejects(go());
		there.trouble = () => {};
		assert.equal(there.text, secret("five"));
		there.text = secret("six");
		r = await go();
		assert.deepEqual([r.waiting, here.text], [[], secret("six")]);
	}
	await assert.rejects(meet({here: new Copy(file({}, "2.9.0", "classic")), there: new Copy(file({A: "a"})), memory: {}}), /two kinds/);
	// Somebody never stops writing
	const here = new Copy(file({A: "a"})), there = new Copy(file({A: "a", B: "b"}));
	let count = 0;
	there.trouble = (what, when) => { if(what === "list" && when === "after") { there.text = make(there.text, {set: [{title: "A", text: "x" + count++}]}); } };
	await assert.rejects(meet({here, there, memory: {}}), e => e.changed);
}

// ---- By chance ----

const TITLES = ["a", "b", "c", "__proto__"];
async function byChance(runs, seed) {
	const random = n => (seed = Math.imul(seed, 48271) >>> 0 || 1) % 65521 % n, stats = {meetings: 0, broken: 0, questions: 0, needless: 0, lost: 0};
	const versions = new Map();
	let count = 0;
	for(let run = 0; run < runs; run++) {
		versions.clear();
		const format = ["json", "div", "classic"][run % 3], start = file({Start: "s"}, format === "classic" ? "2.9.0" : "5.3.6", format), hub = new Copy(start), devices = [0, 1, 2].map(() => ({copy: new Copy(start), memory: "{}"}));
		// What was made from what: name of a version -> the names right before it. What has been deleted is remembered beside the file.
		const gone = new Map([hub, ...devices.map(d => d.copy)].map(c => [c, new Map()])), now = (copy, title) => (read(copy.text).tiddlers.get(title) || {}).text || gone.get(copy).get(title), alive = (copy, title) => read(copy.text).tiddlers.has(title);
		// `hoped` has what has been decided and may not have been written down yet
		let hoped = new Map();
		const from = (old, fresh, hope = new Map(), seen = new Set()) => !old || old === fresh || [...versions.get(fresh) || [], ...hope.get(fresh) || []].some(p => !seen.has(p) && seen.add(p) && from(old, p, hope, seen));
		const write = (copy, title, parents, remove) => {
			const name = "v" + ++count;
			versions.set(name, new Set(parents.filter(Boolean)));
			copy.text = make(copy.text, remove ? {remove: [title]} : {set: [{title, text: name}]});
			if(remove) { gone.get(copy).set(title, name); } else { gone.get(copy).delete(title); }
		};
		const edit = copy => { const title = TITLES[random(4)]; if(random(5)) { write(copy, title, [now(copy, title)]); } else if(alive(copy, title)) { write(copy, title, [now(copy, title)], true); } };
		// Looks at every change that the sync makes to a file
		const watch = (copy, other) => {
			// What the other one had when it was asked
			let source = new Map();
			other.listed = () => { source = new Map(TITLES.map(t => [t, now(other, t)])); };
			copy.watch = (change, write) => {
				const before = TITLES.map(t => [t, now(copy, t), alive(copy, t)]);
				write();
				for(const [t, old, was] of before) {
					if(alive(copy, t)) { gone.get(copy).delete(t); } else { gone.get(copy).set(t, was ? source.get(t) : old); }
					const fresh = now(copy, t);
					if(from(old, fresh)) { continue; }
					// Deleted here on purpose, and written anew there
					if(!was) { versions.get(fresh).add(old); } else if(!from(old, fresh, hoped)) { stats.lost++; }
				}
			};
		};
		async function meeting(device, breakAt, decide) {
			const {copy} = device, memory = JSON.parse(device.memory);
			let steps = 0;
			stats.meetings++;
			watch(hub, copy);
			watch(copy, hub);
			copy.trouble = () => { if(++steps === breakAt) { stats.broken++; throw new Error("The connection is gone"); } if(!random(12) && breakAt >= 0) { edit(random(2) ? copy : hub); } };
			// Only what has been written down is still there after a crash
			let done = [];
			const options = {here: hub, there: copy, memory, save: () => {
				device.memory = JSON.stringify(memory);
				// What has been decided holds from the moment in which it has been written down, whatever happens to the connection then
				for(const [winner, loser] of done.splice(0)) { versions.get(winner).add(loser); }
			}, log: ({waiting, chosen}) => {
				done = [...hoped].filter(([, [, title]]) => chosen.includes(title)).map(([winner, [loser]]) => [winner, loser]);
				for(const w of waiting) { const a = now(hub, w.title), b = now(copy, w.title); if((w.mine || {}).text !== (alive(hub, w.title) ? a : undefined) || (w.theirs || {}).text !== (alive(copy, w.title) ? b : undefined)) { continue; } if(from(a, b) || from(b, a)) { stats.needless++; } else { stats.questions++; } }
			}};
			try {
				let {waiting} = await meet(options);
				if(decide && waiting.length) {
					// Whoever decides has seen both
					const decided = new Map();
					for(const {title} of waiting) {
						const mine = !!random(2), [winner, loser] = (mine ? [hub, copy] : [copy, hub]).map(c => {
							if(!now(c, title)) { gone.get(c).set(title, "v" + ++count); versions.set("v" + count, new Set()); }
							return now(c, title);
						});
						decided.set(title, mine ? "mine" : "theirs");
						hoped.set(winner, [loser, title]);
					}
					try { ({waiting} = await meet(Object.assign(options, {decided}))); } finally { hoped = new Map(); }
				}
				return waiting;
			} catch(e) { if(!/connection is gone/.test(e.message) && !e.changed) { throw e; } } finally { copy.trouble = () => {}; }
		}
		for(let i = 0; i < 40; i++) {
			const what = random(8);
			if(what < 3) { edit(devices[random(3)].copy); } else if(what === 3) { edit(hub); } else { await meeting(devices[random(3)], 1 + random(16), !random(3)); }
		}
		for(let i = 0; i < 3; i++) { for(const d of devices) { await meeting(d, -1, true); } }
		for(const {copy} of devices) { assert.deepEqual(texts(copy.text), texts(hub.text), "all have the same at the end, run " + run); }
	}
	assert.deepEqual({lost: stats.lost, needless: stats.needless}, {lost: 0, needless: 0}, JSON.stringify(stats));
	assert(stats.broken > runs && stats.questions > runs, "too little has happened: " + JSON.stringify(stats));
	return stats;
}

module.exports = async(runs = 150, seed = 5) => { await byHand(); return byChance(runs, seed); };
if(require.main === module) { module.exports(+process.argv[2] || undefined, +process.argv[3] || undefined).then(s => console.log(JSON.stringify(s)), e => { console.error(e); process.exit(1); }); }
