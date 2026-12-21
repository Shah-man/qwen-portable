// Native Node.js implementation of the age v1 scrypt (passphrase) recipient.
// Used only for key.age, so password prompts can be fully localized and hidden.
// The resulting files are standard age files readable by the official age CLI.
// Spec: https://c2sp.org/age#the-scrypt-recipient-type
import {
    randomBytes, scryptSync, createCipheriv, createDecipheriv,
    hkdfSync, createHmac, timingSafeEqual,
} from 'node:crypto';

const LABEL = Buffer.from('age-encryption.org/v1/scrypt', 'ascii');
const CHUNK = 64 * 1024;
const MAX_WORK = 20;
const ZERO_NONCE = Buffer.alloc(12);

const rawB64 = (buf) => buf.toString('base64').replace(/=+$/, '');
function decodeB64(s) {
    if (!/^[A-Za-z0-9+/]+$/.test(s)) throw new Error('invalid base64');
    return Buffer.from(s, 'base64');
}
const hkdf = (ikm, salt, info, len = 32) =>
    Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from(info, 'ascii'), len));

function scryptKey(passphrase, salt, work) {
    const N = 1 << work;
    // Node requires maxmem to exceed 128 * N * r; leave generous headroom.
    const maxmem = Math.max(64 * 1024 * 1024, 256 * N * 8);
    return scryptSync(Buffer.from(passphrase, 'utf8'), Buffer.concat([LABEL, salt]), 32, {
        N, r: 8, p: 1, maxmem,
    });
}

function wrapKey(passphrase, salt, work, fileKey) {
    const key = scryptKey(passphrase, salt, work);
    const c = createCipheriv('chacha20-poly1305', key, ZERO_NONCE, { authTagLength: 16 });
    return Buffer.concat([c.update(fileKey), c.final(), c.getAuthTag()]);
}

function unwrapKey(passphrase, salt, work, body, fileKeyOut) {
    if (body.length !== 32) throw new Error('invalid wrapped key');
    const key = scryptKey(passphrase, salt, work);
    const d = createDecipheriv('chacha20-poly1305', key, ZERO_NONCE, { authTagLength: 16 });
    d.setAuthTag(body.subarray(16));
    try {
        const out = Buffer.concat([d.update(body.subarray(0, 16)), d.final()]);
        if (out.length !== 16) throw new Error('invalid file key');
        out.copy(fileKeyOut);
    } catch { throw new Error('incorrect passphrase'); }
}

function encryptPayload(fileKey, plaintext) {
    const nonce = randomBytes(16);
    const key = hkdf(fileKey, nonce, 'payload');
    const parts = [nonce];
    const chunks = Math.max(1, Math.ceil(plaintext.length / CHUNK));
    for (let i = 0; i < chunks; i++) {
        const start = i * CHUNK;
        const chunk = plaintext.subarray(start, Math.min(plaintext.length, start + CHUNK));
        const n = Buffer.alloc(12);
        n.writeUInt32BE(i, 7);
        n[11] = i === chunks - 1 ? 1 : 0;
        const c = createCipheriv('chacha20-poly1305', key, n, { authTagLength: 16 });
        parts.push(c.update(chunk), c.final(), c.getAuthTag());
    }
    return Buffer.concat(parts);
}

function decryptPayload(fileKey, payload) {
    if (payload.length < 32) throw new Error('truncated age payload');
    const nonce = payload.subarray(0, 16);
    const key = hkdf(fileKey, nonce, 'payload');
    const out = [];
    let off = 16, counter = 0;
    while (off < payload.length) {
        const remaining = payload.length - off;
        const take = Math.min(CHUNK + 16, remaining);
        const final = remaining <= CHUNK + 16;
        if (take < 16) throw new Error('truncated age chunk');
        const ct = payload.subarray(off, off + take - 16);
        const tag = payload.subarray(off + take - 16, off + take);
        const n = Buffer.alloc(12);
        n.writeUInt32BE(counter, 7);
        n[11] = final ? 1 : 0;
        const d = createDecipheriv('chacha20-poly1305', key, n, { authTagLength: 16 });
        d.setAuthTag(tag);
        try { out.push(d.update(ct), d.final()); } catch { throw new Error('age payload authentication failed'); }
        off += take;
        counter++;
        if (!final) continue;
        break;
    }
    if (off !== payload.length) throw new Error('invalid age chunk length');
    return Buffer.concat(out);
}

