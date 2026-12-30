/*
The languages of the backstage wiki, seen from inside it. This runs wherever that wiki runs: in the backstage window, and on a phone
in its page and in its TiddlyWiki server.

Every language that comes with TiddlyWiki is in the wiki by its name, so that it can be chosen. Only the one that is chosen is filled
in, together with the texts of TiddlyDesktop in it: all of them would make every start slower. None of this is saved, because the sync
filter of the plugin tiddlydesktop-x leaves out what has the field "bundled". The choice is, in $:/language, as in every TiddlyWiki.
*/
"use strict";
const LANGUAGE = "$:/language", PLUGIN = "$:/languages/", OURS = "$:/language/TiddlyDesktop/", TEXTS = "$:/plugins/tiddlywiki/tiddlydesktop/texts", ENGLISH = "en-GB";
// A language that is not filled in. Some that are have nothing of their own, but JSON.stringify never writes this space.
const NOTHING = "{\"tiddlers\":{} }";

/*
Returns say(key, ...values), which gives the text for a key, with the values in place of $1, $2 and so on. `find` returns a text or
undefined. Where there are texts for one and for several things, the first value is their number, and the rules of the language decide:
some have more forms than two.

In a text that goes from right to left, a name such as "My TiddlyWiki – a notebook" would be mixed up with the words and the quotation
marks around it. The two signs that nobody sees keep it together, whichever direction it has.
*/
const RIGHT_TO_LEFT = /^(?:ar|fa|he|ur|yi)(?:-|$)/i;
const speaker = (find, tag) => (key, ...values) => {
	let text = find(key);
	if(text === undefined && typeof values[0] === "number") {
		let form = "other";
		try { form = new Intl.PluralRules(tag()).select(values[0]); } catch(e) { /* a language this browser does not know */ }
		text = find(key + "/" + form);
		if(text === undefined) { text = find(key + "/other"); }
	}
	return (text === undefined ? key : text).replace(/\$(\d)/g, (all, n) => n > 0 && n <= values.length ? (typeof values[n - 1] === "string" && RIGHT_TO_LEFT.test(tag()) ? "\u2068" + values[n - 1] + "\u2069" : String(values[n - 1])) : all);
};

