'use strict';
// Windows-only preload used by 2_cloud-start/Windows.bat. Original Qwen Code
// ignores BROWSER on win32 and opens authorization URLs with
// `powershell.exe -Command "Start-Process '<url>'"`. Redirect only that call
// to our portable browser without editing Qwen's files.
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');
const { promisify } = require('node:util');

const root = path.resolve(__dirname, '..');          // 8_system/
const browserScript = path.join(root, 'browser-open.ps1');
const originalExecFile = cp.execFile;
const originalSpawn = cp.spawn;
const originalSpawnSync = cp.spawnSync;

function traceDir() {
    return process.env.QWEN_HOME ? path.dirname(process.env.QWEN_HOME) : require('node:os').tmpdir();
}
function trace(event) {
    try {
        fs.appendFileSync(path.join(traceDir(), 'browser-hook.log'),
            new Date().toISOString() + ' pid=' + process.pid + ' ' + event + '\n');
    } catch { /* diagnostics must never affect Qwen */ }
}
trace('loaded');

delete process.env.NODE_OPTIONS;

function portableUrlFromPowerShell(file, args) {
    if (!/^(?:.*[\\/])?powershell(?:\.exe)?$/i.test(String(file).trim())) return '';
    if (!Array.isArray(args)) return '';
    const i = args.findIndex((a) => /^-(?:command|c)$/i.test(String(a)));
    if (i < 0) return '';
    const command = String(args[i + 1] || '').trim();
    const m = /^Start-Process\s+'((?:[^']|'')+)'\s*$/i.exec(command);
    if (!m) return '';
    try {
        const url = new URL(m[1].replace(/''/g, "'"));
        return (url.protocol === 'https:' || url.protocol === 'http:') ? url.href : '';
    } catch { return ''; }
}

function openPortable(url) {
    // Deterministic test seam: record the redirected URL without opening a UI.
    if (process.env.PC_QWEN_BROWSER_HOOK_DRYRUN === '1') {
        if (process.env.PC_QWEN_BROWSER_HOOK_LOG) {
            fs.appendFileSync(process.env.PC_QWEN_BROWSER_HOOK_LOG, url + '\n');
        }
        return;
    }
    trace('opening browser launcher in a separate console');
    // A plain detached Node child has no console and PowerShell silently exits.
    // `cmd /c start` creates a real visible console for the age prompt and our
    // browser status messages. The URL travels via env, so `&` stays intact.
    const comspec = process.env.ComSpec || process.env.COMSPEC || 'C:\\Windows\\System32\\cmd.exe';
    const child = originalSpawn(comspec, [
        '/d', '/c', 'start', '', 'powershell.exe', '-NoProfile', '-ExecutionPolicy',
        'Bypass', '-File', browserScript,
    ], {
        detached: false, stdio: 'ignore', windowsHide: false,
        env: { ...process.env, PC_BROWSER_AUTH_URL: url, NODE_OPTIONS: '' },
    });
    trace('browser launcher pid=' + child.pid);
    child.on('error', (e) => trace('launcher error=' + (e && e.code ? e.code : e)));
    child.unref();
}

cp.execFile = function portableBrowserExecFile(file, args, options, callback) {
    if (typeof options === 'function') { callback = options; options = undefined; }
    if (typeof args === 'function') { callback = args; args = undefined; }
    const url = portableUrlFromPowerShell(file, args);
    if (!url) return originalExecFile.apply(this, arguments);
    trace('intercepted PowerShell Start-Process host=' + new URL(url).host);
    let error = null;
    try { openPortable(url); } catch (e) { error = e; }
    if (typeof callback === 'function') {
        if (error) process.nextTick(callback, error);
        else process.nextTick(callback, null, '', '');
    }
    return undefined;
};
// cli-entry.js starts the real interactive UI as a second Node process running
// cli.js. Inject this preload into exactly that child; NODE_OPTIONS is unsafe
// here because Windows paths may contain spaces and parentheses.
function isQwenCliChild(file, args) {
    return Array.isArray(args) && /^node(?:\.exe)?$/i.test(path.basename(String(file))) &&
        args.some((a) => /(?:^|[\\/])cli\.js$/i.test(String(a))) && !args.includes(__filename);
}
cp.spawn = function qwenChildWithBrowserHook(file, args, options) {
    if (isQwenCliChild(file, args)) args = ['--require', __filename, ...args];
    return originalSpawn.call(this, file, args, options);
};
cp.spawnSync = function qwenChildSyncWithBrowserHook(file, args, options) {
    if (isQwenCliChild(file, args)) args = ['--require', __filename, ...args];
    return originalSpawnSync.call(this, file, args, options);
};
// Preserve the normal util.promisify(execFile) result shape for every other
// caller in Qwen: { stdout, stderr } instead of just stdout.
cp.execFile[promisify.custom] = function portableBrowserExecFileAsync(...args) {
    return new Promise((resolve, reject) => {
        cp.execFile(...args, (error, stdout, stderr) => {
            if (error) reject(error);
            else resolve({ stdout, stderr });
        });
    });
};
// openBrowserSecurely imports the named ESM binding `execFile` and promisifies
// it after this preload has run; expose the patched CommonJS function to it.
syncBuiltinESMExports();
