/*\
title: $:/plugins/tiddlywiki/quicksilver/startup.js
type: application/javascript
module-type: startup

Search in all wikis, their earlier versions, bringing two versions together, and the inbox. The work is done outside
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
	const put = fields => wiki.addTiddler(new $tw.Tiddler(fields)), titleOf = url => wiki.getTiddlerText(CONFIG + "title/" + url) || url.replace(/^.*[\\/]/, "");
	const clear = prefix => { for(const title of wiki.allTitles().filter(t => t.startsWith(TEMP + prefix))) { wiki.deleteTiddler(title); } };
	const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
	const logger = new $tw.utils.Logger("TiddlyDesktop");
	const on = (message, action) => $tw.rootWidget.addEventListener("quicksilver-" + message, event => {
		Promise.resolve(action(event.param, event.paramObject || {})).catch(e => logger.alert(e.message));
		return false;
	});
	const when = time => {
		const date = new Date(time), day = d => new Date(d).setHours(0, 0, 0, 0), days = Math.round((day(Date.now()) - day(time)) / 86400000), clock = $tw.utils.formatDateString(date, "0hh:0mm");
		return (days === 0 ? "Today " : days === 1 ? "Yesterday " : $tw.utils.formatDateString(date, days < 300 ? "DD MMM " : "DD MMM YYYY ")) + clock;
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
		put({title: TEMP + "found", text: total ? plural(total, "tiddler", "tiddlers") + (total > hits.length ? ", the best " + hits.length : "") : "No tiddler has this in it."});
	}
	wiki.addEventListener("change", changes => {
		const title = Object.keys(changes).find(t => t.startsWith(SEARCH));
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
		put({title: HISTORY, wiki: url, selected, "wiki-title": titleOf(url), folder: folder ? "yes" : "no", text: versions.length ? "" : "There are no earlier versions yet. From now on, one is kept each time the wiki is saved."});
		versions.forEach(({n, time, changed, added, deleted}, i) => {
			const own = named([...added, ...changed]), gone = named(deleted), some = own.concat(gone.map(t => t + " (deleted)"));
			put({title: HISTORY + "/" + String(99999 - n), n: String(n), time: when(time), stamp: $tw.utils.stringifyDate(new Date(time)), current: i === versions.length - 1 ? "yes" : "no",
				caption: i === 0 ? "The first version" : some.slice(0, 3).join(", ") + (some.length > 3 ? " and " + (some.length - 3) + " more" : "") || "Only settings",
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
		states.forEach((s, i) => put({title: HISTORY + "-state/" + String(99999 - i), n: String(s.n), time: when(s.time), what: s.fields ? (s === now ? "now" : "") : "deleted", content: describe(s.fields)}));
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
		put({title: MERGE, text: beside ? "Your version is now in a file of its own: " + beside : "Saved."});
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
		const {fields} = wiki.getTiddler(title), text = fields.text || "", name = fields.caption || text.trim().split("\n")[0].slice(0, 60).trim() || "Note " + $tw.utils.formatDateString(fields.created, "YYYY-0MM-0DD 0hh:0mm");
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
