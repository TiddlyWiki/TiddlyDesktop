/*
The page shim: the only thing a wiki can reach. Runs sandboxed, before any of the wiki's own scripts,
and gives each kind of wiki the save hook it already knows how to use.
*/
"use strict";
const {contextBridge, ipcRenderer, webFrame, webUtils} = require("electron");
const kind = (process.argv.find(a => a.startsWith("--td-kind=")) || "").slice(10);

contextBridge.exposeInMainWorld("tiddlydesktop", {
	version: 1,
	save: (claimed, text) => ipcRenderer.sendSync("wiki-save", claimed, text),
	load: file => ipcRenderer.sendSync("wiki-load", file),
	// What has been changed and not been saved, or null. And: the page has begun to look after that.
	draft: text => ipcRenderer.send("wiki-draft", typeof text === "string" ? text : null),
	watched: () => ipcRenderer.send("wiki-watched"),
	// The address of its favicon, or "" if it has none, see page-tasks.js
	icon: address => ipcRenderer.send("wiki-icon", String(address)),
	path: kind === "classic" ? ipcRenderer.sendSync("wiki-path") : null,
	// Only a file the user has dropped or picked has a path. The main process notes that the wiki may show it.
	filePath: file => {
		const found = webUtils.getPathForFile(file);
		if(found) { ipcRenderer.sendSync("wiki-given", found); }
		return found;
	},
	notSaved: () => ipcRenderer.sendSync("wiki-not-saved"),
	prompt: (message, value) => ipcRenderer.sendSync("wiki-prompt", String(message === undefined ? "" : message), String(value === undefined || value === null ? "" : value))
});

/*
Tell the app when there is something to see, so that it can take away the picture that stood in for the wiki.
Asking now and then costs less than watching every change while TiddlyWiki starts.
*/
function whenLive() {
	const started = Date.now(), timer = setInterval(() => {
		const there = document.querySelector(".tc-page-container, .tc-password-wrapper") || (kind === "classic" && document.readyState === "complete");
		if(!there && Date.now() - started < 10000) { return; }
		clearInterval(timer);
		// A window that is covered paints nothing, so do not wait for that for ever
		let told = false;
		const tell = () => { if(!told) { told = true; ipcRenderer.send("wiki-live"); } };
		window.requestAnimationFrame(() => window.requestAnimationFrame(tell));
		setTimeout(tell, 300);
	}, 25);
}
whenLive();

/* global window, document, location */
/*
A link opens something else and never takes the place of the wiki. One without a target, as written by hand, would make the browser ask
the wiki first whether it may go, and the user about changes that are not saved. So it gets the target that TiddlyWiki gives its own.
*/
window.addEventListener("click", ({target}) => {
	const link = target && target.closest && target.closest("a[href]"), bare = url => url.split("#")[0];
	if(!link || typeof link.href !== "string" || link.hasAttribute("download") || !/^(?:_self|_top|_parent)?$/i.test(link.target) || /^(?:javascript|blob|data):/i.test(link.href) || bare(link.href) === bare(location.href)) { return; }
	const was = link.getAttribute("target");
	link.target = "_blank";
	setTimeout(() => { if(was === null) { link.removeAttribute("target"); } else { link.target = was; } });
}, true);

function inPage(kind) {
	const host = window.tiddlydesktop, save = (claimed, text) => {
		const result = host.save(claimed, text);
		if(result === true) { window.dispatchEvent(new Event("td-saved")); }
		return result;
	};
	// Electron leaves this one out, and wiki plugins use it
	window.prompt = (message, value) => host.prompt(message, value);

	// NW.js put the path on File objects. TiddlyWiki's external attachments and many plugins depend on it.
	const addFilePath = win => Object.defineProperty(win.File.prototype, "path", {configurable: true, enumerable: true, get() { return host.filePath(this); }}), open = window.open;
	addFilePath(window);
	window.open = function() {
		const win = open.apply(window, arguments);
		try { addFilePath(win); } catch(e) { /* another origin, or no window */ }
		return win;
	};

	if(kind === "tw5") {
		// TiddlyWiki 5.1.23 and later: the official hook for a host application
		window.$tw = {customSaver: {
			save: (text, method, callback) => {
				if(method !== "save" && method !== "autosave") { return false; }
				const result = save(null, text);
				callback(result === true ? null : result);
				return true;
			}
		}};
		// Earlier TiddlyWiki 5: the TiddlyFox protocol. Later versions prefer the hook above.
		document.addEventListener("DOMContentLoaded", () => {
			const box = document.createElement("div");
			box.id = "tiddlyfox-message-box";
			box.style.display = "none";
			document.body.appendChild(box);
			box.addEventListener("tiddlyfox-save-file", event => {
				const message = event.target, result = save(null, message.getAttribute("data-tiddlyfox-content"));
				message.remove();
				if(result === true) {
					message.dispatchEvent(new Event("tiddlyfox-have-saved-file"));
				} else {
					window.alert(host.notSaved() + "\n\n" + result);
				}
			});
		});
	}

	if(kind === "classic") {
		/*
		Classic runs at its real file:// address, so its own "am I a local file?" logic holds.
		2.9 and later keep a saveFile that already exists. Older versions declare their own over it, so
		set it again once their scripts have run, which is still before <body onload> starts the wiki.
		*/
		const hooks = () => {
			window.saveFile = (file, text) => {
				const result = save(file, text);
				if(result !== true) { console.error("TiddlyDesktop: " + result); }
				return result === true;
			};
			window.loadFile = file => host.load(file);
		};
		hooks();
		document.addEventListener("DOMContentLoaded", () => {
			hooks();
			// Classic decodes its address with unescape(), which garbles every non-ASCII path
			const bare = url => String(url).split("#")[0].split("?")[0], original = window.getLocalPath;
			window.getLocalPath = url => bare(url) === bare(location.href) ? host.path : original(url);
		});
	}
}
webFrame.executeJavaScript("(" + inPage + ")(" + JSON.stringify(kind) + ")");
