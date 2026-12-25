#!/bin/sh
# start.sh - portable Qwen Code launcher for Linux and macOS.
#
#   sh start.sh [qwen arguments...]
#
# Decrypts the secrets (asks for the password) into a RAM-backed temporary
# folder, checks that the subscription model is up to date and runs Qwen Code
# straight from the drive with QWEN_HOME pointed at the temp folder. No VPN:
# Qwen works from Russia directly. Everything temporary is removed on exit;
# a refreshed login is saved back into secret.age.

# "A && B || fail" is used on purpose: fail when A or B is false.
# shellcheck disable=SC2015

set -u
umask 077

ROOT=$(cd "$(dirname "$0")" && pwd)
. "$ROOT/i18n.sh"
OS=""; PLAT=""; BIN=""; QWEN=""
T=""; T_KIND=""; T_RAM=1; RAMDEV=""; WPID=""; SIG=""

say()  { printf '%s\n' "$*"; }
info() { printf '\033[1m==>\033[0m %s\n' "$*"; }
fail() { printf '\n\033[31m%s:\033[0m %s\n' "$(msg err_prefix)" "$*" >&2; exit 1; }

# ---------------------------------------------------------------- cleanup
# Called via trap, not directly.
# shellcheck disable=SC2317
cleanup() {
    st=$?
    trap - EXIT INT TERM HUP
    if [ -n "$WPID" ]; then kill "$WPID" 2>/dev/null; wait "$WPID" 2>/dev/null; fi
    case "$T" in
        */pc-qwen.*) rm -rf "$T" ;;
    esac
    if [ -n "$RAMDEV" ]; then
        hdiutil detach "$RAMDEV" -force >/dev/null 2>&1 || true
    fi
    if [ "$SIG" != HUP ] && [ -t 0 ] && [ -z "${PC_NO_PAUSE:-}" ]; then
        if [ "$st" -ne 0 ]; then
            printf '\n%s ' "$(msg press_enter_close)"
            read -r _ || true
        fi
        printf '\n%s\n' "$(msg window_close_hint)"
    fi
    exit "$st"
}
trap cleanup EXIT
trap 'SIG=INT; exit 130' INT
trap 'SIG=TERM; exit 143' TERM
trap 'SIG=HUP; exit 129' HUP

# Drop every inherited QWEN*/DASHSCOPE*/OPENAI* variable: host settings (API
# keys, providers, a parent Qwen session, a local OmniRoute proxy) must not
# leak into this run.
for v in $(env | sed -nE 's/^((QWEN|DASHSCOPE|OPENAI)[A-Za-z0-9_]*)=.*/\1/p'); do
    unset "$v" 2>/dev/null || true
done

# ---------------------------------------------------------------- platform
case "$(uname -s)" in
    Linux)
        OS=linux
        case "$(uname -m)" in
            x86_64|amd64) PLAT=linux-x64 ;;
            *) fail "$(msg arch_unsupported_linux "$(uname -m)")" ;;
        esac ;;
    Darwin)
        OS=macos
        case "$(uname -m)" in
            arm64) PLAT=macos-arm64 ;;
            x86_64)
                # A shell running under Rosetta on Apple Silicon still gets the native build.
                if [ "$(sysctl -n sysctl.proc_translated 2>/dev/null)" = 1 ]; then
                    PLAT=macos-arm64
                else
                    fail "$(msg arch_unsupported_mac_intel)"
                fi ;;
            *) fail "$(msg arch_unsupported "$(uname -m)")" ;;
        esac ;;
    *) fail "$(msg os_unsupported "$(uname -s)")" ;;
esac
BIN=$ROOT/bin/$PLAT
QWEN=$BIN/qwen-code

for f in "$QWEN/bin/qwen" "$QWEN/lib/cli-entry.js" "$BIN/age"; do
    [ -f "$f" ] || fail "$(msg file_missing_build "$f")"
done
if [ ! -f "$ROOT/secret.age" ] || [ ! -f "$ROOT/key.age" ]; then
    [ -t 0 ] || fail "$(msg need_terminal "$ROOT")"
    # First launch: the same cross-platform manager asks to create a password
    # and an encrypted (initially empty) sign-in vault.
    "$QWEN/node/bin/node" "$ROOT/secrets.mjs" --first-run || exit 1
