#!/bin/sh
# cloud-start/Linux.sh - CLOUD launcher for Linux. Double-click in the file
# manager (Dolphin: "Run"; Nautilus: right click -> "Run as a Program") or:
#   sh cloud-start/Linux.sh
# Opens a terminal window if needed and starts system/start.sh there.
cd "$(dirname "$0")/.." || exit 1
exec sh ./system/open-terminal.sh "$PWD/system/start.sh" "$@"