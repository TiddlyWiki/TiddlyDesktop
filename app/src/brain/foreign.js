/*
Wiki folders that another device can write into, see devices.js.

A wiki folder can contain programs, and TiddlyWiki's server runs them when it starts. As long as only the user of this computer writes into a
folder, its server may read everything, as with TiddlyWiki itself. As soon as another device can, it may only read the wiki, TiddlyWiki and its plugins: that
device may have been stolen. It stays like this when the wiki is not synced any more, as what has come is still in there.
*/
"use strict";
const fs = require("fs"), path = require("path"), {writeWiki} = require("./save");

const listIn = data => path.join(data, "sync", "folders.json"), real = p => { try { return fs.realpathSync(p); } catch(e) { return path.resolve(p); } };
function read(data) {
	let text;
	try { text = fs.readFileSync(listIn(data), "utf8"); } catch(e) { if(e.code === "ENOENT") { return []; } throw e; }
	return JSON.parse(text);
}
const isForeign = (data, folder) => read(data).includes(real(folder));
function mark(data, folder) {
	const all = read(data), own = real(folder);
	if(!all.includes(own)) { fs.mkdirSync(path.join(data, "sync"), {recursive: true, mode: 0o700}); writeWiki(listIn(data), JSON.stringify([...all, own])); }
}

// Each folder by both of its names, and none that is inside another one: Node 20 crashes when one entry contains another
function together(folders) {
	const all = [...new Set(folders.filter(Boolean).flatMap(p => [path.resolve(p), real(p)]))];
	return all.filter(p => !all.some(q => q !== p && p.startsWith(q.endsWith(path.sep) ? q : q + path.sep)));
}
// What such a server may read besides the folders it is given: this program and the TiddlyWiki in it, and the folders with plugins that the user has chosen
function programs(boot) {
	// The program is packed into one file, next to which there is nothing of the user's
	const packed = /^(.*?)[\\/][^\\/]+\.asar(?:[\\/]|$)/.exec(__dirname);
	return [...(packed ? [packed[1]] : [__dirname, path.join(__dirname, "..", "resources"), path.join(__dirname, "..", "..", "resources")].filter(p => fs.existsSync(p))), path.join(path.dirname(boot), ".."), ...Object.entries(process.env).filter(([name]) => /^TIDDLYWIKI_\w+_PATH$/.test(name)).flatMap(([, value]) => value.split(path.delimiter))];
}
// Other programs may have put passwords there
const NEEDED = /^(?:PATH|HOME|USERPROFILE|TMPDIR|TEMP|TMP|SYSTEMROOT|WINDIR|LANG|LC_\w+|TZ|LD_LIBRARY_PATH|ANDROID_(?:ROOT|DATA|ART_ROOT|I18N_ROOT|TZDATA_ROOT)|TIDDLYWIKI_\w+|NODE_PATH)$/i;
const environment = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => NEEDED.test(name)));

/*
In the server itself: TiddlyWiki looks at each folder above the wiki to see whether it has to be made. It must not, and would stop there. They are there, so
that is what it is told. Whatever else it may not see is not there for it.
*/
function lookAbove(folder) {
	const above = new Set(), {existsSync, statSync, lstatSync} = fs;
	for(let p = path.resolve(folder); p !== path.dirname(p);) { p = path.dirname(p); above.add(p); }
	const isAbove = p => typeof p === "string" && above.has(path.resolve(p));
	fs.existsSync = p => { if(isAbove(p)) { return true; } try { return existsSync(p); } catch(e) { return false; } };
	fs.statSync = (p, ...options) => statSync(isAbove(p) ? folder : p, ...options);
	fs.lstatSync = (p, ...options) => lstatSync(isAbove(p) ? folder : p, ...options);
}

module.exports = {isForeign, mark, together, programs, environment, lookAbove};
