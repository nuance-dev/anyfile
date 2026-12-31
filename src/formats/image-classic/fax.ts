import type { Bytes } from '../../core/types.ts';
import { ascii } from '../../core/bytes.ts';
import { bad, bitmap, inked, paper, type Bits, type Pic } from './pix.ts';

// ITU-T T.4 and T.6 run lengths: 0 to 63, then 64 to 1728 by 64.
const W = '00110101 000111 0111 1000 1011 1100 1110 1111 10011 10100 00111 01000 001000 000011 110100 110101 101010 101011 0100111 0001100 0001000 0010111 0000011 0000100 0101000 0101011 0010011 0100100 0011000 00000010 00000011 00011010 00011011 00010010 00010011 00010100 00010101 00010110 00010111 00101000 00101001 00101010 00101011 00101100 00101101 00000100 00000101 00001010 00001011 01010010 01010011 01010100 01010101 00100100 00100101 01011000 01011001 01011010 01011011 01001010 01001011 00110010 00110011 00110100 11011 10010 010111 0110111 00110110 00110111 01100100 01100101 01101000 01100111 011001100 011001101 011010010 011010011 011010100 011010101 011010110 011010111 011011000 011011001 011011010 011011011 010011000 010011001 010011010 011000 010011011';
const K = '0000110111 010 11 10 011 0011 0010 00011 000101 000100 0000100 0000101 0000111 00000100 00000111 000011000 0000010111 0000011000 0000001000 00001100111 00001101000 00001101100 00000110111 00000101000 00000010111 00000011000 000011001010 000011001011 000011001100 000011001101 000001101000 000001101001 000001101010 000001101011 000011010010 000011010011 000011010100 000011010101 000011010110 000011010111 000001101100 000001101101 000011011010 000011011011 000001010100 000001010101 000001010110 000001010111 000001100100 000001100101 000001010010 000001010011 000000100100 000000110111 000000111000 000000100111 000000101000 000001011000 000001011001 000000101011 000000101100 000001011010 000001100110 000001100111 0000001111 000011001000 000011001001 000001011011 000000110011 000000110100 000000110101 0000001101100 0000001101101 0000001001010 0000001001011 0000001001100 0000001001101 0000001110010 0000001110011 0000001110100 0000001110101 0000001110110 0000001110111 0000001010010 0000001010011 0000001010100 0000001010101 0000001011010 0000001011011 0000001100100 0000001100101';
const X = '00000001000 00000001100 00000001101 000000010010 000000010011 000000010100 000000010101 000000010110 000000010111 000000011100 000000011101 000000011110 000000011111';
const table = (s: string) => { const t = new Int32Array(8192); (s + ' ' + X).split(' ').forEach((c, i) => { const run = i < 64 ? i : (i - 63) * 64, n = 1 << 13 - c.length, at = parseInt(c, 2) * n; t.fill(run << 4 | c.length, at, at + n); }); return t; };
const RUN = [table(W), table(K)], REV = Uint8Array.from({ length: 256 }, (_, i) => { let r = 0; for (let k = 0; k < 8; k++) r |= (i >> k & 1) << 7 - k; return r; });
export const reverse = (b: Bytes) => { const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = REV[b[i]]; return o; };

