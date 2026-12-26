/*
Entry point. Does one thing first: put the window on the screen. Everything else is loaded after that.
*/
"use strict";
const {app, BrowserWindow, Menu, nativeTheme, protocol} = require("electron"), path = require("path"), fs = require("fs");

// TD_TRACE=<milliseconds since the epoch at launch> prints a timeline of the start
const trace = process.env.TD_TRACE ? (name, at) => console.log("TRACE " + name + " " + Math.round((at || Date.now()) - process.env.TD_TRACE)) : () => {};
trace("main");

// Electron would otherwise build a default menu we never show
Menu.setApplicationMenu(null);
if(!app.commandLine.hasSwitch("user-data-dir")) {
	app.setPath("userData", path.join(app.getPath("appData"), "TiddlyDesktop-Quicksilver"));
}

/*
Wikis get an origin of their own on a private scheme. The name has to start with "http": TiddlyWiki's
sync adaptor only switches itself on when the page's protocol does.
*/
protocol.registerSchemesAsPrivileged([{scheme: "http-wiki", privileges: {standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true}}]);

const early = [];
let shell = null;
const open = targets => shell ? shell.openPaths(targets) : early.push(...targets);
// Everything on the command line that is an existing file or folder, apart from the app itself
const targetsIn = (argv, cwd) => argv.slice(1).filter(a => !a.startsWith("-")).slice(app.isPackaged ? 0 : 1).map(a => path.resolve(cwd, a)).filter(a => fs.existsSync(a));

let landing = null;
function showLanding() {
	if(landing) {
		if(landing.isMinimized()) { landing.restore(); }
		landing.focus();
		return landing;
	}
	const data = app.getPath("userData");
	let bounds = {width: 860, height: 680};
	try { bounds = JSON.parse(fs.readFileSync(path.join(data, "landing-window.json"), "utf8")); } catch(e) { /* first start */ }
	landing = new BrowserWindow(Object.assign({}, bounds, {
		title: "TiddlyDesktop", show: true, autoHideMenuBar: true, minWidth: 420, minHeight: 320,
		icon: path.join(__dirname, "landing", "icon.png"),
		backgroundColor: nativeTheme.shouldUseDarkColors ? "#16181d" : "#f5f6f8",
		// Our own page, and the only window with Node: TiddlyWiki boots here once, on Node and the DOM together
		webPreferences: {nodeIntegration: true, contextIsolation: false, sandbox: false, backgroundThrottling: false,
			additionalArguments: ["--td-data=" + data]}
	}));
	trace("window");
	landing.on("close", () => {
		try { fs.writeFileSync(path.join(data, "landing-window.json"), JSON.stringify(landing.getNormalBounds())); } catch(e) { /* cosmetic */ }
	});
	landing.on("closed", () => { landing = null; });
	// Keep our name: TiddlyWiki would put its default site title here
	landing.on("page-title-updated", event => event.preventDefault());
	landing.loadFile(path.join(__dirname, "landing", "landing.html"));
	if(shell) { shell.adoptLanding(landing); }
	return landing;
}

if(!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	// macOS hands files over this way, possibly before we are ready
	app.on("open-file", (event, file) => { event.preventDefault(); open([file]); });
	app.on("second-instance", (event, argv, cwd) => {
		const targets = targetsIn(argv, cwd);
		if(targets.length) { open(targets); } else { showLanding(); }
	});
	app.whenReady().then(() => {
		trace("ready");
		early.push(...targetsIn(process.argv, process.cwd()));
		if(!early.length) { showLanding(); }
		setImmediate(() => {
			shell = require("./shell").start({showLanding, trace});
			if(landing) { shell.adoptLanding(landing); }
			shell.openPaths(early.splice(0));
			trace("shell");
		});
	});
}
