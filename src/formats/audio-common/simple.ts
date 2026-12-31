// The small codecs inside WAV, AIFF and CAF files, and Apple Lossless.
import type { Bytes } from '../../core/types.ts';
import { Sink, wav, type Sound } from './sound.ts';

const s8 = (v: number) => v << 24 >> 24, s16 = (v: number) => v << 16 >> 16, clip = (v: number) => v > 32767 ? 32767 : v < -32768 ? -32768 : v;

/** Samples as they lie in the file: size in bytes, byte order, sign, fractions. Whole numbers stay whole. */
export function pcm(d: Bytes, rate: number, ch: number, size: number, o: { be?: boolean; float?: boolean; unsigned?: boolean } = {}): Sound {
  const validSize = o.float ? size === 4 || size === 8 : [1, 2, 3, 4, 8].includes(size);
  if (!Number.isInteger(ch) || ch < 1 || ch > 256 || !(rate > 0 && rate <= 6144000) || !validSize) throw new Error('The sound is not described');
  d = d.subarray(0, Math.floor(d.length / (size * ch)) * size * ch); if (!d.length) throw new Error('No sound in this file');
  const plain = ch <= 8 && rate >= 8000 && rate <= 192000 && size <= 4;
  if (plain) {
    let x = d; if (o.be && size > 1) { x = new Uint8Array(d.length); for (let i = 0; i < d.length; i += size) for (let j = 0; j < size; j++) x[i + j] = d[i + size - 1 - j]; } if (size === 1 && !o.unsigned) { x = new Uint8Array(d.length); for (let i = 0; i < d.length; i++) x[i] = d[i] ^ 128; }
    return wav([x], rate, ch, size * 8, o.float ? 3 : 1);
  }
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength), le = !o.be, at = (p: number) => o.float ? size === 8 ? v.getFloat64(p, le) : v.getFloat32(p, le) : size === 1 ? (o.unsigned ? d[p] - 128 : s8(d[p])) / 128 : size === 2 ? v.getInt16(p, le) / 32768 : size === 3 ? (le ? (d[p] << 8 | d[p + 1] << 16 | d[p + 2] << 24) : (d[p + 2] << 8 | d[p + 1] << 16 | d[p] << 24)) / 2147483648 : size === 4 ? v.getInt32(p, le) / 2147483648 : Number(v.getBigInt64(p, le)) / 2 ** 63;
  const n = d.length / size / ch, sink = new Sink(rate); for (let i = 0; i < n; i += 65536) { const m = Math.min(65536, n - i); if (!sink.push(Array.from({ length: ch }, (_, c) => { const f = new Float32Array(m); for (let k = 0; k < m; k++) f[k] = at(((i + k) * ch + c) * size); return f; }))) break; } return sink.sound();
}

const short = (x: Int16Array, rate: number, ch: number) => { const b = new Uint8Array(x.buffer, x.byteOffset, x.byteLength); return pcm(b, rate, ch, 2); };
/** Telephone companding, A-law or mu-law. */
export function law(d: Bytes, rate: number, ch: number, a: boolean): Sound {
  const T = Int16Array.from({ length: 256 }, (_, i) => { if (a) { const v = i ^ 0x55, e = v >> 4 & 7, m = (v & 15) << 4, t = e ? m + 0x108 << e - 1 : m + 8; return v & 128 ? t : -t; } const v = ~i & 255, t = ((v & 15) << 3) + 0x84 << (v >> 4 & 7); return v & 128 ? 0x84 - t : t - 0x84; });
  return short(Int16Array.from(d, v => T[v]), rate, ch);
}

