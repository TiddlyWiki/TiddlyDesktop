/*
What the app does inside the page of an open wiki, for TiddlyWiki 5 and Classic. Each of these runs in the page, so
it can only use what is in there and what it is given.
*/
/* global window, document, location */
"use strict";
module.exports = {
	// Does the page have changes that are not saved?
	dirty: () => window.$tw && window.$tw.saverHandler ? window.$tw.saverHandler.isDirty() : !!(window.store && window.store.isDirty && window.store.isDirty()),

	save() {
		if(window.$tw && window.$tw.rootWidget) { window.$tw.rootWidget.dispatchEvent({type: "tm-save-wiki"}); } else if(window.saveChanges) { window.saveChanges(); }
	},

	// Show a tiddler, among those that are open already
	open(title) {
		window.dispatchEvent(new window.Event("td-goes-on")); // see `back`
		if(window.$tw && window.$tw.wiki) { location.hash = "#" + encodeURIComponent(title); } else if(window.story) { window.story.displayTiddler(null, title); }
	},

	/*
	Put tiddlers into the wiki as if they had been written there, so that it saves them the way it saves everything.
	`fields` are strings. Returns the titles they have got: a note never replaces a tiddler that is there already.
	*/
	put(list, replace) {
		window.dispatchEvent(new window.Event("td-goes-on"));
		const titles = [], free = (title, taken) => { let t = title; for(let n = 2; !replace && taken(t); n++) { t = title + " " + n; } titles.push(t); return t; };
		if(window.$tw && window.$tw.wiki) {
			const {wiki, Tiddler} = window.$tw;
			for(const fields of list) {
				wiki.addTiddler(new Tiddler(replace ? {} : wiki.getCreationFields(), fields, wiki.getModificationFields(), {title: free(fields.title, t => wiki.tiddlerExists(t))}));
			}
			// TiddlyWiki saves by itself only when it has dealt with all changes
			setTimeout(() => window.$tw.rootWidget.dispatchEvent({type: "tm-auto-save-wiki"}), 200);
			location.hash = "#" + encodeURIComponent(titles[0]);
		} else if(window.store && window.story) {
			for(const {title, text, tags, created, creator, modified, modifier, changecount, ...others} of list) {
				const t = free(title, name => window.store.tiddlerExists(name));
				window.store.saveTiddler(t, t, text || "", modifier || window.config.options.txtUserName, new Date(), tags || "", others);
				window.story.displayTiddler(null, t);
			}
			window.autoSaveChanges(null, titles);
		} else {
			return null;
		}
		return titles;
	},

	// Where the reader is, and how to get back there
	place() {
		if(window.$tw && window.$tw.wiki) { return {story: window.$tw.utils.stringifyList(window.$tw.wiki.getTiddlerList("$:/StoryList")), y: window.scrollY}; }
		const open = [];
		if(window.story && window.story.forEachTiddler) { window.story.forEachTiddler(title => open.push(title)); }
		return {titles: open, y: window.scrollY};
	},
	// TiddlyWiki 5 has got its story with its address. Resolves when the page is where it was.
	back({titles, y}) {
		if(titles && window.story) {
			window.story.closeAllTiddlers();
			for(const t of titles) { window.story.displayTiddler("bottom", t, null, false); }
		}
		// TiddlyWiki glides to the first tiddler when it starts. Stay where we are until that is over, or the reader or the app
		// goes somewhere else. A slow computer may stand still for a second, so time alone does not tell: count what was painted.
		const end = Date.now() + 1000, stop = () => { moved = true; }, scroller = () => (window.$tw && window.$tw.pageScroller) || {};
		let moved = false, calm = 0;
		for(const type of ["wheel", "pointerdown", "keydown", "td-goes-on"]) { window.addEventListener(type, stop, {once: true, capture: true}); }
		return new Promise(done => {
			setTimeout(done, 1000);
			(function hold() {
				if(moved) { return done(); }
				calm++;
				if(scroller().idRequestFrame && scroller().cancelScroll) {
					scroller().cancelScroll(window);
					calm = 0;
				}
				window.scrollTo(0, y);
				if(Math.abs(window.scrollY - y) < 2) { done(); }
				if(Date.now() < end || calm < 20) { window.requestAnimationFrame(hold); }
			})();
		});
	}
};
