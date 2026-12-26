/*\
title: $:/plugins/tiddlydesktop/landing/startup.js
type: application/javascript
module-type: startup

Connects the landing page to TiddlyDesktop: mirrors the list of wikis into tiddlers, passes the
buttons' messages on, and keeps the ghost for the next start up to date.

\*/
"use strict";

exports.name = "tiddlydesktop-landing";
exports.platforms = ["browser"];
exports.after = ["story"];
exports.before = ["render"];
exports.synchronous = true;

const PREFIX = "$:/temp/td/wiki/", SEARCH = "$:/temp/td/search", LAYOUT = "$:/plugins/tiddlydesktop/landing/layout";

exports.startup = function() {
	const desktop = $tw.desktop;
	if(!desktop) { return; }
	const fs = require("fs"), path = require("path");

	// $:/temp/ tiddlers are never written to disk: the list belongs to the main process
	function mirror(wikis, open) {
		const seen = Object.create(null);
		for(const w of wikis) {
			const title = PREFIX + w.id, fields = {title, "wiki-id": w.id, caption: w.title || path.basename(w.path), path: w.path, folder: path.dirname(w.path), kind: w.kind,
				icon: w.icon || "", missing: w.missing ? "yes" : "no", backups: w.backups === false ? "no" : "yes", open: open.includes(w.id) ? "yes" : "no",
				opened: w.opened ? $tw.utils.stringifyDate(new Date(w.opened)) : ""};
			seen[title] = true;
			const old = $tw.wiki.getTiddler(title);
			if(!old || Object.keys(fields).some(k => old.getFieldString(k) !== fields[k])) { $tw.wiki.addTiddler(new $tw.Tiddler(fields)); }
		}
		$tw.wiki.each((tiddler, title) => { if(title.startsWith(PREFIX) && !seen[title]) { $tw.wiki.deleteTiddler(title); } });
	}
	try { mirror(JSON.parse(fs.readFileSync(path.join(desktop.data, "wikis.json"), "utf8")).wikis, []); } catch(e) { /* no wikis yet */ }
	desktop.ipcRenderer.on("wikis", (event, wikis, open) => mirror(wikis, open));

	$tw.rootWidget.addEventListener("td-action", event => desktop.send(event.param, event.paramObject && event.paramObject.id));

	// The ghost: this page as HTML, saved whenever it has settled, unless it is showing something temporary
	let timer = null, last = "";
	function saveGhost() {
		if(!$tw.pageContainer || !$tw.pageContainer.querySelector(".td-landing") || $tw.wiki.getTiddlerText(SEARCH, "") || $tw.wiki.getTiddlerText("$:/state/popup/td-more", "") ||
			$tw.wiki.getTiddlerText("$:/layout", "") !== LAYOUT) { return; }
		const html = "<style>" + $tw.styleElement.textContent.replace(/<\/style/gi, "<\\/style") + "</style>" + $tw.pageContainer.innerHTML;
		if(html === last || /<script/i.test($tw.pageContainer.innerHTML)) { return; }
		last = html;
		fs.writeFile(desktop.ghostFile + ".new", html, error => { if(!error) { fs.rename(desktop.ghostFile + ".new", desktop.ghostFile, () => {}); } });
	}
	let live = false;
	$tw.hooks.addHook("th-page-refreshed", () => {
		if(!live) {
			live = true;
			requestAnimationFrame(() => setTimeout(() => { desktop.mark("TiddlyWiki live"); desktop.ipcRenderer.send("landing-live"); }, 0));
		}
		clearTimeout(timer);
		timer = setTimeout(saveGhost, 400);
	});
};
