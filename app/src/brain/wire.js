/*
The connection between two devices, for the sync. SYNC.md says what it protects from.

TLS 1.2 with a key that both have, and with new keys for every connection. Without the key nobody gets as far as the first byte of ours. Inside
it, both sides can ask each other: a message is {id, ask, args}, and the answer {id, answer} or {id, error}.

Before each message: 4 bytes for its length, 1 whether it is packed, 1 for what it is (0 an answer, 1 a question, 2 a question that may be large), 4 for its
id. So it is known how much there may be before anything is unpacked.
*/
"use strict";
const tls = require("tls"), net = require("net"), os = require("os"), dgram = require("dgram"), crypto = require("crypto"), zlib = require("zlib"), path = require("path"), {promisify} = require("util");
const pack = promisify(zlib.deflateRaw), unpack = promisify(zlib.inflateRaw);
const TLS = {minVersion: "TLSv1.2", maxVersion: "TLSv1.2", ciphers: "ECDHE-PSK-CHACHA20-POLY1305"};
/*
Milliseconds and bytes.
quiet: how long the other side may say nothing at all. It says something every `ping`
shake: how long it may take to show that it has the key
answer: how long an answer may take. Making a new file from a large wiki on an old phone takes a while
small: how long a message may be until it is known who is there; middle: from then on; large: for those that have a wiki or parts of it in them
guests: how many connections at once; raw: how many of them that have not shown yet that they have the key, and each: from one address
*/
const LIMITS = {quiet: 45000, ping: 12000, shake: 10000, answer: 120000, small: 20000, middle: 2e6, large: 200e6, guests: 200, raw: 24, each: 4}, HEAD = 10;
const LARGE = {asks: new Set(["give", "apply", "decide", "get"]), answers: new Set(["whole", "get", "list", "rows"])};
// Real texts get five times smaller when they are packed, some twenty times. More than this is meant to fill the memory.
const PACKS = 100;
// A wiki is a few long texts, or some hundred thousand short ones. Very many tiny values take twenty times as much memory as their text, and a long time.
const VALUES = 1.5e6;
function isCrowded(bytes) {
	let inside = false, count = 0;
	for(let i = 0; i < bytes.length; i++) {
		const b = bytes[i];
		if(inside) { if(b === 92) { i++; } else if(b === 34) { inside = false; } }
		else if(b === 34) { inside = true; }
		else if((b === 44 || b === 91 || b === 123) && ++count > VALUES) { return true; }
	}
	return false;
}

// What another device says, such as its name: a line of text, and nothing that turns around what is beside it
const plain = (value, length = 60) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, " ").trim().slice(0, length) : "";

