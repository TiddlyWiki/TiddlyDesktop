/*
npm run bench: how long from launch until the window, the ghost and the live TiddlyWiki? Medians of 7, and the first start.
TD_APP=<packaged program> measures that instead of the source, TD_SWITCHES=<switches> starts it with these, and
TD_LOAD=3 keeps three processors busy meanwhile. TD_COMPARE=<switches> takes turns between starts without and with these, because
the speed of a computer changes from one minute to the next. On Linux it uses a virtual display.
*/
"use strict";
const {spawn} = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const LOAD = +process.env.TD_LOAD || 0, RUNS = LOAD ? 5 : 7, data = fs.mkdtempSync(path.join(os.tmpdir(), "td-bench-")), empty = path.join(__dirname, "..", "resources", "empty.html");
const wiki = path.join(data, "wiki.html"), linux = process.platform === "linux", env = Object.assign({}, process.env);
fs.copyFileSync(empty, wiki);
const tiddlers = path.join(data, "user-config-tiddlywiki", "tiddlers");
fs.mkdirSync(tiddlers, {recursive: true});
for(let i = 0; i < 20; i++) {
	const url = "wikifile://" + path.join(data, "w" + i + ".html");
	fs.writeFileSync(path.join(tiddlers, i + "a.tid"), "title: " + url + "\ntags: wikilist wikifile\n\n");
	fs.writeFileSync(path.join(tiddlers, i + "b.tid"), "title: $:/TiddlyDesktop/Config/title/" + url + "\n\nWiki " + i);
}

function launch(command, last, extra, limit = LOAD ? 40000 : 6000) {
	return new Promise(resolve => {
		const marks = {}, child = spawn(command[0], command.slice(1).concat(extra), {env: Object.assign(env, {TD_TRACE: String(Date.now())})});
		const done = () => { clearTimeout(timer); child.once("close", () => resolve(marks)); setTimeout(() => child.kill(), 700); setTimeout(() => child.kill("SIGKILL"), 6000).unref(); }, timer = setTimeout(done, limit);
		child.stdout.on("data", d => { for(const [, name, ms] of String(d).matchAll(/TRACE (.+) (\d+)/g)) { marks[name] = +ms; if(name === last) { done(); } } });
	});
}
const median = list => { const known = list.filter(n => n !== undefined).sort((a, b) => a - b); return known[known.length >> 1]; };

(async() => {
	let display = null;
	// They end by themselves if nobody is there to end them
	const busy = Array.from({length: LOAD}, () => spawn(process.execPath, ["-e", "for(const end = Date.now() + 300000; Date.now() < end;);"], {stdio: "ignore"}));
	if(LOAD) { console.log("With " + LOAD + " processors busy"); }
	const command = (process.env.TD_APP ? [process.env.TD_APP] : [process.env.TD_ELECTRON || require("electron"), path.join(__dirname, "..")]).concat("--user-data-dir=" + data, (process.env.TD_SWITCHES || "").split(" ").filter(Boolean));
	if(linux) {
		const number = ":" + (5000 + process.pid % 1000);
		display = spawn("Xvfb", [number, "-screen", "0", "1280x900x24"], {stdio: "ignore"});
		delete env.WAYLAND_DISPLAY;
		Object.assign(env, {DISPLAY: number, XDG_SESSION_TYPE: "x11"});
		command.push("--ozone-platform=x11");
		await new Promise(r => setTimeout(r, 500));
	}
	for(const [title, last, extra] of [["Start with the wiki list", "TiddlyWiki live", []], ["Start with a wiki", "backstage", [wiki]]]) {
		const first = await launch(command, last, extra, 60000); // has no ghost and cold caches
		const others = (process.env.TD_COMPARE || "").split(" ").filter(Boolean), runs = [], turns = [];
		for(let i = 0; i < RUNS; i++) {
			runs.push(await launch(command, last, extra));
			if(others.length) { turns.push(await launch(command.concat(others), last, extra)); }
		}
		console.log(title);
		for(const name of Object.keys(runs[0])) {
			console.log("  " + name.padEnd(18) + String(median(runs.map(r => r[name]))).padStart(5) + " ms   first start " + String(first[name] === undefined ? "-" : first[name]).padStart(6) +
				(others.length ? "   " + others.join(" ") + String(median(turns.map(r => r[name]))).padStart(6) + " ms" : ""));
		}
		if(others.length) { for(const [name, list] of [["without", runs], ["with", turns]]) { console.log("  every " + last + ", " + name + ": " + list.map(r => r[last]).join(" ")); } }
	}
	for(const b of busy) { b.kill(); }
	if(display) { display.kill(); }
	try { fs.rmSync(data, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}); } catch(e) { /* only a temporary folder */ }
})();
