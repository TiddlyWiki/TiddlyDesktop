/*
Three versions of one wiki file: what a window has started from, what somebody else has made of it since, and what
the window wants to save now. Brings both changes together, tiddler by tiddler.
*/
"use strict";
const {read} = require("./tiddlers");

// Where the reader was, not what they wrote. The window's own always wins.
const PASSING = /^\$:\/(?:StoryList|HistoryList|Import|state\/|temp\/)/;
const same = (a, b) => a === b || (!!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => a[k] === b[k]));

/*
`decided` says for titles that were changed on both sides which one to take: "mine" or "theirs".
Returns null if the tiddlers can not be seen in all three, otherwise {
	conflicts: [{title, mine, theirs}] still to be decided; fields, or null where that side has deleted it
	taken: titles of the changes that come from the other side
	text: the merged file, if there are no conflicts
}
*/
function merge(base, theirs, mine, decided = {}) {
	const [b, t, m] = [base, theirs, mine].map(read);
	if(!b || !t || !m) { return null; }
	const conflicts = [], taken = [], result = new Map(m.tiddlers);
	const take = title => {
		const fields = t.tiddlers.get(title);
		if(fields) { result.set(title, fields); } else { result.delete(title); }
		taken.push(title);
	};
	for(const title of new Set([...t.tiddlers.keys(), ...b.tiddlers.keys()])) {
		const was = b.tiddlers.get(title), there = t.tiddlers.get(title), here = m.tiddlers.get(title);
		if(same(there, was) || same(there, here) || PASSING.test(title)) { continue; }
		if(same(here, was)) { take(title); continue; }
		const choice = Object.hasOwn(decided, title) ? decided[title] : null;
		if(choice === "theirs") { take(title); }
		if(!choice) { conflicts.push({title, mine: here || null, theirs: there || null}); }
	}
	if(conflicts.length) { return {conflicts, taken, text: null}; }
	// The rest of the file is TiddlyWiki itself. If only the other side has upgraded it, keep the upgrade.
	const frame = m.frame === b.frame ? t : m;
	return {conflicts, taken, text: taken.length || frame === t ? frame.build(result) : mine};
}

module.exports = {merge, same, PASSING};
