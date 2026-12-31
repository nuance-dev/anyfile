// LZMA and everything that wraps it: LZMA2, .xz, .lzma, .lz, and the filters that go in front of them.
import type { Bytes } from '../../core/types.ts';
import { Grow, le32, le64, MAX } from './out.ts';

const LEN = 2 + 16 * 8 * 2 + 256;   // two choices, low and mid per position state, high
export class Lzma {
  private probs: Uint16Array = new Uint16Array(0); private lc = 0; private lp = 0; private pb = 0; private state = 0; private rep = [0, 0, 0, 0]; pos = 0; private range = 0; private code = 0; start = 0;
  private readonly b: Bytes; readonly out: Grow; readonly dict: number;
  constructor(b: Bytes, out: Grow, dict: number) { this.b = b; this.out = out; this.dict = Math.max(4096, dict); this.start = out.n; }
  props(d: number) { if (d >= 225) throw new Error('damaged'); this.lc = d % 9; d = d / 9 | 0; this.lp = d % 5; this.pb = d / 5 | 0; this.reset(); }
  reset() { this.probs = new Uint16Array(1847 + (0x300 << this.lc + this.lp)).fill(1024); this.state = 0; this.rep = [0, 0, 0, 0]; }
  init(at: number) { this.pos = at + 5; this.range = 0xffffffff; const b = this.b; this.code = (b[at + 1] << 24 | b[at + 2] << 16 | b[at + 3] << 8 | b[at + 4]) >>> 0; }
  /** Decodes until the output has grown by want bytes (or to the end mark when want is -1). True when the end mark was seen. */
  run(want: number, end = this.b.length): boolean {
    const b = this.b, o = this.out, P = this.probs, { lc, lp, pb, dict, start } = this, goal = want < 0 ? Infinity : o.n + want, lpm = (1 << lp) - 1, pbm = (1 << pb) - 1;
    let { range, code, pos, state } = this, [r0, r1, r2, r3] = this.rep;
    // Where each kind of probability lives in the one table
    const MATCH = 0, REP = 192, G0 = 204, G1 = 216, G2 = 228, LONG = 240, SLOT = 432, SPEC = 688, ALIGN = 803, ML = 819, RL = ML + LEN, LIT = 1847;
    const bit = (i: number) => { const p = P[i], x = (range >>> 11) * p; let r: number; if (code < x) { range = x; P[i] = p + (2048 - p >> 5); r = 0; } else { range = range - x >>> 0; code = code - x >>> 0; P[i] = p - (p >> 5); r = 1; } if (range < 0x1000000) { range = range << 8 >>> 0; code = (code << 8 | b[pos++]) >>> 0; } return r; };
    const tree = (at: number, n: number) => { let m = 1; for (let i = 0; i < n; i++) m = m << 1 | bit(at + m); return m - (1 << n); };
    const back = (at: number, n: number) => { let m = 1, s = 0; for (let i = 0; i < n; i++) { const x = bit(at + m); m = m << 1 | x; s |= x << i; } return s; };
    const length = (at: number, ps: number) => !bit(at) ? tree(at + 2 + ps * 8, 3) : !bit(at + 1) ? 8 + tree(at + 130 + ps * 8, 3) : 16 + tree(at + 258, 8);
    let done = false;
    while (o.n < goal) {
      if (pos > end) throw new Error('cut short'); const n = o.n - start, ps = n & pbm;
      if (!bit(MATCH + state * 16 + ps)) {
        const prev = n ? o.b[o.n - 1] : 0, at = LIT + 0x300 * (((n & lpm) << lc) + (prev >> 8 - lc)); let m = 1;
        if (state >= 7) { let mb = o.b[o.n - r0 - 1]; while (m < 256) { const x = mb >> 7 & 1; mb <<= 1; const y = bit(at + (1 + x << 8) + m); m = m << 1 | y; if (x !== y) break; } }
        while (m < 256) m = m << 1 | bit(at + m); o.put(m & 255); state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6; continue;
      }
      let len: number;
      if (bit(REP + state)) {
        if (!n) throw new Error('damaged');
        if (!bit(G0 + state)) { if (!bit(LONG + state * 16 + ps)) { state = state < 7 ? 9 : 11; o.copy(r0 + 1, 1); continue; } }
        else { let d: number; if (!bit(G1 + state)) d = r1; else { if (!bit(G2 + state)) d = r2; else { d = r3; r3 = r2; } r2 = r1; } r1 = r0; r0 = d; }
        len = length(RL, ps); state = state < 7 ? 8 : 11;
      } else {
        r3 = r2; r2 = r1; r1 = r0; len = length(ML, ps); state = state < 7 ? 7 : 10; const slot = tree(SLOT + Math.min(len, 3) * 64, 6);
        if (slot < 4) r0 = slot; else { const nb = (slot >> 1) - 1; let d = (2 | slot & 1) * 2 ** nb; if (slot < 14) d += back(SPEC + d - slot, nb); else { let x = 0; for (let i = nb - 4; i > 0; i--) { range >>>= 1; if (code >= range) { code = code - range >>> 0; x = x * 2 + 1; } else x *= 2; if (range < 0x1000000) { range = range << 8 >>> 0; code = (code << 8 | b[pos++]) >>> 0; } } d += x * 16 + back(ALIGN, 4); } r0 = d; if (r0 === 0xffffffff) { done = true; break; } }
      }
      len += 2; if (r0 >= n || r0 >= dict) throw new Error('damaged'); const take = Math.min(len, goal - o.n); o.copy(r0 + 1, take); if (take < len) break;
    }
    this.range = range; this.code = code; this.pos = pos; this.state = state; this.rep = [r0, r1, r2, r3]; return done;
  }
}

