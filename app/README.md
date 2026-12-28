# TiddlyDesktop Quicksilver

The from-scratch desktop app. Why it is built this way: [`../DESIGN.md`](../DESIGN.md).

```
npm install
npm start               # run it
npm test                # open, edit, save and reopen real wikis of many versions (Linux needs xvfb)
npm run bench           # time from launch to window, ghost and live wiki list
npm run pack            # unpacked build for this platform in dist/
npm run dist            # installers for this platform
```

`node test/packaged.js <program>` starts a finished package and checks that it works.

A test build for all systems: push to the branch `quicksilver-build` of a fork (`git push fork quicksilver:quicksilver-build`).
`.github/workflows/test-build.yml` puts the files into a draft release there. Only people who can write to that repository see it,
until somebody publishes it. `SHA256SUMS.txt` there has the checksums of all files. Nothing is signed. For the Mac, `identity` and `hardenedRuntime` in `package.json` say so, because
a Mac does not start programs without any signature. With a certificate, both have to go.

It keeps its data in its own folder, `TiddlyDesktop-Quicksilver`, and does not touch an installed TiddlyDesktop.
Inside it, `user-config-tiddlywiki` is the backstage wiki with the wiki list and all settings, in the same format as
ever. When there is the list of an earlier TiddlyDesktop on the computer, the wiki list offers to take it over, and so does the setting
*Earlier TiddlyDesktop*. The earlier one keeps its data in `~/.config/TiddlyDesktop/Default` on Linux, in `%LOCALAPPDATA%\TiddlyDesktop\User Data\Default`
on Windows (both seen with 0.0.22), and in `~/Library/Application Support/TiddlyDesktop/Default` on macOS (from the documentation of NW.js, not tried).
Backups go where the setting *Backups* says, by default `<wiki>.html_backup` beside the wiki.

`tiddlydesktop-quicksilver --search` and `tiddlydesktop-quicksilver --note` bring up the search and an empty note of the running program, for
desktops where programs can not have keys of their own (Hyprland, Sway).

`npm test <group>…` runs only some of the tests, and `TD_ELECTRON=<path>` runs them with another Electron, such as the
one for older Macs (32.3.3). `TD_PATIENCE=3` waits three times as long before something counts as failed, for slow machines.

TiddlyWiki is a commit of its `master` at the moment, 5.5.0-prerelease. When 5.5.0 is released, write `"tiddlywiki": "5.5.0"` in
`package.json`, then run `npm install`, `npm test`, and the Android tests.

| Path | What |
|---|---|
| `src/main.js` | Puts the window on the screen, then loads the rest |
| `src/shell.js` | Windows, menus, dialogs, messages |
| `src/backstage/` | The backstage window, the windows it renders, and the ghost of the wiki list |
| `src/care.js` | What an open wiki gets besides its window: save guard, versions, its picture, sleep, what it has not saved |
| `src/view.js` | Finding text in a wiki, and its size |
| `../plugins/tiddlydesktop/` | The landing page itself: the original plugin. `scripts/prepare.js` copies it into `resources/` |
| `../plugins/quicksilver/` | Its look, and what is new in it: search in all wikis, history, inbox, two versions side by side, updating, plugins, links |
| `src/brain/` | Saving, merging, versions, unsaved changes, search, links, updating, plugins, file to folder and back, small app state, folder-wiki servers. Plain Node, shared with [Android](../android/README.md) |
| `src/shim/` | The save hooks each wiki gets |
