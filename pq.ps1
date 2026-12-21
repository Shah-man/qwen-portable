# pq.ps1 - Portable Qwen Code launcher for PowerShell.
# Direct PowerShell entry avoids cmd.exe's batch-job Ctrl+C prompt.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::OutputEncoding
$root = Split-Path -Parent $PSCommandPath
$node = Join-Path $root '8_system\bin\windows-x64\qwen-code\node\node.exe'
$all = @($args)
if ($all.Count -gt 0 -and $all[0] -eq 'update') {
    $rest = @($all | Select-Object -Skip 1)
    if (Test-Path -LiteralPath $node) {
        $boot = Join-Path ([IO.Path]::GetTempPath()) ('qwen-update-bootstrap-' + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Force -Path $boot | Out-Null
        try {
            $copy = Join-Path $boot 'node.exe'
            Copy-Item -LiteralPath $node -Destination $copy -Force
            & $copy (Join-Path $root '5_setup\install-qwen-portable.mjs') @rest
            $rc = $LASTEXITCODE
        } finally {
            Remove-Item -LiteralPath $boot -Recurse -Force -ErrorAction SilentlyContinue
        }
        exit $rc
    }
    & (Join-Path $root '5_setup\install-qwen-portable.ps1') @rest
    exit $LASTEXITCODE
}
& $node (Join-Path $root '8_system\pq.mjs') @all
exit $LASTEXITCODE
