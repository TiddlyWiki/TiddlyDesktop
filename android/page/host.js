/*
Runs first in every page. The page scripts of the desktop version run here as they are, so this gives them the
few parts of Electron and Node they use, on top of the bridge to the Kotlin side.

`config` is filled in for each page: {token, role: "wiki" | "list" | "backstage", kind, data, first}, where first is the language for the
very first start. The token stays in this
closure. Android offers the bridge to every frame, also to foreign ones inside a wiki, and only the token opens it.
*/
/* global window, document, location, config, modules */
"use strict";
const bridge = window.TDBridge, {token, role} = config, scripts = document.currentScript;
const call = (channel, ...args) => JSON.parse(bridge.call(token, channel, JSON.stringify(args)));
const nativePrompt = window.prompt.bind(window), nativeOpen = window.open.bind(window), listeners = {}, waiting = new Map();
let counter = 0, downloading = "";

// Where the Kotlin side answers null, Android says undefined
const some = value => value === undefined ? null : value;

// What the Kotlin side calls
Object.defineProperty(window, "__td", {value: Object.freeze({
	receive(key, channel, ...args) { if(key === token && listeners[channel]) { listeners[channel]({}, ...args); } },
	answer(key, id, value) { if(key === token && waiting.has(id)) { waiting.get(id)(value); waiting.delete(id); } },
	// The app wants to close this wiki. Unlike a program on the desktop, it can not wait for a promise.
	leave(key) { if(key === token) { load("finish-syncing")().then(() => call("synced")); } },
	download: () => downloading,
	// Something the app does inside the wiki, see page-tasks.js
	task(key, name, args) { return key === token ? some(load("page-tasks")[name](...args)) : null; }
})});

const path = {
	sep: "/",
	basename: (p, ext) => { const b = p.replace(/\/+$/, "").split("/").pop(); return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b; },
	join: (...parts) => parts.join("/").replace(/\/+/g, "/")
};
const synchronous = {
	// Text goes over as it is: a wiki can be many megabytes long
	"wiki-save": (claimed, text) => { const problem = some(bridge.save(token, some(claimed), text)); return problem === null ? true : problem; },
	"wiki-load": file => some(bridge.load(token, file)),
	"wiki-prompt": (message, value) => nativePrompt(message, value)
};
const provided = {
	path,
	// The only files these scripts touch are the pictures of the wiki list
	fs: {
		readFileSync: file => { const text = some(bridge.ghost(token, path.basename(file))); if(text === null) { throw new Error("ENOENT " + file); } return text; },
		writeFile: (file, text, done) => { bridge.saveGhost(token, text); done(null); },
		rename: (from, to, done) => done(null)
	},
	electron: {
		contextBridge: {exposeInMainWorld: (name, api) => { window[name] = Object.freeze(api); }},
		webFrame: {executeJavaScript: code => (0, eval)(code)},
		// The last one: is TiddlyWiki about to refer to the file, instead of taking it in?
		webUtils: {getPathForFile: file => call("path-of", file.name, file.size, !!(window.$tw && window.$tw.wiki && window.$tw.wiki.getTiddlerText && window.$tw.wiki.getTiddlerText("$:/config/ExternalAttachments/Enable") === "yes")) || ""},
		ipcRenderer: {
			on: (channel, listener) => { listeners[channel] = listener; },
			// Android counts in the pixels of the screen, so it has to know how many of ours that is
			send: (channel, ...args) => { call(channel, ...(channel === "wiki-writing" && args[0] ? [Object.assign({wide: window.innerWidth}, args[0])] : args)); },
			sendSync: (channel, ...args) => (synchronous[channel] || ((...a) => call(channel, ...a)))(...args),
			invoke: (channel, ...args) => new Promise(done => { waiting.set(++counter, done); call(channel, counter, ...args); })
		}
	}
};
const process = {platform: "android", argv: ["--td-data=" + config.data, "--td-kind=" + config.kind, "--td-first=" + config.first]}, loaded = {};
function load(name) {
	const base = name.split("/").pop();
	if(provided[base]) { return provided[base]; }
	if(!loaded[base]) {
		const module = loaded[base] = {exports: {}};
		modules[base](load, module, module.exports, process, "/app/backstage");
	}
	return loaded[base].exports;
}

