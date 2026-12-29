/*
A wiki folder as sync.js wants it. Runs in the wiki's own server, see folder-child.js, which has read the folder and writes it: TiddlyWiki decides which file a
tiddler goes to. Called through folders.js.

What a folder takes from TiddlyWiki's library is not in its tiddlers but in the lists of its tiddlywiki.info. These go along as if they were a tiddler with the
title INFO. The rest of that file belongs to one device.
*/
"use strict";
const fs = require("fs"), path = require("path"), {sumOf, tiddlerSum, goesAlong, Changed} = require("./sync"), {inOrder} = require("./tiddlers"), {namedIn, newlyNamed} = require("./attachments");
const INFO = "$:/tiddlywiki.info", KINDS = ["plugins", "themes", "languages"], NEEDED = ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"];
// What TiddlyWiki makes anew each time it starts, or what belongs to one device
const OWN = /^\$:\/(?:boot\/|library\/sjcl\.js$|core-server$|status\/|isEncrypted$|config\/OriginalTiddlerPaths$)/;
// TiddlyWiki looks at these to find the place of all others
const FIRST = /^\$:\/config\/FileSystem/;

// A name from the library, such as "tiddlywiki/markdown" or "de-DE". Not a way to somewhere else: that would be another place on another device.
const isName = name => typeof name === "string" && name.length < 200 && !/^[/.]|[\\:\u0000-\u001f]|(?:^|\/)\.\.?(?:\/|$)/.test(name);
const listsOf = info => Object.fromEntries(KINDS.map(kind => [kind, [].concat(info[kind] || []).filter(isName)]));
const infoTiddler = info => ({text: JSON.stringify(listsOf(info), null, 4), title: INFO, type: "application/json"});
function infoFrom(fields) {
	let info = null;
	try { info = JSON.parse(fields.text); } catch(e) { /* no lists */ }
	if(!info || typeof info !== "object") { throw new Error("These are no lists of plugins"); }
	const lists = listsOf(info);
	return Object.assign(lists, {plugins: [...new Set([...lists.plugins, ...NEEDED])]});
}

// What list() returns for these tiddlers: [[title, sum]…]
function surveyOf(list) {
	const sorted = [...list].sort((a, b) => a[0] < b[0] ? -1 : 1);
	return {sum: sumOf(JSON.stringify(sorted)), kind: "folder", secret: false, engine: {id: "folder", version: ""}, list: sorted};
}
// A whole wiki as a text, for a device that does not have it yet: {info: its lists, tiddlers: [fields…]}
function readBundle(text) {
	let bundle = null;
	try { bundle = JSON.parse(text); } catch(e) { return null; }
	const isStrings = o => !!o && typeof o === "object" && !Array.isArray(o) && Object.values(o).every(v => typeof v === "string");
	if(!bundle || !isStrings(bundle.info) || bundle.info.title !== INFO || !Array.isArray(bundle.tiddlers) || !bundle.tiddlers.every(f => isStrings(f) && f.title && f.title !== INFO)) { return null; }
	try { infoFrom(bundle.info); } catch(e) { return null; }
	return bundle;
}
const surveyBundle = ({info, tiddlers}) => surveyOf([info, ...tiddlers].map(fields => [fields.title, tiddlerSum(fields)]));

