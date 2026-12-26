/*
Makes a wiki anew with the TiddlyWiki that comes with the app: with a newer version, as a folder, or as a single file.
The wiki it is made from is only read.

TiddlyWiki itself does the work, with its own rules for what an update replaces. Its modules run, those of the wiki's
plugins do not: a file from anywhere must not get to run in here.
*/
"use strict";
const fs = require("fs"), path = require("path"), {read, isEncrypted} = require("./tiddlers"), {isMedia, contains, older} = require("./files"), {fileURLToPath} = require("url");

// What belongs to TiddlyWiki and comes from the app
const CORE = new Set(["$:/core", "$:/core-server", "$:/boot/boot.css", "$:/boot/boot.js", "$:/boot/bootprefix.js", "$:/library/sjcl.js", "$:/temp/info-plugin", "$:/isEncrypted", "$:/status/RequireReloadDueToPluginChange"]),
	PASSING = /^\$:\/(?:StoryList$|HistoryList|state\/|temp\/|status\/)/, SERVER = ["$:/plugins/tiddlywiki/tiddlyweb", "$:/plugins/tiddlywiki/filesystem"], LIBRARY = "$:/UpgradeLibrary";

// A TiddlyWiki without a wiki
async function fresh(boot) {
	const $tw = require(boot).TiddlyWiki();
	$tw.boot.argv = ["--verbose"];
	$tw.boot.disabledStartupModules = ["commands"];
	await new Promise(done => $tw.boot.boot(done));
	// Before this, an argument has switched it on
	delete $tw.commander;
	return $tw;
}

function readFile(file) {
	const text = fs.readFileSync(file, "utf8"), wiki = read(text);
	if(isEncrypted(text)) { throw new Error("This wiki is encrypted, so nothing but the wiki itself can read it."); }
	if(!wiki || !wiki.tiddlers.size) { throw new Error("No tiddlers were found in " + file); }
	if(!wiki.tiddlers.has("$:/core")) { throw new Error("This wiki has TiddlyWiki in a file of its own, beside it. It can only be updated together with that file."); }
	return wiki.tiddlers;
}

// The folder of a plugin, theme or language that comes with TiddlyWiki, named as TiddlyWiki's own folder maker does it
function official(boot, title) {
	const m = /^\$:\/(?:(plugins|themes)\/([^/]+\/[^/]+)|(languages)\/([^/]+))$/.exec(title), folder = m && path.resolve(path.dirname(boot), "..", m[1] || m[3], m[2] || m[4]);
	return folder && fs.existsSync(path.join(folder, "plugin.info")) ? folder : null;
}

/*
The tiddlers of a wiki, ready for the TiddlyWiki in $tw: without the old core, and with the plugins that belong to the new one.
Returns {tiddlers, plugins: titles of those that were renewed, own: titles that stand in front of a part of TiddlyWiki}
*/
function renew($tw, boot, old) {
	const tiddlers = Object.create(null), plugins = [], own = [], library = Object.create(null);
	for(const [title, fields] of old) { if(!CORE.has(title)) { tiddlers[title] = Object.assign(Object.create(null), fields); } }
	for(const title of Object.keys(tiddlers)) {
		const folder = tiddlers[title]["plugin-type"] && official(boot, title);
		if(folder) { library[title] = $tw.loadPluginFolder(folder); }
		// Somebody has a newer one than the app
		if(folder && tiddlers[title].version && older(library[title].version, tiddlers[title].version)) { delete library[title]; }
		if(library[title] && library[title].version !== tiddlers[title].version) { plugins.push(title); }
		if(title.startsWith("$:/core/") && $tw.wiki.isShadowTiddler(title)) { own.push(title); }
	}
	$tw.wiki.addTiddler({title: LIBRARY, type: "application/json", text: JSON.stringify({tiddlers: library})});
	$tw.wiki.invokeUpgraders(Object.keys(tiddlers), tiddlers);
	$tw.wiki.deleteTiddler(LIBRARY);
	// The upgraders leave a plugin of a prerelease as it is, see files.js
	for(const title of plugins) { if(tiddlers[title].title && older(tiddlers[title].version, library[title].version)) { tiddlers[title] = library[title]; } }
	// What an upgrader does not want, it leaves without fields
	for(const title of Object.keys(tiddlers)) { if(!tiddlers[title].title) { delete tiddlers[title]; } }
	return {tiddlers, plugins, own};
}

