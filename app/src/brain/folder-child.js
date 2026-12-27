/*
Runs one folder wiki's own TiddlyWiki server, in its own Node process, on a socket instead of a port.
TiddlyWiki itself is unmodified. Arguments: path of boot.js, wiki folder, then optionally the settings
for a second server that other computers can reach. TD_SOCKET names the socket, TD_HISTORY the folder for the versions
of the wiki, if they are wanted, and TD_CACHE the file with what V8 has compiled before. TD_SPEAK is there only for the backstage
wiki of a phone, which comes in all languages, and says which ones the user prefers.
*/
"use strict";
// From here on it may take as long as the wiki is large, see LIMITS in folder-server.js
process.send({alive: true});
require("./compile-cache").install(process.env.TD_CACHE);
const {History} = require("./history"), {toJson, inOrder} = require("./tiddlers");
const [boot, folder, ...network] = process.argv.slice(2);
const $tw = require(boot).TiddlyWiki();

$tw.hooks.addHook("th-server-command-post-start", (server, nodeServer) => {
	const own = server.get("port") === "TD_SOCKET";
	/*
	TiddlyWiki asks once, when it starts, where to save. If it gets no answer, it saves to a place named "undefined" from then on, is told
	that there is none, and nothing is saved until the page is loaded again. There is only one place, so take it for that.
	*/
	nodeServer.prependListener("request", request => { request.url = request.url.replace(/^([^?]*?\/recipes\/)undefined(?=\/)/, "$1default"); });
	if(own) { process.send({started: true}); }
	nodeServer.on("listening", () => { if(own) { process.send({ready: true}); } });
	nodeServer.on("error", e => {
		// A port that is taken is no reason to keep the user out of their wiki
		if(!own) { return process.send({networkError: e.message}); }
		console.error(e.message);
		process.exit(1);
	});
});

/*
The time machine for a folder wiki. A single file is a version each time it is saved. Here every tiddler is saved for
itself, so a version is the whole wiki as it was when it was opened, now and then while it is being changed, and at the end.
*/
const history = process.env.TD_HISTORY ? new History(process.env.TD_HISTORY) : null;
let timer = null;
const PASSING = /^\$:\/(?:StoryList|HistoryList|Import$|state\/|temp\/)/;
function keepVersion() {
	clearTimeout(timer);
	timer = null;
	if(!history || !$tw.wiki) { return; }
	const all = [];
	$tw.wiki.each((tiddler, title) => { if(!PASSING.test(title)) { all.push(inOrder(tiddler.getFieldStrings())); } });
	try {
		history.add("<script class=\"tiddlywiki-tiddler-store\" type=\"application/json\">" + toJson(all.sort((a, b) => a.title < b.title ? -1 : 1)) + "</script>");
	} catch(e) { console.error("This version could not be kept: " + e.message); }
}

/*
Leave only once everything is on disk. TiddlyWiki writes tiddler files a moment after it has accepted
them, so killing the server as its window closes would lose the last edit.
*/
let stopping = false;
function stop() {
	if(stopping) { return; }
	stopping = true;
	const started = Date.now(), busy = () => $tw.syncer && ($tw.syncer.numTasksInProgress > 0 || $tw.syncer.isDirty());
	(function check() {
		if(!busy() || Date.now() - started > 15000) {
			keepVersion();
			process.exit(busy() ? 2 : 0);
		}
		setTimeout(check, 20);
	})();
}
process.on("message", m => { if(m === "stop") { stop(); } else if(m === "there?") { process.send({there: true}); } });
// The app has gone, however it went: finish writing and leave
process.on("disconnect", stop);

if(process.env.TD_SPEAK) {
	const languages = require("./languages");
	require("./speak").install($tw, {list: languages.list(), load: languages.loader(boot, $tw), first: languages.pick(process.env.TD_SPEAK.split(","))});
}
$tw.boot.argv = [folder, "--listen", "port=TD_SOCKET", "host="].concat(network.length ? ["--listen", ...network] : []);
$tw.boot.boot(() => setTimeout(() => {
	keepVersion();
	$tw.wiki.addEventListener("change", () => { if(!timer) { timer = setTimeout(keepVersion, +process.env.TD_HISTORY_PAUSE || 60000); } });
}, 1500));
