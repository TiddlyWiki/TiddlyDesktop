/*
The time machine: every saved version of a wiki, each stored as the pieces that were new in it. One tiddler more
costs as much as that tiddler, not another copy of the wiki.

A folder with two files that only ever grow, so nothing that is in there can be damaged by adding to it:
  pieces  the new pieces of each version, compressed together
  index   one line of JSON for each version: {time, size, sum, at, length, pieces: [[hash, length, title]…], runs: [[first, count]…]}
Pieces are numbered in the order they came. `runs` puts a version together from them.
*/
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), zlib = require("zlib"), {split, titleOf, fromPiece} = require("./tiddlers");
const hash = data => crypto.createHash("sha1").update(data).digest("base64").slice(0, 16);

// Which versions to let go of, given their times: everything of the last two days stays, then one an hour, after a month one a day
const HOUR = 3600000, DAY = 24 * HOUR;
function keep(times, now) {
	const slots = new Set();
	return times.map((t, i) => {
		const age = now - t, slot = age < 2 * DAY ? "v" + i : age < 30 * DAY ? "h" + Math.floor(t / HOUR) : "d" + Math.floor(t / DAY);
		return [i, slot];
	}).reverse().filter(([, slot]) => !slots.has(slot) && slots.add(slot)).map(([i]) => i).reverse();
}

class History {
	constructor(folder) {
		Object.assign(this, {folder, file: path.join(folder, "pieces"), index: path.join(folder, "index"), versions: [], pieces: [], numbers: new Map(), blocks: new Map()});
		let text = "";
		try { text = fs.readFileSync(this.index, "utf8"); } catch(e) { /* nothing yet */ }
		for(const line of text.split("\n")) {
			// The last line may have been cut off when the power went. It is as if that version had never been.
			let v;
			try { v = JSON.parse(line); } catch(e) { continue; }
			this.take(v);
		}
		this.torn = text !== "" && !text.endsWith("\n");
	}
	take(v) {
		let offset = 0;
		for(const [sum, length, title] of v.pieces) {
			this.numbers.set(sum, this.pieces.length);
			this.pieces.push({version: v, offset, length, title});
			offset += length;
		}
		this.versions.push(v);
	}
	// Returns whether this is a new version
	add(text, time = Date.now()) {
		const sum = hash(text), last = this.versions[this.versions.length - 1];
		if(last && last.sum === sum) { return false; }
		const fresh = [], bytes = [], runs = [], v = {time, size: Buffer.byteLength(text), sum, at: 0, length: 0, pieces: fresh, runs}, known = new Map();
		let shadow = false;
		for(const piece of split(text)) {
			// Classic comes with tiddlers of its own, in the same form. They are not the user's.
			const area = piece.match(/<div id=["']?(?:shadow|store)Area/g);
			if(area) { shadow = area.pop().includes("shadow"); }
			const s = hash(piece);
			let n = this.numbers.has(s) ? this.numbers.get(s) : known.get(s);
			if(n === undefined) {
				const b = Buffer.from(piece);
				known.set(s, n = this.pieces.length + fresh.length);
				bytes.push(b);
				fresh.push([s, b.length, shadow ? null : titleOf(piece)]);
			}
			const run = runs[runs.length - 1];
			if(run && run[0] + run[1] === n) { run[1]++; } else { runs.push([n, 1]); }
		}
		fs.mkdirSync(this.folder, {recursive: true});
		if(bytes.length) {
			const block = zlib.deflateRawSync(Buffer.concat(bytes), {level: 3});
			try { v.at = fs.statSync(this.file).size; } catch(e) { /* the first */ }
			v.length = block.length;
			fs.appendFileSync(this.file, block);
		}
		fs.appendFileSync(this.index, (this.torn ? "\n" : "") + JSON.stringify(v) + "\n");
		this.torn = false;
		this.take(v);
		return true;
	}
	block(v) {
		if(!this.blocks.has(v)) {
			const file = fs.openSync(this.file, "r"), bytes = Buffer.alloc(v.length);
			try { fs.readSync(file, bytes, 0, v.length, v.at); } finally { fs.closeSync(file); }
			this.blocks.set(v, zlib.inflateRawSync(bytes));
		}
		return this.blocks.get(v);
	}
	piece(n) {
		const {version, offset, length} = this.pieces[n];
		return this.block(version).subarray(offset, offset + length);
	}
	numbersOf(v) { return v.runs.flatMap(([first, count]) => Array.from({length: count}, (_, i) => first + i)); }
	// The whole file as it was
	text(n) {
		const v = this.versions[n], text = Buffer.concat(this.numbersOf(v).map(p => this.piece(p))).toString("utf8");
		if(hash(text) !== v.sum) { throw new Error(require("./texts").say("Save/Unreadable")); }
		return text;
	}
	// The last tiddler in a file has no comma after it. Another one behind it does not change it.
	same(p, q) {
		if(p === undefined || q === undefined || p === q) { return p === q; }
		const [a, b] = [this.pieces[p].length, this.pieces[q].length], bare = n => this.piece(n).toString("utf8").replace(/,?\n?$/, "");
		return a !== b && Math.abs(a - b) <= 2 && bare(p) === bare(q);
	}
	// The versions with the titles of what was changed, added and deleted in each
	list() {
		let before = new Set();
		return this.versions.map((v, n) => {
			const now = new Set(this.numbersOf(v)), titles = list => new Map(list.map(p => [this.pieces[p].title, p]).filter(([t]) => t !== null)),
				came = titles([...now].filter(p => !before.has(p))), went = titles([...before].filter(p => !now.has(p)));
			before = now;
			return {n, time: v.time, size: v.size, changed: [...came].filter(([t, p]) => went.has(t) && !this.same(p, went.get(t))).map(([t]) => t), added: [...came.keys()].filter(t => !went.has(t)), deleted: [...went.keys()].filter(t => !came.has(t))};
		});
	}
	// The fields of a tiddler in a version, or null
	tiddler(n, title) {
		const v = this.versions[n], p = v && this.numbersOf(v).find(i => this.pieces[i].title === title);
		return p === undefined || p === null ? null : fromPiece(this.piece(p).toString("utf8"));
	}
	// Everything a tiddler has ever been: [{n, time, fields}], fields is null where it was deleted
	of(title) {
		const found = [];
		let last;
		this.versions.forEach((v, n) => {
			const p = this.numbersOf(v).find(i => this.pieces[i].title === title);
			if(!this.same(p, last)) { found.push({n, time: v.time, fields: p === undefined ? null : fromPiece(this.piece(p).toString("utf8"))}); }
			last = p;
		});
		return found;
	}
	// Forget some of the old versions once there are very many. Written anew beside the old one, then put in its place.
	thin(now = Date.now(), limit = 400) {
		if(this.versions.length <= limit) { return this; }
		const left = keep(this.versions.map(v => v.time), now), fresh = this.folder + ".new", old = this.folder + ".old";
		if(left.length > this.versions.length * 0.9) { return this; }
		for(const f of [fresh, old]) { fs.rmSync(f, {recursive: true, force: true}); }
		const next = new History(fresh);
		for(const n of left) { next.add(this.text(n), this.versions[n].time); }
		fs.renameSync(this.folder, old);
		fs.renameSync(fresh, this.folder);
		fs.rmSync(old, {recursive: true, force: true});
		return new History(this.folder);
	}
}

module.exports = {History, keep};
