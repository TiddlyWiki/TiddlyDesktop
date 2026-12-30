/*
A part of the settings for electron-builder that only a Mac needs, see "extends" in package.json. With a certificate, which release.yml gets from the secrets of the repository by way
of mac-keys.sh, the program is signed with it, and Apple has a look at it. Then a Mac starts it without a warning. If that fails, there is no program, rather than one that is not
signed without anybody noticing. Without a certificate it gets a signature that says nothing, as a Mac with an Apple processor starts no program that has none at all.
*/
"use strict";
const path = require("path"), entitlements = path.join(__dirname, "mac-entitlements.plist");
module.exports = {mac: process.platform === "darwin" && process.env.CSC_LINK ? {forceCodeSigning: true, hardenedRuntime: true, notarize: true, entitlements, entitlementsInherit: entitlements} : {identity: "-", hardenedRuntime: false, notarize: false}};