fi
[ -f "$ROOT/secret.age" ] && [ -f "$ROOT/key.age" ] \
    || fail "$(msg no_secrets "$ROOT")"
[ -t 0 ] || fail "$(msg need_terminal "$ROOT")"

# ---------------------------------------------------------------- offline rescue
# No internet? Point the user at the 3_offline-start launcher and stop. Do NOT
# start the helper inline here: on some hosts it loads slowly and the window
# looks hung. Print and keep the window open (no prompt text); the user
# decides when to close it.
# Connectivity: any HTTP response (even 4xx/5xx) means the network is up;
# curl -f would misread rate-limits/server errors as "no internet", and a
# short timeout misreads slow links. Try the API host, then a fallback.
net_ok() {
    curl -s --max-time 10 -o /dev/null https://api.qwen.ai/compatible-mode/v1/models 2>/dev/null && return 0
    curl -s --max-time 10 -o /dev/null https://chat.qwen.ai 2>/dev/null && return 0
    return 1
}
if ! net_ok; then
    say ""
    say "$(msg no_internet)"
    say "$(msg offline_hint)"
    say "  Linux:   sh 3_offline-start/Linux.sh"
    say "  macOS:   3_offline-start/macOS.command"
    say "  Windows: 3_offline-start\\Windows.bat"
    read -r _ || true
    exit 0
fi

# ---------------------------------------------------------------- client update
# Check for a newer CLI release; download + sha256-verify into $BIN/.update,
# swap after node exits. PC_QWEN_NO_UPDATE=1 disables. Non-fatal on errors.
if [ -f "$ROOT/update-client.mjs" ]; then
    rm -rf "$BIN/.update" "$QWEN.old"
    info "$(msg client_update_check)"
    mkdir -p "$BIN/.update"
    "$QWEN/node/bin/node" "$ROOT/update-client.mjs" "$BIN" "$BIN/.update" || true
    if [ -f "$BIN/.update/READY" ]; then
        newver=$(cat "$BIN/.update/READY")
        info "$(msg client_updating "$newver")"
        if mv "$QWEN" "$QWEN.old" && mv "$BIN/.update/qwen-code" "$QWEN"; then
            rm -rf "$QWEN.old"
            say "$(msg client_updated "$newver")"
        else
            [ -d "$QWEN" ] || mv "$QWEN.old" "$QWEN" 2>/dev/null || true
            say "$(msg client_update_failed)"
        fi
    fi
    rm -rf "$BIN/.update"
fi

# ---------------------------------------------------------------- temp folder
# Remove leftovers of earlier runs that were killed hard (owner process gone).
sweep_stale() { # base
    for d in "$1"/pc-qwen.*; do
        [ -d "$d" ] || continue
        p=$(cat "$d/owner.pid" 2>/dev/null) || p=""
        case "$p" in
            ''|*[!0-9]*)
                # No owner recorded: remove only if older than a minute
                # (a parallel start writes owner.pid right after mkdir).
                [ -n "$(find "$d" -maxdepth 0 -mmin +1 2>/dev/null)" ] && rm -rf "$d"
                continue ;;
        esac
        kill -0 "$p" 2>/dev/null || rm -rf "$d"
    done
}

# Create pc-qwen.XXXXXX under $1, copy age there, check it really executes
# (a tmpfs may be mounted noexec). Sets T on success.
try_base() { # base kind ram_flag
    base=$1
    [ -n "$base" ] || return 1
    mkdir -p "$base" 2>/dev/null || return 1
    [ -d "$base" ] && [ -w "$base" ] || return 1
    sweep_stale "$base"
    d=$(mktemp -d "$base/pc-qwen.XXXXXX" 2>/dev/null) || return 1
    echo $$ > "$d/owner.pid"
    mkdir -p "$d/bin" "$d/config" "$d/runtime" "$d/tmp" "$d/s"
    if cp "$BIN/age" "$d/bin/age" 2>/dev/null && chmod 700 "$d/bin/age" \
        && "$d/bin/age" --version >/dev/null 2>&1; then
        T=$d; T_KIND=$2; T_RAM=${3:-1}
        return 0
    fi
    rm -rf "$d"
    return 1
}

