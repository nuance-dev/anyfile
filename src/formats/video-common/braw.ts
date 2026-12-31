// Blackmagic RAW (.braw): a QuickTime film whose frames are the sensor's own light, cut into blocks and packed.
// How the frames are packed was worked out by the braw_rs project (MIT, Copyright (c) 2026 braw_rs contributors, github.com/jedypod/braw_rs): this reader follows its description and its tables, at a half to a sixth of the size.
import { near } from '../../core/far.ts';
import type { Bytes, Far, Input, Opened } from '../../core/types.ts';
import { index } from './native.ts';
import * as T from './braw-tables.ts';

/* The film around the frames */
interface Box { t: string; at: number; end: number }
const tag = (b: Bytes, p: number) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]), dv = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.byteLength);
function* boxes(b: Bytes, at: number, end: number): Generator<Box> { const v = dv(b); for (let n = 0; at + 8 <= end && n < 65536; n++) { let s = v.getUint32(at), h = 8; if (s === 1 && at + 16 <= end) { s = Number(v.getBigUint64(at + 8)); h = 16; } if (s === 0) s = end - at; if (s < h) return; yield { t: tag(b, at + 4), at: at + h, end: Math.min(at + s, end) }; at += s; } }
const pick = (b: Bytes, x: Box | undefined, ...path: string[]) => { for (const p of path) { if (!x) return; let f: Box | undefined; for (const k of boxes(b, x.at, x.end)) if (k.t === p) { f = k; break; } x = f; } return x; };
type Value = string | number | number[];
/** What the camera wrote about the whole take: names, then values. */
function about(b: Bytes, moov: Box) {
  const out: Record<string, Value> = {}, v = dv(b), meta = pick(b, moov, 'meta'); if (!meta) return out; const m = { ...meta, at: tag(b, meta.at + 4) === 'hdlr' ? meta.at : meta.at + 4 }, keys = pick(b, m, 'keys'), list = pick(b, m, 'ilst'); if (!keys || !list) return out;
  const names = [...boxes(b, keys.at + 8, keys.end)].map(k => new TextDecoder().decode(b.subarray(k.at, k.end)));
  for (const e of boxes(b, list.at, list.end)) {
    const d = pick(b, e, 'data'), name = names[v.getUint32(e.at - 4) - 1]; if (!d || !name || d.end - d.at < 9) continue; const type = v.getUint32(d.at), p = d.at + 8, n = d.end - p;
    if (type === 1) out[name] = new TextDecoder().decode(b.subarray(p, d.end)).replace(/\0+$/, ''); else if (type === 23 && n >= 4) out[name] = v.getFloat32(p); else if (type === 24 && n >= 8) out[name] = v.getFloat64(p); else if (type === 71 && n >= 8) out[name] = [v.getFloat32(p), v.getFloat32(p + 4)];
    else if (type === 76 && n >= 2) out[name] = v.getUint16(p); else if (/^(21|22|67|77)$/.test(String(type))) out[name] = n >= 4 ? v.getUint32(p) : n >= 2 ? v.getUint16(p) : b[p];
  } return out;
}
interface Track { at: number[]; size: number[]; scale: number; each: number; n: number; variant: number; w: number; h: number; type: string; bits: number; channels: number; rate: number }
/** Where every piece of a track lies. Sound: n is the number of moments, at and size those of its chunks. */
function track(b: Bytes, trak: Box): Track | null {
  const v = dv(b), st = pick(b, trak, 'mdia', 'minf', 'stbl'), hd = pick(b, trak, 'mdia', 'mdhd'), sd = pick(b, st, 'stsd'), sc = pick(b, st, 'stsc'), sz = pick(b, st, 'stsz'), tt = pick(b, st, 'stts'), co = pick(b, st, 'stco'), c8 = pick(b, st, 'co64'), of = co ?? c8;
  if (!hd || !sd || !sc || !sz || !of) return null; const e = [...boxes(b, sd.at + 8, sd.end)][0]; if (!e) return null; const at: number[] = [], size: number[] = [], one = v.getUint32(sz.at + 4), n = v.getUint32(sz.at + 8), chunks = Math.min(v.getUint32(of.at + 4), (of.end - of.at - 8) / (co ? 4 : 8)), runs = v.getUint32(sc.at + 4);
  const sound = /^(in24|sowt|twos|lpcm|in32|fl32)$/.test(e.t), channels = sound ? v.getUint16(e.at + 16) : 0, bits = sound ? e.t === 'in24' ? 24 : e.t === 'in32' || e.t === 'fl32' ? 32 : v.getUint16(e.at + 18) || 16 : 0, wide = channels * bits / 8;
  for (let c = 0, r = 0, s = 0; c < chunks && s < n; c++) { while (r + 1 < runs && v.getUint32(sc.at + 8 + 12 * (r + 1)) <= c + 1) r++; const per = v.getUint32(sc.at + 12 + 12 * r); let p = co ? v.getUint32(of.at + 8 + 4 * c) : Number(v.getBigUint64(of.at + 8 + 8 * c)); if (sound) { at.push(p); size.push(per * wide); s += per; continue; } for (let i = 0; i < per && s < n; i++, s++) { const k = one || v.getUint32(sz.at + 12 + 4 * s); at.push(p); size.push(k); p += k; } }
  const ctrn = sound ? undefined : [...boxes(b, e.at + 78, e.end)].find(x => x.t === 'ctrn');
  return { at, size, n, scale: v.getUint32(hd.at + (b[hd.at] ? 20 : 12)), each: tt ? v.getUint32(tt.at + 12) : 1, variant: ctrn ? v.getUint32(ctrn.at) : 1, w: v.getUint16(e.at + 24), h: v.getUint16(e.at + 26), type: e.t, bits, channels, rate: sound ? v.getUint32(e.at + 24) / 65536 : 0 };
}

