# Security Policy

## Supported versions

Security fixes are provided for the latest published release of Portable Qwen Code. Please reproduce a report on the latest `master` or release when possible.

## Reporting a vulnerability

Do not publish passwords, tokens, private keys, encrypted user data or working exploit details in a public issue.

Report vulnerabilities privately through GitHub Security Advisories (Security tab → Report a vulnerability), or contact the maintainer (`shah-man`) privately through GitHub. Include:

- affected release or commit;
- operating system and version;
- steps to reproduce;
- expected and actual behaviour;
- possible impact.

Never attach real `secret.age`, `key.age`, `browser-profile.age`, `subscription_credentials.json`, `9_work/` contents or other personal data. Use a synthetic copy with dummy passwords and tokens.

## Scope

This repository covers the portable launchers, installer, update and backup tools, secret handling and browser integration. Vulnerabilities in upstream Qwen Code, Chromium, age, llama.cpp or their servers should also be reported to the respective upstream project.

## Disclosure

Please allow time to investigate and prepare a fix before public disclosure. Confirmed reports will be acknowledged and documented in the release notes when a fix is available.
