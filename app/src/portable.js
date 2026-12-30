/*
With a folder called "data" beside the program, everything it keeps is in there, and nothing of it on the computer. So it can live on a USB stick. The zip for Windows has this
folder, see scripts/after-build.js.

A stick is E: on one computer and F: on the next. The wiki list and the settings name wikis by their whole path, so when the program finds itself somewhere else than the last
time, `arrive` puts the new place into all of that before anything reads it.
*/
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), {createHash} = require("crypto");

const home = () => path.dirname(process.execPath);

// The folder for the data, or null. One that can not be written into, as on a CD, is of no use.
function folder(beside = home()) {
	const data = path.join(beside, "data"), probe = path.join(data, "probe.tmp");
	try {
		if(!fs.statSync(data).isDirectory()) { return null; }
		fs.writeFileSync(probe, "");
		fs.unlinkSync(probe);
		return data;
	} catch(e) { return null; }
}

const idOf = target => createHash("sha256").update(target).digest("hex").slice(0, 16);

/*
What has become of a path. was, now: the program's folder the last time and today. What both have at their end has stayed the same, so what lies before it is what has another
name: from E:\Programs\TiddlyDesktop to F:\Programs\TiddlyDesktop, that is E: and F:. `there` is the new path if something is at it. What was in the program's own folder
has come along in any case, see `along`, unless it is still at the old place.
*/
function moves(was, now, {sep = path.sep, exists = fs.existsSync, windows = process.platform === "win32"} = {}) {
	const plain = text => windows ? text.toLowerCase() : text, before = was.split(sep), after = now.split(sep), last = list => plain(list[list.length - 1]);
	while(before.length > 1 && after.length > 1 && last(before) === last(after)) { before.pop(); after.pop(); }
	const [from, to, own] = [before.join(sep), after.join(sep), was].map(place => place.endsWith(sep) ? place.slice(0, -sep.length) : place), under = (target, place) => plain(target + sep).startsWith(plain(place + sep));
	return {start: from && new RegExp((from + sep).replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"), windows ? "giu" : "gu"), instead: to + sep,
		there(target) { const there = to + target.slice(from.length); return under(target, from) && exists(there) ? there : null; },
		along: ends => under(ends[0], own) && !ends.some(exists)};
}

/*
The same for all paths in a text. In the files of TiddlyWiki they stand in titles, fields and lists, and nothing says where one ends: with the line, with ]], or with a space.
The longest one that leads to something is the one that was meant. `found` hears of each of these.
*/
function inText(text, {start, instead, there, along}, found) {
	if(!start) { return text; }
	let done = "", at = 0;
	for(let next; start.lastIndex = at, next = start.exec(text);) {
		done += text.slice(at, next.index);
		at = next.index;
		const line = /^[^\r\n]*/.exec(text.slice(at))[0], free = !/[\p{L}\p{N}]$/u.test(done.slice(-2)), // not the end of a longer path, or of a word
			ends = [line, line.split("]]")[0], line.split(/\s/)[0]], was = free && ends.find(there), length = (was || next[0]).length;
		if(was) { found(was, there(was)); }
		done += was ? there(was) : free && along(ends) ? instead : text.slice(at, at + length);
		at += length;
	}
	return done + text.slice(at);
}

const inValue = (value, change) => typeof value === "string" ? change(value) : Array.isArray(value) ? value.map(v => inValue(v, change)) :
	value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, v]) => [change(key), inValue(v, change)])) : value;

const filesIn = (dir, wanted) => { try { return fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => e.isDirectory() ? filesIn(path.join(dir, e.name), wanted) : wanted.test(e.name) ? [path.join(dir, e.name)] : []); } catch(e) { return []; } };

// Everything in `data` that names a path or is named after one
function move(data, change) {
	const {writeWiki} = require("./brain/save"), changed = new Map(), text = value => inText(value, change, (was, now) => changed.set(path.resolve(was), path.resolve(now)));
	for(const file of [path.join(data, "state.json"), ...filesIn(path.join(data, "sync"), /\.json$/), ...filesIn(path.join(data, "user-config-tiddlywiki"), /\.(?:tid|meta|json)$/)]) {
		try {
			const before = fs.readFileSync(file, "utf8"), after = file.endsWith(".json") ? JSON.stringify(inValue(JSON.parse(before), text), null, "\t") : text(before);
			if(after !== before && (!file.endsWith(".json") || after !== JSON.stringify(JSON.parse(before), null, "\t"))) { writeWiki(file, after); }
		} catch(e) { if(e.code !== "ENOENT") { console.error(file + ": " + e.message); } }
	}
	// Earlier versions, pictures, what was not saved, and what the pages keep themselves
	for(const [was, now] of changed) {
		for(const name of [id => ["history", id], id => ["pictures", id + ".jpg"], id => ["drafts", id + ".json"], id => ["sync", "list-" + id + ".json"], id => ["Partitions", "wiki-" + id]]) {
			const [from, to] = [was, now].map(target => path.join(data, ...name(idOf(target))));
			try { if(fs.existsSync(from) && !fs.existsSync(to)) { fs.renameSync(from, to); } } catch(e) { console.error(from + ": " + e.message); }
		}
	}
	// The picture of the wiki list, with the old paths in it
	fs.rmSync(path.join(data, "wiki-list.ghost.html"), {force: true});
	return changed;
}

// Before anything reads what is in `data`, and only while no other one of us runs with it
function arrive(data, now = path.dirname(data)) {
	const file = path.join(data, "place.json");
	let was = "";
	try { was = JSON.parse(fs.readFileSync(file, "utf8")).program; } catch(e) { /* the first start */ }
	if(was === now) { return; }
	if(was) { move(data, moves(was, now)); }
	fs.writeFileSync(file, JSON.stringify({program: now}));
}

/*
Is this the only one that runs with these settings? On Linux, Chromium writes that into a link in the folder with the settings. exFAT and FAT32, which most sticks have, can hold no
links, and a stick that was pulled out too early would still say that it runs on the other computer. So a portable one has this on the computer, in a folder that goes with the session.
*/
function alone(app, beside) {
	let place = null;
	if(beside && process.platform === "linux") {
		const own = path.join(process.env.XDG_RUNTIME_DIR || os.tmpdir(), "tiddlydesktop-" + process.getuid() + "-" + idOf(beside));
		try {
			fs.mkdirSync(own, {recursive: true, mode: 0o700});
			const {uid, mode} = fs.lstatSync(own);
			// Everybody can write into /tmp
			if(uid === process.getuid() && (mode & 0o777) === 0o700) { place = own; }
		} catch(e) { /* then as usual */ }
	}
	if(place) { app.setPath("userData", place); }
	try { return app.requestSingleInstanceLock(); } finally { if(place) { app.setPath("userData", beside); } }
}

module.exports = {folder, alone, home, moves, inText, move, arrive};