/** 7z and ZIP: properties given apart, size known. */
export function lzma(b: Bytes, props: Bytes, size: number, out = new Grow(size)): Uint8Array { const z = new Lzma(b, out, le32(props, 1)); z.props(props[0]); z.init(0); z.run(size); return out.done(); }

export function lzma2(b: Bytes, at: number, out: Grow, dict: number, size = Infinity): number {
  const z = new Lzma(b, out, dict), from = out.n; let set = false;
  for (;;) {
    if (at >= b.length) throw new Error('cut short'); const c = b[at++]; if (!c) return at; if (out.n - from >= size) return at;
    if (c < 128) { if (c > 2) throw new Error('damaged'); const n = (b[at] << 8 | b[at + 1]) + 1; at += 2; if (c === 1) z.start = out.n; if (at + n > b.length) { out.add(b.subarray(at)); throw new Error('cut short'); } out.add(b.subarray(at, at + n)); at += n; continue; }
    const un = ((c & 31) << 16 | b[at] << 8 | b[at + 1]) + 1, pk = (b[at + 2] << 8 | b[at + 3]) + 1, how = c >> 5 & 3; at += 4; if (how === 3) z.start = out.n; if (how >= 2) { z.props(b[at++]); set = true; } else if (how === 1) z.reset(); if (!set) throw new Error('damaged'); z.init(at); z.run(un, at + pk); at += pk;
  }
}
export const dict2 = (p: number) => p > 39 ? 0xffffffff : (2 | p & 1) * 2 ** ((p >> 1) + 11);

/** .lzma: 13 bytes of header, no signature. */
export function alone(b: Bytes): Uint8Array {
  if (b.length < 18 || b[0] >= 225) throw new Error('not LZMA'); const dict = le32(b, 1), size = le64(b, 5), open = b[5] === 255 && b[12] === 255; if (b[13] || !open && size > 2 ** 40 || dict && dict !== 0xffffffff && !(Number.isInteger(Math.log2(dict)) || Number.isInteger(Math.log2(dict / 3)))) throw new Error('not LZMA');
  const out = new Grow(open ? b.length * 4 : size), z = new Lzma(b, out, dict); z.props(b[0]); z.init(13); return out.keep(() => z.run(open ? -1 : Math.min(size, MAX)));
}
/** .lz: one or more members, each with its sizes at the end. */
export function lzip(b: Bytes): Uint8Array {
  const out = new Grow(b.length * 4);
  return out.keep(() => { for (let at = 0; at + 26 <= b.length && b[at] === 0x4c && b[at + 1] === 0x5a && b[at + 2] === 0x49 && b[at + 3] === 0x50;) { if (b[at + 4] !== 1) throw new Error('another version of lzip'); const c = b[at + 5], base = 2 ** (c & 31), z = new Lzma(b, out, base - base / 16 * (c >> 5)); z.props(93); z.init(at + 6); z.run(-1); at = z.pos + 20; } });
}

