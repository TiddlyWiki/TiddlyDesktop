/*
What has been changed in a wiki and not been saved yet, kept outside its page. If the program, the computer or Android ends
the wiki, the next start offers to bring it back.

One file for each wiki: {now, earlier}. `now` is what the page that is open has not saved, `earlier` is what pages before it have left
behind, until the user has decided about it. What a page hands over is only looked at by a page of the same wiki. That of an encrypted
wiki is encrypted, with the wiki's own password.
*/
"use strict";
const fs = require("fs"), path = require("path"), {tidy} = require("./files");

module.exports = folder => {
	const known = new Map(), fileOf = id => path.join(folder, id + ".json");
	function of(id) {
		if(!known.has(id)) {
			const entry = {now: null, earlier: [], writing: null, again: false};
			try {
				const {now, earlier} = JSON.parse(fs.readFileSync(fileOf(id), "utf8"));
				Object.assign(entry, {now: now || null, earlier: Array.isArray(earlier) ? earlier : []});
			} catch(e) { /* nothing was left behind */ }
			known.set(id, entry);
		}
		return known.get(id);
	}
	// Written beside the old one, then put in its place. Whatever comes meanwhile is written after that, the last of it only.
	function write(id) {
		const entry = of(id);
		if(entry.writing) { entry.again = true; return entry.writing; }
		entry.writing = (async() => {
			// So that this has been noted as running before it can be over
			await null;
			do {
				entry.again = false;
				const file = fileOf(id), {now, earlier} = entry;
				try {
					if(!now && !earlier.length) { tidy(file); continue; }
					await fs.promises.mkdir(folder, {recursive: true});
					const handle = await fs.promises.open(file + ".new", "w", 0o600);
					try {
						await handle.writeFile(JSON.stringify({now, earlier}));
						// It has to be there after a power cut as well
						await handle.sync();
					} finally { await handle.close(); }
					await fs.promises.rename(file + ".new", file);
				} catch(e) { console.error("What is not saved yet could not be kept: " + e.message); }
			} while(entry.again);
			entry.writing = null;
		})();
		return entry.writing;
	}
	return {
		// text: what the page has not saved, or null
		keep(id, text) {
			const entry = of(id);
			if(entry.now === text) { return entry.writing || Promise.resolve(); }
			entry.now = text;
			return write(id);
		},
		// A page of this wiki is being loaded. What the one before it has not saved is an earlier one now.
		loaded(id) {
			const entry = of(id);
			if(!entry.now) { return; }
			entry.earlier.push(entry.now);
			entry.now = null;
			write(id);
		},
		earlier: id => of(id).earlier.slice(),
		// The user has decided about what was left behind
		decided(id) {
			if(!of(id).earlier.length) { return Promise.resolve(); }
			of(id).earlier = [];
			return write(id);
		},
		// Resolves when everything is on the disk
		settled: () => Promise.all([...known.values()].map(e => e.writing))
	};
};