export interface Fax { /** below 0: T.6 (group 4); 0: one way; above 0: mixed */ k: number; align?: boolean; eol?: boolean; stop?: number }
/** Fills m row by row. Returns how far it got, in rows and bytes, and how many rows were damaged. */
export function fax(b: Bytes, m: Bits, o: Fax, start = 0) {
  let p = start * 8; const end = b.length * 8, w = m.w; let ref = new Int32Array(w + 4), cur = new Int32Array(w + 4), rn = 0, cn = 0, y = 0, broken = 0, done = false;
  const peek = (n: number) => { const i = p >> 3, v = (b[i] ?? 0) << 16 | (b[i + 1] ?? 0) << 8 | (b[i + 2] ?? 0); return v >> 24 - n - (p & 7) & (1 << n) - 1; };
  const run = (c: number) => { let t = 0; for (;;) { const e = RUN[c][peek(13)]; if (!e) return -1; p += e & 15; t += e >> 4; if (e >> 4 < 64) return t; if (t > w + 2560 || p > end) return -1; } };
  const eol = () => { let q = p, z = 0; while (q < end) { const v = b[q >> 3]; if (!(q & 7) && v === 0) { z += 8; q += 8; continue; } if (v >> 7 - (q & 7) & 1) { if (z < 11) return false; p = q + 1; return true; } z++; q++; } p = q; return false; };
  const seekEol = () => { let z = 0; while (p < end) { const v = b[p >> 3]; if (!(p & 7) && v === 0) { z += 8; p += 8; continue; } p++; if (v >> 7 - (p - 1 & 7) & 1) { if (z >= 11) return true; z = 0; } else z++; } return false; };
  const has = o.eol !== false && o.k >= 0 && (() => { const s = p, r = eol(); p = s; return r; })();
  const one = () => { let x = 0, c = 0; cn = 0; while (x < w) { const r = run(c); if (r < 0) return false; x += r; if (x > w) return false; cur[cn++] = x; c ^= 1; } return true; };
  const two = () => {
    let a = -1, c = 0, i = 0; cn = 0; const b1 = () => { while (i > 0 && (ref[i - 1] > a)) i--; while (i < rn && (ref[i] <= a || (i & 1) !== c)) i++; return i < rn ? ref[i] : w; };
    while (a < w) {
      const v = peek(7), at = a < 0 ? 0 : a; let d = 9;
      if (v >> 6) { p++; d = 0; } else if (v >> 4 === 3) { p += 3; d = 1; } else if (v >> 4 === 2) { p += 3; d = -1; }
      else if (v >> 4 === 1) { p += 3; const r = run(c), s = r < 0 ? -1 : run(c ^ 1); if (s < 0 || at + r + s > w) return false; cur[cn++] = at + r; cur[cn++] = a = at + r + s; if (a >= w) break; continue; }
      else if (v >> 3 === 1) { p += 4; b1(); a = i + 1 < rn ? ref[i + 1] : w; if (a >= w) break; continue; }
      else if (v >> 1 === 3) { p += 6; d = 2; } else if (v >> 1 === 2) { p += 6; d = -2; } else if (v === 3) { p += 7; d = 3; } else if (v === 2) { p += 7; d = -3; } else return false;
      const n = b1() + d; if (n < at || n > w || (n === at && a >= 0 && n < w && cn && cur[cn - 1] > n)) return false; cur[cn++] = a = n; c ^= 1; if (cn > w + 1) return false;
    }
    return true;
  };
  while (y < m.h && p < end && y !== o.stop) {
    let ok: boolean; if (o.align) p = p + 7 & ~7;
    if (o.k < 0) { if (peek(12) === 1) { p += 12; if (peek(12) === 1) p += 12; done = true; break; } ok = two(); if (!ok) { broken++; break; } }
    else { let n = 0, flat = o.k === 0; while (has && n < 6 && eol()) { n++; if (o.k > 0) { flat = !!peek(1); p++; } if (peek(12) !== 1) break; } if (n >= 6 || (n > 2 && p >= end - 16)) { done = true; break; } if (p >= end) break; ok = flat ? one() : two(); if (!ok) { broken++; if (!has) break; const s = p; if (!seekEol()) break; p = Math.max(s, p - 12); if (broken > 50 && broken > y) break; } }
    if (ok) { const t = ref; ref = cur; cur = t; rn = cn; while (rn && ref[rn - 1] >= w) rn--; }
    const s = y * m.stride; for (let i = 0; i < rn; i += 2) { let x = ref[i]; const e = i + 1 < rn ? ref[i + 1] : w; while (x < e && x & 7) { m.d[s + (x >> 3)] |= 128 >> (x & 7); x++; } while (x + 8 <= e) { m.d[s + (x >> 3)] = 255; x += 8; } while (x < e) { m.d[s + (x >> 3)] |= 128 >> (x & 7); x++; } }
    y++;
  }
  if (o.k < 0 && !done && peek(12) === 1) { p += 12; if (peek(12) === 1) p += 12; }
  return { rows: y, pos: p + 7 >> 3, bit: p, broken, done };
}
const trim = (m: Bits, rows: number): Bits => ({ ...m, h: rows, d: m.d.subarray(0, rows * m.stride) });
const sheet = (all: { m: Bits; twice: boolean }[], facts: Pic['facts']): Pic => { const f = all[0]; return { w: f.m.w, h: f.m.h * (f.twice ? 2 : 1), pages: paper(all.length, [f.m.w, f.m.h * (f.twice ? 2 : 1)], i => inked(all[i].m, all[i].twice)), facts: { Pages: all.length > 1 ? all.length : undefined, ...facts } }; };
export { sheet, trim };

