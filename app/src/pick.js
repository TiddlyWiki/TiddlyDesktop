/*
Files that somebody chooses in a page. The dialogs of Windows and macOS begin where one was last. On Linux the browser's own begins at "Recent" every time, and offers
no way to say where. So there the app asks with a dialog of its own, and gives the answer to the field: only the browser can make a file that has a path.
*/
"use strict";
const {extensionsFor} = require("./brain/files");

// For the dialog, from what the field accepts, such as ".tid, image/*". Whoever wants something else still gets to see all files.
function filters(accept) {
	const wanted = String(accept || "").split(",").map(part => part.trim().toLowerCase()).filter(Boolean), known = wanted.map(extensionsFor);
	if(!wanted.length || known.some(list => !list.length)) { return []; }
	return [{name: wanted.join(", "), extensions: [...new Set(known.flat())]}, {name: "*", extensions: ["*"]}];
}

// The page has put the field where only its scripts and we can find it: in `tdAsked`, as it may not be in the page any more, like the menu it was in
async function give(contents, files) {
	const d = contents.debugger, places = [], note = (event, method, params) => { if(method === "Runtime.executionContextCreated") { places.push(params.context.id); } };
	d.attach("1.3");
	try {
		d.on("message", note);
		await d.sendCommand("Runtime.enable");
		for(const contextId of places) {
			const {result} = await d.sendCommand("Runtime.evaluate", {expression: "globalThis.tdAsked", contextId});
			if(result.subtype === "node") {
				await d.sendCommand("DOM.setFileInputFiles", {objectId: result.objectId, files});
				return true;
			}
		}
		return false;
	} finally {
		d.removeListener("message", note);
		if(!contents.isDestroyed()) { d.detach(); }
	}
}

module.exports = {filters, give};
