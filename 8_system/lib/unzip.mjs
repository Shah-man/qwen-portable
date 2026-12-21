// unzip.mjs - minimal ZIP extractor (no external tools).
// Reads the central directory, inflates entries with zlib. Handles the
// stored (0) and deflate (8) methods, which cover every archive we fetch.
import { readFileSync, writeFileSync, mkdirSync, chmodSync, symlinkSync,
         existsSync, rmSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import path from 'node:path';

export function unzip(file, dest) {
    dest = path.resolve(dest);
    const buf = readFileSync(file);
    // End of Central Directory record: signature 0x06054b50, search backwards.
    let eocd = -1;
    for (let i = buf.length - 22; i >= 0 && i > buf.length - 65558; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('not a zip: EOCD not found');
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    let n = 0;
    for (let i = 0; i < count; i++) {
        if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad central header');
        const method = buf.readUInt16LE(p + 10);
        const csize = buf.readUInt32LE(p + 20);
        const nameLen = buf.readUInt16LE(p + 28);
        const extraLen = buf.readUInt16LE(p + 30);
        const commentLen = buf.readUInt16LE(p + 32);
        const mode = buf.readUInt32LE(p + 38) >>> 16;   // unix permissions
        if (csize === 0xffffffff) throw new Error('zip64 not supported: ' + name);
        const lho = buf.readUInt32LE(p + 42);
        const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
        p += 46 + nameLen + extraLen + commentLen;

        const out = path.join(dest, name);
        if (!out.startsWith(path.resolve(dest))) throw new Error('zip path escape: ' + name);
        if (name.endsWith('/')) { mkdirSync(out, { recursive: true }); continue; }

        const nl = buf.readUInt16LE(lho + 26), el = buf.readUInt16LE(lho + 28);
        const data = buf.subarray(lho + 30 + nl + el, lho + 30 + nl + el + csize);
        let raw;
        if (method === 0) raw = data;
        else if (method === 8) raw = inflateRawSync(data);
        else throw new Error(`unsupported zip method ${method} for ${name}`);
        mkdirSync(path.dirname(out), { recursive: true });
        // Unix symlinks live in the zip as regular entries whose payload is
        // the target path. Recreate them instead of writing a text file.
        if ((mode & 0o170000) === 0o120000 && process.platform !== 'win32') {
            if (existsSync(out)) rmSync(out, { force: true });
            symlinkSync(raw.toString('utf8'), out);
        } else {
            writeFileSync(out, raw);
            if (process.platform !== 'win32' && mode) chmodSync(out, mode & 0o777);
        }
        n++;
    }
    return n;
}
