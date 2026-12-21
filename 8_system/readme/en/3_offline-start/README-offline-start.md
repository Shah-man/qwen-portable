# Offline launch

This folder starts the local offline assistant: Qwen3-1.7B through llama.cpp on
the computer's CPU. No internet connection, account, or passphrase is needed.
The cloud launcher does not start this mode automatically; start it yourself.

## How to launch

- **Windows:** double-click `Windows.bat`.
- **Linux:** run `Linux.sh` (or `sh 3_offline-start/Linux.sh`).
- **macOS:** double-click `macOS.command`.

The bundled server loads the model from `7_offline/models/` and listens only on
`127.0.0.1`; the first start can take a while on a slow CPU. The launchers open
the lightweight terminal chat (`8_system/offline-chat.mjs`). Type a message and
press Enter. Commands:

- `exit`, `quit` or `q` — leave the chat (Ctrl+C also works);
- `/clear` — clear the dialogue history.

Answers usually take a few seconds; speed depends on the CPU. The small model is
a hint-giver, not a reliable agent: check commands before running them. The
heavyweight full-agent mode (`8_system/offline-run.mjs`) is present but is not
started by these launchers. To return to cloud Qwen, exit and run `2_cloud-start/`
with the network connected.
