/*
Fetches Node for Android as built by the Termux project, and turns it into libraries an app may carry.

Android runs programs only from an app's library folder, and packages only files named lib*.so. So node becomes
libnode.so, and the names its libraries know each other by lose their version: libcrypto.so.4 -> libcrypto.so.
The names are shortened inside the files, along with the search path, which becomes "next to me". That way
the phone needs no symlinks and no LD_LIBRARY_PATH.
*/
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), {execFileSync} = require("child_process");
const REPO = "https://packages.termux.dev/apt/termux-main/", ABIS = {"arm64-v8a": "aarch64", "x86_64": "x86_64"},
	PACKAGES = ["nodejs-lts", "openssl", "c-ares", "libicu", "libsqlite", "zlib", "libc++"],
	TESTED = {"nodejs-lts": "24.24.0-1"}, // Termux keeps only its newest build, so this can only warn
	LIBS = ["libz.so", "libcares.so", "libsqlite3.so", "libcrypto.so", "libssl.so", "libicui18n.so", "libicuuc.so", "libicudata.so", "libc++_shared.so"];

async function get(url) {
	const response = await fetch(url);
	if(!response.ok) { throw new Error(url + ": " + response.status); }
	return Buffer.from(await response.arrayBuffer());
}

// Shorten NUL-terminated strings in place. Only ever shorter, so nothing in the file moves.
function rename(elf, pairs) {
	for(const [from, to] of pairs) {
		const old = Buffer.from("\0" + from + "\0", "latin1"), fresh = Buffer.alloc(old.length);
		fresh.write("\0" + to, "latin1");
		if(to.length > from.length) { throw new Error("Cannot lengthen " + from); }
		for(let i = elf.indexOf(old); i >= 0; i = elf.indexOf(old, i + 1)) { fresh.copy(elf, i); }
	}
	return elf;
}

async function runtime(out, cache) {
	for(const [abi, arch] of Object.entries(ABIS)) {
		const target = path.join(out, abi), work = path.join(cache, arch);
		if(fs.existsSync(path.join(target, "libnode.so"))) { continue; }
		fs.rmSync(work, {recursive: true, force: true});
		fs.mkdirSync(work, {recursive: true});
		const index = (await get(REPO + "dists/stable/main/binary-" + arch + "/Packages")).toString("utf8").split("\n\n")
			.map(block => Object.fromEntries(block.split("\n").filter(l => /^\S+: /.test(l)).map(l => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 2)])));
		await Promise.all(PACKAGES.map(async name => {
			const p = index.find(x => x.Package === name), deb = await get(REPO + p.Filename), file = path.join(work, name + ".deb");
			if(crypto.createHash("sha256").update(deb).digest("hex") !== p.SHA256) { throw new Error("Damaged download: " + p.Filename); }
			if(TESTED[name] && TESTED[name] !== p.Version) { console.warn("Note: " + name + " is now " + p.Version + ", tested was " + TESTED[name]); }
			fs.writeFileSync(file, deb);
			execFileSync("sh", ["-c", "ar p \"$1\" data.tar.xz | tar -xJ -C \"$2\"", "sh", file, work]);
		}));
		const usr = path.join(work, "data/data/com.termux/files/usr"), files = LIBS.map(l => [l, fs.realpathSync(path.join(usr, "lib", l))]).concat([["libnode.so", path.join(usr, "bin", "node")]]);
		// Every versioned name in use, taken from the links beside the libraries
		const names = fs.readdirSync(path.join(usr, "lib")).filter(n => LIBS.some(l => n.startsWith(l + "."))).map(n => [n, n.slice(0, n.indexOf(".so") + 3)]);
		names.push(["/data/data/com.termux/files/usr/lib", "$ORIGIN"]);
		fs.mkdirSync(target, {recursive: true});
		for(const [name, from] of files) { fs.writeFileSync(path.join(target, name), rename(fs.readFileSync(from), names)); }
		console.log("Node for " + abi + " is ready");
	}
}

module.exports = {runtime};
if(require.main === module) { runtime(...process.argv.slice(2).map(p => path.resolve(p))).catch(e => { console.error(e.message); process.exit(1); }); }
