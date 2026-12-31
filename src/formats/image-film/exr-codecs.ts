// The nine ways OpenEXR packs a block of scanlines. Every one ends in the same layout: line by line, channel by channel, little endian.
import { unzlibSync } from 'fflate';
import type { Bytes } from '../../core/types.ts';
import { halves, fromHalf, toHalf } from './half.ts';

export interface Lane { name: string; type: 0 | 1 | 2; size: number; w: number; linear: boolean; rows: number[] }   // rows: where each of its lines starts in the block
export const NAMES = ['none', 'RLE', 'ZIPS', 'ZIP', 'PIZ', 'PXR24', 'B44', 'B44A', 'DWAA', 'DWAB'];
export const LINES = [1, 1, 1, 16, 32, 16, 32, 32, 32, 256];

const zlib = (b: Bytes, n: number) => { const out = unzlibSync(b as Uint8Array<ArrayBuffer>, { out: new Uint8Array(n) }); return out.length === n ? out : out.slice(); };
/** Undo the byte predictor and the split into even and odd bytes. */
function weave(b: Bytes) { const n = b.length, out = new Uint8Array(n), half = n + 1 >> 1; let p = b[0]; out[0] = p; for (let i = 1; i < n; i++) { p = p + b[i] - 128 & 255; out[i < half ? i * 2 : (i - half) * 2 + 1] = p; } return out; }
export function unrle(b: Bytes, n: number) {
  const out = new Uint8Array(n); let i = 0, o = 0;
  while (i < b.length && o < n) { const c = b[i++]; if (c > 127) { const k = 256 - c; out.set(b.subarray(i, i + Math.min(k, n - o)), o); i += k; o += k; } else { out.fill(b[i++], o, o + c + 1); o += c + 1; } }
  return out;
}

// Huffman over 16 bit symbols, with one symbol that means "repeat the last". 14 bit table first, canonical search for the longer codes.
const SYMS = 65537, FAST = 14;
export function huffman(b: Bytes, count: number) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), im = v.getUint32(0, true), iM = v.getUint32(4, true), bits = v.getUint32(12, true), out = new Uint16Array(count);
  if (im >= SYMS || iM >= SYMS) throw new Error('bad table');
  let p = 20, c = 0, lc = 0; const len = new Uint8Array(SYMS), get = (n: number) => { while (lc < n) { if (p >= b.length) throw new Error('short'); c = (c << 8 | b[p++]) & 0x3fffff; lc += 8; } lc -= n; return c >> lc & (1 << n) - 1; };
  for (let i = im; i <= iM; i++) { const l = get(6); if (l === 63) i += get(8) + 5; else if (l >= 59) i += l - 58; else len[i] = l; }
  const n = new Float64Array(60), first = new Float64Array(60); for (let i = im; i <= iM; i++) n[len[i]]++; n[0] = 0;
  { let code = 0; for (let l = 58; l > 0; l--) { const next = Math.floor((code + n[l]) / 2); first[l] = code; code = next; } }
  const index = new Uint32Array(60); { let a = 0; for (let l = 1; l < 59; l++) { index[l] = a; a += n[l]; } }
  const sorted = new Uint32Array(iM - im + 2), at = index.slice(); for (let i = im; i <= iM; i++) if (len[i]) sorted[at[len[i]]++] = i;
  const fast = new Uint32Array(1 << FAST); let max = 0;
  for (let l = 1; l < 59; l++) if (n[l]) { max = l; if (l <= FAST) for (let k = 0; k < n[l]; k++) { const s = (first[l] + k) * 2 ** (FAST - l); if (s >= 1 << FAST) throw new Error('bad table'); fast.fill(sorted[index[l] + k] << 6 | l, s, s + (1 << FAST - l)); } }
  let o = 0, bit = p * 8; const end = Math.min(b.length * 8, bit + bits), at8 = (i: number) => i < b.length ? b[i] : 0;
  while (bit < end && o < count) {
    const q = bit >> 3, w = (at8(q) << 16 | at8(q + 1) << 8 | at8(q + 2)) >> 10 - (bit & 7) & (1 << FAST) - 1; let e = fast[w], s: number;
    if (e) { bit += e & 63; s = e >>> 6; }
    else { let code = w, l = FAST, ok = false; s = 0; while (l < max) { const z = bit + l; code = code * 2 + (at8(z >> 3) >> 7 - (z & 7) & 1); l++; const k = code - first[l]; if (n[l] && k >= 0 && k < n[l]) { s = sorted[index[l] + k]; ok = true; break; } } if (!ok) throw new Error('bad code'); bit += l; }
    if (s === iM) { let r = 0; for (let k = 0; k < 8; k++, bit++) r = r * 2 + (at8(bit >> 3) >> 7 - (bit & 7) & 1); if (!o) throw new Error('bad run'); out.fill(out[o - 1], o, o + r); o += r; } else out[o++] = s;
  }
  return out;
}