// wroteInfo(): this has written the tiddlywiki.info, so it was no other program
module.exports = ({$tw, folder, keepVersion, wroteInfo = () => {}}) => {
	const sums = new WeakMap(), elsewhere = new Map(), infoFile = path.join(folder, "tiddlywiki.info");
	let planned = null;
	// Without these, only TiddlyWiki reads and writes the name of a tiddler's bag
	const fieldsOf = tiddler => { const {bag, revision, ...fields} = tiddler.getFieldStrings(); return inOrder(fields); };
	const problem = key => Object.assign(new Error(key), {key});
	// The file is always the old one or the new one. This server may write into the folder, but not look at what is around it, see foreign.js.
	function writeInfo(text) {
		const fresh = path.join(folder, ".tiddlywiki.info.tdsave");
		fs.writeFileSync(fresh, text);
		try { fs.renameSync(fresh, infoFile); } catch(e) { fs.writeFileSync(infoFile, text); fs.unlinkSync(fresh); }
		wroteInfo();
	}
	const readInfo = () => JSON.parse(fs.readFileSync(infoFile, "utf8"));

	/*
	Before anybody can change something: everything that comes from no file of this wiki comes from TiddlyWiki's library. As long as it is the very same tiddler, it is
	not one of the wiki. Plugins that are folders inside the wiki are its own.
	*/
	function begin() {
		const own = new Set();
		for(const kind of KINDS) {
			let names = [];
			try { names = fs.readdirSync(path.join(folder, kind)); } catch(e) { /* there are none */ }
			for(const name of names) { try { own.add(JSON.parse(fs.readFileSync(path.join(folder, kind, name, "plugin.info"), "utf8")).title); } catch(e) { /* no plugin */ } }
		}
		$tw.wiki.each((tiddler, title) => { if(!$tw.boot.files[title] && !own.has(title)) { elsewhere.set(title, tiddler); } });
	}

	// All tiddlers of the wiki that go along: f(tiddler, title, sum)
	function each(f) {
		for(const title of $tw.syncer.getSyncedTiddlers()) {
			const tiddler = $tw.wiki.getTiddler(title);
			if(!tiddler || elsewhere.get(title) === tiddler || title === INFO || OWN.test(title)) { continue; }
			let sum = sums.get(tiddler);
			if(sum === undefined) { const fields = fieldsOf(tiddler); sum = goesAlong(fields) ? tiddlerSum(fields) : ""; sums.set(tiddler, sum); }
			if(sum) { f(tiddler, title, sum); }
		}
	}
	function now() {
		const list = [[INFO, tiddlerSum(infoTiddler(readInfo()))]];
		each((tiddler, title, sum) => list.push([title, sum]));
		return surveyOf(list);
	}

	// What is said about a wiki has to be on the disk. Whatever is not there could be gone the next time, and the other side would take that for a change.
	async function settle() {
		const {syncer} = $tw, end = Date.now() + 20000, busy = () => syncer.numTasksInProgress > 0 || syncer.isDirty();
		if(!syncer || !syncer.syncadaptor) { throw problem("Sync/NoServer"); }
		if(!busy()) { return; }
		const pause = syncer.throttleInterval;
		syncer.throttleInterval = 0;
		try {
			while(busy()) {
				if(Date.now() > end) { throw problem("Sync/NotWritten"); }
				if(!syncer.numTasksInProgress) { syncer.processTaskQueue(); }
				await new Promise(done => setTimeout(done, 20));
			}
		} finally { syncer.throttleInterval = pause; }
	}
	async function list(sum) {
		await settle();
		const found = now();
		if(sum && found.sum !== sum) { throw new Changed(); }
		return found;
	}
	async function get(sum, titles) {
		await list(sum);
		return titles.map(title => title === INFO ? infoTiddler(readInfo()) : fieldsOf($tw.wiki.getTiddler(title)));
	}
	async function whole(sum) {
		await list(sum);
		const tiddlers = [];
		each(tiddler => tiddlers.push(fieldsOf(tiddler)));
		return JSON.stringify({info: infoTiddler(readInfo()), tiddlers});
	}
	function uris() {
		const found = [];
		each(tiddler => { if(tiddler.fields._canonical_uri) { found.push(tiddler); } });
		return namedIn(found.map(fieldsOf));
	}

	// How the wiki is after a change, without changing it yet: {sum, named: places of files that no tiddler has named before}
	async function plan(sum, {set = [], remove = []}) {
		const after = new Map((await list(sum)).list), put = [];
		let info = null;
		for(const title of remove) { if(title !== INFO) { after.delete(title); } }
		for(const fields of set) {
			if(fields.title === INFO) { info = infoFrom(fields); after.set(INFO, tiddlerSum(infoTiddler(info))); continue; }
			if(!goesAlong(fields) || OWN.test(fields.title)) { continue; }
			const tiddler = new $tw.Tiddler(fields), known = tiddlerSum(fieldsOf(tiddler));
			sums.set(tiddler, known);
			after.set(fields.title, known);
			put.push(tiddler);
		}
		const {sum: fresh} = surveyOf(after);
		planned = {sum, fresh, info, put: put.sort((a, b) => FIRST.test(b.fields.title) - FIRST.test(a.fields.title)), remove: remove.filter(title => title !== INFO && !OWN.test(title))};
		return {sum: fresh, named: newlyNamed(set, uris, "folder")};
	}

	/*
	Makes the change that has been planned, and returns when it has been written: {again: titles that a page only sees when it is loaded again, restart: whether the
	server has to start again for it}. This is what TiddlyWiki's syncer does for each tiddler, without looking through all of them each time.
	*/
	async function carryOut(sum) {
		const {syncer, wiki} = $tw, {syncadaptor: adaptor} = syncer, what = planned;
		planned = null;
		if(!what || what.fresh !== sum || syncer.numTasksInProgress > 0 || now().sum !== what.sum) { throw new Changed(); }
		// This one can be found again
		keepVersion();
		// As long as this is not 0 the syncer begins nothing
		syncer.numTasksInProgress++;
		try {
			for(const tiddler of what.put) {
				const {title} = tiddler.fields, options = {tiddlerInfo: syncer.tiddlerInfo[title]};
				wiki.addTiddler(tiddler);
				const changeCount = wiki.getChangeCount(title), write = () => new Promise((done, failed) => adaptor.saveTiddler(tiddler, (e, adaptorInfo, revision) => {
					if(e) { return failed(e instanceof Error ? e : new Error(String(e))); }
					syncer.tiddlerInfo[title] = {changeCount, adaptorInfo, revision, timestampLastSaved: new Date()};
					done();
				}, options));
				// The adaptor takes another name for the file when it is asked again
				await write().catch(write);
			}
			for(const title of what.remove) {
				const options = {tiddlerInfo: syncer.tiddlerInfo[title]};
				wiki.deleteTiddler(title);
				await new Promise((done, failed) => adaptor.deleteTiddler(title, e => e ? failed(e instanceof Error ? e : new Error(String(e))) : done(), options));
				delete syncer.tiddlerInfo[title];
			}
			if(what.info) {
				const old = readInfo(), others = kind => [].concat(old[kind] || []).filter(name => !isName(name)), text = fs.readFileSync(infoFile, "utf8"), indent = /^\s*\{\r?\n([ \t]+)/.exec(text);
				for(const kind of KINDS) { if(what.info[kind].length || old[kind]) { old[kind] = [...what.info[kind], ...others(kind)]; } }
				writeInfo(JSON.stringify(old, null, indent ? indent[1] : "\t") + (/\n$/.test(text) ? "\n" : ""));
			}
		} catch(e) {
			console.error("A change from another device could not be written: " + e.message);
			throw problem("Sync/NotWritten");
		} finally {
			syncer.numTasksInProgress--;
			syncer.processTaskQueue();
		}
		return {again: [...what.put.map(t => t.fields.title), ...what.remove].some(title => title.startsWith("$:/")) || !!what.info, restart: !!what.info};
	}

	return {begin, list, get, whole, uris, plan, "carry-out": carryOut};
};
Object.assign(module.exports, {INFO, NEEDED, infoFrom, infoTiddler, readBundle, surveyBundle});
