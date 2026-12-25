#!/bin/sh
# Portable Qwen secrets manager - macOS launcher.
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PC_SYS_DIR="$ROOT/8_system"; export PC_SYS_DIR
. "$ROOT/8_system/i18n.sh"
NODE="$ROOT/8_system/bin/macos-arm64/qwen-code/node/bin/node"
show_hint() {
    if [ -t 1 ] && [ -z "${PC_NO_PAUSE:-}" ]; then
        printf '\n%s\n' "$(msg window_close_hint)"
    fi
}
if [ ! -f "$NODE" ]; then
    echo "ERROR: bundled Node.js not found: $NODE" >&2
    show_hint
    exit 1
fi
RC=0
"$NODE" "$ROOT/8_system/secrets.mjs" "$@" || RC=$?
show_hint
exit "$RC"
