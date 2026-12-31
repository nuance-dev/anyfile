// LZMA, LZMA2 and XZ, with the machine code filters that packages use.
import type { Bytes } from '../../core/types.ts';

const bad = () => new Error('The packed data is damaged.');
export class Lzma {
  out: Uint8Array; n = 0; base = 0; private probs = new Uint16Array(1864 + 768 * 16); private state = 0; private r0 = 0; private r1 = 0; private r2 = 0; private r3 = 0; private lc = 3; private lp = 0; private pb = 2; private max: number;
  constructor(guess: number, max: number) { this.max = max; this.out = new Uint8Array(Math.max(16, Math.min(max, guess))); }
  room(k: number) { if (this.n + k <= this.out.length) return; if (this.n + k > this.max) throw new Error('This file unpacks to more than fits in memory.'); const o = new Uint8Array(Math.min(this.max, Math.max(this.out.length * 2, this.n + k))); o.set(this.out.subarray(0, this.n)); this.out = o; }
  props(d: number) { if (d >= 225) throw bad(); this.lc = d % 9; d = d / 9 | 0; this.lp = d % 5; this.pb = d / 5 | 0; const need = 1864 + (768 << this.lc + this.lp); if (this.probs.length < need) this.probs = new Uint16Array(need); }
  reset() { this.probs.fill(1024); this.state = this.r0 = this.r1 = this.r2 = this.r3 = 0; }
  get done() { return this.out.subarray(0, this.n); }
  /** Decodes from b[from..to) until `until` bytes are out, or an end mark. Returns where reading stopped. */
  run(b: Bytes, from: number, to: number, until: number, open = false): number {
    const probs = this.probs, { lc, lp, pb, base } = this; let { state, r0, r1, r2, r3, n, out } = this, range = 0xffffffff, code = 0, q = from + 1; for (let i = 0; i < 4; i++) code = (code << 8 | b[q++]) >>> 0;
    const bit = (i: number) => { const pr = probs[i], bound = (range >>> 11) * pr; let v; if (code < bound) { range = bound; probs[i] = pr + (2048 - pr >> 5); v = 0; } else { range -= bound; code -= bound; probs[i] = pr - (pr >> 5); v = 1; } if (range < 0x1000000) { range = range * 256 >>> 0; code = (code << 8 | b[q++]) >>> 0; } return v; };
    const tree = (at: number, bits: number) => { let m = 1; for (let i = 0; i < bits; i++) m = m << 1 | bit(at + m); return m - (1 << bits); }, back = (at: number, bits: number) => { let m = 1, v = 0; for (let i = 0; i < bits; i++) { const x = bit(at + m); m = m << 1 | x; v |= x << i; } return v; };
    const direct = (bits: number) => { let v = 0; while (bits--) { range >>>= 1; const x = code >= range ? 1 : 0; if (x) code -= range; if (range < 0x1000000) { range = range * 256 >>> 0; code = (code << 8 | b[q++]) >>> 0; } v = v * 2 + x; } return v; };
    const length = (at: number, ps: number) => !bit(at) ? tree(at + 2 + ps * 8, 3) : !bit(at + 1) ? 8 + tree(at + 130 + ps * 8, 3) : 16 + tree(at + 258, 8);
    const more = (k: number) => { this.n = n; this.room(k); out = this.out; };
    while (n < until) {
      if (q > to + 5) { if (open) break; throw bad(); } if (n + 300 > out.length) more(Math.min(300, until - n)); const pos = n - base, ps = pos & (1 << pb) - 1;
      if (!bit(state * 16 + ps)) {
        const prev = pos ? out[n - 1] : 0, at = 1864 + 768 * (((pos & (1 << lp) - 1) << lc) + (prev >> 8 - lc)); let m = 1; if (state >= 7) { if (r0 >= pos) throw bad(); let mb = out[n - r0 - 1]; do { const x = mb >> 7 & 1; mb <<= 1; const y = bit(at + ((1 + x) << 8) + m); m = m << 1 | y; if (x !== y) break; } while (m < 256); } while (m < 256) m = m << 1 | bit(at + m);
        out[n++] = m; state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6; continue;
      }
      let len: number;
      if (bit(192 + state)) {
        if (!bit(204 + state)) { if (!bit(240 + state * 16 + ps)) { if (r0 >= pos) throw bad(); state = state < 7 ? 9 : 11; out[n] = out[n - r0 - 1]; n++; continue; } }
        else { let d; if (!bit(216 + state)) d = r1; else { if (!bit(228 + state)) d = r2; else { d = r3; r3 = r2; } r2 = r1; } r1 = r0; r0 = d; }
        len = length(1348, ps); state = state < 7 ? 8 : 11;
      } else {
        r3 = r2; r2 = r1; r1 = r0; len = length(832, ps); state = state < 7 ? 7 : 10; const slot = tree(432 + Math.min(len, 3) * 64, 6);
        if (slot < 4) r0 = slot; else { const k = (slot >> 1) - 1; r0 = (2 | slot & 1) * 2 ** k; r0 += slot < 14 ? back(688 + (2 | slot & 1) * (1 << k) - slot, k) : direct(k - 4) * 16 + back(816, 4); if (r0 === 0xffffffff) break; }
      }
      len += 2; if (r0 >= pos) throw bad(); if (n + len > until) { if (!open) throw bad(); len = until - n; } if (n + len > out.length) more(len); for (let i = 0; i < len; i++, n++) out[n] = out[n - r0 - 1];
    }
    Object.assign(this, { state, r0, r1, r2, r3 }); this.n = n; return q;
  }
}

