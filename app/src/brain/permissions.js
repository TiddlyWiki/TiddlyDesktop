/*
What the user has allowed wikis outside of their folders, for the settings: which files and folders they may show, and in which folders a wiki folder may save. And whose password
is remembered. All of it can be taken back there. The answers are in state.json, see grant(), letOut() and password() in state.js.
*/
"use strict";
const path = require("path"), {real} = require("./files"), {wikiAt} = require("./answers");

const isFolder = file => file.endsWith(path.sep);
// A folder to save in is there with the name that the wiki has for it, too, which may be that of a link. The user has seen where it really is.
const nameIn = all => folder => all.includes(real(folder)) ? real(folder) : folder;

// tell: says that something has changed. serverOf: the server of the wiki folder at this path, if it is open
module.exports = (state, tell, serverOf) => ({
	// [{wiki: its path, url: in the wiki list, if it is there, Save: folders, Show: folders, files: how many single ones, password: whether it is remembered}]
	allowed(urls) {
		const {granted, outside, passwords} = state.data, listed = new Map(urls.map(url => [(wikiAt(url) || {}).path, url]));
		return [...new Set([...Object.keys(outside), ...Object.keys(granted), ...Object.keys(passwords)])].map(wiki => {
			const show = granted[wiki] || [], save = outside[wiki] || [];
			return {wiki, url: listed.get(wiki) || "", Save: [...new Set(save.map(nameIn(save)))], Show: show.filter(isFolder), files: show.filter(file => !isFolder(file)).length, password: !!passwords[wiki]};
		});
	},
	// how: "Save" or "Show", for this folder, or "Files" for all single files, or "Password"
	"take-back": async(wiki, how, folder) => {
		const {granted, outside} = state.data, show = granted[wiki] || [], save = outside[wiki] || [], name = nameIn(save);
		if(how === "Password") { state.password(wiki, null); } else if(how === "Save") {
			const left = save.filter(one => name(one) !== folder), server = serverOf(wiki);
			state.keep("outside", wiki, left);
			if(server) { await server.takeBack(left); }
		} else { state.keep("granted", wiki, show.filter(one => how === "Files" ? isFolder(one) : one !== folder)); }
		tell("allowed");
	}
});
