#!/bin/sh
# get-offline.sh — download the offline-helper kit: Qwen3-1.7B GGUF model +
# llama.cpp CPU builds. Installs into 7_offline/ (models/ + bin/<platform>/).
# Run on Linux; needs curl, tar, 7z (for the Windows zip).
#   sh 8_system/get-offline.sh            # model + all platforms
#   sh 8_system/get-offline.sh linux-x64  # one platform
#   sh 8_system/get-offline.sh model      # just the model
set -eu

ROOT=$(cd "$(dirname "$0")" && pwd)
. "$ROOT/i18n.sh"
OFFLINE=$(dirname "$ROOT")/7_offline
WORK=$(mktemp -d "${TMPDIR:-/tmp}/pc-getoffline.XXXXXX")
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
mkdir -p "$OFFLINE/models" "$OFFLINE/bin"

# Download with a progress bar and resume support (the model is ~1.1 GB).
fetch() { # url out
    if [ -t 2 ]; then p=--progress-bar; else p=-sS; fi
    curl -fL "$p" --retry 3 --retry-delay 2 --connect-timeout 20 -C - -o "$2" "$1"
}

LLAMA_VER=b12480
MODEL_URL="https://huggingface.co/Qwen/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf"
LLAMA_BASE="https://github.com/ggml-org/llama.cpp/releases/download/$LLAMA_VER"

get_model() {
    if [ -s "$OFFLINE/models/Qwen3-1.7B-Q4_K_M.gguf" ]; then
        echo "==> model already present"; return 0
    fi
    echo "==> model Qwen3-1.7B-Q4_K_M.gguf (~1.1 GB)"
    fetch "$MODEL_URL" "$OFFLINE/models/Qwen3-1.7B-Q4_K_M.gguf"
}

get_bin() { # plat asset ext
    echo "==> llama.cpp $1 ($LLAMA_VER)"
    fetch "$LLAMA_BASE/$2" "$WORK/llama.$3"
    rm -rf "$WORK/x"; mkdir -p "$WORK/x"
    case "$3" in
        tar.gz) tar -xzf "$WORK/llama.$3" -C "$WORK/x" ;;
        zip)    7z x -y -o"$WORK/x" "$WORK/llama.$3" >/dev/null ;;
    esac
    srv=$(find "$WORK/x" \( -name 'llama-server' -o -name 'llama-server.exe' \) | head -1)
    [ -n "$srv" ] || { echo "llama-server not found in $2" >&2; return 1; }
    src=$(dirname "$srv")
    rm -rf "$OFFLINE/bin/$1"; mkdir -p "$OFFLINE/bin/$1"
    cp -a "$src/." "$OFFLINE/bin/$1/"
    rm -rf "$WORK/x" "$WORK/llama.$3"
}

want=${1:-all}
case "$want" in
    model) get_model ;;
    linux-x64)   get_bin linux-x64   "llama-$LLAMA_VER-bin-ubuntu-x64.tar.gz"  tar.gz ;;
    windows-x64) get_bin windows-x64 "llama-$LLAMA_VER-bin-win-cpu-x64.zip"    zip ;;
    macos-arm64) get_bin macos-arm64 "llama-$LLAMA_VER-bin-macos-arm64.tar.gz" tar.gz ;;
    all)
        get_model
        get_bin linux-x64   "llama-$LLAMA_VER-bin-ubuntu-x64.tar.gz"  tar.gz
        get_bin windows-x64 "llama-$LLAMA_VER-bin-win-cpu-x64.zip"    zip
        get_bin macos-arm64 "llama-$LLAMA_VER-bin-macos-arm64.tar.gz" tar.gz
        ;;
    *) echo "unknown: $want" >&2; exit 1 ;;
esac
echo "==> done:"; du -sh "$OFFLINE/models" "$OFFLINE/bin"/* 2>/dev/null
