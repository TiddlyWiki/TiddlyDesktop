# TiddlyDesktop X

A home for your [TiddlyWikis](https://tiddlywiki.com) on Windows, macOS, Linux and Android. It lists them, opens them, saves them, and looks
after them: TiddlyWiki 5 and TiddlyWiki Classic, as single files and as wiki folders.

TiddlyDesktop X is the new TiddlyDesktop, written from scratch. It has releases and settings of its own, and leaves an installed TiddlyDesktop alone. The wiki list is still the one you know from the earlier
TiddlyDesktop: a real TiddlyWiki, which you can style and change. What is underneath is new.

> [!WARNING]
> This is a preview. It is tested automatically with every change, but few people have used it so far. **Keep a copy of your wikis somewhere else.**

**In a hurry?** The [short guide](../GUIDE.md) has what you need to begin.

| Using it | Knowing more |
|---|---|
| [Install it](#install-it) | [How it looks and what it speaks](#how-it-looks-and-what-it-speaks) |
| [Coming from the earlier TiddlyDesktop](#coming-from-the-earlier-tiddlydesktop) | [Settings](#settings) |
| [Which wikis it can open](#which-wikis-it-can-open) | [Keys, tray and command line](#keys-tray-and-command-line) |
| [The wiki list](#the-wiki-list) | [On Android](#on-android) |
| [Saving, and never losing anything](#saving-and-never-losing-anything) | [Where it keeps its data](#where-it-keeps-its-data) |
| [Search and notes](#search-and-notes) | [Security and privacy](#security-and-privacy) |
| [Links between wikis](#links-between-wikis) | [What does not work yet](#what-does-not-work-yet) |
| [Plugins, themes, languages and updates](#plugins-themes-languages-and-updates) | [How it is built](#how-it-is-built) |
| [The same wikis on several devices](#the-same-wikis-on-several-devices) | [Development](#development) |
| [Working in a wiki](#working-in-a-wiki) | [Translating](#translating) |

## Install it

There is no public release yet. Until then, you can [build it yourself](#development). None of the files is signed, so every system warns about them once.

| System | File | At the first start |
|---|---|---|
| Windows 10 or newer | `win-x64.exe`, or `win-x64.zip` to run it without installing, also [from a USB stick](#on-a-usb-stick) | In the blue window: *More info*, then *Run anyway* |
| macOS 13 or newer | `mac-arm64.dmg` for Apple processors, `mac-x64.dmg` for Intel | Try to open it once, then *System Settings*, *Privacy & Security*, *Open Anyway* |
| macOS 10.15 to 12 | `older-mac-x64.dmg` | Open it with the right mouse button |
| Ubuntu, Debian, Mint | `linux-amd64.deb` | Install it: `sudo apt install ./` and its name |
| Other Linux | `linux-x86_64.AppImage`, or `linux-x64.tar.gz`, also [from a USB stick](#on-a-usb-stick) | Make the AppImage executable: `chmod +x` and its name. For the `tar.gz`, [see below](#the-targz-for-linux) |
| Android 7 or newer | `android-arm64.apk` | Allow the installation, and then the access to all files |

- **Nothing else is needed.** Node.js and TiddlyWiki come with the program.
- **On Linux, the `deb` is the best choice** where it can be installed. Ubuntu since 23.10 allows the sandbox in which each wiki runs only to programs that have been installed. There, the AppImage starts without
  that sandbox, and the `tar.gz` does not start at first, but shows the line that allows it.
- **The version for older Macs** has an older browser in it (Chromium 128) that gets no security updates any more. Take it only where the other one does not start.
- **It does not update itself.** On a computer, the new version takes the place of the old one, and the list and settings stay. On Android, a preview has to be removed first, because each has a
  key of its own. That also deletes what the app keeps itself: the wiki list, the settings, earlier versions, and changes that were not saved. The wikis stay in their folder.

### The tar.gz for Linux

Unpack it and start `./install.sh` in a terminal. It asks what you want:

- **Install it for you:** the program goes to `~/.local/share/tiddlydesktop-x`, with an entry in the menus and the command `tiddlydesktop-x` in `~/.local/bin`. HTML files can be opened with it, and links to tiddlers from other programs open in it. Its settings are in the usual place. It needs no root, apart from systems that allow the sandbox only with its help. There, it asks first.
- **Portable:** everything stays in one folder of your choice, with the settings beside the program, [see below](#on-a-usb-stick).

It then asks whether to set up your firewall for [the sync](#the-same-wikis-on-several-devices), if one is active. It knows `ufw` and `firewalld`, shows the command, and runs it if you say yes. You only type your password. Only devices in your own network get through. If you say no, `./install.sh --firewall` does it later, and removing TiddlyDesktop X offers to close the firewall again.

For a newer version, do the same with the new `tar.gz`: it takes the place of the old one, and wikis and settings stay. `./install.sh` also removes the installed one again. For scripts, there are `--install`, `--portable [folder]` and `--remove`. Without a terminal they ask nothing, and leave the firewall alone.

You can also start `./tiddlydesktop-x` right where you have unpacked it. Its settings are then in the usual place, but there is no entry in the menus.

### On a USB stick

On Windows, unpack `win-x64.zip` into a folder on the stick and start `tiddlydesktop-x.exe` in it. On Linux, unpack the `tar.gz`, start `./install.sh`, choose *Portable* and a folder on the stick. A program for one system does not run on the other.

**The format of the stick:** take exFAT, which works on both. Windows can also use FAT32, but Linux starts no programs from there, and `install.sh` says so. A new format deletes everything on the stick.

In the folder of the program there is another one called `data`. Because of it, everything the program keeps is in there: settings, wiki list, earlier versions. On the computer it leaves nothing of that.

- **On another computer** the stick may get another letter, or another folder on Linux. The program finds the wikis on it all the same, together with their earlier versions. Wikis that are on the computer are only there on that computer.
- **New wikis** go into the folder of the program, unless you choose another place.
- **Remembered passwords** do not come along, as each computer has a key of its own. TiddlyWiki asks for them again.
- **Entries on the computer:** none, unless you want one. On Linux, `./install.sh` asks whether you want an entry in the menus. With it, HTML files and links from other programs open in the portable one, too. It is only shown while the program is there. For the links, there must be no installed one. If you answer no another time, the entry goes. On Windows, links from other programs do not open in the portable one.
- **A new version:** end the program and unpack the new `zip` over the old one. On Linux, choose *Portable* and the same folder again. `data` and your wikis stay as they are.
- **The list of an installed TiddlyDesktop** can be taken over, see below.

If you delete the folder `data`, the program keeps its settings on the computer, like an installed one.

## Coming from the earlier TiddlyDesktop

Both can be installed side by side. The new one has its own list and settings, and changes nothing in those of the earlier one.

If there is a list of the earlier TiddlyDesktop on the computer, the wiki list asks at the first start whether to take it over. Then you get your wikis with titles, pictures
and tags, their order, the palette, the theme, the folder for backups, your templates and other tiddlers of the backstage wiki. If you say no, or your list is on
another computer, *Settings → Earlier TiddlyDesktop* does it later, also from a folder that you choose.

| System | Where the earlier one has its data |
|---|---|
| Windows | `%LOCALAPPDATA%\TiddlyDesktop\User Data\Default` |
| macOS | `~/Library/Application Support/TiddlyDesktop/Default` (from the documentation of NW.js, not tried) |
| Linux | `~/.config/TiddlyDesktop/Default` |

What is in the new list already stays as it is. Changes to the program's own tiddlers, such as another `WikiListRow`, do not come along, as they do not fit any more. Do not
have the same wiki open in both programs at once.

## Which wikis it can open

| Wiki | How it is saved | Tested with |
|---|---|---|
| TiddlyWiki 5, single file | into the file itself | 5.1.0, 5.1.11, 5.1.17, 5.1.22, 5.1.23, 5.2.7, 5.3.6, 5.5.0-prerelease |
| TiddlyWiki Classic, single file | into the file itself, with Classic's own functions | 2.3.0, 2.4.1, 2.6.5, 2.10.2 |
| Wiki folder | every tiddler is a file, written by TiddlyWiki's own server on Node.js | 5.5.0-prerelease |

TiddlyWiki itself is not changed in any way, neither in your wikis nor in the program. So everything that TiddlyWiki 5 can do works, plugins included. Encrypted wikis work as well.

**Encrypted wikis without typing the password each time.** Where TiddlyWiki asks for the password there is one more line, and it is off until you tick it. On a computer it says *Remember the password on this computer*, and from then on the wiki opens by itself.
On a Mac with Touch ID it says *From now on, open with Touch ID*, and the wiki opens once macOS has recognised you. You can always type the password instead, for example while the lid is closed.
On a phone it says *From now on, open with fingerprint or face*. *Settings → Permissions* shows whose password is remembered, and *Take back* ends it. See [Security and privacy](#security-and-privacy) for where the password is.

A file may be called `.html`, `.htm`, `.hta`, `.tw` or `.twd`.

A wiki folder needs a `tiddlywiki.info` with the plugins `tiddlywiki/tiddlyweb` and `tiddlywiki/filesystem`, or it can not be saved. Two things about its files are different from TiddlyWiki's own server:

- A tiddler in a folder below `tiddlers` stays there when you change it. TiddlyWiki does that only with `retain-original-tiddler-path` in `tiddlywiki.info`. If that is there, it counts, and so do the filters in `$:/config/FileSystemPaths`.
- If a file has several tiddlers in it and you change or delete one of them, the others get files of their own. TiddlyWiki 5.5.0-prerelease deletes the file, and with it the others.

**Wiki folders with parts from other folders.** A wiki folder can include other wikis (`includeWikis` in its `tiddlywiki.info`), or name files in other folders (`tiddlywiki.files`). TiddlyWiki saves a change to where the tiddler comes from.
When you open such a wiki, the program shows you these folders and asks whether the wiki may save there, too:

- **If you allow it,** changes are saved there. You are asked again only when another folder is added. *Settings → Permissions* shows what you have allowed, and takes it back.
- **If you do not,** what you change is kept in the wiki itself, and what you delete comes back the next time. You are asked again when you open the wiki again.
- **A few wikis have no place of their own for changes,** because their `tiddlywiki.files` names only other folders. They can only be opened if you allow it.

Files in other folders that have several tiddlers in them are treated with care, as other wikis may use them as well. In a `.json`, only the tiddler that you have changed or deleted is replaced. Others, such as `.multids`, stay as they are: what you change is kept in the wiki itself, even
if it may save there.

The TiddlyWiki that comes with the program, for new wikis and for wiki folders, is 5.5.0-prerelease at the moment. It becomes 5.5.0 as soon as that is released.

## The wiki list

**Adding wikis.** *Add wiki*, or drag files and folders into the window. A wiki that you open in any other way gets onto the list as well: with *File → Open File…*, from the
command line, or in your file manager with *Open with*.

**New wikis.** *Create new wiki* offers:

- an empty wiki file, or an empty wiki folder, made from the TiddlyWiki in the program, without the internet
- templates: the empty wiki from tiddlywiki.com, its prerelease, and your own. A template can be a file, a folder, or an address on the web
- your own editions, see [Plugins, themes, languages and updates](#plugins-themes-languages-and-updates)
- a copy of any wiki on the list

**Every wiki has:**

| | |
|---|---|
| its picture | the favicon of the wiki, or its initials. It changes when you change or delete the favicon |
| the version | which TiddlyWiki is in the file, and *update* if the program has a newer one |
| *open* | opens it in a window of its own, or brings that window to the front |
| *reveal* | shows it in the file manager |
| *history* | its earlier versions |
| *remove* | takes it off the list. The wiki stays where it is |
| tags | your own. A click on one above the list shows only the wikis that have it. For a colour, make a tiddler with the name of the tag in the backstage wiki and give it a field `color` |

**Under *advanced*:**

| | |
|---|---|
| *enable backups*, *reveal backups* | whether each save makes a copy, and where these are (for files) |
| *open at the start* | opens this wiki whenever TiddlyDesktop X starts (on a computer) |
| *group* | the group this wiki is in, or a new one |
| *links* | which wikis link to this one, and to which it links |
| *plugins* | plugins, themes and languages for this wiki. A number says how many can be updated |
| *sync* | keeps it the same on several devices |
| *make a folder of it…*, *make a single file of it…* | makes a second wiki of the other kind. The first one stays as it is |
| *website* | makes web pages of the wiki, see [A website from a wiki](#a-website-from-a-wiki). Not for Classic |
| Host, Port, Credentials, Readers, Writers | lets browsers on other devices use this wiki folder, see below |

**Groups.** *Add wiki → New group* puts wikis together under a name. A click on the name folds the group, so that a long list becomes a short one.

- **Putting wikis in:** drag them onto the group, tick them under *choose wikis*, or use *advanced → group* of a wiki. Each wiki is in one group at the most. For everything else there are tags.
- **The order:** groups come first, and can be dragged like wikis. Below them are the wikis that are in no group.
- **A folded group** still shows a wiki that has a question for you, such as another device that wants to sync it.
- **Removing a group** leaves its wikis on the list.

Drag the wikis to put them in another order. The search field finds wikis by their title, or by the name of their group, and also takes a [filter](https://tiddlywiki.com/#Filters), such as `[tag[Work]]`. Below the list it shows
what it has found in the tiddlers.

**A wiki folder for other devices.** As long as a wiki folder is open, any browser can use it if you give it a *Port*. `127.0.0.1` as the *Host* is only for this computer, `0.0.0.0` for the
whole network. *Credentials* names a file with users and passwords. Without a port, nobody else can reach a wiki folder.

## Saving, and never losing anything

- **A wiki is never half written.** The new version is written beside the old one, flushed to the disk, and then takes its place. If that fails, for example because the disk is full, the old
  one is still there and the wiki says that it has not been saved. A file that has a second name (a hard link) keeps it: there the text goes into the file itself.
- **Backups.** Each save of a TiddlyWiki 5 file first copies the old one to `<wiki>.html_backup` beside it. *Settings → Backups* can give another folder, and say how many to keep and how many minutes there have to be between two. Without that, all of them stay. TiddlyWiki Classic makes its own backups.
- **A write-protected file stays as it is,** and the wiki says why it has not been saved. Nextcloud, for example, locks a file like that while somebody else is working on it.
- **History.** Independent of that, the program keeps each saved version of a file or folder. It only stores what is new, so a hundred small changes to a large wiki take little more room than one version of it.
  You see what has changed in each, and can bring back a tiddler or the whole wiki. After 400 versions, older ones are thinned out: all of the last two days stay,
  then one an hour, and after a month one a day.
- **What you have not saved** is on the disk about a second after you have written it, outside the wiki. After a crash or a power cut, the wiki offers it when you open it again. For an encrypted wiki, this is encrypted
  with its password.
- **If another program writes into a wiki that is open,** such as Dropbox, Syncthing, Git or an editor, the page has the change a moment later, also in a wiki folder. Nobody has to load anything, and the wiki stays where you are in it.
  For a setting or a plugin, and in TiddlyWiki Classic, it is loaded again at the same place, but never while you are writing. Only a wiki with a password asks first, as you would have to type that again.
- **If you have changed something yourself** meanwhile, saving brings both together, tiddler by tiddler. It asks only about those tiddlers that were changed on both sides, and
  shows both versions side by side. Nothing is ever written over without a question. A wiki folder saves each tiddler at once, so there what you have written counts, and the other version is in the history.
- **Closing** a wiki with unsaved changes asks first. A wiki folder saves every change at once and finishes that before it closes.

## Search and notes

**Search** looks through the tiddlers of all wikis on the list, open or not, files, folders and Classic. A click opens the wiki at that tiddler. The key Ctrl+Shift+Space brings up the search from any program.
Encrypted wikis can not be searched.

**Notes.** Ctrl+Alt+Space opens a small window from any program. On a phone, share a text or a picture with TiddlyDesktop X. Notes wait in the *inbox* above the wiki list until you give each a wiki, and they stay there until
that wiki has been saved.

Both keys can be changed in the settings (on a Mac they begin with Cmd). They only work while TiddlyDesktop X runs. *Settings → Start and tray* can keep it running in the tray.

## Links between wikis

A link can lead to a tiddler in another wiki:

```
[ext[Pancakes|tiddlydesktop:Cookbook.html#Pancakes]]
```

It goes by the name of the wiki, not by its folder. So it still works when both wikis have been moved, or are on another computer or a phone.

You need not write this by hand:

- **By typing its beginning:** write `tiddlydesktop:`, and a list beside the line shows where the link can go. See below.
- **While writing:** right-click the text, or press Ctrl+K, and look for a tiddler in all your other wikis. What you have selected becomes the text of the link.
- **From the other side:** right-click a tiddler, choose *Copy link to…*, and paste it into another wiki.

*links*, under *advanced* in the wiki list, shows which wikis link to one.

### The list while you type

| You write | The list has |
|---|---|
| `tiddlydesktop:` | your other wikis |
| `tiddlydesktop:pan` | wikis with *pan* in their name, then tiddlers with *pan* from all of them |
| `tiddlydesktop:#pan` | only tiddlers, from all wikis |
| `tiddlydesktop:Cookbook.html#pan` | only tiddlers of this wiki |

It looks in the titles, the tags and the texts. Choose with the arrow keys and Enter or Tab, or with a click. That writes the whole link, with the title as its text. Within a link that you have begun, such as
`[ext[my text|tiddlydesktop:pan`, it writes only the address. Choosing a wiki without a tiddler writes its name, and `#` leads on to its tiddlers. Escape puts the list away. On a phone, tap an entry.

This works in the fields and editors of TiddlyWiki 5 and Classic, in CodeMirror, and in editors that other plugins bring along. In a few of them, such as Ace, you write the closing brackets yourself.

Of an encrypted wiki, the list has only the wiki itself. The wiki you write in is not in it.

### Links from other programs

The same address works in an e-mail, a calendar or a task list. The envelope beside a tiddler that the search has found copies it. A link opens the tiddler, and starts TiddlyDesktop X if need be, on every device that has a wiki of this name in its list.

After an installation on Windows, macOS or Android, or of the `.deb`, your system knows such links already. For the AppImage and what is only unpacked, switch it on in *Settings → Links and web pages*.

**Keep a web page.** *Settings → Links and web pages* has the address for a bookmark in your browser. A click on it opens a new note with the title and the address of the page, and what you have selected there. You keep it or not. On a phone, share the page with
TiddlyDesktop X instead.

The bookmark uses an address that other programs and scripts can use as well: `tiddlydesktop://note?title=…&text=…&url=…`

Every web page can have such links, so they can do little: they open only wikis that are in your list, by their names and not by their places, and a note is only kept when you say so.

## Plugins, themes, languages and updates

**Plugins.** *plugins*, under *advanced*, lists everything that can be put into this wiki, in the three parts *Plugins*, *Themes* and *Languages*. It installs, updates and removes them, and brings along what a plugin depends on. A
single file gets the plugin itself, a wiki folder gets its name in `tiddlywiki.info`. The state before stays in the history.

The list has what comes with TiddlyWiki, and what is in your own folders. They are named by the variables that TiddlyWiki uses on Node.js, or in *Settings → Plugins and editions*:

| Variable | For |
|---|---|
| `TIDDLYWIKI_PLUGIN_PATH` | plugins |
| `TIDDLYWIKI_THEME_PATH` | themes |
| `TIDDLYWIKI_LANGUAGE_PATH` | languages |
| `TIDDLYWIKI_EDITION_PATH` | editions: wiki folders to begin with. They are templates under *Create new wiki* |

**A newer TiddlyWiki.** *update* brings a TiddlyWiki 5 file up to date, with the plugins that come with TiddlyWiki. The new file is compared with the old one, tiddler by tiddler, before it is written. The old one stays in the
history, so you can go back at any time. Encrypted wikis have to be updated by hand, and Classic can not be updated.

**From a file to a folder, and back.** The wiki list makes a second wiki of the other kind, compares it with the first, and leaves the first as it is. Pictures and other files that belong to it come along.

## The same wikis on several devices

What you write on one device is on the others a few seconds after it has been saved. It goes directly from device to device in your own network. There is no account and no cloud.

1. One computer is in the middle, best the one that runs most often. There: *Settings → Devices → Add a device…*
2. On the phone: *Settings → Devices → Connect to a computer…*, and scan the code. For another computer, copy the code and paste it there.
3. Both show a number of four digits. Compare them, and confirm on both.
4. In the wiki list, under *advanced*, *sync* says which devices get this wiki.

What to know:

- **It works tiddler by tiddler.** Changes to different tiddlers come together by themselves. If the same tiddler was changed on both sides, that one waits, and you choose, on either device.
- **In an open wiki,** what you have written on the other device appears by itself, and the page stays as it is. If you have unsaved changes, it comes when you save. If a plugin or a setting of the wiki has changed, and in Classic, the wiki is loaded again at the same place.
- **It takes** files, wiki folders, and the pictures, sounds, videos and PDFs that belong to them.
- **Every sync can be undone,** as both sides keep the version from before in the history.
- **A phone syncs while TiddlyDesktop X is open** there.
- **A firewall** on the computer in the middle has to let it through. *Settings → Devices* shows the number of the port, for TCP and UDP. With `ufw` on Linux, for port 26000 and a network 192.168.1.x:
  `sudo ufw allow from 192.168.1.0/24 to any port 26000`. The `install.sh` of the `tar.gz` [does this for you](#the-targz-for-linux). Windows asks once: allow it for private networks. The phone and the router need nothing.
- **Only connect devices of your own.** A wiki can contain programs, so whoever can write into your wiki can do what a wiki can do.

[`SYNC.md`](../SYNC.md) has the rules, the protection, and what has been tried.

## A website from a wiki

*advanced → website → Make the website* makes a folder with a web page for each tiddler, a list of all of them, and a first page with the tiddlers that the wiki begins with. The folder is ready to be uploaded to any web server. There is no program in it: whoever visits the pages can
read them and follow the links between them, and nobody can change anything.

- **What is in it:** all tiddlers, or only those with a tag that you give. Never drafts, and never tiddlers whose names begin with `$:/`. Links to tiddlers that are not in it become plain text. But they keep their names, so a tiddler that is not in it can still be mentioned.
- **How it looks:** as in the wiki, with its palette and theme, and with the date and the name of whoever changed a tiddler last if the wiki shows them. Buttons are left out, and fields and checkboxes can only be looked at, as they need TiddlyWiki to work.
- **Pictures** in the wiki come along, and so do pictures, sound, videos and PDFs from the wiki's own folder. Other files stay at home, and you are told which.
- **Where it is:** in a new folder beside the wiki, or wherever you choose. TiddlyDesktop X never writes into a folder with other things in it, but makes a new one there.
- **Later,** *Bring it up to date* writes only what is different, and takes away the pages of tiddlers that are gone. The other pages keep their addresses. What you have put into the folder yourself stays, such as a `CNAME` file.

An encrypted wiki that is not open asks for its password first, and the website is made once it is right. The website of an encrypted wiki is not encrypted.

## Working in a wiki

- **Attachments.** Every wiki gets the real path of a file that you drop into it or choose (`File.path`). TiddlyWiki's *External Attachments* plugin needs that to refer to a picture instead of taking it into the wiki. In a wiki folder, the plugin works as well: the file is copied into the folder `files` of the wiki, because TiddlyWiki shows only what is in there. A file that is there already stays where it is.
- **Choosing files** begins in the folder where you were last, one for wikis and one for what you import. Windows and macOS do that by themselves. On Linux it needs a desktop with version 4 of the *FileChooser* portal, such as Debian 13 or Ubuntu 26.04. Older ones, also Ubuntu 24.04, begin where they always did.
- **Pictures, sound, videos and PDFs** beside a wiki are shown. For those in another folder, you are asked once.
- **Videos from YouTube** and similar sites play in every window: in files, wiki folders, the wiki list and the backstage.
- **Find** with Ctrl+F. **Size** with Ctrl and + − 0, Ctrl and the wheel, or two fingers. Each wiki keeps its own size.
- **Spelling** is checked while you write, with suggestions on a right click, in as many languages as you choose in *Settings → Writing*, or not at all. On a Mac, the system finds the language by itself.
- **Printing** with Ctrl+P or as TiddlyWiki has it, and **fullscreen**, on the phone, too.
- **Links to the web** open in your browser. **Links to documents** such as PDFs, pictures, texts and office files open in the program that you have for them, and links to folders in the file manager. Everything else, above all programs, is only
  shown in its folder: a wiki must not be able to start something.
- **TiddlyWiki Classic** keeps its options, such as your name, for each wiki.
- **Camera, microphone and the like**: a wiki gets them only after you have said yes.
- **Sleep.** A wiki that nobody has used for 30 minutes gives its memory back, about 270 MB for a small one, and shows a picture of itself. It wakes in about 0.4 seconds, at the same place. Not with unsaved changes, an open
  editor, or a password. *Settings → Speed and memory* changes the time, or turns it off.

## How it looks and what it speaks

The palette and the theme of the backstage wiki decide how the wiki list looks. *Settings → Look* chooses them, and also the language. Light and dark only change how the browser draws input fields and scrollbars, never your colours.
Whoever prefers the look of the earlier TiddlyDesktop finds it there as well.

All languages of TiddlyWiki are there. The one you choose is used for everything: the wiki list, the settings, the help, menus and messages, and the Android app. The first start takes the language of your system. Arabic, Persian and
Hebrew go from right to left. Except for English and German, the texts were translated by a machine, and nobody has checked them yet: see [Translating](#translating).

## Settings

| | |
|---|---|
| Look | language, palette, theme, the new or the earlier look |
| Backups | where the copies go, and how many of them stay |
| Search and notes | the two keys |
| Start and tray | whether the wiki list comes up as well when wikis open at the start, the icon in the tray, and whether the program keeps running there (on a computer) |
| Devices | the sync |
| Plugins and editions | your own folders with plugins, themes, languages and editions |
| Speed and memory | the picture of a wiki while it starts, and sleep |
| Writing | spelling, and its languages |
| Links and web pages | links from other programs, and the bookmark for your browser |
| Permissions | in which other folders your wikis may show files or save. *Take back* ends that. Also whose password is remembered |
| Templates | your own templates for new wikis |
| Wiki List Window Title | the title of the window |
| Earlier TiddlyDesktop | takes over its list and settings (on a computer) |
| User Configuration Folder | opens the folder with the data of the program |
| Chromium Flags | switches of the browser inside, for those who know them |

**The backstage wiki.** All settings and the wiki list are tiddlers in a TiddlyWiki of its own, which you can open with *Backstage*. You can add plugins, stylesheets and tiddlers there, change every text and every part of the
wiki list. It is the same as in the earlier TiddlyDesktop. *Help → Internals* names its tiddlers and messages.

## Keys, tray and command line

| | Windows, Linux | Mac |
|---|---|---|
| Search in all wikis, from any program | Ctrl+Shift+Space | Cmd+Shift+Space |
| New note, from any program | Ctrl+Alt+Space | Cmd+Alt+Space |
| Open a wiki file | Ctrl+O | Cmd+O |
| Print | Ctrl+P | Cmd+P |
| Link to a tiddler in another wiki | Ctrl+K | Cmd+K |
| Find, find next, find previous | Ctrl+F, F3, Shift+F3 | Cmd+F, Cmd+G, Shift+Cmd+G |
| Larger, smaller, actual size | Ctrl and + − 0 | Cmd and + − 0 |
| Load the wiki again | F5 | F5 |
| Chromium's developer tools | F12 | F12 |

A right click and *Inspect element* opens the developer tools at what is under the mouse, in wikis and in the wiki list.

The icon in the **tray** leads to the wiki list, the search, a new note, the settings and the help. *Settings → Start and tray* can hide it. On Windows and Linux the program ends with its last window, unless the settings say otherwise. On a Mac it stays in the Dock.

**When it starts,** it shows the wiki list and opens the wikis that have *open at the start*. If it is started with a wiki, for example by a double click on one, only that one opens.

From the **command line**, or in a shortcut:

```
tiddlydesktop-x "My Wiki.html" Notes     # opens these wikis, files or folders
tiddlydesktop-x --search                 # brings up the search
tiddlydesktop-x --note                   # opens an empty note
tiddlydesktop-x "tiddlydesktop:Cookbook.html#Pancakes"    # opens this tiddler
tiddlydesktop-x --user-data-dir=<folder> # a separate one with its own list and settings
```

On Windows the program is called `tiddlydesktop-x.exe`. If it is running already, all but the last go to the running program. Some Linux desktops, such as Hyprland and Sway, let no program have keys of its own. There, bind `--search` and `--note` to keys in the settings of the desktop.

## On Android

The app is the same program, with the same wiki list and the same code for saving, history, search, plugins and sync. It is not a copy with fewer functions. What is different on a phone:

- **Your wikis are ordinary files,** wherever you keep them. Therefore the app asks for access to all files. New ones from other devices go to `Documents/TiddlyDesktop`.
- **Every wiki is a card of its own** among the recent apps.
- **Pull a wiki down at its top** for the panel: find, size, links to tiddlers. It has no button, so that the wiki has the whole screen.
- **Notes:** share a text or a picture from any app, use the *New note* widget, or press the icon of the app for a moment.
- **While writing,** hold your finger on the text to link to another wiki.
- **To drag something,** such as a wiki in the list or a tiddler in a sorted list, hold your finger on it for a moment and then move it.
- **Fullscreen** covers the whole screen, also the bar with the clock.
- **Links to files:** texts and pictures are shown in a window of the app. A PDF or another document opens in the app that you have for it, which can read this one file and no other.
- **Fingerprint or face:** an encrypted wiki can open with that, if you tick it where the wiki asks for its password. It needs Android 9 or newer, and a finger or face in Android's settings that Android takes to be safe enough for keys.
- **Attachments:** a photo is referred to where it is. A file from a cloud, which has no path, gets a copy in the folder `files` beside the wiki. Wiki folders get a copy of every file, in their own `files`.
- **Where you are:** TiddlyWiki's *Geospatial* plugin can ask the phone for the location. TiddlyDesktop X asks you first, for each wiki, and forgets the answer when the wiki is closed. Android asks as well, the first time.
- **Android may end an app at any time.** What was not saved is offered when the wiki is opened again.

It needs a processor with 64 bits. The code is in [`../android`](../android/README.md).

## Where it keeps its data

| System | Folder |
|---|---|
| Windows | `%APPDATA%\TiddlyDesktop-X`, or with the `zip` the folder `data` beside the program |
| macOS | `~/Library/Application Support/TiddlyDesktop-X` |
| Linux | `~/.config/TiddlyDesktop-X`, or the folder `data` beside a portable program |
| Android | in the private folder of the app |

This is in it:

| | |
|---|---|
| `user-config-tiddlywiki` | the backstage wiki: the wiki list and all settings, each a tiddler in a file. Worth a backup |
| `history` | the earlier versions of your wikis |
| `drafts` | what has not been saved yet |
| `sync` | the devices, their keys, and what they last had in common |
| `state.json` | the places of the windows, sizes, and in which other folders a wiki may show files (`granted`) or save (`outside`). Remembered passwords of encrypted wikis (`passwords`), which only the system can read. Where the websites of your wikis are (`websites`) |
| `open`, `pictures`, `compiled`, `wiki-list.ghost.html` | only for speed and for comparing. The program makes them again |

Everything else in it is Chromium's. To begin anew, end the program and delete the folder. Your wikis are not in it, but the history is.

## Security and privacy

**What a wiki may do.** A wiki is a web page and may contain programs. So each one runs in a sandbox of its own, without Node.js. (The one exception is the AppImage on a Linux that allows no sandboxes, see [Install it](#install-it).) It can write only its own file (and Classic its backups beside it), and a wiki folder only what is in it. It
can read what is in its own folder, also other wikis there, and what you have dropped into it or allowed. A wiki from somebody you do not know belongs in a folder of its own.

**Other folders.** If a wiki folder takes a part of itself from other folders, you are asked before it may save there, see [Which wikis it can open](#which-wikis-it-can-open). The question shows where these folders really are, also behind a link with a harmless name.
The folder in which TiddlyDesktop X keeps its own data is never among them.

**Taking it back.** *Settings → Permissions* lists what you have allowed each wiki outside of its folder: showing files, and saving. *Take back* works at once, also while the wiki is open. What it changes after that is kept in the wiki itself, and you are asked again when you open it the next time. (Only a
wiki that has no place of its own for changes goes on until it is closed.)

**Remembered passwords.** Nothing is remembered unless you tick it for a wiki. What is in our files is encrypted, and the key is with the system: in the keychain of a Mac, the data protection of Windows, or the keyring of a Linux desktop. Without a keyring, nothing is remembered. This keeps the password from
somebody who gets hold of the files, but not from somebody who sits at the computer while you are logged in, nor from other programs that run in your name. With Touch ID, somebody
who sits at your Mac can not simply open the wiki any more, unless they know the password of the Mac, which macOS accepts as well. But the key itself does not depend on your finger, so it does not stop somebody who knows their way around, nor other programs. On a phone, Android lends out the key only after it has recognised your finger or face. When another finger is added
in Android's settings, that key is of no use any more, and you type the password once again. A wiki gets only its own password, and only while it asks for it.

**The backstage wiki may do everything** that a program may, so only put plugins into it that you trust. The same holds for wiki folders: plugins in them can have parts that run on Node.js, as with TiddlyWiki itself.
Once another device can write into a wiki folder, its server is locked in: it can read only this wiki and what belongs to TiddlyWiki, save only in this wiki, and start no other programs.

**Ports.** Wiki folders run without a port, so nothing on your network or in your browser can reach them. The program opens one only when you turn on the sync, or give a wiki folder a port.

**What goes over the internet.** The program collects nothing and reports to nobody. It connects:

- to GitHub, once a day, for the list of releases, to tell you when there is a new version. *Settings* has a switch for it. A program that you have built yourself does not ask
- to tiddlywiki.com, when you make a wiki from one of its templates, or use the plugin library in the backstage wiki
- to Google, for the dictionaries of the spell checker, one for each language. Chromium does this when the first window opens. Not on Android
- to YouTube, when you open the help, as its introduction has a video
- to whatever your wikis themselves show, such as videos. The site of the video learns that it is shown in TiddlyDesktop X, but nothing about the wiki

## What does not work yet

- **Nothing is signed.** A Mac version without a warning needs a paid account at Apple.
- **Not tried yet:** the version for macOS 10.15 to 12 on a Mac that old. It has only been started on macOS 15.
- **No updates by itself.** The program only says that there is a new version. You download and install it yourself.
- **Android on 32-bit devices** is not supported.
- **Wiki folders that include other wikis** can not be synced, and neither can a file on one device with a folder on another.
- **Plugins that need Node.js in the window of a wiki** do not work there.
- **The location on a computer:** only the Android app can give it to a wiki. Chromium would ask Google for it, and Google would want a key and a list of the wireless networks around.
- **Several people in one wiki at the same time**, as in the preview 0.0.23, is not built.

If something goes wrong, please say which system and version you have (*Settings* shows it), which TiddlyWiki is in the wiki, and what you did.

## How it is built

```
      brain: plain Node.js, no windows, the same on the desktop and on Android
      saving, history, merging, search, links, plugins, sync, servers of wiki folders
                 |                                         |
      desktop: Electron                         Android: Kotlin, WebView, Node.js
      windows, menus, tray, dialogs             screens, share menu, widget
                 |                                         |
      backstage wiki: a real TiddlyWiki 5 on Node.js, which draws the wiki list
```

- **It starts at once.** The window is there before anything else is loaded, with a picture of the list as it was last time. Behind it, TiddlyWiki starts and takes over. Whatever you click or type meanwhile is passed on.
  On a fast Linux computer, with 20 wikis on the list (`npm run bench`):

  | | After |
  |---|---|
  | the window | 0.14 s |
  | the wiki list as it was last time, which already opens wikis | 0.25 s |
  | the real TiddlyWiki | 0.64 s |

- **Electron** started faster in our measurements than NW.js and than the browser of a Linux system (WebKitGTK). It gives each wiki a sandbox of its own, and is the same browser on every computer. An older version of it still runs on older Macs.
- **Single files run at their real address** (`file://`), so TiddlyWiki Classic and external attachments work as they always have.
- **Wiki folders** run on TiddlyWiki's own, unchanged server, each in a process of its own, over a socket instead of a port.

[`DESIGN.md`](../DESIGN.md) has the reasons, the measurements, and the traps we have found.

## Development

You need [Node.js](https://nodejs.org) 24, and `xvfb` for the tests on Linux.

```
git clone <this repository>
cd TiddlyDesktop/app
npm install
npm start               # run it
npm test                # open, edit, save and reopen real wikis of many versions
npm run bench           # time from launch to window, picture and live wiki list
npm run pack            # unpacked build for this system in dist/
npm run dist            # installers for this system
```

| Path | What |
|---|---|
| `src/main.js` | Puts the window on the screen, then loads the rest |
| `src/shell.js` | Windows, menus, dialogs, messages |
| `src/backstage/` | The backstage window, the windows it renders, and the picture of the wiki list for the start |
| `src/care.js` | What an open wiki gets besides its window: save guard, versions, its picture, sleep, what it has not saved |
| `src/view.js` | Finding text in a wiki, its size, and links while writing |
| `src/brain/` | Everything that needs no window. Plain Node.js, shared with [Android](../android/README.md). Each file says at its top what it is for |
| `src/passwords.js` | Remembers the passwords of encrypted wikis, with a key that the system has |
| `src/scheme.js` | Has the system open `tiddlydesktop:` links with this program |
| `src/pick.js`, `src/no-sandbox.js` | For Linux: the folder in which a dialog for files begins, and what to do when the system allows no sandbox |
| `src/shim/` | The save functions that each wiki gets, and what makes web pages of a wiki (`publish.js`) |
| `scripts/prepare.js` | Makes `resources/`: the plugins, the languages, the empty wiki. Runs by itself when it is needed |
| `test/` | `unit.js` and its parts for the brain, `outside.js` for changes by other programs, `e2e.js` for the whole program |
| `plugins/tiddlydesktop/` | The wiki list itself: a copy of the plugin of the earlier TiddlyDesktop, changed only so that it can be translated |
| `plugins/tiddlydesktop-x/` | Its look, and everything that is new in it |
| [`../translations/`](../translations) | The texts in all languages |
| [`../android/`](../android) | The Android app |

### Tests

`npm test` starts the real program and works in it as a person would: more than 900 checks. The first time, it fetches old versions of TiddlyWiki and compares their checksums.

- `npm test <group>…` runs only some of them. `test/run.js` has the names.
- `TD_PATIENCE=3` waits three times as long before something counts as failed, for slow machines.
- `TD_ELECTRON=<path>` tests with another Electron, such as the one for older Macs (32.3.3).
- `node test/packaged.js <program>` starts a finished package and checks that it works.

`npm run dist` makes the packages for the system it runs on. For Linux these are an AppImage, a `deb` and a `tar.gz`; `scripts/for-linux.js` and `scripts/tar.js` have what is special about them, and `scripts/linux-install.sh` becomes the `install.sh` of the `tar.gz`. The `zip` for Windows gets its folder `data` from `scripts/after-build.js`.

### Releases and tests on GitHub

This repository has two programs, and each has releases of its own. **A release** starts with a tag, and with nothing else: `git tag` and one of these, then push that tag.

| Tag | Release |
|---|---|
| `tiddlydesktop-x-v0.1.0` | TiddlyDesktop X. The version is the one in the tag |
| `v0.0.23` | the old TiddlyDesktop, as it always was. Its version is in the `package.json` of the main directory and has to be changed there first |

Both end as a draft with the files in it. Look at it, and publish it on its page. For TiddlyDesktop X, everything has been started once before it gets there, and there are checksums.

**Everything else** starts only by hand: *Actions*, *Build and package TiddlyDesktop*, *Run workflow*, choose the branch, and then what to do:

| | |
|---|---|
| Preview release of TiddlyDesktop X | the same as a release, but with a number of its own such as `0.1.0-preview.14`, and marked as a preview |
| Tests of TiddlyDesktop X | all desktop tests on Linux, Windows and macOS, also with the Electron for older Macs, and most of the Android tests in an emulator |
| Packages of the old TiddlyDesktop | without a release. They are among the artifacts of the run |

Only people who can write to the repository see a draft. With *everybody may see it*, a preview is published by itself, but only when all of it has been built.

From the command line: `gh workflow run ci.yml --ref quicksilver -f what="Preview release of TiddlyDesktop X" -f public=false`.

The button is that of `.github/workflows/ci.yml`, because GitHub offers only what is on the default branch. The work is in `release.yml` and `golden-wikis.yml`, which get buttons of their own once they are there, too.

**Signing** depends on the secrets of the repository. Where they are missing, as in a fork, everything is built all the same, but not signed.

| Secrets | What for |
|---|---|
| `APPLE_CERTIFICATE_BASE64`, `APPLE_CERTIFICATE_PASSWORD` | a certificate with its key, as a `.p12`. It has to be a *Developer ID Application*: the ones for the App Store do not work for downloads |
| `APP_STORE_CONNECT_API_KEY`, `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID` | the key with which Apple is asked to have a look at the finished program (*notarization*) |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | the key of the Android app. With the same key each time, a new version is installed over the old one, and everything stays. It must never get lost |

If there is a certificate and something is wrong with it, the build for Macs fails and says what, instead of making files that are not signed. `scripts/mac-keys.sh` and `scripts/for-mac.js` do this for the Mac, and `android/app/build.gradle.kts` for Android. There is nothing for Windows yet.

Whoever can write to the repository can also get at its secrets, with a workflow of their own. An *environment* in the settings of the repository, with somebody who has to agree, would prevent that.

### The version of TiddlyWiki

At the moment it is a commit of TiddlyWiki's `master`, 5.5.0-prerelease. When 5.5.0 is released: write `"tiddlywiki": "5.5.0"` in `package.json`, then run `npm install`, `npm test`, and the Android tests.

## Translating

If something sounds wrong in your language, it probably is. [`translations/README.md`](../translations/README.md) explains the files. You can also correct a text in your own TiddlyDesktop X at once: open the *Backstage*,
look for `$:/language/TiddlyDesktop/`, and change the tiddler.

## License

BSD 3-Clause, like TiddlyWiki.
