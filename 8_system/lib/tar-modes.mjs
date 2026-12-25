// Restore POSIX permissions in a tar.gz that was created on Windows.
// Windows filesystems do not store Unix execute bits, so bsdtar records every
// regular file as 0666. Chromium.app then cannot launch on macOS.
import { createReadStream, createWriteStream, renameSync, rmSync, statSync,
         existsSync, mkdirSync, writeFileSync, copyFileSync, readdirSync, lstatSync } from 'node:fs';
import { createGunzip, createGzip } from 'node:zlib';
import { Transform, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';

export async function setPortableTarModes(file) {
    const tmp = file + '.fixed';
    let pending = Buffer.alloc(0);
    let dataBlocks = 0;
    let ended = false;
    const tarBlock = (block) => {
        if (ended) return;
        if (dataBlocks > 0) { dataBlocks--; return; }
        if (block.every((b) => b === 0)) return;
        const type = String.fromCharCode(block[156] || 48);
        const sizeText = block.subarray(124, 136).toString('ascii').replace(/[^0-7]/g, '');
        const size = parseInt(sizeText || '0', 8);
        dataBlocks = Math.ceil(size / 512);
        if (type === '0' || type === '5') {
            block.write('0000755\0', 100, 8, 'ascii');
        } else if (type === '2') {
            block.write('0000777\0', 100, 8, 'ascii');
        }
        // Recompute the header checksum: spaces while summing, then six octal
        // digits, NUL, and space in the checksum field itself.
        block.fill(0x20, 148, 156);
        let sum = 0;
        for (const b of block) sum += b;
        block.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    };
    const fixer = new Transform({
        transform(chunk, _enc, done) {
            try {
                const buf = pending.length ? Buffer.concat([pending, chunk]) : chunk;
                let offset = 0;
                while (buf.length - offset >= 512) {
                    tarBlock(buf.subarray(offset, offset + 512));
                    offset += 512;
                }
                if (offset) this.push(buf.subarray(0, offset));
                pending = buf.subarray(offset);
                done();
            } catch (e) { done(e); }
        },
        flush(done) {
            try {
                if (pending.length) throw new Error('tar stream does not end on a 512-byte boundary');
                ended = true;
                done();
            } catch (e) { done(e); }
        },
    });
    try {
        await pipeline(createReadStream(file), createGunzip(), fixer, createGzip({ level: 6 }), createWriteStream(tmp));
        if (statSync(tmp).size < 1024) throw new Error('rewritten tar.gz is empty');
        rmSync(file, { force: true });
        renameSync(tmp, file);
    } catch (e) {
        rmSync(tmp, { force: true });
        throw e;
    }
}

// Extract a POSIX .tar.gz on Windows without asking Windows to create Unix
// symlinks or hard links. Regular files and directories are written normally;
// links are materialised as ordinary copies after their targets are available.
// This keeps Linux/macOS binary kits usable on FAT/exFAT/NTFS without admin
// rights or Developer Mode. Only archive members inside dest are accepted.
export async function extractTarGzPortable(file, dest, onProgress = null) {
    dest = path.resolve(dest);
    mkdirSync(dest, { recursive: true });
    const root = dest + path.sep;
    const safePath = (name) => {
        const rel = name.replace(/\\/g, '/').replace(/^\.\/+/, '');
        if (!rel || rel.startsWith('/') || /^[A-Za-z]:/.test(rel) || rel.split('/').includes('..')) {
            throw new Error('unsafe archive path: ' + name);
        }
        const out = path.resolve(dest, ...rel.split('/'));
        if (!out.startsWith(root)) throw new Error('archive path escapes destination: ' + name);
        return out;
    };
    const parsePax = (text) => {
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
    };
    let buf = Buffer.alloc(0), pendingName = '', pendingLink = '', writing = null;
    const links = [];
    const input = createReadStream(file);
    const totalBytes = statSync(file).size;
    let readBytes = 0;
    if (onProgress) {
        input.on('data', (chunk) => {
            readBytes += chunk.length;
            onProgress(Math.min(readBytes, totalBytes), totalBytes);
        });
        onProgress(0, totalBytes);
    }
    for await (const chunk of input.pipe(createGunzip())) {
        buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
        for (;;) {
            if (writing) {
                if (buf.length < writing.total) break;
                const data = buf.subarray(0, writing.size);
                buf = buf.subarray(writing.total);
                const w = writing;
                writing = null;
                if (w.type === 'x' || w.type === 'g') {
                    if (w.type === 'x') {
                        const pax = parsePax(data.toString('utf8'));
                        if (pax.path) pendingName = pax.path;
                        if (pax.linkpath) pendingLink = pax.linkpath;
                    }
                    continue;
                }
                if (w.type === 'L') { pendingName = data.toString('utf8').replace(/\0+$/, ''); continue; }
                if (w.type === 'K') { pendingLink = data.toString('utf8').replace(/\0+$/, ''); continue; }
                if (w.type === '5') { mkdirSync(safePath(w.name), { recursive: true }); continue; }
                if (w.type === '0' || w.type === '\0' || w.type === '7') {
                    const out = safePath(w.name);
                    mkdirSync(path.dirname(out), { recursive: true });
                    writeFileSync(out, data);
                    continue;
                }
                if (w.type === '2' || w.type === '1') {
                    links.push({ type: w.type, name: w.name, link: w.link });
                    continue;
                }
                // Device nodes, FIFOs and metadata-only records are not needed
                // in a portable Windows build.
            }
            if (buf.length < 512) break;
            const block = buf.subarray(0, 512);
            buf = buf.subarray(512);
            if (block.every((b) => b === 0)) continue;
            const octal = (from, to) => parseInt(block.subarray(from, to).toString('ascii').replace(/\0.*$/, '').trim() || '0', 8);
            let name = block.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
            const prefix = block.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
            if (prefix) name = prefix + '/' + name;
            if (pendingName) { name = pendingName; pendingName = ''; }
            let link = block.subarray(157, 257).toString('utf8').replace(/\0.*$/, '');
            if (pendingLink) { link = pendingLink; pendingLink = ''; }
            const size = octal(124, 136);
            if (!Number.isFinite(size) || size < 0) throw new Error('invalid tar entry size: ' + name);
            writing = { type: String.fromCharCode(block[156] || 48), name, link, size,
                        total: Math.ceil(size / 512) * 512 };
        }
    }
    if (writing) throw new Error('truncated tar archive: ' + file);
    if (onProgress) onProgress(totalBytes, totalBytes);
    let remaining = links;
    for (let pass = 0; pass <= links.length && remaining.length; pass++) {
        const next = [];
        for (const item of remaining) {
            const target = item.type === '1'
                ? safePath(item.link)
                : path.resolve(path.dirname(safePath(item.name)), ...item.link.split('/'));
            if (!target.startsWith(root) || !existsSync(target)) { next.push(item); continue; }
            try {
                if (!statSync(target).isFile()) { next.push(item); continue; }
                const out = safePath(item.name);
                mkdirSync(path.dirname(out), { recursive: true });
                rmSync(out, { force: true });
                copyFileSync(target, out);
            } catch { next.push(item); }
        }
        if (next.length === remaining.length) break;
        remaining = next;
    }
    if (remaining.length) throw new Error('cannot materialise archive links: ' +
        remaining.slice(0, 3).map((x) => x.name).join(', '));
}

// Pack a directory tree on Windows into .tar.gz while recording macOS symlinks
// as real tar symlink entries. Windows does not need to create those links on
// NTFS: the caller supplies their POSIX targets (for example read from the DMG
// metadata by 7-Zip), and they are written straight into the tar stream.
function tarHeader(name, { size = 0, mode = 0o755, type = '0', link = '' } = {}) {
    const h = Buffer.alloc(512, 0);
    Buffer.from(name, 'utf8').copy(h, 0, 0, Math.min(Buffer.byteLength(name, 'utf8'), 100));
    h.write(mode.toString(8).padStart(7, '0') + '\0', 100, 8, 'ascii');
    h.write('0000000\0', 108, 8, 'ascii');
    h.write('0000000\0', 116, 8, 'ascii');
    h.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
    h.write(Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + '\0', 136, 12, 'ascii');
    h.fill(0x20, 148, 156);
    h.write(type, 156, 1, 'ascii');
    if (link) Buffer.from(link, 'utf8').copy(h, 157, 0, Math.min(Buffer.byteLength(link, 'utf8'), 100));
    h.write('ustar\0', 257, 6, 'ascii');
    h.write('00', 262, 2, 'ascii');
    let sum = 0;
    for (const b of h) sum += b;
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    return h;
}

export async function packPortableTarGz(rootDir, dest, topNames, linkMap = new Map()) {
    rootDir = path.resolve(rootDir);
    const zeroPad = (n) => Buffer.alloc((512 - (n % 512)) % 512, 0);
    async function* longRecord(text, type) {
        const data = Buffer.from(text + '\0', 'utf8');
        yield tarHeader('././@LongLink', { size: data.length, mode: 0, type });
        yield data;
        if (data.length % 512) yield zeroPad(data.length);
    }
    async function* entry(rel) {
        const full = path.join(rootDir, ...rel.split('/'));
        if (linkMap.has(rel)) {
            const target = String(linkMap.get(rel));
            if (Buffer.byteLength(rel, 'utf8') > 100) yield* longRecord(rel, 'L');
            if (Buffer.byteLength(target, 'utf8') > 100) yield* longRecord(target, 'K');
            yield tarHeader(rel, { mode: 0o777, type: '2', link: target });
            return;
        }
        const st = lstatSync(full);
        if (st.isDirectory()) {
            const name = rel + '/';
            if (Buffer.byteLength(name, 'utf8') > 100) yield* longRecord(name, 'L');
            yield tarHeader(name, { mode: 0o755, type: '5' });
            const children = readdirSync(full).sort((a, b) => a.localeCompare(b));
            for (const child of children) yield* entry(rel + '/' + child);
            return;
        }
        if (!st.isFile()) return;
        if (Buffer.byteLength(rel, 'utf8') > 100) yield* longRecord(rel, 'L');
        yield tarHeader(rel, { size: st.size, mode: 0o755, type: '0' });
        let written = 0;
        for await (const chunk of createReadStream(full)) { written += chunk.length; yield chunk; }
        if (written !== st.size) throw new Error('source file changed while packing: ' + rel);
        if (written % 512) yield zeroPad(written);
    }
    async function* all() {
        for (const top of [...topNames].sort((a, b) => a.localeCompare(b))) yield* entry(top);
        yield Buffer.alloc(1024, 0);
    }
    await pipeline(Readable.from(all()), createGzip({ level: 6 }), createWriteStream(dest));
}
