/*
Plugins, themes and languages to choose from, and editions for new wikis: what comes with TiddlyWiki, what is in the folders that
its environment variables name, and what is in the folders chosen in the settings. And what of that is in a wiki.
*/
"use strict";
const fs = require("fs"), path = require("path"), {read, isEncrypted} = require("./tiddlers"), {older, versionOf: versionIn} = require("./files"), {writeWiki} = require("./save"), {say} = require("./texts");

const VARIABLES = {plugins: "TIDDLYWIKI_PLUGIN_PATH", themes: "TIDDLYWIKI_THEME_PATH", languages: "TIDDLYWIKI_LANGUAGE_PATH", editions: "TIDDLYWIKI_EDITION_PATH"},
	KINDS = ["plugins", "themes", "languages"], SECTIONS = {theme: "themes", language: "languages"},
	// Without these two, a folder wiki could not save, and in a single file they look for a server
	SERVER = ["$:/plugins/tiddlywiki/tiddlyweb", "$:/plugins/tiddlywiki/filesystem"],
	// The backstage wiki is made of these. They do nothing anywhere else.
	OURS = ["$:/plugins/tiddlywiki/tiddlydesktop", "$:/plugins/tiddlywiki/tiddlydesktop-x"];

// ---- The folders ----

const split = text => (text || "").split(path.delimiter).filter(Boolean);
let given = null, own = [], chosen = {};
/*
Everything that starts TiddlyWiki gets these folders the way TiddlyWiki knows them, in its environment variables: folder wikis, and the
helper, which has the same environment. ours: the folder with our own plugins. picked: {plugins: [folder], …}, from the settings.
Returns whether that has changed anything.
*/
function use({ours, picked}) {
	given = given || Object.fromEntries(Object.entries(VARIABLES).map(([kind, name]) => [kind, split(process.env[name])]));
	if(ours) { own = [ours]; }
	if(picked) { chosen = Object.fromEntries(Object.keys(VARIABLES).map(kind => [kind, [].concat(picked[kind] || []).filter(folder => typeof folder === "string" && path.isAbsolute(folder))])); }
	let changed = false;
	for(const [kind, name] of Object.entries(VARIABLES)) {
		const all = [...new Set([...(kind === "plugins" ? own : []), ...given[kind], ...(chosen[kind] || [])])].join(path.delimiter);
		if(all !== (process.env[name] || "")) { changed = true; }
		if(all) { process.env[name] = all; } else { delete process.env[name]; }
	}
	return changed;
}
// Where each of them comes from: [{kind, path, variable}], where variable is the name of the one it is in, or nothing
const folders = () => Object.keys(VARIABLES).flatMap(kind => [...given[kind].map(p => ({kind, path: p, variable: VARIABLES[kind]})), ...(chosen[kind] || []).filter(p => !given[kind].includes(p)).map(p => ({kind, path: p, variable: ""}))]);

const isFolder = p => { try { return fs.statSync(p).isDirectory(); } catch(e) { return false; } };
/*
The folders below this one that have a file of this name, called what TiddlyWiki calls them: "publisher/plugin", or "de-DE". Somebody may
have chosen a folder with a lot in it, so this does not go deep.
*/
function* below(root, file, depth, name = "") {
	let entries;
	try { entries = fs.readdirSync(path.join(root, name), {withFileTypes: true}); } catch(e) { return; }
	if(name && entries.some(e => e.name === file)) { return yield name; }
	if(depth) {
		for(const e of entries) {
			const inside = name ? name + "/" + e.name : e.name;
			if(!/^\.|^node_modules$/.test(e.name) && (e.isDirectory() || e.isSymbolicLink() && isFolder(path.join(root, inside)))) { yield* below(root, file, depth - 1, inside); }
		}
	}
}
const infos = new Map(); // file -> {stamp, info}
function infoOf(file) {
	const {mtimeMs, size} = fs.statSync(file), stamp = mtimeMs + " " + size;
	if(!infos.has(file) || infos.get(file).stamp !== stamp) {
		let info = null;
		try { info = JSON.parse(fs.readFileSync(file, "utf8")); } catch(e) { /* damaged, so TiddlyWiki could not use it either */ }
		// The tiddlers may be in it as well, and they are large
		if(info) { delete info.tiddlers; }
		infos.set(file, {stamp, info});
	}
	return infos.get(file).info;
}
/*
On a phone, every plugin.info has all tiddlers of the plugin in it, and reading them all would take seconds. So there is a list beside them,
see prepare.js of the Android app: {plugins: {"tiddlywiki/async": what is in its plugin.info, but the tiddlers}, …}
*/
const lists = new Map();
function inside(home, kind) {
	if(!lists.has(home)) {
		let list = null;
		try { list = JSON.parse(fs.readFileSync(path.join(home, "library.json"), "utf8")); } catch(e) { /* there is none on the desktop */ }
		lists.set(home, list);
	}
	return lists.get(home) && lists.get(home)[kind];
}
const versionOf = boot => require(path.join(path.dirname(boot), "..", "package.json")).version;

