#!/bin/sh
# 3_offline-start/macOS.command - OFFLINE launcher for macOS: runs Qwen Code on
# the LOCAL Qwen3-1.7B model via llama.cpp. No password, no internet needed.
cd "$(dirname "$0")/.." || exit 1
ROOT="$PWD/8_system"
PC_SYS_DIR="$ROOT"; export PC_SYS_DIR
. "$ROOT/i18n.sh"
show_hint() {
    if [ -t 1 ] && [ -z "${PC_NO_PAUSE:-}" ]; then
        printf '\n%s\n' "$(msg window_close_hint)"
    fi
}
trap show_hint EXIT
case "$(uname -m)" in
    arm64) PLAT=macos-arm64 ;;
    x86_64)
        if [ "$(sysctl -n sysctl.proc_translated 2>/dev/null)" = 1 ]; then
            PLAT=macos-arm64
        else
            echo "Intel Mac (x86_64) unsupported — Apple Silicon (arm64) only"; exit 1
        fi ;;
    *) echo "unsupported architecture: $(uname -m)"; exit 1 ;;
esac
NODE="$ROOT/bin/$PLAT/qwen-code/node/bin/node"
[ -f "$ROOT/offline-chat.mjs" ] || { echo "offline-chat.mjs not found"; exit 1; }
[ -f "$PWD/7_offline/models/Qwen3-1.7B-Q4_K_M.gguf" ] || { echo "model not found"; exit 1; }
[ -x "$NODE" ] || { echo "node not found: $NODE"; exit 1; }
exec "$NODE" "$ROOT/offline-chat.mjs" "$ROOT" "$PLAT" "$@"
