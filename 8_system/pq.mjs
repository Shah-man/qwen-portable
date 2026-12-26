#!/usr/bin/env node
// pq.mjs - short command-line entry point for Portable Qwen Code.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { createBackup, isBackupDir } from './qwen-backup.mjs';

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
function portableVersion() {
    try {
        const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
        return typeof pkg.version === 'string' ? pkg.version : '';
    } catch { return ''; }
}
const PORTABLE_VERSION = portableVersion();
const PORTABLE_LABEL = PORTABLE_VERSION ? ' v' + PORTABLE_VERSION : '';
const HELP = ru ? [
    'Portable Qwen Code' + PORTABLE_LABEL + ' — справка',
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
    'Резервная копия:',
    '  ./pq backup',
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
    'Portable Qwen Code' + PORTABLE_LABEL + ' — help',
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
    'Backup:',
    '  ./pq backup',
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
    console.log('Portable Qwen Code' + PORTABLE_LABEL);
    try {
        const file = path.join(ROOT, '8_system', 'bin', 'VERSIONS');
        const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
        console.log(lines.join('\n'));
    } catch { console.log('VERSIONS not found'); }
}

function pad2(n) { return String(n).padStart(2, '0'); }

function backupDirPath() {
    const parent = path.dirname(ROOT);
    const base = path.basename(ROOT);
    const now = new Date();
    const stamp = now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate()) +
        '-' + pad2(now.getHours()) + pad2(now.getMinutes()) + pad2(now.getSeconds());
    const prefix = path.join(parent, base + '-backup-' + stamp);
    let candidate = prefix;
    for (let i = 1; existsSync(candidate); i++) candidate = prefix + '-' + i;
    return candidate;
}

async function ask(prompt) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
        return (await rl.question(prompt)).trim();
    } finally {
        rl.close();
    }
}

function listBackups() {
    const parent = path.dirname(ROOT);
    try {
        return readdirSync(parent, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => path.join(parent, entry.name))
            .filter((dir) => isBackupDir(dir))
            .sort();
    } catch {
        return [];
    }
}

function restoreLauncher(backupDir) {
    const names = process.platform === 'win32'
        ? ['backup-Windows.bat', 'restore-Windows.bat']
        : process.platform === 'darwin'
            ? ['backup-macOS.command', 'restore-macOS.command']
            : ['backup-Linux.sh', 'restore-Linux.sh'];
    for (const name of names) {
        const file = path.join(backupDir, name);
        if (!existsSync(file)) continue;
        return process.platform === 'win32'
            ? { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/c', 'call', file] }
            : { file: '/bin/sh', args: [file] };
    }
    return null;
}

async function createBackupNow() {
    const sys = path.join(ROOT, '8_system');
    if (!existsSync(path.join(sys, 'key.age')) || !existsSync(path.join(sys, 'key.pub'))) {
        console.error(ru
            ? 'Нет key.age/key.pub: сначала настройте пароль и вход.'
            : 'key.age/key.pub is missing: set up the password and login first.');
        return 3;
    }
    const backup = backupDirPath();
    console.log(ru
        ? 'Создание зашифрованной резервной копии Portable Qwen Code' + PORTABLE_LABEL + ': ' + backup
        : 'Creating an encrypted backup of Portable Qwen Code' + PORTABLE_LABEL + ': ' + backup);
    console.log(ru
        ? 'Закройте Qwen перед копированием. Сейчас будет запрошен пароль.'
        : 'Close Qwen before copying. You will be asked for the password now.');
    const rc = await createBackup(ROOT, backup);
    if (rc === 0) {
        console.log(ru ? 'Резервная копия: ' + backup : 'Backup: ' + backup);
    } else if (rc === 2) {
        console.error(ru ? 'Неверный пароль. Резервная копия не создана.' : 'Wrong password. The backup was not created.');
    } else if (rc === 3) {
        console.error(ru ? 'Нет key.age/key.pub: сначала настройте пароль и вход.' : 'key.age/key.pub is missing: set up the password and login first.');
    } else {
        console.error(ru ? 'Не удалось создать резервную копию.' : 'Could not create the backup.');
    }
    return rc;
}

async function restoreFromBackupMenu() {
    const backups = listBackups();
    if (!backups.length) {
        console.log(ru ? 'Резервные копии рядом с QWEN не найдены.' : 'No backups found next to QWEN.');
        return 1;
    }
    console.log(ru ? 'Выберите резервную копию:' : 'Choose a backup:');
    backups.forEach((dir, i) => console.log(`  ${i + 1}) ${path.basename(dir)}`));
    const answer = await ask(ru ? '  > ' : '  > ');
    const index = Number(answer) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= backups.length) {
        console.error(ru ? 'Неверный номер.' : 'Invalid number.');
        return 1;
    }
    const launcher = restoreLauncher(backups[index]);
    if (!launcher) {
        console.error(ru ? 'В этой копии нет лаунчера восстановления.' : 'This backup has no restore launcher.');
        return 1;
    }
    const result = spawnSync(launcher.file, launcher.args, {
        cwd: backups[index],
        stdio: 'inherit',
    });
    return result.status === null ? 1 : result.status;
}

async function backupMenu() {
    console.log('');
    console.log((ru ? 'Резервные копии QWEN' : 'QWEN backups') +
        (PORTABLE_LABEL ? ' — Portable Qwen Code' + PORTABLE_LABEL : ''));
    console.log(ru ? '  1) Создать резервную копию' : '  1) Create a backup');
    console.log(ru ? '  2) Восстановить из резервной копии' : '  2) Restore from a backup');
    console.log(ru ? '  3) Выход' : '  3) Exit');
    const answer = await ask('  > ');
    if (answer === '3') return 0;
    if (answer === '1') return await createBackupNow();
    if (answer === '2') return await restoreFromBackupMenu();
    console.error(ru ? 'Неверный выбор.' : 'Invalid choice.');
    return 1;
}

const command = argv[0] || 'help';
if (command === 'help' || command === '-h' || command === '--help') {
    showHelp();
} else if (command === 'version' || command === '--version') {
    showVersion();
} else if (command === 'backup') {
    process.exitCode = await backupMenu();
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
