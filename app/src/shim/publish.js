/*
Runs in the page of an open TiddlyWiki 5 and makes a website of it: one page for each tiddler that is to be seen, without any program in it. TiddlyWiki renders them itself, so the plugins,
macros and colours of the wiki are in them. brain/website.js writes what comes from here into a folder.

First publish("start", {tag, names}): only tiddlers with this tag, or all with "". names: {title: name} of the pages from the last time, which keep their addresses. Answers {pages: how many}.
Then publish("next") until it answers null: {pages: [{title, name, html}], files: [{name, base64}], places: [address]}. In the pages, "td-place:3" stands for the fourth of all these places.
*/
/* global window, document */
"use strict";
module.exports = function(step, options) {
	const {$tw} = window, {wiki} = $tw, KEY = "td-website", text = title => wiki.getTiddlerText(title, ""), escaped = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
	const VARIABLES = {"tv-config-static": "yes", "tv-config-toolbar-icons": "no", "tv-config-toolbar-text": "no", "tv-config-toolbar-class": "tc-btn-invisible", "tv-wikilink-template": "#td-$uri_encoded$"};
	const MACROS = "[[$:/core/ui/PageMacros]] [all[shadows+tiddlers]tag[$:/core/macros]] [all[shadows+tiddlers]tag[$:/tags/Macro]!has[draft.of]] [all[shadows+tiddlers]tag[$:/tags/Global]!has[draft.of]]";

	// "Größe & Maße" -> "grosse-masse": an address that every server and every system can have. Letters without a Latin form stay.
	function nameFor(title, taken) {
		const plain = title.replace(/ß/g, "ss").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+|-+$/g, ""),
			short = [...plain].slice(0, 60).join("").replace(/-+$/, "") || "page", base = /^(?:index|contents|style|files|favicon|con|prn|aux|nul|com\d|lpt\d)$/.test(short) ? short + "-1" : short;
		for(let i = 1; ; i++) {
			const name = i === 1 ? base : base + "-" + i;
			if(!taken.has(name)) { taken.add(name); return name; }
		}
	}

	if(step === "start") {
		// What is being written, and what belongs to the wiki itself, is not for others
		const titles = wiki.filterTiddlers("[!is[system]!has[draft.of]sort[title]]").filter(title => !options.tag || (wiki.getTiddler(title).fields.tags || []).includes(options.tag)),
			before = new Map(Object.entries(options.names || {})), taken = new Set(titles.map(title => before.get(title)).filter(Boolean)), pages = new Map();
		for(const title of titles) { pages.set(title, before.get(title) || nameFor(title, taken)); }
		window[KEY] = {pages, titles, at: -1, places: [], files: new Map()};
		return {pages: titles.length};
	}

	const site = window[KEY], done = {pages: [], files: [], places: []}, end = Date.now() + 150;
	if(!site || site.at > site.titles.length) { delete window[KEY]; return null; }

	// What is written into a tiddler as data goes into a file of its own, once
	function fileOf(address) {
		const [, type, coded, data] = /^data:([^;,]*)[^,]*?(;base64)?,([^]*)$/i.exec(address) || [];
		if(data === undefined) { return null; }
		if(!site.files.has(address)) {
			const extension = {"image/jpeg": "jpg", "image/svg+xml": "svg", "image/x-icon": "ico", "image/vnd.microsoft.icon": "ico", "audio/mpeg": "mp3", "text/plain": "txt"}[type] || (/^(?:image|audio|video|font|application)\/([a-z0-9]{2,5})$/.exec(type) || [])[1];
			if(!extension) { return null; }
			let base64;
			try { base64 = coded ? decodeURIComponent(data).replace(/\s+/g, "") : window.btoa(unescape(encodeURIComponent(decodeURIComponent(data)))); } catch(e) { return null; }
			// Named by what is in it, so it keeps its name
			let a = 0x811c9dc5, b = 5381;
			for(let i = 0; i < base64.length; i++) { const c = base64.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b, 33) + c | 0; }
			const name = "files/" + [a, b].map(n => (n >>> 0).toString(16).padStart(8, "0")).join("") + "." + extension;
			site.files.set(address, name);
			done.files.push({name, base64});
		}
		return site.files.get(address);
	}
	// Where something is that a page shows or leads to
	function moved(address) {
		if(/^data:/i.test(address)) { return address.length < 2000 ? address : fileOf(address) || address; }
		if(/^(?:https?:|mailto:|tel:|#|\/\/)/i.test(address) || !address.trim()) { return address; }
		// Any other scheme is of no use on the web, or worse. The rest is a file beside the wiki, if that is allowed to come along.
		if(/^[a-z][\w+.-]+:/i.test(address) && !/^file:/i.test(address)) { return null; }
		let n = site.places.indexOf(address);
		if(n < 0) { n = site.places.push(address) - 1; done.places.push(address); }
		return "td-place:" + n;
	}

	// The same in another element, with only these attributes
	function changed(element, name, attributes, more) {
		const other = element.ownerDocument.createElement(name);
		for(const a of attributes) { if(element.hasAttribute(a)) { other.setAttribute(a, element.getAttribute(a)); } }
		if(more) { other.className = more; }
		other.append(...element.childNodes);
		return other;
	}
	function cleaned(html) {
		const page = new window.DOMParser().parseFromString("<body>" + html, "text/html"), all = selector => [...page.body.querySelectorAll(selector)];
		// Without TiddlyWiki, these do nothing, and a program from a tiddler must not begin to run
		for(const e of all("script,noscript,template,.tc-tiddler-controls,.tc-drop-down,.tc-popup,.tc-popup-keep,[hidden],object,embed")) { e.remove(); }
		for(const e of all("*")) {
			for(const {name, value} of [...e.attributes]) {
				if(/^on/i.test(name) || /^(?:draggable|srcdoc|ping|formaction)$/i.test(name)) { e.removeAttribute(name); continue; }
				if(!/^(?:src|href|xlink:href|poster|data|action|background)$/i.test(name) || e.localName === "a") { continue; }
				const address = moved(value);
				if(address === null) { e.removeAttribute(name); } else if(address !== value) { e.setAttribute(name, address); }
			}
		}
		for(const e of all("a")) {
			const address = e.getAttribute("href") || "", [, coded] = /^#td-(.*)$/.exec(address) || [];
			let to = null;
			if(coded !== undefined) { let title; try { title = decodeURIComponent(coded); } catch(x) { title = coded; } to = site.pages.has(title) ? encodeURI(site.pages.get(title)) + ".html" : null; } else { to = moved(address); }
			// Nobody who comes to the website should end at a page that is not there
			if(to) { e.setAttribute("href", to); if(/^https?:/i.test(to)) { e.setAttribute("rel", "noopener noreferrer"); } } else { e.replaceWith(changed(e, "span", ["title", "style"], "td-website-text")); }
		}
		// The label of a tag leads to the page of the tag, if that has one. Of tabs, only the one that is open is there. All other buttons would do nothing.
		for(const e of all("button")) {
			const isTag = e.classList.contains("tc-tag-label"), tag = e.textContent.trim(), leads = isTag && site.pages.has(tag);
			if(!isTag && !e.classList.contains("tc-tab-selected")) { e.remove(); continue; }
			const other = changed(e, leads ? "a" : "span", ["class", "style"], "");
			if(leads) { other.setAttribute("href", encodeURI(site.pages.get(tag)) + ".html"); }
			e.replaceWith(other);
		}
		for(const e of all("input,textarea,select")) { e.setAttribute("disabled", ""); }
		return page.body.innerHTML.trim();
	}
	// Outside of a window, TiddlyWiki has no document to ask where the cursor is, and a field that wants it would end everything
	const stand = Object.getPrototypeOf($tw.fakeDocument.createElement("p")), lacks = !("ownerDocument" in stand);
	if(lacks) { Object.defineProperty(stand, "ownerDocument", {value: {activeElement: null}, configurable: true}); }
	const render = (source, more) => wiki.renderText("text/html", "text/vnd.tiddlywiki", source, {variables: Object.assign({}, VARIABLES, more)}),
		rendered = title => cleaned(render("<$importvariables filter=\"\"\"" + MACROS + "\"\"\"><$tiddler tiddler=<<td-title>>>{{||$:/core/ui/ViewTemplate}}</$tiddler></$importvariables>", {"td-title": title})),
		// A tiddler with a mistake in it must not keep all others away
		shown = title => { try { return rendered(title); } catch(e) { return "<h2>" + escaped(title) + "</h2>\n<pre>" + escaped(text(title)) + "</pre>"; } },
		plain = title => wiki.renderTiddler("text/plain", title).trim();
	if(!site.name) {
		const language = wiki.getTiddler(text("$:/language").trim() || "$:/languages/en-GB"), icon = wiki.getTiddler("$:/favicon.ico"), [, code = "en"] = /^\$:\/languages\/([\w-]+)$/.exec(language ? language.fields.title : "") || [];
		Object.assign(site, {name: plain("$:/SiteTitle"), about: plain("$:/SiteSubtitle"), code, direction: language && language.fields["text-direction"] === "rtl" ? "rtl" : "ltr", contents: plain("$:/language/SideBar/Contents/Caption") || "Contents",
			icon: icon && icon.fields.text ? fileOf("data:" + icon.fields.type + (/svg/.test(icon.fields.type) ? "," + encodeURIComponent(icon.fields.text) : ";base64," + icon.fields.text)) : null});
	}
	const page = (title, name, body) => {
		done.pages.push({title, name: name + ".html", html: "<!DOCTYPE html>\n<html lang=\"" + escaped(site.code) + "\" dir=\"" + site.direction + "\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<meta name=\"generator\" content=\"TiddlyWiki\">\n" +
			(name === "index" && site.about ? "<meta name=\"description\" content=\"" + escaped(site.about) + "\">\n" : "") + (site.icon ? "<link rel=\"icon\" href=\"" + site.icon + "\">\n" : "") + "<link rel=\"stylesheet\" href=\"style.css\">\n<title>" + escaped(title && title !== site.name ? title + " – " + site.name : site.name) + "</title>\n</head>\n" +
			"<body class=\"tc-body td-website\">\n<header>\n<a class=\"tc-tiddlylink td-website-name\" href=\"index.html\">" + escaped(site.name) + "</a>\n<nav><a class=\"tc-tiddlylink\" href=\"contents.html\">" + escaped(site.contents) + "</a></nav>\n</header>\n<main class=\"tc-story-river tc-static-story-river\">\n" + body + "\n</main>\n</body>\n</html>\n"});
	};
	do {
		if(site.at < 0) {
			const first = wiki.filterTiddlers(text("$:/DefaultTiddlers")).filter(title => site.pages.has(title)), list = "<ul class=\"td-website-contents\">\n" + site.titles.map(title => "<li><a class=\"tc-tiddlylink\" href=\"" + escaped(encodeURI(site.pages.get(title))) + ".html\">" + escaped(title) + "</a></li>").join("\n") + "\n</ul>",
				head = title => "<h1>" + escaped(title) + "</h1>\n";
			page("", "index", head(site.name) + (site.about ? "<p class=\"td-website-about\">" + escaped(site.about) + "</p>\n" : "") + (first.length ? first.map(shown).join("\n") : list));
			page(site.contents, "contents", head(site.contents) + list);
			// At the end, what is different where there is no sidebar
			const css = [text("$:/boot/boot.css"), wiki.renderTiddler("text/plain", "$:/core/ui/PageStylesheet"),
				"body.td-website { position: static; overflow: auto; }\n.td-website > header, .td-website > main.tc-story-river { position: static; box-sizing: border-box; width: auto; max-width: 820px; margin: 0 auto; padding: 16px; }\n" +
				".td-website > header { display: flex; flex-wrap: wrap; gap: 4px 24px; align-items: baseline; }\n.td-website-name { font-weight: bold; }\n.td-website a { text-decoration: none; }\n.td-website a:hover { text-decoration: underline; }\n" +
				".td-website .tc-tiddler-frame { width: auto; margin: 0 0 24px; }\n.td-website img, .td-website video { max-width: 100%; }\n.td-website a:not([href]) { color: inherit; }\n.tc-subtitle .td-website-text { margin-inline-end: 0.35em; }\n.td-website-contents { columns: 16em; padding-inline-start: 1.2em; }\n.td-website-contents li { break-inside: avoid; }"].join("\n\n");
			done.pages.push({title: "", name: "style.css", html: css});
		} else if(site.at < site.titles.length) {
			const title = site.titles[site.at];
			page(title, site.pages.get(title), shown(title));
		}
		site.at++;
	} while(site.at <= site.titles.length && Date.now() < end);
	if(lacks) { delete stand.ownerDocument; }
	return done;
};
