#!/bin/sh
# Portable Qwen secrets manager - Linux launcher.
ROOT=$(cd "$(dirname "$0")/.." && pwd)
NODE="$ROOT/8_system/bin/linux-x64/qwen-code/node/bin/node"
if [ ! -f "$NODE" ]; then
    echo "ERROR: bundled Node.js not found: $NODE" >&2
    exit 1
fi
exec "$NODE" "$ROOT/8_system/secrets.mjs" "$@"
