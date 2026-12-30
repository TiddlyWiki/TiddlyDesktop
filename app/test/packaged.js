/*
node test/packaged.js <program>: does a finished package work? Starts it with the wiki list, then with a wiki file and a wiki folder,
the way somebody does who has just installed it. Then once more as on a USB stick, see src/portable.js. The tests in e2e.js look at everything else, but run from the source.
*/
"use strict";
const {spawn, execFileSync} = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const program = process.argv.slice(2).map((part, i) => i || !/[\\/]/.test(part) ? part : path.resolve(part)), work = fs.mkdtempSync(path.join(os.tmpdir(), "td-packaged-")), data = path.join(work, "data"), log = path.join(work, "log.txt"), LIMIT = 90000;
const file = path.join(work, "One wiki ü.html"), folder = path.join(work, "Folder"), config = path.join(data, "user-config-tiddlywiki", "tiddlers"), env = Object.assign({}, process.env);
fs.copyFileSync(path.join(__dirname, "..", "resources", "empty.html"), file);
fs.mkdirSync(folder);
fs.writeFileSync(path.join(folder, "tiddlywiki.info"), JSON.stringify({plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]}));

const said = () => fs.readFileSync(log, "utf8"), tiddlers = dir => { try { return fs.readdirSync(dir).filter(f => f.endsWith(".tid")).map(f => fs.readFileSync(path.join(dir, f), "utf8")); } catch(e) { return []; } };
let bad = 0;
async function run(title, args, checks, start = program, place = ["--user-data-dir=" + data]) {
	// A file, because a program with windows does not always write to a pipe on Windows
	const out = fs.openSync(log, "w"), child = spawn(start[0], start.slice(1).concat(place, "--lang=en-GB", args), {env: Object.assign({}, env, {TD_TRACE: String(Date.now())}), stdio: ["ignore", out, out]});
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

/*
With a folder "data" beside it, the program keeps everything in there, and finds the wikis again when it is somewhere else. On Windows another letter for the drive, with a wiki
beside the program's folder. On Linux that folder gets another name, with a wiki in it. A Mac has no such version, and what is installed for everybody is not for carrying around.
*/
async function stick() {
	const own = path.dirname(program[0]), inside = path.join(own, "data"), windows = process.platform === "win32", name = path.basename(program[0]);
	if(process.platform === "darwin" || !fs.existsSync(path.join(own, "resources")) || fs.existsSync(inside)) { return; }
	try { fs.mkdirSync(inside); } catch(e) { return; }
	const usual = windows ? path.join(process.env.APPDATA, "TiddlyDesktop-Quicksilver") : path.join(work, "config", "TiddlyDesktop-Quicksilver"), was = fs.existsSync(usual), subst = (...args) => execFileSync("subst", args),
		// Where the wiki is, and the folder of the program there
		[first, second] = windows ? ["X:\\", "Y:\\"] : [own, own + " elsewhere"], folder = root => windows ? path.join(root, path.basename(own)) : root, wiki = "On the stick ü.html", listed = root => () => tiddlers(path.join(folder(root), "data", "user-config-tiddlywiki", "tiddlers")).join("\n").includes("title: wikifile://" + path.join(root, wiki));
	Object.assign(env, windows ? {} : {XDG_CONFIG_HOME: path.join(work, "config")});
	const real = path.join(windows ? path.dirname(own) : own, wiki);
	fs.copyFileSync(file, real);
	try {
		if(windows) { subst("X:", path.dirname(own)); }
		await run("on a stick", [path.join(first, wiki), file], {"the list is beside the program": listed(first), "there is no link, as most sticks can hold none": () => !fs.readdirSync(inside, {withFileTypes: true}).some(e => e.isSymbolicLink())}, [path.join(folder(first), name)], []);
		if(windows) { subst("X:", "/d"); subst("Y:", path.dirname(own)); } else { fs.renameSync(first, second); }
		await run("the stick elsewhere", [], {"the wiki is found again": listed(second), "TiddlyWiki runs in it": () => said().includes("TRACE TiddlyWiki live ")}, [path.join(folder(second), name)], []);
		const clean = was || !fs.existsSync(usual);
		if(!clean) { bad++; }
		console.log((clean ? "PASS" : "FAIL") + " on a stick: nothing is left on the computer");
	} finally {
		if(windows) { try { subst("Y:", "/d"); } catch(e) { /* it was not there yet */ } } else if(fs.existsSync(second)) { fs.renameSync(second, first); }
		fs.rmSync(inside, {recursive: true, force: true, maxRetries: 10, retryDelay: 200});
		fs.rmSync(real, {force: true});
	}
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
	await stick();
	if(display) { display.kill(); }
	try { fs.rmSync(work, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}); } catch(e) { /* only a temporary folder */ }
	process.exit(bad ? 1 : 0);
})();
