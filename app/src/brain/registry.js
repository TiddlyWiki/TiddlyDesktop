/*
The list of known wikis. A small JSON file, owned by the main process, readable before TiddlyWiki has
booted. The landing page shows a copy of it.
*/
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), {EventEmitter} = require("events"), {writeWiki} = require("./save");

const idOf = target => crypto.createHash("sha256").update(target).digest("hex").slice(0, 16);

class Registry extends EventEmitter {
	constructor(file) {
		super();
		this.file = file;
		this.wikis = [];
		this.timer = null;
		try {
			this.wikis = JSON.parse(fs.readFileSync(file, "utf8")).wikis.filter(w => w && w.id && w.path);
		} catch(e) {
			// Keep an unreadable list for rescue rather than overwriting it
			if(e.code !== "ENOENT") { try { fs.renameSync(file, file + ".unreadable-" + Date.now()); } catch(e2) { /* nothing to keep */ } }
		}
	}
	get(id) { return this.wikis.find(w => w.id === id); }
	add(target, kind) {
		target = path.resolve(target);
		let wiki = this.get(idOf(target));
		if(!wiki) {
			wiki = {id: idOf(target), path: target, title: path.basename(target).replace(/\.(?:html?|hta)$/i, ""), backups: true, opened: 0};
			this.wikis.push(wiki);
		}
		this.update(wiki.id, {kind});
		return wiki;
	}
	update(id, fields) {
		const wiki = this.get(id);
		if(!wiki || Object.keys(fields).every(k => JSON.stringify(wiki[k]) === JSON.stringify(fields[k]))) { return; }
		Object.assign(wiki, fields);
		this.changed();
	}
	remove(id) {
		this.wikis = this.wikis.filter(w => w.id !== id);
		this.changed();
	}
	changed() {
		this.emit("change");
		clearTimeout(this.timer);
		this.timer = setTimeout(() => this.flush(), 200);
	}
	flush() {
		if(!this.timer) { return; }
		clearTimeout(this.timer);
		this.timer = null;
		writeWiki(this.file, JSON.stringify({version: 1, wikis: this.wikis}, null, "\t"));
	}
}

module.exports = {Registry, idOf};
