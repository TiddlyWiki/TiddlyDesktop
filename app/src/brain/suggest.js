/*
What the address that somebody is writing in a wiki may become: tiddlydesktop:Cook leads to the wikis with that in their name and to the
tiddlers with that in them, wherever they are, tiddlydesktop:Cookbook.html#Pan to the tiddlers of that wiki, tiddlydesktop:#Pan to those of all.
*/
"use strict";
const {nameOf, compose} = require("./address"), {split, find, addressOf} = require("./links");
// Without its ending, as somebody would say it
const bare = name => name.replace(/\.(?:html?|hta)$/i, ""), plain = s => s.normalize("NFC").toLowerCase();

// The wikis with all these words in their title or name, those that begin with them first. Without words, all in their order.
function matching(query, wikis) {
	const whole = plain(query.trim()), words = whole.split(/\s+/).filter(Boolean), names = w => [plain(w.title), plain(nameOf(w.path))];
	return wikis.filter(w => words.every(word => names(w).join(" ").includes(word))).sort((a, b) => names(b).some(n => n.startsWith(whole)) - names(a).some(n => n.startsWith(whole)));
}

// The tiddlers of all these wikis that have the words in them, those of one wiki together. No wiki takes the place of all others.
async function everywhere(query, wikis, search) {
	const {hits} = await search(query, wikis), words = query.toLowerCase().split(/\s+/).filter(Boolean), groups = new Map();
	for(const hit of hits) { groups.set(hit.url, (groups.get(hit.url) || []).concat(hit)); }
	const most = groups.size > 1 ? Math.max(3, Math.floor(40 / groups.size)) : 40;
	return [...groups].flatMap(([url, list]) => list.slice(0, most).map(({title, before, match, after}) => {
		const wiki = wikis.find(w => w.url === url);
		// What the title shows need not be shown again
		return Object.assign({wiki, title}, words.every(w => title.toLowerCase().includes(w)) ? {} : {before, match, after});
	}));
}

/*
at: what page-tasks.js says about the place, `wikis`: [{path, kind, url, title}] in the order of the list, `from`: the path of the wiki somebody
is writing in, titles(query, wiki) and search(query, wikis) as in search.js. Resolves with {hits: [{title, wiki, file, link, whole, before, match, after}],
encrypted, more}. `link` is what to write: the name of a wiki in the place of the address, or the `whole` link, or what was missing in one.

Without a #, what is written is looked for everywhere, in the names of the wikis and in their tiddlers. That can take a moment when they have
to be read first. So there are only the wikis at once, and `more` if it is worth to ask again for `all`.
*/
module.exports = async({address, how, kind, label, closing}, wikis, from, {titles, search}, all) => {
	const {name, title} = split(address), others = wikis.filter(w => w.path !== from), there = find(address, from, wikis), isFile = /^file:/i.test(address), query = (address.includes("#") ? title : name).trim();
	const row = (wiki, t, more) => {
		const to = addressOf(wiki, t, from, wikis), file = nameOf(wiki.path);
		return Object.assign({title: t, wiki: wiki.title, file, link: kind === "link" ? compose(to, label.trim() || t || bare(file), how) : to + closing, whole: true}, more);
	};
	const found = async() => all ? (await everywhere(query, others, search)).map(({wiki, title: t, ...text}) => row(wiki, t, text)) : [];
	if(!address.includes("#")) {
		const hits = isFile ? [] : matching(name, others), twice = w => hits.some(other => other !== w && plain(nameOf(other.path)) === plain(nameOf(w.path)));
		// It is written already, and can not be another one
		if(isFile || (there && hits.every(w => w === there.wiki))) { return {hits: [], encrypted: false, more: false}; }
		// Two of the same name are told apart by their folders
		const named = hits.map(w => ({title: "", wiki: w.title, file: twice(w) ? w.path.split(/[\\/]/).slice(-2).join("/") : nameOf(w.path), link: addressOf(w, "", from, wikis), whole: false}));
		return {hits: named.concat(query ? await found() : []), encrypted: false, more: !!query && !all};
	}
	if(!name.trim()) { return {hits: query ? await found() : [], encrypted: false, more: !!query && !all}; }
	const wiki = there ? there.wiki : isFile ? null : others.find(w => plain(bare(nameOf(w.path))) === plain(name)) || matching(name, others)[0];
	if(!wiki) { return {hits: [], encrypted: false, more: false}; }
	const {titles: list, encrypted} = await titles(title, wiki);
	return {hits: (query ? [] : [""]).concat(list).map(t => row(wiki, t)), encrypted, more: false};
};
