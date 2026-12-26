/*
What the backstage wiki can ask that has nothing to do with windows. The same on the desktop and on Android.
Wikis are named by their address in the wiki list.
*/
"use strict";
const fs = require("fs"), path = require("path"), {parse} = require("./address"), {ask, historyOf} = require("./helper"), {target} = require("./links"), {versionOf} = require("./files"), {written} = require("./address");
const isFolder = p => { try { return fs.statSync(p).isDirectory(); } catch(e) { return false; } };
const wikiAt = url => { const a = parse(url, isFolder); return a && a.pathname ? {path: path.resolve(a.pathname), kind: a.type, url} : null; };

module.exports = data => {
	const folder = url => { const w = wikiAt(url); if(!w) { throw new Error("There is no wiki at " + url); } return historyOf(data, w.path); };
	return {
		search: (query, urls) => ask("search", {query, wikis: urls.map(wikiAt).filter(Boolean)}),
		// Which TiddlyWiki is in each of these: [{kind, version, old} | null], where old means before that of the app
		versions: (urls, app) => ask("versions", {app, files: urls.map(url => (wikiAt(url) || {path: ""}).path)}),
		// The links between these wikis, and where a link in one of them leads to
		links: urls => ask("links", {wikis: urls.map(wikiAt).filter(Boolean)}),
		"link-target": (link, from, urls) => target(link, from, urls),
		"link-text": (url, title) => { const {path} = wikiAt(url); return written(path, title, (versionOf(path) || {}).kind === "classic"); },
		"history-list": url => ask("list", {folder: folder(url)}),
		"history-tiddler": (url, n, title) => ask("tiddler", {folder: folder(url), n, title}),
		"history-text": (url, n) => ask("text", {folder: folder(url), n}),
		"history-of": (url, title) => ask("of", {folder: folder(url), title}),
		"history-forget": url => ask("forget", {folder: folder(url)})
	};
};
module.exports.wikiAt = wikiAt;