/** The run total of the first clean lines is the width of the page. */
function widthOf(b: Bytes, k: number, at: number) { const wide = bitmap(10240, 1), seen = new Map<number, number>(); let p = at * 8, n = 0; void wide;
  const bit = (q: number) => (b[q >> 3] ?? 0) >> 7 - (q & 7) & 1, peek = (q: number) => { let v = 0; for (let i = 0; i < 13; i++) v = v << 1 | bit(q + i); return v; };
  for (let lines = 0; lines < 200 && p < b.length * 8; lines++) { let z = 0; while (p < b.length * 8) { const v = bit(p++); if (v) { if (z >= 11) break; z = 0; } else z++; } if (k > 0 && !bit(p++)) continue; let x = 0, c = 0; for (;;) { const e = RUN[c][peek(p)]; if (!e) break; p += e & 15; x += e >> 4; if (e >> 4 < 64) c ^= 1; if (x > 10240) break; } if (x > 63) { seen.set(x, (seen.get(x) ?? 0) + 1); n++; } }
  const best = [...seen].sort((a, b) => b[1] - a[1])[0]; return best && best[1] > n * .4 && best[1] > 1 ? best[0] : 0; }

const short = (m: Bits) => m.w >= 1700 && m.w <= 2432 && m.h < m.w * .95;
export function group3(raw: Bytes): Pic {
  let at = 0, twice: boolean | undefined; if (ascii(raw, 1, 11) === 'PC Research') { at = 64; twice = raw[29] === 0; } const src = raw.subarray(at); let best: { all: { m: Bits; twice: boolean }[]; score: number } | null = null;
  for (const d of [src, reverse(src)]) for (const k of [0, 1]) {
    const w = widthOf(d, k, 0) || (d[0] || d[1] ? 1728 : 0); if (!w) continue; const all: { m: Bits; twice: boolean }[] = []; let p = 0, rows = 0, broken = 0;
    while (p < d.length - 8 && all.length < 500) { const m = bitmap(w, Math.min(20000, (d.length - p) * 8)), r = fax(d, m, { k }, p); if (r.rows < 8 || r.pos <= p) break; const t = trim(m, r.rows); t.d = t.d.slice(); rows += r.rows; broken += r.broken; all.push({ m: t, twice: twice ?? short(t) }); p = r.pos; if (!r.done) break; }
    const score = rows - broken * 4; if (all.length && (!best || score > best.score)) best = { all, score };
  }
  if (!best || best.score < 8) bad('not a fax'); return sheet(best!.all, { Kind: 'Fax, group 3' });
}
/** Group 4 on its own does not say how wide it is; only the true width decodes cleanly. */
export function group4(raw: Bytes): Pic {
  let best: { m: Bits; twice: boolean } | null = null, top = 0; const wide = [1728, 2048, 2432, 1700, 1704, 2480, 2544, 2550, 2552, 2560, 2592, 1696, 3456, 4864, 3296, 3300, 3304, 4960, 5100, 5104, 6800, 3400, 800, 850, 640, 1024, 1280, 1240, 1275, 3508, 7016, 1100, 1650]; for (let w = 8; w <= 5200; w += 8) if (!wide.includes(w)) wide.push(w);
  for (const d of [raw, reverse(raw)]) for (const w of wide) { const probe = bitmap(w, 48), a = fax(d, probe, { k: -1 }); if (a.broken || (a.rows < 48 && !a.done)) continue; const m = bitmap(w, Math.min(40000, d.length * 8 + 64)), r = fax(d, m, { k: -1 }); const s = r.rows * (r.done && r.pos > d.length - 64 ? 100 : r.done ? 2 : 1); if (r.broken && !r.done && r.pos < d.length * .5) continue; if (s > top) { top = s; const t = trim(m, r.rows); t.d = t.d.slice(); best = { m: t, twice: false }; if (s >= r.rows * 100 && r.rows > 32) return sheet([best], { Kind: 'Fax, group 4' }); } }
  if (!best) bad('not a fax'); return sheet([best!], { Kind: 'Fax, group 4' });
}
const g4 = (b: Bytes, at: number, w: number, h: number) => { const m = bitmap(w, h), r = fax(b, m, { k: -1 }, at); if (r.rows < Math.min(4, h)) bad(); return m; };
const turn = (m: Bits, a: number, mirror: boolean): Bits => { if (!a && !mirror) return m; const s = a === 90 || a === 270, o = bitmap(s ? m.h : m.w, s ? m.w : m.h); for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.d[y * m.stride + (x >> 3)] >> 7 - (x & 7) & 1) { let X = mirror ? m.w - 1 - x : x, Y = y; if (a === 90) [X, Y] = [m.h - 1 - y, X]; else if (a === 180) { X = m.w - 1 - X; Y = m.h - 1 - y; } else if (a === 270) [X, Y] = [y, m.w - 1 - X]; o.d[Y * o.stride + (X >> 3)] |= 128 >> (X & 7); } return o; };
/** MIL-STD-1840: a page of 128 byte text records, then group 4. */
export function cals(b: Bytes): Pic {
  const head = ascii(b, 0, 2048), get = (k: string) => head.match(new RegExp(k + ':\\s*([^\\0]*?)\\s*(?=[a-z]{5,8}:|\\0|$)', 'i'))?.[1]?.trim(), s = head.match(/rpelcnt:\s*(\d+)\s*,\s*(\d+)/); if (!s) bad(); if (/rtype:\s*2/.test(head)) bad('tiled'); const o = head.match(/rorient:\s*(\d+)\s*,\s*(\d+)/), dpi = +(head.match(/rdensty:\s*(\d+)/)?.[1] ?? 0), name = get('srcdocid'); let w = +s![1], h = +s![2];
  const m = turn(g4(b, 2048, w, h), o ? (360 - +o[1]) % 360 : 0, false); return sheet([{ m, twice: false }], { Title: name && !/^none$/i.test(name) ? name.slice(0, 80) : undefined, Resolution: dpi ? `${dpi} dpi` : undefined });
}
/** Intergraph raster: engineering drawings scanned to group 4 (.cit) or run lengths (.rle). */
export function intergraph(b: Bytes): Pic {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), kind = v.getUint16(4, true), at = v.getUint16(2, true) * 2 + 4, w = v.getUint32(184, true), h = v.getUint32(188, true), res = v.getInt16(192, true), way = b[194]; let m: Bits;
  if (kind === 24) m = g4(reverse(b), at, w, h);
  else if (kind === 9) { m = bitmap(w, h); let p = at, y = 0, x = 0, c = 0; while (p + 1 < b.length && y < h) { let n = v.getUint16(p, true); p += 2; if (n === 0x5900 && !x) { p += 6; c = 0; continue; } if (c) for (let k = 0; k < n && x + k < w; k++) m.d[y * m.stride + (x + k >> 3)] |= 128 >> (x + k & 7); x += n; c ^= 1; if (x >= w) { x = 0; c = 0; y++; } } }
  else return bad(`kind ${kind}`);
  m = turn(m, [270, 90, 270, 90, 0, 0, 180, 180][way & 7], !![1, 0, 0, 1, 0, 1, 1, 0][way & 7]); return sheet([{ m, twice: false }], { Resolution: res < 0 && res > -5000 ? `${-res} dpi` : undefined });
}
/** Structured fax file, the CAPI format of ISDN cards: every line is length plus one-way codes, least bit first. */
export function sff(b: Bytes): Pic {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), all: { m: Bits; twice: boolean }[] = []; let p = v.getUint16(10, true), rows: Bytes[] = [], w = 1728, fine = false;
  const flush = () => { if (!rows.length) return; const m = bitmap(w, rows.length); let last = 0; rows.forEach((r, y) => { if (r.length === 0) { if (last !== y) m.d.copyWithin(y * m.stride, last * m.stride, last * m.stride + m.stride); return; } const t = bitmap(w, 1); fax(reverse(r), t, { k: 0, eol: false }); m.d.set(t.d, y * m.stride); last = y; }); all.push({ m, twice: !fine }); rows = []; };
  while (p < b.length && all.length < 500) { const t = b[p++]; if (t === 254) { flush(); const n = b[p++]; if (!n) break; fine = b[p] !== 0; w = v.getUint16(p + 4, true) || 1728; p += n; } else if (t === 255) { const n = b[p++]; if (n) p += n; else rows.push(b.subarray(0, 0)); } else if (t >= 217) { for (let i = 217; i <= t; i++) rows.push(Uint8Array.of(0xb2, 0x59, 1)); } else { let n = t; if (!t) { n = v.getUint16(p, true); p += 2; } rows.push(b.subarray(p, p + n)); p += n; } if (rows.length > 40000) bad(); }
  flush(); if (!all.length) bad('empty'); return sheet(all, { Kind: 'Fax' });
}
