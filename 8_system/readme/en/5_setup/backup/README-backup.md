# QWEN backup and restore

This folder is the backup and restore toolkit for portable QWEN. The same
README is copied into every backup folder.

## In QWEN

Run the launcher for your OS in `5_setup/backup/`, or `./pq backup` from the
QWEN root. The menu offers:

1. Create a backup.
2. Restore from a backup.
3. Exit.

A backup is created next to QWEN, outside its folder, so it survives removal of
QWEN. It contains the encrypted secrets, `9_work.tar.age`, a copy of the
installer, the same launchers, and `portable-version.txt` with the Portable
Qwen Code version that created the backup.

## In a backup folder

The backup contains the same three launchers and this README. Run the launcher
for your OS to restore that backup. If QWEN already exists, choose:

1. Restore the secrets and `9_work/` into the current QWEN.
2. Reinstall QWEN and import the data. The current QWEN is renamed first.

If QWEN is absent, it is installed and the data is restored automatically.

Restore installs QWEN in the parent folder of the backup, using the name from
`target-name.txt`. Keep the backup next to QWEN. The menu inside QWEN lists only
backups next to QWEN; a launcher inside a backup works from another location,
but QWEN will then be restored next to that new location.

The old password is required to open the projects archive. If it is forgotten,
the projects cannot be restored; resetting the password later does not unlock
old backups. While QWEN is running, `9_work/` is stored as ordinary files; only
the backup is encrypted.
