#!/usr/bin/env node
// secrets.mjs - cross-platform manager for the encrypted portable credentials.
// Passphrase prompts and encryption are handled by the bundled official age CLI.
// No password is stored by this tool. Temporary decrypted files are removed in
// finally/exit handlers and never placed in the repository or on the USB drive.
import {
    existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync,
    copyFileSync, renameSync, rmSync, chmodSync, statSync, writeSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { encryptPassphrase, decryptPassphrase } from './lib/age-pass.mjs';
import { packTar, extractTar } from './lib/tar.mjs';
import { normalizeSession } from './lib/browser-session.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const KEY_AGE = path.join(ROOT, 'key.age');
const KEY_PUB = path.join(ROOT, 'key.pub');
const SECRET_AGE = path.join(ROOT, 'secret.age');
const PROFILE_AGE = path.join(ROOT, 'browser-profile.age');
const SESSION_AGE = path.join(ROOT, 'browser-session.age');
const BACKUP_DIR = path.join(path.dirname(ROOT), '4_secrets');
const args = process.argv.slice(2);
const words = [];
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--lang') { i++; continue; }
    if (args[i].startsWith('-')) continue;
    words.push(args[i]);
}

const T = {
    en: {
        title: 'Portable Qwen — secrets manager',
        choose: 'Choose an action:',
        statusComplete: 'Encrypted sign-in is configured.',
        statusMissing: 'Encrypted sign-in has not been configured yet.',
        statusDamaged: 'The encrypted keystore is incomplete or damaged.',
        mCreate: 'Create password and encrypted sign-in',
        mChange: 'Change password',
        mExport: 'Export saved sign-in to an encrypted backup',
        mImport: 'Import sign-in from an encrypted backup',
        mClear: 'Delete saved Qwen CLI sign-in (keep password)',
        mClearBrowser: 'Delete saved browser session (keep password)',
        mReset: 'Reset forgotten password',
        mView: 'View saved sign-in data',
        mExit: 'Exit',
        choice: 'Number: ',
        bad: 'Unknown choice.',
        needTty: 'Run this program in a terminal.',
        binariesMissing: 'The bundled age utilities are missing: {0}',
        firstRunTitle: 'First-run setup of portable QWEN',
        firstRunWhy: 'Create a password to protect the saved Qwen sign-in on this USB drive.',
        passwordNote: 'IMPORTANT: remember this password. It is not stored anywhere and cannot be recovered.',
        passwordHint: 'Enter the new password twice. Input is hidden.',
        newPassword: 'New password (Esc cancels): ',
        repeatPassword: 'Repeat password (Esc cancels): ',
        emptyPassword: 'The password cannot be empty.',
        mismatch: 'Passwords do not match. Try again.',
        createFailed: 'Could not create the encrypted keystore. Nothing was saved.',
        created: 'Done. Password and encrypted sign-in storage have been created.',
        unlockHint: 'Enter your current password. Input is hidden.',
        enterPassword: 'Current password (Esc cancels): ',
        wrongPassword: 'Incorrect password. Try again.',
        newPassHint: 'Enter the NEW password twice. Input is hidden.',
        changeFailed: 'Could not change the password. The old password remains valid.',
        changed: 'Password changed successfully.',
        importFailed: 'Could not import credentials. The old encrypted sign-in was not changed.',
        imported: 'Saved sign-in replaced successfully.',
        exportNoCreds: 'There is no saved sign-in to export. Sign in to Qwen first.',
        exportFailed: 'Could not export the saved sign-in.',
        exported: 'Encrypted backup saved to: {0}',
        exportedReminder: 'The backup is protected by your current QWEN password. Keep that password to restore it later.',
        importNoBackups: 'There are no encrypted backups in the 4_secrets folder.',
        importChoose: 'Choose a backup to import:',
        importPassword: 'Password for the backup (Esc cancels): ',
        importWrong: 'Incorrect backup password. Try again.',
        importBadBackup: 'The backup is damaged or is not a QWEN credentials backup.',
        viewWarning: 'Decrypted sign-in data will be shown below, including access tokens. Do not share screenshots or recordings of this screen.',
        viewNoCreds: 'There is no saved sign-in to view. Sign in to Qwen first.',
        viewFailed: 'Could not read the saved sign-in data.',
        viewClose: 'Press Enter to close the view... ',
        viewChoose: 'What do you want to view?',
        viewCurrent: 'Current saved sign-in',
        viewBackup: 'Encrypted backup: {0}',
        viewBackupChoice: 'Encrypted backup',
        viewChooseBackup: 'Choose a backup to view:',
        viewNoBackups: 'No saved backups were found in the 4_secrets folder.',
        viewBreadcrumb: 'Main menu  →  4. Viewing saved sign-in data',
        viewBack: 'Back',
        clearConfirm: 'Delete saved Qwen CLI sign-in and keep the current password? Type YES (0 or empty line cancels): ',
        yes: 'YES',
        clearFailed: 'Could not clear the saved sign-in.',
        cleared: 'Saved Qwen CLI sign-in deleted. The password and encryption key are preserved.',
        clearBrowserConfirm: 'Delete saved browser session and keep the password and Qwen CLI sign-in? Type YES (0 or empty line cancels): ',
        browserCleared: 'Saved browser session deleted. The password and Qwen CLI sign-in were preserved.',
        browserClearFailed: 'Could not delete the saved browser session.',
        cancelled: 'Cancelled. Nothing was changed.',
        resetIncomplete: 'Reset was confirmed and the old encrypted data was removed, but the new password was not set. Run the setup again to create a new password.',
        pressEnterContinue: 'Press Enter to continue... ',
        clipboardClearFailed: 'WARNING: the system clipboard could not be cleared automatically. Clear it manually before leaving this computer.',
    resetWarning: 'Reset deletes the old encrypted sign-in, browser profile, browser session and encryption key. 9_work/ is not touched. The old password will stop working.',
        resetConfirm: 'To reset the forgotten password, type RESET (0 or empty line cancels): ',
        resetWord: 'RESET',
        backToMenu: 'Press Enter to return to the main menu... ',
        resetFailed: 'Could not reset the keystore.',
        resetDone: 'Old encrypted sign-in data removed. Set a new password.',
        goodbye: 'Finished.',
    },
    ru: {
        title: 'Portable Qwen — управление секретами',
        choose: 'Выберите действие:',
        statusComplete: 'Зашифрованный вход настроен.',
        statusMissing: 'Зашифрованный вход ещё не настроен.',
        statusDamaged: 'Хранилище ключей неполное или повреждено.',
        mCreate: 'Создать пароль и зашифрованный вход',
        mChange: 'Сменить пароль',
        mExport: 'Экспортировать сохранённый вход в зашифрованную резервную копию',
        mImport: 'Импортировать вход из зашифрованной резервной копии',
        mClear: 'Удалить сохранённый вход Qwen CLI (пароль сохранить)',
        mClearBrowser: 'Удалить сохранённую сессию браузера (пароль сохранить)',
        mReset: 'Сбросить забытый пароль',
        mView: 'Просмотреть сохранённые данные входа',
        mExit: 'Выход',
        choice: 'Номер: ',
        bad: 'Неизвестный выбор.',
        needTty: 'Запустите программу в терминале.',
        binariesMissing: 'Не найдены встроенные утилиты age: {0}',
        firstRunTitle: 'Первая настройка portable QWEN',
        firstRunWhy: 'Придумайте пароль для защиты сохранённого входа Qwen на этом USB-накопителе.',
        passwordNote: 'ВАЖНО: обязательно запомните этот пароль. Он нигде не хранится и восстановить его невозможно.',
        passwordHint: 'Придумайте пароль и введите его дважды. Ввод скрыт.',
        newPassword: 'Новый пароль (Esc — отмена): ',
        repeatPassword: 'Повторите пароль (Esc — отмена): ',
        emptyPassword: 'Пароль не может быть пустым.',
        mismatch: 'Пароли не совпадают. Попробуйте ещё раз.',
        createFailed: 'Не удалось создать зашифрованное хранилище. Ничего не сохранено.',
        created: 'Готово. Пароль и зашифрованное хранилище входа созданы.',
        unlockHint: 'Введите текущий пароль. Ввод скрыт.',
        enterPassword: 'Текущий пароль (Esc — отмена): ',
        wrongPassword: 'Неверный пароль. Попробуйте ещё раз.',
        newPassHint: 'Введите НОВЫЙ пароль дважды. Ввод скрыт.',
        changeFailed: 'Не удалось сменить пароль. Старый пароль продолжает действовать.',
        changed: 'Пароль успешно изменён.',
        importFailed: 'Не удалось импортировать вход. Старые зашифрованные данные не изменены.',
        imported: 'Сохранённый вход успешно заменён.',
        exportNoCreds: 'Сохранённого входа нет — экспортировать нечего. Сначала войдите в Qwen.',
        exportFailed: 'Не удалось экспортировать сохранённый вход.',
        exported: 'Зашифрованная резервная копия сохранена: {0}',
        exportedReminder: 'Копия защищена вашим текущим паролем QWEN. Сохраните этот пароль, чтобы восстановить вход позже.',
        importNoBackups: 'В папке 4_secrets нет зашифрованных резервных копий.',
        importChoose: 'Выберите резервную копию для импорта:',
        importPassword: 'Пароль резервной копии (Esc — отмена): ',
        importWrong: 'Неверный пароль резервной копии. Попробуйте ещё раз.',
        importBadBackup: 'Резервная копия повреждена или не является копией входа QWEN.',
        viewWarning: 'Сейчас будут показаны расшифрованные данные входа, включая токены. Не показывайте этот экран посторонним и не публикуйте скриншоты.',
        viewNoCreds: 'Сохранённого входа нет — просматривать нечего. Сначала войдите в Qwen.',
        viewFailed: 'Не удалось прочитать сохранённые данные входа.',
        viewClose: 'Нажмите Enter, чтобы закрыть просмотр... ',
        viewChoose: 'Что вы хотите просмотреть?',
        viewCurrent: 'Текущий сохранённый вход',
        viewBackup: 'Зашифрованная резервная копия: {0}',
        viewBackupChoice: 'Сохранённая резервная копия',
        viewChooseBackup: 'Выберите резервную копию для просмотра:',
        viewNoBackups: 'Сохранённые резервные копии не найдены в папке 4_secrets.',
        viewBreadcrumb: 'Главное меню  →  4. Просмотр сохранённых данных',
        viewBack: 'Назад',
        clearConfirm: 'Удалить сохранённый вход Qwen CLI, оставив текущий пароль? Введите ДА (0 или пустая строка — отмена): ',
        yes: 'ДА',
        clearFailed: 'Не удалось очистить сохранённый вход.',
        cleared: 'Сохранённый вход Qwen CLI удалён. Пароль и ключ шифрования сохранены.',
        clearBrowserConfirm: 'Удалить сохранённую сессию браузера, оставив пароль и вход Qwen CLI? Введите ДА (0 или пустая строка — отмена): ',
        browserCleared: 'Сохранённая сессия браузера удалена. Пароль и вход Qwen CLI сохранены.',
        browserClearFailed: 'Не удалось удалить сохранённую сессию браузера.',
        cancelled: 'Отменено. Ничего не изменено.',
        resetIncomplete: 'Сброс был подтверждён и старые зашифрованные данные удалены, но новый пароль не задан. Запустите настройку снова, чтобы создать новый пароль.',
        pressEnterContinue: 'Нажмите Enter, чтобы продолжить... ',
        clipboardClearFailed: 'ВНИМАНИЕ: не удалось автоматически очистить буфер обмена. Очистите его вручную, прежде чем уйти от компьютера.',
    resetWarning: 'Сброс удалит старый зашифрованный вход, профиль браузера, сессию браузера и ключ шифрования. Папка 9_work/ не затрагивается. Старый пароль перестанет действовать.',
        resetConfirm: 'Чтобы сбросить забытый пароль, введите СБРОС (0 или пустая строка — отмена): ',
        resetWord: 'СБРОС',
        backToMenu: 'Нажмите Enter, чтобы вернуться в главное меню... ',
        resetFailed: 'Не удалось сбросить хранилище.',
        resetDone: 'Старые зашифрованные данные входа удалены. Задайте новый пароль.',
        goodbye: 'Готово.',
    },
};

