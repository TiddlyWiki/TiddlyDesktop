/*
What the main process has to know before the backstage wiki has booted: where windows were, its language, and a copy
of the settings that matter for saving. The wiki list itself lives in the backstage wiki.
*/
"use strict";
const fs = require("fs"), {writeWiki} = require("./save");

const DEFAULTS = {bounds: {}, zoom: {}, granted: {}, outside: {}, passwords: {}, websites: {}, folders: {}, background: "#f4f4f4", settings: {backupPath: "", noBackups: [], atStart: [], network: {}, quicksilver: {}, library: {}}};

class State {
	constructor(file) {
		this.file = file;
		this.timer = null;
		let saved = {};
		try { saved = JSON.parse(fs.readFileSync(file, "utf8")) || {}; } catch(e) { /* first start, or damaged: the defaults are safe */ }
		this.data = Object.assign({}, structuredClone(DEFAULTS), saved);
		this.data.settings = Object.assign(structuredClone(DEFAULTS.settings), this.data.settings);
		if(typeof this.data.background !== "string") { this.data.background = DEFAULTS.background; }
	}
	set(section, value) {
		if(JSON.stringify(this.data[section]) === JSON.stringify(value)) { return; }
		this.data[section] = value;
		clearTimeout(this.timer);
		this.timer = setTimeout(() => this.flush(), 300);
	}
	setBounds(name, bounds) { this.set("bounds", Object.assign({}, this.data.bounds, {[name]: bounds})); }
	// Files outside its folder that this wiki may show
	grant(wiki, target) { this.keep("granted", wiki, (this.data.granted[wiki] || []).concat(target)); }
	// Other folders in which this wiki folder may write
	letOut(wiki, folders) { this.keep("outside", wiki, (this.data.outside[wiki] || []).concat(folders)); }
	// That of an encrypted wiki, which nobody can read here: the system or the phone has the key to it. null: not any more.
	password(wiki, sealed) {
		if(!sealed && !this.data.passwords[wiki]) { return; }
		const all = Object.assign({}, this.data.passwords, {[wiki]: sealed});
		if(!sealed) { delete all[wiki]; }
		this.set("passwords", all);
	}
	keep(section, wiki, list) {
		const all = Object.assign({}, this.data[section], {[wiki]: [...new Set(list)]});
		if(!list.length) { delete all[wiki]; }
		this.set(section, all);
	}
	flush() {
		if(!this.timer) { return; }
		clearTimeout(this.timer);
		this.timer = null;
		writeWiki(this.file, JSON.stringify(this.data, null, "\t"));
	}
}

module.exports = {State};
