// ui.mjs - banner, colours, progress bars and the final report.
// Same look as the original installer: green banner, cyan step numbers,
// white bold titles, green OK, yellow warnings, red failures.
import { msg } from '../i18n.mjs';

const TTY = process.stderr.isTTY && !process.env.NO_COLOR;
const c = (n) => TTY ? '\x1b[' + n + 'm' : '';
const C = {
    banner: c('32'),   // green  - the banner only
    num:    c('36'),   // cyan   - [n/N]
    title:  c('1'),    // bold   - step titles
    ok:     c('32'),   // green  - OK marks and progress fill
    warn:   c('33'),   // yellow
    err:    c('31'),   // red
    dim:    c('2'),    // grey   - secondary text
    x:      c('0'),
};

const BANNER = [
    "   ___                       ____            _        _     _",
    "  / _ \\__      _____ _ __   |  _ \\ ___  _ __| |_ __ _| |__ | | ___",
    " | | | \\ \\ /\\ / / _ \\ '_ \\  | |_) / _ \\| '__| __/ _` | '_ \\| |/ _ \\",
    " | |_| |\\ V  V /  __/ | | | |  __/ (_) | |  | || (_| | |_) | |  __/",
    "  \\__\\_\\ \\_/\\_/ \\___|_| |_| |_|   \\___/|_|   \\__\\__,_|_.__/|_|\\___|",
];

const w = (s) => process.stderr.write(s + '\n');

export function banner(subtitle) {
    w('');
    for (const line of BANNER) w(C.banner + line + C.x);
    if (subtitle) w('  ' + subtitle);
}

let stepNo = 0, stepTotal = 5;
export function steps(n) { stepTotal = n; stepNo = 0; }
export function step(title) {
    stepNo++;
    w('');
    w(C.num + '[' + stepNo + '/' + stepTotal + ']' + C.x + ' ' + C.title + title + C.x);
}
export function ok(msg)   { w(C.ok + '      OK' + C.x + ' ' + msg); }
export function note(msg) { w('      ' + C.dim + msg + C.x); }
export function warn(msg) { w(C.warn + '      ' + C.x + ' ' + msg); }
export function fail(msg) { w(C.err + '  FAIL' + C.x + ' ' + msg); }
export function finish(msg) { w('  ' + C.ok + msg + C.x); }
// Pad the label so values line up in every language: translated labels
// have different lengths (target/цель), manual spaces would break again.
export function info(k, v) { w('  ' + C.dim + String(k).padEnd(7) + C.x + ' ' + v); }

// Labels are never truncated. A long file name is printed ONCE on its own
// line; the bar below it is then redrawn in place on every tick.
const COL = 24;
const IND = '      ';
const CLR = TTY ? '\x1b[K' : '';
let shownLabel = null;

function labelPart(label) {
    const t = String(label);
    // Unified layout: always print name on its own line, bar below.
    if (shownLabel === t) return ''; // already printed name, just return empty for bar redraw
    shownLabel = t;
    return t + '\n' + IND;
}

// Progress bar: green fill, dim remainder, plain numbers.
export function bar(label, done, total, speed) {
const W = 28;
const t = String(label);
if (shownLabel !== t) {
    shownLabel = t;
    process.stderr.write('\n' + IND + t + '\n');
}
const frac = total ? Math.min(1, done / total) : 0;
const fill = Math.round(frac * W);
const pct = total ? String(Math.round(frac * 100)).padStart(3) + '%' : '    ';
const mb = (done / 1048576).toFixed(1);
const sp = speed ? '  ' + speed.toFixed(1) + ' MB/s' : '';
process.stderr.write('\r' + IND + C.ok + '#'.repeat(fill) + C.dim + '.'.repeat(W - fill) + C.x +
    ' ' + pct + '  ' + mb + ' MB' + sp + CLR);
}

export function barDone(label, bytes, cached) {
const W = 28;
const t = String(label);
if (shownLabel !== t) {
    shownLabel = t;
    process.stderr.write('\n' + IND + t + '\n');
}
process.stderr.write('\r' + IND + C.ok + '#'.repeat(W) + C.x +
    ' 100%  ' + (bytes / 1048576).toFixed(1) + ' MB' +
    (cached ? C.dim + '  cached' + C.x : '') + CLR + '\n');
shownLabel = null;
}
export // Decimal units, like file managers and drive labels: 1 GB = 1000 MB.
// Binary divisors here used to print GiB while labelling it GB, so the total
// never matched what the folder properties showed.
function human(n) {
    if (n >= 1e9) return (n / 1e9).toFixed(2) + ' GB';
    if (n >= 1e6) return (n / 1e6).toFixed(1) + ' MB';
    if (n >= 1e3) return (n / 1e3).toFixed(0) + ' KB';
    return n + ' B';
}

export function report(rows, totals) {
    const line = '  ' + C.dim + '-'.repeat(66) + C.x;
    w('');
    w(line);
    w('  ' + C.title + msg('ui_summary') + C.x);
    for (const r of rows) {
        w('  ' + r.where.padEnd(32) + human(r.bytes).padStart(9) +
          '  ' + C.dim + r.what + C.x);
    }
    w(line);
    w('  ' + C.title + msg('ui_total', human(totals.disk)) + C.x +
      msg('ui_rest', human(totals.net), totals.secs));
    w('');
}
export { C };
