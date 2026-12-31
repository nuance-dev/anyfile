// Wwise strips Vorbis down: no pages, short headers, and code tables named by number. This puts everything back, so any player can play it.
import type { Bytes, Opened } from '../../core/types.ts';
import { ascii, concat, type Reader } from '../../core/bytes.ts';
import { bytesOf } from './wasm.ts';

class In { p = 0; readonly b: Bytes; constructor(b: Bytes) { this.b = b; } get(n: number) { let v = 0; for (let g = 0; g < n;) { const o = this.p & 7, k = Math.min(8 - o, n - g); if (this.p >> 3 >= this.b.length) throw new RangeError('past the end'); v += (this.b[this.p >> 3] >> o & (1 << k) - 1) * 2 ** g; g += k; this.p += k; } return v; } }
class Out { p = 0; b = new Uint8Array(4096); put(n: number, v: number) { if ((this.p + n >> 3) + 8 > this.b.length) { const x = new Uint8Array(this.b.length * 2); x.set(this.b); this.b = x; } for (let i = 0; i < n; i++) { if (Math.floor(v / 2 ** i) % 2) this.b[this.p >> 3] |= 1 << (this.p & 7); this.p++; } return v; } get done() { return this.b.slice(0, this.p + 7 >> 3); } }
const ilog = (v: number) => v > 0 ? 32 - Math.clz32(v) : 0, BAD = 'This sound is damaged';
const quant = (n: number, d: number) => { let v = Math.floor(n ** (1 / d)); while ((v + 1) ** d <= n) v++; while (v ** d > n) v--; return v; };
/** One table of codes. `full`: already as Vorbis writes it. */
function book(o: Out, i: In, full: boolean) {
  const cp = (n: number, m = n) => o.put(m, i.get(n)); let dim, n; if (full) { if (cp(24) !== 0x564342) throw new Error(BAD); dim = cp(16); n = cp(24); } else { o.put(24, 0x564342); dim = cp(4, 16); n = cp(14, 24); }
  if (cp(1)) { cp(5); for (let e = 0; e < n;) { const k = cp(ilog(n - e)); if (!k) throw new Error(BAD); e += k; } } else { const w = full ? 5 : i.get(3), sparse = cp(1); if (!w || w > 5) throw new Error(BAD); for (let e = 0; e < n; e++) if (!sparse || cp(1)) cp(w, 5); }
  const kind = cp(full ? 4 : 1, 4); if (kind > 1) throw new Error(BAD); if (kind) { cp(32); cp(32); const w = cp(4) + 1; cp(1); if (!dim) throw new Error(BAD); for (let k = quant(n, dim); k > 0; k--) cp(w); }
}
type Setup = 'full' | 'inline' | 'old' | 'new';
async function setup(d: Bytes, kind: Setup, ch: number) {
  const i = new In(d), o = new Out(), cp = (n: number, m = n) => o.put(m, i.get(n)); o.put(8, 5); for (const c of 'vorbis') o.put(8, c.charCodeAt(0)); const books = cp(8) + 1, flags: number[] = [];
  if (kind === 'full' || kind === 'inline') for (let k = 0; k < books; k++) book(o, i, kind === 'full');
  else { const lib = await bytesOf(kind === 'new' ? new URL('./wwise-books.bin', import.meta.url) : new URL('./wwise-books-old.bin', import.meta.url)), v = new DataView(lib.buffer, lib.byteOffset, lib.byteLength), t = v.getUint32(lib.length - 4, true), many = (lib.length - t >> 2) - 1; for (let k = 0; k < books; k++) { const id = i.get(10); if (id >= many) throw new Error(BAD); const a = v.getUint32(t + id * 4, true), z = v.getUint32(t + id * 4 + 4, true), x = new In(lib.subarray(a, z)); book(o, x, false); if ((x.p >> 3) + 1 !== z - a) throw new Error(BAD); } }
  o.put(6, 0); o.put(16, 0); if (kind === 'full') { while (i.p < d.length * 8) cp(1); return { packet: o.done, flags, bits: 0 }; }
  for (let f = cp(6) + 1; f > 0; f--) { o.put(16, 1); const cl = Array.from({ length: cp(5) }, () => cp(4)), dims: number[] = []; for (let c = 0; c <= Math.max(-1, ...cl); c++) { dims.push(cp(3) + 1); const sub = cp(2); if (sub) cp(8); for (let k = 0; k < 1 << sub; k++) cp(8); } cp(2); const w = cp(4); for (const c of cl) for (let k = 0; k < dims[c]; k++) cp(w); }
  for (let f = cp(6) + 1; f > 0; f--) { if (cp(2, 16) > 2) throw new Error(BAD); cp(24); cp(24); cp(24); const n = cp(6) + 1; cp(8); const c = Array.from({ length: n }, () => { const l = cp(3); return l + (cp(1) ? cp(5) * 8 : 0); }); for (const x of c) for (let k = 0; k < 8; k++) if (x >> k & 1) cp(8); }
  for (let f = cp(6) + 1; f > 0; f--) { o.put(16, 0); const subs = cp(1) ? cp(4) + 1 : 1; if (cp(1)) for (let k = cp(8) + 1; k > 0; k--) { cp(ilog(ch - 1)); cp(ilog(ch - 1)); } if (cp(2)) throw new Error(BAD); if (subs > 1) for (let k = 0; k < ch; k++) cp(4); for (let k = 0; k < subs; k++) { cp(8); cp(8); cp(8); } }
  const modes = cp(6) + 1; for (let k = 0; k < modes; k++) { flags.push(cp(1)); o.put(16, 0); o.put(16, 0); cp(8); } o.put(1, 1); return { packet: o.done, flags, bits: ilog(modes - 1) };
}

