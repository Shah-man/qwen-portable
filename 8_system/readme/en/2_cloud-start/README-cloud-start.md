# Cloud launch

This folder starts Qwen Code with the Qwen subscription in the cloud. It is the
normal mode when the computer has an internet connection.

## How to launch

- **Windows:** double-click `Windows.bat`. Enter the passphrase for the local
  `age` key when prompted. The launcher checks for a client update and starts
  Qwen Code in `9_work/`. When authorization is needed, the portable browser
  opens automatically; sign in there. Do not close the Qwen window until you
  finish.
- **Linux:** run `Linux.sh` from the file manager or with
  `sh 2_cloud-start/Linux.sh`.
- **macOS:** double-click `macOS.command` in Finder.

If there is no internet connection, the launcher prints a hint and stops. Start
`3_offline-start/` manually to use the local model. If the encrypted vault has not
been created yet, the first launch offers to create a password. After signing in
to Qwen, the saved data stays on the drive.