let lang = 'en';
if (args.includes('--lang')) {
    const i = args.indexOf('--lang');
    if (args[i + 1] === 'ru' || args[i + 1] === 'en') lang = args[i + 1];
} else {
    try {
        const m = /^LANG=(en|ru)$/m.exec(readFileSync(path.join(ROOT, 'lang.conf'), 'utf8'));
        if (m) lang = m[1];
    } catch {}
}
const t = (key, ...values) => {
    let s = T[lang][key] ?? T.en[key] ?? key;
    values.forEach((v, i) => { s = s.split('{' + i + '}').join(String(v)); });
    return s;
};

if (args.includes('-h') || args.includes('--help')) {
    if (lang === 'ru') {
        console.log('Использование: pq secrets [команда] [--lang en|ru]');
        console.log('Команды: view, view-backup, export, import, change-password, delete, delete-browser, reset');
    } else {
        console.log('usage: pq secrets [command] [--lang en|ru]');
        console.log('commands: view, view-backup, export, import, change-password, delete, delete-browser, reset');
    }
    process.exit(0);
}

const PLAT = process.platform === 'win32' ? 'windows-x64'
    : process.platform === 'darwin' ? 'macos-arm64' : 'linux-x64';
const exe = process.platform === 'win32' ? '.exe' : '';
const AGE = path.join(ROOT, 'bin', PLAT, 'age' + exe);
const KEYGEN = path.join(ROOT, 'bin', PLAT, 'age-keygen' + exe);
const TAR = process.platform === 'win32'
    ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

