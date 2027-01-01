# Portable browser

This folder opens the bundled ungoogled-chromium for signing in to Qwen without
using the computer's main browser. On Windows, Linux and macOS the browser uses a
temporary profile and saves the Qwen session (cookies and site localStorage)
encrypted to `8_system/browser-session.age`. Windows no longer rewrites the old
full profile; Linux and macOS continue to maintain `8_system/browser-profile.age`
as a compatibility profile as well.

On Windows the launcher console shows the browser title, password prompt, sign-in
status, save status and errors. It stays open while the browser is open and can
be minimized. Closing the browser saves the Qwen session to the drive and deletes
the temporary profile; wait for the launcher to finish before removing the drive.

## How to open

- **Windows:** run `Windows.bat`. You can also start cloud Qwen: when it needs
  authorization, the launcher opens this portable browser automatically with
  the sign-in link.
- **Linux:** run `Linux.sh`. When cloud Qwen opens a sign-in link, this browser is
  started automatically.
- **macOS:** run `macOS.command`. When cloud Qwen opens a sign-in link, this browser
  is started automatically.

The first launch may ask for the passphrase that unlocks the encrypted browser
session (Windows) or profile (Linux/macOS). It is the local key passphrase created
for this drive, not a separate website password. On Windows, the first launch on
the same Windows account also imports the sign-in from the existing
`8_system/browser-profile.age`; that old file is not changed. After signing in,
close the browser normally and wait for the terminal to finish saving before
removing the drive.

Do not delete `8_system/browser-session.age` (Windows) or
`8_system/browser-profile.age` (Linux/macOS and the one-time Windows migration):
they contain the saved sign-in encrypted with the drive's public key.
