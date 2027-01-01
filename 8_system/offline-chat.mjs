#!/usr/bin/env node
// offline-chat.mjs - FAST offline rescue assistant.
//
//   node offline-chat.mjs <system-dir> <platform> [--once "question"]
//
// Unlike offline-run.mjs (full Qwen Code, ~9300-token agent system prompt ->
// minutes of CPU prefill), this is a lightweight chat with a SHORT system
// prompt (~150 tokens). Prefill is ~1s even on weak CPUs, so answers come in
// seconds. Starts llama-server with the bundled Qwen3-1.7B, no password, no
// secrets, nothing installed on the host.
//
// REPL commands: exit / quit / Ctrl+C to leave, /clear to reset history.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, openSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { msg } from './i18n.mjs';

const ROOT = process.argv[2];
const PLAT = process.argv[3];
const rest = process.argv.slice(4);
const onceIdx = rest.indexOf('--once');
const ONCE = onceIdx >= 0 ? rest[onceIdx + 1] : null;
function printCloseHint() {
    if (!ONCE && process.stdout.isTTY && !process.env.PC_NO_PAUSE) {
        process.stdout.write('\n' + msg('window_close_hint') + '\n');
    }
}
if (!ROOT || !PLAT) {
    console.error('usage: node offline-chat.mjs <system-dir> <platform> [--once "q"]');
    process.exit(1);
}
const OFFLINE = path.join(ROOT, '..', '7_offline');
const MODEL = path.join(OFFLINE, 'models', 'Qwen3-1.7B-Q4_K_M.gguf');
const MODEL_ID = 'qwen3-1.7b';
const IS_WIN = process.platform === 'win32';

// pick a free port: a leftover server from another session must not hijack us
async function portBusy(p) {
    try {
        await fetch(`http://127.0.0.1:${p}/health`, { signal: AbortSignal.timeout(700) });
        return true;
    } catch { return false; }
}
let PORT = Number(process.env.PC_OFFLINE_PORT || 8090);
for (let i = 0; i < 10 && await portBusy(PORT); i++) PORT++;
const BASE = `http://127.0.0.1:${PORT}`;

const SYSTEM = msg('offline_system_prompt');

function findServer() {
    const platDir = path.join(OFFLINE, 'bin', PLAT);
    const want = IS_WIN ? 'llama-server.exe' : 'llama-server';
    const stack = [platDir];
    while (stack.length) {
        const dir = stack.pop();
        for (const e of readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, e.name);
            if (e.isDirectory()) stack.push(full);
            else if (e.name === want) return full;
        }
    }
    throw new Error(msg('off_server_missing', platDir));
}
function libDir(serverExe) {
    const dir = path.dirname(serverExe);
    for (const c of [path.join(dir, 'lib'), path.join(dir, '..', 'lib')]) {
        if (existsSync(c)) return c;
    }
    const hasLibs = readdirSync(dir).some((n) =>
        /\.dll$/.test(n) || /\.so(\.|$)/.test(n) || /\.dylib(\.|$)/.test(n));
    return hasLibs ? dir : null;
}
async function waitHealth(ms) {
    const end = Date.now() + ms;
    const started = Date.now();
    let nextNotice = 15000;
    while (Date.now() < end) {
        try {
            const r = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(2000) });
            if (r.ok) return true;
        } catch { /* not up */ }
        const elapsed = Date.now() - started;
        if (!ONCE && elapsed >= nextNotice && Date.now() < end) {
            console.log(msg('off_waiting', Math.ceil(elapsed / 1000)));
            nextNotice = elapsed + 30000;
        }
        await new Promise((r) => setTimeout(r, 400));
    }
    return false;
}

