# Offline model and runtimes

This folder contains the data needed by the offline assistant. There is nothing
to launch here: use the scripts in `3_offline-start/`.

## Contents

- `models/Qwen3-1.7B-Q4_K_M.gguf` — local Qwen3-1.7B model in Q4_K_M format
  (about 1.1 GB). It runs on CPU and does not update itself.
- `bin/linux-x64/` — llama.cpp runtime for Linux x86_64.
- `bin/windows-x64/` — llama.cpp runtime and CPU libraries for Windows x64.
- `bin/macos-arm64/` — llama.cpp runtime and libraries for Apple Silicon.

All three runtimes are part of the same portable drive. Do not delete or rename
these files: `3_offline-start/` and `8_system/offline-chat.mjs` look for the model
and `llama-server` binary by name. Keep the folder intact when copying the drive
to another computer.
