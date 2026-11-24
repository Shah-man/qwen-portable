#!/bin/sh
# build.sh - download official Qwen Code builds and lay out the portable folder.
#
# Usage:  sh build.sh <path-to-usb-drive> [--force]
#
# Creates (or updates) <path>/QWEN. Running it again updates components
# whose version changed; --force downloads everything again.
# Secrets (secret.age, key.age, key.pub) and work/ are never touched.
#
# Environment:
#   BUILD_CACHE=<dir>    download directory (default: ~/.cache/portable-qwen-build)
#   GITHUB_TOKEN=<token> optional, only to raise the GitHub API rate limit (age)

set -eu

SRC=$(cd "$(dirname "$0")" && pwd)

die()  { printf '\n[build] ОШИБКА: %s\n' "$*" >&2; exit 1; }
log()  { printf '[build] %s\n' "$*"; }

# ---------------------------------------------------------------- arguments
FORCE=0
TARGET_ARG=""
for a in "$@"; do
    case "$a" in
        --force) FORCE=1 ;;
        -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
        -*) die "неизвестный параметр: $a" ;;
        *) [ -z "$TARGET_ARG" ] || die "лишний аргумент: $a"; TARGET_ARG=$a ;;
    esac
done
[ -n "$TARGET_ARG" ] || die "укажите путь к флешке: sh build.sh /путь/к/флешке"
[ -d "$TARGET_ARG" ] || die "папка не найдена: $TARGET_ARG"
TARGET_ARG=$(cd "$TARGET_ARG" && pwd)
case "$TARGET_ARG" in
    */QWEN) DEST=$TARGET_ARG ;;
    *)      DEST=$TARGET_ARG/QWEN ;;
esac

# ---------------------------------------------------------------- dependencies
missing=""
for t in curl jq sha256sum tar gzip unzip; do
    command -v "$t" >/dev/null 2>&1 || missing="$missing $t"
done
[ -n "$missing" ] && die "не хватает программ:$missing"

CACHE=${BUILD_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/portable-qwen-build}
mkdir -p "$CACHE"
WORK=$(mktemp -d "$CACHE/run.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
trap 'exit 130' INT TERM HUP

fstype=$(findmnt -no FSTYPE --target "$TARGET_ARG" 2>/dev/null || true)
log "цель: $DEST (ФС: ${fstype:-?})"
# Layout: the launchers, README.md and work/ sit in QWEN/ itself,
# everything else (binaries, scripts, secrets) in QWEN/system/.
TOP=$DEST
DEST=$TOP/system
mkdir -p "$DEST" "$DEST/bin" "$TOP/work"
[ -w "$DEST" ] || die "нет прав на запись в $DEST"

VERSIONS=$DEST/bin/VERSIONS
touch "$VERSIONS"

# ---------------------------------------------------------------- helpers
fetch() { # url out
    if [ -t 2 ]; then progress=--progress-bar; else progress=-sS; fi
    curl -fL "$progress" --retry 3 --retry-delay 2 --connect-timeout 20 -o "$2" "$1" \
        || die "не удалось скачать $1"
}

fetch_text() { # url
    curl -fsSL --retry 3 --connect-timeout 20 "$1"
}

gh_api() { # repo -> json on stdout
    if [ -n "${GITHUB_TOKEN:-}" ]; then
        # Token goes through a config on stdin, so it never appears in the process list.
        printf 'header = "Authorization: Bearer %s"\n' "$GITHUB_TOKEN" |
            curl -fsSL --retry 3 -K - -H 'Accept: application/vnd.github+json' \
                "https://api.github.com/repos/$1/releases/latest"
    else
        curl -fsSL --retry 3 -H 'Accept: application/vnd.github+json' \
            "https://api.github.com/repos/$1/releases/latest"
    fi
}

sha_of() { sha256sum "$1" | cut -d' ' -f1; }

check_sha() { # file expected
    actual=$(sha_of "$1")
    [ "$actual" = "$2" ] || die "контрольная сумма не совпала: $(basename "$1")
  ожидалось: $2
  получено:  $actual"
    log "  sha256 OK  $(basename "$1")"
}

# Download a GitHub release asset and verify it against the sha256 digest
# that GitHub publishes for every asset.
gh_asset() { # release.json asset-name out
    url=$(jq -r --arg n "$2" '.assets[] | select(.name == $n) | .browser_download_url' "$1")
    digest=$(jq -r --arg n "$2" '.assets[] | select(.name == $n) | .digest // empty' "$1")
    [ -n "$url" ] || die "в релизе нет файла $2"
    case "$digest" in
        sha256:*) digest=${digest#sha256:} ;;
        *) die "GitHub не дал sha256 для $2" ;;
    esac
    log "  скачиваю $2"
    fetch "$url" "$3"
    check_sha "$3" "$digest"
}

