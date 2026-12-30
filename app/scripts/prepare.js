/*
Runs after npm install, and again before start, test and packaging when something it depends on has changed.

1. Fetch the Electron binary if npm did not: recent versions of npm skip the install scripts of dependencies.
2. Take the TiddlyDesktop plugin from plugins into the library folder TiddlyWiki loads it from.
   The plugin tiddlydesktop-x goes beside it: the look of the landing page, and the parts that are new.
3. Collect the languages: which ones TiddlyWiki has, and the texts of TiddlyDesktop in them, from ../translations.
4. Render the empty single-file wiki for new wikis, and the wiki list for the very first start, in each language. All are generated from the bundled TiddlyWiki, so they always match it.

node prepare.js start: npm start does not need the wiki list in every language, only the one of this computer. All of them take seconds.
*/
"use strict";
const fs = require("fs"), path = require("path"), {execFileSync} = require("child_process");

let electron = null;
try { electron = path.dirname(require.resolve("electron/package.json")); } catch(e) { /* production install */ }
if(electron && !fs.existsSync(path.join(electron, "path.txt"))) { execFileSync(process.execPath, [path.join(electron, "install.js")], {stdio: "inherit"}); }

const tw = path.dirname(require.resolve("tiddlywiki/package.json")), out = path.resolve(__dirname, "..", "resources"), plugins = path.resolve(__dirname, "..", "plugins"), translations = path.resolve(__dirname, "..", "..", "translations"),
	{version} = require("../package.json"), stamp = path.join(out, "stamp.json");
const inputs = [path.join(plugins, "tiddlydesktop"), path.join(plugins, "tiddlydesktop-x"), translations].flatMap(folder => fs.readdirSync(folder, {recursive: true}).map(f => path.join(folder, f))).concat(__filename, path.join(__dirname, "..", "src", "brain", "speak.js"), path.join(__dirname, "..", "src", "brain", "languages.js"), path.join(tw, "package.json"), path.join(__dirname, "..", "package.json"));
const now = JSON.stringify(inputs.map(f => { const s = fs.statSync(f); return [f, s.size, s.mtimeMs]; }));
const before = fs.existsSync(stamp) ? fs.readFileSync(stamp, "utf8") : "", START = "start " + now, onlyStart = process.argv[2] === "start";
if(before === now || onlyStart && before === START) { process.exit(0); }

fs.rmSync(out, {recursive: true, force: true});
const library = path.join(out, "plugins", "tiddlywiki"), plugin = path.join(library, "tiddlydesktop"), info = path.join(plugin, "plugin.info");
for(const name of ["tiddlydesktop", "tiddlydesktop-x"]) { fs.cpSync(path.join(plugins, name), path.join(library, name), {recursive: true}); }
// The version number belongs to the app, and is all that is added
fs.writeFileSync(info, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(info, "utf8")), {version}), null, "\t"));
fs.writeFileSync(path.join(plugin, "system", "version.txt"), version);

// ---- The languages ----

const languages = path.join(out, "languages"), {install, OURS, ENGLISH} = require("../src/brain/speak"), texts = {};
const {TiddlyWiki} = require(path.join(tw, "boot", "boot.js")), empty = path.join(tw, "editions", "empty"), reader = TiddlyWiki(), write = (name, value) => fs.writeFileSync(path.join(languages, name + ".json"), JSON.stringify(value));
// {key: text} from the files in a folder
const read = folder => Object.fromEntries(reader.loadTiddlersFromPath(folder).flatMap(f => f.tiddlers).map(({title, text}) => {
	if(!title.startsWith(OURS)) { throw new Error(title + " in " + folder + " is not a text of TiddlyDesktop"); }
	return [title.slice(OURS.length), text.trim()];
}));
const pluginOf = name => reader.loadPluginFolder(path.join(tw, "languages", name));
reader.boot.argv = [empty];
reader.boot.boot(() => {
	fs.mkdirSync(languages);
	const all = fs.readdirSync(path.join(tw, "languages")).sort().map(name => { const {text, ...fields} = pluginOf(name); return fields; });
	write("list", all);
	write(ENGLISH, texts[ENGLISH] = read(path.join(plugins, "tiddlydesktop", "language")));
	for(const {name} of fs.readdirSync(translations, {withFileTypes: true}).filter(entry => entry.isDirectory())) {
		if(!all.some(fields => fields.name === name)) { throw new Error("TiddlyWiki has no language called " + name); }
		texts[name] = read(path.join(translations, name));
		// Some languages have more forms than two for a number of things, such as "few"
		const unknown = Object.keys(texts[name]).filter(key => !(key in texts[ENGLISH]) && !(key.replace(/\/(?:zero|one|two|few|many)$/, "/other") in texts[ENGLISH]));
		if(unknown.length) { throw new Error("English has no text called " + unknown.join(", ") + ", see " + name); }
		write(name, texts[name]);
	}
	render(all);
});

// ---- The first wiki list, and the empty wiki ----

function render(list) {
	const $tw = TiddlyWiki();
	$tw.boot.argv = ["++" + plugin, "++" + path.join(library, "tiddlydesktop-x"), empty];
	const {speak, current} = install($tw, {list, load: (name, whole) => ({plugin: whole ? pluginOf(name) : null, own: texts[name] || {}})});
	$tw.boot.boot(() => {
		const {speech, pick} = require("../src/brain/languages");
		for(const name of onlyStart ? new Set([ENGLISH, pick([Intl.DateTimeFormat().resolvedOptions().locale])]) : [ENGLISH].concat(list.map(fields => fields.name))) {
			$tw.wiki.addTiddler({title: "$:/language", text: "$:/languages/" + name});
			speak();
			const css = $tw.wiki.renderTiddler("text/plain", "$:/core/ui/PageStylesheet"), page = $tw.wiki.renderTiddler("text/html", "WikiListWindow"), {tag, direction} = current();
			if(!page.includes("td-toolbar") || !css.includes(".td-toolbar") || !page.includes(speech(name).texts["Toolbar/Settings"] || texts[ENGLISH]["Toolbar/Settings"])) { throw new Error("the wiki list looks wrong in " + name); }
			// One stylesheet for all. Its only text is seen when a file is held over the window.
			if(name === ENGLISH) { fs.writeFileSync(path.join(out, "first-start.css"), css); }
			fs.writeFileSync(path.join(out, "first-start." + name + ".html"), "<div class=\"tc-page-container-wrapper\" lang=\"" + tag + "\" dir=\"" + direction + "\">" + page + "</div>");
		}
		execFileSync(process.execPath, [path.join(tw, "tiddlywiki.js"), empty, "--output", out, "--render", "$:/core/save/all", "empty.html", "text/plain"], {stdio: "ignore"});
		if(fs.statSync(path.join(out, "empty.html")).size < 1e6) { throw new Error("empty.html looks wrong"); }
		fs.writeFileSync(stamp, onlyStart ? START : now);
	});
}