/* The cameras */
interface Camera { four: boolean; black: number; curves: number[][]; iso: number; cct: number[]; floor: number; unity: boolean; scale: number; m: number[][] }
const hash = (s: string) => { let h = 0x811c9dc5; for (const c of new TextEncoder().encode(s)) h = Math.imul(h ^ c, 0x01000193) >>> 0; return h; };
function camera(name: string, variant: number): Camera | null {
  const id = String(hash(name)), all = T.CAMERAS.split('\n').map(l => l.split(' ')).filter(r => r[0] === name.replace(/ /g, '_') || r[2].split('/').includes(id)), r = all.find(x => +x[1] === variant) ?? all[0]; if (!r) return null;
  const x = r.slice(3).map(Number), k = x[3], c = x.slice(4 + 10 * k); return { four: !!x[1], black: x[2], curves: Array.from({ length: k }, (_, i) => x.slice(4 + 10 * i, 14 + 10 * i)), iso: c[0] || 1, cct: c.slice(1, 5), floor: c[5], unity: !!c[6], scale: (c[7] || 2 / 6305.6) / 2, m: [0, 1, 2, 3].map(i => c.slice(11 + 9 * i, 20 + 9 * i)) };
}
/** Robertson's lines of equal colour temperature: mired, u, v, slope. */
const ISO = '0 .18006 .26352 -.24341 10 .18066 .26589 -.25479 20 .18113 .26846 -.26876 30 .18208 .27119 -.28539 40 .18293 .27407 -.3047 50 .18388 .27709 -.32675 60 .18494 .28021 -.35156 70 .18611 .28342 -.37915 80 .1874 .28668 -.40955 90 .1888 .28997 -.44278 100 .19032 .29326 -.47888 125 .19462 .30141 -.58204 150 .19962 .30921 -.70471 175 .20525 .31647 -.84901 200 .21142 .32312 -1.0182 225 .21807 .32909 -1.2168 250 .22511 .33439 -1.4512 275 .23247 .33904 -1.7298 300 .2401 .34308 -2.0637 325 .24792 .34655 -2.4681 350 .25591 .34951 -2.9641 375 .264 .352 -3.5814 400 .27218 .35407 -4.3633 425 .28039 .35577 -5.3762 450 .28863 .35714 -6.7262 475 .29685 .35823 -8.5955 500 .30505 .35907 -11.324 525 .3132 .35968 -15.628 550 .32129 .36011 -23.325 575 .32931 .36038 -40.77 600 .33724 .36051 -116.45'.split(' ').map(Number);
const times = (m: number[], v: number[]) => [0, 3, 6].map(i => m[i] * v[0] + m[i + 1] * v[1] + m[i + 2] * v[2]), XYZ = [3.2404542, -1.5371385, -.4985314, -.969266, 1.8760108, .041556, .0556434, -.2040259, 1.0572252];
/** From the camera's red, green and blue to the screen's, for the light it was told about. */
function light(c: Camera, kelvin: number, tint: number, iso: number) {
  const r = 1e6 / kelvin; let i = 1; while (i < 30 && ISO[4 * i] <= r) i++; const a = ISO.slice(4 * i - 4, 4 * i), b = ISO.slice(4 * i, 4 * i + 4), w = (b[0] - r) / (b[0] - a[0]), la = Math.hypot(1, a[3]), lb = Math.hypot(1, b[3]); let du = (1 - w) / lb + w / la, dw = (1 - w) * b[3] / lb + w * a[3] / la; const l = Math.hypot(du, dw); du /= l; dw /= l;
  const u = a[1] * w + b[1] * (1 - w) - tint / 3000 * du, v = a[2] * w + b[2] * (1 - w) - tint / 3000 * dw, den = u - 4 * v + 2, x = 1.5 * u / den, y = v / den, [t1, t2, lo, hi] = c.cct, q = (1e6 / Math.min(hi, Math.max(lo, kelvin)) - 1e6 / t1) / (1e6 / t2 - 1e6 / t1), mix = (p: number[], o: number[]) => p.map((z, k) => (1 - q) * z + q * o[k]);
  const n = times(mix(c.m[0], c.m[1]), [x / y, 1, (1 - x - y) / y]), g = [n[1] / n[0], 1, n[1] / n[2]], least = Math.min(...g), gains = c.unity ? [1, 1, 1] : g.map(z => z / least * c.floor), f = mix(c.m[2], c.m[3]), m: number[] = [];
  for (const k of [0, 3, 6]) { const row = [0, 1].map(j => XYZ[k] * f[j] + XYZ[k + 1] * f[3 + j] + XYZ[k + 2] * f[6 + j]); m.push(row[0], row[1], 1 - row[0] - row[1]); }
  const s = c.scale * iso / c.iso; return { gains, m: m.map(z => z * s) };
}

