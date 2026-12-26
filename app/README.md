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

It keeps its data in its own folder, `TiddlyDesktop-Quicksilver`, and does not touch an installed TiddlyDesktop.
Inside it, `user-config-tiddlywiki` is the backstage wiki with the wiki list and all settings, in the same format as
ever. To take over the list of an installed TiddlyDesktop, copy its folder of that name there while the app is closed.
Backups go where the setting *Backups* says, by default `<wiki>.html_backup` beside the wiki.

`tiddlydesktop-quicksilver --search` and `tiddlydesktop-quicksilver --note` bring up the search and an empty note of the running program, for
desktops where programs can not have keys of their own (Hyprland, Sway).

`npm test <group>…` runs only some of the tests, and `TD_ELECTRON=<path>` runs them with another Electron, such as the
one for older Macs (32.3.3). `TD_PATIENCE=3` waits three times as long before something counts as failed, for slow machines.

| Path | What |
|---|---|
| `src/main.js` | Puts the window on the screen, then loads the rest |
| `src/shell.js` | Windows, menus, dialogs, messages |
| `src/backstage/` | The backstage window, the windows it renders, and the ghost of the wiki list |
| `src/care.js` | What an open wiki gets besides its window: save guard, versions, its picture, sleep |
| `../plugins/tiddlydesktop/` | The landing page itself: the original plugin. `scripts/prepare.js` copies it into `resources/` |
| `../plugins/quicksilver/` | Its look, and what is new in it: search in all wikis, history, inbox, two versions side by side |
| `src/brain/` | Saving, merging, versions, search, small app state, folder-wiki servers. Plain Node, shared with [Android](../android/README.md) |
| `src/shim/` | The save hooks each wiki gets |