let activeTemp = null;
let sensitiveVisible = false;
let clipboardClearFailed = false;
function cleanupTemp() {
    if (!activeTemp) return;
    try { rmSync(activeTemp, { recursive: true, force: true }); } catch {}
    activeTemp = null;
}
process.on('exit', cleanupTemp);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => {
        if (sensitiveVisible) {
            clearClipboard();
            try { writeSync(1, '\x1b[0m\x1b[?25h\x1b[2J\x1b[3J\x1b[H'); } catch {}
            sensitiveVisible = false;
        }
        cleanupTemp();
        process.exit(130);
    });
}

function run(file, argv, quiet = false) {
    const r = spawnSync(file, argv, {
        stdio: quiet ? ['ignore', 'ignore', 'ignore'] : 'inherit',
        windowsHide: false,
    });
    return r.status === 0;
}

async function ask(prompt) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
        return (await rl.question(prompt)).trim();
    } catch (error) {
        // Ctrl+C while a visible prompt is open (for example, the view-close
        // prompt). Treat it as an empty answer so the caller can exit cleanly
        // and the sensitive-view finally block can clear the terminal.
        if (error && error.code === 'ABORT_ERR') {
            process.stdout.write('\n');
            return '';
        }
        throw error;
    } finally { rl.close(); }
}

function askHidden(prompt) {
    return new Promise((resolve, reject) => {
        if (!process.stdin.isTTY) { reject(new Error(t('needTty'))); return; }
        process.stdout.write(prompt);
        const inp = process.stdin;
        const wasRaw = inp.isRaw;
        let value = '', finished = false;
        const finish = (fn, arg) => {
            if (finished) return;
            finished = true;
            inp.removeListener('data', onData);
            try { inp.setRawMode(Boolean(wasRaw)); } catch {}
            inp.pause();
            process.stdout.write('\n');
            fn(arg);
        };
        const onData = (buf) => {
            for (const ch of buf.toString('utf8')) {
                if (ch === '\u0003') { finish(() => process.exit(130)); return; }
                if (ch === '\u001b') { finish(resolve, null); return; }
                if (ch === '\r' || ch === '\n') { finish(resolve, value); return; }
                if (ch === '\b' || ch === '\x7f') { value = Array.from(value).slice(0, -1).join(''); continue; }
                if (ch >= ' ') value += ch;
            }
        };
        inp.setRawMode(true);
        inp.resume();
        inp.on('data', onData);
    });
}

function clearScreen() {
    if (process.stdout.isTTY) process.stdout.write('\x1b[2J\x1b[3J\x1b[H');
}

