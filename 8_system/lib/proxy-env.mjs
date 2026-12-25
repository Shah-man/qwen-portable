// proxy-env.mjs - explicit and automatic system proxy discovery.
//
// Priority: PC_BUILD_PROXY -> standard proxy environment variables -> manual
// system proxy settings -> direct connection. Detection is best-effort and
// never throws: an absent/unsupported setting simply means direct access.
// Node 22.21+ can route native fetch through HTTP(S)_PROXY when re-executed
// with NODE_USE_ENV_PROXY=1. On older Node fetch.mjs tries optional undici.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PROXY_KEYS = ['PC_BUILD_PROXY', 'HTTPS_PROXY', 'https_proxy',
                    'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'];

function run(file, args) {
    return spawnSync(file, args, { encoding: 'utf8', timeout: 4000, windowsHide: true });
}

export function normalizeProxy(value) {
    let s = String(value || '').trim();
    if (!s) return '';
    if (/^direct:\/\//i.test(s)) return '';
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'http://' + s;
    try {
        const u = new URL(s);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
        return u.href.replace(/\/$/, '');
    } catch { return ''; }
}

// Explicit environment always wins and keeps the user's manual override.
export function envProxy() {
    for (const key of PROXY_KEYS) {
        const raw = process.env[key];
        if (raw && raw.trim()) {
            const url = normalizeProxy(raw);
            if (url) return { url, source: key };
        }
    }
    return null;
}

export function detectSystemProxy() {
    try {
        if (process.platform === 'win32') {
            // Manual proxy from Windows Internet Settings (WinINET), the same
            // setting used by Edge/Chrome/Control Panel.
            const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
            const value = (name) => {
                const r = run('reg.exe', ['query', key, '/v', name]);
                if (r.status !== 0) return '';
                const m = new RegExp('^\\s*' + name + '\\s+REG_\\w+\\s+(.*?)\\s*$', 'mi').exec(r.stdout || '');
                return m ? m[1].trim() : '';
            };
            if (!/^(0x)?1$/i.test(value('ProxyEnable'))) return null;
            let raw = value('ProxyServer');
            if (raw.includes('=')) {
                const map = Object.fromEntries(raw.split(';').map((x) => {
                    const i = x.indexOf('='); return i > 0 ? [x.slice(0, i).toLowerCase(), x.slice(i + 1)] : ['', ''];
                }));
                raw = map.https || map.http || '';
            }
            const url = normalizeProxy(raw);
            return url ? { url, source: 'windows-system-proxy' } : null;
        }
        if (process.platform === 'darwin') {
            const r = run('/usr/sbin/scutil', ['--proxy']);
            if (r.status !== 0) return null;
            const map = {};
            for (const line of (r.stdout || '').split(/\r?\n/)) {
                const m = /^\s*([A-Za-z0-9]+)\s*:\s*(.*?)\s*$/.exec(line);
                if (m) map[m[1]] = m[2];
            }
            for (const proto of ['HTTPS', 'HTTP']) {
                if (map[proto + 'Enable'] !== '1') continue;
                const host = map[proto + 'Proxy'] || '';
                const port = map[proto + 'Port'] || '';
                if (!host || !/^\d+$/.test(port)) continue;
                const url = normalizeProxy(host + ':' + port);
                if (url) return { url, source: 'macos-system-proxy' };
            }
            return null;
        }
        // Linux desktop environments do not expose one universal variable.
        // GNOME proxy settings via gsettings, then KDE kioslaverc.
        const gnomeMode = run('gsettings', ['get', 'org.gnome.system.proxy', 'mode']);
        if (gnomeMode.status === 0) {
            const mode = (gnomeMode.stdout || '').trim().replace(/^['"]|['"]$/g, '');
            if (mode === 'manual') {
                for (const proto of ['https', 'http']) {
                    const h = run('gsettings', ['get', 'org.gnome.system.proxy.' + proto, 'host']);
                    const p = run('gsettings', ['get', 'org.gnome.system.proxy.' + proto, 'port']);
                    if (h.status !== 0 || p.status !== 0) continue;
                    const host = (h.stdout || '').trim().replace(/^['"]|['"]$/g, '');
                    const port = (p.stdout || '').trim();
                    if (!host || !/^\d+$/.test(port)) continue;
                    const url = normalizeProxy(host + ':' + port);
                    if (url) return { url, source: 'gnome-system-proxy' };
                }
            }
        }
        for (const tool of ['kreadconfig6', 'kreadconfig5']) {
            const base = ['--file', 'kioslaverc', '--group', 'Proxy Settings'];
            const type = run(tool, [...base, '--key', 'ProxyType']);
            if (type.status !== 0 || (type.stdout || '').trim() !== '1') continue;
            let raw = (run(tool, [...base, '--key', 'httpProxy']).stdout || '').trim();
            raw = raw.replace(/^(https?:\/\/\S+)\s+(\d+)$/i, '$1:$2');
            const url = normalizeProxy(raw);
            if (url) return { url, source: 'kde-system-proxy' };
        }
    } catch { /* detection must never break download */ }
    return null;
}

export function resolveProxy() {
    return envProxy() || detectSystemProxy();
}

export function useNativeProxy(metaUrl) {
    const explicit = envProxy();
    const selected = explicit || detectSystemProxy();
    if (!selected) return;
    const env = { ...process.env, NODE_USE_ENV_PROXY: '1' };
    if (explicit && process.env.PC_BUILD_PROXY) {
        env.HTTPS_PROXY = explicit.url;
        env.HTTP_PROXY = explicit.url;
        env.https_proxy = explicit.url;
        env.http_proxy = explicit.url;
    } else if (!explicit) {
        // Apply the detected system proxy only to this installer process tree.
        env.HTTPS_PROXY = selected.url;
        env.HTTP_PROXY = selected.url;
        env.https_proxy = selected.url;
        env.http_proxy = selected.url;
    } else {
        if (!env.HTTPS_PROXY) env.HTTPS_PROXY = env.https_proxy || '';
        if (!env.HTTP_PROXY) env.HTTP_PROXY = env.http_proxy || '';
        if (!env.HTTPS_PROXY && !env.HTTP_PROXY) {
            env.HTTPS_PROXY = selected.url;
            env.HTTP_PROXY = selected.url;
        }
    }
    if (!env.NO_PROXY && env.no_proxy) env.NO_PROXY = env.no_proxy;
    if (process.env.NODE_USE_ENV_PROXY === '1') return;
    if (process.execArgv.includes('--use-env-proxy')) return;
    if (!process.allowedNodeEnvironmentFlags?.has('--use-env-proxy')) return;
    if (process.allowedNodeEnvironmentFlags.has('--disable-warning')) {
        env.NODE_OPTIONS = [process.env.NODE_OPTIONS, '--disable-warning=UNDICI-EHPA']
            .filter(Boolean).join(' ');
    }
    const script = fileURLToPath(metaUrl);
    const args = [...process.execArgv, script, ...process.argv.slice(2)];
    const r = spawnSync(process.execPath, args, { stdio: 'inherit', env });
    if (r.error) return; // restricted environment: keep running in-process
    process.exit(r.status === null ? 1 : r.status);
}
