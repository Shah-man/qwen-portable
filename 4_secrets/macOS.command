#!/bin/sh
# Portable Qwen secrets manager - macOS launcher.
ROOT=$(cd "$(dirname "$0")/.." && pwd)
NODE="$ROOT/8_system/bin/macos-arm64/qwen-code/node/bin/node"
if [ ! -f "$NODE" ]; then
    echo "ERROR: bundled Node.js not found: $NODE" >&2
    exit 1
fi
exec "$NODE" "$ROOT/8_system/secrets.mjs" "$@"
