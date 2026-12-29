/*
The brain of the Android app: a small Node process with the same code for saving, copying and serving wikis
as on the desktop. The Kotlin side asks it over a socket in the app's private folder; no port is opened.

Environment: TD_DATA the user's data, TD_SOCKET where to listen, TD_LANGUAGES what the user prefers, such as "de-AT,en", TD_NAME what the phone is called, TD_DOCUMENTS the folder for
documents. Leaves when its standard input closes, which
is when the app has gone, and only after the last write.
*/
"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const app = __dirname, boot = path.join(app, "tiddlywiki", "boot", "boot.js"), empty = path.join(app, "resources", "empty.html"), {TD_DATA: data, TD_SOCKET: socket, TD_LANGUAGES: wished = "en", TD_NAME: called = "Android", TD_DOCUMENTS: documents = data} = process.env;
const {State} = require("./brain/state"), saving = require("./brain/save"), {settled, ask} = require("./brain/helper"), files = require("./brain/files"), wikis = require("./brain/wikis"), {FolderServer, stopAll, release, edited} = require("./brain/folder-server"),
	{iconAt} = require("./brain/icon"), attachments = require("./brain/attachments"), languages = require("./brain/languages"), texts = require("./brain/texts"), library = require("./brain/library"), {say} = texts;

const state = new State(path.join(data, "state.json")), servers = new Map(); // window, or "backstage" -> FolderServer
// What the messages from here are in: the language of the last time, or at the very first start what the user prefers
texts.use(state.data.language || languages.speech(languages.pick(wished.split(","))));
const load = languages.loader(boot);
const tell = (event, value) => process.stdout.write("@" + JSON.stringify([event, value]) + "\n");
// The TiddlyDesktop plugin comes with the app, found the way TiddlyWiki finds any extra plugin library
library.use({ours: path.join(app, "resources", "plugins"), picked: state.data.settings.library});

// Questions to the user, by the window in which they are asked
const questions = new Map();
const reply = (window, yes) => { const done = questions.get(window); questions.delete(window); if(done) { done(yes); } };

async function serve(window, folder, network, onProblem, onOutside) {
	let server = servers.get(window);
	if(!server) { servers.set(window, server = new FolderServer(folder, {bootPath: boot, data, network, onNetworkError: onProblem, keep: window !== "backstage", languages: window === "backstage" ? wished : "",
		outside: state.data.outside[folder], onOutside})); }
	await server.start();
	return server.socket;
}

// Wikis that are open, by their window: {id, path, url, kind, guard}
const open = new Map(), answers = Object.assign(require("./brain/answers")(data, boot), require("./brain/permissions")(state, event => tell(event, ""), wiki => [...servers.values()].find(server => server.folder === wiki)), require("./brain/website")(state, require("./brain/answers").wikiAt)), keeper = require("./brain/keeper")({data, settings: () => state.data.settings, tell, saved: file => { if(devices) { devices.saved(file); } }, boot, arrived: (file, how) => tell("arrived", {path: file, pull: !!how && !how.again, restart: !!how && how.restart}), pictures: (file, places) => tell("pictures", {path: file, places})});
const wikiIn = window => { if(!open.has(window)) { throw new Error(say("Phone/Closed")); } return open.get(window); };
/*
Sync with a computer. A phone is always one of the devices around it. It is connected while the app can be seen, and the app says when that is.
Loaded once the wiki list has said which wikis there are.
*/
let devices = null, seen = true;
function syncing() {
	const options = () => state.data.settings.quicksilver;
	return devices = devices || require("./brain/devices")({data, keeper, tell, platform: "android", name: () => options().DeviceName || called, folder: () => options().SyncFolder || path.join(documents, "TiddlyDesktop")});
}
Object.assign(answers, require("./brain/newer")({program: require("./program.json"), fetch, state, tell, on: () => seen && state.data.settings.quicksilver.Newer !== "no"}).answers);
// The installation has seen to it that links from other apps open here, see the manifest
answers.outside = () => "installed";
// Other programs may write into the wikis, too
const watcher = keeper.watch(() => [...open.values()].filter(wiki => wiki.kind !== "folder").concat([...servers].filter(([window]) => window !== "backstage").map(([, server]) => ({kind: "folder", server}))));
// Copies that were left behind when Android ended the app
fs.rmSync(path.join(data, "open"), {recursive: true, force: true});

