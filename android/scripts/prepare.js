/*
Gradle runs this before every build. Puts together what the app carries besides its Kotlin code:

  jniLibs/<abi>/   Node, see node-runtime.js
  assets/node.zip  TiddlyWiki, the TiddlyDesktop plugin, the brain shared with the desktop version, node/main.js
  assets/page.js   what runs first in every page: page/host.js around the desktop version's own page scripts
  assets/*.html    the page of the wiki list, and its picture for the very first start

usage: node prepare.js <output folder> <cache folder>
*/
"use strict";
const fs = require("fs"), path = require("path"), assert = require("assert"), {execFileSync} = require("child_process"), {runtime} = require("./node-runtime");
const [out, cache] = process.argv.slice(2).map(p => path.resolve(p)), here = path.resolve(__dirname, ".."), desktop = path.resolve(here, "..", "app"), read = (...p) => fs.readFileSync(path.join(...p), "utf8");
if(!fs.existsSync(path.join(desktop, "node_modules", "tiddlywiki"))) { throw new Error("Run npm install in " + desktop + " first"); }
execFileSync(process.execPath, [path.join(desktop, "scripts", "prepare.js")], {stdio: "inherit"});

const tw = path.join(desktop, "node_modules", "tiddlywiki"), resources = path.join(desktop, "resources"), assets = path.join(out, "assets"), tree = path.join(cache, "tree");
for(const d of [assets, tree]) { fs.rmSync(d, {recursive: true, force: true}); fs.mkdirSync(d, {recursive: true}); }

/*
TiddlyWiki comes as thousands of small files, slow to unpack and to read on a phone. Its own loader accepts a plugin
whose tiddlers are inside plugin.info, so give every plugin that form. Nothing in TiddlyWiki changes, and every
plugin is loaded both ways to make sure that TiddlyWiki sees the same.
*/
const $tw = require(path.join(tw, "boot", "boot.js")).TiddlyWiki();
$tw.boot.argv = [path.join(tw, "editions", "empty")];
$tw.boot.boot();
let packed = 0;
function pack(from, to) {
	const loaded = $tw.loadPluginFolder(from), info = JSON.parse(read(from, "plugin.info"));
	fs.mkdirSync(to, {recursive: true});
	fs.writeFileSync(path.join(to, "plugin.info"), JSON.stringify(Object.assign(info, {tiddlers: JSON.parse(loaded.text).tiddlers})));
	assert.deepStrictEqual($tw.loadPluginFolder(to), loaded, from);
	packed++;
}
function packAll(from, to) {
	for(const entry of fs.readdirSync(from, {withFileTypes: true})) {
		if(!entry.isDirectory()) { continue; }
		const [f, t] = [path.join(from, entry.name), path.join(to, entry.name)];
		if(fs.existsSync(path.join(f, "plugin.info"))) { pack(f, t); } else { packAll(f, t); }
	}
}
const home = path.join(tree, "tiddlywiki");
for(const name of ["core", "core-server"]) { pack(path.join(tw, name), path.join(home, name)); }
for(const name of ["plugins", "themes", "languages"]) { packAll(path.join(tw, name), path.join(home, name)); }
fs.cpSync(path.join(tw, "boot"), path.join(home, "boot"), {recursive: true});
for(const name of ["package.json", "tiddlywiki.js", "license"]) { if(fs.existsSync(path.join(tw, name))) { fs.copyFileSync(path.join(tw, name), path.join(home, name)); } }
packAll(path.join(resources, "plugins"), path.join(tree, "resources", "plugins"));
fs.copyFileSync(path.join(resources, "empty.html"), path.join(tree, "resources", "empty.html"));
fs.cpSync(path.join(desktop, "src", "brain"), path.join(tree, "brain"), {recursive: true});
fs.copyFileSync(path.join(here, "node", "main.js"), path.join(tree, "main.js"));

const src = path.join(desktop, "src"), scripts = {address: "brain/address.js", "backstage-window": "backstage/backstage-window.js", interface: "backstage/interface.js", "wiki-list": "backstage/wiki-list.js",
	"page-tasks": "shim/page-tasks.js", preload: "shim/preload.js", "finish-syncing": "shim/finish-syncing.js"};
const modules = Object.entries(scripts).map(([name, file]) => JSON.stringify(name) + ": function(require, module, exports, process, __dirname) {\n" + read(src, file) + "\n}").join(",\n");
const page = "(function(config, modules) {\n" + read(here, "page", "host.js") + "\n})(__CONFIG__, {\n" + modules + "\n});";
new Function(page.replace("__CONFIG__", "{}")); // throws if it is not JavaScript
assert.strictEqual(page.split("__CONFIG__").length, 2);
// Inside a <script> element, these two would end or change it
fs.writeFileSync(path.join(assets, "page.js"), page.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--"));
const list = read(src, "backstage", "wiki-list.html"), WIDTH = "<meta charset=\"utf-8\">";
assert(list.includes(WIDTH) && list.includes("<script src=\"wiki-list.js\"></script>"));
fs.writeFileSync(path.join(assets, "wiki-list.html"), list.replace("<script src=\"wiki-list.js\"></script>\n", "").replace(WIDTH, WIDTH + "\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"));
fs.copyFileSync(path.join(resources, "first-start.html"), path.join(assets, "first-start.html"));

runtime(path.join(out, "jniLibs"), path.join(cache, "termux")).then(() => {
	execFileSync("python3", ["-I", "-c", "import sys,os,zipfile\nout,root=sys.argv[1:]\nz=zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED,compresslevel=9)\nfor d,_,fs in sorted(os.walk(root)):\n for f in sorted(fs):\n  p=os.path.join(d,f); i=zipfile.ZipInfo(os.path.relpath(p,root)); i.compress_type=zipfile.ZIP_DEFLATED; z.writestr(i,open(p,'rb').read())\nz.close()", path.join(assets, "node.zip"), tree]);
	console.log(packed + " plugins packed, " + fs.readdirSync(tree, {recursive: true}).length + " files, node.zip " + (fs.statSync(path.join(assets, "node.zip")).size / 1e6).toFixed(1) + " MB");
}).catch(e => { console.error(e); process.exit(1); });
