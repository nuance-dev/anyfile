// Recordings from hospitals and sport: EDF and its relatives, PhysioNet, and the ways an electrocardiogram is stored.
import { ascii, decodeText, Reader, Xml } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, Page } from '../../core/types.ts';
import { bad, day, marks, micro, real, ROOM, room, signal, span, sweeps, when, type Ch, type Mark } from './util.ts';

const uncalibrated = 'Channels without valid calibration are shown in raw counts.';

/* EDF, EDF+, BDF */
export function edf(b: Bytes): Opened {
  const r = new Reader(b), wide = b[0] === 0xff, w = wide ? 3 : 2, decimal = (s: string) => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN;
  const num = (n: number) => decimal(r.str(n).trim()); r.seek(168); const date = r.str(8), time = r.str(8), head = num(8), plus = r.str(44); let records = num(8); const dur = num(8), ns = num(4);
  if (!Number.isInteger(ns) || ns < 1 || ns > 4096 || !Number.isInteger(head) || head < 256 * (ns + 1) || head > b.length) bad();
  if (!Number.isInteger(records) || records < -1 || !Number.isFinite(dur) || dur < 0) bad();
  const col = (n: number) => Array.from({ length: ns }, () => r.str(n).trim());
  const label = col(16); r.skip(80 * ns); const unit = col(8), pmin = col(8).map(decimal), pmax = col(8).map(decimal), dmin = col(8).map(decimal), dmax = col(8).map(decimal); r.skip(80 * ns); const spr = col(8).map(decimal);
  if (spr.some(x => !Number.isInteger(x) || x < 0 || x >= 1e8)) bad();
  let size = 0; const offs = spr.map(x => { const offset = size; size += x * w; return offset; });
  if (!size || size > b.length - head) bad();
  const fit = Math.floor((b.length - head) / size); if (records <= 0 || records > fit) records = fit;
  const notes = label.map(l => /^(EDF|BDF) Annotations$/.test(l)), mark: Mark[] = [], D = plus.startsWith('EDF+D') || plus.startsWith('BDF+D');
  const annotations = notes.flatMap((note, i) => note && spr[i] ? [i] : []);
  if (D && (!annotations.length || records > ROOM / 2)) bad();
  const begin = new Float64Array(D ? records : 0).fill(NaN);
  if (annotations.length) for (let k = 0; k < records; k++) { let first = true; for (const c of annotations) { const p = head + k * size + offs[c], t = decodeText(b.subarray(p, p + spr[c] * w)); for (const tal of t.split('\0')) { const m = /^([+-][\d.]+)(?:\x15([\d.]+))?\x14([^]*)$/.exec(tal); if (!m) continue; if (first) { if (D) begin[k] = +m[1]; first = false; } for (const s of m[3].split('\x14')) if (s && mark.length < 1e6) mark.push({ t: +m[1], d: m[2] ? +m[2] : undefined, what: s }); } } }
  const use = label.map((_, i) => i).filter(i => !notes[i] && spr[i] > 0 && !(wide && /^status$/i.test(label[i]))), p = /(\d\d).(\d\d).(\d\d)/.exec(date), q = /(\d\d).(\d\d).(\d\d)/.exec(time), y = p ? +p[3] + (+p[3] < 85 ? 2000 : 1900) : 0, start = p && q ? when(y, +p[2], +p[1], +q[1], +q[2], +q[3]) : undefined;
  if (!use.length || !(dur > 0)) { if (!mark.length) bad(); return staged(mark, start) ?? { view: marks(mark)[0].view, facts: { Recorded: day(real(start)), Events: mark.length } }; }
  const samples = use.reduce((a, i) => a + spr[i], 0);
  if (samples > ROOM || !Number.isFinite(samples / dur) || !Number.isFinite(records * dur)) bad();
  // In EDF+D each record has its own onset. Even a short gap can span several samples.
  const t0 = begin[0] ?? 0;
  for (let k = 0; k < begin.length; k++) if (!Number.isFinite(begin[k]) || (k > 0 && begin[k] <= begin[k - 1])) bad();
  const whole = D ? begin[records - 1] - t0 + dur : records * dur;
  if (!Number.isFinite(whole)) bad();
  let n = Math.min(records, Math.floor(ROOM / samples));
  while (D && n > 1 && ((begin[n - 1] - t0) / dur + 1) * samples > ROOM) n--;
  let raw = false;
  const ch: Ch[] = use.map(i => {
    const s = spr[i], k = (pmax[i] - pmin[i]) / (dmax[i] - dmin[i]);
    const good = Number.isInteger(dmin[i]) && Number.isInteger(dmax[i]) && dmax[i] > dmin[i] &&
      Number.isFinite(Math.fround(pmin[i])) && Number.isFinite(Math.fround(pmax[i])) && Number.isFinite(k) && k !== 0;
    if (!good) raw = true;
    const offset = (j: number) => D ? Math.round((begin[j] - t0) / dur * s) : j * s;
    const d = new Float32Array(offset(n - 1) + s); if (D) d.fill(NaN);
    for (let j = 0; j < n; j++) { let q = head + j * size + offs[i], o = offset(j); for (let z = 0; z < s; z++, q += w) { const v = wide ? (b[q] | b[q + 1] << 8 | b[q + 2] << 16) << 8 >> 8 : (b[q] | b[q + 1] << 8) << 16 >> 16; d[o++] = good ? (v - dmin[i]) * k + pmin[i] : v; } }
    return { name: label[i].replace(/^EEG (?=\S)/, '').replace(/\.+$/, ''), unit: good ? micro(unit[i]) : 'counts', rate: s / dur, data: d }; });
  return signal(ch, { start, whole, also: marks(mark), note: raw ? uncalibrated : undefined });
}
/** The stairs with their names, over the hours of the clock when the file knows them. */
function night(x: number[], y: number[], start?: number): Page {
  const W = 1200, H = 560, L = 150, R = 40, T = 104, step = 78, rows = ['Awake', 'Dreaming', 'Light sleep', 'Deeper sleep', 'Deep sleep'], ink = ['#f08c00', '#e64980', '#74a9ff', '#3b6fe0', '#1f3a93'], asleep = x.filter((_, i) => y[i] < 4), a0 = Math.min(...x), z0 = Math.max(...x), a = asleep.length ? Math.max(a0, Math.min(...asleep) - .75) : a0, z = asleep.length ? Math.min(z0, Math.max(...asleep) + .75) : z0, X = (h: number) => L + (Math.min(z, Math.max(a, h)) - a) / (z - a) * (W - L - R), Y = (v: number) => T + (4 - v) * step;
  const clock = start && start % 86400 ? start / 3600 : undefined, off = clock ?? 0, every = [.25, .5, 1, 2, 3, 6, 12, 24].find(e => (z - a) / e <= 11) ?? Math.ceil((z - a) / 11), hours = [0, 0, 0, 0, 0]; let o = '';
  rows.forEach((r, i) => { o += `<path d="M${L} ${T + i * step}H${W - R}" stroke="#e6e8ec"/><text x="${L - 22}" y="${T + i * step + 5}" text-anchor="end" font-size="15" fill="#4d515a">${r}</text>`; });
  for (let h = Math.ceil((a + off) / every) * every; h <= z + off + 1e-6; h += every) { const m = Math.round((h % 24 + 24) % 24 * 60), t = clock === undefined ? `${+h.toFixed(2)} h` : `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; o += `<path d="M${X(h - off).toFixed(1)} ${T - 14}V${T + 4 * step + 22}" stroke="#f0f1f4"/><text x="${X(h - off).toFixed(1)}" y="${T + 4 * step + 46}" text-anchor="middle" font-size="13.5" fill="#70737d">${t}</text>`; }
  let stairs = '', bars = ''; for (let i = 0; i + 1 < x.length; i += 2) { const from = Math.max(a, x[i]), to = Math.min(z, x[i + 1]); if (y[i] < 4) hours[4 - y[i]] += x[i + 1] - x[i]; if (to <= from) continue; stairs += `${stairs && Math.abs(x[i] - x[i - 1]) < 1e-3 ? 'L' : 'M'}${X(from).toFixed(1)} ${Y(y[i])}L${X(to).toFixed(1)} ${Y(y[i])}`; bars += `<path d="M${X(from).toFixed(1)} ${Y(y[i])}H${Math.max(X(to), X(from) + 1).toFixed(1)}" stroke="${ink[4 - y[i]]}" stroke-width="9"/>`; }
  const sum = hours.reduce((p, q) => p + q, 0), say = (h: number) => `${Math.floor(h + 1 / 120)} h ${Math.round(h * 60) % 60} min`; return { w: W, h: H, name: 'Sleep', svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="var(--sans, system-ui), system-ui, sans-serif"><text x="40" y="46" font-size="24" font-weight="600" fill="#17181c">${sum ? `${say(sum)} asleep` : 'Awake'}</text>${o}<path d="${stairs}" fill="none" stroke="#b9bec8" stroke-width="1.4"/>${bars}</svg>` };
}
/** A night of sleep, scored: the staircase that sleep labs print. */
function staged(m: Mark[], start?: number): Opened | null {
  const level = (s: string) => { const x = /^Sleep stage ([W1234RN?])(\d)?/i.exec(s); if (!x) return undefined; const c = (x[2] ?? x[1]).toUpperCase(); return c === 'W' ? 4 : c === 'R' ? 3 : c === '1' ? 2 : c === '2' ? 1 : c === '3' || c === '4' ? 0 : NaN; }, l = m.filter(x => level(x.what) !== undefined && x.d); if (l.length < 5) return null;
  const end = Math.max(...l.map(x => x.t + x.d!)); if (!(end > 0 && end < 3e6)) return null; const x: number[] = [], y: number[] = []; for (const s of l) { const v = level(s.what)!; if (Number.isNaN(v)) continue; x.push(s.t / 3600, (s.t + s.d!) / 3600); y.push(v, v); } if (!x.length) return null;
  return { view: { kind: 'pages', pages: [night(x, y, start)] }, facts: { Recorded: day(real(start)), Length: span(end), Stages: l.length }, also: marks(m) };
}

