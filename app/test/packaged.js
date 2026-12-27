/*
node test/packaged.js <program>: does a finished package work? Starts it with the wiki list, then with a wiki file and a wiki folder,
the way somebody does who has just installed it. The tests in e2e.js look at everything else, but run from the source.
*/
"use strict";
const {spawn} = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const program = process.argv.slice(2), work = fs.mkdtempSync(path.join(os.tmpdir(), "td-packaged-")), data = path.join(work, "data"), log = path.join(work, "log.txt"), LIMIT = 90000;
const file = path.join(work, "One wiki ü.html"), folder = path.join(work, "Folder"), config = path.join(data, "user-config-tiddlywiki", "tiddlers"), env = Object.assign({}, process.env);
fs.copyFileSync(path.join(__dirname, "..", "resources", "empty.html"), file);
fs.mkdirSync(folder);
fs.writeFileSync(path.join(folder, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}));

const said = () => fs.readFileSync(log, "utf8"), tiddlers = dir => { try { return fs.readdirSync(dir).filter(f => f.endsWith(".tid")).map(f => fs.readFileSync(path.join(dir, f), "utf8")); } catch(e) { return []; } };
let bad = 0;
async function run(title, args, checks) {
	// A file, because a program with windows does not always write to a pipe on Windows
	const out = fs.openSync(log, "w"), child = spawn(program[0], program.slice(1).concat("--user-data-dir=" + data, "--lang=en-GB", args), {env: Object.assign({}, env, {TD_TRACE: String(Date.now())}), stdio: ["ignore", out, out]});
	let ended = null;
	child.on("error", e => { ended = e.message; });
	const gone = new Promise(done => child.on("exit", (code, signal) => { ended = ended || "ended with " + (signal || code); done(); }));
	const end = Date.now() + LIMIT, left = new Map(Object.entries(checks));
	while(left.size && !ended && Date.now() < end) {
		for(const [name, test] of left) { if(test()) { left.delete(name); console.log("PASS " + title + ": " + name); } }
		await new Promise(done => setTimeout(done, 100));
	}
	for(const name of left.keys()) { bad++; console.log("FAIL " + title + ": " + name + (ended ? "  [" + ended + "]" : "")); }
	if(left.size) { console.log(said().slice(-3000)); }
	if(!ended) {
		child.kill();
		const timer = setTimeout(() => child.kill("SIGKILL"), 10000);
		await gone;
		clearTimeout(timer);
	}
	fs.closeSync(out);
}

(async() => {
	let display = null;
	if(process.platform === "linux") {
		const number = ":" + (6000 + process.pid % 1000);
		display = spawn("Xvfb", [number, "-screen", "0", "1280x900x24"], {stdio: "ignore"});
		delete env.WAYLAND_DISPLAY;
		Object.assign(env, {DISPLAY: number, XDG_SESSION_TYPE: "x11"});
		await new Promise(done => setTimeout(done, 500));
	}
	const traced = name => () => said().includes("TRACE " + name + " ");
	await run("wiki list", [], {"TiddlyWiki runs in it": traced("TiddlyWiki live")});
	await run("wikis", [file, folder], {
		"their windows open": traced("wiki window"),
		"the backstage starts behind them": traced("backstage"),
		"both are in the list": () => { const all = tiddlers(config).join("\n"); return all.includes("title: wikifile://") && all.includes("title: wikifolder://"); },
		"the folder has a server that writes": () => tiddlers(path.join(folder, "tiddlers")).some(t => t.includes("title: $:/StoryList"))
	});
	if(display) { display.kill(); }
	try { fs.rmSync(work, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}); } catch(e) { /* only a temporary folder */ }
	process.exit(bad ? 1 : 0);
})();
