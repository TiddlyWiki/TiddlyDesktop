/*
Runs after npm install, and again before start, test and packaging when something it depends on has changed.

1. Fetch the Electron binary if npm did not: recent versions of npm skip the install scripts of dependencies.
2. Take the TiddlyDesktop plugin from ../plugins, unmodified, into the library folder TiddlyWiki loads it from.
   The Quicksilver plugin goes beside it: the look of the landing page, and the parts that are new.
3. Render the empty single-file wiki for new wikis, and the wiki list for the very first start. Both are
   generated from the bundled TiddlyWiki, so they always match it.
*/
"use strict";
const fs = require("fs"), path = require("path"), {execFileSync} = require("child_process");

let electron = null;
try { electron = path.dirname(require.resolve("electron/package.json")); } catch(e) { /* production install */ }
if(electron && !fs.existsSync(path.join(electron, "path.txt"))) { execFileSync(process.execPath, [path.join(electron, "install.js")], {stdio: "inherit"}); }

const tw = path.dirname(require.resolve("tiddlywiki/package.json")), out = path.resolve(__dirname, "..", "resources"), plugins = path.resolve(__dirname, "..", "..", "plugins"),
	{version} = require("../package.json"), stamp = path.join(out, "stamp.json");
const inputs = ["tiddlydesktop", "quicksilver"].flatMap(p => fs.readdirSync(path.join(plugins, p), {recursive: true}).map(f => path.join(plugins, p, f))).concat(__filename, path.join(tw, "package.json"), path.join(__dirname, "..", "package.json"));
const now = JSON.stringify(inputs.map(f => { const s = fs.statSync(f); return [f, s.size, s.mtimeMs]; }));
if(fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8") === now) { process.exit(0); }

fs.rmSync(out, {recursive: true, force: true});
const library = path.join(out, "plugins", "tiddlywiki"), plugin = path.join(library, "tiddlydesktop"), info = path.join(plugin, "plugin.info");
for(const name of ["tiddlydesktop", "quicksilver"]) { fs.cpSync(path.join(plugins, name), path.join(library, name), {recursive: true}); }
// The version number belongs to the app, and is all that is added
fs.writeFileSync(info, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(info, "utf8")), {version}), null, "\t"));
fs.writeFileSync(path.join(plugin, "system", "version.txt"), version);

const $tw = require(path.join(tw, "boot", "boot.js")).TiddlyWiki();
$tw.boot.argv = ["++" + plugin, "++" + path.join(library, "quicksilver"), path.join(tw, "editions", "empty")];
$tw.boot.boot(() => {
	const css = $tw.wiki.renderTiddler("text/plain", "$:/core/ui/PageStylesheet"), list = $tw.wiki.renderTiddler("text/html", "WikiListWindow");
	if(!list.includes("td-toolbar") || !css.includes(".td-toolbar")) { throw new Error("the wiki list looks wrong"); }
	fs.writeFileSync(path.join(out, "first-start.html"), "<style>" + css + "</style><div class=\"tc-page-container-wrapper\">" + list + "</div>");
	execFileSync(process.execPath, [path.join(tw, "tiddlywiki.js"), path.join(tw, "editions", "empty"), "--output", out,
		"--render", "$:/core/save/all", "empty.html", "text/plain"], {stdio: "ignore"});
	if(fs.statSync(path.join(out, "empty.html")).size < 1e6) { throw new Error("empty.html looks wrong"); }
	fs.writeFileSync(stamp, now);
});