function clearClipboard() {
    const opts = { input: '', windowsHide: true, timeout: 3000, stdio: ['pipe', 'ignore', 'ignore'] };
    try {
        if (process.platform === 'win32') {
            return spawnSync('clip.exe', [], opts).status === 0;
        }
        if (process.platform === 'darwin') {
            return spawnSync('/usr/bin/pbcopy', [], opts).status === 0;
        }
        const tools = [];
        if (process.env.WAYLAND_DISPLAY) tools.push(['wl-copy', ['--clear']]);
        tools.push(['xclip', ['-selection', 'clipboard', '-in']]);
        tools.push(['xsel', ['--clipboard', '--clear']]);
        for (const [file, argv] of tools) {
            const r = spawnSync(file, argv, opts);
            if (!r.error) return r.status === 0;
        }
    } catch {}
    return false;
}

function enterSensitiveScreen() {
    sensitiveVisible = true;
    clearScreen();
}

function leaveSensitiveScreen() {
    const wasVisible = sensitiveVisible;
    sensitiveVisible = false;
    if (wasVisible) {
        clipboardClearFailed = !clearClipboard();
    }
    // Viewing stays in the normal terminal buffer so scrolling and copying
    // work. On close, wipe both the screen and its retained scrollback.
    clearScreen();
    if (clipboardClearFailed) console.error('\n  ' + t('clipboardClearFailed') + '\n');
}

async function askNewPassword() {
    for (;;) {
        const first = await askHidden('  ' + t('newPassword'));
        if (first === null) return null;
        if (!first) { console.error('  ' + t('emptyPassword')); continue; }
        const second = await askHidden('  ' + t('repeatPassword'));
        if (second === null) return null;
        if (first !== second) { console.error('  ' + t('mismatch')); continue; }
        return first;
    }
}

function filesState() {
    const key = existsSync(KEY_AGE), pub = existsSync(KEY_PUB), secret = existsSync(SECRET_AGE);
    return { key, pub, secret, complete: key && pub && secret };
}

function put(src, dst) {
    const part = dst + '.part';
    copyFileSync(src, part);
    if (process.platform !== 'win32') { try { chmodSync(part, 0o600); } catch {} }
    renameSync(part, dst);
}

function makeTemp() {
    cleanupTemp();
    activeTemp = mkdtempSync(path.join(os.tmpdir(), 'qwen-secrets-'));
    if (process.platform !== 'win32') { try { chmodSync(activeTemp, 0o700); } catch {} }
    return activeTemp;
}

async function makeEmptyVault(tmp, output, pubFile) {
    const vault = path.join(tmp, 'empty');
    mkdirSync(vault, { recursive: true });
    writeFileSync(path.join(vault, 'empty.marker'), 'portable-qwen\n');
    const archive = path.join(tmp, 'secret.tar');
    if (process.platform === 'win32') {
        try { await packTar(vault, archive, ['empty.marker']); } catch { return false; }
    } else if (!run(TAR, ['-cf', archive, '-C', vault, 'empty.marker'], true)) return false;
    return run(AGE, ['-R', pubFile, '-o', output, archive], true);
}

async function createFirstRun(afterReset = false) {
    const tmp = makeTemp();
    try {
        console.log('\n  ' + t('firstRunTitle') + '\n');
        console.log('  ' + t('firstRunWhy'));
        console.log('  ' + t('passwordNote') + '\n');
        console.log('  ' + t('passwordHint') + '\n');
        const identity = path.join(tmp, 'identity.txt');
        const pub = path.join(tmp, 'key.pub');
        const encryptedKey = path.join(tmp, 'key.age');
        const encryptedSecret = path.join(tmp, 'secret.age');
        if (!run(KEYGEN, ['-pq=false', '-o', identity], true)) throw new Error('age-keygen failed');
        if (!run(KEYGEN, ['-y', '-o', pub, identity], true)) throw new Error('age-keygen -y failed');
        const password = await askNewPassword();
        if (password === null) {
            console.log('\n  ' + t(afterReset ? 'resetIncomplete' : 'cancelled') + '\n');
            return false;
        }
        writeFileSync(encryptedKey, encryptPassphrase(readFileSync(identity), password));
        if (!existsSync(encryptedKey) || statSync(encryptedKey).size < 16) throw new Error('missing encrypted key');
        if (!await makeEmptyVault(tmp, encryptedSecret, pub)) throw new Error('cannot create empty vault');
        put(pub, KEY_PUB);
        put(encryptedKey, KEY_AGE);
        put(encryptedSecret, SECRET_AGE);
        console.log('\n  ' + t('created') + '\n');
        return true;
    } catch {
        console.error('\n  ' + t('createFailed') + '\n');
        return false;
    } finally {
        cleanupTemp();
    }
}

async function unlock() {
    console.log('\n  ' + t('unlockHint') + '\n');
    for (let attempt = 1; attempt <= 3; attempt++) {
        const password = await askHidden('  ' + t('enterPassword'));
        if (password === null) {
            console.log('\n  ' + t('cancelled') + '\n');
            return null;
        }
        let identity;
        try { identity = decryptPassphrase(readFileSync(KEY_AGE), password); }
        catch {
            console.error('  ' + t('wrongPassword'));
            continue;
        }
        if (!identity.toString('utf8').includes('AGE-SECRET-KEY-')) {
            console.error('  ' + t('wrongPassword'));
            continue;
        }
        const tmp = makeTemp();
        const identityPath = path.join(tmp, 'identity.txt');
        writeFileSync(identityPath, identity);
        if (process.platform !== 'win32') { try { chmodSync(identityPath, 0o600); } catch {} }
        return { tmp, identity: identityPath, identityBytes: identity, password };
    }
    return null;
}

