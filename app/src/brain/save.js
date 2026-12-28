/*
The save engine. Every byte that reaches a single-file wiki goes through writeWiki().
Plain Node with no GUI code, so Android can share it.
*/
"use strict";
const fs = require("fs"), path = require("path"), {say} = require("./texts"), {isWiki, kindIn} = require("./files");

const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Errors that mean "this folder will not take a temp file or a rename", where writing in place is
// still worth trying. A full disk is deliberately not among them: there the old wiki is better left alone.
const IN_PLACE_OK = new Set(["EACCES", "EPERM", "EBUSY", "EXDEV", "ENOTSUP"]);

/*
Write into the same file, for where a rename is not possible or not wanted. If that fails half way, as on a full disk, the old text
comes back. `spare` is a copy of the new text beside it: there in case the computer stops meanwhile, and gone first when room is needed.
*/
function overwrite(target, text, spare) {
	let before = null;
	try { before = fs.readFileSync(target); } catch(e) { /* a new file */ }
	const fd = fs.openSync(target, before ? "r+" : "w"), put = bytes => {
		for(let at = 0; at < bytes.length;) { at += fs.writeSync(fd, bytes, at, bytes.length - at, at); }
		fs.ftruncateSync(fd, bytes.length);
		fs.fsyncSync(fd);
	};
	try {
		put(Buffer.from(text));
	} catch(e) {
		if(spare) { fs.rmSync(spare, {force: true}); }
		if(before) { put(before); }
		throw e;
	} finally {
		fs.closeSync(fd);
	}
}

/*
Why this file may not be written, or null. Some programs lock a file by making it read-only, as Nextcloud does while somebody else has it. A rename does not
ask for that: it needs only the folder. So we have to ask, or the lock would be broken without a word.
*/
function refusal(file) {
	try { fs.accessSync(file, fs.constants.W_OK); } catch(e) { return ["EACCES", "EPERM", "EROFS"].includes(e.code) ? say("Save/Protected", file) : null; }
	return null;
}

/*
Write via a temp file and an atomic rename, so the file is only ever the old wiki or the new one.
The real path is resolved first: renaming over a symlink would replace the link, not the wiki.
A file with a second name, a hard link, would lose that with a rename, so the text goes into the file itself.
*/
function writeWiki(file, text) {
	if(typeof text !== "string" || !text) { throw new Error(say("Save/Empty")); }
	const why = refusal(file);
	if(why) { throw new Error(why); }
	let target = file, mode = null, linked = false;
	try { target = fs.realpathSync(file); } catch(e) { /* a new file has no real path yet */ }
	fs.mkdirSync(path.dirname(target), {recursive: true});
	try { const stat = fs.statSync(target); mode = stat.mode & 0o777; linked = stat.nlink > 1; } catch(e) { /* new file */ }
	const temp = path.join(path.dirname(target), "." + path.basename(target) + ".tdsave");
	try {
		const fd = fs.openSync(temp, "w");
		try {
			fs.writeFileSync(fd, text);
			fs.fsyncSync(fd);
		} finally {
			fs.closeSync(fd);
		}
		if(linked) {
			overwrite(target, text, temp);
			return fs.unlinkSync(temp);
		}
		if(mode !== null) { fs.chmodSync(temp, mode); }
		// Windows virus scanners and sync clients hold files open briefly
		for(let attempt = 0; ; attempt++) {
			try {
				fs.renameSync(temp, target);
				break;
			} catch(e) {
				if(attempt === 5 || !["EPERM", "EACCES", "EBUSY"].includes(e.code)) { throw e; }
				pause(30 * (attempt + 1));
			}
		}
	} catch(e) {
		try { fs.unlinkSync(temp); } catch(e2) { /* never created */ }
		if(!IN_PLACE_OK.has(e.code)) { throw e; }
		overwrite(target, text);
	}
}

