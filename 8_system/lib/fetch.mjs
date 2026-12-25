// fetch.mjs - download with progress, resume and sha256 verification.
// Node 18+ only: global fetch. No curl, no jq, no external tools.
import { createWriteStream, createReadStream, existsSync, statSync,
         renameSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as ui from './ui.mjs';
import { msg } from '../i18n.mjs';
import { resolveProxy } from './proxy-env.mjs';


// Optional proxy. Node's fetch ignores HTTP(S)_PROXY, so wire it up
// explicitly. PC_BUILD_PROXY wins over the usual environment variables.
let _dispatcher = null;
let _proxyUnavailable = false;
const SELECTED_PROXY = resolveProxy();
const PROXY = SELECTED_PROXY ? SELECTED_PROXY.url : '';
const NATIVE_PROXY = process.execArgv.includes('--use-env-proxy') ||
    (process.env.NODE_USE_ENV_PROXY === '1' &&
     process.allowedNodeEnvironmentFlags?.has('--use-env-proxy'));
async function dispatcherFor(url) {
    if (!PROXY) return undefined;
    if (/^https?:\/\/(127\.0\.0\.1|localhost)/.test(url)) return undefined;
    if (NATIVE_PROXY) return undefined;
    if (_proxyUnavailable) return undefined;
    if (!_dispatcher) {
        try {
            // Vendored MIT-licensed undici 6.29.2: proxy fallback works from
            // a GitVerse bootstrap without installing anything from npm.
            const { ProxyAgent } = await import('./vendor/undici/index.js');
            _dispatcher = new ProxyAgent(PROXY);
        } catch {
            // Node's built-in fetch works without undici; do not fail the
            // whole update just because a proxy env var is present.
            _proxyUnavailable = true;
            ui.warn(msg('proxy_no_undici'));
            return undefined;
        }
    }
    return _dispatcher;
}

// Bytes actually fetched over the network in this run.
export let NET_BYTES = 0;
export const netBytes = () => NET_BYTES;

const MB = 1048576;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function getText(url, tries = 3) {
    for (let i = 1; ; i++) {
        try {
            const r = await fetch(url, {
                dispatcher: await dispatcherFor(url),
                headers: { Accept: 'application/vnd.github+json',
                           'User-Agent': 'qwen-portable-builder' },
                signal: AbortSignal.timeout(30000),
            });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return await r.text();
        } catch (e) {
            if (i >= tries) throw new Error(`${url}: ${e.message}`);
            await sleep(1500 * i);
        }
    }
}

export async function getJson(url, tries = 3) {
    return JSON.parse(await getText(url, tries));
}

export async function sha256File(file) {
    const h = createHash('sha256');
    for await (const chunk of createReadStream(file)) h.update(chunk);
    return h.digest('hex');
}

// Download to out via out.part, rename only on success. Resumes a partial
// file when the server supports Range. Progress goes to stderr so stdout
// stays clean for piping. sha256 is verified over the WHOLE file afterwards,
// which also works after a resume.
export async function download(url, out, { sha256 = null, label = '', tries = 5 } = {}) {
    const part = out + '.part';
    const name = label || out.split(/[\\/]/).pop();
    const idleMs = Math.max(250, Number(process.env.PC_DOWNLOAD_IDLE_TIMEOUT_MS) || 60000);
    for (let attempt = 1; ; attempt++) {
        let stalled = false;
        const controller = new AbortController();
        let idleTimer;
        const armIdle = () => {
            clearTimeout(idleTimer);
            idleTimer = setTimeout(() => { stalled = true; controller.abort(); }, idleMs);
        };
        try {
            let have = existsSync(part) ? statSync(part).size : 0;
            const headers = { 'User-Agent': 'qwen-portable-builder' };
            if (have > 0) headers.Range = `bytes=${have}-`;
            armIdle();
            const r = await fetch(url, { headers, redirect: 'follow',
                                  signal: controller.signal,
                                  dispatcher: await dispatcherFor(url) });
            if (r.status === 416) { unlinkSync(part); continue; }   // stale part
            if (!r.ok && r.status !== 206) throw new Error(`HTTP ${r.status}`);
            const resumed = r.status === 206 && have > 0;
            if (!resumed) have = 0;
            const len = Number(r.headers.get('content-length') || 0);
            const total = len ? len + have : 0;
            const ws = createWriteStream(part, { flags: resumed ? 'a' : 'w' });
            let done = have, last = 0;
            const t0 = Date.now();
            const body = Readable.fromWeb(r.body);
            body.on('data', (c) => {
                armIdle(); // any received bytes prove the connection is alive
                done += c.length;
                const now = Date.now();
                if (now - last > 400) {
                    last = now;
                    const sp = (done - have) / MB / Math.max(0.001, (now - t0) / 1000);
                    ui.bar(name, done, total, sp);
                }
            });
            await pipeline(body, ws);
            NET_BYTES += done - have;
            ui.barDone(name, done, false);
            if (sha256) {
                const got = await sha256File(part);
                if (got !== sha256) {
                    unlinkSync(part);
                    throw new Error(`sha256 mismatch\n  expected ${sha256}\n  got      ${got}`);
                }
            }
            renameSync(part, out);
            return out;
        } catch (e) {
            const reason = stalled ? `no data for ${idleMs / 1000}s` : e.message;
            if (attempt >= tries) {
                try { unlinkSync(part); } catch { /* ignore */ }
                throw new Error(`${name}: ${reason}`);
            }
            process.stderr.write(`\n  retry ${attempt}/${tries - 1}: ${reason}\n`);
            await sleep(2000 * attempt);
        } finally {
            clearTimeout(idleTimer);
        }
    }
}

// Fetch only when needed: a cached file with a matching sha256 is reused
// as-is, so a repeated build costs no traffic at all.
export async function ensureFile(url, out, opts = {}) {
    if (existsSync(out) && statSync(out).size > 0) {
        if (!opts.sha256 || (await sha256File(out)) === opts.sha256) {
            ui.barDone(opts.label || out, statSync(out).size, true);
            return out;
        }
        unlinkSync(out);   // stale or corrupt: fetch again
    }
    return download(url, out, opts);
}
