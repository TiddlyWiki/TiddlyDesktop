/*
Writes a wiki as a website into a folder: pages, a style sheet and pictures that every web server can have, without TiddlyWiki or any other program in them. What is in them comes from the page of
the wiki, see shim/publish.js. The folder can be uploaded as it is.

The folder is ours alone, which a small file in it says. So a page that is not there any more can be taken away the next time, and all others keep their addresses. Only what has changed is written,
for those who upload with a program that looks at the time of a file.
*/
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), attachments = require("./attachments"), {tidy, contains, real} = require("./files"), {say} = require("./texts");
const NOTE = "tiddlydesktop-website.json";

const noteIn = folder => { try { const note = JSON.parse(fs.readFileSync(path.join(folder, NOTE), "utf8")); return note && note.pages && Array.isArray(note.files) ? note : null; } catch(e) { return null; } };
// Any other error is for the user to know
const isFree = folder => { try { return !fs.readdirSync(folder).length; } catch(e) { if(e.code === "ENOENT") { return true; } throw e; } };
// The names come from the page of a wiki, and that may be anybody's
const isName = name => typeof name === "string" && name.length < 300 && !/[/\\:*?"<>|\u0000-\u001f]|^\.|[. ]$/.test(name.replace(/^files\//, ""));

/*
Which folder it is to be when the user has chosen this one: the folder itself if it is empty, or has this website in it already. Otherwise a new one in it, or beside it if it is another website.
Never one in a wiki folder, whose server would take the pages for tiddlers. isOurs(note): is that a website of this wiki?
*/
function folderFor(wiki, chosen, isOurs) {
	const mine = folder => { const note = noteIn(folder); return !!note && isOurs(note); }, inWiki = wiki.kind === "folder" && contains(real(wiki.path), real(chosen));
	if(!inWiki && (isFree(chosen) || mine(chosen))) { return chosen; }
	const above = inWiki ? path.dirname(wiki.path) : noteIn(chosen) ? path.dirname(chosen) : chosen, name = path.basename(wiki.path).replace(/\.(?:html?|hta|twd?)$/i, "") + " website";
	for(let i = 1; ; i++) {
		const folder = path.join(above, i === 1 ? name : name + " " + i);
		if(isFree(folder) || mine(folder)) { return folder; }
	}
}

// One website while it is being made
class Making {
	constructor(wiki, folder, note, id) {
		Object.assign(this, {wiki, folder, before: note, now: {id, wiki: path.basename(wiki.path), pages: {}, files: []}, places: [], left: [], written: new Set(), changed: 0, count: 0, root: attachments.rootOf(wiki.path, wiki.kind)});
	}
	async write(name, bytes) {
		if(!isName(name)) { throw new Error("This is no name for a file: " + name); }
		const file = path.join(this.folder, ...name.split("/"));
		this.now.files.push(name);
		this.written.add(name.toLowerCase());
		const old = await fs.promises.readFile(file).catch(() => null);
		if(old && old.equals(bytes)) { return; }
		await fs.promises.mkdir(path.dirname(file), {recursive: true});
		await fs.promises.writeFile(file, bytes);
		this.changed++;
	}
	// A file beside the wiki, if it may come along. Two of the same name from different folders get different ones.
	async bring(address) {
		const place = attachments.placeOf(address, this.wiki.kind), found = place && await attachments.find(this.root, place);
		if(!found) { this.left.push(address); return null; }
		const {name, ext} = path.posix.parse(place), clean = (name.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^[-.]+/, "") || "file").slice(0, 80);
		let way = "files/" + clean + ext.toLowerCase();
		for(let i = 2; this.written.has(way.toLowerCase()); i++) { way = "files/" + clean + "-" + i + ext.toLowerCase(); }
		await this.write(way, await fs.promises.readFile(found.file));
		return encodeURI(way);
	}
	note(note) { return fs.promises.writeFile(path.join(this.folder, NOTE), JSON.stringify(note)); }
	// What the page has made since the last time. Returns how many pages there are by now.
	async take({pages, files, places}) {
		if(!this.begun) {
			this.begun = true;
			await fs.promises.mkdir(this.folder, {recursive: true});
			// From the beginning, or a folder that is only half written would be a strange one the next time
			if(!this.before) { await this.note(this.now); }
		}
		for(const {name, base64} of files) { await this.write(name, Buffer.from(base64, "base64")); }
		for(const address of places) { this.places.push(await this.bring(address)); }
		for(const {title, name, html} of pages) {
			// Of what did not come along, a picture would be an empty frame, and a link would lead nowhere
			const text = html.replace(/<img(?: [^\s=">]+(?:="[^"]*")?)*>/g, all => { const [, n] = / src="td-place:(\d+)"/.exec(all) || []; return n && !this.places[n] ? "" : all; }).replace(/ (?:src|href|xlink:href|poster|data|background)="td-place:(\d+)"/g, (all, n) => this.places[n] ? all.replace(/td-place:\d+/, () => this.places[n]) : "");
			await this.write(name, Buffer.from(text));
			if(title && name !== "contents.html") { this.now.pages[title] = name.replace(/\.html$/, ""); this.count++; }
		}
		return this.count;
	}
	async end() {
		for(const name of this.before ? this.before.files : []) { if(isName(name) && !this.written.has(name.toLowerCase())) { tidy(path.join(this.folder, ...name.split("/"))); this.changed++; } }
		await this.note(this.now);
		return {folder: this.folder, pages: this.count, changed: this.changed, left: this.left};
	}
}

/*
What the wiki list can ask, on the desktop and on Android. wikiAt: see answers.js. In state.json, `websites` has {folder, tag, id} for each wiki that has one.
*/
module.exports = (state, wikiAt) => {
	const making = new Map(), of = url => { const {path: file, kind} = wikiAt(url); return {path: file, kind}; };
	return {
		// [{folder, tag} | null]
		websites: urls => urls.map(url => { const site = state.data.websites[(wikiAt(url) || {}).path]; return site ? {folder: site.folder, tag: site.tag} : null; }),
		// chosen: a folder, or "" for the one that it has, and the first time one beside the wiki. Returns what to tell the page of the wiki.
		"website-start"(url, chosen, tag) {
			const wiki = of(url), sites = state.data.websites, mine = sites[wiki.path] || {}, others = new Set(Object.keys(sites).filter(p => p !== wiki.path && fs.existsSync(p)).map(p => sites[p].id));
			// Moved together with its wiki, or made on another device: nobody else here has it, and it says that it is of a wiki with this name
			const isOurs = note => note.id === mine.id || (!others.has(note.id) && note.wiki === path.basename(wiki.path));
			const folder = folderFor(wiki, chosen || mine.folder || path.dirname(wiki.path), isOurs), note = noteIn(folder), id = (note || mine).id || crypto.randomBytes(8).toString("hex");
			making.set(url, {tag, id, job: new Making(wiki, folder, note, id)});
			return {tag, names: note ? note.pages : {}};
		},
		"website-take": (url, part) => making.get(url).job.take(part),
		// all: how many pages there should be. With fewer, those that are missing would be taken away from the website.
		async "website-end"(url, all) {
			const {tag, id, job} = making.get(url);
			making.delete(url);
			if(job.count !== all) { throw new Error(say("Website/Interrupted")); }
			const made = await job.end();
			state.set("websites", Object.assign({}, state.data.websites, {[job.wiki.path]: {folder: job.folder, tag, id}}));
			return made;
		}
	};
};
