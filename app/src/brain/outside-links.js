/*
What other programs may ask for with an address, such as a link in an e-mail or a calendar, or a bookmark in the browser:

tiddlydesktop:Cookbook.html#Pancakes          opens this tiddler. The wiki has to be in the list, and only its name counts.
tiddlydesktop://note?title=…&text=…&url=…     opens a new note with that in it. With clipboard=1, the text is what has been copied.

Every web page can have such a link. So neither of them reads, changes or keeps anything by itself: one shows what the user has already, and the user sees the note, and keeps it or not.
*/
"use strict";
const IS_LINK = /^tiddlydesktop:/i, NOTE = /^tiddlydesktop:(?:\/\/)?note\/?\?/i, LONGEST = 200000;
// One line, without anything that can not be seen
const line = (s, most) => s.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim().slice(0, most);
const text = s => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();

// {note: {caption, text, url, clipboard}}, {link}, or null
function read(address) {
	address = String(address);
	if(!IS_LINK.test(address) || address.length > LONGEST) { return null; }
	if(!NOTE.test(address)) { return {link: address}; }
	const asked = new URLSearchParams(address.replace(NOTE, "").replace(/#.*$/, "")), of = name => asked.get(name) || "", url = line(of("url"), 4000);
	return {note: {caption: line(of("title"), 300), text: text(of("text")), url: /^https?:\/\/\S+$/i.test(url) ? url : "", clipboard: of("clipboard") === "1"}};
}

// The note as the user sees it. `copied` is what is in the clipboard, if it asks for that.
const compose = ({caption, text: written, url}, copied = "") => ({caption, text: [written || text(copied).slice(0, LONGEST), url].filter(Boolean).join("\n\n")});

/*
The address of a bookmark that sends the page in the browser, and what is selected there, into a new note. Windows passes no address on that is longer than some 2000 letters.
Longer text goes through the clipboard.
*/
const BOOKMARK = "javascript:(()=>{const e=encodeURIComponent,l=location,a=e(l.href).length>1200?l.origin+l.pathname:l.href,n=\"tiddlydesktop://note?title=\"+e(document.title.slice(0,100))+\"&url=\"+e(a),t=String(getSelection()),w=n+(t?\"&text=\"+e(t):\"\");"
	+ "if(w.length<1900){l.href=w}else{document.execCommand(\"copy\");l.href=n+\"&clipboard=1\"}})()";

module.exports = {IS_LINK, read, compose, BOOKMARK};
