# TiddlyDesktop Quicksilver for Android

The same TiddlyDesktop as in [`../app`](../app/README.md): the original landing page, booted by the backstage
wiki on Node, with the same code for saving, backups and folder wikis. Why it is built this way:
[`../DESIGN.md`](../DESIGN.md#android).

```
(cd ../app && npm install)        # TiddlyWiki, and the parts shared with the desktop version
./gradlew assembleDebug           # app/build/outputs/apk/debug/app-<abi>-debug.apk
./gradlew installDebug            # on the connected phone
node test/run.js <device>         # everything below, on a phone or an emulator
```

Needs a JDK (17 or newer), Node, and the Android SDK (`ANDROID_HOME`) with platform 36 and build tools 37.0.0.
The first build fetches Node for Android from the Termux project and checks it against the checksums of their
package index. Runs on Android 7 and later, on 64-bit ARM and x86 devices.

A release is signed with the key of the project, see [*Releases and tests on GitHub*](../app/README.md#releases-and-tests-on-github). To do the same here: `ANDROID_KEYSTORE_FILE`,
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` in the environment, then `./gradlew assembleRelease`. The number that Android compares, `versionCode`, comes from the version:
`0.1.0-preview.24` is 100024, and `0.1.0` is 100999.

It installs beside the preview app and beside the old one: its id is `com.tiddlywiki.tiddlydesktop.quicksilver`.

| Path | What |
|---|---|
| `app/src/main/java/…/Shell.kt` | Windows, links, dialogs: what `app/src/shell.js` is on the desktop |
| `…/Page.kt` | A web view, what it may load, and the bridge between its page and the app |
| `…/Activities.kt`, `Screen.kt` | The wiki list, one screen per wiki, Settings, Help and Backstage |
| `…/Panel.kt` | What a pull at the top of a wiki brings: finding text, its size, links |
| `…/Picker.kt` | A list with a search field: tiddlers to link to. Also the entry in the menu for a selected text |
| `…/Brain.kt`, `Http.kt` | Starts Node and talks to it over a socket in the app's private folder |
| `…/Paths.kt`, `Chooser.kt`, `Downloads.kt` | Android's file pickers, real paths for picked files (`File.path`), exports |
| `…/Documents.kt` | Lends a PDF or the like that a wiki links to, and nothing else, to the app that shows it |
| `…/Printing.kt` | Android's screen for printing, for the wikis and their windows |
| `…/Scan.kt`, `page/scan.html` | Reads the code of a computer to sync with, see [`../SYNC.md`](../SYNC.md) |
| `…/Speech.kt` | What the app says itself, in the language of the backstage wiki |
| `…/Notes.kt`, `Pictures.kt` | Notes from the share menu and the widget, and the picture a wiki shows while it starts |
| `…/Fingers.kt` | Opens encrypted wikis with a fingerprint or the face |
| `node/main.js` | The Node side, around the desktop version's `app/src/brain` |
| `page/host.js` | Gives the desktop version's page scripts the few parts of Electron they use |
| `scripts/` | Gradle runs these: fetch Node, pack TiddlyWiki and the plugin, prepare the languages |
| `test/` | Drives the app from outside, through adb and Chrome's debugging protocol |
| `app/src/androidTest` | A small app that acts like a cloud: it offers a picture that has no path. Only for the tests |

## Testing

`node test/run.js <device> [group…]` clears the app's data and works in `Documents/TiddlyDesktop test`, which it
empties. Groups: `list`, `old`, `current`, `classic`, `folder`, `choose`, `reports` (what people have reported for the earlier TiddlyDesktop), `attachments`, `system`, `quick`, `guard`,
`history`, `find`, `unsaved`, `view`, `renew`, `plugins`, `links`, `website`, `locked` (what waits for the password of an encrypted wiki), `called` (links from other apps), `newer`, `pick`, `writing`, `whole` and `wholewriting` (the whole screen), `look`, `picture`, `crash`,
`folders`, `languages`, `printing`, `sync` (with a computer that runs in the test itself, which only an emulator finds), `external` (attachments, all of it only after `./gradlew installDebugAndroidTest`), and `video`, which
needs the internet. It expects a debug build and a phone set to English.
`fingers` needs an emulator with a screen lock and one finger in its settings, registered with `adb emu finger touch 1`. Without that it is left out.

The Android 10 emulator image without Google Play carries WebView 74, which can not draw text properly there, not
even in its own test browser, and sometimes ends the app over it. This helps on such an image:

```
adb shell "echo '_ --disable-gpu-rasterization --disable-oop-rasterization' > /data/local/tmp/webview-command-line"
```

`adb logcat -s TDTRACE` shows how long each step of a start takes.
