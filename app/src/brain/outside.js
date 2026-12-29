/*
In the server of a folder wiki: what the wiki takes from other folders. It can include other wikis (includeWikis in tiddlywiki.info), name files anywhere (tiddlywiki.files), and
even keep all its tiddlers elsewhere (default-tiddler-location). TiddlyWiki writes a change of such a tiddler to where it comes from. The server may only do that once the
user has allowed it, see mayLeave() in folder-server.js.
*/
"use strict";
const fs = require("fs"), path = require("path");

const isOutside = file => !!file && !!process.permission && !process.permission.has("fs.write", file);
const isIn = (folder, file) => file.startsWith(folder.endsWith(path.sep) ? folder : folder + path.sep);

// All wikis that this one includes, and those that they include
function included(folder, found = new Set()) {
	const info = json(path.join(folder, "tiddlywiki.info"));
	for(const one of [].concat((info && info.includeWikis) || [])) {
		const at = path.resolve(folder, String((one && one.path) || one));
		if(!found.has(at)) { found.add(at); included(at, found); }
	}
	return found;
}

const json = file => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch(e) { return null; } };
// Where TiddlyWiki begins to read, whatever "default-tiddler-location" says about where it puts new ones
const start = folder => path.join(folder, "tiddlers");
// The folder for tiddlers that may not be written anywhere else
const homeOf = ($tw, folder) => isOutside(path.join($tw.boot.wikiTiddlersPath, "x")) ? start(folder) : $tw.boot.wikiTiddlersPath;

/*
Watches TiddlyWiki read the wiki. A tiddler from elsewhere that has been changed, but may not be written there, gets a file in the wiki itself, as with TiddlyWiki's "read-only" for
included wikis. This one counts, also when the user allows it later, so it is read after the others. TiddlyWiki goes through the folder by the names of the files.
*/
const lists = new Set();
function watch($tw, folder) {
	const {loadTiddlersFromPath: load, loadTiddlersFromSpecification: loadList} = $tw, isFar = ({filepath}) => !!filepath && !isIn(folder, filepath);
	$tw.loadTiddlersFromPath = (at, ...more) => {
		const all = load(at, ...more);
		return at === start(folder) ? all.filter(isFar).concat(all.filter(file => !isFar(file))) : all;
	};
	$tw.loadTiddlersFromSpecification = (at, ...more) => { lists.add(at); return loadList(at, ...more); };
}
/*
Would it read a new .tid in the folder `wanted` the next time? Where there is a tiddlywiki.files in a folder, it reads nothing but what that names, and what is new goes to where it is
never seen again, unless the wiki has been set up with care.
*/
function reads(folder, wanted) {
	const has = at => fs.existsSync(path.join(at, "tiddlywiki.files")), whole = at => !has(wanted) && (at === wanted || (isIn(at, wanted) && path.relative(at, wanted).split(path.sep).every((_, i, all) => !has(path.join(at, ...all.slice(0, i))))));
	const named = [...lists].flatMap(at => ((json(path.join(at, "tiddlywiki.files")) || {}).directories || []).map(one => typeof one === "string" ? {whole: path.resolve(at, one)} : Object.assign({}, one, {at: path.resolve(at, one.path || ".")})));
	return whole(start(folder)) || named.some(one => one.whole ? whole(one.whole) : !!one.isTiddlerFile && new RegExp(one.filesRegExp || "").test("One.tid") && (one.at === wanted || (!!one.searchSubdirectories && isIn(one.at, wanted))));
}

/*
Once the wiki has been read: {folders: where it would write but may not, needed: whether it has no place for changes otherwise, bound: whether none is in the wiki itself}.
An included wiki counts as one folder.
*/
function find($tw, folder) {
	const home = $tw.boot.wikiTiddlersPath, own = homeOf($tw, folder), wikis = [...included(folder)], folders = new Set(own === home ? [] : [home]);
	for(const {filepath} of Object.values($tw.boot.files)) { if(isOutside(filepath)) { folders.add(wikis.find(wiki => isIn(wiki, filepath)) || path.dirname(filepath)); } }
	return {folders: [...folders].filter(one => ![...folders].some(other => other !== one && isIn(other, one))), needed: folders.size > 0 && !reads(folder, own), bound: !reads(folder, isIn(folder, home) ? home : start(folder))};
}

/*
A .json from elsewhere stays the file it is, and only the tiddler that has been changed or deleted is replaced in it: other wikis may use the file as well. TiddlyWiki would delete
it with all that is in it, and the folder, too, if it is empty then.
*/
function listIn(file) {
	const all = /\.json$/i.test(file) ? json(file) : null;
	return Array.isArray(all) && all.every(one => !!one && typeof one === "object") ? all : null;
}
const real = file => { try { return fs.realpathSync(file); } catch(e) { return file; } };
const mayChange = file => { try { fs.accessSync(file, fs.constants.W_OK); return !isOutside(file) && !isOutside(real(file)); } catch(e) { return false; } };
const isInList = (file, title) => mayChange(file) && (listIn(file) || []).some(one => one.title === title);
// fields: null if it is to go
function putInList(file, title, fields) {
	const text = fs.readFileSync(file, "utf8"), all = JSON.parse(text).flatMap(one => one.title !== title ? [one] : fields ? [fields] : []);
	// Like writeWiki() in save.js, which needs what Node does not allow in here
	const target = real(file), {mode, nlink} = fs.statSync(target), temp = path.join(path.dirname(target), "." + path.basename(target) + ".tdsave"), next = JSON.stringify(all, null, /^\s*\[\s*\n/.test(text) ? 4 : 0);
	if(nlink > 1) { return fs.writeFileSync(target, next); }
	try {
		fs.writeFileSync(temp, next, {mode: mode & 0o777});
		fs.renameSync(temp, target);
	} catch(e) {
		fs.rmSync(temp, {force: true});
		throw e;
	}
}

module.exports = {isOutside, isIn, homeOf, watch, find, isInList, putInList, lists};
