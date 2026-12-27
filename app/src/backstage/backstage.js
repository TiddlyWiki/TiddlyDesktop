/*
The backstage window. Hidden, it boots the backstage wiki once, on Node and the DOM together, with the
TiddlyDesktop plugin, and renders the wiki list, the settings and the help into windows of their own.
Shown, it is that wiki's full TiddlyWiki interface.
*/
/* global window */
"use strict";
(function() {
const fs = require("fs"), path = require("path"), {backstageFolder} = require("../brain/wikis"), languages = require("../brain/languages");
const given = name => (process.argv.find(a => a.startsWith("--td-" + name + "=")) || "").slice(name.length + 6), data = given("data"), $tw = {};
window.$tw = global.$tw = $tw;

const bootFile = require.resolve("tiddlywiki/boot/boot.js"), sjcl = require(path.join(path.dirname(bootFile), "sjcl.js"));
window.sjcl = global.sjcl = sjcl;
require(path.join(path.dirname(bootFile), "bootprefix.js")).bootprefix($tw);
// Our plugin comes with the app, found the way TiddlyWiki finds any extra plugin library
process.env.TIDDLYWIKI_PLUGIN_PATH = [path.join(__dirname, "..", "..", "resources", "plugins"), process.env.TIDDLYWIKI_PLUGIN_PATH].filter(Boolean).join(path.delimiter);
$tw.boot.argv = [backstageFolder(data)];
$tw.boot.suppressBoot = true;
require(bootFile).TiddlyWiki($tw);

require("./interface")({$tw, data, isFolder: p => { try { return fs.statSync(p).isDirectory(); } catch(e) { return false; } },
	languages: {list: languages.list(), load: languages.loader(bootFile, $tw), first: languages.pick(given("languages").split(","))}});
$tw.boot.boot();
})();
