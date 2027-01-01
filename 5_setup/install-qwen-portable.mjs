#!/usr/bin/env node
// install-qwen-portable.mjs - cross-platform builder for the portable Qwen Code drive.
// One code path for Linux, Windows and macOS. Needs only Node 18+ and tar.
//
//   node install-qwen-portable.mjs <path-to-drive> [--force] [--lang en|ru] [--only qwen,age,...] [--restore backup-folder]
//
// Creates or updates <path>/QWEN. Re-running updates only what changed.
// Secrets (secret.age, key.age, key.pub) and 9_work/ are never touched.
import { existsSync, mkdirSync, statSync, readFileSync, writeFileSync,
         readdirSync, rmSync, renameSync, copyFileSync, chmodSync, cpSync,
         symlinkSync, readlinkSync, lstatSync, createReadStream, createWriteStream, statfsSync,
         accessSync, constants as fsConstants } from 'node:fs';
import { promises as fsp } from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getText, getJson, download, ensureFile, netBytes, sha256File } from '../8_system/lib/fetch.mjs';
import * as ui from '../8_system/lib/ui.mjs';
import { unzip } from '../8_system/lib/unzip.mjs';
import { setPortableTarModes, extractTarGzPortable, packPortableTarGz } from '../8_system/lib/tar-modes.mjs';
import { packTar as packTarPortable, extractTar as extractTarPortable } from '../8_system/lib/tar.mjs';
import { msg, useLang } from '../8_system/i18n.mjs';
import { useNativeProxy } from '../8_system/lib/proxy-env.mjs';
import { isBackupDir, restoreBackup, restoreData, targetHasData } from '../8_system/qwen-backup.mjs';

useNativeProxy(import.meta.url);

const HERE = path.dirname(fileURLToPath(import.meta.url));
// Sources sit one level up when this file lives in 5_setup/ (repo or drive).
const SRC = existsSync(path.join(HERE, '..', '8_system'))
    ? path.resolve(HERE, '..') : HERE;
function portableVersion(root) {
    try {
        const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
        return typeof pkg.version === 'string' ? pkg.version : '';
    } catch { return ''; }
}
let PORTABLE_VERSION = portableVersion(SRC);
const PLATFORMS = ['linux-x64', 'windows-x64', 'macos-arm64'];
const GITHUB_RELEASES_URL = 'https://api.github.com/repos/Shah-man/qwen-portable/releases/latest';
function isNewerVersion(candidate, current) {
    const parts = (v) => String(v || '').replace(/^v/i, '').split(/[.+-]/)
        .slice(0, 3).map((x) => parseInt(x, 10) || 0);
    const a = parts(candidate), b = parts(current);
    for (let i = 0; i < 3; i++) {
        if (a[i] !== b[i]) return a[i] > b[i];
    }
    return false;
}
// The official Qwen repo ships only Q8_0; Q4_K_M comes from community quants.
// Both mirrors keep the same weights; the file name on the drive stays stable
// because offline-chat.mjs / offline-run.mjs look for it by that name.
const MODEL_SOURCES = [
    'https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf',
    'https://huggingface.co/bartowski/Qwen_Qwen3-1.7B-GGUF/resolve/main/Qwen_Qwen3-1.7B-Q4_K_M.gguf',
];
const OSS_BASE = 'https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/releases/qwen-code';
const GH_QWEN = 'https://github.com/QwenLM/qwen-code/releases/download';
// Ready-made macOS browser: tar.gz keeps the .app symlinks exFAT cannot store.
// Set MAC_MIRROR_URL here after publishing the mirror release, or use
// PC_MAC_BROWSER_URL in the environment. Empty means: build it on a Mac.
const MAC_MIRROR_URL = '';

const log = (...a) => ui.note(a.join(' '));
const die = (m) => { ui.fail(m); process.exit(1); };
function failUnexpected(error) {
    const detail = error && error.message ? error.message : String(error);
    try { ui.fail(detail); } catch { console.error(detail); }
    process.exit(1);
}
process.on('uncaughtException', failUnexpected);
process.on('unhandledRejection', failUnexpected);

// ---------------------------------------------------------------- discovery
// A QWEN folder is a complete portable installation when its binaries and
// launchers exist. A same-named folder without them is reported as damaged;
// it is never overwritten without a separate confirmation.
function inspectQwenDir(dir) {
    let st;
    try { st = statSync(dir); } catch { return null; }
    if (!st.isDirectory()) return null;
    const bin = path.join(dir, '8_system', 'bin');
    // Markers unique to this portable project. A globally installed Qwen CLI
    // (qwen in PATH, npm package, ~/.qwen settings) has none of this layout.
    const valid = existsSync(path.join(bin, 'VERSIONS')) &&
                  existsSync(path.join(dir, '5_setup', 'install-qwen-portable.mjs')) &&
                  existsSync(path.join(dir, '8_system', 'start.sh')) &&
                  existsSync(path.join(dir, '2_cloud-start'));
    let version = '', lang = '';
    try {
        const m = /^qwen[ \t]+(\S+)/m.exec(readFileSync(path.join(bin, 'VERSIONS'), 'utf8'));
        if (m) version = m[1];
    } catch {}
    try {
        const m = /^LANG=(en|ru)$/m.exec(readFileSync(path.join(dir, '8_system', 'lang.conf'), 'utf8'));
        if (m) lang = m[1];
    } catch {}
    return { top: path.resolve(dir), valid, version: version || 'unknown', lang };
}

function discoveryKey(p) {
    const s = path.resolve(p);
    return (process.platform === 'win32' || process.platform === 'darwin') ? s.toLowerCase() : s;
}

function decodeMountPath(s) {
    return s.replace(/\\(040|011|012|134)/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}

const PSEUDO_FS = new Set(['proc', 'sysfs', 'devtmpfs', 'devpts', 'tmpfs', 'cgroup', 'cgroup2',
    'pstore', 'securityfs', 'debugfs', 'tracefs', 'fusectl', 'configfs', 'mqueue',
    'hugetlbfs', 'autofs', 'rpc_pipefs', 'binfmt_misc', 'ramfs', 'efivarfs', 'bpf', 'nsfs',
    'squashfs', 'overlay', 'fuse.portal', 'fuse.gvfsd-fuse', 'fuse.quota',
    'fuse.xdg-document-portal', 'fuse.xdg-permission-store']);

function linuxMounts(includeRoot) {
    if (process.platform !== 'linux') return [];
    let txt = '';
    try { txt = readFileSync('/proc/mounts', 'utf8'); } catch { return []; }
    const out = [], seen = new Set();
    for (const line of txt.split('\n')) {
        const f = line.trim().split(/\s+/);
        if (f.length < 3) continue;
        const mp = decodeMountPath(f[1]), fs = f[2];
        if (!mp.startsWith('/') || PSEUDO_FS.has(fs)) continue;
        if (mp === '/' && !includeRoot) continue;
        if (seen.has(mp)) continue;
        seen.add(mp); out.push(mp);
    }
    return out;
}

function discoverInstalls() {
    const found = new Map();
    const consider = (dir) => {
        const info = inspectQwenDir(dir);
        if (!info) return;
        const k = discoveryKey(info.top);
        if (!found.has(k)) found.set(k, info);
    };

    // Current directory and its parents: covers running npx from inside QWEN
    // or from the folder that contains it.
    let d = path.resolve(process.cwd());
    for (;;) {
        const base = path.basename(d);
        if (/^qwen$/i.test(base)) consider(d);
        else consider(path.join(d, 'QWEN'));
        const parent = path.dirname(d);
        if (parent === d) break;
        d = parent;
    }

    if (process.platform === 'win32') {
        for (let c = 'C'.charCodeAt(0); c <= 'Z'.charCodeAt(0); c++) {
            const root = String.fromCharCode(c) + ':\\';
            if (existsSync(root)) consider(path.join(root, 'QWEN'));
        }
    } else if (process.platform === 'darwin') {
        try {
            for (const e of readdirSync('/Volumes', { withFileTypes: true })) {
                if (e.isDirectory() || e.isSymbolicLink()) consider(path.join('/Volumes', e.name, 'QWEN'));
            }
        } catch {}
    } else {
        for (const mp of linuxMounts(false)) consider(path.join(mp, 'QWEN'));
    }
    return [...found.values()].sort((a, b) => a.top.localeCompare(b.top));
}

function destinationRoots() {
    const roots = [];
    const add = (p) => {
        if (!p) return;
        try {
            if (!statSync(p).isDirectory()) return;
        } catch { return; }
        const k = discoveryKey(p);
        if (!roots.some((x) => discoveryKey(x) === k)) roots.push(path.resolve(p));
    };
    if (process.platform === 'win32') {
        for (let c = 'C'.charCodeAt(0); c <= 'Z'.charCodeAt(0); c++) {
            const root = String.fromCharCode(c) + ':\\';
            if (existsSync(root)) add(root);
        }
    } else if (process.platform === 'darwin') {
        try {
            for (const e of readdirSync('/Volumes', { withFileTypes: true })) {
                if (e.isDirectory() || e.isSymbolicLink()) add(path.join('/Volumes', e.name));
            }
        } catch {}
        add(os.homedir());
    } else {
        for (const mp of linuxMounts(false)) add(mp);
        add(os.homedir());
    }
    return roots;
}

function freeGigabytes(p) {
    try {
        const s = statfsSync(p);
        return ((Number(s.bavail) * Number(s.bsize)) / 1e9).toFixed(1);
    } catch { return null; }
}

async function readRawChoice(allowed) {
    if (!process.stdin.isTTY) return null;
    return await new Promise((resolve) => {
        const inp = process.stdin;
        inp.setRawMode(true);
        inp.resume();
        inp.once('data', (buf) => {
            const ch = buf.toString('utf8');
            inp.setRawMode(false);
            inp.pause();
            if (ch === '\u0003') { process.stdout.write('\n'); process.exit(130); }
            resolve(allowed.includes(ch) ? ch : null);
        });
    });
}

function uniqueOldQwenPath(top) {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const stamp = d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) +
        '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
    const prefix = path.join(path.dirname(top), path.basename(top) + '-old-' + stamp);
    let candidate = prefix;
    for (let i = 1; existsSync(candidate); i++) candidate = prefix + '-' + i;
    return candidate;
}