export function xz(b: Bytes): Uint8Array {
  const out = new Grow(b.length * 4);
  return out.keep(() => {
    let at = 0; while (at + 12 <= b.length) {
      if (b[at] !== 0xfd || b[at + 1] !== 0x37 || b[at + 2] !== 0x7a) { if (at && !b[at]) { at += 4; continue; } if (!at) throw new Error('not xz'); break; }
      const check = [0, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32, 32, 32, 64, 64, 64][b[at + 7] & 15]; at += 12;
      while (b[at]) {
        const head = at, hl = (b[at] + 1) * 4, fl = b[at + 1]; let p = at + 2; const vi = () => { let r = 0, m = 1, c; do { c = b[p++]; r += (c & 127) * m; m *= 128; } while (c & 128 && m < 2 ** 56); return r; };
        if (fl & 64) vi(); if (fl & 128) vi(); const fs: { id: number; p: Bytes }[] = []; for (let i = 0; i <= (fl & 3); i++) { const id = vi(), n = vi(); fs.push({ id, p: b.subarray(p, p + n) }); p += n; }
        const last = fs.pop(); if (last?.id !== 0x21) throw new Error('damaged'); const from = out.n; const end = lzma2(b, head + hl, out, dict2(last.p[0])); const mine = out.b.subarray(from, out.n);
        for (const f of fs.reverse()) unfilter(mine, f.id === 3 ? 'delta' : ['x86', 'ppc', 'ia64', 'arm', 'armt', 'sparc', 'arm64'][f.id - 4], f.id === 3 ? f.p[0] + 1 : f.p.length >= 4 ? le32(f.p, 0) : 0);
        at = head + hl + Math.ceil((end - head - hl) / 4) * 4 + check; if (at > b.length) return;
      }
      // The index: a list of sizes nobody needs here
      let p = at + 1; const vi = () => { let r = 0, m = 1, c; do { c = b[p++]; r += (c & 127) * m; m *= 128; } while (c & 128 && m < 2 ** 56); return r; }; const n = vi(); for (let i = 0; i < n * 2 && p < b.length; i++) vi(); at += Math.ceil((p - at) / 4) * 4 + 4 + 12;
    }
  });
}

