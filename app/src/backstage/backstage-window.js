/*
A window that shows one tiddler of the backstage wiki: the wiki list, the settings, the help.
The widgets run in the backstage window; only their DOM lives over there.
*/
/* global window */
"use strict";
const {ipcRenderer, webUtils} = require("electron"), fs = require("fs"), path = require("path");
const LIST = "WikiListWindow";
let $tw, data, send, language, sheet = null, asked = null;

// NW.js put the path of a picked or dropped file on the File object, and plugins rely on it. Electron only has a function.
function addFilePath(win) {
	Object.defineProperty(win.File.prototype, "path", {configurable: true, enumerable: true, get() { return webUtils.getPathForFile(this); }});
}

/*
TiddlyWiki's browse widget can ask for "save as" and for a folder with two attributes only NW.js knows.
Show those dialogs ourselves and answer the way NW.js did, with a file that has a path.
*/
async function onFileInput(event) {
	const input = event.target.closest && event.target.closest("input[type=file]");
	if(!input) { return; }
	const saveAs = input.getAttribute("nwsaveas");
	if(saveAs === null && !input.hasAttribute("nwdirectory")) {
		// Without this, picking the same file a second time would do nothing
		input.value = "";
		// The click has also closed the menu the field was in. Unless somebody holds on to the field, the browser may clear it away
		// while the user is still looking for the file, and the answer gets lost.
		asked = input;
		// Other systems open their dialog where one was last, see pick.js
		const win = input.ownerDocument.defaultView;
		if(process.platform !== "linux" || input.webkitdirectory || win.tdAsked) { return; }
		event.preventDefault();
		win.tdAsked = input;
		try { await ipcRenderer.invoke("pick", win === window ? "backstage" : win.name || "backstage://" + LIST, input.accept, input.multiple); } finally { win.tdAsked = null; }
		return;
	}
	event.preventDefault();
	const chosen = await ipcRenderer.invoke("desktop-choose", {saveAs, accept: input.getAttribute("accept")});
	if(!chosen) { return; }
	Object.defineProperty(input, "files", {configurable: true, value: [{path: chosen, name: path.basename(chosen)}]});
	input.dispatchEvent(new window.Event("change"));
	delete input.files;
}

function onLink(event) {
	const link = event.target.closest && event.target.closest("a");
	if(!link) { return; }
	const href = typeof link.href === "string" ? link.href : link.href.baseVal, bare = url => url.split("#")[0];
	if(!href || href.startsWith("#") || /^(?:javascript|blob|data):/i.test(href) || bare(href) === bare(link.baseURI)) { return; }
	event.preventDefault();
	event.stopPropagation();
	send("external", href);
}

/*
Rows of the wiki list can be dragged into another order, and TiddlyWiki's droppable widget around them
swallows files that land on a row. Hand those to the droplink widget around the whole page, which takes files.
*/
function onDrop(event) {
	const {target, dataTransfer} = event, link = target.closest && target.closest(".tc-droplink");
	if(!link || !target.closest(".tc-droppable") || !dataTransfer.files.length || /^(?:INPUT|TEXTAREA)$/.test(target.tagName)) { return; }
	event.preventDefault();
	event.stopPropagation();
	const again = (type, to, bubbles) => to.dispatchEvent(new window.DragEvent(type, {bubbles, cancelable: true, dataTransfer}));
	again("dragleave", target, true);
	again("drop", link, false);
}

// Everything a window needs that shows part of the backstage wiki, the backstage window included
function dress(win) {
	addFilePath(win);
	win.document.addEventListener("click", onFileInput, true);
	win.document.addEventListener("click", onLink);
	win.document.addEventListener("drop", onDrop, true);
}

// One rendering of the stylesheet serves every window
function stylesheet() {
	if(!sheet) {
		const node = $tw.wiki.makeTranscludeWidget("$:/core/ui/PageStylesheet", {document: $tw.fakeDocument, variables: {}}), container = $tw.fakeDocument.createElement("style");
		node.render(container, null);
		sheet = {text: container.textContent, elements: []};
		$tw.wiki.addEventListener("change", changes => {
			if(!node.refresh(changes, container, null) || container.textContent === sheet.text) { return; }
			sheet.text = container.textContent;
			for(const e of sheet.elements) { e.textContent = sheet.text; }
		});
	}
	return sheet;
}

