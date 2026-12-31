// Blackbox: what a drone's flight controller felt and did, thousands of times a second.
import { ascii, Reader } from '../../core/bytes.ts';
import type { Bytes, View } from '../../core/types.ts';

interface Frame { names: string[]; signed: number[]; pred: number[]; enc: number[] }
export interface Flight { head: Map<string, string>; names: string[]; cols: Float64Array[]; n: number; gps: { names: string[]; rows: number[][] }; lost: number }
const sx = (v: number, bits: number) => v << 32 - bits >> 32 - bits;

function group(r: Reader, enc: number, count: number, out: number[]) {
  const uvb = () => { let v = 0; for (let i = 0; i < 5; i++) { const c = r.u8(); v |= (c & 127) << i * 7; if (c < 128) return v >>> 0; } return 0; }, svb = () => { const v = uvb(); return v >>> 1 ^ -(v & 1); }, wide = (lead: number) => { for (let i = 0; i < 3; i++, lead >>= 2) out.push((lead & 3) === 0 ? r.i8() : (lead & 3) === 1 ? r.i16() : (lead & 3) === 2 ? sx(r.u24(), 24) : r.i32()); };
  switch (enc) {
    case 0: out.push(svb()); return 1; case 1: out.push(uvb()); return 1; case 3: out.push(-sx(uvb() & 0x3fff, 14)); return 1; case 9: out.push(0); return 1;
    case 6: { const n = Math.min(8, count); if (n === 1) { out.push(svb()); return 1; } const h = r.u8(); for (let i = 0; i < n; i++) out.push(h >> i & 1 ? svb() : 0); return n; }
    case 7: { const l = r.u8(); switch (l >> 6) { case 0: out.push(sx(l >> 4 & 3, 2), sx(l >> 2 & 3, 2), sx(l & 3, 2)); break; case 1: { const b = r.u8(); out.push(sx(l & 15, 4), sx(b >> 4, 4), sx(b & 15, 4)); break; } case 2: out.push(sx(l & 63, 6), sx(r.u8() & 63, 6), sx(r.u8() & 63, 6)); break; default: wide(l); } return 3; }
    case 8: { let s = r.u8(), buf = 0, half = false; for (let i = 0; i < 4; i++, s >>= 2) switch (s & 3) { case 0: out.push(0); break; case 1: if (!half) { buf = r.u8(); out.push(sx(buf >> 4, 4)); } else out.push(sx(buf & 15, 4)); half = !half; break; case 2: if (!half) out.push(r.i8()); else { const a = buf << 4 & 255; buf = r.u8(); out.push(sx(a | buf >> 4, 8)); } break; case 3: { const a = r.u8(), b = r.u8(); if (!half) out.push(sx(a << 8 | b, 16)); else { out.push(sx((buf << 12 | a << 4 | b >> 4) & 0xffff, 16)); buf = b; } } } return 4; }
    case 10: { const l = r.u8(); switch (l >> 6) { case 0: out.push(sx(l >> 4 & 3, 2), sx(l >> 2 & 3, 2), sx(l & 3, 2)); break; case 1: { const b = r.u8(); out.push(sx(l >> 1 & 31, 5), sx((l & 1) << 4 | b >> 4, 5), sx(b & 15, 4)); break; } case 2: { const b = r.u8(), c = r.u8(); out.push(sx((l & 63) << 2 | b >> 6, 8), sx((b & 63) << 1 | c >> 7, 7), sx(c & 127, 7)); break; } default: wide(l); } return 3; }
  }
  throw new Error('unknown packing');
}