make_ramdisk_macos() {
    kb=$(du -sk "$BIN/age" 2>/dev/null | awk '{s += $1} END {print s}')
    mb=$(( ${kb:-8000} / 1024 + 64 ))
    dev=$(hdiutil attach -nomount "ram://$((mb * 2048))" 2>/dev/null | awk 'NR == 1 {print $1}')
    [ -n "$dev" ] || return 1
    RAMDEV=$dev
    name="PCRAM$$"
    diskutil erasevolume HFS+ "$name" "$dev" >/dev/null 2>&1 || return 1
    mnt=$(diskutil info "$dev" 2>/dev/null | sed -n 's/^ *Mount Point: *//p')
    [ -n "$mnt" ] && [ -d "$mnt" ] || return 1
    touch "$mnt/.metadata_never_index" 2>/dev/null
    try_base "$mnt" "$(msg ram_disk_macos "$mnt")"
}

info "$(msg temp_prep)"
copied=0
case "$OS" in
    linux)
        try_base /dev/shm "$(msg ram_dev_shm)" && copied=1
        [ $copied = 1 ] || { [ -n "${XDG_RUNTIME_DIR:-}" ] && try_base "$XDG_RUNTIME_DIR" "$(msg ram_xdg)" && copied=1; }
        [ $copied = 1 ] || { try_base "${XDG_CACHE_HOME:-$HOME/.cache}" "$(msg disk_cache)" 0 && copied=1; }
        ;;
    macos)
        if make_ramdisk_macos; then
            copied=1
        elif [ -n "$RAMDEV" ]; then
            hdiutil detach "$RAMDEV" -force >/dev/null 2>&1; RAMDEV=""
        fi
        [ $copied = 1 ] || { try_base "${TMPDIR:-/tmp}" "$(msg disk_tmpdir)" 0 && copied=1; }
        ;;
esac
[ $copied = 1 ] || fail "$(msg no_exec_temp)"
say "  $T_KIND"
[ "$T_RAM" = 0 ] && say "$(msg warn_disk)"

# Watchdog: if this script is killed with SIGKILL, still wipe the temp folder.
# It ignores HUP so it survives the terminal being closed.
PARENT=$$
(
    trap '' HUP INT
    while kill -0 "$PARENT" 2>/dev/null; do sleep 1; done
    # Stop an orphaned Qwen first, otherwise it may write into $T again.
    if p=$(cat "$T/qwen.pid" 2>/dev/null); then
        kill "$p" 2>/dev/null
        i=0
        while kill -0 "$p" 2>/dev/null && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
        kill -9 "$p" 2>/dev/null
    fi
    rm -rf "$T"
    [ -z "$RAMDEV" ] || hdiutil detach "$RAMDEV" -force >/dev/null 2>&1
) >/dev/null 2>&1 &
WPID=$!

# ---------------------------------------------------------------- secrets
info "$(msg decrypt_secrets)"
tries=0
while :; do
    tries=$((tries + 1))
    if "$T/bin/age" -d -o "$T/age-id" "$ROOT/key.age" 2>"$T/s/age.err"; then
        break
    fi
    rm -f "$T/age-id"
    if grep -q 'incorrect passphrase' "$T/s/age.err"; then
        if [ $tries -lt 3 ]; then say "$(msg wrong_password_retry)"; continue; fi
        fail "$(msg wrong_password_3)"
    fi
    cat "$T/s/age.err" >&2
    fail "$(msg key_decrypt_failed)"
done
rm -f "$T/s/age.err"
chmod 600 "$T/age-id" 2>/dev/null
# Identity decrypted once (password already entered): reuse it for secret.age
# and hand it to the portable browser so it can restore the encrypted profile
# without a second password prompt (the BROWSER hook has no terminal).
export PC_BROWSER_IDENTITY="$T/age-id"
"$T/bin/age" -d -i "$T/age-id" -o "$T/s/secret.tar" "$ROOT/secret.age" 2>"$T/s/age.err" \
    || { cat "$T/s/age.err" >&2; fail "$(msg secret_decrypt_failed)"; }
rm -f "$T/s/age.err"
tar -xf "$T/s/secret.tar" -C "$T/s" 2>/dev/null || fail "$(msg secret_corrupt)"
rm -f "$T/s/secret.tar"

