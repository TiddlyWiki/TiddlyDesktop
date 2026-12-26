/*
Runs after npm install.

1. Fetch the Electron binary if npm did not: recent versions of npm skip the install scripts of dependencies.
2. Render the empty single-file wiki that "New wiki" copies. Generated from the bundled TiddlyWiki, so
it always matches the version we ship. Plain Node, so it runs the same on every platform.
*/
"use strict";
const fs = require("fs"), path = require("path"), {execFileSync} = require("child_process");

let electron = null;
try { electron = path.dirname(require.resolve("electron/package.json")); } catch(e) { /* production install */ }
if(electron && !fs.existsSync(path.join(electron, "path.txt"))) { execFileSync(process.execPath, [path.join(electron, "install.js")], {stdio: "inherit"}); }

const tw = path.dirname(require.resolve("tiddlywiki/package.json")), out = path.resolve(__dirname, "..", "resources");
fs.mkdirSync(out, {recursive: true});
execFileSync(process.execPath, [path.join(tw, "tiddlywiki.js"), path.join(tw, "editions", "empty"), "--output", out,
	"--render", "$:/core/save/all", "empty.html", "text/plain"], {stdio: "ignore"});
if(fs.statSync(path.join(out, "empty.html")).size < 1e6) { throw new Error("empty.html looks wrong"); }