/*
Which file may a page write to? `own` is the window's wiki, `claimed` is what the page asked for.
Returns null to refuse.

A TW5 window owns exactly one file. Classic writes up to four in one save (wiki, backup, empty
template, RSS feed), so it may also write beside its wiki, or anywhere if the file is named after
the wiki, because its backup folder option may point outside. The page may have come from somebody
else, so it cannot write over what is there already, apart from
- what is named after the wiki, beside it or in a folder below
- the empty template, and pages that are no wikis, right beside it
Outside, it only makes new pages: a wiki may be called "settings", and settings.xml is something else.
Never redirect a refused path onto the wiki: that would overwrite the wiki with its own backup.
*/
function resolveTarget(own, claimed, kind) {
	own = path.resolve(own);
	if(!claimed || kind !== "classic") { return own; }
	claimed = path.resolve(claimed);
	if(claimed === own) { return own; }
	const name = path.basename(claimed), stem = path.basename(own, path.extname(own)) + ".", isPage = /\.html?$/i.test(name),
		beside = claimed.startsWith(path.dirname(own) + path.sep), right = path.dirname(claimed) === path.dirname(own),
		namedAfter = name !== path.basename(own) && name.startsWith(stem);
	if(!(beside || namedAfter) || !(isPage || /\.xml$/i.test(name))) { return null; }
	return (beside && namedAfter) || (isThere(claimed) ? right && isPage && (name === "empty.html" || !isOther(claimed)) : isPage || right) ? claimed : null;
}
const isThere = file => { try { fs.lstatSync(file); return true; } catch(e) { return e.code !== "ENOENT"; } };
const isOther = file => { try { return isWiki(fs.readFileSync(file, "latin1")); } catch(e) { return true; } };
// A page of TiddlyWiki 5 that made a Classic wiki out of itself could do what is said above the next time
const isDisguised = (text, kind) => kind !== "classic" && kindIn(text) === "classic";

// Same place, naming and setting ($:/TiddlyDesktop/BackupPath) as ever, so old and new backups sit together
const backupFolder = (file, pattern) => path.resolve(path.dirname(file),
	(pattern || "./$filename$_backup/").replace(/\$filename\$/gi, () => path.basename(file)).replace(/\$filepath\$/gi, () => file));

/*
limits, both only if the user has set them: {keep: how many of them stay, pause: how many minutes have to be between two}. Returns where the copy is, or null if there is none.
Only what has the name of such a copy is ever taken away.
*/
function backup(file, pattern, limits = {}) {
	let stat;
	try { stat = fs.statSync(file); } catch(e) { return null; }
	const folder = backupFolder(file, pattern), ext = path.extname(file), base = path.basename(file, ext),
		stamp = stat.mtime.toISOString().replace(/\D/g, ""), keep = parseInt(limits.keep, 10), pause = parseFloat(limits.pause);
	// The oldest comes first
	const all = () => fs.readdirSync(folder).filter(name => name.startsWith(base + ".") && name.endsWith(ext) && /^\d{17}(?: \d+)?$/.test(name.slice(base.length + 1, name.length - ext.length)))
		.sort((a, b) => a.localeCompare(b, "en", {numeric: true}));
	fs.mkdirSync(folder, {recursive: true});
	if(pause > 0) {
		const last = all().pop(), since = last ? Date.now() - fs.statSync(path.join(folder, last)).mtimeMs : Infinity;
		if(since >= 0 && since < pause * 60000) { return null; }
	}
	for(let n = 0; ; n++) {
		const target = path.join(folder, base + "." + stamp + (n ? " " + n : "") + ext);
		try {
			// FICLONE: instant and free of extra space on file systems that can share blocks
			fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
			// Neither of these is a reason not to save. On Windows a copy is as old as what it was made from, and that says nothing about when there was a backup.
			try {
				if(pause > 0) { fs.utimesSync(target, new Date(), new Date()); }
				const others = keep > 0 ? all().filter(name => name !== path.basename(target)) : [];
				for(const old of others.slice(0, Math.max(0, others.length + 1 - keep))) { fs.unlinkSync(path.join(folder, old)); }
			} catch(e) { console.error("An old backup could not be removed: " + e.message); }
			return target;
		} catch(e) {
			if(e.code !== "EEXIST") { throw e; }
		}
	}
}

// Returns true, or a message saying why the wiki was not saved
function save({own, claimed, text, kind, backups, backupPath, limits}) {
	try {
		const target = resolveTarget(own, claimed, kind);
		if(!target || isDisguised(text, kind)) { return say("Save/NotThere", claimed || own); }
		const why = refusal(target);
		if(why) { return why; }
		// Classic makes its own backups
		if(backups && kind !== "classic") { backup(target, backupPath, limits); }
		writeWiki(target, text);
		return true;
	} catch(e) {
		return e.message || String(e);
	}
}

module.exports = {save, refusal, writeWiki, resolveTarget, isDisguised, backup, backupFolder};
