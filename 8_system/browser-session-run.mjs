#!/usr/bin/env node
// Portable browser-session bridge for Linux and macOS. Launched by
// browser-open.sh with configuration in PC_BS_* environment variables. The
// launcher keeps its original user-facing messages; this helper only controls
// Chromium through its loopback DevTools interface and persists the encrypted
// Qwen session.
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
    hostMatches, cookieForStorage, cookieForInjection, normalizeSession,
    waitForDevTools, findPageTarget, CdpClient, readLocalStorage, injectLocalStorage,
} from './lib/browser-session.mjs';

const chrome = process.env.PC_BS_CHROME || '';
const profile = process.env.PC_BS_PROFILE || '';
const urlArg = process.env.PC_BS_URL || 'https://chat.qwen.ai';
const age = process.env.PC_BS_AGE || '';
const keyPub = process.env.PC_BS_KEYPUB || '';
const sessionEnc = process.env.PC_BS_SESSION || '';
const identity = process.env.PC_BS_IDENTITY || '';
const tmpDir = process.env.PC_BS_TMP || path.dirname(profile);
const crashDir = process.env.PC_BS_CRASHDIR || path.join(path.dirname(profile), 'crashes');
const lang = process.env.PC_BS_LANG || 'en';
const suffixes = (process.env.PC_BS_HOSTS || 'qwen.ai')
    .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const testHeadless = process.env.PC_BS_TEST_HEADLESS === '1';

let child = null;
let cdp = null;
let timer = null;
let port = 0;
let state = { version: 1, cookies: [], localStorage: {} };
let haveSession = false;

function loadSession() {
    if (!sessionEnc || !age || !identity || !existsSync(sessionEnc) || !existsSync(identity)) return null;
    const plain = path.join(tmpDir, 'browser-session.json');
    try {
        const r = spawnSync(age, ['-d', '-i', identity, '-o', plain, sessionEnc], { stdio: 'ignore' });
        if (r.status !== 0 || !existsSync(plain)) return null;
        return normalizeSession(JSON.parse(readFileSync(plain, 'utf8')));
    } catch {
        return null;
    } finally {
        rmSync(plain, { force: true });
    }
}

function saveSession(next) {
    if (!keyPub || !age || !existsSync(keyPub)) return false;
    const plain = path.join(tmpDir, 'browser-session.json');
    const part = sessionEnc + '.part';
    try {
        writeFileSync(plain, JSON.stringify({
            version: 1,
            updatedAt: new Date().toISOString(),
            cookies: next.cookies.map(cookieForStorage),
            localStorage: next.localStorage,
        }));
        const r = spawnSync(age, ['-R', keyPub, '-o', part, plain], { stdio: 'ignore' });
        if (r.status !== 0 || !existsSync(part)) throw new Error('age failed');
        try { chmodSync(part, 0o600); } catch {}
        renameSync(part, sessionEnc);
        return true;
    } catch {
        rmSync(part, { force: true });
        return false;
    } finally {
        rmSync(plain, { force: true });
    }
}

function authenticated(value) {
    if (value.cookies.some((c) => (c.name === 'token' || c.name === 'refresh_token') &&
        typeof c.value === 'string' && c.value.length > 0)) return true;
    for (const values of Object.values(value.localStorage)) {
        for (const [key, item] of Object.entries(values || {})) {
            if (/^(?:token|access_token|refresh_token)$/i.test(key) &&
                typeof item === 'string' && item.trim().length > 0) return true;
        }
    }
    return false;
}

function canonical(value) {
    const cookies = [...value.cookies].sort((a, b) =>
        (a.domain + '\u0000' + a.path + '\u0000' + a.name)
            .localeCompare(b.domain + '\u0000' + b.path + '\u0000' + b.name));
    const localStorage = {};
    for (const origin of Object.keys(value.localStorage).sort()) {
        const entries = Object.entries(value.localStorage[origin] || {}).sort(([a], [b]) => a.localeCompare(b));
        localStorage[origin] = Object.fromEntries(entries);
    }
    return JSON.stringify({ cookies, localStorage });
}

let savedCanonical = '';
let snapshotBusy = false;
async function takeSnapshot() {
    if (snapshotBusy || !cdp || cdp.closed) return;
    snapshotBusy = true;
    try {
        const all = (await cdp.send('Network.getAllCookies')).cookies || [];
        const cookies = all.filter((c) => hostMatches(c.domain, suffixes))
            .map(cookieForStorage)
            .sort((a, b) => (a.domain + '\u0000' + a.path + '\u0000' + a.name)
                .localeCompare(b.domain + '\u0000' + b.path + '\u0000' + b.name));
        let info = {};
        try {
            const r = await cdp.send('Runtime.evaluate', {
                expression: '({href:location.href,origin:location.origin,host:location.hostname})',
                returnByValue: true,
            });
            info = r.result && r.result.value ? r.result.value : {};
        } catch {}
        const onHost = typeof info.host === 'string' && hostMatches(info.host, suffixes);
        const next = { version: 1, cookies, localStorage: { ...state.localStorage } };
        if (onHost && typeof info.origin === 'string' && info.origin !== 'null') {
            const values = await readLocalStorage(cdp, info.origin);
            if (values !== null) next.localStorage[info.origin] = values;
        }
        // OAuth can finish in another tab; collect Qwen storage there too.
        try {
            const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, {
                signal: AbortSignal.timeout(2500),
            })).json();
            for (const item of Array.isArray(list) ? list : []) {
                if (item.type !== 'page' || item.id === target.id || !item.webSocketDebuggerUrl) continue;
                let extra = null;
                try {
                    extra = await CdpClient.connect(item.webSocketDebuggerUrl, 4000);
                    const r = await extra.send('Runtime.evaluate', {
                        expression: '({origin:location.origin,host:location.hostname})',
                        returnByValue: true,
                    });
                    const other = r.result && r.result.value ? r.result.value : {};
                    if (typeof other.host === 'string' && hostMatches(other.host, suffixes) &&
                        typeof other.origin === 'string' && other.origin !== 'null') {
                        const values = await readLocalStorage(extra, other.origin);
                        if (values !== null) next.localStorage[other.origin] = values;
                    }
                } catch {}
                finally { if (extra) extra.close(); }
            }
        } catch {}
        if (!authenticated(next)) {
            state = next;
            return;
        }
        const key = canonical(next);
        state = next;
        if (key === savedCanonical) return;
        if (saveSession(next)) savedCanonical = key;
    } catch {} finally {
        snapshotBusy = false;
    }
}