/** Inverse 2D Haar wavelet in place, with the short form for small values and the modulo form for large ones. */
function wavelet(a: Uint16Array, at: number, nx: number, ox: number, ny: number, oy: number, mx: number) {
  const small = mx < 1 << 14; let l = 0, h = 0;
  const dec = small ? (x: number, y: number) => { const hs = y << 16 >> 16, ai = (x << 16 >> 16) + (hs & 1) + (hs >> 1); l = ai; h = ai - hs; } : (m: number, d: number) => { h = m - (d >> 1) & 0xffff; l = d + h - 0x8000 & 0xffff; };
  let p = 1; while (p <= Math.min(nx, ny)) p <<= 1; p >>= 1; let p2 = p; p >>= 1;
  for (; p >= 1; p2 = p, p >>= 1) {
    const oy1 = oy * p, oy2 = oy * p2, ox1 = ox * p, ox2 = ox * p2, ey = at + oy * (ny - p2); let py = at;
    for (; py <= ey; py += oy2) {
      let px = py; const ex = py + ox * (nx - p2);
      for (; px <= ex; px += ox2) { const a1 = px + ox1, a2 = px + oy1, a3 = a2 + ox1; dec(a[px], a[a2]); const i0 = l, i2 = h; dec(a[a1], a[a3]); const i1 = l, i3 = h; dec(i0, i1); a[px] = l; a[a1] = h; dec(i2, i3); a[a2] = l; a[a3] = h; }
      if (nx & p) { const a2 = px + oy1; dec(a[px], a[a2]); a[px] = l; a[a2] = h; }
    }
    if (ny & p) { const ex = py + ox * (nx - p2); for (let px = py; px <= ex; px += ox2) { const a1 = px + ox1; dec(a[px], a[a1]); a[px] = l; a[a1] = h; } }
  }
}

function piz(b: Bytes, lanes: Lane[], raw: number) {
  const lo = b[0] | b[1] << 8, hi = b[2] | b[3] << 8, map = new Uint8Array(8192); let p = 4; if (hi >= 8192) throw new Error('bad map'); if (lo <= hi) { map.set(b.subarray(p, p + hi - lo + 1), lo); p += hi - lo + 1; }
  const lut = new Uint16Array(65536); let k = 0; for (let i = 0; i < 65536; i++) if (!i || map[i >> 3] & 1 << (i & 7)) lut[k++] = i; const mx = k - 1;
  const n = new DataView(b.buffer, b.byteOffset + p, 4).getUint32(0, true), s = huffman(b.subarray(p + 4, p + 4 + n), raw / 2), out = new Uint8Array(raw), bytes = new Uint8Array(s.buffer);
  let at = 0; for (const c of lanes) { const z = c.size / 2, ny = c.rows.length; for (let j = 0; j < z; j++) wavelet(s, at + j, c.w, z, ny, c.w * z, mx); at += c.w * z * ny; }
  for (let i = 0; i < s.length; i++) s[i] = lut[s[i]];
  at = 0; for (const c of lanes) for (const r of c.rows) { out.set(bytes.subarray(at, at + c.w * c.size), r); at += c.w * c.size; }
  return out;
}

