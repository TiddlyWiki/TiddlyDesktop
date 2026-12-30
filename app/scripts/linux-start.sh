#!/bin/sh
# Starts TiddlyDesktop from the folder in which it was unpacked. Each wiki runs in a sandbox. Where the system does not
# allow that, the program ends at once, and this says what can be done about it.
here=$(dirname "$(readlink -f "$0")")
program="$here/tiddlydesktop-quicksilver.bin"

allowed() {
	case " $* " in *" --no-sandbox "*) return 0;; esac
	# Ubuntu and others: only for the programs they know
	[ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = 1 ] && return 1
	command -v unshare >/dev/null 2>&1 || return 0
	unshare -Ur true 2>/dev/null
}
# What install.sh asks
if [ "${1:-}" = --can-sandbox ]; then allowed; exit; fi
if allowed "$@"; then exec "$program" "$@"; fi

# Perhaps somebody has allowed it already, so try
began=$(date +%s)
"$program" "$@"
ended=$?
case $ended in
	132|133|134) if [ $(($(date +%s) - began)) -lt 10 ]; then ELECTRON_RUN_AS_NODE=1 "$program" "$here/resources/app.asar/src/no-sandbox.js" "$here"; fi;;
esac
exit $ended
