/*
npm test [group…]: unit tests, and beside them the end-to-end groups, each in its own copy of the real app and as many at
the same time as there are processors. TD_ELECTRON=<path> tests against another Electron, such as the one for
older Macs. TD_PATIENCE=<number> waits so many times longer before something counts as failed, for slow machines.
*/
"use strict";
const {spawn, execFile} = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const ALL = ["scaled", "reports", "options", "newer", "called", "passwords", "touch", "touch-two", "website", "locked", "subfolders", "including", "arriving", "others", "choices", "start", "start-alone", "suggesting", "icons", "earlier", "sync", "sync-folders", "look", "wikilist", "groups", "lifecycle", "attachments", "attached", ...(process.platform === "linux" ? ["choosing"] : []), "tw5-old", "tw5-new", "classic", "folder", "windows", "embeds", "guard", "history", "find", "rest", "unsaved", "view", "renew", "plugins", "links", "writing", "languages"], only = process.argv.slice(2);

async function group(name, electron, fixtures, index) {
	const work = fs.mkdtempSync(path.join(os.tmpdir(), "td-test-")), linux = process.platform === "linux", env = Object.assign({}, process.env, {TD_WORK: work, TD_FIXTURES: fixtures});
	// Windows and macOS have one screen for all groups. A window that those of another group cover would get no input and paint nothing.
	let args = [path.join(__dirname, "e2e.js"), "--group=" + name, "--user-data-dir=" + path.join(work, "data"), "--lang=" + (name === "languages" ? "de" : "en-GB"), "--disable-backgrounding-occluded-windows", ...(name === "scaled" ? ["--force-device-scale-factor=1.5"] : [])], command = electron;
	if(linux) {
		delete env.WAYLAND_DISPLAY;
		env.XDG_SESSION_TYPE = "x11";
		// Not only -a: xvfb-run's own search for a free display is a race when several start together
		args = ["-a", "-n", String(200 + process.pid % 250 * 40 + index), "-s", "-screen 0 1280x900x24", electron, "--ozone-platform=x11"].concat(args);
		command = "xvfb-run";
	}
	const out = await new Promise(resolve => {
		const child = spawn(command, args, {env, detached: !!linux});
		let text = "";
		child.stdout.on("data", d => { text += d; });
		child.stderr.on("data", d => { text += d; });
		const timer = setTimeout(() => { text += "\nFAIL " + name + " timed out"; try { process.kill(linux ? -child.pid : child.pid); } catch(e) { /* gone */ } }, 55000 * (+process.env.TD_PATIENCE || 1));
		child.on("close", () => { clearTimeout(timer); resolve(text); });
	});
	// Chromium's other processes may still be writing. What they leave behind is no reason to lose the results.
	try { fs.rmSync(work, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}); } catch(e) { console.error("Left behind: " + work + " (" + e.code + ")"); }
	const lines = out.split("\n").filter(l => /^(PASS|FAIL|NOTE)/.test(l)), done = /^DONE/m.test(out);
	if(!done) { lines.push("FAIL " + name + " did not finish", ...out.split("\n").filter(l => !/dbus|gpu|vaapi|^PASS/i.test(l)).slice(-12)); }
	return lines;
}

(async() => {
	const electron = process.env.TD_ELECTRON || require("electron"), fixtures = await require("./fixtures")();
	// Beside the others, as it needs only one processor. It needs the same old wikis, so they have to be there.
	const units = ["unit.js", "outside.js", ...(process.platform === "linux" ? ["installer.js"] : [])].map(name => new Promise(done => execFile(process.execPath, [path.join(__dirname, name)], (e, out, err) => done({name, failed: !!e, text: out + err}))));
	const wanted = ALL.filter(g => !only.length || only.includes(g)), results = wanted.map(g => [g, null]);
	let next = 0;
	const work = async() => { while(next < wanted.length) { const i = next++; results[i][1] = await group(wanted[i], electron, fixtures, i); } };
	await Promise.all(Array.from({length: Math.max(2, os.availableParallelism())}, work));
	let pass = 0, fail = 0;
	for(const one of await Promise.all(units)) {
		console.log(one.text.trim());
		if(one.failed) { fail++; console.log("FAIL " + one.name); }
	}
	for(const [name, lines] of results) {
		console.log("\n" + name);
		for(const l of lines) { console.log("  " + l); if(l.startsWith("PASS")) { pass++; } if(l.startsWith("FAIL")) { fail++; } }
	}
	console.log("\n" + pass + " passed, " + fail + " failed");
	process.exit(fail ? 1 : 0);
})();
