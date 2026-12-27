/*
The languages that come with the app: those of TiddlyWiki, and the texts of TiddlyDesktop in them, which scripts/prepare.js has
collected from /translations. See speak.js for how the backstage wiki uses them.
*/
"use strict";
const fs = require("fs"), path = require("path"), {ENGLISH} = require("./speak");
// On a phone, the brain is one folder further up. A server that may read only some folders, see foreign.js, gets an error for the place that it is not in.
const FOLDER = [path.join(__dirname, "..", "..", "resources"), path.join(__dirname, "..", "resources")].map(p => path.join(p, "languages")).find(p => { try { return fs.existsSync(p); } catch(e) { return false; } });

const read = name => { try { return JSON.parse(fs.readFileSync(path.join(FOLDER, name + ".json"), "utf8")); } catch(e) { return null; } };
let all = null;
const list = () => all || (all = read("list") || []);
// The texts of TiddlyDesktop in a language {key: text}, or none
const own = name => /^\w+(?:-\w+)*$/.test(name) && read(name) || {};
// The same for somebody who is not the backstage wiki: {tag, direction, texts}, with those of the languages it builds on
function speech(name) {
	const texts = {}, seen = new Set(), fields = list().find(f => f.name === name) || {name: ENGLISH};
	(function collect(field) {
		if(!field || seen.has(field)) { return; }
		seen.add(field);
		for(const title of (field.dependents || "").match(/[^\s[\]]+/g) || []) { collect(list().find(f => f.title === title)); }
		Object.assign(texts, own(field.name));
	})(fields);
	return {tag: fields.name, direction: fields["text-direction"] === "rtl" ? "rtl" : "ltr", texts};
}

// For speak.js. `$tw` reads a plugin from its folder. On a phone they are packed, and it is not needed.
const loader = (boot, $tw) => (name, whole) => {
	const fields = list().find(f => f.name === name), folder = path.resolve(path.dirname(boot), "..", "languages", name);
	if(!fields || !whole) { return {plugin: null, own: fields ? own(name) : {}}; }
	const {tiddlers} = JSON.parse(fs.readFileSync(path.join(folder, "plugin.info"), "utf8"));
	return {plugin: Object.assign({}, fields, {text: tiddlers ? JSON.stringify({tiddlers}) : $tw.loadPluginFolder(folder).text}), own: own(name)};
};

/*
The best of our languages for somebody who prefers these, in this order: tags such as "de-AT", "zh-Hant-TW" or "fr". The same
language from another country is better than the next one on the list.
*/
const HOME = {en: ENGLISH, de: "de-DE", pt: "pt-PT", zh: "zh-Hans"}, SCRIPT = {TW: "Hant", HK: "Hant", MO: "Hant", CN: "Hans", SG: "Hans"};
function pick(wished) {
	const names = [ENGLISH].concat(list().map(f => f.name));
	for(const tag of wished) {
		const parts = String(tag).split(/[-_]/).filter(Boolean), language = (parts[0] || "").toLowerCase(), region = (parts.slice(1).find(p => /^[A-Za-z]{2}$/.test(p)) || "").toUpperCase(),
			script = parts.slice(1).find(p => /^[A-Za-z]{4}$/.test(p)) || (language === "zh" ? SCRIPT[region] : "");
		const found = [region && language + "-" + region, script && language + "-" + script[0].toUpperCase() + script.slice(1).toLowerCase(), HOME[language]].find(name => name && names.includes(name)) ||
			names.find(name => name.split("-")[0] === language);
		if(found) { return found; }
	}
	return ENGLISH;
}

module.exports = {list, own, speech, loader, pick};