/** The old .lzma file: thirteen bytes of header, then one stream. */
export function unlzma(b: Bytes, max = 1.5e9): Uint8Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), lo = v.getUint32(5, true), hi = v.getUint32(9, true), size = lo === 0xffffffff && hi === 0xffffffff ? Infinity : hi * 2 ** 32 + lo; if (size !== Infinity && size > max) throw new Error('This file unpacks to more than fits in memory.');
  const z = new Lzma(size === Infinity ? b.length * 5 : size, max); z.props(b[0]); z.reset(); z.run(b, 13, b.length, size === Infinity ? max : size, size === Infinity); return z.done;
}

function x86(d: Uint8Array) {
  // Calls and jumps were stored as absolute addresses; put the relative ones back.
  const ok = [true, true, true, false, true, false, false, false], num = [0, 1, 2, 2, 3, 3, 3, 3]; let prev = -5 >>> 0, mask = 0; const hi = (x: number) => x === 0 || x === 255;
  for (let i = 0; i + 5 <= d.length;) {
    if ((d[i] & 0xfe) !== 0xe8) { i++; continue; } const off = i - (prev | 0); prev = i; if (off > 5) mask = 0; else for (let k = 0; k < off; k++) mask = mask << 1 & 0x77;
    if (hi(d[i + 4]) && ok[mask >> 1 & 7] && (mask >>> 1) < 16) { let src = (d[i + 4] << 24 | d[i + 3] << 16 | d[i + 2] << 8 | d[i + 1]) >>> 0, dest: number; for (;;) { dest = (src - (i + 5)) >>> 0; if (!mask) break; const j = num[mask >> 1] * 8, t = dest >>> 24 - j & 255; if (!hi(t)) break; src = (dest ^ (1 << 32 - j) - 1) >>> 0; } dest &= 0x1ffffff; if (dest & 0x1000000) dest |= 0xff000000; d[i + 1] = dest; d[i + 2] = dest >> 8; d[i + 3] = dest >> 16; d[i + 4] = dest & 0x1000000 ? 255 : 0; i += 5; mask = 0; }
    else { i++; mask |= 1; if (hi(d[i + 3])) mask |= 16; }
  }
}
function arm64(d: Uint8Array) { const v = new DataView(d.buffer, d.byteOffset, d.byteLength); for (let i = 0; i + 4 <= d.length; i += 4) { const x = v.getUint32(i, true); if (x >>> 26 === 0x25) v.setUint32(i, (0x94000000 | (x - (i >>> 2)) & 0x3ffffff) >>> 0, true); else if ((x & 0x9f000000) >>> 0 === 0x90000000) { let s = x >>> 29 & 3 | x >>> 3 & 0x1ffffc; if ((s + 0x20000 & 0x1c0000) !== 0) continue; s = s - (i >>> 12) >>> 0; v.setUint32(i, (x & 0x9000001f | (s & 3) << 29 | (s & 0x3fffc) << 3 | -(s & 0x20000) & 0xe00000) >>> 0, true); } } }
const armLike = (id: number, d: Uint8Array) => { if (id === 7) for (let i = 0; i + 4 <= d.length; i += 4) if (d[i + 3] === 0xeb) { const s = (d[i] | d[i + 1] << 8 | d[i + 2] << 16) << 2, t = s - (i + 8) >> 2; d[i] = t; d[i + 1] = t >> 8; d[i + 2] = t >> 16; } };

