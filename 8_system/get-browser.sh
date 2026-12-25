#!/bin/sh
# get-browser.sh — download + optimize the portable Chromium used for Qwen
# subscription auth (ungoogled-chromium, no Google services). Installs into
# 8_system/browser/<platform>/. Run on Linux; needs curl, jq, tar, xz, 7z, strip.
#   sh 8_system/get-browser.sh            # all platforms
#   sh 8_system/get-browser.sh linux-x64  # one platform
set -eu

ROOT=$(cd "$(dirname "$0")" && pwd)
. "$ROOT/i18n.sh"
DEST=$ROOT/browser
WORK=$(mktemp -d "${TMPDIR:-/tmp}/pc-getbrowser.XXXXXX")
HINTED=0
cleanup() {
    rm -rf "$WORK"
    if [ "$HINTED" = 0 ] && [ -t 1 ] && [ -z "${PC_NO_PAUSE:-}" ]; then
        printf '\n%s\n' "$(msg window_close_hint)"
        HINTED=1
    fi
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM
mkdir -p "$DEST"

# Download with a progress bar and resume support (large browser archives).
fetch() { # url out
    if [ -t 2 ]; then p=--progress-bar; else p=-sS; fi
    curl -fL "$p" --retry 3 --retry-delay 2 --connect-timeout 20 -C - -o "$2" "$1"
}

# latest release asset URL by name substring
asset_url() { # repo name-substring
    curl -fsSL "https://api.github.com/repos/ungoogled-software/$1/releases/latest" \
        | jq -r --arg s "$2" '.assets[] | select(.name | contains($s)) | .browser_download_url' | head -1
}

keep_locales() { # dir  (pak-style locales)
    [ -d "$1/locales" ] || return 0
    ( cd "$1/locales" && ls | grep -vE '^(ru|en-US|en-GB)\.pak$' | xargs -r rm -f )
}

get_linux() {
    url=$(asset_url ungoogled-chromium-portablelinux x86_64_linux.tar.xz)
    echo "==> linux-x64: $url"
    fetch "$url" "$WORK/linux.tar.xz"
    mkdir -p "$WORK/linux" && tar -xf "$WORK/linux.tar.xz" -C "$WORK/linux"
    src=$(find "$WORK/linux" -maxdepth 2 -name chrome -type f | head -1)
    src=$(dirname "$src")
    strip --strip-unneeded "$src/chrome" 2>/dev/null || true
    keep_locales "$src"
    rm -f "$src/chromedriver"
    rm -rf "$DEST/linux-x64" && mkdir -p "$DEST/linux-x64"
    cp -a "$src/." "$DEST/linux-x64/"
}

get_windows() {
    url=$(asset_url ungoogled-chromium-windows windows_x64.zip)
    echo "==> windows-x64: $url"
    fetch "$url" "$WORK/win.zip"
    mkdir -p "$WORK/win" && 7z x -y -o"$WORK/win" "$WORK/win.zip" >/dev/null
    src=$(find "$WORK/win" -maxdepth 2 -name chrome.exe -type f | head -1)
    src=$(dirname "$src")
    keep_locales "$src"
    rm -f "$src/chromedriver.exe"
    rm -rf "$DEST/windows-x64" && mkdir -p "$DEST/windows-x64"
    cp -a "$src/." "$DEST/windows-x64/"
}

get_macos() { # plat asset-substring
    url=$(asset_url ungoogled-chromium-macos "$2")
    echo "==> $1: $url"
    fetch "$url" "$WORK/mac.dmg"
    rm -rf "$WORK/mac"; mkdir -p "$WORK/mac" && 7z x -y -o"$WORK/mac" "$WORK/mac.dmg" >/dev/null
    app=$(find "$WORK/mac" -maxdepth 3 -name 'Chromium.app' -type d | head -1)
    # macOS .app has symlinks exFAT cannot store: ship as tar.gz, browser-open.sh
    # extracts it at launch. Signed + notarized: do NOT strip or remove files.
    ( cd "$(dirname "$app")" && tar -czf "$DEST/$1.tar.gz" Chromium.app )
    rm -rf "$WORK/mac" "$WORK/mac.dmg"
}

want=${1:-all}
case "$want" in
    linux-x64) get_linux ;;
    windows-x64) get_windows ;;
    macos-arm64) get_macos macos-arm64 arm64-macos.dmg ;;
    all) get_linux; get_windows; get_macos macos-arm64 arm64-macos.dmg ;;
    *) echo "unknown platform: $want" >&2; exit 1 ;;
esac
echo "==> done:"; du -sh "$DEST"/* 2>/dev/null
