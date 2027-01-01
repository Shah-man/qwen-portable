#!/usr/bin/env node
// qwen-backup.mjs - encrypted data backup and restore for portable QWEN.
//
// Backup contents (next to QWEN):
//   secret.age, key.age, key.pub, browser-profile.age, browser-session.age, lang.conf
//   9_work.tar.age  - 9_work/ encrypted to key.pub with the bundled age CLI
//
// The password is checked with age against key.age. The projects archive is
// opened through key.age as well, so the same password protects both. No
// password is stored, and no code here implements age encryption itself.
//
// CLI exit codes for check/create:
//   0  ok
//   2  password rejected by age
//   3  key.age / key.pub is missing
//   1  other failure
import {
    existsSync, statSync, mkdirSync, chmodSync, copyFileSync, rmSync,
    readdirSync, mkdtempSync, renameSync, cpSync, readFileSync, writeFileSync,
} from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { createTar, extractTar } from './lib/tar.mjs';

// Existing QWEN key pairs are classic X25519. age 1.4 emits an English
// post-quantum advisory on every use; the backup UI should stay localized.
process.env.AGE_PQC_WARNINGS ||= 'SILENCE_I_KNOW_ITS_NOT_SAFE';

const EXE = process.platform === 'win32' ? '.exe' : '';

function platformDir() {
    if (process.platform === 'linux') return 'linux-x64';
    if (process.platform === 'win32') return 'windows-x64';
    if (process.platform === 'darwin') return 'macos-arm64';
    throw new Error('unsupported platform: ' + process.platform);
}

function ageSource(qwen) {
    return path.join(qwen, '8_system', 'bin', platformDir(), 'age' + EXE);
}

function tarBinary() {
    if (process.platform === 'win32') {
        const builtin = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
        if (existsSync(builtin)) return builtin;
    }
    return 'tar';
}

// age may live on exFAT, which does not store an executable bit. Copy it to a
// temporary folder and verify it runs there, like 8_system/start.sh does.
function makeAgeRunner(qwen) {
    const src = ageSource(qwen);
    if (!existsSync(src)) throw new Error('age binary is missing: ' + src);
    if (process.platform === 'win32') return { path: src, cleanup() {} };

    const bases = [
        process.env.XDG_RUNTIME_DIR,
        process.platform === 'linux' ? '/dev/shm' : '',
        os.tmpdir(),
    ].filter(Boolean);
    for (const base of bases) {
        let dir = '';
        try {
            dir = mkdtempSync(path.join(base, 'qwen-backup-'));
            const dest = path.join(dir, 'age');
            copyFileSync(src, dest);
            chmodSync(dest, 0o700);
            const probe = spawnSync(dest, ['--version'], { stdio: 'ignore' });
            if (probe.status === 0) {
                return { path: dest, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
            }
        } catch { /* try the next base */ }
        if (dir) rmSync(dir, { recursive: true, force: true });
    }
    throw new Error('cannot run age from a temporary folder');
}

function runProcess(bin, args, options = {}) {
    return new Promise((resolve, reject) => {
        let child;
        try {
            child = spawn(bin, args, options);
        } catch (error) {
            reject(error);
            return;
        }
        child.once('error', reject);
        child.once('close', (code, signal) => resolve({ code, signal }));
    });
}

function waitChild(child) {
    return new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code, signal) => resolve({ code, signal }));
    });
}

function chmodSafe(file, mode) {
    if (process.platform === 'win32') return;
    try { chmodSync(file, mode); } catch { /* exFAT has no Unix modes */ }
}

async function verifyWithRunner(keyAge, runner) {
    // stdio[1] is deliberately discarded: the decrypted identity is only
    // checked for a successful passphrase, never written to a file.
    try {
        const r = await runProcess(runner.path, ['-d', keyAge], {
            stdio: ['inherit', 'ignore', 'inherit'],
        });
        return r.code === 0 ? 0 : 2;
    } catch {
        return 1;
    }
}

export async function checkPassword(qwen) {
    const keyAge = path.join(qwen, '8_system', 'key.age');
    if (!existsSync(keyAge)) return 3;
    let runner;
    try {
        runner = makeAgeRunner(qwen);
        return await verifyWithRunner(keyAge, runner);
    } catch {
        return 1;
    } finally {
        if (runner) runner.cleanup();
    }
}

