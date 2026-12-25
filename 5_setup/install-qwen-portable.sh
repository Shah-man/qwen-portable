#!/bin/sh
# install-qwen-portable.sh - one-command bootstrap for Linux and macOS.
#   sh install-qwen-portable.sh [target-dir] [--lang en|ru] [--force] [--restore backup-dir]
# Downloads the official Qwen Code build for THIS platform (it bundles Node),
# then hands over to install-qwen-portable.mjs, which is identical on all three systems.
# Needs only curl and tar - both ship with Linux, macOS and Windows 10 1803+.
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
# Sources live one level up when this script sits in 5_setup/ (repo or drive).
if [ -d "$HERE/../8_system" ]; then SRC=$(cd "$HERE/.." && pwd); else SRC=$HERE; fi
# Same catalogue as every other script on the drive: 8_system/messages.tsv.
# The wrapper runs before Node, so it picks the language from --lang or from
# the lang.conf already saved on the drive.
if [ -f "$SRC/8_system/i18n.sh" ]; then
    PC_SYS_DIR="$SRC/8_system"
    export PC_SYS_DIR
    . "$SRC/8_system/i18n.sh"
    _prev=$PC_LANG
    _i=1
    for _a in "$@"; do
        if [ "$_a" = "--lang" ]; then
            _n=$(( _i + 1 ))
            _v=$(eval "printf '%s' \"\${$_n}\"" 2>/dev/null || true)
            case "$_v" in ru|en) PC_LANG=$_v ;; esac
        fi
        _i=$(( _i + 1 ))
    done
    export PC_LANG
else
    msg() { printf '%s\n' "$1"; }
fi
say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
die() { printf '\n%s: %s\n' "$(msg err_prefix)" "$*" >&2; exit 1; }
show_hint() {
    if [ -t 1 ] && [ -z "${PC_NO_PAUSE:-}" ] && [ -f "$SRC/8_system/i18n.sh" ]; then
        # Refresh the catalogue when the target language file is available.
        if [ -f "$SRC/8_system/lang.conf" ]; then
            . "$SRC/8_system/i18n.sh"
        fi
        printf '\n%s\n' "$(msg window_close_hint)"
    fi
}
trap show_hint EXIT

for t in curl tar; do
    command -v "$t" >/dev/null 2>&1 || die "$(msg boot_need_tool "$t")"
done

case "$(uname -s)" in
    Linux)
        case "$(uname -m)" in
            x86_64|amd64) TARGET=linux-x64; EXT=tar.gz ;;
            *) die "$(msg arch_unsupported_linux "$(uname -m)")" ;;
        esac ;;
    Darwin)
        if [ "$(uname -m)" = arm64 ] || [ "$(sysctl -n sysctl.proc_translated 2>/dev/null)" = 1 ]; then
            TARGET=darwin-arm64; EXT=tar.gz
        else
            die "$(msg arch_unsupported_mac_intel)"
        fi ;;
    *) die "$(msg boot_os "$(uname -s)")" ;;
esac

CACHE=${BUILD_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/portable-qwen-build}
mkdir -p "$CACHE"
NODE_DIR=$CACHE/bootstrap
NODE=$NODE_DIR/qwen-code/node/bin/node

if [ ! -x "$NODE" ]; then
    say "$(msg boot_node)"
    OSS=https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/releases/qwen-code
    VER=$(curl -fsSL --retry 3 "$OSS/latest/VERSION" | tr -d '\r' | awk 'NF{print $1; exit}')
    case "$VER" in v*) ;; *) VER=v$VER ;; esac
    ASSET=qwen-code-$TARGET.$EXT
    SUM=$(curl -fsSL --retry 3 "$OSS/$VER/SHA256SUMS" \
          | awk -v n="$ASSET" '{f=$2; sub(/^\*/,"",f); if(f==n) print $1}')
    [ -n "$SUM" ] || die "$(msg inst_no_checksum "$ASSET")"
    curl -fL --retry 3 --progress-bar -o "$CACHE/$ASSET" "$OSS/$VER/$ASSET"
    GOT=$( (sha256sum "$CACHE/$ASSET" 2>/dev/null || shasum -a 256 "$CACHE/$ASSET") | cut -d' ' -f1)
    [ "$GOT" = "$SUM" ] || die "$(msg boot_sha "$ASSET")"
    rm -rf "$NODE_DIR"; mkdir -p "$NODE_DIR"
    tar -xzf "$CACHE/$ASSET" -C "$NODE_DIR"
    rm -f "$CACHE/$ASSET"
    [ -x "$NODE" ] || die "$(msg boot_no_node "$NODE")"
fi

RC=0
"$NODE" "$HERE/install-qwen-portable.mjs" "$@" || RC=$?
# The bootstrap Node is only a temporary helper. After a successful build
# remove it (and any downloads in that cache) so the host keeps no trace.
if [ "$RC" -eq 0 ]; then
    rm -rf "$CACHE" 2>/dev/null || true
fi
exit "$RC"
