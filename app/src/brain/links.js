/*
Links from one wiki to a tiddler in another: tiddlydesktop:Cookbook.html#Pancakes

The wiki is named by its file or folder, not by where that is. So a link still works when both wikis have been moved, or are on another
computer or a phone. A plain link to the file, Cookbook.html#Pancakes, is understood as well.
*/
"use strict";
const fs = require("fs"), path = require("path"), {parse, nameOf, code, encode, linkTo} = require("./address"), {inspect} = require("./files"), {fileURLToPath, pathToFileURL} = require("url");
const SCHEME = /^tiddlydesktop:(?:\/\/)?/i, isFolder = p => { try { return fs.statSync(p).isDirectory(); } catch(e) { return false; } };
const decode = s => { try { return decodeURIComponent(s); } catch(e) { return s; } };

function split(url) {
	const at = url.indexOf("#");
	// In the address of a file, what follows a colon is a filter for TiddlyWiki. Only the names of system tiddlers have one themselves.
	if(at >= 0 && !SCHEME.test(url) && !/^(?:\$|%24)(?::|%3A)/i.test(url.slice(at + 1))) { url = url.slice(0, at) + url.slice(at).replace(/:.*$/, ""); }
	return {name: decode((at < 0 ? url : url.slice(0, at)).replace(SCHEME, "").replace(/\?.*$/, "")), title: at < 0 ? "" : decode(url.slice(at + 1))};
}

// How many folders two paths have in common
const near = (a, b) => { const x = a.split(/[\\/]/), y = b.split(/[\\/]/); let n = 0; while(n < x.length && x[n] === y[n]) { n++; } return n; };

/*
Which wiki of the list does this link lead to? `from` is the path of the wiki the link is in, `wikis` is [{path, url}].
If several have the same name, the one closest to the wiki with the link.
*/
function find(url, from, wikis) {
	const {name, title} = split(url), same = (a, b) => a.normalize("NFC").toLowerCase() === b.normalize("NFC").toLowerCase();
	let found = null;
	if(SCHEME.test(url)) {
		const list = wikis.filter(w => same(nameOf(w.path), nameOf(name)));
		found = list.sort((a, b) => near(b.path, from) - near(a.path, from))[0] || null;
	} else {
		let target = null;
		try { target = /^file:/i.test(url) ? fileURLToPath(url.replace(/[?#].*$/, "")) : /^[a-z][\w+.-]+:/i.test(url) ? null : path.resolve(path.dirname(from), name); } catch(e) { /* no address of a file */ }
		found = target && wikis.find(w => same(w.path, target)) || null;
	}
	return found && {wiki: found, title};
}

/*
The address of a tiddler for a link in the wiki at the path `from`: with the name of its wiki, or with the whole path if that name would
lead to another wiki, one that is closer.
*/
function addressOf(wiki, title, from, wikis) {
	const address = linkTo(wiki.path, title), found = find(address, from, wikis);
	return found && found.wiki.path === wiki.path ? address : pathToFileURL(wiki.path).href.replace(/[\s|[\]()'^]/g, code) + (title ? "#" + encode(title).replace(/:/g, code) : "");
}

/*
For the wiki list: {url, title}, or {url: null, name, title}. A wiki that lies beside the one with the link need not be in the list.
Without `from`, the link comes from another program. Then only the wikis in the list count, and only by their names.
*/
function target(link, from, urls) {
	const at = url => { const a = parse(url, isFolder); return a && a.pathname ? {path: path.resolve(a.pathname), url} : null; }, source = from ? at(from) : null,
		found = (source || SCHEME.test(link)) && find(link, source ? source.path : "", urls.map(at).filter(Boolean));
	if(found) { return {url: found.wiki.url, title: found.title}; }
	const {name, title} = split(link);
	let file = null;
	if(source && name) { try { file = /^file:/i.test(link) ? fileURLToPath(link.replace(/[?#].*$/, "")) : path.join(path.dirname(source.path), nameOf(name)); } catch(e) { /* no address of a file */ } }
	const what = file && inspect(file);
	return what ? {url: (what.kind === "folder" ? "wikifolder://" : "wikifile://") + file, title} : {url: null, name: nameOf(name), title};
}

// The addresses in a text that may lead to another wiki
const ANY = /tiddlydesktop:[^\s|\]<>"'`)]+|(?:file:\/\/)?[^\s|[\]<>"'`(){}=]+\.(?:html?|hta|twd?)#[^\s|\]<>"'`)]+/gi;
const inText = text => /tiddlydesktop:|\.(?:html?|hta|twd?)#/i.test(text) ? [...new Set(text.match(ANY) || [])] : [];

module.exports = {split, find, addressOf, target, inText};