/* GDF 1 and 2 */
const GDF: Record<number, [number, (r: Reader) => number]> = { 1: [1, r => r.i8()], 2: [1, r => r.u8()], 3: [2, r => r.i16()], 4: [2, r => r.u16()], 5: [4, r => r.i32()], 6: [4, r => r.u32()], 7: [8, r => r.i64()], 8: [8, r => r.u64()], 16: [4, r => r.f32()], 17: [8, r => r.f64()], 279: [3, r => r.u24() << 8 >> 8], 535: [3, r => r.u24()] };
const PREFIX: Record<number, string> = { 0: '', 18: 'm', 19: '\u00b5', 20: 'n', 21: 'p', 2: 'k' }, UNIT: Record<number, string> = { 512: '', 544: '%', 736: '\u00b0', 2496: 'Hz', 3872: 'mmHg', 4256: 'V', 4288: '\u2126', 6048: '\u00b0C', 4160: 'A' };
export function gdf(b: Bytes): Opened {
  const r = new Reader(b), ver = +ascii(b, 4, 4), two = ver >= 1.9; let start: number | undefined;
  if (two) { const t = r.seek(168).u64(); start = t > 0 ? (t / 2 ** 32 - 719529) * 86400 : undefined; } else { const t = r.seek(168).str(16); start = when(+t.slice(0, 4), +t.slice(4, 6), +t.slice(6, 8), +t.slice(8, 10), +t.slice(10, 12), +t.slice(12, 14)); }
  const head = two ? r.seek(184).u16() * 256 : r.seek(184).i64(); let records = r.seek(236).i64(); const a = r.u32(), c = r.u32(), dur = a / c, ns = two ? r.u16() : r.u32(); if (!(ns > 0 && ns <= 4096) || !(head >= 256) || !(dur > 0)) bad();
  const at = (o: number, i: number, w: number) => r.seek(256 + o * ns + i * w), L = Array.from({ length: ns }, (_, i) => { const name = at(0, i, 16).text(16, 'latin1').trim(), code = two ? at(102, i, 2).u16() : 0, unit = two ? (PREFIX[code & 31] ?? '') + (UNIT[code & ~31] ?? '') : at(96, i, 8).text(8, 'latin1').trim(), f = (o: number) => at(o, i, 8).f64(), g = (o: number) => two ? at(o, i, 8).f64() : at(o, i, 8).i64(); return { name, unit: micro(unit), pmin: f(104), pmax: f(112), dmin: g(120), dmax: g(128), spr: at(216, i, 4).u32(), type: at(220, i, 4).u32() }; });
  let size = 0; const offs = L.map(l => { const t = GDF[l.type] ?? bad('This recording stores its numbers in a way that is not supported.'), o = size; size += t[0] * l.spr; return o; }); const fit = Math.floor((b.length - head) / size); if (!(size > 0) || fit < 1) bad(); const told = records > 0; if (!told || records > fit) records = fit;
  const whole = records * dur, n = Math.max(1, Math.floor(room(L.reduce((s, l) => s + l.spr / dur, 0), whole) / dur));
  const ch = L.map((l, i): Ch => { const [w, get] = GDF[l.type], d = new Float32Array(Math.min(n, records) * l.spr), k = (l.pmax - l.pmin) / (l.dmax - l.dmin), good = Number.isFinite(k) && k !== 0; void w; for (let j = 0, o = 0; o < d.length; j++) { r.seek(head + j * size + offs[i]); for (let z = 0; z < l.spr; z++) { const v = get(r); d[o++] = good ? (v < l.dmin || v > l.dmax ? NaN : (v - l.dmin) * k + l.pmin) : v; } } return { name: l.name, unit: l.unit, rate: l.spr / dur, data: d }; });
  // The event table follows the last record.
  const mark: Mark[] = []; try { r.seek(head + records * size); if (told && r.left > 8) { const mode = r.u8(); let n, rate; if (ver >= 1.94) { n = r.u24(); rate = r.f32(); } else { rate = r.u24(); n = r.u32(); } if ((mode === 1 || mode === 3) && n < 1e6 && r.left >= n * 6 && rate > 0) { const pos = Array.from({ length: n }, () => r.u32()), typ = Array.from({ length: n }, () => r.u16()); let len: number[] = []; if (mode === 3 && r.left >= n * 6) { r.skip(n * 2); len = Array.from({ length: n }, () => r.u32()); } for (let i = 0; i < n; i++) if (!(typ[i] & 0x8000)) mark.push({ t: (pos[i] - 1) / rate, d: len[i] ? len[i] / rate : undefined, what: CUES[typ[i]] ?? `Event ${typ[i]}` }); } } } catch { /* a table cut short is left out */ }
  return signal(ch, { start, whole, also: marks(mark) });
}
const CUES: Record<number, string> = { 0x300: 'Start of trial', 0x301: 'Left hand', 0x302: 'Right hand', 0x303: 'Foot', 0x304: 'Tongue', 0x306: 'Down', 0x30c: 'Up', 0x30d: 'Feedback', 0x30f: 'Cue', 0x311: 'Beep', 0x312: 'Cross on screen', 0x3ff: 'Rejected trial', 0x7ffe: 'Start of a new part' };

