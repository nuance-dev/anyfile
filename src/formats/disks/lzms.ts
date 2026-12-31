import type { Bytes } from '../../core/types.ts';
const bad = (): never => { throw new Error('This part of the disk is damaged.'); };
const steps = (runs: number[], last: number) => { const base: number[] = [], extra: number[] = []; let b = 0; runs.forEach((n, o) => { while (n--) { b += 2 ** o; if (base.length) extra[base.length - 1] = o; base.push(b); } }); extra[base.length - 1] = Math.floor(Math.log2(last - base[base.length - 1])); return { base, extra }; };
const OFF = steps([9, 0, 9, 7, 10, 15, 15, 20, 20, 30, 33, 40, 42, 45, 60, 73, 80, 85, 95, 105, 6], 0x7fffffff), LEN = steps([27, 4, 6, 4, 5, 2, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 1], 0x400108ab);

/** A Huffman code that is made anew from what it has seen. */
class Live {
  f: Uint32Array; left: number; first = new Int32Array(17); start = new Int32Array(18); syms: Uint16Array; readonly n: number; readonly every: number;
  constructor(n: number, every: number) { this.n = n; this.every = every; this.f = new Uint32Array(n).fill(1); this.syms = new Uint16Array(n); this.left = every; this.make(); }
  make() {
    const n = this.n, f = this.f, by = Array.from({ length: n }, (_, i) => i).sort((a, b) => f[a] - f[b] || a - b), w = new Float64Array(2 * n), up = new Int32Array(2 * n); for (let i = 0; i < n; i++) w[i] = f[by[i]]; let i = 0, b = n, e = n;
    while (e < 2 * n - 1) { const take = () => i < n && (b === e || w[i] <= w[b]) ? i++ : b++, x = take(), y = take(); w[e] = w[x] + w[y]; up[x] = up[y] = e++; }
    // Codes longer than fifteen bits are shortened by lengthening the next shorter one.
    const num = new Int32Array(17); num[1] = 2; const depth = new Int32Array(2 * n); for (let k = 2 * n - 3; k >= n; k--) { let l = depth[k] = depth[up[k]] + 1; if (l >= 15) { l = 15; do l--; while (!num[l]); } num[l]--; num[l + 1] += 2; }
    const len = new Uint8Array(n); let p = 0; for (let l = 15; l >= 1; l--) for (let c = num[l]; c > 0; c--) len[by[p++]] = l; let c = 0, s = 0; for (let l = 1; l <= 15; l++) { c = c + num[l - 1] << 1; this.first[l] = c; this.start[l] = s; s += num[l]; } this.start[16] = s; const at = this.start.slice(); for (let k = 0; k < n; k++) this.syms[at[len[k]]++] = k;
  }
  saw(s: number) { this.f[s]++; if (!--this.left) { for (let k = 0; k < this.n; k++) this.f[k] = (this.f[k] >> 1) + 1; this.make(); this.left = this.every; } }
}
/** LZMS, the tightest packing Windows images use. It is read from both ends at once. */
export function lzms(b: Bytes, max: number): Uint8Array {
  const out = new Uint8Array(max); if (b.length < 4 || b.length & 1) bad(); let i = 4, j = b.length, word = 0, have = 0, range = 0xffffffff, code = ((b[0] | b[1] << 8) * 65536 + (b[2] | b[3] << 8)) >>> 0;
  const bit = () => { if (!have) { j -= 2; if (j < 0) bad(); word = b[j] | b[j + 1] << 8; have = 16; } return word >> --have & 1; }, bits = (n: number) => { let v = 0; while (n--) v = v * 2 + bit(); return v; }, sym = (h: Live) => { let c = 0; for (let l = 1; l <= 15; l++) { c = c << 1 | bit(); const k = c - h.first[l]; if (k >= 0 && k < h.start[l + 1] - h.start[l]) { const s = h.syms[h.start[l] + k]; h.saw(s); return s; } } return bad(); };
  class Odds { z: Uint8Array; hi: Uint32Array; lo: Uint32Array; st = 0; readonly n: number; constructor(n: number) { this.n = n; this.z = new Uint8Array(n).fill(48); this.hi = new Uint32Array(n); this.lo = new Uint32Array(n).fill(0x55555555); }
    take() { const s = this.st, p = this.z[s] || 1; if (range <= 0xffff) { range = range * 65536 >>> 0; code = (code << 16 | (i + 1 < b.length ? b[i] | b[i + 1] << 8 : 0)) >>> 0; i += 2; if (i > b.length + 8) bad(); } const bound = (range >>> 6) * Math.min(p, 63); let x = 0; if (code < bound) range = bound; else { range -= bound; code -= bound; x = 1; } this.z[s] += (this.hi[s] >>> 31) - x; this.hi[s] = this.hi[s] << 1 | this.lo[s] >>> 31; this.lo[s] = this.lo[s] << 1 | x; this.st = (s << 1 | x) & this.n - 1; return x; } }
  let slots = OFF.base.findIndex(v => v > max - 1); if (slots < 0) slots = OFF.base.length; slots = Math.max(slots, 1); const main = new Odds(16), match = new Odds(32), lz = new Odds(64), lr = [new Odds(64), new Odds(64)], dl = new Odds(64), dr = [new Odds(64), new Odds(64)], lits = new Live(256, 1024), offs = new Live(slots, 1024), lens = new Live(54, 512), doff = new Live(slots, 1024), pow = new Live(8, 512), R = [1, 2, 3, 4], D = [[0, 1], [0, 2], [0, 3], [0, 4]]; let prev = 0, o = 0;
  const num = (h: Live, t: typeof OFF) => { const s = sym(h); return t.base[s] + bits(t.extra[s]); }, pick = <T,>(q: T[], p: Odds[], skip: number): T => { const k = !p[0].take() ? 0 : !p[1].take() ? 1 : 2, v = q[k + skip]; for (let x = k + skip; x > 0; x--) q[x] = q[x - 1]; if (skip) { for (let x = k + skip; x > k; x--) void x; } return v; };
  while (o < max) {
    if (!main.take()) { out[o++] = sym(lits); prev = 0; continue; }
    if (!match.take()) { let d: number; if (!lz.take()) { d = num(offs, OFF); R[3] = R[2]; R[2] = R[1]; R[1] = R[0]; } else d = pick(R, lr, prev & 1); R[0] = d; prev = 1; let n = num(lens, LEN); if (d > o || o + n > max) bad(); while (n--) { out[o] = out[o - d]; o++; } }
    else { let v: number[]; if (!dl.take()) { const p = sym(pow); v = [p, num(doff, OFF)]; D[3] = D[2]; D[2] = D[1]; D[1] = D[0]; } else v = pick(D, dr, prev >> 1); D[0] = v; prev = 2; let n = num(lens, LEN); const s = 1 << v[0], d = v[1] * s; if (d + s > o || o + n > max) bad(); while (n--) { out[o] = out[o - d] + out[o - s] - out[o - d - s]; o++; } }
  }
  untwist(out); return out;
}
/** Programs are packed with their jumps written as places instead of distances. This turns them back. */
function untwist(b: Uint8Array) {
  const n = b.length; if (n <= 17) return; const seen = new Int32Array(65536).fill(-65536), v = new DataView(b.buffer, b.byteOffset, n); let last = -1024;
  for (let i = 1; i < n - 16;) {
    let far = 1023, k = 0; const a = b[i], c = b[i + 1], e = b[i + 2];
    if (a === 0x48) { if (c === 0x8b ? e === 5 || e === 13 : c === 0x8d && (e & 7) === 5) k = 3; } else if (a === 0x4c) { if (c === 0x8d && (e & 7) === 5) k = 3; } else if (a === 0xe8) { k = 1; far = 511; } else if (a === 0xe9) { i += 5; continue; } else if (a === 0xf0) { if (c === 0x83 && e === 5) k = 3; } else if (a === 0xff && c === 0x15) k = 2;
    if (!k) { i++; continue; } if (i - last <= far) v.setInt32(i + k, v.getInt32(i + k, true) - i, true); const t = i + v.getUint16(i + k, true) & 65535; i += k + 3; if (i - seen[t] <= 65535) last = i; seen[t] = i; i++;
  }
}
