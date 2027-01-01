/*
What the backstage wiki can ask that has nothing to do with windows. The same on the desktop and on Android.
Wikis are named by their address in the wiki list. boot: where TiddlyWiki's boot.js is.
*/
"use strict";
const fs = require("fs"), path = require("path"), {parse, linkTo} = require("./address"), {ask, historyOf} = require("./helper"), {target, addressOf} = require("./links"), {versionOf} = require("./files"), library = require("./library"), suggest = require("./suggest"), {written, compose, nameOf} = require("./address"), {say} = require("./texts");
const isFolder = p => { try { return fs.statSync(p).isDirectory(); } catch(e) { return false; } };
const wikiAt = url => { const a = parse(url, isFolder); return a && a.pathname ? {path: path.resolve(a.pathname), kind: a.type, url} : null; };

module.exports = (data, boot) => {
	const folder = url => { const w = wikiAt(url); if(!w) { throw new Error(say("Copy/NoWikiAt", url)); } return historyOf(data, w.path); };
	return {
		search: (query, urls) => ask("search", {query, wikis: urls.map(wikiAt).filter(Boolean)}),
		// Which TiddlyWiki is in each of these: [{kind, version, old} | null], where old means before that of the app
		versions: (urls, app) => ask("versions", {app, files: urls.map(url => (wikiAt(url) || {path: ""}).path)}),
		// What can be put into this wiki, and what is in it, see library.js
		plugins: url => { const w = wikiAt(url); return ask("plugins", {path: w.path, folder: w.kind === "folder", boot}); },
		editions: () => library.folders().some(f => f.kind === "editions") ? ask("editions", {}) : [],
		// The folders for them, apart from TiddlyWiki's own: [{kind, path, variable, there, found}]
		folders: () => { const folders = library.folders(); return folders.length ? ask("look", {folders}) : []; },
		// The links between these wikis, and where a link in one of them leads to
		links: urls => ask("links", {wikis: urls.map(wikiAt).filter(Boolean)}),
		"link-target": (link, from, urls) => target(link, from, urls),
		// For other programs
		"address-text": (url, title) => linkTo(wikiAt(url).path, title),
		"link-text": (url, title) => { const {path} = wikiAt(url); return written(path, title, (versionOf(path) || {}).kind === "classic"); },
		/*
		Tiddlers in other wikis than the one at `from`, to link to from there. `whole` are the wikis that are meant themselves, `writing`
		is what page-tasks.js says about the place for the link. `link` is what to write there.
		*/
		"link-search": async(query, urls, whole, from, {how, selected}) => {
			const here = (wikiAt(from) || {path: ""}).path, all = urls.map(wikiAt).filter(Boolean), others = all.filter(w => w.path !== here), named = q => ({path: p}) => nameOf(p).toLowerCase() === q || nameOf(p).toLowerCase().replace(/\.[^.]*$/, "") === q;
			const {hits} = await ask("search", {query, wikis: others, limit: 20}), wikis = others.filter(w => whole.includes(w.url)), exact = wikis.filter(named(query.trim().toLowerCase()));
			const row = hit => { const {path} = all.find(w => w.url === hit.url); return Object.assign({file: nameOf(path), link: compose(addressOf({path}, hit.title, here, all), selected || hit.title || nameOf(path), how)}, hit); };
			// The wiki itself comes first only if that is what somebody has written
			return [...exact.map(w => ({url: w.url, title: ""})), ...hits, ...wikis.filter(w => !exact.includes(w)).map(w => ({url: w.url, title: ""}))].map(row);
		},
		// What an address that somebody is writing may become, see suggest.js. wikis: [{url, title}]
		"link-suggest": (at, wikis, from, all) => suggest(at, wikis.map(({url, title}) => { const w = wikiAt(url); return w && Object.assign(w, {title}); }).filter(Boolean), (wikiAt(from) || {path: ""}).path, {titles: (query, wiki) => ask("titles", {query, wiki}), search: (query, list) => ask("search", {query, wikis: list, limit: 300})}, all),
		"history-list": url => ask("list", {folder: folder(url)}),
		"history-tiddler": (url, n, title) => ask("tiddler", {folder: folder(url), n, title}),
		"history-text": (url, n) => ask("text", {folder: folder(url), n}),
		"history-of": (url, title) => ask("of", {folder: folder(url), title}),
		"history-forget": url => ask("forget", {folder: folder(url)})
	};
};
module.exports.wikiAt = wikiAt;
