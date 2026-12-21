#!/bin/sh
# 3_offline-start/Linux.sh - OFFLINE launcher for Linux: runs Qwen Code on the
# LOCAL Qwen3-1.7B model via llama.cpp. No password, no internet needed.
#   sh 3_offline-start/Linux.sh
cd "$(dirname "$0")/.." || exit 1
ROOT="$PWD/8_system"
PLAT=linux-x64
NODE="$ROOT/bin/$PLAT/qwen-code/node/bin/node"
[ -f "$ROOT/offline-chat.mjs" ] || { echo "offline-chat.mjs not found"; exit 1; }
[ -f "$PWD/7_offline/models/Qwen3-1.7B-Q4_K_M.gguf" ] || { echo "model not found"; exit 1; }
[ -x "$NODE" ] || { echo "node not found: $NODE"; exit 1; }
# In a normal terminal, run in place. In a narrow one (file manager default)
# or without a tty, open a fresh full-size terminal via open-terminal.sh.
if [ -t 0 ] && [ -t 1 ]; then
    cols=$(tput cols 2>/dev/null || echo 80)
    [ "$cols" -ge 70 ] && exec "$NODE" "$ROOT/offline-chat.mjs" "$ROOT" "$PLAT" "$@"
fi
exec sh ./8_system/open-terminal.sh "$PWD/3_offline-start/Linux.sh" "$@"