function pxr24(b: Bytes, lanes: Lane[], raw: number, lines: number, on: (c: Lane, y: number) => number) {
  let n = 0; for (const c of lanes) n += c.w * c.rows.length * (c.type === 1 ? 2 : c.type === 2 ? 3 : 4); const s = zlib(b, n), out = new Uint8Array(raw), v = new DataView(out.buffer); let p = 0;
  for (let y = 0; y < lines; y++) for (const c of lanes) {
    const o = on(c, y), w = c.w; if (o < 0) continue; let q = 0;
    if (c.type === 1) { for (let x = 0; x < w; x++) { q += s[p + x] << 8 | s[p + w + x]; v.setUint16(o + x * 2, q, true); } p += w * 2; }
    else if (c.type === 2) { for (let x = 0; x < w; x++) { q = q + (s[p + x] << 24 | s[p + w + x] << 16 | s[p + 2 * w + x] << 8) | 0; v.setInt32(o + x * 4, q, true); } p += w * 3; }
    else { for (let x = 0; x < w; x++) { q = q + (s[p + x] << 24 | s[p + w + x] << 16 | s[p + 2 * w + x] << 8 | s[p + 3 * w + x]) | 0; v.setInt32(o + x * 4, q, true); } p += w * 4; }
  }
  return out;
}

let logs: Uint16Array | undefined;
function b44(b: Bytes, lanes: Lane[], raw: number) {
  const out = new Uint8Array(raw), v = new DataView(out.buffer), t = new Uint16Array(16); let p = 0;
  for (const c of lanes) {
    if (c.type !== 1) { for (const r of c.rows) { out.set(b.subarray(p, p + c.w * c.size), r); p += c.w * c.size; } continue; }
    for (let y = 0; y < c.rows.length; y += 4) for (let x = 0; x < c.w; x += 4) {
      if (p + 3 > b.length) return out; const s0 = b[p] << 8 | b[p + 1];
      if (b[p + 2] >= 52) { t.fill(s0); p += 3; }
      else {
        const sh = b[p + 2] >> 2, bias = 0x20 << sh, d = (k: number) => { const bit = 22 + k * 6, i = p + (bit >> 3); return ((b[i] << 8 | b[i + 1]) >> 10 - (bit & 7) & 63) * (1 << sh) - bias; };
        t[0] = s0; t[4] = s0 + d(0); t[8] = t[4] + d(1); t[12] = t[8] + d(2); for (let k = 0; k < 12; k++) { const row = k & 3, col = k >> 2; t[row * 4 + col + 1] = t[row * 4 + col] + d(3 + k); } p += 14;
      }
      for (let j = 0; j < 4 && y + j < c.rows.length; j++) for (let i = 0; i < 4 && x + i < c.w; i++) { const q = t[j * 4 + i]; let h = q & 0x8000 ? q & 0x7fff : ~q & 0xffff; if (c.linear) h = (logs ??= logTable())[h]; v.setUint16(c.rows[y + j] + (x + i) * 2, h, true); }
    }
  }
  return out;
}
const logTable = () => { const t = new Uint16Array(65536); for (let i = 1; i < 0x7c00; i++) t[i] = toHalf(8 * Math.log(fromHalf(i))); return t; };

