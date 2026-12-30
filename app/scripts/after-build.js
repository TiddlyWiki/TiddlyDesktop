/*
What comes after electron-builder. For Linux the tar.gz, see tar.js. The zip for Windows gets a folder "data", which has the program keep everything in it, see src/portable.js.
What the installer puts on a computer is the same program without this folder.
*/
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), {execFileSync} = require("child_process");

const TEXT = `TiddlyDesktop X keeps its settings, the wiki list and the earlier versions of
your wikis in this folder, because it lies beside the program. So you can put the whole
folder of the program on a USB stick and go on with it on another computer.

A new version: end the program and unpack the new one over the old one. This folder
stays as it is.

Without this folder, TiddlyDesktop X keeps its settings on the computer.
`;

module.exports = async build => {
	const made = require("./tar")(build), zips = [...build.platformToTargets.keys()].some(platform => platform.nodeName === "win32") ? build.artifactPaths.filter(file => file.endsWith(".zip")) : [];
	for(const zip of zips) {
		// The one electron-builder has just made the zip with
		const program = await require("app-builder-lib/out/toolsets/7zip").getPath7za(), work = fs.mkdtempSync(path.join(os.tmpdir(), "td-zip-"));
		fs.mkdirSync(path.join(work, "data"));
		fs.writeFileSync(path.join(work, "data", "README.txt"), TEXT.replace(/\n/g, "\r\n"));
		execFileSync(program, ["a", "-tzip", path.resolve(zip), "data"], {cwd: work, stdio: "ignore"});
		fs.rmSync(work, {recursive: true});
	}
	return made;
};