const serverExe = findServer();
const libs = libDir(serverExe);
const threads = Math.min(8, os.cpus().length);
const tmp = mkdtempSync(path.join(os.tmpdir(), 'pc-qwen-chat-'));
const env = { ...process.env };
if (libs) {
    env.LD_LIBRARY_PATH = libs + (env.LD_LIBRARY_PATH ? path.delimiter + env.LD_LIBRARY_PATH : '');
    env.DYLD_LIBRARY_PATH = libs + (env.DYLD_LIBRARY_PATH ? path.delimiter + env.DYLD_LIBRARY_PATH : '');
}
const logFd = openSync(path.join(tmp, 'server.log'), 'a');
const args = ['-m', MODEL, '--host', '127.0.0.1', '--port', String(PORT),
              '-c', '16384', '-t', String(threads), '--alias', MODEL_ID,
              '--chat-template-kwargs', '{"enable_thinking":false}'];
console.log(msg('off_chat_title'));
console.log(msg('off_server_info', BASE, threads));
if (!ONCE) console.log(msg('off_loading'));
const HEALTH_TIMEOUT = Math.max(30000, Number(process.env.PC_OFFLINE_START_TIMEOUT_MS) || 300000);
let server = spawn(serverExe, args, { stdio: ['ignore', logFd, logFd], env });
let up = await waitHealth(HEALTH_TIMEOUT);
if (!up && server.exitCode !== null) {
    const retry = args.filter((a, i) =>
        !(a === '--chat-template-kwargs' || args[i - 1] === '--chat-template-kwargs'));
    server = spawn(serverExe, retry, { stdio: ['ignore', logFd, logFd], env });
    up = await waitHealth(HEALTH_TIMEOUT);
}
if (!up) {
    console.error(msg('off_server_failed', path.join(tmp, 'server.log')));
    try { server.kill(); } catch { /* ignore */ }
    printCloseHint();
    rmSync(tmp, { recursive: true, force: true });
    process.exit(1);
}
process.stdout.write(msg('off_ready'));

let history = [];
let cleaning = false;
function cleanup(code) {
    if (cleaning) return;
    cleaning = true;
    printCloseHint();
    try {
        if (IS_WIN) spawnSync('taskkill', ['/T', '/F', '/PID', String(server.pid)], { stdio: 'ignore' });
        else server.kill('SIGTERM');
    } catch { /* ignore */ }
    rmSync(tmp, { recursive: true, force: true });
    process.exit(code);
}
process.on('SIGINT', () => cleanup(130));
process.on('SIGTERM', () => cleanup(143));

async function ask(question) {
    history.push({ role: 'user', content: question });
    if (history.length > 8) history = history.slice(-8);
    const body = JSON.stringify({
        model: MODEL_ID,
        messages: [{ role: 'system', content: SYSTEM }, ...history],
        stream: true, temperature: 0, max_tokens: 512,
    });
    let text = '';
    try {
        const res = await fetch(`${BASE}/v1/chat/completions`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        process.stdout.write('qwen: ');
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop();
            for (const line of lines) {
                const s = line.trim();
                if (!s.startsWith('data:')) continue;
                const payload = s.slice(5).trim();
                if (payload === '[DONE]') continue;
                try {
                    const j = JSON.parse(payload);
                    const d = j.choices?.[0]?.delta?.content;
                    if (d) { process.stdout.write(d); text += d; }
                } catch { /* partial */ }
            }
        }
    } catch (e) {
        console.log(msg('off_request_error', e.message));
        history.pop();
        return;
    }
    process.stdout.write('\n\n');
    history.push({ role: 'assistant', content: text });
}

if (ONCE) {
    await ask(ONCE);
    cleanup(0);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const prompt = () => rl.question(msg('off_user_prompt') + ' ', async (line) => {
    const q = line.trim();
    if (!q) return prompt();
    if (/^(exit|quit|q)$/i.test(q)) { rl.close(); cleanup(0); return; }
    if (q === '/clear') { history = []; process.stdout.write(msg('off_history_cleared')); return prompt(); }
    await ask(q);
    prompt();
});
prompt();
