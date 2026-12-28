/*
The picture of a wiki in the list. It is the wiki's favicon, kept the way TiddlyWiki stores pictures: SVG as text, everything else as base64.
Each of these returns {type, text}, or null when there is nothing to show.
*/
"use strict";
const fs = require("fs"), path = require("path"), {fileURLToPath} = require("url"), files = require("./files"), {mayShow} = require("./wikis"), {rootOf} = require("./attachments");
const FAVICON = "$:/favicon.ico", LONGEST = 500000, SVG = "image/svg+xml";
const fields = (type, bytes) => bytes.length ? {type, text: type === SVG ? bytes.toString("utf8") : bytes.toString("base64")} : null;

/*
What the page of a wiki has said, see `icon` in page-tasks.js: a data: address, or that of a file. A file has to be in the folder of the wiki, or one that the user has
given to it. Nobody is asked about others just for this.
*/
function iconAt(state, {path: wiki, kind}, address) {
	if(typeof address !== "string" || address.length > LONGEST) { return null; }
	try {
		const data = /^data:(image\/[\w.+-]+)(?:;[^,;]*)*?(;base64)?,(.*)$/s.exec(address);
		if(data) { return fields(data[1], data[2] ? Buffer.from(decodeURIComponent(data[3]), "base64") : Buffer.from(decodeURIComponent(data[3]))); }
		if(!/^file:/.test(address)) { return null; }
		const file = fileURLToPath(address.replace(/[?#].*$/, "")), type = files.typeOf(file);
		if(!/^image\//.test(type) || !(files.contains(rootOf(wiki, kind), file) || mayShow(state, wiki, file) === "yes")) { return null; }
		const {size} = fs.statSync(file);
		return size * 4 / 3 > LONGEST ? null : fields(type, fs.readFileSync(file));
	} catch(e) { return null; }
}

// The same for a wiki that is not open, from its tiddlers. Only opening it shows a picture that is in a file.
function iconAmong(tiddlers) {
	const {type = "", text = "", _canonical_uri: uri} = tiddlers.find(t => t.title === FAVICON) || {};
	return !uri && text && text.length <= LONGEST && /^image\//.test(type) ? {type, text} : null;
}

module.exports = {FAVICON, iconAt, iconAmong};
