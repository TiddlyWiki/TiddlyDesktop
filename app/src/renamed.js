/*
TiddlyDesktop X was called TiddlyDesktop Quicksilver in its first previews, up to number 24. Whoever has one of these keeps the wiki list, notes and settings: at the first start under
the new name, the folder with them gets it as well, and so does what is inside. Nobody else has such a folder, so one day all of this can go.
*/
"use strict";
const fs = require("fs"), os = require("os"), path = require("path");
const NOW = "TiddlyDesktop-X", BEFORE = "TiddlyDesktop-Quicksilver";

// Chromium writes into a link who runs with these settings: name of the computer-number of the process. Windows has no such link, but does not rename a folder that is in use.
function inUse(folder) {
	let host, id;
	try { [, host, id] = /^(.*)-(\d+)$/.exec(fs.readlinkSync(path.join(folder, "SingletonLock"))); } catch(e) { return false; }
	try { return host !== os.hostname() || process.kill(+id, 0); } catch(e) { return e.code === "EPERM"; }
}
// Where the settings are at the moment, for whoever only wants to read them. appData: where programs have their folders
function place(appData) {
	const [now, before] = [NOW, BEFORE].map(name => path.join(appData, name));
	return !fs.existsSync(now) && fs.existsSync(before) ? before : now;
}
// The folder to use from now on. While the earlier one still runs, it is the old one: then that program comes to the front and this one ends, as whenever somebody starts it twice.
function folder(appData) {
	const at = place(appData), now = path.join(appData, NOW);
	if(at === now || inUse(at)) { return at; }
	try { fs.renameSync(at, now); return now; } catch(e) { return at; }
}

const inText = text => text.replace(/(\$:\/(?:config\/|state\/|temp\/)?)Quicksilver(?=\/)/g, "$1TiddlyDesktop-X");
// What is inside, before anything reads it, and only while no other one of us runs with it
function inside(data) {
	const {writeWiki} = require("./brain/save"), wiki = path.join(data, "user-config-tiddlywiki"), info = path.join(wiki, "tiddlywiki.info"), tiddlers = path.join(wiki, "tiddlers"), state = path.join(data, "state.json");
	const read = file => { try { return fs.readFileSync(file, "utf8"); } catch(e) { return ""; } }, list = read(info);
	let whole = true;
	const change = (file, how) => { const before = read(file), after = how(before); try { if(after !== before) { writeWiki(file, after); } } catch(e) { whole = false; console.error(file + ": " + e.message); } };
	if(!list.includes("\"tiddlywiki/quicksilver\"")) { return; }
	let names = [];
	try { names = fs.readdirSync(tiddlers).filter(name => /\.(?:tid|json|meta)$/.test(name)); } catch(e) { /* none yet */ }
	for(const name of names) { change(path.join(tiddlers, name), inText); }
	change(state, text => text.replace(/^(\t\t)"quicksilver": \{/m, "$1\"own\": {"));
	// At the end, as this says whether it has been done
	if(whole) { change(info, text => text.replace("\"tiddlywiki/quicksilver\"", "\"tiddlywiki/tiddlydesktop-x\"")); }
}

module.exports = {NOW, place, folder, inside};
