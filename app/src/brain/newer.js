/*
Is there a newer TiddlyDesktop X? Asks GitHub for the list of releases, once a day while the program runs, and never downloads or installs anything. The question says nothing about the user or
their wikis. GitHub sees the address of the computer, as with every web page there. It can be switched off, and a program that runs from its source does not ask.

Where to ask is written into the program when it is built, see release.yml: a build of a copy of the repository looks there and not in the original one.
*/
"use strict";
const DAY = 86400000, TIMES = {first: 60000, look: 3600000, every: DAY};

// "tiddlydesktop-x-v1.2.3" and "tiddlydesktop-x-preview-7", as in release.yml. The old TiddlyDesktop has its releases in the same list, "v0.0.23", and they are not for us.
const TAG = "tiddlydesktop-x-";
function versionOf(tag) {
	const [, kind, version] = /^tiddlydesktop-x-(v|preview-)(.+)$/.exec(tag) || [];
	return kind ? parse(kind === "v" ? version : "0.1.0-preview." + version) : null;
}
function parse(version) {
	const m = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})(?:-preview\.(\d{1,9}))?$/.exec(version);
	// Without a number for the preview it is the release itself, which comes after all of them
	return m && {name: version, preview: m[4] !== undefined, order: [+m[1], +m[2], +m[3], m[4] === undefined ? Infinity : +m[4]]};
}
const isAfter = (a, b) => { for(let i = 0; i < 4; i++) { if(a.order[i] !== b.order[i]) { return a.order[i] > b.order[i]; } } return false; };

// releases: as GitHub lists them. Returns {version, url}, or null. Somebody with a release is not told about previews.
function newest(version, releases, repository) {
	const own = parse(version), start = "https://github.com/" + repository + "/releases/";
	if(!own || !Array.isArray(releases)) { return null; }
	const found = releases.filter(r => r && !r.draft && typeof r.html_url === "string" && r.html_url.startsWith(start)).map(r => ({url: r.html_url, is: versionOf(r.tag_name)})).filter(({is}) => is && isAfter(is, own) && (own.preview || !is.preview));
	const best = found.reduce((a, b) => !a || isAfter(b.is, a.is) ? b : a, null);
	return best && {version: best.is.name, url: best.url};
}

/*
program: {version, releases: "owner/repository"}, fetch: as in the browser, state: where the last answer is kept, on(): whether the user wants it, tell(event, value).
answers: what the backstage wiki may ask. It hears of "newer" with what now() returns: {possible: whether this program can ask at all, version, url}, the last two empty if there is nothing new.
*/
module.exports = ({program, fetch, state, on, tell, times}) => {
	const T = Object.assign({}, TIMES, times), repository = /^[\w-]+\/[\w.-]+$/.test(program.releases || "") ? program.releases : "", known = () => state.data.newer || {};
	const now = () => {
		const {version, url, skip} = known();
		// It may have been installed meanwhile
		const isNews = on() && !!repository && !!version && version !== skip && !!newest(program.version, [{html_url: url, tag_name: TAG + "v" + version}], repository);
		return {possible: !!repository, version: isNews ? version : "", url: isNews ? url : ""};
	};
	let asking = false;
	async function look(force = false) {
		if(!repository || asking || !on() || (!force && Math.abs(Date.now() - (known().time || 0)) < T.every)) { return now(); }
		asking = true;
		try {
			const answer = await fetch("https://api.github.com/repos/" + repository + "/releases?per_page=30", {headers: {accept: "application/vnd.github+json"}, credentials: "omit"});
			if(!answer.ok) { throw new Error(String(answer.status)); }
			state.set("newer", Object.assign({skip: known().skip || ""}, newest(program.version, await answer.json(), repository), {time: Date.now()}));
			tell("newer", now());
		} catch(e) { if(force) { throw e; } /* no network, for example. The next time. */ } finally { asking = false; }
		return now();
	}
	const timers = [setTimeout(look, T.first), setInterval(look, T.look)];
	for(const timer of timers) { if(timer.unref) { timer.unref(); } }
	return {now, look, answers: {
		newer: now,
		// The user does not want to hear of this version again
		"newer-skip"(version) { state.set("newer", Object.assign({}, known(), {skip: String(version)})); tell("newer", now()); return null; }
	}, stop() { clearTimeout(timers[0]); clearInterval(timers[1]); }};
};
Object.assign(module.exports, {newest, parse});
