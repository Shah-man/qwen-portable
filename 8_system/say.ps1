# say.ps1 - Windows PowerShell fallback for printing messages.tsv entries.
# Used by Windows .bat wrappers only when the bundled Node is unavailable.
param(
    [Parameter(Position = 0)]
    [string]$Key,
    [Parameter(Position = 1, ValueFromRemainingArguments = $true)]
    [string[]]$Rest
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$lang = 'en'
if ($env:PC_LANG -match '^(en|ru)$') {
    $lang = $env:PC_LANG
} else {
    $conf = Join-Path $Root 'lang.conf'
    if (Test-Path -LiteralPath $conf) {
        $raw = [IO.File]::ReadAllText($conf, [Text.Encoding]::UTF8)
        if ($raw -match '(?m)^LANG=ru\r?$') { $lang = 'ru' }
    }
}

$table = Join-Path $Root 'messages.tsv'
$text = $null
$fallback = $null
foreach ($line in [IO.File]::ReadLines($table, [Text.Encoding]::UTF8)) {
    $parts = $line -split "`t", 3
    if ($parts.Count -eq 3 -and $parts[0] -eq $Key) {
        if ($parts[1] -eq $lang) { $text = $parts[2]; break }
        if ($parts[1] -eq 'en') { $fallback = $parts[2] }
    }
}
if ($null -eq $text) { $text = $fallback }
if ($null -eq $text) { $text = $Key }

$text = $text.Replace('\n', "`n")
for ($i = 0; $i -lt $Rest.Count; $i++) {
    $text = $text.Replace('{' + $i + '}', [string]$Rest[$i])
}

Write-Host $text
