/*
Makes the tar.gz for Linux, once electron-builder has made the rest. Nothing installs what is in there, and some systems, such as Ubuntu since 23.10, allow a sandbox only
to programs that have been installed. Chromium would then end the program before anything of ours runs. So here a script starts it, see linux-start.sh, and can say why.
Another one, install.sh, installs it for one user or makes it portable.
*/
"use strict";
const fs = require("fs"), path = require("path"), {execFileSync} = require("child_process");

module.exports = ({outDir, platformToTargets}) => {
	if(![...platformToTargets.keys()].some(platform => platform.nodeName === "linux")) { return []; }
	const {name, version} = require("../package.json"), made = [];
	for(const [folder, arch] of [["linux-unpacked", "x64"], ["linux-arm64-unpacked", "arm64"]]) {
		const from = path.join(outDir, folder), title = "TiddlyDesktop-Quicksilver-" + version + "-linux-" + arch, to = path.join(outDir, title), file = to + ".tar.gz";
		if(!fs.existsSync(from)) { continue; }
		fs.rmSync(to, {recursive: true, force: true});
		fs.cpSync(from, to, {recursive: true, mode: fs.constants.COPYFILE_FICLONE});
		fs.renameSync(path.join(to, name), path.join(to, name + ".bin"));
		fs.copyFileSync(path.join(__dirname, "linux-start.sh"), path.join(to, name));
		fs.copyFileSync(path.join(__dirname, "linux-install.sh"), path.join(to, "install.sh"));
		for(const script of [name, "install.sh"]) { fs.chmodSync(path.join(to, script), 0o755); }
		fs.copyFileSync(path.join(__dirname, "..", "..", "icons", "app-icon512.png"), path.join(to, "icon.png"));
		fs.writeFileSync(path.join(to, "resources", "program-files.txt"), fs.readdirSync(to).join("\n") + "\n");
		execFileSync("tar", ["--create", "--file", file, "--use-compress-program=gzip -9", "--owner=0", "--group=0", "--numeric-owner", "--directory", outDir, title]);
		fs.rmSync(to, {recursive: true});
		made.push(file);
	}
	return made;
};
