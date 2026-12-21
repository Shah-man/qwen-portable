// i18n.mjs - message catalogue for the Node scripts (same messages.tsv as sh).
//   import { msg, LANG, OUTPUT_LANGUAGE } from './i18n.mjs';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));

export const LANG = (() => {
    const f = path.join(DIR, 'lang.conf');
    if (!existsSync(f)) return 'en';
    const m = /^LANG=(en|ru)$/m.exec(readFileSync(f, 'utf8'));
    return m ? m[1] : 'en';
})();

const TABLE = (() => {
    const t = new Map();
    const f = path.join(DIR, 'messages.tsv');
    if (!existsSync(f)) return t;
    for (const line of readFileSync(f, 'utf8').split('\n')) {
        if (!line) continue;
        const i = line.indexOf('\t'), j = line.indexOf('\t', i + 1);
        if (i < 0 || j < 0) continue;
        t.set(line.slice(0, i) + '\u0000' + line.slice(i + 1, j), line.slice(j + 1));
    }
    return t;
})();

// The installer picks the language before any lang.conf exists on a new drive,
// so it can override the detected one. Everything else keeps using LANG.
let cur = LANG;
export function useLang(l) { if (l === 'en' || l === 'ru') cur = l; }
export function msg(key, ...args) {
    let s = TABLE.get(key + '\u0000' + cur) ?? TABLE.get(key + '\u0000en') ?? key;
    s = s.replace(/\\n/g, '\n');
    args.forEach((a, i) => { s = s.split('{' + i + '}').join(String(a)); });
    return s;
}

export const OUTPUT_LANGUAGE = LANG === 'ru' ? 'russian' : 'english';