/*
The addresses TiddlyDesktop has always used in its wiki list: wikifile://<path>, wikifolder://<path>,
backstage://<tiddler>, and web addresses. Plain string work, shared by the main process and the backstage.
*/
"use strict";

// {type, pathname} | {type: "backstage", tiddler} | {type: "web", url} | null. `isFolder` tells the two kinds of file:// apart.
function parse(url, isFolder = () => false, windows = process.platform === "win32") {
	const match = /^(wikifile|wikifolder|backstage|file|https?):\/\//.exec(url);
	if(!match) { return null; }
	const rest = url.slice(match[0].length);
	switch(match[1]) {
		case "wikifile": return {type: "file", pathname: rest};
		case "wikifolder": return {type: "folder", pathname: rest};
		case "backstage": return {type: "backstage", tiddler: rest};
		case "file": {
			const pathname = windows && rest.startsWith("/") ? rest.slice(1) : rest;
			return {type: isFolder(pathname) ? "folder" : "file", pathname};
		}
		default: return {type: "web", url};
	}
}

const format = (kind, pathname) => (kind === "folder" ? "wikifolder://" : "wikifile://") + pathname;

/*
A link to a tiddler in another wiki, see links.js. Encoded is only what would end it in the text of a tiddler, or mean something else in
an address: it should stay readable.
*/
const code = c => "%" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"), encode = s => s.replace(/[%\s#?|[\]<>"'`{}\\^()]/g, code);
const nameOf = target => target.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const linkTo = (target, title) => "tiddlydesktop:" + encode(nameOf(target)) + (title ? "#" + encode(title) : "");
// How TiddlyWiki 5, Classic and Markdown write a link. how: "tw5", "classic" or "markdown"
const compose = (address, text, how) => how === "markdown" ? "[" + text.replace(/[[\]\\]/g, "\\$&") + "](" + address + ")" : (how === "classic" ? "[[" : "[ext[") + text.replace(/[|\]]/g, " ") + "|" + address + "]]";
const written = (target, title, classic) => compose(linkTo(target, title), title || nameOf(target), classic ? "classic" : "tw5");

module.exports = {parse, format, nameOf, code, encode, linkTo, compose, written};
