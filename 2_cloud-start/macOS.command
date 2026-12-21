#!/bin/sh
# 2_cloud-start/macOS.command - CLOUD launcher for macOS. Finder opens .command
# files in Terminal. All logic lives in 8_system/start.sh (Linux + macOS).
cd "$(dirname "$0")/.." || exit 1
exec sh ./8_system/start.sh "$@"