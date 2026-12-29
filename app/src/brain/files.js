/*
Telling wikis apart, and serving a wiki's own folder to it.
*/
"use strict";
const fs = require("fs"), path = require("path"), {Readable} = require("stream"), {pathToFileURL} = require("url"), {isEncrypted} = require("./tiddlers");

// What a wiki in a single file may be called. A link that names one ends with this, see links.js.
const EXTENSIONS = ["html", "htm", "hta", "tw", "twd"], isPage = name => EXTENSIONS.includes(path.extname(name).slice(1).toLowerCase());

const MIME = {html: "text/html", htm: "text/html", hta: "text/html", tw: "text/html", twd: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json",
	txt: "text/plain", tid: "text/plain", md: "text/markdown", xml: "text/xml", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg",
	jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon", pdf: "application/pdf",
	mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", oga: "audio/ogg", wav: "audio/wav", flac: "audio/flac", mp4: "video/mp4",
	webm: "video/webm", ogv: "video/ogg", mov: "video/quicktime", m4v: "video/x-m4v", mkv: "video/x-matroska", "3gp": "video/3gpp", aac: "audio/aac", opus: "audio/ogg",
	bmp: "image/bmp", apng: "image/apng", jfif: "image/jpeg", tif: "image/tiff", tiff: "image/tiff", heic: "image/heic", jxl: "image/jxl", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf"};
const TEXT = /^text\/|json|svg/;

/*
What is this? Returns {kind, twice, encrypted}, or null when it is not something we can open. kind is "tw5", "classic" or "folder".

Every Classic from 2.0 to 2.10 has a shadowArea element and TW5 never writes one. The obvious markers
mislead: TW5 also writes a storeArea and even poses as Classic through window.version.

twice: TW5 before 5.1.23, whose saver decodes its own address twice and trips over a % in it. An encrypted
wiki, or one with an external core, also counts as such because the marker cannot be seen; that does no harm.
*/
function inspect(target) {
	let stat;
	try { stat = fs.statSync(target); } catch(e) { return null; }
	if(stat.isDirectory()) { return fs.existsSync(path.join(target, "tiddlywiki.info")) ? {kind: "folder", twice: false} : null; }
	if(!isPage(target)) { return null; }
	const text = fs.readFileSync(target, "latin1");
	// Other programs have .tw files as well, such as Twine
	if(/\.twd?$/i.test(target) && !isWiki(text)) { return null; }
	return kindIn(text) === "classic" ? {kind: "classic", twice: false} : {kind: "tw5", twice: !text.includes("customSaver"), encrypted: isEncrypted(text)};
}

/*
Which TiddlyWiki is in a file: {kind: "tw5" | "classic", version}, or null. Both kinds say so near the beginning, so there is no need to
read many megabytes for it.
*/
function versionOf(file) {
	const bytes = Buffer.alloc(300000);
	let length;
	try {
		const handle = fs.openSync(file, "r");
		try { length = fs.readSync(handle, bytes, 0, bytes.length, 0); } finally { fs.closeSync(handle); }
	} catch(e) { return null; }
	const text = bytes.toString("latin1", 0, length), tw5 = /<meta name="tiddlywiki-version" content="([\w.+-]+)"/.exec(text), classic = /\bversion ?= ?\{ ?title: ?"TiddlyWiki", ?major: ?(\d+), ?minor: ?(\d+), ?revision: ?(\d+)/.exec(text);
	// What an encrypted wiki has in it comes before all the programs
	return tw5 ? Object.assign({kind: "tw5", version: tw5[1]}, isEncrypted(text) && {encrypted: true}) : classic ? {kind: "classic", version: classic.slice(1).join(".")} : null;
}

// Is version a older than b, of TiddlyWiki or of a plugin, which may say no more than "1.2"? For TiddlyWiki itself, a prerelease and the release after it are the same.
function older(a, b) {
	const parts = v => { const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.\d+)*(-[^+]*)?/.exec(v) || []; return [+m[1] || 0, +m[2] || 0, +m[3] || 0, m[4] ? 0 : 1]; }, x = parts(a), y = parts(b), at = x.findIndex((n, i) => n !== y[i]);
	return at >= 0 && x[at] < y[at];
}

// Something a wiki would want to show from elsewhere: pictures, sound, video, PDF. Never documents or settings.
const isMedia = file => /^(?:image|audio|video|font)\/|pdf$/.test(MIME[path.extname(file).slice(1).toLowerCase()] || "");

// A link in a wiki opens these with the program that the system has for them. Everything else is only shown in its folder: a wiki must not be able to start programs.
const DOCUMENTS = new Set("txt md markdown csv tsv log json xml tex bib rtf odt ods odp odg doc docx xls xlsx ppt pptx pages numbers key epub mobi azw3 djvu ics vcf gpx kml geojson drawio excalidraw xopp".split(" ")),
	isDocument = file => {
		// What counts is what a link in the file system leads to
		const real = fs.realpathSync(file), extension = path.extname(real).slice(1).toLowerCase();
		return (/^(?:image|audio|video)\/|pdf$/.test(MIME[extension] || "") || DOCUMENTS.has(extension)) && fs.statSync(real).isFile();
	};

// Changes whenever somebody writes to the file
const stampOf = file => { const s = fs.statSync(file); return s.mtimeMs + " " + s.size + " " + s.ino; };

const contains = (root, file) => file === root || file.startsWith(root.endsWith(path.sep) ? root : root + path.sep);

// The absolute path for a request below `root`, or null if it would leave it
function inside(root, urlPath) {
	let rel;
	try { rel = decodeURIComponent(urlPath); } catch(e) { return null; }
	if(rel.includes("\0")) { return null; }
	const full = path.resolve(root, "." + path.sep + rel);
	return contains(root, full) ? full : null;
}

// Of the files that a field in a page accepts, given as ".tid", "image/png" or "image/*"
const extensionsFor = accept => accept.startsWith(".") ? [accept.slice(1)] : Object.keys(MIME).filter(extension => accept.endsWith("/*") ? MIME[extension].startsWith(accept.slice(0, -1)) : MIME[extension] === accept);
const typeOf = file => MIME[path.extname(file).slice(1).toLowerCase()] || "application/octet-stream";

// Answer with a file, honouring Range so that audio and video can seek
async function serveFile(file, request) {
	let stat;
	try { stat = await fs.promises.stat(file); } catch(e) { return new Response("Not found", {status: 404}); }
	if(!stat.isFile()) { return new Response("Not found", {status: 404}); }
	const type = typeOf(file),
		headers = {"content-type": type + (TEXT.test(type) ? "; charset=utf-8" : ""), "accept-ranges": "bytes", "cache-control": "no-cache"},
		range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") || "");
	let start = 0, end = stat.size - 1, status = 200;
	if(range && (range[1] || range[2])) {
		start = range[1] ? +range[1] : Math.max(0, stat.size - range[2]);
		end = range[1] && range[2] ? Math.min(+range[2], end) : end;
		if(start > end) { return new Response("", {status: 416, headers: {"content-range": "bytes */" + stat.size}}); }
		status = 206;
		headers["content-range"] = "bytes " + start + "-" + end + "/" + stat.size;
	}
	headers["content-length"] = String(end - start + 1);
	const body = request.method === "HEAD" || !stat.size ? null : Readable.toWeb(fs.createReadStream(file, {start, end}));
	return new Response(body, {status, headers});
}

/*
Where a file is, written the way TiddlyWiki writes it. TiddlyWiki compares its own address with that of a file to find the
way from one to the other. Node encodes other characters than encodeURI does, and with a "~" in the path it found none.
*/
const fileUrl = file => pathToFileURL(file).href.split("/").map(part => encodeURI(decodeURIComponent(part)).replace(/[#?]/g, encodeURIComponent)).join("/");

// Takes away what is not needed any more. On Windows that fails while something else, such as a virus scanner, reads it. Then it stays.
function tidy(file) {
	try { fs.rmSync(file, {recursive: true, force: true}); } catch(e) { /* until the next time */ }
}

// Is a text a wiki at all, and which kind? What somebody has written in a tiddler does not count, there a "<" is never written as such.
const isWiki = text => /<[^<>]*\bid=["']?(?:shadowArea|storeArea|encryptedStoreArea)\b|<[^<>]*\bclass=["']?tiddlywiki-tiddler-store\b/.test(text), kindIn = text => text.includes("shadowArea") && /<[^<>]*\bid=["']?shadowArea\b/.test(text) ? "classic" : "tw5";

// As the system writes it: on Windows and a Mac, the same folder can be written in many ways. A link becomes what it leads to.
const real = file => { try { return fs.realpathSync.native(file); } catch(e) { return path.resolve(file); } };

module.exports = {real, EXTENSIONS, isPage, inspect, isWiki, kindIn, versionOf, older, isMedia, isDocument, extensionsFor, typeOf, contains, inside, serveFile, fileUrl, tidy, stampOf};