/*
Android lets the app answer a page's requests itself, so a folder wiki needs no port. But it does not show the app
what a request carries. So that goes over the bridge first, and the request names it in a header.
*/
function carryBodies() {
	const own = url => new URL(url, location.href).origin === location.origin, HEADER = "x-td-body",
		stash = body => {
			if(typeof body === "string") { return some(bridge.stash(token, body, false)); }
			if(body instanceof window.URLSearchParams) { return some(bridge.stash(token, body.toString(), false)); }
			const bytes = body instanceof ArrayBuffer ? new Uint8Array(body) : ArrayBuffer.isView(body) ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength) : null;
			if(!bytes) { return null; }
			let text = "";
			for(let i = 0; i < bytes.length; i += 32768) { text += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768)); }
			return some(bridge.stash(token, window.btoa(text), true));
		};
	const {open, send} = window.XMLHttpRequest.prototype, targets = new WeakMap();
	window.XMLHttpRequest.prototype.open = function(method, url) { targets.set(this, url); return open.apply(this, arguments); };
	window.XMLHttpRequest.prototype.send = function(body) {
		const id = body !== undefined && body !== null && own(targets.get(this)) ? stash(body) : null;
		if(id !== null) { this.setRequestHeader(HEADER, id); }
		return send.apply(this, arguments);
	};
	const fetch = window.fetch;
	window.fetch = function(resource, init) {
		const id = init && init.body && typeof resource === "string" && own(resource) ? stash(init.body) : null;
		if(id === null) { return fetch.apply(window, arguments); }
		const headers = new window.Headers(init.headers);
		headers.set(HEADER, id);
		return fetch.call(window, resource, Object.assign({}, init, {headers}));
	};
}

// Android tells the app that a page wants another window, but not which one, so say it beforehand
const known = new WeakSet();
let windows = 0;
window.open = function(url, name) {
	const number = ++windows;
	call("window-name", String(name || ""), number);
	// The app can not answer for a new window's first address, so it loads this one itself a moment later
	const opened = role === "list" && name === "backstage" ? nativeOpen("", name) : nativeOpen.apply(window, arguments);
	// TiddlyWiki prints the window in which its button is. A window that is open already comes back here a second time.
	try {
		if(opened && !known.has(opened)) {
			known.add(opened);
			// For a moment the new window belongs to nobody. When a page puts a video into it by then, this ends the whole app. The backstage gets nothing from here, and the start does not wait for it.
			if(role !== "list" || name !== "backstage") { call("window-taken"); }
			const close = opened.close;
			opened.print = () => { call("print", number); };
			// Android does not notice when a window is closed before it is on the screen
			opened.close = () => { call("close-window", number); close.call(opened); };
		}
	} catch(e) { /* a page from elsewhere */ }
	return opened;
};
window.print = () => { call("print", 0); };

if(role === "list") { document.addEventListener("DOMContentLoaded", () => load("wiki-list")); }

if(role === "backstage") {
	carryBodies();
	// TiddlyWiki is in the page that follows. Load it, but let us finish setting up before it boots.
	const $tw = window.$tw = {boot: {suppressBoot: true}};
	document.addEventListener("DOMContentLoaded", () => {
		// The plugin's handlers ask for these two when they start, but use nothing in them
		for(const name of ["fs", "path"]) { $tw.modules.define(name, "library", {}); }
		load("interface")({$tw, data: config.data, isFolder: p => call("is-folder", p),
			// The server has put all languages into the wiki, and the one that is chosen is filled in
			languages: {load: (name, whole) => call("a-language", name, whole)}});
		$tw.boot.boot();
	});
}

/*
Two fingers make a page larger, but older templates and some themes forbid it. That was meant for the size a page begins with, and
whoever can not read it has no other way.
*/
function allowPinch() {
	const free = meta => {
		const parts = meta.content.split(/\s*[,;]\s*/), kept = parts.filter(p => p && !/^(?:user-scalable|(?:maximum|minimum)-scale)\s*=/i.test(p));
		if(kept.length < parts.length) { meta.content = kept.join(", "); }
	}, look = () => { for(const meta of document.querySelectorAll("meta[name=viewport i]")) { free(meta); } };
	new window.MutationObserver(look).observe(document, {childList: true, subtree: true, attributes: true, attributeFilter: ["content"]});
	look();
}

