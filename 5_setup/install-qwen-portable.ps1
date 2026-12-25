# install-qwen-portable.ps1 - one-command bootstrap for Windows 10 1803+ / 11.
#   powershell -ExecutionPolicy Bypass -File install-qwen-portable.ps1 [target-dir] [--lang en|ru] [--restore backup-folder]
# Downloads the official Qwen Code build for Windows (it bundles Node), then
# hands over to install-qwen-portable.mjs - the same builder Linux and macOS use.
# Needs only curl.exe and tar.exe, both built into Windows since 1803.
$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
# Sources live one level up when this script sits in 5_setup/.
$Src = if (Test-Path (Join-Path $Here "..\8_system")) { Split-Path -Parent $Here } else { $Here }

function Say($m) { Write-Host "==> $m" -ForegroundColor Cyan }
function Die($m) { Write-Host "`nERROR: $m" -ForegroundColor Red; exit 1 }

$Tar  = Join-Path $env:SystemRoot 'System32\tar.exe'
$Curl = Join-Path $env:SystemRoot 'System32\curl.exe'
if (-not (Test-Path $Tar))  { Die "tar.exe not found - Windows 10 1803+ is required" }
if (-not (Test-Path $Curl)) { Die "curl.exe not found - Windows 10 1803+ is required" }

$BundledNode = Join-Path $Src '8_system\bin\windows-x64\qwen-code\node\node.exe'
$rc = 1
$BootstrapDir = $null
$Cache = $null
try {
    if (Test-Path -LiteralPath $BundledNode) {
        # The running node.exe must live OUTSIDE QWEN: a full update replaces
        # 8_system/bin/.../qwen-code, and Windows cannot delete a running exe.
        # Copy only node.exe to a disposable temp folder, then run it there.
        $BootstrapDir = Join-Path ([IO.Path]::GetTempPath()) ('qwen-bootstrap-' + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Force -Path $BootstrapDir | Out-Null
        $Node = Join-Path $BootstrapDir 'node.exe'
        Copy-Item -LiteralPath $BundledNode -Destination $Node -Force
    } else {
        # Cold repository build without the bundled runtime: fetch the official
        # Qwen Code archive to a reusable local bootstrap cache.
        $Cache = Join-Path $env:LOCALAPPDATA 'portable-qwen-build'
        $NodeDir = Join-Path $Cache 'bootstrap'
        $Node = Join-Path $NodeDir 'qwen-code\node\node.exe'
        New-Item -ItemType Directory -Force -Path $Cache | Out-Null
        if (-not (Test-Path -LiteralPath $Node)) {
            Say 'Fetching Node runtime (bundled with Qwen Code)'
            $Oss = 'https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/releases/qwen-code'
            $Ver = (& $Curl -fsSL --retry 3 "$Oss/latest/VERSION").Trim()
            if (-not $Ver.StartsWith('v')) { $Ver = "v$Ver" }
            $Asset = 'qwen-code-win-x64.zip'
            $Sums = & $Curl -fsSL --retry 3 "$Oss/$Ver/SHA256SUMS"
            $Sum = $null
            foreach ($line in $Sums -split "`n") {
                $p = $line.Trim() -split '\s+'
                if ($p.Count -ge 2 -and $p[1].TrimStart('*') -eq $Asset) { $Sum = $p[0]; break }
            }
            if (-not $Sum) { Die "no checksum for $Asset" }
            $Arc = Join-Path $Cache $Asset
            & $Curl -fL --retry 3 --progress-bar -o $Arc "$Oss/$Ver/$Asset"
            if ($LASTEXITCODE -ne 0) { Die "download failed" }
            $Got = (Get-FileHash -Algorithm SHA256 -LiteralPath $Arc).Hash.ToLower()
            if ($Got -ne $Sum) { Remove-Item $Arc -Force; Die "sha256 mismatch for $Asset" }
            if (Test-Path $NodeDir) { Remove-Item $NodeDir -Recurse -Force }
            New-Item -ItemType Directory -Force -Path $NodeDir | Out-Null
            & $Tar -xf $Arc -C $NodeDir
            if ($LASTEXITCODE -ne 0) { Die "extraction failed" }
            Remove-Item $Arc -Force
            if (-not (Test-Path $Node)) { Die "node.exe not found after extraction" }
        }
    }

    & $Node (Join-Path $Here 'install-qwen-portable.mjs') @args
    $rc = $LASTEXITCODE
    if ($rc -eq 0 -and $Cache) {
        Remove-Item -LiteralPath $Cache -Recurse -Force -ErrorAction SilentlyContinue
    }
} finally {
    if ($BootstrapDir -and (Test-Path -LiteralPath $BootstrapDir)) {
        Remove-Item -LiteralPath $BootstrapDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
exit $rc
