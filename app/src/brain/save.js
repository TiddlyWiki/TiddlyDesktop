/*
The save engine. Every byte that reaches a single-file wiki goes through writeWiki().
Plain Node with no GUI code, so Android can share it.
*/
"use strict";
const fs = require("fs"), path = require("path"), {say} = require("./texts"), {isWiki, kindIn} = require("./files");

const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Errors that mean "this folder will not take a temp file or a rename", where writing in place is
// still worth trying. A full disk is deliberately not among them: writing in place truncates the
// wiki first, so on a full disk it would destroy the only good copy.
const IN_PLACE_OK = new Set(["EACCES", "EPERM", "EBUSY", "EXDEV", "ENOTSUP"]);

/*
Write via a temp file and an atomic rename, so the file is only ever the old wiki or the new one.
The real path is resolved first: renaming over a symlink would replace the link, not the wiki.
*/
function writeWiki(file, text) {
	if(typeof text !== "string" || !text) { throw new Error(say("Save/Empty")); }
	let target = file, mode = null;
	try { target = fs.realpathSync(file); } catch(e) { /* a new file has no real path yet */ }
	fs.mkdirSync(path.dirname(target), {recursive: true});
	try { mode = fs.statSync(target).mode & 0o777; } catch(e) { /* new file */ }
	const temp = path.join(path.dirname(target), "." + path.basename(target) + ".tdsave");
	try {
		const fd = fs.openSync(temp, "w");
		try {
			fs.writeFileSync(fd, text);
			fs.fsyncSync(fd);
		} finally {
			fs.closeSync(fd);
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
		fs.writeFileSync(target, text);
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

function backup(file, pattern) {
	let stat;
	try { stat = fs.statSync(file); } catch(e) { return null; }
	const folder = backupFolder(file, pattern), ext = path.extname(file), base = path.basename(file, ext),
		stamp = stat.mtime.toISOString().replace(/\D/g, "");
	fs.mkdirSync(folder, {recursive: true});
	for(let n = 0; ; n++) {
		const target = path.join(folder, base + "." + stamp + (n ? " " + n : "") + ext);
		try {
			// FICLONE: instant and free of extra space on file systems that can share blocks
			fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
			return target;
		} catch(e) {
			if(e.code !== "EEXIST") { throw e; }
		}
	}
}

// Returns true, or a message saying why the wiki was not saved
function save({own, claimed, text, kind, backups, backupPath}) {
	try {
		const target = resolveTarget(own, claimed, kind);
		if(!target || isDisguised(text, kind)) { return say("Save/NotThere", claimed || own); }
		// Classic makes its own backups
		if(backups && kind !== "classic") { backup(target, backupPath); }
		writeWiki(target, text);
		return true;
	} catch(e) {
		return e.message || String(e);
	}
}

module.exports = {save, writeWiki, resolveTarget, isDisguised, backup, backupFolder};
