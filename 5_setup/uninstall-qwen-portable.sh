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
            warn2)   printf 'Без резервной копии после удаления вход придётся создавать заново.\n' ;;
            backupq) printf 'Сохранить секреты и 9_work/ в зашифрованную резервную копию? [Y/n] ' ;;
            pw_warn) printf 'Помните пароль: без него зашифрованные проекты не восстановить.\n' ;;
            pwcheck) printf 'Проверка пароля\n' ;;
            badpw)   printf 'Неверный пароль. Ничего не удалено. Если пароль забыт, сбросьте его в менеджере секретов.\n' ;;
            check_failed) printf 'Не удалось проверить пароль. Ничего не удалено.\n' ;;
            nokeys)  printf 'Не удалось создать зашифрованную копию: нет key.age/key.pub. Сначала создайте пароль/вход.\n' ;;
            helper_missing) printf 'Не удалось проверить пароль: отсутствует %s.\n' "$2" ;;
            needtty) printf 'Запустите в терминале: нужен пароль.\n' ;;
            confirm) printf 'Удалить %s ? Введите ДА: ' "$2" ;;
            word)    printf 'ДА' ;;
            abort)   printf 'Отменено, ничего не удалено.\n' ;;
            saved)   printf 'Резервная копия: %s\n' "$2" ;;
            backup_failed) printf 'Не удалось создать резервную копию: %s. Ничего не удалено.\n' "$2" ;;
            removed) printf 'Удалено: %s\n' "$2" ;;
            freed)   printf 'Освобождено: %s\n' "$2" ;;
            kept)    printf 'Сохранено: %s\n' "$2" ;;
            nothing) printf 'Ничего не сохранено (по вашему выбору).\n' ;;
            cstep)   printf 'Подтверждение удаления\n' ;;
            rstep)   printf 'Удаление\n' ;;
            hint)    printf 'Это окно можно закрыть.\n' ;;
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
            warn2)   printf 'Without a backup, after removal you will have to create the login again.\n' ;;
            backupq) printf 'Save the secrets and 9_work/ in an encrypted backup? [Y/n] ' ;;
            pw_warn) printf 'Remember the password: without it the encrypted projects cannot be restored.\n' ;;
            pwcheck) printf 'Checking the password\n' ;;
            badpw)   printf 'Wrong password. Nothing was deleted. If you forgot it, reset it in the secrets manager.\n' ;;
            check_failed) printf 'Could not verify the password. Nothing was deleted.\n' ;;
            nokeys)  printf 'Cannot create an encrypted backup: key.age/key.pub is missing. Create the password/login first.\n' ;;
            helper_missing) printf 'Cannot verify the password: missing %s.\n' "$2" ;;
            needtty) printf 'Run this in a terminal: the password is required.\n' ;;
            confirm) printf 'Delete %s ? Type YES: ' "$2" ;;
            word)    printf 'YES' ;;
            abort)   printf 'Cancelled, nothing was deleted.\n' ;;
            saved)   printf 'Backup: %s\n' "$2" ;;
            backup_failed) printf 'Could not create the backup: %s. Nothing was deleted.\n' "$2" ;;
            removed) printf 'Removed: %s\n' "$2" ;;
            freed)   printf 'Freed: %s\n' "$2" ;;
            kept)    printf 'Kept: %s\n' "$2" ;;
            nothing) printf 'Nothing was kept (your choice).\n' ;;
            cstep)   printf 'Confirming removal\n' ;;
            rstep)   printf 'Removing\n' ;;
            hint)    printf 'This window can be closed.\n' ;;
            *) printf '%s\n' "$1" ;;
        esac
    fi
}

show_hint() {
    if [ -t 1 ] && [ -z "${PC_NO_PAUSE:-}" ]; then
        printf '\n'; t hint
    fi
}
trap show_hint EXIT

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

# The backup helper runs on the bundled Node.js. Resolve it before the
# destructive part; the helper uses the bundled age binary for all crypto.
case "$(uname -s)" in
    Linux) NODE="$Q/8_system/bin/linux-x64/qwen-code/node/bin/node" ;;
    Darwin) NODE="$Q/8_system/bin/macos-arm64/qwen-code/node/bin/node" ;;
    *) NODE="" ;;
esac
HELPER="$Q/8_system/qwen-backup.mjs"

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

if [ -f "$Q/8_system/key.age" ] && [ ! -t 0 ]; then
    die "$(t needtty)"
fi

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
        if [ ! -f "$Q/8_system/key.age" ] || [ ! -f "$Q/8_system/key.pub" ]; then
            die "$(t nokeys)"
        fi
        [ -f "$NODE" ] || die "$(t helper_missing "Node.js")"
        [ -f "$HELPER" ] || die "$(t helper_missing "qwen-backup.mjs")"
        warn "$(t pw_warn)"
        printf '\n%s%s%s\n' "$C_B" "$(t pwcheck)" "$C_0"
        rc=0
        "$NODE" "$HELPER" create --qwen "$Q" --backup "$BACKUP" || rc=$?
        case "$rc" in
            0) ok "$(t saved "$BACKUP")" ;;
            2) die "$(t badpw)" ;;
            3) die "$(t nokeys)" ;;
            *) die "$(t backup_failed "age/tar")" ;;
        esac
        ;;
esac

if [ -z "$BACKUP" ] && [ -f "$Q/8_system/key.age" ]; then
    [ -f "$NODE" ] || die "$(t helper_missing "Node.js")"
    [ -f "$HELPER" ] || die "$(t helper_missing "qwen-backup.mjs")"
    printf '\n%s%s%s\n' "$C_B" "$(t pwcheck)" "$C_0"
    rc=0
    "$NODE" "$HELPER" check --qwen "$Q" || rc=$?
    case "$rc" in
        0) ;;
        2) die "$(t badpw)" ;;
        *) die "$(t check_failed)" ;;
    esac
fi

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
