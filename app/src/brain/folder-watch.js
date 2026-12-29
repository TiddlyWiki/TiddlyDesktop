/*
Another program writes into a wiki folder while it is open: an editor, Git, Dropbox, Syncthing. This runs in the wiki's own server, see folder-child.js, and takes that into the wiki,
so that it is always as if it had just been opened. TiddlyWiki reads its folder again for that, in its own way with its own rules, but only gets to read the files that are different.

What the user has changed in the wiki and what is not written yet comes first. What was in the file then goes into the history, so that nothing is lost.

The system says when something has been written. It can not do so for a network drive, or if it has no more watches to give. So look() goes through the folder for that as well. It is
called now and then, and when the user comes back to the window.
*/
"use strict";
const fs = require("fs"), path = require("path"), outside = require("./outside"), {inOrder} = require("./tiddlers");
// Where somebody was, or what is only there while they work
const PASSING = /^\$:\/(?:StoryList|HistoryList|Import$|state\/|temp\/)/;
const PARTS = ["plugins", "themes", "languages"];
/*
Milliseconds. still: how long a file has to stay the same before it is read, so that the other program has finished; busy: at most this long;
often: if the system does not say when something changes, look every so often; rare: how much longer than a look the pause after it is.
*/
const TIMES = {soon: 60, still: 250, busy: 15000, often: 5000, rare: 50};

const stampOf = file => { try { const s = fs.statSync(file); return s.isDirectory() ? "folder" : s.mtimeMs + " " + s.size + " " + s.ino; } catch(e) { return ""; } };
const json = file => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch(e) { return null; } };
const isIn = (folder, file) => file === folder || outside.isIn(folder, file);

