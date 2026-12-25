#!/bin/sh
# bootstrap.sh - fallback entry point for Linux/macOS when Node.js is absent.
# Downloads a fresh source snapshot of this project, then runs the normal
# platform bootstrap. Node itself is fetched by 5_setup/install-qwen-portable.sh.
#
# Intended use:
#   curl -fsSL https://gitverse.ru/api/repos/shah-man/qwen-portable/raw/branch/master/5_setup/bootstrap/bootstrap.sh | sh -s -- [target] [--lang en|ru]
#
set -eu

ARCHIVE_URL=${QWEN_ARCHIVE_URL:-https://gitverse.ru/api/repos/shah-man/qwen-portable/archive/master.tar.gz}
TMPDIR_BASE=${TMPDIR:-/tmp}
WORK=$(mktemp -d "$TMPDIR_BASE/qwen-bootstrap.XXXXXX")
trap 'rm -rf "$WORK"' EXIT HUP INT TERM

say() { printf '%s\n' "$*" >&2; }
fail() { say "ERROR / Ошибка: $*"; exit 1; }

command -v curl >/dev/null 2>&1 || fail "curl is required"
command -v tar >/dev/null 2>&1 || fail "tar is required"

say ""
say "  1/2  Downloading Qwen-Portable sources..."
say "       Загрузка исходников Qwen-Portable..."
ARCHIVE="$WORK/source.tar.gz"
if ! curl -fL --retry 3 --progress-bar -o "$ARCHIVE" "$ARCHIVE_URL"; then
    fail "cannot download $ARCHIVE_URL"
fi

mkdir -p "$WORK/src"
if ! tar -xf "$ARCHIVE" -C "$WORK/src"; then
    fail "cannot extract source archive"
fi
ROOT=
for d in "$WORK"/src/*; do
    if [ -d "$d/5_setup" ] && [ -f "$d/5_setup/install-qwen-portable.sh" ]; then
        ROOT=$d
        break
    fi
done
[ -n "$ROOT" ] || fail "source archive has no 5_setup/install-qwen-portable.sh"

say ""
say "  2/2  Starting the installer..."
say "       Запуск установщика..."

# The one-liner pipes this script into sh, so fd 0 is the script itself.
# Reconnect the interactive installer to the terminal when one is available.
if [ -r /dev/tty ] && [ -c /dev/tty ]; then
    sh "$ROOT/5_setup/install-qwen-portable.sh" "$@" </dev/tty
else
    sh "$ROOT/5_setup/install-qwen-portable.sh" "$@"
fi
