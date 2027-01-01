#!/usr/bin/env node
// update-client.mjs - keep the portable Qwen client itself up to date.
//
//   node update-client.mjs <bin/platform-dir> <staging-dir>
//
// Compares the local client version with the newest CLI release on GitHub
// (tags vX.Y.Z), downloads the matching official archive from the same OSS
// source the builder uses, verifies sha256 against the release SHA256SUMS and
// extracts it into <staging-dir>/qwen-code. On success writes
// <staging-dir>/READY (the new version) and updates bin/VERSIONS; the
// launcher then swaps the directories AFTER this process exits (a running
// node.exe would lock its own files on Windows).
//
// Any failure is non-fatal: the launcher continues with the current client.
// Opt out: PC_QWEN_NO_UPDATE=1.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, rmSync, mkdirSync,
         readdirSync, createWriteStream, existsSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { msg, OUTPUT_LANGUAGE } from './i18n.mjs';
import { useNativeProxy } from './lib/proxy-env.mjs';
import { unzip } from './lib/unzip.mjs';

if (process.env.PC_QWEN_NO_UPDATE !== '1') useNativeProxy(import.meta.url);

const OSS = 'https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/releases/qwen-code/';
const GH = 'https://api.github.com/repos/QwenLM/qwen-code/releases?per_page=50';

const ARCHIVES = {
    'windows-x64': 'qwen-code-win-x64.zip',
    'linux-x64': 'qwen-code-linux-x64.tar.gz',
    'macos-arm64': 'qwen-code-darwin-arm64.tar.gz',
};

function vparse(v) { return v.split('.').map(Number); }
function newer(a, b) {
    const x = vparse(a), y = vparse(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const p = x[i] || 0, q = y[i] || 0;
        if (p !== q) return p > q;
    }
    return false;
}

async function getJSON(url) {
    const res = await fetch(url, {
        headers: { 'User-Agent': 'portable-qwen-updater',
                   'Accept': 'application/vnd.github+json' },
        signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

async function latestVersion() {
    const releases = await getJSON(GH);
    let best = null;
    for (const r of releases) {
        if (r.draft || r.prerelease) continue;
        const m = /^v(\d+\.\d+\.\d+)$/.exec(r.tag_name || '');
        if (m && (!best || newer(m[1], best))) best = m[1];
    }
    return best;
}

async function expectedHash(version, archiveName) {
    const res = await fetch(OSS + `v${version}/SHA256SUMS`,
                            { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`SHA256SUMS HTTP ${res.status}`);
    const text = await res.text();
    for (const line of text.split('\n')) {
        const parts = line.trim().split(/\s+/);
        if (parts.length === 2 && parts[1] === archiveName) return parts[0];
    }
    throw new Error(msg('uc_no_hash', archiveName));
}

async function download(url, dst) {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const hash = createHash('sha256');
    await pipeline(
        Readable.fromWeb(res.body),
        async function* (src) {
            for await (const chunk of src) { hash.update(chunk); yield chunk; }
        },
        createWriteStream(dst),
    );
    return hash.digest('hex');
}

function extract(archive, dest) {
    mkdirSync(dest, { recursive: true });
    if (process.platform === 'win32' && /\.zip$/i.test(archive)) return unzip(archive, dest);
    const args = process.platform === 'win32'
        ? ['-xf', archive, '-C', dest]
        : ['-xzf', archive, '-C', dest];
    const r = spawnSync('tar', args, { stdio: 'inherit' });
    if (r.status !== 0) throw new Error(msg('uc_tar_code', r.status));
}

function findRoot(dir) {
    const entries = readdirSync(dir);
    if (entries.length === 1 && entries[0] === 'qwen-code') {
        return path.join(dir, 'qwen-code');
    }
    if (entries.includes('package.json') && entries.includes('lib')) return dir;
    throw new Error(msg('uc_bad_structure', entries.slice(0, 8)));
}

async function main() {
    const [binDir, staging] = process.argv.slice(2);
    if (!binDir || !staging) {
        throw new Error('usage: node update-client.mjs <bin/platform-dir> <staging-dir>');
    }
    if (process.env.PC_QWEN_NO_UPDATE === '1') {
        console.log(msg('uc_disabled'));
        return;
    }
    const plat = path.basename(binDir);
    const archiveName = ARCHIVES[plat];
    if (!archiveName) throw new Error(msg('uc_unknown_plat', plat));

    const local = JSON.parse(readFileSync(
        path.join(binDir, 'qwen-code', 'package.json'), 'utf8')).version;
    const latest = await latestVersion();
    if (!latest) {
        console.log(msg('uc_no_releases'));
        return;
    }
    if (!newer(latest, local)) {
        console.log(msg('uc_current', local));
        return;
    }
    console.log(msg('uc_new_available', latest, local));

    const want = await expectedHash(latest, archiveName);
    mkdirSync(staging, { recursive: true });
    const archive = path.join(staging, archiveName);
    const got = await download(OSS + `v${latest}/${archiveName}`, archive);
    if (got !== want) throw new Error(msg('uc_sha_mismatch', got));
    console.log(msg('uc_sha_ok'));

    const xdir = path.join(staging, 'x');
    extract(archive, xdir);
    const root = findRoot(xdir);
    const ver = JSON.parse(readFileSync(
        path.join(root, 'package.json'), 'utf8')).version;
    if (ver !== latest) throw new Error(msg('uc_ver_mismatch', ver, latest));

    const prepared = path.join(staging, 'qwen-code');
    if (existsSync(prepared)) rmSync(prepared, { recursive: true, force: true });
    renameSync(root, prepared);
    rmSync(xdir, { recursive: true, force: true });
    rmSync(archive, { force: true });
    writeFileSync(path.join(staging, 'READY'), latest + '\n');

    const versionsFile = path.join(binDir, '..', 'VERSIONS');
    if (existsSync(versionsFile)) {
        const text = readFileSync(versionsFile, 'utf8')
            .replace(/^qwen v.*$/m, `qwen v${latest}`);
        writeFileSync(versionsFile, text);
    }
    console.log(msg('uc_prepared', local, latest));
}

main().catch((e) => {
    console.log(msg('uc_skipped', e.message));
});
