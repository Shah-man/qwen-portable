# Language / Язык

This folder switches the language of the portable Qwen project between English
and Russian.

## How to switch

Run the file for the language you want and for your operating system:

| Language | Windows | Linux | macOS |
|---|---|---|---|
| English | `English.bat` | `English.sh` | `English.command` |
| Русский | `Russian.bat` | `Russian.sh` | `Russian.command` |

The switch changes:

- launcher messages and prompts;
- the Qwen Code interface language and model reply language;
- the root README and README files in the project sections.

The new language applies to the next launch of Qwen Code, the browser, and the
offline assistant. The currently active language is stored in
`8_system/lang.conf`; no manual editing of that file is needed.

From a Unix terminal you can also run `sh 8_system/set-lang.sh en` or
`sh 8_system/set-lang.sh ru`.
