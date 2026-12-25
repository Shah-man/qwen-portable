#!/usr/bin/env node
// offline-run.mjs - rescue mode: run Qwen Code against a local llama.cpp
// server with the bundled Qwen3-1.7B model. No internet, no password, no
// secrets touched. The launcher calls this when the network is unavailable
// and the user agrees.
//
//   node offline-run.mjs <system-dir> <platform> [qwen args...]
//
// Starts llama-server (127.0.0.1:8090), waits for /health, runs Qwen Code
// with OpenAI-compatible env pointed at it, and shuts the server down on
// exit. To return to the cloud: exit and relaunch with internet available.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync,
         openSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { msg, OUTPUT_LANGUAGE } from './i18n.mjs';

const ROOT = process.argv[2];
const PLAT = process.argv[3];
const QWEN_ARGS = process.argv.slice(4);
if (!ROOT || !PLAT) {
    console.error('usage: node offline-run.mjs <system-dir> <platform> [args]');
    process.exit(1);
}
const OFFLINE = path.join(ROOT, '..', '7_offline');
const MODEL = path.join(OFFLINE, 'models', 'Qwen3-1.7B-Q4_K_M.gguf');
const MODEL_ID = 'qwen3-1.7b';
const IS_WIN = process.platform === 'win32';
function printCloseHint() {
    if (process.stdout.isTTY && !process.env.PC_NO_PAUSE) {
        process.stdout.write('\n' + msg('window_close_hint') + '\n');
    }
}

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
    for (const cand of [path.join(dir, 'lib'), path.join(dir, '..', 'lib')]) {
        if (existsSync(cand)) return cand;
    }
    // flat layout: shared libs sit next to the binary
    const hasLibs = readdirSync(dir).some((n) =>
        /\.dll$/.test(n) || /\.so(\.|$)/.test(n) || /\.dylib(\.|$)/.test(n));
    return hasLibs ? dir : null;
}

async function waitHealth(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const res = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(2000) });
            if (res.ok) return true;
        } catch { /* not up yet */ }
        await new Promise((r) => setTimeout(r, 500));
    }
    return false;
}

const serverExe = findServer();
const libs = libDir(serverExe);
const threads = Math.min(8, os.cpus().length);
const tmp = mkdtempSync(path.join(os.tmpdir(), 'pc-qwen-offline-'));
mkdirSync(path.join(tmp, 'config'), { recursive: true });
mkdirSync(path.join(tmp, 'runtime'), { recursive: true });
mkdirSync(path.join(tmp, 'tmp'), { recursive: true });

const settings = {
    $version: 4,
    security: { auth: { selectedType: 'openai' }, folderTrust: { enabled: false } },
    model: { name: MODEL_ID, baseUrl: `${BASE}/v1` },
    general: { enableAutoUpdate: false, outputLanguage: OUTPUT_LANGUAGE },
    ui: { autoModeAcknowledged: true },
};
writeFileSync(path.join(tmp, 'config', 'settings.json'),
              JSON.stringify(settings, null, 2) + '\n');

const env = { ...process.env };
for (const k of Object.keys(env)) {
    if (/^(QWEN|DASHSCOPE|OPENAI)/.test(k)) delete env[k];
}
Object.assign(env, {
    QWEN_HOME: path.join(tmp, 'config'),
    QWEN_RUNTIME_DIR: path.join(tmp, 'runtime'),
    TMPDIR: path.join(tmp, 'tmp'),
    OPENAI_BASE_URL: `${BASE}/v1`,
    OPENAI_API_KEY: 'local',
    OPENAI_MODEL: MODEL_ID,
});
if (libs) {
    env.LD_LIBRARY_PATH = libs + (env.LD_LIBRARY_PATH ? path.delimiter + env.LD_LIBRARY_PATH : '');
    env.DYLD_LIBRARY_PATH = libs + (env.DYLD_LIBRARY_PATH ? path.delimiter + env.DYLD_LIBRARY_PATH : '');
}

const serverLog = openSync(path.join(tmp, 'server.log'), 'a');
const serverArgs = ['-m', MODEL, '--host', '127.0.0.1', '--port', String(PORT),
                    '-c', '16384', '-t', String(threads), '--alias', MODEL_ID,
                    '--chat-template-kwargs', '{"enable_thinking":false}'];

console.log(msg('off_run_title'));
console.log(msg('off_model', MODEL));
console.log(msg('off_server_info', BASE, threads));

let server = spawn(serverExe, serverArgs, { stdio: ['ignore', serverLog, serverLog], env });
let up = await waitHealth(120000);
if (!up && server.exitCode !== null) {
    // maybe --chat-template-kwargs unsupported: retry without it
    console.log(msg('off_retry_kwargs'));
    const retryArgs = serverArgs.filter((a, i) =>
        !(a === '--chat-template-kwargs' || serverArgs[i - 1] === '--chat-template-kwargs'));
    server = spawn(serverExe, retryArgs, { stdio: ['ignore', serverLog, serverLog], env });
    up = await waitHealth(120000);
}
if (!up) {
    console.error(msg('off_run_failed', path.join(tmp, 'server.log')));
    try { server.kill(); } catch { /* ignore */ }
    printCloseHint();
    rmSync(tmp, { recursive: true, force: true });
    process.exit(1);
}
console.log(msg('off_starting_qwen'));
console.log(msg('off_back_to_cloud'));

const qwenBin = path.join(ROOT, 'bin', PLAT, 'qwen-code', 'bin',
                          IS_WIN ? 'qwen.cmd' : 'qwen');
const qwen = IS_WIN
    ? spawn('cmd.exe', ['/c', qwenBin, ...QWEN_ARGS], { stdio: 'inherit', env })
    : spawn(qwenBin, QWEN_ARGS, { stdio: 'inherit', env });

let cleaning = false;
function cleanup(code) {
    if (cleaning) return;
    cleaning = true;
    printCloseHint();
    try {
        if (IS_WIN) spawnSync('taskkill', ['/T', '/F', '/PID', String(server.pid)],
                              { stdio: 'ignore' });
        else server.kill('SIGTERM');
    } catch { /* ignore */ }
    try { qwen.kill(); } catch { /* ignore */ }
    rmSync(tmp, { recursive: true, force: true });
    process.exit(code);
}
process.on('SIGINT', () => cleanup(130));
process.on('SIGTERM', () => cleanup(143));
qwen.on('exit', (code) => cleanup(code ?? 0));