const STEP = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767], TURN = [-1, -1, -1, -1, 2, 4, 6, 8];
class Ima { p = 0; i = 0; next(n: number) { const s = STEP[this.i]; let d = s >> 3; if (n & 1) d += s >> 2; if (n & 2) d += s >> 1; if (n & 4) d += s; this.p = clip(this.p + (n & 8 ? -d : d)); this.i = Math.max(0, Math.min(88, this.i + TURN[n & 7])); return this.p; } }
/** Whole blocks. A last one that is cut short is filled up; left says by how many bytes. */
const rows = (d: Bytes, block: number, head: number) => { const n = Math.floor(d.length / block), r = d.length - n * block; if (r <= head) return { x: d, blocks: n, left: 0 }; const x = new Uint8Array((n + 1) * block); x.set(d); return { x, blocks: n + 1, left: block - r }; };
/** IMA ADPCM in WAV blocks: a header for each channel, then eight samples of one channel after the other. */
export function imaWav(d: Bytes, rate: number, ch: number, block: number): Sound {
  if (block < 4 * ch + 4 * ch || ch > 8) throw new Error('Damaged sound'); const groups = Math.floor((block - 4 * ch) / (4 * ch)), per = groups * 8 + 1, { x, blocks, left } = rows(d, block, 4 * ch), out = new Int16Array(blocks * per * ch), st = Array.from({ length: ch }, () => new Ima()); d = x; let w = 0;
  for (let b = 0; b < blocks; b++, w += per * ch) { let o = b * block; for (let c = 0; c < ch; c++, o += 4) { st[c].p = s16(d[o] | d[o + 1] << 8); st[c].i = Math.min(88, d[o + 2]); out[w + c] = st[c].p; } for (let g = 0; g < groups; g++) for (let c = 0; c < ch; c++) for (let k = 0; k < 4; k++, o++) { const at = w + (1 + g * 8 + k * 2) * ch + c; out[at] = st[c].next(d[o] & 15); out[at + ch] = st[c].next(d[o] >> 4); } }
  return short(out.subarray(0, out.length - Math.min(groups, Math.ceil(left / 4 / ch)) * 8 * ch), rate, ch);
}
/** IMA ADPCM the QuickTime way: 34 bytes hold 64 samples of one channel. */
export function imaApple(d: Bytes, rate: number, ch: number): Sound {
  const packs = Math.floor(d.length / 34 / ch), out = new Int16Array(packs * 64 * ch), st = Array.from({ length: ch }, () => new Ima());
  for (let k = 0; k < packs; k++) for (let c = 0; c < ch; c++) { let o = (k * ch + c) * 34; const h = d[o] << 8 | d[o + 1], p = s16(h & 0xff80), i = Math.min(88, h & 127), s = st[c]; if (s.i !== i || Math.abs(s.p - p) > 127) { s.p = p; s.i = i; } o += 2; for (let n = 0; n < 32; n++, o++) { const at = (k * 64 + n * 2) * ch + c; out[at] = s.next(d[o] & 15); out[at + ch] = s.next(d[o] >> 4); } }
  return short(out, rate, ch);
}
const ADAPT = [230, 230, 230, 230, 307, 409, 512, 614, 768, 614, 512, 409, 307, 230, 230, 230], MS = [256, 0, 512, -256, 0, 0, 192, 64, 240, 0, 460, -208, 392, -232];
export function msWav(d: Bytes, rate: number, ch: number, block: number, extra: Bytes): Sound {
  if (block < 7 * ch + 1 || ch > 2) throw new Error('Damaged sound'); const co = MS.slice(), n = Math.min(64, extra[2] | extra[3] << 8); for (let i = 0; i < n * 2 && 4 + i * 2 + 1 < extra.length; i++) co[i] = s16(extra[4 + i * 2] | extra[5 + i * 2] << 8);
  const per = 2 + Math.floor((block - 7 * ch) * 2 / ch), { x, blocks, left } = rows(d, block, 7 * ch), out = new Int16Array(blocks * per * ch); d = x; let w = 0;
  for (let b = 0; b < blocks; b++) {
    let o = b * block; const g = (p: number) => s16(d[p] | d[p + 1] << 8), st = Array.from({ length: ch }, (_, c) => ({ k: d[o + c], q: g(o + ch + c * 2), a: g(o + ch * 3 + c * 2), z: g(o + ch * 5 + c * 2) })); o += 7 * ch; for (const s of st) out[w++] = s.z; for (const s of st) out[w++] = s.a; let c = 0;
    const step = (v: number) => { const s = st[c], x = clip((s.a * (co[s.k * 2] ?? 0) + s.z * (co[s.k * 2 + 1] ?? 0) >> 8) + (v > 7 ? v - 16 : v) * s.q); s.z = s.a; s.a = x; s.q = Math.max(16, ADAPT[v] * s.q >> 8); out[w++] = x; c = (c + 1) % ch; }; for (const e = (b + 1) * block; o < e; o++) { step(d[o] >> 4); step(d[o] & 15); }
  }
  return short(out.subarray(0, out.length - left * 2), rate, ch);
}

