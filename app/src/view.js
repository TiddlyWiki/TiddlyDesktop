/*
How a window shows its page: larger or smaller, and the bar that finds text in it, or a tiddler in another wiki to link to. And the
list of what the address of another wiki may become, while somebody writes it. The same for wikis, for what they open in windows of their own, and for the windows of TiddlyDesktop itself.
*/
"use strict";
const {BrowserWindow, WebContentsView, clipboard} = require("electron"), path = require("path"), askPage = require("./ask-page"), texts = require("./brain/texts");
const STEPS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500], SPACE = 10, FIND = {width: 380, height: 66}, SIZE = {width: 236, height: 66}, LINK = {width: 540, height: 66}, LIST = {width: 440, height: 300}, EDGE = {top: 6, side: 8, bottom: 14},
	WORDS = ["Find", "Previous", "Next", "Close", "Count", "NotFound", "Smaller", "Larger", "Reset", "Link", "Tiddlers", "WikiItself", "NoTiddler", "NoCursor", "Copied"], KEYS = {ArrowDown: "down", ArrowUp: "up", Enter: "choose", Tab: "choose", Escape: "close"};

// linking: {writing(contents), search(query, key, writing), type(contents, link, writing), suggest(at, key, all), quiet(contents, on), complete(contents, link, at, whole)}, see shell.js
module.exports = (state, linking) => {
	const pages = new Map(), // webContents -> whose page it is: the address of a wiki, or "backstage"
		bars = new Map(), // window -> its bar
		written = new WeakMap(); // webContents -> the address that somebody is writing there: {at, n: how many there were, left: where nobody wants a list, done: what has been chosen, busy: it is just being written}
	let last = "";

	// ---- Size ----

	const percent = key => { const z = state.data.zoom[key]; return z >= STEPS[0] && z <= STEPS[STEPS.length - 1] ? z : 100; };
	// Two fingers on a touchpad or a screen enlarge the page as in a browser, without rearranging it
	const pinch = (contents, most = 5) => contents.setVisualZoomLevelLimits(1, most).catch(() => { /* the page has gone */ });

	function attach(contents, key) {
		const apply = () => { contents.setZoomFactor(percent(key) / 100); pinch(contents); };
		pages.set(contents, key);
		contents.once("destroyed", () => pages.delete(contents));
		contents.on("did-navigate", apply);
		contents.on("dom-ready", apply);
		contents.on("zoom-changed", (event, direction) => zoom(contents, direction === "in" ? 1 : -1));
		contents.on("did-start-navigation", event => { if(event.isMainFrame && !event.isSameDocument) { const bar = bars.get(BrowserWindow.fromWebContents(contents)); if(bar) { bar.close(); } } });
		contents.on("before-input-event", (event, input) => {
			const bar = bars.get(BrowserWindow.fromWebContents(contents));
			if(bar && bar.suggests() && input.type === "keyDown" && KEYS[input.key] && !input.isComposing && !input.control && !input.alt && !input.meta && !input.shift) {
				event.preventDefault();
				bar.key(KEYS[input.key]);
			}
		});
		// Into another window or program. But not when it is the list that gets a click.
		contents.on("blur", () => setTimeout(() => {
			const bar = !contents.isDestroyed() && !contents.isFocused() && bars.get(BrowserWindow.fromWebContents(contents));
			if(bar && bar.suggests() && !bar.view.webContents.isFocused()) { bar.close(); }
		}, 250));
		apply();
	}

	/*
	Somebody writes the address of another wiki at this place, see page-tasks.js. null: not any more. The list is there only as long as
	there is something to choose.
	*/
	async function suggest(contents, at, again) {
		const now = written.get(contents) || {n: 0, left: null, done: null, busy: false}, bar = () => { const b = bars.get(BrowserWindow.fromWebContents(contents)); return b && b.suggests() ? b : null; };
		const n = ++now.n, where = at && at.row + ":" + at.start, same = now.at && at && now.at.address === at.address && now.at.row === at.row && now.at.start === at.start;
		written.set(contents, Object.assign(now, {at}));
		if(now.busy) { return; }
		if(!at || now.left !== where) { now.left = null; }
		if(!at || now.done !== at.address) { now.done = null; }
		if(!at || now.left || now.done) { if(bar()) { bar().close(); } return; }
		if(same && bar() && !again) { return bar().moved(at); }
		const late = () => n !== now.n || contents.isDestroyed(), show = found => barOf(BrowserWindow.fromWebContents(contents)).suggest(at, found);
		let found = await linking.suggest(at, pages.get(contents), false);
		if(late()) { return; }
		if(found.hits.length) { show(found); }
		if(found.more) {
			// Not for each letter of somebody who writes on
			await new Promise(done => setTimeout(done, 120));
			if(late()) { return; }
			found = await linking.suggest(at, pages.get(contents), true);
			if(late() || now.busy) { return; }
			if(found.hits.length) { show(found); }
		}
		if(!found.hits.length && bar()) { bar().nothing(); }
	}

	// step: 1 larger, -1 smaller, 0 as it was made
	async function zoom(contents, step) {
		const key = pages.get(contents), now = percent(key), next = step ? (step > 0 ? STEPS.find(s => s > now) : STEPS.findLast(s => s < now)) || now : 100;
		if(!key) { return; }
		const {[key]: old, ...others} = state.data.zoom;
		state.set("zoom", next === 100 ? others : Object.assign(others, {[key]: next}));
		for(const [page, whose] of pages) { if(whose === key) { page.setZoomFactor(next / 100); } }
		const bar = barOf(BrowserWindow.fromWebContents(contents));
		if(bar) { bar.size(next); }
		if(!step) {
			await pinch(contents, 1);
			pinch(contents);
		}
	}

	// ---- The bar in the upper right corner, or in the middle when it is about a link ----

	function barOf(win) {
		if(!win || win.isDestroyed()) { return null; }
		if(bars.has(win)) { return bars.get(win); }
		const {webContents: page} = win, view = new WebContentsView({webPreferences: {sandbox: true, preload: path.join(__dirname, "shim", "bar-preload.js")}}), inside = view.webContents;
		// What it is there for: "size", "find", "link", "suggest", or "done" when a link has been chosen
		let mode = "size", timer = null, text = "", ended = false, height = LINK.height, writing = null, asked = 0, list = null, wanted = false, there = false;
		const send = (...args) => { if(!inside.isDestroyed()) { inside.send("bar", ...args); } }, loaded = new Promise(done => inside.once("did-finish-load", done)).then(() => {
			// Not before: a page that is loading takes the cursor away from whoever is writing in the window
			if(!ended && !win.isDestroyed()) { win.contentView.addChildView(view); there = true; place(); }
			send("speak", texts.now.tag, texts.now.direction, Object.fromEntries(WORDS.map(word => [word, texts.say("Bar/" + word)])));
		});
		const place = () => {
			const bounds = win.getContentBounds(), {width} = bounds;
			if(mode === "suggest" || (mode === "done" && list)) {
				// Below the line, or above it where there is more room
				const {x, top, bottom, room, below} = spot(), w = Math.min(LIST.width, width), h = Math.min(height, room);
				return view.setBounds({x: Math.round(Math.max(0, Math.min(x - EDGE.side, width - w))), y: Math.round(Math.max(0, Math.min(below ? bottom - EDGE.top + 3 : top - h + EDGE.bottom - 3, bounds.height - h))), width: w, height: h});
			}
			const size = mode === "find" ? FIND : mode === "size" ? SIZE : LINK, w = Math.min(size.width, width);
			view.setBounds({x: size === LINK ? Math.round((width - w) / 2) : width - w - Math.min(SPACE, width - w), y: 0, width: w, height: size === LINK ? Math.min(height, bounds.height) : size.height});
		};
		const spot = () => {
			const factor = page.getZoomFactor(), {height: all} = win.getContentBounds(), [x, top, bottom] = [list.at.x, list.at.top, list.at.bottom].map(n => n * factor), under = all - bottom + EDGE.top, over = top + EDGE.bottom, below = under >= 190 || under >= over;
			return {x, top, bottom, below, room: Math.round(Math.max(80, Math.min(LIST.height, below ? under : over)))};
		};
		const found = (event, r) => send("found", r.matches ? r.activeMatchOrdinal : 0, r.matches);
		const search = (wanted, forward, fresh) => {
			last = text = wanted;
			if(!text) { page.stopFindInPage("clearSelection"); return send("found", 0, null); }
			page.findInPage(text, {forward, findNext: fresh});
		};
		const bar = {
			async find(step) {
				clearTimeout(timer);
				if(mode === "find" && step) { return search(text || last, step > 0, false); }
				if(mode !== "find") {
					mode = "find";
					place();
					page.on("found-in-page", found);
					// What is selected is most likely what is looked for
					const selected = step ? "" : await askPage(page, "String(window.getSelection())").catch(() => "");
					await loaded;
					if(ended || mode !== "find") { return; }
					if(selected.trim() && !/\n/.test(selected.trim()) && selected.length < 200) { last = selected.trim(); }
					send("find", last);
					if(last) { search(last, step !== -1, true); }
				} else { send("find", text); }
				inside.focus();
			},
			// Look for a tiddler in the other wikis, and write a link to it at the cursor
			async link() {
				clearTimeout(timer);
				if(mode === "find") { page.off("found-in-page", found); page.stopFindInPage("keepSelection"); }
				if(mode !== "link") {
					mode = "link";
					height = LINK.height;
					place();
					writing = await linking.writing(page);
					await loaded;
					if(ended || mode !== "link") { return; }
					send("link", writing.selected, writing.field);
				}
				inside.focus();
			},
			/*
			The list below an address that somebody writes in the page. The page keeps the cursor, so the keys for the list come from there.
			found: {hits, encrypted}, see brain/suggest.js
			*/
			suggests: () => mode === "suggest",
			async suggest(at, offer) {
				clearTimeout(timer);
				// Somebody looks for a link in another way, or one is just being written
				if(mode === "link" || mode === "done") { return; }
				if(mode === "find") { page.off("found-in-page", found); page.stopFindInPage("keepSelection"); }
				const first = mode !== "suggest";
				mode = "suggest";
				if(first) { height = 1; linking.quiet(page, true); }
				// The same with more at its end: what has been chosen so far stays
				const more = !!list && list.at.address === at.address && list.shown;
				list = {at, found: offer, shown: more};
				if(wanted) { return choose(offer.hits[0]); }
				place();
				await loaded;
				if(ended || mode !== "suggest" || list.found !== offer) { return; }
				send("suggest", offer.hits, offer.encrypted ? texts.say("Make/Encrypted") : "", spot().room, more);
				list.shown = true;
			},
			moved(at) { list.at = at; place(); },
			// Nothing leads on from here. If Enter came first, it was meant for the text.
			nothing() {
				const again = wanted;
				bar.close();
				if(again) { for(const type of ["keyDown", "char", "keyUp"]) { page.sendInputEvent({type, keyCode: "Enter"}); } }
			},
			key(what) {
				const now = written.get(page);
				if(what === "close") { now.left = list.at.row + ":" + list.at.start; return bar.close(); }
				// What has been written since this list was made has another one in a moment
				if(what === "choose" && (!list.shown || now.at.address !== list.at.address)) { wanted = true; return; }
				send(what);
			},
			async size(percent) {
				// While something is being looked for, the page itself shows its size
				if(mode !== "size") { return; }
				await loaded;
				if(ended || mode !== "size") { return; }
				send("size", percent);
				bar.leave(1800);
			},
			leave(ms) { clearTimeout(timer); timer = setTimeout(bar.close, ms); },
			close() {
				if(ended) { return; }
				ended = true;
				clearTimeout(timer);
				bars.delete(win);
				if(list && !page.isDestroyed()) { linking.quiet(page, false); }
				win.off("resize", place);
				if(there && !win.isDestroyed()) { win.contentView.removeChildView(view); }
				if(!page.isDestroyed()) {
					page.off("found-in-page", found);
					if(mode === "find") { page.stopFindInPage("keepSelection"); }
					// Not when it goes by itself: the user may be in another window by then, and this one would come to the front
					if(mode === "find" || mode === "link") { page.focus(); }
				}
				if(!inside.isDestroyed()) { inside.close(); }
			},
			view
		};
		async function choose({link, whole}) {
			const {at} = list, now = written.get(page);
			mode = "done";
			wanted = false;
			now.busy = true;
			const well = await linking.complete(page, link, at, whole);
			now.busy = false;
			if(well) { now.done = link; return bar.close(); }
			// Somebody has gone on writing. It is for the list of what is there by now.
			if(!ended) { mode = "suggest"; wanted = true; suggest(page, now.at, true); }
		}
		async function look(query) {
			const n = ++asked, hits = query.trim() ? await linking.search(query, pages.get(page), writing) : [];
			if(!ended && mode === "link" && n === asked) { send("hits", hits, !!query.trim()); }
		}
		async function pick(link) {
			// Only once, also when it was a double click
			mode = "done";
			if(writing.field && await linking.type(page, link, writing)) { return bar.close(); }
			if(ended) { return; }
			clipboard.writeText(link);
			send("copied");
			page.focus();
			bar.leave(2200);
		}
		bars.set(win, bar);
		inside.ipc.on("bar", (event, action, value) => {
			if(action === "search") { search(String(value), true, true); }
			if(action === "next") { search(text, value > 0, false); }
			if(action === "zoom") { zoom(page, value); }
			if(action === "look" && mode === "link") { look(String(value)); }
			if(action === "pick" && mode === "link") { pick(String(value)); }
			if(action === "pick" && mode === "suggest" && list.found.hits[value]) { choose(list.found.hits[value]); }
			if(action === "back" && mode === "suggest") { page.focus(); }
			if(action === "height" && value > 0) { height = Math.ceil(value); place(); }
			if(action === "hold" && mode === "size") { clearTimeout(timer); }
			if(action === "leave" && mode === "size") { bar.leave(900); }
			if(action === "close") { bar.close(); }
		});
		inside.setWindowOpenHandler(() => ({action: "deny"}));
		view.setBackgroundColor("#00000000");
		place();
		win.on("resize", place);
		win.once("closed", bar.close);
		inside.loadFile(path.join(__dirname, "shim", "bar.html"));
		return bar;
	}
	function find(win, step = 0) {
		const bar = barOf(win);
		return bar && bar.find(step);
	}

	function link(win) {
		const bar = barOf(win);
		return bar && bar.link();
	}

	return {attach, zoom, find, link, suggest, factor: key => percent(key) / 100, bars};
};
