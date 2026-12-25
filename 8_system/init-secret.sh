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
. "$ROOT/i18n.sh"
T=""

say()  { printf '%s\n' "$*"; }
info() { printf '\n\033[1m==>\033[0m %s\n' "$*"; }
fail() { printf '\n\033[31m%s:\033[0m %s\n' "$(msg err_prefix)" "$*" >&2; exit 1; }

cleanup() {
    st=$?
    trap - EXIT INT TERM HUP
    case "$T" in */pc-secret.*) rm -rf "$T" ;; esac
    if [ -t 1 ] && [ -z "${PC_NO_PAUSE:-}" ]; then
        printf '\n%s\n' "$(msg window_close_hint)"
    fi
    exit "$st"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

[ "$(uname -s)" = Linux ] || fail "$(msg init_linux_only)"
[ -t 0 ] || fail "$(msg init_need_terminal)"
for f in bin/linux-x64/age bin/linux-x64/age-keygen; do
    [ -f "$ROOT/$f" ] || fail "$(msg init_no_age "$ROOT/$f")"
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
[ -n "$T" ] || fail "$(msg init_no_ram)"
mkdir -p "$T/new"

AGE=$T/age

# Copy into place via a temporary name (atomic on the same file system).
put() { cp "$1" "$2.part" && mv -f "$2.part" "$2"; }

# Ask until one of the allowed answers is given. Result in ANSWER.
ask() { # prompt allowed...
    p=$1; shift
    while :; do
        printf '%s' "$p"
        IFS= read -r ANSWER || fail "$(msg cancelled)"
        ANSWER=$(printf '%s' "$ANSWER" | tr -d ' \t\r')
        for v in "$@"; do [ "$ANSWER" = "$v" ] && return 0; done
        [ -z "$ANSWER" ] || say "$(msg enter_one_of "$*")"
    done
}

# ---------------------------------------------------------------- 1. key
if [ ! -f "$ROOT/key.age" ]; then
    info "$(msg key_creating)"
    "$T/age-keygen" -o "$T/identity" 2>/dev/null
    "$T/age-keygen" -y -o "$T/key.pub" "$T/identity"
    say "$(msg key_password_hint)"
    say "$(msg key_password_twice)"
    "$AGE" -p -o "$T/key.age" "$T/identity" || fail "$(msg key_not_created)"
    rm -f "$T/identity"
    put "$T/key.age" "$ROOT/key.age"
    put "$T/key.pub" "$ROOT/key.pub"
    rm -f "$ROOT/secret.age" # encrypted to a previous key, unreadable now
    say "$(msg key_created)"
elif [ ! -f "$ROOT/key.pub" ]; then
    info "$(msg keypub_restore)"
    "$AGE" -d -o "$T/identity" "$ROOT/key.age" || fail "$(msg key_decrypt_fail)"
    "$T/age-keygen" -y -o "$T/key.pub" "$T/identity"
    rm -f "$T/identity"
    put "$T/key.pub" "$ROOT/key.pub"
else
    say "$(msg key_exists)"
fi

# ---------------------------------------------------------------- 2. credentials
have_old=0
if [ -f "$ROOT/secret.age" ]; then
    info "$(msg secret_decrypt_now)"
    "$AGE" -d -i "$ROOT/key.age" -o "$T/old.tar" "$ROOT/secret.age" \
        || fail "$(msg secret_decrypt_fail_pw)"
    tar -xf "$T/old.tar" -C "$T/new" || fail "$(msg secret_damaged)"
    rm -f "$T/old.tar"
    [ -s "$T/new/subscription_credentials.json" ] && have_old=1
fi

info "$(msg creds_title)"
say "$(msg creds_what)"
say "$(msg creds_opt1)"
say "$(msg creds_opt2)"
say "$(msg creds_opt3)"
nums="1 2 3"
if [ $have_old = 1 ]; then
    say "$(msg creds_opt4)"
    nums="1 2 3 4"
fi
# shellcheck disable=SC2086 # the list of numbers is meant to split
ask "$(msg choose "$nums") " $nums
case "$ANSWER" in
    1)
        src=$HOME/.qwen/subscription_credentials.json
        [ -s "$src" ] || fail "$(msg no_local_creds "$src")"
        cp "$src" "$T/new/subscription_credentials.json"
        say "$(msg copied_from "$src")"
        ;;
    2)
        printf '%s ' "$(msg path_to_file)"
        IFS= read -r path
        path=$(printf '%s' "$path" | sed "s/^[[:space:]]*//; s/[[:space:]]*\$//; s/^'\\(.*\\)'\$/\\1/")
        # A literal "~/" typed by the user is replaced with $HOME.
        # shellcheck disable=SC2088
        case "$path" in "~/"*) path=$HOME/${path#\~/} ;; esac
        [ -f "$path" ] && [ -r "$path" ] || fail "$(msg file_not_found "$path")"
        cp "$path" "$T/new/subscription_credentials.json"
        ;;
    3)
        rm -f "$T/new/subscription_credentials.json"
        say "$(msg creds_skip)"
        say "$(msg creds_autosave)"
        ;;
    4)
        say "$(msg creds_kept)"
        ;;
esac
if [ -f "$T/new/subscription_credentials.json" ]; then
    [ -s "$T/new/subscription_credentials.json" ] || fail "$(msg creds_empty)"
    head -c 1 "$T/new/subscription_credentials.json" | grep -q '{' \
        || say "$(msg creds_not_json)"
fi

# ---------------------------------------------------------------- 3. pack + encrypt
info "$(msg encrypting_secret)"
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
say "$(msg done_file "$ROOT/secret.age")"

printf '\n%s ' "$(msg verify_prompt)"
read -r yn
case "$yn" in
    n|N|н|Н) ;;
    *)
        if "$AGE" -d -i "$ROOT/key.age" -o "$T/check.tar" "$ROOT/secret.age" \
            && tar -tf "$T/check.tar" >/dev/null; then
            say "$(msg verify_ok)"
        else
            fail "$(msg verify_fail)"
        fi
        rm -f "$T/check.tar"
        ;;
esac

say ""
say "$(msg run_hint)"