/*
Call this between loading TiddlyWiki and booting it.
list: the languages that come with TiddlyWiki, each with the fields of its plugin. None if the wiki has them already.
load(name, whole): {plugin, own}, the fields of a plugin with everything in it, or null if it is not one of ours or not asked for
	as a whole, and the texts of TiddlyDesktop in that language {key: text}
first: the name of the language for a wiki in which none has been chosen yet
changed(): the user has chosen another one, and everything is in it
Returns {current, say, speak}: what is chosen now as {tag, direction}, the texts of TiddlyDesktop in it, and the change to it, which
happens by itself in a wiki that is being used.
*/
function install($tw, {list = [], load, first = ENGLISH, changed = () => {}}) {
	const add = fields => $tw.wiki.addTiddler(new $tw.Tiddler(fields, {bundled: "yes"})), isOurs = tiddler => !!tiddler && tiddler.fields.bundled === "yes", names = new Map();
	let chosen = new Set();

	// Fill in a language and those it builds on, and collect our texts in them, the most special ones last
	function bring(title, texts, seen) {
		let tiddler = $tw.wiki.getTiddler(title);
		if(!tiddler || tiddler.fields["plugin-type"] !== "language" || seen.has(title)) { return; }
		seen.add(title);
		const {plugin, own} = load(title.startsWith(PLUGIN) ? title.slice(PLUGIN.length) : "", isOurs(tiddler) && tiddler.fields.text === NOTHING);
		if(plugin) {
			add(plugin);
			tiddler = $tw.wiki.getTiddler(title);
		}
		for(const other of $tw.utils.parseStringArray(tiddler.fields.dependents || "")) { bring(other, texts, seen); }
		Object.assign(texts, own);
		// Somebody who has made a language may have made our texts as well
		if(!isOurs(tiddler)) {
			const inside = $tw.utils.parseJSONSafe(tiddler.fields.text, () => ({})).tiddlers || {};
			for(const t of Object.keys(inside)) { if(t.startsWith(OURS)) { texts[t.slice(OURS.length)] = inside[t].text; } }
		}
	}
	/*
	Our texts are a plugin of their own. In that of the language they would come too early: most of these have no priority, so that the
	English ones would win. And a newer version of a language, from the plugin library, would not have them.
	*/
	function choose() {
		const texts = {}, tiddlers = {}, seen = new Set();
		bring($tw.wiki.getTiddlerText(LANGUAGE, ""), texts, seen);
		chosen = seen;
		for(const key of Object.keys(texts)) { tiddlers[OURS + key] = {title: OURS + key, text: texts[key]}; }
		// Every language has "My TiddlyWiki" for these two, which is not what the backstage wiki is called
		for(const [title, key] of [["$:/SiteTitle", "Title"], ["$:/SiteSubtitle", "Subtitle"]]) { tiddlers[title] = {title, text: "{{" + OURS + "Backstage/" + key + "}}"}; }
		const text = JSON.stringify({tiddlers}), old = $tw.wiki.getTiddler(TEXTS);
		if(!old || old.fields.text !== text) { add({title: TEXTS, type: "application/json", "plugin-type": "texts", "plugin-priority": "200", text}); }
		$tw.wiki.readPluginInfo([TEXTS]);
		$tw.wiki.registerPluginTiddlers(null, [TEXTS]);
		$tw.wiki.unpackPluginTiddlers();
	}
	function speak() {
		choose();
		$tw.languageSwitcher.switchPlugins();
	}

	$tw.modules.define("$:/TiddlyDesktop/languages.js", "startup", {
		name: "tiddlydesktop-languages", after: ["plugins"], before: ["startup"], synchronous: true,
		startup() {
			const {wiki} = $tw;
			for(const fields of list) { names.set(fields.title, Object.assign({}, fields, {text: NOTHING})); }
			for(const [title, fields] of names) { if(!wiki.tiddlerExists(title)) { add(fields); } }
			wiki.each((tiddler, title) => { if(isOurs(tiddler) && tiddler.fields["plugin-type"] === "language") { names.set(title, Object.assign({}, tiddler.fields, {text: NOTHING})); } });
			// Somebody has removed the version of a language that stood in front of ours. Ours may come back only when that one is off the disk:
			// TiddlyWiki does not delete what exists. While it is still saving the other one, it does not say so yet, only that it is busy.
			const restore = title => {
				if(wiki.tiddlerExists(title)) { return; }
				if($tw.syncer && ($tw.syncer.numTasksInProgress || $tw.syncer.tiddlerInfo[title])) { setTimeout(restore, 100, title); } else { add(names.get(title)); }
			};
			if(!wiki.tiddlerExists(LANGUAGE)) {
				const choice = {title: LANGUAGE, text: PLUGIN + first};
				wiki.addTiddler(choice);
				// What is there before TiddlyWiki begins to save counts as saved. So once more, when it has begun.
				setTimeout(() => { if(wiki.getTiddlerText(LANGUAGE) === choice.text) { wiki.addTiddler(choice); } }, 0);
			}
			choose();
			let last = wiki.getTiddlerText(LANGUAGE);
			wiki.addEventListener("change", changes => {
				let other = false;
				for(const title of Object.keys(changes)) {
					const tiddler = wiki.getTiddler(title), known = names.has(title);
					if(!tiddler && known) { restore(title); }
					// A language that is in use: the user has another version of it, or none any more, or ours is back and empty
					if(chosen.has(title) && (tiddler ? !isOurs(tiddler) || tiddler.fields.text === NOTHING : !known)) { other = true; }
				}
				if(wiki.getTiddlerText(LANGUAGE) === last && !other) { return; }
				last = wiki.getTiddlerText(LANGUAGE);
				speak();
				// TiddlyWiki draws its own page anew. Whatever else shows a text has to be told that it is another one.
				wiki.eachShadow((tiddler, title) => { if(title.startsWith("$:/language/")) { wiki.enqueueTiddlerEvent(title, false, true); } });
				changed();
			});
		}
	});

	const current = () => {
		const tiddler = $tw.wiki.getTiddler($tw.wiki.getTiddlerText(LANGUAGE, ""));
		return tiddler ? {tag: tiddler.fields.name || ENGLISH, direction: tiddler.fields["text-direction"] === "rtl" ? "rtl" : "ltr"} : {tag: ENGLISH, direction: "ltr"};
	};
	return {current, speak, say: speaker(key => $tw.wiki.getTiddlerText(OURS + key), () => current().tag)};
}

module.exports = {install, speaker, OURS, ENGLISH};
