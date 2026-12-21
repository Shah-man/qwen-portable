#!/bin/sh
# uninstall-qwen-portable.sh - remove a portable QWEN folder safely.
# The project installs nothing on the host, so "uninstall" simply deletes the
# folder - but it holds your encrypted secrets and 9_work/, so they are backed up
# first unless you decline.
#
#   sh uninstall-qwen-portable.sh [path-to-QWEN] [--lang en|ru] [--yes]
set -eu

L=""; TARGET_ARG=""; ASSUME_YES=0
while [ $# -gt 0 ]; do
    case "$1" in
        --lang) L=${2:-}; shift 2 ;;
        --yes|-y) ASSUME_YES=1; shift ;;
        -h|--help) sed -n '2,7p' "$0"; exit 0 ;;
        -*) echo "unknown option: $1" >&2; exit 1 ;;
        *) TARGET_ARG=$1; shift ;;
    esac
done

HERE=$(cd "$(dirname "$0")" && pwd)
if [ -d "$HERE/../8_system" ]; then SRC=$(cd "$HERE/.." && pwd); else SRC=$HERE; fi

case "$L" in en|ru) ;; *) L="" ;; esac
if [ -z "$L" ] && [ -f "$SRC/8_system/lang.conf" ]; then
    cfg_lang=$(sed -n 's/^LANG=\(en\|ru\)$/\1/p' "$SRC/8_system/lang.conf" | head -n 1 || true)
    case "$cfg_lang" in en|ru) L=$cfg_lang ;; esac
fi
if [ -z "$L" ]; then
    printf '\n  Language / Язык:  1) English   2) Русский\n  > '
    IFS= read -r a || a=1
    case "$a" in 2|ru|RU) L=ru ;; *) L=en ;; esac
fi

t() {
    if [ "$L" = ru ]; then
        case "$1" in
            slogan)  printf 'Удаление портативной папки QWEN.\n' ;;
            find)    printf 'Поиск папки QWEN\n' ;;
            which)   printf 'Путь к папке QWEN: ' ;;
            notqwen) printf 'Это не папка QWEN (нет 8_system/start.sh): %s\n' "$2" ;;
            running) printf 'Из этой папки сейчас запущен Qwen. Закройте его и повторите.\n' ;;
            warn1)   printf 'Внутри зашифрованные секреты (secret.age, key.age) и файлы 9_work/.\n' ;;
            warn2)   printf 'После удаления вход придётся создавать заново.\n' ;;
            backupq) printf 'Сохранить секреты и 9_work/ в резервную копию? [Y/n] ' ;;
            confirm) printf 'Удалить %s ? Введите ДА: ' "$2" ;;
            word)    printf 'ДА' ;;
            abort)   printf 'Отменено, ничего не удалено.\n' ;;
            saved)   printf 'Резервная копия: %s\n' "$2" ;;
            removed) printf 'Удалено: %s\n' "$2" ;;
            freed)   printf 'Освобождено: %s\n' "$2" ;;
            kept)    printf 'Сохранено: %s\n' "$2" ;;
            nothing) printf 'Ничего не сохранено (по вашему выбору).\n' ;;
            cstep)   printf 'Подтверждение удаления\n' ;;
            rstep)   printf 'Удаление\n' ;;
            *) printf '%s\n' "$1" ;;
        esac
    else
        case "$1" in
            slogan)  printf 'Remove a portable QWEN folder.\n' ;;
            find)    printf 'Locating the QWEN folder\n' ;;
            which)   printf 'Path to the QWEN folder: ' ;;
            notqwen) printf 'This is not a QWEN folder (no 8_system/start.sh): %s\n' "$2" ;;
            running) printf 'Qwen is running from this folder. Close it and try again.\n' ;;
            warn1)   printf 'It contains encrypted secrets (secret.age, key.age) and your 9_work/ files.\n' ;;
            warn2)   printf 'After removal you will have to create the login again.\n' ;;
            backupq) printf 'Back up the secrets and 9_work/ first? [Y/n] ' ;;
            confirm) printf 'Delete %s ? Type YES: ' "$2" ;;
            word)    printf 'YES' ;;
            abort)   printf 'Cancelled, nothing was deleted.\n' ;;
            saved)   printf 'Backup: %s\n' "$2" ;;
            removed) printf 'Removed: %s\n' "$2" ;;
            freed)   printf 'Freed: %s\n' "$2" ;;
            kept)    printf 'Kept: %s\n' "$2" ;;
            nothing) printf 'Nothing was kept (your choice).\n' ;;
            cstep)   printf 'Confirming removal\n' ;;
            rstep)   printf 'Removing\n' ;;
            *) printf '%s\n' "$1" ;;
        esac
    fi
}

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
    C_G=$(printf '\033[32m'); C_C=$(printf '\033[36m'); C_Y=$(printf '\033[33m')
    C_R=$(printf '\033[31m'); C_B=$(printf '\033[1m'); C_0=$(printf '\033[0m')
