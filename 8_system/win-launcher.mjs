#!/usr/bin/env node
// Unified Windows launcher. All manual .bat files call this module with a mode.
// It uses only Node built-ins and bundled binaries (age, Chromium, llama-server).
import {
    closeSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, openSync,
    readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { msg, useLang } from './i18n.mjs';
import { extractTar, packTar } from './lib/tar.mjs';
import { resolveProxy } from './lib/proxy-env.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SYS = path.join(ROOT, '8_system');
const BIN = path.join(SYS, 'bin', 'windows-x64');
const QWEN = path.join(BIN, 'qwen-code');
const AGE = path.join(BIN, 'age.exe');
const WORK = path.join(ROOT, '9_work');
const TMP_ROOT = path.join(WORK, 'tmp');
const NODE_EXE = process.execPath;
const [mode = '', ...args] = process.argv.slice(2);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sleepSync = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {} };
const newId = () => process.pid + '-' + Date.now() + '-' + randomBytes(3).toString('hex');
const norm = (p) => String(p).replace(/\\/g, '/').toLowerCase();
const CHCP = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'chcp.com');
const WINPE = process.platform === 'win32' && (process.env.TBWinPE === '1' ||
    /^[xX]:([\\/]|$)/.test(process.env.SystemDrive || '') ||
    /^[xX]:[\\/]/i.test(process.env.SystemRoot || ''));

function setUtf8Console() {
    if (process.platform !== 'win32' || !existsSync(CHCP)) return null;
    try {
        const cur = spawnSync(CHCP, [], { encoding: 'latin1', windowsHide: true, timeout: 3000 });
        const m = /(\d+)\s*$/.exec((cur.stdout || '').trim());
        const old = m ? m[1] : null;
        spawnSync(CHCP, ['65001'], { stdio: 'ignore', windowsHide: true, timeout: 3000 });
        return old;
    } catch { return null; }
}

function restoreConsole(old) {
    if (!old || process.platform !== 'win32' || !existsSync(CHCP)) return;
    try { spawnSync(CHCP, [old], { stdio: 'ignore', windowsHide: true, timeout: 3000 }); } catch {}
}

function waitChild(child) {
    return new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code) => resolve(code === null ? 1 : code));
    });
}

function makeSession(prefix, base = TMP_ROOT) {
    mkdirSync(base, { recursive: true });
    sweepStaleSessions(base);
    const dir = path.join(base, prefix + '-' + newId());
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'owner.json'), JSON.stringify({
        launcherPid: process.pid, kind: prefix, createdAt: new Date().toISOString(),
    }));
    startSessionWatcher(dir);
    return dir;
}

const sweptRoots = new Set();
function sweepStaleSessions(base) {
    if (sweptRoots.has(base)) return;
    sweptRoots.add(base);
    let entries;
    try { entries = readdirSync(base, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
        if (!entry.isDirectory() || !/^pc-(qwen|browser|offline|secrets|lang|pq|update|install)-/.test(entry.name)) continue;
        const dir = path.join(base, entry.name);
        try {
            const owner = JSON.parse(readFileSync(path.join(dir, 'owner.json'), 'utf8'));
            let alive = false;
            for (const pid of [owner.launcherPid, owner.qwenPid]) {
                if (!pid) continue;
                try { process.kill(pid, 0); alive = true; break; } catch {}
            }
            if (!alive) rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
        } catch {
            // Sessions from the first 0.1.26 preview had no owner.json. Only
            // the offline prefix is known to be ours; leave other old dirs.
            if (/^pc-offline-/.test(entry.name)) {
                try { rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); } catch {}
            }
        }
    }
}

