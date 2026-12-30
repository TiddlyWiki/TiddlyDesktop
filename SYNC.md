# Sync between computer and phone

The design, and how far it has been built. Between computers and with a phone it works, for wikis in one file, wiki folders, and the pictures and
other files that belong to them.

| | |
|---|---|
| `app/src/brain/sync.js` | the engine: compares, merges, remembers. Knows nothing of networks |
| `app/src/brain/wire.js` | the encrypted connection, the code, the four digits, finding a computer again |
| `app/src/brain/devices.js` | who syncs what with whom, and when |
| `app/src/brain/folders.js`, `folder-sync.js` | wiki folders: the first asks TiddlyWiki's server for the folder, the second answers inside it |
| `app/src/brain/attachments.js` | the files that a wiki names |
| `app/src/brain/foreign.js` | what a wiki folder may do that another device can write into |
| `app/src/care.js`, and `Shell.kt` on the phone | an open wiki shows what a sync has brought |
| `Scan.kt`, `page/scan.html` on the phone | the camera reads the code. What decodes it is part of TiddlyWiki's QR code plugin |
| `app/plugins/tiddlydesktop-x` | *Devices* in the settings, *sync* in the wiki list, the window to decide in |

## What it is like

1. On the computer: *Settings*, *Devices*, *Add a device*. A QR code appears.
2. On the phone: *Settings*, *Devices*, *Connect to a computer*. The computer shows the name of the phone and a number of four digits, the phone
   shows the same number. A yes on both, and they know each other for good.
3. In the wiki list of the computer, under *advanced*: *sync*, and a tick for the phone. The wiki appears in the list of the phone.
4. From then on nobody has to do anything. Whenever both programs run in the same network, what was written on one is on the other
   a few seconds after it has been saved. The entry in the list says when the two were last the same.

No account, no cloud, no server on the internet. Two computers do it the same way, with a code to copy instead of one to scan.

If the same tiddler was changed on both sides, everything else is synced and that tiddler waits. The entry says "1 tiddler to decide", and the
window like that of the save guard shows both versions side by side. It can be decided on either device, whenever there is time.

## The rules

**One computer is in the middle.** Phones and other computers sync with it, and through it with each other. It alone compares and
merges, and it alone remembers what both sides last had in common. A phone only sends its wiki and takes the result.

- With one in the middle, there is always one clear answer to "who has changed this?". Between devices that all sync with all others, a tiddler
  that was changed on one after the other could still end up as a question.
- A program is in the middle or it is one of the others, never both. So there is no circle.
- The merging is what the save guard does already (`brain/merge.js`): base, theirs, mine, tiddler by tiddler.

**For each tiddler**, with what both last had in common as the *base*:

| On the phone | On the computer | What happens |
|---|---|---|
| as the base | changed | the phone takes it |
| changed | as the base | the computer takes it |
| changed | changed the same way | nothing |
| changed | changed another way | both keep their own, and somebody is asked |

Two versions that only differ in when they were saved, and by whom, are the same: the newer one is taken. Deleting is a change like any other. What a wiki remembers about its window (open tiddlers, `$:/state/`, `$:/temp/`) is not synced, as in the
save guard, and neither is a draft that somebody has open. If only one side has another TiddlyWiki in the file, the other gets it. If both have, the newer
one is taken without a question.

**The base is no second copy of the wiki**, only a short sum of each tiddler, for each device. It goes forward tiddler by tiddler, as soon as both sides are known to have the same version. The computer numbers what it
sends, and the phone says at the next meeting which number it has carried out last. So a connection that breaks at the worst moment costs
nothing, not even a question.

**Nothing is written over what is new.** Both sides write only if their file is still what they have compared, otherwise they begin again. Both keep
the version from before in the history, so every sync can be undone. Unsaved changes in an open window are not touched.

**The first time** a wiki is on both sides already, there is no base. Tiddlers that are the same are fine. For those that differ the program asks, and the
newer one is chosen already. Whether a wiki of the same name is the same wiki, only the user knows, so that is a question of its own.

## What is sent

