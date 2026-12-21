#!/bin/sh
# i18n.sh - message catalogue for the shell scripts (POSIX sh, no jq needed).
#   . "$ROOT/i18n.sh" ; msg key ["arg0" "arg1"]
# Language: 8_system/lang.conf (LANG=en|ru); missing file means English.
# Catalogue: 8_system/messages.tsv - "key<TAB>lang<TAB>text", one per line.

I18N_DIR=${PC_SYS_DIR:-$(cd "$(dirname "$0")" && pwd)}

PC_LANG=${PC_LANG:-en}
if [ -f "$I18N_DIR/lang.conf" ]; then
    _l=$(sed -n 's/^LANG=\([a-z][a-z]\)$/\1/p' "$I18N_DIR/lang.conf" | head -1)
    case "$_l" in ru) PC_LANG=ru ;; *) PC_LANG=en ;; esac
fi
export PC_LANG

msg() {
    _k=$1; shift
    _out=$(awk -F'\t' -v k="$_k" -v l="$PC_LANG" '$1 == k && $2 == l { sub(/^[^\t]*\t[^\t]*\t/, ""); print; exit }' "$I18N_DIR/messages.tsv")
    [ -n "$_out" ] || _out=$_k
    _out=$(printf '%s' "$_out" | sed 's/\\n/\
/g')
    _i=0
    for _a in "$@"; do
        _out=$(printf '%s' "$_out" | awk -v n="{$_i}" -v v="$_a" '{ gsub(n, v); print }')
        _i=$((_i + 1))
    done
    printf '%s\n' "$_out"
}