function isolateEnvironment(session, { qwenHome = false } = {}) {
    for (const key of Object.keys(process.env)) {
        if (/^(QWEN|DASHSCOPE|OPENAI)/i.test(key)) delete process.env[key];
    }
    delete process.env.NODE_OPTIONS;
    const home = path.join(session, 'home');
    const appData = path.join(session, 'appdata');
    const local = path.join(session, 'localappdata');
    for (const d of [home, appData, local, path.join(session, 'tmp')]) mkdirSync(d, { recursive: true });
    Object.assign(process.env, {
        TEMP: path.join(session, 'tmp'), TMP: path.join(session, 'tmp'), TMPDIR: path.join(session, 'tmp'),
        HOME: home, USERPROFILE: home, APPDATA: appData, LOCALAPPDATA: local,
        XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.local', 'share'),
        XDG_CACHE_HOME: path.join(home, '.cache'), npm_config_cache: path.join(home, '.npm'),
    });
    if (qwenHome) {
        process.env.QWEN_HOME = path.join(session, 'config');
        process.env.QWEN_RUNTIME_DIR = path.join(session, 'runtime');
        process.env.QWEN_CODE_LAUNCHER_PATH = path.join(QWEN, 'bin', 'qwen.cmd');
    }
    return process.env;
}

function removeSession(dir) {
    if (!dir || path.resolve(dir) === path.resolve(ROOT)) return;
    for (let i = 0; i < 20; i++) {
        try { rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 150 }); } catch {}
        if (!existsSync(dir)) return;
        sleepSync(150);
    }
}

function runSync(argsForNode, opts = {}) {
    return spawnSync(NODE_EXE, argsForNode, { stdio: 'inherit', env: process.env, ...opts }).status ?? 1;
}

function age(argsAge, opts = {}) {
    return spawnSync(AGE, argsAge, { env: process.env, windowsHide: false, ...opts });
}

function isElevated() {
    if (process.platform !== 'win32') return true;
    const w = spawnSync('whoami.exe', ['/groups', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });
    if (w.status === 0 && /S-1-(16-(12288|16384)|5-18)\b/.test(w.stdout || '')) return true;
    return spawnSync('net.exe', ['session'], { stdio: 'ignore', windowsHide: true }).status === 0;
}

function quoteCmd(value) {
    return '"' + String(value).replace(/"/g, '""') + '"';
}

async function elevateInstall(rest) {
    const bat = path.join(ROOT, '5_setup', 'install-qwen-portable.bat');
    if (!existsSync(bat)) { console.error(msg('setup_admin_failed')); return 1; }
    const ps = ['powershell.exe', 'pwsh.exe'].find((name) => {
        if (name === 'powershell.exe') {
            const full = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', name);
            return existsSync(full);
        }
        return spawnSync(name, ['-NoProfile', '-Command', 'exit 0'], { stdio: 'ignore', windowsHide: true }).status === 0;
    });
    if (!ps) { console.error(msg('setup_admin_failed')); return 1; }
    console.log(msg('setup_requesting_admin'));
    process.env.PC_ELEVATE_BAT = bat;
    process.env.PC_ELEVATE_ARGS = rest.filter((x) => x !== '--elevated')
        .map((x) => /[\s"&|<>^]/.test(x) ? quoteCmd(x) : x).join(' ');
    const script = "$a = '/d /c call \"' + $env:PC_ELEVATE_BAT + '\" --elevated ' + $env:PC_ELEVATE_ARGS; " +
        "Start-Process -FilePath $env:ComSpec -ArgumentList $a -Verb RunAs";
    const r = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
        stdio: 'inherit', env: process.env, windowsHide: false,
    });
    return r.status ?? 1;
}

function startSessionWatcher(session) {
    try {
        const child = spawn(NODE_EXE, [fileURLToPath(import.meta.url), 'watch-session', session, String(process.pid)], {
            detached: true, stdio: 'ignore', windowsHide: true, env: process.env,
        });
        child.unref();
    } catch { /* best effort: normal cleanup still runs in finally */ }
}

async function watchSession(session, parentPid) {
    const parent = Number(parentPid);
    const alive = () => { try { process.kill(parent, 0); return true; } catch { return false; } };
    while (existsSync(session) && alive()) await sleep(500);
    if (!existsSync(session)) return 0;
    // Give the foreground launcher time to save credentials and clean normally.
    await sleep(2500);
    if (!existsSync(session)) return 0;
    try {
        const owner = JSON.parse(readFileSync(path.join(session, 'owner.json'), 'utf8'));
        if (owner.qwenPid) spawnSync('taskkill.exe', ['/PID', String(owner.qwenPid), '/T', '/F'],
            { stdio: 'ignore', windowsHide: true });
    } catch {}
    for (let i = 0; i < 40 && existsSync(session); i++) {
        try { rmSync(session, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); } catch {}
        if (existsSync(session)) await sleep(250);
    }
    return 0;
}

async function onlineCheck() {
    let dispatcher;
    try {
        const proxy = resolveProxy();
        if (proxy && proxy.url) {
            const { ProxyAgent } = await import('./lib/vendor/undici/index.js');
            dispatcher = new ProxyAgent(proxy.url);
        }
    } catch { /* direct connection remains available */ }
    for (const url of ['https://api.qwen.ai/compatible-mode/v1/models', 'https://chat.qwen.ai']) {
        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 10000);
            try { await fetch(url, { signal: controller.signal, redirect: 'manual', dispatcher }); return true; }
            finally { clearTimeout(timer); }
        } catch {}
    }
    return false;
}