/** Apple Lossless, from the packets and the settings that come with them. */
export function alac(packets: Iterable<Bytes>, cookie: Bytes): { sink: Sink; bits: number } {
  let c = cookie; for (let i = 0; i < 2; i++) if (c[4] === 0x66 && c[5] === 0x72 && c[6] === 0x6d && c[7] === 0x61) c = c.subarray(12); else if (c[4] === 0x61 && c[5] === 0x6c && c[6] === 0x61 && c[7] === 0x63) c = c.subarray(12); if (c.length < 24) throw new Error('The lossless settings are missing');
  const v = new DataView(c.buffer, c.byteOffset, c.byteLength), len = v.getUint32(0), depth = c[5], PB = c[6], MB = c[7], KB = c[8], chans = c[9], rate = v.getUint32(20); if (!len || len > 65536 || ![16, 20, 24, 32].includes(depth) || !chans || chans > 8 || !rate) throw new Error('Damaged lossless settings');
  const sink = new Sink(rate), scale = 1 / 2 ** (depth - 1), u = new Int32Array(len), w = new Int32Array(len), tmp = new Int32Array(len), low = new Uint16Array(len * 2);
  const ORDER = [[], [0], [0, 1], [2, 0, 1], [2, 0, 1, 3], [2, 0, 1, 3, 4], [2, 0, 1, 4, 5, 3], [2, 0, 1, 4, 5, 6, 3], [2, 6, 7, 0, 1, 4, 5, 3]][chans];
  let b: Bytes = c, pos = 0; const end = () => b.length * 8;
  const word = () => { const p = pos >> 3; return ((b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) << (pos & 7) | (b[p + 4] ?? 0) >> 8 - (pos & 7)) >>> 0; };
  const peek = (n: number) => n ? word() >>> 32 - n : 0, get = (n: number) => { const r = peek(n); pos += n; return r; }, sget = (n: number) => { const r = word() | 0; pos += n; return r >> 32 - n; }, ones = (max: number) => { const n = Math.min(max, Math.clz32(~word())); pos += n; return n; };
  const rice = (out: Int32Array, n: number, size: number, pb: number) => {
    let mb = MB, zero = 0, i = 0; const wb = 2 ** KB - 1;
    while (i < n) {
      if (pos > end()) throw new RangeError('cut short'); let k = Math.min(KB, 31 - Math.clz32((mb >> 9) + 3)), pre = ones(9), x: number; if (pre === 9) x = get(size); else { pos++; if (k === 1) x = pre; else { const t = peek(k); x = pre * (2 ** k - 1); if (t >= 2) { x += t - 1; pos += k; } else pos += k - 1; } }
      const y = x + zero; out[i++] = y & 1 ? -Math.floor((y + 1) / 2) : Math.floor((y + 1) / 2); mb = x > 65535 ? 65535 : pb * y + mb - Math.floor(pb * mb / 512); zero = 0;
      if (mb * 4 < 512 && i < n) { zero = 1; k = Math.clz32(mb) - 24 + (mb + 16 >> 6); const m = 2 ** k - 1 & wb; pre = ones(9); let r: number; if (pre === 9) r = get(16); else { pos++; const t = peek(k); r = pre * m; if (t >= 2) { r += t - 1; pos += k; } else pos += k - 1; } if (i + r > n) throw new RangeError('damaged'); out.fill(0, i, i + r); i += r; if (r >= 65535) zero = 0; mb = 0; }
    }
  };
  const predict = (src: Int32Array, out: Int32Array, n: number, co: Int16Array, order: number, size: number, shift: number) => {
    const s = 32 - size, half = shift ? 1 << shift - 1 : 0; out[0] = src[0]; if (!order) { for (let i = 1; i < n; i++) out[i] = src[i]; return; } if (order === 31) { for (let i = 1; i < n; i++) out[i] = out[i - 1] + src[i] << s >> s; return; }
    for (let i = 1; i <= order && i < n; i++) out[i] = out[i - 1] + src[i] << s >> s;
    for (let i = order + 1; i < n; i++) { const top = out[i - order - 1]; let sum = 0, e = src[i]; for (let k = 0; k < order; k++) sum = sum + Math.imul(co[k], out[i - 1 - k] - top) | 0; out[i] = e + top + (sum + half >> shift) << s >> s; if (e) { const g = e > 0 ? 1 : -1; for (let k = order - 1; k >= 0; k--) { const d = top - out[i - 1 - k], q = Math.sign(d) * g; co[k] -= q; e -= (order - k) * (q * d >> shift); if (g > 0 ? e <= 0 : e >= 0) break; } } }
  };
  for (const p of packets) {
    if (p.length < 4) continue; b = p; pos = 0; const out = Array.from({ length: chans }, () => new Float32Array(len)); let done = 0, n = len;
    try {
      while (done < chans && pos + 3 <= end()) {
        const tag = get(3); if (tag === 7) break; if (tag === 4) { pos += 4; const al = get(1); let k = get(8); if (k === 255) k += get(8); if (al) pos = pos + 7 & ~7; pos += k * 8; continue; } if (tag === 6) { let k = get(4); if (k === 15) k += get(8) - 1; pos += k * 8; continue; } if (tag === 2 || tag === 5) throw new Error('unknown part');
        pos += 16; const two = tag === 1, part = get(1), shift = get(2) * 8, raw = get(1); n = part ? get(32) : len; if (n > len || !n) throw new Error('damaged'); const size = depth - shift + (two ? 1 : 0); let mix = 0, res = 0;
        if (raw) { for (let i = 0; i < n; i++) { u[i] = sget(depth); if (two) w[i] = sget(depth); } }
        else {
          mix = get(8); res = sget(8); const sides = (two ? [u, w] : [u]).map(o => { const mode = get(4), den = get(4), pf = get(3), order = get(5); return { o, mode, den, pf, order, co: Int16Array.from({ length: order }, () => sget(16)) }; });
          const lowAt = pos; if (shift) pos += shift * n * sides.length; for (const s of sides) { rice(tmp, n, size, PB * s.pf >> 2); if (s.mode) predict(tmp, tmp, n, s.co, 31, size, 0); predict(tmp, s.o, n, s.co, s.order, size, s.den); }
          if (two && res) for (let i = 0; i < n; i++) { const l = u[i] + w[i] - (Math.imul(res, w[i]) >> mix); w[i] = l - w[i]; u[i] = l; }
          if (shift) { const back = pos; pos = lowAt; const m = sides.length; for (let i = 0; i < n * m; i++) low[i] = get(shift); pos = back; const f = 2 ** shift; for (let i = 0; i < n; i++) { u[i] = u[i] * f + low[i * m]; if (two) w[i] = w[i] * f + low[i * m + 1]; } }
        }
        const L = out[ORDER[done]], R = two ? out[ORDER[done + 1]] : undefined; for (let i = 0; i < n; i++) { L[i] = u[i] * scale; if (R) R[i] = w[i] * scale; } done += two ? 2 : 1;
      }
    } catch { if (!(n > 0 && n <= len)) n = len; /* this packet stays silent from here */ }
    if (!sink.push(out, n)) break;
  }
  return { sink, bits: depth };
}
