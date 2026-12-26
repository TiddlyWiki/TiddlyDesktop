/*
Runs code in a page and resolves with its answer. If the page crashes, is replaced by another one or is closed before it has
answered, that is an error. The Electron for older Macs leaves it at that without a word, and whoever asked would wait for ever.
*/
"use strict";
const asked = new WeakMap(); // contents -> what to do when the page that was asked has gone, and when the next one is there

function of(contents) {
	if(!asked.has(contents)) {
		const lists = {gone: new Set(), there: new Set()}, run = list => () => { for(const f of [...list]) { f(); } };
		asked.set(contents, lists);
		contents.on("render-process-gone", run(lists.gone));
		contents.on("did-navigate", run(lists.gone));
		contents.on("did-stop-loading", run(lists.there));
		contents.on("destroyed", () => { run(lists.there)(); run(lists.gone)(); });
	}
	return asked.get(contents);
}

module.exports = async(contents, code) => {
	const {gone, there} = of(contents);
	// While a page is loading, the question is meant for that one, not for the one before it
	if(!contents.getURL() || contents.isLoadingMainFrame()) {
		await new Promise(done => { const f = () => { there.delete(f); done(); }; there.add(f); });
	}
	if(contents.isDestroyed()) { throw new Error("The page has been closed."); }
	return new Promise((resolve, reject) => {
		const f = () => { gone.delete(f); reject(new Error("The page has gone.")); };
		gone.add(f);
		contents.executeJavaScript(code).then(resolve, reject).finally(() => gone.delete(f));
	});
};