/*
What is there: [{title, section, kind, name, path, label, text, version, needs, reachable, core}]. kind and name are those for the file
tiddlywiki.info of a folder wiki. core: it comes with TiddlyWiki. If two have the same name, TiddlyWiki takes the first and can not reach the other one there.
*/
function available(boot) {
	const home = path.resolve(path.dirname(boot), ".."), found = [];
	for(const kind of KINDS) {
		const names = new Set();
		for(const root of [path.join(home, kind), ...split(process.env[VARIABLES[kind]])]) {
			const core = root === path.join(home, kind), known = core && inside(home, kind);
			for(const name of known ? Object.keys(known) : below(root, "plugin.info", 3)) {
				const info = known ? known[name] : infoOf(path.join(root, name, "plugin.info")), reachable = !names.has(name);
				names.add(name);
				if(!info || typeof info.title !== "string" || OURS.includes(info.title)) { continue; }
				const type = info["plugin-type"] || "plugin", list = value => Array.isArray(value) ? value : String(value || "").match(/[^\s[\]]+/g) || [];
				if(!["plugin", "theme", "language"].includes(type)) { continue; }
				found.push({title: info.title, section: SECTIONS[type] || "plugins", kind, name, path: path.join(root, name), reachable, core, version: String(info.version || versionOf(boot)),
					// Languages are called "de-DE", and what a person calls them is in their description
					label: String(type === "language" && info.description || info.name || info.title.split("/").pop()), text: String((type === "language" ? info.name : info.description) || ""),
					needs: [...new Set(list(info.dependents).concat(info["parent-plugin"] || []))]});
			}
		}
	}
	return found;
}
// One for each title: the newest of those that this kind of wiki can have
function best(all, folder) {
	const titles = new Map();
	for(const item of all) { if((item.reachable || !folder) && (!titles.has(item.title) || older(titles.get(item.title).version, item.version))) { titles.set(item.title, item); } }
	return titles;
}