// ---------------------------------------------------------------- arguments
const argv = process.argv.slice(2);
let FORCE = false, LANG = '', ONLY = '', target = '', RESTORE = '';
for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') FORCE = true;
    else if (a === '--lang') LANG = argv[++i] || '';
    else if (a === '--only') ONLY = argv[++i] || '';
    else if (a === '--restore') RESTORE = argv[++i] || '';
    else if (a === '-h' || a === '--help') {
        console.log('usage: node install-qwen-portable.mjs [path-to-drive] [--force] [--lang en|ru] [--only qwen,age,browser,offline,scripts] [--restore <backup-folder>]\n' +
                    '       Inside QWEN/5_setup on a built drive the path is detected automatically.');
        process.exit(0);
    } else if (a.startsWith('-')) die(msg('inst_unknown_opt', a));
    else if (target) die(msg('inst_extra_arg', a));
    else target = a;
}
if (LANG && !['en', 'ru'].includes(LANG)) die(msg('inst_bad_lang'));
const LANG_CLI = LANG;
if (LANG) useLang(LANG);

async function askLanguage() {
    if (!process.stdin.isTTY) {
        // Unattended deployment default: English, with no fake interactive
        // prompt printed into CI/fleet logs.
        LANG = 'en';
        useLang(LANG);
        return;
    }
    process.stdout.write('\n  ' + msg('inst_ask_lang') + '\n\x1b[32m  > \x1b[0m');
    const inp = process.stdin;
    inp.setRawMode(true);
    inp.resume();
    LANG = await new Promise((resolve) => {
        inp.once('data', (buf) => {
            const ch = buf.toString('utf8');
            inp.setRawMode(false);
            inp.pause();
            if (ch === '\u0003') { process.stdout.write('\n'); process.exit(130); }
            const pick = (ch === '2' || ch.toLowerCase() === 'r') ? 'ru' : 'en';
            process.stdout.write(pick === 'ru' ? '2  Русский\n' : '1  English\n');
            resolve(pick);
        });
    });
    useLang(LANG);
}

// A built drive is recognised by its binaries and launchers next to 5_setup/.
// Double-clicking inside QWEN/5_setup updates THAT folder without any prompt.
const BUILT = existsSync(path.join(SRC, '8_system', 'bin')) &&
              existsSync(path.join(SRC, '2_cloud-start'));
let TARGET_TOP;
if (!target && BUILT) {
    TARGET_TOP = SRC;
} else if (target) {
    const resolved = path.resolve(target);
    if (RESTORE) {
        // The restore launcher passes the final folder path, which normally
        // does not exist yet (the old QWEN was just removed).
        TARGET_TOP = resolved;
    } else {
        if (!existsSync(resolved) || !statSync(resolved).isDirectory()) die(msg('inst_no_folder', target));
        TARGET_TOP = path.basename(resolved).toLowerCase() === 'qwen'
            ? resolved : path.join(resolved, 'QWEN');
    }
} else {
    // npx (or a detached installer) has no installation next to it. Search the
    // current directory, its parents, and connected drives before asking.
    const found = discoverInstalls();
    if (found.length) {
        let chosen = found[0];
        if (found.length > 1) {
            useLang(LANG || (found.find((x) => x.lang) || {}).lang || 'en');
            process.stdout.write('\n  ' + msg('inst_found_many') + '\n');
            found.slice(0, 9).forEach((x, i) => {
                const state = x.valid
                    ? 'Qwen Code ' + (x.version === 'unknown' ? msg('inst_ver_unknown') : x.version)
                    : msg('inst_found_damaged');
                process.stdout.write('    ' + (i + 1) + ') ' + x.top + '  —  ' + state + '\n');
            });
            process.stdout.write('\n  ' + msg('inst_pick_number') + '\n\x1b[32m    >\x1b[0m');
            const ch = await readRawChoice('123456789');
            if (!ch || !found[Number(ch) - 1]) die(msg('inst_bad_choice'));
            process.stdout.write('\x1b[32m' + ch + '\x1b[0m\n');
            chosen = found[Number(ch) - 1];
        }
        TARGET_TOP = chosen.top;
    } else {
        if (!LANG) await askLanguage();
        if (!process.stdin.isTTY) die(msg('inst_give_path', path.sep));
        // npx keeps the caller's working directory. With no existing QWEN
        // nearby, install into that directory (cwd/QWEN) just like a regular
        // project installer. Never use the unpacked npm package directory as
        // the target, and fall back to the drive picker if cwd is read-only.
        const cwd = path.resolve(process.cwd());
        const srcAbs = path.resolve(SRC);
        let useCwd = false;
        if (cwd !== srcAbs && !cwd.startsWith(srcAbs + path.sep)) {
            try { accessSync(cwd, fsConstants.W_OK); useCwd = true; } catch {}
        }
        if (useCwd) {
            TARGET_TOP = path.join(cwd, 'QWEN');
        } else {
            const roots = destinationRoots().slice(0, 9);
            if (!roots.length) die(msg('inst_give_path', path.sep));
            process.stdout.write('\n  ' + msg('inst_not_found') + '\n  ' + msg('inst_choose_drive') + '\n');
            roots.forEach((r, i) => {
                const free = freeGigabytes(r);
                process.stdout.write('    ' + (i + 1) + ') ' + r +
                    (free ? '  —  ' + free + ' ' + msg('inst_gb_free') : '') + '\n');
            });
            process.stdout.write('\n\x1b[32m    >\x1b[0m');
            const ch = await readRawChoice('123456789');
            if (!ch || !roots[Number(ch) - 1]) die(msg('inst_bad_choice'));
            process.stdout.write('\x1b[32m' + ch + '\x1b[0m\n');
            TARGET_TOP = path.join(roots[Number(ch) - 1], 'QWEN');
        }
    }
}
const TARGET_SYS = path.join(TARGET_TOP, '8_system');
const TARGET_LANG_FILE = path.join(TARGET_SYS, 'lang.conf');
// TOP/SYS point at the folder being assembled. In staged mode that is a cache
// copy; the real QWEN at TARGET_TOP is not written until the archive is ready.
let TOP = TARGET_TOP;
let SYS = TARGET_SYS;
let LANG_FILE = TARGET_LANG_FILE;

// ---------------------------------------------------------------- language
// Same mechanism as the launchers: 8_system/lang.conf holds LANG=en|ru.
// Priority: --lang flag, then the language saved in the found QWEN, otherwise ask.
if (!LANG_CLI && !LANG && existsSync(TARGET_LANG_FILE)) {
    const m = /^LANG=(en|ru)$/m.exec(readFileSync(TARGET_LANG_FILE, 'utf8'));
    if (m) LANG = m[1];
}
if (!LANG) await askLanguage();
useLang(LANG);

let restorePath = '';
if (RESTORE) {
    restorePath = path.resolve(RESTORE);
    if (!isBackupDir(restorePath)) die(msg('inst_restore_bad_path', restorePath));
}

if (restorePath) {
    process.stderr.write('\n  ' + ui.C.title + msg('inst_restore_header', restorePath) + ui.C.x + '\n');
}

// ---------------------------------------------------------------- mode
// Mode 1 updates only outdated components in place. Mode 2 rebuilds everything
// from scratch in a clean cache staging tree and is the repair/full-install path.
const EXISTING = inspectQwenDir(TARGET_TOP);
// A brand-new install writes directly into cwd/QWEN. If it fails, remove only
// a target that did not exist before this run; an existing QWEN is never
// touched by this cleanup.
let freshTargetToCleanup = '';
if (!EXISTING && !restorePath && !existsSync(TARGET_TOP)) freshTargetToCleanup = TARGET_TOP;
if (restorePath) {
    if (targetHasData(TARGET_TOP)) {
        process.stdout.write('\n  ' + msg('inst_restore_menu') + '\n' +
            '    ' + msg('inst_restore_opt_data') + '\n' +
            '    ' + msg('inst_restore_opt_full') + '\n' +
            '    ' + msg('inst_restore_opt_exit') + '\n\x1b[32m    >\x1b[0m');
        const pick = await readRawChoice('123');
        if (!pick) die(msg('inst_bad_choice'));
        process.stdout.write('\x1b[32m' + pick + '\x1b[0m\n');
        if (pick === '3') {
            ui.note(msg('inst_cancelled'));
            process.exit(0);
        }
        if (pick === '1') {
            process.stdout.write('\n  ' + msg('inst_restore_data_confirm') + '\n\x1b[32m    >\x1b[0m');
            const confirm = await readRawChoice('yYдДnN');
            if (!confirm || !'yYдД'.includes(confirm)) {
                ui.note(msg('inst_cancelled'));
                process.exit(0);
            }
            process.stderr.write('\n  ' + ui.C.title + msg('inst_restore_step') + ui.C.x + '\n');
            if (existsSync(path.join(restorePath, '9_work.tar.age'))) {
                ui.note(msg('inst_restore_need_password'));
            }
            try {
                await restoreData(restorePath, TARGET_TOP);
                ui.ok(msg('inst_restore_done', restorePath));
                process.exit(0);
            } catch (error) {
                ui.fail(msg('inst_restore_failed', restorePath, error.message));
                process.exit(1);
            }
        }
        if (pick === '2') {
            const old = uniqueOldQwenPath(TARGET_TOP);
            process.stdout.write('\n  ' + msg('inst_restore_full_confirm', old) + '\n\x1b[32m    >\x1b[0m');
            const confirm = await readRawChoice('yYдДnN');
            if (!confirm || !'yYдД'.includes(confirm)) {
                ui.note(msg('inst_cancelled'));
                process.exit(0);
            }
            try {
                renameSync(TARGET_TOP, old);
            } catch (error) {
                die(msg('inst_restore_rename_failed', TARGET_TOP, error.message));
            }
            ui.ok(msg('inst_restore_old_kept', old));
            FORCE = true;
        }
    } else {
        // Restore installs a fresh program; it must not offer the update menu.
        FORCE = true;
    }
} else if (!ONLY) {
    if (EXISTING && !EXISTING.valid) {
        // A same-named folder without the portable build is not overwritten
        // silently. Recovery must be confirmed separately.
        ui.warn(msg('inst_damaged', TARGET_TOP));
        process.stdout.write('\n  ' + msg('inst_damaged_confirm') + ' [y/N]\n\x1b[32m    >\x1b[0m');
        const ch = await readRawChoice('yYдДnN');
        if (ch && 'yYдД'.includes(ch)) {
            process.stdout.write('\x1b[32m' + ch + '\x1b[0m\n');
            FORCE = true;
        } else {
            process.stdout.write('\n  ' + msg('inst_cancelled') + '\n');
            process.exit(process.stdin.isTTY ? 0 : 1);
        }
    } else if (EXISTING && EXISTING.valid) {
        if (!argv.includes('--force')) {
            const shownVer = EXISTING.version === 'unknown' ? msg('inst_ver_unknown') : EXISTING.version;
            process.stdout.write('\n  ' + msg('inst_found_title') + '\n' +
                '      ' + msg('inst_found_version', shownVer) + '\n' +
                '      ' + msg('inst_found_path', TARGET_TOP) + '\n');
            process.stdout.write('\n  ' + msg('inst_intro') + '\n');
            process.stdout.write('\n  ' + msg('inst_ask_mode') + '\n' +
                '    1) ' + msg('inst_mode_fast') + '\n' +
                '    2) ' + msg('inst_mode_full') + '\n' +
                '    3) ' + msg('inst_mode_exit') + '\n\x1b[32m    >\x1b[0m');
            const raw = await readRawChoice('123');
            const pick = raw || (process.stdin.isTTY ? null : '1');
            if (!pick) die(msg('inst_bad_choice'));
            process.stdout.write('\x1b[32m' + pick + ' ' + msg(pick === '3' ? 'inst_mode_exit' : 'inst_pick_mode') + '\x1b[0m\n');
            if (pick === '3') {
                ui.note(msg('inst_cancelled'));
                process.exit(0);
            }
            if (pick === '2') FORCE = true;
            if (FORCE) ui.warn(msg('inst_warn_duration'));
        }
    } else {
        // Nothing is installed there yet: a new installation is always a clean
        // full build. The only remaining choice is how to deliver it.
        if (!argv.includes('--force')) FORCE = true;
    }
}

