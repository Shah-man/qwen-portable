// Local Chromium DevTools helpers for the portable Qwen browser session.
// The browser is controlled only through a loopback interface opened for the
// temporary profile. Cookies and site storage are transferred through CDP, so
// Windows DPAPI never needs to be bypassed.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function hostMatches(host, suffixes) {
    const h = String(host || '').replace(/^\./, '').toLowerCase();
    if (!h) return false;
    for (const raw of suffixes || []) {
        const s = String(raw || '').replace(/^\./, '').toLowerCase();
        if (s && (h === s || h.endsWith('.' + s))) return true;
    }
    return false;
}

export function cookieForStorage(cookie) {
    const out = {};
    for (const name of ['name', 'value', 'domain', 'path', 'secure', 'httpOnly',
        'sameSite', 'expires', 'session', 'partitionKey']) {
        if (cookie && cookie[name] !== undefined) out[name] = cookie[name];
    }
    if (typeof out.expires !== 'number' || !Number.isFinite(out.expires) || out.expires <= 0) out.expires = -1;
    if (typeof out.session !== 'boolean') out.session = !(out.expires > 0);
    return out;
}

export function cookieForInjection(cookie) {
    const out = { name: cookie.name, value: cookie.value };
    if (cookie.domain) out.domain = cookie.domain;
    if (cookie.path) out.path = cookie.path;
    if (cookie.secure !== undefined) out.secure = !!cookie.secure;
    if (cookie.httpOnly !== undefined) out.httpOnly = !!cookie.httpOnly;
    if (['Strict', 'Lax', 'None'].includes(cookie.sameSite)) out.sameSite = cookie.sameSite;
    if (!cookie.session && typeof cookie.expires === 'number' && cookie.expires > 0) out.expires = cookie.expires;
    if (cookie.partitionKey && typeof cookie.partitionKey === 'object') out.partitionKey = cookie.partitionKey;
    return out;
}

export function normalizeSession(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.cookies)) return null;
    const cookies = raw.cookies
        .filter((c) => c && typeof c.name === 'string' && typeof c.value === 'string' &&
            typeof c.domain === 'string')
        .map(cookieForStorage);
    const localStorage = {};
    if (raw.localStorage && typeof raw.localStorage === 'object' && !Array.isArray(raw.localStorage)) {
        for (const [origin, values] of Object.entries(raw.localStorage)) {
            if (!values || typeof values !== 'object' || Array.isArray(values)) continue;
            const clean = {};
            for (const [key, value] of Object.entries(values)) {
                if (typeof value === 'string') clean[String(key)] = value;
            }
            localStorage[String(origin)] = clean;
        }
    }
    return { version: 1, cookies, localStorage };
}

export async function waitForDevTools(userDataDir, child, timeoutMs = 30000) {
    const file = path.join(userDataDir, 'DevToolsActivePort');
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (child && child.exitCode !== null) {
            throw new Error('browser exited with code ' + child.exitCode);
        }
        try {
            const line = readFileSync(file, 'utf8').split(/\r?\n/, 1)[0].trim();
            const port = Number(line);
            if (Number.isInteger(port) && port > 0 && port < 65536) return port;
        } catch { /* not created yet */ }
        await sleep(120);
    }
    throw new Error('browser control interface did not start in time');
}

export async function findPageTarget(port, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    let last = '';
    while (Date.now() < deadline) {
        try {
            const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
                signal: AbortSignal.timeout(2500),
            });
            if (response.ok) {
                const list = await response.json();
                const page = Array.isArray(list)
                    ? list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl) : null;
                if (page) return page;
            }
        } catch (error) {
            last = error && error.message ? error.message : String(error);
        }
        await sleep(150);
    }
    throw new Error('browser page target not found' + (last ? ': ' + last : ''));
}

async function webSocketClass() {
    if (typeof globalThis.WebSocket === 'function') return globalThis.WebSocket;
    const vendor = await import('./vendor/undici/index.js');
    return vendor.WebSocket;
}

export class CdpClient {
    constructor(ws) {
        this.ws = ws;
        this.nextId = 1;
        this.pending = new Map();
        this.onEvent = null;
        this.closed = false;
        ws.addEventListener('message', (event) => {
            let message;
            try {
                message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
            } catch { return; }
            if (message.id) {
                const pending = this.pending.get(message.id);
                if (!pending) return;
                this.pending.delete(message.id);
                if (message.error) pending.reject(new Error(message.error.message || 'browser control error'));
                else pending.resolve(message.result || {});
                return;
            }
            if (this.onEvent) {
                try { this.onEvent(message); } catch { /* event listeners must not break CDP */ }
            }
        });
        ws.addEventListener('close', () => {
            this.closed = true;
            for (const pending of this.pending.values()) {
                pending.reject(new Error('browser control connection closed'));
            }
            this.pending.clear();
        });
    }

    static async connect(wsUrl, timeoutMs = 10000) {
        const WebSocketImpl = await webSocketClass();
        const ws = new WebSocketImpl(wsUrl);
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('timed out connecting to browser control interface')), timeoutMs);
            const ok = () => { clearTimeout(timer); resolve(); };
            const fail = () => { clearTimeout(timer); reject(new Error('could not connect to browser control interface')); };
            ws.addEventListener('open', ok, { once: true });
            ws.addEventListener('error', fail, { once: true });
            ws.addEventListener('close', fail, { once: true });
        });
        return new CdpClient(ws);
    }

    send(method, params = {}, timeoutMs = 15000) {
        if (this.closed) return Promise.reject(new Error('browser control connection closed'));
        return new Promise((resolve, reject) => {
            const id = this.nextId++;
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error('browser control command timed out: ' + method));
            }, timeoutMs);
            this.pending.set(id, {
                resolve: (value) => { clearTimeout(timer); resolve(value); },
                reject: (error) => { clearTimeout(timer); reject(error); },
            });
            try {
                this.ws.send(JSON.stringify({ id, method, params }));
            } catch (error) {
                clearTimeout(timer);
                this.pending.delete(id);
                reject(error);
            }
        });
    }

    close() {
        this.closed = true;
        try { this.ws.close(); } catch { /* already closed */ }
    }
}

export async function readLocalStorage(client, origin) {
    const expression = '(function(){try{if(location.origin!==' + JSON.stringify(origin) +
        ')return null;var o={};for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);o[k]=localStorage.getItem(k);}' +
        'return JSON.stringify(o);}catch(e){return null;}})()';
    try {
        const result = await client.send('Runtime.evaluate', { expression, returnByValue: true });
        const raw = result && result.result ? result.result.value : null;
        if (typeof raw !== 'string') return null;
        const values = JSON.parse(raw);
        if (!values || typeof values !== 'object' || Array.isArray(values)) return null;
        const out = {};
        for (const [key, value] of Object.entries(values)) {
            if (typeof value === 'string') out[String(key)] = value;
        }
        return out;
    } catch {
        return null;
    }
}

export async function injectLocalStorage(client, origin, values) {
    const entries = Object.entries(values || {})
        .filter(([key, value]) => typeof key === 'string' && typeof value === 'string');
    if (!entries.length) return;
    const data = JSON.stringify(Object.fromEntries(entries));
    const source = '(function(){try{if(location.origin===' + JSON.stringify(origin) +
        '){var d=' + data + ';for(var k in d){if(Object.prototype.hasOwnProperty.call(d,k))localStorage.setItem(k,d[k]);}}}catch(e){}})();';
    await client.send('Page.addScriptToEvaluateOnNewDocument', { source });
}
