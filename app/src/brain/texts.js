/*
What the program itself says, in its menus and messages, in the language of the backstage wiki. That wiki sends its texts here each
time they change. They are remembered, because the windows and menus are there before it has started.
*/
"use strict";
const {speaker, ENGLISH} = require("./speak"), {own} = require("./languages");
let english = null, now = {tag: ENGLISH, direction: "ltr", texts: {}};
// Read when something is said for the first time: many a process never says anything
const original = () => english || (english = own(ENGLISH));

module.exports = {
	// The keys are those in TiddlyDesktop.multids, without the "App/" they all begin with
	say: speaker(key => { const text = now.texts["App/" + key]; return text === undefined ? original()["App/" + key] : text; }, () => now.tag),
	// speech: {tag, direction, texts}, where texts may have others as well. Returns what is worth remembering.
	use(speech) {
		if(!speech || !speech.texts) { return now; }
		const texts = {};
		for(const [key, text] of Object.entries(speech.texts)) { if(key.startsWith("App/") && typeof text === "string" && text !== original()[key]) { texts[key] = text; } }
		return now = {tag: String(speech.tag || ENGLISH), direction: speech.direction === "rtl" ? "rtl" : "ltr", texts};
	},
	get now() { return now; }
};
