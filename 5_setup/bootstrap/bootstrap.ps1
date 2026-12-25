# bootstrap.ps1 - fallback entry point for Windows when Node.js is absent.
# Downloads a fresh source snapshot and runs the normal PowerShell bootstrap.
# Intended use (PowerShell):
#   irm https://gitverse.ru/api/repos/shah-man/qwen-portable/raw/branch/master/5_setup/bootstrap/bootstrap.ps1 | iex
# Optional arguments when saved to a file:
#   powershell -ExecutionPolicy Bypass -File bootstrap.ps1 D:\ --lang ru
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$QwenArgs
)
$ErrorActionPreference = 'Stop'
$ArchiveUrl = if ($env:QWEN_ARCHIVE_URL) { $env:QWEN_ARCHIVE_URL } else { 'https://gitverse.ru/api/repos/shah-man/qwen-portable/archive/master.tar.gz' }
$TempRoot = Join-Path ([IO.Path]::GetTempPath()) ('qwen-bootstrap-' + [guid]::NewGuid().ToString('N'))
$rc = 1
try {
    New-Item -ItemType Directory -Force -Path $TempRoot | Out-Null
    $Archive = Join-Path $TempRoot 'source.tar.gz'
    $Extract = Join-Path $TempRoot 'src'
    New-Item -ItemType Directory -Force -Path $Extract | Out-Null
    Write-Host ''
    Write-Host '  1/2  Downloading Qwen-Portable sources...' -ForegroundColor Cyan
    Write-Host '       Загрузка исходников Qwen-Portable...' -ForegroundColor Cyan
    & "$env:SystemRoot\System32\curl.exe" -fL --retry 3 --progress-bar -o $Archive $ArchiveUrl
    if ($LASTEXITCODE -ne 0) { throw "cannot download $ArchiveUrl" }
    & "$env:SystemRoot\System32\tar.exe" -xf $Archive -C $Extract
    if ($LASTEXITCODE -ne 0) { throw 'cannot extract source archive' }
    $Root = Get-ChildItem -LiteralPath $Extract -Directory | Where-Object {
        Test-Path -LiteralPath (Join-Path $_.FullName '5_setup\install-qwen-portable.ps1')
    } | Select-Object -First 1
    if (-not $Root) { throw 'source archive has no 5_setup\install-qwen-portable.ps1' }
    Write-Host ''
    Write-Host '  2/2  Starting the installer...' -ForegroundColor Cyan
    Write-Host '       Запуск установщика...' -ForegroundColor Cyan
    $Shell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    if ($QwenArgs -and $QwenArgs.Count -gt 0) {
        & $Shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Root.FullName '5_setup\install-qwen-portable.ps1') @QwenArgs
    } else {
        & $Shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Root.FullName '5_setup\install-qwen-portable.ps1')
    }
    $rc = $LASTEXITCODE
} catch {
    Write-Host "ERROR / Ошибка: $($_.Exception.Message)" -ForegroundColor Red
    $rc = 1
} finally {
    if (Test-Path -LiteralPath $TempRoot) {
        Remove-Item -LiteralPath $TempRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
exit $rc
