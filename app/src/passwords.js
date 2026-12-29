/*
Remembers the passwords of encrypted wikis, for those who want that. The key to them is with the system: the keychain of a Mac, the data protection of Windows, the keyring of a Linux desktop.
What is in our own files is of no use without it. The page of the wiki does the asking, see unlock() in shim/page-tasks.js.
*/
"use strict";
const {safeStorage} = require("electron");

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

// state: where they are kept, failed(record, why): when that is not possible
module.exports = (state, say, failed) => ({
	offer: record => ({label: say("Password/Remember"), kept: !!state.data.passwords[record.path], quiet: true}),
	// Once for each time that the wiki is loaded, and only while it asks for it: nothing else in the wiki can have it later on
	async give(record) {
		const sealed = state.data.passwords[record.path];
		if(!sealed || record.unlocked) { return ""; }
		record.unlocked = true;
		return open(sealed).catch(() => "");
	},
	async keep(record, text) {
		try { state.password(record.path, typeof text === "string" && text ? await seal(text) : null); } catch(e) { failed(record, e); }
	}
});