The phone sends the list of its tiddlers, the title and a sum of 16 bytes for each, and then only those that the computer asks for. Measured with a wiki of 11 MB and 4,000 tiddlers, 10 changed on each side and one deleted:

| | |
|---|---|
| The list and the new tiddlers | about 75 KB |
| The whole file, compressed, for comparison | 3.2 MB |
| Making the list | 0.07 s |
| Merging | 0.1 s |

(On a fast computer. A phone only makes its list, and will take longer.)

## Safety

A sync opens a port, which TiddlyDesktop has avoided so far. So:

- **Off until somebody turns it on**, and the port is closed again when the last device is removed or the program ends.
- **Only the computer listens.** The phone always makes the connection, so nobody can reach a phone.
- **Without the key, there is no conversation.** The connection is TLS 1.2 with a key that both sides have (`ECDHE-PSK-CHACHA20-POLY1305`), with new
  keys for each connection. Somebody with the wrong key is refused before the first byte of ours. There are no certificates that could be wrong or expire.
- **The QR code is worth nothing afterwards.** It has a key for one pairing and five minutes. Over that connection both make a new one of 256 bits,
  which is never shown. The four digits come from the connection itself, so somebody who has photographed the screen is noticed. For that, somebody has
  to compare them on **both** sides: neither trusts the other before there has been a yes on both.
- **A device gets only what is ticked for it.** It asks for wikis by a number that the computer has given them, never by a path. There is no request for
  anything else.
- **A wiki that is there already needs a yes on the device where it is.** A phone may be stolen, and a computer may be taken over. So whoever wants to
  sync with a wiki that the other side has already can only ask: the question is in the row of that wiki, and until somebody has answered it nothing
  goes over the connection, in either direction. Each side learns the names of wikis that may be the same one, but not where they are.
- **A new wiki comes without a question, but into a folder of its own** (`Documents/TiddlyDesktop/Notes/Notes.html`), never beside others: a wiki may
  read what is in its folder. It can neither overwrite anything nor get another place by its name. Three hundred in a day at most.
- **No other device makes another kind of wiki out of one.** The page of a TiddlyWiki Classic may write files beside it, and that of TiddlyWiki 5 may
  not. So what arrives has to be of the same kind, and no page of TiddlyWiki 5 can save itself as a Classic wiki. With or without sync, Classic writes
  over nothing but its own files any more: itself, what is named after it, `empty.html`, and pages beside it that are no wikis.
- **What another device says is text.** Names and messages are one line without control characters, and are shown as they are: the backstage wiki, which
  may do everything, never reads them as wikitext.
- **Nobody can fill the memory or block the port.** Only the messages that have a wiki in them may be large (200 MB), others 2 MB, and what is packed
  may not unpack to more than a hundred times its size, nor consist of millions of tiny values. Of those who connect without showing the key, the oldest have to go first.
- **A device that has been removed** gets nothing from that moment on, and its connection ends, whether it agrees or not. What was on its way when
  somebody has removed it, or has stopped the sync of a wiki, is not written any more.
- **Keys** are in a file that only the user can read. Android's backup to Google leaves them out: today the app allows that backup for everything, so
  this has to be written down there.
- **A wiki folder that another device can write into is locked in.** A wiki folder may contain programs that run in the server, outside of any browser. As long as only you
  write into it, its server may read everything, as with TiddlyWiki itself. From the moment another device may write into it, the server may read only this wiki, its older versions,
  TiddlyDesktop X itself, and the folders with plugins that you have chosen. It can start no other programs, make no links to other places, and does not get the environment variables of
  the program, where passwords may be. This stays so after the sync has been stopped, because what has come is still in there. It has three gaps: such a program can still use the
  network, a folder that you move or copy to another place counts as one of your own again, and it is TiddlyDesktop X that locks it in: whoever starts the folder with the command
  `tiddlywiki` runs what is in it without any of this.
- **A device gets only files that were named here.** Otherwise a stolen phone could write a tiddler that names `tax.pdf`, which is beside the wiki, and would get it. So a place that
  another device was the first to name is remembered, and what is there is given to nobody, unless the file itself came by the sync. This, too, is forgotten when the wiki is moved.
