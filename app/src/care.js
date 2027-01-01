/*
Looks after the windows with wikis: the save guard, their versions, the pictures that stand in for a wiki that is
still starting, and putting wikis to sleep that nobody has used for a while.
*/
"use strict";
const electron = require("electron"), {dialog, nativeImage, ipcMain, screen} = electron, fs = require("fs"), path = require("path"),
	createKeeper = require("./brain/keeper"), files = require("./brain/files"), tasks = require("./shim/page-tasks"), askPage = require("./ask-page"), finishSyncing = require("./shim/finish-syncing"), texts = require("./brain/texts"), {say} = texts;
// An Electron that has nothing to show a picture with: there, wikis start without one and stay awake
const {ImageView} = electron;

module.exports = ({state, data, tell, byContents, saved}) => {
	const keeper = createKeeper({data, settings: () => state.data.settings, tell, saved, boot: require.resolve("tiddlywiki/boot/boot.js"),
		arrived: (file, how) => { for(const record of recordsAt(file)) { arrived(record, how); } }, pictures: (file, places) => { for(const record of recordsAt(file)) { if(record.isLive) { inPage(record, "pictures", places).catch(() => { /* the window has been closed meanwhile */ }); } } }}),
		recordsAt = file => [...byContents.values()].filter(record => path.resolve(record.path) === path.resolve(file)), option = (name, fallback) => state.data.settings.own[name] || fallback, pictureOf = record => path.join(data, "pictures", record.id + ".jpg");
	const source = "({" + Object.entries(tasks).map(([name, f]) => (/^(?:async )?\w+\(/.test(f) ? "" : name + ": ") + f).join(",\n") + "})",
		inPage = (record, name, ...args) => askPage(record.win.webContents, source + "." + name + "(" + args.map(a => JSON.stringify(a)).join(",") + ")");

	// ---- A picture in front of the page ----

	/*
	Electron gives us the picture of a page in the pixels of the screen, but takes them for those of the page. Where the system makes everything larger, by 150 % for example, the picture would be shown
	that much larger than the page. As the system rounds, the factor of a screen is taken where one fits: only then nothing is blurred.
	*/
	function sized(image, across) {
		const {width, height} = image.getSize(), factors = screen.getAllDisplays().map(d => d.scaleFactor).filter(f => Math.abs(width / f - across) < 1), scaleFactor = factors.length ? factors[0] : width / across;
		return scaleFactor === 1 ? image : nativeImage.createFromBitmap(image.toBitmap(), {width, height, scaleFactor});
	}
	function cover(record, image) {
		uncover(record);
		const {win} = record, {width, height} = win.getContentBounds(), view = record.cover = new ImageView();
		view.setImage(sized(image, width));
		// Blurs nothing. But without it, Electron paints the picture behind the page, whatever the order is, and it is only seen where there is no page. The Electron for older Macs can not do it.
		if(view.setBackgroundBlur) { view.setBackgroundBlur(0); }
		win.contentView.addChildView(view);
		// It keeps this size, and so its place at the top left, when the window gets another one. Electron would put it into the middle.
		view.setBounds({x: 0, y: 0, width, height});
		// Only the wiki itself can fill a window of another size. Without anybody at it, it goes to sleep again after that.
		let timer = null;
		view.resized = () => {
			clearTimeout(timer);
			timer = setTimeout(() => {
				if(record.cover !== view || !record.asleep || win.isDestroyed() || !win.isVisible() || win.isMinimized()) { return; }
				const now = win.getContentBounds();
				if(now.width !== width || now.height !== height) { wake(record).catch(() => { /* the window has been closed meanwhile */ }); }
			}, 200);
		};
		win.on("resize", view.resized);
	}
	function uncover(record) {
		if(!record.cover || record.win.isDestroyed()) { return; }
		record.win.off("resize", record.cover.resized);
		record.win.contentView.removeChildView(record.cover);
		record.cover = null;
	}

	/*
	The picture for the next start is taken a moment after this one, before anything has been clicked: that is what the wiki
	looks like when it starts. How it looks when it is closed is something else, as TiddlyWiki starts with its default tiddlers.
	Never of an encrypted wiki. Its picture would show what the password protects.
	*/
	const secret = async record => (record.guard && record.guard.encrypted) || inPage(record, "secret");
	async function takePicture(record) {
		const file = pictureOf(record);
		try {
			if(!ImageView || option("Pictures", "yes") !== "yes" || await secret(record)) { return forget(record); }
			if(record.touched || record.win.isDestroyed() || !record.win.isVisible() || record.win.isMinimized()) { return; }
			const image = await record.win.webContents.capturePage();
			if(image.isEmpty()) { return; }
			fs.mkdirSync(path.dirname(file), {recursive: true});
			// Beside it first: one that is only half there would be shown at the next start
			fs.writeFile(file + ".new", image.toJPEG(82), e => { if(e || (record.guard && record.guard.encrypted)) { files.tidy(file + ".new"); } else { fs.rename(file + ".new", file, () => { /* only a picture */ }); } });
		} catch(e) { /* the window has been closed meanwhile */ }
	}
	const forget = record => files.tidy(pictureOf(record));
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
		if(record.server) { await askPage(contents, "(" + finishSyncing + ")()"); }
		if(await inPage(record, "dirty") || await secret(record) || await askPage(contents, "!!document.querySelector('.tc-tiddler-edit-frame, .editor')")) { return false; }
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

	// ---- What a sync or another program has brought ----

	/*
	Something else has written to the file of an open wiki. Its page gets the tiddlers that are different. If TiddlyWiki can not take them in while it runs, the wiki
	is loaded again at the same place, as after its sleep, as soon as nobody is in the middle of something. If it has unsaved changes, both are brought together
	when it is saved, and the page gets the rest after that.
	*/
	const behind = new Set();
	// how: for a wiki folder, whose page gets most things from its server without being loaded again, see folder-sync.js
	async function arrived(record, how) {
		if(how && !how.again) { if(record.isLive) { await inPage(record, "pull").catch(() => { /* the window has been closed meanwhile */ }); } return; }
		if(how && how.restart) { record.restart = true; }
		behind.add(record);
		await refresh(record).catch(() => { /* the window has been closed meanwhile */ });
	}
	async function bring(record) {
		if(await inPage(record, "dirty")) { return false; }
		const news = await keeper.news(record);
		if(!news || record.win.isDestroyed() || !record.isLive || !await inPage(record, "bring", {set: news.set, remove: news.remove})) { return false; }
		if(keeper.took(record)) { behind.delete(record); }
		return true;
	}
	async function refresh(record) {
		const {win} = record;
		if(win.isDestroyed() || record.asleep) { return behind.delete(record); }
		const contents = win.webContents, calm = () => record.isLive && !record.children && !contents.isCurrentlyAudible() && !contents.isDevToolsOpened() && !(win.isFocused() && Date.now() - record.input < 2500);
		if(record.refreshing || !record.isLive) { return; }
		record.refreshing = true;
		try {
			if(record.kind !== "folder" && await bring(record)) { return; }
			if(!calm()) { return; }
			if(await inPage(record, "dirty") || await inPage(record, "busy")) { return; }
			// It would ask for its password again, so it is for the user to say when. See `look`.
			if(await secret(record)) { behind.delete(record); return win.isFocused() ? ask(record) : undefined; }
			const place = await inPage(record, "place"), image = ImageView && win.isVisible() && !win.isMinimized() ? await contents.capturePage().catch(() => null) : null;
			if(await inPage(record, "dirty") || win.isDestroyed() || record.asleep || !calm()) { return; }
			record.asleep = {place};
			record.isLive = false;
			record.waking = true;
			record.awake = new Promise(done => { record.woken = done; });
			if(image && !image.isEmpty()) { cover(record, image); }
			// It has read its plugins when it started. The next request starts it again.
			if(record.restart && record.server) { record.restart = false; await record.server.stop(); }
			// With only another part after the # the page would not be loaded again
			await askPage(contents, "try { history.replaceState(null, '', " + JSON.stringify(place.story === undefined ? "#" : "#:" + encodeURIComponent(place.story)) + "); } catch(e) {}").catch(() => {});
			contents.reload();
		} finally { record.refreshing = false; }
	}
	setInterval(() => { for(const record of [...behind]) { refresh(record).catch(() => {}); } }, 2000).unref();

	// Resolves when the wiki can be worked with
	async function live(record) {
		if(record.asleep) { await wake(record); }
		if(!record.isLive) { await new Promise((done, reject) => { record.waiting.push(done); setTimeout(() => reject(new Error(say("Wiki/DidNotStart", record.title))), 20000); }); }
		if(record.win.isDestroyed()) { throw new Error(say("Wiki/OpenFailed")); }
		// What is put into it now is to be among what is kept until it is saved
		for(let i = 0; i < 20 && record.kind !== "folder" && !record.watched && !record.locked && !record.win.isDestroyed(); i++) { await new Promise(done => setTimeout(done, 50)); }
	}
	// The same, and an encrypted wiki has been opened with its password. That takes as long as the user needs for it. False if the window has been closed instead.
	async function unlocked(record) {
		try {
			await live(record);
			while(record.locked) {
				await new Promise(done => record.opening.push(done));
				await live(record);
			}
		} catch(e) { if(!record.win.isDestroyed()) { throw e; } }
		return !record.win.isDestroyed();
	}
	function unlock(record) {
		record.locked = false;
		for(const done of record.opening.splice(0)) { done(); }
	}
	ipcMain.on("wiki-unlocked", event => {
		const record = byContents.get(event.sender.id);
		if(record && event.senderFrame === event.sender.mainFrame) { unlock(record); }
	});

	ipcMain.on("wiki-live", (event, locked) => {
		const record = byContents.get(event.sender.id);
		if(!record || event.senderFrame !== event.sender.mainFrame || event.sender.getURL() === "about:blank") { return; }
		record.isLive = true;
		if(locked) { record.locked = true; } else { unlock(record); }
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

	// ---- What is not saved yet ----

	function draft(record, text) {
		// The user has said that it may be lost
		if(record.lost) { return; }
		keeper.drafts.keep(record.id, text);
		// It has come from an earlier page and is now with this one
		if(text && record.brought) {
			record.brought = false;
			keeper.drafts.decided(record.id);
		}
	}
	// An earlier page of this wiki has not been able to save everything. The page has started, and can say what of that it does not have.
	async function offer(record) {
		record.watched = true;
		const {drafts} = keeper, earlier = drafts.earlier(record.id);
		if(!earlier.length || record.asking.has("offer")) { return; }
		record.asking.set("offer", true);
		try {
			const {titles, time, unreadable} = await inPage(record, "unsaved", "left", earlier);
			if(!titles.length && !unreadable) { return await drafts.decided(record.id); }
			const buttons = (titles.length ? ["Bring"] : []).concat("NotNow", "Throw");
			const r = await dialog.showMessageBox(record.win, {type: "question", message: say("Unsaved/Closed", record.title), noLink: true, buttons: buttons.map(b => say("Unsaved/" + b)), defaultId: 0, cancelId: buttons.indexOf("NotNow"),
				detail: titles.length ? (time ? say("Unsaved/KeptFrom", new Date(time).toLocaleString(texts.now.tag, {dateStyle: "medium", timeStyle: "short"})) : say("Unsaved/Kept")) + "\n\n" + listed(titles) :
					say("Unsaved/Locked")});
			if(record.win.isDestroyed()) { return; }
			const choice = buttons[r.response];
			if(choice === "Throw") { await drafts.decided(record.id); }
			if(choice === "Bring") {
				await live(record);
				await inPage(record, "unsaved", "bring", earlier);
				// Not before: something reported until then does not have it yet
				record.brought = true;
			}
		} finally { record.asking.delete("offer"); }
	}

	// ---- The save guard ----

	const listed = titles => titles.slice(0, 8).join("\n") + (titles.length > 8 ? "\n" + say("Changed/More", titles.length - 8) : "");

	function save(record, claimed, text) {
		const result = keeper.save(record, claimed, text);
		if(record.guard && record.guard.encrypted) { forget(record); }
		if(result === true) {
			record.saves++;
			if(record.brought) {
				record.brought = false;
				keeper.drafts.decided(record.id);
			}
			if(record.taken.length) { setImmediate(() => (record.decided || record.guard.encrypted ? bringIn(record, record.taken) : arrived(record)).catch(() => { /* the window has been closed meanwhile */ })); }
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
		const r = await dialog.showMessageBox(record.win, {type: "info", message: say("Changed/Also", record.title),
			detail: say("Changed/BroughtIn") + "\n\n" + listed(titles) + "\n\n" + say("Changed/WhenLoaded"), buttons: [say("Changed/LoadAgain"), say("Later")], defaultId: 0, cancelId: 1});
		record.asking.delete("bring in");
		if(r.response === 0 && !record.win.isDestroyed()) { record.win.webContents.reload(); }
	}
	// The user comes back to a window
	async function look(record) {
		watcher.look(record);
		if(record.guard && record.isLive && await secret(record)) { await ask(record); }
	}
	const watcher = keeper.watch(() => [...byContents.values()].filter(record => record.isLive));
	// Something else has written into this wiki, which has a password. Says so once for each time.
	async function ask(record) {
		const {guard} = record;
		if(!guard || !record.isLive || record.asking.has("look") || behind.has(record)) { return; }
		// With unsaved changes, both sides are brought together when the wiki is saved. Ask for these first: a save
		// between the two questions would look like a change from outside.
		if(await inPage(record, "dirty")) { return; }
		if(record.guard !== guard || record.asking.has("look") || !guard.changed() || guard.seen === fs.statSync(guard.file).mtimeMs) { return; }
		guard.seen = fs.statSync(guard.file).mtimeMs;
		record.asking.set("look", true);
		const r = await dialog.showMessageBox(record.win, {type: "info", message: say("Changed/Outside", record.title),
			detail: say("Changed/OutsideHint"), buttons: [say("Changed/LoadAgain"), say("Changed/GoOn")], defaultId: 0, cancelId: 1});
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
		if(record.saves === saves) { throw new Error(say("Wiki/StillNotSaved")); }
		return null;
	}

	async function goBack(record, n) {
		await keeper.goBack(record, n);
		record.discard = true;
		record.win.webContents.reload();
	}

	// The page has crashed, or the system has ended it to get its memory. Start it again, and then `offer` what it had not saved.
	async function revive(record, reason) {
		if(record.asleep || reason === "clean-exit" || record.win.isDestroyed()) { return; }
		const again = Date.now() - record.revived < 30000;
		record.isLive = false;
		record.revived = Date.now();
		// Not for ever, if it is the wiki that makes its page crash
		if(again) {
			const r = await dialog.showMessageBox(record.win, {type: "error", message: say("Crashed/Twice", record.title), detail: say("Crashed/Hint"), buttons: [say("Crashed/Again"), say("Crashed/Close")], defaultId: 0, cancelId: 0});
			if(record.win.isDestroyed()) { return; }
			if(r.response === 1) { return record.win.destroy(); }
		}
		record.win.webContents.reload();
	}

	// ---- Everything a new window needs ----

	function attach(record) {
		const {win} = record, contents = win.webContents;
		Object.assign(record, {used: Date.now(), input: 0, waiting: [], opening: [], children: 0, isLive: false, locked: false, watched: false, touched: false, guard: null, lost: false, brought: false, revived: 0});
		showPicture(record);
		contents.on("did-start-navigation", event => {
			if(!event.isMainFrame || event.isSameDocument || event.url === "about:blank") { return; }
			record.isLive = record.watched = record.unlocked = false;
			// Whatever a sync has brought, this page will have it
			behind.delete(record);
			// It was only for the page that is going now. The next one may have changes nobody has agreed to lose.
			if(record.discard || record.lost) { keeper.drafts.keep(record.id, null); }
			record.discard = record.lost = record.brought = false;
			keeper.loaded(record);
		});
		// As early as possible, so that no change comes before it
		contents.on("dom-ready", () => {
			if(contents.getURL() === "about:blank") { return; }
			if(record.guard && record.guard.encrypted) { inPage(record, "unlock").catch(() => { /* the page has gone */ }); } else if(record.guard) { state.password(record.path, null); }
			if(record.kind !== "folder") { inPage(record, "unsaved", "watch").catch(() => { /* the page has gone */ }); } else { inPage(record, "attach").catch(() => { /* the page has gone */ }); }
			inPage(record, "icon").catch(() => { /* the page has gone */ });
			inPage(record, "suggest").catch(() => { /* the page has gone */ });
		});
		contents.on("render-process-gone", (event, {reason}) => { setImmediate(() => revive(record, reason).catch(() => { /* the window has been closed */ })); });
		contents.on("input-event", (event, input) => { if(input.type !== "mouseMove") { record.input = Date.now(); } if(/Down|gesture.*Tap/i.test(input.type) || input.type === "mouseWheel") { record.touched = true; } });
		contents.on("did-create-window", child => { record.children++; child.once("closed", () => { record.children--; }); });
		win.on("blur", () => { record.used = Date.now(); });
		win.on("focus", () => {
			record.used = Date.now();
			if(record.asleep) { wake(record); } else { look(record).catch(() => { /* the window has been closed meanwhile */ }); }
		});
		win.on("closed", () => {
			behind.delete(record);
			for(const done of record.waiting.splice(0)) { done(); }
			unlock(record);
			if(record.guard) { record.guard.close(); }
			if(record.lost) { keeper.drafts.keep(record.id, null); }
		});
	}
	// Copies that were left behind when the program or the computer stopped
	files.tidy(path.join(data, "open"));

	return {attach, save, inPage, live, unlocked, sleep, wake, decide, goBack, forget, draft, offer, keeper};
};
