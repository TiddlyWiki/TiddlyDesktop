// The install.sh of the tar.gz, with a small stand-in for the program and a home folder of its own. Beside the other tests, only on Linux.
"use strict";
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), {spawnSync, spawn} = require("child_process"), build = require("../scripts/tar");
const NAME = "tiddlydesktop-quicksilver", root = fs.mkdtempSync(path.join(os.tmpdir(), "td-installer-")), home = path.join(root, "home of ü"), tools = path.join(root, "tools");
const share = path.join(home, ".local", "share"), installed = path.join(share, NAME), entry = path.join(share, "applications", NAME + ".desktop"), link = path.join(home, ".local", "bin", NAME), settings = path.join(home, ".config", "TiddlyDesktop-Quicksilver", "state.json");
const has = (...parts) => fs.existsSync(path.join(...parts)), read = (...parts) => fs.readFileSync(path.join(...parts), "utf8"), write = (file, text, mode) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, text, {mode}); };

// What comes out of the tar.gz. extra: a file that only this version has
function unpacked(name, extra) {
	const out = path.join(root, name + " out"), from = path.join(out, "linux-unpacked"), to = path.join(root, name);
	for(const file of ["chrome-sandbox", "libffmpeg.so", "resources/version", "locales/en-US.pak", extra]) { write(path.join(from, file), name); }
	write(path.join(from, "resources", "app.asar", "src", "firewall.js"), "echo \"$1\" >> \"$ASKED\"; echo \"$FIREWALL\"\n"); // the program is a shell here
	fs.copyFileSync(fs.realpathSync("/bin/sh"), path.join(from, NAME)); // something that runs under this name
	const [file] = build({outDir: out, platformToTargets: new Map([[{nodeName: "linux"}, null]])});
	fs.mkdirSync(to);
	assert.equal(spawnSync("tar", ["-xzf", file, "-C", to, "--strip-components=1"]).status, 0);
	// Whether this system allows a sandbox is not what this is about
	write(path.join(to, NAME), "#!/bin/sh\n[ \"$1\" = --can-sandbox ] && exit ${NO_SANDBOX:-0}\necho \"$0\" >> \"$STARTED\"\n", 0o755);
	return to;
}
const env = {PATH: tools + ":" + process.env.PATH, HOME: home, STARTED: path.join(root, "started"), SUDO: path.join(root, "sudo"), ASKED: path.join(root, "asked"), FIREWALL: "port 21234"};
const run = (folder, args, more) => { const {status, stdout, stderr} = spawnSync(path.join(folder, "install.sh"), args, {env: Object.assign({}, env, more), encoding: "utf8", input: ""}); return {status, text: stdout + stderr}; };
// In a terminal. What is asked waits for its answer
const typed = (folder, answers, more) => new Promise(done => {
	const child = spawn("script", ["-qec", "'" + path.join(folder, "install.sh") + "'", "/dev/null"], {env: Object.assign({}, env, more), detached: true}), left = [...answers];
	let text = "", seen = 0;
	const timer = setTimeout(() => { process.kill(-child.pid); }, 15000);
	child.stdout.on("data", d => {
		text += d;
		if(left.length && /(?:\[[^\]\n]*\]:?|Enter\.) $/.test(text.slice(seen))) { seen = text.length; const answer = left.shift(); child.stdin.write((typeof answer === "function" ? answer() : answer) + "\n"); }
	});
	child.on("close", status => { clearTimeout(timer); done({status, text: text.replace(/\r/g, ""), left}); });
});

