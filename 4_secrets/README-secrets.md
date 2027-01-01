# QWEN secrets manager

This folder contains three launchers for the same cross-platform secrets manager:

- `Windows.bat` — Windows;
- `Linux.sh` — Linux (`sh 4_secrets/Linux.sh`);
- `macOS.command` — macOS.

The manager works with the encrypted sign-in store in `8_system/`: `key.age` is the
private key protected by your password, `secret.age` holds the encrypted sign-in
data, `browser-session.age` is the encrypted browser session (cookies and site
localStorage), and `browser-profile.age` is the legacy browser profile. The password
itself is never stored.

## Available actions

1. **Change password.** Enter the current password first. If it is correct, the
   manager asks for a new password twice. The saved sign-in and cookies remain in place.
2. **Delete saved Qwen CLI sign-in.** Enter the current password, then confirm with `YES`.
   The password, encryption key and saved browser session are kept; you can sign in to Qwen CLI again later.
3. **Reset forgotten password.** The old password is not required because it is
   not stored. This removes the old `key.age`, `key.pub`, `secret.age`,
   `browser-profile.age` and `browser-session.age`, then creates a new password and an empty vault. The
   `9_work/` folder is not touched. After the reset, sign in to Qwen again.
4. **View saved sign-in data.** The submenu header shows
   `Main menu → 4. Viewing saved sign-in data`. The choices are:
   `1` — the current saved sign-in, `2` — a saved encrypted backup,
   `0` — back to the main menu. Choosing a backup searches the `4_secrets/` folder.
   If none are found, the manager reports that no saved backups exist and keeps
   the message on screen for 3 seconds so it can be read. If there are several, it
   shows a selection list. A password is always required: for the current
   sign-in it is the QWEN password; for a backup it is the password used when
   that backup was exported. The contents of `subscription_credentials.json`
   are pretty-printed in the manager window. Viewing a backup does not change
   the active sign-in and creates no backup files. The output contains real
   access tokens: do not show the screen to others or share screenshots. After
   you press Enter, the temporary view data is removed, the screen is
   cleared and the manager shows the same view submenu again. After reporting
   that no backups were found, it keeps the message for 3 seconds, then clears
   the screen and returns to this submenu. Choice `0` clears the screen and returns to the main
   menu.
5. **Export saved sign-in to an encrypted backup.** Enter the current password
   first. If a sign-in is saved, the manager automatically encrypts it with
   **that same password** and writes `qwen-secrets-backup-YYYYMMDD-HHMMSS.age`
   to the `4_secrets/` folder next to the launchers. No destination path is
   requested and no plaintext JSON is written anywhere. If no sign-in is saved,
   no file is created. The backup is protected by the password in effect at
   export time; after a password change older backups still need their old
   password. The encrypted backup can be copied and stored separately from the
   USB drive. When a portable browser session exists, it is included in the
   backup as well, so the browser login can be restored together with the
   Qwen CLI sign-in.
6. **Import sign-in from an encrypted backup.** Enter the current vault password
   first. The manager then finds backups in the `4_secrets/` folder automatically
   (and offers a list if there are several). Enter the backup password that was
   in effect when it was exported; for a backup made on this same drive it is
   normally the same password. After the password is verified, the imported sign-in replaces
   the saved one inside `secret.age` and is encrypted with the current drive's
   key. If the backup contains a browser session, it is restored to
   `browser-session.age` and re-encrypted with the current drive's key as well.
   Older backups without a browser session import only the sign-in and leave the
   current browser session unchanged. The backup file itself is kept.
7. **Delete saved browser session.** Enter the current password, then confirm with `YES`.
   This removes `browser-session.age` and the legacy `browser-profile.age`, so the
   next browser launch asks you to sign in to the Qwen website again. The password,
   encryption key and Qwen CLI sign-in (`secret.age`) are kept. Use it when you
   want to sign out of the browser or reset a stale browser login.
8. **Exit.** Close the manager without changing anything.

The `qwen-secrets-backup-*.age` file is cross-platform: it is a standard age
encrypted file and can be decrypted on Windows, Linux or macOS with the password
used at export time. The official `age` tool can do it with
`age -d -o subscription_credentials.json qwen-secrets-backup-….age`. To import
through the manager, choose **6** in its menu and place the backup file (keep its
name) in the `4_secrets/` folder of the QWEN where you want to restore it. Other
folders are not scanned. New backups contain the saved Qwen CLI sign-in and,
when present, the portable browser session. Settings, `9_work/` and the legacy
browser profile are not included. Older backups remain readable and import only
the saved Qwen CLI sign-in.

At first launch, `2_cloud-start` or `1_browser-start` opens this manager
automatically. It asks you to create a password and an encrypted vault. Input is hidden and the password is
confirmed twice. **Remember it.** A forgotten password cannot be recovered: the
only option is to reset the vault and sign in to Qwen again.

## Security

The password is not written to the USB drive or sent over the internet. Only
encrypted data and the public key `key.pub` remain on the drive.
