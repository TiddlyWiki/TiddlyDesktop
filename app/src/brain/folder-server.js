/*
Starts, talks to and stops the server process of a folder wiki.
*/
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http"), crypto = require("crypto"),
	{spawn} = require("child_process"), {Readable} = require("stream"), {ask, historyOf} = require("./helper");

const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "host", "origin", "referer", "accept-encoding", "content-length"]);
const running = new Set();
const flags = process.allowedNodeEnvironmentFlags, asNode = env => Object.assign({}, process.env, {ELECTRON_RUN_AS_NODE: "1"}, env);

// What V8 has compiled for one version of TiddlyWiki and of Node, see compile-cache.js. Made once, when nobody is waiting.
// Not in a folder named "cache": Chromium has a "Cache" at the same place, and on Windows and macOS that is the same name.
let making = false;
const cacheFile = (data, bootPath) => path.join(data, "compiled", "server-" + require(path.join(path.dirname(bootPath), "..", "package.json")).version + "-" + process.versions.v8 + "-" + process.arch);
function makeCache(data, bootPath) {
	const file = cacheFile(data, bootPath), folder = path.join(data, "compiled", "empty");
	if(making || fs.existsSync(file)) { return; }
	making = true;
	try {
		fs.rmSync(path.dirname(file), {recursive: true, force: true});
		fs.mkdirSync(folder, {recursive: true});
		fs.writeFileSync(path.join(folder, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}));
	} catch(e) { return console.error("The compiled code could not be kept: " + e.message); }
	const child = spawn(process.execPath, [path.join(__dirname, "compile-cache-maker.js"), bootPath, folder, file], {env: asNode({}), stdio: "ignore", windowsHide: true});
	child.on("error", () => { /* it works without */ });
	child.unref();
}

class FolderServer {
	/*
	data: the folder with the user's data, for the versions of the wiki and the compile cache
	network: {host, port, credentials, readers, writers} to serve the wiki to other computers as well
	keep: whether to keep versions
	*/
	constructor(folder, {bootPath, data, network = null, onNetworkError = () => {}, keep = true}) {
		Object.assign(this, {folder, bootPath, data, network, onNetworkError, history: keep ? historyOf(data, folder) : null, log: ""});
	}

	// Resolves once the server accepts requests. Safe to call again: restarts a server that has died.
	start() {
		if(!this.ready) {
			// The same wiki may have been closed a moment ago. Its last edits have to be on the disk before we read it.
			this.ready = Promise.all([...running].filter(s => s !== this && s.folder === this.folder && s.stopping).map(s => s.exited)).then(() => this.launch());
			this.ready.catch(() => { this.ready = null; });
		}
		return this.ready;
	}

	launch() {
		this.stopping = false;
		// The directory is private to this user (0700), which is what keeps other accounts out
		this.dir = fs.mkdtempSync(path.join(os.tmpdir(), "td-"));
		this.socket = process.platform === "win32" ? "\\\\.\\pipe\\td-" + crypto.randomBytes(16).toString("hex") : path.join(this.dir, "s");
		// A folder wiki can contain server-side code. It may read, but write only to its own folder.
		// Older Node versions, as in the build for older Macs, know the switch by its first name.
		if(this.history) { fs.mkdirSync(this.history, {recursive: true}); }
		const args = [flags.has("--permission") ? "--permission" : "--experimental-permission", "--allow-fs-read=*"].concat(
			// Only the "folder/*" form, and no duplicates: Node 20 crashes when one entry contains another
			[...new Set([this.folder, fs.realpathSync(this.folder), fs.realpathSync(this.dir)].concat(this.history || []))].map(d => "--allow-fs-write=" + path.join(d, "*")),
			flags.has("--allow-net") ? ["--allow-net"] : [],
			[path.join(__dirname, "folder-child.js"), this.bootPath, this.folder],
			this.network ? Object.entries(this.network).filter(([, v]) => v).map(([k, v]) => k + "=" + v) : []);
		this.log = "";
		const child = this.child = spawn(process.execPath, args, {
			env: asNode({TD_SOCKET: this.socket, TD_HISTORY: this.history || "", TD_CACHE: cacheFile(this.data, this.bootPath)}),
			stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true
		});
		running.add(this);
		const note = d => { this.log = (this.log + d).slice(-8000); };
		child.stdout.on("data", note);
		child.stderr.on("data", note);
		this.exited = new Promise(resolve => child.once("exit", (code, signal) => {
			// It is started again when it is needed, so without this nobody would ever learn why
			if(!this.stopping) { console.error("The server of " + this.folder + " has ended (" + (signal || code) + ") " + this.log.trim()); }
			this.ready = null;
			running.delete(this);
			fs.rm(this.dir, {recursive: true, force: true}, () => {});
			// Whoever starts this wiki again waits for this, so nobody else is at its versions
			(this.history ? ask("thin", {folder: this.history}) : Promise.resolve()).catch(() => {}).then(() => resolve(code));
		}));
		return new Promise((resolve, reject) => {
			child.on("message", m => { if(m.ready) { resolve(); setTimeout(() => makeCache(this.data, this.bootPath), 5000).unref(); } else if(m.networkError) { this.onNetworkError(m.networkError); } });
			child.on("error", reject);
			this.exited.then(() => reject(new Error(this.log.trim() || "TiddlyWiki stopped while starting")));
		});
	}

	// Pass a fetch-style request to TiddlyWiki and stream its answer back
	async handle(request) {
		await this.start();
		const url = new URL(request.url), headers = {host: "localhost"},
			body = request.body ? Buffer.from(await request.arrayBuffer()) : null;
		request.headers.forEach((v, k) => { if(!HOP.has(k)) { headers[k] = v; } });
		if(body) { headers["content-length"] = body.length; }
		return new Promise((resolve, reject) => {
			const req = http.request({socketPath: this.socket, path: url.pathname + url.search, method: request.method, headers}, res => {
				const out = new Headers();
				for(const [k, v] of Object.entries(res.headers)) { if(!HOP.has(k)) { out.set(k, String(v)); } }
				const empty = request.method === "HEAD" || [204, 205, 304].includes(res.statusCode);
				if(empty) { res.resume(); }
				resolve(new Response(empty ? null : Readable.toWeb(res), {status: res.statusCode, headers: out}));
			});
			req.on("error", reject);
			req.end(body || undefined);
		});
	}

	// Resolves when the last write has reached the disk and the process has gone
	stop() {
		if(!this.child || this.child.exitCode !== null) { return Promise.resolve(); }
		this.stopping = true;
		if(this.child.connected) { this.child.send("stop", () => { /* it may have died already */ }); }
		return this.exited;
	}
}

module.exports = {FolderServer, running, stopAll: () => Promise.all([...running].map(s => s.stop()))};