const CACHE = process.env.BUILD_CACHE ||
    path.join(os.tmpdir(), 'portable-qwen-build');
// A killed or interrupted earlier run may have left its cache behind. It is a
// dedicated disposable folder, so start every run with a clean one.
if (existsSync(CACHE)) rmSync(CACHE, { recursive: true, force: true });
mkdirSync(CACHE, { recursive: true });
const ARCHIVES_DIR = path.join(CACHE, 'archives');
const usedArchives = new Set();
function archivePath(name) { const f = path.basename(name); usedArchives.add(f); return path.join(ARCHIVES_DIR, f); }
mkdirSync(ARCHIVES_DIR, { recursive: true });
const WORK = path.join(CACHE, 'run-' + Date.now());
mkdirSync(WORK, { recursive: true });
let keepCacheForRetry = false;
process.on('exit', () => {
    try { rmSync(WORK, { recursive: true, force: true }); } catch {}
    if (freshTargetToCleanup) {
        try { rmSync(freshTargetToCleanup, { recursive: true, force: true }); } catch {}
    }
    // Fatal errors, an interrupted pipeline and uncaught exceptions all reach
    // this handler. Only the explicitly handled "optional step failed" path
    // keeps the cache for a retry; every other exit removes the whole cache.
    if (!keepCacheForRetry) {
        try { rmSync(CACHE, { recursive: true, force: true }); } catch {}
    }
});

let cancelRequested = false;
function cancelBuild() {
    if (cancelRequested) return;
    cancelRequested = true;
    try { process.stdin.setRawMode(false); } catch {}
    try { process.stdin.pause(); } catch {}
    try { rmSync(CACHE, { recursive: true, force: true }); } catch {}
    process.stderr.write('\n  ' + msg('inst_cancelled_build') + '\n\n');
    process.exit(130);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, cancelBuild);
}
// ---------------------------------------------------------------- duration & space check

function freeBytesOf(targetPath) {
    try {
        const st = execFileSync(
            process.execPath,
            ['-e', 'const fs=require("node:fs");const s=fs.statfsSync(process.argv[1]);process.stdout.write(String(s.bavail*s.bsize));', targetPath],
            { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
        ).trim();
        const n = Number(st);
        return Number.isFinite(n) && n > 0 ? n : 0;
    } catch {
        return 0;
    }
}

// Measured full-rebuild peak (approx.): downloaded archives ~2.0 GB + staged
// build ~3.4 GB + local tar ~3.4 GB on the cache drive. The target drive
// simultaneously holds the incoming tar and its unpacked copy (~6.5 GB extra).
const NEED_CACHE_BYTES = 9 * 1024 ** 3;
const NEED_TARGET_BYTES = 7 * 1024 ** 3;
const freeCache = freeBytesOf(CACHE);
const freeTop = freeBytesOf(existsSync(TARGET_TOP) ? TARGET_TOP : path.dirname(TARGET_TOP));
const gb = (b) => (b / (1024 ** 3)).toFixed(1);

let USE_STAGED_ARCHIVE = false;
const canStage = freeCache >= NEED_CACHE_BYTES && freeTop >= NEED_TARGET_BYTES;

// Only a full reinstall is transferred as an archive. A partial update writes
// just the outdated components in place, so it needs no staging or archive.
// Only an existing QWEN offers the staged-archive choice. Fresh installs
// write directly into the caller's folder: no redundant 3.4 GB transfer
// archive and no extra question. Restore keeps its automatic staged path.
if (EXISTING && FORCE && process.stdin.isTTY && !ONLY && !restorePath) {
    if (freeCache > 0 || freeTop > 0) {
        ui.note(' ' + msg('inst_space_info', gb(freeCache), gb(freeTop), gb(NEED_CACHE_BYTES), gb(NEED_TARGET_BYTES)));
    }
    process.stdout.write('\n  ' + msg('inst_ask_transfer') + '\n' +
        '    1) ' + msg('inst_tr_fast') + '\n' +
        '    2) ' + msg('inst_tr_direct') + '\n[32m    >[0m');
    const tPick = await new Promise((resolve) => {
        const inp = process.stdin;
        inp.setRawMode(true);
        inp.resume();
        inp.once('data', (buf) => {
            const ch = buf.toString('utf8');
            inp.setRawMode(false);
            inp.pause();
            if (ch === '\u0003') { process.stdout.write('\n'); process.exit(130); }
            const m = ch === '2' ? '2' : '1';
            process.stdout.write('\x1b[32m' + m + ' ' + msg('inst_pick_transfer') + '\x1b[0m\n');
            resolve(m);
        });
    });
    if (tPick === '1') {
        if (canStage || (freeCache === 0 && freeTop === 0)) {
            USE_STAGED_ARCHIVE = true;
        } else {
            ui.warn(msg('inst_tr_low_space'));
        }
    }
} else if (FORCE && !ONLY && restorePath && canStage) {
    // Started by a backup restore launcher: no transfer question. Use the
    // archive staging path when it fits, otherwise write directly.
    USE_STAGED_ARCHIVE = true;
}

function dirSizeSync(dirPath, skip = null, prefix = '') {
    let total = 0;
    if (!existsSync(dirPath)) return 0;
    for (const e of readdirSync(dirPath, { withFileTypes: true })) {
        const rel = prefix ? prefix + '/' + e.name : e.name;
        if (skip && skip.has(rel)) continue;
        const p = path.join(dirPath, e.name);
        if (e.isDirectory()) total += dirSizeSync(p, skip, rel);
        else if (e.isFile()) {
            try { total += statSync(p).size; } catch {}
        }
    }
    return total;
}

function runTarAsync(args) {
    return new Promise((resolve, reject) => {
        const child = spawn('tar', args, { stdio: ['ignore', 'ignore', 'pipe'] });
        let errOut = '';
        if (child.stderr) {
            child.stderr.on('data', (d) => { errOut += d.toString('utf8'); });
        }
        child.on('error', reject);
        child.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(errOut.trim() || ('tar exited with code ' + code)));
        });
    });
}

async function shipStagedToTarget(stagedRoot, finalRoot) {
    if (!existsSync(stagedRoot)) return;
    const parent = path.dirname(finalRoot);
    // On Windows mkdirSync('D:\\', { recursive: true }) throws EPERM even
    // though the drive root already exists. Only create a missing parent.
    if (!existsSync(parent)) mkdirSync(parent, { recursive: true });

    const bundleName = 'qwen-transfer-' + Date.now() + '.tar';
    const localBundle = path.join(WORK, bundleName);
    const remoteBundle = path.join(parent, bundleName);
    const expectedBytes = Math.max(1, dirSizeSync(stagedRoot));

    const packLabel = msg('inst_packing', '').replace(/:\s*\{0\}\s*$/, '').trim() || 'Packing';
    let shownPack = 0;
    let lastPackTime = Date.now();
    ui.bar(packLabel, 0, expectedBytes, 0);

    const packTimer = setInterval(() => {
        let cur = 0;
        try { if (existsSync(localBundle)) cur = statSync(localBundle).size; } catch {}
        const actual = Math.min(expectedBytes * 0.99, Math.max(shownPack, cur));
        const now = Date.now();
        const dt = Math.max(0.1, (now - lastPackTime) / 1000);
        const speed = ((actual - shownPack) / 1048576) / dt;
        shownPack = actual;
        lastPackTime = now;
        ui.bar(packLabel, shownPack, expectedBytes, speed);
    }, 400);

    try {
        if (process.platform === 'win32') await packTarPortable(stagedRoot, localBundle, readdirSync(stagedRoot));
        else await runTarAsync(['-cf', localBundle, '-C', stagedRoot, '.']);
    } finally {
        clearInterval(packTimer);
    }

    if (!existsSync(localBundle) || statSync(localBundle).size === 0) {
        die('Failed to create transfer archive');
    }
    const finalPackBytes = statSync(localBundle).size;
    ui.barDone(packLabel, finalPackBytes, false);

    const unpackLabel = msg('inst_transfer_unpack', '').replace(/:\s*\{0\}\s*$/, '').trim() || 'Transfer & unpack';
    const unpackTmp = path.join(parent, '.qwen-unpack-' + Date.now());
    const remotePart = remoteBundle + '.part';
    rmSync(unpackTmp, { recursive: true, force: true });
    mkdirSync(unpackTmp, { recursive: true });

    // The bar reports the size of the unpacked result, not tar + unpack work.
    const workTotalBytes = finalPackBytes + expectedBytes;
    let shownUnpack = 0;
    let lastUnpackTime = Date.now();
    ui.bar(unpackLabel, 0, expectedBytes, 0);

    const phaseTimer = setInterval(() => {
        let rem = 0;
        let unp = 0;
        try {
            if (existsSync(remoteBundle)) rem = statSync(remoteBundle).size;
            else if (existsSync(remotePart)) rem = statSync(remotePart).size;
        } catch {}
        try { if (existsSync(unpackTmp)) unp = dirSizeSync(unpackTmp); } catch {}
        const now = Date.now();
        const dt = Math.max(0.1, (now - lastUnpackTime) / 1000);
        const workDone = Math.min(workTotalBytes, rem + unp);
        const actual = Math.min(expectedBytes * 0.98, Math.max(shownUnpack, expectedBytes * workDone / workTotalBytes));
        const speed = ((actual - shownUnpack) / 1048576) / dt;
        shownUnpack = actual;
        lastUnpackTime = now;
        ui.bar(unpackLabel, shownUnpack, expectedBytes, speed);
    }, 400);

    try {
        await copyFileInBackground(localBundle, remoteBundle);
        rmSync(localBundle, { force: true });
        if (process.platform === 'win32') await extractTarPortable(remoteBundle, unpackTmp);
        else await runTarAsync(['-xf', remoteBundle, '-C', unpackTmp]);
        if (!existsSync(path.join(unpackTmp, '8_system'))) {
            die('Unpacked archive is missing 8_system/ directory');
        }
        for (const entry of readdirSync(unpackTmp, { withFileTypes: true })) {
            if (entry.name === '9_work') continue;
            const srcEntry = path.join(unpackTmp, entry.name);
            const dstEntry = path.join(finalRoot, entry.name);
            if (entry.isDirectory()) swapDir(srcEntry, dstEntry);
            else installFile(srcEntry, dstEntry);
        }
    } finally {
        clearInterval(phaseTimer);
        ui.barDone(unpackLabel, expectedBytes, false);
        rmSync(unpackTmp, { recursive: true, force: true });
        if (existsSync(remoteBundle)) rmSync(remoteBundle, { force: true });
        rmSync(stagedRoot, { recursive: true, force: true });
    }
}