/*
Has to be called before TiddlyWiki boots, and after outside.watch(). keep(others): makes a version for the history; others is a Map of titles and tiddlers that take the place of what is in the wiki.
wrote(): the user has changed something, and it has been written. before(): what is in the wiki now is about to be replaced. came({again, restart}): as in folder-sync.js.
*/
module.exports = ({$tw, folder, keep, wrote: noted, before: keepBefore, came}) => {
	// known: file -> its stamp when it was last read or written, given: file -> the titles in it, lists: what each tiddlywiki.files has given, roots: the folders with tiddlers of this wiki and of those it includes
	const known = new Map(), given = new Map(), lists = new Map(), roots = new Map(), infoFile = path.join(folder, "tiddlywiki.info"), born = Date.now();
	const metaOf = file => file + ".meta", skip = name => $tw.boot.excludeRegExp.test(name) && !name.endsWith(".meta");
	const fieldsOf = tiddler => { const {bag, revision, ...fields} = tiddler.getFieldStrings(); return inOrder(fields); };
	const same = (a, b) => JSON.stringify(fieldsOf(a)) === JSON.stringify(fieldsOf(b));
	// again: the files that are read again, while that is so
	let again = null, first = true, where = new Map(), named = new Set([infoFile]);

	// ---- TiddlyWiki reads ----

	const {loadTiddlersFromFile: loadFile, loadTiddlersFromPath: loadPath, loadTiddlersFromSpecification: loadList, loadWikiTiddlers: loadWiki} = $tw;
	$tw.loadWikiTiddlers = (at, options = {}) => { roots.set(path.resolve(at, $tw.config.wikiTiddlersSubDir), {readOnly: !!options.readOnly, entries: []}); return loadWiki(at, options); };
	$tw.loadTiddlersFromFile = (file, fields) => {
		// This one is as it was
		if(again && given.has(file) && known.has(file) && !again.has(file) && !again.has(metaOf(file))) { return {filepath: file, tiddlers: [], titles: given.get(file), same: true}; }
		return Object.assign(loadFile(file, fields), {single: true});
	};
	$tw.loadTiddlersFromSpecification = (at, ...more) => {
		const all = loadList(at, ...more);
		// How they are made is said in that file, so they are always read. Without a name, a tiddler of it is never written.
		for(const entry of all) { if(!entry.single && !entry.same && !entry.list) { entry.list = at; } }
		return all;
	};
	$tw.loadTiddlersFromPath = (at, ...more) => {
		const all = loadPath(at, ...more), root = roots.get(at);
		// In the order in which they are read: a wiki comes after those that it includes
		if(root && first) { root.entries = all.map(entry => note(entry)); roots.delete(at); roots.set(at, root); }
		return all;
	};
	// What has to be known of an entry later: without the tiddlers themselves, as there may be many
	const note = entry => Object.assign({}, entry, {titles: entry.tiddlers.map(t => t.title), tiddlers: entry.list ? entry.tiddlers : null});
	const sumsOf = entry => new Map(entry.tiddlers.map(t => [t.title, JSON.stringify(inOrder(Object.assign({}, new $tw.Tiddler(t).getFieldStrings())))]));

	// These are only read when the server starts
	const isPart = file => file === infoFile || PARTS.some(part => isIn(path.join(folder, part), file));

	// ---- Which files there are ----

	/*
	All files that belong to the wiki, with their stamps. This is not TiddlyWiki's list: it may read none of them, for example what a tiddlywiki.files does not name. where: folder -> whether those inside
	it count as well, named: files that count by themselves.
	*/
	function places() {
		const all = new Map();
		named = new Set([infoFile]);
		for(const root of roots.keys()) { all.set(root, true); }
		for(const at of lists.keys()) {
			all.set(at, all.get(at) || false);
			const info = json(path.join(at, "tiddlywiki.files")) || {};
			for(const one of [].concat(info.directories || [])) { const place = path.resolve(at, typeof one === "string" ? one : (one && one.path) || "."); all.set(place, all.get(place) || typeof one === "string" || !!(one && one.searchSubdirectories)); }
			for(const one of [].concat(info.tiddlers || [])) { if(one && typeof one.file === "string") { const file = path.resolve(at, one.file); named.add(file).add(metaOf(file)); } }
		}
		for(const part of PARTS) { all.set(path.join(folder, part), true); }
		return where = new Map([...all].filter(([place]) => ![...all].some(([other, deep]) => deep && other !== place && isIn(other, place))));
	}
	// Does this file count, as far as its place and its name go?
	const counts = file => named.has(file) || [...where].some(([place, deep]) => file !== place && isIn(place, file) && (way => (deep || way.length === 1) && !way.some(skip))(path.relative(place, file).split(path.sep)));
	// Whether the wiki is there at all. If its drive has gone, nothing has been deleted.
	const isThere = () => !!json(infoFile) && [...roots.keys()].every(root => !given.size || fs.existsSync(root) || ![...given.keys()].some(file => isIn(root, file)));

	async function walk() {
		const found = new Map(), folders = [];
		async function into(at, deep) {
			const entries = await fs.promises.readdir(at, {withFileTypes: true}).catch(e => { if(e.code === "ENOENT" || e.code === "ENOTDIR") { return null; } throw e; });
			if(!entries) { return; }
			folders.push(at);
			await Promise.all(entries.map(async entry => {
				const file = path.join(at, entry.name);
				if(skip(entry.name)) { return; }
				const s = entry.isDirectory() ? null : await fs.promises.stat(file).catch(() => null);
				if(entry.isDirectory() || (s && s.isDirectory())) { if(deep) { await into(file, deep); } } else if(s) { found.set(file, s.mtimeMs + " " + s.size + " " + s.ino); }
			}));
		}
		for(const [place, deep] of places()) { await into(place, deep); }
		for(const file of named) { const s = await fs.promises.stat(file).catch(() => null); if(s) { found.set(file, s.mtimeMs + " " + s.size + " " + s.ino); } }
		return {found, folders};
	}

	// ---- What TiddlyWiki writes itself ----

	// What another program has written and the wiki has now, as long as no version for the history has it: title -> tiddler
	const brought = new Map();
	// The user has changed it as well, perhaps without having seen it
	function replaces(title) {
		const other = brought.get(title);
		if(!other || $tw.wiki.getTiddler(title) === other) { return; }
		brought.delete(title);
		keep(new Map([[title, other]]));
	}
	// There is a version of the wiki as it is now
	function kept() { for(const [title, tiddler] of brought) { if($tw.wiki.getTiddler(title) === tiddler) { brought.delete(title); } } }

	function wrote(...files) { for(const file of files) { const stamp = stampOf(file); if(stamp && stamp !== "folder") { known.set(file, stamp); } else { known.delete(file); } } }
	/*
	Somebody else has written into this file a moment ago, and what the user has changed in the wiki is about to take its place. The page has never seen the other one.
	*/
	function rescue(file) {
		if(!known.has(file) || known.get(file) === stampOf(file) || !fs.existsSync(file)) { return; }
		try {
			const others = new Map(loadFile(file, {title: file}).tiddlers.filter(t => t.title && !PASSING.test(t.title)).map(t => [t.title, new $tw.Tiddler(t)]));
			if([...others].some(([one, tiddler]) => { const mine = $tw.wiki.getTiddler(one); return !mine || !same(mine, tiddler); })) { keep(others); }
		} catch(e) { /* it can not be read */ }
	}
	function begin() {
		const {saveTiddlerToFile: write, deleteTiddlerFile: remove} = $tw.utils;
		$tw.utils.saveTiddlerToFile = (tiddler, info, end) => {
			const file = info.filepath, {title} = tiddler.fields;
			rescue(file);
			replaces(title);
			// A list may stay the file of several, see splitUp() in folder-child.js
			write(tiddler, info, (e, ...more) => { wrote(file, metaOf(file)); if(!e) { given.set(file, [...new Set([...(outside.isInList(file, title) ? given.get(file) || [] : []), title])]); if(!PASSING.test(title)) { noted(); } } end(e, ...more); });
		};
		$tw.utils.deleteTiddlerFile = (info, end) => {
			const file = info.filepath, title = Object.keys($tw.boot.files).find(one => $tw.boot.files[one] === info);
			if(file) { rescue(file); noted(); }
			if(title !== undefined) { replaces(title); }
			remove(info, (e, ...more) => { if(file) { wrote(file, metaOf(file)); if(!known.has(file)) { given.delete(file); } else if(!e && title !== undefined && given.has(file)) { given.set(file, given.get(file).filter(one => one !== title)); } } end(e, ...more); });
		};
		first = false;
		for(const {entries} of roots.values()) { for(const entry of entries) { if(entry.list) { lists.set(entry.list, new Map()); } else if(entry.filepath) { given.set(entry.filepath, entry.titles); } } }
		for(const at of outside.lists) { if(!lists.has(at)) { lists.set(at, new Map()); } }
	}

	// ---- Something is different ----

	// waiting: file -> the stamp it had when it was seen, watchers: folder -> [its watcher, which folder it was]
	const waiting = new Map(), watchers = new Map();
	let timer = null, since = 0, deaf = false, ready = false, ended = false;
	// This file is not as we know it, or perhaps not
	function suspect(file) {
		const stamp = stampOf(file);
		if(stamp === "folder") { return look(true); }
		if(stamp === (known.get(file) || "")) { return waiting.delete(file); }
		if(!waiting.size) { since = Date.now(); }
		waiting.set(file, stamp);
		plan(TIMES.still);
	}
	// More and more may come. At some time it has to be read nevertheless.
	function plan(ms) { if(timer && Date.now() - since > TIMES.busy) { return; } clearTimeout(timer); timer = setTimeout(settle, ms); }
	// Goes on when all of them have stayed as they are, and TiddlyWiki is not writing
	function settle() {
		timer = null;
		if(ended || !waiting.size) { return; }
		let still = true;
		for(const [file, stamp] of [...waiting]) {
			const now = stampOf(file);
			if(now === (known.get(file) || "")) { waiting.delete(file); } else if(now !== stamp) { waiting.set(file, now); still = false; }
		}
		if(!waiting.size) { return; }
		if(($tw.syncer && $tw.syncer.numTasksInProgress > 0) || (!still && Date.now() - since < TIMES.busy)) { return plan(TIMES.still); }
		const files = [...waiting];
		waiting.clear();
		try { take(files); } catch(e) { console.error("What another program has changed could not be read: " + e.message); }
	}
	function take(files) {
		if(!isThere()) { return; }
		const changed = new Set(files.map(([file]) => file));
		let what = {again: false, restart: files.some(([file]) => isPart(file))}, some = what.restart;
		if(files.some(([file]) => !isPart(file))) { const result = readAgain(changed); some = some || result.some; what = {again: result.again, restart: what.restart || result.restart}; }
		// After that. If it could not be read, it is looked at again.
		for(const [file, stamp] of files) { if(stamp) { known.set(file, stamp); } else { known.delete(file); given.delete(file); } }
		watch();
		if(some) { came({again: what.again || what.restart, restart: what.restart}); }
	}

	/*
	Reads the folder as TiddlyWiki does when it starts. Of several files with the same tiddler the last one counts, so if that one goes, another one is there. Returns {some: whether anything is different, again, restart}.
	*/
	function readAgain(changed) {
		const {wiki, syncer, boot} = $tw, before = new Set(), after = new Map(), result = {some: false, again: false, restart: false}, sources = [];
		for(const titles of given.values()) { for(const title of titles) { before.add(title); } }
		for(const sums of lists.values()) { for(const title of sums.keys()) { before.add(title); } }
		again = changed;
		try { for(const [at, {readOnly}] of roots) { if(fs.existsSync(at)) { for(const entry of $tw.loadTiddlersFromPath(at)) { sources.push(Object.assign(entry, {readOnly})); } } } } finally { again = null; }
		const fresh = new Map(), left = new Set([...changed].flatMap(file => given.get(file.replace(/\.meta$/, "")) || given.get(file) || [])), found = new Map([...lists.keys()].map(at => [at, new Map()]));
		for(const entry of sources) {
			if(entry.same) { for(const title of entry.titles) { after.set(title, entry); } continue; }
			const sums = entry.list ? sumsOf(entry) : null, was = entry.list ? lists.get(entry.list) : null;
			for(const fields of entry.tiddlers) {
				if(typeof fields.title !== "string" || !fields.title) { continue; }
				after.set(fields.title, entry);
				if(sums) {
					const sum = sums.get(fields.title);
					if(!found.has(entry.list)) { found.set(entry.list, new Map()); }
					found.get(entry.list).set(fields.title, sum);
					// What the list has always given is not news, whatever the user has made of it
					if(was && was.get(fields.title) === sum) { continue; }
				}
				fresh.set(fields.title, entry);
			}
			if(entry.filepath && !entry.list) { given.set(entry.filepath, entry.tiddlers.map(t => t.title)); }
		}
		for(const at of lists.keys()) { lists.delete(at); }
		for(const [at, sums] of found) { lists.set(at, sums); }

		const put = [], remove = [], others = new Map(), info = title => syncer && syncer.tiddlerInfo[title];
		// The user has changed or deleted it, and that is not on the disk yet
		const isMine = title => { const has = wiki.tiddlerExists(title), one = info(title); return !!syncer && !!syncer.syncadaptor && (has ? !one || wiki.getChangeCount(title) > one.changeCount : !!one); };
		for(const title of new Set([...fresh.keys(), ...left])) {
			if(PASSING.test(title) || !after.has(title)) { continue; }
			let entry = after.get(title);
			// That file has not been changed. But if the tiddler has gone from one that was changed, this one may count only now.
			if(entry.same) { if(!left.has(title)) { continue; } entry = Object.assign(loadFile(entry.filepath, {title: entry.filepath}), {single: true, readOnly: entry.readOnly}); }
			const fields = entry.tiddlers.filter(t => t.title === title).pop();
			if(!fields) { continue; }
			const tiddler = new $tw.Tiddler(fields), mine = wiki.tiddlerExists(title) && wiki.getTiddler(title);
			if(isMine(title)) { if(!mine || !same(mine, tiddler)) { others.set(title, tiddler); } continue; }
			put.push({title, tiddler, entry, isNew: !mine || !same(mine, tiddler), was: mine});
		}
		for(const title of before) { if(!after.has(title) && !PASSING.test(title) && wiki.tiddlerExists(title) && !isMine(title)) { remove.push(title); } }
		if(put.some(one => one.isNew) || remove.length) { keepBefore(); }
		if(others.size) { keep(others); }
		const count = new Map();
		for(const entry of sources) { if(entry.filepath) { count.set(entry.filepath, (entry.titles || entry.tiddlers).length); } }
		for(const {title, tiddler, entry, isNew, was} of put) {
			if(entry.filepath && !entry.readOnly) { place(title, entry, count.get(entry.filepath) === 1); }
			if(!isNew) { continue; }
			wiki.addTiddler(tiddler);
			if(syncer && syncer.syncadaptor) { syncer.tiddlerInfo[title] = {changeCount: wiki.getChangeCount(title), revision: syncer.getTiddlerRevision(title), adaptorInfo: boot.files[title], timestampLastSaved: new Date()}; }
			brought.set(title, tiddler);
			mark(title, tiddler, was);
		}
		for(const title of remove) {
			const was = wiki.getTiddler(title);
			delete boot.files[title];
			if(syncer) { delete syncer.tiddlerInfo[title]; }
			wiki.deleteTiddler(title);
			mark(title, was);
		}
		return result;
		function mark(title, ...tiddlers) {
			result.some = true;
			if(title.startsWith("$:/")) { result.again = true; }
			// It takes these in when it starts
			if(tiddlers.some(t => t && (t.hasField("plugin-type") || t.hasField("module-type")))) { result.restart = result.again = true; }
		}
	}
	// Which file a tiddler belongs to, as TiddlyWiki says it when it starts, and stayInPlace() in folder-child.js
	function place(title, {filepath, type, hasMetaFile, isEditableFile}, alone) {
		const {files, wikiTiddlersPath: home, wikiInfo} = $tw.boot, old = files[title], keeps = ((wikiInfo || {}).config || {})["retain-original-tiddler-path"], way = path.relative(home, filepath);
		if(old && old.filepath === filepath && !!old.hasMetaFile === !!hasMetaFile) { return; }
		const file = files[title] = {filepath, type, hasMetaFile, isEditableFile: keeps || isEditableFile || filepath.indexOf(home) !== 0};
		if(!file.isEditableFile && keeps === undefined && alone && path.dirname(way) !== "." && !way.startsWith("..") && !path.isAbsolute(way)) { file.isEditableFile = true; }
		if(file.isEditableFile) { file.originalpath = way; }
		if($tw.syncer && $tw.syncer.tiddlerInfo[title]) { $tw.syncer.tiddlerInfo[title].adaptorInfo = file; }
	}

	// ---- Noticing it ----

	// Windows and macOS watch everything below a folder at once. Elsewhere, each folder needs a watch of its own.
	const deep = process.platform === "win32" || process.platform === "darwin";
	const touched = new Set();
	let soon = null;
	function heard(file) {
		if(file === null) { return look(true); }
		if(!counts(file)) { return; }
		touched.add(file);
		if(!soon) { soon = setTimeout(() => { soon = null; const all = [...touched]; touched.clear(); for(const one of all) { suspect(one); } }, TIMES.soon); }
	}
	function watch(folders) {
		if(ended || deaf) { return; }
		const wanted = new Set([folder]);
		if(folders) { for(const one of folders) { wanted.add(one); } } else { for(const [place, below] of places()) { wanted.add(place); if(below && !deep) { each(place, one => wanted.add(one)); } } }
		for(const file of named) { wanted.add(path.dirname(file)); }
		// One that has been deleted and made again is another one, and its old watcher hears nothing any more
		const which = at => { try { return String(fs.statSync(at).ino); } catch(e) { return ""; } };
		for(const [at, [watcher, one]] of watchers) { if(!wanted.has(at) || which(at) !== one) { watcher.close(); watchers.delete(at); } }
		for(const at of wanted) {
			const one = which(at);
			if(!one || watchers.has(at)) { continue; }
			try {
				const watcher = fs.watch(at, {recursive: deep && where.get(at) === true}, (event, name) => {
					const file = name ? path.join(at, name.toString()) : null;
					// Windows says so each time when something in this folder changes. Here it only matters whether it is there.
					if(file && where.has(file)) { if(fs.existsSync(file) !== watchers.has(file)) { look(true); } return; }
					heard(file);
				});
				watcher.on("error", () => { watcher.close(); watchers.delete(at); });
				watchers.set(at, [watcher, one]);
			// There are no more watches to give
			} catch(e) { if(e.code !== "ENOENT") { deaf = true; setInterval(look, TIMES.often).unref(); } }
		}
	}
	function each(at, f) {
		let entries = [];
		try { entries = fs.readdirSync(at, {withFileTypes: true}); } catch(e) { return; }
		for(const entry of entries) { if(entry.isDirectory() && !skip(entry.name)) { f(path.join(at, entry.name)); each(path.join(at, entry.name), f); } }
	}

	let looking = null, next = 0, once = false;
	// Goes through all files. now: whatever it costs, somebody waits for it
	function look(now = false) {
		if(ended || !ready) { return Promise.resolve(); }
		if(looking) { once = once || now; return looking; }
		if(!now && Date.now() < next) { return Promise.resolve(); }
		const start = Date.now();
		looking = walk().then(({found, folders}) => {
			if(ended) { return; }
			for(const [file, stamp] of found) { if(known.get(file) !== stamp) { suspect(file); } }
			for(const file of [...known.keys()]) { if(!found.has(file)) { suspect(file); } }
			watch(deep ? undefined : folders);
		}).catch(e => { console.error("The folder could not be looked through: " + e.message); }).then(() => {
			looking = null;
			next = Date.now() + (Date.now() - start) * TIMES.rare;
			if(once) { once = false; return look(true); }
		});
		return looking;
	}
	/*
	A moment after the start, when nobody waits. What has been written since TiddlyWiki has begun to read may be in the wiki or not, so it is looked at. Some file systems only know the time to two seconds.
	*/
	async function start() {
		const {found} = await walk();
		if(ended) { return; }
		for(const root of roots.values()) { for(const entry of root.entries) { if(entry.list) { for(const [title, sum] of sumsOf(entry)) { lists.get(entry.list).set(title, sum); } } } root.entries = []; }
		const late = [];
		for(const [file, stamp] of found) { if(!known.has(file)) { if(+stamp.split(" ")[0] > (isPart(file) ? born : born - 2000)) { late.push(file); } else { known.set(file, stamp); } } }
		for(const file of given.keys()) { if(!found.has(file) && !known.has(file)) { known.set(file, "gone"); late.push(file); } }
		ready = true;
		watch();
		for(const file of late) { suspect(file); }
	}
	function stop() { ended = true; clearTimeout(timer); clearTimeout(soon); for(const [watcher] of watchers.values()) { watcher.close(); } watchers.clear(); }

	return {begin, start, look, stop, wrote, kept};
};
module.exports.PASSING = PASSING;