// {found: how many plugins or editions are below this folder, there: whether it exists}
function look(kind, folder) {
	const all = [...below(folder, kind === "editions" ? "tiddlywiki.info" : "plugin.info", kind === "editions" ? 2 : 3)];
	return {there: isFolder(folder), found: all.length};
}
// Editions are wiki folders to begin with: [{name, path, text}]
function editions() {
	const found = new Map();
	for(const root of split(process.env[VARIABLES.editions])) {
		for(const name of below(root, "tiddlywiki.info", 2)) {
			const info = infoOf(path.join(root, name, "tiddlywiki.info"));
			if(info && !found.has(name)) { found.set(name, {name, path: path.join(root, name), text: String(info.description || "")}); }
		}
	}
	return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ---- What is in a wiki ----

// A TiddlyWiki to read with. Starting one takes longer than anything it does here, so it stays as long as the helper does.
let reader = null;
const tiddlywiki = boot => reader || (reader = (async() => {
	const $tw = require(boot).TiddlyWiki();
	$tw.boot.argv = ["--verbose"];
	$tw.boot.disabledStartupModules = ["commands"];
	await new Promise(done => $tw.boot.boot(done));
	return $tw;
})());

function readFile(file) {
	const text = fs.readFileSync(file, "utf8"), wiki = read(text);
	if(isEncrypted(text)) { throw new Error(say("Make/Encrypted")); }
	if(!wiki || !wiki.tiddlers.size) { throw new Error(say("Make/NoTiddlers", file)); }
	if((versionIn(file) || {}).kind === "classic") { throw new Error(say("Make/OnlyTiddlyWiki5")); }
	return wiki;
}
function readInfo(folder) {
	try {
		const text = fs.readFileSync(path.join(folder, "tiddlywiki.info"), "utf8"), info = JSON.parse(text);
		if(info && typeof info === "object") { return {text, info}; }
	} catch(e) { /* missing, or damaged */ }
	throw new Error(say("Make/NoFolder", folder));
}
// The text for the file, as the user has written it, as far as possible
function writeInfo(folder, info, text) {
	const indent = /^\s*\{\r?\n([ \t]+)/.exec(text);
	writeWiki(path.join(folder, "tiddlywiki.info"), JSON.stringify(info, null, indent ? indent[1] : "\t") + (/\n$/.test(text) ? "\n" : ""));
}
/*
{info, text, own: Map of title -> {version, file}} of a folder wiki. Its own plugins are those that are not in the library: tiddlers, which have
a file, or folders inside the wiki, which belong to somebody who is writing them.
*/
async function readFolder(folder, boot) {
	const {text, info} = readInfo(folder), $tw = await tiddlywiki(boot), own = new Map(), {wiki} = $tw, before = new Set(wiki.allTitles());
	$tw.boot.files = Object.create(null);
	// Without what it takes from the library, so that what is left is its own
	$tw.loadWikiTiddlers(folder, {wikiInfo: Object.assign({}, info, {plugins: [], themes: [], languages: []})});
	const files = Object.values($tw.boot.files).map(f => f.filepath);
	for(const title of wiki.allTitles()) {
		const {fields} = wiki.getTiddler(title), at = $tw.boot.files[title];
		if(fields["plugin-type"] && !before.has(title)) { own.set(title, {version: String(fields.version || ""), file: at && files.filter(f => f === at.filepath).length === 1 && at.filepath.startsWith(folder + path.sep) ? at : null}); }
	}
	for(const title of wiki.allTitles()) { if(!before.has(title)) { wiki.deleteTiddler(title); } }
	return {info, text, own};
}

/*
The plugins, themes and languages for one wiki: {items, updates, version, app, older}
items: those that can be put into it: {title, section, label, text, version, there: the version in the wiki or nothing, newer: whether the one here
	is newer, needs: titles, fixed: whether it can not be changed from here, core: whether it is made for the TiddlyWiki of the app}
updates: how many are newer. version, app: the TiddlyWiki of the wiki, and that of the app. older: whether the first is older than the other.
*/
async function forWiki({path: target, folder, boot}) {
	const now = versionOf(boot), all = available(boot), titles = best(all, folder), inside = new Map();
	let version = now;
	if(folder) {
		const {info, own: mine} = await readFolder(target, boot);
		for(const item of all) { if(item.reachable && [].concat(info[item.kind] || []).includes(item.name)) { inside.set(item.title, {version: item.version}); } }
		for(const [title, {version: v, file}] of mine) { inside.set(title, {version: v, fixed: !file}); }
	} else {
		const {tiddlers} = readFile(target), core = tiddlers.get("$:/core");
		// The core may be in a file of its own
		version = core ? core.version : (versionIn(target) || {}).version || now;
		for(const [title, fields] of tiddlers) { if(fields["plugin-type"]) { inside.set(title, {version: String(fields.version || "")}); } }
	}
	const items = [...titles.values()].filter(({title}) => !SERVER.includes(title) || folder && !inside.has(title)).map(({title, section, label, text, version: v, needs, core}) => {
		const here = inside.get(title);
		return {title, section, label, text, version: v, there: here ? here.version || "?" : "", newer: !!here && !here.fixed && !!here.version && older(here.version, v), needs: needs.filter(n => titles.has(n)), fixed: !!here && !!here.fixed, core};
	}).sort((a, b) => a.label.localeCompare(b.label));
	return {items, updates: items.filter(i => i.newer).length, version, app: now, older: older(version, now)};
}

// What has to come along with these. `there` says what is in the wiki already.
function withNeeds(titles, all, there) {
	const wanted = new Set();
	(function add(list, asked) {
		for(const title of list) {
			if(wanted.has(title) || !asked && there(title)) { continue; }
			const item = all.get(title);
			if(!item) { if(asked) { throw new Error(say("Make/NoPlugin", title)); } continue; }
			wanted.add(title);
			add(item.needs, false);
		}
	})(titles, true);
	return [...wanted].map(title => all.get(title));
}
// The tiddler with a plugin in it, as TiddlyWiki makes it, with nothing but text in its fields
function pluginFrom($tw, {path: folder}) {
	const fields = $tw.loadPluginFolder(folder);
	if(!fields || !fields.title) { throw new Error(say("Make/NoPlugin", folder)); }
	return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && value !== null).map(([name, value]) => [name, String(value)]));
}

