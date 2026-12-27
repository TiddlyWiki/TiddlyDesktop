/*
Saving with everything around it, the same on the desktop and on Android: the save guard, the versions, what is not
saved yet, and what the backstage wiki has to know. A wiki here is {id, path, url, kind}, and gets its guard when its page is loaded.

settings() returns the settings, tell(event, value) reaches the backstage wiki.
*/
"use strict";
const path = require("path"), fs = require("fs"), saving = require("./save"), {Guard} = require("./guard"), {ask, historyOf} = require("./helper"), {say} = require("./texts");

module.exports = ({data, settings, tell}) => {
	const drafts = require("./drafts")(path.join(data, "drafts"));
	const wanted = wiki => !settings().noBackups.includes(wiki.url), folder = wiki => historyOf(data, wiki.path);

	function keep(wiki, file = wiki.path, always = false) {
		if(wiki.kind === "folder" || !(always || wanted(wiki))) { return Promise.resolve(false); }
		return ask("keep", {folder: folder(wiki), file}).catch(e => console.error("This version could not be kept: " + e.message));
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
		const {guard} = wiki, options = {backups: wanted(wiki), backupPath: settings().backupPath};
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
		} else if(guard && guard.conflict) {
			// Whatever is chosen, both sides can be found again
			keep(wiki);
			keep(wiki, guard.copy + ".mine");
			tell("conflict", Object.assign({url: wiki.url, kept: options.backups}, {whole: guard.conflict.whole, rows: guard.conflict.rows}));
		}
		return result;
	}

	// Make an earlier version the present one. The present one is a version itself, and a backup. The page has to be loaded again.
	async function goBack(wiki, n) {
		if(wiki.kind === "folder") { throw new Error(say("Save/OneAtATime")); }
		await replace(wiki, await ask("text", {folder: folder(wiki), n}));
	}
	async function replace(wiki, text) {
		await keep(wiki, wiki.path, true);
		saving.backup(wiki.path, settings().backupPath);
		saving.writeWiki(wiki.path, text);
		await keep(wiki, wiki.path, true);
	}

	// Something in the helper makes a new text for the file. It has to be saved and not be changed meanwhile.
	async function remake(wiki, task, options) {
		const stamp = () => { const s = fs.statSync(wiki.path); return s.mtimeMs + " " + s.size; }, before = stamp(), {text, ...made} = await ask(task, Object.assign({file: wiki.path}, options));
		if(stamp() !== before) { throw new Error(say("Save/SameMoment")); }
		await replace(wiki, text);
		tell("wiki-saved", wiki.url);
		return made;
	}
	// Put a newer TiddlyWiki into it. Returns {from, to, plugins, own}, see rebuild.js.
	const update = (wiki, boot) => remake(wiki, "update", {boot});
	// Put plugins into it, and take others out. options: {boot, add, remove}, with their titles, see library.js.
	const plugins = (wiki, options) => remake(wiki, "plugins-in-file", options);

	return {keep, loaded, save, goBack, update, plugins, drafts};
};