- **What it does not protect from:** a wiki can contain programs, in plugins. Whoever can write into your wiki can do what a wiki can do. So only pair
  devices of your own. The dialog says so.

## The kinds of wikis

| | |
|---|---|
| TiddlyWiki 5 and Classic files | as described |
| Wiki folders | through TiddlyWiki's own server for that folder, see below |
| Encrypted wikis | the program can not look inside. If one side has changed, the whole file goes over. If both have, the user chooses one or keeps both |
| A file here, a folder there | not in the first version |

### Wiki folders

Only TiddlyWiki's own server for a folder reads and writes the files in it. That is the server of the window, if the wiki is open. Otherwise one is started
for the sync, without a window. It ends 20 seconds after it was needed last, and gives way when somebody opens the wiki: there are never two for one folder.
As long as no file has changed, none is needed to know what is in there.

- **What goes along:** the tiddlers, a plugin that is in the folder `plugins` of the wiki, and the names of the plugins, themes and languages in
  `tiddlywiki.info`. The name of a plugin helps only where that plugin is installed as well.
- **What stays:** everything else in `tiddlywiki.info`, such as what it builds, and plugins that are named by a path.
- **Where a tiddler is in the folder** is decided on each device by TiddlyWiki, as if it had been written there.
- **Not possible** are folders that include other wikis, and those without the plugins `tiddlyweb` and `filesystem`, because their server can not save.
  The list says so.

An open wiki folder gets what has come without being loaded again, as from TiddlyWiki's own server. Only for what TiddlyWiki reads at the start, such as
plugins, it is loaded again, under the same conditions as a file.

### Pictures and other attachments

Pictures, sound, films and PDF files that a tiddler names in `_canonical_uri` go along when the other side does not have them. For a file, they have to be in the
folder of the wiki or below it. For a wiki folder they have to be in its folder `files`, as TiddlyWiki gives out no others. The wiki comes first and the files after it,
in pieces of 1 MB. If the connection breaks, it goes on where it was. In an open wiki they appear by themselves.

- **Nothing is ever deleted or written over.** If both have another picture of the same name, both keep their own.
- **Others stay where they are,** such as photos in the camera's folder. The list says how many.
- **Limits:** 4 GB for one file, 20,000 files a day from each device, and 300 MB stay free on the disk.

**A wiki that is open** shows what has come without a question. TiddlyWiki 5 gets the tiddlers that are different into the open page: nothing is loaded again, and everything
else stays as it is. The app compares the file as the page has last known it with the file as it is now, so it does not matter how much has come meanwhile. After that, the page has
exactly what is in the file, there is nothing to save, and the next save is like any other.

- **With unsaved changes,** both are brought together when the wiki is saved, and the page gets the rest then.
- **A tiddler with an open draft** is not replaced. Whoever is writing it would write over what has come without knowing of it. So all of it waits until nothing is unsaved, no editor is open
  and nobody is typing.
- **What TiddlyWiki reads when it starts** (all that begins with `$:/`, plugins, modules) needs the page to be loaded again, at the same place, as after its sleep. So do Classic, and versions of
  TiddlyWiki 5 whose way of counting changes we do not know. All from 5.1.0 on that are tested are fine.
- **A wiki with a password** asks first, as it would need the password again.

## When

On the computer always, also from the tray. On the phone when the app is opened, after each save, and when it is left. Android gives an app in the
background little time and none that can be relied on, so the first version does not promise anything there.

The phone finds the computer at the address of the last time. If it has another one now, it calls into the network, and only a computer that knows it answers. An address
can also be typed, for example that of a VPN: that is how it works from elsewhere.

## What the systems say to it

- **Windows** asks once whether the program may be reached in private networks. Whoever says no can not sync, and the settings explain it.
- **Linux:** some have a firewall that needs a rule. Only the computer in the middle needs one, for the port that is named under *Devices* in the settings: TCP for the sync, and UDP
  with the same number to be found again after its address has changed. The number is chosen once and stays. It comes from the folder with the settings, so that the `install.sh` of the `tar.gz` knows it before the program has run, and can open it. With `ufw`, for port 26000 and a home network 192.168.1.x, for both:
  `sudo ufw allow from 192.168.1.0/24 to any port 26000`. Nothing has to be opened on the phone or in the router.
