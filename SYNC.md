# Sync between computer and phone: a design

A proposal. Nothing of it is built yet, and the questions at the end are open.

## What it is like

1. On the computer: *Settings*, *Devices*, *Add a device*. A QR code appears.
2. On the phone: *Settings*, *Devices*, *Scan the code*. The computer shows the name of the phone and a number of four digits, the phone
   shows the same number. *Allow* on the computer, and the two know each other for good.
3. In the wiki list of the computer, under *advanced*: *sync*, and a tick for the phone. The wiki appears in the list of the phone.
4. From then on nobody has to do anything. Whenever both programs run in the same network, what was written on one is on the other
   a few seconds after it has been saved. The entry in the list says when the two were last the same.

No account, no cloud, no server on the internet. Two computers do it the same way, with a code to copy instead of one to scan.

If the same tiddler was changed on both sides, everything else is synced and that tiddler waits. The entry says "1 tiddler to decide", and the
window that the save guard has already shows both versions side by side. It can be decided on either device, whenever there is time.

## The rules

**One computer is in the middle.** Phones and other computers sync with it, and through it with each other. It alone compares and
merges, and it alone remembers what both sides last had in common. A phone only sends its wiki and takes the result.

- With one in the middle, there is always one clear answer to "who has changed this?". Between devices that all sync with all others, a tiddler
  that was changed on one after the other could still end up as a question.
- The merging is what the save guard does already (`brain/merge.js`): base, theirs, mine, tiddler by tiddler.

**For each tiddler**, with what both last had in common as the *base*:

| On the phone | On the computer | What happens |
|---|---|---|
| as the base | changed | the phone takes it |
| changed | as the base | the computer takes it |
| changed | changed the same way | nothing |
| changed | changed another way | both keep their own, and somebody is asked |

Deleting is a change like any other. What a wiki remembers about its window (open tiddlers, `$:/state/`, `$:/temp/`) is not synced, as in the
save guard. If only one side has a newer TiddlyWiki in the file, the other gets it.

**The base goes forward tiddler by tiddler**, as soon as both sides are known to have the same version. The computer numbers what it
sends, and the phone says at the next meeting which number it has carried out last. So a connection that breaks at the worst moment costs
nothing, not even a question.

**Nothing is written over what is new.** Both sides write only if their file is still what they have compared, otherwise they begin again. Both keep
the version from before in the history, so every sync can be undone. Unsaved changes in an open window are not touched.

**The first time** a wiki is on both sides already, there is no base. Tiddlers that are the same are fine. For those that differ the program asks, with one button
for "the newer one for all".

## What is sent

The wiki is cut into pieces, one for each tiddler, as the history does it. The phone sends the list of its pieces, 16 bytes each, and
then only those that the computer does not know. Measured with a wiki of 11 MB and 4,000 tiddlers, 10 changed on each side and one deleted:

| | |
|---|---|
| The list and the new pieces | about 75 KB |
| The whole file, compressed, for comparison | 3.2 MB |
| Cutting it up | 0.07 s |
| Merging | 0.1 s |

(On a fast computer. A phone only cuts, and will take longer.)

## Safety

A sync opens a port, which TiddlyDesktop has avoided so far. So:

- **Off until somebody turns it on**, and the port is closed again when the last device is removed or the program ends.
- **Only the computer listens.** The phone always makes the connection, so nobody can reach a phone.
- **Without the key, there is no conversation.** The connection is TLS 1.2 with a key that both sides have (`ECDHE-PSK-CHACHA20-POLY1305`), with new
  keys for each connection. Somebody with the wrong key is refused before the first byte of ours. There are no certificates that could be wrong or expire.
- **The QR code is worth nothing afterwards.** It has a key for one pairing and five minutes. Over that connection both make a new one of 256 bits,
  which is never shown. The four digits come from the connection itself, so somebody who has photographed the screen is noticed.
- **A device gets only what is ticked for it.** It asks for wikis by a number that the computer has given them, never by a path. There is no request for
  anything else, and sizes and times are limited.