/* Codes */
let DC: Uint16Array, AC: Int32Array;
function codes() {
  DC = new Uint16Array(4096); AC = new Int32Array(262144); const put = (t: Uint16Array | Int32Array, wide: number, s: string, what: number) => { if (s === '-') return; const [b, n] = s.split('/').map(Number), at = b << wide - n; t.fill(what | n, at, at + (1 << wide - n)); };
  T.DC.split(' ').forEach((s, i) => put(DC, 12, s, i << 8)); T.AC.split(' ').forEach((s, i) => put(AC, 18, s, i % 13 << 16 | (i / 13 | 0) << 8)); put(AC, 18, '10/4', 255 << 16);
}
/** Four packed streams read side by side. */
class Bits {
  b: Bytes; p = new Float64Array(4); end = new Float64Array(4); bad = false; cur = 0;
  constructor(b: Bytes) { this.b = b; }
  peek(s: number) { const p = this.p[s], i = Math.floor(p / 8), b = this.b; return (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) << p % 8 >>> 0; }
  /** The size of a number, then the number: its first bit says whether it is above zero. */
  value(s: number, n: number) { if (!n) return 0; const v = this.peek(s) >>> 32 - n; this.p[s] += n; return v >>> n - 1 ? v : v - (1 << n) + 1; }
  dc() { const s = this.cur, e = DC[this.peek(s) >>> 20]; if (!e) { this.bad = true; return 0; } this.p[s] += e & 255; if (this.p[s] > this.end[s]) this.bad = true; return this.value(s, e >> 8); }
}
const step = (level: number, q: number) => (Math.imul(level, q) + 0x8000 | 0) >> 16;

