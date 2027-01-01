# System files and runtimes

This is the service folder of the portable project. Do not launch the scripts
here directly for normal use: use `2_cloud-start/`, `3_offline-start/`,
`1_browser-start/`, or `6_language/`. Do not delete or edit files in this folder
unless you are changing the project itself.

## Important contents

| Item | Purpose |
|---|---|
| `start.sh` | Cloud launcher logic for Linux and macOS. |
| `offline-chat.mjs` | Fast local chat against the bundled llama.cpp server. |
| `offline-run.mjs` | Full Qwen Code CLI against the local server; not started by the standard launchers. |
| `check-model.mjs`, `update-client.mjs` | Model name and Qwen client updates on start. |
| `set-lang.sh`, `set-lang.mjs` | Switch language: config, Qwen settings, and generated READMEs. |
| `6_language` messages (`i18n.sh`, `i18n.mjs`, `messages.tsv`) | Shared English/Russian catalogue for launchers and Node scripts. |
| `win-launcher.mjs` | Shared Windows engine for every manual `.bat`: cloud/browser/offline, secrets, language, `pq`, backup menus, install/update/uninstall, isolated temp and crash cleanup. Uses bundled Node and needs no PowerShell or host utilities on an installed drive. |
| `lib/tar.mjs` | Pure Node ustar reader/writer for Windows secrets, encrypted backups, browser profile and transfer archives. No `tar.exe` required. |
| `say.mjs`, `say.ps1` | Localized messages for Windows launchers. New launchers use Node directly; `say.ps1` is retained only for legacy PowerShell helper paths. |
| `browser-open.sh`, `browser-open.ps1`, `cleanup-watch.ps1` | Unix browser launcher and retained legacy Windows helpers. Current Windows launchers implement the browser session bridge, age encryption and session watchdog in `win-launcher.mjs`. |
| `defaults/settings.json` | Starting Qwen configuration copied to a temporary QWEN_HOME on launch. |
| `lib/` | Shared Node helpers used by installer and launchers (`fetch`, proxy, unzip, age passphrase, pure Node tar and local Chromium DevTools session transfer). |
| `readme/en/`, `readme/ru/` | Source translations of the root `README_QWEN.md` and named section guides `README-<folder>.md` (for example, `README-secrets.md`). The language switcher generates the active files from them. The repository also has an English `README.md` landing page linking to the Russian version. The repository `docs/` screenshots belong to that landing page and are not installed into QWEN. |
| `bin/` | Bundled Qwen Code with Node and age binaries for Linux, Windows and macOS. |
| `browser/` | Portable Chromium; macOS is stored as `macos-arm64.tar.gz` to preserve its symlinks. |

## Secrets and private data

`secret.age`, `key.age`, `key.pub`, `browser-session.age` and the legacy
`browser-profile.age` belong to this drive. Never copy them into repositories,
chats, or public archives. The private key and login archive are encrypted with
the passphrase you entered at launch; the browser session and legacy profile are
encrypted with `key.pub`. Wipe/remove them only when you intend to reset access.
Keep backups of `9_work/` and encrypted secrets separately if needed.

When editing documentation, change both files under `8_system/readme/en/` and
`8_system/readme/ru/`, then run the language switcher for the language you use.