async function decryptCloudSecrets(session) {
    const sdir = path.join(session, 's');
    mkdirSync(sdir, { recursive: true });
    const archive = path.join(sdir, 'secret.tar');
    for (let attempt = 1; attempt <= 3; attempt++) {
        rmSync(archive, { force: true });
        const r = age(['-d', '-i', path.join(SYS, 'key.age'), '-o', archive, path.join(SYS, 'secret.age')], {
            stdio: ['inherit', 'ignore', 'pipe'], encoding: 'utf8',
        });
        if (r.status === 0) {
            try { await extractTar(archive, sdir); } finally { rmSync(archive, { force: true }); }
            return true;
        }
        rmSync(archive, { force: true });
        const wrong = /incorrect passphrase/i.test((r.stderr || '') + (r.stdout || ''));
        if (!wrong) {
            if (r.stderr) process.stderr.write(r.stderr);
            console.error(msg('win_decrypt_failed'));
            return false;
        }
        if (attempt < 3) console.log(msg('win_wrong_password_retry'));
        else console.log(msg('win_wrong_password_3'));
    }
    return false;
}

function updateBundledClient() {
    const script = path.join(SYS, 'update-client.mjs');
    if (!existsSync(script)) return true;
    const staging = path.join(BIN, '.update');
    const old = QWEN + '.old';
    rmSync(staging, { recursive: true, force: true });
    rmSync(old, { recursive: true, force: true });
    console.log(msg('win_update_check'));
    runSync([script, BIN, staging]);
    const ready = path.join(staging, 'READY');
    if (!existsSync(ready)) { rmSync(staging, { recursive: true, force: true }); return true; }
    const version = readFileSync(ready, 'utf8').trim();
    console.log(msg('win_updating', version));
    try {
        renameSync(QWEN, old);
        try { renameSync(path.join(staging, 'qwen-code'), QWEN); }
        catch (error) { try { renameSync(old, QWEN); } catch {} throw error; }
        try { rmSync(old, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 }); } catch {}
        console.log(msg('win_updated', version));
    } catch {
        console.log(msg('win_update_failed'));
    }
    rmSync(staging, { recursive: true, force: true });
    return true;
}

async function saveCloudLogin(session) {
    const configCreds = path.join(session, 'config', 'subscription_credentials.json');
    const oldCreds = path.join(session, 's', 'subscription_credentials.json');
    const keyPub = path.join(SYS, 'key.pub');
    if (!existsSync(configCreds) || !existsSync(keyPub)) return;
    if (existsSync(oldCreds) && readFileSync(configCreds).equals(readFileSync(oldCreds))) return;
    console.log(msg('win_saving_login'));
    const tar = path.join(session, 's', 'new.tar');
    const part = path.join(SYS, 'secret.age.part');
    try {
        await packTar(path.join(session, 'config'), tar, ['subscription_credentials.json']);
        const r = age(['-R', keyPub, '-o', part, tar], { stdio: 'ignore' });
        if (r.status !== 0 || !existsSync(part)) throw new Error('age failed');
        renameSync(part, path.join(SYS, 'secret.age'));
        console.log(msg('win_secret_updated'));
    } catch {
        rmSync(part, { force: true });
        console.log(msg('win_secret_save_failed'));
    } finally { rmSync(tar, { force: true }); }
}

