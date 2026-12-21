# Portable browser

This folder opens the bundled ungoogled-chromium for signing in to Qwen without
using the computer's main browser. The browser and its temporary profile stay on
the drive or in temporary storage; the profile is saved encrypted to
`8_system/browser-profile.age` when the browser closes.

## How to open

- **Windows:** run `Windows.bat`. Windows does not pass Qwen's sign-in link to the
  browser automatically. Start cloud Qwen first, copy the sign-in link from its
  console, run `Windows.bat`, and paste the link into the address bar of the
  opened portable browser.
- **Linux:** run `Linux.sh`. When cloud Qwen opens a sign-in link, this browser is
  started automatically.
- **macOS:** run `macOS.command`. When cloud Qwen opens a sign-in link, this browser
  is started automatically.

The first launch may ask for the passphrase that unlocks the encrypted browser
profile. It is the local key passphrase created for this drive, not a separate
website password. After signing in, close the browser normally and wait for the
terminal to finish saving the profile before removing the drive.

Do not delete `8_system/browser-profile.age`: it contains the saved sign-in cookies
encrypted with the drive's public key.
