#!/usr/bin/env node
// check-model.mjs - keep the subscription model up to date.
//
//   node check-model.mjs <settings.json>
//
// Fetches the model list from api.qwen.ai (public endpoint, no token),
// picks the newest qwen*-max / qwen*-max-preview and writes it into
// model.name when the configured one is older or absent. Since 2026-11
// the API lists plain releases (qwen4-max) with no -preview suffix, so
// both spellings are accepted; on equal versions the release wins.
// Any failure is non-fatal: the launcher continues with the saved model.

import { readFileSync, writeFileSync } from 'node:fs';
import { msg, OUTPUT_LANGUAGE } from './i18n.mjs';
import { useNativeProxy } from './lib/proxy-env.mjs';

useNativeProxy(import.meta.url);

const MODELS_URL = 'https://api.qwen.ai/compatible-mode/v1/models';
const file = process.argv[2];

function parseModel(id) {
    const m = /^qwen(\d+(?:\.\d+)*)-max(-preview)?$/.exec(id);
    if (!m) return null;
    return { v: m[1].split('.').map(Number), preview: Boolean(m[2]) };
}

function newer(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const x = a[i] || 0, y = b[i] || 0;
        if (x !== y) return x > y;
    }
    return false;
}

function sameVersion(a, b) {
    return !newer(a, b) && !newer(b, a);
}

function better(a, b) {
    if (newer(a.v, b.v)) return true;
    return sameVersion(a.v, b.v) && !a.preview && b.preview;
}

async function main() {
    if (!file) throw new Error('usage: node check-model.mjs <settings.json>');
    const res = await fetch(MODELS_URL, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    const ids = (body.data || []).map((m) => m.id).filter(Boolean);
    let best = null, bestM = null;
    for (const id of ids) {
        const m = parseModel(id);
        if (m && (!bestM || better(m, bestM))) { best = id; bestM = m; }
    }
    const settings = JSON.parse(readFileSync(file, 'utf8'));
    const current = settings.model && settings.model.name;
    if (!best) {
        console.log(msg('cm_no_max', current));
        return;
    }
    if (current === best) {
        console.log(msg('cm_current', best));
        return;
    }
    settings.model = { ...(settings.model || {}), name: best };
    settings.general = { ...(settings.general || {}), outputLanguage: OUTPUT_LANGUAGE };
    writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
    console.log(msg('cm_updated', current || msg('none'), best));
}

main().catch((e) => {
    console.log(msg('cm_skipped', e.message));
});