// Puts plugins into a single file, and takes others out. An older one in it is replaced. Returns {text}. Everything else stays as it is, to the byte.
async function inFile({file, boot, add = [], remove = []}) {
	const wiki = readFile(file), $tw = await tiddlywiki(boot), tiddlers = new Map(wiki.tiddlers);
	for(const title of remove) { if(title !== "$:/core" && tiddlers.has(title) && tiddlers.get(title)["plugin-type"]) { tiddlers.delete(title); } }
	for(const item of withNeeds(add, best(available(boot), false), title => tiddlers.has(title))) { tiddlers.set(item.title, pluginFrom($tw, item)); }
	const text = wiki.build(tiddlers), made = read(text), same = (a, b) => !!b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => a[k] === b[k]);
	// Whoever changes a user's wiki has to look whether everything is in it, and say so before it counts
	const lost = made ? [...tiddlers].filter(([title, fields]) => !same(fields, made.tiddlers.get(title))).map(([title]) => title) : [file];
	if(lost.length || made.tiddlers.size !== tiddlers.size || made.frame !== wiki.frame) { throw new Error(say("Make/Lost", lost.slice(0, 5).join(", "))); }
	return {text};
}

// The same for a folder wiki. It names what it takes from the library in tiddlywiki.info, and may have plugins as tiddlers.
async function inFolder({folder, boot, add = [], remove = []}) {
	const {info, text, own: mine} = await readFolder(folder, boot), all = available(boot), $tw = await tiddlywiki(boot), listed = item => item.reachable && [].concat(info[item.kind] || []).includes(item.name),
		listedTitles = new Set(all.filter(listed).map(item => item.title)), changed = JSON.parse(text);
	for(const item of all) { if(remove.includes(item.title) && listed(item)) { changed[item.kind] = changed[item.kind].filter(name => name !== item.name); } }
	const files = [];
	for(const title of remove) { if(mine.has(title) && mine.get(title).file) { files.push([mine.get(title).file, null]); } }
	for(const item of withNeeds(add, best(all, true), title => listedTitles.has(title) && !remove.includes(title) || mine.has(title))) {
		// A tiddler of the wiki stands in front of what is in the library, so it is the one that has to be renewed
		if(mine.has(item.title)) { if(mine.get(item.title).file) { files.push([mine.get(item.title).file, pluginFrom($tw, item)]); } continue; }
		pluginFrom($tw, item);
		changed[item.kind] = [...new Set([].concat(changed[item.kind] || [], item.name))];
	}
	if(JSON.stringify(changed) !== JSON.stringify(info)) { writeInfo(folder, changed, text); }
	for(const [file, fields] of files) {
		if(fields) { $tw.utils.saveTiddlerToFileSync(new $tw.Tiddler(fields), file); } else {
			fs.rmSync(file.filepath, {force: true});
			if(file.hasMetaFile) { fs.rmSync(file.filepath + ".meta", {force: true}); }
		}
	}
	return {};
}

/*
A new wiki folder from an edition, the way TiddlyWiki's own command for it does it: without the wikis that the edition includes, which are not
beside the new one. It gets what it needs to save. Returns {path}.
*/
function folderFrom({edition, dest}) {
	const {info, text} = readInfo(edition), making = dest + ".making";
	if(fs.existsSync(dest) && !(isFolder(dest) && !fs.readdirSync(dest).length)) { throw new Error(say("Copy/Exists", dest)); }
	fs.rmSync(making, {recursive: true, force: true});
	try {
		fs.cpSync(edition, making, {recursive: true, filter: p => !/^(?:\.git|node_modules)$/.test(path.basename(p))});
		delete info.includeWikis;
		info.plugins = [...new Set(["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"].concat(info.plugins || []))];
		writeInfo(making, info, text);
		if(fs.existsSync(dest)) { fs.rmdirSync(dest); }
		fs.renameSync(making, dest);
	} finally { fs.rmSync(making, {recursive: true, force: true}); }
	return {path: dest};
}

module.exports = {use, folders, look, editions, available, forWiki, inFile, inFolder, folderFrom};
