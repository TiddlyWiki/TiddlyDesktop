/*
Starts, talks to and stops the server process of a folder wiki.
*/
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http"), crypto = require("crypto"),
	{spawn} = require("child_process"), {Readable} = require("stream"), {ask, historyOf} = require("./helper"), {say} = require("./texts");

const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "host", "origin", "referer", "accept-encoding", "content-length"]);
const running = new Set();
/*
Milliseconds. Without these, a server that hangs would keep its wiki from ever saving again, and the program from ending.
alive: from its start to the first line of folder-child.js, which does not depend on the wiki
ready: from there until TiddlyWiki has started
silent: how long it may then say nothing at all, while it opens its socket or somebody waits for an answer
stop: it stops waiting for its last writes by itself after 15 s, and then keeps a version of the wiki
early: the same for one that is not ready yet, so nothing has been given to it
again: how long what it has accepted is remembered here, because it writes a moment later
*/
const LIMITS = {alive: 20000, ready: 180000, silent: 60000, stop: 45000, early: 5000, again: 10000};
// Counts only the time in which this program runs. A phone, or a computer that sleeps, stops all its programs at once, so nobody is late then.
function after(ms, what) {
	const step = Math.min(ms, 1000), timer = setInterval(() => { if((ms -= step) <= 0) { clearInterval(timer); what(); } }, step);
	return timer;
}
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
	languages: for the backstage wiki on a phone, what the user prefers, such as "de-AT,en". See speak.js.
	limits: others than LIMITS, for the tests
	*/
	constructor(folder, {bootPath, data, network = null, onNetworkError = () => {}, keep = true, languages = "", limits = {}}) {
		Object.assign(this, {folder, bootPath, data, network, onNetworkError, languages, history: keep ? historyOf(data, folder) : null, log: "", up: false, heard: 0, limits: Object.assign({}, LIMITS, limits), written: new Map()});
	}

	// Resolves once the server accepts requests. Safe to call again: restarts a server that has died.
	start() {
		if(!this.ready) {
			// The same wiki may have been closed a moment ago. Its last edits have to be on the disk before we read it.
			this.ready = Promise.all([...running].filter(s => s !== this && s.folder === this.folder && s.stopping).map(s => s.exited)).then(() => this.launch())
				// One that hangs is an accident of the computer, not of the wiki
				.catch(e => { if(!this.hung || this.stopping) { throw e; } return this.launch(); }).then(() => this.repeat());
			this.ready.catch(() => { this.ready = null; });
		}
		return this.ready;
	}

	launch() {
		this.stopping = this.hung = this.up = false;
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
			env: asNode({TD_SOCKET: this.socket, TD_HISTORY: this.history || "", TD_SPEAK: this.languages, TD_CACHE: cacheFile(this.data, this.bootPath)}),
			stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true
		});
		running.add(this);
		let timer = null;
		const within = (ms, what) => {
			clearInterval(timer);
			timer = after(ms, () => this.hang(child, "before it was " + what));
		};
		within(this.limits.alive, "alive");
		const note = d => { this.log = (this.log + d).slice(-8000); };
		child.stdout.on("data", note);
		child.stderr.on("data", note);
		this.exited = new Promise(resolve => child.once("exit", (code, signal) => {
			// It is started again when it is needed, so without this nobody would ever learn why
			if(!this.stopping) { console.error("The server of " + this.folder + " has ended (" + (signal || code) + ") " + this.log.trim()); }
			clearInterval(timer);
			this.ready = null;
			// It may not have written the last of what it had accepted
			if(this.stopping) { this.written.clear(); }
			this.died = Date.now();
			this.up = false;
			running.delete(this);
			fs.rm(this.dir, {recursive: true, force: true}, () => {});
			// Whoever starts this wiki again waits for this, so nobody else is at its versions
			(this.history ? ask("thin", {folder: this.history}) : Promise.resolve()).catch(() => {}).then(() => resolve(code));
		}));
		return new Promise((resolve, reject) => {
			child.on("message", m => {
				this.heard++;
				if(m.alive) { within(this.limits.ready, "ready"); }
				if(m.started) { within(this.limits.silent, "listening"); }
				if(m.ready) { clearInterval(timer); this.up = true; resolve(); setTimeout(() => makeCache(this.data, this.bootPath), 5000).unref(); }
				if(m.networkError) { this.onNetworkError(m.networkError); }
			});
			child.on("error", reject);
			this.exited.then(() => reject(new Error(this.log.trim() || say("Make/Stopped"))));
		});
	}

	hang(child, when) {
		this.hung = true;
		this.log += "\nIt hung " + when;
		child.kill("SIGKILL");
	}

	// Pass a fetch-style request to TiddlyWiki and stream its answer back
	async handle(request) {
		await this.start();
		const url = new URL(request.url), headers = {host: "localhost"}, {method} = request, path = url.pathname + url.search,
			body = request.body ? Buffer.from(await request.arrayBuffer()) : null;
		request.headers.forEach((v, k) => { if(!HOP.has(k)) { headers[k] = v; } });
		if(body) { headers["content-length"] = body.length; }
		const res = await this.pass({method, path, headers, body}), out = new Headers();
		if((method === "PUT" || method === "DELETE") && res.statusCode < 300) {
			const now = Date.now();
			for(const [old, {at}] of this.written) { if(now - at > this.limits.again) { this.written.delete(old); } }
			// Only the last word on each tiddler, and in the order in which they were said
			this.written.delete(path);
			this.written.set(path, {method, path, headers, body, at: now});
		}
		for(const [k, v] of Object.entries(res.headers)) { if(!HOP.has(k)) { out.set(k, String(v)); } }
		const empty = method === "HEAD" || [204, 205, 304].includes(res.statusCode);
		if(empty) { res.resume(); }
		return new Response(empty ? null : Readable.toWeb(res), {status: res.statusCode, headers: out});
	}
	async pass({method, path, headers, body}) {
		// One that is only slow says so as soon as it gets round to it. One that hangs would hold up everything its page wants to save.
		const {child} = this;
		let {heard} = this, missed = 0;
		const timer = setInterval(() => {
			if(heard !== this.heard) { heard = this.heard; missed = 0; }
			if(++missed > 6) { return this.hang(child, "while somebody waited for an answer"); }
			if(child.connected) { child.send("there?", () => { /* it may have died already */ }); }
		}, this.limits.silent / 6);
		try {
			return await new Promise((resolve, reject) => { http.request({socketPath: this.socket, path, method, headers}, resolve).on("error", reject).end(body || undefined); });
		} finally { clearInterval(timer); }
	}

	/*
	The server before this one has died. What it accepted in its last moments goes to this one, before anything else does: the page takes it
	for saved, and would even delete it, once it sees that the server does not have it.
	*/
	async repeat() {
		const writes = [...this.written.values()].filter(w => this.died - w.at < this.limits.again);
		for(const write of writes) {
			(await this.pass(write)).resume();
			write.at = Date.now(); // this one has only accepted it as well
		}
	}

	// Resolves when the last write has reached the disk and the process has gone
	stop() {
		const {child} = this;
		if(!child || child.exitCode !== null) { return Promise.resolve(); }
		this.stopping = true;
		if(child.signalCode !== null) { return this.exited; }
		const timer = after(this.up ? this.limits.stop : this.limits.early, () => child.kill("SIGKILL"));
		child.once("exit", () => clearInterval(timer));
		if(child.connected) { child.send("stop", () => { /* it may have died already */ }); }
		return this.exited;
	}
}

module.exports = {FolderServer, running, stopAll: () => Promise.all([...running].map(s => s.stop()))};
