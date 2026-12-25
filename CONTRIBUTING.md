# Contributing

Thanks for helping Portable Qwen Code. Issues and patches are accepted through GitVerse.

## Before changing code

- Check existing issues and keep each change focused.
- Do not use real secrets for testing. Never commit `secret.age`, `key.age`, `key.pub`, `browser-profile.age`, `subscription_credentials.json`, `9_work/`, downloaded binaries or caches.
- Use a separate copy of QWEN for destructive tests, restore tests and authorization experiments.
- Do not edit upstream Qwen Code, Chromium, age or llama.cpp binaries. Project behaviour belongs in our launchers and `8_system/`.

## Project conventions

- Keep Windows `.bat` files ASCII-only; localized text lives in `8_system/messages.tsv` and is printed through `say.mjs` or `say.ps1`.
- Add both `en` and `ru` variants when adding a message or user-facing documentation.
- The installer is shared by Windows, Linux and macOS. Check the other platforms when changing it.
- Fresh installs write directly to `<current folder>/QWEN`; staged transfer is kept for existing-install and restore paths.
- `8_system/lib/vendor/undici` is a pinned copy of undici `6.29.2`. Do not casually modify vendored files; update the whole pinned version together with its licence and tests.
- User secrets and `9_work/` must survive updates and backups. Never weaken these guarantees.

## Testing

At minimum run a syntax check for changed `.mjs` files and relevant PowerShell files. For installer changes test on a disposable target:

- fresh install without arguments from a writable folder;
- update of an existing installation;
- interrupt and verify that cache and incomplete new installation are cleaned;
- backup/restore when secret or data handling changes.

Report which systems were tested. If macOS or Linux was not tested live, say so in the pull request.

## Submitting changes

- Describe what changed and why.
- Include reproduction steps or expected behaviour.
- Mention user-visible changes so the README and release notes can be updated.
- By submitting a patch you confirm it is your work or compatible with the MIT licence.
