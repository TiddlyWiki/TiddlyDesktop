/*
Runs one folder wiki's own TiddlyWiki server, in its own Node process, on a socket instead of a port.
TiddlyWiki itself is unmodified. Arguments: path of boot.js, wiki folder, then optionally the settings
for a second server that other computers can reach. TD_SOCKET names the socket, TD_HISTORY the folder for the versions
of the wiki, if they are wanted, TD_CLOSED says that it may read only what it needs, see foreign.js, and TD_CACHE is the file with what V8 has compiled before. TD_SPEAK is there only for the backstage
wiki of a phone, which comes in all languages, and says which ones the user prefers.
*/
"use strict";
const path = require("path");
// From here on it may take as long as the wiki is large, see LIMITS in folder-server.js
process.send({alive: true});
require("./compile-cache").install(process.env.TD_CACHE);
const {History} = require("./history"), {toJson, inOrder} = require("./tiddlers"), outside = require("./outside"), watching = require("./folder-watch");
const [boot, folder, ...network] = process.argv.slice(2);
if(process.env.TD_CLOSED) { require("./foreign").lookAbove(folder); }
const $tw = require(boot).TiddlyWiki();

$tw.hooks.addHook("th-server-command-post-start", (server, nodeServer) => {
	const own = server.get("port") === "TD_SOCKET";
	/*
	TiddlyWiki asks once, when it starts, where to save. If it gets no answer, it saves to a place named "undefined" from then on, is told
	that there is none, and nothing is saved until the page is loaded again. There is only one place, so take it for that.
	*/
	nodeServer.prependListener("request", request => { request.url = request.url.replace(/^([^?]*?\/recipes\/)undefined(?=\/)/, "$1default"); });
	if(own) { stayInPlace(); splitUp(); sync.begin(); if(others) { others.begin(); } process.send({started: true, outside: outside.find($tw, folder)}); }
	nodeServer.on("listening", () => { if(own) { process.send({ready: true}); } });
	nodeServer.on("error", e => {
		// A port that is taken is no reason to keep the user out of their wiki
		if(!own) { return process.send({networkError: e.message}); }
		console.error(e.message);
		process.exit(1);
	});
});

/*
A tiddler in a folder below "tiddlers" stays there when it is changed. TiddlyWiki would write it to where new ones go, unless "retain-original-tiddler-path" in
tiddlywiki.info says otherwise. That setting also makes a tiddler with all paths, which would be a change to the wiki. This is only what it does to the files.
A wiki that says no gets what it wants, and the filters in $:/config/FileSystemPaths still come first. A file with several tiddlers can not take one of them back.
*/
function stayInPlace() {
	if(((($tw.boot.wikiInfo || {}).config) || {})["retain-original-tiddler-path"] !== undefined) { return; }
	const all = Object.values($tw.boot.files), many = new Map();
	for(const {filepath} of all) { many.set(filepath, (many.get(filepath) || 0) + 1); }
	for(const file of all) {
		const place = path.relative($tw.boot.wikiTiddlersPath, file.filepath);
		if(!file.isEditableFile && path.dirname(place) !== "." && !place.startsWith("..") && !path.isAbsolute(place) && many.get(file.filepath) === 1) { Object.assign(file, {isEditableFile: true, originalpath: place}); }
	}
}

/*
A file may have several tiddlers in it, such as a .json from an export. When one of them is changed or deleted, TiddlyWiki gives that one a file of its own and deletes
the file it was in, and with it all the others, which nobody has touched. So here the others get files of their own first.
*/
function splitUp() {
	const {files} = $tw.boot, {deleteTiddlerFile: remove, generateTiddlerFileInfo: infoFor, saveTiddlerToFile: write} = $tw.utils, {syncer} = $tw, leaving = new Set();
	const inside = (file, but) => Object.keys(files).filter(title => title !== but && files[title].filepath === file && $tw.wiki.tiddlerExists(title));
	/*
	With "retain-original-tiddler-path", the new file of a tiddler that needs a .json, such as one with a space at the end of a field, has the name of the old one, and would
	take its place with the others still in it. TiddlyWiki gives it a number when it does not know that the old one was the file of this tiddler.
	*/
	$tw.utils.generateTiddlerFileInfo = (tiddler, options) => {
		const {fileInfo} = options, file = fileInfo && fileInfo.filepath;
		if(isFar(file) && outside.isInList(file, tiddler.fields.title)) { return Object.assign({}, fileInfo, {type: "application/json", hasMetaFile: false}); }
		// Where it comes from it may not be written, or not without the others in that file. So it gets a file in the wiki. An error would come back forever, and hold up what comes after it.
		const stays = isFar(file) && (outside.isOutside(file) || inside(file, tiddler.fields.title).length > 0);
		if(stays || outside.isOutside(path.join(options.directory, "x"))) { return infoFor(tiddler, Object.assign({}, options, {directory: outside.homeOf($tw, folder)}, stays ? {fileInfo: undefined} : {})); }
		const shared = file && (leaving.has(file) || inside(file, tiddler.fields.title).length);
		return infoFor(tiddler, shared ? Object.assign({}, options, {fileInfo: Object.assign({}, fileInfo, {filepath: undefined})}) : options);
	};
	const isFar = file => !!file && !outside.isIn(folder, file);
	const inList = (info, title, fields, end) => { try { outside.putInList(info.filepath, title, fields); } catch(e) { return end(e); } end(null, info); };
	$tw.utils.saveTiddlerToFile = (tiddler, info, end) => isFar(info.filepath) && outside.isInList(info.filepath, tiddler.fields.title) ? inList(info, tiddler.fields.title, tiddler.getFieldStrings({exclude: ["bag"]}), end) : write(tiddler, info, end);
	$tw.utils.deleteTiddlerFile = (info, end) => {
		const file = info.filepath, done = (...result) => { leaving.delete(file); end(...result); };
		const others = inside(file);
		if(isFar(file)) {
			const title = Object.keys(files).find(one => files[one] === info);
			if(title !== undefined && outside.isInList(file, title)) { return inList(info, title, null, end); }
			if(outside.isOutside(file) || others.length) { return end(null, info); }
		}
		leaving.add(file);
		const next = () => {
			const title = others.shift();
			if(title === undefined) { return remove(info, done); }
			syncer.syncadaptor.saveTiddler($tw.wiki.getTiddler(title), e => {
				// The file stays, and TiddlyWiki tries it all again
				if(e) { return done(e); }
				if(syncer.tiddlerInfo[title]) { syncer.tiddlerInfo[title].adaptorInfo = files[title]; }
				next();
			}, {tiddlerInfo: {}});
		};
		next();
	};
}

