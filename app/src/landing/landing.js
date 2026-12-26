/*
Boots the landing page: first the ghost, then a real TiddlyWiki 5 on Node, in this same window.
*/
/* global window, document, requestAnimationFrame */
"use strict";
(function() {
const {ipcRenderer} = require("electron"), fs = require("fs"), path = require("path");
const data = process.argv.find(a => a.startsWith("--td-data=")).slice(10), ghostFile = path.join(data, "ghost.html"), ghost = document.getElementById("td-ghost");
const mark = name => ipcRenderer.send("trace", name, Date.now());
const send = (action, value) => ipcRenderer.send("landing", action, value);

// 1. The ghost: the landing page exactly as it looked last time. It already works: a click on a wiki
// goes straight to the main process, which does not need TiddlyWiki to open it.
try { ghost.innerHTML = fs.readFileSync(ghostFile, "utf8"); } catch(e) { /* first start */ }
ghost.addEventListener("click", event => {
	const target = event.target.closest("[data-td-action]");
	if(target) { send(target.dataset.tdAction, target.dataset.tdId); }
});

// Wikis can be dropped on the window at any time
document.addEventListener("dragover", event => { if(event.dataTransfer.types.includes("Files")) { event.preventDefault(); event.stopPropagation(); } }, true);
document.addEventListener("drop", event => {
	if(!event.dataTransfer.files.length) { return; }
	event.preventDefault();
	event.stopPropagation();
	send("drop", Array.from(event.dataTransfer.files, f => require("electron").webUtils.getPathForFile(f)));
}, true);

// 2. TiddlyWiki, but only after the ghost is on the screen: booting keeps this thread busy
function boot() {
	const folder = path.join(data, "landing"), info = path.join(folder, "tiddlywiki.info");
	if(!fs.existsSync(info)) {
		fs.mkdirSync(folder, {recursive: true});
		fs.writeFileSync(info, JSON.stringify({description: "TiddlyDesktop landing page", plugins: ["tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}, null, "\t"));
	}
	const bootFile = require.resolve("tiddlywiki/boot/boot.js"), $tw = {}, sjcl = require(path.join(path.dirname(bootFile), "sjcl.js"));
	window.$tw = global.$tw = $tw;
	window.sjcl = global.sjcl = sjcl;
	require(path.join(path.dirname(bootFile), "bootprefix.js")).bootprefix($tw);
	$tw.desktop = {ipcRenderer, send, data, ghostFile, mark};
	$tw.boot.argv = [folder];
	$tw.boot.suppressBoot = true;
	require(bootFile).TiddlyWiki($tw);
	// Our own plugin comes with the app rather than from the user's folder, so updates always reach it
	const load = $tw.loadTiddlersNode;
	$tw.loadTiddlersNode = function() {
		load.apply(this, arguments);
		$tw.wiki.addTiddler($tw.loadPluginFolder(path.join(__dirname, "plugin")));
	};
	$tw.boot.boot();
}
let started = false;
const once = () => { if(!started) { started = true; mark("ghost visible"); boot(); } };
requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(once, 0)));
// A window that starts minimised or covered gets no animation frames
setTimeout(once, 300);
})();
