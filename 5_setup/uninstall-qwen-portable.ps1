# uninstall-qwen-portable.ps1 - remove one portable QWEN folder on Windows.
# ASCII-only source: localized strings come from 8_system/messages.tsv as UTF-8.
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$Rest
)
$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$PathArg = ''
foreach ($a in @($Rest)) {
    if ($a -and -not $PathArg) { $PathArg = $a }
}

$Q = ''
if ($PathArg) {
    $Q = $PathArg
} elseif (Test-Path -LiteralPath (Join-Path $Here '..\8_system\start.sh')) {
    $Q = Split-Path -Parent $Here
} else {
    $Q = Join-Path $Here 'QWEN'
}
if ($Q.EndsWith('\') -and $Q.Length -gt 3) { $Q = $Q.TrimEnd('\') }

$TableRoot = if (Test-Path -LiteralPath (Join-Path $Q '8_system\messages.tsv')) { Join-Path $Q '8_system' } else { Join-Path $Here '..\8_system' }
$Lang = 'en'
$LangFile = Join-Path $Q '8_system\lang.conf'
if (-not (Test-Path -LiteralPath $LangFile)) { $LangFile = Join-Path $TableRoot 'lang.conf' }
if (Test-Path -LiteralPath $LangFile) {
    $rawLang = [IO.File]::ReadAllText($LangFile, [Text.Encoding]::UTF8)
    if ($rawLang -match '(?m)^LANG=ru\r?$') { $Lang = 'ru' }
}

$Messages = @{}
$Fallback = @{}
foreach ($line in [IO.File]::ReadLines((Join-Path $TableRoot 'messages.tsv'), [Text.Encoding]::UTF8)) {
    $parts = $line -split "`t", 3
    if ($parts.Count -ne 3) { continue }
    if ($parts[1] -eq 'en') { $Fallback[$parts[0]] = $parts[2] }
    if ($parts[1] -eq $Lang) { $Messages[$parts[0]] = $parts[2] }
}
function Text([string]$Key, [string[]]$Values = @()) {
    $s = $Messages[$Key]
    if ($null -eq $s) { $s = $Fallback[$Key] }
    if ($null -eq $s) { return $Key }
    for ($i = 0; $i -lt $Values.Count; $i++) { $s = $s.Replace('{' + $i + '}', [string]$Values[$i]) }
    return $s
}

if (-not (Test-Path -LiteralPath (Join-Path $Q '8_system\start.sh') -PathType Leaf)) {
    Write-Host (Text 'uninst_not_qwen' @($Q))
    exit 1
}

$Q = (Resolve-Path -LiteralPath $Q).Path
Write-Host ''
Write-Host (Text 'uninst_folder' @($Q))
Write-Host (Text 'uninst_warning1')
Write-Host (Text 'uninst_warning2')
Write-Host ''

$Node = Join-Path $Q '8_system\bin\windows-x64\qwen-code\node\node.exe'
$Helper = Join-Path $Q '8_system\qwen-backup.mjs'

Write-Host -NoNewline ((Text 'uninst_backup_q') + ' ')
$ans = Read-Host
if ($ans -match '^(n|no)$') {
    $Backup = ''
} else {
    $Backup = $Q + '-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + $PID
    if (-not (Test-Path -LiteralPath (Join-Path $Q '8_system\key.age') -PathType Leaf) -or
        -not (Test-Path -LiteralPath (Join-Path $Q '8_system\key.pub') -PathType Leaf)) {
        Write-Host (Text 'uninst_no_keys')
        exit 1
    }
    if (-not (Test-Path -LiteralPath $Node -PathType Leaf)) {
        Write-Host (Text 'uninst_helper_missing' @('Node.js'))
        exit 1
    }
    if (-not (Test-Path -LiteralPath $Helper -PathType Leaf)) {
        Write-Host (Text 'uninst_helper_missing' @('qwen-backup.mjs'))
        exit 1
    }
    Write-Host (Text 'uninst_pw_warn')
    Write-Host (Text 'uninst_pw_check')
    & $Node $Helper create --qwen $Q --backup $Backup
    $rc = $LASTEXITCODE
    if ($rc -eq 0) {
        Write-Host (Text 'uninst_backup_saved' @($Backup))
    } elseif ($rc -eq 2) {
        Write-Host (Text 'uninst_bad_password')
        exit 1
    } elseif ($rc -eq 3) {
        Write-Host (Text 'uninst_no_keys')
        exit 1
    } else {
        Write-Host (Text 'uninst_backup_failed' @('age/tar'))
        exit 1
    }
}

if (-not $Backup -and (Test-Path -LiteralPath (Join-Path $Q '8_system\key.age') -PathType Leaf)) {
    if (-not (Test-Path -LiteralPath $Node -PathType Leaf)) {
        Write-Host (Text 'uninst_helper_missing' @('Node.js'))
        exit 1
    }
    if (-not (Test-Path -LiteralPath $Helper -PathType Leaf)) {
        Write-Host (Text 'uninst_helper_missing' @('qwen-backup.mjs'))
        exit 1
    }
    Write-Host (Text 'uninst_pw_check')
    & $Node $Helper check --qwen $Q
    $rc = $LASTEXITCODE
    if ($rc -eq 2) {
        Write-Host (Text 'uninst_bad_password')
        exit 1
    } elseif ($rc -ne 0) {
        Write-Host (Text 'uninst_check_failed')
        exit 1
    }
}

Write-Host ''
$word = Text 'uninst_yes_word'
Write-Host -NoNewline ((Text 'uninst_confirm' @($Q)) + ' ')
$reply = Read-Host
if ($reply -notmatch ('^(?i:' + [regex]::Escape($word) + ')$')) {
    Write-Host (Text 'uninst_cancelled')
    exit 2
}

$KeepBat = ''
if ($env:QWEN_UNINSTALL_KEEP_BAT -and (Test-Path -LiteralPath $env:QWEN_UNINSTALL_KEEP_BAT -PathType Leaf)) {
    $KeepBat = (Resolve-Path -LiteralPath $env:QWEN_UNINSTALL_KEEP_BAT).Path
}
function Remove-TreeExcept([string]$Dir, [string]$Keep) {
    foreach ($entry in @(Get-ChildItem -LiteralPath $Dir -Force -ErrorAction Stop)) {
        $full = $entry.FullName
        if ($Keep -and $full.Equals($Keep, [StringComparison]::OrdinalIgnoreCase)) { continue }
        if ($entry.PSIsContainer -and $Keep -and $Keep.StartsWith($full + '\', [StringComparison]::OrdinalIgnoreCase)) {
            # This is an ancestor of the running BAT: clean its children and
            # leave only the chain of folders that still contains the BAT.
            Remove-TreeExcept $full $Keep
            continue
        }
        Remove-Item -LiteralPath $full -Recurse -Force -ErrorAction Stop
    }
}
Set-Location -LiteralPath $env:SystemRoot
for ($attempt = 1; $attempt -le 2; $attempt++) {
    try {
        if ($KeepBat -and $KeepBat.StartsWith($Q + '\', [StringComparison]::OrdinalIgnoreCase)) {
            Remove-TreeExcept $Q $KeepBat
        } else {
            Remove-Item -LiteralPath $Q -Recurse -Force -ErrorAction Stop
        }
    } catch {
        # Antivirus or Explorer may keep a handle briefly.
        Start-Sleep -Milliseconds 500
    }
}
$Left = @(Get-ChildItem -LiteralPath $Q -Recurse -Force -ErrorAction SilentlyContinue | Where-Object {
    $isBat = $KeepBat -and $_.FullName.Equals($KeepBat, [StringComparison]::OrdinalIgnoreCase)
    $isBatParent = $KeepBat -and $_.PSIsContainer -and $KeepBat.StartsWith($_.FullName + '\', [StringComparison]::OrdinalIgnoreCase)
    -not ($isBat -or $isBatParent)
})
if ($Left.Count -gt 0 -or (-not $KeepBat -and (Test-Path -LiteralPath $Q))) {
    Write-Host (Text 'uninst_delete_error' @($Q))
    exit 1
}
Write-Host (Text 'uninst_removed' @($Q))
exit 0
