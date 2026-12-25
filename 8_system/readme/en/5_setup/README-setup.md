# Setup: update and removal

This folder contains the installer, updater, and remover for the portable Qwen
drive. The installer is copied together with the drive, so it can update the
downloaded components without the original repository. New versions of the
installer scripts, launchers and documentation come from a fresh repository
checkout or package; the copy on the drive does not fetch them from the
repository.

## Update this drive

Open this folder on the drive and run the script for your OS:

- **Windows:** double-click `install-qwen-portable.bat`;
- **Linux / macOS:** `sh install-qwen-portable.sh`.

No path is needed when the script is inside QWEN/5_setup: it updates that QWEN
folder in place. Only components whose version changed are downloaded. Secrets
(`secret.age`, `key.age`, `key.pub`) and `9_work/` are never touched. On Windows
the installer requests administrator privileges; this is needed to replace
protected files on the drive.

Optional flags: `--force` (download everything again), `--lang en|ru`,
`--only qwen,age,browser,offline,scripts`, and `--restore <backup-folder>`.

On exFAT the executable flag is not stored, so run shell scripts through `sh`:

    sh install-qwen-portable.sh

## Remove this drive

Open this folder on the drive and run the remover for your OS:

- **Windows:** `uninstall-qwen-portable.bat`;
- **Linux / macOS:** `sh uninstall-qwen-portable.sh`.

It offers to create an encrypted backup of the secrets and `9_work/` first, then
asks for explicit confirmation (`YES`). The backup password is mandatory: it is
checked before deletion and is required to open the projects archive. If the
password is forgotten, the encrypted backup cannot be restored; resetting it
later does not unlock old backups. Nothing is installed on the host computer, so
removal only deletes the portable folder after backup.

To restore, run `backup-Linux.sh`, `backup-macOS.command` or
`backup-Windows.bat` from the backup folder. It starts the included installer
with `--restore <backup-folder>` and installs the fresh QWEN next to it. The
installer can also be run separately with `--restore <backup-folder>`.

## Backup without removal

Run `./pq backup` from the QWEN root (`pq backup` in `cmd.exe`). It opens a menu
to create or restore backups. The create option asks for the password and
creates an encrypted backup next to QWEN using the same helper as
the remover. The backup is created next to QWEN, outside its folder, so it
survives removal of QWEN. QWEN itself is not changed or deleted.

Launchers (open the same menu):

- **Windows:** `backup/backup-Windows.bat`;
- **Linux:** `backup/backup-Linux.sh`;
- **macOS:** `backup/backup-macOS.command`.

The same three launchers are copied into every backup. When QWEN exists, restore
offers either secrets + `9_work/` into the current QWEN or a full reinstall with
imported data.

## Bootstrap without Node.js

If Node.js is not installed, use the fallback scripts in `bootstrap/`; they
download the source archive and start the normal installer. See
[bootstrap/README-bootstrap.md](bootstrap/README-bootstrap.md).

## First build from the repository

Only when no drive exists yet, pass the target path:

    sh 5_setup/install-qwen-portable.sh /path/to/drive

Windows PowerShell:

    powershell -ExecutionPolicy Bypass -File 5_setup\install-qwen-portable.ps1 D:\

The installer checks space and downloads the official Qwen Code, age, Chromium,
Qwen3-1.7B and llama.cpp components. After that, those components can be
updated from the drive itself. For new installer scripts, launchers or
documentation, use a fresh repository checkout or package.