const CRC = Uint32Array.from({ length: 256 }, (_, i) => { let c = i << 24; for (let k = 0; k < 8; k++) c = c << 1 ^ (c < 0 ? 0x04c11db7 : 0); return c; });
/** Ogg pages around the packets. */
function ogg(head: Bytes[], packets: Bytes[], at: number[]) {
  const pages: Bytes[] = []; let seq = 0, lace: number[] = [], body: Bytes[] = [], carried = false; const flush = (g: number, f: number) => { const n = body.reduce((a, x) => a + x.length, 0), h = new Uint8Array(27 + lace.length + n), v = new DataView(h.buffer); h.set([79, 103, 103, 83, 0, f | (carried ? 1 : 0)]); v.setBigInt64(6, BigInt(g), true); v.setUint32(14, 0x616e79, true); v.setUint32(18, seq++, true); h[26] = lace.length; h.set(lace, 27); let p = 27 + lace.length; for (const x of body) { h.set(x, p); p += x.length; } let c = 0; for (const x of h) c = c << 8 ^ CRC[c >>> 24 ^ x]; v.setUint32(22, c >>> 0, true); pages.push(h); lace = []; body = []; };
  const add = (x: Bytes) => { let p = 0; for (;;) { const k = Math.min(255, x.length - p); lace.push(k); body.push(x.subarray(p, p + k)); p += k; if (k < 255) return; if (lace.length === 255) { flush(-1, 0); carried = true; } } };
  add(head[0]); flush(0, 2); add(head[1]); add(head[2]); flush(0, 0); carried = false; let size = 0; packets.forEach((x, i) => { if (lace.length + x.length / 255 + 1 > 254) { flush(at[i - 1] ?? 0, 0); carried = false; size = 0; } add(x); size += x.length; if (size > 4096 || i === packets.length - 1) { flush(at[i], i === packets.length - 1 ? 4 : 0); carried = false; size = 0; } }); return concat(pages);
}
export interface Shape { ch: number; rate: number; extra: number; fmt: number; vorb?: { at: number; n: number }; data: number; size: number; meta?: number }
export async function vorbis(b: Bytes, r: Reader, s: Shape): Promise<Opened> {
  const x = s.vorb?.at ?? s.fmt + 24, n = s.vorb?.n ?? s.extra, early = n === 0x28 || n === 0x2c, wide = early || n === 0x34 || n === 0x32; if (!early && ![0x34, 0x32, 0x2a, 0x30].includes(n)) throw new Error('This sound uses a packing that cannot be read yet');
  const total = r.seek(x).u32(), seek = r.seek(x + (wide ? 24 : 16)).u32(), first = r.u32(), at = x + (wide ? 48 : 40), end = Math.min(b.length, s.data + s.size), small = early ? 0 : b[at], large = early ? 0 : b[at + 1]; let p = s.data + seek; if (n === 0x30 && s.meta !== undefined) p += r.seek(s.meta + 4).u32(); const hl = early ? 8 : wide ? 6 : 2, packet = (q: number): [Bytes, number] => { r.seek(q); const l = early ? r.u32() : r.u16(); return [b.subarray(q + hl, Math.min(end, q + hl + l)), q + hl + l]; };
  let head: Bytes[] = [], S = { flags: [] as number[], bits: 0 }, exp = [small, large], strip = !wide && small !== large; const text = (t: string) => Uint8Array.from(t, c => c.charCodeAt(0));
  if (early) for (let k = 0; k < 3; k++) { const [d, q] = packet(p); head.push(d); p = q; }
  else {
    if (small < 6 || small > 13 || large < small || large > 13) throw new Error(BAD); const id = new Uint8Array(30), v = new DataView(id.buffer); id.set(text('\x01vorbis')); id[11] = s.ch; v.setUint32(12, s.rate, true); id[28] = small | large << 4; id[29] = 1; const [d] = packet(p), kinds: Setup[] = n === 0x34 ? ascii(d, 1, 3) === 'BCV' ? ['full'] : d.length > 512 ? ['inline'] : ['old'] : wide || n === 0x2a ? ['old'] : ['new', 'old']; let made: Awaited<ReturnType<typeof setup>> | undefined; for (const k of kinds) try { made = await setup(d, k, s.ch); break; } catch { /* the other set of tables */ } if (!made) throw new Error(BAD); S = made; head = [id, text('\x03vorbis\x00\x00\x00\x00\x00\x00\x00\x00\x01'), made.packet];
  }
  if (early) exp = [head[0][28] & 15, head[0][28] >> 4]; const packs: Bytes[] = [], when: number[] = []; let q = s.data + first, was = 0, g = 0, prev = 0;
  for (const mode = (x: number) => S.flags[x & (1 << S.bits) - 1] ?? 0; q + hl <= end && packs.length < 1e6;) {
    const [d, next] = packet(q); if (!d.length || next > end) break; let y = d, long = 0; if (strip) { long = mode(d[0]); const o = new Uint8Array(d.length + 1), w = 1 + S.bits + (long ? 2 : 0), up = next + hl < end ? mode(b[next + hl]) : 0, top = (d[0] & (1 << S.bits) - 1) << 1 | (long ? was << 1 + S.bits | up << 2 + S.bits : 0); let acc = top | d[0] >> S.bits << w, have = w + 8 - S.bits, k = 0; for (let j = 1; j < d.length; j++) { o[k++] = acc & 255; acc >>= 8; have -= 8; acc |= d[j] << have; have += 8; } while (have > 0) { o[k++] = acc & 255; acc >>= 8; have -= 8; } y = o.subarray(0, k); was = long; } else if (S.flags.length) long = mode(d[0] >> 1);
    const size = 2 ** exp[long]; if (packs.length) g += (prev + size) / 4; prev = size; packs.push(y); when.push(total ? Math.min(total, g) : g); q = next;
  }
  if (!packs.length) throw new Error('This is only the start of a sound: the rest is in another file'); if (total && q + hl >= end) when[when.length - 1] = Math.min(total, when[when.length - 1] || total); return { view: { kind: 'audio', blob: { type: 'audio/ogg', data: ogg(head, packs, when) } }, facts: { Sound: `${s.rate / 1000} kHz, ${s.ch === 1 ? 'mono' : s.ch === 2 ? 'stereo' : `${s.ch} channels`}` } };
}