- **Keys** are in a file that only the user can read. Android's backup to Google leaves them out: today the app allows that backup for everything, so
  this has to be written down there.
- **What it does not protect from:** a wiki can contain programs, in plugins. Whoever can write into your wiki can do what a wiki can do. So only pair
  devices of your own. The dialog says so.

## The kinds of wikis

| | |
|---|---|
| TiddlyWiki 5 and Classic files | as described |
| Wiki folders | through TiddlyWiki's own server for that folder, which writes the files itself. It is started for the sync if the wiki is not open |
| Encrypted wikis | the program can not look inside. If one side has changed, the whole file goes over. If both have, the user chooses one or keeps both |
| A file here, a folder there | not in the first version |

**Pictures and other attachments** beside the wiki, those that a tiddler names in `_canonical_uri`, go along when the other side does not have them. None is
ever deleted on the other side. Those outside the wiki's folder, such as photos in the camera's folder, stay where they are, and the program says so.

**A wiki that is open** shows what has come as soon as nothing is unsaved and no editor is open: it is loaded again at the same place, as after
its sleep. Otherwise it offers it, as it does today when something else has changed the file.

## When

On the computer always, also from the tray. On the phone when the app is opened, after each save, and when it is left. Android gives an app in the
background little time and none that can be relied on, so the first version does not promise anything there.

The phone finds the computer at the address of the last time. If it has another one now, it calls into the network, and only a computer that knows it answers. An address
can also be typed, for example that of a VPN: that is how it works from elsewhere.

## What the systems say to it

- **Windows** asks once whether the program may be reached in private networks. Whoever says no can not sync, and the settings explain it.
- **Linux:** some have a firewall that needs a rule. The settings name the port.
- **Mac:** waiting for connections needs no permission. Making one does, and so does hearing a call into the network. So a Mac in the middle works without
  a question as long as its address stays the same. Apple's note says that programs without a signature may be recognised badly there.
  ([TN3179](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy))
- **Android:** nothing today. An app made for Android 17 has to ask for "devices nearby"; ours is made for 16.
  ([Local network permission](https://developer.android.com/privacy-and-security/local-network-permission))
- Guest networks and some hotels keep devices apart. Then nothing works there but a VPN.

## What has been tried for this design

- **The rules, as a model:** one computer, three devices, random edits, deletions and decisions, 90,000 runs with 3.4 million meetings, of which 1.8 million broke off at some
  point. No edit was lost, nobody was asked without a reason, and all were the same at the end. Without the number of the last answer, there were
  118,000 needless questions in 30,000 runs. When the model was made to break a rule on purpose, it noticed.
- **The connection:** between Electron 45 and 32 (older Macs) in both directions, and from the app's own Node on Android 16 and Android 10 to the computer.
  The wrong key was refused everywhere, an unknown name as well. 20 MB there and back took the two emulated phones about 3 s.
- **QR codes:** TiddlyWiki has a plugin that makes and reads them. It comes with the program already. Whether it reads them in the browser engine of an old
  Android has to be seen. The code to copy is the way out.

Not tried: a real network with a real phone, and what the firewalls of Windows and the Mac say.

## Order of work

1. The engine without a network: merging in parts, the base, the numbers. The model above becomes a test with the real code.
2. The connection: pairing, the list of requests, limits, and tests with somebody who does not keep to the rules.
3. Computer to computer, with *Devices* in the settings and *sync* in the wiki list.
4. The phone.
5. Wiki folders and attachments.
6. All languages, and a review of the security by itself, before it goes into a test build.

After step 3 and step 4 there is something to try.

## Questions

1. **One computer in the middle?** Two phones, or a phone and a tablet, would need a computer to sync. I recommend it, for the reasons above.
2. **On the phone only while the app is open?** I recommend it for the first version. A sync now and then in the background can follow.
3. **Do palette, theme and other settings of a wiki go along?** They are tiddlers like the others. I recommend yes, and a list of exceptions later if somebody wants one.
4. **Where does a new wiki go on the phone?** I recommend the folder `Documents/TiddlyDesktop`, with a button to choose another.
