// Pure Node ustar reader/writer used by the Windows launchers.
// It has no dependency on tar.exe, PowerShell or native npm modules.
import {
    closeSync, copyFileSync, createReadStream, createWriteStream, existsSync, lstatSync,
    mkdirSync, openSync, readlinkSync, readFileSync, readdirSync, rmSync,
    statSync, writeSync,
} from 'node:fs';
import { createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ZERO_PAD = (n) => (n % 512 ? Buffer.alloc(512 - (n % 512)) : null);
const ascii = (s) => Buffer.from(s, 'utf8');
const modeOctal = (n, width) => n.toString(8).padStart(width - 1, '0') + '\0';

function header(name, { size = 0, mode = 0o644, type = '0', link = '', mtime = 0 } = {}) {
    const h = Buffer.alloc(512, 0);
    ascii(name).copy(h, 0, 0, Math.min(Buffer.byteLength(name), 100));
    h.write(modeOctal(mode, 8), 100, 8, 'ascii');
    h.write('0000000\0', 108, 8, 'ascii');
    h.write('0000000\0', 116, 8, 'ascii');
    h.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
    h.write(Math.floor(mtime || Date.now() / 1000).toString(8).padStart(11, '0') + '\0', 136, 12, 'ascii');
    h.fill(0x20, 148, 156);
    h.write(type, 156, 1, 'ascii');
    if (link) ascii(link).copy(h, 157, 0, Math.min(Buffer.byteLength(link), 100));
    h.write('ustar\0', 257, 6, 'ascii');
    h.write('00', 262, 2, 'ascii');
    h.write('root', 265, 4, 'ascii');
    h.write('root', 297, 4, 'ascii');
    let sum = 0;
    for (const b of h) sum += b;
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    return h;
}

function normalizeNames(names) {
    return names.map((x) => String(x).replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+$/, ''))
        .filter((x) => x && x !== '.');
}

// Yield a portable ustar stream. GNU LongLink records cover paths over 100
// bytes; ordinary regular files, directories and symbolic links are stored.
export async function* createTar(rootDir, topNames, options = {}) {
    rootDir = path.resolve(rootDir);
    const exclude = options.exclude || (() => false);
    async function* longRecord(text, type) {
        const data = ascii(text + '\0');
        yield header('././@LongLink', { size: data.length, mode: 0, type });
        yield data;
        const pad = ZERO_PAD(data.length);
        if (pad) yield pad;
    }
    async function* entry(rel) {
        if (exclude(rel)) return;
        const full = path.join(rootDir, ...rel.split('/'));
        let st;
        try { st = lstatSync(full); } catch (e) {
            if (e.code === 'ENOENT') return;
            throw e;
        }
        const mtime = Math.floor(st.mtimeMs / 1000);
        if (st.isSymbolicLink()) {
            const target = readlinkSync(full);
            if (Buffer.byteLength(rel) > 100) yield* longRecord(rel, 'L');
            if (Buffer.byteLength(target) > 100) yield* longRecord(target, 'K');
            yield header(rel, { mode: 0o777, type: '2', link: target, mtime });
            return;
        }
        if (st.isDirectory()) {
            const name = rel + '/';
            if (Buffer.byteLength(name) > 100) yield* longRecord(name, 'L');
            yield header(name, { mode: 0o755, type: '5', mtime });
            for (const child of readdirSync(full).sort((a, b) => a.localeCompare(b))) {
                yield* entry(rel + '/' + child);
            }
            return;
        }
        if (!st.isFile()) return;
        if (Buffer.byteLength(rel) > 100) yield* longRecord(rel, 'L');
        yield header(rel, { size: st.size, mode: 0o644, type: '0', mtime });
        let written = 0;
        for await (const chunk of createReadStream(full)) {
            written += chunk.length;
            yield chunk;
        }
        if (written !== st.size) throw new Error('source changed while packing: ' + rel);
        const pad = ZERO_PAD(written);
        if (pad) yield pad;
    }
    for (const name of normalizeNames(topNames).sort((a, b) => a.localeCompare(b))) yield* entry(name);
    yield Buffer.alloc(1024, 0);
}

