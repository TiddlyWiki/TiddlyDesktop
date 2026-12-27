"use strict";
const {ipcRenderer} = require("electron");
window.addEventListener("DOMContentLoaded", () => {
	const [message, value, ok, cancel, direction] = JSON.parse(decodeURIComponent(location.hash.slice(1))), input = document.querySelector("input"),
		answer = v => ipcRenderer.send("prompt-answer", v);
	document.querySelector("p").textContent = message;
	document.documentElement.dir = direction;
	[cancel, ok].forEach((label, i) => { document.querySelectorAll("button")[i].textContent = label; });
	input.value = value;
	input.select();
	document.querySelector("form").addEventListener("submit", e => { e.preventDefault(); answer(input.value); });
	document.querySelector("button[type=button]").addEventListener("click", () => answer(null));
	window.addEventListener("keydown", e => { if(e.key === "Escape") { answer(null); } });
});
