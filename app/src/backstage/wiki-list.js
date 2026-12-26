/*
The first window of a start. It shows the wiki list as it was last seen (the ghost), then opens the
backstage window, which boots TiddlyWiki and renders the real list in here.
*/
/* global window, document, requestAnimationFrame */
"use strict";
(function() {
const {ipcRenderer, webUtils} = require("electron"), fs = require("fs"), path = require("path"), {parse} = require("../brain/address");
const data = process.argv.find(a => a.startsWith("--td-data=")).slice(10), ghost = document.getElementById("td-ghost");
const send = (action, ...args) => ipcRenderer.send("desktop", action, ...args);

for(const file of [path.join(data, "wiki-list.ghost.html"), path.join(__dirname, "..", "..", "resources", "first-start.html")]) {
	try { ghost.innerHTML = fs.readFileSync(file, "utf8"); break; } catch(e) { /* the first start has no picture of its own */ }
}

// Opening a wiki does not need TiddlyWiki. Any other click waits for the real button to arrive.
const page = root => root.querySelector(".tc-page-container-wrapper") || root,
	wikiOf = element => { const row = element.closest(".td-wikilist-item"); return row && row.querySelector(".td-wiki-url").textContent.trim(); };
let waiting = null;
ghost.addEventListener("click", event => {
	const button = event.target.closest("button, input[type=file]");
	if(!button) { return; }
	event.preventDefault();
	const wiki = wikiOf(button);
	if(wiki && button.closest(".td-wikilist-button-open, .td-wikilist-thumbnail")) { return send("open", parse(wiki).pathname, wiki); }
	const trail = [];
	for(let e = button; e !== page(ghost); e = e.parentNode) { trail.unshift([...e.parentNode.children].indexOf(e)); }
	waiting = {trail, wiki, name: button.className};
});
const dragging = event => { if(event.dataTransfer.types.includes("Files")) { event.preventDefault(); } };
const drop = event => {
	event.preventDefault();
	send("drop", Array.from(event.dataTransfer.files, f => webUtils.getPathForFile(f)));
};
document.addEventListener("dragover", dragging);
document.addEventListener("drop", drop);

// Called by the backstage window once the real list is in the document
window.tdHandOver = function(live) {
	const typed = ghost.querySelector(".td-search input"), search = live.querySelector(".td-search input"),
		from = ghost.querySelector(".tc-droplink"), to = live.querySelector(".tc-droplink");
	const text = typed && typed.value, active = typed && document.activeElement === typed, scroll = from ? from.scrollTop : 0;
	document.removeEventListener("dragover", dragging);
	document.removeEventListener("drop", drop);
	ghost.remove();
	if(to) { to.scrollTop = scroll; }
	if(search && active) { search.focus(); }
	if(search && text) {
		search.value = text;
		search.dispatchEvent(new window.Event("input", {bubbles: true}));
	}
	if(waiting) {
		const button = waiting.trail.reduce((e, i) => e && e.children[i], live);
		if(button && button.className === waiting.name && wikiOf(button) === waiting.wiki) { button.click(); }
	}
};

// Booting keeps this thread busy, so only once the ghost is on the screen
let started = false;
const boot = () => {
	if(started) { return; }
	started = true;
	ipcRenderer.send("trace", "ghost visible", Date.now());
	window.open("backstage.html", "backstage");
};
requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(boot, 0)));
// A window that starts minimised or covered gets no animation frames
setTimeout(boot, 300);
})();
