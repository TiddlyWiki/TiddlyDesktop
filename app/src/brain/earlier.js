/*
The wiki list and the settings of an earlier TiddlyDesktop, for whoever comes from there. Its backstage wiki is like ours, but where NW.js puts the data of a
program. It is only read: the earlier one can go on with it.
*/
"use strict";
const fs = require("fs"), path = require("path"), LIST = "user-config-tiddlywiki";

/*
Where to look. appData: where programs have their folders. local: the same for what stays on this computer, which is another place on Windows. A program that was
started with a folder of its own for its data, `data`, has nothing to do with the list of others. An earlier one may have had the same. portable: this one runs from a
USB stick or the like, and may take over the list of one like it that is installed.
*/
const places = ({data, custom, appData, local, portable}) => custom ? [data] : (portable ? [path.join(appData, "TiddlyDesktop-Quicksilver")] : []).concat([appData, local].filter(Boolean).map(p => path.join(p, "TiddlyDesktop")));
// NW.js has a "Default" in it since 0.13, on Windows in "User Data". Somebody may also choose one of the inner folders.
const INSIDE = [".", LIST, path.join("Default", LIST), path.join("User Data", "Default", LIST)];
const real = p => { try { return fs.realpathSync(p); } catch(e) { return path.resolve(p); } };

const infoOf = wiki => { try { return JSON.parse(fs.readFileSync(path.join(wiki, "tiddlywiki.info"), "utf8")) || {}; } catch(e) { return {}; } };
// The backstage wiki in one of these folders, or null. Ours, in `data`, is not an earlier one.
function find(folders, data) {
	const own = real(path.join(data, LIST));
	return folders.flatMap(folder => INSIDE.map(inside => path.join(folder, inside))).find(wiki => [].concat(infoOf(wiki).plugins || []).includes("tiddlywiki/tiddlydesktop") && real(wiki) !== own) || null;
}

const PASSING = /^\$:\/(?:StoryList$|HistoryList|Import$|isEncrypted$|core$|boot\/|library\/|state\/|temp\/|status\/)/, PICTURE = "$:/TiddlyDesktop/Config/favicon/";
/*
The pictures of the wikis. For one that has none, the earlier one kept the address in the page, "favicon.ico", as if that were a picture. And it kept SVG as base64,
where TiddlyWiki has text.
*/
function picture(fields) {
	const {type = "", text = ""} = fields;
	if(!/^image\//.test(type) || !text) { return null; }
	return type === "image/svg+xml" && !text.includes("<") ? Object.assign({}, fields, {text: Buffer.from(text, "base64").toString("utf8")}) : fields;
}

/*
Everything in it that is worth taking over: {folder, wikis: how many, tiddlers: [fields], more: {plugins, themes, languages}}, where `more` is what has been
added to its tiddlywiki.info. TiddlyWiki itself reads the files, but nothing that is in them runs.
*/
async function read({folder, boot}) {
	const $tw = await require("./rebuild").fresh(boot), info = infoOf(folder), all = new Map(), known = {plugins: ["tiddlywiki/filesystem", "tiddlywiki/tiddlydesktop", "tiddlywiki/quicksilver"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"], languages: require("./languages").list().map(l => l.name)};
	for(const fields of $tw.loadTiddlersFromPath(path.join(folder, "tiddlers")).flatMap(file => file.tiddlers)) {
		const kept = !fields.title || PASSING.test(fields.title) ? null : fields.title.startsWith(PICTURE) ? picture(fields) : fields;
		if(kept) { all.set(kept.title, kept); }
	}
	const tiddlers = [...all.values()], more = Object.fromEntries(Object.entries(known).map(([kind, names]) => [kind, [].concat(info[kind] || []).filter(name => typeof name === "string" && !names.includes(name))]));
	return {folder, tiddlers, more, wikis: tiddlers.filter(f => $tw.utils.parseStringArray(f.tags || "").includes("wikilist")).length};
}

// Put what is in `more` into our backstage wiki. Returns whether there was something new. It is there after the next start of that wiki.
function add(data, more) {
	const file = path.join(data, LIST, "tiddlywiki.info"), info = infoOf(path.dirname(file)), before = JSON.stringify(info);
	for(const [kind, names] of Object.entries(more)) { if(names.length) { info[kind] = [...new Set([].concat(info[kind] || [], names))]; } }
	if(JSON.stringify(info) === before) { return false; }
	require("./save").writeWiki(file, JSON.stringify(info, null, 4));
	return true;
}

module.exports = {places, find, read, add};
