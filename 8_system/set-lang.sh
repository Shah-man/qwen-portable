#!/bin/sh
# set-lang.sh - switch the interface language of every launcher on the drive.
#   sh set-lang.sh en|ru
# The shared Node implementation also updates Qwen's language settings and the
# generated README files, so every operating system performs the same switch.
set -eu
ROOT=$(cd "$(dirname "$0")" && pwd)
. "$ROOT/i18n.sh"
show_hint() {
    if [ -t 1 ] && [ -z "${PC_NO_PAUSE:-}" ]; then
        printf '\n%s\n' "$(msg window_close_hint)"
    fi
}

case "$(uname -s)" in
    Linux) PLAT=linux-x64 ;;
    Darwin) PLAT=macos-arm64 ;;
    *) echo "unsupported operating system: $(uname -s)" >&2; exit 1 ;;
esac

NODE="$ROOT/bin/$PLAT/qwen-code/node/bin/node"
if [ ! -f "$NODE" ]; then
    echo "Node runtime not found: $NODE" >&2
    show_hint
    exit 1
fi

RC=0
"$NODE" "$ROOT/set-lang.mjs" "${1:-}" || RC=$?
# Re-read lang.conf: the switch may just have changed the interface language.
. "$ROOT/i18n.sh"
if [ "$RC" -eq 0 ]; then
    # Let a window opened by double-click show the confirmation briefly.
    sleep 2
elif [ -t 0 ] && [ -z "${PC_NO_PAUSE:-}" ]; then
    printf '%s ' "$(msg press_enter_close)"
    read -r _ || true
fi
show_hint
exit "$RC"
