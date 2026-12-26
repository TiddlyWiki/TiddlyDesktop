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

module.exports = {parse, format};
