/*
What the TiddlyDesktop plugin and the main process find in the backstage window: the $tw.desktop interface of
every TiddlyDesktop, the messages from outside, and the windows. Shared by the desktop and Android.
*/
/* global window */
"use strict";
const {ipcRenderer} = require("electron"), {parse} = require("../brain/address"), {BackstageWindow, dress, LIST, setup} = require("./backstage-window"), {install, OURS} = require("../brain/speak");
const CONFIG = "$:/TiddlyDesktop/Config/";

// Call this between loading TiddlyWiki and booting it. data: the folder with the user's data. languages: see speak.js.
module.exports = function({$tw, data, isFolder, languages}) {
	const send = (action, ...args) => ipcRenderer.send("desktop", action, ...args);
	// The same, with an answer. A problem comes back as an error with a message for the user.
	const ask = async(name, ...args) => {
		const answer = await ipcRenderer.invoke("desktop-ask", name, ...args);
		if(answer.error) { throw new Error(answer.error); }
		return answer.result;
	};
	const speech = install($tw, Object.assign({}, languages, {changed: () => { for(const shown of windowList.windows.values()) { shown.speak(); } }}));
	setup({$tw, data, send, language: speech.current});

	// ---- The interface the TiddlyDesktop plugin talks to ----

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
		cloneToPath(source, dest) { send("clone", source, dest); },
		// kind: "file" or "folder"
		createAtPath(kind, dest) { send("create", kind, dest); }
	};
	$tw.desktop = {
		windowList, send, ask, platform: process.platform,
		// say("Row/Open"): a text of TiddlyDesktop in the language of this wiki, see speak.js
		say: speech.say,
		// What the main process tells the plugins: $tw.desktop.on(name, function)
		on(name, listener) { events[name] = listener; },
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
		// Without a text the wiki has none any more
		"wiki-favicon": ({url, type, text}) => { const title = CONFIG + "favicon/" + url; if(text) { put({title, type, text}); } else if($tw.wiki.tiddlerExists(title)) { $tw.wiki.deleteTiddler(title); } },
		"wiki-removed": url => {
			$tw.wiki.deleteTiddler(url);
			$tw.wiki.deleteTiddler(CONFIG + "open-at-start/" + url);
		},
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
	ipcRenderer.on("desktop", (event, name, value) => { if(events[name]) { events[name](value); } });

	// The main process saves wikis and starts folder servers, so it keeps a copy of the settings for that
	const SETTING = /^\$:\/(?:TiddlyDesktop\/(?:BackupPath$|Config\/(?:disable-backups|open-at-start|host|port|credentials|readers|writers)\/)|config\/Quicksilver\/)/;
	function sendSettings() {
		const settings = {backupPath: $tw.wiki.getTiddlerText("$:/TiddlyDesktop/BackupPath", ""), noBackups: [], atStart: [], network: {}, quicksilver: {}, library: {}};
		// Folders with more plugins and the like, one in each line
		for(const kind of ["plugins", "themes", "languages", "editions"]) { settings.library[kind] = $tw.wiki.getTiddlerText("$:/config/Quicksilver/Folders/" + kind, "").split("\n").filter(Boolean); }
		for(const name of ["Pictures", "Sleep", "Background", "Tray", "ListAtStart", "Spelling", "SpellingLanguages", "BackupsKept", "BackupsPause", "SearchKey", "NoteKey", "DeviceName", "SyncFolder", "Newer"]) { settings.quicksilver[name] = $tw.wiki.getTiddlerText("$:/config/Quicksilver/" + name, ""); }
		$tw.wiki.each((tiddler, title) => {
			if(title.startsWith(CONFIG + "disable-backups/") && tiddler.fields.text === "yes") { settings.noBackups.push(title.slice(CONFIG.length + 16)); }
			if(title.startsWith(CONFIG + "open-at-start/") && tiddler.fields.text === "yes") {
				const url = title.slice(CONFIG.length + 14), {pathname} = address(url);
				if(pathname && $tw.wiki.tiddlerExists(url)) { settings.atStart.push({path: pathname, url}); }
			}
			if(title.startsWith(CONFIG + "host/")) {
				const url = title.slice(CONFIG.length + 5), network = {host: tiddler.fields.text, port: configText("port", url), credentials: configText("credentials", url, "users.csv"),
					readers: configText("readers", url, "(anon)"), writers: configText("writers", url, "(authenticated)")};
				if(network.host && network.port) { settings.network[url] = network; }
			}
		});
		send("settings", settings);
	}

	// It has menus and messages of its own, in the language of this wiki
	function sendTexts() {
		const texts = {};
		$tw.wiki.eachTiddlerPlusShadows((tiddler, title) => { if(title.startsWith(OURS + "App/")) { texts[title.slice(OURS.length)] = tiddler.fields.text; } });
		send("language", Object.assign({texts}, speech.current()));
	}

	// ---- Windows ----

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
			sendTexts();
			$tw.wiki.addEventListener("change", changes => {
				const titles = Object.keys(changes);
				if(titles.some(title => SETTING.test(title))) { sendSettings(); }
				if(titles.some(title => title.startsWith(OURS + "App/"))) { sendTexts(); }
			});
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
};