function listBackups() {
    if (!existsSync(BACKUP_DIR)) return [];
    return readdirSync(BACKUP_DIR, { withFileTypes: true })
        .filter((e) => e.isFile() && /^qwen-secrets-backup-.*\.age$/i.test(e.name))
        .map((e) => {
            const full = path.join(BACKUP_DIR, e.name);
            let mtime = 0;
            try { mtime = statSync(full).mtimeMs; } catch {}
            return { name: e.name, full, mtime };
        })
        .sort((x, y) => y.mtime - x.mtime || y.name.localeCompare(x.name));
}

// Show the decrypted saved sign-in inside the manager. Nothing is exported or
// written to the USB drive. Temporary files live only in the OS temp directory.
async function showCredentialData(plaintext) {
    let pretty;
    try {
        const text = plaintext.toString('utf8').replace(/^\uFEFF/, '');
        pretty = JSON.stringify(JSON.parse(text), null, 2);
    } catch {
        console.error('\n  ' + t('viewFailed') + '\n');
        return false;
    }
    enterSensitiveScreen();
    try {
        console.log('\n  ' + t('viewWarning') + '\n');
        for (const line of pretty.split('\n')) console.log('  ' + line);
        console.log('');
        await ask('  ' + t('viewClose'));
        return true;
    } finally {
        leaveSensitiveScreen();
    }
}

// Active sign-in is decrypted from 8_system/secret.age via a temporary identity
// file. The plaintext exists only in the OS temp directory and memory.
async function viewVault(tmp, identity) {
    const archive = path.join(tmp, 'view.tar');
    const vault = path.join(tmp, 'view-vault');
    mkdirSync(vault, { recursive: true });
    if (!run(AGE, ['-d', '-i', identity, '-o', archive, SECRET_AGE], true)) {
        console.error('\n  ' + t('viewFailed') + '\n');
        return false;
    }
    try {
        if (process.platform === 'win32') await extractTar(archive, vault);
        else if (!run(TAR, ['-xf', archive, '-C', vault], true)) throw new Error('tar failed');
    } catch {
        console.error('\n  ' + t('viewFailed') + '\n');
        return false;
    }
    const credentials = path.join(vault, 'subscription_credentials.json');
    if (!existsSync(credentials) || !statSync(credentials).isFile() || statSync(credentials).size === 0) {
        console.error('\n  ' + t('viewNoCreds') + '\n');
        return false;
    }
    return await showCredentialData(readFileSync(credentials));
}

// A backup is decrypted entirely in memory with its own password. It does not
// replace or unlock the active vault and does not require the current password.
async function viewBackup(file) {
    const encrypted = readFileSync(file);
    for (let attempt = 1; attempt <= 3; attempt++) {
        const password = await askHidden('  ' + t('importPassword'));
        if (password === null) {
            console.log('\n  ' + t('cancelled') + '\n');
            return false;
        }
        let plaintext;
        try { plaintext = decryptPassphrase(encrypted, password); }
        catch { console.error('  ' + t('importWrong')); continue; }
        const backupText = plaintext.toString('utf8').replace(/^\uFEFF/, '').trim();
        const payload = parseBackupPayload(backupText);
        return await showCredentialData(Buffer.from(payload ? payload.credentialsText : plaintext));
    }
    return false;
}

async function viewCurrent() {
    const unlocked = await unlock();
    if (!unlocked) return false;
    try { return await viewVault(unlocked.tmp, unlocked.identity); }
    finally { cleanupTemp(); }
}

function printViewMenu(notice = '') {
    clearScreen();
    console.log('\n  ' + t('title') + '\n');
    console.log('  ' + t('viewBreadcrumb') + '\n');
    if (notice) console.error('  ' + notice + '\n');
    else if (clipboardClearFailed) {
        console.error('  ' + t('clipboardClearFailed') + '\n');
        clipboardClearFailed = false;
    }
    console.log('  ' + t('viewChoose'));
    console.log('    1) ' + t('viewCurrent'));
    console.log('    2) ' + t('viewBackupChoice'));
    console.log('    0) ' + t('viewBack') + '\n');
}

async function viewMenu() {
    for (;;) {
        printViewMenu();
        const c = await ask('  ' + t('choice'));
        if (c === '0') {
            clearScreen();
            console.log('\n  ' + t('title') + '\n');
            console.log('  ' + t('statusComplete') + '\n');
            return;
        }
        if (c === '1') {
            if (!await viewCurrent()) await ask('  ' + t('pressEnterContinue'));
            continue;
        }
        if (c !== '2') { printViewMenu(t('bad')); continue; }
        const backups = listBackups();
        if (!backups.length) {
            clearScreen();
            console.log('\n  ' + t('title') + '\n');
            console.log('  ' + t('viewBreadcrumb') + '\n');
            console.error('\n  ' + t('viewNoBackups') + '\n');
            await new Promise((resolve) => setTimeout(resolve, 3000));
            continue;
        }
        if (backups.length === 1) {
            if (!await viewBackup(backups[0].full)) await ask('  ' + t('pressEnterContinue'));
            continue;
        }
        clearScreen();
        console.log('\n  ' + t('title') + '\n');
        console.log('  ' + t('viewBreadcrumb') + '\n');
        console.log('  ' + t('viewChooseBackup'));
        backups.forEach((b, i) => console.log('    ' + (i + 1) + ') ' + t('viewBackup', b.name)));
        console.log('    0) ' + t('viewBack') + '\n');
        const n = await ask('  ' + t('choice'));
        if (n === '0') continue;
        if (/^[1-9][0-9]*$/.test(n) && backups[Number(n) - 1]) {
            if (!await viewBackup(backups[Number(n) - 1].full)) await ask('  ' + t('pressEnterContinue'));
            continue;
        }
        printViewMenu(t('bad'));
    }
}

