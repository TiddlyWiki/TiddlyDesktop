// The small bar in the upper right corner of a window, see view.js. It has only our own page in it.
"use strict";
const {ipcRenderer} = require("electron");
window.addEventListener("DOMContentLoaded", () => {
	const $ = id => document.getElementById(id), tell = (action, value) => ipcRenderer.send("bar", action, value), input = $("text"), count = $("count");
	const show = {
		find(text) {
			document.body.className = "find";
			input.value = text;
			input.focus();
			input.select();
		},
		// Nothing counted yet: null
		found(n, all) {
			count.textContent = all === null ? "" : all ? n + " of " + all : "not found";
			document.body.classList.toggle("nothing", all === 0);
			for(const b of [$("previous"), $("next")]) { b.disabled = !all; }
		},
		size(percent) {
			document.body.className = "size";
			$("percent").textContent = percent + " %";
			$("reset").disabled = percent === 100;
		}
	};
	ipcRenderer.on("bar", (event, what, ...args) => show[what](...args));
	input.addEventListener("input", () => tell("search", input.value));
	for(const [id, action, value] of [["previous", "next", -1], ["next", "next", 1], ["close", "close"], ["smaller", "zoom", -1], ["larger", "zoom", 1], ["reset", "zoom", 0]]) {
		$(id).addEventListener("click", () => { tell(action, value); if(action === "next") { input.focus(); } });
	}
	window.addEventListener("keydown", event => {
		if(event.key === "Escape") { tell("close"); }
		if(event.key === "Enter" && event.target === input) { event.preventDefault(); if(input.value) { tell("next", event.shiftKey ? -1 : 1); } }
	});
	document.addEventListener("mouseenter", () => tell("hold"));
	document.addEventListener("mouseleave", () => tell("leave"));
});
