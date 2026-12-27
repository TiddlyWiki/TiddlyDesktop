/*\
title: $:/plugins/tiddlywiki/quicksilver/startup.js
type: application/javascript
module-type: startup

Search in all wikis, their earlier versions, bringing two versions together, new versions of TiddlyWiki, links between
wikis, and the inbox. The work is done outside
the backstage wiki, see $tw.desktop.ask; here it becomes tiddlers that the windows show.

\*/
"use strict";

exports.name = "quicksilver";
exports.platforms = ["browser"];
exports.after = ["rootwidget"];
exports.before = ["tiddlydesktop-windows"];
exports.synchronous = true;

const TEMP = "$:/temp/Quicksilver/", SEARCH = "$:/temp/WikiList/search", CONFIG = "$:/TiddlyDesktop/Config/";

exports.startup = function() {
	const {wiki} = $tw, desktop = $tw.desktop;
	if(!desktop || !desktop.ask) { return; }
	const {say} = desktop;
	const put = fields => wiki.addTiddler(new $tw.Tiddler(fields)), titleOf = url => wiki.getTiddlerText(CONFIG + "title/" + url) || url.replace(/^.*[\\/]/, "");
	const clear = prefix => { for(const title of wiki.allTitles().filter(t => t.startsWith(TEMP + prefix))) { wiki.deleteTiddler(title); } };
	const logger = new $tw.utils.Logger("TiddlyDesktop");
	const on = (message, action) => $tw.rootWidget.addEventListener("quicksilver-" + message, event => {
		Promise.resolve(action(event.param, event.paramObject || {})).catch(e => logger.alert(e.message));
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

	$tw.rootWidget.addEventListener("quicksilver-create", ({param, files}) => {
		if(files && files[0]) { desktop.windowList.createAtPath(param, files[0].path); }
		return false;
	});
	// Once the place for a new wiki has been chosen, the menu has done its work
	for(const message of ["quicksilver-create", "tiddlydesktop-clone-wiki"]) { $tw.rootWidget.addEventListener(message, () => { $tw.popup.cancel(0); }); }

	// ---- Which TiddlyWiki a wiki has, and giving it the one of the app ----

	const VERSION = TEMP + "version/", UPDATE = TEMP + "update/", isFile = url => url.startsWith("wikifile://");
	async function readVersions(urls) {
		const found = await desktop.ask("versions", urls.filter(isFile), $tw.version);
		urls.filter(isFile).forEach((url, i) => {
			const was = wiki.getTiddler(VERSION + url), {kind, version, old} = found[i] || {};
			if(!version) { return wiki.deleteTiddler(VERSION + url); }
			if(was && was.fields.text === version && was.fields.kind === kind) { return; }
			put({title: VERSION + url, text: version, kind, old: old ? "yes" : "no"});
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
	$tw.rootWidget.addEventListener("quicksilver-convert", ({param, files}) => {
		if(!files || !files[0]) { return false; }
		const alerts = e => logger.alert(e.message);
		put({title: TEMP + "convert/" + param, text: "working"});
		desktop.ask("convert", param, files[0].path).catch(alerts).then(() => wiki.deleteTiddler(TEMP + "convert/" + param));
		return false;
	});

	// ---- Links between wikis ----

	const LINKS = TEMP + "links";
	desktop.on("link", async({link, from}) => {
		const {url, title, name} = await desktop.ask("link-target", link, from, wiki.getTiddlersWithTag("wikilist"));
		if(!url) { return desktop.send("no-wiki", {name, title}); }
		if(title) { await desktop.ask("open-at", url, title).catch(e => logger.alert(e.message)); } else { desktop.send("open", url.replace(/^wiki(?:file|folder):\/\//, ""), url); }
	});
	async function showLinks(url, tiddler) {
		const all = await desktop.ask("links", wiki.getTiddlersWithTag("wikilist"));
		clear("links");
		const row = (side, other, there, note, i) => put({title: LINKS + "/" + side + "/" + String(i).padStart(5, "0"), wiki: other, "wiki-title": titleOf(other), there, name: there || titleOf(other), note});
		all.filter(l => l.to === url && (!tiddler || l.title === tiddler)).forEach((l, i) => row("in", l.from, l.tiddler, tiddler ? "" : l.title ? say("Links/LeadsTo", l.title) : say("Links/LeadsToWiki"), i));
		if(!tiddler) { all.filter(l => l.from === url).forEach((l, i) => row("out", l.to, l.title, say("Links/From", l.tiddler), i)); }
		put({title: LINKS, wiki: url, "wiki-title": titleOf(url), tiddler: tiddler || ""});
		desktop.windowList.openTiddler("$:/Quicksilver/Links");
	}
	on("links", url => showLinks(url));
	desktop.on("links", ({url, title}) => showLinks(url, title).catch(e => logger.alert(e.message)));
	on("open-link", (param, {wiki: url, tiddler}) => tiddler ? desktop.ask("open-at", url, tiddler) : desktop.send("open", url.replace(/^wiki(?:file|folder):\/\//, ""), url));
	on("copy-link", async(param, {wiki: url, tiddler}) => {
		await desktop.ask("copy-link", url, tiddler || "");
		put({title: TEMP + "copied", text: url + "#" + (tiddler || "")});
		setTimeout(() => wiki.deleteTiddler(TEMP + "copied"), 1500);
	});

	// For a link that somebody is writing in a wiki
	desktop.on("link-search", async({n, query, from, writing}) => {
		const urls = wiki.getTiddlersWithTag("wikilist"), words = query.toLowerCase().split(/\s+/).filter(Boolean), whole = words.length ? urls.filter(url => words.every(w => (titleOf(url) + " " + url.replace(/^.*[\\/]/, "")).toLowerCase().includes(w))) : [];
		const hits = await desktop.ask("link-search", query, urls, whole, from, writing).catch(e => { logger.log(e.message); return []; });
		desktop.send("link-found", {n, hits: hits.map(hit => Object.assign(hit, {wiki: titleOf(hit.url)}))});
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
		desktop.windowList.openTiddler("$:/Quicksilver/History");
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
		desktop.windowList.openTiddler("$:/Quicksilver/Merge");
	});
	on("merge", async whole => {
		const {wiki: url} = wiki.getTiddler(MERGE).fields, choices = {};
		if(whole) { choices.whole = whole; } else { wiki.each(({fields}, title) => { if(title.startsWith(MERGE + "/")) { choices[fields.tiddler] = fields.choice; } }); }
		const beside = await desktop.ask("decide", url, choices);
		put({title: MERGE, text: beside ? say("Merge/Beside", beside) : say("Merge/Saved")});
		clear("merge/");
		if(!beside) { desktop.send("hide", "backstage://$:/Quicksilver/Merge"); }
	});

	// ---- The inbox: notes that have no place yet ----

	const INBOX = "$:/Quicksilver/Inbox", DRAFT = TEMP + "note", leaving = new Map(); // wiki -> notes that are in it, but not saved yet
	function note(fields) {
		// The title says when, so a note that arrives twice is there once
		const {id, ...others} = fields;
		put(Object.assign({}, wiki.getCreationFields(), others, {title: INBOX + "/" + (id || $tw.utils.stringifyDate(new Date())), tags: [INBOX], caption: fields.caption || ""}, wiki.getModificationFields()));
	}
	on("note-keep", () => {
		const {text = "", caption = ""} = (wiki.getTiddler(DRAFT) || {fields: {}}).fields;
		if(text.trim() || caption.trim()) { note({text, caption: caption.trim()}); }
		wiki.deleteTiddler(DRAFT);
		desktop.send("hide", "backstage://$:/Quicksilver/Note");
	});
	desktop.on("note", () => {
		const shown = desktop.windowList.windows.get("$:/Quicksilver/Note"), input = shown && shown.doc.querySelector("textarea");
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
	desktop.send("quicksilver-ready");
};