ver_get() { awk -v k="$1" '$1 == k { print $2 }' "$VERSIONS"; }

ver_set() {
    awk -v k="$1" '$1 != k' "$VERSIONS" > "$VERSIONS.tmp"
    printf '%s %s\n' "$1" "$2" >> "$VERSIONS.tmp"
    mv -f "$VERSIONS.tmp" "$VERSIONS"
}

# Returns 0 (= skip) if the recorded version matches and all files exist.
up_to_date() { # key version file...
    k=$1; v=$2; shift 2
    [ "$FORCE" -eq 0 ] || return 1
    [ "$(ver_get "$k")" = "$v" ] || return 1
    for f in "$@"; do [ -s "$f" ] || return 1; done
    return 0
}

# Copy into place via a temporary name, so an interrupted copy never leaves
# a truncated binary under the real name.
install_file() { # src dst
    mkdir -p "$(dirname "$2")"
    cp -f "$1" "$2.part"
    mv -f "$2.part" "$2"
}

PLATFORMS="linux-x64 windows-x64 macos-arm64"
exe_suffix() { case "$1" in windows-*) echo .exe ;; *) echo "" ;; esac; }

# ---------------------------------------------------------------- Qwen Code
# Same source as the official install-qwen-standalone.sh:
#   <base>/latest/VERSION            -> version pointer
#   <base>/<version>/SHA256SUMS      -> sha256 per archive
#   <base>/<version>/qwen-code-<target>.<ext>
# Each archive is a complete qwen-code/ folder with its own Node runtime.
OSS_BASE=https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/releases/qwen-code
GH_BASE=https://github.com/QwenLM/qwen-code/releases/download
log "Qwen Code"
qc_ver=$(fetch_text "$OSS_BASE/latest/VERSION") || die "не удалось получить версию Qwen Code"
qc_ver=$(printf '%s' "$qc_ver" | tr -d '\r' | awk 'NF { print $1; exit }')
case "$qc_ver" in v*) ;; *) qc_ver="v$qc_ver" ;; esac
printf '%s' "$qc_ver" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+' \
    || die "OSS вернул неожиданный ответ: $qc_ver"

qc_files=""
for p in $PLATFORMS; do
    s=$(exe_suffix "$p")
    if [ "$p" = windows-x64 ]; then
        qc_files="$qc_files $DEST/bin/$p/qwen-code/node/node$s"
    else
        qc_files="$qc_files $DEST/bin/$p/qwen-code/node/bin/node"
    fi
    qc_files="$qc_files $DEST/bin/$p/qwen-code/lib/cli-entry.js"
done
# shellcheck disable=SC2086 # word splitting of the file list is intended
if up_to_date qwen "$qc_ver" $qc_files; then
    log "  уже версия $qc_ver"
else
    fetch_text "$OSS_BASE/$qc_ver/SHA256SUMS" > "$WORK/SHA256SUMS" \
        || die "не удалось скачать SHA256SUMS"
    for p in $PLATFORMS; do
        case "$p" in
            linux-x64)   target=linux-x64;   ext=tar.gz ;;
            windows-x64) target=win-x64;     ext=zip ;;
            macos-arm64) target=darwin-arm64; ext=tar.gz ;;
            macos-x64)   target=darwin-x64;  ext=tar.gz ;;
        esac
        asset="qwen-code-$target.$ext"
        sum=$(awk -v n="$asset" '{ f = $2; sub(/^\*/, "", f); if (f == n) print $1 }' "$WORK/SHA256SUMS")
        printf '%s' "$sum" | grep -Eq '^[a-f0-9]{64}$' || die "нет контрольной суммы для $asset в SHA256SUMS"
        log "  скачиваю $asset ($qc_ver)"
        fetch "$OSS_BASE/$qc_ver/$asset" "$WORK/$asset" \
            || fetch "$GH_BASE/$qc_ver/$asset" "$WORK/$asset"
        check_sha "$WORK/$asset" "$sum"
        rm -rf "$WORK/qx"
        mkdir -p "$WORK/qx"
        case "$ext" in
            tar.gz) tar -xzf "$WORK/$asset" -C "$WORK/qx" ;;
            zip)    unzip -q -o "$WORK/$asset" -d "$WORK/qx" ;;
        esac
        if [ -d "$WORK/qx/qwen-code" ]; then
            qsrc=$WORK/qx/qwen-code
        else
            qsrc=$WORK/qx
        fi
        [ -f "$qsrc/lib/cli-entry.js" ] || die "в $asset нет lib/cli-entry.js"
        log "  копирую на флешку (много мелких файлов, это небыстро)"
        rm -rf "$DEST/bin/$p/qwen-code.new" "$DEST/bin/$p/qwen-code.old"
        mkdir -p "$DEST/bin/$p"
        cp -R "$qsrc" "$DEST/bin/$p/qwen-code.new"
        if [ -d "$DEST/bin/$p/qwen-code" ]; then mv "$DEST/bin/$p/qwen-code" "$DEST/bin/$p/qwen-code.old"; fi
        mv "$DEST/bin/$p/qwen-code.new" "$DEST/bin/$p/qwen-code"
        rm -rf "$DEST/bin/$p/qwen-code.old" "$WORK/qx" "$WORK/$asset"
    done
    ver_set qwen "$qc_ver"
