#!/bin/sh
# init-secret.sh - create or update the encrypted secrets on the drive (Linux).
#
#   sh init-secret.sh
#
# 1. key.age / key.pub: an age key pair; the private key is protected by
#    your password (created once, kept on later runs).
# 2. secret.age: tar encrypted to key.pub with
#      subscription_credentials.json   Qwen subscription login (optional)
#    Without credentials the first start offers the /auth login inside Qwen;
#    the login is saved back into secret.age automatically on exit.
#
# Plaintext only ever exists in a RAM folder (/dev/shm) and is wiped on exit.

# "A && B || fail" is used on purpose: fail when A or B is false.
# shellcheck disable=SC2015

set -eu
umask 077

ROOT=$(cd "$(dirname "$0")" && pwd)
BIN=$ROOT/bin/linux-x64
T=""

say()  { printf '%s\n' "$*"; }
info() { printf '\n\033[1m==>\033[0m %s\n' "$*"; }
fail() { printf '\n\033[31mОшибка:\033[0m %s\n' "$*" >&2; exit 1; }

cleanup() {
    st=$?
    trap - EXIT INT TERM HUP
    case "$T" in */pc-secret.*) rm -rf "$T" ;; esac
    exit "$st"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

[ "$(uname -s)" = Linux ] || fail "скрипт рассчитан на Linux."
[ -t 0 ] || fail "запустите в терминале: sh init-secret.sh"
for f in bin/linux-x64/age bin/linux-x64/age-keygen; do
    [ -f "$ROOT/$f" ] || fail "нет $ROOT/$f. Скрипт запускается из папки QWEN/system на флешке (после build.sh)."
done

# ---------------------------------------------------------------- RAM folder
for base in /dev/shm "${XDG_RUNTIME_DIR:-}"; do
    [ -n "$base" ] && [ -d "$base" ] && [ -w "$base" ] || continue
    # Leftovers of runs that were killed hard: owner gone, or no owner
    # recorded and older than a minute.
    for old in "$base"/pc-secret.*; do
        [ -d "$old" ] || continue
        p=$(cat "$old/owner.pid" 2>/dev/null) || p=""
        case "$p" in
            ''|*[!0-9]*) [ -n "$(find "$old" -maxdepth 0 -mmin +1 2>/dev/null)" ] && rm -rf "$old" ;;
            *) kill -0 "$p" 2>/dev/null || rm -rf "$old" ;;
        esac
    done
    d=$(mktemp -d "$base/pc-secret.XXXXXX" 2>/dev/null) || continue
    echo $$ > "$d/owner.pid"
    if cp "$BIN/age" "$BIN/age-keygen" "$d/" 2>/dev/null \
        && chmod 700 "$d/age" "$d/age-keygen" \
        && "$d/age" --version >/dev/null 2>&1; then
        T=$d; break
    fi
    rm -rf "$d"
done
[ -n "$T" ] || fail "не удалось создать папку в RAM (/dev/shm или \$XDG_RUNTIME_DIR) с правом запуска."
mkdir -p "$T/new"

AGE=$T/age

# Copy into place via a temporary name (atomic on the same file system).
put() { cp "$1" "$2.part" && mv -f "$2.part" "$2"; }

# Ask until one of the allowed answers is given. Result in ANSWER.
ask() { # prompt allowed...
    p=$1; shift
    while :; do
        printf '%s' "$p"
        IFS= read -r ANSWER || fail "отменено."
        ANSWER=$(printf '%s' "$ANSWER" | tr -d ' \t\r')
        for v in "$@"; do [ "$ANSWER" = "$v" ] && return 0; done
        [ -z "$ANSWER" ] || say "  Введите одно из: $*"
    done
}

# ---------------------------------------------------------------- 1. key
if [ ! -f "$ROOT/key.age" ]; then
    info "Создание ключа (key.age, key.pub)"
    "$T/age-keygen" -o "$T/identity" 2>/dev/null
    "$T/age-keygen" -y -o "$T/key.pub" "$T/identity"
    say "Придумайте пароль. Он защищает ключ и спрашивается при каждом запуске."
    say "age спросит его дважды (если оставить пустым, age сам придумает и покажет пароль)."
    "$AGE" -p -o "$T/key.age" "$T/identity" || fail "ключ не создан."
    rm -f "$T/identity"
    put "$T/key.age" "$ROOT/key.age"
    put "$T/key.pub" "$ROOT/key.pub"
    rm -f "$ROOT/secret.age" # encrypted to a previous key, unreadable now
    say "Ключ создан."
