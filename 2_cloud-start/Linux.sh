#!/bin/sh
# 2_cloud-start/Linux.sh - CLOUD launcher for Linux. Double-click in the file
# manager (Dolphin: "Run"; Nautilus: right click -> "Run as a Program") or:
#   sh 2_cloud-start/Linux.sh
# Opens a terminal window if needed and starts 8_system/start.sh there.
cd "$(dirname "$0")/.." || exit 1
exec sh ./8_system/open-terminal.sh "$PWD/8_system/start.sh" "$@"