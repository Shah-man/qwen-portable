#!/bin/sh
# 1_browser-start/Linux.sh — open the portable browser (cookies stay on the USB).
# The terminal stays open and shows status info; the browser runs alongside it.
# If an encrypted profile exists, ask the password once to unlock it.
cd "$(dirname "$0")/.." || exit 1
ROOT="$PWD/8_system"
if [ ! -f "$ROOT/key.age" ] || [ ! -f "$ROOT/secret.age" ]; then
    "$ROOT/bin/linux-x64/qwen-code/node/bin/node" "$ROOT/secrets.mjs" --first-run || exit 1
fi
if [ -f "$ROOT/browser-profile.age" ] && [ -z "${PC_BROWSER_IDENTITY:-}" ]; then
    ID=$(mktemp /dev/shm/pc-browser-id.XXXXXX 2>/dev/null || mktemp)
    if "$ROOT/bin/linux-x64/age" -d -o "$ID" "$ROOT/key.age"; then
        export PC_BROWSER_IDENTITY="$ID"
    else
        rm -f "$ID"
    fi
fi
exec sh ./8_system/browser-open.sh "$@"
