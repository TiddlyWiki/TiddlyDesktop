#!/bin/sh
# Installs TiddlyDesktop for you, or makes it portable. Asks what to do, unless you say so:
#
#   ./install.sh --install             into your home folder, with an entry in the menus
#   ./install.sh --portable [folder]   with its settings beside the program, here or in that folder
#   ./install.sh --remove              takes away what --install has made
#   ./install.sh --firewall            lets the sync with other devices through the firewall
#
# The first two also bring one that is there already up to date. Wikis and settings always stay.

name=tiddlydesktop-quicksilver title="TiddlyDesktop Quicksilver"
here=$(dirname "$(readlink -f "$0")")
share=${XDG_DATA_HOME:-$HOME/.local/share}
installed=$share/$name entries=$share/applications link=$HOME/.local/bin/$name
settings=${XDG_CONFIG_HOME:-$HOME/.config}/TiddlyDesktop-Quicksilver
# What belongs to the program, one name in each line. Everything else in its folder is somebody's.
list=resources/program-files.txt
# What closes the firewall again
opened=.firewall

# Each of them is a line
say() { printf '%s\n' "$@"; }
fail() { say "$@" >&2; exit 1; }
asking() { [ -t 0 ] && [ -t 1 ]; }
# ask <question> <answer for Enter>
ask() { printf '%s ' "$1" >&2; read -r answer || exit 1; printf '%s' "${answer:-$2}"; }
yes_to() { asking || return 1; case $(ask "$1 [Y/n]" y) in [Yy]*) return 0;; esac; return 1; }
# The same without an answer that comes by itself
either() {
	while asking; do
		answer=$(ask "$1 [y/n]" "") || return 1
		case $answer in [Yy]*) return 0;; [Nn]*) return 1;; esac
	done
	return 1
}
# Commands, one in each line
show() { say ""; printf '%s\n' "$1" | sed 's/^/  /'; say ""; }
run() {
	while IFS= read -r line <&3; do sh -c "$line" || return 1; done 3<<-END
		$1
	END
}

is_ours() { [ -f "$1/$name.bin" ] && [ -f "$1/$name" ]; }
is_empty() { [ -z "$(ls -A "$1" 2>/dev/null)" ]; }
is_running() {
	for exe in /proc/[0-9]*/exe; do
		case $(readlink "$exe" 2>/dev/null) in "$1/$name.bin"*) return 0;; esac
	done
	return 1
}
wait_for_its_end() {
	while is_running "$1"; do
		asking || fail "TiddlyDesktop is running from $1. Quit it first."
		ask "TiddlyDesktop is running from $1. Quit it, then press Enter." "" >/dev/null || exit 1
	done
}

