#!/usr/bin/env node
// say.mjs - print one message from messages.tsv for a Windows .bat wrapper.
//   node say.mjs <key> [replacement for {0}, {1}, ...]
// The message catalogue and language selection are the same ones used by all
// other launchers. Keep .bat files ASCII-only so cmd.exe never decodes Cyrillic.
import { msg } from './i18n.mjs';

const [key, ...args] = process.argv.slice(2);
if (!key) {
    console.error('usage: node say.mjs <message-key> [args...]');
    process.exit(2);
}

process.stdout.write(msg(key, ...args) + '\n');