class BackstageWindow {
	constructor(tiddler, win) {
		const doc = win.document;
		Object.assign(this, {tiddler, win, doc});
		win.$tw = $tw;
		dress(win);
		this.speak();
		doc.addEventListener("click", event => $tw.popup.handleEvent(event));
		// The title
		this.titleNode = $tw.wiki.makeTranscludeWidget(tiddler, {field: "page-title", document: $tw.fakeDocument, parseAsInline: true, variables: {}});
		this.titleContainer = $tw.fakeDocument.createElement("div");
		this.titleNode.render(this.titleContainer, null);
		doc.title = this.titleContainer.textContent;
		// The styles
		const style = doc.createElement("style");
		style.textContent = stylesheet().text;
		sheet.elements.push(style);
		doc.head.insertBefore(style, doc.head.firstChild);
		// The tiddler
		this.widgetNode = $tw.wiki.makeTranscludeWidget(tiddler, {document: doc, parentWidget: $tw.rootWidget, variables: {}});
		this.container = doc.createElement("div");
		this.container.className = "tc-page-container-wrapper";
		doc.body.insertBefore(this.container, doc.body.firstChild);
		this.widgetNode.render(this.container, null);
		$tw.wiki.addEventListener("change", changes => this.refresh(changes));
		if(tiddler === LIST) { this.saveGhost(); }
	}
	// Tells the browser which language this is, for hyphens, quotes and the voice that reads it, and from which side it is written
	speak() {
		const {tag, direction} = language();
		Object.assign(this.doc.documentElement, {lang: tag, dir: direction});
	}
	refresh(changes) {
		if(this.titleNode.refresh(changes, this.titleContainer, null)) { this.doc.title = this.titleContainer.textContent; }
		this.widgetNode.refresh(changes, this.container, null);
		if(this.tiddler === LIST) { this.saveGhost(); }
	}
	// The picture for the next start: this page once it has settled, unless it shows something passing
	saveGhost(tries = 0) {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => {
			const search = this.container.querySelector(".td-search input"), alerts = this.container.querySelector(".tc-alerts");
			const open = [...this.container.querySelectorAll(".tc-drop-down, .tc-block-dropdown, .td-group-naming")].some(e => e.getClientRects().length);
			if((search && search.value) || (alerts && alerts.children.length) || open) { return; }
			// The question at the first start comes a moment later. In the picture, it would be in the way of a click on something else.
			let {container} = this;
			if(container.querySelector(".td-earlier")) {
				container = container.cloneNode(true);
				for(const e of container.querySelectorAll(".td-earlier")) { e.remove(); }
			}
			const {tag, direction} = language(), html = "<style>" + sheet.text.replace(/<\/style/gi, "<\\/style") + "</style><div class=\"tc-page-container-wrapper\" lang=\"" + tag + "\" dir=\"" + direction + "\">" + container.innerHTML + "</div>",
				file = path.join(data, "wiki-list.ghost.html");
			if(html === this.ghost) { return; }
			this.ghost = html;
			// On Windows this fails while something else, such as a virus scanner, reads the old one. Try again then, unless there is a newer one already.
			const done = error => { if(error && this.ghost === html) { this.ghost = null; if(tries < 20) { this.saveGhost(tries + 1); } } };
			fs.writeFile(file + ".new", html, error => { if(error) { done(error); } else { fs.rename(file + ".new", file, done); } });
			// The colour of the page, unless the theme has a picture there
			const colour = this.win.getComputedStyle(this.doc.body).backgroundColor;
			if(/^rgb\(/.test(colour)) { send("background", colour); }
		}, 400);
	}
}

module.exports = {BackstageWindow, dress, LIST, setup: options => { ({$tw, data, send, language} = options); }};