(async() => {
	try {
		fs.mkdirSync(home, {recursive: true});
		write(path.join(tools, "sudo"), "#!/bin/sh\necho \"$@\" >> \"$SUDO\"\n", 0o755);
		write(path.join(tools, "findmnt"), "#!/bin/sh\necho \"rw,${MOUNTED:-relatime}\"\n", 0o755);
		const one = unpacked("one", "only-one.so"), two = unpacked("two", "only-two.so"), quoted = "\"" + installed + "/" + NAME + "\"";
		assert(has(one, "icon.png") && read(one, "resources/program-files.txt").split("\n").includes("install.sh"));
		write(settings, "mine");

		// Without a terminal it does nothing by itself
		let r = run(one, []);
		assert(r.status === 2 && /--portable \[folder\]/.test(r.text) && !has(installed), r.text);

		// Installed
		write(path.join(one, "my wiki.html"), "wiki");
		r = run(one, ["--install"]);
		assert(r.status === 0 && has(installed, NAME + ".bin") && has(installed, "resources", "version") && has(installed, "only-one.so") && !has(installed, "data"), r.text);
		assert(!has(installed, "my wiki.html") && has(one, "my wiki.html"), "only the program goes there");
		assert.equal(fs.readlinkSync(link), path.join(installed, NAME));
		assert(read(entry).includes("\nExec=" + quoted + " %U\n") && read(entry).includes("\nIcon=" + installed + "/icon.png\n") && !/^\t/m.test(read(entry)), read(entry));
		if(!spawnSync("desktop-file-validate", ["--version"]).error) { r = spawnSync("desktop-file-validate", [entry], {encoding: "utf8"}); assert.equal(r.status, 0, r.stdout + r.stderr); }

		// A newer one takes its place, but not that of what is not the program's, and not while it runs
		write(path.join(installed, "notes.txt"), "mine");
		const running = spawn(path.join(installed, NAME + ".bin"), ["-c", "read x"]);
		await new Promise(done => setTimeout(done, 200));
		r = run(two, ["--install"]);
		assert(r.status === 1 && /is running/.test(r.text) && read(installed, "resources/version") === "one", r.text);
		r = await typed(two, ["1", "", () => { running.kill(); return ""; }, "n"]); // Enter too early, then once it has ended, and "n" for the start
		assert(/is running from/.test(r.text) && read(installed, "resources/version") === "two" && has(installed, "only-two.so") && !has(installed, "only-one.so") && read(installed, "notes.txt") === "mine", r.text);
		assert(!has(installed, ".new-program") && !has(installed, ".program-files"));

		// The sandbox: only if the user says yes
		r = run(two, ["--install"], {NO_SANDBOX: "1"});
		assert(r.status === 0 && /only allows it after/.test(r.text) === !/\s/.test(installed) && !has(env.SUDO), r.text);
		const plain = path.join(root, "plain", "place");
		r = run(two, ["--portable", plain], {NO_SANDBOX: "1"});
		assert(r.status === 0 && r.text.includes("\n  sudo chown root '" + plain + "/chrome-sandbox' && sudo chmod 4755 '" + plain + "/chrome-sandbox'\n") && !has(env.SUDO), r.text);
		r = run(two, ["--portable", plain], {NO_SANDBOX: "1", MOUNTED: "nosuid"});
		assert(r.status === 0 && /does not allow the sandbox/.test(r.text) && !/chown/.test(r.text), "a stick can hold no helper");
		r = await typed(two, ["2", plain, "y", "n", "n"], {NO_SANDBOX: "1"});
		assert.equal(read(env.SUDO), "chown root " + plain + "/chrome-sandbox\nchmod 4755 " + plain + "/chrome-sandbox\n", r.text);

		// The firewall: what it is asked, and only if the user says yes
		fs.rmSync(env.SUDO);
		const rule = "from 10.1.0.0/16 to any port 21234", ufw = "name ufw\nport 21234\nnetwork 10.1.0.0/16\nopen sudo ufw allow " + rule + "\nclose sudo ufw delete allow " + rule, QUESTION = /set up your firewall for the sync\?/;
		r = await typed(two, ["1", "", "maybe", "n", "n"], {FIREWALL: ufw});
		assert(r.text.split(QUESTION).length === 4 && r.text.includes("\n  sudo ufw allow " + rule + "\n") && !has(env.SUDO) && !has(installed, ".firewall") && /is installed/.test(r.text), r.text);
		assert.equal(read(env.ASKED).trim().split("\n").pop(), path.dirname(settings));
		r = await typed(two, ["1", "yes", "n"], {FIREWALL: ufw});
		assert(read(env.SUDO) === "ufw allow " + rule + "\n" && /lets the sync through now/.test(r.text) && read(installed, ".firewall") === "sudo ufw delete allow " + rule + "\n", r.text);
		r = await typed(two, ["1", "n"], {FIREWALL: ufw});
		assert(!QUESTION.test(r.text) && /through already/.test(r.text) && read(env.SUDO) === "ufw allow " + rule + "\n", r.text);
		r = await typed(two, ["1", "n", "n"], {FIREWALL: ufw.replace(/21234/g, "21235")});
		assert(QUESTION.test(r.text), "another port is not open yet");
		for(const [firewall, says] of [["port 21234", /No firewall is active/], ["name other\nport 21234\nnetwork 10.1.0.0/16\nnetwork 10.2.0.0/16", /let port 21234 through, for TCP and UDP, from 10.1.0.0\/16 10.2.0.0\/16\./], ["name ufw\nport 21234", /in no network now/], ["", /could not be found out/]]) {
			r = run(installed, ["--firewall"], {FIREWALL: firewall});
			assert(says.test(r.text) && r.status === (firewall ? 0 : 1), r.text);
		}
		// Nobody is asked where there is no terminal
		r = run(two, ["--install"], {FIREWALL: ufw.replace(/21234/g, "21235")});
		assert(r.status === 0 && !/firewall/.test(r.text), r.text);
		r = run(installed, ["--remove"]);
		assert(r.status === 0 && r.text.includes("\n  sudo ufw delete allow " + rule + "\n") && read(env.SUDO) === "ufw allow " + rule + "\n" && fs.readdirSync(installed).join() === "notes.txt", r.text);
		fs.rmSync(path.join(installed, "notes.txt"));
		await typed(two, ["1", "y", "n"], {FIREWALL: ufw});
		write(path.join(installed, "notes.txt"), "mine");
		fs.rmSync(env.SUDO);
		r = await typed(two, ["3", "y"], {FIREWALL: ufw});
		assert(read(env.SUDO) === "ufw delete allow " + rule + "\n" && /has been removed/.test(r.text), r.text);
		fs.rmSync(path.join(installed, "notes.txt"));
		assert.equal(run(two, ["--install"]).status, 0);
		write(path.join(installed, "notes.txt"), "mine");

		// Portable: here, or in another folder, where it also takes the place of an older one
		const menu = path.join(share, "applications", NAME + "-portable.desktop"), valid = file => { const r = spawnSync("desktop-file-validate", [file], {encoding: "utf8"}); assert(r.error || r.status === 0, r.stdout + r.stderr); };
		assert(!has(menu), "nobody has wanted one yet");
		r = await typed(one, ["2", "", "y", "y"]);
		assert(read(menu).includes("\nName=TiddlyDesktop Quicksilver (portable)\nTryExec=" + one + "/" + NAME + "\nExec=" + one + "/" + NAME + " %U\n") && read(menu).includes("\nMimeType=text/html;\n"), read(menu));
		valid(menu);
		assert.equal(read(env.ASKED).trim().split("\n").pop(), path.join(one, "data"));
		assert(has(one, "data") && /is portable now/.test(r.text) && read(one, "my wiki.html") === "wiki", r.text);
		for(let i = 0; i < 40 && !has(env.STARTED); i++) { await new Promise(done => setTimeout(done, 50)); }
		assert.equal(read(env.STARTED), path.join(one, NAME) + "\n");
		write(path.join(one, "data", "state.json"), "portable");
		write(path.join(two, "my wiki.html"), "another one");
		r = await typed(two, ["2", one, "n", "n"]);
		assert(!has(menu) && /that was there is gone/.test(r.text), r.text);
		assert(read(one, "resources/version") === "two" && !has(one, "only-one.so") && read(one, "data/state.json") === "portable" && read(one, "my wiki.html") === "wiki", r.text);
		assert(!has(two, "data"));
		const full = path.join(home, "Documents");
		write(path.join(full, "letter.txt"), "mine");
		r = run(two, ["--portable", full]);
		assert(r.status === 1 && /other things/.test(r.text) && fs.readdirSync(full).join() === "letter.txt", r.text);
		assert(run(two, ["--portable", installed]).status === 1 && !has(installed, "data"));
		fs.renameSync(entry, entry + ".away");
		r = await typed(two, ["2", "~/sub/TD", "y", "n"]);
		fs.renameSync(entry + ".away", entry);
		assert(has(home, "sub/TD/data") && has(home, "sub/TD", NAME), r.text);
		assert(read(menu).includes("\nTryExec=" + home + "/sub/TD/" + NAME + "\nExec=\"" + home + "/sub/TD/" + NAME + "\" %U\n") && /x-scheme-handler/.test(read(menu)), read(menu));
		valid(menu);
		// Not that of another folder
		r = await typed(two, ["2", one, "n", "n"]);
		assert(has(menu) && !/is gone/.test(r.text), r.text);
		// The settings of a portable one are not the business of an installed one
		assert(run(one, ["--install"]).status === 0 && !has(installed, "data"));

		// What is somebody else's under our names stays
		assert.equal(run(two, ["--remove"]).status, 0);
		assert(!has(entry) && has(menu) && !fs.existsSync(link) && fs.readdirSync(installed).join() === "notes.txt" && read(settings) === "mine", fs.readdirSync(installed).join());
		r = run(two, ["--install"]);
		assert(r.status === 1 && /something else/.test(r.text) && fs.readdirSync(installed).join() === "notes.txt", r.text);
		fs.rmSync(installed, {recursive: true});
		write(link, "another program");
		r = run(two, ["--install"]);
		assert(r.status === 0 && /leads to something else/.test(r.text) && read(link) === "another program", r.text);
		// The installed one can only be removed
		r = await typed(installed, ["n"]);
		assert(/Remove it\?/.test(r.text) && has(installed, NAME), r.text);
		r = await typed(installed, ["y"]);
		assert(!has(installed) && !has(entry) && read(link) === "another program" && read(settings) === "mine", r.text);
		r = await typed(two, ["q"]);
		assert(/Nothing has changed/.test(r.text) && !/Remove/.test(r.text) && !has(installed), r.text);
		console.log("install.sh passed");
	} finally {
		fs.rmSync(root, {recursive: true, force: true});
	}
})().catch(e => { console.error(e); process.exit(1); });