/** Turns the filter in front of a compressor back, in place. Programs had their jumps made absolute, sound its samples made differences. */
export function unfilter(b: Uint8Array, kind: string, arg = 0) {
  const n = b.length;
  if (kind === 'delta') { for (let i = arg; i < n; i++) b[i] = b[i] + b[i - arg]; return; }
  if (kind === 'arm') { for (let i = 0; i + 4 <= n; i += 4) if (b[i + 3] === 0xeb) { const v = ((b[i] | b[i + 1] << 8 | b[i + 2] << 16) * 4 - (arg + i + 8)) / 4 & 0xffffff; b[i] = v; b[i + 1] = v >> 8; b[i + 2] = v >> 16; } return; }
  if (kind === 'armt') { for (let i = 0; i + 4 <= n; i += 2) if ((b[i + 1] & 0xf8) === 0xf0 && (b[i + 3] & 0xf8) === 0xf8) { const s = (b[i + 1] & 7) << 19 | b[i] << 11 | (b[i + 3] & 7) << 8 | b[i + 2], v = (s * 2 - (arg + i + 4)) / 2 & 0x3fffff; b[i + 1] = 0xf0 | v >> 19 & 7; b[i] = v >> 11; b[i + 3] = 0xf8 | v >> 8 & 7; b[i + 2] = v; i += 2; } return; }
  if (kind === 'ppc') { for (let i = 0; i + 4 <= n; i += 4) if (b[i] >> 2 === 18 && (b[i + 3] & 3) === 1) { const v = ((b[i] & 3) << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3] & 0xfc) - (arg + i); b[i] = 0x48 | v >> 24 & 3; b[i + 1] = v >> 16; b[i + 2] = v >> 8; b[i + 3] = v & 0xfc | 1; } return; }
  if (kind === 'sparc') { for (let i = 0; i + 4 <= n; i += 4) if (b[i] === 0x40 && (b[i + 1] & 0xc0) === 0 || b[i] === 0x7f && (b[i + 1] & 0xc0) === 0xc0) { const s = (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0; let v = ((s << 2 >>> 0) - (arg + i) >>> 0) >>> 2; v = ((0 - (v >>> 22 & 1)) << 22 & 0x3fffffff | v & 0x3fffff | 0x40000000) >>> 0; b[i] = v >>> 24; b[i + 1] = v >> 16; b[i + 2] = v >> 8; b[i + 3] = v; } return; }
  if (kind === 'arm64') { for (let i = 0; i + 4 <= n; i += 4) { const v = (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0, pc = arg + i; let r = v; if (v >>> 26 === 0x25) r = (0x94000000 | v - Math.floor(pc / 4) & 0x3ffffff) >>> 0; else if ((v & 0x9f000000) >>> 0 === 0x90000000) { const a = (v >>> 29 & 3 | v >>> 3 & 0x1ffffc) >>> 0; if (!((a + 0x20000) & 0x1c0000)) { const d = a - Math.floor(pc / 4096); r = (v & 0x9000001f | (d & 3) << 29 | (d & 0x3fffc) << 3 | (0 - (d & 0x20000)) & 0xe00000) >>> 0; } } if (r !== v) { b[i] = r; b[i + 1] = r >> 8; b[i + 2] = r >> 16; b[i + 3] = r >>> 24; } } return; }
  if (kind === 'ia64') {
    const T = '00000000000000004466007744004400'; for (let i = 0; i + 16 <= n; i += 16) for (let k = 0; k < 3; k++) if (+T[b[i] & 31] >> k & 1) {
      const bit = 5 + k * 41, at = i + (bit >> 3), r = BigInt(bit & 7); let v = 0n; for (let j = 5; j >= 0; j--) v = v << 8n | BigInt(b[at + j]); let x = v >> r; if ((x >> 37n & 15n) !== 5n || (x >> 9n & 7n) !== 0n) continue;
      const s = Number(x >> 13n & 0xfffffn | (x >> 36n & 1n) << 20n), d = BigInt(((s << 4) - (arg + i) >>> 0) >>> 4); x = x & ~(0x8fffffn << 13n) | (d & 0xfffffn) << 13n | (d & 0x100000n) << 16n; v = v & (1n << r) - 1n | x << r; for (let j = 0; j < 6; j++) b[at + j] = Number(v >> BigInt(j * 8) & 255n);
    } return;
  }
  if (kind === 'x86') {
    const odd = (x: number) => x === 0 || x === 255, BACK = [0, 1, 2, 2, 3, 3, 3, 3]; let last = -1, mask = 0;
    for (let i = 0; i + 4 < n;) {
      if ((b[i] & 0xfe) !== 0xe8) { i++; continue; } const gap = i - last; last = i;
      if (gap > 3) mask = 0; else { mask = mask << gap - 1 & 7; if (mask && (!(mask < 3 || mask === 4) || odd(b[i + 4 - BACK[mask]]))) { mask = mask << 1 & 7 | 1; i++; continue; } }
      if (!odd(b[i + 4])) { mask = mask << 1 & 7 | 1; i++; continue; }
      let s = le32(b, i + 1), d: number; for (;;) { d = s - (arg + i + 5) >>> 0; if (!mask) break; const k = BACK[mask] * 8; if (!odd(d >>> 24 - k & 255)) break; s = (d ^ 2 ** (32 - k) - 1) >>> 0; }
      b[i + 4] = d >>> 24 & 1 ? 255 : 0; b[i + 3] = d >> 16; b[i + 2] = d >> 8; b[i + 1] = d; i += 5;
    }
    return;
  }
  throw new Error(`filter ${kind}`);
}
