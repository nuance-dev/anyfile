// Ways in which these files pack their numbers. Everything here is given the size to expect and never writes past it.
import type { Bytes } from '../../core/types.ts';
let fflate: typeof import('fflate'), fzstd: typeof import('fzstd');
export async function ready() { fflate ??= await import('fflate'); fzstd ??= await import('fzstd'); }
const fit = (b: Uint8Array, n?: number) => n !== undefined && b.length > n ? b.subarray(0, n) : b;
export const zlib = (b: Bytes, n?: number): Uint8Array => fit(fflate.unzlibSync(b as Uint8Array, n ? { out: new Uint8Array(n) } : undefined), n);
export const gunzip = (b: Bytes, n?: number): Uint8Array => fit(fflate.gunzipSync(b as Uint8Array, n ? { out: new Uint8Array(n) } : undefined), n);
export const deflated = (b: Bytes, n?: number): Uint8Array => fit(fflate.inflateSync(b as Uint8Array, n ? { out: new Uint8Array(n) } : undefined), n);
export const zstd = (b: Bytes, n?: number): Uint8Array => fit(fzstd.decompress(b as Uint8Array, n ? new Uint8Array(n) : undefined), n);

export function unshuffle(b: Bytes, w: number): Uint8Array { if (w < 2) return b.slice(); const n = Math.floor(b.length / w), o = new Uint8Array(b.length); for (let j = 0; j < w; j++) for (let i = 0, p = j * n; i < n; i++) o[i * w + j] = b[p + i]; o.set(b.subarray(n * w), n * w); return o; }
export function unbitshuffle(b: Bytes, w: number): Uint8Array {
  const n = Math.floor(b.length / w) & ~7, o = new Uint8Array(b.length), row = n / 8; for (let j = 0; j < w; j++) for (let k = 0; k < 8; k++) { const p = (j * 8 + k) * row; for (let i = 0; i < row; i++) { const c = b[p + i]; if (c) for (let m = 0; m < 8; m++) if (c >> m & 1) o[(i * 8 + m) * w + j] |= 1 << k; } } o.set(b.subarray(n * w), n * w); return o;
}
export function lz4(b: Bytes, n: number): Uint8Array {
  const o = new Uint8Array(n); let i = 0, p = 0;
  while (i < b.length && p < n) { const t = b[i++]; let l = t >> 4; if (l === 15) { let c; do { c = b[i++]; l += c; } while (c === 255); } if (i + l > b.length || p + l > n) throw new Error('damaged data'); o.set(b.subarray(i, i + l), p); p += l; i += l; if (i >= b.length || p >= n) break; const d = b[i] | b[i + 1] << 8; i += 2; let m = (t & 15) + 4; if (m === 19) { let c; do { c = b[i++]; m += c; } while (c === 255); } if (!d || d > p || p + m > n) throw new Error('damaged data'); for (let s = p - d; m--;) o[p++] = o[s++]; }
  return o.subarray(0, p);
}
export function lzf(b: Bytes, n: number): Uint8Array {
  const o = new Uint8Array(n); let i = 0, p = 0;
  while (i < b.length) { const c = b[i++]; if (c < 32) { const l = c + 1; if (p + l > n || i + l > b.length) throw new Error('damaged data'); o.set(b.subarray(i, i + l), p); p += l; i += l; } else { let l = c >> 5; if (l === 7) l += b[i++]; const s = p - ((c & 31) << 8) - b[i++] - 1; l += 2; if (s < 0 || p + l > n) throw new Error('damaged data'); for (let k = 0; k < l; k++) o[p++] = o[s + k]; } }
  return o.subarray(0, p);
}
/** The FastLZ inside old Blosc files. */
function fastlz(b: Bytes, n: number): Uint8Array {
  const o = new Uint8Array(n), two = b[0] >> 5 === 1; let i = 0, p = 0, c = b[i++] & 31;
  for (;;) {
    if (c >= 32) { let l = (c >> 5) - 1, d = (c & 31) << 8; if (l === 6) { if (two) { let x; do { x = b[i++]; l += x; } while (x === 255); } else l += b[i++]; } const x = b[i++]; d += x; if (two && x === 255 && (c & 31) === 31) { d = (b[i++] << 8) + b[i++] + 8191; } l += 3; let s = p - d - 1; if (s < 0 || p + l > n) throw new Error('damaged data'); while (l--) o[p++] = o[s++]; }
    else { const l = c + 1; if (p + l > n || i + l > b.length) throw new Error('damaged data'); o.set(b.subarray(i, i + l), p); p += l; i += l; }
    if (i >= b.length) break; c = b[i++];
  }
  return o.subarray(0, p);
}
export function blosc(b: Bytes): Uint8Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), flags = b[2], w = b[3], n = v.getUint32(4, true), bs = v.getUint32(8, true), all = v.getUint32(12, true); if (n > 1e9 || all > b.length || !bs) throw new Error('damaged data'); if (b[0] > 2) throw new Error('A newer Blosc than this can read.');
  if (flags & 2) return b.slice(16, 16 + n); const codec = flags >> 5, out = new Uint8Array(n), blocks = Math.ceil(n / bs), one = (x: Bytes, m: number) => codec === 0 ? fastlz(x, m) : codec === 1 ? lz4(x, m) : codec === 3 ? zlib(x, m) : codec === 4 ? zstd(x, m) : (() => { throw new Error('An unusual packing.'); })();
  for (let k = 0; k < blocks; k++) {
    const size = Math.min(bs, n - k * bs), tail = size < bs, split = !(flags & 16) && w <= 16 && w > 0 && Math.floor(bs / w) >= 128 && !tail ? w : 1, part = Math.floor(size / split); let p = v.getUint32(16 + 4 * k, true), t = new Uint8Array(size), at = 0;
    for (let s = 0; s < split; s++) { const c = v.getInt32(p, true); p += 4; if (c < 0 || p + c > b.length) throw new Error('damaged data'); t.set(c === part ? b.subarray(p, p + c) : one(b.subarray(p, p + c), part), at); at += part; p += c; }
    if (flags & 1 && w > 1) t = unshuffle(t, w) as typeof t; else if (flags & 4) { const k8 = Math.floor(size / w) % 8; if (!k8) t.set(unbitshuffle(t.subarray(0, size - size % w), w)); } out.set(t, k * bs);
  }
  return out;
}
export function bunzip2(b: Bytes, max = 6e8): Uint8Array {
  let p = 32, out = new Uint8Array(Math.min(max, b.length * 4 + 1024)), n = 0; if (b[0] !== 66 || b[1] !== 90) throw new Error('damaged data'); const size = (b[3] - 48) * 1e5;
  const bit = () => { if (p >> 3 >= b.length) throw new Error('damaged data'); const r = b[p >> 3] >> (7 - (p & 7)) & 1; p++; return r; }, bits = (k: number) => { let r = 0; while (k--) r = r * 2 + bit(); return r; };
  const push = (c: number, k: number) => { while (n + k > out.length) { if (out.length >= max) throw new Error('too large'); const o = new Uint8Array(Math.min(max, out.length * 2)); o.set(out); out = o; } out.fill(c, n, n += k); };
  for (;;) {
    const mark = bits(24) * 2 ** 24 + bits(24); if (mark === 0x177245385090) break; if (mark !== 0x314159265359) throw new Error('damaged data'); bits(32); bit(); const orig = bits(24), use: number[] = [], m = bits(16); for (let i = 0; i < 16; i++) if (m >> (15 - i) & 1) { const s = bits(16); for (let j = 0; j < 16; j++) if (s >> (15 - j) & 1) use.push(i * 16 + j); }
    const groups = bits(3), sels = bits(15), mtf = Array.from({ length: groups }, (_, i) => i), sel: number[] = []; for (let i = 0; i < sels; i++) { let j = 0; while (bit()) if (++j >= groups) throw new Error('damaged data'); const [x] = mtf.splice(j, 1); mtf.unshift(x); sel.push(x); }
    const N = use.length + 2, tabs = Array.from({ length: groups }, () => { let l = bits(5); const L: number[] = []; for (let i = 0; i < N; i++) { while (bit()) { l += bit() ? -1 : 1; if (l < 1 || l > 20) throw new Error('damaged data'); } L.push(l); } const perm: number[] = [], cnt = new Array(22).fill(0); for (let k = 1; k <= 20; k++) for (let i = 0; i < N; i++) if (L[i] === k) { perm.push(i); cnt[k]++; } return { perm, cnt }; });
    const sym = (t: typeof tabs[0]) => { let code = 0, first = 0, at = 0; for (let k = 1; k <= 20; k++) { code = code * 2 + bit(); const c = t.cnt[k]; if (code - first < c) return t.perm[at + code - first]; at += c; first = (first + c) * 2; } throw new Error('damaged data'); };
    const tt = new Uint32Array(size), cs = new Int32Array(257); let c = 0, g = 0, left = 0, run = 0, step = 1; let T = tabs[0]; const put = (k: number, x: number) => { if (c + k > size) throw new Error('damaged data'); while (k--) { tt[c++] = x; cs[x + 1]++; } };
    for (;;) { if (!left) { T = tabs[sel[g++]]; if (!T) throw new Error('damaged data'); left = 50; } left--; const s = sym(T); if (s < 2) { run += step << s; step *= 2; continue; } if (run) { put(run, use[0]); run = 0; } step = 1; if (s === N - 1) break; const [x] = use.splice(s - 1, 1); use.unshift(x); put(1, x); }
    for (let i = 0; i < 256; i++) cs[i + 1] += cs[i]; for (let i = 0; i < c; i++) tt[cs[tt[i] & 255]++] |= i << 8; if (orig >= c) throw new Error('damaged data');
    let q = tt[orig] >>> 8, same = 0, last = -1; for (let i = 0; i < c; i++) { const e = tt[q], x = e & 255; q = e >>> 8; if (same === 4) { push(last, x); same = 0; last = -1; } else { push(x, 1); if (x === last) same++; else { same = 1; last = x; } } }
  }
  return out.subarray(0, n);
}
