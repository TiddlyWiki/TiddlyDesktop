"use strict";
const {ipcRenderer} = require("electron");
window.addEventListener("DOMContentLoaded", () => {
	const [message, value] = JSON.parse(decodeURIComponent(location.hash.slice(1))), input = document.querySelector("input"),
		answer = v => ipcRenderer.send("prompt-answer", v);
	document.querySelector("p").textContent = message;
	input.value = value;
	input.select();
	document.querySelector("form").addEventListener("submit", e => { e.preventDefault(); answer(input.value); });
	document.querySelector("button[type=button]").addEventListener("click", () => answer(null));
	window.addEventListener("keydown", e => { if(e.key === "Escape") { answer(null); } });
});
