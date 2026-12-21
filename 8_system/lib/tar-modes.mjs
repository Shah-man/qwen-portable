// Restore POSIX permissions in a tar.gz that was created on Windows.
// Windows filesystems do not store Unix execute bits, so bsdtar records every
// regular file as 0666. Chromium.app then cannot launch on macOS.
import { createReadStream, createWriteStream, renameSync, rmSync, statSync } from 'node:fs';
import { createGunzip, createGzip } from 'node:zlib';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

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
