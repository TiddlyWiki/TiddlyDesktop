/*
Looks after the windows with wikis: the save guard, their versions, the pictures that stand in for a wiki that is
still starting, and putting wikis to sleep that nobody has used for a while.
*/
"use strict";
const electron = require("electron"), {dialog, nativeImage, ipcMain} = electron, fs = require("fs"), path = require("path"),
	{Guard} = require("./brain/guard"), {ask, historyOf} = require("./brain/helper"), saving = require("./brain/save"), tasks = require("./shim/page-tasks"), finishSyncing = require("./shim/finish-syncing");
// On the Electron for older Macs there is nothing to show a picture with, so there wikis start and stay awake as they always did
const {ImageView} = electron;

module.exports = ({state, data, tell, byContents}) => {
	const option = (name, fallback) => state.data.settings.quicksilver[name] || fallback, pictureOf = record => path.join(data, "pictures", record.id + ".jpg");
	const inPage = (record, name, ...args) => record.win.webContents.executeJavaScript("(" + String(tasks[name]).replace(/^(?=\w+\()/, "function ") + ")(" + args.map(a => JSON.stringify(a)).join(",") + ")");

	// ---- A picture in front of the page ----

	function cover(record, image) {
		uncover(record);
		const view = record.cover = new ImageView(), fit = () => { const {width, height} = record.win.getContentBounds(); view.setBounds({x: 0, y: 0, width, height}); };
		view.setImage(image);
		record.win.contentView.addChildView(view);
		fit();
		view.fit = fit;
		record.win.on("resize", fit);
	}
	function uncover(record) {
		if(!record.cover || record.win.isDestroyed()) { return; }
		record.win.off("resize", record.cover.fit);
		record.win.contentView.removeChildView(record.cover);
		record.cover = null;
	}

	/*
	The picture for the next start is taken a moment after this one, before anything has been clicked: that is what the wiki
	looks like when it starts. How it looks when it is closed is something else, as TiddlyWiki starts with its default tiddlers.
	Never of an encrypted wiki. Its picture would show what the password protects.
	*/
	const secret = async record => (record.guard && record.guard.encrypted) || record.win.webContents.executeJavaScript("!!(window.$tw && $tw.crypto && $tw.crypto.hasPassword && $tw.crypto.hasPassword())");
	async function takePicture(record) {
		const file = pictureOf(record);
		try {
			if(!ImageView || option("Pictures", "yes") !== "yes" || await secret(record)) { return forget(record); }
			if(record.touched || record.win.isDestroyed() || !record.win.isVisible() || record.win.isMinimized()) { return; }
			const image = await record.win.webContents.capturePage();
			if(image.isEmpty()) { return; }
			fs.mkdirSync(path.dirname(file), {recursive: true});
			fs.writeFile(file, image.toJPEG(82), () => { /* only a picture */ });
		} catch(e) { /* the window has been closed meanwhile */ }
	}
	const forget = record => fs.rmSync(pictureOf(record), {force: true});
	function showPicture(record) {
		if(record.encrypted) { return forget(record); }
		if(!ImageView || option("Pictures", "yes") !== "yes") { return; }
		const image = nativeImage.createFromPath(pictureOf(record));
		if(image.isEmpty()) { return; }
		const {width, height} = image.getSize(), size = record.win.getContentBounds();
		// Of another size, it would be a distorted picture
		if(Math.abs(width / height - size.width / size.height) < 0.01) { cover(record, image); }
	}

	// ---- Sleep ----

	/*
	Lets go of the memory of a wiki that nobody has used for a while and that has nothing unsaved, and leaves its picture.
	It wakes when the window is used again, with the same tiddlers open at the same place.
	*/
	async function sleep(record) {
		const {win} = record, contents = win.webContents;
		if(!ImageView || record.asleep || !record.isLive || record.children || contents.isCurrentlyAudible() || contents.isDevToolsOpened() || (record.server && record.server.network) || (record.guard && record.guard.stale)) { return false; }
		if(record.server) { await contents.executeJavaScript("(" + finishSyncing + ")()"); }
		if(await inPage(record, "dirty") || await secret(record) || await contents.executeJavaScript("!!document.querySelector('.tc-tiddler-edit-frame, .editor')")) { return false; }
		const place = await inPage(record, "place"), image = await contents.capturePage();
		if(image.isEmpty() || win.isDestroyed()) { return false; }
		record.asleep = {place};
		record.isLive = false;
		cover(record, image);
		// Somebody may use the window at this very moment. Waking begins when falling asleep has ended.
		record.falling = fall(record);
		await record.falling;
		return true;
	}
	async function fall(record) {
		const contents = record.win.webContents, gone = new Promise(done => { contents.once("render-process-gone", done); setTimeout(done, 3000); });
		const pid = contents.getOSProcessId();
		await contents.loadURL("about:blank");
		// The process would stay, and with it the memory. Every wiki has one of its own, as every wiki has its own session.
		if(contents.getOSProcessId() === pid) {
			try { process.kill(pid, "SIGKILL"); } catch(e) { /* gone already */ }
			await gone;
		}
		if(record.server) { await record.server.stop(); }
	}
	async function wake(record) {
		if(record.asleep && !record.waking) {
			record.waking = true;
			record.awake = new Promise(done => { record.woken = done; });
			await record.falling;
			if(record.win.isDestroyed()) { return; }
			const {story} = record.asleep.place;
			record.win.webContents.loadURL(record.address + (story === undefined ? "" : "#:" + encodeURIComponent(story))).catch(() => {});
		}
		await record.awake;
	}
	setInterval(() => {
		const minutes = +option("Sleep", "30");
		if(!(minutes > 0)) { return; }
		for(const record of byContents.values()) {
			if(!record.win.isFocused() && Date.now() - record.used > minutes * 60000) { sleep(record).catch(() => {}); }
		}
	}, 60000).unref();

	// Resolves when the wiki can be worked with
	async function live(record) {
		if(record.asleep) { await wake(record); }
		if(!record.isLive) { await new Promise((done, reject) => { record.waiting.push(done); setTimeout(() => reject(new Error("“" + record.title + "” did not start.")), 20000); }); }
	}

	ipcMain.on("wiki-live", event => {
		const record = byContents.get(event.sender.id);
		if(!record || event.senderFrame !== event.sender.mainFrame || event.sender.getURL() === "about:blank") { return; }
		record.isLive = true;
		if(record.asleep) {
			const {place} = record.asleep;
			record.asleep = null;
			record.waking = false;
			inPage(record, "back", place).catch(() => {}).then(() => setTimeout(() => { uncover(record); record.woken(); }, 60));
		} else {
			uncover(record);
			if(!record.touched) { setTimeout(() => takePicture(record), 1500); }
		}
		for(const done of record.waiting.splice(0)) { done(); }
	});

	// ---- The save guard ----

	const settings = record => ({backups: !state.data.settings.noBackups.includes(record.url), backupPath: state.data.settings.backupPath});
	const listed = titles => titles.slice(0, 8).join("\n") + (titles.length > 8 ? "\n… and " + (titles.length - 8) + " more" : "");

	function save(record, claimed, text) {
		const {guard} = record, options = settings(record);
		const result = guard ? guard.save(claimed, text, options) : saving.save(Object.assign({own: record.path, claimed, text, kind: record.kind}, options));
		if(guard && result !== true && guard.conflict) {
			const {whole, rows} = guard.conflict;
			// Whatever is chosen, both sides can be found again
			keepVersion(record);
			keepVersion(record, guard.copy + ".mine");
			tell("conflict", {url: record.url, title: record.title, whole, rows, kept: options.backups});
		}
		if(result === true) {
			record.saves++;
			tell("wiki-saved", record.url);
			if(guard && guard.encrypted) { forget(record); }
			if(guard && guard.kept) { keepVersion(record, guard.kept); }
			keepVersion(record);
			if(guard && guard.taken.length) { setImmediate(bringIn, record, guard.taken); }
		}
		return result;
	}
	// Both sides are in the file now, but the page shows only its own
	async function bringIn(record, titles) {
		if(record.decided) {
			record.decided = false;
			return record.win.webContents.reload();
		}
		if(record.asking.has("bring in")) { return; }
		record.asking.set("bring in", true);
		const r = await dialog.showMessageBox(record.win, {type: "info", message: "“" + record.title + "” has also been changed outside this window.",
			detail: "Your changes are saved, and these tiddlers from the other side are in the file as well:\n\n" + listed(titles) + "\n\nYou see them when the wiki is loaded again.", buttons: ["Load it again", "Later"], defaultId: 0, cancelId: 1});
		record.asking.delete("bring in");
		if(r.response === 0 && !record.win.isDestroyed()) { record.win.webContents.reload(); }
	}
	// The user comes back to a window: has its file been changed meanwhile?
	async function look(record) {
		const {guard} = record;
		if(!guard || !record.isLive || record.asking.has("look") || !guard.changed() || guard.seen === fs.statSync(guard.file).mtimeMs) { return; }
		guard.seen = fs.statSync(guard.file).mtimeMs;
		// With unsaved changes, both sides are brought together when the wiki is saved
		if(await inPage(record, "dirty")) { return; }
		record.asking.set("look", true);
		const r = await dialog.showMessageBox(record.win, {type: "info", message: "“" + record.title + "” has been changed outside this window.",
			detail: "Load it again to see the changes. If you go on without, they are brought together with yours when you save.", buttons: ["Load it again", "Go on"], defaultId: 0, cancelId: 1});
		record.asking.delete("look");
		if(r.response === 0 && !record.win.isDestroyed()) { record.win.webContents.reload(); }
	}
	// What the user has decided about a conflict: {title: "mine" | "theirs"}, or {whole: "mine" | "both"}
	async function decide(record, choices) {
		await live(record);
		if(choices.whole === "both") {
			const beside = record.guard.keepBeside();
			record.discard = true;
			record.win.webContents.reload();
			return beside;
		}
		record.guard.decide(choices);
		record.decided = true;
		const saves = record.saves;
		await inPage(record, "save");
		for(let i = 0; i < 100 && record.saves === saves; i++) { await new Promise(done => setTimeout(done, 50)); }
		record.decided = false;
		if(record.saves === saves) { throw new Error("The wiki has not been saved."); }
		return null;
	}

	// ---- Versions ----

	function keepVersion(record, file = record.path) {
		if(record.kind === "folder" || state.data.settings.noBackups.includes(record.url)) { return; }
		ask("keep", {folder: historyOf(data, record.path), file}).catch(e => console.error("This version could not be kept: " + e.message));
	}
	// Make an earlier version the present one. The present one is a version itself, and a backup.
	async function goBack(record, text) {
		if(record.kind === "folder") { throw new Error("In a folder wiki, tiddlers are restored one at a time."); }
		await ask("keep", {folder: historyOf(data, record.path), file: record.path});
		saving.backup(record.path, state.data.settings.backupPath);
		saving.writeWiki(record.path, text);
		keepVersion(record);
		record.discard = true;
		record.win.webContents.reload();
	}

	// ---- Everything a new window needs ----

	function attach(record) {
		const {win} = record, contents = win.webContents;
		Object.assign(record, {used: Date.now(), waiting: [], children: 0, isLive: false, touched: false, guard: null});
		showPicture(record);
		contents.on("did-start-navigation", event => {
			if(!event.isMainFrame || event.isSameDocument || event.url === "about:blank") { return; }
			record.isLive = false;
			if(record.kind === "folder") { return; }
			try {
				if(record.guard) { record.guard.loaded(); } else {
					record.guard = new Guard(record.path, record.kind, path.join(data, "open", record.id));
					keepVersion(record);
				}
			} catch(e) { console.error("The save guard could not start: " + e.message); }
		});
		contents.on("input-event", (event, input) => { if(/Down|gesture.*Tap/i.test(input.type) || input.type === "mouseWheel") { record.touched = true; } });
		contents.on("did-create-window", child => { record.children++; child.once("closed", () => { record.children--; }); });
		win.on("blur", () => { record.used = Date.now(); });
		win.on("focus", () => {
			record.used = Date.now();
			if(record.asleep) { wake(record); } else { look(record).catch(() => { /* the window has been closed meanwhile */ }); }
		});
		win.on("closed", () => { if(record.guard) { record.guard.close(); } });
	}
	// Copies that were left behind when the program or the computer stopped
	fs.rmSync(path.join(data, "open"), {recursive: true, force: true});

	return {attach, save, inPage, live, sleep, wake, decide, goBack, forget};
};
