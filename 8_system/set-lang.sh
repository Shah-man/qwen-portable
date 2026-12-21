#!/bin/sh
# set-lang.sh - switch the interface language of every launcher on the drive.
#   sh set-lang.sh en|ru
# The shared Node implementation also updates Qwen's language settings and the
# generated README files, so every operating system performs the same switch.
set -eu
ROOT=$(cd "$(dirname "$0")" && pwd)

case "$(uname -s)" in
    Linux) PLAT=linux-x64 ;;
    Darwin) PLAT=macos-arm64 ;;
    *) echo "unsupported operating system: $(uname -s)" >&2; exit 1 ;;
esac

NODE="$ROOT/bin/$PLAT/qwen-code/node/bin/node"
if [ ! -f "$NODE" ]; then
    echo "Node runtime not found: $NODE" >&2
    exit 1
fi

RC=0
"$NODE" "$ROOT/set-lang.mjs" "${1:-}" || RC=$?
if [ "$RC" -eq 0 ]; then
    # Let a window opened by double-click show the confirmation briefly.
    sleep 2
elif [ -t 0 ] && [ -z "${PC_NO_PAUSE:-}" ]; then
    printf '%s' "Press Enter to close..."
    read -r _ || true
fi
exit "$RC"