// The tiddlers in plugins are there for templates, but no module of theirs is ever run
function fill($tw, tiddlers) {
	for(const title of $tw.wiki.allTitles().filter(t => !CORE.has(t))) { $tw.wiki.deleteTiddler(title); }
	for(const title of Object.keys(tiddlers)) { $tw.wiki.addTiddler(new $tw.Tiddler(tiddlers[title])); }
	unpack($tw);
}
function unpack({wiki}) {
	wiki.readPluginInfo();
	wiki.registerPluginTiddlers("plugin");
	wiki.unpackPluginTiddlers();
}

const toHtml = $tw => $tw.wiki.renderTiddler("text/plain", "$:/core/save/all");

// Is everything in there that should be? Whoever makes a user's wiki anew has to look, and say so before it counts.
function compare($tw, wanted, found) {
	const plain = fields => { const f = new $tw.Tiddler(fields).getFieldStrings(); return JSON.stringify(Object.keys(f).filter(k => k !== "text" || f.text).sort().map(k => [k, f[k].replace(/\r\n?/g, "\n")])); };
	const lost = Object.keys(wanted).filter(title => !PASSING.test(title) && !wanted[title]["plugin-type"] && !(found.has(title) && plain(found.get(title)) === plain(wanted[title])))
		.concat(Object.keys(wanted).filter(title => wanted[title]["plugin-type"] && !found.has(title)));
	if(lost.length) { throw new Error("Nothing has been changed, because this would have lost something: " + lost.slice(0, 5).join(", ") + (lost.length > 5 ? " and " + (lost.length - 5) + " more" : "")); }
}

// Returns {text, from, to, plugins, own}: the file with the newer TiddlyWiki in it
async function update({file, boot}) {
	const old = readFile(file), $tw = await fresh(boot), from = old.get("$:/core").version, to = $tw.packageInfo.version;
	if(!older(from, to)) { throw new Error("This wiki already has TiddlyWiki " + from + "."); }
	const {tiddlers, plugins, own} = renew($tw, boot, old);
	fill($tw, tiddlers);
	const text = toHtml($tw), made = read(text);
	compare($tw, tiddlers, made.tiddlers);
	return {text, from, to, plugins: plugins.map(title => title.split("/").slice(-1)[0]), own};
}