async function cloud(extraArgs) {
    const session = makeSession('pc-qwen');
    isolateEnvironment(session, { qwenHome: true });
    const config = process.env.QWEN_HOME;
    try {
        for (const d of [config, process.env.QWEN_RUNTIME_DIR, path.join(session, 'tmp'), path.join(session, 's')]) {
            mkdirSync(d, { recursive: true });
        }
        if (!existsSync(AGE) || !existsSync(path.join(QWEN, 'lib', 'cli-entry.js'))) {
            console.error(msg('win_bin_missing', SYS));
            return 1;
        }
        if (!existsSync(path.join(SYS, 'secret.age')) || !existsSync(path.join(SYS, 'key.age'))) {
            const rc = runSync([path.join(SYS, 'secrets.mjs'), '--first-run']);
            if (rc !== 0 || !existsSync(path.join(SYS, 'secret.age'))) return 1;
        }
        if (!await onlineCheck()) {
            console.error(msg('win_no_internet'));
            console.error(msg('win_offline_hint'));
            console.error('  3_offline-start\\Windows.bat');
            return 0;
        }
        console.log(msg('win_temp_folder', session));
        console.log(msg('win_temp_note'));
        updateBundledClient();
        console.log(msg('win_decrypt'));
        if (!await decryptCloudSecrets(session)) return 1;
        cpSync(path.join(SYS, 'defaults'), config, { recursive: true, force: true });
        const incoming = path.join(session, 's', 'subscription_credentials.json');
        if (existsSync(incoming)) copyFileSync(incoming, path.join(config, 'subscription_credentials.json'));
        else { console.log(msg('win_no_login')); console.log(msg('win_login_autosave')); }
        console.log(msg('win_model_check'));
        runSync([path.join(SYS, 'check-model.mjs'), path.join(config, 'settings.json')]);
        let useHook = false;
        if (existsSync(path.join(SYS, 'browser', 'windows-x64', 'chrome.exe')) &&
            existsSync(path.join(SYS, 'lib', 'qwen-browser-hook.cjs'))) {
            useHook = true;
            process.env.PC_USE_PORTABLE_HOOK = '1';
            console.log(msg('win_login_browser_hint'));
        }
        console.log(msg('win_starting', WORK));
        mkdirSync(WORK, { recursive: true });
        const entry = path.join(QWEN, 'lib', 'cli-entry.js');
        const hook = path.join(SYS, 'lib', 'qwen-browser-hook.cjs');
        // Old WinPE console fonts lack the glyphs used by OpenTUI's animated
        // status line. Qwen's official plain-text accessibility mode avoids
        // those artifacts while keeping the same interactive CLI and model.
        const cliArgs = WINPE && !extraArgs.includes('--screen-reader')
            ? [...extraArgs, '--screen-reader'] : extraArgs;
        const child = useHook
            ? spawn(NODE_EXE, ['--require', hook, entry, ...cliArgs], { cwd: WORK, stdio: 'inherit', env: process.env })
            : spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'call', path.join(QWEN, 'bin', 'qwen.cmd'), ...cliArgs],
                { cwd: WORK, stdio: 'inherit', env: process.env });
        writeFileSync(path.join(session, 'owner.json'), JSON.stringify({ qwenPid: child.pid, launcherPid: process.pid }));
        process.on('SIGINT', () => {});
        let rc = 1;
        try { rc = await waitChild(child); } catch {}
        await saveCloudLogin(session);
        console.log(msg('win_exiting'));
        return rc;
    } catch (error) {
        console.error(error && error.message ? error.message : String(error));
        return 1;
    } finally {
        removeSession(session);
    }
}

