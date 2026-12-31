import { concat } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, View } from '../../core/types.ts';
import { bad, bits, type Dots, enc, many, pixels, Reader } from './kit.ts';
import { face, tables } from './sfnt.ts';
import { readType1 } from './type1.ts';

interface Res { type: string; id: number; name: string; data: Bytes }
/** The resource fork of an old Mac file, on its own or inside a MacBinary or AppleDouble wrapping. */
export function fork(b: Bytes): Bytes {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (b.length < 32) bad('This file is empty.');
  if (v.getUint32(0) === 0x51607 || v.getUint32(0) === 0x51600) { const n = v.getUint16(24); for (let i = 0; i < n && 38 + i * 12 <= b.length; i++) if (v.getUint32(26 + i * 12) === 2) { const o = v.getUint32(30 + i * 12); return b.subarray(o, o + v.getUint32(34 + i * 12)); } }
  if (b[0] === 0 && b[1] > 0 && b[1] < 64 && b[74] === 0 && b.length > 128) { const d = v.getUint32(83), r = v.getUint32(87), at = 128 + (d + 127 & ~127); if (r && at + r <= b.length + 127) return b.subarray(at, at + r); } return b;
}
export function resources(b: Bytes): Res[] {
  const r = new Reader(b, false), data = r.u32(), map = r.u32(), dl = r.u32(), ml = r.u32(); if (data < 16 || data + dl > b.length || map + ml > b.length + 16 || ml < 28) bad('This is not a Mac font suitcase.'); const types = map + r.seek(map + 24).u16(), nl = map + r.u16(), n = (r.seek(types).u16() + 1) & 0xffff, out: Res[] = [], list: [string, number, number][] = [];
  for (let i = 0; i < n; i++) list.push([r.str(4), r.u16() + 1, r.u16()]); for (const [type, c, at] of list) { for (let i = 0; i < c && out.length < 20000; i++) { r.seek(types + at + i * 12); const id = r.i16(), no = r.u16(), o = data + (r.u32() & 0xffffff); let name = ''; if (no !== 0xffff && nl + no < b.length) name = new TextDecoder('macintosh').decode(b.subarray(nl + no + 1, nl + no + 1 + b[nl + no])); const len = r.seek(o).u32(); out.push({ type, id, name, data: b.subarray(o + 4, o + 4 + len) }); } } return out;
}
/** A bitmap font as QuickDraw kept it: one long picture of all letters side by side. */
function strike(b: Bytes, name: string): { view: View; h: number } | null {
  const r = new Reader(b, false), type = r.u16(), first = r.u16(), last = r.u16(), kern = r.skip(2).i16(); r.skip(4); const h = r.u16(), ow = r.u16(); r.skip(6); const words = r.u16(), depth = type >> 2 & 3; if (last < first || last > 255 || !h || h > 256 || !words || depth) return null;
  const pic = r.pos, loc = pic + words * 2 * h, n = last - first + 2, tab = 16 + ow * 2, mac = enc('macintosh'), out: Dots[] = [], all = bits(b, pic, words * 16, h), at = (i: number) => r.seek(loc + i * 2).u16();
  for (let i = 0; i < n; i++) { const a = at(i), z = at(i + 1), o = r.seek(tab + i * 2).u8(), w = r.u8(); if (o === 255 && w === 255) continue; const gw = Math.max(0, z - a), ink = new Uint8Array(gw * h); if (z > words * 16) return null; for (let y = 0; y < h; y++) for (let x = 0; x < gw; x++) ink[y * gw + x] = all[y * words * 16 + a + x]; out.push({ code: i === n - 1 ? undefined : i + first < 128 ? i + first : mac(i + first), w: gw, h, x: kern + o, top: 0, adv: w, ink }); }
  return out.length ? { view: pixels(name, out, h), h } : null;
}
export async function suitcase({ bytes, name }: Input): Promise<Opened> {
  const res = resources(fork(bytes)), post = res.filter(r => r.type === 'POST').sort((a, z) => a.id - z.id);
  if (post.length) { const parts: Bytes[] = []; for (const p of post) { if (p.data[0] === 5) break; if (p.data[0] === 1 || p.data[0] === 2) parts.push(p.data.subarray(2)); } return readType1(concat(parts), name); }
  const fonts: { name: string; view: View; size: number }[] = []; let facts: Opened['facts'] = {};
  for (const r of res) if (r.type === 'sfnt') try { const t = tables(r.data), f = await face(r.data, t, r.name || name); if (!fonts.length) facts = f.facts; fonts.push({ name: f.name, view: f.view, size: 1e6 }); } catch { /* one damaged font */ }
  // A family names its members by number; bitmap ones are listed there with their size.
  const fam = new Map<number, [string, number, number]>(); for (const r of res) if (r.type === 'FOND' && r.data.length > 54) { const d = new Reader(r.data, false, 52), n = Math.min(d.u16() + 1, 200); for (let i = 0; i < n && d.left >= 6; i++) { const size = d.u16(), style = d.u16(), id = d.u16(); if (size) fam.set(id, [r.name, size, style]); } }
  if (!fonts.length) for (const r of res) if (r.type === 'NFNT' || r.type === 'FONT') try { const f = fam.get(r.id), old = r.type === 'FONT' ? res.find(x => x.type === 'FONT' && x.id === (r.id & ~127)) : null, base = f?.[0] || old?.name || r.name || name.replace(/\.[^.]+$/, ''), size = f?.[1] ?? (r.id & 127), s = strike(r.data, base); if (s) fonts.push({ name: `${base} ${size || s.h}`, view: s.view, size: size || s.h }); } catch { /* one damaged size */ }
  if (!fonts.length) bad('There are no letters in this suitcase.'); if (fonts[0].size < 1e6) fonts.sort((a, z) => z.size - a.size); return many(fonts, facts);
}
