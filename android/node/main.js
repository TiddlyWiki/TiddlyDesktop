/*
The brain of the Android app: a small Node process with the same code for saving, copying and serving wikis
as on the desktop. The Kotlin side asks it over a socket in the app's private folder; no port is opened.

Environment: TD_DATA the user's data, TD_SOCKET where to listen. Leaves when its standard input closes, which
is when the app has gone, and only after the last write.
*/
"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const app = __dirname, boot = path.join(app, "tiddlywiki", "boot", "boot.js"), empty = path.join(app, "resources", "empty.html"), {TD_DATA: data, TD_SOCKET: socket} = process.env;
const {State} = require("./brain/state"), saving = require("./brain/save"), files = require("./brain/files"), wikis = require("./brain/wikis"), {FolderServer, stopAll} = require("./brain/folder-server");

const state = new State(path.join(data, "state.json")), servers = new Map(); // window, or "backstage" -> FolderServer
const tell = (event, value) => process.stdout.write("@" + JSON.stringify([event, value]) + "\n");
// The TiddlyDesktop plugin comes with the app, found the way TiddlyWiki finds any extra plugin library
process.env.TIDDLYWIKI_PLUGIN_PATH = path.join(app, "resources", "plugins");

async function serve(window, folder, network, onProblem) {
	let server = servers.get(window);
	if(!server) { servers.set(window, server = new FolderServer(folder, boot, network, onProblem)); }
	await server.start();
	return server.socket;
}

const calls = {
	inspect: ({path: target}) => ({found: files.inspect(target), exists: fs.existsSync(target), folder: fs.existsSync(target) && fs.statSync(target).isDirectory()}),
	// Resolves with true, or with the reason why not, like on the desktop
	save({own, claimed, kind, url}, text) {
		const {noBackups, backupPath} = state.data.settings;
		return saving.save({own, claimed, text, kind, backups: !noBackups.includes(url), backupPath});
	},
	create: ({path: target, kind}) => { wikis.create(target, kind, empty); return target; },
	// `text` is what the app has found at a web address, nothing if it could not be reached
	copy: ({source, dest, open}, text) => wikis.copy(source, dest, {empty, version: require("./tiddlywiki/package.json").version, backupPath: state.data.settings.backupPath,
		isOpen: p => open.includes(p), fetch: async() => { if(!text) { throw new Error(source + " could not be reached."); } return {ok: true, text: async() => text}; }}),
	backstage: () => serve("backstage", wikis.backstageFolder(data, ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"]), null, () => {}),
	folder({window, path: folder, url, title}) {
		let network = null;
		const problem = message => tell("network-problem", {title, message});
		try { network = wikis.networkOf(folder, state.data.settings.network[url]); } catch(e) { problem(e.message); }
		return serve(window, folder, network, problem);
	},
	async "stop-folder"({window}) {
		const server = servers.get(window);
		servers.delete(window);
		if(server) { await server.stop(); }
	},
	"may-show": ({wiki, file}) => wikis.mayShow(state, wiki, path.resolve(file)),
	grant: ({wiki, target}) => { if(!files.contains(path.dirname(wiki), target)) { state.grant(wiki, target); } },
	backups({path: file}) {
		const folder = saving.backupFolder(file, state.data.settings.backupPath);
		fs.mkdirSync(folder, {recursive: true});
		return folder;
	},
	state: ({section, value}) => { state.set(section, value); },
	flush: () => { state.flush(); }
};

http.createServer(async(request, response) => {
	const chunks = [];
	for await (const chunk of request) { chunks.push(chunk); }
	let answer;
	try {
		const name = request.url.slice(1);
		if(!Object.hasOwn(calls, name)) { throw new Error("No such call: " + name); }
		const result = await calls[name](JSON.parse(decodeURIComponent(request.headers["x-args"] || "{}")), Buffer.concat(chunks).toString("utf8"));
		answer = {result: result === undefined ? null : result};
	} catch(e) {
		answer = {error: e.message || String(e)};
	}
	response.setHeader("content-type", "application/json");
	response.end(JSON.stringify(answer));
}).listen(socket, () => tell("ready", process.version));

process.stdin.resume();
process.stdin.on("end", async() => {
	state.flush();
	await stopAll();
	process.exit(0);
});
