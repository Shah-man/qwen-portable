# Bootstrap: install without Node.js

This folder contains two fallback entry points:

- `bootstrap.sh` — Linux and macOS;
- `bootstrap.ps1` — Windows.

They download the source archive from the project repository into a temporary
folder, extract it, and start the normal installer. Node.js is downloaded
together with Qwen Code by that installer; the source archive contains no QWEN
binaries.

## Linux / macOS

From the repository root:

```sh
sh 5_setup/bootstrap/bootstrap.sh /path/to/drive --lang ru
```

`bootstrap.sh` needs `curl` and `tar`. Its temporary folder is removed on exit.
The normal installer it starts needs network access and a writable target.

## Windows

From the repository root in PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File 5_setup\bootstrap\bootstrap.ps1 D:\ --lang ru
```

`bootstrap.ps1` needs PowerShell and the built-in `curl.exe` and `tar.exe`.
The installer it starts requests administrator privileges.

## Source archive

By default the scripts download the source archive of this repository. For a
fork, mirror, or another branch, set `QWEN_ARCHIVE_URL` before running bootstrap.