async function browser(extraArgs) {
    const session = makeSession('pc-browser');
    isolateEnvironment(session);
    const prof = path.join(session, 'profile');
    const chrome = path.join(SYS, 'browser', 'windows-x64', 'chrome.exe');
    const enc = path.join(SYS, 'browser-profile.age');
    const keyAge = path.join(SYS, 'key.age');
    const keyPub = path.join(SYS, 'key.pub');
    try {
        mkdirSync(prof, { recursive: true });
        if (!existsSync(chrome)) {
            console.error('browser not found: ' + chrome + ' (run install-qwen-portable.bat)');
            return 1;
        }
        console.log(msg('br_title'));
        if (!WINPE) console.log(msg('br_windows_temp'));
        let restored = false;
        if (!WINPE && existsSync(enc) && existsSync(keyAge)) {
            const id = path.join(session, 'age-id');
            const pt = path.join(session, 'profile.tar');
            try {
                const identity = age(['-d', '-o', id, keyAge], { stdio: ['inherit', 'ignore', 'inherit'] });
                if (identity.status === 0 && existsSync(id)) {
                    const profDecrypt = age(['-d', '-i', id, '-o', pt, enc], { stdio: ['ignore', 'ignore', 'ignore'] });
                    if (profDecrypt.status === 0 && existsSync(pt)) {
                        await extractTar(pt, prof);
                        restored = true;
                    }
                }
            } catch { restored = false; }
            finally { rmSync(id, { force: true }); rmSync(pt, { force: true }); }
        }
        let lang = 'en', loc = 'en-US';
        try {
            if (/^LANG=ru/m.test(readFileSync(path.join(SYS, 'lang.conf'), 'utf8'))) { lang = 'ru'; loc = 'ru-RU'; }
        } catch {}
        if (WINPE) console.log(msg('br_winpe_new_profile'));
        else console.log(msg(restored ? 'br_restored' : 'br_new_profile'));
        if (!WINPE) console.log(msg('br_close_saves'));
        console.log(msg('br_windows_minimize'));
        let url = extraArgs.find((a) => !a.startsWith('-')) || process.env.PC_BROWSER_AUTH_URL || 'https://chat.qwen.ai';
        try {
            const u = new URL(url);
            if (u.protocol !== 'https:' && u.protocol !== 'http:') url = 'https://chat.qwen.ai';
        } catch { url = 'https://chat.qwen.ai'; }
        const testFlags = process.env.PC_QWEN_BROWSER_TEST_HEADLESS === '1'
            ? ['--headless=new', '--disable-gpu', '--no-sandbox', '--dump-dom']
            : extraArgs.filter((a) => /^(--headless(?:=.*)?|--disable-gpu|--dump-dom|--no-sandbox|--disable-dev-shm-usage|--screenshot=.*)$/.test(a));
        const cargs = [...testFlags, '--user-data-dir=' + prof, '--no-first-run', '--no-default-browser-check',
            '--disable-sync', '--disable-background-networking', '--disable-breakpad',
            '--disable-crash-reporter', '--no-pings', '--password-store=basic',
            '--disable-features=Translate,MediaRouter', '--lang=' + lang, url];
        try {
            const child = spawn(chrome, cargs, { cwd: session, stdio: 'ignore', env: process.env, windowsHide: false });
            await waitChild(child);
        } catch (error) { console.error(error.message); return 1; }
        if (!WINPE && existsSync(keyPub)) {
            const pt = path.join(session, 'profile.tar');
            const part = enc + '.part';
            const excluded = new Set(['default/cache', 'default/code cache', 'gpucache', 'singletonlock', 'singletonsocket', 'singletoncookie']);
            const skip = (rel) => {
                const k = rel.toLowerCase();
                for (const e of excluded) if (k === e || k.startsWith(e + '/')) return true;
                return false;
            };
            try {
                const top = readdirSync(prof);
                if (top.length) {
                    await packTar(prof, pt, top, { exclude: skip });
                    const r = age(['-R', keyPub, '-o', part, pt], { stdio: 'ignore' });
                    if (r.status === 0 && existsSync(part)) {
                        rmSync(enc, { force: true });
                        renameSync(part, enc);
                    }
                }
            } catch { /* keep the previous encrypted profile */ }
            finally { rmSync(pt, { force: true }); rmSync(part, { force: true }); }
        }
        return 0;
    } finally { removeSession(session); }
}

async function offline(extraArgs) {
    const session = makeSession('pc-offline');
    isolateEnvironment(session);
    try {
        const chat = path.join(SYS, 'offline-chat.mjs');
        const model = path.join(ROOT, '7_offline', 'models', 'Qwen3-1.7B-Q4_K_M.gguf');
        if (!existsSync(chat) || !existsSync(model)) { console.error(msg('win_offline_missing')); return 1; }
        mkdirSync(WORK, { recursive: true });
        const child = spawn(NODE_EXE, [chat, SYS, 'windows-x64', ...extraArgs], {
            cwd: ROOT, stdio: 'inherit', env: process.env,
        });
        try {
            const ownerFile = path.join(session, 'owner.json');
            const owner = JSON.parse(readFileSync(ownerFile, 'utf8'));
            owner.qwenPid = child.pid;
            writeFileSync(ownerFile, JSON.stringify(owner));
        } catch {}
        return await waitChild(child);
    } finally { removeSession(session); }
}

