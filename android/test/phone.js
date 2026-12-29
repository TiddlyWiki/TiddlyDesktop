/*
Drives the app on a phone or an emulator from outside: adb for files, taps and the system's own screens, and
Chrome's debugging protocol for what is inside the pages (debug builds only).
*/
"use strict";
const {execFileSync, execFile} = require("child_process"), path = require("path"), os = require("os");
const APP = "com.tiddlywiki.tiddlydesktop.quicksilver", ADB = path.join(process.env.ANDROID_HOME || path.join(os.homedir(), "Android", "Sdk"), "platform-tools", "adb"), sleep = ms => new Promise(r => setTimeout(r, ms));

// TD_PATIENCE=<number> waits so many times longer, for slow machines
async function until(test, ms = 8000) {
	const end = Date.now() + ms * (+process.env.TD_PATIENCE || 1);
	for(;;) {
		let r = false;
		try { r = await test(); } catch(e) { /* not there yet */ }
		if(r || Date.now() > end) { return r; }
		await sleep(80);
	}
}

class Phone {
	constructor(serial) { this.serial = serial; this.port = null; }
	// An emulator under load loses its connection now and then. What did not reach it is sent again once it is back.
	run(args, options) {
		for(let i = 0; ; i++) {
			try { return execFileSync(ADB, ["-s", this.serial, ...args], Object.assign({maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"]}, options)); } catch(e) {
				if(i === 3 || !/device offline|device '[^']*' not found/.test(e.stderr)) { throw e; }
				console.log("  NOTE " + String(e.stderr).trim());
				this.pid = null; // the way to its pages has to be opened anew
				execFileSync(ADB, ["-s", this.serial, "wait-for-device"], {timeout: 90000});
			}
		}
	}
	adb(...args) { return this.run(args, {encoding: "utf8"}); }
	sh(command) { return this.adb("shell", command).replace(/\r/g, ""); }
	static q(text) { return "'" + text.replace(/'/g, "'\\''") + "'"; }
	read(file) { return this.run(["exec-out", "cat " + Phone.q(file)]).toString("utf8"); }
	exists(file) { return this.sh("[ -e " + Phone.q(file) + " ] && echo yes || echo no").trim() === "yes"; }
	push(from, to) { this.sh("mkdir -p " + Phone.q(path.posix.dirname(to))); this.adb("push", from, to); }
	// Private files of the app, as a debug build allows
	own(command) { return this.sh("run-as " + APP + " sh -c " + Phone.q(command)); }

	// Ends all of our Node processes at once, as Android does when memory runs out. Some versions allow that only to root.
	endNode() {
		const kill = "kill -9 $(pidof libnode.so)";
		try { this.own(kill); } catch(e) { this.sh("su 0 sh -c '" + kill + "'"); }
	}

	async pages() {
		const pid = this.sh("pidof " + APP).trim();
		if(!pid) { return []; }
		if(this.pid !== pid) { this.port = +this.adb("forward", "tcp:0", "localabstract:webview_devtools_remote_" + pid); this.pid = pid; }
		return (await (await fetch("http://127.0.0.1:" + this.port + "/json")).json()).filter(p => p.type === "page");
	}
	page(match) { return until(async() => (await this.pages()).find(p => match.test(decodeURI(p.url)) || match.test("title:" + p.title)), 12000); }
	cdp(page, method, params = {}) {
		return new Promise((resolve, reject) => {
			const socket = new WebSocket(page.webSocketDebuggerUrl), timer = setTimeout(() => { socket.close(); reject(new Error(method + " took too long")); }, 15000);
			socket.onopen = () => socket.send(JSON.stringify({id: 1, method, params}));
			socket.onmessage = m => { const r = JSON.parse(m.data); if(r.id === 1) { clearTimeout(timer); socket.close(); if(r.error) { reject(new Error(r.error.message)); } else { resolve(r.result); } } };
			socket.onerror = () => { clearTimeout(timer); reject(new Error("page has gone")); };
		});
	}
	async js(page, expression) {
		const r = await this.cdp(page, "Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true, userGesture: true});
		if(r.exceptionDetails) { throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text); }
		return r.result.value;
	}

	// Evaluates in the first embedded page, wherever Chrome runs it
	cdpFrames(page, expression) {
		return new Promise(resolve => {
			const socket = new WebSocket(page.webSocketDebuggerUrl), end = value => { clearTimeout(timer); socket.close(); resolve(value); }, timer = setTimeout(() => end(null), 6000);
			let id = 0;
			const send = (method, params, sessionId) => { socket.send(JSON.stringify(Object.assign({id: ++id, method, params}, sessionId ? {sessionId} : {}))); return id; };
			let main = null, asked = 0;
			socket.onopen = () => { send("Page.getFrameTree"); send("Target.setAutoAttach", {autoAttach: true, waitForDebuggerOnStart: false, flatten: true}); };
			socket.onerror = () => end(null);
			socket.onmessage = m => {
				const r = JSON.parse(m.data);
				if(r.id === 1 && r.result) { main = r.result.frameTree.frame.id; send("Runtime.enable"); }
				if(r.method === "Runtime.executionContextCreated" && !r.sessionId && r.params.context.auxData && r.params.context.auxData.isDefault && r.params.context.auxData.frameId !== main) { asked = send("Runtime.evaluate", {expression, contextId: r.params.context.id, returnByValue: true}); }
				if(r.method === "Target.attachedToTarget" && r.params.targetInfo.type === "iframe") { asked = send("Runtime.evaluate", {expression, returnByValue: true}, r.params.sessionId); }
				if(r.id === asked && r.result && r.result.result) { end(r.result.result.value); }
			};
		});
	}

	// What gets the taps and keys, such as "Application Not Responding: com.android.launcher3"
	focus() { return (/mCurrentFocus=Window\{\S+ \S+ (.*)\}/.exec(this.sh("dumpsys window")) || ["", ""])[1]; }

	// On a slow emulator Android says now and then that some other app does not respond. This message lies above our app and
	// swallows every tap and key. One about our own app stays, as that is a fault.
	clearWay() {
		for(let i = 0; i < 3; i++) {
			const [, app] = /^Application (?:Not Responding|Error): (.*)/.exec(this.focus()) || [];
			if(!app || app.startsWith(APP)) { return; }
			console.log("  NOTE Android shows a message about " + app);
			const button = this.dump().find(item => /:id\/aerr_(wait|close)$/.test(item.id));
			if(button) { this.sh("input tap " + button.x + " " + button.y + "; sleep 1"); }
		}
	}

	// The system's view of the screen: every text with its place
	screen() {
		this.clearWay();
		return this.dump();
	}
	// windows: also those that lie above the one in use, such as the menu for a selected text. Android 10 can not tell about these.
	dump(windows) {
		const clean = text => text.replace(/&#(\d+);/g, (x, n) => String.fromCodePoint(n)).replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
		for(let i = 0; i < 4; i++) {
			try {
				const xml = this.sh("uiautomator dump " + (windows ? "--windows " : "") + "/data/local/tmp/ui.xml >/dev/null 2>&1; cat /data/local/tmp/ui.xml");
				return [...xml.matchAll(/<node [^>]*>/g)].map(m => {
					const get = name => { const found = new RegExp(" " + name + "=(?:\"([^\"]*)\"|'([^']*)')").exec(m[0]) || []; return clean(found[1] || found[2] || ""); },
						b = get("bounds").match(/\d+/g) || [0, 0, 0, 0];
					return {text: get("text") || get("content-desc"), name: get("content-desc"), id: get("resource-id"), kind: get("class"), pkg: get("package"), left: +b[0], top: +b[1], x: (+b[0] + +b[2]) >> 1, y: (+b[1] + +b[3]) >> 1};
				});
			} catch(e) { /* the screen was moving */ }
		}
		return [];
	}
	// A finger on the sensor of an emulator. How its console is reached depends on how adb knows the emulator. The finger has to be in Android's settings already.
	async finger(n) {
		const at = /^(?:localhost|127\.0\.0\.1):(\d+)$/.exec(this.serial);
		if(!at) { this.adb("emu", "finger", "touch", String(n)); await sleep(400); this.adb("emu", "finger", "remove"); return; }
		const secret = require("fs").readFileSync(path.join(require("os").homedir(), ".emulator_console_auth_token"), "utf8").trim(), console = require("net").connect(at[1] - 1, "127.0.0.1");
		console.on("data", () => { /* it says hello */ }).on("error", () => { /* it has gone */ });
		console.write("auth " + secret + "\nfinger touch " + n + "\n");
		await sleep(400);
		await new Promise(done => { console.on("close", done); console.end("finger remove\nquit\n"); });
	}
	see(match) { const items = this.screen(); return items.find(i => match.test(i.text)) || items.find(i => match.test(i.name)) || items.find(i => match.test(i.id)); }
	tapAt(x, y) {
		this.clearWay();
		this.sh("input tap " + Math.round(x) + " " + Math.round(y));
	}
	async tap(match, ms = 9000) {
		const item = await until(() => this.see(match), ms);
		if(!item) { throw new Error("Not on the screen: " + match + "\n" + this.screen().map(i => i.text).filter(Boolean).join(" | ").slice(0, 900)); }
		this.tapAt(item.x, item.y);
		return item;
	}
	// Taps the last thing in the menu that Android shows for a selected text
	async tapInMenu(match) {
		if(+this.sh("getprop ro.build.version.sdk") < 30) {
			const [l, t, r, b] = await until(() => [...this.sh("dumpsys window windows").matchAll(/PopupWindow[^]*? mFrame=\[(\d+),(\d+)\]\[(\d+),(\d+)\]/g)].map(m => m.slice(1).map(Number)).find(f => f[2] - f[0] > 400), 6000) || [];
			if(!r) { return false; }
			this.tapAt(r - (r - l) * .13, (t + b) / 2);
			return true;
		}
		const find = what => this.dump(true).find(i => what.test(i.text)), first = await until(() => find(match) || find(/^More options$/), 6000);
		if(!first) { return false; }
		if(!match.test(first.text)) { this.tapAt(first.x, first.y); }
		const item = match.test(first.text) ? first : await until(() => find(match), 4000);
		if(item) { this.tapAt(item.x, item.y); }
		return !!item;
	}
	back() {
		this.clearWay();
		this.sh("input keyevent BACK");
	}
	picture(file) { require("fs").writeFileSync(file, execFileSync(ADB, ["-s", this.serial, "exec-out", "screencap", "-p"], {maxBuffer: 1 << 28})); }
	// The colour of one point of the screen, such as "ff0000"
	pixel(x, y) {
		const raw = execFileSync(ADB, ["-s", this.serial, "exec-out", "screencap"], {maxBuffer: 1 << 28}), w = raw.readUInt32LE(0), h = raw.readUInt32LE(4), head = raw.length - w * h * 4;
		return raw.toString("hex", head + (y * w + x) * 4, head + (y * w + x) * 4 + 3);
	}

	// A fresh app, with or without access to files
	fresh(access = true) {
		this.sh("am force-stop " + APP + "; pm clear " + APP + " >/dev/null");
		const sdk = +this.sh("getprop ro.build.version.sdk");
		if(sdk >= 30) { this.sh("appops set --uid " + APP + " MANAGE_EXTERNAL_STORAGE " + (access ? "allow" : "default")); } else if(access) { this.sh("pm grant " + APP + " android.permission.WRITE_EXTERNAL_STORAGE; pm grant " + APP + " android.permission.READ_EXTERNAL_STORAGE"); }
		this.pid = null;
		return sdk;
	}
	start() { this.sh("am start -W -n " + APP + "/com.tiddlywiki.tiddlydesktop.MainActivity"); }
}
module.exports = {Phone, until, sleep, APP, execFile};
