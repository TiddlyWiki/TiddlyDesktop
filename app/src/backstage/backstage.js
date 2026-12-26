/*
The backstage window. Hidden, it boots the backstage wiki once, on Node and the DOM together, with the
TiddlyDesktop plugin, and renders the wiki list, the settings and the help into windows of their own.
Shown, it is that wiki's full TiddlyWiki interface.
*/
/* global window, document */
"use strict";
(function() {
const {ipcRenderer} = require("electron"), fs = require("fs"), path = require("path"),
	{parse} = require("../brain/address"), {writeWiki} = require("../brain/save"), {BackstageWindow, dress, LIST, setup} = require("./backstage-window");
const data = process.argv.find(a => a.startsWith("--td-data=")).slice(10), send = (action, ...args) => ipcRenderer.send("desktop", action, ...args);
const CONFIG = "$:/TiddlyDesktop/Config/", $tw = {};
window.$tw = global.$tw = $tw;
setup({$tw, data, send});

// ---- The interface the TiddlyDesktop plugin talks to ----

const isFolder = p => { try { return fs.statSync(p).isDirectory(); } catch(e) { return false; } };
const address = url => parse(url, isFolder) || {};
const windowList = {
	windows: new Map(), // tiddler title -> BackstageWindow
	openByUrl(url) {
		const a = address(url);
		if(a.type === "backstage") { return this.openTiddler(a.tiddler); }
		if(a.type === "web") { return send("external", url); }
		if(a.pathname) { send("open", a.pathname, url.startsWith("file:") ? null : url); }
	},
	openByPathname(pathname) { send("open", pathname, null); },
	openTiddler(title) {
		if(!this.windows.has(title)) {
			const win = window.open("", "backstage://" + title);
			win.document.body.className = "tc-body td-backstage-tiddler-window";
			this.windows.set(title, new BackstageWindow(title, win));
		}
		send("show", "backstage://" + title);
	},
	removeByUrl(url) { send("remove", url); },
	revealByUrl(url) { send("reveal", address(url).pathname); },
	revealBackupsByUrl(url) { if(address(url).type === "file") { send("backups", address(url).pathname); } },
	cloneToPath(source, dest) { send("clone", source, dest); }
};
$tw.desktop = {
	windowList,
	backstageWindow: {show: () => send("show", "backstage")},
	gui: {
		App: {dataPath: data},
		Shell: {openItem: item => send("open-item", item), openExternal: url => send("external", url), showItemInFolder: item => send("reveal", item)},
		Window: {open: url => send("internal-page", url)}
	}
};

// ---- What the main process tells us ----

const configText = (type, url, fallback = "") => $tw.wiki.getTiddlerText(CONFIG + type + "/" + url, fallback);
function put(fields) {
	const old = $tw.wiki.getTiddler(fields.title);
	if(old && Object.keys(fields).every(k => old.fields[k] === fields[k])) { return; }
	$tw.wiki.addTiddler(new $tw.Tiddler($tw.wiki.getCreationFields(), old, fields, $tw.wiki.getModificationFields()));
}
const events = {
	open: url => windowList.openByUrl(url),
	"wiki-opened": ({url, kind}) => {
		const old = $tw.wiki.getTiddler(url);
		if(!old || !old.hasTag("wikilist")) { put({title: url, tags: ["wikilist", kind === "folder" ? "wikifolder" : "wikifile"], text: ""}); }
	},
	// A folder wiki's title can be typed into the list, so only fill it in where there is none
	"wiki-title": ({url, kind, title}) => { if(kind !== "folder" || !configText("title", url)) { put({title: CONFIG + "title/" + url, text: title}); } },
	"wiki-favicon": ({url, type, text}) => put({title: CONFIG + "favicon/" + url, type, text}),
	"wiki-removed": url => $tw.wiki.deleteTiddler(url),
	// Everything on disk? TiddlyWiki writes tiddlers a moment after they change.
	drain: () => {
		const syncer = $tw.syncer;
		if(!syncer) { return send("drained"); }
		syncer.throttleInterval = 0;
		syncer.processTaskQueue();
		(function check() {
			if(syncer.numTasksInProgress > 0 || syncer.isDirty()) { return setTimeout(check, 20); }
			send("drained");
		})();
	}
};
ipcRenderer.on("desktop", (event, name, value) => events[name](value));

// The main process saves wikis and starts folder servers, so it keeps a copy of the settings for that
const SETTING = /^\$:\/TiddlyDesktop\/(?:BackupPath$|Config\/(?:disable-backups|host|port|credentials|readers|writers)\/)/;
function sendSettings() {
	const settings = {backupPath: $tw.wiki.getTiddlerText("$:/TiddlyDesktop/BackupPath", ""), noBackups: [], network: {}};
	$tw.wiki.each((tiddler, title) => {
		if(title.startsWith(CONFIG + "disable-backups/") && tiddler.fields.text === "yes") { settings.noBackups.push(title.slice(CONFIG.length + 16)); }
		if(title.startsWith(CONFIG + "host/")) {
			const url = title.slice(CONFIG.length + 5), network = {host: tiddler.fields.text, port: configText("port", url), credentials: configText("credentials", url, "users.csv"),
				readers: configText("readers", url, "(anon)"), writers: configText("writers", url, "(authenticated)")};
			if(network.host && network.port) { settings.network[url] = network; }
		}
	});
	send("settings", settings);
}

// ---- Boot ----

// The same folder, in the same format, as every TiddlyDesktop before
function backstageWikiFolder() {
	const folder = path.join(data, "user-config-tiddlywiki"), file = path.join(folder, "tiddlywiki.info");
	let text = "", info = null;
	try { info = JSON.parse(text = fs.readFileSync(file, "utf8")); } catch(e) { /* first start, or damaged */ }
	info = info || {description: "TiddlyDesktop backstage user configuration wiki", plugins: ["tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]};
	info.plugins = info.plugins || [];
	if(!info.plugins.includes("tiddlywiki/tiddlydesktop")) { info.plugins.push("tiddlywiki/tiddlydesktop"); }
	info.includeWikis = [];
	const wanted = JSON.stringify(info, null, 4);
	if(wanted !== text) { writeWiki(file, wanted); }
	return folder;
}

const bootFile = require.resolve("tiddlywiki/boot/boot.js"), sjcl = require(path.join(path.dirname(bootFile), "sjcl.js"));
window.sjcl = global.sjcl = sjcl;
require(path.join(path.dirname(bootFile), "bootprefix.js")).bootprefix($tw);
// Our plugin comes with the app, found the way TiddlyWiki finds any extra plugin library
process.env.TIDDLYWIKI_PLUGIN_PATH = [path.join(__dirname, "..", "..", "resources", "plugins"), process.env.TIDDLYWIKI_PLUGIN_PATH].filter(Boolean).join(path.delimiter);
$tw.boot.argv = [backstageWikiFolder()];
$tw.boot.suppressBoot = true;
require(bootFile).TiddlyWiki($tw);

/*
TiddlyWiki would now draw its whole page into this hidden window. The user is waiting for the wiki list, so
that comes first, and the page follows when the list is on the screen and idle.
*/
$tw.modules.define("$:/TiddlyDesktop/windows.js", "startup", {
	name: "tiddlydesktop-windows", platforms: ["browser"], after: ["startup", "rootwidget", "story", "tiddlydesktop-handlers"], before: ["render"], synchronous: false,
	startup(done) {
		const list = window.opener;
		dress(window);
		sendSettings();
		$tw.wiki.addEventListener("change", changes => { if(Object.keys(changes).some(title => SETTING.test(title))) { sendSettings(); } });
		if(list && list.tdHandOver) {
			const shown = new BackstageWindow(LIST, list);
			windowList.windows.set(LIST, shown);
			list.tdHandOver(shown.container);
			list.requestAnimationFrame(() => list.setTimeout(() => ipcRenderer.send("trace", "TiddlyWiki live", Date.now()), 0));
		}
		send("ready");
		(list || window).requestIdleCallback(() => setTimeout(done, 0), {timeout: 1000});
	}
});
// A reload would leave the other windows orphaned. Start afresh instead, once everything is written.
window.addEventListener("beforeunload", event => { event.preventDefault(); send("restart"); });
$tw.boot.boot();
})();