const calls = {
	inspect: ({path: target}) => ({found: files.inspect(target), exists: fs.existsSync(target), folder: fs.existsSync(target) && fs.statSync(target).isDirectory(), document: fs.existsSync(target) && files.isDocument(target)}),
	// The page of a wiki is being loaded
	loaded({window, id, path: target, url, kind, lost}) {
		if(!open.has(window)) { open.set(window, {id, path: target, url, kind}); }
		// The user has said that what is not saved may be lost
		if(lost) { keeper.drafts.keep(id, null); }
		keeper.loaded(open.get(window));
		const {guard} = open.get(window);
		if(guard && !guard.encrypted) { state.password(target, null); }
	},
	// The password of an encrypted wiki, as only Android can read it, see Fingers.kt
	password({window, path: target}) {
		const {guard} = wikiIn(window);
		return {encrypted: !!guard && guard.encrypted, sealed: state.data.passwords[target] || null};
	},
	"password-keep": ({path: target, sealed}) => { state.password(target, sealed || null); },
	// saved: true, or the reason why not, like on the desktop. taken: titles of what has come from elsewhere.
	save({window, id, path: target, url, kind, claimed}, text) {
		const wiki = open.get(window) || {id, path: target, url, kind}, saved = keeper.save(wiki, claimed, text);
		return {saved, taken: wiki.taken, encrypted: !!wiki.guard && wiki.guard.encrypted, asking: saved !== true && !!wiki.guard && !!wiki.guard.conflict};
	},
	// Has something else changed the file of this wiki? Says so once for each change.
	changed({window}) {
		const {guard} = wikiIn(window);
		if(!guard || !guard.changed()) { return false; }
		const {mtimeMs} = fs.statSync(guard.file), fresh = guard.seen !== mtimeMs;
		guard.seen = mtimeMs;
		return fresh;
	},
	decide({window, choices}) { wikiIn(window).guard.decide(choices); },
	// What a sync has brought, see bring() in care.js
	news: async({window}) => { const news = await keeper.news(wikiIn(window)); return news && {set: news.set, remove: news.remove}; },
	took: ({window}) => keeper.took(wikiIn(window)),
	beside: ({window}) => wikiIn(window).guard.keepBeside(),
	"go-back": ({window, n}) => keeper.goBack(wikiIn(window), n),
	version: ({url, n, target}) => answers["history-text"](url, n).then(text => { saving.writeWiki(target, text); }),
	closed({window, id, lost}) {
		const wiki = open.get(window);
		open.delete(window);
		if(lost) { keeper.drafts.keep(id, null); }
		if(wiki && wiki.guard) { wiki.guard.close(); }
	},
	// What the page of a wiki has not saved, and what earlier ones have left behind
	draft: ({id, some}, text) => keeper.drafts.keep(id, some ? text : null),
	drafts: ({id}) => keeper.drafts.earlier(id),
	"drafts-decided": ({id}) => keeper.drafts.decided(id),
	// Put the TiddlyWiki that comes with the app into a wiki
	update({window, id, path: target, url}) {
		const found = files.inspect(target);
		if(!found || found.kind !== "tw5") { throw new Error(say("Make/OnlyTiddlyWiki5")); }
		return keeper.update(open.get(window) || {id, path: target, url, kind: found.kind}, boot);
	},
	// Put plugins into a wiki, and take others out
	async "change-plugins"({window, id, path: target, url, add, remove}) {
		const {kind} = files.inspect(target) || {};
		if(kind !== "folder") { await keeper.plugins(open.get(window) || {id, path: target, url, kind}, {boot, add, remove}); return; }
		await release(target);
		await ask("plugins-in-folder", {folder: target, boot, add, remove});
		// It has read its plugins when it started
		await calls["stop-folder"]({window});
		edited(target);
	},
	// A new wiki from an edition
	edition: ({edition, dest, folder}) => folder ? ask("folder-from", {edition, dest}) : ask("to-file", {folder: edition, dest, boot}),
	// A file becomes a folder, or the other way round
	"website-take": ({url}, part) => answers["website-take"](url, JSON.parse(part)),
	convert: ({path: target, dest, folder}) => folder ? ask("to-file", {folder: target, dest, boot}) : ask("to-folder", {file: target, dest, boot}),
	answer({name, args}) {
		const known = Object.hasOwn(answers, name) ? answers[name] : devices && Object.hasOwn(devices.answers, name) && devices.answers[name];
		if(!known) { throw new Error("Nobody knows how to answer " + name); }
		return known(...args);
	},
	// The wikis in the list, each time it has changed
	wikis({list}) {
		const first = !devices;
		syncing().wikis(list);
		if(first && seen) { devices.start(); }
	},
	// Can the app be seen?
	seen({yes}) {
		if(seen === yes) { return; }
		seen = yes;
		if(yes) { watcher.go(); } else { watcher.pause(); }
		if(devices) { if(yes) { devices.start(); } else { devices.pause(); } }
	},
	create: ({path: target, kind}) => wikis.create(target, kind, empty),
	// `text` is what the app has found at a web address, nothing if it could not be reached
	copy: ({source, dest, open}, text) => wikis.copy(source, dest, {empty, version: require("./tiddlywiki/package.json").version, backupPath: state.data.settings.backupPath,
		isOpen: p => open.includes(p), fetch: async() => { if(!text) { throw new Error(say("Copy/NotReached", source)); } return {ok: true, text: async() => text}; }}),
	backstage: () => serve("backstage", wikis.backstageFolder(data, ["tiddlywiki/tiddlyweb", "tiddlywiki/filesystem"]), null, () => {}),
	folder({window, path: folder, url, title}) {
		let network = null;
		const problem = message => tell("network-problem", {title, message});
		try { network = wikis.networkOf(folder, state.data.settings.network[url]); } catch(e) { problem(e.message); }
		return serve(window, folder, network, problem, async(folders, names, needed) => {
			reply(window, false);
			const yes = await new Promise(done => { questions.set(window, done); tell("save-outside", {window, path: folder, text: needed ? say("Wiki/NoSaveOutside", folders.join(", ")) : folders.join("\n") + "\n\n" + say("Wiki/SaveOutsideHint")}); });
			if(yes) { state.letOut(folder, names.concat(folders)); tell("allowed", ""); }
			return yes;
		});
	},
	"save-outside": ({window, yes}) => { reply(window, yes); },
	// The next request starts it again
	"restart-folder": ({window}) => { const server = servers.get(window); return server && server.stop().then(() => null); },
	async "stop-folder"({window}) {
		const server = servers.get(window);
		servers.delete(window);
		reply(window, false);
		if(server) { await server.stop(); }
	},
	icon: (wiki, address) => { tell("wiki-favicon", Object.assign({url: wiki.url}, iconAt(state, wiki, address))); },
	"may-show": ({wiki, file}) => wikis.mayShow(state, wiki, path.resolve(file)),
	grant: ({wiki, target}) => { if(!files.contains(path.dirname(wiki), target)) { state.grant(wiki, target); tell("allowed", ""); } },
	// A file that somebody brings into a wiki folder
	attach: ({wiki, file}) => attachments.take(wiki, file),
	backups({path: file}) {
		const folder = saving.backupFolder(file, state.data.settings.backupPath);
		fs.mkdirSync(folder, {recursive: true});
		return folder;
	},
	// The page of the backstage wiki needs another language, see speak.js
	"a-language": ({name, whole}) => load(name, whole),
	// It speaks another one now, or has just started
	language(none, text) {
		const {tag, direction, texts: own} = texts.use(JSON.parse(text));
		state.set("language", {tag, direction, texts: own});
	},
	state({section, value}) {
		state.set(section, value);
		if(section === "settings" && library.use({picked: value.library})) { tell("library", ""); }
	},
	flush: () => { state.flush(); }
};

http.createServer(async(request, response) => {
	const chunks = [];
	for await (const chunk of request) { chunks.push(chunk); }
	let answer;
	try {
		const name = request.url.slice(1);
		if(!Object.hasOwn(calls, name)) { throw new Error("No such call: " + name); }
		const result = await calls[name](JSON.parse(decodeURIComponent(request.headers["x-args"] || "{}")), Buffer.concat(chunks).toString("utf8"));
		answer = {result: result === undefined ? null : result};
	} catch(e) {
		answer = {error: e.message || String(e)};
	}
	response.setHeader("content-type", "application/json");
	response.end(JSON.stringify(answer));
}).listen(socket, () => tell("ready", process.version));

process.stdin.resume();
process.stdin.on("end", async() => {
	state.flush();
	await Promise.all([stopAll(), devices && Promise.race([devices.close(), new Promise(done => setTimeout(done, 3000))])]);
	await Promise.all([settled(), keeper.drafts.settled()]);
	process.exit(0);
});
