/*
npm run bench: how long from launch until the window, the ghost and the live TiddlyWiki? Medians of 7.
TD_APP=<packaged program> measures that instead of the source. On Linux it uses a virtual display.
*/
"use strict";
const {spawn} = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const RUNS = 7, data = fs.mkdtempSync(path.join(os.tmpdir(), "td-bench-")), empty = path.join(__dirname, "..", "resources", "empty.html");
const wiki = path.join(data, "wiki.html"), linux = process.platform === "linux", env = Object.assign({}, process.env);
fs.copyFileSync(empty, wiki);
const tiddlers = path.join(data, "user-config-tiddlywiki", "tiddlers");
fs.mkdirSync(tiddlers, {recursive: true});
for(let i = 0; i < 20; i++) {
	const url = "wikifile://" + path.join(data, "w" + i + ".html");
	fs.writeFileSync(path.join(tiddlers, i + "a.tid"), "title: " + url + "\ntags: wikilist wikifile\n\n");
	fs.writeFileSync(path.join(tiddlers, i + "b.tid"), "title: $:/TiddlyDesktop/Config/title/" + url + "\n\nWiki " + i);
}

function launch(command, last, extra) {
	return new Promise(resolve => {
		const marks = {}, child = spawn(command[0], command.slice(1).concat(extra), {env: Object.assign(env, {TD_TRACE: String(Date.now())})});
		const done = () => { clearTimeout(timer); child.once("close", () => resolve(marks)); setTimeout(() => child.kill(), 700); }, timer = setTimeout(done, 6000);
		child.stdout.on("data", d => { for(const [, name, ms] of String(d).matchAll(/TRACE (.+) (\d+)/g)) { marks[name] = +ms; if(name === last) { done(); } } });
	});
}
const median = list => list.sort((a, b) => a - b)[list.length >> 1];

(async() => {
	let display = null;
	const command = (process.env.TD_APP ? [process.env.TD_APP] : [process.env.TD_ELECTRON || require("electron"), path.join(__dirname, "..")]).concat("--user-data-dir=" + data);
	if(linux) {
		const number = ":" + (5000 + process.pid % 1000);
		display = spawn("Xvfb", [number, "-screen", "0", "1280x900x24"], {stdio: "ignore"});
		delete env.WAYLAND_DISPLAY;
		Object.assign(env, {DISPLAY: number, XDG_SESSION_TYPE: "x11"});
		command.push("--ozone-platform=x11");
		await new Promise(r => setTimeout(r, 500));
	}
	for(const [title, last, extra] of [["Start with the wiki list", "TiddlyWiki live", []], ["Start with a wiki", "wiki window", [wiki]]]) {
		await launch(command, last, extra); // the first start has no ghost and cold caches
		const runs = [];
		for(let i = 0; i < RUNS; i++) { runs.push(await launch(command, last, extra)); }
		console.log(title);
		for(const name of Object.keys(runs[0])) { console.log("  " + name.padEnd(18) + String(median(runs.map(r => r[name]))).padStart(5) + " ms"); }
	}
	if(display) { display.kill(); }
	fs.rmSync(data, {recursive: true, force: true});
})();
