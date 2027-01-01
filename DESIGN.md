# TiddlyDesktop X: design

The working title was *Quicksilver*, and the branch is still called `quicksilver`. It was cut from `master` (e5e3a08).
Status: Electron is decided. The first desktop version is in `app/`. Measurements were taken on 2026-12-26 on one
Linux machine.

## Requirements

1. Very fast.
2. Full TiddlyWiki5 functionality, with the TiddlyWiki core unmodified.
3. The landing page is the original one: `app/plugins/tiddlydesktop`, a copy of its plugin that was changed only so that it can be translated, in a TiddlyWiki5 that
   the hidden backstage window boots on Node. The palette and theme chosen there style it.
4. Saving works for TW5 single files, TiddlyWiki Classic single files, and folder wikis through the Node server.
5. Windows, macOS (including older versions) and Linux.
6. An excellent Android app.
7. No Tauri.

## Decision: Electron on desktop, Kotlin + WebView + Node on Android

### Measurements

Medians. Virtual X display, software rendering. TiddlyWiki 5.4.0.

Real landing page (`WikiListWindow`, one language), launch to rendered, pristine core, n=4:

| Runtime | Landing page rendered |
|---|---|
| Electron 45.8 | 550 ms |
| NW.js 0.123 (newest) | 698 ms |
| NW.js 0.114 (used by the preview) | 804 ms (measured with the preview's boot caches) |

Single-file wiki in a bare window, launch to rendered, and memory (PSS), n=7:

| Shell | 2.5 MB wiki | 7.7 MB wiki | Memory, 2.5 MB wiki |
|---|---|---|---|
| Electron 45.8 | 551 ms | 1005 ms | 304 MB |
| NW.js 0.114 | 838 ms | 1553 ms | 506 MB |
| Native window + WebKitGTK | 864 ms | not finished in this run | 327 MB |

In an earlier, quieter run the 7.7 MB wiki took 716 ms in Electron and 987 ms in WebKitGTK.

Opening the 7.7 MB wiki from an app that is already running takes 500-750 ms in every runtime. That is
TiddlyWiki booting, not the shell.

Not measured: the preview app itself, Windows, macOS, Android, a real GPU.

### Why not the others

- **NW.js**: works, but starts slower, uses more memory and is larger (491 MB unpacked against 275 MB).
  Its isolation depends on `nwdisable` + `nwfaketop` + `node-remote`; Electron sandboxes per window.
- **Our own native shell**: three engines (WebView2, WKWebView, WebKitGTK) to support. WebKitGTK was
  slower than Chromium here. On macOS the system WebView is as old as the OS, so older Macs would get
  the oldest engine.
- **Rust to WebAssembly**: WASM cannot open windows or files, and the time goes into TiddlyWiki's own
  JavaScript and the DOM. It would add a build chain without removing the cost.
- **V8 startup snapshots**: Node aborts when a snapshot contains an extra `vm` context, and TiddlyWiki
  evaluates its modules in one. This would need a patched core.

### Older macOS

| Electron | Chromium | Oldest macOS |
|---|---|---|
| 45 (main build) | 156 | 13 |
| 43 | 150 | 12 |
| 37 | 138 | 11 |
| 32 | 128 | 10.15 |

Proposal: a main build, plus one **legacy Mac build on Electron 32** covering 10.15 to 12. Its Chromium
no longer gets security fixes, so the download page must say so. The full test suite passes on Electron 32
on Linux; no Mac has been tried yet.

## Architecture: one brain, two shells

```
                 brain (plain Node, no GUI code, shared by desktop and Android)
                 list addresses · save engine · backups · folder-wiki servers · search
                      |                                         |
      desktop shell: Electron                     Android shell: Kotlin
      windows, menus, tray, dialogs               activities, share sheet, widget
      backstage window: Node + DOM, boots TW5     landing page: Node serves, WebView renders
                      |                                         |
                 page shim (shared): the save hooks injected into each wiki
```

- **Backstage (desktop)**: as in every TiddlyDesktop, a hidden window boots the wiki `user-config-tiddlywiki`
  once, with Node and the DOM together, and renders `WikiListWindow`, the settings and the help into windows of
  their own. The wiki list, titles, icons and settings are tiddlers in that wiki, in the original format, so an
  existing `user-config-tiddlywiki` folder can be used as it is. The markup of the wiki list is byte for byte
  what the original produces.
- **The picture of a wiki in the list** is its favicon. A script in the page (`icon` in `page-tasks.js`, the same on the phone) reports it whenever it changes,
  and says so when there is none any more: TiddlyWiki itself leaves the old one in the page when `$:/favicon.ico` is deleted. It says nothing before the
  wiki has started, so one that sleeps or asks for its password keeps its picture. A sync tells the list by itself, as the wiki need not be open.
- **The list of an earlier TiddlyDesktop** (`earlier.js`) is looked for a moment after the first start, where NW.js puts it. The question is a part of the
  wiki list and not a dialog, so nobody has to answer it before going on; it stays until there is an answer, and the settings can do it at any time, also from
  a folder that somebody chooses. The old folder is only read, by TiddlyWiki itself, in the helper. What is here already stays; what comes over is everything
  else but what passes (`$:/state/`, open tiddlers) and changed parts of the program, which would hide the new ones. Of a changed `WikiListWindow` only the title is taken, as
  that is where the setting for it keeps it. For a wiki without a picture, the earlier one kept the text "favicon.ico" as its picture; that is left out. If a
  plugin or a module comes over, the backstage wiki starts anew. A program started with `--user-data-dir` looks only in that folder, never at the usual place.
- **What the plugin needs from its host**, `$tw.desktop`, is rebuilt in `src/backstage/`: `windowList`,
  `backstageWindow`, `gui`. So are three things of NW.js: `File.path`, and the browse widget's `nwsaveas` and
  `nwdirectory`. `File.path` also works inside wikis, where TiddlyWiki's external attachments depend on it.
- **External attachments in a wiki folder** (issue 238). The plugin only works at a `file:` address, and TiddlyWiki's server gives out only what is in `files`. So the app
  takes the place of the plugin's hook in the page (`attach` in `page-tasks.js`), follows the same setting, and copies the file into `files`
  (`take` in `attachments.js`). Core and plugin stay as they are. The hook is replaced and not added, because TiddlyWiki gives each hook what the one before has returned.
- **Choosing files on Linux** (issue 314). Chromium's own dialog begins at "Recent" every time. So on Linux a click on a field for files goes to the app (`pick.js`), which asks with a dialog that
  begins where the last one was, and hands the answer to the field through the browser's debugging interface: nothing else can make a file that has a path. Without a portal, Electron 45
  (Chromium 156) shows a dialog of GTK in which "Cancel" is the default button, so Enter and a double click choose nothing. That is so with and without us; Electron 32 did not have it.
- **Packages for Linux** (issues 14, 247, 323). Chromium needs user namespaces for its sandbox, and Ubuntu since 23.10 gives them only to programs with an AppArmor profile. The `deb` brings one. Where
  there are no user namespaces at all, it makes `chrome-sandbox` belong to root instead. Its folder has no space in its name, as Chromium does not find that helper otherwise. The `tar.gz` starts
  through a script, because without a sandbox Chromium ends before anything of ours runs. The AppImage starts itself with `--no-sandbox` there.
- **Tray**: the original's icon and menu. As in the original, the program ends with its last window.
- **Instant start**: the main process puts the wiki list window up before it loads anything else. The window
  first shows its *ghost*, the list as last seen (at the very first start, an empty list rendered when the app
  was built). Opening a wiki works at once; any other click, and anything typed into the search, is passed on
  to the real page. That window then opens the backstage window, which renders the list before its own page.
- **Wikis**: sandboxed windows with no Node. They reach the brain only through the page shim.
- **Embedded videos**: YouTube plays only for a page that says who it is, and pages at `file://` or on our own
  scheme say nothing. For everything a page embeds, the app sends `Referer: https://com.tiddlywiki.tiddlydesktop`,
  the form YouTube prescribes for apps. In every window: wiki list, backstage, both kinds of wiki, pop-ups.
- **Escape hatch** (not built yet): a per-wiki "trusted" setting opens a folder wiki in a Node-enabled window like the
  backstage, for plugins that need Node in the window. Off by default, stored outside the wiki.

## Saving

Checked by `npm test` in the real app: open, edit, save, close, reopen, compare. File names contain `ü`, `#`, `&`
and `%`; content contains Japanese text and `</script>`.

| Wiki | How it loads | How it saves | Tested |
|---|---|---|---|
| TW5 file, 5.1.23 and later | its real `file://` address | `$tw.customSaver`, TW5's official host hook | 5.1.23, 5.2.7, 5.3.6, 5.5.0-prerelease |
| TW5 file, older | its real `file://` address | the TiddlyFox protocol | 5.1.0, 5.1.11, 5.1.17, 5.1.22 |
| Classic file | its real `file://` address | `window.saveFile` / `loadFile` / `getLocalPath` from the host | 2.3.0, 2.4.1, 2.6.5, 2.10.2 |
| Folder wiki | its own `http-wiki://` origin | TiddlyWiki's own `--listen` server and sync adaptor | 5.5.0-prerelease |

The program comes with TiddlyWiki 5.5.0-prerelease, and with 5.5.0 as soon as that is released. The prerelease is not on
npm, so `app/package.json` names a commit of TiddlyWiki's `master`. New wikis and updated ones get this version too.

Rules:

- One save function: temp file, fsync, atomic rename. Keep the preview's symlink and file-mode handling. A file with hard links is written
  in place, or its other names would keep the old wiki (issue 348).
- A window may write only its own file, plus Classic's backups beside it.
- The server of a wiki folder may write only into that folder. For what the wiki takes from elsewhere (`includeWikis`, `tiddlywiki.files`, `default-tiddler-location`), the user is asked once. The server
  says what it is after it has read the wiki (`outside.js`), before any page has it, and starts again with more rights if the answer is yes. The answer is kept with the real path, so a link that leads elsewhere later is a new question.
  The settings can take it back (`permissions.js`): the server finishes what it has accepted, and starts again with less rights. The folder with the program's own data is never asked about. A wiki that another device may write into gets none of this.
- A wiki may read its own folder, and files the user has dropped or picked in it. For other pictures, sound,
  video and PDFs elsewhere, the user is asked once per folder. Nothing else is readable.
- A folder wiki that is closed right after an edit finishes saving instead of asking about unsaved changes.
- Failure is always reported to the wiki, so it stays marked as unsaved.
- A write-protected file is never written (issue 352). A rename asks only the folder, so the file has to be asked first.
- A link in a wiki opens documents and folders. Everything else is only shown in its folder, as a wiki must not be able to start programs.
- A full disk must never cost the old wiki: writing in place is only tried when the folder refuses a temp file, or for hard links after the
  temp file has been written. If it fails half way, the old text is put back.
- A folder wiki's server is stopped only after it has written everything. It accepts edits a moment before
  they reach the disk, so killing it with the window would lose the last one.
- If that server dies, the next one first gets every edit the dead one had accepted in its last 10 seconds. The page
  takes them for saved, and would even delete them once the new server does not list them.
- A server that hangs is replaced. It has 20 seconds to run its first line, 3 minutes to start TiddlyWiki, and then may
  owe an answer for a minute without a sign of life. One that is only slow gives that sign and is left alone.

Traps already found:

- TiddlyWiki's server deletes a file with several tiddlers when one of them changes or is deleted, and the others are gone from the disk. In `folder-child.js` the others
  get files of their own first. With `retain-original-tiddler-path` the new file can have the name of the old one and take its place, so it gets a number then.
- A tiddler that TiddlyWiki's server can not write is tried again forever, and those that come after it in the order of their titles are never saved. The page has been told that all is well. So a tiddler from elsewhere that may not be
  written there gets a file in the wiki, which is then read after the others.
- For a changed tiddler in a file with several of them outside of the wiki, TiddlyWiki makes a file name from the whole path, with `%2F` in it, and deletes the file, and the folder if it is empty then. `folder-child.js` replaces the one tiddler in a `.json`, and
  leaves other files alone.
- Under Node's permission model, `fsync` is not allowed at all, so `writeWiki()` can not be used in the server of a wiki folder.
- Classic keeps its options in cookies, and Chromium has none for `file:`. `preload.js` keeps them in the storage of the page.
- Classic 2.6 has its own `Array.prototype.find`, which takes a value and not a function. What runs in the page must not use `find()`.
- TiddlyWiki's external attachments switch themselves on only when the address starts with `file:`. A private
  origin for single-file wikis, as first built, silently disabled them.
- In Electron 32, a call into a page that crashes, is loaded again or is closed at that moment never ends. Newer ones report
  an error. `ask-page.js` does so in all of them, and everything that asks a page goes through it.
- Electron 32 stops all asynchronous file access in windows that share a process once the first of them is
  destroyed. The backstage family is therefore only ever hidden, never closed, until the program ends.
- If Electron 32 ends right after its windows have closed, it uses freed memory of V8 in some of the runs (about 7% of those in a test with several
  windows), and then runs on at full load with nothing to be seen. Half a second in between avoids it: none in 146 runs. Electron 45 does not do it.
- A file dropped on a row of the wiki list is swallowed by the droppable widget that reorders the rows, in the
  original as well. The host passes it on to the droplink widget.
- TW5's sync adaptor only activates when the protocol starts with `http`, so a `wiki://` scheme would
  silently break folder wikis. Hence `http-wiki://`. An intercepted `https` origin also worked in the spike,
  but would have sent all of a wiki's web traffic through our code and blocked plain `http` services.
- TW5 before 5.1.23 decodes its address twice, so a `%` in the path breaks its saver. It is shown an alias.
- Node 20 (Electron 32) crashes when the permission model is given both `folder` and `folder/*`.
- Classic decodes its URL with `unescape()`, which mangles non-ASCII paths. The host supplies the path.
- Classic up to 2.6 redeclares its save functions, so the shim sets them again at `DOMContentLoaded`.

## The look

The landing page keeps its original structure. A second plugin, `app/plugins/tiddlydesktop-x`, is loaded beside the original one.
It gives the page its look and adds what is new.

- **The palette and the theme of the backstage wiki decide.** All colours come from the palette, also those that some
  palettes have for the wiki list. Fonts, sizes and a page picture come from the theme. The look itself is only shape
  and space.
- **Light or dark** only decides how the browser draws controls and scrollbars. It follows the palette's `color-scheme`,
  as in TiddlyWiki, not the system.
- *Settings → Look* offers palette, theme, and the look of earlier versions. A browser without `color-mix()` and `:has()`
  (before Chrome 111, on phones that get no updates) shows that one by itself.

## Ideas

All of them are built. What turned out different from the plan is said here.

1. **Portless wikis.** The unmodified TiddlyWiki server listens on a Unix socket (named pipe on Windows,
   untested) instead of a TCP port. Other machines, browsers and apps have no port to connect to.
2. **Wikis at home.** Single-file wikis run at their true `file://` URL, so Classic's "am I local?" checks and
   TW5's external attachments are right. This replaces most of the preview's Classic workarounds.
3. **Compile cache from outside.** Node's `vm` is wrapped before a folder wiki's server boots, with no core patch. It gives
   15 to 23 ms, less than the 40 ms expected. One process makes the cache, the servers only read it. Desktop only.
4. **Ghost frame for wikis.** A picture stands in while a wiki starts. It is taken a moment after the start, not when the
   wiki closes, because that is what the next start looks like. Never of encrypted wikis, and a wiki that gets a
   password loses its picture. Needs Android 8 there. The same kind of picture stands in while a wiki sleeps, and while it
   is loaded again because a sync has changed a plugin or a setting, or a Classic wiki. Electron paints an `ImageView` behind the page unless it has a layer of its
   own, which `setBackgroundBlur(0)` gives it. A test looks at the screen for that: the view being there says nothing.
   The Electron for older Macs has no such call, so there the empty window is seen for a moment when a wiki is loaded again.
5. **Save guard** (`brain/guard.js`, `merge.js`). A copy of the file as it was loaded is kept while a wiki is open. If something
   else has changed the file, saving merges the two tiddler by tiddler, and asks only about those changed on
   both sides. If they can not be compared (encrypted, or another form), nothing is overwritten without asking. A page without unsaved
   changes gets what has changed at once, see *Other programs* under *Later additions*. Not for folder wikis: their server owns the files.
6. **Time machine** (`brain/history.js`). Each saved version is stored as the pieces that were new in it: 2.2 MB for a first
   version of 10 MB, then only the changes. Older versions are thinned out. One tiddler or the whole wiki can go back.
   The plain copies in the backup folder are made as before.
7. **Search everywhere** (`brain/search.js`). The search field also looks through the tiddlers of all wikis in the list, open or
   not, in a thread of its own. 80 MB in 8 wikis: 0.5 s the first time, 20 to 40 ms after that.
8. **Quick capture.** A key, the tray, or `--note` opens a small window. On Android: the share menu, a widget, and the menu of the
   app's icon. Notes wait in the inbox of the landing page and leave it once the wiki they went to is saved.
   Wayland desktops such as Hyprland give programs no keys of their own, hence `--note` and `--search`.
9. **Hibernation.** After 30 minutes without use, a saved wiki's process ends and its picture stays. That frees about
   270 MB for a small wiki; it is back in about 0.4 s, at the same place. Never with unsaved changes, an open editor, sound, or a
   password. Android does this by itself.
10. **Golden wikis.** `.github/workflows/golden-wikis.yml` runs all tests on Linux, Windows, macOS and an Android emulator.
    Its first run (26 December 2026) found three faults in the app, all of them corrected, and several habits of a fast
    Linux computer in the tests. On macOS all but two checks passed at once. One did not
    know that a Mac program stays in the Dock when its last window closes. The other waited 24 s for the backstage, once,
    while other tests ran beside it, and 4 to 7 s in the tenth run. By itself it takes 1.3 to 3.3 s, also with three
    processors kept busy, and up to 6.5 s at the very first start. Turning off the lower priority of hidden windows
    (`--disable-renderer-backgrounding`) gains nothing: compared by turns, two times on both kinds of Mac. The tenth run was the first in which all tests passed on all six machines.

*Create new wiki* begins with an empty wiki file and an empty wiki folder, both made from the TiddlyWiki that comes with the
program, so they need no network. The templates and the clones of the original follow below. Editions from
the user's own folders are among the templates, see *Plugins* under *Later additions*.

Traps found on the way:

- A wiki has to be asked about unsaved changes *before* its file is compared. The other way round, a save between the
  two questions looks like a change from outside.
- On Android all pages share one thread. A message box in a wiki also stops the page that asks which version to keep.
- TiddlyWiki turns `--` into a dash, in stylesheets too when they contain wikitext with its usual rules.
- Our cache was in a folder named `cache`. Chromium keeps its own in `Cache`, which on Windows and macOS is the same
  folder, and ours is emptied before it is filled. Names in the data folder must differ in more than their case.
- TiddlyWiki compares its address with that of a file as text, to store the way from one to the other. Node writes `~`
  as `%7E` and Android writes `&` as `%26`, TiddlyWiki does neither. So the address is written as `encodeURI` does it.
- A tiddler of a folder wiki has its fields in another order after the wiki has been opened again. The history puts them
  in order first, otherwise every such tiddler looks changed.

## Later additions

All of these are on the desktop and on Android.

1. **No edit is lost** (`brain/drafts.js`, `unsaved` in `shim/page-tasks.js`). A page tells the program what it has not saved: changed
   tiddlers, deleted ones, and what is being typed. This is on the disk about a second later, or at once when the wiki is left, outside the wiki. After a
   crash, a power cut, or when Android has ended the app, the wiki offers what is missing. *Not now* keeps it for the next time.
   Only what the user has chosen to lose is dropped. The changes of an encrypted wiki are encrypted with its password.
   A page whose process has died is loaded again by itself. Not for folder wikis, which save every change anyway.
2. **Find in page.** Ctrl+F, F3, and Shift+F3. On Android the panel described below has it.
3. **Size.** Ctrl and + − 0, Ctrl and the wheel, and two fingers. On a Mac Cmd and + − 0, and two fingers: Chromium does not
   offer the wheel there. The size is kept for each wiki. On Android two fingers also
   work in wikis whose template forbids it, and the panel changes the size of the text, which then wraps anew.
4. **Update** (`brain/rebuild.js`). The wiki list says which TiddlyWiki each file has, and brings older ones up to date. Only
   TiddlyWiki itself and those plugins that come with it are replaced, by TiddlyWiki's own upgraders. The new file is built
   in the program and never runs the wiki's code. It is compared with the old one, tiddler by tiddler, before it is
   written, and the old one stays in the history. Tested from 5.1.0 on. Encrypted wikis and Classic are left alone.
5. **File to folder, folder to file.** Makes a second wiki and leaves the first as it is. It is made under another name, compared
   with the original, and only then gets its own name.
6. **Links between wikis** (`brain/links.js`). `tiddlydesktop:<file name>#<tiddler>` opens that tiddler in the wiki of this name: the one
   beside the wiki with the link, or else one in the list. So links survive a move of the whole folder and mean the
   same on a phone. *Links* in the list shows which wikis link to one. `file:` links with a tiddler work as well.
   **By typing its beginning** (`brain/suggest.js`): after `tiddlydesktop:` a list beside the line has the other wikis, and what follows is
   looked for in their names and in the tiddlers of all of them. After `#` there are only tiddlers. The page only says what is
   written at the cursor and where that is (`address()` in `shim/page-tasks.js`). The program finds, draws the list over the page and catches its keys,
   so a wiki never learns which others there are. It works in fields, CodeMirror 5 and 6, everything that is `contenteditable`,
   and editors that only have a hidden field or an `EditContext`. Those get the keys a person would press.
   **Making one while writing:** Ctrl+K, or a right click on the text, looks for a tiddler in all other wikis and writes the link at
   the cursor, the way TiddlyWiki 5, Classic or Markdown need it. What was selected becomes its text. If two wikis have the same file
   name, it gets the whole address. On Android the menu for a text that is held down has it, and the panel while somebody writes.
   **Copying one:** a right click on a tiddler. On Android from the panel, which can search all tiddlers of the wiki.

7. **Languages** (`brain/languages.js`, `brain/speak.js`, `translations/`). The language of the backstage wiki is the language of everything:
   the wiki list, settings, help, menus, messages, and what the Android app says itself. All languages of TiddlyWiki are there by name,
   but only the chosen one is filled in, because all of them together would make every start slower. The first start takes the language of the computer or phone.
   Each text is a shadow tiddler `$:/language/TiddlyDesktop/…`, English where a translation has none. The translated ones are in a small
   plugin made while running, so nothing but the choice itself gets into the user's folder. The texts of the program are kept for the
   next start, which speaks before TiddlyWiki runs. The first picture of the wiki list is made for each language when the program is built.
   Arabic, Persian and Hebrew go from right to left. How to translate: `translations/README.md`.
8. **Plugins, themes, languages and editions** (`brain/library.js`). *Plugins*, under *advanced* in the wiki list, shows everything that can be put
   into a wiki: what comes with TiddlyWiki, and what is in the folders that `TIDDLYWIKI_PLUGIN_PATH`, `TIDDLYWIKI_THEME_PATH` and
   `TIDDLYWIKI_LANGUAGE_PATH` name. `TIDDLYWIKI_EDITION_PATH` adds templates for new wikis. The settings can add more folders to each of the
   four, because a phone has no environment variables, and programs started from a desktop often do not get those of the shell. All of it
   ends up in these variables again, so folder wikis find the same things.
   A plugin brings along what it depends on. A number on the button and in the list says how many can be updated. A file gets the plugin itself,
   checked tiddler by tiddler like an update, and the state before is in the history. A folder wiki names it in `tiddlywiki.info`, which keeps the user's indentation.
   A plugin that a folder wiki has as a tiddler is renewed there, and one that is written in its folder `plugins` is not touched.
   What belongs to TiddlyWiki is made for the version of the program. In a wiki with an older TiddlyWiki it is brought up to date together with that.

9. **Spelling.** The settings have a switch for it, which works at once in all windows. On Android it is Android that checks, and has the switch. Chromium
   fetches the dictionary for the system's language from Google when the first window opens, so even who turns it off has got one by then.
10. **Other programs** (`brain/watch.js`, `brain/folder-watch.js`). What Dropbox, Syncthing, Git or an editor write into an open wiki is in its page a moment later, and takes the same
   way as what a sync has brought: `bring()` puts the different tiddlers in, or the wiki is loaded again at the same place. Never with unsaved changes or while somebody writes.
   - *A file* is asked for its time and size once a second. That works on a network drive and is the same on all systems. It has to be the same twice, as the other program may still be writing. Half a file, or
     one that is no wiki any more, changes nothing. A wiki with a password would ask for it again, so there the user decides, as soon as they are in that window.
   - *A folder* is watched by its own server, the only one that knows which tiddler is in which file. About 0.3 s after an editor has saved, the page has it. For network drives the server also looks through the names and times
     every 30 seconds, and when the user comes back to the window. 5000 files take 15 ms.
     TiddlyWiki itself reads the folder again, with all its rules for `tiddlywiki.files`, included wikis and several files with the same tiddler, but gets the files that are as they were without reading them. So the wiki is
     always as if it had just been opened. For `tiddlywiki.info` and plugins in the folder, the server starts again.
   - What the user has written and what is not on the disk yet comes first. What was in the file goes into the history, and so does what the user had written before another program has replaced it. If the folder is not there any
     more, because its drive has gone, nothing has been deleted.
11. **A message when there is a newer version** (`brain/newer.js`). The program contains a whole browser, so somebody who never hears of an update has old holes in it. Once a day it asks GitHub for the list of releases of the repository that it was built from,
   which `release.yml` writes into `package.json` as `releases`. Without that, as when it runs from its source, it asks nobody. Who has a preview hears of the next one, who has a release only of releases. It downloads nothing: nothing is signed yet, so it could not
   check what it gets.
12. **Links from other programs** (`brain/outside-links.js`, `src/scheme.js`). The links between wikis go by the name of a wiki, so the same address can stand in an e-mail. Only the system had to learn whom to ask. Every web page can have such a link too, and a browser
   may have been told to follow them without a question. So a link opens nothing but wikis in the list, and never by a path. Nothing beside a link on the command line counts. `tiddlydesktop://note?…` shows a note, and keeping it is up to the user.
   A bookmark (`BOOKMARK`) makes such an address from the page in the browser. An extension could do more, but it would need a shop for each browser, and permission to read every page. Windows passes on addresses of some 2000 letters, so a longer selection goes
   through the clipboard. An installer tells the system about the links; what is only unpacked asks first. On Linux that is a file in `~/.local/share/applications`. Without a desktop environment, `xdg-open` reads this file itself and understands no quotes, and GLib
   does not like a percent sign, so a program in a folder with such a name is started through a link.
13. **Remembered passwords** (`src/passwords.js`, `Fingers.kt`, `unlock` in `page-tasks.js`). TiddlyWiki asks for the password of an encrypted wiki before any plugin runs, in a form of its own. That form gets one more line, and a remembered password is put into it as the user would do it, so
   nothing in TiddlyWiki had to change. What was typed is handed over only when TiddlyWiki has accepted it. On a computer the key is with the system, through Electron's `safeStorage`. On Linux without a keyring, Chromium takes a key that is the same everywhere and says so only in the first letters of
   the result (`v10`), so that is refused. On Android there is a key for each wiki that works only right after a finger or a face, for keeping as well as for opening. The oldest version with a dialog for that is 9. Whether a phone can do it is found out by making such a key.
   On a Mac with Touch ID the wiki opens with that. Electron's `promptTouchID` only says yes or no, and macOS takes the password of the Mac or a Watch as well. A key in the keychain that needs a finger is only for programs that a developer known to Apple has signed. So the password is
   marked, before what `safeStorage` made of it and within that, too, so that it takes more than a change in `state.json` to do without the finger. Our reason becomes part of a sentence of macOS, “… is trying to …”, which is different in each language (`App/Password/Reason`).

A sync between computer and phone without a cloud: [`SYNC.md`](SYNC.md) says how it works, and how far it has been built.

**The panel on Android** has no button of its own, because a wiki should have the whole screen. It comes when a wiki is pulled down at
its top, or with Ctrl+F on a keyboard. A message says so once.

Traps found on the way:

- To TiddlyWiki's own comparison, 5.5.0-prerelease and 5.5.0 are the same version. Ours (`older` in `brain/files.js`) knows better,
  otherwise nobody with a prerelease would be offered the release.
- TiddlyWiki forgets an empty `text` field when it saves. A comparison must take an empty and a missing one as the same.
- A page can be changed before TiddlyWiki has finished starting, so the watching begins with the document, not with the wiki.
- When the address of an open TiddlyWiki changes, it makes a filter of the titles that are open, and one with a `]` in it breaks
  that. A tiddler "Filter error" opens instead. So the program puts a tiddler into the story itself.
- On Android a page that is given the focus lets TiddlyWiki's search field call the keyboard, and the next step back only closes that.
- Android may take seconds to end a closed screen. A wiki counts as closed when its page has been left, not when the screen is gone.
- CodeMirror takes no text while the page does not have the focus, so the focus goes back to the page before the link is written.
- TiddlyWiki starts with the cursor in its search field. That does not mean that somebody is writing.
- A link without a `target` makes Chromium ask the wiki whether it may go before anybody can say that it stays, and the user is asked
  about changes that are not saved. So such links get the target that TiddlyWiki gives its own.
- On Android the menu for a selected text ends the selection when it closes. Where it was is kept, and checked before it is replaced.
- On Android a link that opens a new window is first asked about in that window, not in the wiki with the link.
- A language that is filled in can still be an empty plugin. If that looks like one that is not filled in, it is filled in forever.
- Language plugins bring a title and subtitle for the wiki, "My TiddlyWiki" in their language. The backstage wiki needs its own.
- TiddlyWiki takes the first plugin of a name that it finds, and never sees another one further down its folders. So a file can get the newest of
  them, and a folder wiki only the first.
- Below a folder that somebody chooses there may be a whole disk. The search for plugins goes three folders deep, and leaves out `node_modules`.
- A header of a request to Node may have 16 KB. The texts of a language are longer and go in the body.
14. **A website from a wiki** (`src/shim/publish.js`, `src/brain/website.js`). TiddlyWiki can render static pages itself, but only on Node or as one large file, and the pages of the first kind have links and buttons that lead nowhere. Here, the page of the wiki makes them, with `$:/core/ui/ViewTemplate`
   in TiddlyWiki's own fake document, so all plugins, macros and colours of the wiki are in them, and single files work like folders. What comes out goes through the parser of the browser, which leaves no scripts, no `on…` and no `javascript:`. The page works for 150 ms at a time and hands over what it has,
   so the window stays usable, and the documentation of TiddlyWiki with 1,800 pages needs less than 20 seconds. A small file in the folder (`tiddlydesktop-website.json`) says which pages are ours and which name each has. So a page keeps its address when others come or go, only what is different is
   written, and nothing else in the folder is ever touched. If the wiki is closed half way, the old pages stay. Which files may come along is decided by the same function as for attachments, so another wiki in the folder is never among them.

## Android

Built in `android/`: Kotlin without further libraries, the system's WebView, and Node as a program of its own. The
landing page is the original plugin, booted by the backstage wiki, exactly as on the desktop.

- **Node** comes from Termux, as `libnode.so` in the app's library folder, because Android runs programs only from
  there. The names its libraries know each other by are shortened inside the files, so the phone needs no symlinks and
  no `LD_LIBRARY_PATH`. All of them meet Google Play's 16 KB page-size rule.
- **No ports.** A small Node process, the *brain*, uses the desktop version's `src/brain`. The backstage wiki and every
  folder wiki are further processes. All of them listen on sockets in the app's private folder, which no other app can open.
- **Addresses.** The wiki list and the backstage are at `https://backstage.tiddlydesktop.internal/`, folder wikis at
  `https://<id>.tiddlydesktop.internal/`, single files at their real `file://` address. The app answers these itself,
  through `shouldInterceptRequest`; nothing goes over the network. That function does not see what a page sends, so
  the page hands it over through the bridge first.
- **A request is written in one piece.** Node answers and closes the connection as soon as it has the last byte. Anything written after
  that fails, even a body of no bytes, and the answer is lost. That happened to about one request in a thousand. TiddlyWiki asks only
  once where to save, and without that answer it saves nothing until the page is loaded again. So `folder-child.js` also accepts what
  such a page sends, on all systems.
- **The page scripts of the desktop version run unchanged.** `page/host.js` gives them the few parts of Electron they use.
  The bridge asks for a key that only the page itself knows, because Android offers it to embedded pages too.
- **Files.** `File.path` is the real path of a picked file. That needs access to all files, which the app asks for when a
  wiki is first opened. The Play Store wants a justification for it.
- **External attachments.** A file that is picked is referred to where it is, a photo in `../../DCIM/Camera/` for example, and the wiki may
  show it without a question. A file that has no path, because it is in a cloud or in another app, gets a copy in a folder `files`
  beside the wiki, but only when the plugin is switched on. Android may open a changed copy of a photo to hide where it was taken.
  Then its own list of all files says which one it really is. For a wiki folder, both kinds of files go into its `files`, as on the desktop.
- **Fullscreen.** Android would draw the page in a second view, where a pull does not bring the panel, the menu for a selected text has no
  link to another wiki, and a link finds no place to go. So for the whole page the app hides the clock and the navigation bar
  itself, and tells the page what a browser would. The page goes up to the edge, beside the camera. In landscape it leaves the camera's side free. Only the CSS selector `:fullscreen` does not match then. Single elements, such as
  a video, get Android's own. Back ends both.
- **Printing.** `print()` does nothing in a WebView, so the app opens Android's screen for it, which makes PDF files as well. This works for
  the windows of a wiki, too, even for one that is closed right after `print()`. The margin is
  a centimetre, unless the wiki has an `@page` rule of its own.
- **Location.** For the message `tm-request-geolocation` of TiddlyWiki's Geospatial plugin (issue 346). The browser remembers such a yes for an
  address, and all wikis that are files have the same one, `file:///`. So it is told to remember nothing: the app keeps the answer itself, for each
  wiki and only while that is open. What a wiki embeds gets nothing. If the phone's location is switched off, the wiki gets an error at once, as
  the browser itself would let it wait for ever.
- **Saving** is the desktop version's: written beside the wiki, flushed, then renamed, so a wiki is never half written.
- **Every wiki is a card of its own** among the recent apps. Leaving one with unsaved changes asks. A folder wiki finishes
  saving instead.
- **Videos** play in every window. Pages at a web address say who they are by themselves. For what a single-file wiki
  or the help embeds, the app fetches the player's page itself and adds the `Referer` YouTube asks for.
- **Android ends things.** Node may go, the pages may go, or the whole app. Each comes back by itself, and a wiki offers what
  it had not saved.
- **Notes** are written to a file of their own first, because the backstage may not be running, and are deleted once they
  are in the backstage wiki and on the disk.
- **Packed plugins.** TiddlyWiki is thousands of small files, slow to unpack on a phone. The build gives every plugin the
  one-file form that TiddlyWiki's own loader accepts, and loads each both ways to make sure they are the same. Beside them is a list of
  their names and versions, `library.json`, because to read them all only to list them would take seconds.

On the test emulators the window is there after 0.2 s, the picture of the wiki list after 0.45 to 0.8 s, and TiddlyWiki
has taken over after 1.7 to 2.4 s. The first start, which unpacks, takes 2 to 3 s. Not measured on a real phone yet.

## Order of work

1. Desktop skeleton: the original landing page and backstage, the three wiki types, the save engine, golden-wiki tests. **Done, on Linux.**
2. Android on the same brain. **Done, on emulators with Android 10 and 16.** To do: real phones, 32-bit ARM.
3. Ghost frame, save guard, time machine, search, quick capture, hibernation. **Done.**
   Then drafts, find, size, update, file and folder, links between wikis, plugins. **Done.**
4. Windows and macOS builds, including the legacy Mac build.
5. Languages. **Done: all that TiddlyWiki has.** The translations are made by machine. Except for the German one, native speakers still have to check them.
6. Port from the preview what is still wanted: collaboration.
