#!/bin/sh
# backup-Linux.sh - QWEN backup menu in QWEN; restores this backup when run inside a backup.
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
INST=$HERE/installer/5_setup/install-qwen-portable.sh

# Inside a backup folder: restore it.
if [ -f "$INST" ]; then
    L=en
    if [ -f "$HERE/lang.conf" ]; then
        v=$(sed -n 's/^LANG=\(en\|ru\)$/\1/p' "$HERE/lang.conf" | head -n 1 || true)
        [ -z "$v" ] || L=$v
    fi

    NAME=QWEN
    if [ -f "$HERE/target-name.txt" ]; then
        v=$(tr -d '\r\n' < "$HERE/target-name.txt")
        [ -z "$v" ] || NAME=$v
    fi

    DEST=$(dirname "$HERE")/$NAME
    exec sh "$INST" "$DEST" --lang "$L" --restore "$HERE"
fi

# Inside QWEN/5_setup/backup: open the create/restore menu.
if [ -d "$HERE/../../8_system" ]; then
    Q=$(cd "$HERE/../.." && pwd)
    exec sh "$Q/pq" backup "$@"
fi

echo "Error: run this from QWEN/5_setup/backup or from a QWEN backup folder." >&2
exit 1