class Line {
	// answers: {name: async(...args) => answer}, what the other side can ask. onClose is called once.
	constructor(socket, {answers = {}, onClose = () => {}, limit = LIMITS.small, limits = LIMITS} = {}) {
		Object.assign(this, {socket, answers, limit, limits, onClose, waiting: new Map(), counter: 0, chunks: [], length: 0, need: HEAD, head: null, open: true, behind: 0, running: 0, writing: Promise.resolve(), reading: Promise.resolve(), heard: Date.now(), said: Date.now()});
		socket.setNoDelay(true);
		socket.on("data", chunk => this.take(chunk));
		socket.on("error", () => { /* close follows */ });
		socket.on("close", () => this.close());
		this.timer = setInterval(() => {
			const now = Date.now();
			// A computer that has slept finds its timer late. The other side then gets the time to say something.
			if(now - this.looked > 2 * limits.ping) { this.heard = now; }
			this.looked = now;
			// It is us who do not listen at the moment
			if(this.behind) { this.heard = now; }
			if(now - this.heard > limits.quiet) { return this.close(); }
			if(now - this.said >= limits.ping) { this.write({}); }
		}, limits.ping / 2);
		this.looked = Date.now();
		if(this.timer.unref) { this.timer.unref(); }
	}
	ask(ask, ...args) { return this.askFor(this.limits.answer, ask, ...args); }
	// ms: how long the answer may take, for questions that a person has to answer
	askFor(ms, ask, ...args) {
		if(!this.open) { return Promise.reject(gone()); }
		const id = ++this.counter;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => this.close(), ms);
			this.waiting.set(id, {large: LARGE.answers.has(ask), resolve: r => { clearTimeout(timer); resolve(r); }, reject: e => { clearTimeout(timer); reject(e); }});
			this.write({id, ask, args}).catch(reject);
		});
	}
	// One after the other, as packing takes a moment
	write(message) {
		this.said = Date.now();
		const text = JSON.stringify(message);
		return this.writing = this.writing.then(async() => {
			const whole = Buffer.from(text), small = whole.length > 1000 ? await pack(whole, {level: 3}) : null, packed = !!small && small.length * PACKS * .9 > whole.length, body = packed ? small : whole, head = Buffer.alloc(HEAD);
			head.writeUInt32BE(body.length, 0);
			head[4] = packed ? 1 : 0;
			head[5] = !message.ask ? 0 : LARGE.asks.has(message.ask) ? 2 : 1;
			head.writeUInt32BE(message.id || 0, 6);
			if(this.open) { this.socket.write(Buffer.concat([head, body])); }
			this.said = Date.now();
		}).catch(() => this.close());
	}
	take(chunk) {
		this.heard = Date.now();
		this.chunks.push(chunk);
		this.length += chunk.length;
		while(this.open && this.length >= this.need) {
			const all = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks), piece = all.subarray(0, this.need);
			this.chunks = [all.subarray(this.need)];
			this.length -= this.need;
			if(!this.head) {
				const size = piece.readUInt32BE(0), kind = piece[5], id = piece.readUInt32BE(6), middle = Math.min(this.limit, this.limits.middle), limit = kind === 2 || (kind === 0 && (this.waiting.get(id) || {}).large) ? this.limit : middle;
				if(size > limit || piece[4] > 1 || kind > 2 || !size) { return this.close(); }
				// A few bytes can unpack to very many
				this.head = {kind, id, packed: piece[4] === 1, most: Math.min(limit, Math.max(middle, size * PACKS))};
				this.need = size;
			} else {
				const {packed, most, kind, id} = this.head;
				this.head = null;
				this.need = HEAD;
				// Nobody can send faster than it is read
				this.behind += piece.length;
				if(this.behind > this.limits.middle) { this.socket.pause(); }
				this.reading = this.reading.then(async() => {
					const bytes = packed ? await unpack(piece, {maxOutputLength: most}) : piece;
					this.behind -= piece.length;
					if(this.behind <= this.limits.middle) { this.socket.resume(); }
					if(bytes.length > this.limits.middle && isCrowded(bytes)) { return this.close(); }
					const message = JSON.parse(bytes.toString("utf8"));
					// It has to be what it has been let in for
					if(message && (kind === 2 ? !LARGE.asks.has(message.ask) : kind === 0 && ((message.id || 0) !== id || message.ask !== undefined))) { return this.close(); }
					this.read(message, bytes.length);
				}).catch(() => this.close());
			}
		}
	}
	read(message, size) {
		if(!message || typeof message !== "object" || !this.open) { return; }
		const {id, ask, args} = message;
		if(typeof ask === "string") {
			if(!Number.isInteger(id) || id < 1 || id > 0xffffffff) { return; }
			const f = Object.hasOwn(this.answers, ask) && Array.isArray(args) ? this.answers[ask] : null;
			// Nor ask for more at once than there is room for
			this.running += size;
			if(this.running > 2 * this.limits.large) { return this.close(); }
			// What went wrong is for whoever has asked, but not where in this computer
			Promise.resolve().then(() => { if(!f) { throw Object.assign(new Error(), {told: "Not possible: " + ask.slice(0, 40)}); } return f(...args); })
				.then(answer => this.write({id, answer}), e => this.write({id, error: e.told || (e.changed ? "changed" : "failed"), changed: !!e.changed})).finally(() => { this.running -= size; });
			return;
		}
		const w = this.waiting.get(id);
		if(!w) { return; }
		this.waiting.delete(id);
		if(message.error !== undefined) { w.reject(Object.assign(new Error(plain(String(message.error), 300) || "failed"), {changed: message.changed === true, there: true})); } else { w.resolve(message.answer); }
	}
	close() {
		if(!this.open) { return; }
		this.open = false;
		clearInterval(this.timer);
		this.socket.destroy();
		for(const w of this.waiting.values()) { w.reject(gone()); }
		this.waiting.clear();
		this.onClose();
	}
}
const gone = () => Object.assign(new Error("The connection is gone"), {gone: true});