/** One or more XZ streams. */
export function unxz(b: Bytes, max = 1.5e9): Uint8Array {
  const parts: Uint8Array[] = []; let p = 0, total = 0;
  while (p + 12 < b.length) {
    if (!b[p] && !b[p + 1] && !b[p + 2] && !b[p + 3]) { p += 4; continue; } if (b[p] !== 0xfd || b[p + 1] !== 0x37 || b[p + 2] !== 0x7a) { if (parts.length) break; throw bad(); }
    const check = [0, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32, 32, 32, 64, 64, 64][b[p + 7] & 15]; p += 12; const z = new Lzma(Math.max(1 << 16, (b.length - p) * 5), max - total), cuts: { at: number; to: number; f: { id: number; a: number }[] }[] = [];
    while (p < b.length && b[p]) {
      const size = (b[p] + 1) * 4, flags = b[p + 1]; let h = p + 2; const vli = () => { let v = 0, m = 1, c; do { c = b[h++]; v += (c & 127) * m; m *= 128; } while (c & 128 && m < 2 ** 60); return v; }; if (flags & 64) vli(); if (flags & 128) vli();
      const f: { id: number; a: number }[] = []; for (let i = 0; i <= (flags & 3); i++) { const id = vli(), k = vli(); f.push({ id, a: b[h] }); h += k; } if (f.pop()?.id !== 0x21 || f.some(x => ![3, 4, 7, 10].includes(x.id))) throw new Error('This file is packed in a way that is not supported.');
      const start = p + size, first = z.n; p = start;
      for (;;) {
        if (p >= b.length) throw new Error('This file is cut short.'); const c = b[p++]; if (!c) break; if (c === 1 || c >= 0xe0) z.base = z.n;
        if (c < 128) { if (c > 2) throw bad(); const k = (b[p] << 8 | b[p + 1]) + 1; p += 2; if (p + k > b.length) throw new Error('This file is cut short.'); z.room(k); z.out.set(b.subarray(p, p + k), z.n); z.n += k; p += k; continue; }
        const un = ((c & 31) << 16 | b[p] << 8 | b[p + 1]) + 1, pk = (b[p + 2] << 8 | b[p + 3]) + 1; p += 4; if (c >= 0xc0) z.props(b[p++]); if (c >= 0xa0) z.reset(); if (p + pk > b.length) throw new Error('This file is cut short.'); z.room(un); z.run(b, p, p + pk, z.n + un); p += pk;
      }
      if (f.length) cuts.push({ at: first, to: z.n, f }); p = start + Math.ceil((p - start) / 4) * 4 + check;
    }
    const d = z.done; for (const c of cuts) { const s = d.subarray(c.at, c.to); for (const x of c.f.reverse()) if (x.id === 3) { const k = x.a + 1; for (let i = k; i < s.length; i++) s[i] += s[i - k]; } else if (x.id === 4) x86(s); else if (x.id === 10) arm64(s); else armLike(x.id, s); }
    parts.push(d); total += d.length;
    // The index and the footer: skip the records to find where the next stream starts.
    if (p >= b.length) break; let h = p + 1; const vli = () => { let v = 0, m = 1, c; do { c = b[h++]; v += (c & 127) * m; m *= 128; } while (c & 128 && h < b.length); return v; }; const recs = vli(); if (recs > b.length) break; for (let i = 0; i < recs * 2 && h < b.length; i++) vli(); p += Math.ceil((h - p) / 4) * 4 + 4 + 12;
  }
  if (parts.length === 1) return parts[0]; const all = new Uint8Array(total); let o = 0; for (const x of parts) { all.set(x, o); o += x.length; } return all;
}