- **Mac:** waiting for connections needs no permission. Making one does, and so does hearing a call into the network. So a Mac in the middle works without
  a question as long as its address stays the same. Apple's note says that programs without a signature may be recognised badly there.
  ([TN3179](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy))
- **Android:** nothing today. An app made for Android 17 has to ask for "devices nearby"; ours is made for 16.
  ([Local network permission](https://developer.android.com/privacy-and-security/local-network-permission))
- Guest networks and some hotels keep devices apart. Then nothing works there but a VPN.

## What has been tried for this design

- **The engine:** one computer, three devices, random edits, deletions and decisions, 18,000 runs with 520,000 meetings, of which 130,000 broke off at some point.
  No edit was lost, and nobody was asked without a reason. Six faults put into it on purpose were all noticed.
- **Three programs with real connections** that wrote for 25 seconds, six times at once: 5,000 saves, 1,900 broken connections, 500 new starts. Nothing was lost, and nobody was asked.
- **Wiki folders on three programs** in the same way, with windows that open and close: 20 seconds, six times at once, 800 edits, 53 pictures, 205 broken connections, 44 new starts. Before
  that, two of five such runs ended with an edit that was not passed on until the next one: it had been written in the last moment before the server ended. That is fixed.
- **A program in a wiki folder** that another device has put there could not read a file beside the wiki: with Electron 45 and 32, in the packed program, in the Windows version
  under Wine, and on Android 16 and 10. The tests also let it try to read the keys of the sync, to start a program and to make a link out of the folder, and on Android to read the
  list of wikis.
- **The rules, as a model** before that: one computer, three devices, random edits, deletions and decisions, 90,000 runs with 3.4 million meetings, of which 1.8 million broke off at some
  point. No edit was lost, nobody was asked without a reason, and all were the same at the end. Without the number of the last answer, there were
  118,000 needless questions in 30,000 runs. When the model was made to break a rule on purpose, it noticed.
- **The connection:** between Electron 45 and 32 (older Macs) in both directions, and from the app's own Node on Android 16 and Android 10 to the computer.
  The wrong key was refused everywhere, an unknown name as well. 20 MB there and back took the two emulated phones about 3 s.
- **QR codes:** TiddlyWiki has a plugin that makes and reads them. It comes with the program already, and works in the browser engine of an old Android, too. By
  itself it missed about every tenth code in a picture that stands still. Shown each picture in another size and at another angle, it read 300 of 300 random
  codes, small, turned and blurred ones among them, with the fourth picture at the latest. Without a camera, the code can be copied.
- **By people:** it works between real devices in a real network. What the firewalls of Windows and the Mac say has not been tried.

## Order of work

1. *Done:* the engine without a network: merging in parts, the base, the numbers. The model above has become a test with the real code.
2. *Done:* the connection: pairing, the list of requests, limits, and tests with somebody who does not keep to the rules.
3. *Done:* computer to computer, with *Devices* in the settings and *sync* in the wiki list.
4. *Done:* the phone.
5. *Done:* wiki folders and attachments. Both devices need this version for it: an older one is told to be brought up to date.
6. *Done:* all languages. A review of the security by itself was done before the first build for others, and what it found is fixed: see *Safety*.

After step 3 and step 4 there is something to try.

## Questions, and the answers

All four have been answered with yes, on 27 December 2026.

1. **One computer in the middle?** Two phones, or a phone and a tablet, would need a computer to sync. I recommend it, for the reasons above.
2. **On the phone only while the app is open?** I recommend it for the first version. A sync now and then in the background can follow.
3. **Do palette, theme and other settings of a wiki go along?** They are tiddlers like the others. I recommend yes, and a list of exceptions later if somebody wants one.
4. **Where does a new wiki go on the phone?** I recommend the folder `Documents/TiddlyDesktop`, with a button to choose another.
