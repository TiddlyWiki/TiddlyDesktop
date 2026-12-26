/*
What can be done with a wiki apart from saving it: create, copy, share on the network, show files from elsewhere.
Plain Node, shared by the desktop and Android. Problems are thrown as messages for the user.
*/
"use strict";
const fs = require("fs"), path = require("path"), {parse} = require("./address"), files = require("./files"), {backup, writeWiki} = require("./save");

const FOLDER_WIKI = {plugins: ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]};

// Returns where the wiki is. Never writes over something that is already there, even if the system's dialog offered to
function create(target, kind, empty) {
	if(kind !== "folder" && !/\.(?:html?|hta)$/i.test(target)) { target += ".html"; }
	try {
		if(kind === "folder") {
			// An empty folder will do
			try { fs.mkdirSync(target); } catch(e) { if(e.code !== "EEXIST" || !fs.statSync(target).isDirectory() || fs.readdirSync(target).length) { throw e; } }
			fs.writeFileSync(path.join(target, "tiddlywiki.info"), JSON.stringify(Object.assign({description: path.basename(target)}, FOLDER_WIKI), null, "\t"));
		} else {
			fs.copyFileSync(empty, target, fs.constants.COPYFILE_EXCL);
		}
		return target;
	} catch(e) {
		throw e.code === "EEXIST" ? new Error(target + " already exists. Choose another name, or open it instead.") : e;
	}
}

/*
"Create new wiki" in the wiki list: from a template, usually on the web, or from a wiki in the list.
options: {empty, version, backupPath, isOpen, fetch}. Returns {path, note}: where it is now, and what the user should know.
*/
async function copy(source, dest, options) {
	const from = parse(source, p => fs.statSync(p).isDirectory());
	let note = null;
	if(!from || from.type === "backstage") { throw new Error("Nothing to copy at " + source); }
	if(options.isOpen(dest)) { throw new Error(dest + " is open. Close it first, or choose another name."); }
	if(from.type === "folder") {
		if(fs.existsSync(dest)) { throw new Error(dest + " already exists. Choose another name."); }
		await fs.promises.cp(from.pathname, dest, {recursive: true, errorOnExist: true, force: false});
		return {path: dest, note};
	}
	let text;
	if(from.type === "file") {
		text = await fs.promises.readFile(from.pathname, "utf8");
	} else {
		try {
			const answer = await options.fetch(source);
			if(!answer.ok) { throw new Error(source + " answered " + answer.status); }
			text = await answer.text();
		} catch(e) {
			// The standard template also comes with the app
			if(source !== "https://tiddlywiki.com/empty.html") { throw e; }
			text = fs.readFileSync(options.empty, "utf8");
			note = "tiddlywiki.com could not be reached, so the new wiki uses the TiddlyWiki that comes with TiddlyDesktop, version " + options.version + ".";
		}
	}
	if(!/tiddlywiki/i.test(text)) { throw new Error("There is no TiddlyWiki at " + source); }
	if(!/\.(?:html?|hta)$/i.test(dest)) {
		dest += ".html";
		if(fs.existsSync(dest)) { throw new Error(dest + " already exists. Choose another name."); }
	}
	// The user has agreed to replace an existing file, but gets to keep it
	backup(dest, options.backupPath);
	writeWiki(dest, text);
	return {path: dest, note};
}

// Host, port and the rest from the wiki list's "advanced" panel, or null. A file with credentials that is not there is a problem.
function networkOf(folder, settings) {
	const network = Object.assign({}, settings);
	if(!network.port) { return null; }
	const users = path.resolve(folder, network.credentials);
	if(!fs.existsSync(users)) {
		// The list suggests users.csv whether or not there is one. Without it nobody can log in, which is safe.
		if(network.credentials !== "users.csv") { throw new Error("The file with the credentials does not exist: " + users); }
		network.credentials = "";
	}
	return network;
}

/*
May a wiki show a file from outside its folder? "yes" for one the user has given it by dropping or picking
it, "ask" for other pictures, sound, video and PDFs, otherwise "no".
*/
function mayShow(state, wiki, file) {
	const folder = path.dirname(file) + path.sep;
	if((state.data.granted[wiki] || []).some(g => g === file || g === folder)) { return "yes"; }
	// Even looking at a network path would introduce this computer to whoever is there
	return files.isMedia(file) && !file.startsWith("\\\\") && fs.existsSync(file) ? "ask" : "no";
}

/*
The backstage wiki: the same folder, in the same format, as every TiddlyDesktop before. `extra` names plugins
that this platform needs in addition.
*/
function backstageFolder(data, extra = []) {
	const folder = path.join(data, "user-config-tiddlywiki"), file = path.join(folder, "tiddlywiki.info");
	let text = "", info = null;
	try { info = JSON.parse(text = fs.readFileSync(file, "utf8")); } catch(e) { /* first start, or damaged */ }
	info = info || {description: "TiddlyDesktop backstage user configuration wiki", plugins: ["tiddlywiki/filesystem"], themes: ["tiddlywiki/vanilla", "tiddlywiki/snowwhite"]};
	info.plugins = [...new Set((info.plugins || []).concat(extra, "tiddlywiki/tiddlydesktop", "tiddlywiki/quicksilver"))];
	info.includeWikis = [];
	const wanted = JSON.stringify(info, null, 4);
	if(wanted !== text) { writeWiki(file, wanted); }
	return folder;
}

module.exports = {create, copy, networkOf, mayShow, backstageFolder};
