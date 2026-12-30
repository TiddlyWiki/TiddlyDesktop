/*
Saves the file of one wiki window, and looks after the file while the window is open. Dropbox, Syncthing or another
computer may change it meanwhile, and saving over that would lose somebody's work. Then both are brought together.

What the page has started from is kept as a copy. If the file is something else when the page wants to save, there
are three versions to compare. The copy is always what the page has last known, never what a merge has made: a page
that has not been loaded again still does not have the other side's changes, so its next save is merged again. After a
sync, the page can be given what it does not have, see news() in keeper.js. Then the copy is that version of the file.
*/
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), {save, refusal, backup, resolveTarget, writeWiki, isDisguised} = require("./save"), {merge} = require("./merge"), {isEncrypted} = require("./tiddlers"), {tidy, stampOf} = require("./files");
const sumOf = data => crypto.createHash("sha1").update(data).digest("hex");

class Guard {
	// copy: where to keep what the page has started from
	constructor(file, kind, copy) {
		Object.assign(this, {file, kind, copy, decided: {}, conflict: null, stale: false, encrypted: false, turn: 0, found: null});
		fs.mkdirSync(path.dirname(copy), {recursive: true});
		this.loaded();
	}
	// The page has loaded the file, now or in a moment
	loaded() {
		const bytes = fs.readFileSync(this.file);
		this.known(bytes);
		this.remember(bytes);
		Object.assign(this, {stale: false, decided: {}, conflict: null, encrypted: isEncrypted(bytes.toString("latin1"))});
	}
	// These are the bytes in the file, as far as we know
	known(bytes) {
		this.sum = sumOf(bytes);
		this.stamp = stampOf(this.file);
	}
	// What the page has last known. Without a copy, on a full disk, a merge is not possible and the user is asked instead.
	remember(content) {
		this.turn++;
		try { fs.writeFileSync(this.copy, content); } catch(e) { tidy(this.copy); }
	}
	// Has somebody else written to the file? A file that was only touched does not count, and neither does one that has gone.
	changed() {
		let stamp;
		try { stamp = stampOf(this.file); } catch(e) { return false; }
		if(stamp === this.stamp) { return false; }
		if(sumOf(fs.readFileSync(this.file)) !== this.sum) { return true; }
		this.stamp = stamp;
		return false;
	}
	// The page has been given what news() in keeper.js has found, and now has all that was in the file then. Unless it has been loaded or saved since: then the copy is a later one.
	took() {
		const {turn, news} = this.found || {};
		if(!news || turn !== this.turn) { return; }
		try { fs.renameSync(this.copy + ".next", this.copy); } catch(e) { tidy(this.copy); }
		Object.assign(this, {turn: turn + 1, found: null, stale: false, sum: news.sum, stamp: news.stamp});
	}
	/*
	Returns true, or a message saying why the wiki was not saved. After that, `taken` has the titles that came from the
	other side, `kept` the copy of the file as the other side had left it, and `conflict` what the user has to decide before the wiki can be saved: {rows, whole}
	*/
	save(claimed, text, {backups, backupPath, limits}) {
		const options = {own: this.file, claimed, kind: this.kind, backups, backupPath, limits};
		this.taken = [];
		this.kept = null;
		try {
			if(!text || isDisguised(text, this.kind) || resolveTarget(this.file, claimed, this.kind) !== this.file || !fs.existsSync(this.file) || refusal(this.file)) { return this.write(options, text, text); }
			const outside = this.changed();
			if(!outside && !this.stale) { return this.write(options, text, text); }
			const theirs = fs.readFileSync(this.file, "utf8");
			// What has been decided was about another version of the file
			if(outside && this.conflict && this.conflict.sum !== sumOf(theirs)) { this.decided = {}; }
			const both = fs.existsSync(this.copy) ? merge(fs.readFileSync(this.copy, "utf8"), theirs, text, this.decided) : null;
			if(!both && this.decided.whole !== "mine") { return this.ask({rows: [], whole: true}, theirs, text); }
			if(both && both.conflicts.length) { return this.ask({rows: both.conflicts, whole: false}, theirs, text); }
			// The version that somebody else has written is kept, whatever the settings say about backups
			if(outside) {
				this.kept = backup(this.file, backupPath);
				options.backups = false;
			}
			const result = this.write(options, both ? both.text : text, text);
			if(result === true && both) {
				this.taken = both.taken;
				this.stale = both.text !== text;
			}
			return result;
		} catch(e) {
			return e.message || String(e);
		}
	}
	write(options, text, page) {
		const main = resolveTarget(this.file, options.claimed, this.kind) === this.file, result = save(Object.assign({text}, options));
		if(result !== true || !main) { return result; }
		this.known(Buffer.from(text));
		this.remember(page);
		Object.assign(this, {stale: false, decided: {}, conflict: null, encrypted: isEncrypted(text)});
		return true;
	}
	ask({rows, whole}, theirs, text) {
		this.conflict = {rows, whole, sum: sumOf(theirs)};
		fs.writeFileSync(this.copy + ".mine", text);
		return whole ? "This wiki has not been saved: something else has changed its file since you opened it. TiddlyDesktop X is asking you which version to keep." :
			"This wiki has not been saved yet: " + (rows.length === 1 ? "one tiddler has" : rows.length + " tiddlers have") + " also been changed outside this window. TiddlyDesktop X is asking you which version to keep.";
	}
	// {title: "mine" | "theirs"}, or {whole: "mine"}. The page has to save again after this.
	decide(choices) { this.decided = Object.assign({}, this.decided, choices); }
	// Puts what the page wanted to save into a file of its own beside the wiki, and says where
	keepBeside() {
		const {dir, name, ext} = path.parse(this.file);
		for(let n = 2; ; n++) {
			const target = path.join(dir, name + " " + n + ext);
			if(fs.existsSync(target)) { continue; }
			writeWiki(target, fs.readFileSync(this.copy + ".mine", "utf8"));
			return target;
		}
	}
	close() { for(const f of [this.copy, this.copy + ".mine", this.copy + ".next"]) { tidy(f); } }
}

module.exports = {Guard};
