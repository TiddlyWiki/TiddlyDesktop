/*
How a window shows its page: larger or smaller, and the bar that finds text in it. The same for wikis, for what they open in windows
of their own, and for the windows of TiddlyDesktop itself.
*/
"use strict";
const {BrowserWindow, WebContentsView} = require("electron"), path = require("path"), askPage = require("./ask-page");
const STEPS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500], SPACE = 10, FIND = {width: 380, height: 66}, SIZE = {width: 236, height: 66};

module.exports = state => {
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

	// ---- The bar in the upper right corner ----

	function barOf(win) {
		if(!win || win.isDestroyed()) { return null; }
		if(bars.has(win)) { return bars.get(win); }
		const {webContents: page} = win, view = new WebContentsView({webPreferences: {sandbox: true, preload: path.join(__dirname, "shim", "bar-preload.js")}}), inside = view.webContents;
		let finding = false, timer = null, text = "", ended = false;
		const send = (...args) => { if(!inside.isDestroyed()) { inside.send("bar", ...args); } }, loaded = new Promise(done => inside.once("did-finish-load", done));
		const place = () => {
			const {width} = win.getContentBounds(), size = finding ? FIND : SIZE, w = Math.min(size.width, width);
			view.setBounds({x: width - w - Math.min(SPACE, width - w), y: 0, width: w, height: size.height});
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
				if(finding && step) { return search(text || last, step > 0, false); }
				if(!finding) {
					finding = true;
					place();
					page.on("found-in-page", found);
					// What is selected is most likely what is looked for
					const selected = step ? "" : await askPage(page, "String(window.getSelection())").catch(() => "");
					await loaded;
					if(ended) { return; }
					if(selected.trim() && !/\n/.test(selected.trim()) && selected.length < 200) { last = selected.trim(); }
					send("find", last);
					if(last) { search(last, step !== -1, true); }
				} else { send("find", text); }
				inside.focus();
			},
			async size(percent) {
				// While something is being looked for, the page itself shows its size
				if(finding) { return; }
				await loaded;
				if(ended || finding) { return; }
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
					if(finding) { page.stopFindInPage("keepSelection"); page.focus(); }
				}
				if(!inside.isDestroyed()) { inside.close(); }
			},
			view
		};
		bars.set(win, bar);
		inside.ipc.on("bar", (event, action, value) => {
			if(action === "search") { search(String(value), true, true); }
			if(action === "next") { search(text, value > 0, false); }
			if(action === "zoom") { zoom(page, value); }
			if(action === "hold" && !finding) { clearTimeout(timer); }
			if(action === "leave" && !finding) { bar.leave(900); }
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

	return {attach, zoom, find, factor: key => percent(key) / 100, bars};
};