/* PhysioNet: a small text header, samples in one or more files next to it, beats in another. */
interface Sig { file: string; fmt: number; skew: number; skip: number; gain: number; base: number; unit: string; name: string; zero: number; per: number }
function hea(t: string) {
  const l = t.split(/\r?\n/).filter(x => x.trim() && !x.startsWith('#')), notes = t.split(/\r?\n/).filter(x => x.startsWith('#')).map(x => x.slice(1).trim()).filter(Boolean), f = (l[0] ?? '').trim().split(/\s+/), parts = +(f[0].split('/')[1] ?? 0), n = +f[1], rate = parseFloat(f[2] ?? '250') || 250, len = +(f[3] ?? 0) || 0; if (!(n >= 0 && n < 5000)) bad();
  const h = /^(\d+):(\d+)(?::([\d.]+))?/.exec(f[4] ?? ''), d = /^(\d+)\/(\d+)\/(\d+)/.exec(f[5] ?? ''), start = d && h ? when(+d[3], +d[2], +d[1], +h[1], +h[2], +(h[3] ?? 0)) : undefined;
  if (parts) return { name: f[0].split('/')[0], rate, len, start, notes, sigs: [] as Sig[], parts: l.slice(1, 1 + parts).map(x => { const [a, b] = x.trim().split(/\s+/); return { name: a, len: +b }; }) };
  const sigs = l.slice(1, 1 + n).map((x): Sig => { const p = x.trim().split(/\s+/), m = /^(\d+)(?:x(\d+))?(?::(\d+))?(?:\+(\d+))?/.exec(p[1] ?? ''), g = /^(-?[\d.eE+-]+?)?(?:\((-?\d+)\))?(?:\/(\S+))?$/.exec(p[2] ?? '') ?? [], gain = parseFloat(g[1] ?? '') || 200, zero = +(p[4] ?? 0) || 0; return { file: p[0], fmt: +(m?.[1] ?? 0), per: +(m?.[2] ?? 1), skew: +(m?.[3] ?? 0), skip: +(m?.[4] ?? 0), gain, base: g[2] !== undefined ? +g[2] : zero, zero: +(p[5] ?? 0) || 0, unit: g[3] ?? 'mV', name: p.slice(8).join(' ') }; });
  return { name: f[0], rate, len, start, notes, sigs, parts: null };
}
/** All numbers of one file in the order they were written. */
function wfdbRaw(b: Bytes, fmt: number, max: number): { a: Float32Array | Int32Array; hole: number } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), s12 = (x: number) => x << 20 >> 20, s10 = (x: number) => x << 22 >> 22, mk = (per: number, f: (i: number) => number, hole = NaN) => { const n = Math.min(max, Math.floor(per)), a = new Int32Array(n); for (let i = 0; i < n; i++) a[i] = f(i); return { a, hole }; }, L = b.length;
  switch (fmt) {
    case 16: return mk(L / 2, i => v.getInt16(i * 2, true), -32768); case 61: return mk(L / 2, i => v.getInt16(i * 2, false), -32768); case 160: return mk(L / 2, i => v.getUint16(i * 2, true) - 32768, -32768);
    case 24: return mk(L / 3, i => (b[i * 3] | b[i * 3 + 1] << 8 | b[i * 3 + 2] << 16) << 8 >> 8, -8388608); case 32: return mk(L / 4, i => v.getInt32(i * 4, true), -2147483648); case 80: return mk(L, i => b[i] - 128, -128); case 8: return mk(L, i => b[i] << 24 >> 24);
    case 212: return mk(L * 2 / 3, i => { const p = (i >> 1) * 3; return i & 1 ? s12((b[p + 1] & 0xf0) << 4 | b[p + 2]) : s12((b[p + 1] & 15) << 8 | b[p]); }, -2048);
    case 310: return mk(Math.floor(L / 4) * 3, i => { const p = Math.floor(i / 3) * 4, k = i % 3; return k < 2 ? s10(v.getUint16(p + k * 2, true) >> 1 & 1023) : s10((v.getUint16(p, true) >> 11 & 31) | (v.getUint16(p + 2, true) >> 11 & 31) << 5); }, -512);
    case 311: return mk(Math.floor(L / 4) * 3, i => s10(v.getUint32(Math.floor(i / 3) * 4, true) >>> (i % 3) * 10 & 1023), -512);
  }
  return bad('This record is packed in a way that is not supported.');
}
const BEAT: Record<number, [string, string]> = { 1: ['N', 'Normal beat'], 2: ['L', 'Left bundle branch block beat'], 3: ['R', 'Right bundle branch block beat'], 4: ['a', 'Aberrated atrial premature beat'], 5: ['V', 'Premature ventricular beat'], 6: ['F', 'Fusion of ventricular and normal beat'], 7: ['J', 'Nodal premature beat'], 8: ['A', 'Atrial premature beat'], 9: ['S', 'Supraventricular premature beat'], 10: ['E', 'Ventricular escape beat'], 11: ['j', 'Nodal escape beat'], 12: ['/', 'Paced beat'], 13: ['Q', 'Unclassified beat'], 14: ['~', 'Signal quality change'], 16: ['|', 'Isolated artefact'], 18: ['s', 'ST change'], 19: ['T', 'T wave change'], 22: ['"', 'Comment'], 24: ['p', 'P wave'], 25: ['B', 'Bundle branch block beat'], 26: ['^', 'Pacemaker spike'], 27: ['t', 'T wave'], 28: ['+', 'Rhythm change'], 30: ['?', 'Learning'], 31: ['!', 'Ventricular flutter wave'], 32: ['[', 'Start of ventricular flutter'], 33: [']', 'End of ventricular flutter'], 34: ['e', 'Atrial escape beat'], 35: ['n', 'Supraventricular escape beat'], 37: ['x', 'Blocked atrial beat'], 38: ['f', 'Fusion of paced and normal beat'], 39: ['(', 'Wave starts'], 40: [')', 'Wave ends'], 41: ['r', 'R on T beat'] };
const RHYTHM: Record<string, string> = { '(N': 'Normal rhythm', '(AFIB': 'Atrial fibrillation', '(AFL': 'Atrial flutter', '(AB': 'Atrial bigeminy', '(B': 'Ventricular bigeminy', '(T': 'Ventricular trigeminy', '(VT': 'Ventricular tachycardia', '(VFL': 'Ventricular flutter', '(SVTA': 'Supraventricular tachycardia', '(SBR': 'Slow heart rhythm', '(P': 'Paced rhythm', '(NOD': 'Nodal rhythm', '(BII': 'Second degree heart block', '(IVR': 'Idioventricular rhythm', '(PREX': 'Pre-excitation' };
function atr(b: Bytes): { s: number; code: number; note?: string }[] {
  const out: { s: number; code: number; note?: string }[] = [], r = new Reader(b); let t = 0;
  while (r.left >= 2) { const w = r.u16(), c = w >> 10, i = w & 1023; if (!w) break; if (c === 59) { if (r.left < 4) break; t += (r.u16() << 16 | r.u16()) | 0; } else if (c === 63) { const s = r.left >= i ? r.text(i, 'latin1') : ''; if (i & 1) r.skip(1); if (out.length) out[out.length - 1].note = s; } else if (c >= 60 && c <= 62) continue; else if (c < 50) { t += i; if (t < 0) bad(); if (c === 0) continue; out.push({ s: t, code: c }); } else bad(); }
  return out;
}
const beats = (a: ReturnType<typeof atr>, rate: number): Mark[] => a.filter(x => !(x.code === 22 && x.s === 0 && /^## /.test(x.note ?? ''))).map(x => ({ t: x.s / rate, what: BEAT[x.code]?.[1] ?? `Mark ${x.code}`, more: x.note ? RHYTHM[x.note.trim()] ?? x.note.trim() : undefined }));
const plain = (n: string) => /^[\w.-]+$/.test(n) && !n.startsWith('.');
async function load(h: ReturnType<typeof hea>, get: (n: string) => Promise<Bytes | null>, keep: number): Promise<{ ch: Ch[]; lost: number }> {
  const files = new Map<string, number[]>(); h.sigs.forEach((s, i) => files.set(s.file, [...files.get(s.file) ?? [], i])); const ch: Ch[] = []; let lost = 0;
  for (const [f, ids] of files) {
    if (f === '~') continue; const b = plain(f) ? await get(f) : null; if (!b) { lost += ids.length; continue; } const s0 = h.sigs[ids[0]], frame = ids.reduce((a, i) => a + h.sigs[i].per, 0); if (!(frame > 0 && frame < 1e5)) bad(); const raw = wfdbRaw(b.subarray(s0.skip), s0.fmt, Math.ceil(keep) * frame), n = Math.min(Math.floor(raw.a.length / frame), h.len || Infinity); let o = 0;
    for (const i of ids) { const s = h.sigs[i], d = new Float32Array(n * s.per); let sum = s.zero; for (let k = 0, j = 0; k < n; k++) for (let z = 0; z < s.per; z++) { const v = raw.a[k * frame + o + z]; d[j++] = s0.fmt === 8 ? ((sum += v) - s.base) / s.gain : v === raw.hole ? NaN : (v - s.base) / s.gain; } o += s.per; ch[i] = { name: s.name.replace(/^MLII$/, 'II').replace(/^av([rlf])$/i, (_, c: string) => 'aV' + c.toUpperCase()).replace(/^(i{1,3}|v\d)$/, x => x.toUpperCase()), unit: s.unit, rate: h.rate * s.per, data: s.skew ? d.subarray(s.skew) : d }; }
  }
  return { ch: ch.filter(Boolean), lost };
}
export async function wfdb(id: string, f: Input): Promise<Opened> {
  const base = f.name.replace(/\.[^.]*$/, '');
  if (id === 'wfdb-beats') {
    const a = atr(f.bytes); if (a.length < 2) bad('No heartbeats in this file.'); const h = await f.sibling(base + '.hea'); if (h) try { return await record(hea(decodeText(h)), f, a); } catch { /* shown on its own */ }
    const m = /time resolution: ([\d.]+)/.exec(a[0].note ?? ''), rate = m ? +m[1] : 0; if (!rate) return { view: { kind: 'table', sheets: [{ name: 'Beats', header: true, rows: [['Sample', 'Beat', 'Note'], ...a.map(x => [x.s, BEAT[x.code]?.[1] ?? `Mark ${x.code}`, x.note?.trim() ?? null])] }] }, facts: { Marks: a.length, Note: 'The record they belong to is not here, so times are counted in samples.' } };
    return { view: marks(beats(a, rate))[0].view, facts: { Marks: a.length } };
  }
  if (id === 'wfdb-signal') { const h = await f.sibling(base + '.hea'); if (!h) bad('The header of this record, a .hea file with the same name, is not next to it.'); return record(hea(decodeText(h!)), f); }
  return record(hea(decodeText(f.bytes)), f);
}
async function record(h: ReturnType<typeof hea>, f: Input, a?: ReturnType<typeof atr>): Promise<Opened> {
  const get = async (n: string) => n === f.name ? f.bytes : f.sibling(n); let ch: Ch[] = [], lost = 0; const whole = h.len ? h.len / h.rate : undefined;
  if (h.parts) {   // One long recording in several pieces, each with its own header.
    const by = new Map<string, Ch>(), n = h.len || h.parts.reduce((s, p) => s + p.len, 0); let at = 0; if (n > ROOM_ONE) bad('This record is too long to show.');
    for (const p of h.parts) { if (!(p.len >= 0)) bad(); if (p.name !== '~' && p.len) { const t = plain(p.name) ? await f.sibling(p.name + '.hea') : null; if (!t) { lost++; at += p.len; continue; } const q = hea(decodeText(t)); if (!q.parts) for (const c of (await load(q, get, p.len)).ch) { if (c.rate !== h.rate) continue; let o = by.get(c.name); if (!o) { if (by.size * n > ROOM_ONE) break; by.set(c.name, o = { ...c, data: new Float32Array(n).fill(NaN) }); } if (at < n) o.data.set(c.data.subarray(0, n - at), at); } } at += p.len; } ch = [...by.values()];
  } else { if (!h.sigs.length) bad('This record has no signals, only notes.'); const per = h.sigs.reduce((s, x) => s + x.per, 0); ({ ch, lost } = await load(h, get, Math.min(48e6 / per, h.len || Infinity))); }
  if (!ch.length) bad(`The samples of this record are in ${h.sigs[0]?.file ?? 'other files'}, which is not next to it.`);
  if (!a) for (const e of ['atr', 'ecg', 'qrs', 'apn']) { const b = await f.sibling(`${h.name}.${e}`); if (b) try { a = atr(b); if (a.length) break; } catch { a = undefined; } }
  return signal(ch, { start: h.start, whole, also: a ? marks(beats(a, h.rate)) : [], facts: { Notes: h.notes.length && h.notes.join(' ').length < 160 ? h.notes.join(', ') : undefined, Missing: lost ? `${lost} parts are not next to this file` : undefined } });
}
const ROOM_ONE = 48e6;

/* Electrocardiograms */
const ORDER = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
const tidy = (l: Ch[]) => l.sort((a, b) => (ORDER.indexOf(a.name) + 1 || 99) - (ORDER.indexOf(b.name) + 1 || 99));
/** Eight leads are measured; the other four are sums of the first two. */
function twelve(l: Ch[]): Ch[] { const g = (n: string) => l.find(x => x.name === n), a = g('I'), b = g('II'); if (!a || !b || g('III') || a.data.length !== b.data.length) return tidy(l); const mk = (name: string, f: (i: number, j: number) => number): Ch => ({ ...a, name, data: a.data.map((v, i) => f(v, b.data[i])) }); return tidy([...l, mk('III', (i, j) => j - i), mk('aVR', (i, j) => -(i + j) / 2), mk('aVL', (i, j) => i - j / 2), mk('aVF', (i, j) => j - i / 2)]); }
const cut = (l: Ch[]) => { const n = l.reduce((a, c) => a + c.data.length, 0); if (n > 48e6) for (const c of l) c.data = c.data.slice(0, Math.floor(c.data.length * 48e6 / n)); return l; };

export function aecg(b: Bytes): Opened {
  const x = Xml.parse(decodeText(b)), lists = (s: Xml) => { const ch: Ch[] = []; let rate = 0, start: string | undefined; for (const q of s.all('sequence')) { const code = q.one('code')?.attr.code ?? '', v = q.one('value'); if (!v) continue; if (/^TIME_/.test(code)) { const i = v.one('increment'), u = i?.attr.unit; rate = 1 / ((+(i?.attr.value ?? 0)) * (u === 'ms' ? .001 : u === 'us' ? 1e-6 : 1)); start = v.one('head')?.attr.value; continue; }
    const m = /^MDC_ECG_LEAD_(\w+)$/.exec(code), dig = v.one('digits')?.text.trim(); if (!dig || !m) continue; const k = +(v.one('scale')?.attr.value ?? 1), o = +(v.one('origin')?.attr.value ?? 0), u = v.one('scale')?.attr.unit ?? 'uV', f = u === 'uV' ? .001 : u === 'nV' ? 1e-6 : u === 'V' ? 1000 : 1; ch.push({ name: m[1].replace(/^AV([RLF])$/, 'aV$1'), unit: 'mV', rate, data: Float32Array.from(dig.split(/\s+/), d => (+d * k + o) * f) }); } for (const c of ch) c.rate = rate; return { ch, start }; };
  let main: ReturnType<typeof lists> | undefined; for (const s of x.all('series')) { const own = new Xml('series'); own.kids = s.nodes.filter(k => !k.is('derivation')); const l = lists(own); if (l.ch.length && !main) main = l; } if (!main) return bad('This electrocardiogram has no curves in it.');
  const typical = x.all('derivedSeries').map(lists).find(l => l.ch.length), t = /^(\d{4})(\d\d)(\d\d)(\d\d)?(\d\d)?(\d\d(?:\.\d+)?)?/.exec(main.start ?? ''), also = typical ? [{ name: 'Typical beat', view: sweeps(tidy(typical.ch), 'mV') }] : [];
  return signal(tidy(cut(main.ch)), { start: t ? when(+t[1], +t[2], +t[3], +(t[4] ?? 0), +(t[5] ?? 0), +(t[6] ?? 0)) : undefined, also });
}
export function muse(b: Bytes): Opened {
  const x = Xml.parse(decodeText(b)), waves = x.all('Waveform').map(w => { const rate = +(w.one('SampleBase')?.text ?? 500) * 10 ** +(w.one('SampleExponent')?.text ?? 0); return { type: w.one('WaveformType')?.text.trim() ?? '', ch: w.of('LeadData').map((l): Ch => { const g = (t: string) => l.one(t)?.text.trim() ?? '', bin = atob(g('WaveFormData').replace(/\s+/g, '')), n = bin.length >> 1, u = g('LeadAmplitudeUnits'), k = +(g('LeadAmplitudeUnitsPerBit') || 4.88) * (/MILLI/i.test(u) ? 1 : .001), d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = ((bin.charCodeAt(i * 2) | bin.charCodeAt(i * 2 + 1) << 8) << 16 >> 16) * k; return { name: g('LeadID').replace(/^AV/, 'aV'), unit: 'mV', rate, data: d }; }) }; }).filter(w => w.ch.length);
  const main = waves.find(w => /rhythm/i.test(w.type)) ?? waves[0]; if (!main) return bad('This electrocardiogram has no curves in it.'); const beat = waves.find(w => w !== main), m = x.find('RestingECGMeasurements'), v = (t: string, u = '') => { const s = m?.one(t)?.text.trim(); return s ? s + u : undefined; }, dt = /^(\d\d)-(\d\d)-(\d{4})$/.exec(x.find('AcquisitionDate')?.text.trim() ?? ''), tm = /^(\d\d):(\d\d):?(\d\d)?/.exec(x.find('AcquisitionTime')?.text.trim() ?? '');
  const says = x.find('Diagnosis')?.all('StmtText').map(s => s.text.trim()).filter(Boolean).join(', ');
  return signal(twelve(main.ch), { start: dt ? when(+dt[3], +dt[1], +dt[2], +(tm?.[1] ?? 0), +(tm?.[2] ?? 0), +(tm?.[3] ?? 0)) : undefined, facts: { 'Heart rate': v('VentricularRate', ' beats a minute'), 'PR interval': v('PRInterval', ' ms'), 'QRS duration': v('QRSDuration', ' ms'), 'QT interval': v('QTInterval', ' ms'), 'The machine says': says || undefined }, also: beat ? [{ name: 'Typical beat', view: sweeps(twelve(beat.ch), 'mV') }] : [] });
}
const HOLTER = ['', '', 'X', 'Y', 'Z', 'I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'ES', 'AS', 'AI'];
export function ishne(b: Bytes): Opened {
  const r = new Reader(b), extra = r.seek(10).i32(), total = r.i32(), at = r.seek(22).i32();
  if (extra < 0 || at < 522 + extra || at > b.length) bad();
  r.seek(138); const d = r.i16(), mo = r.i16(), y = r.i16(); r.seek(150); const h = r.i16(), mi = r.i16(), s = r.i16(), n = r.i16(); if (!(n > 0 && n <= 12)) bad(); const spec = Array.from({ length: 12 }, () => r.i16()); r.skip(24); const res = Array.from({ length: 12 }, () => r.i16()), rate = r.seek(272).i16(); if (!(rate > 0)) bad();
  // Count complete interleaved frames in integers. A round trip through seconds can lose the last frame.
  const fit = Math.floor((b.length - at) / (2 * n)), cnt = total > 0 ? Math.min(fit, total) : fit;
  if (cnt < 2) bad();
  const keep = Math.min(cnt, Math.floor(ROOM / n)), v = new DataView(b.buffer, b.byteOffset + at, keep * n * 2);
  const ch = Array.from({ length: n }, (_, c): Ch => {
    const o = new Float32Array(keep), calibrated = res[c] > 0, k = calibrated ? res[c] / 1e6 : 1;
    for (let i = 0; i < keep; i++) { const q = v.getInt16((i * n + c) * 2, true); o[i] = q === -32768 ? NaN : q * k; }
    return { name: HOLTER[spec[c]] || `Channel ${c + 1}`, unit: calibrated ? 'mV' : 'counts', rate, data: o };
  });
  return signal(ch, { start: when(y, mo, d, h, mi, s), whole: cnt / rate, note: ch.some(c => c.unit === 'counts') ? uncalibrated : undefined });
}

/* SCP-ECG: numbered sections, the curves as differences of differences in a Huffman code. */
const LEADS: Record<number, string> = { 1: 'I', 2: 'II', 3: 'V1', 4: 'V2', 5: 'V3', 6: 'V4', 7: 'V5', 8: 'V6', 9: 'V7', 11: 'V3R', 12: 'V4R', 61: 'III', 62: 'aVR', 63: 'aVL', 64: 'aVF', 131: 'X', 132: 'Y', 133: 'Z' };
type Code = { prefix: number; whole: number; table: number; base: number; bits: number };
const HUFF: Code[] = [[1, 1, 0, 0], [3, 3, 1, 1], [3, 3, -1, 5], [4, 4, 2, 3], [4, 4, -2, 11], [5, 5, 3, 7], [5, 5, -3, 23], [6, 6, 4, 15], [6, 6, -4, 47], [7, 7, 5, 31], [7, 7, -5, 95], [8, 8, 6, 63], [8, 8, -6, 191], [9, 9, 7, 127], [9, 9, -7, 383], [10, 10, 8, 255], [10, 10, -8, 767], [18, 10, 0, 511], [26, 10, 0, 1023]].map(([whole, prefix, base, bits]) => ({ prefix, whole, table: 1, base, bits }));
export function scp(b: Bytes): Opened {
  const r = new Reader(b), sec = new Map<number, Bytes>(); r.seek(6); const len0 = r.seek(10).u32(); r.seek(22); const end0 = Math.min(6 + len0, b.length); while (r.pos + 10 <= end0) { const id = r.u16(), len = r.u32(), at = r.u32(); if (len > 16 && at > 0 && at - 1 + len <= b.length && !sec.has(id)) sec.set(id, b.subarray(at - 1, at - 1 + len)); }
  const s3 = sec.get(3), s6 = sec.get(6); if (!s3 || !s6) bad('This electrocardiogram has no curves in it.');
  let start: number | undefined, date: number[] | undefined, time: number[] = [0, 0, 0]; const s1 = sec.get(1); if (s1) { const q = new Reader(s1, true, 16); while (q.left >= 3) { const t = q.u8(), n = q.u16(); if (t === 255 || n > q.left) break; const v = q.bytes(n); if (t === 25 && n >= 4) date = [v[0] | v[1] << 8, v[2], v[3]]; if (t === 26 && n >= 3) time = [v[0], v[1], v[2]]; } } if (date) start = when(date[0], date[1], date[2], time[0], time[1], time[2]);
  let books: Code[][] = [HUFF]; const s2 = sec.get(2); if (s2) { const q = new Reader(s2, true, 16), n = q.u16(); if (n !== 19999 && n > 0 && n < 64) { books = []; for (let t = 0; t < n; t++) { const m = q.u16(), l: Code[] = []; if (m > 4096) bad(); for (let i = 0; i < m; i++) l.push({ prefix: q.u8(), whole: q.u8(), table: q.u8(), base: q.i16(), bits: q.u32() }); books.push(l); } } }
  const q3 = new Reader(s3!, true, 16), nl = q3.u8(), flag = q3.u8(); if (!nl || nl > 85) bad(); const leads = Array.from({ length: nl }, () => ({ from: q3.u32(), to: q3.u32(), id: q3.u8() }));
  // A code is read bit by bit; the first bit read is the lowest of the stored pattern.
  const unpack = (d: Bytes, want: number, diff: number): Int32Array => {
    const out = new Int32Array(want); let n = 0;
    if (!s2) { const v = new DataView(d.buffer, d.byteOffset, d.byteLength); for (; n < want && n * 2 + 2 <= d.length; n++) out[n] = v.getInt16(n * 2, true); }
    else { const maps = books.map(l => { const m = new Map<number, Code>(); for (const c of l) m.set(c.prefix * 0x1000000 + (c.bits & 0xffffff), c); return m; }), total = d.length * 8, bit = (p: number) => d[p >> 3] >> (7 - (p & 7)) & 1; let p = 0, tab = 0; while (n < want && p < total) { let bits = 0, k = 0, c: Code | undefined; while (k < 24 && p < total) { bits |= bit(p++) << k; k++; c = maps[tab].get(k * 0x1000000 + bits); if (c) break; } if (!c) break; if (c.table !== 1) { tab = c.table - 1; if (!maps[tab]) tab = 0; } const more = c.whole - c.prefix; if (!more) { if (c.table === 1) out[n++] = c.base; else out[n++] = c.base; continue; } if (p + more > total) break; let v = 0; for (let i = 0; i < more; i++) v = v << 1 | bit(p++); out[n++] = v << (32 - more) >> (32 - more); } }
    const o = n < want ? out.slice(0, n) : out; if (diff === 1) for (let i = 1; i < o.length; i++) o[i] += o[i - 1]; if (diff === 2) for (let i = 2; i < o.length; i++) o[i] += 2 * o[i - 1] - o[i - 2]; return o;
  };
  const block = (s: Bytes) => { const q = new Reader(s, true, 16), avm = q.u16(), step = q.u16(), diff = q.u8(), two = q.u8(), sizes = Array.from({ length: nl }, () => q.u16()); return { avm, step, diff, two, leads: sizes.map(n => q.left >= n ? q.bytes(n) : bad()) }; };
  const c = block(s6!); if (c.two === 1) bad('This electrocardiogram is stored at two speeds at once, which is not supported.'); const rate = 1e6 / c.step; if (!(rate > 1 && rate < 1e5)) bad();
  const raw = c.leads.map((d, i) => { const n = leads[i].to - leads[i].from + 1; if (!(n > 0 && n < 5e6)) bad(); return Array.from(unpack(d, n, c.diff)); }); let ref: { v: Int32Array; k: number }[] | null = null; const s5 = sec.get(5), s4 = sec.get(4);
  if (s5 && s4) try { const h = block(s5), q = new Reader(s4, true, 16), ms = q.u16(), fid = q.u16(), nq = q.u16(), n = Math.round(ms * 1000 / h.step); if (n > 0 && n < 1e5) { ref = h.leads.map(d => ({ v: unpack(d, n, h.diff), k: h.avm / c.avm })); if (flag & 1) { if (h.step !== c.step) bad(); for (let j = 0; j < nq; j++) { const type = q.u16(), from = q.u32(), peak = q.u32(), to = q.u32(); if (type !== 0) continue; raw.forEach((d, i) => { for (let s = from; s <= to; s++) { const z = s - peak + fid - 1; if (z >= 0 && z < ref![i].v.length && s - leads[i].from >= 0 && s - leads[i].from < d.length) d[s - leads[i].from] += Math.round(ref![i].v[z] * ref![i].k); } }); } } } } catch (e) { if (flag & 1) throw e; } else if (flag & 1) bad();
  const ch = raw.map((d, i): Ch => ({ name: LEADS[leads[i].id] ?? `Lead ${i + 1}`, unit: 'mV', rate, data: Float32Array.from(d, v => v * c.avm / 1e6) })); if (ch.every(x => x.data.length < 2)) bad();
  const beat = ref ? ref.map((x, i): Ch => ({ name: ch[i].name, unit: 'mV', rate, data: Float32Array.from(x.v, v => v * x.k * c.avm / 1e6) })) : null;
  return signal(twelve(ch), { start, also: beat?.every(x => x.data.length > 1) ? [{ name: 'Typical beat', view: sweeps(twelve(beat), 'mV') }] : [] });
}

/* Polar */
export function polar(b: Bytes): Opened {
  const parts = new Map<string, string[]>(); let now: string[] = []; for (const l of decodeText(b).split(/\r?\n/)) { const m = /^\s*\[(\w+)\]\s*$/.exec(l); if (m) parts.set(m[1], now = []); else if (l.trim()) now.push(l.trim()); }
  const p = Object.fromEntries((parts.get('Params') ?? []).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; })), rows = (parts.get('HRData') ?? []).map(l => l.split(/[\t ]+/).map(Number)), step = +p.Interval || 5, ver = +p.Version; if (rows.length < 2) bad('This session has no heart rate in it.');
  // Which columns follow the heart rate is told by a row of ones and zeros.
  const mode = p.SMode ?? p.Mode ?? '', on = ver >= 106 ? [...mode] : [mode[0] === '0' ? '1' : '0', mode[0] === '0' ? '0' : '0', mode[0] === '1' ? '1' : '0'], us = ver >= 106 ? on[7] === '1' : mode[2] === '1', k = us ? 1.609344 : 1, m = us ? .3048 : 1, ch: Ch[] = [], D = /^(\d{4})(\d\d)(\d\d)$/.exec(p.Date ?? ''), T = /^(\d+):(\d+):([\d.]+)/.exec(p.StartTime ?? ''), start = D ? when(+D[1], +D[2], +D[3], +(T?.[1] ?? 0), +(T?.[2] ?? 0), +(T?.[3] ?? 0)) : undefined;
  if (step === 238) { const v = rows.map(r => r[0]), long = v.reduce((a, x) => a + x, 0) / 1000; if (!(long > 0 && long < 1e6)) bad(); const d = new Float32Array(Math.ceil(long * 2)); let t = 0, i = 0; for (const x of v) { t += x / 1000; while (i / 2 < t && i < d.length) d[i++] = x > 0 ? 60000 / x : NaN; } return signal([{ name: 'Heart rate', unit: 'beats a minute', rate: 2, data: d }], { start, facts: { Rate: undefined, Beats: v.length } }); }
  const rate = 1 / (step === 204 ? 5 : step), take = (name: string, unit: string, f: (r: number[]) => number) => ch.push({ name, unit, rate, data: Float32Array.from(rows, r => f(r)) }); let c = 1; take('Heart rate', 'beats a minute', r => r[0] || NaN);
  if (on[0] === '1') { const i = c++; take('Speed', 'km/h', r => r[i] / 10 * k); } if (on[1] === '1') { const i = c++; take('Cadence', 'turns a minute', r => r[i]); } if (on[2] === '1') { const i = c++; take('Altitude', 'm', r => r[i] * (ver >= 106 ? 1 : 10) * m); } if (on[3] === '1') { const i = c++; take('Power', 'W', r => r[i]); }
  const hr = ch[0].data.filter(x => x > 0), laps = parts.get('IntTimes'), note = parts.get('Note')?.join(' '), mk: Mark[] = []; if (laps) for (const l of laps) { const t = /^(\d+):(\d+):([\d.]+)/.exec(l); if (t) mk.push({ t: +t[1] * 3600 + +t[2] * 60 + +t[3], what: `Lap ${mk.length + 1}` }); }
  return signal(ch, { start, facts: { Rate: undefined, Channels: undefined, Average: hr.length ? `${Math.round(hr.reduce((a, x) => a + x, 0) / hr.length)} beats a minute` : undefined, Highest: hr.length ? `${hr.reduce((a, x) => Math.max(a, x), 0)} beats a minute` : undefined, Note: note }, also: mk.length > 1 ? [{ ...marks(mk)[0], name: 'Laps' }] : [] });
}
