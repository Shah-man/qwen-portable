#!/bin/sh
# open-terminal.sh - run start.sh inside a terminal window (Linux).
#
# Used by 2_cloud-start/Linux.sh and 3_offline-start/Linux.sh. If already running in a terminal, runs start.sh
# directly; otherwise looks for a terminal emulator and starts it there.

DIR=$(cd "$(dirname "$0")" && pwd)
PC_SYS_DIR=$DIR
. "$DIR/i18n.sh"
START=${1:-$DIR/start.sh}
[ $# -gt 0 ] && shift

show_hint() {
    if [ -t 1 ] && [ -z "${PC_NO_PAUSE:-}" ]; then
        printf '\n%s\n' "$(msg window_close_hint)"
    fi
}

# In a normal terminal, run in place. The file manager opens kgx narrow
# (~45 cols); in that case fall through and open a fresh full-size window.
if [ -t 0 ] && [ -t 1 ]; then
    cols=$(tput cols 2>/dev/null || echo 80)
    [ "$cols" -ge 70 ] && exec sh "$START" "$@"
fi

# Single-quote a string for a shell command line (for terminals that take
# the command as one string).
shquote() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }
CMDSTR="sh $(shquote "$START")"

# Run the start.sh in terminal $1, using that terminal's own syntax.
run_in() {
    term=$1
    case "$(basename "$term")" in
        xdg-terminal-exec)          "$term" sh "$START" ;;
        gnome-terminal|kgx)         "$term" -- sh "$START" ;;
        ptyxis)                     "$term" --new-window -- sh "$START" ;;
        xfce4-terminal|mate-terminal) "$term" -x sh "$START" ;;
        lxterminal|tilix)           "$term" -e "$CMDSTR" ;;
        kitty|foot)                 "$term" sh "$START" ;;
        wezterm)                    "$term" start -- sh "$START" ;;
        # x-terminal-emulator (Debian alternatives), konsole, qterminal,
        # alacritty, xterm and unknown $TERMINAL: -e followed by the command.
        *)                          "$term" -e sh "$START" ;;
    esac
}

# Start it in the background; if it fails within ~2 s, try the next one.
# Terminals that hand the window to a running server (gnome-terminal, kgx,
# ptyxis) exit 0 right away - that counts as success too.
try_term() {
    command -v "$1" >/dev/null 2>&1 || return 1
    cd "$DIR" || return 1
    run_in "$(command -v "$1")" >/dev/null 2>&1 &
    pid=$!
    i=0
    while [ $i -lt 20 ]; do
        if ! kill -0 "$pid" 2>/dev/null; then
            wait "$pid"
            return $?
        fi
        sleep 0.1; i=$((i + 1))
    done
    return 0
}

for t in ${TERMINAL:-} xdg-terminal-exec x-terminal-emulator ptyxis kgx \
         gnome-terminal konsole xfce4-terminal mate-terminal lxterminal \
         qterminal tilix kitty alacritty foot wezterm xterm; do
    [ -n "$t" ] || continue
    if try_term "$t"; then
        show_hint
        exit 0
    fi
done

MSG="$(msg no_terminal "$(shquote "$START")")"
if command -v notify-send >/dev/null 2>&1; then
    notify-send -u critical "Qwen Code (portable)" "$MSG"
elif command -v zenity >/dev/null 2>&1; then
    zenity --error --title="Qwen Code (portable)" --text="$MSG"
elif command -v kdialog >/dev/null 2>&1; then
    kdialog --title "Qwen Code (portable)" --error "$MSG"
else
    printf '%s\n' "$MSG" >&2
fi
show_hint
exit 1
