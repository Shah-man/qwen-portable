#!/usr/bin/env node
// pq.mjs - short command-line entry point for Portable Qwen Code.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
let lang = 'en';
try {
    const m = /^LANG=(en|ru)$/m.exec(readFileSync(path.join(ROOT, '8_system', 'lang.conf'), 'utf8'));
    if (m) lang = m[1];
} catch {}
const li = argv.indexOf('--lang');
if (li >= 0 && (argv[li + 1] === 'en' || argv[li + 1] === 'ru')) lang = argv[li + 1];
const ru = lang === 'ru';
const HELP = ru ? [
    'Portable Qwen Code — справка',
    '',
    'Вызов справки:',
    '  ./pq help',
    '  В Windows cmd.exe: pq help',
    '',
    'Запуск:',
    '  ./pq cloud',
    '  ./pq browser',
    '  ./pq offline',
    '  ./pq secrets',
    '',
    'Секреты:',
    '  ./pq secrets view',
    '  ./pq secrets view-backup',
    '  ./pq secrets export',
    '  ./pq secrets import',
    '  ./pq secrets change-password',
    '  ./pq secrets delete',
    '  ./pq secrets reset',
    '',
    'Обновление и версия:',
    '  ./pq update',
    '  ./pq update --force',
    '  ./pq update --lang en',
    '  ./pq version',
    '  ./pq help',
    '',
    'Примеры команд для ручного ввода:',
    '  ./pq browser',
    '  ./pq secrets export',
    '  ./pq secrets view-backup',
    '  ./pq secrets reset',
    '',
    'Автоматическое обновление:',
    '  ./pq update --force --lang en',
] : [
    'Portable Qwen Code — help',
    '',
    'Getting help:',
    '  ./pq help',
    '  In Windows cmd.exe: pq help',
    '',
    'Launch:',
    '  ./pq cloud',
    '  ./pq browser',
    '  ./pq offline',
    '  ./pq secrets',
    '',
    'Secrets:',
    '  ./pq secrets view',
    '  ./pq secrets view-backup',
    '  ./pq secrets export',
    '  ./pq secrets import',
    '  ./pq secrets change-password',
    '  ./pq secrets delete',
    '  ./pq secrets reset',
    '',
    'Updates and version:',
    '  ./pq update',
    '  ./pq update --force',
    '  ./pq update --lang en',
    '  ./pq version',
    '  ./pq help',
    '',
    'Manual command examples:',
    '  ./pq browser',
    '  ./pq secrets export',
    '  ./pq secrets view-backup',
    '  ./pq secrets reset',
    '',
    'Unattended update:',
    '  ./pq update --force --lang en',
];

function showHelp() { console.log(HELP.join('\n')); }
function showVersion() {
    console.log('Portable Qwen Code');
    try {
        const file = path.join(ROOT, '8_system', 'bin', 'VERSIONS');
        const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
        console.log(lines.join('\n'));
    } catch { console.log('VERSIONS not found'); }
}

const command = argv[0] || 'help';
if (command === 'help' || command === '-h' || command === '--help') {
    showHelp();
} else if (command === 'version' || command === '--version') {
    showVersion();
} else {
    const names = { cloud: '2_cloud-start', browser: '1_browser-start', offline: '3_offline-start', secrets: '4_secrets' };
    const dir = names[command];
    if (!dir) {
        console.error((ru ? 'Неизвестная команда: ' : 'Unknown command: ') + command);
        console.error(ru ? 'Запустите pq help' : 'Run pq help');
        process.exitCode = 1;
    } else {
        const rest = argv.slice(1);
        let file, a;
        if (process.platform === 'win32') {
            file = process.env.ComSpec || 'cmd.exe';
            const bat = path.join(ROOT, dir, 'Windows.bat');
            // CALL accepts a quoted batch path even when it contains () and &.
            a = ['/d', '/c', 'call', bat, ...rest];
        } else if (process.platform === 'darwin') {
            file = '/bin/sh';
            a = [path.join(ROOT, dir, 'macOS.command'), ...rest];
        } else {
            file = '/bin/sh';
            a = [path.join(ROOT, dir, 'Linux.sh'), ...rest];
        }
        const r = spawnSync(file, a, { cwd: ROOT, stdio: 'inherit' });
        process.exitCode = r.status === null ? 1 : r.status;
    }
}