// New backups carry the Qwen CLI credentials and, when present, a portable
// browser session. Older backups are raw credential JSON; importing one keeps
// the current browser session unchanged.
function parseBackupPayload(text) {
    if (typeof text !== 'string' || !text.startsWith('{')) return null;
    let parsed;
    try { parsed = JSON.parse(text); } catch { return null; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (parsed.format !== 'qwen-portable-backup') {
        return { credentialsText: text, browserSession: null };
    }
    if (parsed.version !== 2 || typeof parsed.credentialsJson !== 'string') return null;
    let credentials;
    try { credentials = JSON.parse(parsed.credentialsJson); } catch { return null; }
    if (!credentials || typeof credentials !== 'object' || Array.isArray(credentials)) return null;
    let browserSession = null;
    if (parsed.browserSession !== undefined && parsed.browserSession !== null) {
        browserSession = normalizeSession(parsed.browserSession);
        if (!browserSession) return null;
    }
    return { credentialsText: parsed.credentialsJson, browserSession };
}

// Import is the reverse of export: only encrypted backups from the secrets
// folder are accepted. The backup password is typed hidden and is independent
// from the current vault password (it is usually the same).
async function importVault(tmp, identity) {
    const backups = listBackups();
    if (!backups.length) {
        console.error('\n  ' + t('importNoBackups') + '\n');
        return 'failed';
    }
    let chosen = backups[0];
    if (backups.length > 1) {
        console.log('\n  ' + t('importChoose'));
        backups.slice(0, 9).forEach((b, i) => console.log('    ' + (i + 1) + ') ' + b.name));
        console.log('    0) ' + t('viewBack') + '\n');
        const c = await ask('  ' + t('choice'));
        if (c === '0') {
            console.log('\n  ' + t('cancelled') + '\n');
            return 'cancelled';
        }
        if (!/^[1-9]$/.test(c) || !backups[Number(c) - 1]) {
            console.error('\n  ' + t('bad') + '\n');
            return 'failed';
        }
        chosen = backups[Number(c) - 1];
    }
    const encrypted = readFileSync(chosen.full);
    let plaintext = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
        const password = await askHidden('  ' + t('importPassword'));
        if (password === null) {
            console.log('\n  ' + t('cancelled') + '\n');
            return 'cancelled';
        }
        try { plaintext = decryptPassphrase(encrypted, password); break; }
        catch { console.error('  ' + t('importWrong')); }
    }
    if (!plaintext) return 'failed';
    let text = '';
    try { text = plaintext.toString('utf8').replace(/^\uFEFF/, '').trim(); } catch {}
    const payload = parseBackupPayload(text);
    if (!payload) {
        console.error('\n  ' + t('importBadBackup') + '\n');
        return 'failed';
    }
    const vault = path.join(tmp, 'vault');
    mkdirSync(vault, { recursive: true });
    writeFileSync(path.join(vault, 'subscription_credentials.json'), payload.credentialsText);
    const archive = path.join(tmp, 'secret.tar');
    const output = path.join(tmp, 'secret.new.age');
    const check = path.join(tmp, 'check.tar');
    if (process.platform === 'win32') {
        try { await packTar(vault, archive, ['subscription_credentials.json']); } catch { return 'failed'; }
    } else if (!run(TAR, ['-cf', archive, '-C', vault, 'subscription_credentials.json'], true)) return 'failed';
    if (!run(AGE, ['-R', KEY_PUB, '-o', output, archive], true)) return 'failed';
    if (!run(AGE, ['-d', '-i', identity, '-o', check, output], true)) return 'failed';
    let sessionOutput = null;
    if (payload.browserSession) {
        const sessionJson = path.join(tmp, 'session.json');
        writeFileSync(sessionJson, JSON.stringify(payload.browserSession));
        sessionOutput = path.join(tmp, 'browser-session.new.age');
        const sessionCheck = path.join(tmp, 'session.check');
        if (!run(AGE, ['-R', KEY_PUB, '-o', sessionOutput, sessionJson], true) ||
            !run(AGE, ['-d', '-i', identity, '-o', sessionCheck, sessionOutput], true)) return 'failed';
    }
    put(output, SECRET_AGE);
    if (sessionOutput) put(sessionOutput, SESSION_AGE);
    return 'ok';
}

