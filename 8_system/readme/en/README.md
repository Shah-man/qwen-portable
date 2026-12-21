# Qwen-Portable

**Portable Qwen Code on a USB drive — zero install, zero traces on the host.**

Launcher interface in **English and Russian**. The model itself is multilingual: it replies in whatever language you write in.

Run the Qwen Code CLI on any Linux, Windows or macOS (Apple Silicon) computer straight from a flash drive. Nothing is installed on the host machine, and the sign-in data and portable browser cookies are stored encrypted on the drive.

---

## What is inside

| Folder | Purpose |
|---|---|
| `2_cloud-start/` | Qwen Code in the cloud (subscription login, full model power) |
| `3_offline-start/` | Local Qwen3-1.7B + llama.cpp — works with no internet and no password |
| `1_browser-start/` | Portable ungoogled-chromium for a zero-trace sign-in |
| `6_language/` | Launcher language switch: **English** / **Russian** |
| `5_setup/` | Installer and remover - update or delete this drive |
| `8_system/` | Scripts, binaries, encrypted secrets, settings |
| `9_work/` | Your projects — the default working directory |

Each launcher folder holds three files: `Linux.sh`, `macOS.command`, `Windows.bat`. Double-click the one for your OS.

## Quick start

### 1. Install with one command

If Node.js 20 or newer is already installed, the same command works on Windows
(PowerShell or cmd), Linux and macOS:

```text
npx -y @shah-man/qwen-portable@latest
```

The installer detects the operating system. On a repeated run it finds an existing
QWEN in the current folder or on connected drives, shows its version and path, and
offers to check and update it, reinstall everything from scratch, or exit. On the
first run it asks for the interface language and destination drive.

If Node.js is not installed yet, use one of the two fallback bootstraps in
`5_setup/bootstrap/`; they need only the built-in `curl` and `tar`:

```text
# Linux / macOS
curl -fsSL https://gitverse.ru/shah-man/qwen-portable/raw/master/5_setup/bootstrap/bootstrap.sh | sh -s -- /path/to/drive

# Windows PowerShell
irm https://gitverse.ru/shah-man/qwen-portable/raw/master/5_setup/bootstrap/bootstrap.ps1 | iex
```

The installer checks dependencies and free space. The finished portable build needs ~4 GB; a clean full rebuild through the cache needs ~9 GB free on the cache drive and ~7 GB at the target. It then downloads the official components:

- **Qwen Code CLI** — official standalone builds for all three platforms
- **age** — file encryption (FiloSottile/age releases, sha256-verified)
- **ungoogled-chromium** — portable builds, no Google services
- **Qwen3-1.7B GGUF + llama.cpp** — the offline helper kit

From a local repository checkout, for development or automation:

```
sh 5_setup/install-qwen-portable.sh /media/usb --lang en
```

Re-running it **updates** an existing folder; secrets and `9_work/` are never touched.

Run it from a terminal in that folder. On exFAT the executable bit is not stored, so if the shell refuses to run the file directly, prefix the command with sh.

### 2. Create your secrets (once, on Linux)

```
sh QWEN/8_system/init-secret.sh
```

This creates an age key pair protected by your password. You can import an existing Qwen login or sign in later with `/auth` — the login is saved back to the drive automatically on exit.

### 3. Run it on any computer

Open the drive, go into `2_cloud-start/` and double-click the file for your OS. A terminal window opens, you type your password once — Qwen Code starts in `9_work/`.

## Per-OS instructions

### Windows 10 / 11 (x64)

