# cleanup-watch.ps1 - Windows: clean up even when the console window is
# closed with the X button (cmd.exe then dies without running its cleanup).
#
# 2_cloud-start/Windows.bat runs this script once, right after creating its temp
# folder (env T = temp folder). The script finds the cmd.exe that called it
# and starts a hidden copy of itself (-Watch) in a separate, invisible
# console, so closing the visible window does not kill it. The hidden copy
# waits until that cmd.exe exits, then stops what is left of the session and
# deletes the temp folder. After a normal exit the batch file has already
# deleted the folder and the watcher simply quits.

param([switch]$Watch)

$ErrorActionPreference = 'SilentlyContinue'

if (-not $Watch) {
    $me = Get-CimInstance Win32_Process -Filter "ProcessId=$PID"
    if (-not $me) { exit 1 }
    # Passed through the environment: no quoting problems with spaces.
    $env:PC_WATCH_PARENT = [string]$me.ParentProcessId
    $exe = (Get-Process -Id $PID).Path
    Start-Process -FilePath $exe -WindowStyle Hidden -ArgumentList @(
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-File', "`"$PSCommandPath`"", '-Watch')
    exit 0
}

$t   = $env:T
$pp  = 0
[void][int]::TryParse($env:PC_WATCH_PARENT, [ref]$pp)
# Only ever touch our own temp folder.
if (-not $t -or (Split-Path -Leaf $t) -notlike 'pc-qwen-*' -or $pp -le 0) { exit 1 }

# Remember the session's processes (node.exe and its children) while the
# parent is alive: after it dies Windows may reuse its PID.
$tree = @{}
function Add-Children([int]$id) {
    Get-CimInstance Win32_Process -Filter "ParentProcessId=$id" | ForEach-Object {
        if (-not $tree.ContainsKey([int]$_.ProcessId)) {
            $tree[[int]$_.ProcessId] = $_.CreationDate
            Add-Children ([int]$_.ProcessId)
        }
    }
}

$parent = Get-Process -Id $pp
if (-not $parent) { exit 0 }
while (-not $parent.HasExited) {
    Add-Children $pp
    [void]$parent.WaitForExit(3000)
}

# Give the batch file's own cleanup a moment (normal exit).
Start-Sleep -Seconds 2
if (-not (Test-Path -LiteralPath $t)) { exit 0 }

# Window was closed: stop leftovers. A PID is killed only if it is still the
# same process (same creation time), not a new one that got the PID.
foreach ($id in $tree.Keys) {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$id"
    if ($p -and $p.CreationDate -eq $tree[$id]) { Stop-Process -Id $id -Force }
}

for ($i = 0; $i -lt 30 -and (Test-Path -LiteralPath $t); $i++) {
    Start-Sleep -Seconds 1
    Remove-Item -LiteralPath $t -Recurse -Force
}
