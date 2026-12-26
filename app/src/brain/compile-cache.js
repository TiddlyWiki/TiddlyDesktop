/*
TiddlyWiki compiles about 300 small programs each time it starts. V8 can keep what it has compiled, but only if whoever
runs the program hands it back, so this stands between TiddlyWiki and Node's vm module. TiddlyWiki itself is unmodified.

The wikis' servers only read the cache. A folder wiki can bring code of its own, and if that could write here, it
would run in every other wiki. So the cache is made once, by a process that boots an empty wiki and nothing else.
*/
"use strict";
const vm = require("vm"), fs = require("fs"), crypto = require("crypto");
// V8 only compares the length of the program, which is not enough to know that it is the same
const sum = code => crypto.createHash("sha1").update(code).digest("base64");

function install(file) {
	const known = new Map(), scripts = new Map();
	try {
		const bytes = fs.readFileSync(file), end = bytes.indexOf(10);
		let at = end + 1;
		for(const [key, length] of JSON.parse(bytes.subarray(0, end))) { known.set(key, bytes.subarray(at, at += length)); }
	} catch(e) { /* there is none yet: everything is compiled as usual */ }
	const compile = (code, options) => {
		const filename = typeof options === "string" ? options : options && options.filename, key = sum(code), script = new vm.Script(code, {filename, cachedData: known.get(key)});
		scripts.set(key, script);
		return script;
	};
	vm.runInContext = (code, context, options) => compile(code, options).runInContext(context);
	vm.runInThisContext = (code, options) => compile(code, options).runInThisContext();
	return {
		used: () => [...scripts.values()].filter(s => s.cachedDataRejected === false).length,
		write(file) {
			const list = [...scripts].map(([key, script]) => [key, script.createCachedData()]);
			fs.writeFileSync(file + ".new", Buffer.concat([Buffer.from(JSON.stringify(list.map(([key, data]) => [key, data.length])) + "\n"), ...list.map(([, data]) => data)]));
			fs.renameSync(file + ".new", file);
			return list.length;
		}
	};
}

module.exports = {install};
