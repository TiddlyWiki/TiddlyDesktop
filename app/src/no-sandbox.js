/*
The script that starts the program of the tar.gz, see scripts/linux-start.sh, runs this when the system has refused the sandbox: node no-sandbox.js <folder of the program>
Says so and what helps, in the terminal, or in a window if there is none.
*/
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), {spawnSync} = require("child_process"), texts = require("./brain/texts"), languages = require("./brain/languages");
const [,, folder] = process.argv, {env} = process, quoted = file => "'" + file.replace(/'/g, "'\\''") + "'";

// What the program has spoken before, or else what the system speaks
let spoken = null;
try { spoken = JSON.parse(fs.readFileSync(path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "TiddlyDesktop-Quicksilver", "state.json"), "utf8")).language; } catch(e) { /* the first start */ }
texts.use(spoken || languages.speech(languages.pick([env.LC_ALL, env.LC_MESSAGES, env.LANG].filter(Boolean).slice(0, 1).map(tag => tag.replace(/[.@].*/, "")))));

/*
The helper has to belong to root. Chromium does not find it when there is a space in its path. Then the whole folder goes to a place without one, and the program starts from there.
*/
const odd = /\s/.test(folder), place = odd ? "/opt/" + path.basename(folder).replace(/\s+/g, "-") : folder, helper = quoted(path.join(place, "chrome-sandbox"));
const command = (odd ? "sudo mv -T " + quoted(folder) + " " + quoted(place) + " && " : "") + "sudo chown root " + helper + " && sudo chmod 4755 " + helper + (odd ? " && " + quoted(path.join(place, "tiddlydesktop-quicksilver")) : ""), text = texts.say("NoSandbox") + "\n\n" + command;
console.error("\n" + text + "\n");
if(!process.stderr.isTTY) {
	// The first one that is there
	for(const [program, ...args] of [["zenity", "--error", "--no-markup", "--width=640", "--title=TiddlyDesktop", "--text=" + text.replace(/\\/g, "\\\\")], ["kdialog", "--title", "TiddlyDesktop", "--error", text], ["xmessage", "-center", text]]) {
		if(!spawnSync(program, args, {stdio: "ignore"}).error) { break; }
	}
}