else
    C_G=""; C_C=""; C_Y=""; C_R=""; C_B=""; C_0=""
fi
step() { printf '\n%s[%s/4]%s %s%s%s\n' "$C_C" "$1" "$C_0" "$C_B" "$2" "$C_0"; }
ok()   { printf '%s  OK%s %s\n' "$C_G" "$C_0" "$*"; }
warn() { printf '%s  !%s %s\n' "$C_Y" "$C_0" "$*" >&2; }
die()  { printf '\n%s  FAIL%s %s\n' "$C_R" "$C_0" "$*" >&2; exit 1; }

printf '%s' "$C_G"
cat <<'BANNER'
   ___                       ____            _        _     _
  / _ \__      _____ _ __   |  _ \ ___  _ __| |_ __ _| |__ | | ___
 | | | \ \ /\ / / _ \ '_ \  | |_) / _ \| '__| __/ _` | '_ \| |/ _ \
 | |_| |\ V  V /  __/ | | | |  __/ (_) | |  | || (_| | |_) | |  __/
  \__\_\ \_/\_/ \___|_| |_| |_|   \___/|_|   \__\__,_|_.__/|_|\___|
BANNER
printf '%s  ' "$C_0"; t slogan

step 1 "$(t find)"
if [ -n "$TARGET_ARG" ]; then
    Q=$TARGET_ARG
elif [ -f "$HERE/../8_system/start.sh" ]; then
    Q=$(cd "$HERE/.." && pwd)
elif [ -f "$HERE/8_system/start.sh" ]; then
    Q=$HERE
elif [ -f "$HERE/QWEN/8_system/start.sh" ]; then
    Q=$HERE/QWEN
else
    printf '%s' "$C_B"; t which; printf '%s' "$C_0"
    IFS= read -r Q || Q=""
fi
[ -n "${Q:-}" ] || die "$(t notqwen "(empty)")"
case "$Q" in "~") Q=$HOME ;; "~/"*) Q=$HOME/${Q#\~/} ;; esac
[ -d "$Q" ] || die "$(t notqwen "$Q")"
Q=$(cd "$Q" && pwd)
[ -f "$Q/8_system/start.sh" ] || die "$(t notqwen "$Q")"
ok "$Q"

for base in /dev/shm "${XDG_RUNTIME_DIR:-}" "${TMPDIR:-/tmp}"; do
    [ -n "$base" ] || continue
    for d in "$base"/pc-qwen.*; do
        [ -d "$d" ] || continue
        p=$(cat "$d/owner.pid" 2>/dev/null) || p=""
        case "$p" in ''|*[!0-9]*) continue ;; esac
        kill -0 "$p" 2>/dev/null || continue
        if grep -qs "$Q" "$d/config/settings.json" 2>/dev/null; then
            die "$(t running)"
        fi
    done
done

step 2 "$(t warn1)"
warn "$(t warn1)"
warn "$(t warn2)"
SIZE=$(du -sh "$Q" 2>/dev/null | cut -f1)
BACKUP=""
if [ "$ASSUME_YES" = 1 ]; then
    ans=y
else
    printf '%s' "$C_B"; t backupq; printf '%s' "$C_0"
    IFS= read -r ans || ans=y
fi
case "$ans" in
    n|N|no|NO) BACKUP="" ;;
    *)
        BACKUP="$(dirname "$Q")/$(basename "$Q")-backup-$(date +%Y%m%d-%H%M%S)"
        mkdir -p "$BACKUP"
        for f in secret.age key.age key.pub browser-profile.age lang.conf; do
            [ -f "$Q/8_system/$f" ] && cp -p "$Q/8_system/$f" "$BACKUP/" 2>/dev/null
        done
        [ -d "$Q/9_work" ] && cp -R "$Q/9_work" "$BACKUP/9_work" 2>/dev/null
        ok "$(t saved "$BACKUP")"
        ;;
esac

step 3 "$(t cstep)"
if [ "$ASSUME_YES" = 1 ]; then
    reply=$(t word)
else
    printf '%s' "$C_R"; t confirm "$Q"; printf '%s' "$C_0"
    IFS= read -r reply || reply=""
fi
[ "$reply" = "$(t word)" ] || { t abort; exit 0; }

step 4 "$(t rstep)"
# The script is normally started from inside QWEN/5_setup. Leave the tree first:
# Unix cannot remove a directory that is still this shell's working directory.
cd /
rm -rf "$Q"
ok "$(t removed "$Q")"
ok "$(t freed "${SIZE:-?}")"
if [ -n "$BACKUP" ]; then ok "$(t kept "$BACKUP")"; else warn "$(t nothing)"; fi
printf '\n'
