#!/bin/sh
# browser-open.sh — portable Chromium for Qwen subscription auth.
# Called by Qwen via the BROWSER hook:  sh browser-open.sh <url>
#
# The profile lives in RAM while browsing and is saved back to the drive
# ENCRYPTED as browser-profile.age (age, key.pub), so cookies stay on the USB
# and cannot be read without the password. RAM is used because exFAT cannot
# store Chromium's symlink lock (SingletonLock). The decryption identity comes
# from start.sh via PC_BROWSER_IDENTITY (the BROWSER hook has no terminal).
set -u

ROOT=$(cd "$(dirname "$0")" && pwd)
. "$ROOT/i18n.sh"
URL=${1:-https://chat.qwen.ai}

T=""
HINTED=0
cleanup() {
    [ -n "$T" ] && rm -rf "$T"
    if [ "$HINTED" = 0 ] && [ -t 1 ] && [ -z "${PC_NO_PAUSE:-}" ]; then
        printf '\n%s\n' "$(msg window_close_hint)"
        HINTED=1
    fi
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM

OS=$(uname -s)
case "$OS" in
    Linux)
        case "$(uname -m)" in
            x86_64|amd64) PLAT=linux-x64 ;;
            *) echo "$(msg br_unsupported_arch "$(uname -m)")" >&2; exit 1 ;;
        esac ;;
    Darwin)
        if [ "$(uname -m)" = arm64 ] || [ "$(sysctl -n sysctl.proc_translated 2>/dev/null)" = 1 ]; then
            PLAT=macos-arm64
        else
            echo "$(msg br_intel_mac)" >&2; exit 1
        fi ;;
    *) echo "$(msg br_unsupported_os "$OS")" >&2; exit 1 ;;
esac

# RAM-backed dir. /dev/shm on Linux; elsewhere fall back to a temp dir.
T=$(mktemp -d /dev/shm/pc-browser.XXXXXX 2>/dev/null) \
    || T=$(mktemp -d "${XDG_RUNTIME_DIR:-/tmp}/pc-browser.XXXXXX" 2>/dev/null) \
    || T=$(mktemp -d "${TMPDIR:-/tmp}/pc-browser.XXXXXX")

# Locate the browser. Linux runs straight from the drive; the macOS .app has
# symlinks exFAT cannot store, so it ships as a tar and is extracted here.
if [ "$OS" = Linux ]; then
    CHROME="$ROOT/browser/$PLAT/chrome"
    export LD_LIBRARY_PATH="$ROOT/browser/$PLAT${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
else
    ARCHIVE="$ROOT/browser/$PLAT.tar.gz"
    [ -f "$ARCHIVE" ] || { echo "$(msg br_no_archive "$ARCHIVE")" >&2; exit 1; }
    echo "$(msg br_extracting)"
    mkdir -p "$T/app"
    tar -xzf "$ARCHIVE" -C "$T/app"
    # Archives built on Windows can lose POSIX execute bits. Restore owner
    # permissions inside the disposable RAM copy before Chromium is launched.
    chmod -R u+rwx "$T/app"
    CHROME="$T/app/Chromium.app/Contents/MacOS/Chromium"
fi
[ -x "$CHROME" ] || { echo "$(msg br_not_found "$CHROME")" >&2; exit 1; }

mkdir -p "$T/profile"
AGE="$ROOT/bin/$PLAT/age"
# Restore the encrypted profile using the identity handed over by start.sh.
if [ -f "$ROOT/browser-profile.age" ] && [ -n "${PC_BROWSER_IDENTITY:-}" ] && [ -f "$PC_BROWSER_IDENTITY" ]; then
    cp "$PC_BROWSER_IDENTITY" "$T/age-id"
    rm -f "$PC_BROWSER_IDENTITY"
    if "$AGE" -d -i "$T/age-id" -o "$T/profile.tar" "$ROOT/browser-profile.age" 2>/dev/null; then
        tar -xf "$T/profile.tar" -C "$T/profile" 2>/dev/null || true
    fi
    rm -f "$T/profile.tar" "$T/age-id"
fi

# Keep everything inside the RAM profile: no host keychain, no background
# network, no crash reports. --password-store=basic avoids the system keyring.
# HOME is redirected to RAM so crashpad/settings never touch the host ~/.config.
# UI language follows the launcher choice (8_system/lang.conf via i18n.sh).
PC_LANG=${PC_LANG:-en}
[ -f "$ROOT/i18n.sh" ] && . "$ROOT/i18n.sh"
if [ "$PC_LANG" = ru ]; then BLANG=ru; else BLANG=en; fi
mkdir -p "$T/home"
echo "$(msg br_title)"
echo "$(msg br_ram_cookies)"
if [ -f "$ROOT/browser-profile.age" ]; then
    echo "$(msg br_restored)"
else
    echo "$(msg br_new_profile)"
fi
echo "$(msg br_close_saves)"
echo "$(msg br_minimize)"
# On Linux the browser UI language comes from the locale, not --lang.
if [ "$PC_LANG" = ru ]; then BLOCALE=ru_RU.UTF-8; else BLOCALE=en_US.UTF-8; fi
LANGUAGE="$BLANG" LC_ALL="$BLOCALE" LANG="$BLOCALE" \
HOME="$T/home" XDG_CONFIG_HOME="$T/home/.config" XDG_CACHE_HOME="$T/home/.cache" "$CHROME" \
    --user-data-dir="$T/profile" \
    --crash-dumps-dir="$T/crashes" \
    --no-first-run --no-default-browser-check \
    --disable-sync --disable-background-networking \
    --disable-breakpad --disable-crash-reporter --no-pings \
    --password-store=basic --disable-features=Translate,MediaRouter \
    --lang="$BLANG" \
    "$URL" >/dev/null 2>&1 &
CPID=$!
wait "$CPID" 2>/dev/null

# Save cookies/profile back to the drive ENCRYPTED (key.pub, no password needed
# to encrypt); skip regenerable caches and the runtime singleton locks.
if [ -f "$ROOT/key.pub" ]; then
    tar -cf "$T/profile.tar" -C "$T/profile" \
        --exclude='./Default/Cache' --exclude='./Default/Code Cache' \
        --exclude='./GPUCache' --exclude='./GrShaderCache' --exclude='./ShaderCache' \
        --exclude='./SingletonLock' --exclude='./SingletonSocket' --exclude='./SingletonCookie' \
        . 2>/dev/null
    if "$AGE" -R "$ROOT/key.pub" -o "$ROOT/browser-profile.age.part" "$T/profile.tar" 2>/dev/null; then
        mv -f "$ROOT/browser-profile.age.part" "$ROOT/browser-profile.age"
        echo "$(msg br_saved)"
    fi
    rm -f "$T/profile.tar" "$ROOT/browser-profile.age.part"
fi
HINTED=1
echo "$(msg br_closed)"
