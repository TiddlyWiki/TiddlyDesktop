/*
Remembers the passwords of encrypted wikis, for those who want that. The key to them is with the system: the keychain of a Mac, the data protection of Windows, the keyring of a Linux desktop.
What is in our own files is of no use without it. The page of the wiki does the asking, see unlock() in shim/page-tasks.js.

On a Mac with Touch ID, the wiki opens with that instead of by itself. macOS only tells us whether it has recognised the user, and the key does not depend on it: for that, the
program would have to be signed by a developer whom Apple knows.
*/
"use strict";
const {safeStorage, systemPreferences} = require("electron");

// Asking the keyring may make the system ask the user for its password. So nobody asks before the user wants to have something remembered, and nothing waits for the answer.
async function seal(text) {
	const sealed = await (safeStorage.encryptStringAsync ? safeStorage.encryptStringAsync(text) : safeStorage.encryptString(text));
	// On Linux without a keyring, Chromium takes a key that everybody knows, and marks that like this
	if(process.platform === "linux" && sealed.subarray(0, 3).toString() === "v10") { throw new Error("There is no keyring"); }
	return sealed.toString("base64");
}
async function open(sealed) {
	const bytes = Buffer.from(sealed, "base64");
	return safeStorage.decryptStringAsync ? (await safeStorage.decryptStringAsync(bytes)).result : safeStorage.decryptString(bytes);
}

// Not while the lid of the Mac is closed, or after too many wrong fingers
const canTouch = () => { try { return !!systemPreferences.canPromptTouchID && systemPreferences.canPromptTouchID(); } catch(e) { return false; } };
// Before a password that is only for whoever macOS has recognised. INSIDE is a letter that nobody can type, and is there in case somebody takes the other one away in state.json.
const TOUCH = "touch:", INSIDE = "\0", withTouch = sealed => sealed.startsWith(TOUCH);

// state: where they are kept, failed(record, why): when that is not possible
module.exports = (state, say, failed) => {
	// One wiki after the other, as several may open at the start. The user can also type the password meanwhile, or close the wiki.
	let turn = Promise.resolve();
	const recognised = record => (turn = turn.then(async() => {
		if(record.win.isDestroyed() || (record.isLive && !record.locked) || !canTouch()) { return false; }
		try { await systemPreferences.promptTouchID(say("Password/Reason", record.title)); return true; } catch(e) { return false; }
	}));
	return {
		// One that is remembered stays the way the user has chosen
		offer(record) {
			const sealed = state.data.passwords[record.path], touch = record.touch = sealed ? withTouch(sealed) : canTouch();
			return {label: say(touch ? "Password/Touch" : "Password/Remember"), kept: !!sealed, quiet: !touch};
		},
		// Once for each time that the wiki is loaded, and only while it asks for it: nothing else in the wiki can have it later on. null: the user would rather type it.
		async give(record) {
			const sealed = state.data.passwords[record.path], touch = !!sealed && withTouch(sealed);
			if(!sealed || record.unlocked) { return ""; }
			record.unlocked = true;
			if(touch && !await recognised(record)) { return null; }
			const text = await open(touch ? sealed.slice(TOUCH.length) : sealed).catch(() => "");
			return !text.startsWith(INSIDE) ? text : touch || await recognised(record) ? text.slice(INSIDE.length) : null;
		},
		async keep(record, text) {
			const {touch} = record;
			try { state.password(record.path, typeof text === "string" && text ? touch ? TOUCH + await seal(INSIDE + text) : await seal(text) : null); } catch(e) { failed(record, e); }
		}
	};
};
