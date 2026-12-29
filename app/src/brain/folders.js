/*
Wiki folders for the sync, see devices.js. Their tiddlers are only read and written by TiddlyWiki's own server for the folder: the one of the window if the
wiki is open, otherwise one that is started for this and goes a moment later. folder-sync.js is what runs in there.
*/
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), foreign = require("./foreign"), {infoIn, release, serverFor, isUp, running, onCame} = require("./folder-server"), {readBundle, infoFrom, NEEDED} = require("./folder-sync"), {writeWiki} = require("./save"), {say} = require("./texts");

const told = message => Object.assign(new Error(message), {told: message});
const isPairs = list => Array.isArray(list) && list.every(e => Array.isArray(e) && e.length === 2 && e.every(s => typeof s === "string"));

/*
Changes whenever somebody writes to the files of the wiki, and is the same after its server has only been started. Reading the names and times of a few thousand files
takes a moment, but much less than starting TiddlyWiki.
*/
async function stampOf(folder) {
	const sum = crypto.createHash("sha256"), {config} = infoIn(folder), found = [];
	async function walk(at) {
		for(const entry of await fs.promises.readdir(path.join(folder, at), {withFileTypes: true}).catch(() => [])) {
			const name = path.join(at, entry.name);
			// Where somebody was. TiddlyWiki writes that each time.
			if(/^\$__(?:StoryList|HistoryList|state_|temp_)/.test(entry.name)) { continue; }
			if(entry.isDirectory()) { await walk(name); } else {
				const stat = await fs.promises.stat(path.join(folder, name)).catch(() => null);
				if(stat) { found.push(name + " " + stat.mtimeMs + " " + stat.size); }
			}
		}
	}
	const info = await fs.promises.stat(path.join(folder, "tiddlywiki.info"));
	// Another device may have written this name. Its server can not read outside of the wiki, so there is nothing to look for, and a whole disk would take long.
	const own = path.relative(folder, path.resolve(folder, config && typeof config["default-tiddler-location"] === "string" ? config["default-tiddler-location"] : "tiddlers")), isInside = !path.isAbsolute(own) && !/^\.\.(?:[\\/]|$)/.test(own);
	for(const at of new Set(["tiddlers", ...(isInside ? [own] : []), "plugins", "themes", "languages"])) { await walk(at); }
	return sum.update(info.mtimeMs + " " + info.size + "\n" + found.sort().join("\n")).digest("hex");
}

// arrived(folder, {again, restart}): a change from another device has been written, see carryOut() in folder-sync.js, or one from another program has been read, see folder-watch.js
module.exports = ({data, boot, arrived = () => {}}) => {
	const call = (folder, what, ...args) => serverFor(folder, {bootPath: boot, data}).call(what, ...args);
	onCame((folder, how) => { arrived(folder, how); });
	const cacheOf = folder => path.join(data, "sync", "list-" + crypto.createHash("sha256").update(path.resolve(folder)).digest("hex").slice(0, 16) + ".json");

	/*
	Has to be asked before any other device may write into this wiki. Throws if it cannot be synced. If its server is running, it starts again, and
	from then on it can read no more than it needs.
	*/
	async function open(folder) {
		const info = infoIn(folder), plugins = [].concat(info.plugins || []);
		if([].concat(info.includeWikis || []).length) { throw told(say("Sync/Includes")); }
		if(!NEEDED.every(name => plugins.includes(name))) { throw told(say("Sync/NoServer")); }
		if(foreign.isForeign(data, folder)) { return; }
		foreign.mark(data, folder);
		await release(folder);
		await Promise.all([...running].filter(s => path.resolve(s.folder) === path.resolve(folder)).map(s => s.stop()));
	}

	function copyOf({path: folder}, note = () => {}) {
		return {
			// Most of the time nothing has been changed since the last time, and then no server is needed
			async list() {
				if(isUp(folder)) { return check(await call(folder, "list")); }
				const stamp = await stampOf(folder);
				try { const known = JSON.parse(fs.readFileSync(cacheOf(folder), "utf8")); if(known.stamp === stamp) { return check(known.found); } } catch(e) { /* there is none */ }
				const found = check(await call(folder, "list"));
				if(await stampOf(folder) === stamp) { fs.mkdirSync(path.join(data, "sync"), {recursive: true, mode: 0o700}); writeWiki(cacheOf(folder), JSON.stringify({stamp, found})); }
				return found;
			},
			get: (sum, titles) => call(folder, "get", sum, titles),
			whole: sum => call(folder, "whole", sum),
			async apply(sum, {set = [], remove = [], frame, text}) {
				if(frame || text) { throw new Error("A folder is not a file"); }
				const {sum: fresh, named} = await call(folder, "plan", sum, {set, remove});
				note({set, remove}, fresh, named);
				arrived(folder, await call(folder, "carry-out", fresh));
				return {sum: fresh};
			}
		};
	}
	const check = found => { if(!found || typeof found.sum !== "string" || !isPairs(found.list)) { throw new Error("This is no list"); } return found; };

	// Makes a new wiki in this folder, which is there and empty, of what another device has sent
	async function make(folder, content, description) {
		const {info, tiddlers} = readBundle(content);
		foreign.mark(data, folder);
		writeWiki(path.join(folder, "tiddlywiki.info"), JSON.stringify(Object.assign({description}, infoFrom(info)), null, "\t"));
		try { await copyOf({path: folder}).apply((await call(folder, "list")).sum, {set: tiddlers}); } catch(e) { await release(folder); throw e; }
	}

	return {open, copyOf, make, uris: folder => call(folder, "uris"), stampOf, isUp, release};
};
