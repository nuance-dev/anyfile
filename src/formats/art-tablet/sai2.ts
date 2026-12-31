import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { sane } from './paint.ts';

/** One tile: each row is a string of differences from the row above, packed into as few bits as each needs. */
function tile(b: Bytes, px: Uint8Array, at: number, line: number, tw: number, th: number, n: number) {
  let p = 16; const end = b.length * 8, row = new Int16Array(tw * n), up = new Uint8Array((tw + 1) * n);
  for (let y = 0; y < th; y++) {
    for (let c = 0; c < n; c++) for (let x = 0; x < tw;) {
      if (p >= end) throw new Error('cut short'); const i = p >> 3, v = (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> (p & 7), z = 31 - Math.clz32(v & -v); if (z < 0 || z > 7) throw new Error('damaged picture'); const op = 2 * z | v >>> z + 1 & 1, rest = v >>> z + 2; p += z + 2;
      if (!op) row[x++ * n + c] = 0; else if (op < 15) { const m = (1 << op | rest & (1 << op) - 1) - 1; row[x++ * n + c] = rest >>> op & 1 ? -m : m; p += op + 1; } else { for (let k = (rest & 127) + 8; k-- && x < tw;) row[x++ * n + c] = 0; p += 7; }
    }
    p = p + 7 & ~7; const o = at + y * line;
    for (let c = 0; c < n; c++) { let s = 0; for (let x = 0; x < tw; x++) { const i = (x + 1) * n + c, was = up[i], g = s + was - up[i - n]; s = (g < 0 ? 0 : g > 255 ? 255 : g) + row[x * n + c]; const d = s < 0 ? 0 : s > 255 ? 255 : s; px[o + x * 4 + (c === 3 ? 3 : 2 - c)] = d; row[x * n + c] = d; } }
    for (let i = 0; i < tw * n; i++) up[i + n] = row[i];
  }
}

const hex = (s: string) => Uint8Array.from(s.match(/../g)!, x => parseInt(x, 16)), span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/** The standard JPEG Huffman tables, which the file leaves out. */
const TABLES = () => { const dc = span(0, 11), tail = (from: number[][]) => from.flatMap(([a, b]) => span(a, b)); return [
  [0x00, 0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, ...dc],
  [0x10, 0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d, ...hex('01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a'), ...tail([[0x16, 0x1a], [0x25, 0x2a], [0x34, 0x3a], [0x43, 0x4a], [0x53, 0x5a], [0x63, 0x6a], [0x73, 0x7a], [0x83, 0x8a], [0x92, 0x9a], [0xa2, 0xaa], [0xb2, 0xba], [0xc2, 0xca], [0xd2, 0xda], [0xe1, 0xea], [0xf1, 0xfa]])],
  [0x01, 0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, ...dc],
  [0x11, 0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77, ...hex('0001020311040521310612415107617113223281081442 91a1b1c109233352f0156272d10a162434e125f1'.replace(' ', '')), ...tail([[0x17, 0x1a], [0x26, 0x2a], [0x35, 0x3a], [0x43, 0x4a], [0x53, 0x5a], [0x63, 0x6a], [0x73, 0x7a], [0x82, 0x8a], [0x92, 0x9a], [0xa2, 0xaa], [0xb2, 0xba], [0xc2, 0xca], [0xd2, 0xda], [0xe2, 0xea], [0xf2, 0xfa]])],
]; };
/** Puts back the parts of a JPEG that SAI leaves out. */
function jpeg(r: Reader) {
  const w = r.u16(), h = r.u16(), n = r.u16(); if (!w || !h || (n !== 1 && n !== 3)) throw new Error('unusual preview'); const out: number[] = [255, 216], two = (v: number) => out.push(v >> 8, v & 255), parts: Bytes[] = [];
  two(0xffdb); two(n > 1 ? 132 : 67); out.push(0, ...r.bytes(64)); if (n > 1) out.push(1, ...r.bytes(64)); const t = TABLES().slice(0, n > 1 ? 4 : 2); two(0xffc4); two(2 + t.reduce((a, x) => a + x.length, 0)); for (const x of t) out.push(...x);
  two(0xffc0); two(8 + n * 3); out.push(8); two(h); two(w); out.push(n); for (let i = 0; i < n; i++) out.push(i + 1, 0x11, i ? 1 : 0); two(0xffdd); two(4); two(w + 7 >> 3); two(0xffda); two(6 + n * 2); out.push(n); for (let i = 0; i < n; i++) out.push(i + 1, i ? 0x11 : 0); out.push(0, 63, 0);
  const rows = h + 7 >> 3; for (let i = 0; i < rows; i++) { parts.push(r.bytes(r.u16())); parts.push(Uint8Array.of(255, i < rows - 1 ? 0xd0 | i & 7 : 0xd9)); } const size = out.length + parts.reduce((a, p) => a + p.length, 0), data = new Uint8Array(size); data.set(out); let o = out.length; for (const p of parts) { data.set(p, o); o += p.length; } return { w, h, data };
}

export async function sai2(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true).seek(17), see = !(r.u8() & 7); r.seek(20); const W = r.u32(), H = r.u32(), dpi = r.u32(), count = r.u32(); sane(W, H); r.seek(64); const list: { kind: string; at: number }[] = []; for (let i = 0; i < count && r.left >= 16; i++) { const kind = r.str(4); r.skip(4); list.push({ kind, at: r.u64() }); }
  const facts = { Dimensions: `${W} × ${H}`, Layers: list.filter(x => x.kind === 'layr').length || undefined, Resolution: dpi > 65536 ? `${Math.round(dpi / 65536 * 2.54)} dpi` : undefined }, full = list.find(x => x.kind === 'intg'), small = list.find(x => x.kind === 'thum');
  if (full && r.seek(full.at).str(4) === 'dpcm') try {
    const n = see ? 4 : 3, tx = Math.ceil(W / 256), ty = Math.ceil(H / 256), sizes = Array.from({ length: tx * ty }, () => r.u32()), px = new Uint8Array(W * H * 4); if (!see) for (let i = 3; i < px.length; i += 4) px[i] = 255;
    for (let y = 0; y < ty; y++) { for (let x = 0; x < tx; x++) { const t = r.bytes(sizes[y * tx + x]); if (t[1] !== (x & 255)) throw new Error('damaged picture'); tile(t, px, (y * W + x) * 1024, W * 4, Math.min(256, W - x * 256), Math.min(256, H - y * 256), n); } r.skip(2); }
    let soaked = see; for (let i = 0; soaked && i < px.length; i += 4) if (Math.max(px[i], px[i + 1], px[i + 2]) > px[i + 3]) soaked = false;
    if (soaked) for (let i = 0; i < px.length; i += 4) { const a = px[i + 3]; if (a && a < 255) for (let c = 0; c < 3; c++) px[i + c] = Math.min(255, Math.round(px[i + c] * 255 / a)); }
    return { view: { kind: 'image', w: W, h: H, rgba: px }, facts };
  } catch (e) { if (!small) throw e; }
  for (const x of [full, small]) if (x) { r.seek(x.at); let tag = r.str(4); if (tag !== 'jssf') { r.skip(4); tag = r.str(4); } if (tag !== 'jssf') continue; const j = jpeg(r); return { view: { kind: 'image', w: j.w, h: j.h, blob: { type: 'image/jpeg', data: j.data } }, facts: { ...facts, Shown: j.w < W ? `the preview, ${j.w} × ${j.h}` : undefined } }; }
  throw new Error('no picture inside');
}