// The same network, or a private one such as a VPN. Nobody else gets an answer.
function isNear(address) {
	const a = String(address).replace(/^::ffff:/i, "").replace(/%.*$/, "").toLowerCase();
	if(net.isIPv4(a)) {
		const [x, y] = a.split(".").map(Number);
		return x === 10 || x === 127 || (x === 172 && y >= 16 && y < 32) || (x === 192 && y === 168) || (x === 169 && y === 254) || (x === 100 && y >= 64 && y < 128);
	}
	return a === "::1" || /^f[cd]|^fe[89ab]/.test(a);
}
// Where others can reach this computer
const addresses = () => Object.entries(os.networkInterfaces()).flatMap(([, list]) => list).filter(i => !i.internal && i.family === "IPv4" && isNear(i.address)).map(i => i.address)
	// Those of virtual networks inside the computer lead nowhere for others, and most have such numbers
	.sort((a, b) => /^172\./.test(a) - /^172\./.test(b)).slice(0, 4);

// The port that a computer takes unless another program has it. The install.sh for Linux opens it in the firewall before the program has ever run.
const usualPort = data => 21000 + crypto.createHash("sha256").update(path.resolve(data)).digest().readUInt16BE(0) % 9000;

/*
keyOf(name): the key of whoever says that this is its name, or null
onGuest(socket, name): somebody who has the key
Returns {port, close()}. A port of 0 takes any.
*/
function listen({port, keyOf, onGuest, host, limits = LIMITS}) {
	const names = new WeakMap(), raw = new Set(), strangers = new Map(), nameOf = s => s.remoteAddress + " " + s.remotePort;
	const server = tls.createServer(Object.assign({handshakeTimeout: limits.shake, pskCallback: (socket, name) => {
		const key = typeof name === "string" && name.length < 100 ? keyOf(name) : null;
		if(key) { names.set(socket, name); }
		return key;
	}}, TLS));
	server.maxConnections = limits.guests;
	server.on("connection", socket => {
		const own = nameOf(socket);
		raw.add(socket);
		socket.on("close", () => { raw.delete(socket); if(strangers.get(own) === socket) { strangers.delete(own); } });
		socket.on("error", () => {});
		if(!isNear(socket.remoteAddress)) { return socket.destroy(); }
		// Whoever has the key shows it at once. Somebody who only holds the line must not keep others out, so the oldest of these goes.
		strangers.set(own, socket);
		const all = [...strangers], same = all.filter(([, s]) => s.remoteAddress === socket.remoteAddress), [oldest] = same.length > limits.each ? same : all.length > limits.raw ? all : [];
		// Off the list at once: several may come before this one has closed, and each has to push out another
		if(oldest) { strangers.delete(oldest[0]); oldest[1].destroy(); }
	});
	server.on("tlsClientError", (e, socket) => socket.destroy());
	server.on("secureConnection", socket => { strangers.delete(nameOf(socket)); socket.on("error", () => {}); const name = names.get(socket); if(name) { onGuest(socket, name); } else { socket.destroy(); } });
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		// Not "::" on its own: some systems have no IPv6 at all
		server.listen({port, host: host || "0.0.0.0"}, () => {
			server.removeListener("error", reject);
			server.on("error", e => console.error("Sync: " + e.message));
			resolve({port: server.address().port, close: () => new Promise(done => { server.close(done); for(const s of raw) { s.destroy(); } })});
		});
	});
}

function connect({host, port, name, key, wait = LIMITS.shake}) {
	return new Promise((resolve, reject) => {
		const socket = tls.connect(Object.assign({host, port, pskCallback: () => ({psk: key, identity: name}), checkServerIdentity: () => undefined}, TLS)), timer = setTimeout(() => socket.destroy(gone()), wait);
		socket.once("secureConnect", () => { clearTimeout(timer); socket.removeAllListeners("error"); socket.on("error", () => {}); resolve(socket); });
		socket.once("error", e => { clearTimeout(timer); reject(Object.assign(e, {refused: /^ERR_SSL|EPROTO/.test(e.code || "")})); });
		socket.once("close", () => { clearTimeout(timer); reject(gone()); });
	});
}

// ---- Two devices that do not know each other ----

