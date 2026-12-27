/*
How a window shows its page: larger or smaller, and the bar that finds text in it, or a tiddler in another wiki to link to. The same for
wikis, for what they open in windows of their own, and for the windows of TiddlyDesktop itself.
*/
"use strict";
const {BrowserWindow, WebContentsView, clipboard} = require("electron"), path = require("path"), askPage = require("./ask-page"), texts = require("./brain/texts");
const STEPS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500], SPACE = 10, FIND = {width: 380, height: 66}, SIZE = {width: 236, height: 66}, LINK = {width: 540, height: 66},
	WORDS = ["Find", "Previous", "Next", "Close", "Count", "NotFound", "Smaller", "Larger", "Reset", "Link", "Tiddlers", "WikiItself", "NoTiddler", "NoCursor", "Copied"];

// linking: {writing(contents), search(query, key, writing), type(contents, link, writing)}, see shell.js
module.exports = (state, linking) => {
	const pages = new Map(), // webContents -> whose page it is: the address of a wiki, or "backstage"
		bars = new Map(); // window -> its bar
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
		apply();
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
		// What it is there for: "size", "find", "link", or "done" when a link has been chosen
		let mode = "size", timer = null, text = "", ended = false, height = LINK.height, writing = null, asked = 0;
		const send = (...args) => { if(!inside.isDestroyed()) { inside.send("bar", ...args); } }, loaded = new Promise(done => inside.once("did-finish-load", done)).then(() => send("speak", texts.now.tag, texts.now.direction, Object.fromEntries(WORDS.map(word => [word, texts.say("Bar/" + word)]))));
		const place = () => {
			const bounds = win.getContentBounds(), {width} = bounds, size = mode === "find" ? FIND : mode === "size" ? SIZE : LINK, w = Math.min(size.width, width);
			view.setBounds({x: size === LINK ? Math.round((width - w) / 2) : width - w - Math.min(SPACE, width - w), y: 0, width: w, height: size === LINK ? Math.min(height, bounds.height) : size.height});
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
				win.off("resize", place);
				if(!win.isDestroyed()) { win.contentView.removeChildView(view); }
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
			if(action === "height" && value > 0) { height = Math.ceil(value); place(); }
			if(action === "hold" && mode === "size") { clearTimeout(timer); }
			if(action === "leave" && mode === "size") { bar.leave(900); }
			if(action === "close") { bar.close(); }
		});
		inside.setWindowOpenHandler(() => ({action: "deny"}));
		view.setBackgroundColor("#00000000");
		win.contentView.addChildView(view);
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

	return {attach, zoom, find, link, factor: key => percent(key) / 100, bars};
};