// DWA: a JPEG-like transform on perceptual values for colour, run lengths for alpha, plain zlib for the rest.
const ZIG = [0, 1, 5, 6, 14, 15, 27, 28, 2, 4, 7, 13, 16, 26, 29, 42, 3, 8, 12, 17, 25, 30, 41, 43, 9, 11, 18, 24, 31, 40, 44, 53, 10, 19, 23, 32, 39, 45, 52, 54, 20, 22, 33, 38, 46, 51, 55, 60, 21, 34, 37, 47, 50, 56, 59, 61, 35, 36, 48, 49, 57, 58, 62, 63];
const [Ca, Cb, Cc, Cd, Ce, Cf, Cg] = [4, 1, 2, 3, 5, 6, 7].map(k => .5 * Math.cos(k * 3.14159 / 16));
function idct(d: Float32Array) {
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 8; i++) {
    const s = pass ? 8 : 1, o = pass ? i : i * 8, d0 = d[o], d1 = d[o + s], d2 = d[o + 2 * s], d3 = d[o + 3 * s], d4 = d[o + 4 * s], d5 = d[o + 5 * s], d6 = d[o + 6 * s], d7 = d[o + 7 * s];
    const b0 = Cb * d1 + Cd * d3 + Ce * d5 + Cg * d7, b1 = Cd * d1 - Cg * d3 - Cb * d5 - Ce * d7, b2 = Ce * d1 - Cb * d3 + Cg * d5 + Cd * d7, b3 = Cg * d1 - Ce * d3 + Cd * d5 - Cb * d7;
    const t0 = Ca * (d0 + d4), t3 = Ca * (d0 - d4), t1 = Cc * d2 + Cf * d6, t2 = Cf * d2 - Cc * d6, g0 = t0 + t1, g1 = t3 + t2, g2 = t3 - t2, g3 = t0 - t1;
    d[o] = g0 + b0; d[o + s] = g1 + b1; d[o + 2 * s] = g2 + b2; d[o + 3 * s] = g3 + b3; d[o + 4 * s] = g3 - b3; d[o + 5 * s] = g2 - b2; d[o + 6 * s] = g1 - b1; d[o + 7 * s] = g0 - b0;
  }
}
let linear: Uint16Array | undefined;
const lin = () => { if (!linear) { linear = new Uint16Array(65536); const base = Math.exp(2.2); for (let i = 1; i < 65536; i++) { if ((i & 0x7c00) === 0x7c00) continue; const f = fromHalf(i), a = Math.abs(f), v = a <= 1 ? a ** 2.2 : base ** (a - 1); linear[i] = toHalf(f < 0 ? -v : v); } } return linear; };
type Rule = { name: string; csc: number; how: number; type: number; any: boolean };
const OLD: Rule[] = ([['r', 0, 1], ['red', 0, 1], ['g', 1, 1], ['grn', 1, 1], ['green', 1, 1], ['b', 2, 1], ['blu', 2, 1], ['blue', 2, 1], ['y', -1, 1], ['by', -1, 1], ['ry', -1, 1], ['a', -1, 2]] as [string, number, number][]).flatMap(([name, csc, how]) => (how === 2 ? [0, 1, 2] : [1, 2]).map(type => ({ name, csc, how, type, any: true })));

