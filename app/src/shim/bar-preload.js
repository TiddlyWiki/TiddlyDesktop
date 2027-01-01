// The small bar over the page of a window, see view.js. It has only our own page in it.
"use strict";
const {ipcRenderer} = require("electron");
window.addEventListener("DOMContentLoaded", () => {
	const $ = id => document.getElementById(id), tell = (action, value) => ipcRenderer.send("bar", action, value), input = $("text"), count = $("count"), query = $("query"), list = $("hits"), note = $("say");
	// What the bar says, in the language of the backstage wiki. $1 and $2 stand for something else.
	let words = {};
	const say = (word, ...values) => (words[word] || "").replace(/\$(\d)/g, (all, n) => n > 0 && n <= values.length ? String(values[n - 1]) : all);
	// hits: what the list shows. current: whether that is for what is in the field now. wanted: Enter came before the answer did.
	let hits = [], at = 0, listed = false, current = true, wanted = false, timer = null, hint = "";
	const fit = () => tell("height", $("link").offsetHeight + 20);
	const pick = () => { if(hits[at]) { tell("pick", listed ? at : hits[at].link); } };
	const select = n => {
		at = n;
		[...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === at)));
		const li = list.children[at];
		if(li) { li.scrollIntoView({block: "nearest"}); query.setAttribute("aria-activedescendant", li.id); } else { query.removeAttribute("aria-activedescendant"); }
	};
	const look = () => { current = false; clearTimeout(timer); timer = setTimeout(() => tell("look", query.value), 120); };
	const part = (name, text) => Object.assign(document.createElement(name), {textContent: text});
	const show = {
		speak(tag, direction, all) {
			words = all;
			Object.assign(document.documentElement, {lang: tag, dir: direction});
			for(const e of document.querySelectorAll("[data-says]")) {
				const text = say(e.dataset.says);
				if(e.localName === "button" && e.childElementCount) { e.title = text; } else if(e.localName === "button") { e.textContent = text; } else { e.setAttribute("aria-label", text); }
				if(e.localName === "input") { e.placeholder = text; }
			}
		},
		find(text) {
			document.body.className = "find";
			input.value = text;
			input.focus();
			input.select();
		},
		// Nothing counted yet: null
		found(n, all) {
			count.textContent = all === null ? "" : all ? say("Count", n, all) : say("NotFound");
			document.body.classList.toggle("nothing", all === 0);
			for(const b of [$("previous"), $("next")]) { b.disabled = !all; }
		},
		size(percent) {
			document.body.className = "size";
			$("percent").textContent = percent + " %";
			$("reset").disabled = percent === 100;
		},
		// What an address may become that somebody writes in the page. The page has the cursor, and the keys come from there. why: there are no more. room: how high this may get. more: this is the same list with more at its end
		suggest(found, why, room, more) {
			const was = at;
			document.body.className = "link suggest";
			listed = true;
			hint = why;
			list.style.maxHeight = room - 32 - (why ? 56 : 0) + "px";
			show.hits(found, false);
			if(more) { select(was); }
		},
		down() { show.step(1); },
		up() { show.step(hits.length - 1); },
		step(n) { if(hits.length) { select((at + n) % hits.length); } },
		choose: () => pick(),
		link(text, field) {
			document.body.className = "link";
			hint = field ? "" : say("NoCursor");
			query.value = text;
			show.hits([], false);
			query.focus();
			query.select();
			if(text) { look(); }
		},
		hits(found, asked) {
			hits = found;
			current = true;
			list.replaceChildren(...hits.map(({title, wiki, file, before = "", match = "", after = ""}, i) => {
				const li = document.createElement("li"), text = document.createElement("small");
				Object.assign(li, {id: "hit-" + i, title: (title ? title + "\n" : "") + wiki + "\n" + file});
				li.setAttribute("role", "option");
				text.append(...title ? [before, part("mark", match), after] : [say("WikiItself", file)]);
				// A list has one line for each, and another one only if what was written is in the text. The name of its file tells a wiki from others.
				if(listed) { li.append(part("b", title || wiki), part("i", title ? wiki : file), ...match ? [text] : []); } else { li.append(part("b", title || wiki), part("i", title ? wiki : ""), text); }
				li.addEventListener("mousemove", () => { if(at !== i) { select(i); } });
				li.addEventListener("click", () => { at = i; pick(); });
				return li;
			}));
			query.setAttribute("aria-expanded", String(!!hits.length));
			note.textContent = asked && !hits.length ? say("NoTiddler") : hint;
			select(0);
			list.scrollTop = 0;
			fit();
			if(wanted) { wanted = false; pick(); }
		},
		copied() {
			list.replaceChildren();
			note.textContent = say("Copied");
			fit();
		}
	};
	ipcRenderer.on("bar", (event, what, ...args) => show[what](...args));
	input.addEventListener("input", () => tell("search", input.value));
	query.addEventListener("input", () => { wanted = false; look(); });
	for(const [id, action, value] of [["previous", "next", -1], ["next", "next", 1], ["close", "close"], ["leave", "close"], ["smaller", "zoom", -1], ["larger", "zoom", 1], ["reset", "zoom", 0]]) {
		$(id).addEventListener("click", () => { tell(action, value); if(action === "next") { input.focus(); } });
	}
	window.addEventListener("keydown", event => {
		if(event.key === "Escape") { tell("close"); }
		if(event.key === "Enter" && event.target === input) { event.preventDefault(); if(input.value) { tell("next", event.shiftKey ? -1 : 1); } }
		// Not the Enter and the arrows that choose among the words of an input method
		if(event.target !== query || event.isComposing) { return; }
		if(event.key === "Enter") { event.preventDefault(); if(current) { pick(); } else { wanted = true; } }
		if(/^Arrow(?:Up|Down)$/.test(event.key) && hits.length) { event.preventDefault(); show.step(event.key === "ArrowDown" ? 1 : hits.length - 1); }
	});
	// After the bar at the side has been moved, for example
	document.addEventListener("pointerup", () => { if(listed) { tell("back"); } });
	document.addEventListener("mouseenter", () => tell("hold"));
	document.addEventListener("mouseleave", () => tell("leave"));
});
