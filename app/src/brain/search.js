/*
Finds words in the tiddlers of all wikis, open or not. Reads the files themselves, and remembers what it has read
for as long as this module's process or thread lives.
*/
"use strict";
const fs = require("fs"), path = require("path"), {read} = require("./tiddlers"), {find, inText} = require("./links");
const known = new Map(); // file -> {stamp, tiddlers}
const NO_TEXT = /^(?:image|audio|video|font)\/|^application\/(?:pdf|octet|zip|x-tiddler-dictionary)/;

function remember(file, stat, load) {
	const stamp = stat.mtimeMs + " " + stat.size;
	let entry = known.get(file);
	if(!entry || entry.stamp !== stamp) {
		let list = [];
		try { list = load(fs.readFileSync(file, "utf8")); } catch(e) { /* gone, damaged or no permission: nothing to find */ }
		entry = {stamp, tiddlers: list.filter(t => t && t.title && !t.title.startsWith("$:/") && !t["draft.of"]).map(t => {
			const text = NO_TEXT.test(t.type || "") ? "" : String(t.text || ""), tags = Array.isArray(t.tags) ? t.tags.join(" ") : String(t.tags || "");
			return {title: t.title, tags, text, modified: String(t.modified || ""), low: [t.title, tags, text].map(s => s.toLowerCase())};
		})};
		known.set(file, entry);
	}
	return entry.tiddlers;
}

// The files that TiddlyWiki's own server writes: name: value, an empty line, and the text
function fromTid(text) {
	const [head] = text.split(/\r?\n\r?\n/, 1), fields = {text: text.slice(head.length).replace(/^\r?\n\r?\n/, "")};
	for(const line of head.split(/\r?\n/)) {
		const at = line.indexOf(":");
		if(at > 0) { fields[line.slice(0, at).trim()] = line.slice(at + 1).trim(); }
	}
	return [fields];
}

function tiddlersOf({path: target, kind}) {
	if(kind !== "folder") {
		const stat = fs.statSync(target);
		return remember(target, stat, text => { const wiki = read(text); return wiki ? [...wiki.tiddlers.values()] : []; });
	}
	const found = [];
	(function walk(folder) {
		for(const entry of fs.readdirSync(folder, {withFileTypes: true})) {
			const file = path.join(folder, entry.name), load = entry.isFile() && {".tid": fromTid, ".json": text => [].concat(JSON.parse(text))}[path.extname(entry.name)];
			if(entry.isDirectory()) { walk(file); }
			if(load) { found.push(...remember(file, fs.statSync(file), load)); }
		}
	})(path.join(target, "tiddlers"));
	return found;
}

/*
wikis: [{path, kind, url}]. Every word has to be in the title, the tags or the text.
Returns {total, hits: [{url, title, tags, before, match, after}]}, best first: `match` is what was found, in its surroundings.
*/
function search(query, wikis, limit = 40) {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean), whole = words.join(" "), found = [];
	if(!words.length) { return {total: 0, hits: []}; }
	for(const wiki of wikis) {
		let tiddlers = [];
		try { tiddlers = tiddlersOf(wiki); } catch(e) { continue; }
		for(const t of tiddlers) {
			const [title, tags, text] = t.low;
			if(!words.every(w => title.includes(w) || tags.includes(w) || text.includes(w))) { continue; }
			found.push({url: wiki.url, t, rank: title === whole ? 5 : title.startsWith(whole) ? 4 : words.every(w => title.includes(w)) ? 3 : words.some(w => title.includes(w)) ? 2 : text.includes(whole) ? 1 : 0});
		}
	}
	found.sort((a, b) => b.rank - a.rank || (a.t.modified < b.t.modified ? 1 : a.t.modified > b.t.modified ? -1 : 0));
	const hits = found.slice(0, limit).map(({url, t}) => {
		const text = t.low[2], needle = text.includes(whole) ? whole : words.find(w => text.includes(w)), at = needle ? text.indexOf(needle) : 0, length = needle ? needle.length : 0,
			from = at > 60 ? t.text.indexOf(" ", at - 60) + 1 || at - 40 : 0, tidy = s => s.replace(/\s+/g, " ");
		return {url, title: t.title, tags: t.tags, before: (from ? "…" : "") + tidy(t.text.slice(Math.min(from, at), at)), match: tidy(t.text.slice(at, at + length)), after: tidy(t.text.slice(at + length, at + length + 120))};
	});
	return {total: found.length, hits};
}

/*
The links between wikis: [{from, tiddler, to, title}], where from and to are addresses of wikis in the list. `title` is what a link leads to,
nothing if it leads to the wiki as a whole.
*/
function links(wikis) {
	const found = [];
	for(const wiki of wikis) {
		let tiddlers = [];
		try { tiddlers = tiddlersOf(wiki); } catch(e) { continue; }
		for(const t of tiddlers) {
			for(const link of t.links || (t.links = inText(t.text))) {
				const to = find(link, wiki.path, wikis);
				if(to && to.wiki.url !== wiki.url) { found.push({from: wiki.url, tiddler: t.title, to: to.wiki.url, title: to.title}); }
			}
		}
	}
	return found;
}

module.exports = {search, links, fromTid};
