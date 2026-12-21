#!/bin/sh
# pq - short command launcher for Portable Qwen Code on Linux/macOS.
ROOT=$(cd "$(dirname "$0")" && pwd)
if [ "${1:-}" = "update" ]; then
    shift
    exec sh "$ROOT/5_setup/install-qwen-portable.sh" "$@"
fi
case "$(uname -s)" in
    Linux)  NODE="$ROOT/8_system/bin/linux-x64/qwen-code/node/bin/node" ;;
    Darwin) NODE="$ROOT/8_system/bin/macos-arm64/qwen-code/node/bin/node" ;;
    *) echo "Unsupported OS: $(uname -s)" >&2; exit 1 ;;
esac
exec "$NODE" "$ROOT/8_system/pq.mjs" "$@"