async function secrets(extraArgs) {
    const session = makeSession('pc-secrets');
    isolateEnvironment(session);
    try { return runSync([path.join(SYS, 'secrets.mjs'), ...extraArgs], { cwd: ROOT }); }
    finally { removeSession(session); }
}

async function language(code) {
    if (code !== 'en' && code !== 'ru') return 1;
    const session = makeSession('pc-lang');
    isolateEnvironment(session);
    try {
        const rc = runSync([path.join(SYS, 'set-lang.mjs'), code], { cwd: ROOT });
        if (rc === 0 && process.stdin.isTTY && !process.env.PC_NO_PAUSE) await sleep(900);
        return rc;
    } finally { removeSession(session); }
}

async function pq(extraArgs) {
    if ((extraArgs[0] || '').toLowerCase() === 'update') return update(extraArgs.slice(1));
    const session = makeSession('pc-pq');
    isolateEnvironment(session);
    try {
        const r = spawnSync(NODE_EXE, [path.join(SYS, 'pq.mjs'), ...extraArgs], {
            cwd: ROOT, stdio: 'inherit', env: process.env,
        });
        return r.status ?? 1;
    } finally { removeSession(session); }
}

function update(extraArgs) {
    const session = makeSession('pc-update');
    isolateEnvironment(session);
    try {
        const node = path.join(session, 'node.exe');
        copyFileSync(NODE_EXE, node);
        const installer = path.join(ROOT, '5_setup', 'install-qwen-portable.mjs');
        if (!existsSync(installer)) { console.error('installer not found'); return 1; }
        const r = spawnSync(node, [installer, ...extraArgs], {
            cwd: ROOT, stdio: 'inherit', env: process.env, windowsHide: false,
        });
        return r.status ?? 1;
    } finally {
        removeSession(session);
    }
}

function install(extraArgs) {
    const rest = extraArgs.filter((x) => x !== '--elevated');
    if (!isElevated()) return elevateInstall(rest);
    const session = makeSession('pc-install');
    isolateEnvironment(session);
    try {
        const node = path.join(session, 'node.exe');
        copyFileSync(NODE_EXE, node);
        const installer = path.join(ROOT, '5_setup', 'install-qwen-portable.mjs');
        if (!existsSync(installer)) { console.error('installer not found'); return 1; }
        const r = spawnSync(node, [installer, ...rest], {
            cwd: ROOT, stdio: 'inherit', env: process.env, windowsHide: false,
        });
        return r.status ?? 1;
    } finally {
        removeSession(session);
    }
}

function applyTree(src, dest) {
    sleepSync(900);
    let lastError;
    for (let i = 0; i < 20; i++) {
        try {
            if (!existsSync(src)) return 0;
            mkdirSync(dest, { recursive: true });
            for (const entry of readdirSync(src)) {
                cpSync(path.join(src, entry), path.join(dest, entry), { recursive: true, force: true });
            }
            rmSync(src, { recursive: true, force: true });
            return 0;
        } catch (error) { lastError = error; sleepSync(250); }
    }
    return 1;
}

const tables = new Map();
function loadTable(targetRoot, lang) {
    const tableRoot = existsSync(path.join(targetRoot, '8_system', 'messages.tsv'))
        ? path.join(targetRoot, '8_system') : SYS;
    const cacheKey = tableRoot + '\0' + lang;
    if (tables.has(cacheKey)) return tables.get(cacheKey);
    const table = new Map();
    for (const line of readFileSync(path.join(tableRoot, 'messages.tsv'), 'utf8').split(/\r?\n/)) {
        const i = line.indexOf('\t'), j = line.indexOf('\t', i + 1);
        if (i < 0 || j < 0) continue;
        const key = line.slice(0, i), l = line.slice(i + 1, j), text = line.slice(j + 1);
        if (!table.has(key)) table.set(key, {});
        table.get(key)[l] = text;
    }
    tables.set(cacheKey, table);
    return table;
}
function tableText(targetRoot, lang, key, ...values) {
    const row = loadTable(targetRoot, lang).get(key) || {};
    let text = row[lang] ?? row.en ?? key;
    values.forEach((v, i) => { text = text.split('{' + i + '}').join(String(v)); });
    return text;
}

