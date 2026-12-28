/*
A part of the settings for electron-builder that only Linux needs, see "extends" in package.json. The name of the program becomes that of its folder in /opt there. Where the sandbox
needs the help of chrome-sandbox, Chromium takes a space in its path for the end of it, and does not start. In the menus, the program keeps its name.
*/
"use strict";
const other = process.argv.some(a => /^(?:--(?:win|windows|mac|macos)|-[wmo]+)$/.test(a)), linux = process.argv.includes("--linux") || (process.platform === "linux" && !other);
module.exports = linux ? {productName: "TiddlyDesktop-Quicksilver"} : {};
