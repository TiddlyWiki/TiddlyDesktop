/*
Pictures, sound, video and PDFs that lie beside a wiki, or in the "files" of a wiki folder, and that a tiddler names in _canonical_uri. A sync takes them along, see
devices.js. Nothing else, and none that lies elsewhere: what a wiki names may have been written by another device.
*/
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), {isMedia, contains, stampOf, tidy} = require("./files");

const namedIn = tiddlers => [...new Set(tiddlers.map(fields => fields._canonical_uri).filter(uri => typeof uri === "string" && uri))];
// The places in these tiddlers that the wiki has not named before. named(): the addresses that it has
function newlyNamed(tiddlers, named, kind) {
	const {places} = sort(namedIn(tiddlers), kind), before = new Set(places.length ? sort(named(), kind).places : []);
	return places.filter(place => !before.has(place));
}

/*
Where such an address leads, seen from the wiki: "pictures/cat.jpg". false if it is somewhere else on this device or no such file, and null if it is not on this device
at all. In a wiki folder, TiddlyWiki's server only has what is in "files".
*/
function placeOf(uri, kind) {
	uri = uri.trim();
	if(/^file:/i.test(uri)) { return false; }
	if(/^[a-z][\w+.-]+:|^[/\\]{2}/i.test(uri)) { return null; }
	if(/^[a-z]:/i.test(uri)) { return false; }
	let way = uri.replace(/[?#].*$/, "");
	try { way = decodeURIComponent(way); } catch(e) { /* as it is */ }
	way = way.replace(/\\/g, "/");
	if(kind === "folder") { way = way.replace(/^\/+/, ""); }
	way = path.posix.normalize(way);
	if(!way || /^(?:\.\.?)?(?:\/|$)/.test(way) || /[\u0000-\u001f]/.test(way) || !isMedia(way) || (kind === "folder" && !way.startsWith("files/"))) { return false; }
	return way;
}
// {places: the different ones of these addresses, stay: how many of them stay where they are}
function sort(uris, kind) {
	const all = uris.map(uri => placeOf(uri, kind)), places = [...new Set(all.filter(Boolean))];
	return {places, stay: all.filter(place => place === false).length};
}

const real = p => fs.promises.realpath(p).catch(() => null);
const rootOf = (wiki, kind) => kind === "folder" ? wiki : path.dirname(wiki);
// The file at this place: {file, size, stamp}, or null
async function find(root, place) {
	const file = await real(path.join(root, ...place.split("/"))), home = await real(root);
	// A link may lead anywhere, also to something with another name
	if(!file || !home || !contains(home, file) || !isMedia(file)) { return null; }
	const stat = await fs.promises.stat(file).catch(() => null);
	return stat && stat.isFile() ? {file, size: stat.size, stamp: stampOf(file)} : null;
}
const isMissing = async(root, place) => fs.promises.lstat(path.join(root, ...place.split("/"))).then(() => false, e => e.code === "ENOENT");

// Windows would take a part of such a name for something else
const isOdd = place => process.platform === "win32" && place.split("/").some(part => /[<>:"|?*]|[. ]$/.test(part) || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part));
// Puts a file that is complete to its place, unless there is something by now. Returns whether it has.
async function put(root, place, from) {
	const target = path.join(root, ...place.split("/")), home = await real(root);
	if(isOdd(place) || !isMedia(target) || !home) { throw new Error("There can be no file at " + place); }
	let above = path.dirname(target);
	while(!fs.existsSync(above)) { above = path.dirname(above); }
	if(!contains(home, await real(above))) { throw new Error("This leads out of the folder: " + place); }
	await fs.promises.mkdir(path.dirname(target), {recursive: true});
	if(!await isMissing(root, place)) { return false; }
	try { await fs.promises.rename(from, target); } catch(e) {
		if(e.code !== "EXDEV") { throw e; }
		// Another disk. Nobody may see half a picture.
		const beside = path.join(path.dirname(target), "." + path.basename(target).slice(0, 100) + ".tdpart");
		try {
			await fs.promises.copyFile(from, beside);
			await fs.promises.rename(beside, target);
		} catch(e2) { tidy(beside); throw e2; }
		tidy(from);
	}
	return true;
}

/*
Somebody brings a file into a wiki folder as an external attachment. TiddlyWiki's server only gives out what is in "files", so a file from elsewhere is copied there. Returns the
address that leads to it. A second file of the same name gets a number, unless it is the same one again. One after the other, or two of the same name would take the same place.
*/
let before = Promise.resolve();
const take = (wiki, file) => before = before.catch(() => { /* somebody else has heard of it */ }).then(() => bring(path.join(wiki, "files"), file));
async function bring(root, file) {
	const address = way => ["files"].concat(way.split(path.sep)).map(encodeURIComponent).join("/");
	if(!(await fs.promises.stat(file)).isFile()) { throw new Error("This is not a file: " + file); }
	for(const [home, at] of [[path.resolve(root), path.resolve(file)], [await real(root), await real(file)]]) { if(home && at && contains(home, at)) { return address(path.relative(home, at)); } }
	await fs.promises.mkdir(root, {recursive: true});
	// The folder may be on its way to another system
	const name = path.basename(file).replace(/[/\\:*?"<>|\u0000-\u001f]/g, "_"), {name: stem, ext} = path.parse(name);
	for(let i = 1; ; i++) {
		const way = i === 1 ? name : stem + " " + i + ext, target = path.join(root, way);
		if(!await isMissing(root, way)) {
			if(await same(file, target)) { return address(way); }
			continue;
		}
		// Nobody may see half a picture
		const part = path.join(root, "." + crypto.randomBytes(8).toString("hex") + ".tdpart");
		try {
			await fs.promises.copyFile(file, part, fs.constants.COPYFILE_FICLONE);
			await fs.promises.rename(part, target);
		} catch(e) { tidy(part); throw e; }
		return address(way);
	}
}
async function same(a, b) {
	const [x, y] = await Promise.all([a, b].map(f => fs.promises.stat(f).catch(() => null)));
	if(!x || !y || !y.isFile() || x.size !== y.size) { return false; }
	const hash = async f => { const sum = crypto.createHash("sha256"); for await(const part of fs.createReadStream(f)) { sum.update(part); } return sum.digest("hex"); };
	return await hash(a) === await hash(b);
}

module.exports = {namedIn, newlyNamed, placeOf, sort, rootOf, find, isMissing, put, take};
