#!/bin/sh
# 1_browser-start/Linux.sh — open the portable browser (cookies stay on the USB).
# The terminal stays open and shows status info; the browser runs alongside it.
# If an encrypted profile exists, ask the password once to unlock it.
cd "$(dirname "$0")/.." || exit 1
ROOT="$PWD/8_system"
PC_SYS_DIR="$ROOT"; export PC_SYS_DIR
. "$ROOT/i18n.sh"
show_hint() {
    if [ -t 1 ] && [ -z "${PC_NO_PAUSE:-}" ]; then
        printf '\n%s\n' "$(msg window_close_hint)"
    fi
}
if [ ! -f "$ROOT/key.age" ] || [ ! -f "$ROOT/secret.age" ]; then
    if ! "$ROOT/bin/linux-x64/qwen-code/node/bin/node" "$ROOT/secrets.mjs" --first-run; then
        show_hint
        exit 1
    fi
fi
if { [ -f "$ROOT/browser-profile.age" ] || [ -f "$ROOT/browser-session.age" ]; } && [ -z "${PC_BROWSER_IDENTITY:-}" ]; then
    ID=$(mktemp /dev/shm/pc-browser-id.XXXXXX 2>/dev/null || mktemp)
    if "$ROOT/bin/linux-x64/age" -d -o "$ID" "$ROOT/key.age"; then
        export PC_BROWSER_IDENTITY="$ID"
        export PC_BROWSER_IDENTITY_OWNED=1
    else
        rm -f "$ID"
    fi
fi
exec sh ./8_system/browser-open.sh "$@"
