# Bootstrap: install without Node.js

This folder contains two fallback entry points:

- `bootstrap.sh` — Linux and macOS;
- `bootstrap.ps1` — Windows.

They download the source archive from the project repository into a temporary
folder, extract it, and start the normal installer. Node.js is downloaded
together with Qwen Code by that installer; the source archive contains no QWEN
binaries.

## New machine: no repository or Node.js required

Linux / macOS:

```sh
curl -fsSL https://gitverse.ru/api/repos/shah-man/qwen-portable/raw/branch/master/5_setup/bootstrap/bootstrap.sh | sh
```

Windows PowerShell:

```powershell
irm https://gitverse.ru/api/repos/shah-man/qwen-portable/raw/branch/master/5_setup/bootstrap/bootstrap.ps1 | iex
```

The bootstrap downloads a fresh source archive from GitVerse into a temporary
folder and starts the installer from that archive. The installer asks which
interface language to use.

## Linux / macOS

If the repository is already cloned, from its root:

```sh
sh 5_setup/bootstrap/bootstrap.sh /path/to/drive
```

`bootstrap.sh` needs `curl` and `tar`. Its temporary folder is removed on exit.
The normal installer it starts needs network access and a writable target.

## Windows

If the repository is already cloned, from its root in PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File 5_setup\bootstrap\bootstrap.ps1 D:\
```

`bootstrap.ps1` needs PowerShell and the built-in `curl.exe` and `tar.exe`.
The installer it starts requests administrator privileges.

## Source archive

By default the scripts download the source archive of this repository. For a
fork, mirror, or another branch, set `QWEN_ARCHIVE_URL` before running bootstrap.