async function readLine(prompt) {
    process.stdout.write(prompt);
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try { return (await rl.question('')).trim(); } finally { rl.close(); }
}

function removeExcept(dir, keepBat) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (keepBat && full.toLowerCase() === keepBat.toLowerCase()) continue;
        if (keepBat && entry.isDirectory() && keepBat.toLowerCase().startsWith(full.toLowerCase() + path.sep)) {
            removeExcept(full, keepBat);
            continue;
        }
        rmSync(full, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
    }
}

function scheduleDelete(target, delayPings = 4) {
    if (!target) return;
    const command = `ping -n ${delayPings} 127.0.0.1 >nul & rmdir /s /q "${target}" >nul 2>nul`;
    try {
        const helper = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${command}"`], {
            detached: true, stdio: 'ignore', windowsHide: true, env: process.env,
            cwd: process.env.SystemRoot || 'C:\\Windows',
            windowsVerbatimArguments: true,
        });
        helper.unref();
    } catch {}
}

async function uninstallWorker(q, keepBat, workerDir) {
    process.chdir(process.env.SystemRoot || 'C:\\Windows');
    let lang = 'en';
    try { if (/^LANG=ru\r?$/m.test(readFileSync(path.join(q, '8_system', 'lang.conf'), 'utf8'))) lang = 'ru'; } catch {}
    const T = (k, ...v) => tableText(q, lang, k, ...v);
    await sleep(1200);
    if (!existsSync(path.join(q, '8_system', 'start.sh'))) {
        console.log(T('uninst_not_qwen', q)); return 1;
    }
    const resolved = path.resolve(q);
    q = resolved;
    console.log('\n' + T('uninst_folder', q));
    console.log(T('uninst_warning1')); console.log(T('uninst_warning2') + '\n');
    const answer = await readLine(T('uninst_backup_q') + ' ');
    let backup = '';
    if (!/^(n|no)$/i.test(answer)) {
        const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
        backup = q + '-backup-' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' +
            p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds()) + '-' + process.pid;
        if (!existsSync(path.join(q, '8_system', 'key.age')) || !existsSync(path.join(q, '8_system', 'key.pub'))) {
            console.log(T('uninst_no_keys')); return 1;
        }
        console.log(T('uninst_pw_warn')); console.log(T('uninst_pw_check'));
        let r;
        try {
            r = spawnSync(process.execPath, [path.join(q, '8_system', 'qwen-backup.mjs'), 'create', '--qwen', q, '--backup', backup],
                { stdio: 'inherit', env: process.env });
        } catch { r = { status: 1 }; }
        if (r.status === 0) console.log(T('uninst_backup_saved', backup));
        else if (r.status === 2) { console.log(T('uninst_bad_password')); return 1; }
        else if (r.status === 3) { console.log(T('uninst_no_keys')); return 1; }
        else { console.log(T('uninst_backup_failed', 'Node tar/age')); return 1; }
    }
    if (!backup && existsSync(path.join(q, '8_system', 'key.age'))) {
        console.log(T('uninst_pw_check'));
        const r = spawnSync(process.execPath, [path.join(q, '8_system', 'qwen-backup.mjs'), 'check', '--qwen', q],
            { stdio: 'inherit', env: process.env });
        if (r.status === 2) { console.log(T('uninst_bad_password')); return 1; }
        if (r.status !== 0) { console.log(T('uninst_check_failed')); return 1; }
    }
    const word = T('uninst_yes_word');
    const reply = await readLine('\n' + T('uninst_confirm', q) + ' ');
    if (reply.toLowerCase() !== word.toLowerCase()) { console.log(T('uninst_cancelled')); return 2; }
    let rc = 0;
    for (let i = 0; i < 3 && rc === 0; i++) {
        try {
            if (keepBat && keepBat.toLowerCase().startsWith(q.toLowerCase() + path.sep) && existsSync(keepBat)) {
                removeExcept(q, keepBat);
            } else rmSync(q, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
            rc = 1;
            if (!keepBat && !existsSync(q)) rc = 0;
            if (keepBat && existsSync(q)) {
                const rest = readdirSync(q, { recursive: true, withFileTypes: true })
                    .filter((e) => e.isFile() || e.isSymbolicLink()).map((e) => path.join(e.parentPath || e.path, e.name));
                if (!rest.some((x) => path.resolve(x).toLowerCase() !== path.resolve(keepBat).toLowerCase())) rc = 0;
            }
        } catch { rc = 1; }
        if (rc !== 0) await sleep(350);
    }
    if (rc !== 0) { console.log(T('uninst_delete_error', q)); return 1; }
    console.log(T('uninst_removed', q));
    // cmd.exe still holds the running .bat. Remove the remaining empty
    // skeleton just after this worker exits and releases its own handles.
    try { rmSync(q, { recursive: true, force: true, maxRetries: 1 }); } catch {}
    if (existsSync(q)) scheduleDelete(q);
    return 0;
}

