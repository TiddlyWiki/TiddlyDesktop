/*
What the app does inside the page of an open wiki, for TiddlyWiki 5 and Classic. Each of these runs in the page, so
it can only use what is in there and what it is given.
*/
/* global window, document, location */
"use strict";
module.exports = {
	// Does the page have changes that are not saved?
	dirty: () => window.$tw && window.$tw.saverHandler ? window.$tw.saverHandler.isDirty() || !!(window.$tw.syncer && window.$tw.syncer.isDirty()) : !!(window.store && window.store.isDirty && window.store.isDirty()),

	// Is somebody in the middle of something that would be gone if the page was loaded again? `sound`: something on this device can be heard, and nobody
	// knows whether it comes from here. `marked`: a text that is selected counts as well. TiddlyWiki puts the cursor into its search field when it
	// starts, so a field only counts when there is something in it.
	busy(sound, marked) {
		const a = document.activeElement, written = e => e.tagName === "TEXTAREA" || (e.tagName === "INPUT" && !/^(?:checkbox|radio|range|color|button|submit|file)$/.test(e.type)) ? !!e.value : e.isContentEditable ? !!e.textContent.trim() : e.tagName === "IFRAME";
		return !!document.querySelector(".tc-tiddler-edit-frame, .editor") || !!document.fullscreenElement || (!!marked && !window.getSelection().isCollapsed) || (!!sound && !!document.querySelector("audio, video, iframe, object, embed")) ||
			(!!a && written(a));
	},

	// A sync has changed something in a wiki folder. TiddlyWiki asks its server for that once a minute, and this is the moment.
	pull() { if(window.$tw && window.$tw.syncer) { window.$tw.syncer.syncFromServer(); } },

	/*
	A sync has changed the file of this wiki, and these are the tiddlers that are different: `set` has their fields, `remove` titles. Puts them in as if they had been there
	from the start, so that there is nothing to save. Returns false if that is not possible now, or in this TiddlyWiki.
	*/
	bring({set, remove}) {
		const {$tw} = window, wiki = $tw && $tw.wiki, saver = $tw && $tw.saverHandler, titles = new Set(set.map(fields => fields.title).concat(remove)), put = new Map();
		if(!saver || !$tw.rootWidget || !saver.filterFn || typeof saver.numChanges !== "number" || !saver.updateDirtyStatus || !wiki.getSizeOfTiddlerEventQueue || wiki.getSizeOfTiddlerEventQueue() || this.dirty()) { return false; }
		// Whoever is writing one of these would replace what has come without knowing of it
		let written = false;
		wiki.each(t => { if(titles.has(t.fields["draft.of"])) { written = true; } });
		if(written) { return false; }
		// TiddlyWiki has just counted these as changes of the user, some of which may have come at the same time
		let counted = false;
		const count = changes => {
			if(counted) { return; }
			counted = true;
			setTimeout(() => wiki.removeEventListener("change", count), 0);
			const ours = Object.keys(changes).filter(t => titles.has(t) && wiki.getTiddler(t) === put.get(t));
			saver.numChanges = Math.max(0, saver.numChanges - saver.filterFn.call(wiki, each => ours.forEach(t => each(wiki.getTiddler(t), t))).length);
			saver.updateDirtyStatus();
			// What the page has is what is in the file, as after a save
			if(!saver.numChanges) { window.dispatchEvent(new window.Event("td-saved")); }
		};
		if(!titles.size) { return true; }
		wiki.addEventListener("change", count);
		for(const fields of set) {
			wiki.addTiddler(new $tw.Tiddler(fields));
			put.set(fields.title, wiki.getTiddler(fields.title));
		}
		for(const title of remove) { wiki.deleteTiddler(title); }
		return true;
	},

	// These files that the wiki names were not there when the page was loaded, and are now. `places` are seen from the wiki.
	pictures(places) {
		const wanted = new Set(places), decoded = s => { try { return decodeURIComponent(s); } catch(e) { return s; } }, base = decoded(new URL(".", document.baseURI).href);
		for(const e of document.querySelectorAll("img, video, audio, source, embed, iframe, object")) {
			const name = e.tagName === "OBJECT" ? "data" : "src", value = e.getAttribute(name), at = value && !/^(?:data|blob):/.test(value) ? decoded(new URL(value, document.baseURI).href.replace(/[?#].*$/, "")) : "";
			if(!at.startsWith(base) || !wanted.has(at.slice(base.length)) || (e.tagName === "IMG" && e.naturalWidth)) { continue; }
			e.setAttribute(name, value);
			const player = e.tagName === "SOURCE" ? e.parentElement : e;
			if(player.load && player.error !== undefined && !player.currentTime) { player.load(); }
		}
	},

	/*
	TiddlyWiki's plugin for external attachments only works for a wiki at a file: address. In a wiki folder, the app does it, with the same setting: it puts the
	file into the "files" of the folder. Instead of the plugin and not after it, because each hook is given what the one before has returned.
	*/
	attach() {
		const HOOK = "th-importing-file", PLUGIN = "$:/plugins/tiddlywiki/external-attachments", host = window.tiddlydesktop, {$tw} = window;
		if(!($tw && $tw.wiki && $tw.rootWidget && $tw.saverHandler)) { setTimeout(() => this.attach(), 50); return; }
		if(!$tw.modules.titles[PLUGIN + "/startup.js"]) { return; }
		if(!$tw.boot.executedStartupModules["external-attachments"]) { setTimeout(() => this.attach(), 50); return; }
		const others = $tw.hooks.names[HOOK] || [];
		$tw.hooks.names[HOOK] = [info => {
			const {file, type, callback} = info;
			if(!info.isBinary || $tw.wiki.getTiddlerText("$:/config/ExternalAttachments/Enable", "") !== "yes" || !file.path) { return others.reduce((value, hook) => hook(value), info); }
			host.attach(file).catch(() => null).then(address => {
				if(address) { callback([{title: file.name, type, _canonical_uri: address}]); } else { $tw.wiki.readFileContent(file, type, true, undefined, callback); }
			});
			return true;
		}];
	},

	/*
	A wiki with a password asks for it in a form of TiddlyWiki. That gets one more line, to have it remembered. A password that is remembered is put into the form as the user would do it.
	What the user has typed is only handed over once TiddlyWiki has accepted it, and only if the user wants that.
	*/
	async unlock() {
		const {password} = window.tiddlydesktop, started = () => window.$tw && window.$tw.rootWidget, asks = () => document.querySelector(".tc-password-wrapper form");
		if(!password || !document.getElementById("encryptedStoreArea")) { return; }
		while(!asks() && !started()) { await new Promise(done => setTimeout(done, 20)); }
		const form = asks(), field = form && form.querySelector("input[name=password]");
		if(!field || started()) { return; }
		// quiet: the user sees nothing of it, as on a computer
		const {label, kept, quiet} = await password.offer();
		if(!label || !form.isConnected) { return; }
		const line = document.createElement("label"), box = document.createElement("input"), wrapper = form.parentElement;
		let given = null, again = !kept;
		Object.assign(box, {type: "checkbox", checked: kept});
		line.append(box, " " + label);
		line.style.cssText = "display: block; margin: 0.75em 0;";
		// TiddlyWiki makes everything in this form as wide as the form
		box.style.cssText = "display: inline-block; width: auto; margin: 0 0.4em 0 0; vertical-align: baseline;";
		form.insertBefore(line, form.querySelector("button"));
		// Before that of TiddlyWiki, which is on the form itself
		document.addEventListener("submit", event => {
			const typed = field.value;
			if(event.target !== form || !typed) { return; }
			setTimeout(() => { if(!form.isConnected && (box.checked ? again && typed !== given : kept)) { password.keep(box.checked ? typed : null); } }, 0);
		}, true);
		if(!kept) { return; }
		if(quiet) { wrapper.style.visibility = "hidden"; }
		// null: the user would rather type it. "": it can not be read any more.
		given = await password.give().catch(() => "");
		if(given && form.isConnected && !field.value) {
			field.value = given;
			form.dispatchEvent(new window.Event("submit", {bubbles: true, cancelable: true}));
		}
		// It has another one by now
		again = given !== null;
		wrapper.style.visibility = "";
		if(form.isConnected) { field.focus(); }
	},

	/*
	Tells the app the address of the wiki's favicon, now and whenever it changes, or "" when it has none. Not before the wiki has started: one that still
	asks for its password may well have one.
	*/
	icon() {
		const TITLE = "$:/favicon.ico", NONE = "favicon.ico", host = window.tiddlydesktop, {$tw} = window, five = !!($tw && $tw.wiki && $tw.rootWidget && $tw.saverHandler);
		if(!five && !(window.store && window.story && document.readyState === "complete")) { setTimeout(() => this.icon(), 50); return; }
		const all = () => [...document.querySelectorAll("link[rel~=icon]")], KNOWN = /^data:image\/(?:png|jpeg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon)[;,]/;
		// As a small PNG. Fails where a page may show a picture and not read it.
		const drawn = address => new Promise((done, failed) => {
			const image = new window.Image();
			image.onload = () => {
				try {
					const wide = image.naturalWidth || 240, high = image.naturalHeight || 240, part = Math.min(1, 240 / Math.max(wide, high)), canvas = document.createElement("canvas");
					canvas.width = Math.max(1, Math.round(wide * part));
					canvas.height = Math.max(1, Math.round(high * part));
					canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
					done(canvas.toDataURL("image/png"));
				} catch(e) { failed(e); }
			};
			image.onerror = failed;
			image.src = address;
		});
		let last = null;
		// The list shows every kind of picture, a window only some
		const tell = address => {
			const mine = last;
			host.icon(address);
			if(host.picture && /^data:/.test(address) && !/^data:image\/(?:png|jpeg)[;,]/.test(address)) { drawn(address).then(picture => { if(last === mine) { host.picture(picture); } }, () => { /* no picture after all */ }); }
		};
		const report = () => {
			// Not with find(), for which some versions of Classic have something else
			const links = all(), link = links.filter(l => /^data:image\//.test(l.href))[0] || links[0], {fields: {text, _canonical_uri: uri}} = (five && $tw.wiki.getTiddler(TITLE)) || {fields: {}}, address = link && link.getAttribute("href") ? link.href : "";
			// Every TiddlyWiki 5 names this one, whether it is there or not. If there is a tiddler, TiddlyWiki is about to show that.
			const none = !address || (five && link.getAttribute("href") === NONE);
			if((none && (uri ? uri !== NONE : text)) || last === (none ? "" : address)) { return; }
			const now = last = none ? "" : address;
			if(!now || (KNOWN.test(now) && now.length < 400000)) { return tell(now); }
			// Even loading one from outside the folder of the wiki could make the app ask the user, or tell a server something. The app knows whether it may be shown.
			if(!now.startsWith("data:") && !now.startsWith(new URL(".", document.baseURI).href)) { return host.icon(now); }
			drawn(now).catch(() => now.startsWith("data:") ? "" : now).then(address => { if(last === now) { tell(address); } });
		};
		// When the tiddler is deleted, TiddlyWiki leaves its picture in the page
		if(five) { $tw.wiki.addEventListener("change", changes => { if(changes[TITLE] && !$tw.wiki.getTiddler(TITLE)) { for(const link of all()) { link.setAttribute("href", NONE); } } }); }
		new window.MutationObserver(report).observe(document.head, {childList: true, subtree: true, attributes: true, attributeFilter: ["href"]});
		report();
	},

	secret: () => !!(window.$tw && window.$tw.crypto && window.$tw.crypto.hasPassword && window.$tw.crypto.hasPassword()),

	save() {
		if(window.$tw && window.$tw.rootWidget) { window.$tw.rootWidget.dispatchEvent({type: "tm-save-wiki"}); } else if(window.saveChanges) { window.saveChanges(); }
	},

	/*
	For TiddlyWiki 5. Not by the address, which would do the same: TiddlyWiki makes a filter of the titles that are open then, and
	one with a "]" in it breaks that.
	*/
	show(title) {
		const {wiki, Tiddler} = window.$tw, list = wiki.getTiddlerList("$:/StoryList");
		if(!list.includes(title)) { wiki.addTiddler(new Tiddler(wiki.getTiddler("$:/StoryList"), {title: "$:/StoryList", text: "", list: [title].concat(list)})); }
		if(window.$tw.Story) { new window.$tw.Story({wiki}).addToHistory(title); } else { wiki.addToHistory(title); }
	},

	// Show a tiddler, among those that are open already
	open(title) {
		window.dispatchEvent(new window.Event("td-goes-on")); // see `back`
		if(window.$tw && window.$tw.wiki) { this.show(title); } else if(window.story) { window.story.displayTiddler(null, title); }
	},

	/*
	Put tiddlers into the wiki as if they had been written there, so that it saves them the way it saves everything.
	`fields` are strings. Returns the titles they have got: a note never replaces a tiddler that is there already.
	*/
	put(list, replace) {
		window.dispatchEvent(new window.Event("td-goes-on"));
		const titles = [], free = (title, taken) => { let t = title; for(let n = 2; !replace && taken(t); n++) { t = title + " " + n; } titles.push(t); return t; };
		if(window.$tw && window.$tw.wiki) {
			const {wiki, Tiddler} = window.$tw;
			for(const fields of list) {
				wiki.addTiddler(new Tiddler(replace ? {} : wiki.getCreationFields(), fields, wiki.getModificationFields(), {title: free(fields.title, t => wiki.tiddlerExists(t))}));
			}
			// TiddlyWiki saves by itself only when it has dealt with all changes
			setTimeout(() => window.$tw.rootWidget.dispatchEvent({type: "tm-auto-save-wiki"}), 200);
			this.show(titles[0]);
		} else if(window.store && window.story) {
			for(const {title, text, tags, created, creator, modified, modifier, changecount, ...others} of list) {
				const t = free(title, name => window.store.tiddlerExists(name));
				window.store.saveTiddler(t, t, text || "", modifier || window.config.options.txtUserName, new Date(), tags || "", others);
				window.story.displayTiddler(null, t);
			}
			window.autoSaveChanges(null, titles);
		} else {
			return null;
		}
		return titles;
	},

	/*
	What has been changed and is not saved yet.
	"watch" hands it to the app a moment after each change, until the wiki is saved. It says so once it has begun, which is when the
	wiki has started and, if there is one, its password has been given.
	"left" and "bring" are for what earlier pages of this wiki have handed over, the oldest first: which of it is not in the wiki, and
	putting it back. What has been changed in the wiki since then stays, and the other one comes beside it as "… (recovered)".
	*/
	unsaved(what, list) {
		const host = window.tiddlydesktop, five = () => window.$tw && window.$tw.wiki && window.$tw.rootWidget && window.$tw.saverHandler, {config} = window;
		const hash = text => { let h = 5381; for(let i = 0; i < text.length; i++) { h = (h * 33 ^ text.charCodeAt(i)) >>> 0; } return text.length + "." + h; };
		// All that differs between TiddlyWiki 5 and Classic. A tiddler is {title: text, …} here, always the same way for the same tiddler.
		const wiki5 = () => {
			const {$tw} = window, {wiki, crypto} = $tw, get = title => wiki.tiddlerExists(title) ? wiki.getTiddler(title) : null;
			const plain = t => { const o = {}; for(const k of Object.keys(t.fields).sort()) { o[k] = String(t.getFieldString(k)).replace(/\r\n?/g, "\n"); } return o; };
			return {
				all: () => { const all = new Map(); wiki.each((t, title) => all.set(title, t)); return all; },
				get, plain, dirty: () => $tw.saverHandler.isDirty(), open: () => [],
				// A draft in which nothing has been written. For TiddlyWiki, that of a new tiddler is always one with changes.
				idle({fields: f}) {
					const of = f["draft.of"];
					return !!of && (!wiki.isDraftModified(f.title) || (!wiki.getTiddler(of) && f["draft.title"] === of && Object.keys(f).every(k => !f[k].length || /^(?:title|draft\.of|draft\.title|creat.*|modif.*)$/.test(k))));
				},
				listen: changed => wiki.addEventListener("change", changes => {
					const titles = Object.keys(changes).filter(t => !(changes[t].shadow && !changes[t].normal)), {filterFn} = $tw.saverHandler;
					changed((filterFn ? filterFn.call(wiki, each => titles.forEach(t => each(wiki.getTiddler(t), t))) : titles).filter(t => !/^\$:\/(?:StoryList|HistoryList|Import$|isEncrypted$|UploadName$|state\/|temp\/|status\/|info\/)/.test(t)));
				}),
				locked: () => crypto && crypto.hasPassword(), lock: text => crypto.encrypt(text), unlock: text => { try { return crypto.decrypt(text); } catch(e) { return null; } },
				put: (title, fields) => wiki.addTiddler(new $tw.Tiddler(fields, {title})), remove: title => wiki.deleteTiddler(title), exists: title => !!wiki.getTiddler(title),
				show(titles) {
					const story = wiki.getTiddlerList("$:/StoryList").slice(), field = t => (wiki.getTiddler(t) || {fields: {}}).fields["draft.of"];
					for(const t of titles.filter(t => !t.startsWith("$:/") || field(t)).slice(0, 12).reverse()) {
						const at = story.indexOf(field(t));
						if(story.includes(t)) { continue; }
						if(at < 0) { story.unshift(t); } else { story[at] = t; }
					}
					wiki.addTiddler(new $tw.Tiddler(wiki.getTiddler("$:/StoryList") || {}, {title: "$:/StoryList", list: story}));
					// TiddlyWiki saves by itself only when it has dealt with all changes
					setTimeout(() => $tw.rootWidget.dispatchEvent({type: "tm-auto-save-wiki"}), 200);
				}
			};
		};
		const classic = () => {
			const {store, story} = window, tags = list => String.encodeTiddlyLinkList(list || []);
			const plain = t => { const o = {title: t.title, text: t.text, tags: tags(t.tags), modifier: t.modifier || "", modified: String(+t.modified)}; for(const k of Object.keys(t.fields || {}).sort()) { if(typeof t.fields[k] === "string" && k !== "changecount") { o["fields." + k] = t.fields[k]; } } return o; };
			return {
				all: () => { const all = new Map(); store.forEachTiddler((title, t) => all.set(title, hash(JSON.stringify(Object.assign(plain(t), {modified: "", modifier: ""}))))); return all; },
				get: title => store.fetchTiddler(title), plain, dirty: () => store.isDirty(), idle: () => false,
				// What is written in an editor is not in the wiki before "done"
				open() {
					const found = [];
					story.forEachTiddler((title, element) => {
						const f = {}, t = store.fetchTiddler(title);
						story.gatherSaveFields(element, f);
						if(typeof f.text !== "string") { return; }
						const name = f.title || title, none = (config.views && config.views.editor.defaultText || "").format([title]);
						if(t ? f.text === t.text && name === title && (f.tags === undefined || tags(f.tags.readBracketedList()) === tags(t.tags)) : !f.text || f.text === none) { return; }
						found.push({title: name, base: null, editor: true, fields: {title: name, text: f.text, tags: f.tags || ""}});
					});
					return found;
				},
				listen(changed) {
					store.addNotification(null, title => { if(title) { changed([title]); } });
					document.addEventListener("input", () => changed([]), true);
				},
				locked: () => false, lock: text => text, unlock: () => null,
				put(title, fields) {
					const others = {};
					for(const k of Object.keys(fields)) { if(k.startsWith("fields.")) { others[k.slice(7)] = fields[k]; } }
					store.saveTiddler(title, title, fields.text, fields.modifier || config.options.txtUserName, fields.modified ? new Date(+fields.modified) : new Date(), fields.tags, others);
				},
				remove: title => { story.closeTiddler(title); store.removeTiddler(title); }, exists: title => store.tiddlerExists(title) || store.isShadowTiddler(title),
				show(titles) { for(const t of titles.slice(0, 12).reverse()) { story.displayTiddler(null, t); } window.autoSaveChanges(null, titles); }
			};
		};
		let old = false, wiki = null;
		const look = () => {
			old = !five() && !!(window.store && window.story);
			wiki = five() ? wiki5() : old ? classic() : null;
			return !!wiki;
		};
		// Without what changes by itself, so that a tiddler somebody has saved unchanged is the same
		const sign = t => t ? (old ? hash(JSON.stringify(Object.assign(wiki.plain(t), {modified: "", modifier: ""}))) : hash(JSON.stringify(wiki.plain(t)))) : null;

		function watch() {
			if(!look() || (old && document.readyState !== "complete")) { setTimeout(watch, 25); return; }
			let before = wiki.all(), changed = new Map(), timer = null, sent = null, cost = 0;
			const saved = () => { before = wiki.all(); changed = new Map(); };
			const report = () => {
				const began = Date.now(), items = [];
				clearTimeout(timer);
				timer = null;
				if(!wiki.dirty()) { if(changed.size) { saved(); } } else {
					for(const [title, base] of changed) {
						const t = wiki.get(title);
						if(sign(t) !== base && !(t && wiki.idle(t))) { items.push({title, base, fields: t && wiki.plain(t)}); }
					}
				}
				items.push(...wiki.open());
				const text = items.length ? JSON.stringify(items) : null;
				if(text !== sent) {
					sent = text;
					host.draft(text && JSON.stringify(wiki.locked() ? {time: began, locked: wiki.lock(text)} : {time: began, items}));
				}
				cost = Date.now() - began;
			};
			const soon = () => { if(timer === null) { timer = setTimeout(report, Math.max(1000, cost * 20)); } }, now = () => { if(timer !== null) { report(); } };
			wiki.listen(titles => {
				for(const title of titles) {
					const was = before.get(title);
					if(!changed.has(title)) { changed.set(title, !was ? null : old ? was : sign(was)); }
				}
				soon();
			});
			window.addEventListener("td-saved", () => { if(old) { setTimeout(() => { if(!wiki.dirty()) { saved(); soon(); } }, 0); } else { saved(); soon(); } });
			window.addEventListener("blur", now);
			window.addEventListener("pagehide", now);
			document.addEventListener("visibilitychange", now);
			host.watched();
		}
		if(what === "watch") { return watch(); }

		const result = {titles: [], time: 0, unreadable: 0};
		if(!look()) { return result; }
		const shown = [], name = item => item.fields && item.fields["draft.title"] !== undefined ? item.fields["draft.title"] + " (being edited)" : item.title + (item.fields ? item.editor ? " (being edited)" : "" : " (deleted)");
		// The latest first: what an earlier page has left of the same tiddler comes beside it
		for(const text of list.slice().reverse()) {
			let left = null;
			try {
				left = JSON.parse(text);
				if(left.locked) { left.items = JSON.parse(wiki.unlock(left.locked)); }
			} catch(e) { /* another password, or damaged */ }
			if(!left || !Array.isArray(left.items)) { result.unreadable++; continue; }
			for(const item of left.items) {
				const t = wiki.get(item.title), now = sign(t), {fields} = item;
				const same = fields ? !!t && ["title", "text", "tags"].concat(Object.keys(fields)).every(k => /^modif/.test(k) || (wiki.plain(t)[k] || "") === (fields[k] || "")) : !t;
				// Somebody has changed it since, so it is not for us to delete
				if(same || (!fields && now !== item.base)) { continue; }
				result.time = Math.max(result.time, left.time);
				if(!result.titles.includes(name(item))) { result.titles.push(name(item)); }
				if(what !== "bring") { continue; }
				if(!fields) { wiki.remove(item.title); continue; }
				let title = item.title;
				if(now !== item.base) { for(let n = 1; wiki.exists(title); n++) { title = item.title + " (recovered" + (n > 1 ? " " + n : "") + ")"; } }
				wiki.put(title, fields);
				shown.push(title);
			}
		}
		if(shown.length) { wiki.show(shown); }
		return result;
	},

	// The title of the tiddler at this point of the window, given in the measure of the page
	pointed(x, y) {
		const {offsetLeft = 0, offsetTop = 0, scale = 1} = window.visualViewport || {}, at = document.elementFromPoint(offsetLeft + x / scale, offsetTop + y / scale), frame = at && at.closest("[data-tiddler-title], .tc-tiddler-frame, .tiddler[tiddler]");
		if(!frame) { return null; }
		const title = frame.getAttribute("data-tiddler-title") || frame.getAttribute("tiddler") || (frame.querySelector(".tc-title") || {textContent: ""}).textContent.trim();
		return title && !/^Draft (?:\d+ )?of '/.test(title) ? title : null;
	},

	// The text with the cursor, also within the frame that TiddlyWiki 5 has for its editor. Not where one searches: TiddlyWiki starts there.
	field() {
		let at = document.activeElement;
		while(at && at.tagName === "IFRAME" && at.contentDocument) { at = at.contentDocument.activeElement; }
		const text = at && (at.tagName === "TEXTAREA" || (at.tagName === "INPUT" && at.type === "text" && !at.classList.contains("searchField")));
		return at && (text ? !at.readOnly && !at.disabled : at.isContentEditable) ? at : null;
	},
	// Where a link would go: what is selected there, if that can be its text, and how links are written there
	writing() {
		const at = this.field(), {$tw, store, story} = window, frame = $tw && $tw.wiki && at && document.activeElement.closest("[data-tiddler-title]"), tiddler = frame && $tw.wiki.getTiddler(frame.getAttribute("data-tiddler-title"));
		const how = tiddler && /markdown/.test(tiddler.fields.type) ? "markdown" : !$tw && store && story ? "classic" : "tw5";
		if(!at) { return {field: false, how, selected: "", start: 0, end: 0}; }
		const inText = typeof at.selectionStart === "number", all = inText ? at.value.slice(at.selectionStart, at.selectionEnd) : String(at.ownerDocument.getSelection()), short = all.trim();
		if(!short || short.length > 200 || /\n/.test(short)) { return {field: true, how, selected: "", start: at.selectionEnd || 0, end: at.selectionEnd || 0}; }
		const start = inText ? at.selectionStart + all.indexOf(short) : 0;
		return {field: true, how, selected: short, start, end: start + short.length};
	},
	focused: () => document.hasFocus(),
	// Write the link there, as if it had been typed. It takes the place of what is its text now, and of nothing else.
	// Some editors, such as CodeMirror, notice that only while the page has the focus.
	type(link, {selected, start, end}) {
		const at = this.field();
		if(!at) { return false; }
		if(typeof at.selectionStart === "number") {
			if(at.value.slice(start, end) === selected) { at.setSelectionRange(start, end); } else { at.setSelectionRange(at.selectionEnd, at.selectionEnd); }
		} else if(!selected) { at.ownerDocument.getSelection().collapseToEnd(); }
		return at.ownerDocument.execCommand("insertText", false, link);
	},

	// The tiddlers that are open, or all that have these words in their title, the best first
	titles(query = "") {
		const titles = [], words = query.toLowerCase().split(/\s+/).filter(Boolean), {$tw, store} = window;
		if(words.length) {
			if($tw && $tw.wiki) { titles.push(...$tw.wiki.getTiddlers().filter(t => !$tw.wiki.getTiddler(t).fields["draft.of"])); } else if(store && store.forEachTiddler) { store.forEachTiddler(title => titles.push(title)); }
			const rank = t => t === query.trim().toLowerCase() ? 0 : t.startsWith(words[0]) ? 1 : 2;
			return titles.map(t => [t, t.toLowerCase()]).filter(([, low]) => words.every(w => low.includes(w))).sort(([, a], [, b]) => rank(a) - rank(b) || a.length - b.length).slice(0, 100).map(([t]) => t);
		}
		if(window.$tw && window.$tw.wiki) { return window.$tw.wiki.getTiddlerList("$:/StoryList").filter(t => !((window.$tw.wiki.getTiddler(t) || {fields: {}}).fields["draft.of"])); }
		if(window.story && window.story.forEachTiddler) { window.story.forEachTiddler(title => titles.push(title)); }
		return titles;
	},

	// Where the reader is, and how to get back there
	place() {
		if(window.$tw && window.$tw.wiki) { return {story: window.$tw.utils.stringifyList(window.$tw.wiki.getTiddlerList("$:/StoryList")), y: window.scrollY}; }
		const open = [];
		if(window.story && window.story.forEachTiddler) { window.story.forEachTiddler(title => open.push(title)); }
		return {titles: open, y: window.scrollY};
	},
	// TiddlyWiki 5 has got its story with its address. Resolves when the page is where it was.
	back({titles, y}) {
		if(titles && window.story) {
			window.story.closeAllTiddlers();
			for(const t of titles) { window.story.displayTiddler("bottom", t, null, false); }
		}
		// TiddlyWiki glides to the first tiddler when it starts. Stay where we are until that is over, or the reader or the app
		// goes somewhere else. A slow computer may stand still for a second, so time alone does not tell: count what was painted.
		const end = Date.now() + 1000, stop = () => { moved = true; }, scroller = () => (window.$tw && window.$tw.pageScroller) || {};
		let moved = false, calm = 0;
		for(const type of ["wheel", "pointerdown", "keydown", "td-goes-on"]) { window.addEventListener(type, stop, {once: true, capture: true}); }
		return new Promise(done => {
			setTimeout(done, 1000);
			(function hold() {
				if(moved) { return done(); }
				calm++;
				if(scroller().idRequestFrame && scroller().cancelScroll) {
					scroller().cancelScroll(window);
					calm = 0;
				}
				window.scrollTo(0, y);
				if(Math.abs(window.scrollY - y) < 2) { done(); }
				if(Date.now() < end || calm < 20) { window.requestAnimationFrame(hold); }
			})();
		});
	}
};