// Copy the transfer archive without blocking timers that draw its progress.
// Data goes to a .part file first and is renamed into place only when complete.
async function copyFileInBackground(src, dst) {
    const dstParent = path.dirname(dst);
    if (!existsSync(dstParent)) mkdirSync(dstParent, { recursive: true });
    const part = dst + '.part';
    rmSync(part, { force: true });
    try {
        await pipeline(
            createReadStream(src, { highWaterMark: 4 * 1024 * 1024 }),
            createWriteStream(part, { highWaterMark: 4 * 1024 * 1024 }),
        );
        renameSync(part, dst);
    } catch (error) {
        rmSync(part, { force: true });
        throw error;
    }
}

// ---------------------------------------------------------------- duration & space check

const T0 = Date.now();
ui.banner(msg('inst_slogan', PORTABLE_VERSION || '?'));
ui.info(msg('inst_target'), TARGET_TOP);
ui.info(msg('inst_cache'), CACHE);
if (process.stdin.isTTY) ui.note(msg('inst_cancel_hint'));

// Staged mode builds only in the cache; the real QWEN stays intact until
// shipStagedToTarget has a complete archive ready. Only local project files,
// settings and encrypted credentials are copied into the cache first. Every
// downloadable component is fetched and built from scratch in the cache.
if (USE_STAGED_ARCHIVE) {
    TOP = path.join(WORK, 'staged-QWEN');
    SYS = path.join(TOP, '8_system');
    rmSync(TOP, { recursive: true, force: true });
    mkdirSync(TOP, { recursive: true });
    if (existsSync(TARGET_TOP)) {
        const skipLocal = new Set(['9_work']);
        for (const rel of ['8_system/bin', '8_system/browser', '7_offline/bin', '7_offline/models']) {
            skipLocal.add(rel);
        }
        await copyTreeToCache(TARGET_TOP, TOP, skipLocal);
    }
}
LANG_FILE = path.join(SYS, 'lang.conf');
mkdirSync(path.join(SYS, 'bin'), { recursive: true });
if (!USE_STAGED_ARCHIVE) mkdirSync(path.join(TOP, '9_work'), { recursive: true });
writeFileSync(LANG_FILE + '.part', 'LANG=' + LANG + '\n');
renameSync(LANG_FILE + '.part', LANG_FILE);


const want = (k) => !ONLY || ONLY.split(',').map(s => s.trim()).includes(k);
const exe = (p) => p.startsWith('windows-') ? '.exe' : '';

// ---------------------------------------------------------------- versions
const VFILE = path.join(SYS, 'bin', 'VERSIONS');
const vers = new Map();
if (existsSync(VFILE)) {
    for (const line of readFileSync(VFILE, 'utf8').split('\n')) {
        const [k, v] = line.trim().split(/\s+/);
        if (k && v) vers.set(k, v);
    }
}
const verSet = (k, v) => {
    vers.set(k, v);
    writeFileSync(VFILE, [...vers].map(([a, b]) => `${a} ${b}`).join('\n') + '\n');
};
// A file that merely exists is not proof of a working component: an interrupted
// copy to the drive leaves a truncated node.exe or GGUF that still has size > 0.
// Record the exact byte size at install time and compare it on the next run, so a
// damaged file is re-downloaded instead of being reported as up to date.
const SFILE = path.join(SYS, 'bin', 'SIZES');
const sizes = new Map();
if (existsSync(SFILE)) {
    for (const line of readFileSync(SFILE, 'utf8').split('\n')) {
        const i = line.indexOf('\t');
        if (i > 0) sizes.set(line.slice(0, i), Number(line.slice(i + 1)));
    }
}
const relKey = (f) => path.relative(TOP, f).split(path.sep).join('/');
const sizeSet = (files) => {
    for (const f of files) {
        try { sizes.set(relKey(f), statSync(f).size); } catch {}
    }
    writeFileSync(SFILE, [...sizes].map(([a, b]) => a + '\t' + b).join('\n') + '\n');
};
const intact = (f) => existsSync(f) && statSync(f).size > 0
    && sizes.get(relKey(f)) === statSync(f).size;
// The launcher is tiny (chrome.exe 4 MB, llama-server 30 KB); the real code sits
// in chrome.dll / libllama-server-impl.so beside it, so watch big files too.
const bigFiles=(d,min=1e6)=>{const o=[];if(!existsSync(d))return o;const st=[d];
 while(st.length){const c=st.pop();for(const e of readdirSync(c,{withFileTypes:true})){
  const p=path.join(c,e.name);if(e.isDirectory())st.push(p);
  else if(!e.isSymbolicLink()){try{if(statSync(p).size>=min)o.push(p)}catch{}}}}return o};
// First run after this check was added: there is no recorded size yet. Adopt
// the file that is already there instead of re-downloading a gigabyte blindly.
const adoptOrIntact=(f,min)=>{
    if(!existsSync(f))return false;
    const sz=statSync(f).size;
    if(sz<=min)return false;
    if(!sizes.has(relKey(f))){sizeSet([f]);return true}
    return intact(f);
};
const upToDate = (k, v, files) =>
    !FORCE && vers.get(k) === v && files.every(intact);

// ---------------------------------------------------------------- helpers
async function extract(file, dest) {
    mkdirSync(dest, { recursive: true });
    if (file.endsWith('.zip')) return unzip(file, dest);
    // Windows always uses the pure Node extractor: WinPE and restricted admin
    // images do not provide tar.exe. It materialises links as regular files and
    // works on FAT/exFAT/NTFS without Administrator or Developer Mode.
    if (process.platform === 'win32' && /\.(tar\.gz|tgz)$/i.test(file)) {
        const label = msg('inst_unpacking', path.basename(file));
        const totalBytes = statSync(file).size;
        let lastTime = Date.now(), lastBytes = 0, shown = false;
        const progress = (done, total) => {
            const now = Date.now();
            if (shown && done < total && now - lastTime < 120) return;
            const speed = shown ? ((done - lastBytes) / 1048576) / Math.max(0.001, (now - lastTime) / 1000) : 0;
            ui.bar(label, done, total, speed);
            shown = true;
            lastTime = now;
            lastBytes = done;
        };
        try {
            await extractTarGzPortable(file, dest, progress);
            ui.barDone(label, totalBytes, false);
            return;
        } catch (e) {
            if (shown) process.stderr.write('\n');
            throw new Error(msg('inst_extract_failed', path.basename(file), e.message));
        }
    }
    // Use 7z (which we already fetch for mac dmg) to extract anything else.
    // 7z just copies files and ignores symlinks, which is fine for a portable drive.
    if (process.platform === 'win32' && !/\.(tar\.gz|tgz|tar\.xz|txz)$/i.test(file)) {
        try {
            const seven = await sevenZip();
            execFileSync(seven, ['x', '-y', file, '-o' + dest], { stdio: 'ignore' });
            return;
        } catch (e) {
            console.warn('7z extract failed:', e && e.message ? e.message : e);
        }
    }
    execFileSync('tar', ['-xf', file, '-C', dest], { stdio: 'inherit' });
}

function installFile(src, dst) {
    mkdirSync(path.dirname(dst), { recursive: true });
    copyFileSync(src, dst + '.part');
    renameSync(dst + '.part', dst);
    if (process.platform !== 'win32') { try { chmodSync(dst, 0o755); } catch {} }
}

