#!/bin/sh
# get-offline.sh — download the offline-helper kit: Qwen3-1.7B GGUF model +
# llama.cpp CPU builds. Installs into offline/ (models/ + bin/<platform>/).
# Run on Linux; needs curl, tar, 7z (for the Windows zip).
#   sh system/get-offline.sh            # model + all platforms
#   sh system/get-offline.sh linux-x64  # one platform
#   sh system/get-offline.sh model      # just the model
set -eu

ROOT=$(cd "$(dirname "$0")" && pwd)
OFFLINE=$(dirname "$ROOT")/offline
WORK=$(mktemp -d "${TMPDIR:-/tmp}/pc-getoffline.XXXXXX")
trap 'rm -rf "$WORK"' EXIT INT TERM
mkdir -p "$OFFLINE/models" "$OFFLINE/bin"

LLAMA_VER=b12480
MODEL_URL="https://huggingface.co/Qwen/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf"
LLAMA_BASE="https://github.com/ggml-org/llama.cpp/releases/download/$LLAMA_VER"

get_model() {
    if [ -s "$OFFLINE/models/Qwen3-1.7B-Q4_K_M.gguf" ]; then
        echo "==> model already present"; return 0
    fi
    echo "==> model Qwen3-1.7B-Q4_K_M.gguf (~1.1 GB)"
    curl -fL --retry 3 -o "$OFFLINE/models/Qwen3-1.7B-Q4_K_M.gguf" "$MODEL_URL"
}

get_bin() { # plat asset ext
    echo "==> llama.cpp $1 ($LLAMA_VER)"
    curl -fL --retry 3 -o "$WORK/llama.$3" "$LLAMA_BASE/$2"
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