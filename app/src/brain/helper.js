/*
Work that takes a moment runs in a thread of its own, so that no window has to wait for it: keeping versions, reading
them, and searching. The thread goes when nobody has asked for anything in a while, and its memory with it.
*/
"use strict";
const {Worker, isMainThread, parentPort, SHARE_ENV} = require("worker_threads"), fs = require("fs"), path = require("path"), crypto = require("crypto"), texts = require("./texts");
const IDLE = 60000;

// Where the versions of a wiki are kept, below the folder with the user's data
const historyOf = (data, target) => path.join(data, "history", crypto.createHash("sha256").update(target).digest("hex").slice(0, 16));

if(isMainThread) {
	let worker = null, counter = 0, timer = null;
	const waiting = new Map();
	// told: this is meant to be read, also on another device
	const finish = (id, error, result, changed, told) => {
		const w = waiting.get(id);
		waiting.delete(id);
		if(w) { if(error) { w.reject(Object.assign(new Error(error), changed ? {changed} : {}, told ? {told: error} : {})); } else { w.resolve(result); } }
		clearTimeout(timer);
		if(!waiting.size) {
			// Only pending work keeps the program from ending
			if(worker) { worker.unref(); }
			timer = setTimeout(() => { if(worker) { worker.terminate(); worker = null; } }, IDLE);
			timer.unref();
		}
	};
	const ask = (task, options) => new Promise((resolve, reject) => {
		if(!worker) {
			// The folders with plugins are in the environment, see library.js, and may change
			const w = worker = new Worker(__filename, {env: SHARE_ENV}), gone = e => {
				if(worker !== w) { return; }
				worker = null;
				for(const id of [...waiting.keys()]) { finish(id, "The helper has stopped: " + (e.message || e)); }
			};
			w.on("message", ({id, error, result, changed, told}) => finish(id, error, result, changed, told));
			w.on("error", gone);
			w.on("exit", gone);
		}
		worker.ref();
		waiting.set(++counter, {resolve, reject});
		worker.postMessage({id: counter, task, options, speech: texts.now});
	});
	// Resolves when nothing is being worked on any more
	const settled = async() => { while(waiting.size) { await new Promise(done => setTimeout(done, 20)); } };
	module.exports = {ask, settled, historyOf};
} else {
	const {History} = require("./history"), {search, titles, links} = require("./search"), {versionOf, older} = require("./files"), rebuild = require("./rebuild"), library = require("./library"), {writeWiki} = require("./save");
	let open = null; // the history that was used last
	const history = folder => {
		// A folder wiki's own process may have added to it
		let stamp = "";
		try { stamp = String(fs.statSync(path.join(folder, "index")).size); } catch(e) { /* nothing yet */ }
		if(!open || open.folder !== folder || open.stamp !== stamp) { open = Object.assign(new History(folder), {stamp}); }
		return open;
	};
	// The file that was read last for a sync, as one meeting asks several times about the same
	let reading = null;
	const current = (file, sum) => {
		const {survey, Changed} = require("./sync"), {stampOf} = require("./files"), stamp = stampOf(file);
		if(!reading || reading.file !== file || reading.stamp !== stamp) {
			const bytes = fs.readFileSync(file), text = bytes.toString("utf8");
			// Very old wikis may be written in another way. What we would write is not what was in there.
			if(!Buffer.from(text).equals(bytes)) { throw Object.assign(new Error(texts.say("Sync/NotUnicode")), {told: true}); }
			if(stampOf(file) !== stamp) { throw new Changed(); }
			reading = {file, stamp, text, survey: survey(text)};
		}
		if(sum && reading.survey.sum !== sum) { throw new Changed(); }
		return reading;
	};
	// Classic wikis may write files beside them, and TiddlyWiki 5 may not. No other device can make one out of the other.
	const sameKind = (before, after) => { const {kindIn, isWiki} = require("./files"); if(!isWiki(after) || kindIn(before) !== kindIn(after)) { throw Object.assign(new Error(texts.say("Sync/OtherKind")), {told: true}); } };
	const tiddlersIn = text => { const wiki = require("./tiddlers").read(text); return wiki ? [...wiki.tiddlers.values()] : []; }, urisIn = text => text.includes("_canonical_uri") ? require("./attachments").namedIn(tiddlersIn(text)) : [];
	const tasks = {
		// See sync.js for these four
		"sync-list": ({file}) => current(file).survey,
		"sync-get": ({file, sum, titles}) => require("./sync").pick(current(file, sum).text, titles),
		"sync-whole": ({file, sum}) => current(file, sum).text,
		"sync-make": ({file, sum, change}) => {
			const {text, stamp} = current(file, sum), {make, sumOf} = require("./sync"), {newlyNamed} = require("./attachments"), made = make(text, change);
			sameKind(text, made);
			return {text: made, stamp, sum: sumOf(made), named: newlyNamed(change.text ? tiddlersIn(change.text) : change.set || [], () => urisIn(text))};
		},
		// What has come into the file since the page knew it, if TiddlyWiki 5 can take it in while it runs. What it reads when it starts is not among that, and neither is what somebody is just writing.
		news({file, copy}) {
			const {stamp, text} = current(file), {read} = require("./tiddlers"), {same, PASSING} = require("./merge"), was = read(fs.readFileSync(copy, "utf8")), now = read(text);
			if(!was || !now) { return null; }
			const titles = [...new Set([...was.tiddlers.keys(), ...now.tiddlers.keys()])].filter(t => !PASSING.test(t) && !same(was.tiddlers.get(t), now.tiddlers.get(t))), set = titles.filter(t => now.tiddlers.has(t)).map(t => now.tiddlers.get(t));
			if(titles.some(t => t.startsWith("$:/")) || set.some(fields => "draft.of" in fields || "plugin-type" in fields || "module-type" in fields)) { return null; }
			fs.writeFileSync(copy + ".next", text);
			return {set, remove: titles.filter(t => !now.tiddlers.has(t)), stamp, sum: crypto.createHash("sha1").update(text).digest("hex")};
		},
		// The addresses of files that tiddlers name, see attachments.js
		"sync-uris": ({file}) => urisIn(current(file).text),
		search: ({query, wikis, limit}) => search(query, wikis, limit),
		titles: ({query, wiki, limit}) => titles(query, wiki, limit),
		links: ({wikis}) => links(wikis),
		versions: ({files, app}) => files.map(versionOf).map(v => v && Object.assign(v, {old: v.kind === "tw5" && older(v.version, app)})),
		// With the TiddlyWiki that comes with the app, whose boot.js is at `boot`
		update: options => rebuild.update(options),
		"to-folder": options => rebuild.toFolder(options),
		"to-file": options => rebuild.toFile(Object.assign({write: writeWiki}, options)),
		// Plugins, themes, languages and editions, see library.js
		plugins: options => library.forWiki(options),
		"plugins-in-file": options => library.inFile(options),
		"plugins-in-folder": options => library.inFolder(options),
		editions: () => library.editions(),
		"folder-from": options => library.folderFrom(options),
		// The list of an earlier TiddlyDesktop, see earlier.js
		earlier: options => require("./earlier").read(options),
		look: ({folders}) => folders.map(f => Object.assign(f, library.look(f.kind, f.path))),
		// Keep the file as it is now, or as it was with this text at this time
		keep({folder, file, text = fs.readFileSync(file, "utf8"), time = Math.round(fs.statSync(file).mtimeMs)}) {
			const h = history(folder), added = h.add(text, time);
			if(added) { open = null; h.thin(); }
			return added;
		},
		thin({folder}) { history(folder).thin(); open = null; },
		list: ({folder}) => history(folder).list(),
		tiddler: ({folder, n, title}) => history(folder).tiddler(n, title),
		of: ({folder, title}) => history(folder).of(title),
		text: ({folder, n}) => history(folder).text(n),
		forget({folder}) { open = null; fs.rmSync(folder, {recursive: true, force: true}); }
	};
	// One after the other, also those that have to wait for something
	let last = Promise.resolve();
	parentPort.on("message", ({id, task, options, speech}) => {
		last = last.then(async() => { texts.use(speech); parentPort.postMessage({id, result: await tasks[task](options)}); }).catch(e => { parentPort.postMessage({id, error: e.message || String(e), changed: !!e.changed, told: !!e.told}); });
	});
}
