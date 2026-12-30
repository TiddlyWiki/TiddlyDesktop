/*
Has the system open tiddlydesktop: links from other programs with this one, see brain/outside-links.js for what they can do.

On a Mac, for the .deb and with the installer for Windows, that comes with the installation. Everything else is only unpacked or started from where it is, so it asks the user first: the
settings have a switch. On Linux, a small file for the menus says it, which is all that has to go when the user no longer wants it. On Windows it is an entry of the user in the registry.
*/
"use strict";
const {app} = require("electron"), fs = require("fs"), path = require("path"), {homedir} = require("os"), {execFile} = require("child_process");
const SCHEME = "tiddlydesktop", FILE = "tiddlydesktop-x-links.desktop", BEFORE = "tiddlydesktop-quicksilver-links.desktop"; // BEFORE: see renamed.js

// An AppImage runs from a folder that is another one each time, and the tar.gz starts with a script
const command = () => [process.env.APPIMAGE || process.execPath.replace(/(tiddlydesktop-x)\.bin$/, "$1")].concat(app.isPackaged ? [] : app.getAppPath());
const run = (program, ...args) => new Promise(done => execFile(program, args, {timeout: 5000}, (e, out) => done(e ? "" : String(out).trim())));

// ---- Linux ----

const folder = () => path.join(process.env.XDG_DATA_HOME || path.join(homedir(), ".local", "share"), "applications");
/*
https://specifications.freedesktop.org/desktop-entry-spec/latest/exec-variables.html says how to quote. But where no desktop environment helps, xdg-open understands no quotes,
and GLib finds no program with a percent sign in its path. So a program in such a place is started through a link.
*/
const isPlain = s => /^[\w./+@:,=-]+$/.test(s), quote = arg => isPlain(arg) ? arg : "\"" + arg.replace(/["`$\\]/g, "\\$&").replace(/\\/g, "\\\\").replace(/%/g, "%%") + "\"";
function entry() {
	const [program, ...args] = command(), link = path.join(app.getPath("userData"), "program"), detour = !isPlain(program) && isPlain(link);
	return {program, link: detour && link, text: "[Desktop Entry]\nType=Application\nName=TiddlyDesktop X\nExec=" + [detour ? link : program, ...args].map(quote).join(" ") + " %u\nNoDisplay=true\nMimeType=x-scheme-handler/" + SCHEME + ";\n"};
}
const orNot = action => { try { return action(); } catch(e) { return ""; } };
function isWritten() {
	const {program, link, text} = entry();
	return orNot(() => fs.readFileSync(path.join(folder(), FILE), "utf8")) === text && (!link || orNot(() => fs.readlinkSync(link)) === program);
}
const linux = {
	async state() {
		const now = await run("xdg-mime", "query", "default", "x-scheme-handler/" + SCHEME);
		return now && now !== FILE && now !== BEFORE ? "installed" : now && isWritten() ? "on" : "off";
	},
	async set(on) {
		const file = path.join(folder(), FILE), {program, link, text} = entry();
		if(link) { fs.rmSync(link, {force: true}); }
		fs.rmSync(path.join(folder(), BEFORE), {force: true});
		if(on) {
			if(link) { fs.symlinkSync(program, link); }
			fs.mkdirSync(folder(), {recursive: true});
			fs.writeFileSync(file, text);
		} else { fs.rmSync(file, {force: true}); }
		await run("update-desktop-database", folder());
	}
};

// ---- Windows, and a Mac ----

const others = {
	state: async() => app.isDefaultProtocolClient(SCHEME, command()[0], command().slice(1)) ? process.platform === "darwin" ? "installed" : "on" : "off",
	set: async on => { app[on ? "setAsDefaultProtocolClient" : "removeAsDefaultProtocolClient"](SCHEME, command()[0], command().slice(1)); }
};

const here = process.platform === "linux" ? linux : others;
/*
state(): "installed" if there is nothing to decide, "on" or "off".
again(): the user wanted it, but the program lies somewhere else now, as with each new AppImage.
*/
module.exports = {
	state: () => here.state(),
	async set(on) { await here.set(on); return here.state(); },
	async again() { if(await here.state() === "off") { await here.set(true); } }
};
