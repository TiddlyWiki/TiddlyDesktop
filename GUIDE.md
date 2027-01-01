# A short guide to TiddlyDesktop X

This is a preview. Everything about it in detail is in [`app/README.md`](app/README.md). It has its own wiki list and settings, and leaves an installed TiddlyDesktop alone. The wikis themselves are your real files,
so **keep a copy of them somewhere else** while you try it.

## Install it

None of the files is signed, so every system warns about them once.

| System | File | At the first start |
|---|---|---|
| Windows 10 or newer | `win-x64.exe`, or `win-x64.zip` to run it without installing, also from a USB stick | In the blue window: *More info*, then *Run anyway* |
| Mac, macOS 13 or newer | `mac-arm64.dmg` for Apple processors, `mac-x64.dmg` for Intel | Try to open it once, then *System Settings*, *Privacy & Security*, *Open Anyway* |
| Mac, macOS 10.15 to 12 | `older-mac-x64.dmg` | Open it with the right mouse button |
| Ubuntu, Debian, Mint | `linux-amd64.deb` | Install it: `sudo apt install ./` and its name |
| Other Linux | `linux-x86_64.AppImage`, or `linux-x64.tar.gz`, also from a USB stick | Make the AppImage executable: `chmod +x` and its name. Unpack the `tar.gz` and start `./install.sh` in a terminal |
| Android 7 or newer | `android-arm64.apk` | Allow the installation, and then the access to all files: your wikis are files |

The version for older Macs has an older browser in it that gets no security updates any more. Take it only if the other one does not start.

**A newer preview on Android:** remove the one before it first. That also deletes its wiki list, its settings, the earlier versions it has kept, and changes that
were not saved. Your wikis stay where they are, in their folder.

## Bring your wiki list

If you have been using the earlier TiddlyDesktop on this computer, the wiki list asks at the first start whether to take over the list from there. You get your wikis with
their titles, pictures and tags, the palette, the theme and the other settings. The earlier TiddlyDesktop keeps everything, and you can use both. Do not open the same wiki in both
at the same time.

If you have said no, or your list is on another computer: *Settings*, *Earlier TiddlyDesktop*. To bring a list from another computer, copy the folder `TiddlyDesktop` from there and choose the copy.

| System | Where the earlier TiddlyDesktop has its data |
|---|---|
| Windows | `%LOCALAPPDATA%\TiddlyDesktop` |
| Mac | `~/Library/Application Support/TiddlyDesktop` |
| Linux | `~/.config/TiddlyDesktop` |

Changes you have made to the program's own tiddlers, such as another `WikiListRow`, do not come along, as they do not fit any more.

Wikis that are not on a list yet: *Add wiki*, or drag the files into the window.

## What is new

- **Groups** in the wiki list: *Add wiki*, *New group*. Drag wikis onto its name, or tick them under *choose wikis*. A click on the name folds the group.
- **Search** in the wiki list looks through the tiddlers of all your wikis, open or not.
- **History**, on every wiki: see what has changed, and bring back a tiddler or the whole wiki.
- **Notes** from any program with Ctrl+Alt+Space (on a Mac Cmd+Alt+Space). On the phone, share a text or a picture with TiddlyDesktop X. They wait in the inbox.
- **Links to a tiddler in another wiki**: write `tiddlydesktop:`, and a list shows where the link can go. Or right-click the text you are writing. On the phone, hold your finger on it.
- **Plugins, themes, languages** and new versions of TiddlyWiki, under *advanced* on every wiki.
- If a wiki has been changed somewhere else in the meantime, saving **brings both together** and does not overwrite anything.

## The same wikis on several devices

What you write on one device is on the others a few seconds after it has been saved. It stays in your own network, encrypted, and goes through no server.

1. Choose the computer that runs most often. There: *Settings*, *Devices*, *Add a device…*
2. On the phone: *Settings*, *Devices*, *Connect to a computer…*, *Scan the code…* For another computer, copy the code and paste it there.
3. Compare the number that both show, and confirm it on both.
4. In the wiki list, under *advanced*, choose *sync* on each wiki that you want to have on the others.

A phone syncs while TiddlyDesktop X is open there.

**If they do not find each other**, it is nearly always one of these:

- They are not in the same network. Guest networks often keep devices apart.
- **Windows** has asked whether to allow TiddlyDesktop X in private networks, and the answer was no. Allow it in the settings of the Windows firewall.
- **Linux** has a firewall. The computer from step 1 needs a rule for the number that stands under *Settings*, *Devices*, for TCP and UDP. With `ufw`, for the number 26000 and
  a network whose addresses begin with 192.168.1: `sudo ufw allow from 192.168.1.0/24 to any port 26000`. If you have the `tar.gz`, `./install.sh --firewall` does it for you.
- A **Mac** may ask whether TiddlyDesktop X may find devices in your network. Allow it.

Nothing has to be opened on the phone or in the router.

## Tell us

Useful to know: the system and its version, the version of TiddlyDesktop X (at the end of *Settings*), the version of TiddlyWiki in the wiki, and what you did before it went wrong.
Please do not send a wiki with private things in it.

The languages other than English and German have been translated by a machine, and nobody has checked them yet. If yours sounds wrong, it probably is: [`translations/README.md`](translations/README.md)
says how to correct it.