elif [ ! -f "$ROOT/key.pub" ]; then
    info "key.pub не найден, восстанавливаю из key.age (введите пароль)"
    "$AGE" -d -o "$T/identity" "$ROOT/key.age" || fail "не удалось расшифровать key.age."
    "$T/age-keygen" -y -o "$T/key.pub" "$T/identity"
    rm -f "$T/identity"
    put "$T/key.pub" "$ROOT/key.pub"
else
    say "Ключ уже есть (key.age), используется он."
fi

# ---------------------------------------------------------------- 2. credentials
have_old=0
if [ -f "$ROOT/secret.age" ]; then
    info "Расшифровка текущего secret.age (введите пароль)"
    "$AGE" -d -i "$ROOT/key.age" -o "$T/old.tar" "$ROOT/secret.age" \
        || fail "не удалось расшифровать secret.age (неверный пароль?)."
    tar -xf "$T/old.tar" -C "$T/new" || fail "secret.age повреждён."
    rm -f "$T/old.tar"
    [ -s "$T/new/subscription_credentials.json" ] && have_old=1
fi

info "Учётные данные подписки Qwen"
say "Это файл subscription_credentials.json от Qwen Code (вход через /auth)."
say "  1) скопировать с этого ПК (~/.qwen/subscription_credentials.json)"
say "  2) указать файл с учётными данными"
say "  3) без учётных данных (вход через /auth при первом запуске)"
nums="1 2 3"
if [ $have_old = 1 ]; then
    say "  4) оставить сохранённые"
    nums="1 2 3 4"
fi
# shellcheck disable=SC2086 # the list of numbers is meant to split
ask "Выбор [$nums]: " $nums
case "$ANSWER" in
    1)
        src=$HOME/.qwen/subscription_credentials.json
        [ -s "$src" ] || fail "на этом ПК нет $src. Войдите в Qwen Code (/auth) или выберите пункт 2/3."
        cp "$src" "$T/new/subscription_credentials.json"
        say "Скопировано: $src"
        ;;
    2)
        printf 'Путь к файлу: '
        IFS= read -r path
        path=$(printf '%s' "$path" | sed "s/^[[:space:]]*//; s/[[:space:]]*\$//; s/^'\\(.*\\)'\$/\\1/")
        # A literal "~/" typed by the user is replaced with $HOME.
        # shellcheck disable=SC2088
        case "$path" in "~/"*) path=$HOME/${path#\~/} ;; esac
        [ -f "$path" ] && [ -r "$path" ] || fail "файл не найден: $path"
        cp "$path" "$T/new/subscription_credentials.json"
        ;;
    3)
        rm -f "$T/new/subscription_credentials.json"
        say "Учётные данные не кладутся: при первом запуске выполните /auth в Qwen."
        say "После выхода вход сохранится в secret.age автоматически."
        ;;
    4)
        say "Сохранённые учётные данные остаются."
        ;;
esac
if [ -f "$T/new/subscription_credentials.json" ]; then
    [ -s "$T/new/subscription_credentials.json" ] || fail "файл учётных данных пуст."
    head -c 1 "$T/new/subscription_credentials.json" | grep -q '{' \
        || say "ВНИМАНИЕ: файл не похож на JSON, всё равно сохраняю."
fi

# ---------------------------------------------------------------- 3. pack + encrypt
info "Шифрование secret.age"
files=""
for f in subscription_credentials.json; do
    [ -f "$T/new/$f" ] && files="$files $f"
done
if [ -z "$files" ]; then
    # tar needs at least one member; an empty marker keeps the format stable.
    printf 'portable-qwen\n' > "$T/new/empty.marker"
    files="empty.marker"
fi
# shellcheck disable=SC2086 # the file list is meant to split
tar --format=ustar --owner=0 --group=0 --numeric-owner -cf "$T/secret.tar" -C "$T/new" $files
"$AGE" -R "$ROOT/key.pub" -o "$T/secret.age" "$T/secret.tar"
rm -rf "$T/new" "$T/secret.tar"
put "$T/secret.age" "$ROOT/secret.age"
sync
say "Готово: $ROOT/secret.age"

printf '\nПроверить пароль (расшифровать secret.age в памяти)? [Y/n] '
read -r yn
case "$yn" in
    n|N|н|Н) ;;
    *)
        if "$AGE" -d -i "$ROOT/key.age" -o "$T/check.tar" "$ROOT/secret.age" \
            && tar -tf "$T/check.tar" >/dev/null; then
            say "Проверка пройдена."
        else
            fail "расшифровка не удалась."
        fi
        rm -f "$T/check.tar"
        ;;
esac

say ""
say "Запуск: двойной клик по cloud-start/Linux.sh, cloud-start/macOS.command или cloud-start\\Windows.bat"