export async function packTar(rootDir, dest, topNames, options = {}) {
    mkdirSync(path.dirname(dest), { recursive: true });
    try {
        await pipeline(Readable.from(createTar(rootDir, topNames, options)), createWriteStream(dest));
    } catch (error) {
        try { rmSync(dest, { force: true }); } catch {}
        throw error;
    }
}

function octal(block, from, to) {
    const raw = block.subarray(from, to);
    if (raw[0] & 0x80) {
        let n = 0;
        for (let i = 1; i < raw.length; i++) n = n * 256 + raw[i];
        return n;
    }
    return parseInt(raw.toString('ascii').replace(/\0.*$/, '').trim() || '0', 8);
}

function parsePax(text) {
    const result = {};
    let i = 0;
    while (i < text.length) {
        const sp = text.indexOf(' ', i);
        if (sp < 0) break;
        const len = parseInt(text.slice(i, sp), 10);
        if (!Number.isFinite(len) || len <= 0) throw new Error('invalid pax header');
        const rec = text.slice(sp + 1, i + len).replace(/\n$/, '');
        const eq = rec.indexOf('=');
        if (eq > 0) result[rec.slice(0, eq)] = rec.slice(eq + 1);
        i += len;
    }
    return result;
}

// Extract an ordinary ustar archive (optionally gzip-compressed) into a fresh
// destination. Paths are confined to dest; links are materialised as copies
// after all regular members are available. Large files are written in chunks.
export async function extractTar(file, dest, options = {}) {
    dest = path.resolve(dest);
    mkdirSync(dest, { recursive: true });
    const rootPrefix = dest + path.sep;
    const safePath = (name) => {
        const rel = String(name).replace(/\\/g, '/').replace(/^\.\/+/, '');
        if (!rel || rel.startsWith('/') || /^[A-Za-z]:/.test(rel) || rel.split('/').includes('..')) {
            throw new Error('unsafe archive path: ' + name);
        }
        const out = path.resolve(dest, ...rel.split('/'));
        if (!out.startsWith(rootPrefix)) throw new Error('archive path escapes destination: ' + name);
        return out;
    };
    const input = createReadStream(file);
    const total = statSync(file).size;
    let readBytes = 0;
    if (options.onProgress) {
        input.on('data', (chunk) => {
            readBytes += chunk.length;
            options.onProgress(Math.min(readBytes, total), total);
        });
        options.onProgress(0, total);
    }
    const source = options.gzip ? input.pipe(createGunzip()) : input;
    let state = 'header';
    let headerBuf = Buffer.alloc(0);
    let remaining = 0;
    let padding = 0;
    let current = null;
    let fd = null;
    let pendingName = '', pendingLink = '';
    const links = [];
    const closeOutput = () => {
        if (fd !== null) { closeSync(fd); fd = null; }
    };
    const finishEntry = () => {
        closeOutput();
        current = null;
        remaining = padding = 0;
        state = 'header';
        headerBuf = Buffer.alloc(0);
    };
    try {
        for await (const chunk of source) {
            let offset = 0;
            while (offset < chunk.length) {
                if (state === 'header') {
                    const take = Math.min(512 - headerBuf.length, chunk.length - offset);
                    headerBuf = Buffer.concat([headerBuf, chunk.subarray(offset, offset + take)]);
                    offset += take;
                    if (headerBuf.length !== 512) continue;
                    const block = headerBuf;
                    headerBuf = Buffer.alloc(0);
                    if (block.every((b) => b === 0)) { state = 'zero'; continue; }
                    let name = block.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
                    const prefix = block.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
                    if (prefix) name = prefix + '/' + name;
                    if (pendingName) { name = pendingName; pendingName = ''; }
                    let link = block.subarray(157, 257).toString('utf8').replace(/\0.*$/, '');
                    if (pendingLink) { link = pendingLink; pendingLink = ''; }
                    const type = String.fromCharCode(block[156] || 48);
                    const size = octal(block, 124, 136);
                    if (!Number.isFinite(size) || size < 0) throw new Error('invalid tar entry size: ' + name);
                    if (['x', 'g', 'L', 'K'].includes(type) && size > 16 * 1024 * 1024) {
                        throw new Error('oversized tar metadata entry: ' + name);
                    }
                    current = { type, name, link, size, meta: [] };
                    remaining = size;
                    padding = (512 - (size % 512)) % 512;
                    state = remaining ? 'data' : 'padding';
                    if (type === '5') mkdirSync(safePath(name), { recursive: true });
                    else if (type === '0' || type === '\0' || type === '7') {
                        const out = safePath(name);
                        mkdirSync(path.dirname(out), { recursive: true });
                        rmSync(out, { force: true });
                        fd = openSync(out, 'w');
                    }
                    if (!remaining) {
                        if (type === '2' || type === '1') links.push({ type, name, link });
                        if (!padding) finishEntry(); else state = 'padding';
                    }
                } else if (state === 'data') {
                    const take = Math.min(remaining, chunk.length - offset);
                    const data = chunk.subarray(offset, offset + take);
                    offset += take;
                    remaining -= take;
                    const type = current.type;
                    if (['x', 'g', 'L', 'K'].includes(type)) current.meta.push(data);
                    else if (fd !== null) writeSync(fd, data);
                    if (!remaining) {
                        const name = current.name;
                        if (type === 'x') {
                            const pax = parsePax(Buffer.concat(current.meta).toString('utf8'));
                            if (pax.path) pendingName = pax.path;
                            if (pax.linkpath) pendingLink = pax.linkpath;
                        } else if (type === 'g') {
                            const pax = parsePax(Buffer.concat(current.meta).toString('utf8'));
                            if (pax.path) pendingName = pax.path;
                        } else if (type === 'L') pendingName = Buffer.concat(current.meta).toString('utf8').replace(/\0+$/, '');
                        else if (type === 'K') pendingLink = Buffer.concat(current.meta).toString('utf8').replace(/\0+$/, '');
                        else if (type === '2' || type === '1') links.push({ type, name, link: current.link });
                        closeOutput();
                        if (padding) state = 'padding';
                        else finishEntry();
                    }
                } else if (state === 'padding') {
                    const take = Math.min(padding, chunk.length - offset);
                    padding -= take;
                    offset += take;
                    if (!padding) finishEntry();
                } else {
                    offset = chunk.length;
                }
            }
        }
    } catch (error) {
        closeOutput();
        throw error;
    }
    if (state === 'data') { closeOutput(); throw new Error('truncated tar archive: ' + file); }
    closeOutput();
    let left = links;
    for (let pass = 0; pass <= links.length && left.length; pass++) {
        const next = [];
        for (const item of left) {
            let target;
            try {
                target = item.type === '1'
                    ? safePath(item.link)
                    : path.resolve(path.dirname(safePath(item.name)), ...item.link.split('/'));
                if (!target.startsWith(rootPrefix) || !existsSync(target) || !statSync(target).isFile()) {
                    next.push(item); continue;
                }
                const out = safePath(item.name);
                mkdirSync(path.dirname(out), { recursive: true });
                rmSync(out, { force: true });
                copyFileSync(target, out);
            } catch { next.push(item); }
        }
        if (next.length === left.length) break;
        left = next;
    }
    if (left.length) throw new Error('cannot materialise archive links: ' +
        left.slice(0, 3).map((x) => x.name).join(', '));
    if (options.onProgress) options.onProgress(total, total);
}

export async function readTarNames(file, options = {}) {
    // Lightweight listing for gzip tar previews without extracting to disk.
    const input = createReadStream(file);
    const source = options.gzip ? input.pipe(createGunzip()) : input;
    const names = [];
    let buf = Buffer.alloc(0), skip = 0, pending = '';
    for await (const chunk of source) {
        buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
        while (buf.length >= 512) {
            if (skip) {
                const use = Math.min(skip, buf.length);
                buf = buf.subarray(use); skip -= use;
                if (skip) break;
            }
            if (buf.length < 512) break;
            const b = buf.subarray(0, 512); buf = buf.subarray(512);
            if (b.every((x) => x === 0)) continue;
            let name = b.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
            const type = String.fromCharCode(b[156] || 48);
            const size = octal(b, 124, 136);
            if (['x', 'g'].includes(type)) { skip = Math.ceil(size / 512) * 512; continue; }
            if (type === 'L') { skip = Math.ceil(size / 512) * 512; continue; }
            if (pending) { name = pending; pending = ''; }
            names.push(name);
            skip = Math.ceil(size / 512) * 512;
        }
    }
    return names;
}

export function isTarModuleMain() {
    return process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}