/*
Pictures and the like that a wiki shows from beside it. TiddlyWiki's server only gives out what is in the folder "files", so they are
copied there, and the tiddlers say the new address. Returns how many could not be found or taken.
*/
function bringFiles(tiddlers, root, dest) {
	const taken = new Map(), names = new Set();
	let missing = 0;
	const local = uri => {
		if(/^(?!file:)[a-z][\w+.-]+:|^\/\/|^#/i.test(uri)) { return null; }
		let file;
		try { file = uri.startsWith("file:") ? fileURLToPath(uri) : path.resolve(root, decodeURIComponent(uri.split(/[?#]/)[0])); } catch(e) { return null; }
		return file;
	};
	const move = uri => {
		const file = local(uri);
		if(!file) { return uri; }
		// Only what a wiki may show: its own folder, and pictures, sound and video from elsewhere
		if(!isMedia(file) || !fs.existsSync(file)) { missing++; return uri; }
		if(!taken.has(file)) {
			let name = contains(root, file) ? path.relative(root, file).split(path.sep).join("/").replace(/^files\//, "") : path.basename(file);
			for(let n = 2, {dir, name: base, ext} = path.posix.parse(name); names.has(name.toLowerCase()); n++) { name = path.posix.join(dir, base + " " + n + ext); }
			names.add(name.toLowerCase());
			fs.mkdirSync(path.dirname(path.join(dest, "files", name)), {recursive: true});
			fs.copyFileSync(file, path.join(dest, "files", name));
			taken.set(file, "files/" + encodeURI(name).replace(/[#?]/g, encodeURIComponent));
		}
		return taken.get(file);
	};
	for(const fields of Object.values(tiddlers)) {
		if(fields._canonical_uri) { fields._canonical_uri = move(fields._canonical_uri); }
		// [img[picture.png]], if there is such a file. It may also be the title of a tiddler, and then it stays.
		if(fields.text && !fields["plugin-type"] && fields.text.includes("[img")) {
			fields.text = fields.text.replace(/(\[img[^\[\]]*\[(?:[^\[\]|]*\|)?)([^\[\]|]+)(\]\])/g, (all, before, uri, after) => {
				const file = !tiddlers[uri] && isMedia(uri) && local(uri);
				return file && fs.existsSync(file) ? before + move(uri) + after : all;
			});
		}
	}
	return {copied: taken.size, missing};
}

const plural = (n, one, many) => n + " " + (n === 1 ? one : many);

// A single file becomes a folder with a file for each tiddler. Returns {path, note}.
async function toFolder({file, dest, boot}) {
	if(fs.existsSync(dest) && !(fs.statSync(dest).isDirectory() && !fs.readdirSync(dest).length)) { throw new Error(dest + " already exists. Choose another name."); }
	const old = readFile(file), $tw = await fresh(boot), {tiddlers} = renew($tw, boot, old), notes = [], making = dest + ".making";
	for(const title of Object.keys(tiddlers)) { if(PASSING.test(title)) { delete tiddlers[title]; } }
	fs.rmSync(making, {recursive: true, force: true});
	try {
		fs.mkdirSync(making, {recursive: true});
		const {copied, missing} = bringFiles(tiddlers, path.dirname(file), making);
		if(copied) { notes.push(plural(copied, "picture or other file is", "pictures and other files are") + " now in the folder “files” of the new wiki."); }
		if(missing) { notes.push(plural(missing, "tiddler shows a file", "tiddlers show files") + " that could not be brought along."); }
		// TiddlyWiki's own command for this wants an empty folder
		const wiki = path.join(making, "wiki"), {Command} = $tw.modules.execute("$:/core/modules/commands/savewikifolder.js");
		fill($tw, tiddlers);
		const problem = new Command([wiki, "[all[tiddlers]!prefix[$:/temp/]]"], {wiki: $tw.wiki, verbose: false, extractNamedParameters: () => ({})}, () => {}).execute();
		if(problem) { throw new Error(problem); }
		const info = JSON.parse(fs.readFileSync(path.join(wiki, "tiddlywiki.info"), "utf8"));
		info.plugins = [...new Set(["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"].concat(info.plugins || []))];
		fs.writeFileSync(path.join(wiki, "tiddlywiki.info"), JSON.stringify(Object.assign({description: path.basename(dest)}, info), null, "\t"));
		if(fs.existsSync(path.join(making, "files"))) { fs.renameSync(path.join(making, "files"), path.join(wiki, "files")); }
		// What has been written has to be what was there
		const check = await fresh(boot);
		load(check, wiki);
		compare(check, tiddlers, new Map(check.wiki.allTitles().map(t => [t, check.wiki.getTiddler(t).getFieldStrings()])));
		if(fs.existsSync(dest)) { fs.rmdirSync(dest); }
		fs.renameSync(wiki, dest);
	} finally { fs.rmSync(making, {recursive: true, force: true}); }
	return {path: dest, note: notes.join("\n")};
}

// The tiddlers of a wiki folder and nothing else, without running anything that is in it
function load($tw, folder) {
	for(const title of $tw.wiki.allTitles().filter(t => !CORE.has(t))) { $tw.wiki.deleteTiddler(title); }
	const info = $tw.loadWikiTiddlers(folder, {readOnly: true});
	if(!info) { throw new Error("There is no wiki in " + folder); }
	return info;
}

// A folder becomes a single file. Returns {path, note}.
async function toFile({folder, dest, boot, write}) {
	if(!/\.(?:html?|hta)$/i.test(dest)) { dest += ".html"; }
	if(fs.existsSync(dest) && fs.statSync(dest).size) { throw new Error(dest + " already exists. Choose another name."); }
	const $tw = await fresh(boot), notes = [];
	load($tw, folder);
	const tiddlers = Object.create(null);
	$tw.wiki.each((tiddler, title) => { if(!CORE.has(title) && !PASSING.test(title) && !SERVER.includes(title) && title !== "$:/config/OriginalTiddlerPaths") { tiddlers[title] = tiddler.getFieldStrings(); } });
	fill($tw, tiddlers);
	const text = toHtml($tw), from = path.join(folder, "files"), to = path.join(path.dirname(dest), "files");
	compare($tw, tiddlers, read(text).tiddlers);
	if(fs.existsSync(from) && path.resolve(from) !== path.resolve(to)) {
		let copied = 0, taken = 0;
		(function walk(folder) {
			for(const entry of fs.readdirSync(path.join(from, folder), {withFileTypes: true})) {
				const name = path.join(folder, entry.name), target = path.join(to, name);
				if(entry.isDirectory()) { walk(name); }
				if(!entry.isFile()) { continue; }
				if(fs.existsSync(target)) {
					if(!fs.readFileSync(target).equals(fs.readFileSync(path.join(from, name)))) { taken++; }
					continue;
				}
				fs.mkdirSync(path.dirname(target), {recursive: true});
				fs.copyFileSync(path.join(from, name), target);
				copied++;
			}
		})("");
		if(copied) { notes.push("The folder “files” with " + plural(copied, "file", "files") + " is now beside the new wiki, which shows its pictures from there."); }
		if(taken) { notes.push(plural(taken, "file was", "files were") + " not copied, because there is already another with the same name in " + to + "."); }
	}
	write(dest, text);
	return {path: dest, note: notes.join("\n")};
}

module.exports = {update, toFolder, toFile};