// Export never writes a plaintext credential file. It reads the saved sign-in
// from the temporary decrypted vault and encrypts it in memory with the SAME
// password that unlocked the vault. The resulting standard age file is stored
// next to the launchers in QWEN/4_secrets, so it travels with the USB drive and
// does not touch the host filesystem as an unencrypted file.
async function exportVault(tmp, identity, password) {
    const archive = path.join(tmp, 'export.tar');
    const vault = path.join(tmp, 'export-vault');
    mkdirSync(vault, { recursive: true });
    if (!run(AGE, ['-d', '-i', identity, '-o', archive, SECRET_AGE], true)) {
        console.error('\n  ' + t('exportFailed') + '\n');
        return false;
    }
    try {
        if (process.platform === 'win32') await extractTar(archive, vault);
        else if (!run(TAR, ['-xf', archive, '-C', vault], true)) throw new Error('tar failed');
    } catch {
        console.error('\n  ' + t('exportFailed') + '\n');
        return false;
    }
    const credentials = path.join(vault, 'subscription_credentials.json');
    if (!existsSync(credentials) || !statSync(credentials).isFile() || statSync(credentials).size === 0) {
        console.error('\n  ' + t('exportNoCreds') + '\n');
        return false;
    }
    let browserSession = null;
    if (existsSync(SESSION_AGE)) {
        const sessionPlain = path.join(tmp, 'export-session.json');
        if (!run(AGE, ['-d', '-i', identity, '-o', sessionPlain, SESSION_AGE], true)) {
            rmSync(sessionPlain, { force: true });
            console.error('\n  ' + t('exportFailed') + '\n');
            return false;
        }
        try {
            browserSession = normalizeSession(JSON.parse(readFileSync(sessionPlain, 'utf8')));
            if (!browserSession) throw new Error('invalid browser session');
        } catch {
            console.error('\n  ' + t('exportFailed') + '\n');
            return false;
        } finally {
            rmSync(sessionPlain, { force: true });
        }
    }
    try {
        const backupText = JSON.stringify({
            format: 'qwen-portable-backup',
            version: 2,
            credentialsJson: readFileSync(credentials, 'utf8'),
            browserSession,
        });
        const encrypted = encryptPassphrase(backupText, password);
        mkdirSync(BACKUP_DIR, { recursive: true });
        const d = new Date();
        const p2 = (n) => String(n).padStart(2, '0');
        const stamp = String(d.getFullYear()) + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' +
            p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
        let dest = path.join(BACKUP_DIR, 'qwen-secrets-backup-' + stamp + '.age');
        for (let n = 2; existsSync(dest); n++) dest = path.join(BACKUP_DIR, 'qwen-secrets-backup-' + stamp + '-' + n + '.age');
        const part = dest + '.part';
        try {
            writeFileSync(part, encrypted);
            if (process.platform !== 'win32') { try { chmodSync(part, 0o600); } catch {} }
            renameSync(part, dest);
        } catch (e) {
            try { rmSync(part, { force: true }); } catch {}
            throw e;
        }
        console.log('\n  ' + t('exported', dest));
        console.log('  ' + t('exportedReminder') + '\n');
        return true;
    } catch {
        console.error('\n  ' + t('exportFailed') + '\n');
        return false;
    }
}

async function changePassword() {
    const unlocked = await unlock();
    if (!unlocked) return false;
    const { tmp, identity, identityBytes } = unlocked;
    try {
        console.log('\n  ' + t('newPassHint') + '\n');
        const newKey = path.join(tmp, 'key.new.age');
        const newPassword = await askNewPassword();
        if (newPassword === null) {
            console.log('\n  ' + t('cancelled') + '\n');
            return false;
        }
        writeFileSync(newKey, encryptPassphrase(identityBytes, newPassword));
        if (!existsSync(newKey) || statSync(newKey).size < 16) {
            console.error('\n  ' + t('changeFailed') + '\n');
            return false;
        }
        put(newKey, KEY_AGE);
        console.log('\n  ' + t('changed') + '\n');
        return true;
    } finally { cleanupTemp(); }
}

async function clearVault() {
    const unlocked = await unlock();
    if (!unlocked) return false;
    const { tmp, identity: _identity } = unlocked;
    try {
        const answer = (await ask('\n  ' + t('clearConfirm'))).trim();
        if (answer !== t('yes')) {
            console.log('\n  ' + t('cancelled') + '\n');
            return false;
        }
        const encrypted = path.join(tmp, 'empty.age');
        const check = path.join(tmp, 'check.tar');
        if (!await makeEmptyVault(tmp, encrypted, KEY_PUB) ||
            !run(AGE, ['-d', '-i', path.join(tmp, 'identity.txt'), '-o', check, encrypted], true)) {
            console.error('\n  ' + t('clearFailed') + '\n');
            return false;
        }
        put(encrypted, SECRET_AGE);
        console.log('\n  ' + t('cleared') + '\n');
        return true;
    } finally { cleanupTemp(); }
}

async function clearBrowserSession() {
    const unlocked = await unlock();
    if (!unlocked) return false;
    try {
        const answer = (await ask('\n  ' + t('clearBrowserConfirm'))).trim();
        if (answer !== t('yes')) {
            console.log('\n  ' + t('cancelled') + '\n');
            return false;
        }
        let failed = false;
        for (const file of [SESSION_AGE, PROFILE_AGE]) {
            for (const target of [file, file + '.part']) {
                try { rmSync(target, { force: true }); }
                catch { failed = true; }
            }
        }
        if (failed) {
            console.error('\n  ' + t('browserClearFailed') + '\n');
            return false;
        }
        console.log('\n  ' + t('browserCleared') + '\n');
        return true;
    } finally { cleanupTemp(); }
}

async function resetVault() {
    console.log('\n  ' + t('resetWarning') + '\n');
    const answer = (await ask('  ' + t('resetConfirm'))).trim();
    if (answer !== t('resetWord')) {
        console.log('\n  ' + t('cancelled') + '\n');
        return false;
    }
    try {
        for (const f of [SECRET_AGE, KEY_AGE, KEY_PUB, PROFILE_AGE, SESSION_AGE]) {
            rmSync(f, { force: true });
            rmSync(f + '.part', { force: true });
        }
    } catch {
        console.error('\n  ' + t('resetFailed') + '\n');
        return false;
    }
    console.log('\n  ' + t('resetDone'));
    return await createFirstRun(true);
}

async function backToMainMenu() {
    await ask('  ' + t('backToMenu'));
    clearScreen();
    console.log('\n  ' + t('title') + '\n');
    console.log('  ' + t('statusComplete') + '\n');
}