/* One frame */
interface Head { version: number; mode: number; w: number; h: number; streams: number; cols: number; rows: number; th: number; tw: number[]; at: number[]; side: boolean; luma: Int32Array; chroma: Int32Array }
const fixed = (v: number) => Math.trunc(Math.fround(Math.fround(v) * 65536));
/** Mode 0: older cameras, one stream. 1: the same in four. 2: larger blocks. 3: sensors that also see white. */
function head(b: Bytes): Head {
  const v = dv(b), version = b[8], flags = v.getUint16(18), mode = version > 2 ? 1 + (flags >> 3 & 3) : 0; if (version < 1 || version > 5 || mode > 3) throw new Error('this kind of Blackmagic frame is not known yet'); const cols = b[10], rows = b[11], big = mode === 3, k = (x: number, a: number, c: number) => big ? x * a / c : x, slots = mode ? 4 : 1;
  const w = k(v.getUint16(12), 2, 3), h = k(v.getUint16(14), 4, 3), th = k(v.getUint16(16), 4, 3), tw = Array.from({ length: cols }, (_, i) => k(v.getUint16(64 + 2 * i), 2, 3)), at = Array.from({ length: cols * rows * slots }, (_, i) => v.getUint32(128 + 4 * i)); at.push(v.getUint32(4));
  const bw = mode === 2 ? 24 : 16, bh = mode === 2 ? 12 : 8; if (!cols || !rows || cols * rows * slots > 1024 || !w || !h || w % bw || h % bh || th % bh || tw.reduce((a, c) => a + c, 0) !== w || tw.some(x => !x || x % bw) || !th || th * (rows - 1) >= h) throw new Error('the frame is damaged');
  const qs = (b[9] + 4) / 32, qc = Math.max(4, Math.floor((b[9] + 4) / 2 + .5)) / 32, ly = (version === 1 ? 65535 : v.getUint16(32) || 65535) / 32, lc = (version === 1 ? 256 : v.getUint16(34) || 65535) / 32, sel = (n: number) => n ? n - 1 : 0, sy = sel(b[36] & 7), sc = sel(b[36] >> 4 & 7);
  const across = mode === 2 ? 12 : 8, cb = across / 2, luma = new Int32Array(across * across), chroma = new Int32Array(across * cb), y0 = Array.from({ length: 64 }, (_, i) => v.getInt16(0x1080 + 2 * i)), c0 = Array.from({ length: 32 }, (_, i) => v.getInt16(0x1100 + 2 * i)), y = y0.some(x => x) ? y0 : y0.fill(33), c = c0.some(x => x) ? c0 : c0.fill(33);
  // [frequency across][frequency down] in ours, the other way round in the file
  const qy = (i: number, j: number) => mode === 0 ? y[8 * i + j] : mode === 1 ? T.QUANT_LUMA_M1[64 * sy + 8 * i + j] : mode === 2 ? T.QUANT_LUMA_M2[144 * sy + 12 * i + j] : T.QUANT_LUMA_M3[96 * sy + 12 * i + j], qk = (i: number, j: number) => mode === 0 ? c[8 * i + j] : mode === 1 ? T.QUANT_CHROMA_M1[32 * sc + 8 * i + j] : mode === 2 ? T.QUANT_CHROMA_M2[72 * sc + 12 * i + j] : T.QUANT_CHROMA_M3[72 * sc + 12 * i + j];
  for (let i = 0; i < across; i++) for (let j = 0; j < across; j++) { luma[i + across * j] = big && i > 5 ? 0 : fixed(Math.min(i + j ? Infinity : ly, qs * qy(i, j))); if (i < cb) chroma[i + cb * j] = fixed(Math.min(i + j ? Infinity : lc, qc * qk(i, j))); }
  return { version, mode, w, h, streams: mode ? 4 - (flags >> 8 & 3) : 1, cols, rows, th, tw, at, side: mode !== 2 || !!(flags & 4), luma, chroma };
}
interface Planes { w: number; h: number; y: Uint16Array; cw: number; ch: number; c: Int16Array[] }
/** How much each wave gives to each sample, as one table: rows are samples. */
const wave = (n: number, k: number) => (k ? Math.SQRT2 : 1) / Math.sqrt(n), cosines = (n: number, m: number) => Float32Array.from({ length: n * m }, (_, i) => { const r = i / n | 0, k = i % n, g = n / m; let s = 0; for (let j = 0; j < g; j++) s += Math.cos((2 * (r * g + j) + 1) * k * Math.PI / 2 / n); return s / g * wave(n, k); });
/** The later cameras shrink a block by leaving out its fine waves, with weights of their own. */
const kept = (n: number, w: number[]) => { const H = Math.SQRT1_2, m = n === 4 ? [1, 1 + H, 1, 1 - H, 1, H, -1, -H, 1, -H, -1, H, 1, -1 - H, 1, H - 1] : n === 2 ? [1, 1, 1, -1] : [1]; return Float32Array.from(m, (x, i) => x * w[i % n]); };
/** Block sizes and what to leave out. level 1: about half the size, 2: about a quarter. */
function shape(mode: number, level: number) {
  if (!mode) { const n = 8 >> level, c = 2 * n; return { n, cw: c, ch: n, ny: 8, na: 8, nb: 4, ya: cosines(8, n), yb: cosines(8, n), ca: cosines(8, c), cb: cosines(4, n), sy: T.SCAN_LUMA_V1, sc: T.SCAN_CHROMA_V1_SINGLE, py: [] as number[], pc: [] as number[] }; }
  const n = 8 >> level, off = 48 * mode + 12 * (level + (mode > 1 ? 1 : 0)), h = n / 2, get = (t: number[], k: number) => t.slice(off, off + k);
  return { n, cw: n, ch: h, ny: n, na: n, nb: h, ya: kept(n, get(T.SCALE_A, n)), yb: kept(n, get(T.SCALE_B, n)), ca: kept(n, get(T.SCALE_C, n)), cb: kept(h, get(T.SCALE_D, h)), sy: n === 4 ? T.SCAN_LUMA_R4 : T.SCAN_LUMA_R2, sc: n === 4 ? T.SCAN_CHROMA_R4X2 : T.SCAN_CHROMA_R2X1, py: [T.PART_LUMA_V3, T.PART_LUMA_M2, T.PART_LUMA_M3][mode - 1], pc: [T.PART_CHROMA_V3, T.PART_CHROMA_M2, T.PART_CHROMA_M3][mode - 1] };
}
/** In the large blocks one step is a third rather than a half. */
const smaller = (mode: number, level: number) => mode === 2 ? 1.5 * 2 ** level : 2 ** level;