# ---------------------------------------------------------------- config
# defaults/ -> QWEN_HOME. The subscription login (if present) goes next to
# settings.json; the decrypted copy stays in $T/s for the exit comparison.
WORKDIR=$(dirname "$ROOT")/9_work
mkdir -p "$WORKDIR"
if [ -d "$ROOT/defaults" ]; then
    cp -R "$ROOT/defaults/." "$T/config/" 2>/dev/null || true
fi
if [ -f "$T/s/subscription_credentials.json" ]; then
    cp "$T/s/subscription_credentials.json" "$T/config/subscription_credentials.json"
    chmod 600 "$T/config/subscription_credentials.json" 2>/dev/null || true
else
    say "$(msg no_creds_auth)"
    say "$(msg no_creds_save)"
fi

# ---------------------------------------------------------------- model check
# The models endpoint is public; pick the newest qwen*-max-preview.
info "$(msg model_check)"
"$QWEN/node/bin/node" "$ROOT/check-model.mjs" "$T/config/settings.json" || true

# ---------------------------------------------------------------- environment
export QWEN_HOME="$T/config"
export QWEN_RUNTIME_DIR="$T/runtime"
export TMPDIR="$T/tmp"

# Portable browser for subscription auth: Qwen opens login URLs in it (BROWSER
# hook), cookies stay on the drive, nothing on the host. Only if downloaded.
case "$OS" in
    linux) BROWSER_BIN="$ROOT/browser/$PLAT/chrome" ;;
    macos) BROWSER_BIN="$ROOT/browser/$PLAT.tar.gz" ;;
esac
if [ -f "$ROOT/browser-open.sh" ] && [ -e "${BROWSER_BIN:-}" ]; then
    export BROWSER="sh \"$ROOT/browser-open.sh\" %s"
fi

# ---------------------------------------------------------------- run
info "$(msg starting_qwen "$WORKDIR")"
say ""
cd "$WORKDIR" || fail "$(msg no_workdir "$WORKDIR")"
# While Qwen runs, Ctrl+C belongs to Qwen; this shell must not die on it.
# (A trap, unlike an ignored signal, is reset to default in the child.)
trap ':' INT
# Started via sh -c only to record its PID for the watchdog.
# shellcheck disable=SC2016 # $$ and $1 belong to the inner shell
sh -c 'echo $$ > "$1"; shift; exec "$@"' sh "$T/qwen.pid" "$QWEN/bin/qwen" "$@"
rc=$?
trap 'SIG=INT; exit 130' INT

# ---------------------------------------------------------------- save login back
# Qwen refreshes the subscription tokens in place (and /auth creates them).
# Persist the new state into secret.age; encrypting needs only key.pub.
tar_create() { # archive dir files...
    a=$1; dir=$2; shift 2
    if tar --version 2>/dev/null | grep -q 'GNU tar'; then
        tar --format=ustar --owner=0 --group=0 --numeric-owner -cf "$a" -C "$dir" "$@"
    else
        tar --format ustar --uid 0 --gid 0 --uname root --gname root -cf "$a" -C "$dir" "$@"
    fi
}
cur=$T/config/subscription_credentials.json
if [ -f "$cur" ] && [ -f "$ROOT/key.pub" ]; then
    if [ ! -f "$T/s/subscription_credentials.json" ] \
        || ! cmp -s "$cur" "$T/s/subscription_credentials.json"; then
        info "$(msg saving_login)"
        if tar_create "$T/s/new.tar" "$T/config" subscription_credentials.json 2>/dev/null \
            && "$T/bin/age" -R "$ROOT/key.pub" -o "$ROOT/secret.age.part" "$T/s/new.tar" 2>/dev/null \
            && mv -f "$ROOT/secret.age.part" "$ROOT/secret.age"; then
            say "$(msg secret_updated)"
        else
            rm -f "$ROOT/secret.age.part"
            say "$(msg secret_update_failed)"
        fi
        rm -f "$T/s/new.tar"
    fi
fi

case $rc in
    126|127) say "$(msg qwen_not_started "$rc")" ;;
esac
info "$(msg exiting_cleanup)"
exit $rc
