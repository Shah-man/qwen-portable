#!/usr/bin/env node
// set-lang.mjs - apply en|ru to lang.conf, the Qwen client settings and READMEs.
// Called through 8_system/set-lang.sh (Linux/macOS) or 6_language\*.bat (Windows).
import {
    existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync,
    statSync, writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SYSTEM = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SYSTEM, '..');
const READMES = path.join(SYSTEM, 'readme');
const LANGS = ['en', 'ru'];
const OUTPUT = { en: 'english', ru: 'russian' };
const LANG = process.argv[2];

function targetRelFor(rel, lang) {
    // QWEN keeps one root README: README_QWEN.md, in the selected language.
    // The repository additionally has an English README.md landing page.
    if (rel === 'README.md') return 'README_QWEN.md';
    return rel;
}

if (process.argv.length !== 3 || !LANGS.includes(LANG)) {
    console.error('usage: node set-lang.mjs en|ru');
    process.exit(2);
}

function listFiles(dir, prefix = '') {
    const files = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const rel = prefix ? prefix + '/' + entry.name : entry.name;
        if (entry.isDirectory()) files.push(...listFiles(path.join(dir, entry.name), rel));
        else if (entry.isFile()) files.push(rel);
    }
    return files.sort();
}

function readTemplates() {
    const all = {};
    for (const lang of LANGS) {
        const dir = path.join(READMES, lang);
        if (!existsSync(dir)) throw new Error('README translation folder is missing: ' + dir);
        all[lang] = new Map(listFiles(dir).map((rel) => [rel, readFileSync(path.join(dir, ...rel.split('/')))]));
    }
    const en = [...all.en.keys()];
    const ru = [...all.ru.keys()];
    if (en.join('\n') !== ru.join('\n')) {
        throw new Error('README translations do not match each other');
    }
    for (const rel of en) {
        const parts = rel.split('/');
        const base = parts[parts.length - 1];
        const folder = parts.length > 1 ? parts[parts.length - 2].replace(/^\d+_/, '') : '';
        const expected = parts.length === 1 ? 'README.md' : 'README-' + folder + '.md';
        if (base !== expected) {
            throw new Error('README template name must be ' + expected + ': ' + rel);
        }
        for (const lang of LANGS) {
            const target = path.resolve(ROOT, ...targetRelFor(rel, lang).split('/'));
            if (!target.startsWith(ROOT + path.sep)) {
                throw new Error('README target is outside QWEN: ' + rel);
            }
        }
    }
    return all[LANG];
}

function writeAtomic(file, data) {
    mkdirSync(path.dirname(file), { recursive: true });
    const temp = file + '.part';
    writeFileSync(temp, data);
    try {
        renameSync(temp, file);
    } catch (error) {
        rmSync(temp, { force: true });
        throw error;
    }
}

function main() {
    // Validate every input and build the complete plan before touching the drive.
    const templates = readTemplates();
    const operations = [
        { file: path.join(SYSTEM, 'lang.conf'), data: `LANG=${LANG}\n` },
    ];

    const settingsFile = path.join(SYSTEM, 'defaults', 'settings.json');
    if (existsSync(settingsFile)) {
        if (!statSync(settingsFile).isFile()) throw new Error('settings.json is not a file');
        const settings = JSON.parse(readFileSync(settingsFile, 'utf8').replace(/^\uFEFF/, ''));
        if (!settings.general || typeof settings.general !== 'object' || Array.isArray(settings.general)) {
            settings.general = {};
        }
        settings.general.language = LANG;
        settings.general.outputLanguage = OUTPUT[LANG];
        operations.push({ file: settingsFile, data: JSON.stringify(settings, null, 2) + '\n' });
    }

    for (const [rel, data] of templates) {
        const targetRel = targetRelFor(rel, LANG);
        operations.push({ file: path.join(ROOT, ...targetRel.split('/')), data });
    }

    const previous = operations.map(({ file }) => {
        if (!existsSync(file)) return null;
        if (!statSync(file).isFile()) throw new Error('Target is not a file: ' + file);
        return readFileSync(file);
    });

    try {
        for (const { file, data } of operations) writeAtomic(file, data);
    } catch (error) {
        // Keep the drive in its old language if any write fails.
        operations.forEach(({ file }, i) => {
            try {
                if (previous[i] === null) rmSync(file, { force: true });
                else writeAtomic(file, previous[i]);
            } catch { /* report the original failure below */ }
        });
        throw error;
    }

    // Migration from the old identical README.md names in every subfolder.
    // Only remove the legacy file after every new named README was written.
    for (const rel of templates.keys()) {
        const parts = rel.split('/');
        if (parts.length === 1) continue;
        const old = path.join(ROOT, ...parts.slice(0, -1), 'README.md');
        try { rmSync(old, { force: true }); } catch { /* best-effort cleanup */ }
    }

    console.log(LANG === 'ru'
        ? 'Язык: Русский — изменения применятся при следующем запуске.'
        : 'Language: English — changes apply on the next start.');
}

try {
    main();
} catch (error) {
    console.error('Language switch failed: ' + (error && error.message ? error.message : error));
    process.exit(1);
}