function unpack(b: Bytes, f: Head, level: number): Planes {
  if (!DC) codes(); const { mode } = f, S = shape(mode, level), bw = mode === 2 ? 24 : 16, bh = mode === 2 ? 12 : 8, w = f.w / bw * 2 * S.n, h = f.h / bh * S.n, cw = f.w / bw * S.cw, ch = f.h / bh * S.ch, y = new Uint16Array(w * h), c = [new Int16Array(cw * ch), new Int16Array(cw * ch)];
  const wide = mode === 2 ? 12 : 8, tall = wide / 2, small = (q: Int32Array, from: number, a: number, d: number) => Int32Array.from({ length: a * d }, (_, i) => q[from * (i / d | 0) + i % d]), qy = small(f.luma, wide, S.ny, S.ny), qc = small(f.chroma, tall, S.na, S.nb), sy = Uint8Array.from(S.sy), sc = Uint8Array.from(S.sc), py = Uint8Array.from(S.py), pc = Uint8Array.from(S.pc);
  const k = new Float32Array(64), t = new Float32Array(64), r = new Bits(b), slots = mode ? 4 : 1, last = f.streams - 1;
  /** One block of waves into k; gives its mean, which the next block starts from. */
  const block = (pred: number, q: Int32Array, scan: Uint8Array, part: Uint8Array): number => {
    k.fill(0, 0, q.length); const dc = pred + r.dc() | 0; if (r.bad) { r.cur = 0; return dc; } k[0] = step(dc, q[0]); const max = q.length - 1;
    for (let at = 0; ;) {
      const s = r.cur, v = r.peek(s), e = AC[v >>> 14], n = e & 255; if (!n) { r.bad = true; break; } const size = e >> 16; if (size === 255) { r.p[s] += n; if (r.p[s] > r.end[s]) r.bad = true; break; } r.p[s] += n; const level = n + size > 24 ? r.value(s, size) : (r.p[s] += size, size ? (x => x >>> size - 1 ? x : x - (1 << size) + 1)(v << n >>> 32 - size) : 0);
      if (r.p[s] > r.end[s]) { r.bad = true; break; } at += (e >> 8 & 255) + 1;
      if (!mode) { at &= 63; const i = scan[at]; if (at < scan.length && i !== 255 && level) k[i] = step(level, q[i]); continue; }
      if (at > max) break; if (level) { const i = scan[at]; k[i] = step(level, q[i]); } if (at === max) break; r.cur = Math.min(part[at], last);
    }
    r.cur = 0; return dc;
  };
  /** Waves to samples: first across, then down. */
  const turn = (A: Float32Array, na: number, D: Float32Array, nd: number, out: Uint16Array | Int16Array, o: number, stride: number, luma: boolean) => {
    const oa = A.length / na, od = D.length / nd; for (let n = 0; n < oa; n++) for (let j = 0; j < nd; j++) { let s = 0; for (let a = 0; a < na; a++) s += k[nd * a + j] * A[na * n + a]; t[nd * n + j] = s; }
    for (let n = 0; n < oa; n++) for (let m = 0; m < od; m++) { let s = 0; for (let j = 0; j < nd; j++) s += t[nd * n + j] * D[nd * m + j]; out[o + m * stride + n] = luma ? s < -2048 ? 0 : s > 2046.5 ? 4095 : s + 2048.5 : s < -2048 ? -2048 : s > 2047 ? 2047 : Math.round(s); }
  };
  for (let col = 0, x0 = 0; col < f.cols; x0 += f.tw[col++] / bw) for (let row = 0; row < f.rows; row++) {
    for (let s = 0; s < f.streams; s++) { const i = col * f.rows * slots + s * f.rows + row; r.p[s] = 8 * f.at[i]; r.end[s] = 8 * Math.min(b.length, f.at[i + 1]); } r.bad = false; r.cur = 0;
    const y0 = row * f.th / bh, across = f.tw[col] / bw, down = Math.min(f.th, f.h - row * f.th) / bh; let l = 0, c0 = 0, c1 = 0;
    for (let i = 0; i < across * down && !r.bad; i++) {
      const X = x0 + i % across, Y = y0 + (i / across | 0), at = Y * S.n * w + X * 2 * S.n, ac = Y * S.ch * cw + X * S.cw;
      l = block(l, qy, sy, py); turn(S.ya, S.ny, S.yb, S.ny, y, at, w, true); if (r.bad) break; l = block(l, qy, sy, py); turn(S.ya, S.ny, S.yb, S.ny, y, at + S.n, w, true); if (r.bad) break;
      c0 = block(c0, qc, sc, pc); turn(S.ca, S.na, S.cb, S.nb, c[0], ac, cw, false); if (r.bad) break; c1 = block(c1, qc, sc, pc); turn(S.ca, S.na, S.cb, S.nb, c[1], ac, cw, false); if (f.side) r.p[0] += mode === 2 ? 16 : 8;
    }
  }
  return { w, h, y, cw, ch, c };
}

