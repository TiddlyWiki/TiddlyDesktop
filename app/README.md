# TiddlyDesktop Quicksilver

The from-scratch desktop app. Why it is built this way: [`../DESIGN.md`](../DESIGN.md).

```
npm install
npm start               # run it
npm test                # open, edit, save and reopen real wikis of many versions (Linux needs xvfb)
npm run bench           # time from launch to window, ghost and live TiddlyWiki
npm run pack            # unpacked build for this platform in dist/
npm run dist            # installers for this platform
```

It keeps its data in its own folder, `TiddlyDesktop-Quicksilver`, and does not touch an installed TiddlyDesktop.
Backups go where earlier versions put them: `<wiki>.html_backup` beside the wiki.

| Path | What |
|---|---|
| `src/main.js` | Puts the window on the screen, then loads the rest |
| `src/shell.js` | Windows, menus, dialogs, messages |
| `src/brain/` | Saving, the wiki list, folder-wiki servers. Plain Node, to be shared with Android |
| `src/shim/` | The save hooks each wiki gets |
| `src/landing/` | The landing page: ghost, boot, and the TiddlyWiki plugin |