async function uninstall(extraArgs) {
    const positional = extraArgs.filter((x) => x && !x.startsWith('--') && x !== '--elevated');
    let q = positional[0] || ROOT;
    q = path.resolve(q.replace(/[\\/]+$/, ''));
    if (!existsSync(path.join(q, '8_system', 'start.sh'))) {
        // Preserve the original default: <launcher parent>\QWEN when this is not a QWEN tree.
        q = path.resolve(ROOT, '..', 'QWEN');
    }
    const tempBase = path.dirname(q);
    try {
        for (const entry of readdirSync(tempBase, { withFileTypes: true })) {
            if (entry.isDirectory() && /^\.qwen-uninstall-/i.test(entry.name)) {
                const old = path.join(tempBase, entry.name);
                let used = false;
                try {
                    const pid = Number(readFileSync(path.join(old, 'worker.pid'), 'utf8'));
                    if (pid > 0) { try { process.kill(pid, 0); used = true; } catch {} }
                } catch {}
                if (!used) { try { rmSync(old, { recursive: true, force: true }); } catch {} }
            }
        }
    } catch {}
    const workerDir = path.join(tempBase, '.qwen-uninstall-' + newId());
    mkdirSync(workerDir, { recursive: true });
    const workerExe = path.join(workerDir, 'node.exe');
    copyFileSync(NODE_EXE, workerExe);
    const keepBat = process.env.QWEN_UNINSTALL_KEEP_BAT || path.join(q, '5_setup', 'uninstall-qwen-portable.bat');
    const worker = spawn(workerExe, [fileURLToPath(import.meta.url), 'uninstall-worker', q, keepBat, workerDir], {
        detached: true, stdio: 'inherit', windowsHide: false, cwd: process.env.SystemRoot || 'C:\\Windows',
        env: { ...process.env, PC_UNINSTALL_WORKER: workerDir },
    });
    const pidFile = path.join(workerDir, 'worker.pid');
    writeFileSync(pidFile, String(worker.pid));
    worker.unref();
    return 0;
}

async function main() {
    switch (mode) {
        case 'cloud': return await cloud(args);
        case 'browser': return await browser(args);
        case 'offline': return await offline(args);
        case 'secrets': return await secrets(args);
        case 'language': return await language(args[0]);
        case 'pq': return await pq(args);
        case 'update': return update(args);
        case 'install': return install(args);
        case 'apply-tree': return applyTree(args[0], args[1]);
        case 'watch-session': return await watchSession(args[0], args[1]);
        case 'uninstall': return await uninstall(args);
        case 'uninstall-worker': {
            try { return await uninstallWorker(args[0], args[1], args[2]); }
            finally { scheduleDelete(args[2], 4); }
        }
        default:
            console.error('Unknown Windows launcher mode: ' + mode);
            return 2;
    }
}

const noConsoleModes = new Set(['watch-session', 'apply-tree', 'uninstall']);
async function runEntry() {
    const oldCodePage = noConsoleModes.has(mode) ? null : setUtf8Console();
    try {
        const code = await main();
        return Number.isInteger(code) ? code : 1;
    } catch (error) {
        console.error(error && error.stack ? error.stack : String(error));
        return 1;
    } finally {
        restoreConsole(oldCodePage);
    }
}

export { saveCloudLogin };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    runEntry().then((code) => { process.exitCode = code; });
}
