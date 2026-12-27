// The connection of the sync, brain/wire.js: also with somebody who does not keep to the rules
"use strict";
const assert = require("assert"), net = require("net"), crypto = require("crypto"), wire = require("../src/brain/wire"), {Line, listen, connect, isNear, writeCode, readCode, compareAsHost, compareAsGuest, answerCalls, call, LIMITS} = wire;
const sleep = ms => new Promise(done => setTimeout(done, ms)), host = "127.0.0.1";
async function until(f, ms = 5000) { for(const end = Date.now() + ms; Date.now() < end;) { const r = f(); if(r) { return r; } await sleep(10); } return false; }

module.exports = async() => {
	const key = crypto.randomBytes(32), guests = [], limits = Object.assign({}, LIMITS, {shake: 400, guests: 20});
	const answers = {echo: (...args) => args, slow: () => sleep(150).then(() => "slow"), fail: () => { throw new Error("/home/somebody/secret"); }, told: () => { throw Object.assign(new Error("x"), {told: "for you"}); }, changed: () => { throw Object.assign(new Error("x"), {changed: true}); }};
	const server = await listen({port: 0, host, limits, keyOf: name => name === "phone" ? key : null, onGuest: (socket, name) => { const line = new Line(socket, {answers}); guests.push(line); line.name = name; }}), {port} = server;
	const guest = async options => { const n = guests.length, socket = await connect({host, port, name: "phone", key}), line = new Line(socket, options); await until(() => guests.length > n); return [line, guests[n]]; };
	try {
		const [line, there] = await guest({answers: {ping: () => "from here"}});
		assert.deepEqual(await line.ask("echo", "ü </script>", {a: [1, null]}), ["ü </script>", {a: [1, null]}]);
		assert.equal(await there.ask("ping"), "from here", "both can ask");
		// The quick one does not wait for the slow one
		const order = [];
		await Promise.all([line.ask("slow").then(() => order.push("slow")), line.ask("echo").then(() => order.push("echo"))]);
		assert.deepEqual(order, ["echo", "slow"]);
		// Nothing about this computer in what went wrong
		await assert.rejects(line.ask("fail"), e => e.message === "failed" && !e.changed);
		await assert.rejects(line.ask("told"), e => e.message === "for you");
		await assert.rejects(line.ask("changed"), e => e.changed === true);
		for(const name of ["constructor", "__proto__", "toString", "nothing"]) { await assert.rejects(line.ask(name), /Not possible/); }
		// Too much for somebody who has not said who it is, and much afterwards
		const [first, firstThere] = await guest();
		await assert.rejects(first.ask("echo", crypto.randomBytes(30000).toString("hex")), e => e.gone);
		assert(await until(() => !firstThere.open));
		const [bomb, bombThere] = await guest();
		await assert.rejects(bomb.ask("echo", "a".repeat(5e6)), e => e.gone, "few bytes that unpack to many");
		assert(await until(() => !bombThere.open));
		there.limit = line.limit = LIMITS.large;
		const large = crypto.randomBytes(6e6).toString("base64"), started = Date.now();
		assert.equal((await line.ask("echo", large))[0], large);
		assert(Date.now() - started < 5000);

		// Without the key, or with a name nobody knows
		await assert.rejects(connect({host, port, name: "phone", key: crypto.randomBytes(32)}), e => e.refused);
		await assert.rejects(connect({host, port, name: "stranger", key}), e => e.refused);
		// Somebody who only knocks, and somebody who talks nonsense
		const raw = text => new Promise(done => { const s = net.connect(port, host, () => { if(text) { s.write(text); } }), at = Date.now(); let got = 0; s.on("data", d => { got += d.length; }); s.on("error", () => {}); s.on("close", () => done([Date.now() - at, got])); });
		const [[silent], [nonsense, said]] = await Promise.all([raw(""), raw("GET / HTTP/1.1\r\n\r\n")]);
		assert(silent < 3000 && nonsense < 3000 && said < 20, "closed after " + silent + " and " + nonsense + " ms, " + said + " bytes");
		const nonsenses = [Buffer.from([0, 0, 0, 0, 0]), Buffer.from([0, 0, 0, 2, 9, 1, 1]), Buffer.from([0xff, 0xff, 0xff, 0xff, 0]), Buffer.concat([Buffer.from([0, 0, 0, 3, 0]), Buffer.from("{{{")]), Buffer.concat([Buffer.from([0, 0, 0, 3, 1]), Buffer.from("abc")])];
		for(const bytes of nonsenses) { const [l, t] = await guest(); l.socket.write(bytes); assert(await until(() => !t.open && !l.open), bytes.toString("hex")); }
		// Things that are no question do no harm
		const [odd, oddThere] = await guest();
		for(const message of [null, 1, [], {id: 7, answer: 1}, {ask: "echo"}, {ask: {}, args: []}, {id: {}, ask: "echo", args: []}]) { const b = Buffer.from(JSON.stringify(message)), h = Buffer.alloc(5); h.writeUInt32BE(b.length); odd.socket.write(Buffer.concat([h, b])); }
		assert.deepEqual(await odd.ask("echo", 1), [1]);
		assert(oddThere.open);
		// It ends for everybody who waits
		const waiting = odd.ask("slow");
		oddThere.close();
		await assert.rejects(waiting, e => e.gone);
		await assert.rejects(odd.ask("echo"), e => e.gone);
		// Somebody who does not say anything any more, and somebody who just has nothing to say
		const short = Object.assign({}, LIMITS, {quiet: 300, ping: 60}), [a, b] = await guest({limits: short});
		b.write = () => Promise.resolve();
		assert(await until(() => !a.open, 2000), "one that says nothing is let go");
		const [c, d] = await guest({limits: short});
		clearInterval(d.timer);
		d.timer = setInterval(() => d.write({}), 60);
		await sleep(700);
		assert(c.open, "one that is only quiet stays");

		// The code
		const code = {port: 47123, name: "0102030405ff", key, hosts: ["192.168.1.20", "10.0.0.7"]}, text = writeCode(code);
		assert.deepEqual(readCode(text), code);
		assert.deepEqual(readCode(" " + text.replace("tiddlydesktop-sync:", "") + "\n"), code);
		for(const bad of ["", "https://tiddlywiki.com", text.slice(0, 40), text + "A", "A".repeat(60)]) { assert.equal(readCode(bad), null, bad); }
		// The digits
		const pair = async(change = {}) => {
			let shown = null, own = null;
			const answers = Object.assign(compareAsGuest(() => own, d => { shown = d; }), change), [l, t] = await guest({answers});
			own = l;
			return [await compareAsHost(t), shown, l, t];
		};
		const [x, y] = await pair();
		assert(/^\d{4}$/.test(x) && x === y, x + " " + y);
		const more = await Promise.all([1, 2, 3, 4].map(async() => (await pair().catch(() => ["gone"]))[0]));
		assert(new Set(more.concat(x)).size > 2, "always others: " + more);
		// A computer that gives another number than it had promised
		{
			let shown = null, own = null;
			const [l, t] = await guest({answers: compareAsGuest(() => own, digits => { shown = digits; })});
			own = l;
			await t.ask("number", "00".repeat(32));
			await assert.rejects(t.ask("reveal", "another"));
			assert.equal(shown, null);
			assert(await until(() => !l.open));
		}
		// Somebody in between sees two different pairs of digits, whatever it hands on
		{
			let shown = null, own = null;
			const [toPhone, asHost] = await guest({answers: compareAsGuest(() => own, digits => { shown = digits; })});
			own = toPhone;
			const [asPhone, hostThere] = await guest({answers: {number: promise => asHost.ask("number", promise), reveal: number => asHost.ask("reveal", number)}}), onHost = await compareAsHost(hostThere);
			assert(shown && onHost !== shown, "somebody in between is not noticed: " + onHost + " " + shown);
			asPhone.close();
		}
	} finally { for(const g of guests) { g.close(); } await server.close(); }

	// Calling
	const other = crypto.randomBytes(32), calls = answerCalls({port: port, host, keys: () => [crypto.randomBytes(32), key]});
	try {
		assert.equal(await call({port, key, to: [host]}), host);
		assert.equal(await call({port, key: other, wait: 200, to: [host]}), null, "only for somebody it knows");
	} finally { calls.close(); }
	assert.deepEqual(["10.1.2.3", "192.168.0.9", "172.20.0.1", "100.100.1.1", "::ffff:192.168.0.9", "fe80::1%eth0", "fd00::1"].map(isNear), Array(7).fill(true));
	assert.deepEqual(["8.8.8.8", "172.32.0.1", "100.1.1.1", "2001:db8::1", "::ffff:1.1.1.1", "", undefined].map(isNear), Array(7).fill(false));
};
if(require.main === module) { module.exports().then(() => { console.log("wire passed"); process.exit(0); }, e => { console.error(e); process.exit(1); }); }
