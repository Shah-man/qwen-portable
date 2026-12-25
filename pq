#!/bin/sh
# pq - short command launcher for Portable Qwen Code on Linux/macOS.
ROOT=$(cd "$(dirname "$0")" && pwd)
case "$(uname -s)" in
    Linux)  NODE="$ROOT/8_system/bin/linux-x64/qwen-code/node/bin/node" ;;
    Darwin) NODE="$ROOT/8_system/bin/macos-arm64/qwen-code/node/bin/node" ;;
    *) echo "Unsupported OS: $(uname -s)" >&2; exit 1 ;;
esac
if [ "${1:-}" = "update" ]; then
    shift
    # On a built drive use the bundled Node from a disposable copy outside
    # QWEN: a full update replaces the folder the running Node came from (and
    # the installer may start that path again while updating the scripts).
    # This also avoids downloading a second Node into ~/.cache just to update.
    if [ -x "$NODE" ] && [ -f "$ROOT/5_setup/install-qwen-portable.mjs" ]; then
        UPD=$(mktemp -d "${TMPDIR:-/tmp}/qwen-update.XXXXXX") || {
            echo "Cannot create a temporary folder for the update." >&2
            exit 1
        }
        trap 'rm -rf "$UPD"' EXIT
        trap 'exit 130' INT
        trap 'exit 143' TERM
        trap 'exit 129' HUP
        if ! cp "$NODE" "$UPD/node"; then
            echo "Cannot copy Node.js for the update." >&2
            exit 1
        fi
        chmod 700 "$UPD/node" 2>/dev/null || true
        "$UPD/node" "$ROOT/5_setup/install-qwen-portable.mjs" "$@"
        RC=$?
        rm -rf "$UPD"
        trap - EXIT INT TERM HUP
        exit "$RC"
    fi
    exec sh "$ROOT/5_setup/install-qwen-portable.sh" "$@"
fi
exec "$NODE" "$ROOT/8_system/pq.mjs" "$@"
