/*\
title: $:/plugins/tiddlywiki/tiddlydesktop-x/startup.js
type: application/javascript
module-type: startup

Search in all wikis, their earlier versions, the list of an earlier TiddlyDesktop, bringing two versions together, sync with other devices, new versions of TiddlyWiki, plugins, links between
wikis, and the inbox. The work is done outside
the backstage wiki, see $tw.desktop.ask; here it becomes tiddlers that the windows show.

\*/
"use strict";

exports.name = "tiddlydesktop-x";
exports.platforms = ["browser"];
exports.after = ["rootwidget"];
exports.before = ["tiddlydesktop-windows"];
exports.synchronous = true;

const TEMP = "$:/temp/TiddlyDesktop-X/", SEARCH = "$:/temp/WikiList/search", CONFIG = "$:/TiddlyDesktop/Config/";

exports.startup = function() {
	const {wiki} = $tw, desktop = $tw.desktop;
	if(!desktop || !desktop.ask) { return; }
	const {say} = desktop;
	const put = fields => wiki.addTiddler(new $tw.Tiddler(fields)), titleOf = url => wiki.getTiddlerText(CONFIG + "title/" + url) || url.replace(/^.*[\\/]/, "");
	const clear = prefix => { for(const title of wiki.allTitles().filter(t => t.startsWith(TEMP + prefix))) { wiki.deleteTiddler(title); } };
	const logger = new $tw.utils.Logger("TiddlyDesktop X");
	// What went wrong, for the user. TiddlyWiki's own alerts show wikitext, and this wiki may do everything a program may, while some of these messages have
	// names and words in them that come from a wiki or from another device. So these are nothing but text.
	const alarm = text => {
		const same = wiki.getTiddlersWithTag("$:/tags/Alert").map(t => wiki.getTiddler(t).fields).find(f => f.text === text && f.type === "text/plain");
		put(Object.assign({}, same || {title: wiki.generateNewTitle("$:/temp/alerts/alert", {prefix: ""}), text, type: "text/plain", tags: ["$:/tags/Alert"], component: "TiddlyDesktop X"}, {modified: new Date()}, same ? {count: (+same.count || 1) + 1} : {}));
		logger.log(text);
	};
	const on = (message, action) => $tw.rootWidget.addEventListener("tiddlydesktop-x-" + message, event => {
		Promise.resolve(action(event.param, event.paramObject || {})).catch(e => alarm(e.message));
		return false;
	});
	const when = time => {
		const date = new Date(time), day = d => new Date(d).setHours(0, 0, 0, 0), days = Math.round((day(Date.now()) - day(time)) / 86400000), format = key => $tw.utils.formatDateString(date, say("History/" + key));
		return days === 0 || days === 1 ? say(days ? "History/Yesterday" : "History/Today", format("Time")) : format(days < 300 ? "Date" : "DateAndYear");
	};

	// Some settings make no sense on a phone
	put({title: TEMP + "platform", text: desktop.platform === "android" ? "phone" : "computer"});

	// The look needs what browsers have learned by 2023. On a phone, the browser may be older.
	if($tw.browser && !(window.CSS && window.CSS.supports("color", "color-mix(in srgb, red, blue)") && window.CSS.supports("selector(:has(a))"))) { put({title: TEMP + "browser", text: "old"}); }

	// ---- New wikis ----

	$tw.rootWidget.addEventListener("tiddlydesktop-x-create", ({param, files}) => {
		if(files && files[0]) { desktop.windowList.createAtPath(param, files[0].path); }
		return false;
	});
	// Once the place for a new wiki has been chosen, the menu has done its work
	for(const kind of ["file", "folder"]) {
		$tw.rootWidget.addEventListener("tiddlydesktop-x-edition-" + kind, ({param, files}) => {
			if(files && files[0]) { desktop.ask("edition", param, kind, files[0].path).catch(e => alarm(e.message)); }
			return false;
		});
	}
	for(const message of ["tiddlydesktop-x-create", "tiddlydesktop-x-edition-file", "tiddlydesktop-x-edition-folder", "tiddlydesktop-clone-wiki"]) { $tw.rootWidget.addEventListener(message, () => { $tw.popup.cancel(0); }); }

	// ---- Groups in the wiki list ----

	/*
	A group is a tiddler with the tag GROUPS. Its caption is its name, and `folded` is "yes" while its wikis are not shown. Each wiki says itself which group it is in, beside its other settings, so it
	can not be in two. The order of all wikis is still the one of the list.
	*/
	const GROUPS = "$:/tags/TiddlyDesktop-X/Group", IN_GROUP = CONFIG + "group/", NAMING = TEMP + "group-name/", REMOVING = TEMP + "group-remove/", tagged = (title, tag) => wiki.getTiddlersWithTag(tag).includes(title);
	const putInto = (url, group) => { if(tagged(group, GROUPS)) { put({title: IN_GROUP + url, text: group}); } else { wiki.deleteTiddler(IN_GROUP + url); } };
	// Before the other one, or to the end
	const move = (tag, title, other) => {
		const list = wiki.getTiddlersWithTag(tag).filter(t => t !== title), at = list.indexOf(other), {fields} = wiki.getTiddler(tag) || {};
		list.splice(at < 0 ? list.length : at, 0, title);
		put(Object.assign({}, fields, {title: tag, list}));
	};
	on("group-drop", (title, {into = "", before = "", place = ""}) => {
		if(title === before || title === place) { return; }
		if(tagged(title, "wikilist")) { putInto(title, into); move("wikilist", title, before); } else if(place && tagged(title, GROUPS)) { move(GROUPS, title, place); }
	});
	on("group-put", (url, {into = ""}) => putInto(url, into));
	on("group-menu", (url, {into = ""}) => { $tw.popup.cancel(0); putInto(url, into); });
	on("group-new", url => {
		const title = "$:/TiddlyDesktop-X/Group/" + Date.now().toString(36);
		$tw.popup.cancel(0);
		put({title, tags: [GROUPS], caption: ""});
		move(GROUPS, title, "");
		if(url) { putInto(url, title); }
		// A search shows no groups
		for(const search of wiki.allTitles().filter(t => t.startsWith(SEARCH))) { wiki.deleteTiddler(search); }
		put({title: NAMING + title, text: ""});
		setTimeout(() => listed(".td-group-naming"), 100);
	});
	on("group-named", group => {
		put(Object.assign({}, wiki.getTiddler(group).fields, {caption: wiki.getTiddlerText(NAMING + group, "").trim()}));
		wiki.deleteTiddler(NAMING + group);
	});
	// Only one without wikis is gone at once
	on("group-remove", group => {
		const inside = wiki.allTitles().filter(t => t.startsWith(IN_GROUP) && wiki.getTiddlerText(t) === group);
		if(!wiki.tiddlerExists(REMOVING + group) && inside.some(t => tagged(t.slice(IN_GROUP.length), "wikilist"))) { return put({title: REMOVING + group, text: "ask"}); }
		for(const title of [...inside, group, NAMING + group, REMOVING + group]) { wiki.deleteTiddler(title); }
		const {fields} = wiki.getTiddler(GROUPS) || {fields: {}};
		if(fields.list) { put(Object.assign({}, fields, {list: fields.list.filter(t => t !== group)})); }
	});

	// ---- Which TiddlyWiki a wiki has, and giving it the one of the app ----

	const VERSION = TEMP + "version/", UPDATE = TEMP + "update/", isFile = url => url.startsWith("wikifile://");
	async function readVersions(urls) {
		const found = await desktop.ask("versions", urls.filter(isFile), $tw.version);
		urls.filter(isFile).forEach((url, i) => {
			const was = wiki.getTiddler(VERSION + url), {kind, version, old, encrypted} = found[i] || {};
			if(!version) { return wiki.deleteTiddler(VERSION + url); }
			if(was && was.fields.text === version && was.fields.kind === kind && was.fields.encrypted === (encrypted ? "yes" : "no")) { return; }
			put({title: VERSION + url, text: version, kind, old: old ? "yes" : "no", encrypted: encrypted ? "yes" : "no"});
		});
	}
	let known = "", reading = null;
	const versions = () => {
		clearTimeout(reading);
		reading = setTimeout(() => {
			const urls = wiki.getTiddlersWithTag("wikilist"), all = urls.slice().sort().join("\n");
			if(all === known) { return; }
			known = all;
			for(const title of wiki.allTitles().filter(t => t.startsWith(VERSION) && !urls.includes(t.slice(VERSION.length)))) { wiki.deleteTiddler(title); }
			readVersions(urls).catch(e => logger.log(e.message));
			readSites(urls).catch(e => logger.log(e.message));
		}, 300);
	};
	wiki.addEventListener("change", versions);
	versions();
	on("update", async url => {
		put({title: UPDATE + url, text: "working"});
		try {
			const {from, to, plugins, own} = await desktop.ask("update", url);
			put({title: UPDATE + url, text: "done", from, to, plugins: plugins.join(", "), own: own.join(", ")});
			await readVersions([url]);
		} catch(e) { put({title: UPDATE + url, text: "failed", why: e.message}); }
	});
	$tw.rootWidget.addEventListener("tiddlydesktop-x-convert", ({param, files}) => {
		if(!files || !files[0]) { return false; }
		const alerts = e => alarm(e.message);
		put({title: TEMP + "convert/" + param, text: "working"});
		desktop.ask("convert", param, files[0].path).catch(alerts).then(() => wiki.deleteTiddler(TEMP + "convert/" + param));
		return false;
	});

	// ---- A website from a wiki, see brain/website.js ----

	const SITE = TEMP + "website/", siteOf = url => (wiki.getTiddler(SITE + url) || {fields: {}}).fields;
	// Everything but the tag, which the user may be writing
	const showSite = (url, fields) => put(Object.assign({title: SITE + url, tag: siteOf(url).tag || "", folder: siteOf(url).folder || ""}, fields));
	async function readSites(urls) {
		const found = await desktop.ask("websites", urls);
		urls.forEach((url, i) => { if(found[i] && !siteOf(url).title) { showSite(url, found[i]); } });
	}
	async function publish(url, chosen) {
		if(siteOf(url).text === "working") { return; }
		const {tag = ""} = siteOf(url);
		showSite(url, {text: "working", said: say("Website/Begins")});
		try {
			const {folder, pages, changed, left} = await desktop.ask("website", url, chosen, tag.trim()), some = left.slice(0, 5).join(", ") + (left.length > 5 ? " …" : "");
			showSite(url, {text: "", folder, said: say("Website/Ready", pages, changed), left: some});
		} catch(e) { showSite(url, {text: "", why: e.message}); }
	}
	desktop.on("website", ({url, n, all}) => { if(siteOf(url).text === "working") { showSite(url, {text: "working", said: say("Website/Working", n, all)}); } });
	on("website", url => publish(url, ""));
	$tw.rootWidget.addEventListener("tiddlydesktop-x-website-in", ({param, files}) => {
		if(files && files[0]) { publish(param, files[0].path); }
		return false;
	});
	on("website-look", folder => desktop.ask("website-look", folder));

	// ---- Plugins, themes and languages in a wiki ----

	/*
	PLUGINS says which wiki they are shown for, and what is happening. Below it is a tiddler for each of them: `installed` is what the
	wiki has, and `chosen` is what it is to have once the user says so.
	*/
	const PLUGINS = TEMP + "plugins", ITEM = PLUGINS + "/", UPDATES = TEMP + "updates/", OPEN = "$:/state/popup/plugins/", ADVANCED = CONFIG + "advanced/";
	const fieldsOf = title => (wiki.getTiddler(title) || {fields: {}}).fields, items = () => wiki.allTitles().filter(t => t.startsWith(ITEM)).map(fieldsOf);
	const isOpen = (prefix, url) => !!wiki.getTiddlerText(prefix + url), openIn = prefix => wiki.allTitles().filter(t => t.startsWith(prefix) && wiki.getTiddlerText(t)).map(t => t.slice(prefix.length));
	const listed = selector => { const list = desktop.windowList.windows.get("WikiListWindow"), found = list && list.doc.querySelector(selector); if(found) { found.scrollIntoView({block: "nearest"}); } };
	const badge = (url, {updates}) => updates ? put({title: UPDATES + url, text: String(updates)}) : wiki.deleteTiddler(UPDATES + url);
	let listing = 0;
	async function listPlugins(url, why = "") {
		const id = ++listing, same = fieldsOf(PLUGINS).wiki === url, waiting = new Map(same && isOpen(OPEN, url) ? items().filter(f => f.chosen !== f.installed).map(f => [f.plugin, f.chosen]) : []);
		if(!same) {
			clear("plugins");
			put({title: PLUGINS, wiki: url, text: "looking"});
		}
		let found;
		try { found = await desktop.ask("plugins", url); } catch(e) {
			if(id === listing) { clear("plugins/"); put({title: PLUGINS, wiki: url, text: "failed", why: e.message}); }
			return;
		}
		badge(url, found);
		if(id !== listing) { return; }
		const wanted = new Set(found.items.map(item => ITEM + item.title));
		for(const title of wiki.allTitles().filter(t => t.startsWith(ITEM) && !wanted.has(t))) { wiki.deleteTiddler(title); }
		// What there is something to do with comes first, and then what the wiki has
		const rank = item => item.newer ? 0 : item.there ? 1 : 2;
		found.items.sort((a, b) => rank(a) - rank(b)).forEach(({title, section, label, text, version, there, newer, needs, fixed, core}, i) => {
			const installed = there ? "yes" : "no";
			put({title: ITEM + title, plugin: title, section, label, text, version, there, newer: newer ? "yes" : "no", installed, chosen: waiting.get(title) || installed, fixed: fixed ? "yes" : "no",
				// With an older TiddlyWiki, those that belong to it are brought up to date together with it
				later: newer && core && found.older ? "yes" : "no", needs: needs.join("\n"), order: String(i).padStart(5, "0"), search: [label, text, title].join(" ").toLowerCase()});
		});
		put({title: PLUGINS, wiki: url, text: why ? "failed" : "", why, version: found.version, app: found.app, older: found.older ? "yes" : "no"});
		needed();
	}
	// What has been chosen brings along what it needs, and what is not chosen says who needs it
	function needed(changed = []) {
		const all = new Map(items().map(f => [f.plugin, f]));
		for(const f of changed.map(title => all.get(title.slice(ITEM.length))).filter(f => f && f.chosen === "yes" && f.installed === "no")) {
			for(const other of f.needs.split("\n").map(title => all.get(title)).filter(o => o && o.chosen === "no")) { put(Object.assign({}, other, {chosen: "yes"})); }
		}
		for(const f of items()) {
			const by = f.chosen === "yes" ? "" : items().filter(o => o.chosen === "yes" && o.needs.split("\n").includes(f.plugin)).map(o => o.label).join(", ");
			if((f["needed-by"] || "") !== by) { put(Object.assign({}, f, {"needed-by": by})); }
		}
	}
	async function changePlugins(add, remove) {
		const {wiki: url} = fieldsOf(PLUGINS);
		put(Object.assign({}, fieldsOf(PLUGINS), {text: "working", why: ""}));
		let why = "";
		try { await desktop.ask("change-plugins", url, add, remove); } catch(e) { why = e.message; }
		await listPlugins(url, why);
	}
	const countPlugins = async url => {
		if(fieldsOf(PLUGINS).wiki === url && isOpen(OPEN, url)) { return listPlugins(url); }
		if(fieldsOf(VERSION + url).kind !== "classic") { badge(url, await desktop.ask("plugins", url).catch(() => ({/* it says so itself when the list is opened */}))); }
	};
	const countOpen = () => Promise.all(openIn(ADVANCED).map(countPlugins));
	on("plugin-update", title => changePlugins(title ? [title] : items().filter(f => f.newer === "yes" && f.later === "no").map(f => f.plugin), []));
	on("plugin-apply", () => changePlugins(items().filter(f => f.chosen === "yes" && f.installed === "no").map(f => f.plugin), items().filter(f => f.chosen === "no" && f.installed === "yes").map(f => f.plugin)));
	const callOff = () => { items().filter(f => f.chosen !== f.installed).forEach(f => put(Object.assign({}, f, {chosen: f.installed}))); needed(); };
	on("plugin-cancel", callOff);
	// The question is above the list of plugins
	on("ask-update", url => { put({title: UPDATE + url, text: "ask"}); $tw.popup.cancel(1); setTimeout(() => listed(".td-wiki-panel"), 100); });
	wiki.addEventListener("change", changes => {
		const titles = Object.keys(changes), opened = prefix => titles.filter(t => t.startsWith(prefix) && wiki.getTiddlerText(t)).map(t => t.slice(prefix.length));
		for(const url of opened(OPEN)) { listPlugins(url).then(() => setTimeout(() => listed(".td-plugins"), 50)); }
		opened(ADVANCED).forEach(countPlugins);
		// Closing the list calls off what has been chosen in it, just as its button does
		if(titles.some(t => t.startsWith(OPEN) && !wiki.getTiddlerText(t) && t.slice(OPEN.length) === fieldsOf(PLUGINS).wiki) && fieldsOf(PLUGINS).text !== "working") { callOff(); }
		const chosen = titles.filter(t => t.startsWith(ITEM));
		if(chosen.length && fieldsOf(PLUGINS).text === "") { needed(chosen); }
	});

	// ---- The folders they come from, and the editions for new wikis ----

	const FOLDERS = "$:/config/TiddlyDesktop-X/Folders/", chosenFolders = kind => wiki.getTiddlerText(FOLDERS + kind, "").split("\n").filter(Boolean);
	async function showFolders() {
		const folders = await desktop.ask("folders"), editions = await desktop.ask("editions");
		clear("folder/");
		folders.forEach(({kind, path, variable, there, found}, i) => put({title: TEMP + "folder/" + kind + "/" + String(i).padStart(3, "0"), path, kind, variable,
			text: there ? found ? say("Settings/Folders/Found", found) : say("Settings/Folders/Nothing") : say("Settings/Folders/Missing")}));
		clear("edition/");
		editions.forEach(({name, path, text}, i) => put({title: TEMP + "edition/" + String(i).padStart(3, "0"), name, path, text}));
	}
	$tw.rootWidget.addEventListener("tiddlydesktop-x-add-folder", ({param, files}) => {
		if(files && files[0]) { put({title: FOLDERS + param, text: [...new Set(chosenFolders(param).concat(files[0].path))].join("\n")}); }
		return false;
	});
	on("remove-folder", (kind, {folder}) => {
		const left = chosenFolders(kind).filter(f => f !== folder);
		if(left.length) { put({title: FOLDERS + kind, text: left.join("\n")}); } else { wiki.deleteTiddler(FOLDERS + kind); }
	});
	const looked = () => Promise.all([showFolders(), countOpen()]).catch(e => logger.log(e.message));
	// They are other folders now
	desktop.on("library", looked);
	setTimeout(looked, 1500);

	// ---- What wikis have been allowed outside of their folders, see brain/permissions.js ----

	const ALLOWED = "$:/TiddlyDesktop/Settings/Permissions", SELECTED = "$:/temp/setings/toc/selectedTiddler";
	async function showAllowed() {
		const all = await desktop.ask("allowed", wiki.getTiddlersWithTag("wikilist")), order = n => String(n).padStart(4, "0");
		clear("allowed/");
		all.forEach((one, i) => [...["Save", "Show"].flatMap(how => one[how].map(folder => ({how, folder}))), ...(one.files ? [{how: "Files", files: String(one.files)}] : []), ...(one.password ? [{how: "Password"}] : [])].forEach((what, n) =>
			put(Object.assign({title: TEMP + "allowed/" + order(i) + "/" + order(n), where: one.wiki, name: titleOf(one.url || one.wiki)}, what))));
	}
	const nowAllowed = () => showAllowed().catch(e => logger.log(e.message));
	on("take-back", (how, {wiki: where, folder}) => desktop.ask("take-back", where, how, folder || ""));
	desktop.on("allowed", nowAllowed);
	// The names are those of the wiki list
	wiki.addEventListener("change", changes => { if(changes[SELECTED] && wiki.getTiddlerText(SELECTED) === ALLOWED) { nowAllowed(); } });
	setTimeout(nowAllowed, 1500);

	// ---- Links from other programs, see brain/outside-links.js ----

	const OUTSIDE = TEMP + "outside", showOutside = links => put({title: OUTSIDE, text: links});
	wiki.addEventListener("change", changes => {
		if(changes[SELECTED] && wiki.getTiddlerText(SELECTED) === "$:/TiddlyDesktop/Settings/Outside") { desktop.ask("outside").then(showOutside).catch(e => logger.log(e.message)); }
	});
	on("outside-set", async wanted => showOutside(await desktop.ask("outside-set", wanted === "yes")));
	on("outside-bookmark", async() => {
		await desktop.ask("copy-bookmark");
		put({title: TEMP + "copied", text: "bookmark"});
		setTimeout(() => wiki.deleteTiddler(TEMP + "copied"), 1500);
	});

	// ---- A newer version of this program, see brain/newer.js ----

	const showNewer = ({possible, version, url}) => put({title: TEMP + "newer", possible: possible ? "yes" : "no", version, url});
	desktop.on("newer", showNewer);
	on("newer-see", url => desktop.send("external", url));
	on("newer-skip", version => desktop.ask("newer-skip", version));
	desktop.ask("newer").then(showNewer).catch(e => logger.log(e.message));

	// ---- The list of an earlier TiddlyDesktop, see brain/earlier.js ----

	const EARLIER = TEMP + "earlier", ANSWER = "$:/config/TiddlyDesktop-X/Earlier", TAB = "$:/TiddlyDesktop/Settings/Earlier", isOurs = title => ["$:/plugins/tiddlywiki/tiddlydesktop", "$:/plugins/tiddlywiki/tiddlydesktop-x"].includes(wiki.getShadowSource(title));
	const count = wikis => say("Settings/Devices/Count", wikis), showEarlier = fields => put(Object.assign({}, fieldsOf(EARLIER), {title: EARLIER, count: count(+(fields.wikis || fieldsOf(EARLIER).wikis || 0))}, fields));
	async function lookForEarlier() {
		const {folder, wikis} = await desktop.ask("earlier") || {folder: "", wikis: 0};
		showEarlier({folder, wikis: String(wikis)});
	}
	// Our list stays as it is, and what it does not have comes from the other one. Returns whether that was something.
	function take(fields) {
		const {title} = fields, old = fieldsOf(title), there = wiki.tiddlerExists(title);
		// This one has been chosen by the program and not by the user, as it says nothing about when
		if(title === "$:/language") { if(there && old.modified || !wiki.tiddlerExists(fields.text)) { return false; } } else if(title === "wikilist" && there) {
			// The order of the wikis
			fields = Object.assign({}, old, {list: [...new Set([].concat(old.list || [], $tw.utils.parseStringArray(fields.list || "")))]});
		} else if(there) { return false; } else if(title === "WikiListWindow") {
			// The title of the window is a setting, and it is kept in the window
			const name = (fields["page-title"] || "").trim();
			if(!name || name === (old["page-title"] || "").trim()) { return false; }
			fields = Object.assign({}, old, {"page-title": name});
		} else if(isOurs(title) && title !== "$:/TiddlyDesktop/BackupPath" && !/^\$:\/config\/TiddlyDesktop-X\/(?!Device|Sync)/.test(title)) {
			// A part of the program that somebody has changed. The one from then does not fit any more.
			return false;
		}
		put(fields);
		return true;
	}
	let taking = false;
	async function takeOver(folder) {
		if(taking) { return; }
		taking = true;
		showEarlier({busy: "yes"});
		try {
			const {tiddlers, again} = await desktop.ask("earlier-take", folder), taken = tiddlers.filter(take), wikis = taken.filter(f => $tw.utils.parseStringArray(f.tags || "").includes("wikilist")).length;
			put({title: ANSWER, text: "yes"});
			showEarlier({why: "", done: wikis ? say("Settings/Earlier/Added", count(wikis)) : say("Settings/Earlier/Same")});
			// Programs in it start with this wiki
			if(again || taken.some(f => f["module-type"] || f["plugin-type"] && /"module-type"/.test(f.text))) { desktop.send("restart"); }
		} finally {
			taking = false;
			showEarlier({busy: "no"});
		}
	}
	on("earlier-yes", () => takeOver(""));
	on("earlier-no", () => put({title: ANSWER, text: "no"}));
	// In the settings, the window with the alerts may be closed
	const chosenEarlier = folder => takeOver(folder).catch(e => showEarlier({why: e.message, done: ""}));
	on("earlier-again", () => chosenEarlier(""));
	$tw.rootWidget.addEventListener("tiddlydesktop-x-earlier-folder", ({files}) => {
		if(files && files[0]) { chosenEarlier(files[0].path); }
		return false;
	});
	if(desktop.platform !== "android") {
		// Not in the plugin, as there is nothing like it on a phone. What is "bundled" is not saved.
		put({title: TAB, tags: ["$:/TiddlyDesktop/Settings"], caption: "{{$:/language/TiddlyDesktop/Settings/Earlier}}", text: "{{||$:/TiddlyDesktop-X/ui/earlier-settings}}", bundled: "yes"});
		if(!wiki.tiddlerExists(ANSWER)) { setTimeout(() => lookForEarlier().catch(e => logger.log(e.message)), 100); }
		wiki.addEventListener("change", changes => {
			if("$:/temp/setings/toc/selectedTiddler" in changes && wiki.getTiddlerText("$:/temp/setings/toc/selectedTiddler") === TAB) { showEarlier({why: "", done: ""}); lookForEarlier().catch(e => logger.log(e.message)); }
			if("$:/language/TiddlyDesktop/Earlier/Question" in changes && wiki.tiddlerExists(EARLIER)) { showEarlier({}); }
		});
	}

	// ---- The start, and the languages of the spelling, on a computer ----

	if(desktop.platform !== "android") {
		put({title: "$:/TiddlyDesktop/Settings/Start", tags: ["$:/TiddlyDesktop/Settings"], caption: "{{$:/language/TiddlyDesktop/Settings/Start}}", text: "{{||$:/TiddlyDesktop-X/ui/start-settings}}", bundled: "yes"});
		const WORDS = TEMP + "spelling", CHOSEN = "$:/config/TiddlyDesktop-X/SpellingLanguages", TAG = /^\$:\/languages\/([a-zA-Z-]+)$/;
		// Each language with its name in ours. The settings need them, and nobody else.
		const showSpelling = async() => {
			const {all, now} = await desktop.ask("spelling"), own = wiki.getTiddlerText(CHOSEN, "").split(" ").filter(l => all.includes(l)), chosen = own.length ? own : now;
			let names = {of: code => code};
			try { names = new Intl.DisplayNames([(TAG.exec(wiki.getTiddlerText("$:/language", "")) || ["", "en-GB"])[1], "en-GB"], {type: "language"}); } catch(e) { /* a language this browser does not know */ }
			for(const code of all) { put({title: WORDS + "/" + code, code, name: names.of(code), chosen: chosen.includes(code) ? "yes" : "no"}); }
			put({title: WORDS, text: all.length ? "yes" : "no"});
			return chosen;
		};
		const change = async how => {
			wiki.deleteTiddler(WORDS + "-new");
			const chosen = how(await showSpelling());
			if(chosen.length) { wiki.setText(CHOSEN, "text", undefined, chosen.join(" ")); }
		};
		on("spelling-add", async code => { if(code) { await change(chosen => [...new Set(chosen.concat(code))]); } });
		on("spelling-remove", code => change(chosen => chosen.filter(l => l !== code)));
		const TAB = "$:/temp/setings/toc/selectedTiddler", isShown = () => wiki.getTiddlerText(TAB) === "$:/TiddlyDesktop/Settings/Writing";
		wiki.addEventListener("change", changes => { if((changes[TAB] || changes[CHOSEN] || changes["$:/language"]) && isShown()) { showSpelling().catch(e => logger.log(e.message)); } });
	}

	// ---- Links between wikis ----

	const LINKS = TEMP + "links";
	desktop.on("link", async({link, from}) => {
		const {url, title, name} = await desktop.ask("link-target", link, from, wiki.getTiddlersWithTag("wikilist"));
		if(!url) { return desktop.send("no-wiki", {name, title}); }
		if(title) { await desktop.ask("open-at", url, title).catch(e => alarm(e.message)); } else { desktop.send("open", url.replace(/^wiki(?:file|folder):\/\//, ""), url); }
	});
	async function showLinks(url, tiddler) {
		const all = await desktop.ask("links", wiki.getTiddlersWithTag("wikilist"));
		clear("links");
		const row = (side, other, there, note, i) => put({title: LINKS + "/" + side + "/" + String(i).padStart(5, "0"), wiki: other, "wiki-title": titleOf(other), there, name: there || titleOf(other), note});
		all.filter(l => l.to === url && (!tiddler || l.title === tiddler)).forEach((l, i) => row("in", l.from, l.tiddler, tiddler ? "" : l.title ? say("Links/LeadsTo", l.title) : say("Links/LeadsToWiki"), i));
		if(!tiddler) { all.filter(l => l.from === url).forEach((l, i) => row("out", l.to, l.title, say("Links/From", l.tiddler), i)); }
		put({title: LINKS, wiki: url, "wiki-title": titleOf(url), tiddler: tiddler || ""});
		desktop.windowList.openTiddler("$:/TiddlyDesktop-X/Links");
	}
	on("links", url => showLinks(url));
	desktop.on("links", ({url, title}) => showLinks(url, title).catch(e => alarm(e.message)));
	on("open-link", (param, {wiki: url, tiddler}) => tiddler ? desktop.ask("open-at", url, tiddler) : desktop.send("open", url.replace(/^wiki(?:file|folder):\/\//, ""), url));
	// how: "address" for other programs
	on("copy-link", async(how, {wiki: url, tiddler}) => {
		await desktop.ask(how === "address" ? "copy-address" : "copy-link", url, tiddler || "");
		put({title: TEMP + "copied", text: (how || "") + url + "#" + (tiddler || "")});
		setTimeout(() => wiki.deleteTiddler(TEMP + "copied"), 1500);
	});

	// For a link that somebody is writing in a wiki
	desktop.on("link-search", async({n, query, from, writing}) => {
		const urls = wiki.getTiddlersWithTag("wikilist"), words = query.toLowerCase().split(/\s+/).filter(Boolean), whole = words.length ? urls.filter(url => words.every(w => (titleOf(url) + " " + url.replace(/^.*[\\/]/, "")).toLowerCase().includes(w))) : [];
		const hits = await desktop.ask("link-search", query, urls, whole, from, writing).catch(e => { logger.log(e.message); return []; });
		desktop.send("link-found", {n, hits: hits.map(hit => Object.assign(hit, {wiki: titleOf(hit.url)}))});
	});
	// For the address of one, which somebody writes by hand
	desktop.on("link-suggest", async({n, at, from, all}) => {
		const found = await desktop.ask("link-suggest", at, wiki.getTiddlersWithTag("wikilist").map(url => ({url, title: titleOf(url)})), from, all).catch(e => { logger.log(e.message); return {hits: []}; });
		desktop.send("link-found", Object.assign({n}, found));
	});

	// ---- Search ----

	let searching = 0, timer = null;
	async function search(text) {
		const query = text.trim(), id = ++searching;
		// Two letters are found everywhere, and a [ begins a filter for the list of wikis
		if(query.length < 3 || query.startsWith("[")) { return clear("found"); }
		const {total, hits} = await desktop.ask("search", query, wiki.getTiddlersWithTag("wikilist"));
		if(id !== searching) { return; }
		clear("found/");
		hits.forEach((hit, i) => put({title: TEMP + "found/" + String(i).padStart(3, "0"), wiki: hit.url, "wiki-title": titleOf(hit.url), tiddler: hit.title, before: hit.before, match: hit.match, after: hit.after}));
		put({title: TEMP + "found", text: total ? say(total > hits.length ? "Found/Best" : "Found/Count", total, hits.length) : say("Found/None")});
	}
	wiki.addEventListener("change", changes => {
		// What has been found is said in the language of that moment
		const spoken = "$:/language/TiddlyDesktop/Found/None" in changes, title = Object.keys(changes).find(t => t.startsWith(SEARCH)) || (spoken && wiki.allTitles().find(t => t.startsWith(SEARCH)));
		if(spoken) { showFolders().catch(e => logger.log(e.message)); }
		if(spoken && wiki.getTiddler(HISTORY)) { showHistory(current().wiki).catch(e => logger.log(e.message)); }
		if(!title) { return; }
		clearTimeout(timer);
		timer = setTimeout(() => search(wiki.getTiddlerText(title, "")).catch(e => logger.log(e.message)), 150);
	});
	on("open-found", (param, {wiki: url, tiddler}) => desktop.ask("open-at", url, tiddler));
	desktop.on("search", () => {
		const list = desktop.windowList.windows.get("WikiListWindow"), input = list && list.doc.querySelector(".td-search input");
		if(input) { input.focus(); input.select(); desktop.send("searching"); }
	});

	// ---- Earlier versions ----

	const HISTORY = TEMP + "history", system = title => title.startsWith("$:/");
	const named = titles => titles.filter(t => !system(t));
	async function showHistory(url) {
		const versions = await desktop.ask("history-list", url), folder = url.startsWith("wikifolder://");
		const old = wiki.getTiddler(HISTORY), selected = old && old.fields.wiki === url ? old.fields.selected : undefined;
		clear("history/");
		if(!selected) { clear("history-"); }
		put({title: HISTORY, wiki: url, selected, "wiki-title": titleOf(url), folder: folder ? "yes" : "no", text: versions.length ? "" : say("History/None")});
		versions.forEach(({n, time, changed, added, deleted}, i) => {
			const own = named([...added, ...changed]), gone = named(deleted), some = own.concat(gone.map(t => say("History/WithDeleted", t)));
			put({title: HISTORY + "/" + String(99999 - n), n: String(n), time: when(time), stamp: $tw.utils.stringifyDate(new Date(time)), current: i === versions.length - 1 ? "yes" : "no",
				caption: i === 0 ? say("History/First") : some.slice(0, 3).join(", ") + (some.length > 3 ? " " + say("History/More", some.length - 3) : "") || say("History/OnlySettings"),
				changed: i ? named(changed) : [], added: i ? named(added) : [], deleted: gone, system: i ? [...changed, ...added, ...deleted].filter(system) : [], search: some.join(" ").toLowerCase()});
		});
	}
	on("history", async url => {
		await showHistory(url);
		desktop.windowList.openTiddler("$:/TiddlyDesktop-X/History");
	});
	const current = () => wiki.getTiddler(HISTORY).fields;
	/*
	Everything a tiddler has been, to choose from. `n` is the version it was found in. Whoever looks there for a change most
	likely wants what was before it, so that is what comes up first.
	*/
	const describe = f => f ? Object.entries(f).filter(([k]) => !/^(?:text|title|modified|created|modifier|creator|bag|revision|changecount)$/.test(k)).map(([k, v]) => k + ": " + v + "\n").sort().join("") + (f.text || "") : "";
	on("history-tiddler", async(param, {n, tiddler}) => {
		const states = await desktop.ask("history-of", current().wiki, tiddler), before = states.filter(s => s.fields && s.n < +n).pop(), now = states[states.length - 1];
		if(!now) { return; }
		clear("history-state/");
		states.forEach((s, i) => put({title: HISTORY + "-state/" + String(99999 - i), n: String(s.n), time: when(s.time), what: s.fields ? (s === now ? say("History/StateNow") : "") : say("History/StateDeleted"), content: describe(s.fields)}));
		put({title: HISTORY + "-tiddler", tiddler, at: String((before || now).n), now: describe(now.fields), is: now.fields ? "yes" : "no", wiki: current().wiki});
	});
	on("history-restore", async(param, {n, tiddler}) => {
		const then = await desktop.ask("history-tiddler", current().wiki, +n, tiddler);
		if(then) { await desktop.ask("put", current().wiki, [then], true); }
	});
	on("history-back", async n => { await desktop.ask("history-back", current().wiki, +n); await showHistory(current().wiki); });
	on("history-save", async(n, {time}) => desktop.ask("history-save", current().wiki, +n, titleOf(current().wiki).replace(/[\\/:*?"<>|]/g, " ").trim() + " " + time.slice(0, 12) + ".html"));
	on("history-forget", async() => { await desktop.ask("history-forget", current().wiki); await showHistory(current().wiki); });
	desktop.on("wiki-saved", url => {
		keepNotes(url);
		if(isFile(url)) { readVersions([url]).catch(() => { /* only a number in the list */ }); }
		if(isOpen(ADVANCED, url)) { countPlugins(url); }
		// The version is written a moment after the wiki
		if(wiki.getTiddler(HISTORY) && current().wiki === url) { setTimeout(() => showHistory(url).catch(() => {}), 500); }
	});

	// ---- Two versions of a wiki that was changed in two places ----

	const MERGE = TEMP + "merge", textOf = f => f ? (f.tags ? "tags: " + f.tags + "\n\n" : "") + (f.text || "") : "";
	desktop.on("conflict", ({url, whole, rows, kept}) => {
		clear("merge");
		put({title: MERGE, wiki: url, "wiki-title": titleOf(url), whole: whole ? "yes" : "no", kept: kept ? "yes" : "no"});
		rows.forEach(({title: tiddler, mine, theirs}, i) => put({title: MERGE + "/" + String(i).padStart(4, "0"), tiddler, mine: textOf(mine), theirs: textOf(theirs), "mine-there": mine ? "yes" : "no", "theirs-there": theirs ? "yes" : "no",
			choice: !theirs || (mine && (mine.modified || "") >= (theirs.modified || "")) ? "mine" : "theirs"}));
		desktop.windowList.openTiddler("$:/TiddlyDesktop-X/Merge");
	});
	on("merge", async whole => {
		const {wiki: url} = wiki.getTiddler(MERGE).fields, choices = {};
		if(whole) { choices.whole = whole; } else { wiki.each(({fields}, title) => { if(title.startsWith(MERGE + "/")) { choices[fields.tiddler] = fields.choice; } }); }
		const beside = await desktop.ask("decide", url, choices);
		put({title: MERGE, text: beside ? say("Merge/Beside", beside) : say("Merge/Saved")});
		clear("merge/");
		if(!beside) { desktop.send("hide", "backstage://$:/TiddlyDesktop-X/Merge"); }
	});

	// ---- Sync with other devices, see brain/devices.js ----

	const SYNC = TEMP + "sync", DECIDE = TEMP + "decide", CODE = TEMP + "sync-code", yes = value => value ? "yes" : "no", fill = (key, text) => say("Sync/" + key, text);
	let shared = null, copied = null;
	// Leaves alone what has not changed, so that nothing is drawn anew without a reason
	function keepSame(prefix, list) {
		const titles = new Set(list.map(f => f.title));
		for(const title of wiki.allTitles().filter(t => t.startsWith(prefix) && !titles.has(t))) { wiki.deleteTiddler(title); }
		for(const fields of list) {
			const {title, ...others} = fields, old = fieldsOf(title);
			if(!wiki.getTiddler(title) || Object.entries(others).some(([k, v]) => old[k] !== v)) { put(fields); }
		}
	}
	function showSync(state) {
		shared = state;
		const {role, hub, pairing} = state, away = time => time ? say("Settings/Devices/LastSeen", when(time)) : say("Sync/Away"), here = (is, time) => is ? say("Settings/Devices/Connected") : away(time);
		const text = (l, time) => l.asked ? fill("Asks", l.name) : l.waits ? fill("WaitsFor", l.name) : l.working ? fill("Working", l.name) : l.why ? fill("Failed", l.name) : !l.ready ? fill("Waiting", l.name) : l.time ? fill("Synced", l.name) + (time ? " · " + when(l.time) : "") : fill("NotYet", l.name);
		keepSame(SYNC, [
			{title: SYNC, role, name: state.name, port: String(state.port), problem: state.problem, folder: state.folder, hub: hub ? hub.name : "", "hub-state": !hub || hub.here ? "" : hub.refused ? "refused" : "away", "hub-text": hub ? here(hub.here, hub.time) : ""},
			...(pairing ? [{title: SYNC + "-pairing", step: pairing.step, digits: pairing.digits, name: pairing.name, why: pairing.why}] : []),
			...(pairing && pairing.picture ? [{title: SYNC + "-picture", type: "image/svg+xml", text: pairing.picture}] : []),
			...state.devices.map(d => { const count = state.links.filter(l => l.device === d.id).length; return {title: SYNC + "-device/" + d.id, id: d.id, name: d.name, state: d.here ? "" : say("Sync/Away"), text: here(d.here, d.time) + " · " + say("Settings/Devices/Count", count)}; }),
			// For the list of wikis, the computer in the middle is a device like any other
			...(hub ? [{title: SYNC + "-device/hub", id: "hub", name: hub.name, state: hub.here ? "" : say("Sync/Away"), text: here(hub.here, hub.time)}] : []),
			...state.links.map(l => ({title: SYNC + "-link/" + l.n, n: String(l.n), wiki: l.url, device: l.device || "hub", name: l.name || "", text: text(l, true), short: text(l), why: l.why, files: l.fetching ? say("Sync/Fetching", l.fetching) : l.lacks || (l.stay ? say("Sync/Stay", l.stay) : ""), waiting: String(l.waiting), asked: yes(l.asked), state: l.why ? "failed" : l.working ? "working" : l.here ? "here" : "away",
				decide: l.waiting ? l.whole ? say("Sync/DecideWhole") : say("Sync/Decide", l.waiting) : ""})),
			// These are written by the windows
			...["-same", "-asking", "-address", "-code", "-joining", "-copied"].flatMap(name => wiki.allTitles().filter(t => t === SYNC + name || t.startsWith(SYNC + name + "/")).map(fieldsOf))
		]);
		// The other side may have changed something while somebody is still thinking about it
		const open = wiki.getTiddler(DECIDE) && fieldsOf(DECIDE), link = open && !open.text && state.links.find(l => String(l.n) === open.n);
		if(link && !link.working && !deciding && link.time !== +open.time) { showDecision(open.n, true).catch(e => logger.log(e.message)); }
	}
	desktop.on("sync", showSync);
	// The times are said in the language of that moment, and "today" is not for ever
	setInterval(() => { if(shared && shared.role) { showSync(shared); } }, 60000);
	let told = "";
	const tellWikis = () => {
		const list = wiki.getTiddlersWithTag("wikilist").map(url => ({url, title: wiki.getTiddlerText(CONFIG + "title/" + url, "")})), text = JSON.stringify(list);
		if(text !== told) { told = text; desktop.send("wikis", list); }
	};
	wiki.addEventListener("change", changes => {
		if(Object.keys(changes).some(t => t.startsWith("wikifile://") || t.startsWith("wikifolder://") || t.startsWith(CONFIG + "title/"))) { tellWikis(); }
		if(shared && "$:/language/TiddlyDesktop/Sync/Synced" in changes) { showSync(shared); }
		if("$:/config/TiddlyDesktop-X/SyncAddress" in changes) { clearTimeout(copied); copied = setTimeout(() => desktop.ask("sync-address", wiki.getTiddlerText("$:/config/TiddlyDesktop-X/SyncAddress", "").trim()).catch(e => logger.log(e.message)), 1500); }
	});
	setTimeout(tellWikis, 1000);

	on("sync-invite", () => desktop.ask("sync-invite"));
	on("sync-cancel", () => desktop.ask("sync-cancel"));
	on("sync-allow", answer => desktop.ask("sync-allow", answer));
	on("sync-now", () => desktop.ask("sync-now"));
	on("sync-leave", () => desktop.ask("sync-leave"));
	on("sync-forget", id => desktop.ask("sync-forget", id));
	on("sync-settings", () => { put({title: "$:/temp/setings/toc/selectedTiddler", text: "$:/TiddlyDesktop/Settings/Devices"}); $tw.popup.cancel(0); desktop.windowList.openTiddler("$:/TiddlyDesktop/Settings"); });
	on("sync-copy", async() => {
		await desktop.ask("copy-text", shared.pairing.code);
		put({title: SYNC + "-copied", text: "yes"});
		setTimeout(() => wiki.deleteTiddler(SYNC + "-copied"), 1500);
	});
	const scan = async() => { const code = await desktop.ask("scan-code"); if(code) { put({title: CODE, text: code}); await join(wiki.getTiddlerText(SYNC + "-address", "")); } };
	// On a phone, the camera is the quickest way. Whoever comes back without a code finds the others.
	on("sync-joining", async() => { put({title: SYNC + "-joining", text: "yes"}); if(desktop.platform === "android") { await scan(); } });
	on("sync-scan", scan);
	on("sync-join", (param, {address}) => join(address));
	const join = async address => {
		const code = wiki.getTiddlerText(CODE, "");
		if(!code.trim()) { return; }
		await desktop.ask("sync-join", code, (address || "").trim());
		if(address) { put({title: "$:/config/TiddlyDesktop-X/SyncAddress", text: address.trim()}); }
		for(const name of ["-code", "-joining", "-address"]) { wiki.deleteTiddler(SYNC + name); }
	};
	$tw.rootWidget.addEventListener("tiddlydesktop-x-sync-folder", ({files}) => {
		if(files && files[0]) { put({title: "$:/config/TiddlyDesktop-X/SyncFolder", text: files[0].path}); setTimeout(() => desktop.ask("sync-now").then(showSync, e => logger.log(e.message)), 300); }
		return false;
	});
	on("sync-link", async(url, {device, ref}) => {
		clear("sync-same");
		// The browser has set the tick, and TiddlyWiki takes it away only if it knows of it. If it works, there is a link before this goes.
		put({title: SYNC + "-asking", wiki: url, device});
		let found;
		try { found = await desktop.ask("sync-link", url, device, ref || ""); } finally { setTimeout(() => clear("sync-asking"), 300); }
		if(!found.length) { return; }
		put({title: SYNC + "-same", wiki: url, device, name: fieldsOf(SYNC + "-device/" + device).name});
		found.forEach((w, i) => put({title: SYNC + "-same/" + String(i).padStart(3, "0"), device, ref: w.ref, text: w.title && w.title !== w.name ? w.title + " (" + w.name + ")" : w.name}));
	});
	on("sync-link-cancel", () => clear("sync-same"));
	on("sync-stop", n => desktop.ask("sync-stop", n));
	on("sync-agree", (n, {wiki: url}) => desktop.ask("sync-agree", n, "yes", url));

	// Tiddlers that were changed on both sides, and wikis that nobody can look into
	let deciding = false;
	async function showDecision(n, again = false) {
		const {url, name, rows} = await desktop.ask("sync-rows", n), chosen = new Map(wiki.allTitles().filter(t => t.startsWith(DECIDE + "/")).map(fieldsOf).map(f => [f.version, f.choice])), link = shared.links.find(l => String(l.n) === String(n)) || {};
		const whole = rows.some(r => r.whole), list = whole ? [] : rows, versionOf = r => r.title + " " + r.id;
		keepSame(DECIDE, [
			{title: DECIDE, n: String(n), wiki: url, "wiki-title": titleOf(url), name, whole: yes(whole), id: whole ? rows[0].id : "", time: String(link.time || 0), again: yes(again && list.some(r => !chosen.has(versionOf(r)))), text: rows.length ? "" : say("Sync/Done")},
			...list.map((r, i) => ({title: DECIDE + "/" + String(i).padStart(4, "0"), tiddler: r.title, version: versionOf(r), id: r.id, mine: textOf(r.mine), theirs: textOf(r.theirs), "mine-there": yes(r.mine), "theirs-there": yes(r.theirs),
				choice: chosen.get(versionOf(r)) || (!r.theirs || (r.mine && (r.mine.modified || "") >= (r.theirs.modified || "")) ? "mine" : "theirs")}))
		]);
		return rows.length;
	}
	on("sync-decide", async n => {
		clear("decide");
		await showDecision(n);
		desktop.windowList.openTiddler("$:/TiddlyDesktop-X/Decide");
	});
	on("sync-decided", async whole => {
		const {n, id} = fieldsOf(DECIDE), choices = whole ? [{title: "", id, choice: whole}] : wiki.allTitles().filter(t => t.startsWith(DECIDE + "/")).map(fieldsOf).map(f => ({title: f.tiddler, id: f.id, choice: f.choice}));
		deciding = true;
		try {
			const beside = await desktop.ask("sync-decide", n, choices);
			if(await showDecision(n, true)) { return; }
			if(beside) { return put(Object.assign({}, fieldsOf(DECIDE), {text: say("Sync/Beside", beside)})); }
			desktop.send("hide", "backstage://$:/TiddlyDesktop-X/Decide");
		} finally { deciding = false; }
	});

	// ---- The inbox: notes that have no place yet ----

	const INBOX = "$:/TiddlyDesktop-X/Inbox", DRAFT = TEMP + "note", leaving = new Map(); // wiki -> notes that are in it, but not saved yet
	function note(fields) {
		// The title says when, so a note that arrives twice is there once
		const {id, ...others} = fields;
		put(Object.assign({}, wiki.getCreationFields(), others, {title: INBOX + "/" + (id || $tw.utils.stringifyDate(new Date())), tags: [INBOX], caption: fields.caption || ""}, wiki.getModificationFields()));
	}
	on("note-keep", () => {
		const {text = "", caption = ""} = (wiki.getTiddler(DRAFT) || {fields: {}}).fields;
		if(text.trim() || caption.trim()) { note({text, caption: caption.trim()}); }
		wiki.deleteTiddler(DRAFT);
		desktop.send("hide", "backstage://$:/TiddlyDesktop-X/Note");
	});
	// more: what another program wants to have in it. What the user has written there already stays.
	desktop.on("note", more => {
		const shown = desktop.windowList.windows.get("$:/TiddlyDesktop-X/Note"), input = shown && shown.doc.querySelector("textarea");
		if(more) {
			const {text = "", caption = ""} = (wiki.getTiddler(DRAFT) || {fields: {}}).fields, others = caption.trim() && caption.trim() !== more.caption;
			const all = {caption: caption.trim() ? caption : more.caption, text: [text.trim() && text, others && more.caption, more.text].filter(Boolean).join("\n\n")};
			put(Object.assign({title: DRAFT}, all));
			// TiddlyWiki does not touch a field in which the user is writing
			if(input) { input.value = all.text; shown.doc.querySelector("input").value = all.caption; }
		}
		if(input) { input.focus(); }
	});
	// From the share menu and the widget on Android
	desktop.on("notes", async notes => {
		notes.forEach(note);
		// They may go from there as soon as they are on the disk here
		const {syncer} = $tw;
		await new Promise(done => (function check() { if(!syncer || !(syncer.isDirty() || syncer.numTasksInProgress > 0)) { done(); } else { setTimeout(check, 100); } })());
		await desktop.ask("notes-taken", notes.map(n => n.id));
	});
	on("note-put", async(title, {wiki: url}) => {
		const {fields} = wiki.getTiddler(title), text = fields.text || "", name = fields.caption || text.trim().split("\n")[0].slice(0, 60).trim() || say("Inbox/Unnamed", $tw.utils.formatDateString(fields.created, "YYYY-0MM-0DD 0hh:0mm"));
		const tiddler = {title: name, text};
		if(fields.type) { tiddler.type = fields.type; }
		await desktop.ask("put", url, [tiddler]);
		// A folder wiki saves everything by itself. A file may still be closed without saving, so the note stays until it is safe.
		if(url.startsWith("wikifolder://")) { return wiki.deleteTiddler(title); }
		leaving.set(url, (leaving.get(url) || []).concat(title));
		put(Object.assign({}, fields, {"waits-for": titleOf(url)}));
	});
	function keepNotes(url) {
		for(const title of leaving.get(url) || []) { wiki.deleteTiddler(title); }
		leaving.delete(url);
	}

	// ---- What has become of the keys ----

	desktop.on("hotkeys", result => { for(const [name, state] of Object.entries(result)) { put({title: TEMP + "hotkey/" + name, text: state}); } });
	desktop.send("tiddlydesktop-x-ready");
};