# Takes the program out of a folder, and nothing else
take_out() {
	[ -f "$1/$list" ] || return 0
	cp "$1/$list" "$1/.program-files" || return 1
	while IFS= read -r item; do
		case $item in ""|.|..|*/*) ;; *) rm -rf "${1:?}/$item";; esac
	done < "$1/.program-files"
	rm -f "$1/.program-files"
}
must_start() {
	try=$1/.try-program starts=
	: > "$try" 2>/dev/null || fail "$1 can not be written into."
	chmod +x "$try" 2>/dev/null
	[ ! -x "$try" ] || starts=yes
	rm -f "$try"
	[ -n "$starts" ] && return
	rmdir "$1" 2>/dev/null
	fail "Linux starts no programs from the drive of $1. For a USB stick, that is mostly because of its format, FAT32. With exFAT it works, and Windows knows that, too."
}
# Puts the program into a folder. All of it is there before anything of the old one goes.
put_into() {
	mkdir -p "$1" || fail "The folder $1 could not be made."
	new=$1/.new-program
	rm -rf "$new"
	must_start "$1"
	mkdir "$new" || fail "$1 can not be written into."
	while IFS= read -r item; do
		[ -n "$item" ] || continue
		# Without -p, as exFAT keeps no rights
		cp -R "$here/$item" "$new/" || { rm -rf "$new"; fail "The program could not be copied to $1. Nothing has changed there."; }
	done < "$here/$list"
	take_out "$1" || fail "The old program could not be removed from $1."
	while IFS= read -r item; do
		[ -n "$item" ] || continue
		rm -rf "${1:?}/$item"
		mv "$new/$item" "$1/" || fail "$1/$item could not be put in place. Run this once more."
	done < "$here/$list"
	rmdir "$new"
}

# https://specifications.freedesktop.org/desktop-entry-spec/latest/exec-variables.html says how to quote
quoted() {
	case $1 in
		*[!A-Za-z0-9_./+@:,=-]*) printf '"%s"' "$(printf '%s' "$1" | sed 's/["`$\\]/\\&/g; s/\\/\\\\/g; s/%/%%/g')";;
		*) printf '%s' "$1";;
	esac
}
plain() { printf '%s' "$1" | sed 's/\\/\\\\/g'; }
# write_entry <file> <folder of the program> <its name in the menus> <what it opens>: the same as that of the .deb. TryExec: only while the program is there, as a stick may not be
write_entry() {
	mkdir -p "$entries" && cat > "$entries/$1" <<-END || return 1
		[Desktop Entry]
		Name=$3
		TryExec=$(plain "$2/$name")
		Exec=$(quoted "$2/$name") %U
		Terminal=false
		Type=Application
		Icon=$(plain "$2/icon.png")
		StartupWMClass=$name
		Comment=A very fast desktop home for TiddlyWiki 5 and TiddlyWiki Classic
		MimeType=$4
		Categories=Office;
	END
	refresh_menus
}
leads_to() { grep -qF "Exec=$(quoted "$2/$name") " "$entries/$1" 2>/dev/null; }
# A portable one leaves nothing on the computer, unless the user wants it to
offer_entry() {
	say "" "This computer can have an entry for it in its menus. It then also opens HTML files and links to tiddlers. The entry is a small file in your home folder, and is only shown while the program is there."
	if either "Do you want an entry in the menus?"; then
		opens="text/html;x-scheme-handler/tiddlydesktop;"
		# The links are for the installed one
		[ ! -f "$entries/$name.desktop" ] || opens="text/html;"
		write_entry "$name-portable.desktop" "$1" "$title (portable)" "$opens" || say "The entry could not be written to $entries."
	elif leads_to "$name-portable.desktop" "$1"; then
		rm -f "$entries/$name-portable.desktop"
		refresh_menus
		say "The entry that was there is gone."
	fi
}
refresh_menus() { command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$entries" >/dev/null 2>&1; return 0; }

# Each wiki runs in a sandbox. Some systems, such as Ubuntu, only allow that with the help of a file that belongs to root.
allow_sandbox() {
	helper=$1/chrome-sandbox
	"$1/$name" --can-sandbox && return
	[ -u "$helper" ] && [ "$(stat -c %u "$helper")" = 0 ] && return
	case ,$(findmnt -no OPTIONS -T "$1" 2>/dev/null), in *,nosuid,*) say "" "This system does not allow the sandbox in which each wiki runs to a program on this drive. It can be allowed for one in your home folder."; return;; esac
	# Chromium does not find it there
	case $1 in *[[:space:]]*) say "" "This system does not allow the sandbox in which each wiki runs. TiddlyDesktop says at its start what can be done."; return;; esac
	commands="sudo chown root '$helper' && sudo chmod 4755 '$helper'"
	say "" "Each wiki runs in a sandbox. This system only allows it after:"
	show "$commands"
	if command -v sudo >/dev/null 2>&1 && yes_to "Do that now? It asks for your password."; then
		run "$commands" || say "That did not work. TiddlyDesktop says at its start what can be done."
	fi
}

# open_firewall <folder of the program> <its settings>. What there is and what it needs, see src/firewall.js
part() { printf '%s\n' "$told" | sed -n "s/^$1 //p"; }
open_firewall() {
	told=$(ELECTRON_RUN_AS_NODE=1 "$1/$name.bin" "$1/resources/app.asar/src/firewall.js" "$2" 2>/dev/null) && port=$(part port) && [ -n "$port" ] || { say "It could not be found out which firewall there is."; return 1; }
	commands=$(part open) closing=$(part close) from=$(part network | paste -sd ' ' -)
	case $(part name) in
		"") say "" "No firewall is active that would be in the way of the sync with other devices."; return;;
		other) say "" "There is a firewall that this does not know. For the sync with other devices, it has to let port $port through, for TCP and UDP${from:+, from $from}."; return;;
	esac
	if [ -z "$commands" ]; then
		say "" "This computer is in no network now. For the sync with other devices, start this again when it is:" "" "  $1/install.sh --firewall"
		return
	fi
	if is_open "$1"; then say "" "The firewall lets the sync with other devices through already."; return; fi
	say "" "TiddlyDesktop can keep your wikis the same on several devices. One of them is in the middle. If it is this computer, its firewall ($(part name)) has to let the others through. This does so for your own network only:"
	show "$commands"
	if ! command -v sudo >/dev/null 2>&1; then say "There is no sudo here. Run this as root, without the word sudo."; return; fi
	either "Do you want to set up your firewall for the sync? It asks for your password." || return 0
	if ! run "$commands"; then say "That did not work. TiddlyDesktop runs without it, only the sync does not."; return 1; fi
	say "The firewall lets the sync through now."
	# For --remove, and so that a newer version does not ask again
	[ "$1" != "$installed" ] || say "$closing" >> "$1/$opened"
}
is_open() { [ -f "$1/$opened" ] && ! printf '%s\n' "$closing" | grep -qvxFf "$1/$opened"; }
close_firewall() {
	[ -f "$installed/$opened" ] || return 0
	commands=$(sort -u "$installed/$opened")
	say "" "The firewall still lets the sync through. This closes it again:"
	show "$commands"
	if yes_to "Do that now? It asks for your password."; then run "$commands" || say "That did not work."; fi
	rm -f "${installed:?}/$opened"
}
start_it() {
	yes_to "Start it now?" || return 0
	trap '' HUP # the terminal may close right after this
	if command -v setsid >/dev/null 2>&1; then setsid "$1/$name" >/dev/null 2>&1 < /dev/null &
	else nohup "$1/$name" >/dev/null 2>&1 < /dev/null & fi
}

install_it() {
	[ "$(id -u)" != 0 ] || fail "This installs TiddlyDesktop for one user. Run it as that user, without sudo."
	[ "$here" != "$installed" ] || fail "This is the installed one. For a newer version, run the install.sh that comes with it."
	[ ! -e "$installed" ] || is_ours "$installed" || is_empty "$installed" || fail "There is something else in $installed."
	wait_for_its_end "$installed"
	say "Copying to $installed ..."
	put_into "$installed"
	write_entry "$name.desktop" "$installed" "$title" "text/html;x-scheme-handler/tiddlydesktop;" || fail "The entry for the menus could not be written to $entries."
	command=$installed/$name other=
	if [ ! -e "$link" ] && [ ! -L "$link" ] || [ "$(readlink "$link")" = "$installed/$name" ]; then
		mkdir -p "$(dirname "$link")" && ln -sfn "$installed/$name" "$link" && case :$PATH: in *":$(dirname "$link"):"*) command=$name;; esac
	else other=yes; fi
	allow_sandbox "$installed"
	! asking || open_firewall "$installed" "$settings"
	say "" "$title is installed. It is in your menus, or start it with:" "" "  $command" "" \
		"Its settings are in $settings." "To remove it: $installed/install.sh --remove" "The folder $here is not needed any more."
	[ -z "$other" ] || say "" "$link leads to something else, and stays as it is."
	[ ! -d "$here/data" ] || say "" "Its folder data, with the settings of the portable one, has not been taken over. The installed one can do that:" "Settings, Earlier TiddlyDesktop."
	say ""
	start_it "$installed"
}

make_portable() {
	place=$1
	if [ -z "$place" ] && asking; then
		say "" "Where should it be? The settings go into a folder called data in there. One that is there already is brought up to date." >&2
		place=$(ask "Folder [$here]:" "$here") || exit 1
	fi
	case ${place:=$here} in "~") place=$HOME;; "~/"*) place=$HOME/${place#"~/"};; /*) ;; *) place=$PWD/$place;; esac
	[ ! -d "$place" ] || place=$(readlink -f "$place")
	[ "$place" != "$installed" ] || fail "The installed one is there. Choose another folder."
	if [ "$place" != "$here" ]; then
		[ ! -e "$place" ] || is_ours "$place" || is_empty "$place" || fail "There are other things in $place. Choose a new folder, or one with TiddlyDesktop in it."
		wait_for_its_end "$place"
		say "Copying to $place ..."
		put_into "$place"
	else
		wait_for_its_end "$here"
		must_start "$here"
	fi
	mkdir -p "$place/data" || fail "The folder $place/data could not be made."
	allow_sandbox "$place"
	if asking; then
		offer_entry "$place"
		open_firewall "$place" "$(readlink -f "$place/data")"
	fi
	say "" "$title is portable now. Start it with:" "" "  $place/$name" "" "Its settings, the wiki list and earlier versions of your wikis are in $place/data." "You can move the whole folder, or take it along on a USB stick." ""
	start_it "$place"
}

remove_it() {
	is_ours "$installed" || fail "$title is not installed in $installed."
	wait_for_its_end "$installed"
	close_firewall
	take_out "$installed" || fail "$installed could not be removed."
	[ "$(readlink "$link")" != "$installed/$name" ] || rm -f "$link"
	# The second one is what the switch for links in the settings has made
	for entry in "$name.desktop" "$name-links.desktop"; do
		if leads_to "$entry" "$installed"; then rm -f "${entries:?}/$entry"; fi
	done
	refresh_menus
	rmdir "$installed" 2>/dev/null || say "In $installed there are still things that do not belong to the program."
	say "$title has been removed. Your wikis are where they were, and the settings are still in $settings."
}

usage() { sed -n '2,/^$/s/^# \{0,1\}//p' "$here/install.sh"; }

main() {
	[ -f "$here/$list" ] || fail "Run this in the folder that comes out of the tar.gz."
	case ${1:-} in
		--install) install_it; return;;
		--portable) make_portable "${2:-$here}"; return;;
		--remove) remove_it; return;;
		--firewall)
			if [ -d "$here/data" ]; then open_firewall "$here" "$here/data"
			elif is_ours "$installed"; then open_firewall "$installed" "$settings"
			else open_firewall "$here" "$settings"; fi
			return;;
		"") ;;
		*) usage; return 2;;
	esac
	if ! asking; then usage; return 2; fi
	say "" "$title" ""
	if [ "$here" = "$installed" ]; then
		yes_to "It is installed for you. Remove it?" && remove_it
		return 0
	fi
	if is_ours "$installed"; then say "  1  Bring the installed one up to date"; else say "  1  Install it for you, with an entry in the menus"; fi
	say "  2  Portable: everything stays in one folder, for example on a USB stick"
	if is_ours "$installed"; then say "  3  Remove the installed one"; fi
	say "  q  Do nothing" ""
	case $(ask "Your choice [1]:" 1) in
		1) install_it;;
		2) make_portable "";;
		3) remove_it;;
		*) say "Nothing has changed.";;
	esac
}
main "$@"; exit