/*
The whole screen for the whole page, as TiddlyWiki's button asks for it. Android would draw the page in a second view for that, one that
knows nothing of our panel, of our menu for a selected text or of the place where a link has to go. So the page stays where it
is, and the app takes the bars away around it. A single element, such as a video, still gets Android's own.
*/
function wholeScreen() {
	const element = window.Element.prototype, doc = window.Document.prototype, own = {request: element.requestFullscreen, exit: doc.exitFullscreen, which: Object.getOwnPropertyDescriptor(doc, "fullscreenElement").get},
		alone = () => own.which.call(document), told = [];
	let wanted = null, whole = null;
	const say = (name, where) => { for(const prefix of ["", "webkit"]) { (where.isConnected ? where : document).dispatchEvent(new window.Event(prefix + name, {bubbles: true, composed: true})); } },
		ask = yes => new Promise(done => { told.push(done); call("whole-screen", yes); });
	listeners["whole-screen"] = (event, yes) => {
		const before = whole;
		whole = yes ? wanted : null;
		if(whole !== before) { say("fullscreenchange", whole || before); }
		for(const done of told.splice(0)) { done(); }
	};
	const request = function() {
		if(this !== document.documentElement && this !== document.body || alone()) { return own.request.apply(this, arguments); }
		// As everywhere, only when somebody has tapped or typed something
		if(navigator.userActivation && !navigator.userActivation.isActive) { say("fullscreenerror", this); return Promise.reject(new TypeError("Permissions check failed")); }
		wanted = this;
		return ask(true);
	}, exit = function() { return this !== document || alone() || !whole ? own.exit.apply(this, arguments) : ask(false); },
	// The old names give no promise
	silent = f => function() { const promise = f.apply(this, arguments); if(promise) { promise.catch(() => {}); } }, which = function() { return own.which.call(this) || (this === document ? whole : null); };
	const method = (on, name, value) => Object.defineProperty(on, name, {value, writable: true, enumerable: true, configurable: true}), getter = (name, get) => Object.defineProperty(doc, name, {get, set() {}, enumerable: true, configurable: true});
	method(element, "requestFullscreen", request);
	method(doc, "exitFullscreen", exit);
	for(const name of ["webkitRequestFullscreen", "webkitRequestFullScreen"]) { method(element, name, silent(request)); }
	for(const name of ["webkitExitFullscreen", "webkitCancelFullScreen"]) { method(doc, name, silent(exit)); }
	for(const name of ["fullscreenElement", "webkitFullscreenElement", "webkitCurrentFullScreenElement"]) { getter(name, which); }
	for(const name of ["fullscreen", "webkitIsFullScreen"]) { getter(name, function() { return !!which.call(this); }); }
}

/*
Of what a page puts into a drag, Android hands back the plain text only, even within the page. TiddlyWiki then takes the text for the name of a
tiddler, but there it is a list, "[[Two words]]". So a page gets back here what it has put in itself, as it does on the desktop: when something is dropped.
*/
function keepDragged() {
	const {setData, getData, clearData} = window.DataTransfer.prototype, kind = type => (k => k === "text" ? "text/plain" : k === "url" ? "text/uri-list" : k)(String(type).toLowerCase());
	let own = null, dropped = false;
	window.addEventListener("dragstart", () => { own = new Map(); }, true);
	window.addEventListener("dragend", () => { own = null; }, true);
	window.addEventListener("drop", () => { dropped = true; setTimeout(() => { dropped = false; }); }, true);
	window.DataTransfer.prototype.setData = function(type, data) { if(own) { own.set(kind(type), String(data)); } return setData.apply(this, arguments); };
	window.DataTransfer.prototype.clearData = function(type) { if(own) { if(arguments.length) { own.delete(kind(type)); } else { own.clear(); } } return clearData.apply(this, arguments); };
	window.DataTransfer.prototype.getData = function(type) {
		const given = getData.apply(this, arguments);
		// The end of an earlier drag may have been missed, so the text has to be the same
		return given === "" && dropped && own && own.has(kind(type)) && getData.call(this, "text/plain") === (own.get("text/plain") || "") ? own.get(kind(type)) : given;
	};
}
keepDragged();

if(role === "wiki") {
	allowPinch();
	wholeScreen();
	if(config.kind === "folder") { carryBodies(); }
	load("preload");
	document.addEventListener("DOMContentLoaded", () => {
		if(config.kind !== "folder") { load("page-tasks").unsaved("watch"); load("page-tasks").unlock(); } else { load("page-tasks").attach(); }
		load("page-tasks").icon();
		load("page-tasks").suggest();
	});
	// Android reports a download without the name the page has given it
	const note = link => { if(link && link.hasAttribute("download")) { downloading = link.getAttribute("download"); } }, click = window.HTMLAnchorElement.prototype.click;
	document.addEventListener("click", event => note(event.target.closest && event.target.closest("a")), true);
	window.HTMLAnchorElement.prototype.click = function() { note(this); return click.apply(this, arguments); };
}

// The colour at the top of the page, for the space behind the clock
function reportColour() {
	let e = document.elementFromPoint(window.innerWidth / 2, 1);
	for(; e; e = e.parentElement) {
		const c = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(window.getComputedStyle(e).backgroundColor);
		if(c && (c[4] === undefined || +c[4] === 1)) { return call("colour", (0xff000000 | c[1] << 16 | c[2] << 8 | c[3]) | 0); }
	}
}
if(role !== "backstage") {
	window.addEventListener("load", () => { for(const wait of [0, 400, 2000]) { setTimeout(reportColour, wait); } });
	document.addEventListener("visibilitychange", () => setTimeout(reportColour, 200));
}
if(scripts) { scripts.remove(); }