async function interactive() {
    if (!process.stdin.isTTY) {
        console.error('  ' + t('needTty'));
        return 1;
    }
    if (!existsSync(AGE) || !existsSync(KEYGEN)) {
        console.error('  ' + t('binariesMissing', PLAT));
        return 1;
    }
    if (args.includes('--first-run')) {
        if (filesState().complete) return 0;
        if (filesState().key || filesState().pub || filesState().secret) {
            return await resetVault() ? 0 : 1;
        }
        return await createFirstRun() ? 0 : 1;
    }
    console.log('\n  ' + t('title') + '\n');
    const st = filesState();
    if (st.complete) console.log('  ' + t('statusComplete') + '\n');
    else if (!st.key && !st.pub && !st.secret) console.log('  ' + t('statusMissing') + '\n');
    else console.log('  ' + t('statusDamaged') + '\n');

    if (!st.complete) {
        console.log('    1) ' + t(st.key || st.pub || st.secret ? 'mReset' : 'mCreate'));
        console.log('    2) ' + t('mExit') + '\n');
        const c = await ask('  ' + t('choice'));
        if (c === '1') {
            const ok = st.key || st.pub || st.secret ? await resetVault() : await createFirstRun();
            return ok ? 0 : 1;
        }
        if (c === '2') { console.log('  ' + t('goodbye')); return 0; }
        console.error('  ' + t('bad'));
        return 1;
    }

    for (;;) {
        console.log('    1) ' + t('mChange'));
        console.log('    2) ' + t('mClear'));
        console.log('    3) ' + t('mReset'));
        console.log('    4) ' + t('mView'));
        console.log('    5) ' + t('mExport'));
        console.log('    6) ' + t('mImport'));
        console.log('    7) ' + t('mClearBrowser'));
        console.log('    8) ' + t('mExit') + '\n');
        const c = await ask('  ' + t('choice'));
        if (c === '1') { await changePassword(); await backToMainMenu(); continue; }
        if (c === '2') { await clearVault(); await backToMainMenu(); continue; }
        if (c === '3') { await resetVault(); await backToMainMenu(); continue; }
        if (c === '4') { await viewMenu(); continue; }
        if (c === '5') {
            const unlocked = await unlock();
            if (!unlocked) { await backToMainMenu(); continue; }
            try { await exportVault(unlocked.tmp, unlocked.identity, unlocked.password); }
            finally { cleanupTemp(); }
            await backToMainMenu();
            continue;
        }
        if (c === '6') {
            const unlocked = await unlock();
            if (!unlocked) { await backToMainMenu(); continue; }
            try {
                const status = await importVault(unlocked.tmp, unlocked.identity);
                if (status === 'ok') console.log('\n  ' + t('imported'));
                else if (status === 'failed') console.log('\n  ' + t('importFailed'));
            } finally { cleanupTemp(); }
            await backToMainMenu();
            continue;
        }
        if (c === '7') {
            await clearBrowserSession();
            await backToMainMenu();
            continue;
        }
        if (c === '8') { console.log('  ' + t('goodbye')); return 0; }
        console.error('  ' + t('bad') + '\n');
        await backToMainMenu();
    }
}

async function viewBackupCommand() {
    const backups = listBackups();
    if (!backups.length) {
        console.error('\n  ' + t('viewNoBackups') + '\n');
        return false;
    }
    if (backups.length === 1) return await viewBackup(backups[0].full);
    console.log('\n  ' + t('viewChooseBackup'));
    backups.forEach((b, i) => console.log('    ' + (i + 1) + ') ' + t('viewBackup', b.name)));
    console.log('    0) ' + t('viewBack') + '\n');
    const n = await ask('  ' + t('choice'));
    if (n === '0') return true;
    if (/^[1-9][0-9]*$/.test(n) && backups[Number(n) - 1]) return await viewBackup(backups[Number(n) - 1].full);
    console.error('  ' + t('bad') + '\n');
    return false;
}

async function runCommand(command) {
    if (!process.stdin.isTTY) {
        console.error('  ' + t('needTty'));
        return false;
    }
    if (!existsSync(AGE) || !existsSync(KEYGEN)) {
        console.error('  ' + t('binariesMissing', PLAT));
        return false;
    }
    if (command === 'view') return await viewCurrent();
    if (command === 'view-backup') return await viewBackupCommand();
    if (command === 'change-password') return await changePassword();
    if (command === 'delete') return await clearVault();
    if (command === 'delete-browser') return await clearBrowserSession();
    if (command === 'reset') return await resetVault();
    if (command === 'export') {
        const unlocked = await unlock();
        if (!unlocked) return false;
        try { return await exportVault(unlocked.tmp, unlocked.identity, unlocked.password); }
        finally { cleanupTemp(); }
    }
    if (command === 'import') {
        const unlocked = await unlock();
        if (!unlocked) return false;
        try {
            const status = await importVault(unlocked.tmp, unlocked.identity);
            if (status === 'ok') console.log('\n  ' + t('imported'));
            else if (status === 'failed') console.log('\n  ' + t('importFailed'));
            return status === 'ok';
        } finally { cleanupTemp(); }
    }
    console.error((lang === 'ru' ? 'Неизвестная команда: ' : 'Unknown command: ') + command + '\n' +
        (lang === 'ru' ? 'Запустите: pq secrets --help' : 'Run: pq secrets --help'));
    return false;
}

if (words.length) process.exitCode = await runCommand(words[0]) ? 0 : 1;
else process.exitCode = await interactive();
