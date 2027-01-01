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

	// What has the cursor, also within a frame or a web component
	active() {
		let at = document.activeElement;
		for(let next = at; next; next = at.tagName === "IFRAME" ? at.contentDocument && at.contentDocument.activeElement : at.shadowRoot && at.shadowRoot.activeElement) { at = next; }
		return at;
	},
	// The text with the cursor, also within the frame that TiddlyWiki 5 has for its editor. Not where one searches: TiddlyWiki starts there.
	field() {
		const at = this.active();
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

	/*
	The line with the cursor, whatever the editor is. Null if something is selected, or if the editor does not show its text to anybody.
	{before, after: the text on both sides of the cursor, row: where the line begins, single: there is only this one,
	spot(n): where its nth letter is in its window, put(from, to, text): writes this there, as if it had been typed}
	A field of the page, CodeMirror 5 and CodeMirror 6 have a put(). For any other editor, the app presses the keys that a person would.
	*/
	line() {
		const at = this.field(), old = at && at.closest(".CodeMirror"), root = at && at.closest(".cm-editor");
		if(!at) { return null; }
		if(old && old.CodeMirror) {
			const cm = old.CodeMirror, {line, ch} = cm.getCursor(), text = cm.getLine(line);
			if(cm.somethingSelected() || cm.getOption("readOnly")) { return null; }
			return {before: text.slice(0, ch), after: text.slice(ch), row: line, single: false, spot: n => cm.charCoords({line, ch: n}, "window"),
				put(from, to, text) { cm.replaceRange(text, {line, ch: from}, {line, ch: to}, "+input"); return true; }};
		}
		if(root) {
			const view = this.six(root);
			if(!view || view.state.readOnly || view.state.selection.ranges.length > 1 || !view.state.selection.main.empty) { return null; }
			const {head} = view.state.selection.main, {from: row, text} = view.state.doc.lineAt(head);
			return {before: text.slice(0, head - row), after: text.slice(head - row), row, single: !!root.closest(".tc-editor-codemirror6-input"), spot: n => view.coordsAtPos(row + n),
				put(from, to, text) { view.dispatch({changes: {from: row + from, to: row + to, insert: text}, selection: {anchor: row + from + text.length}, scrollIntoView: true, userEvent: "input.complete"}); return true; }};
		}
		if(typeof at.selectionStart !== "number") { return this.shown(at); }
		const {value, selectionStart: caret} = at, row = value.slice(0, caret).lastIndexOf("\n") + 1, single = at.tagName === "INPUT", box = at.getBoundingClientRect();
		// Some editors have a small field that nobody sees, only to get what is typed
		if(caret !== at.selectionEnd || box.width < 20 || box.height < 8 || at.ownerDocument.defaultView.getComputedStyle(at).opacity === "0") { return null; }
		// A field does not tell where a letter is. So the text is laid out once more in the same way, where nobody sees it.
		const spot = n => {
			const doc = at.ownerDocument, style = doc.defaultView.getComputedStyle(at), copy = doc.createElement("div"), mark = doc.createElement("span");
			for(const name of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "fontVariant", "fontFeatureSettings", "letterSpacing", "wordSpacing", "lineHeight", "textIndent", "textTransform", "textAlign", "direction", "tabSize", "wordBreak", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"]) { copy.style[name] = style[name]; }
			Object.assign(copy.style, {position: "fixed", top: "0", left: "0", visibility: "hidden", boxSizing: "border-box", width: single ? "max-content" : at.clientWidth + "px", whiteSpace: single ? "pre" : "pre-wrap", overflowWrap: "break-word"});
			copy.append(value.slice(0, row + n), mark, value.slice(row + n, row + n + 200) || ".");
			doc.body.appendChild(copy);
			const from = copy.getBoundingClientRect(), there = mark.getBoundingClientRect(), x = box.left + at.clientLeft - at.scrollLeft + there.left - from.left, y = box.top + at.clientTop - at.scrollTop + there.top - from.top;
			copy.remove();
			return single ? {left: x, top: box.top, bottom: box.bottom} : {left: x, top: y, bottom: y + there.height};
		};
		return {before: value.slice(row, caret), after: value.slice(caret).split("\n", 1)[0], row, single, spot,
			put(from, to, text) { at.setSelectionRange(row + from, row + to); return at.ownerDocument.execCommand("insertText", false, text); }};
	},
	// The same for an editor of which we know nothing but what it shows: a part of the page in which one can write
	shown(at) {
		const doc = at.ownerDocument, place = at.getRootNode(), {focusNode, focusOffset, isCollapsed} = (place.getSelection ? place : doc).getSelection();
		if(!focusNode || !isCollapsed || focusNode.nodeType !== 3 || !at.contains(focusNode)) { return null; }
		let block = focusNode.parentElement;
		while(block !== at && /^(?:inline|contents)/.test(doc.defaultView.getComputedStyle(block).display)) { block = block.parentElement; }
		// Its pieces of text, from the last break of the line to the next one
		const walker = doc.createTreeWalker(block, 5, node => node.nodeType === 3 || node.tagName === "BR" ? 1 : 3), pieces = [];
		for(let node, here = false; (node = walker.nextNode());) {
			if(node === focusNode) { here = true; }
			if(node.nodeType === 3) { pieces.push(node); } else if(here) { break; } else { pieces.length = 0; }
		}
		const text = pieces.map(p => p.data).join("").replace(/\u00a0/g, " "), caret = pieces.slice(0, pieces.indexOf(focusNode)).reduce((n, p) => n + p.data.length, focusOffset);
		const spot = n => {
			const range = doc.createRange(), last = n >= text.length;
			let rest = last ? text.length - 1 : n;
			for(const p of pieces) {
				if(rest < p.data.length) { range.setStart(p, rest); range.setEnd(p, rest + 1); break; }
				rest -= p.data.length;
			}
			const {left, right, top, bottom} = range.getBoundingClientRect();
			return {left: last ? right : left, top, bottom};
		};
		return {before: text.slice(0, caret), after: text.slice(caret), row: 0, single: false, spot};
	},
	/*
	And for one that does not even do that: what has been typed in one go, see suggest(). Such editors have the field for it at the cursor.
	Instead of a field, it can have an EditContext. That knows the text around the cursor. What it has after the cursor may be out of date.
	*/
	typed() {
		const at = this.active(), context = at && at.editContext;
		if(context && context.selectionStart !== context.selectionEnd) { return null; }
		const text = context ? context.text.slice(0, context.selectionStart).split("\n").pop() : window[Symbol.for("tiddlydesktop-typed")];
		if(!at || at === document.body || !text || at.type === "password" || at.type === "search") { return null; }
		const {left, top, bottom} = at.getBoundingClientRect();
		return {before: text, after: "", row: 0, single: false, blind: true, spot: () => ({left, top, bottom: Math.min(bottom, top + 24)})};
	},
	// Whether this is an editor that shows what is typed there, and not only has a letter or two until it has dealt with them. It is
	// remembered, because something else may empty it, and then what has been typed there before says nothing about it.
	shows({before}) {
		const SHOWS = Symbol.for("tiddlydesktop-shows"), at = this.active(), last = before.slice(-8);
		if(last.length === 8 && (window[Symbol.for("tiddlydesktop-typed")] || "").endsWith(last)) { at[SHOWS] = true; }
		return !!at[SHOWS];
	},
	/*
	The address of another wiki that somebody is writing, for brain/suggest.js and for the list of what it may become. Null if that is not
	what they are writing. kind: whether it is to become a whole "link", or there is one around it and only the "address" is missing, with
	`closing` after it. start, end: the address in its line. from, to: all that is replaced in the end, also brackets that are there already. x, top, bottom: where it is in the window.
	*/
	address() {
		// The keyboard of a phone likes to begin with a capital letter
		const begins = text => Math.max(-1, ...Array.from(text.matchAll(/tiddlydesktop:|file:\/\/\//gi), m => m.index)), seen = this.line(), line = seen && (begins(seen.before) >= 0 || this.shows(seen)) ? seen : this.typed(), {before, after} = line || {before: ""}, start = begins(before), address = before.slice(start), lead = before.slice(0, Math.max(start, 0));
		if(start < 0 || address.length > 300 || /\w$/.test(lead) || /[\]|<>"]/.test(address) || (/'$/.test(lead) && /'/.test(address))) { return null; }
		const {how} = this.writing(), markdown = how === "markdown", mark = /\[\[(?:([^\]|]*)\|)?$/.exec(lead), whole = /\[(?:ext|img[^[\]]*)\[(?:[^\]|]*\|)?$/i.test(lead);
		if(markdown && /\]\(<?$/.test(lead) && /\)/.test(address)) { return null; }
		const put = {address, how, kind: "link", label: "", closing: "", row: line.row, start, end: before.length, from: start, to: before.length};
		// Nobody knows what follows there. Many editors write the closing brackets by themselves.
		const close = text => { put.kind = "address"; if(!line.blind) { put.closing = text; put.to += after.startsWith(text) ? text.length : 0; } };
		if(line.single) { close(""); } else if(markdown) {
			if(/\]\(<?$/.test(lead)) { close(/<$/.test(lead) ? ">)" : ")"); } else if(/<$/.test(lead)) { close(">"); }
		} else if(whole || (mark && mark[1] !== undefined && how === "classic")) { close("]]"); } else if(mark && line.blind) { close(""); } else if(mark) {
			// In TiddlyWiki 5, such a link leads to a tiddler of the same wiki. So it gets the brackets it needs.
			Object.assign(put, {label: mark[1] || "", from: mark.index, to: before.length + (after.startsWith("]]") ? 2 : 0)});
		} else if(/(?:=\s*["']?|<[<$\w][^>]*)$/.test(lead)) { close(""); }
		const at = this.active(), here = line.spot(before.length), first = line.spot(start) || here, {offsetLeft = 0, offsetTop = 0, scale = 1} = window.visualViewport || {};
		if(!here) { return null; }
		let x = first.left, y = 0;
		for(let win = at.ownerDocument.defaultView; win !== window; win = win.parent) {
			const box = win.frameElement.getBoundingClientRect();
			x += box.left + win.frameElement.clientLeft;
			y += box.top + win.frameElement.clientTop;
		}
		return Object.assign(put, {x: (x - offsetLeft) * scale, top: (here.top + y - offsetTop) * scale, bottom: (here.bottom + y - offsetTop) * scale});
	},
	/*
	Tells the app each time somebody has written on such an address, and when they are somewhere else. It knows then what to show, see view.js.
	The editor may be in a frame, which has events of its own.
	*/
	suggest() {
		const host = window.tiddlydesktop, TYPES = ["keyup", "pointerup", "scroll"], TYPED = Symbol.for("tiddlydesktop-typed");
		let told = "null", timer = null, pause = null;
		const look = () => {
			clearTimeout(timer);
			clearTimeout(pause);
			timer = null;
			settle();
			let at = null;
			try { at = this.address(); } catch(e) { console.error(e); }
			const now = JSON.stringify(at);
			if(now !== told) { told = now; host.writing(at); }
			// The editor may close or move without any event
			if(at) { pause = setTimeout(look, 400); }
		};
		// Once the editor itself has dealt with it
		const soon = () => { if(!timer) { timer = setTimeout(look); } }, moved = () => { if(told !== "null") { soon(); } };
		const inside = frame => { try { if(frame.contentDocument) { listen(frame.contentWindow); } } catch(e) { /* not a page of this wiki */ } };
		const framed = ({target}) => { if(target && target.tagName === "IFRAME") { inside(target); } };
		/*
		What has been typed in one go, for editors that do not show their text. Most get an event for what is to be written. Some only look at
		the keys. An input method writes its word anew each time, so there is what was there `before` it.
		*/
		let key = null, before = "", place = null;
		const type = text => { window[TYPED] = text.slice(-400); }, typed = () => window[TYPED] || "";
		// A key that no event has followed by now: the editor has kept it to itself
		const settle = () => { if(key && !key.counted) { type(key.what === "Backspace" ? typed().slice(0, -1) : typed() + key.what); before = typed(); key.counted = true; } };
		// It tells of its text only itself
		const contexts = new WeakSet(), known = () => {
			const at = this.active(), context = at && at.editContext;
			if(context && !contexts.has(context)) { contexts.add(context); context.addEventListener("textupdate", soon); }
		};
		// TiddlyWiki hands the keys of its framed editor to the page once more, as events with only a few properties. They have been here before.
		const pressed = event => {
			if(!event.isTrusted) { return; }
			known();
			if(event.isComposing || event.key === "Process" || event.key === "Unidentified") { return; }
			const command = (event.ctrlKey || event.metaKey || event.altKey) && !event.getModifierState("AltGraph");
			settle();
			if(!command && (event.key.length === 1 || event.key === "Backspace")) { key = {what: event.key, counted: false}; soon(); } else if(!/^(?:Shift|Control|Alt|AltGraph|Meta|CapsLock|Dead|Escape)$/.test(event.key)) { type(""); }
		};
		const writes = event => {
			if(!event.isTrusted) { return; }
			const same = key && key.what === (event.inputType === "deleteContentBackward" ? "Backspace" : event.data), counted = same && key.counted;
			if(!same) { settle(); }
			key = null;
			// On a slow computer, the event may come when its key has been counted
			if(counted) { return soon(); }
			if(event.inputType === "insertCompositionText") { type(before + (event.data || "")); } else if(event.inputType === "deleteContentBackward") { type(typed().slice(0, -1)); } else if(/^insert(?:Text|FromPaste|FromComposition|ReplacementText)$/.test(event.inputType) && event.data) { type(typed() + event.data); } else { type(""); }
			if(event.inputType !== "insertCompositionText") { before = typed(); }
			soon();
		};
		const begins = () => { before = typed(); }, elsewhere = () => { type(""); };
		// The cursor is where it was when only the window has been left for a while
		const enters = ({target}) => { if(target !== place) { elsewhere(); } place = target; };
		// A frame that is written anew forgets who has been listening. Nobody listens twice.
		function listen(win) {
			for(const [name, f] of [["input", soon], ["keydown", pressed], ["beforeinput", writes], ["compositionstart", begins], ["pointerdown", elsewhere], ["focusin", enters]]) { win.addEventListener(name, f, true); }
			for(const type of TYPES) { win.addEventListener(type, moved, true); }
			win.addEventListener("load", framed, true);
			win.addEventListener("blur", entered);
			for(const frame of win.document.querySelectorAll("iframe")) { inside(frame); }
		}
		function entered() { const at = this.document && this.document.activeElement; if(at && at.tagName === "IFRAME") { inside(at); } }
		listen(window);
		window.addEventListener("resize", moved);
	},
	// The CodeMirror 6 of this part of the page: as it is meant to be found, or else where it keeps itself
	six(root) {
		try { return window.$tw.modules.execute("$:/plugins/tiddlywiki/codemirror-6/lib/codemirror-view.js").EditorView.findFromDOM(root); } catch(e) {
			const at = root.querySelector(".cm-content"), tile = at && (at.cmTile || at.cmView), top = tile && (tile.root || tile.rootView);
			return top ? top.view : null;
		}
	},
	// While the app shows its list, that of the editor would only be in the way: CodeMirror 6 knows an emoji for many a word behind a colon
	quiet(on) {
		const ID = "tiddlydesktop-quiet", at = this.active();
		for(const doc of new Set([document, at ? at.ownerDocument : document])) {
			const old = doc.getElementById(ID);
			if(old) { old.remove(); }
			if(on) { doc.head.appendChild(Object.assign(doc.createElement("style"), {id: ID, textContent: ".cm-tooltip-autocomplete, .CodeMirror-hints, .ace_autocomplete, .suggest-widget { visibility: hidden !important; }"})); }
		}
		// It was about what is a link by now, or about what somebody wants no list for
		const root = !on && at && at.closest(".cm-editor");
		if(root) { try { window.$tw.modules.execute("$:/plugins/tiddlywiki/codemirror-6/lib/codemirror-autocomplete.js").closeCompletion(this.six(root)); } catch(e) { /* it has none */ } }
	},
	// On Android, the app can not write by itself where the cursor is
	insert(text) { const at = this.active(); return !!at && at.ownerDocument.execCommand("insertText", false, text); },
	// The app has written this for an editor that does not show its text. Not all of them tell.
	wrote(text) {
		const TYPED = Symbol.for("tiddlydesktop-typed"), typed = window[TYPED] || "";
		if(!typed.endsWith(text)) { window[TYPED] = typed + text; }
	},
	/*
	Write this in the place of the address, or of the `whole` that is replaced in the end. Only if it is still what the app knows of. Resolves with whether it
	is done, or with {back, ahead}: how many letters before and after the cursor have to go, when only keys can do that.
	*/
	complete(text, known, whole) {
		const now = this.address(), line = now && this.line();
		if(!now || ["address", "row", "start", "from", "to"].some(k => now[k] !== known[k])) { return false; }
		const [from, to] = whole ? [now.from, now.to] : [now.start, now.end];
		return line && line.put ? line.put(from, to, text) : {back: now.end - from, ahead: to - now.end};
	},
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