export function encryptPassphrase(plaintext, passphrase, work = 18) {
    if (typeof passphrase !== 'string' || passphrase.length === 0) throw new Error('empty passphrase');
    const fileKey = randomBytes(16);
    const salt = randomBytes(16);
    const body = wrapKey(passphrase, salt, work, fileKey);
    const prefix = Buffer.from(
        'age-encryption.org/v1\n' +
        '-> scrypt ' + rawB64(salt) + ' ' + work + '\n' +
        rawB64(body) + '\n' + '---', 'ascii');
    const macKey = hkdf(fileKey, Buffer.alloc(0), 'header');
    const mac = createHmac('sha256', macKey).update(prefix).digest();
    const header = Buffer.concat([prefix, Buffer.from(' ' + rawB64(mac) + '\n', 'ascii')]);
    return Buffer.concat([header, encryptPayload(fileKey, Buffer.from(plaintext))]);
}

export function decryptPassphrase(data, passphrase) {
    const lines = [];
    let off = 0;
    for (;;) {
        const nl = data.indexOf(0x0a, off);
        if (nl < 0) throw new Error('not an age file: incomplete header');
        lines.push({ start: off, next: nl + 1, text: data.subarray(off, nl).toString('latin1') });
        off = nl + 1;
        if (lines[lines.length - 1].text.startsWith('--- ')) break;
        if (lines.length > 10000) throw new Error('age header is too large');
    }
    if (lines[0].text !== 'age-encryption.org/v1') throw new Error('not an age v1 file');
    let i = 1, stanza = null;
    while (i < lines.length && lines[i].text.startsWith('-> ')) {
        const args = lines[i].text.slice(3).split(' ');
        if (args.length !== 3 || args[0] !== 'scrypt' || !/^[1-9][0-9]*$/.test(args[2])) {
            throw new Error('unsupported age recipient in passphrase file');
        }
        if (stanza) throw new Error('multiple age recipient stanzas are not allowed');
        let encoded = '';
        for (;;) {
            if (i + 1 >= lines.length) throw new Error('truncated age recipient');
            const line = lines[++i].text;
            encoded += line;
            if (line.length < 64) break;
        }
        const salt = decodeB64(args[1]);
        if (salt.length !== 16) throw new Error('invalid scrypt salt');
        const work = Number(args[2]);
        if (!Number.isInteger(work) || work > MAX_WORK) throw new Error('unsupported scrypt work factor');
        const body = decodeB64(encoded);
        if (body.length !== 32) throw new Error('invalid scrypt body');
        stanza = { salt, work, body };
        i++;
    }
    if (!stanza || i !== lines.length - 1) throw new Error('not a passphrase-encrypted age file');
    const macLine = lines[i];
    if (!/^[A-Za-z0-9+/]{43}$/.test(macLine.text.slice(4))) throw new Error('invalid age header MAC');
    const fileKey = Buffer.alloc(16);
    unwrapKey(passphrase, stanza.salt, stanza.work, stanza.body, fileKey);
    const prefix = data.subarray(0, macLine.start + 3);
    const expected = createHmac('sha256', hkdf(fileKey, Buffer.alloc(0), 'header')).update(prefix).digest();
    const got = decodeB64(macLine.text.slice(4));
    if (got.length !== 32 || !timingSafeEqual(got, expected)) throw new Error('invalid age header MAC');
    return decryptPayload(fileKey, data.subarray(macLine.next));
}
