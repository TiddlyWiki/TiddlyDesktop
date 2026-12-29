/*
Another program writes into a wiki that is open: Dropbox, Syncthing, Git, an editor. The page is to have it at once, not when the user comes back to the window. The same on the desktop
and on Android.

This only asks for the time and the size of each file, once a second. The system could say when a file changes, but not for a network drive, and each system in its own way. For a wiki folder with its many files that
would be too much, so its own server watches it, see folder-watch.js, and is only asked now and then to look itself, for the network drives.
*/
"use strict";
const fs = require("fs"), {inspect} = require("./files");
const TIMES = {file: 1000, folder: 30000};
// A copy that has stopped in the middle, say because the network has gone, has no end. Unless the wiki never had one.
const isWhole = file => { const text = fs.readFileSync(file, "latin1"); return /<\/html>/i.test(text.slice(-4096)); };
const stampOf = async file => { const s = await fs.promises.stat(file); return s.mtimeMs + " " + s.size + " " + s.ino; };

/*
wikis(): those with a page: {path, kind, guard, server}. came(wiki): there is something new in its file, and that is a whole wiki.
Returns {look(wiki), all(), pause(), go()}: somebody comes back to this one, or to all of them; nobody can see any of them; somebody can again.
*/
module.exports = ({wikis, came, times}) => {
	const T = Object.assign({}, TIMES, times), seen = new WeakMap();
	let round = 0, paused = false;
	async function look(wiki, now = false) {
		if(wiki.kind === "folder") { if(wiki.server) { wiki.server.look(now); } return; }
		const {guard} = wiki, was = guard && (seen.get(guard) || {});
		if(!guard || was.looking) { return; }
		seen.set(guard, was);
		was.looking = true;
		try {
			const stamp = await stampOf(guard.file);
			if(wiki.guard !== guard || stamp === guard.stamp || stamp === was.told) { was.fresh = ""; return; }
			// It has to be the same twice, as the other program may still be writing
			if(stamp !== was.fresh) { was.fresh = stamp; if(now) { setTimeout(() => { look(wiki); }, T.file / 2); } return; }
			was.told = stamp;
			// One that is no wiki any more, or half of one, is left alone. The save guard asks when the page is saved.
			const found = inspect(guard.file);
			if(found && found.kind === wiki.kind && guard.changed() && (isWhole(guard.file) || !isWhole(guard.copy))) { came(wiki); }
		} catch(e) { /* it is missing, perhaps only for a moment */ } finally { was.looking = false; }
	}
	const every = () => { const folders = ++round % Math.max(1, Math.round(T.folder / T.file)) === 0; for(const wiki of wikis()) { if(wiki.kind !== "folder" || folders) { look(wiki); } } };
	const timer = setInterval(() => { if(!paused) { every(); } }, T.file);
	timer.unref();
	const all = () => { for(const wiki of wikis()) { look(wiki, true); } };
	return {look: wiki => look(wiki, true), all, pause() { paused = true; }, go() { if(paused) { paused = false; all(); } }, stop: () => clearInterval(timer)};
};
