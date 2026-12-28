/*
Fetches the real, historical TiddlyWiki files the tests open and save. Pinned by checksum.
*/
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), dir = path.join(__dirname, "fixtures");
const FILES = {
	"classic-2.10.2.html": ["https://classic.tiddlywiki.com/empty.html", "88e7996916d79acd44b81e39e5224668df1d56de7cc1edfa19ad9d1b5a212c50"],
	"classic-2.3.0.html": ["https://classic.tiddlywiki.com/archive/empty.2.3.0.html", "68330687ffd8d8d4630ef8ac88488315afa72187e30b56a88b61d2dc45d38c95"],
	"classic-2.4.1.html": ["https://classic.tiddlywiki.com/archive/empty.2.4.1.html", "cbc4c47d7a778b48450146a5c8f517be871e9895fe2a1e139bd4f643e69e95e1"],
	"classic-2.6.5.html": ["https://classic.tiddlywiki.com/archive/empty.2.6.5.html", "88c9ee1890778a516267dd577c4407ffef37d465743718213baed73f8ad25ba3"],
	"tw5-5.1.0.html": ["https://tiddlywiki.com/archive/empty/Empty-TiddlyWiki-5.1.0.html", "a9979667cda266d485b9ad65208a59d3cd7ec88b9f931a4fd9b39b804fd118e2"],
	"tw5-5.1.11.html": ["https://tiddlywiki.com/archive/empty/Empty-TiddlyWiki-5.1.11.html", "dc2e672795b066fe34615a6337bd84c86e757deaab2bc138440df514d9266d66"],
	"tw5-5.1.17.html": ["https://tiddlywiki.com/archive/empty/Empty-TiddlyWiki-5.1.17.html", "183518021d457f1b69ec0631d722bd6b1b19e8d7f6b153d685d96373037dfd85"],
	"tw5-5.1.22.html": ["https://tiddlywiki.com/archive/empty/Empty-TiddlyWiki-5.1.22.html", "85d17f8d9608dfda3e2b07b86f17f812996549ee60a6e1377df3cf74d4509c08"],
	"tw5-5.1.23.html": ["https://tiddlywiki.com/archive/empty/Empty-TiddlyWiki-5.1.23.html", "cb06a904fae4c948c49f30da6e0da63a57ad2b61c82dad36cfbb8036afc70270"],
	"tw5-5.2.7.html": ["https://tiddlywiki.com/archive/empty/Empty-TiddlyWiki-5.2.7.html", "dba682818358961b5395cac025e0f6afc3281b5aecd0c963145ab19f94bfaace"],
	"tw5-5.3.6.html": ["https://tiddlywiki.com/archive/empty/Empty-TiddlyWiki-5.3.6.html", "afaa2199a9870d67016c4db4576892e295fcac437e9853430b6ae34f7a44ebad"]
};
const good = (file, sum) => fs.existsSync(file) && crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") === sum;

module.exports = async() => {
	fs.mkdirSync(dir, {recursive: true});
	await Promise.all(Object.entries(FILES).map(async([name, [url, sum]]) => {
		const file = path.join(dir, name);
		if(good(file, sum)) { return; }
		const response = await fetch(url);
		if(!response.ok) { throw new Error(url + ": " + response.status); }
		// Others may run tests at the same time, and must never see half a file
		const fresh = file + "." + process.pid;
		fs.writeFileSync(fresh, Buffer.from(await response.arrayBuffer()));
		const right = good(fresh, sum);
		if(right) { fs.renameSync(fresh, file); } else { fs.unlinkSync(fresh); }
		if(!right) { throw new Error(url + " is not the file the tests were written for"); }
	}));
	return dir;
};
