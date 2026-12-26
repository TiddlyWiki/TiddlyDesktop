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

| Path | What |
|---|---|
| `src/main.js` | Puts the window on the screen, then loads the rest |
| `src/shell.js` | Windows, menus, dialogs, messages |
| `src/backstage/` | The backstage window, the windows it renders, and the ghost of the wiki list |
| `../plugins/tiddlydesktop/` | The landing page itself: the original plugin. `scripts/prepare.js` copies it into `resources/` |
| `src/brain/` | Saving, backups, small app state, folder-wiki servers. Plain Node, shared with [Android](../android/README.md) |
| `src/shim/` | The save hooks each wiki gets |