/*
The time machine for a folder wiki. A single file is a version each time it is saved. Here every tiddler is saved for
itself, so a version is the whole wiki as it was when it was opened, now and then while it is being changed, and at the end.
*/
const history = process.env.TD_HISTORY ? new History(process.env.TD_HISTORY) : null;
let timer = null, unkept = false;
const {PASSING} = watching, keepSoon = () => { if(!timer) { timer = setTimeout(keepVersion, +process.env.TD_HISTORY_PAUSE || 60000); } };
// instead: title -> what another program has written, while the user has changed the same tiddler
function keepVersion(instead) {
	clearTimeout(timer);
	timer = null;
	if(others && !instead) { others.kept(); }
	if(!history || !$tw.wiki) { return; }
	const all = [];
	$tw.wiki.each((tiddler, title) => { if(!PASSING.test(title) && !(instead && instead.has(title))) { all.push(inOrder(tiddler.getFieldStrings())); } });
	if(instead) { for(const tiddler of instead.values()) { all.push(inOrder(tiddler.getFieldStrings())); } keepSoon(); } else { unkept = false; }
	try {
		history.add("<script class=\"tiddlywiki-tiddler-store\" type=\"application/json\">" + toJson(all.sort((a, b) => a.title < b.title ? -1 : 1)) + "</script>");
	} catch(e) { console.error("This version could not be kept: " + e.message); }
}

// For a sync with other devices. It hears of every change, once that has been written.
const sync = require("./folder-sync")({$tw, folder, keepVersion, wroteInfo: () => { if(others) { others.wrote(path.join(folder, "tiddlywiki.info")); } }});
let edits = null;
function edited() {
	if(!$tw.syncer || !$tw.syncer.isDirty()) { edits = null; process.send({edited: true}, () => { /* the app has gone */ }); } else { edits = setTimeout(edited, 300); }
}
function answer({asks, what, args}) {
	Promise.resolve().then(() => sync[what](...args)).then(result => ({result}), e => ({error: e.message || String(e), changed: !!e.changed, key: e.key})).then(m => process.send(Object.assign({answers: asks}, m), () => { /* the app has gone */ }));
}

/*
Leave only once everything is on disk. TiddlyWiki writes tiddler files a moment after it has accepted
them, so killing the server as its window closes would lose the last edit.
*/
let stopping = false;
function stop() {
	if(stopping) { return; }
	stopping = true;
	if(others) { others.stop(); }
	const started = Date.now(), busy = () => $tw.syncer && ($tw.syncer.numTasksInProgress > 0 || $tw.syncer.isDirty());
	(function check() {
		if(busy() && Date.now() - started <= 15000) { return setTimeout(check, 20); }
		keepVersion();
		const code = busy() ? 2 : 0;
		// What has been written in the last moment is news as well. Nobody may be there any more to hear it.
		if(!edits || !process.connected) { process.exit(code); }
		setTimeout(() => process.exit(code), 1000);
		process.send({edited: true}, () => process.exit(code));
	})();
}
process.on("message", m => { if(m === "stop") { stop(); } else if(m === "look" || m === "look now") { if(others) { others.look(m !== "look"); } } else if(m === "there?") { process.send({there: true}); } else if(m && m.asks) { answer(m); } });
// The app has gone, however it went: finish writing and leave
process.on("disconnect", stop);

if(process.env.TD_SPEAK) {
	const languages = require("./languages");
	require("./speak").install($tw, {list: languages.list(), load: languages.loader(boot, $tw), first: languages.pick(process.env.TD_SPEAK.split(","))});
}
outside.watch($tw, folder);
// Other programs may write into the wiki as well. Nobody does into the backstage wiki of a phone.
const others = process.env.TD_SPEAK ? null : watching({$tw, folder, keep: keepVersion, wrote: () => { unkept = true; }, before: () => { if(unkept) { keepVersion(); } }, came: what => { process.send({came: what}, () => { /* the app has gone */ }); }});
$tw.boot.argv = [folder, "--listen", "port=TD_SOCKET", "host="].concat(network.length ? ["--listen", ...network] : []);
$tw.boot.boot(() => {
	$tw.wiki.addEventListener("change", changes => { if(!edits && !process.env.TD_SPEAK && Object.keys(changes).some(title => !PASSING.test(title))) { edits = setTimeout(edited, 300); } });
	setTimeout(() => {
		keepVersion();
		$tw.wiki.addEventListener("change", keepSoon);
		if(others) { others.start().catch(e => { console.error("Changes by other programs are not noticed: " + e.message); }); }
	}, 1500);
});