async function encryptWork(qwen, backupDir, runner) {
    const part = path.join(backupDir, '9_work.tar.age.part');
    const final = path.join(backupDir, '9_work.tar.age');
    if (process.platform === 'win32') {
        const age = spawn(runner.path, ['-R', path.join(qwen, '8_system', 'key.pub'), '-o', part], {
            stdio: ['pipe', 'ignore', 'inherit'],
        });
        const ageDone = waitChild(age);
        age.stdin.on('error', () => {});
        let pipeError = null;
        try {
            await pipeline(Readable.from(createTar(qwen, ['9_work'])), age.stdin);
        } catch (error) {
            pipeError = error;
        }
        let ageResult;
        try { ageResult = await ageDone; } catch (error) {
            rmSync(part, { force: true });
            throw error;
        }
        if (pipeError || ageResult.code !== 0) {
            rmSync(part, { force: true });
            throw pipeError || new Error('age failed');
        }
        rmSync(final, { force: true });
        renameSync(part, final);
        chmodSafe(final, 0o600);
        return;
    }
    const tar = spawn(tarBinary(), ['-cf', '-', '-C', qwen, '9_work'], {
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    const age = spawn(runner.path, ['-R', path.join(qwen, '8_system', 'key.pub'), '-o', part], {
        stdio: ['pipe', 'ignore', 'inherit'],
    });
    // If age exits first, tar may receive EPIPE. The exit-code check below
    // reports the real failure; these handlers keep Node from crashing first.
    tar.stdout.on('error', () => {});
    age.stdin.on('error', () => {});
    tar.stdout.pipe(age.stdin);
    let tarResult;
    let ageResult;
    try {
        [tarResult, ageResult] = await Promise.all([waitChild(tar), waitChild(age)]);
    } catch (error) {
        try { tar.kill(); } catch {}
        try { age.kill(); } catch {}
        rmSync(part, { force: true });
        throw error;
    }
    if (tarResult.code !== 0 || ageResult.code !== 0) {
        rmSync(part, { force: true });
        throw new Error('tar/age failed');
    }
    rmSync(final, { force: true });
    renameSync(part, final);
    chmodSafe(final, 0o600);
}

function copyIfExists(src, dst) {
    if (!existsSync(src)) return false;
    mkdirSync(path.dirname(dst), { recursive: true });
    copyFileSync(src, dst);
    return true;
}

function copyDirIfExists(src, dst) {
    if (!existsSync(src)) return;
    cpSync(src, dst, { recursive: true, force: true });
}

// Include a small copy of the installer source so restore starts from the
// backup instead of requiring the original repository or a separate installer
// download. The QWEN program itself is still downloaded by that installer.
function copyInstallerSource(qwen, backupDir) {
    const dest = path.join(backupDir, 'installer');
    mkdirSync(dest, { recursive: true });
    for (const name of ['LICENSE', 'package.json', 'pq', 'pq.bat', 'pq.ps1']) {
        copyIfExists(path.join(qwen, name), path.join(dest, name));
    }
    copyIfExists(path.join(qwen, 'README_QWEN.md'), path.join(dest, 'README_QWEN.md'));
    for (const name of ['1_browser-start', '2_cloud-start', '3_offline-start',
                        '4_secrets', '5_setup', '6_language']) {
        copyDirIfExists(path.join(qwen, name), path.join(dest, name));
    }
    copyIfExists(path.join(qwen, '7_offline', 'README-offline.md'),
        path.join(dest, '7_offline', 'README-offline.md'));

    const sysSrc = path.join(qwen, '8_system');
    const sysDst = path.join(dest, '8_system');
    mkdirSync(sysDst, { recursive: true });
    for (const entry of readdirSync(sysSrc, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        if (!/\.(sh|mjs|ps1|tsv)$/.test(entry.name) && entry.name !== 'README-system.md') continue;
        copyFileSync(path.join(sysSrc, entry.name), path.join(sysDst, entry.name));
    }
    for (const name of ['lib', 'defaults', 'readme']) {
        copyDirIfExists(path.join(sysSrc, name), path.join(sysDst, name));
    }
    if (process.platform === 'win32') {
        // The restore launcher must run in a CMD-only admin image where
        // PowerShell cannot bootstrap Node. One bundled node.exe is sufficient:
        // installer-qwen-portable.mjs downloads every component through fetch.
        copyIfExists(
            path.join(sysSrc, 'bin', 'windows-x64', 'qwen-code', 'node', 'node.exe'),
            path.join(sysDst, 'bin', 'windows-x64', 'qwen-code', 'node', 'node.exe'),
        );
    }

    const required = [
        path.join(dest, '5_setup', 'install-qwen-portable.sh'),
        path.join(dest, '5_setup', 'install-qwen-portable.mjs'),
        path.join(dest, '8_system', 'messages.tsv'),
        path.join(dest, '8_system', 'lib', 'fetch.mjs'),
        path.join(dest, '8_system', 'defaults', 'settings.json'),
    ];
    if (required.some((file) => !existsSync(file))) {
        throw new Error('installer source is incomplete');
    }
}

function copyBackupLaunchers(qwen, backupDir) {
    const src = path.join(qwen, '5_setup', 'backup');
    const readme = path.join(src, 'README-backup.md');
    if (!existsSync(readme)) throw new Error('backup README template is missing');
    copyFileSync(readme, path.join(backupDir, 'README-backup.md'));

    const names = ['backup-Linux.sh', 'backup-macOS.command', 'backup-Windows.bat'];
    for (const name of names) {
        const from = path.join(src, name);
        if (!existsSync(from)) throw new Error('backup launcher template is missing: ' + name);
        const to = path.join(backupDir, name);
        copyFileSync(from, to);
        chmodSafe(to, 0o755);
    }
}

function portableVersion(qwen) {
    try {
        const pkg = JSON.parse(readFileSync(path.join(qwen, 'package.json'), 'utf8'));
        return typeof pkg.version === 'string' ? pkg.version : '';
    } catch { return ''; }
}

export async function createBackup(qwen, backupDir) {
    const sys = path.join(qwen, '8_system');
    const keyAge = path.join(sys, 'key.age');
    const keyPub = path.join(sys, 'key.pub');
    if (!existsSync(keyAge) || !existsSync(keyPub)) return 3;
    if (existsSync(backupDir)) return 1;

    let runner;
    let created = false;
    try {
        runner = makeAgeRunner(qwen);
        const verified = await verifyWithRunner(keyAge, runner);
        if (verified !== 0) return verified;

        mkdirSync(backupDir, { mode: 0o700 });
        created = true;
        chmodSafe(backupDir, 0o700);
        for (const name of ['secret.age', 'key.age', 'key.pub', 'browser-profile.age', 'browser-session.age', 'lang.conf']) {
            const src = path.join(sys, name);
            if (!existsSync(src)) continue;
            const dst = path.join(backupDir, name);
            copyFileSync(src, dst);
            if (name !== 'lang.conf') chmodSafe(dst, 0o600);
        }
        if (existsSync(path.join(qwen, '9_work'))) {
            await encryptWork(qwen, backupDir, runner);
        }
        writeFileSync(path.join(backupDir, 'target-name.txt'), path.basename(qwen) + '\n');
        const version = portableVersion(qwen);
        if (version) writeFileSync(path.join(backupDir, 'portable-version.txt'), version + '\n');
        copyInstallerSource(qwen, backupDir);
        copyBackupLaunchers(qwen, backupDir);
        return 0;
    } catch {
        if (created) rmSync(backupDir, { recursive: true, force: true });
        return 1;
    } finally {
        if (runner) runner.cleanup();
    }
}

export function isBackupDir(dir) {
    if (!dir || !existsSync(dir) || !statSync(dir).isDirectory()) return false;
    if (!existsSync(path.join(dir, 'key.age')) || !existsSync(path.join(dir, 'key.pub'))) return false;
    return ['secret.age', 'browser-profile.age', 'browser-session.age', '9_work.tar.age'].some((name) =>
        existsSync(path.join(dir, name))) || existsSync(path.join(dir, '9_work'));
}

export function targetHasData(targetDir) {
    const sys = path.join(targetDir, '8_system');
    for (const name of ['key.age', 'secret.age', 'browser-profile.age', 'browser-session.age']) {
        if (existsSync(path.join(sys, name))) return true;
    }
    const work = path.join(targetDir, '9_work');
    try {
        if (existsSync(work) && readdirSync(work).length > 0) return true;
    } catch { /* ignore unreadable directories */ }
    return false;
}

function removeEmptyWork(targetDir) {
    const work = path.join(targetDir, '9_work');
    if (!existsSync(work)) return;
    if (readdirSync(work).length > 0) throw new Error('target 9_work/ is not empty');
    rmSync(work, { recursive: true, force: true });
}

// restoreBackup() is called after a fresh QWEN install. It restores 9_work/
// into an empty target, then copies the encrypted secret files. It does not
// restore lang.conf: the fresh installer already chose the interface language.
export async function restoreBackup(backupDir, targetDir) {
    if (!isBackupDir(backupDir)) throw new Error('not a QWEN backup folder');
    const targetSystem = path.join(targetDir, '8_system');
    if (!existsSync(path.join(targetSystem, 'start.sh'))) throw new Error('target is not a QWEN folder');
    if (targetHasData(targetDir)) throw new Error('target already has QWEN data');

    let runner;
    const tempDir = mkdtempSync(path.join(targetDir, '.qwen-restore-'));
    try {
        let restoredProjects = false;
        const archive = path.join(backupDir, '9_work.tar.age');
        const legacyWork = path.join(backupDir, '9_work');
        if (existsSync(archive)) {
            if (!existsSync(path.join(backupDir, 'key.age'))) throw new Error('backup has no key.age');
            runner = makeAgeRunner(targetDir);
            const plainTar = path.join(tempDir, '9_work.tar');
            const decrypted = await runProcess(runner.path, [
                '-d', '-i', path.join(backupDir, 'key.age'), '-o', plainTar, archive,
            ], { stdio: ['inherit', 'ignore', 'inherit'] });
            if (decrypted.code !== 0) throw new Error('could not decrypt 9_work');
            if (process.platform === 'win32') await extractTar(plainTar, tempDir);
            else {
                const untarred = await runProcess(tarBinary(), ['-xf', plainTar, '-C', tempDir], {
                    stdio: ['ignore', 'ignore', 'inherit'],
                });
                if (untarred.code !== 0) throw new Error('could not extract 9_work');
            }
            const extracted = path.join(tempDir, '9_work');
            if (!existsSync(extracted)) throw new Error('backup has no 9_work directory');
            removeEmptyWork(targetDir);
            renameSync(extracted, path.join(targetDir, '9_work'));
            restoredProjects = true;
        } else if (existsSync(legacyWork)) {
            // Legacy backups from before encrypted project backups.
            removeEmptyWork(targetDir);
            cpSync(legacyWork, path.join(targetDir, '9_work'), { recursive: true });
            restoredProjects = true;
        }

        for (const name of ['secret.age', 'key.age', 'key.pub', 'browser-profile.age', 'browser-session.age']) {
            const src = path.join(backupDir, name);
            if (!existsSync(src)) continue;
            const dst = path.join(targetSystem, name);
            copyFileSync(src, dst);
            if (name !== 'key.pub') chmodSafe(dst, 0o600);
        }
        const backupLang = path.join(backupDir, 'lang.conf');
        if (existsSync(backupLang)) {
            const m = /^LANG=(en|ru)$/m.exec(readFileSync(backupLang, 'utf8'));
            if (m) {
                copyFileSync(backupLang, path.join(targetSystem, 'lang.conf'));
                const setLang = path.join(targetSystem, 'set-lang.mjs');
                if (existsSync(setLang)) {
                    await runProcess(process.execPath, [setLang, m[1]], {
                        stdio: ['ignore', 'ignore', 'inherit'],
                    });
                }
            }
        }
        return { projects: restoredProjects, secrets: true };
    } finally {
        if (runner) runner.cleanup();
        rmSync(tempDir, { recursive: true, force: true });
    }
}

// restoreData() is the light restore option: update secrets and 9_work/ in an
// already installed QWEN, leaving the program and language untouched.
export async function restoreData(backupDir, targetDir) {
    if (!isBackupDir(backupDir)) throw new Error('not a QWEN backup folder');
    const targetSystem = path.join(targetDir, '8_system');
    if (!existsSync(path.join(targetSystem, 'start.sh'))) throw new Error('target is not a QWEN folder');

    let runner;
    const tempDir = mkdtempSync(path.join(targetDir, '.qwen-restore-'));
    try {
        let restoredProjects = false;
        const archive = path.join(backupDir, '9_work.tar.age');
        const legacyWork = path.join(backupDir, '9_work');
        const targetWork = path.join(targetDir, '9_work');

        if (existsSync(archive)) {
            if (!existsSync(path.join(backupDir, 'key.age'))) throw new Error('backup has no key.age');
            runner = makeAgeRunner(targetDir);
            const plainTar = path.join(tempDir, '9_work.tar');
            const decrypted = await runProcess(runner.path, [
                '-d', '-i', path.join(backupDir, 'key.age'), '-o', plainTar, archive,
            ], { stdio: ['inherit', 'ignore', 'inherit'] });
            if (decrypted.code !== 0) throw new Error('could not decrypt 9_work');
            if (process.platform === 'win32') await extractTar(plainTar, tempDir);
            else {
                const untarred = await runProcess(tarBinary(), ['-xf', plainTar, '-C', tempDir], {
                    stdio: ['ignore', 'ignore', 'inherit'],
                });
                if (untarred.code !== 0) throw new Error('could not extract 9_work');
            }
            const extracted = path.join(tempDir, '9_work');
            if (!existsSync(extracted)) throw new Error('backup has no 9_work directory');
            const oldWork = path.join(tempDir, 'old-9_work');
            let movedOld = false;
            if (existsSync(targetWork)) {
                renameSync(targetWork, oldWork);
                movedOld = true;
            }
            try {
                renameSync(extracted, targetWork);
            } catch (error) {
                if (movedOld) renameSync(oldWork, targetWork);
                throw error;
            }
            restoredProjects = true;
        } else if (existsSync(legacyWork)) {
            const oldWork = path.join(tempDir, 'old-9_work');
            let movedOld = false;
            if (existsSync(targetWork)) {
                renameSync(targetWork, oldWork);
                movedOld = true;
            }
            try {
                cpSync(legacyWork, targetWork, { recursive: true });
            } catch (error) {
                if (movedOld && !existsSync(targetWork)) renameSync(oldWork, targetWork);
                throw error;
            }
            restoredProjects = true;
        }

        for (const name of ['secret.age', 'key.age', 'key.pub', 'browser-profile.age', 'browser-session.age']) {
            const src = path.join(backupDir, name);
            if (!existsSync(src)) continue;
            const dst = path.join(targetSystem, name);
            copyFileSync(src, dst);
            if (name !== 'key.pub') chmodSafe(dst, 0o600);
        }
        return { projects: restoredProjects, secrets: true };
    } finally {
        if (runner) runner.cleanup();
        rmSync(tempDir, { recursive: true, force: true });
    }
}

function parseCli(argv) {
    const out = { command: argv[0] || '' };
    for (let i = 1; i < argv.length; i++) {
        if (argv[i] === '--qwen') out.qwen = argv[++i] || '';
        else if (argv[i] === '--backup') out.backup = argv[++i] || '';
    }
    return out;
}

async function main() {
    const opts = parseCli(process.argv.slice(2));
    if (opts.command === 'check' && opts.qwen) {
        process.exitCode = await checkPassword(opts.qwen);
    } else if (opts.command === 'create' && opts.qwen && opts.backup) {
        process.exitCode = await createBackup(opts.qwen, opts.backup);
    } else if (opts.command === 'restore' && opts.qwen && opts.backup) {
        try {
            await restoreBackup(opts.backup, opts.qwen);
            process.exitCode = 0;
        } catch {
            process.exitCode = 1;
        }
    } else {
        process.exitCode = 1;
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main();
}
