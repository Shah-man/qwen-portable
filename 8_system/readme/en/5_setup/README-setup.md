# Setup: update and removal

This folder contains the installer, updater, and remover for the portable Qwen
drive. The installer is copied together with the drive, so an existing QWEN
folder can be updated without the original repository.

## Update this drive

Open this folder on the drive and run the script for your OS:

- **Windows:** double-click `install-qwen-portable.bat`;
- **Linux / macOS:** `sh install-qwen-portable.sh`.

No path is needed when the script is inside QWEN/5_setup: it updates that QWEN
folder in place. Only components whose version changed are downloaded. Secrets
(`secret.age`, `key.age`, `key.pub`) and `9_work/` are never touched. On Windows
the installer requests administrator privileges; this is needed to replace
protected files on the drive.

Optional flags: `--force` (download everything again), `--lang en|ru`, and
`--only qwen,age,browser,offline,scripts`.

On exFAT the executable flag is not stored, so run shell scripts through `sh`:

    sh install-qwen-portable.sh

## Remove this drive

Open this folder on the drive and run the remover for your OS:

- **Windows:** `uninstall-qwen-portable.bat`;
- **Linux / macOS:** `sh uninstall-qwen-portable.sh`.

It offers to save encrypted secrets and `9_work/` first, then asks for explicit
confirmation (`YES`). Nothing is installed on the host computer, so removal only
deletes the portable folder after backup.

## First build from the repository

Only when no drive exists yet, pass the target path:

    sh 5_setup/install-qwen-portable.sh /path/to/drive

Windows PowerShell:

    powershell -ExecutionPolicy Bypass -File 5_setup\install-qwen-portable.ps1 D:\

The installer checks space and downloads the official Qwen Code, age, Chromium,
Qwen3-1.7B and llama.cpp components. It can then be updated from the drive
itself as described above.
