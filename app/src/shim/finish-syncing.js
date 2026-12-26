/*
Runs in the page of a folder wiki that is about to close: resolves when TiddlyWiki has sent off every change.
*/
/* global window */
"use strict";
module.exports = function() {
	return new Promise(done => {
		const syncer = window.$tw && window.$tw.syncer, end = Date.now() + 4000;
		if(!syncer) { return done(); }
		syncer.throttleInterval = 0;
		syncer.processTaskQueue();
		(function check() {
			if(!syncer.isDirty() || Date.now() > end) { return done(); }
			setTimeout(check, 20);
		})();
	});
};
