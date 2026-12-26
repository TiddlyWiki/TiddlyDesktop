/*
Runs one folder wiki's own TiddlyWiki server, in its own Node process, on a socket instead of a port.
TiddlyWiki itself is unmodified. Arguments: path of boot.js, wiki folder, then optionally the settings
for a second server that other computers can reach. TD_SOCKET names the socket.
*/
"use strict";
const [boot, folder, ...network] = process.argv.slice(2);
const $tw = require(boot).TiddlyWiki();

$tw.hooks.addHook("th-server-command-post-start", (server, nodeServer) => {
	const own = server.get("port") === "TD_SOCKET";
	nodeServer.on("listening", () => { if(own) { process.send({ready: true}); } });
	nodeServer.on("error", e => {
		// A port that is taken is no reason to keep the user out of their wiki
		if(!own) { return process.send({networkError: e.message}); }
		console.error(e.message);
		process.exit(1);
	});
});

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
		if(!busy() || Date.now() - started > 15000) { process.exit(busy() ? 2 : 0); }
		setTimeout(check, 20);
	})();
}
process.on("message", m => { if(m === "stop") { stop(); } });
// The app has gone, however it went: finish writing and leave
process.on("disconnect", stop);

$tw.boot.argv = [folder, "--listen", "port=TD_SOCKET", "host="].concat(network.length ? ["--listen", ...network] : []);
$tw.boot.boot();