/* Light to colour */
/** Bright light bends towards white instead of being cut off. */
const SCREEN = (() => { const t = new Uint8ClampedArray(16385); for (let i = 0; i <= 16384; i++) { const x = .18 * (i / 737.28) ** 1.12, v = x < .55 ? x : .55 + .45 * (1 - Math.exp((.55 - x) / .45)); t[i] = 255 * (v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055); } return t; })();
interface Crop { x: number; y: number; w: number; h: number }
/** half: one pixel for each colour sample, for films. Otherwise one for each sample of brightness. */
function paint(p: Planes, mode: number, cam: Camera, gain: number, look: { gains: number[]; m: number[] }, crop: Crop, half: boolean) {
  const { w, y, cw, ch, c } = p, [g0, k1, k0, q2, q1, q0, th, top, zero, floor] = cam.curves.reduce((a, d) => Math.abs(Math.log2(d[0] / gain)) < Math.abs(Math.log2(a[0] / gain)) ? d : a), line = cam.four, curve = (x: number) => x < th ? x * k1 + k0 : q0 + (q2 * x + q1) * x; void g0;
  const [a, b] = line ? [4 / 3, -2 / 3] : [1.5, -.5], Y = Float32Array.from({ length: 4096 }, (_, i) => line ? curve(i) : i), C = Float32Array.from({ length: 4097 }, (_, i) => { const d = i - 2048; return line ? Math.sign(d) * .5 * (curve(th + 4 * Math.abs(d)) - zero) : d; }), dark = line ? cam.black : 96;
  const L = Float32Array.from({ length: 16384 }, (_, i) => Math.min(top || 65535, Math.max(0, curve(i / 4)))), [gr, gg, gb] = look.gains, m = look.m, sum = 1 / gr + 1 / gg + 1 / gb, u0 = 1.5 * (1 / gb - 1 / gg) / sum, v0 = 1.5 * (1 / gr - 1 / gg) / sum, black = cam.black;
  const W = half ? crop.w >> 1 : crop.w, H = half ? crop.h >> 1 : crop.h, out = new Uint8ClampedArray(W * H * 4), same = cw === w;
  const put = (o: number, l: number, u: number, v: number) => {
    let R: number, G: number, B: number; if (line) { const d = l - black, s = .5 - .5 * Math.min(1, Math.max(0, d * .02)); if (s) { u += s * (u0 * d - u); v += s * (v0 * d - v); } R = Math.min(65535, Math.max(0, l + b * u + a * v)); G = Math.min(65535, Math.max(0, l + b * u + b * v)); B = Math.min(65535, Math.max(0, l + a * u + b * v)); }
    else { const f = (x: number) => L[x < 0 ? 0 : x > 4095 ? 16380 : x * 4 | 0]; R = f(l + b * u + a * v); G = f(l + b * u + b * v); B = f(l + a * u + b * v); }
    R = Math.min(65535 - black, (R - black) * gr); G = Math.min(65535 - black, (G - black) * gg); B = Math.min(65535 - black, (B - black) * gb);
    for (let i = 0; i < 3; i++) { const x = (m[3 * i] * R + m[3 * i + 1] * G + m[3 * i + 2] * B) * 4096; out[o + i] = SCREEN[x < 0 ? 0 : x > 16384 ? 16384 : x | 0]; } out[o + 3] = 255;
  };
  if (half) { for (let r = 0, o = 0; r < H; r++) for (let x = 0; x < W; x++, o += 4) { const i = (crop.y + 2 * r) * w + crop.x + 2 * x, l = (Y[y[i]] + Y[y[i + 1]] + Y[y[i + w]] + Y[y[i + w + 1]]) / 4; if (same) put(o, l, (C[c[0][i] + 2048] + C[c[0][i + 1] + 2048] + C[c[0][i + w] + 2048] + C[c[0][i + w + 1] + 2048]) / 4, (C[c[1][i] + 2048] + C[c[1][i + 1] + 2048] + C[c[1][i + w] + 2048] + C[c[1][i + w + 1] + 2048]) / 4); else { const j = (crop.y >> 1) * cw + r * cw + (crop.x >> 1) + x; put(o, l, C[c[0][j] + 2048], C[c[1][j] + 2048]); } } return { w: W, h: H, rgba: out }; }
  if (same) { for (let r = 0, o = 0; r < H; r++) for (let x = 0; x < W; x++, o += 4) { const i = (crop.y + r) * w + crop.x + x; put(o, Y[y[i]], C[c[0][i] + 2048], C[c[1][i] + 2048]); } return { w: W, h: H, rgba: out }; }
  // colour has half the samples: between them it follows the brightness
  const cell = new Float32Array(cw * ch), weigh = (l: number) => Math.max(l - dark, floor), Q = [0, 1].map(j => { const e = new Float32Array(cw * ch); for (let i = 0; i < e.length; i++) e[i] = C[c[j][i] + 2048]; return e; }); for (let r = 0; r < ch; r++) for (let x = 0; x < cw; x++) { const i = 2 * r * w + 2 * x; cell[r * cw + x] = (weigh(Y[y[i]]) + weigh(Y[y[i + 1]]) + weigh(Y[y[i + w]]) + weigh(Y[y[i + w + 1]])) / 4; }
  for (let r = 0, o = 0; r < H; r++) { const t = (crop.y + r - .5) / 2, r0 = Math.max(0, Math.floor(t)), r1 = Math.min(ch - 1, Math.floor(t) + 1), fr = t - Math.floor(t); for (let x = 0; x < W; x++, o += 4) {
    const z = (crop.x + x - .5) / 2, x0 = Math.max(0, Math.floor(z)), x1 = Math.min(cw - 1, Math.floor(z) + 1), fx = z - Math.floor(z), A = (1 - fr) * (1 - fx), B = (1 - fr) * fx, D = fr * (1 - fx), E = fr * fx, i0 = r0 * cw + x0, i1 = r0 * cw + x1, i2 = r1 * cw + x0, i3 = r1 * cw + x1, l = Y[y[(crop.y + r) * w + crop.x + x]], n = weigh(l) / (A * cell[i0] + B * cell[i1] + D * cell[i2] + E * cell[i3]);
    put(o, l, n * (A * Q[0][i0] + B * Q[0][i1] + D * Q[0][i2] + E * Q[0][i3]), n * (A * Q[1][i0] + B * Q[1][i1] + D * Q[1][i2] + E * Q[1][i3]));
  } }
  return { w: W, h: H, rgba: out };
}

