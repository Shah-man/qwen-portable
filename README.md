# Portable Qwen Code

![Windows | Linux | macOS](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-0078D4?style=flat-square)
![Version](https://img.shields.io/github/v/release/Shah-man/qwen-portable?style=flat-square&label=version)
![Downloads](https://img.shields.io/github/downloads/Shah-man/qwen-portable/total?style=flat-square&label=downloads)
![License: MIT](https://img.shields.io/badge/license-MIT-16A34A?style=flat-square)
![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white)

**Portable Qwen Code is a portable AI agent on a USB drive for system administrators.** One drive carries two assistants: the main one is powerful cloud Qwen, available in the Qwen Code terminal or directly in the browser, and a secondary offline assistant, Qwen3-1.7B, that works without the internet.

**The interface, installer and documentation are bilingual: English and Russian.** The model replies in the language you write to it.

**Qwen Code in the terminal** requires a Qwen subscription. The minimum is **Qwen Plus** — a plan that explicitly includes “Qwen Code in the terminal”. **Qwen in the browser can be used for free, without a subscription**: just launch the portable Chromium from the drive and sign in to your account. The offline assistant is also free — no internet, account or subscription required.

---

## Contents

- [What it can do](#what-it-can-do)
- [Supported operating systems](#supported-operating-systems)
- [Installation](#installation)
- [Short pq commands](#short-pq-commands)
- [Cloud and offline modes](#cloud-and-offline-modes)
- [Interface language](#interface-language)
- [Updating](#updating)
- [Secret management](#secret-management)
- [Data and security](#data-and-security)
- [Uninstall and restore](#uninstall-and-restore)
- [License](#license)

## What it can do

Portable Qwen Code is made for an administrator who needs a working AI tool at hand: on their own machine, on a server, on a business trip or on another Windows, Linux or macOS computer.

One drive contains:

- **Qwen Code CLI** — a powerful cloud agent for projects, commands, files and diagnostics.
- **Offline assistant Qwen3-1.7B** on CPU via llama.cpp — a lightweight local chat for reminders when there is no internet.
- **Qwen directly in the browser, including for free** — portable ungoogled-chromium lets you use regular Qwen on the website under your account without a terminal or subscription. The entire conversation history is stored in your Qwen account: later you can open it in any other browser, refresh your memory or continue from the same place. The browser profile is temporary; the sign-in (cookies and site storage) is stored encrypted on the drive.
- **Encrypted secrets and browser session** — stored encrypted on the drive.
- **Working folder `9_work/`** — projects and results that travel with the drive.
- **Maintenance tools** — component installation and updates, a language switcher, and removal with a backup.

No services or drivers are installed on the host computer, and nothing is written to the system registry. The entire build is carried in the `QWEN/` folder.

Every folder with launchers and tools has its own named README with a short reminder of what its files are for and how to start them — for example, `README-secrets.md` in `4_secrets/`. The name tells you where the file came from even when you open it separately. If you forget what to press or how to do something, open the README next to it — it is always at hand.

## Supported operating systems

One drive contains components for every supported platform. On a given computer, only the files for its operating system are launched.

| OS | Architecture | Requirements | Launch |
|---|---|---|---|
| **Windows 10 / 11 / WinPE** | x64 | Windows 10 **1803 or newer**, Windows 11 and CMD-only Windows PE admin images. Installed launchers use the bundled Node.js and need no PowerShell, curl, tar or other host utilities. On Windows ARM64, x64 applications can run through emulation; there is no native ARM64 build. | `2_cloud-start\Windows.bat`, `3_offline-start\Windows.bat`, `1_browser-start\Windows.bat` |
| **Linux** | x86_64 | Linux kernel and **glibc 2.34 or newer**. Alpine/musl, 32-bit systems and ARM are not supported. | `2_cloud-start/Linux.sh`, `3_offline-start/Linux.sh`, `1_browser-start/Linux.sh` |
| **macOS** | Apple Silicon (arm64) | Apple Silicon Macs only. Intel Macs (x86_64) are not supported. | `2_cloud-start/macOS.command`, `3_offline-start/macOS.command`, `1_browser-start/macOS.command` |

### Windows launchers: cmd.exe, PowerShell and WinPE

All manual Windows `.bat` files (cloud, browser, offline, secrets, both language
switchers, `pq`, backup/restore, install/update and uninstall) use one shared
Node engine. The bundled `node.exe` is enough: double-clicking in Explorer,
running from `cmd.exe` or PowerShell, and working from a CMD-only Windows PE
admin image follow the same path and provide the same features. PowerShell,
`curl.exe`, `tar.exe`, `forfiles`, `fc`, `xcopy` and `robocopy` are not required
for the installed portable drive. Tar packing/unpacking, network checks,
credential comparison and file cleanup run in Node.

The cold source-checkout bootstrap on ordinary full Windows can still use
Microsoft PowerShell to download the first Node runtime when the source has no
bundled Node yet. That bootstrap is not used by an installed QWEN drive.

Cloud Qwen starts with the unmodified factory interface of Qwen Code. The offline
helper ships its own Microsoft Visual C++ Runtime DLLs next to `llama-server.exe`
and does not rely on the host runtime. The browser Qwen session (cookies and site
localStorage) is stored encrypted in `8_system/browser-session.age` and is
transferred between Windows, WinPE, Linux and macOS through Chromium's local
DevTools interface (on Windows, without Windows DPAPI). The temporary browser
profile is deleted on exit. On Windows the old `browser-profile.age` is used only
for the first sign-in migration on the same Windows account and is never changed;
on Linux and macOS it is still maintained as a compatibility profile.

In addition to Windows and macOS, **Linux x86_64 with glibc 2.34+** is supported, including:

- **ALT Linux** — current releases with glibc 2.34 or newer;
- Ubuntu 22.04 and newer, Debian 12 and newer, Linux Mint 21 and newer, Pop!_OS 22.04 and newer, Kali Linux;
- Fedora 35 and newer, RHEL 9, Rocky Linux 9, AlmaLinux 9, Oracle Linux 9, CentOS Stream 9;
- openSUSE Tumbleweed and Leap with glibc 2.34 or newer;
- Arch Linux, Manjaro, EndeavourOS, Garuda Linux;
- other modern x86_64 distributions with glibc 2.34 or newer.

### Drive and free space

| Purpose | Space |
|---|---:|
| Finished installation | approximately **3–4 GB**; the exact size depends on component versions |

Almost any file system supported by your OS will do: **exFAT, NTFS, FAT32, ext4, APFS** and others.

**exFAT is especially convenient when the same drive is used on Windows, Linux and macOS computers** — all three systems can read and write it. If you do not use macOS, exFAT is not required: NTFS or ext4 work on Windows and Linux, and if you work only with Windows, other familiar formats are fine too. FAT32 also works: the largest file in the build is the model, which is below the 4 GB FAT32 file-size limit.

## Installation

```sh
npx -y https://github.com/Shah-man/qwen-portable/releases/latest/download/qwen-portable.tgz
```

Installation requires Node.js 20 or newer. If it is not installed, use the bootstrap scripts in `5_setup/bootstrap/` — see [README-bootstrap.md](5_setup/bootstrap/README-bootstrap.md).

### If QWEN is already installed

The installer searches for an existing portable QWEN in the current folder, its parents and the roots of connected drives (for example, `D:\QWEN`). It does not scan the whole disk recursively. If one installation is found, it offers to update it; if several are found, it lets you choose. A globally installed Qwen Code CLI is not touched — only our portable QWEN structure is checked.

You will see the installed version and path, followed by a menu:

```text
Existing QWEN found.
    Qwen Code: v0.31.1
    Path: E:\QWEN

Mode:
    1) Check and update the existing installation  (recommended)
    2) Reinstall everything from scratch
    3) Exit
```

- **1 — check and update.** Only new, missing or damaged components are downloaded and installed. If everything is already current, nothing changes.
- **2 — reinstall everything from scratch.** A full build of all components from scratch. Use it to fix errors or replace damaged files.
- **3 — exit.** Nothing changes.

If several installations are found, a list with paths and versions appears first. If the `QWEN` folder is damaged or is not our build at all, the installer warns you and asks for separate confirmation.

### If QWEN is not installed yet

The installer asks you to choose the interface language and the drive. Then, for a new installation, it asks how to transfer the build:

- **via archive** — the whole build is prepared in a temporary cache and transferred as one archive; convenient for slow drives;
- **directly** — components are written straight to the drive; requires less free space.

After installation, the `QWEN/` folder contains launchers for all three operating systems and the working folder `9_work/`.

### First launch and password

On the first launch of the cloud agent or the portable browser, QWEN asks you to set up data protection. You invent a password and enter it twice; input is hidden. **Be sure to remember this password.** It is not stored anywhere, and it cannot be recovered.

Without the password, the saved login is unavailable. If you forget the password, the old encrypted data cannot be recovered: you can reset it through secret management, create a new password and sign in to Qwen again. The `9_work/` folder is preserved.

## Short pq commands

Open a terminal in the QWEN root and run:

```text
./pq help
```

The command works from the drive in PowerShell, Linux and macOS. In `cmd.exe`, use `pq help` or `.\pq help`. The help shows launch, secret management, backup, update and version commands, plus examples for manual input.

`./pq backup` (in `cmd.exe` — `pq backup`) opens a menu for creating a backup or restoring from one.

The backup is created next to QWEN, outside its folder, so it survives removal of QWEN.

To launch without a terminal, use the launchers in `5_setup/backup`: `backup-Windows.bat` for Windows, `backup-Linux.sh` for Linux and `backup-macOS.command` for macOS. They open the same menu.

## Cloud and offline modes

### Qwen Code in the cloud

The launcher in `2_cloud-start/` starts the official Qwen Code CLI. It needs the internet and a Qwen subscription. The agent can work with files, commands and projects in `9_work/`. When authorization is needed, the portable browser opens automatically on all three systems. Keep the Qwen window open until you finish. Reasoning effort defaults to `low`; change it for the current launch with `/effort medium`, `/effort high` and similar values.

![Qwen Code CLI in the terminal](docs/QWEN-cli.png)

*Qwen Code CLI in the terminal*

If there is no internet, the cloud launcher suggests starting the offline assistant manually from `3_offline-start/`.

### Qwen directly in the browser

The portable Chromium installed on the drive can be launched from `1_browser-start/` to use regular Qwen in the web interface under your account — without a terminal, without the Qwen Code CLI and **without a subscription**. A free Qwen account is enough. This is convenient when you need a familiar chat rather than a command-line agent, or when you do not have Qwen Plus.

![Qwen in the portable browser](docs/QWEN-browser.png)

*Qwen in the portable browser*

Questions and answers are saved in your Qwen account history. Later you can open Qwen in any other browser on another computer, sign in to the same account and return to earlier discussions: read them again, recall details or reuse the results. The portable browser stores cookies and the sign-in profile encrypted on the drive, even if you use free Qwen without a subscription. The conversation history remains in your account on Qwen’s side. Keep that in mind if you discuss confidential data.

### Offline assistant

The launchers in `3_offline-start/` start a local chat with **Qwen3-1.7B** via llama.cpp on CPU. It is a lightweight auxiliary assistant with no internet, password or account. Chat commands: `exit` and `/clear`.

![Qwen3-1.7B offline assistant](docs/QWEN-offline.png)

*Qwen3-1.7B offline assistant*

It works immediately, without downloading anything from the network. Response speed depends on the CPU: on a modern CPU answers arrive quickly, on a weak one they can take longer. The 1.7B model is a hint-giver, not a full autonomous administrator: check its answers and commands.

## Interface language

The language is chosen during the first installation. Later it can be changed in the `6_language/` folder by launching **English** or **Russian** for your OS. The choice applies on the next start and changes the language of launchers, messages, Qwen Code in the terminal and documentation. The model replies in the language you write in.

## Updating

Open the `QWEN/5_setup/` folder on the drive and run the installer for your OS:

- **Windows:** double-click `install-qwen-portable.bat`;
- **Linux / macOS:** run `sh QWEN/5_setup/install-qwen-portable.sh`.

No path is needed: the installer detects the QWEN folder it was started from. In the menu, choose **“Check and update the existing installation”**.

During an update, the following are checked and, when needed, updated:

- **Qwen Code CLI** — the latest official version together with its bundled Node.js;
- **age** — the latest release;
- **Chromium** — current builds for Linux, Windows and macOS;
- **llama.cpp** — the newest full CPU release;
- **Qwen3-1.7B model** — verified against the SHA-256 checksum of the current file.

In addition, Qwen Code checks for client updates on every launch. Installed component versions are recorded in a small text file, `QWEN/8_system/bin/VERSIONS`. It does not grow from launch to launch: the version table is simply overwritten with current values and takes a few kilobytes.

To check the installed version, run `./pq version` (or `pq version` in Windows `cmd.exe`). It prints the Portable Qwen Code version, stored in `QWEN/package.json`, together with the installed component versions. The installer also prints the Portable Qwen Code version at the end of an update.

The version badge at the top of this README shows the latest published package version, not the version installed on a particular drive. Use `./pq version` to see the installed version.

During installation and restore, components are taken from their current sources, not from outdated copies. Downloaded files are checksum-verified, and a successfully finished temporary cache is removed from disk.

External components are updated from their current sources; for development changes, a fresh repository checkout is still needed. During an update the installer also checks GitHub Releases for a newer Portable Qwen Code shell and, if available, updates the wrapper, launchers and documentation. The version is printed at the end.

## Secret management

To change the password, view the saved login, back up the login or restore it, use the secret manager in `4_secrets/`:

- **Windows:** run `4_secrets\Windows.bat`;
- **Linux:** run `sh 4_secrets/Linux.sh`;
- **macOS:** run `4_secrets/macOS.command`.

Detailed instructions are next to the launch files — in [4_secrets/README-secrets.md](4_secrets/README-secrets.md).

Login backups are saved automatically in `4_secrets/`. To import a saved login, the backup file must also be in that folder.

## Data and security

| Data | Location |
|---|---|
| Qwen sign-in | `8_system/secret.age`, password-encrypted with age |
| Login keys and settings | `8_system/key.age`, `8_system/key.pub`, local configuration |
| Qwen browser session (cookies and localStorage) | Encrypted in `8_system/browser-session.age`; the old profile stays in `8_system/browser-profile.age` |
| Projects and results | `9_work/` on the drive |
| Downloaded components | `8_system/bin/`, `8_system/browser/`, `7_offline/` |

On your drive, logins, keys and the browser session are stored only in encrypted form. They cannot be used without your password, so losing the drive itself does not mean losing the account. A strong password and a backup of the encrypted data protect you from unnecessary worry.

On Windows, every launcher keeps its session data on the drive under `9_work\tmp\pc-*`: TEMP/TMP, config, Node compile cache, decrypted credentials while running, and temporary browser profiles never go to the host profile or RAM disk. Normal exit deletes that session; a small Node watcher removes it if the console is closed abnormally. Nothing is installed on the host, no service or scheduled task is created, and the saved sign-in/browser session are written back only in encrypted form.

Files in `9_work/` are not encrypted while QWEN is installed: they are ordinary working projects you can save or move. When you remove QWEN with the standard remover and choose a backup, they are packed into an encrypted `9_work.tar.age` under your existing password; the backup cannot be opened without it.

## Uninstall and restore

The installation is portable, so removal means deleting the `QWEN/` folder. To avoid losing projects and login, use the standard remover:

- **Windows:** double-click `5_setup\uninstall-qwen-portable.bat` or run it from a terminal.
- **Linux / macOS:** run `sh QWEN/5_setup/uninstall-qwen-portable.sh`.

Before removal, the remover verifies the password, offers to create an encrypted backup next to QWEN and asks for `YES` / `ДА` confirmation. The backup contains the secrets and the encrypted project archive `9_work.tar.age`. The password is mandatory: without it the projects cannot be restored, and resetting the password later does not unlock old backups. Close Qwen and the browser before removal.

To restore, run `backup-Linux.sh`, `backup-macOS.command` or `backup-Windows.bat` in the backup folder. The launcher opens the restore menu; only the old password is required.

If QWEN is already installed, restore offers two choices: restore the secrets and `9_work/` into the current QWEN, or reinstall QWEN with imported data (the current folder is renamed first). If QWEN is absent, the installer creates it and restores the data automatically.

The same backup can be created without removing QWEN: `./pq backup` (in `cmd.exe` — `pq backup`).

## License

[MIT License](LICENSE). Copyright (c) 2026 shah-man.

Qwen Code, Node.js, llama.cpp, age, ungoogled-chromium and the Qwen model are separate projects and are distributed under their own licences. Portable Qwen Code is not affiliated with their rights holders.

---

[Русская версия](README_QWEN.md)
