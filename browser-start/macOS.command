#!/bin/sh
# browser-start/macOS.command — open the portable browser (cookies on the USB).
# The terminal stays open and shows status info; the browser runs alongside it.
cd "$(dirname "$0")/.." || exit 1
ROOT="$PWD/system"
if [ -f "$ROOT/browser-profile.age" ] && [ -z "${PC_BROWSER_IDENTITY:-}" ]; then
    ID=$(mktemp /dev/shm/pc-browser-id.XXXXXX 2>/dev/null || mktemp)
    if "$ROOT/bin/macos-arm64/age" -d -o "$ID" "$ROOT/key.age"; then
        export PC_BROWSER_IDENTITY="$ID"
    else
        rm -f "$ID"
    fi
fi
exec sh ./system/browser-open.sh "$@"