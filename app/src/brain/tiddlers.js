/*
The tiddlers inside a wiki file: reading them, and putting changed ones back. For every TiddlyWiki 5 and Classic.

There are two ways to store tiddlers. Since 5.2.0 there is a <script> with JSON, one tiddler per line. Everything
before, and Classic, has a <div id="storeArea"> with a <div> for each. Fields are strings, exactly as in the file.
*/
"use strict";
const JSON_STORE = /<script class="tiddlywiki-tiddler-store" type="application\/json">([^<]*)<\/script>/g, DIV_STORE = /<div id=["']?storeArea["']?[^>]*>/;
const decode = s => s.replace(/&(lt|gt|quot|amp);/g, (m, name) => ({lt: "<", gt: ">", quot: "\"", amp: "&"})[name]);
const encode = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function attributes(source) {
	const fields = Object.create(null);
	for(const [, name, value] of source.matchAll(/([^\s"'>/=]+)="([^"]*)"/g)) { fields[name] = decode(value); }
	return fields;
}

// One <div> of a storeArea. Before Classic 2.2, the name was in "tiddler" and line breaks were written as \n.
const TIDDLER = /\s*<div((?:\s+[^\s"'>/=]+(?:="[^"]*")?)*)\s*>(?:\s*<pre>([^<]*)<\/pre>\s*|([^<]*))<\/div>/y;
function fromDiv(match) {
	const fields = attributes(match[1]);
	if(fields.title === undefined && fields.tiddler !== undefined) {
		fields.title = fields.tiddler;
		delete fields.tiddler;
	}
	fields.text = match[2] !== undefined ? decode(match[2]) : decode(match[3]).replace(/\\n/g, "\n").replace(/\\s/g, "\\");
	return fields;
}
const toDiv = ({text = "", ...fields}) => "\n<div" + Object.entries(fields).map(([k, v]) => " " + k + "=\"" + encode(v) + "\"").join("") + ">\n<pre>" + encode(text) + "</pre>\n</div>";
const toJson = tiddlers => "[\n" + tiddlers.map(t => JSON.stringify(t).replace(/</g, "\\u003C")).join(",\n") + "\n]";

const isEncrypted = text => /<pre id=["']?encryptedStoreArea["']?[^>]*>\s*[^<\s]/.test(text);

/*
Returns null when no tiddlers can be seen: an encrypted wiki, or something else altogether. Otherwise
{tiddlers: Map of title -> fields, frame: everything around the tiddlers, build(tiddlers) -> the text of a file with these}
*/
function read(text) {
	if(isEncrypted(text)) { return null; }
	const tiddlers = new Map(), stores = [...text.matchAll(JSON_STORE)];
	const add = fields => { if(fields && typeof fields.title === "string") { tiddlers.set(fields.title, fields); } };
	// 5.2 and later keep an empty storeArea as well, and TiddlyWiki reads both
	const open = DIV_STORE.exec(text), raw = new Map();
	let from = 0, to = 0;
	if(open) {
		from = to = TIDDLER.lastIndex = open.index + open[0].length;
		for(let m; (m = TIDDLER.exec(text)); to = TIDDLER.lastIndex) {
			const fields = fromDiv(m);
			raw.set(fields, m[0]);
			add(fields);
		}
	}
	try {
		for(const [, json] of stores) { JSON.parse(json).forEach(add); }
	} catch(e) { return null; }
	if(!open && !stores.length) { return null; }
	const last = stores[stores.length - 1], intoJson = !!last && tiddlers.size > raw.size;
	// Everything goes into one store, and the others are left empty
	const build = all => {
		const list = [...all.values()], pieces = [];
		if(open) { pieces.push([from, to, intoJson ? "" : list.map(t => raw.get(t) || toDiv(t)).join("")]); }
		for(const s of stores) { pieces.push([s.index, s.index + s[0].length, s[0].slice(0, s[0].indexOf(">") + 1) + (intoJson && s === last ? toJson(list) : "[]") + "</script>"]); }
		let out = "", at = 0;
		for(const [a, b, piece] of pieces.sort((x, y) => x[0] - y[0])) { out += text.slice(at, a) + piece; at = b; }
		return out + text.slice(at);
	};
	return {tiddlers, frame: build(new Map()), build};
}

// ---- Pieces of a file, for keeping many versions of it ----

/*
Cuts the text before every tiddler, and after the last. Inside JSON a quotation mark of the content is always escaped, and inside a
storeArea a "<" is, so what looks like the start of a tiddler is one. At worst, a piece is larger than need be.
*/
function split(text) {
	const pieces = [], seam = /\n(?=\{"|<div )|\},(?=\{")|\}(?=\n?\]<\/script>)|<\/pre>\n<\/div>(?=\n<\/div>)/g;
	let at = 0;
	for(let m; (m = seam.exec(text));) { pieces.push(text.slice(at, seam.lastIndex)); at = seam.lastIndex; }
	pieces.push(text.slice(at));
	return pieces;
}

// The title of the tiddler in a piece, without reading all of it, or null
function titleOf(piece) {
	try {
		if(piece.startsWith("{\"")) {
			const m = /"title":("(?:[^"\\]|\\.)*")/.exec(piece);
			return m && JSON.parse(m[1]);
		}
		const m = /^<div [^>]*?\b(?:title|tiddler)="([^"]*)"/.exec(piece);
		return m && !/^<div id=/.test(piece) ? decode(m[1]) : null;
	} catch(e) { return null; }
}

function fromPiece(piece) {
	if(piece.startsWith("{\"")) {
		return JSON.parse(piece.slice(0, piece.lastIndexOf("}") + 1));
	}
	TIDDLER.lastIndex = 0;
	const m = TIDDLER.exec(piece);
	return m && fromDiv(m);
}

// TiddlyWiki has the fields in another order once it has read a tiddler from its own file. That is not a change.
const inOrder = fields => Object.fromEntries(Object.keys(fields).sort().map(name => [name, fields[name]]));

module.exports = {read, split, titleOf, fromPiece, toJson, inOrder, isEncrypted};
