/*
Starts, talks to and stops the server process of a folder wiki.
*/
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http"), crypto = require("crypto"),
	{spawn} = require("child_process"), {Readable} = require("stream"), {ask, historyOf} = require("./helper"), foreign = require("./foreign"), {contains, real} = require("./files"), {say} = require("./texts");

const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "host", "origin", "referer", "accept-encoding", "content-length"]);
const running = new Set();
/*
A sync works with wikis that no window shows, too, see folders.js. It then has a server of its own. Two for the same folder would not know of each other, and one would
write over what the other has written. So the one of a window always comes first.
windows: the servers of windows, from the moment in which they are about to start; behind: folder -> the server of a sync
*/
const windows = new Set(), behind = new Map(), hearing = new Set(), coming = new Set(), keyOf = folder => path.resolve(folder);
const over = () => Object.assign(new Error("This server is not the one for its wiki any more"), {changed: true});
/*
Milliseconds. Without these, a server that hangs would keep its wiki from ever saving again, and the program from ending.
alive: from its start to the first line of folder-child.js, which does not depend on the wiki
ready: from there until TiddlyWiki has started
silent: how long it may then say nothing at all, while it opens its socket or somebody waits for an answer
stop: it stops waiting for its last writes by itself after 15 s, and then keeps a version of the wiki
early: the same for one that is not ready yet, so nothing has been given to it
again: how long what it has accepted is remembered here, because it writes a moment later
idle: how long one that no window needs stays after it has been asked something
*/
const LIMITS = {alive: 20000, ready: 180000, silent: 60000, stop: 45000, early: 5000, again: 10000, idle: 20000};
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
	const maker = path.join(__dirname, "compile-cache-maker.js"), args = [bootPath, folder, file];
	// Where Android translates Node for another processor, as on many Chromebooks and in the emulator, a new process now and then hangs before
	// it has begun, and this one waits for it for good. For something that is only nice to have, a thread will do.
	const child = process.platform === "android" ? new (require("worker_threads").Worker)(maker, {argv: args, stdout: true, stderr: true}) :
		spawn(process.execPath, [maker, ...args], {env: asNode({}), stdio: "ignore", windowsHide: true});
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
	alone: no window shows this wiki
	outside: other folders in which it may write as well, see isAllowed(); onOutside(folders, names, needed): asks the user about more of them, and resolves with whether it
	may. The names are how the wiki calls them. Both are to be remembered. needed: it can not be opened otherwise.
	*/
	constructor(folder, {bootPath, data, network = null, onNetworkError = () => {}, keep = true, languages = "", limits = {}, alone = false, outside = [], onOutside = null}) {
		Object.assign(this, {alone, outside, onOutside, refused: false, bound: false, anew: false, given: false, asked: new Map(), counter: 0, folder, bootPath, data, network, onNetworkError, languages, history: keep ? historyOf(data, folder) : null, log: "", up: false, heard: 0, limits: Object.assign({}, LIMITS, limits), written: new Map()});
	}

	// Resolves once the server accepts requests. Safe to call again: restarts a server that has died.
	start() {
		if(this.given) { return Promise.reject(over()); }
		if(!this.ready) {
			if(!this.alone) { windows.add(this); }
			// The same wiki may have been closed a moment ago, or a sync may be at it. The last edits have to be on the disk before we read it.
			this.ready = Promise.all([...running].filter(s => s !== this && s.folder === this.folder && s.stopping).map(s => s.exited).concat(this.alone ? [] : release(this.folder))).then(() => { if(this.given) { throw over(); } this.clear(); return this.launch(); })
				// One that hangs is an accident of the computer, not of the wiki
				.catch(e => { if(!this.hung || this.stopping) { throw e; } return this.launch(); }).then(() => this.repeat());
			const ready = this.ready;
			ready.catch(() => { if(this.ready === ready || !this.ready) { this.ready = null; windows.delete(this); } });
		}
		return this.ready;
	}

	launch() {
		this.stopping = this.hung = this.up = false;
		// The directory is private to this user (0700), which is what keeps other accounts out
		const dir = this.dir = fs.mkdtempSync(path.join(os.tmpdir(), "td-"));
		this.socket = process.platform === "win32" ? "\\\\.\\pipe\\td-" + crypto.randomBytes(16).toString("hex") : path.join(this.dir, "s");
		// A folder wiki can contain server-side code. It may read, but write only to its own folder.
		// Older Node versions, as in the build for older Macs, know the switch by its first name.
		if(this.history) { fs.mkdirSync(this.history, {recursive: true}); }
		// Another device can write into it, and so put programs into it. Then it can read no more than it needs.
		const closed = foreign.isForeign(this.data, this.folder), cache = cacheFile(this.data, this.bootPath);
		if(closed && [].concat(infoIn(this.folder).includeWikis || []).length) { throw new Error(say("Sync/Includes")); }
		const args = [flags.has("--permission") ? "--permission" : "--experimental-permission"].concat(
			closed ? foreign.together([this.folder, this.dir, this.history, path.dirname(cache), ...foreign.programs(this.bootPath)]).map(d => "--allow-fs-read=" + path.join(d, "*")) : "--allow-fs-read=*",
			closed && this.network && this.network.credentials ? "--allow-fs-read=" + path.resolve(this.folder, this.network.credentials) : []).concat(
			// Only the "folder/*" form. What another device has put into the wiki does not get out of it.
			foreign.together([this.folder, this.dir, this.history, ...(closed ? [] : this.outside.filter(f => this.isAllowed(f)))]).map(d => "--allow-fs-write=" + path.join(d, "*")),
			flags.has("--allow-net") ? ["--allow-net"] : [],
			[path.join(__dirname, "folder-child.js"), this.bootPath, this.folder],
			this.network ? Object.entries(this.network).filter(([, v]) => v).map(([k, v]) => k + "=" + v) : []);
		this.log = "";
		const child = this.child = spawn(process.execPath, args, {
			env: Object.assign(closed ? foreign.environment() : Object.assign({}, process.env), {ELECTRON_RUN_AS_NODE: "1", TD_SOCKET: this.socket, TD_HISTORY: this.history || "", TD_SPEAK: this.languages, TD_CACHE: cache, TD_CLOSED: closed ? "yes" : ""}),
			stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true
		});
		running.add(this);
		let timer = null, alive = false;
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
			// On Android, the app ends one that hangs before it has begun, see Brain.kt
			if(signal && !alive && !this.stopping) { this.hung = true; }
			if(!this.stopping) { console.error("The server of " + this.folder + " has ended (" + (signal || code) + ") " + this.log.trim()); }
			// Nor what it has written
			if(code !== 0) { setImmediate(edited, this.folder); }
			clearInterval(timer);
			if(!this.anew) { this.ready = null; }
			// It may not have written the last of what it had accepted
			if(this.stopping) { this.written.clear(); }
			this.died = Date.now();
			this.up = false;
			running.delete(this);
			if(!this.anew) { windows.delete(this); }
			for(const {reject} of this.asked.values()) { reject(over()); }
			this.asked.clear();
			fs.rm(dir, {recursive: true, force: true}, () => {});
			// Whoever starts this wiki again waits for this, so nobody else is at its versions
			(this.history ? ask("thin", {folder: this.history}) : Promise.resolve()).catch(() => {}).then(() => resolve(code));
		}));
		return new Promise((resolve, reject) => {
			let elsewhere = null;
			child.on("message", m => {
				this.heard++;
				if(m.alive) { alive = true; within(this.limits.ready, "ready"); }
				if(m.started) { within(this.limits.silent, "listening"); elsewhere = m.outside; this.bound = !!elsewhere && elsewhere.bound; }
				if(m.ready && elsewhere && elsewhere.folders.length) {
					clearInterval(timer);
					return resolve(this.mayLeave(elsewhere).then(yes => { if(yes) { return this.relaunch(); } if(this.child === child && !this.stopping) { this.up = true; } }));
				}
				if(m.ready) { clearInterval(timer); this.up = true; resolve(); setTimeout(() => makeCache(this.data, this.bootPath), 5000).unref(); }
				if(m.networkError) { this.onNetworkError(m.networkError); }
				if(m.edited) { edited(this.folder); }
				if(m.came) { for(const f of coming) { f(this.folder, m.came); } }
				if(m.answers && this.asked.has(m.answers)) {
					const {resolve: done, reject: failed} = this.asked.get(m.answers);
					this.asked.delete(m.answers);
					if(m.error === undefined) { done(m.result); } else { failed(m.changed ? Object.assign(new Error(m.error), {changed: true}) : m.key ? Object.assign(new Error(say(m.key)), {told: say(m.key)}) : new Error(m.error)); }
				}
			});
			child.on("error", reject);
			this.exited.then(() => reject(new Error(this.log.trim() || say("Make/Stopped"))));
		});
	}

	/*
	The wiki has tiddlers from other folders, see outside.js. Nothing has been written yet, and no page has it. Resolves with whether the server has to start again, as it may
	write there now. If the user does not want that, it does without, unless the wiki has no place of its own for what is changed.
	*/
	async mayLeave({folders, needed}) {
		// With what the program keeps for itself, a wiki could allow itself everything
		const data = real(this.data), possible = folders.filter(f => path.dirname(real(f)) !== real(f) && !contains(data, real(f)) && !contains(real(f), data) && !this.isAllowed(f));
		if(possible.length && this.onOutside && !this.refused) {
			// The user sees where it really is, as a link may have any name
			if(await this.onOutside([...new Set(possible.map(real))], possible, needed)) {
				this.outside = [...new Set(this.outside.concat(possible, possible.map(real)))];
				return !this.stopping && !this.given;
			}
			// Whoever loads the page again wants to be asked again
			this.refused = !needed;
		}
		if(needed) {
			await this.stop();
			throw new Error(say("Wiki/NoSaveOutside", folders.join(", ")));
		}
		return false;
	}
	// Both names are in the list. A link that leads elsewhere by now is a new question.
	isAllowed(f) { return this.outside.includes(f) && this.outside.includes(real(f)); }
	/*
	The user has taken it back for all but these folders. What the server has accepted is still written, and what comes after that is kept in the wiki, without a question until it is
	opened again. A wiki that has no place of its own keeps it for as long as it is open. Resolves when nothing can be written there any more: on Android, a page talks to the server itself,
	and still reaches the old one while that is about to end.
	*/
	takeBack(outside) {
		this.outside = outside;
		if(this.bound) { return Promise.resolve(); }
		this.refused = true;
		if(!this.ready) { return Promise.resolve(); }
		return new Promise(ended => {
			const ready = this.ready = this.ready.then(() => this.relaunch(ended));
			ready.catch(() => { if(this.ready === ready) { this.ready = null; windows.delete(this); } ended(); });
		});
	}
	async relaunch(ended = () => {}) {
		this.anew = true;
		try { await this.stop(); } finally { this.anew = false; }
		ended();
		if(this.given) { throw over(); }
		// A sync may have come in between
		if(!this.alone) { await release(this.folder); }
		return this.launch();
	}

	// Has another program written into the folder? It hears of that by itself, but not on a network drive. now: somebody waits for it. See folder-watch.js.
	look(now = false) { if(this.up && !this.stopping && this.child.connected) { this.child.send(now ? "look now" : "look", () => { /* it may have died already */ }); } }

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
	pass({method, path, headers, body}) {
		return this.patiently(() => new Promise((resolve, reject) => { http.request({socketPath: this.socket, path, method, headers}, resolve).on("error", reject).end(body || undefined); }));
	}
	async patiently(what) {
		// One that is only slow says so as soon as it gets round to it. One that hangs would hold up everything its page wants to save.
		const {child} = this;
		let {heard} = this, missed = 0;
		const timer = setInterval(() => {
			if(heard !== this.heard) { heard = this.heard; missed = 0; }
			if(++missed > 6) { return this.hang(child, "while somebody waited for an answer"); }
			if(child.connected) { child.send("there?", () => { /* it may have died already */ }); }
		}, this.limits.silent / 6);
		try {
			return await what();
		} finally { clearInterval(timer); }
	}

	// What a sync asks it, see folder-sync.js
	async call(what, ...args) {
		this.calling = (this.calling || 0) + 1;
		clearTimeout(this.idle);
		try {
			await this.start();
			if(this.given || this.stopping) { throw over(); }
			const id = ++this.counter, {child} = this;
			return await this.patiently(() => new Promise((resolve, reject) => {
				this.asked.set(id, {resolve, reject});
				child.send({asks: id, what, args}, e => { if(e) { this.asked.delete(id); reject(over()); } });
			}));
		} finally {
			// Several meetings may follow each other
			if(!--this.calling && this.alone && !this.given) { this.idle = setTimeout(() => release(this.folder), this.limits.idle); this.idle.unref(); }
		}
	}
	// Somebody else is going to work with this folder
	leave() {
		this.given = true;
		clearTimeout(this.idle);
		return Promise.resolve(this.ready).catch(() => {}).then(() => this.stop()).then(() => {});
	}

	/*
	The server before this one may have died between making a file and writing into it. TiddlyWiki would take that for a tiddler with the path as its title, and put the
	real one, which is written again in repeat(), into another file beside it. Only empty files of those last moments: others belong to the user.
	*/
	clear() {
		if(!this.died || !this.written.size) { return; }
		const from = this.died - this.limits.again, walk = at => {
			for(const entry of fs.readdirSync(at, {withFileTypes: true})) {
				const file = path.join(at, entry.name);
				if(entry.isDirectory()) { walk(file); } else if(entry.isFile() && /\.(?:tid|json|meta)$/.test(entry.name)) {
					const {size, mtimeMs} = fs.statSync(file);
					if(!size && mtimeMs > from && mtimeMs < this.died + 1000) { fs.unlinkSync(file); }
				}
			}
		};
		// It has to start whatever happens here
		try { walk(path.join(this.folder, "tiddlers")); } catch(e) { console.error("The folder " + this.folder + " could not be looked through: " + e.message); }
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

// What is in its tiddlywiki.info, as far as that can be read
function infoIn(folder) {
	try { const info = JSON.parse(fs.readFileSync(path.join(folder, "tiddlywiki.info"), "utf8")); return info && typeof info === "object" ? info : {}; } catch(e) { return {}; }
}
const edited = folder => { for(const f of hearing) { f(folder); } };
// Resolves when no sync has a server for this folder any more. Before anything else than TiddlyWiki changes its files, and before a window opens it.
function release(folder) {
	const server = behind.get(keyOf(folder));
	behind.delete(keyOf(folder));
	return server ? server.leave() : Promise.resolve();
}
const ofWindow = folder => [...windows].find(s => keyOf(s.folder) === keyOf(folder) && !s.stopping);
// The one to ask about this wiki: that of its window, or one that is started for it. options: as for a FolderServer
function serverFor(folder, options) {
	const found = ofWindow(folder) || behind.get(keyOf(folder));
	if(found) { return found; }
	const made = new FolderServer(folder, Object.assign({}, options, {alone: true}));
	behind.set(keyOf(folder), made);
	return made;
}

module.exports = {FolderServer, running, infoIn, release, serverFor, isOpen: folder => !!ofWindow(folder), isUp: folder => !!(ofWindow(folder) || behind.get(keyOf(folder))),
	// f(folder) is called a moment after something has changed in a wiki, and has been written
	onEdit(f) { hearing.add(f); return () => hearing.delete(f); }, edited,
	// f(folder, {again, restart}): another program has written into it, and the server has it now, see folder-watch.js
	onCame(f) { coming.add(f); return () => coming.delete(f); },
	stopAll: () => Promise.all([...[...behind.keys()].map(release), ...[...running].map(s => s.stop())])};
