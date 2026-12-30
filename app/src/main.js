/*
Entry point. Does one thing first: put the window on the screen. Everything else is loaded after that.
*/
"use strict";
const {app, BrowserWindow, Menu, protocol} = require("electron"), path = require("path"), fs = require("fs"), {fileURLToPath} = require("url"), {State} = require("./brain/state"), portable = require("./portable"), renamed = require("./renamed");

// TD_TRACE=<milliseconds since the epoch at launch> prints a timeline of the start
const trace = process.env.TD_TRACE ? (name, at) => console.log("TRACE " + name + " " + Math.round((at || Date.now()) - process.env.TD_TRACE)) : () => {};
trace("main");

// Electron would otherwise build a default menu we never show
Menu.setApplicationMenu(null);
const beside = app.commandLine.hasSwitch("user-data-dir") ? null : portable.folder();
if(!app.commandLine.hasSwitch("user-data-dir")) {
	app.setPath("userData", beside || renamed.folder(app.getPath("appData")));
}

/*
Folder wikis get an origin of their own on a private scheme. The name has to start with "http":
TiddlyWiki's sync adaptor only switches itself on when the page's protocol does.
*/
protocol.registerSchemesAsPrivileged([{scheme: "http-wiki", privileges: {standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true}}]);

// --search and --note do the same as the keys. For desktops that give no program a key of its own, such as Hyprland or Sway.
const switches = argv => ["search", "note"].filter(name => argv.includes("--" + name));
// tiddlydesktop: links from other programs, see brain/outside-links.js
const linksIn = argv => argv.slice(1).filter(a => /^tiddlydesktop:/i.test(a)).slice(0, 1);
const early = [], asked = [];
let shell = null;
const follow = links => { if(shell) { links.forEach(shell.fromOutside); } else { asked.push(...links); } };
const open = targets => shell ? shell.openPaths(targets) : early.push(...targets);
// Everything on the command line that is an existing file or folder, apart from the app itself. The file managers of Linux write file:///home/…
const placeOf = (target, cwd) => { try { return /^file:\/\//i.test(target) ? fileURLToPath(target) : path.resolve(cwd, target); } catch(e) { return ""; } };
const targetsIn = (argv, cwd) => argv.slice(1).filter(a => !a.startsWith("-")).slice(app.isPackaged ? 0 : 1).map(a => placeOf(a, cwd)).filter(a => a && fs.existsSync(a));

// What the user speaks, for the first start. Later on, the backstage wiki knows. --lang is Chromium's own switch.
const languages = () => (app.commandLine.getSwitchValue("lang") || app.getPreferredSystemLanguages().join(",")).replace(/[^\w,-]/g, "");
// Our own pages, and the only ones with Node. The wiki list window and the backstage window share a process,
// so that TiddlyWiki in the backstage window can render into the other.
const data = () => app.getPath("userData"), LIST = "backstage://WikiListWindow";
const OWN = () => ({nodeIntegration: true, contextIsolation: false, sandbox: false, backgroundThrottling: false, additionalArguments: ["--td-data=" + data(), "--td-languages=" + languages()].concat(first ? ["--td-first=" + first] : [])});
let state = null, list = null, first = "";
function createList() {
	const win = new BrowserWindow(Object.assign({width: 980, height: 700}, state.data.bounds[LIST], {
		title: "TiddlyDesktop X", show: true, autoHideMenuBar: true, minWidth: 420, minHeight: 320,
		icon: path.join(__dirname, "icon.png"), backgroundColor: state.data.background, webPreferences: Object.assign({zoomFactor: (state.data.zoom.backstage || 100) / 100}, OWN())
	}));
	trace("window");
	win.loadFile(path.join(__dirname, "backstage", "wiki-list.html"));
	return win;
}

if(!portable.alone(app, beside)) {
	app.quit();
} else {
	// macOS hands files over this way, possibly before we are ready
	app.on("open-file", (event, file) => { event.preventDefault(); open([file]); });
	app.on("open-url", (event, link) => { event.preventDefault(); follow(linksIn(["", link])); });
	app.on("second-instance", (event, argv, cwd) => {
		// What comes with a link is somebody else's, so nothing beside it counts
		const links = linksIn(argv), targets = targetsIn(argv, cwd), wanted = switches(argv);
		if(links.length) { follow(links); } else if(targets.length) { open(targets); } else if(shell && wanted.length) { shell.everywhere[wanted[0]](); } else if(shell) { shell.showWikiList(); }
	});
	app.whenReady().then(() => {
		trace("ready");
		asked.push(...linksIn(process.argv));
		if(!asked.length) { early.push(...targetsIn(process.argv, process.cwd())); }
		if(beside) { portable.arrive(beside); }
		renamed.inside(data());
		state = new State(path.join(data(), "state.json"));
		// Nothing has been remembered yet, so this is the first start
		if(!state.data.language) { first = require("./brain/languages").pick(languages().split(",")); }
		// What the user wants to have at every start, unless this one is for something else
		const atStart = early.length || asked.length ? [] : state.data.settings.atStart.filter(wiki => fs.existsSync(wiki.path));
		if(!early.length && !(atStart.length && state.data.settings.own.ListAtStart === "no")) { list = createList(); }
		setImmediate(() => {
			shell = require("./shell").start({state, trace, createList, list, own: OWN, targets: early.splice(0), atStart, first, portable: !!beside});
			trace("shell");
			if(asked.length) { follow(asked.splice(0)); } else { for(const name of switches(process.argv)) { shell.everywhere[name](); } }
		});
	});
}
