# browser-open.ps1 - portable Chromium for Qwen subscription auth (Windows).
#   powershell -ExecutionPolicy Bypass -File browser-open.ps1 [url]
# Profile lives in a temp dir while browsing and is saved back to the drive
# ENCRYPTED as browser-profile.age (age, key.pub). On Windows the temp dir is
# on disk (not RAM) and is deleted on exit - same compromise as the secrets.
param([string]$Url = "")
if (-not $Url) { $Url = $env:PC_BROWSER_AUTH_URL }
if (-not $Url) { $Url = "https://chat.qwen.ai" }
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Chrome = Join-Path $Root "browser\windows-x64\chrome.exe"
$Age = Join-Path $Root "bin\windows-x64\age.exe"
$Node = Join-Path $Root "bin\windows-x64\qwen-code\node\node.exe"
$Say = Join-Path $Root "say.mjs"
function Show-Msg([string]$Key) {
    if ((Test-Path -LiteralPath $Node) -and (Test-Path -LiteralPath $Say)) {
        & $Node $Say $Key
    }
}
if (-not (Test-Path $Chrome)) { Write-Host "browser not found: $Chrome (run install-qwen-portable.bat)"; exit 1 }
Show-Msg 'br_title'
Show-Msg 'br_windows_temp'

$T = Join-Path $env:TEMP ("pc-browser-" + [guid]::NewGuid().ToString("N"))
$Prof = Join-Path $T "profile"
New-Item -ItemType Directory -Force -Path $Prof | Out-Null
$Enc = Join-Path $Root "browser-profile.age"
$KeyAge = Join-Path $Root "key.age"
$KeyPub = Join-Path $Root "key.pub"
$Restored = $false
try {
    # Restore encrypted profile: unlock the age key (password prompt), then decrypt.
    if ((Test-Path $Enc) -and (Test-Path $KeyAge)) {
        $Id = Join-Path $T "age-id"
        & $Age -d -o $Id $KeyAge
        if (Test-Path $Id) {
            $PTar = Join-Path $T "profile.tar"
            & $Age -d -i $Id -o $PTar $Enc 2>$null
            if (Test-Path $PTar) {
                & tar.exe -xf $PTar -C $Prof 2>$null
                $Restored = $true
            }
            Remove-Item $Id, $PTar -Force -ErrorAction SilentlyContinue
        }
    }
    # UI language follows the launcher choice (8_system/lang.conf).
$Lang = "en"; $Loc = "en-US"
$Conf = Join-Path $Root "lang.conf"
    if (Test-Path $Conf) {
        if ((Get-Content -LiteralPath $Conf -Raw) -match 'LANG=ru') { $Lang = "ru"; $Loc = "ru-RU" }
    }
    if ($Restored) { Show-Msg 'br_restored' } else { Show-Msg 'br_new_profile' }
    Show-Msg 'br_close_saves'
    Show-Msg 'br_windows_minimize'
    $cargs = @(
        "--user-data-dir=$Prof",
        "--no-first-run", "--no-default-browser-check",
        "--disable-sync", "--disable-background-networking",
        "--disable-breakpad", "--disable-crash-reporter", "--no-pings",
        "--password-store=basic", "--disable-features=Translate,MediaRouter",
  "--lang=$Lang",
        $Url
    )
    $p = Start-Process -FilePath $Chrome -ArgumentList $cargs -PassThru
    $p.WaitForExit()
    # Save encrypted (key.pub, no password needed to encrypt).
    if (Test-Path $KeyPub) {
        $PTar = Join-Path $T "profile.tar"
        & tar.exe -cf $PTar -C $Prof --exclude="./Default/Cache" --exclude="./Default/Code Cache" --exclude="./GPUCache" --exclude="./SingletonLock" --exclude="./SingletonSocket" --exclude="./SingletonCookie" . 2>$null
        $Part = "$Enc.part"
        & $Age -R $KeyPub -o $Part $PTar 2>$null
        if (Test-Path $Part) { Move-Item -Force $Part $Enc }
        Remove-Item $PTar, $Part -Force -ErrorAction SilentlyContinue
    }
} finally {
    Remove-Item -Recurse -Force $T -ErrorAction SilentlyContinue
}