fi

# ---------------------------------------------------------------- age
log "age"
gh_api FiloSottile/age > "$WORK/age.json" || die "GitHub API: FiloSottile/age"
age_ver=$(jq -r .tag_name "$WORK/age.json")
age_files=""
for p in $PLATFORMS; do
    s=$(exe_suffix "$p")
    age_files="$age_files $DEST/bin/$p/age$s $DEST/bin/$p/age-keygen$s"
done
# shellcheck disable=SC2086
if up_to_date age "$age_ver" $age_files; then
    log "  уже версия $age_ver"
else
    for p in $PLATFORMS; do
        case "$p" in
            linux-x64)   a="age-$age_ver-linux-amd64.tar.gz" ;;
            windows-x64) a="age-$age_ver-windows-amd64.zip" ;;
            macos-arm64) a="age-$age_ver-darwin-arm64.tar.gz" ;;
            macos-x64)   a="age-$age_ver-darwin-amd64.tar.gz" ;;
        esac
        gh_asset "$WORK/age.json" "$a" "$WORK/$a"
        rm -rf "$WORK/ax"; mkdir -p "$WORK/ax"
        case "$a" in
            *.tar.gz) tar -xzf "$WORK/$a" -C "$WORK/ax" ;;
            *.zip)    unzip -q -o "$WORK/$a" -d "$WORK/ax" ;;
        esac
        s=$(exe_suffix "$p")
        for b in age age-keygen; do
            [ -f "$WORK/ax/age/$b$s" ] || die "в $a нет age/$b$s"
            install_file "$WORK/ax/age/$b$s" "$DEST/bin/$p/$b$s"
        done
        rm -rf "$WORK/ax" "${WORK:?}/${a:?}"
    done
    ver_set age "$age_ver"
fi

# ---------------------------------------------------------------- scripts
log "скрипты и настройки"
# system/ scripts (start.sh, offline/browser helpers, check-model, ...)
for f in "$SRC"/system/*.sh "$SRC"/system/*.mjs "$SRC"/system/*.ps1; do
    [ -f "$f" ] || continue
    install_file "$f" "$DEST/$(basename "$f")"
done
# launcher folders: cloud-start / offline-start / browser-start
for d in cloud-start offline-start browser-start; do
    [ -d "$SRC/$d" ] || die "нет папки $SRC/$d"
    rm -rf "$TOP/$d.new"
    cp -R "$SRC/$d" "$TOP/$d.new"
    rm -rf "$TOP/$d"
    mv "$TOP/$d.new" "$TOP/$d"
done
# cmd.exe needs CRLF line endings for reliable labels/goto.
for b in "$TOP"/cloud-start/*.bat "$TOP"/offline-start/*.bat "$TOP"/browser-start/*.bat; do
    [ -f "$b" ] || continue
    sed 's/\r$//; s/$/\r/' "$b" > "$WORK/crlf.bat"
    mv -f "$WORK/crlf.bat" "$b"
done
install_file "$SRC/README.md" "$TOP/README.md"
rm -rf "$DEST/defaults.new"
cp -R "$SRC/system/defaults" "$DEST/defaults.new"
rm -rf "$DEST/defaults"
mv "$DEST/defaults.new" "$DEST/defaults"
# Owners of POSIX file systems get executable bits (exFAT ignores them).
chmod +x "$DEST"/*.sh "$TOP"/*/*.sh "$TOP"/*/*.command 2>/dev/null || true

# ---------------------------------------------------------------- browser
# Portable Chromium for zero-trace login (system/get-browser.sh). Non-fatal.
log "портативный браузер"
if [ -f "$DEST/get-browser.sh" ]; then
    sh "$DEST/get-browser.sh" all || log "  браузер не скачан (не фатально, см. get-browser.sh)"
fi

# ---------------------------------------------------------------- offline kit
# Local Qwen3-1.7B + llama.cpp for the offline helper (system/get-offline.sh).
log "офлайн-кит"
if [ -f "$DEST/get-offline.sh" ]; then
    sh "$DEST/get-offline.sh" all || log "  офлайн-кит не скачан (не фатально, см. get-offline.sh)"
fi

sync
log "готово. Версии:"
sed 's/^/          /' "$VERSIONS"
if [ ! -f "$DEST/secret.age" ]; then
    log "секретов ещё нет: запустите  sh \"$DEST/init-secret.sh\""
fi