function flight(b: Bytes, from: number, to: number): Flight | null {
  let p = from; const head = new Map<string, string>(); while (p < to && b[p] === 72 && b[p + 1] === 32) { let z = b.indexOf(10, p); if (z < 0 || z > to) z = to; const l = ascii(b, p + 2, z - p - 2), c = l.indexOf(':'); if (c > 0) head.set(l.slice(0, c), l.slice(c + 1).trim()); p = z + 1; }
  const list = (k: string) => (head.get(k) ?? '').split(',').filter(x => x !== ''), frame = (t: string, names = list(`Field ${t} name`)): Frame => ({ names, signed: list(`Field ${t} signed`).map(Number), pred: list(`Field ${t} predictor`).map(Number), enc: list(`Field ${t} encoding`).map(Number) }), I = frame('I'), P = frame('P', I.names), S = frame('S'), G = frame('G'), H = frame('H'), N = I.names.length; if (!N || N > 400 || I.enc.length !== N || P.enc.length !== N) return null; if (!P.signed.length) P.signed = I.signed;
  const num = (k: string, d: number) => { const v = parseInt(head.get(k) ?? ''); return Number.isFinite(v) ? v : d; }, every = Math.max(1, num('I interval', 32)), [pn, pd] = (() => { const [a, z] = (head.get('P interval') ?? '1/1').split('/').map(Number); return z ? [a, z] : [1, Math.max(1, a)]; })(), minT = num('minthrottle', 1150), minM = num('motorOutput', minT), vref = num('vbatref', 4095), m0 = I.names.indexOf('motor[0]'), tI = Math.max(1, I.names.indexOf('time'));
  const r = new Reader(b.subarray(0, to), true, p), cols: Float64Array[] = []; let cap = 4096, n = 0, prev: number[] | null = null, prev2: number[] | null = null, lost = 0, home = [0, 0]; for (let i = 0; i < N; i++) cols.push(new Float64Array(cap)); const gps: number[][] = [];
  const raw = (f: Frame) => { const out: number[] = []; while (out.length < f.enc.length) { let k = 1; const e = f.enc[out.length]; if (e === 6) while (k < 8 && f.enc[out.length + k] === 6) k++; group(r, e, k, out); } out.length = f.enc.length; return out; };
  const keep = (v: number[]) => { if (n === cap) { cap *= 2; for (let i = 0; i < N; i++) { const a = new Float64Array(cap); a.set(cols[i]); cols[i] = a; } } for (let i = 0; i < N; i++) cols[i][n] = v[i]; n++; }, has = (i: number) => (i % every + pn - 1) % pd < pn, fit = (v: number, s: number) => s ? v | 0 : v >>> 0;
  const base = (k: number, v: number[]) => k === 4 ? minT : k === 11 ? minM : k === 5 ? v[m0] ?? 0 : k === 8 ? 1500 : k === 9 ? vref : 0, mark = (c: number) => c === 73 || c === 80 || c === 83 || c === 71 || c === 72 || c === 69;
  let done = false; while (!done && r.pos < to) {
    const at = r.pos, t = r.u8();
    try {
      let v: number[] | null = null, step = ''; if (t === 73) { v = raw(I); for (let i = 0; i < N; i++) v[i] = fit(v[i] + base(I.pred[i], v), I.signed[i]); step = 'I'; }
      else if (t === 80) { const d = raw(P); if (prev && prev2) { v = d; for (let i = 0; i < N; i++) { const a = prev[i], z = prev2[i]; let q = 0; switch (P.pred[i]) { case 1: q = a; break; case 2: q = 2 * a - z; break; case 3: q = Math.trunc((a + z) / 2); break; case 6: { q = a + 1; for (let g = 0; g < every && !has(q); g++) q++; break; } default: q = base(P.pred[i], v); } v[i] = fit(d[i] + q, P.signed[i]); } step = 'P'; } }
      else if (t === 83) raw(S); else if (t === 72) { const d = raw(H); if (r.end || mark(b[r.pos])) home = d; } else if (t === 71) { const d = raw(G); for (let i = 0, h = 0; i < d.length; i++) { if (G.pred[i] === 7) d[i] += home[h++] ?? 0; else if (G.pred[i] === 10) d[i] += prev ? prev[tI] : 0; else if (G.pred[i] === 8) d[i] += 1500; } if (r.end || mark(b[r.pos])) gps.push(d); }
      else if (t === 69) { const k = r.u8(); if (k === 0) r.varint(); else if (k === 14) { r.varint(); r.varint(); prev = prev2 = null; } else if (k === 30) { r.varint(); r.varint(); } else if (k === 15) r.varint(); else if (k === 13) { if (r.u8() & 128) r.skip(4); else r.varint(); } else if (k === 255) { if (r.str(10) === 'End of log') { done = true; break; } throw new Error('damaged'); } else throw new Error('damaged'); } else throw new Error('damaged');
      if (!r.end && !mark(b[r.pos])) throw new Error('damaged');
      if (v) { if (step === 'I' && prev && (v[tI] < prev[tI] || v[tI] - prev[tI] > 1e7) && n > 0 && lost) throw new Error('damaged'); if (step === 'I') { prev2 = v; prev = v; } else { prev2 = prev; prev = v; } keep(v); }
    } catch { lost++; prev = prev2 = null; if (at + 1 >= to) break; const z = b.indexOf(73, at + 1); if (z < 0 || z >= to) break; r.seek(z); }
  }
  return n ? { head, names: I.names, cols: cols.map(c => c.subarray(0, n)), n, gps: { names: G.names, rows: gps }, lost } : null;
}
const START = 'H Product:Blackbox flight data recorder';
export function flights(b: Bytes): Flight[] {
  const at: number[] = []; for (let p = 0; p < b.length && at.length < 200;) { const q = b.indexOf(72, p); if (q < 0) break; if (b[q + 1] === 32 && b[q + 2] === 80 && ascii(b, q, START.length) === START) { at.push(q); p = q + START.length; } else p = q + 1; }
  return at.map((a, i) => flight(b, a, at[i + 1] ?? b.length)).filter((f): f is Flight => !!f);
}
const NICE: [RegExp, string, string][] = [[/^gyroADC\[(\d)\]$/, 'Gyro', '°/s'], [/^setpoint\[(\d)\]$/, 'Wanted', '°/s'], [/^rcCommand\[(\d)\]$/, 'Stick', ''], [/^motor\[(\d)\]$/, 'Motor', '%'], [/^accSmooth\[(\d)\]$/, 'Acceleration', 'g'], [/^vbatLatest$/, 'Battery', 'V'], [/^BaroAlt$/, 'Height', 'm'], [/^rssi$/, 'Signal', '%']], AX = ['roll', 'pitch', 'yaw', 'throttle'];
export function lanes(f: Flight): { view: View; seconds: number; rate: number } {
  const t = f.cols[Math.max(1, f.names.indexOf('time'))] ?? f.cols[0], seconds = (t[f.n - 1] - t[0]) / 1e6 || f.n / 1000, rate = Math.max(1e-3, (f.n - 1) / seconds), g = f.head.get('gyro_scale'), v = new DataView(new ArrayBuffer(4)); let gy = 1; if (g) { v.setUint32(0, parseInt(g, 16) || 0); gy = v.getFloat32(0) || 1; if (gy < 1e-3) gy = gy * 1e6 * 180 / Math.PI; }
  const mo = (f.head.get('motorOutput') ?? '').split(',').map(Number), lo = mo.length > 1 ? mo[0] : Number(f.head.get('minthrottle') ?? 1000), hi = mo.length > 1 ? mo[1] : Number(f.head.get('maxthrottle') ?? 2000), g1 = Number(f.head.get('acc_1G') ?? 0), four = /Betaflight \(?[4-9]\.|Betaflight .* 4\.|Betaflight 20/.test((f.head.get('Firmware revision') ?? '').replace(/^Betaflight \/ \S+ /, 'Betaflight '));
  const out: { name: string; unit?: string; rate: number; data: Float32Array }[] = []; for (const [re, label, unit] of NICE) f.names.forEach((n, i) => { const m = re.exec(n); if (!m) return; const c = f.cols[i], k = Number(m[1]), at = /accSmooth/.test(n) ? ['x', 'y', 'z'][k] : /motor/.test(n) ? k + 1 : m[1] ? AX[k] : ''; if (label === 'Acceleration' && !g1) return; const s = label === 'Gyro' ? (x: number) => x * gy : label === 'Motor' ? (x: number) => (x - lo) / (hi - lo || 1) * 100 : label === 'Acceleration' ? (x: number) => x / g1 : label === 'Battery' ? (x: number) => x / (four ? 100 : 10) : label === 'Height' ? (x: number) => x / 100 : label === 'Signal' ? (x: number) => x / 10.23 : (x: number) => x; if (label === 'Wanted' && k === 3) { out.push({ name: 'Throttle', unit: '%', rate, data: Float32Array.from(c, x => x / 10) }); return; } if (label === 'Stick' && f.names.includes('setpoint[0]')) return; out.push({ name: `${label} ${at}`.trim(), unit: unit || undefined, rate, data: Float32Array.from(c, s) }); });
  if (!out.length) f.names.slice(1, 13).forEach((n, i) => out.push({ name: n, rate, data: Float32Array.from(f.cols[i + 1]) })); return { view: { kind: 'signal', channels: out }, seconds, rate };
}
export function path(f: Flight): View | null { const la = f.gps.names.indexOf('GPS_coord[0]'), lo = f.gps.names.indexOf('GPS_coord[1]'); if (la < 0 || lo < 0) return null; const line = f.gps.rows.map(x => [x[lo] / 1e7, x[la] / 1e7]).filter(([x, y]) => (x || y) && Math.abs(x) <= 180 && Math.abs(y) <= 90); return line.length > 1 ? { kind: 'map', features: [{ type: 'line', coords: [line], name: 'Flight' }] } : null; }