/*
What is in the QR code: a name for this one pairing, its key, and where the computer is. As text it can be copied as well.
1 byte version, 2 port, 6 name, 32 key, then 4 for each address
*/
const PREFIX = "tiddlydesktop-sync:";
function writeCode({port, name, key, hosts}) {
	const head = Buffer.alloc(3);
	head[0] = 1;
	head.writeUInt16BE(port, 1);
	return PREFIX + Buffer.concat([head, Buffer.from(name, "hex"), key, ...hosts.map(h => Buffer.from(h.split(".").map(Number)))]).toString("base64url");
}
function readCode(text) {
	const m = /^\s*(?:tiddlydesktop-sync:)?([\w-]{55,90})\s*$/.exec(text), b = m && Buffer.from(m[1], "base64url");
	if(!b || b[0] !== 1 || b.length < 41 || (b.length - 41) % 4) { return null; }
	const hosts = [];
	for(let i = 41; i < b.length; i += 4) { hosts.push([...b.subarray(i, i + 4)].join(".")); }
	return {port: b.readUInt16BE(1), name: b.subarray(3, 9).toString("hex"), key: b.subarray(9, 41), hosts};
}

/*
Four digits that both show, and that are only the same if both are at the two ends of one connection. Somebody in between, who has
photographed the code, has two connections, and could try until the digits fit. So the computer first says only what the sum of its number is. When it
gives the number away, the other side has already said its own, and nobody can choose any more.
*/
const bytes = n => crypto.randomBytes(n).toString("base64url"), sum = (...parts) => crypto.createHash("sha256").update(parts.join("|")).digest();
const digits = (line, mine, theirs) => String(sum("digits", line.socket.exportKeyingMaterial(32, "tiddlydesktop pairing", Buffer.alloc(0)).toString("hex"), mine, theirs).readUInt32BE(0) % 10000).padStart(4, "0");
// On the computer. Asks the other side, and returns the digits.
async function compareAsHost(line) {
	const mine = bytes(16), theirs = await line.ask("number", sum("number", mine).toString("hex"));
	if(typeof theirs !== "string" || theirs.length > 100) { throw new Error("Not a number"); }
	await line.ask("reveal", mine);
	return digits(line, mine, theirs);
}
// On the other side: what it answers. show(digits) is called when they are known.
function compareAsGuest(lineOf, show) {
	const own = bytes(16);
	let promised = null;
	return {
		number: promise => { if(promised !== null) { throw new Error("Only once"); } promised = String(promise); return own; },
		reveal: number => {
			if(promised === null || sum("number", String(number)).toString("hex") !== promised) { lineOf().close(); throw new Error("Not the number that was promised"); }
			promised = "";
			show(digits(lineOf(), String(number), own));
			return true;
		}
	};
}

// ---- Where is it now? ----

/*
A computer may get another address. Then the device calls into the network: a number and a proof that it has the key, which means nothing to others.
Only a computer that has the same key answers.
*/
const proof = (key, ...what) => crypto.createHmac("sha256", key).update(what.join("|")).digest().subarray(0, 16), equal = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
// keys(): of all devices that may ask
function answerCalls({port, keys, host}) {
	const socket = dgram.createSocket({type: "udp4", reuseAddr: true});
	socket.on("error", () => { try { socket.close(); } catch(e) { /* closed already */ } });
	socket.on("message", (message, {address, port: from}) => {
		if(message.length !== 32 || !isNear(address)) { return; }
		const number = message.subarray(0, 16);
		for(const key of keys()) { if(equal(proof(key, "where", number.toString("hex")), message.subarray(16))) { return socket.send(proof(key, "here", number.toString("hex")), from, address); } }
	});
	socket.bind(port, host || "0.0.0.0");
	socket.unref();
	return {close() { try { socket.close(); } catch(e) { /* closed already */ } }};
}
function call({port, key, wait = 1500, to = null}) {
	return new Promise(resolve => {
		const socket = dgram.createSocket("udp4"), number = crypto.randomBytes(16), message = Buffer.concat([number, proof(key, "where", number.toString("hex"))]), done = host => { clearTimeout(timer); try { socket.close(); } catch(e) { /* closed already */ } resolve(host); }, timer = setTimeout(() => done(null), wait);
		socket.on("error", () => done(null));
		socket.on("message", (answer, {address}) => { if(equal(proof(key, "here", number.toString("hex")), answer)) { done(address); } });
		socket.bind(0, () => {
			socket.setBroadcast(true);
			const all = Object.values(os.networkInterfaces()).flat().filter(i => !i.internal && i.family === "IPv4").map(i => i.address.split(".").map((n, k) => n | ~i.netmask.split(".")[k] & 255).join("."));
			for(const host of to || [...new Set(["255.255.255.255", ...all])]) { socket.send(message, port, host, () => { /* not every network lets it through */ }); }
		});
	});
}

module.exports = {Line, listen, connect, isNear, addresses, usualPort, writeCode, readCode, compareAsHost, compareAsGuest, answerCalls, call, plain, LIMITS, HEAD};