1. Open the drive in Explorer, enter `2_cloud-start\`.
2. Double-click **Windows.bat**. A console window opens — no installation, no prompts.
3. Type your password when asked. Qwen Code runs from the drive.
4. When finished, close the window normally or with the X button.

Notes:

- Requires Windows 10 1803+ (the built-in `tar.exe` and `curl.exe` are used).
- Sign-in: Windows ignores the browser hook, so Qwen prints the auth link in the console. Open `1_browser-start\Windows.bat` and paste the link there — cookies stay on the drive.
- Offline helper: `3_offline-start\Windows.bat`.
- If SmartScreen ever appears (only for files downloaded from the internet, not from a local drive): *More info → Run anyway*.

### macOS (Apple Silicon)

1. Open the drive in Finder, enter `2_cloud-start/`.
2. Double-click **macOS.command**. Terminal opens and asks for your password.
3. Follow the launcher prompts.

Notes:

- Apple Silicon only (arm64). Intel Macs are not supported.
- Sign-in links open in the portable browser automatically.
- Offline helper: `3_offline-start/macOS.command`.
- If Gatekeeper blocks the first launch: right-click the file → *Open*. If Finder claims the file is damaged, run once in Terminal:

```
xattr -dr com.apple.quarantine /Volumes/<drive>/QWEN
```

### Linux (x86_64, glibc)

1. Open the drive in your file manager, enter `2_cloud-start/`.
2. Double-click **Linux.sh**. Nautilus: right-click → *Run as a Program*. Dolphin: *Run*.
3. A terminal opens; if none is found, a notification shows the command to run manually.

Notes:

- Alpine/musl is not supported — glibc is required.
- Sign-in links open in the portable browser automatically.
- Offline helper: `3_offline-start/Linux.sh`.

## No internet? Use the offline helper

The cloud launcher checks connectivity first. If the network is down it **does not start the helper automatically** — it prints a hint and waits, because loading a local model can take a while and the window would look frozen.

Start it yourself from `3_offline-start/` (double-click the file for your OS). It runs a local **Qwen3-1.7B** through llama.cpp on CPU: no password, no secrets, no network.

The launchers start a lightweight terminal chat (`offline-chat.mjs`) with a short
system prompt: answers take 1–2 s even on a weak CPU. Commands: `exit`, `/clear`.
The folder also contains `offline-run.mjs`, the full Qwen Code CLI against the
local server with all tools available. It is not started by the standard
launchers; its first answer takes minutes on CPU because of the ~9300-token
agent prompt.

To return to the cloud: exit and start `2_cloud-start/` again with the network up.

Honest limits: 1.7B is a hint-giver, not an agent — check its commands yourself; speed depends on the CPU (~15–20 words/s on an N100).

## Data protection

Sign-in data, keys and the portable browser profile are stored encrypted on the
drive. They cannot be used without your password. A strong password is essential.
Files you save in `9_work/` are not encrypted: they are ordinary working projects.

## Languages

Two different things, deliberately kept apart:

| | Languages |
|---|---|
| **Launcher interface** (installer, messages, offline chat prompts) | English, Russian |
| **Model replies** | any language you write in |

Pick the interface language during installation, or change it later: open `6_language/` and double-click **English** or **Russian** (or the `.sh` / `.command` file on Linux / macOS). The choice is written to `8_system/lang.conf`; the README files switch immediately, and the new language applies to each launcher and to Qwen Code on the next start — no questions, no confirmations.

The offline model answers in the interface language by default and switches to whatever language you type in.

| System | English | Russian |
|---|---|---|
| Linux | `6_language/English.sh` | `6_language/Russian.sh` |
| macOS | `6_language/English.command` | `6_language/Russian.command` |
| Windows | `6_language/English.bat` | `6_language/Russian.bat` |

From a terminal: `sh 8_system/set-lang.sh en` or `sh 8_system/set-lang.sh ru`.

The switch also sets the Qwen Code interface language, the language of model
replies, and the language of the root README and the README files in the project
sections. The chat.qwen.ai website keeps its own language in your Qwen account
settings — change it there once if you need it different.

## About the "Extensions changed on disk" notice

On start Qwen Code may print one line:

    Extensions changed on disk. Run /reload-plugins to apply updates.

This is harmless and expected on a portable drive. The client compares file
timestamps, and exFAT stores them with a two-second granularity, so the check
reports a change even when nothing changed. No extensions are installed.

Ignore it, or type `/reload-plugins` once to clear the line. We deliberately do
not patch the official client to silence it: the only built-in way disables the
whole plugin watcher (`--bare` / `--safe-mode`), which would remove useful
functionality. Keeping the client untouched matters more than hiding one line.

## Updating

- **Client**: checked against GitHub releases on every start, sha256-verified, replaced atomically. Disable with `PC_QWEN_NO_UPDATE=1`.
- **Model name**: refreshed from the live model list (`check-model.mjs`).
- **Everything else**: open `QWEN/5_setup/` on the drive and run the installer for your OS — no path needed, it updates that folder in place. Only components whose version changed are fetched. Add `--force` to re-download everything.

Versions are recorded in `QWEN/8_system/bin/VERSIONS`.

## Uninstall

Nothing was installed on the host, so removing the folder is enough:

Open `QWEN/5_setup/` and run the remover for your OS (`sh uninstall-qwen-portable.sh`
on Linux/macOS, double-click `uninstall-qwen-portable.bat` on Windows). It finds
the folder itself.

It offers to back up your encrypted secrets and `9_work/` first, then asks for an explicit `YES`. On Windows double-click `uninstall-qwen-portable.bat`.

## Requirements

| Platform | Notes |
|---|---|
| Linux x86_64 | glibc 2.34 or newer (Alpine/musl not supported) |
| Windows 10 1803+ / 11 x64 | ARM64 works through x64 emulation |
| macOS arm64 | Apple Silicon only |
| Drive | ~4 GB for the finished build; for archive rebuilds ~9 GB free on the cache drive and ~7 GB at the target; exFAT recommended for cross-platform use |
| Account | Qwen subscription (sign in with `/auth`) |

## License

MIT License. Copyright (c) 2026 shah-man.

Qwen Code, llama.cpp, age and ungoogled-chromium are downloaded from their official sources and remain under their own licences.