// Replace a directory atomically. The staging copy must live on the SAME
// filesystem as the target: rename() cannot cross devices (EXDEV), and the
// cache usually sits on the host disk while the target is a USB drive.
// Windows refuses to rename a folder that any process holds open (Explorer,
// antivirus, an open shell). Fall back to refreshing the files in place:
// same result, no directory rename, and short locks are retried.
const sleepSync=(ms)=>{try{Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms)}catch{}};
function retryBusy(fn){
    for(let i=0;;i++){
        try{return fn()}catch(e){
            if(!['EBUSY','EPERM','EACCES'].includes(e.code)||i>=8)throw e;
            sleepSync(150*(i+1));
        }
    }
}
function syncInto(srcDir,dstDir){
    mkdirSync(dstDir,{recursive:true});
    const keep=new Set();
    for(const e of readdirSync(srcDir,{withFileTypes:true})){
        const a=path.join(srcDir,e.name),b=path.join(dstDir,e.name);
        keep.add(e.name);
        if(e.isSymbolicLink())retryBusy(()=>copyLink(a,b));
        else if(e.isDirectory())syncInto(a,b);
        else retryBusy(()=>installFile(a,b));
    }
    for(const e of readdirSync(dstDir,{withFileTypes:true})){
        if(keep.has(e.name))continue;
        try{retryBusy(()=>rmSync(path.join(dstDir,e.name),{recursive:true,force:true}))}catch{}
    }
}
function swapDir(newDir, finalDir) {
    const stage = finalDir + '.new';
    const old = finalDir + '.old';
    rmSync(stage, { recursive: true, force: true });
    rmSync(old, { recursive: true, force: true });
    mkdirSync(path.dirname(finalDir), { recursive: true });
    let staged;
    try {
        renameSync(newDir, stage);          // same device: instant
        staged = stage;
    } catch (e) {
        if (e.code !== 'EXDEV') throw e;
        // cpSync with verbatimSymlinks crashes natively on Windows.
        // Our copyTree uses plain copyFileSync per file instead.
        copyTree(newDir, stage);
        staged = stage;
    }
    try {
        if (existsSync(finalDir)) retryBusy(() => renameSync(finalDir, old));
        retryBusy(() => renameSync(staged, finalDir));
    } catch (e) {
        if (!['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(e.code)) throw e;
        // Locked folder: refresh its contents instead of swapping the folder.
        if (existsSync(old) && !existsSync(finalDir)) {
            try { renameSync(old, finalDir); } catch {}
        }
        syncInto(staged, finalDir);
        rmSync(staged, { recursive: true, force: true });
        rmSync(old, { recursive: true, force: true });
        return;
    }
    // The new folder is already in place. Deleting the old copy is cleanup,
    // not part of the swap: a transient lock here must not trigger syncInto()
    // on a staged folder that has already been renamed to finalDir.
    try {
        retryBusy(() => rmSync(old, { recursive: true, force: true }));
    } catch {
        // Keep going; the leftover .old folder is never loaded by a launcher.
    }
}

function findIn(dir, name, depth = 3) {
    const hits = [];
    const walk = (d, lvl) => {
        if (lvl > depth) return;
        for (const e of readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, e.name);
            // Match both files and directories: Chromium.app is a BUNDLE
            // (a directory), while chrome/node/llama-server are plain files.
            if (e.name === name) hits.push(p);
            if (e.isDirectory()) walk(p, lvl + 1);
        }
    };
    walk(dir, 0);
    return hits[0] || null;
}

async function ghLatest(repo) {
    const headers = process.env.GITHUB_TOKEN ? '&token=1' : '';
    return getJson(`https://api.github.com/repos/${repo}/releases/latest${headers ? '' : ''}`);
}
function assetOf(rel, substr) {
    const a = rel.assets.find(x => x.name.includes(substr));
    if (!a) die(msg('inst_no_asset', substr, rel.tag_name));
    return { url: a.browser_download_url, name: a.name,
             sha: (a.digest || '').replace(/^sha256:/, '') || null };
}

// llama.cpp publishes rolling binary builds as prereleases tagged bNNNNN;
// GitHub's "latest" release is not a binary build. Pick the newest bNNNNN
// release that has all three CPU archives we need (skip incomplete uploads).
async function latestLlamaRelease() {
    const releases = await getJson('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=30');
    let best = null, bestNo = -1;
    for (const rel of releases) {
        if (rel.draft) continue;
        const m = /^b(\d+)$/.exec(rel.tag_name || '');
        if (!m) continue;
        const names = llamaAssetNames(rel.tag_name);
        if (!Object.values(names).every((name) => rel.assets.some((a) => a.name === name))) continue;
        const no = Number(m[1]);
        if (no > bestNo) { best = rel; bestNo = no; }
    }
    if (!best) throw new Error('llama.cpp: no complete bNNNNN release with CPU assets found');
    return { ver: best.tag_name, assets: best.assets, names: llamaAssetNames(best.tag_name) };
}

function llamaAssetNames(ver) {
    return { 'linux-x64': 'llama-' + ver + '-bin-ubuntu-x64.tar.gz',
             'windows-x64': 'llama-' + ver + '-bin-win-cpu-x64.zip',
             'macos-arm64': 'llama-' + ver + '-bin-macos-arm64.tar.gz' };
}

// The model file has no version number. Hugging Face exposes the LFS SHA-256,
// so compare the real local file hash with the current upstream file.
async function modelSourceInfos() {
    const infos = [];
    let lastErr = null;
    for (const url of MODEL_SOURCES) {
        try {
            const m = /^https:\/\/huggingface\.co\/([^/]+\/[^/]+)\/resolve\/main\/(.+)$/.exec(url);
            if (!m) throw new Error('unexpected model URL: ' + url);
            const repo = m[1], file = decodeURIComponent(m[2]);
            const tree = await getJson('https://huggingface.co/api/models/' + repo + '/tree/main?recursive=true&expand=true');
            const entry = tree.find((x) => x.path === file);
            const sha256 = entry && entry.lfs && entry.lfs.oid;
            if (!entry || !/^[a-f0-9]{64}$/.test(sha256 || '')) throw new Error('model checksum unavailable: ' + repo);
            infos.push({ url, size: entry.size, sha256 });
        } catch (e) { lastErr = e; }
    }
    if (infos.length) return infos;
    throw lastErr || new Error('No model source metadata available');
}

// ---------------------------------------------------------------- Qwen Code
// Same source as the official installer: latest/VERSION -> SHA256SUMS -> archive.
// Each archive is a complete qwen-code/ folder with its own Node runtime.
async function buildQwen() {
    ui.step(msg('inst_step_qwen'));
    let ver = (await getText(`${OSS_BASE}/latest/VERSION`)).trim().split(/\s+/)[0];
    if (!ver.startsWith('v')) ver = 'v' + ver;
    if (!/^v\d+\.\d+\.\d+/.test(ver)) die(msg('inst_bad_version', ver));

    const targets = { 'linux-x64': ['linux-x64', 'tar.gz'],
                      'windows-x64': ['win-x64', 'zip'],
                      'macos-arm64': ['darwin-arm64', 'tar.gz'] };
    const needed = [];
    for (const p of PLATFORMS) {
        const nodeRel = p === 'windows-x64' ? 'node/node.exe' : 'node/bin/node';
        needed.push(path.join(SYS, 'bin', p, 'qwen-code', nodeRel));
        needed.push(path.join(SYS, 'bin', p, 'qwen-code', 'lib', 'cli-entry.js'));
    }
    if (upToDate('qwen', ver, needed)) { ui.ok(msg('inst_up_to_date', ver)); return; }

    const sums = new Map();
    for (const line of (await getText(`${OSS_BASE}/${ver}/SHA256SUMS`)).split('\n')) {
        const parts = line.trim().split(/\s+/);
        if (parts.length >= 2 && /^[a-f0-9]{64}$/.test(parts[0])) {
            sums.set(parts[1].replace(/^\*/, ''), parts[0]);
        }
    }
    for (const p of PLATFORMS) {
        const [t, ext] = targets[p];
        const asset = `qwen-code-${t}.${ext}`;
        const sha = sums.get(asset);
        if (!sha) die(msg('inst_no_checksum', asset));
        const arc = archivePath(asset);
        try {
            await ensureFile(`${OSS_BASE}/${ver}/${asset}`, arc, { sha256: sha, label: asset });
        } catch (e) {
            log('  ' + msg('inst_oss_fallback', e.message));
            await ensureFile(`${GH_QWEN}/${ver}/${asset}`, arc, { sha256: sha, label: asset });
        }
        const xdir = path.join(WORK, 'qx-' + p);
        rmSync(xdir, { recursive: true, force: true });
        await extract(arc, xdir);
        const inner = path.join(xdir, 'qwen-code');
        const qsrc = existsSync(inner) ? inner : xdir;
        if (!existsSync(path.join(qsrc, 'lib', 'cli-entry.js'))) die(msg('inst_no_cli_entry', asset));
        mkdirSync(path.join(SYS, 'bin', p), { recursive: true });
        swapDir(qsrc, path.join(SYS, 'bin', p, 'qwen-code'));
        rmSync(xdir, { recursive: true, force: true });
    }
    verSet('qwen', ver);
    sizeSet(needed);
}

// ---------------------------------------------------------------- age
async function buildAge() {
    ui.step(msg('inst_step_age'));
    const rel = await ghLatest('FiloSottile/age');
    const ver = rel.tag_name;
    const names = { 'linux-x64': `age-${ver}-linux-amd64.tar.gz`,
                    'windows-x64': `age-${ver}-windows-amd64.zip`,
                    'macos-arm64': `age-${ver}-darwin-arm64.tar.gz` };
    const needed = [];
    for (const p of PLATFORMS) {
        needed.push(path.join(SYS, 'bin', p, 'age' + exe(p)));
        needed.push(path.join(SYS, 'bin', p, 'age-keygen' + exe(p)));
    }
    if (upToDate('age', ver, needed)) { ui.ok(msg('inst_up_to_date', ver)); return; }

    for (const p of PLATFORMS) {
        const a = assetOf(rel, names[p]);
        const arc = archivePath(a.name);
        await ensureFile(a.url, arc, { sha256: a.sha, label: a.name });
        const xdir = path.join(WORK, 'ax-' + p);
        rmSync(xdir, { recursive: true, force: true });
        await extract(arc, xdir);
        for (const b of ['age', 'age-keygen']) {
            const src = path.join(xdir, 'age', b + exe(p));
            if (!existsSync(src)) die(msg('inst_no_age_bin', b + exe(p), a.name));
            installFile(src, path.join(SYS, 'bin', p, b + exe(p)));
        }
        rmSync(xdir, { recursive: true, force: true });
    }
    verSet('age', ver);
    sizeSet(needed);
}

// ---------------------------------------------------------------- browser
// The macOS bundle carries its version in the framework path, so it can be read
// straight from the archive listing without unpacking 167 MB to disk.
const macVerFromTar=(f)=>{
    try{
        const out=execFileSync('tar',['-tzf',f],{encoding:'utf8',maxBuffer:64*1024*1024});
        const m=/Versions\/(\d+\.\d+\.\d+\.\d+)\//.exec(out);
        if(m)return m[1];
    }catch{}
    return null;
};
function keepLocales(dir) {
    const loc = path.join(dir, 'locales');
    if (!existsSync(loc)) return;
    for (const f of readdirSync(loc)) {
        if (!/^(ru|en-US|en-GB)\.pak$/.test(f)) rmSync(path.join(loc, f), { force: true });
    }
}

// ---------------------------------------------------------------- 7-Zip
// macOS ships only a .dmg (UDIF container: bzip2 chunks + an HFS+ volume).
// Neither bsdtar nor the reduced 7zr/7za builds understand it - only the FULL
// 7-Zip does (formats Dmg/HFS/APFS). Fetch it into the build cache on demand:
// nothing is installed on the host and nothing lands on the drive.
//   Windows: 7zr.exe unpacks the x64 SFX -> 7z.exe + 7z.dll (no installer run)
//   Linux/macOS: the tar.xz carries 7zz, a single standalone binary
let SEVEN = null;
async function sevenZip() {
    if (SEVEN && existsSync(SEVEN)) return SEVEN;
    const rel = await ghLatest('ip7z/7zip');
    const dir = path.join(CACHE, '7zip', rel.tag_name);
    mkdirSync(dir, { recursive: true });
    if (process.platform === 'win32') {
        const full = path.join(dir, '7z.exe');
        if (!existsSync(full) || !existsSync(path.join(dir, '7z.dll'))) {
            const r = assetOf(rel, '7zr.exe');
            const rp = archivePath(r.name);
            await ensureFile(r.url, rp, { sha256: r.sha, label: r.name });
            const sx = assetOf(rel, '-x64.exe');
            const sp = archivePath(sx.name);
            await ensureFile(sx.url, sp, { sha256: sx.sha, label: sx.name });
            // The SFX is a 7z archive with a stub prefix: 7zr opens it directly.
            execFileSync(rp, ['x', '-y', '-o' + dir, sp], { stdio: 'ignore' });
        }
        if (!existsSync(full)) die(msg('inst_no_7z'));
        SEVEN = full;
        return SEVEN;
    }
    const zz = path.join(dir, '7zz');
    if (!existsSync(zz)) {
        const sub = process.platform === 'darwin' ? '-mac.tar.xz' : '-linux-x64.tar.xz';
        const a = assetOf(rel, sub);
        const ap = archivePath(a.name);
        await ensureFile(a.url, ap, { sha256: a.sha, label: a.name });
        await extract(ap, dir);
    }
    const bin = existsSync(zz) ? zz : findIn(dir, '7zz', 2);
    if (!bin) die(msg('inst_no_7z'));
    try { chmodSync(bin, 0o755); } catch {}
    SEVEN = bin;
    return SEVEN;
}

async function buildBrowser() {
    ui.step(msg('inst_step_browser'));
    const dest = path.join(SYS, 'browser');
    mkdirSync(dest, { recursive: true });

    const jobs = [
        ['linux-x64', 'ungoogled-chromium-portablelinux', 'x86_64_linux.tar.xz', 'chrome'],
        ['windows-x64', 'ungoogled-chromium-windows', 'windows_x64.zip', 'chrome.exe'],
    ];
    for (const [plat, repo, substr, binName] of jobs) {
        const final = path.join(dest, plat);
        // Ask for the release FIRST: comparing only "file exists" would keep an
        // old browser forever, so updates never reached the drive.
        const rel = await ghLatest('ungoogled-software/' + repo);
        if (upToDate('browser-' + plat, rel.tag_name, [path.join(final, binName), ...bigFiles(final)])) {
            ui.ok(plat + '  ' + rel.tag_name); continue;
        }
        const a = assetOf(rel, substr);
        const arc = archivePath(a.name);
        await ensureFile(a.url, arc, { sha256: a.sha, label: a.name });
        const xdir = path.join(WORK, 'bx-' + plat);
        rmSync(xdir, { recursive: true, force: true });
        await extract(arc, xdir);
        const bin = findIn(xdir, binName, 2);
        if (!bin) die(msg('inst_not_found_in', binName, a.name));
        const srcDir = path.dirname(bin);
        keepLocales(srcDir);
        rmSync(path.join(srcDir, plat.startsWith('windows') ? 'chromedriver.exe' : 'chromedriver'), { force: true });
        if (plat === 'linux-x64') {
            try { execFileSync('strip', ['--strip-unneeded', bin], { stdio: 'ignore' }); } catch { /* optional */ }
        }
        swapDir(srcDir, final);
        rmSync(xdir, { recursive: true, force: true });
        verSet('browser-' + plat, rel.tag_name);
        sizeSet([path.join(final, binName), ...bigFiles(final)]);
    }

    // macOS ships ONLY a .dmg, and Chromium.app contains symlinks that exFAT
    // cannot store. The drive must therefore always carry macos-arm64.tar.gz:
    // tar keeps the symlinks inside, browser-open.sh unpacks it into RAM.
    // Priority: keep existing -> build on macOS -> fetch mirror -> warn loudly.
    const macTar = path.join(dest, 'macos-arm64.tar.gz');
    const macMarker = path.join(dest, 'macos-arm64.MISSING');
    // Ask for the release FIRST, exactly like linux/windows above: comparing
    // only 'file exists' kept an old macOS browser on the drive forever.
    let macRel = null;
    try { macRel = await ghLatest('ungoogled-software/ungoogled-chromium-macos'); } catch { /* offline */ }
    if (!FORCE && adoptOrIntact(macTar, 1e7)) {
        rmSync(macMarker, { force: true });
        // A tar.gz placed by the old get-browser.sh carries no version record.
        // Say so instead of a silent 'present': otherwise it can never be seen
        // as outdated and would stay on the drive forever.
        let known = vers.get('browser-macos-arm64');
        if (!known || known === 'unknown') {
            const v = macVerFromTar(macTar);
            if (v) { verSet('browser-macos-arm64', v); known = v; }
        }
        // The tar listing carries only the framework version (158.0.8127.88),
        // while the release tag adds a packaging suffix (-1.1). Compare the core.
        const tagVer = macRel ? String(macRel.tag_name) : null;
        const coreVer = tagVer ? tagVer.split('-')[0] : null;
        const knownCore = known ? String(known).split('-')[0] : null;
        const isSame = Boolean(known && known !== 'unknown' && tagVer &&
            (known === tagVer || known === coreVer || (knownCore && knownCore === coreVer)));
        if (isSame) {
            ui.ok('macos-arm64  ' + known);
            return;
        }
        if (known && known !== 'unknown' && tagVer) {
            log('  macos-arm64  ' + known + ' -> ' + tagVer);
        } else {
            verSet('browser-macos-arm64', 'unknown');
            ui.warn('macos-arm64  ' + msg('inst_mac_unknown'));
            ui.note('     ' + msg('inst_mac_refresh'));
            return;
        }
    }
    if (process.platform === 'darwin') {
        const rel = await ghLatest('ungoogled-software/ungoogled-chromium-macos');
        const a = assetOf(rel, 'arm64-macos.dmg');
        const dmg = archivePath(a.name);
        await ensureFile(a.url, dmg, { sha256: a.sha, label: a.name });
        const mnt = path.join(WORK, 'macmnt');
        mkdirSync(mnt, { recursive: true });
        execFileSync('hdiutil', ['attach', '-nobrowse', '-quiet', '-mountpoint', mnt, dmg], { stdio: 'inherit' });
        try {
            const app = findIn(mnt, 'Chromium.app', 3) || path.join(mnt, 'Chromium.app');
            if (!existsSync(app)) die(msg('inst_no_app_dmg'));
            // Signed and notarized: never strip or delete anything inside.
            execFileSync('tar', ['-czf', macTar + '.part', '-C', path.dirname(app), 'Chromium.app'], { stdio: 'inherit' });
            renameSync(macTar + '.part', macTar);
            rmSync(macMarker, { force: true });
        } finally {
            try { execFileSync('hdiutil', ['detach', '-force', mnt], { stdio: 'ignore' }); } catch {}
        }
            verSet('browser-macos-arm64', rel.tag_name);
        return;
    }
    // Build the macOS bundle on ANY host: full 7-Zip reads the UDIF container
    // (bzip2 chunks + HFS+ volume). On Linux/macOS -snl keeps the .app symlinks
    // as links. Windows usually cannot create symlinks without elevation, so
    // there the links are read from the DMG listing and written straight into
    // the tar stream as POSIX symlink entries; NTFS never stores a link.
    if (macRel) {
        try {
            const a = assetOf(macRel, 'arm64-macos.dmg');
            const dmg = archivePath(a.name);
            await ensureFile(a.url, dmg, { sha256: a.sha, label: a.name });
            const seven = await sevenZip();
            const xdir = path.join(WORK, 'macx');
            rmSync(xdir, { recursive: true, force: true });
            mkdirSync(xdir, { recursive: true });
            let sdmLinks = null;
            if (process.platform === 'win32') {
                const listing = execFileSync(seven, ['l', '-slt', dmg],
                    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
                sdmLinks = listing.split(/\r?\n\r?\n/)
                    .filter((block) => /^Mode = l/m.test(block))
                    .map((block) => /^Path = (.*)$/m.exec(block)?.[1]).filter(Boolean);
                const unpacked = spawnSync(seven, ['x', '-y', '-snl', '-o' + xdir, dmg],
                    { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
                if (unpacked.error) throw unpacked.error;
                // 7-Zip returns 2 when only symlink creation failed; regular
                // files and directories are still complete. Other errors must
                // stop the build below.
                if (![0, 2].includes(unpacked.status)) {
                    throw new Error((unpacked.stderr || unpacked.stdout || '').trim() || '7-Zip failed: ' + unpacked.status);
                }
            } else {
                execFileSync(seven, ['x', '-y', '-snl', '-o' + xdir, dmg], { stdio: 'ignore' });
            }
            const app = findIn(xdir, 'Chromium.app', 3);
            if (!app) die(msg('inst_no_app_dmg'));
            if (process.platform === 'win32') {
                const appRel = path.relative(xdir, app).split(path.sep).join('/');
                const appTop = path.posix.basename(appRel);
                const links = new Map();
                for (const member of sdmLinks) {
                    const rel = member.split('\\').join('/');
                    if (!rel.startsWith(appRel + '/')) continue;
                    const got = spawnSync(seven, ['e', '-so', dmg, member], {
                        encoding: 'buffer', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
                    });
                    if (got.status !== 0 || !got.stdout || !got.stdout.length) {
                        throw new Error('cannot read macOS symlink target: ' + rel);
                    }
                    links.set(path.posix.relative(path.posix.dirname(appRel), rel), got.stdout.toString('utf8'));
                }
                const cur = [...links.keys()].find((x) => x.endsWith('/Contents/Frameworks/Chromium Framework.framework/Versions/Current'));
                if (!cur) die(msg('inst_mac_links'));
                await packPortableTarGz(path.dirname(app), macTar + '.part', [appTop], links);
            } else {
                const cur = path.join(app, 'Contents', 'Frameworks',
                    'Chromium Framework.framework', 'Versions', 'Current');
                if (existsSync(cur) && !lstatSync(cur).isSymbolicLink()) {
                    die(msg('inst_mac_links'));
                }
                execFileSync('tar', ['-czf', macTar + '.part', '-C', path.dirname(app), 'Chromium.app'],
                    { stdio: 'ignore' });
                // bsdtar on Windows records regular files as 0666 (no execute bit).
                // Restore POSIX modes before publishing the archive for macOS.
                await setPortableTarModes(macTar + '.part');
            }
            renameSync(macTar + '.part', macTar);
            rmSync(xdir, { recursive: true, force: true });
            verSet('browser-macos-arm64', macRel.tag_name);
            sizeSet([macTar]);
            rmSync(macMarker, { force: true });
            ui.ok('macos-arm64  ' + macRel.tag_name);
            return;
        } catch (e) {
            rmSync(macTar + '.part', { force: true });
            // Fall back to an explicitly configured universal mirror below.
            // Without a mirror an absent macOS browser is a fatal build error:
            // an admin USB must be usable on every supported OS.
            if (!(process.env.PC_MAC_BROWSER_URL || MAC_MIRROR_URL)) {
                throw new Error(msg('inst_mac_build_failed', String(e.message || e)));
            }
        }
    }
    const mirror = process.env.PC_MAC_BROWSER_URL || MAC_MIRROR_URL;
    if (mirror) {
        log('  ' + msg('inst_mac_mirror'));
        await download(mirror, macTar, { label: 'macos-arm64.tar.gz' });
        verSet('browser-macos-arm64', 'mirror');
        rmSync(macMarker, { force: true });
        return;
    }
    throw new Error(msg('inst_mac_build_failed', 'macOS browser release is unavailable'));
}

// ---------------------------------------------------------------- offline kit
async function buildOffline() {
    ui.step(msg('inst_step_offline'));
    const off = path.join(TOP, '7_offline');
    mkdirSync(path.join(off, 'models'), { recursive: true });
    mkdirSync(path.join(off, 'bin'), { recursive: true });

    const model = path.join(off, 'models', 'Qwen3-1.7B-Q4_K_M.gguf');
    const modelSources = await modelSourceInfos();
    let modelFresh = false, modelSha = null;
    if (!FORCE && existsSync(model)) {
        const localSize = statSync(model).size;
        // The first reachable source is authoritative; later ones are fallbacks.
        const preferred = modelSources[0];
        if (preferred.size === localSize) {
            const localSha = await sha256File(model);
            if (preferred.sha256 === localSha) { modelFresh = true; modelSha = localSha; }
        }
    }
    if (modelFresh) {
        verSet('model', modelSha);
        ui.ok('model  ' + msg('inst_present'));
    } else {
        let lastErr = null;
        for (const src of modelSources) {
            try {
                await download(src.url, model, { sha256: src.sha256, label: 'Qwen3-1.7B-Q4_K_M.gguf' });
                lastErr = null; verSet('model', src.sha256); sizeSet([model]); break;
            } catch (e) { lastErr = e; log('  ' + msg('inst_mirror_failed', e.message)); }
        }
        if (lastErr) throw lastErr;
    }

    const llama = await latestLlamaRelease();
    for (const p of PLATFORMS) {
        const name = llama.names[p];
        const srvName = 'llama-server' + exe(p);
        const final = path.join(off, 'bin', p);
        if (upToDate('llama-' + p, llama.ver, [path.join(final, srvName), ...bigFiles(final)])) {
            ui.ok(p + '  ' + llama.ver); continue;
        }
        const arc = archivePath(name);
        const asset = llama.assets.find((a) => a.name === name);
        const sha = (asset.digest || '').replace(/^sha256:/, '') || null;
        await ensureFile(asset.browser_download_url, arc, { sha256: sha, label: name });
        const xdir = path.join(WORK, 'lx-' + p);
        rmSync(xdir, { recursive: true, force: true });
        await extract(arc, xdir);
        const srv = findIn(xdir, srvName, 4);
        if (!srv) die(msg('inst_not_found_in', srvName, name));
        swapDir(path.dirname(srv), final);
        rmSync(xdir, { recursive: true, force: true });
        verSet('llama-' + p, llama.ver);
        sizeSet([path.join(final, srvName), ...bigFiles(final)]);
    }
    // The official Windows llama.cpp build imports the Microsoft VC++
    // runtime. Full Windows has it in System32, stripped WinPE images do not.
    // Keep the three redistributable DLLs beside llama-server.exe so importing
    // the module never depends on the host's installed Visual C++ runtime.
    const runtimeSrc = path.join(SRC, '7_offline', 'runtime', 'windows-x64');
    const runtimeDst = path.join(off, 'bin', 'windows-x64');
    for (const dll of ['MSVCP140.dll', 'VCRUNTIME140.dll', 'VCRUNTIME140_1.dll']) {
        const from = path.join(runtimeSrc, dll);
        if (!existsSync(from)) continue;
        const to = path.join(runtimeDst, dll);
        if (!existsSync(to) || statSync(to).size !== statSync(from).size) {
            mkdirSync(runtimeDst, { recursive: true });
            installFile(from, to);
        }
    }
}

// ---------------------------------------------------------------- scripts
// exFAT cannot store symlinks, and Windows needs privileges to create them.
// llama.cpp ships libllama.so -> libllama.so.1 -> libllama.so.1.0.0: if the link
// is dropped the loader finds nothing. Try a real link, else copy the target.
function copyLink(src,dst){
    let target;
    try{target=readlinkSync(src)}catch{return installFile(src,dst)}
    try{rmSync(dst,{force:true});symlinkSync(target,dst);return}catch{}
    const abs=path.resolve(path.dirname(src),target);
    try{if(lstatSync(abs).isFile())installFile(abs,dst)}catch{}
}
function copyTree(src, dst) {
    mkdirSync(dst, { recursive: true });
    for (const e of readdirSync(src, { withFileTypes: true })) {
        const a = path.join(src, e.name), b = path.join(dst, e.name);
        if (e.isSymbolicLink()) copyLink(a, b);
        else if (e.isDirectory()) copyTree(a, b);
        else installFile(a, b);
    }
}

async function copyLinkInBackground(src, dst) {
    let target;
    try { target = await fsp.readlink(src); } catch { return fsp.copyFile(src, dst); }
    try {
        await fsp.rm(dst, { recursive: true, force: true });
        await fsp.symlink(target, dst);
        return;
    } catch {}
    const abs = path.resolve(path.dirname(src), target);
    try {
        if ((await fsp.lstat(abs)).isFile()) await fsp.copyFile(abs, dst);
    } catch {}
}

async function copyTreeInBackground(src, dst, onBytes, skip = null, prefix = '') {
    await fsp.mkdir(dst, { recursive: true });
    for (const e of await fsp.readdir(src, { withFileTypes: true })) {
        const rel = prefix ? prefix + '/' + e.name : e.name;
        if (skip && skip.has(rel)) continue;
        const a = path.join(src, e.name), b = path.join(dst, e.name);
        if (e.isSymbolicLink()) await copyLinkInBackground(a, b);
        else if (e.isDirectory()) await copyTreeInBackground(a, b, onBytes, skip, rel);
        else if (e.isFile()) {
            const bytes = (await fsp.stat(a)).size;
            await fsp.copyFile(a, b);
            if (process.platform !== 'win32') { try { await fsp.chmod(b, 0o755); } catch {} }
            onBytes(bytes);
        }
    }
}

// Seed the cache-side build base asynchronously, with a real byte counter.
// skip contains slash-separated paths relative to src (directories or files).
async function copyTreeToCache(src, dst, skip = null) {
    const total = Math.max(1, dirSizeSync(src, skip));
    const label = msg('inst_staging_copy', '').replace(/:\s*\{0\}\s*$/, '').trim() || 'Copying to temporary cache';
    let copied = 0;
    let shown = 0;
    let lastTime = Date.now();
    ui.bar(label, 0, total, 0);
    const timer = setInterval(() => {
        const now = Date.now();
        const dt = Math.max(0.1, (now - lastTime) / 1000);
        const actual = Math.min(total, Math.max(shown, copied));
        const speed = ((actual - shown) / 1048576) / dt;
        shown = actual;
        lastTime = now;
        ui.bar(label, shown, total, speed);
    }, 400);
    try {
        await copyTreeInBackground(src, dst, (bytes) => { copied += bytes; }, skip);
    } finally {
        clearInterval(timer);
    }
    ui.barDone(label, copied, false);
}

function curLangIsRu() { return String(msg('inst_ask_mode')).trim().startsWith('Р'); }

function buildScripts() {
    ui.step(msg('inst_step_scripts'));
    let updatedCount = 0;
    let deferred = false;
    const countTreeFiles = (d) => {
        let n = 0;
        for (const e of readdirSync(d, { withFileTypes: true })) {
            if (e.isDirectory()) n += countTreeFiles(path.join(d, e.name));
            else if (e.isFile()) n++;
        }
        return n;
    };
    const sourceIsTarget = path.resolve(SRC) === path.resolve(TARGET_TOP);
    const deployDir = (rel) => {
        const from = path.join(SRC, ...rel.split('/')), to = path.join(TOP, ...rel.split('/'));
        if (!existsSync(from) || path.resolve(from) === path.resolve(to)) return;
        const tmp = path.join(WORK, 'tree-' + rel.replace(/[\\/]/g, '-'));
        rmSync(tmp, { recursive: true, force: true });
        copyTree(from, tmp);
        updatedCount += countTreeFiles(tmp);
        swapDir(tmp, to);
    };

    // Installed QWEN updating itself: the authored files already live next to
    // the installer. An npm/repository run has SRC outside the target, so every
    // authored file must be deployed from that fresh source.
    if (!sourceIsTarget) {
        for (const f of ['package.json', 'README_QWEN.md', 'LICENSE', 'pq', 'pq.bat', 'pq.ps1']) {
            const src = path.join(SRC, f);
            if (existsSync(src)) { installFile(src, path.join(TOP, f)); updatedCount++; }
        }
        for (const rel of ['1_browser-start', '2_cloud-start', '3_offline-start', '6_language', '4_secrets',
                           '8_system/lib', '8_system/readme', '8_system/defaults']) deployDir(rel);
        const offlineReadme = path.join(SRC, '7_offline', 'README-offline.md');
        if (existsSync(offlineReadme)) {
            mkdirSync(path.join(TOP, '7_offline'), { recursive: true });
            installFile(offlineReadme, path.join(TOP, '7_offline', 'README-offline.md'));
            updatedCount++;
        }
    }

    const sysSrcDir = path.join(SRC, '8_system');
    if (existsSync(sysSrcDir)) {
        for (const f of readdirSync(sysSrcDir)) {
            if (!/\.(sh|mjs|ps1|tsv)$/.test(f) && f !== 'README-system.md') continue;
            if (path.resolve(sysSrcDir, f) === path.resolve(SYS, f)) continue;
            installFile(path.join(sysSrcDir, f), path.join(SYS, f));
            updatedCount++;
        }
    }
    const setupSrc = path.join(SRC, '5_setup');
    const setupDst = path.join(TOP, '5_setup');
    if (existsSync(setupSrc)) {
        const tmp = path.join(WORK, 'tree-setup');
        rmSync(tmp, { recursive: true, force: true });
        copyTree(setupSrc, tmp);
        for (const f of readdirSync(tmp)) {
            if (!f.endsWith('.bat')) continue;
            const fp = path.join(tmp, f);
            const txt = readFileSync(fp, 'utf8').replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
            writeFileSync(fp, txt, 'ascii');
        }
        const setupFilesCount = countTreeFiles(tmp);
        if (path.resolve(setupSrc) !== path.resolve(setupDst)) {
            swapDir(tmp, setupDst);
            updatedCount += setupFilesCount;
        } else {
            // Keep this outside CACHE: on success CACHE is removed before the
            // process exits, while this copy must survive until the exit handler
            // has finished applying the updated setup files.
            const deferredDir = path.join(SYS, '.deferred-setup-' + process.pid + '-' + Date.now());
            rmSync(deferredDir, { recursive: true, force: true });
            copyTree(tmp, deferredDir);
            rmSync(tmp, { recursive: true, force: true });
            updatedCount += setupFilesCount;
            deferred = true;
            process.on('exit', () => {
                try {
                    if (process.platform === 'win32') {
                        const nodeBin = path.join(TARGET_TOP, '8_system', 'bin', 'windows-x64',
                            'qwen-code', 'node', 'node.exe');
                        const launcher = path.join(TARGET_TOP, '8_system', 'win-launcher.mjs');
                        const child = spawn(nodeBin, [launcher, 'apply-tree', deferredDir, setupDst], {
                            detached: true, stdio: 'ignore', windowsHide: true,
                        });
                        child.unref();
                    } else {
                        const helper = `set s="${deferredDir}" & set d="${setupDst}" & ping -n 2 127.0.0.1 >nul & robocopy "%s%" "%d%" /E /IS /IT >nul & rmdir /s /q "%s%"`;
                        execFileSync('cmd.exe', ['/d', '/c', helper], { stdio: 'ignore', windowsHide: true });
                    }
                } catch {} finally {
                    try { rmSync(deferredDir, { recursive: true, force: true }); } catch {}
                }
            });
        }
    }
    // A fresh/repository source may carry generated READMEs/settings in its
    // own language. Apply the language selected for THIS install.
    if (!sourceIsTarget) {
        execFileSync(process.execPath, [path.join(SYS, 'set-lang.mjs'), LANG], { stdio: 'ignore' });
    }
    const statusText = msg('inst_setup_deferred');
    const doneWord = '\x1b[32m' + msg('inst_done') + '\x1b[0m';
    const suffix = deferred ? ` (${updatedCount} ${curLangIsRu() ? 'файлов, применятся при выходе' : 'files, applied on exit'})` : ` (${updatedCount} ${curLangIsRu() ? 'файлов' : 'files'})`;
    process.stderr.write('      ' + statusText + ' ' + doneWord + suffix + '\n');
}

async function selfUpdateShell() {
    if (restorePath || process.env.PC_NO_SELF_UPDATE) return;
    if (path.resolve(SRC) !== path.resolve(TARGET_TOP)) return;
    if (!PORTABLE_VERSION) return;
    let latest = '', tarballUrl = '';
    try {
        const release = await getJson(GITHUB_RELEASES_URL, 1);
        latest = String(release.tag_name || '').replace(/^v/i, '');
        const asset = Array.isArray(release.assets)
            ? release.assets.find((a) => a.name === 'qwen-portable.tgz')
            : null;
        tarballUrl = asset && asset.browser_download_url;
    } catch {
        return;
    }
    if (!latest || !tarballUrl || !isNewerVersion(latest, PORTABLE_VERSION)) return;
    ui.note(msg('self_update', latest));
    // The child installer clears its own cache at startup. Keep the extracted
    // package and its cache outside the parent's cache, otherwise the child
    // deletes the very installer files it is about to copy.
    const tempRoot = path.join(os.tmpdir(), 'qwen-self-update-' + process.pid + '-' + Date.now());
    try {
        mkdirSync(tempRoot, { recursive: true });
        const tarball = path.join(tempRoot, 'package.tgz');
        const extractDir = path.join(tempRoot, 'package-extract');
        await download(tarballUrl, tarball, { label: 'self-update' });
        await extractTarGzPortable(tarball, extractDir);
        const installer = path.join(extractDir, 'package', '5_setup', 'install-qwen-portable.mjs');
        if (!existsSync(installer)) throw new Error('self-update package has no installer');
        const args = [installer, TARGET_TOP, '--only', 'scripts'];
        if (LANG) args.push('--lang', LANG);
        const child = spawnSync(process.execPath, args, {
            stdio: ['ignore', 'ignore', 'pipe'],
            encoding: 'utf8',
            env: {
                ...process.env,
                PC_NO_SELF_UPDATE: '1',
                BUILD_CACHE: path.join(tempRoot, 'build-cache'),
            },
        });
        if (child.status !== 0) {
            throw new Error((child.stderr || '').trim() || ('exit ' + child.status));
        }
        PORTABLE_VERSION = latest;
        ui.ok(msg('self_update_done', latest));
    } finally {
        rmSync(tempRoot, { recursive: true, force: true });
    }
}

// ---------------------------------------------------------------- main
const steps = [['qwen', buildQwen], ['age', buildAge], ['browser', buildBrowser],
               ['offline', buildOffline], ['scripts', buildScripts]];
ui.steps(steps.filter(([name]) => want(name)).length);
let allOk = true;
for (const [name, fn] of steps) {
    if (!want(name)) continue;
    try {
        await fn();
    } catch (e) {
        // Every component is mandatory for the universal admin build. A
        // partial USB that lacks one OS's browser or offline kit is not a
        // successful installation/update.
        die(e.message);
    }
}
if (USE_STAGED_ARCHIVE) {
    // The build ran entirely in the cache. Only now touch the real QWEN:
    // transfer the finished staging tree as one archive and unpack it there.
    await shipStagedToTarget(TOP, TARGET_TOP);
    TOP = TARGET_TOP;
    SYS = TARGET_SYS;
    mkdirSync(path.join(TOP, '9_work'), { recursive: true });
}

// ---------------------------------------------------------------- restore
// Restore is explicit (normally started by backup-Linux.sh / backup-macOS.command /
// backup-Windows.bat inside a backup folder). The QWEN program is installed
// first so the fresh age binary can open the projects archive.
let restoreFailed = false;

if (restorePath) {
    if (targetHasData(TARGET_TOP)) {
        ui.warn(msg('inst_restore_conflict', TARGET_TOP));
        restoreFailed = true;
    } else {
        process.stderr.write('\n  ' + ui.C.title + msg('inst_restore_step') + ui.C.x + '\n');
        const hasArchive = existsSync(path.join(restorePath, '9_work.tar.age'));
        if (hasArchive) {
            if (!process.stdin.isTTY) {
                ui.fail(msg('inst_restore_tty'));
                restoreFailed = true;
            } else {
                ui.note(msg('inst_restore_need_password'));
            }
        }
        if (!restoreFailed) {
            try {
                await restoreBackup(restorePath, TARGET_TOP);
                ui.ok(msg('inst_restore_done', restorePath));
            } catch (error) {
                ui.fail(msg('inst_restore_failed', restorePath, error.message));
                restoreFailed = true;
            }
        }
    }
}

try {
    await selfUpdateShell();
} catch (error) {
    ui.warn(msg('self_update_failed', error.message));
}

const t1 = Date.now();
const rows = [];
// Version labels go through the catalogue too: a raw 'unknown' or '?'
// would stay English inside an otherwise Russian report.
const verLabel = (v) => (v && v !== 'unknown' && v !== '?') ? v : msg('inst_ver_unknown');
function dirSize(d) {
    let n = 0;
    if (!existsSync(d)) return 0;
    const stack = [d];
    while (stack.length) {
        const cur = stack.pop();
        for (const e of readdirSync(cur, { withFileTypes: true })) {
            const p = path.join(cur, e.name);
            if (e.isDirectory()) stack.push(p);
            else try { n += statSync(p).size; } catch {}
        }
    }
    return n;
}
for (const p of PLATFORMS) {
    const b = path.join(SYS, 'bin', p);
    if (existsSync(b)) rows.push({ where: '8_system/bin/' + p, bytes: dirSize(b),
        what: 'qwen ' + verLabel(vers.get('qwen')) + ', age ' + verLabel(vers.get('age')) });
}
for (const p of PLATFORMS) {
    const br = path.join(SYS, 'browser', p.endsWith('arm64') ? 'macos-arm64.tar.gz' : p);
    const sz = p.endsWith('arm64') ? (existsSync(br) ? statSync(br).size : 0) : dirSize(br);
    if (sz > 0) rows.push({ where: '8_system/browser/' + (p.endsWith('arm64') ? 'macos-arm64' : p),
        bytes: sz, what: 'chromium ' + verLabel(vers.get('browser-' + p) || vers.get('browser-macos-arm64')) });
}
const models = path.join(TOP, '7_offline', 'models');
if (existsSync(models)) rows.push({ where: '7_offline/models', bytes: dirSize(models), what: 'Qwen3-1.7B-Q4_K_M' });
for (const p of PLATFORMS) {
    const ob = path.join(TOP, '7_offline', 'bin', p);
    if (existsSync(ob)) rows.push({ where: '7_offline/bin/' + p, bytes: dirSize(ob), what: 'llama.cpp ' + verLabel(vers.get('llama-' + p)) });
}
// The components above are not the whole folder: secrets, scripts, launchers
// and 9_work/ also take space. Count everything so the total matches what the
// file manager shows, and show the remainder as its own line.
const comp = rows.reduce((a, r) => a + r.bytes, 0);
const disk = dirSize(TOP);
if (disk > comp) rows.push({ where: msg('inst_other'), bytes: disk - comp,
    what: msg('inst_other_what') });
ui.report(rows, { disk, net: netBytes(), secs: Math.round((t1 - T0) / 1000) });

if (existsSync(ARCHIVES_DIR)) {
    for (const e of readdirSync(ARCHIVES_DIR, { withFileTypes: true })) {
        if (e.isFile() && !usedArchives.has(e.name)) {
            rmSync(path.join(ARCHIVES_DIR, e.name), { force: true });
        }
    }
}

if (allOk) {
    freshTargetToCleanup = '';
    rmSync(CACHE, { recursive: true, force: true });
    process.stderr.write('\x1b[1A  ' + '\n  ' + msg('inst_cache_cleaned') + '\n\n');
    ui.finish(msg('inst_finished', PORTABLE_VERSION || '?'));
    process.stderr.write('\n'); // keep a blank line before the shell prompt
} else {
    keepCacheForRetry = true;
    ui.warn(msg('inst_cache_kept_err'));
    // Automation must see a non-zero exit if an optional component failed.
    process.exitCode = 1;
}
if (restoreFailed) process.exitCode = 1;
