/*
Boots an empty folder wiki, uses it a little, and keeps what V8 has compiled. Arguments: path of boot.js, a folder with
nothing but a tiddlywiki.info, and the file for the cache. See compile-cache.js.
*/
"use strict";
const [boot, folder, file] = process.argv.slice(2), cache = require("./compile-cache").install(""), $tw = require(boot).TiddlyWiki();
$tw.boot.argv = [folder];
$tw.boot.boot(() => {
	// What a server does for its first page, so that this is compiled as well
	$tw.wiki.renderTiddler("text/plain", "$:/core/save/all");
	cache.write(file);
	process.exit(0);
});