function dwa(b: Bytes, lanes: Lane[], raw: number) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), H = Array.from({ length: 11 }, (_, i) => Number(v.getBigUint64(i * 8, true))), [version, unkRaw, unkZ, acZ, dcZ, rleZ, rleMid, rleRaw, acN, dcN, acHow] = H; let p = 88, rules = OLD;
  if (unkRaw > raw || rleRaw > raw || rleMid > raw * 2 || acN > raw * 2 || dcN > raw) throw new Error('bad sizes');
  if (version >= 2) { const end = p + v.getUint16(p, true); p += 2; rules = []; while (p < end) { let name = ''; while (b[p]) name += String.fromCharCode(b[p++]); p++; const k = b[p++]; rules.push({ name, csc: (k >> 4) - 1, how: k >> 2 & 3, any: !!(k & 1), type: b[p++] }); } p = end; }
  const part = (n: number) => { const s = b.subarray(p, p + n); p += n; return s; }, unkS = part(unkZ), acS = part(acZ), dcS = part(dcZ), rleS = part(rleZ);
  const unk = unkRaw ? zlib(unkS, unkRaw) : new Uint8Array(), ac = !acN ? new Uint16Array() : acHow === 0 ? huffman(acS, acN) : new Uint16Array(zlib(acS, acN * 2).slice().buffer), dc = dcN ? new Uint16Array(weave(zlib(dcS, dcN * 2)).buffer) : new Uint16Array(), rle = rleRaw ? unrle(zlib(rleS, rleMid), rleRaw) : new Uint8Array();
  const out = new Uint8Array(raw), ov = new DataView(out.buffer), hv = halves(), toLin = lin(), how = new Map<Lane, number>(), sets = new Map<string, Lane[]>();
  for (const c of lanes) { const d = c.name.lastIndexOf('.'), tail = c.name.slice(d + 1), r = rules.find(r => r.type === c.type && (r.any ? r.name.toLowerCase() === tail.toLowerCase() : r.name === tail)); how.set(c, r?.how ?? 0); if (r && r.csc >= 0) { const k = c.name.slice(0, d + 1), s = sets.get(k) ?? []; s[r.csc] = c; sets.set(k, s); } }
  let acAt = 0, dcAt = 0; const zz = new Uint16Array(64);
  const lossy = (set: Lane[]) => {
    const w = set[0].w, h = set[0].rows.length, bw = Math.ceil(w / 8), bh = Math.ceil(h / 8), N = set.length, blk = set.map(() => new Float32Array(64)), d0 = set.map((_, i) => dcAt + i * bw * bh); dcAt += N * bw * bh; let k = 0;
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++, k++) {
      for (let c = 0; c < N; c++) { zz.fill(0); zz[0] = dc[d0[c] + k]; let i = 1; while (i < 64) { if (acAt >= ac.length) break; const a = ac[acAt++]; if (a === 0xff00) break; if (a >> 8 === 0xff) i += a & 255; else zz[i++] = a; } const d = blk[c]; for (let j = 0; j < 64; j++) d[j] = hv[zz[ZIG[j]]]; idct(d); }
      if (N === 3) { const [Y, B, R] = blk; for (let j = 0; j < 64; j++) { const y = Y[j], cb = B[j], cr = R[j]; Y[j] = y + 1.5747 * cr; B[j] = y - .1873 * cb - .4682 * cr; R[j] = y + 1.8556 * cb; } }
      for (let c = 0; c < N; c++) { const L = set[c], d = blk[c]; for (let y = 0; y < 8 && by * 8 + y < h; y++) { const o = L.rows[by * 8 + y]; for (let x = 0; x < 8 && bx * 8 + x < w; x++) { let q = toHalf(d[y * 8 + x]); if (!(N === 1 && L.linear)) q = toLin[q]; if (L.type === 1) ov.setUint16(o + (bx * 8 + x) * 2, q, true); else ov.setFloat32(o + (bx * 8 + x) * 4, hv[q], true); } } }
    }
  };
  const done = new Set<Lane>(); for (const k of [...sets.keys()].sort()) { const s = sets.get(k)!; if (s[0] && s[1] && s[2] && s.every(c => c.w === s[0].w && c.rows.length === s[0].rows.length)) { lossy(s); s.forEach(c => done.add(c)); } }
  let ua = 0, ra = 0;
  for (const c of lanes) {
    if (done.has(c)) continue; const n = c.w * c.rows.length, k = how.get(c);
    if (k === 1) lossy([c]);
    else if (k === 2) { let i = ra; for (const o of c.rows) for (let x = 0; x < c.w; x++, i++) for (let z = 0; z < c.size; z++) out[o + x * c.size + z] = rle[i + z * n]; ra += n * c.size; }
    else for (const o of c.rows) { out.set(unk.subarray(ua, ua + c.w * c.size), o); ua += c.w * c.size; }
  }
  return out;
}

/** on(lane, line) says where a line of a lane starts, or -1 when the lane skips that line. */
export function unpack(how: number, b: Bytes, raw: number, lanes: Lane[], lines: number, on: (c: Lane, y: number) => number): Bytes {
  if (b.length >= raw || how === 0) return b;
  switch (how) {
    case 1: return weave(unrle(b, raw)); case 2: case 3: return weave(zlib(b, raw)); case 4: return piz(b, lanes, raw); case 5: return pxr24(b, lanes, raw, lines, on);
    case 6: case 7: return b44(b, lanes, raw); case 8: case 9: return dwa(b, lanes, raw);
  }
  throw new Error('packed in a way that is not read yet');
}