/* Opening */
/** What every frame says about itself. */
function moment(s: Bytes) {
  const v = dv(s); let at = tag(s, 4) === 'bmdf' ? v.getUint32(0) : 0; const f = { kelvin: 0, tint: 0, iso: 0, gain: 0, shutter: '', lens: '', stop: '', nd: 0 }; if (at) for (const x of boxes(s, 8, at)) { const text = () => new TextDecoder().decode(s.subarray(x.at, x.end)).replace(/\0[^]*/, '').trim(), n = x.end - x.at; if (n < 2) continue; if (x.t === 'wkel') f.kelvin = v.getUint32(x.at); else if (x.t === 'wtin') f.tint = v.getInt16(x.at); else if (x.t === 'isoe') f.iso = n > 3 ? v.getUint32(x.at) : v.getUint16(x.at); else if (x.t === 'agpf') f.gain = v.getFloat32(x.at); else if (x.t === 'shtv') f.shutter = text(); else if (x.t === 'fcln') f.lens = text(); else if (x.t === 'aptr') f.stop = text(); else if (x.t === 'innd') f.nd = v.getFloat32(x.at); }
  if (tag(s, at) !== 'braw') { at = -1; for (let i = 0; i < Math.min(4096, s.length - 4); i += 4) if (tag(s, i) === 'braw') { at = i; break; } } if (at < 0 || s.length < at + 0x1200) throw new Error('there is no picture inside'); return { ...f, pic: s.subarray(at) };
}
export interface Ask { sample: Bytes; name: string; variant: number; origin: number[]; size: number[]; kelvin: number; tint: number; iso: number; gain: number; film: boolean }
/** One frame, developed the way the camera was set. */
export function develop(a: Ask): { w: number; h: number; rgba: Uint8ClampedArray } {
  const m = moment(a.sample), f = head(m.pic), cam = camera(a.name, a.variant); if (!cam) throw new Error(`the colours of ${a.name || 'this camera'} are not known`); const size = a.size.length === 2 && a.size[0] > 0 ? a.size : [f.w, f.h], most = a.film ? 1600 : 4200;
  let level = 1; if (size[0] / smaller(f.mode, 1) > most && (!a.film || f.mode === 0 || size[0] / smaller(f.mode, 1) / 2 > most)) level = 2; const k = smaller(f.mode, level), p = unpack(m.pic, f, level), x = Math.min(p.w - 2, Math.floor((a.origin[0] || 0) / k)) & ~1, y = Math.min(p.h - 2, Math.floor((a.origin[1] || 0) / k)) & ~1;
  const crop = { x, y, w: Math.min(p.w - x, Math.floor(size[0] / k)) & ~1, h: Math.min(p.h - y, Math.floor(size[1] / k)) & ~1 }; return paint(p, f.mode, cam, m.gain || a.gain || 1, light(cam, m.kelvin || a.kelvin || 5600, m.kelvin ? m.tint : a.tint, m.iso || a.iso || cam.iso), crop, a.film && crop.w > most);
}
/** Frames are made on every core at once and handed over in order. */
class Hands {
  private free: Worker[] = []; private wait: ((w: Worker) => void)[] = []; private all: Worker[] = []; n: number;
  constructor() { this.n = Math.max(1, Math.min(10, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1)); for (let i = 0; i < this.n; i++) { const w = new Worker(new URL('./braw-worker.ts', import.meta.url), { type: 'module' }); this.all.push(w); this.free.push(w); } }
  async make(a: Ask) { const w = this.free.pop() ?? await new Promise<Worker>(ok => this.wait.push(ok)); try { return await new Promise<ReturnType<typeof develop>>((ok, no) => { w.onmessage = e => e.data.w ? ok(e.data) : no(new Error(e.data.bad)); w.onerror = () => no(new Error('the frame could not be made')); w.postMessage(a); }); } finally { const next = this.wait.shift(); if (next) next(w); else this.free.push(w); } }
  end() { for (const w of this.all) w.terminate(); }
}
const PATIENCE = 8000, clock = (t: number) => { t = Math.round(t); const s = String(t % 60).padStart(2, '0'), m = Math.floor(t / 60) % 60, h = Math.floor(t / 3600); return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`; };
function heard(far: Far, t: Track, seconds: number) {
  const n = Math.min(t.n, Math.ceil(seconds * t.rate)), ch = Array.from({ length: Math.min(2, t.channels) }, () => new Float32Array(n)), by = t.bits / 8, wide = by * t.channels, little = t.type === 'sowt'; let o = 0;
  for (let c = 0; c < t.at.length && o < n; c++) { const b = far.get(t.at[c], t.size[c]), k = Math.min(n - o, Math.floor(b.length / wide)); for (let j = 0; j < ch.length; j++) for (let i = 0, p = j * by; i < k; i++, p += wide) ch[j][o + i] = little ? (b[p] | b[p + 1] << 8) << 16 >> 16 ? ((b[p] | b[p + 1] << 8) << 16 >> 16) / 32768 : 0 : (b[p] << 24 | b[p + 1] << 16 | (by > 2 ? b[p + 2] << 8 : 0)) / 2147483648; o += k; }
  return o ? { channels: ch, rate: t.rate } : null;
}
export async function open(_: string, input: Input): Promise<Opened> {
  const far = input.far ?? near(input.bytes), { moov: b } = index(far); if (!b) throw new Error('the film was cut off before its end'); const moov = pick(b, { t: '', at: 0, end: b.length }, 'moov')!, info = about(b, moov), tracks = [...boxes(b, moov.at, moov.end)].filter(x => x.t === 'trak').map(x => track(b, x)).filter(x => x) as Track[];
  const v = tracks.find(t => /^br[a-z]{2}$/.test(t.type)); if (!v?.at.length) throw new Error('there are no pictures inside'); const s = tracks.find(t => t.channels > 0 && t.rate > 0 && t.bits > 8 && t.type !== 'fl32'), num = (k: string) => +(info[k] ?? 0) || 0, pair = (k: string) => Array.isArray(info[k]) ? info[k] as number[] : [], text = (k: string) => String(info[k] ?? '');
  const n = v.at.length, fps = v.scale / (v.each || 1), seconds = n / fps, name = text('camera_type'), ask = (i: number, film: boolean): Ask => ({ sample: far.get(v.at[i], v.size[i]).slice(), name, variant: v.variant, origin: pair('crop_origin'), size: pair('crop_size'), kelvin: num('white_balance_kelvin'), tint: num('white_balance_tint'), iso: num('iso'), gain: num('analog_gain'), film });
  const first = ask(0, false), m = moment(first.sample), still = develop(first), h = head(m.pic), size = pair('crop_size').length === 2 ? pair('crop_size') : [h.w, h.h], squeeze = num('anamorphic_enable') || parseFloat(text('anamorphic')) > 1 ? parseFloat(text('anamorphic')) || 1 : 1;
  const image: Opened['view'] = { kind: 'image', w: still.w, h: still.h, rgba: still.rgba, ...(squeeze !== 1 ? { aspect: squeeze } : {}) }, facts: Opened['facts'] = { Camera: name || undefined, Dimensions: `${size[0]} × ${size[1]}`, Length: clock(seconds), 'Pictures a second': Math.round(fps * 100) / 100, ISO: m.iso || undefined, 'White balance': m.kelvin ? `${m.kelvin} K` : undefined, Lens: [text('lens_type').replace(/\0/g, ''), m.lens, m.stop].filter(x => x).join(', ') || undefined, Shutter: m.shutter ? /Angle/.test(text('shutter_type')) ? m.shutter.replace(/°?$/, '°') : m.shutter : undefined, Clip: text('clip_number') || undefined, Recorded: text('date_recorded').replace(/:/g, '-') || undefined };
  const { able, Webm } = await import('../video-retro/webm.ts'); if (n < 2 || !await able()) return { view: image, facts };
  let hands: Hands | null = null; try {
    const t0 = performance.now(); hands = new Hands(); const pool = hands, one = await pool.make(ask(0, true)), t1 = performance.now(); await Promise.all(Array.from({ length: pool.n }, (_, i) => pool.make(ask(Math.min(n - 1, i), true)))); const each = (performance.now() - t1) / pool.n * 1.1 + one.w * one.h / 1e5;
    const room = Math.max(12, (PATIENCE - (t1 - t0)) / each); let skip = 1; while (n / skip > room && fps / (skip + 1) >= 11.5) skip++; const web = new Webm(one.w, one.h, squeeze, false, fps / skip), queue: Promise<ReturnType<typeof develop>>[] = []; let i = 0, sent = 0, whole = true;
    while (i < n || queue.length) { while (i < n && queue.length < pool.n + 2) { if (performance.now() - t0 > PATIENCE * 1.4 && sent > 12) { whole = i >= n; if (!whole) break; } const p = pool.make(ask(i, true)); p.catch(() => {}); queue.push(p); i += skip; } if (!queue.length) break; const p = await queue.shift()!; await web.add({ w: p.w, h: p.h, rgba: p.rgba as unknown as Uint8Array, t: 0, d: 0, aspect: 1, fps: 0 }, sent * skip * 1000 / fps); sent++; }
    const long = whole ? seconds : sent * skip / fps, data = await web.finish(long * 1000, s ? heard(far, s, long) : null); return { view: { kind: 'video', blob: { type: 'video/webm', data } }, facts: { ...facts, Shown: whole ? undefined : `the first ${clock(long)}` }, also: [{ name: 'First picture', view: image }] };
  } catch (e) { console.error(e); return { view: image, facts }; } finally { hands?.end(); }
}
