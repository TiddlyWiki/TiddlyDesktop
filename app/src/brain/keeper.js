/*
Saving with everything around it, the same on the desktop and on Android: the save guard, the versions, what is not
saved yet, and what the backstage wiki has to know. A wiki here is {id, path, url, kind}, and gets its guard when its page is loaded.

settings() returns the settings, tell(event, value) reaches the backstage wiki. saved(path) is called when a page has saved its wiki, or something here
has changed it, and arrived(path, how) when a sync or another program has. how: for a wiki folder, {again, restart} as in folder-sync.js. pictures(path, places) is called when
a sync has brought files that the wiki names. boot: where TiddlyWiki's boot.js is.
*/
"use strict";
const path = require("path"), saving = require("./save"), {Guard} = require("./guard"), {ask, historyOf} = require("./helper"), {stampOf} = require("./files"), {FAVICON, iconAmong} = require("./icon"), watching = require("./watch"), {say} = require("./texts");

module.exports = ({data, settings, tell, saved = () => {}, arrived = () => {}, pictures = () => {}, boot = require.resolve("tiddlywiki/boot/boot.js")}) => {
	const drafts = require("./drafts")(path.join(data, "drafts"));
	// How many backups the user wants to keep, and how often there is a new one
	const limits = () => ({keep: settings().quicksilver.BackupsKept, pause: settings().quicksilver.BackupsPause});
	const wanted = wiki => !settings().noBackups.includes(wiki.url), folder = wiki => historyOf(data, wiki.path);

	// text: what has just been written into it. Somebody else may write into the file before the helper gets round to reading it.
	function keep(wiki, file = wiki.path, always = false, text) {
		if(wiki.kind === "folder" || !(always || wanted(wiki))) { return Promise.resolve(false); }
		return ask("keep", Object.assign({folder: folder(wiki), file}, text === undefined ? {} : {text, time: Date.now()})).catch(e => console.error("This version could not be kept: " + e.message));
	}

	// The page of this wiki is being loaded
	function loaded(wiki) {
		if(wiki.kind === "folder") { return; }
		drafts.loaded(wiki.id);
		try {
			if(wiki.guard) { wiki.guard.loaded(); } else {
				wiki.guard = new Guard(wiki.path, wiki.kind, path.join(data, "open", wiki.id));
				keep(wiki);
			}
		} catch(e) { console.error("The save guard could not start: " + e.message); }
	}

	// Returns true, or a message saying why the wiki was not saved. After that, wiki.taken has the titles of what came from elsewhere.
	function save(wiki, claimed, text) {
		const {guard} = wiki, options = {backups: wanted(wiki), backupPath: settings().backupPath, limits: limits()};
		const result = guard ? guard.save(claimed, text, options) : saving.save(Object.assign({own: wiki.path, claimed, text, kind: wiki.kind}, options));
		wiki.taken = [];
		if(result === true) {
			if(guard) {
				wiki.taken = guard.taken;
				if(guard.kept) { keep(wiki, guard.kept); }
			}
			keep(wiki);
			drafts.keep(wiki.id, null);
			tell("wiki-saved", wiki.url);
			saved(wiki.path);
		} else if(guard && guard.conflict) {
			// Whatever is chosen, both sides can be found again
			keep(wiki);
			keep(wiki, guard.copy + ".mine");
			tell("conflict", Object.assign({url: wiki.url, kept: options.backups}, {whole: guard.conflict.whole, rows: guard.conflict.rows}));
		}
		return result;
	}

	/*
	What is in the file of an open wiki and not in its page: {set: fields of tiddlers, remove: titles}. null if the page has to be loaded again to have it.
	When the page has it, took() has to be called. It returns whether that is all, as the file may have been changed once more.
	*/
	async function news({kind, guard}) {
		if(kind !== "tw5" || !guard || guard.encrypted || guard.conflict) { return null; }
		const {turn, file, copy} = guard, stamp = stampOf(file);
		// Somebody may ask every two seconds
		if(!guard.found || guard.found.turn !== turn || guard.found.stamp !== stamp) { guard.found = {turn, stamp, news: await ask("news", {file, copy}).catch(() => null)}; }
		return guard.found.news;
	}
	function took({guard}) {
		guard.took();
		return !guard.stale && !guard.changed();
	}

	// Notices when another program writes into a wiki that is open, see watch.js. wikis(): those with a page
	const watch = wikis => watching({wikis, came(wiki) {
		// A version of its own, whatever happens to it later
		keep(wiki);
		tell("wiki-saved", wiki.url);
		saved(wiki.path);
		arrived(wiki.path);
	}});

	// Make an earlier version the present one. The present one is a version itself, and a backup. The page has to be loaded again.
	async function goBack(wiki, n) {
		if(wiki.kind === "folder") { throw new Error(say("Save/OneAtATime")); }
		await replace(wiki, await ask("text", {folder: folder(wiki), n}));
	}
	// before(): called when nothing can come in between any more
	async function replace(wiki, text, before = () => {}) {
		const why = saving.refusal(wiki.path);
		if(why) { throw new Error(why); }
		await keep(wiki, wiki.path, true);
		before();
		saving.backup(wiki.path, settings().backupPath, {keep: limits().keep});
		saving.writeWiki(wiki.path, text);
		saved(wiki.path);
		await keep(wiki, wiki.path, true, text);
	}

	// Something in the helper makes a new text for the file. It has to be saved and not be changed meanwhile.
	async function remake(wiki, task, options) {
		const stamp = stampOf(wiki.path), {text, ...made} = await ask(task, Object.assign({file: wiki.path}, options));
		await replace(wiki, text, () => { if(stampOf(wiki.path) !== stamp) { throw new Error(say("Save/SameMoment")); } });
		tell("wiki-saved", wiki.url);
		return made;
	}
	// Put a newer TiddlyWiki into it. Returns {from, to, plugins, own}, see rebuild.js.
	const update = (wiki, boot) => remake(wiki, "update", {boot});
	// Put plugins into it, and take others out. options: {boot, add, remove}, with their titles, see library.js.
	const plugins = (wiki, options) => remake(wiki, "plugins-in-file", options);

	/*
	A wiki as sync.js wants it. note(change, sum, named) is called right before a change is written, with the sum of the wiki after it, and the places of files that it has
	not named before, see attachments.js. For a file:
	Pages that show the wiki do not know of it. The guard brings both together when they save, and arrived() gives them the news() or loads them again.
	*/
	const isFolder = wiki => /^wikifolder:/.test(wiki.url), folders = require("./folders")({data, boot, arrived});
	function copyOf(wiki, note) {
		const copy = isFolder(wiki) ? folders.copyOf(wiki, note) : copyOfFile(wiki, note);
		return Object.assign({}, copy, {async apply(sum, change) {
			const made = await copy.apply(sum, change), {set = [], remove = []} = change;
			// Nobody else would tell the list as long as the wiki is not open
			if(remove.includes(FAVICON) || set.some(t => t.title === FAVICON)) { tell("wiki-favicon", Object.assign({url: wiki.url}, iconAmong(set))); }
			return made;
		}});
	}
	function copyOfFile(wiki, note = () => {}) {
		const {path: file} = wiki;
		return {
			list: () => ask("sync-list", {file}),
			get: (sum, titles) => ask("sync-get", {file, sum, titles}),
			whole: sum => ask("sync-whole", {file, sum}),
			async apply(sum, change) {
				// Whatever comes, this one can be found again
				await keep(wiki, file, true);
				const {text, stamp, sum: fresh, named} = await ask("sync-make", {file, sum, change});
				if(stampOf(file) !== stamp) { throw Object.assign(new Error(say("Save/SameMoment")), {changed: true}); }
				note(change, fresh, named);
				saving.writeWiki(file, text);
				keep(wiki, file, true, text);
				tell("wiki-saved", wiki.url);
				arrived(file);
				return {sum: fresh};
			}
		};
	}

	const urisOf = wiki => isFolder(wiki) ? folders.uris(wiki.path) : ask("sync-uris", {file: wiki.path});

	return {keep, loaded, save, news, took, watch, goBack, update, plugins, drafts, copyOf, urisOf, folders, pictures};
};