let target = null;
let loadResolve = null;
const loaded = new Promise((resolve) => { loadResolve = resolve; });

try {
    if (!chrome || !profile) throw new Error('browser session configuration is incomplete');
    mkdirSync(profile, { recursive: true });
    mkdirSync(tmpDir, { recursive: true });
    mkdirSync(crashDir, { recursive: true });
    if (sessionEnc && keyPub && existsSync(keyPub)) {
        const loadedSession = loadSession();
        if (loadedSession) {
            state = loadedSession;
            haveSession = true;
            savedCanonical = canonical(state);
        }
    }

    let requested = urlArg;
    try {
        const parsed = new URL(requested);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') requested = 'https://chat.qwen.ai';
    } catch { requested = 'https://chat.qwen.ai'; }

    const args = [];
    if (testHeadless) args.push('--headless=new', '--disable-gpu', '--no-sandbox');
    args.push(
        '--user-data-dir=' + profile,
        '--crash-dumps-dir=' + crashDir,
        '--no-first-run', '--no-default-browser-check',
        '--disable-sync', '--disable-background-networking',
        '--disable-breakpad', '--disable-crash-reporter', '--no-pings',
        '--password-store=basic', '--disable-features=Translate,MediaRouter',
        '--lang=' + lang,
        '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
        '--disable-blink-features=AutomationControlled', '--test-type',
        'about:blank',
    );
    child = spawn(chrome, args, { stdio: 'ignore', env: process.env });
    const childError = new Promise((_, reject) => child.once('error', reject));
    const ready = waitForDevTools(profile, child, 30000);
    ready.catch(() => {});
    port = await Promise.race([ready, childError]);
    target = await findPageTarget(port);
    cdp = await CdpClient.connect(target.webSocketDebuggerUrl);
    await cdp.send('Network.enable');
    await cdp.send('Page.enable');

    if (haveSession) {
        try {
            const cookies = state.cookies.map(cookieForInjection);
            if (cookies.length) await cdp.send('Network.setCookies', { cookies });
            for (const [origin, values] of Object.entries(state.localStorage)) {
                await injectLocalStorage(cdp, origin, values);
            }
        } catch {
            state = { version: 1, cookies: [], localStorage: {} };
            haveSession = false;
            savedCanonical = '';
        }
    }

    cdp.onEvent = (message) => {
        if (message.method === 'Page.loadEventFired') {
            if (loadResolve) { loadResolve(); loadResolve = null; }
            setTimeout(() => { void takeSnapshot(); }, 300);
        }
    };
    try {
        await cdp.send('Page.navigate', { url: requested }, 60000);
    } catch (error) {
        console.error('browser navigation warning: ' + (error && error.message ? error.message : String(error)));
    }
    timer = setInterval(() => { void takeSnapshot(); }, 2000);

    if (testHeadless) {
        await Promise.race([loaded, sleep(15000)]);
        await sleep(1200);
        await takeSnapshot();
        try {
            const r = await cdp.send('Runtime.evaluate', {
                expression: 'JSON.stringify({href:location.href,cookie:document.cookie,localStorage:Object.fromEntries(Object.entries(localStorage)),body:document.body?document.body.innerText:""})',
                returnByValue: true,
            });
            if (r.result && typeof r.result.value === 'string') console.log('BROWSER_TEST_STATE ' + r.result.value);
        } catch {}
        await takeSnapshot();
        try { await cdp.send('Browser.close'); } catch {}
        if (child.exitCode === null) {
            await Promise.race([new Promise((resolve) => child.once('close', resolve)), sleep(5000)]);
        }
        child = null;
        process.exitCode = 0;
    } else {
        if (child.exitCode === null) {
            await new Promise((resolve) => child.once('close', resolve));
        }
        child = null;
    }
} catch (error) {
    console.error('browser session error: ' + (error && error.message ? error.message : String(error)));
    if (child) {
        try { child.kill('SIGTERM'); } catch {}
        if (child.exitCode === null) {
            await Promise.race([new Promise((resolve) => child.once('close', resolve)), sleep(3000)]);
        }
        child = null;
    }
    process.exitCode = 1;
} finally {
    if (timer) clearInterval(timer);
    try { if (cdp) cdp.close(); } catch {}
}
