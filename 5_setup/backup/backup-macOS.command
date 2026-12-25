#!/bin/sh
# backup-macOS.command - macOS launcher for the QWEN backup menu / restore.
HERE=$(cd "$(dirname "$0")" && pwd)
exec sh "$HERE/backup-Linux.sh" "$@"
