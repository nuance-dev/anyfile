import { Reader } from '../../core/bytes.ts';
import type { Bitmap, Bytes, Cell, Opened, View } from '../../core/types.ts';
import { blob, words } from './kit.ts';

const find = (b: Bytes, sig: number[], to: number) => { outer: for (let i = 0; i < Math.min(to, b.length - 30); i++) { for (let j = 0; j < sig.length; j++) if (b[i + j] !== sig[j]) continue outer; return i; } return -1; };
/** A picture kept in a field, often behind a wrapper of the program that put it there. */
export function picture(b: Bytes): Bitmap | null {
  try {
    let i = find(b, [0x89, 0x50, 0x4e, 0x47], 600); if (i >= 0) { const r = new Reader(b, false, i + 16); return { w: r.u32(), h: r.u32(), blob: { type: 'image/png', data: b.slice(i) } }; }
    i = find(b, [0x47, 0x49, 0x46, 0x38], 600); if (i >= 0) { const r = new Reader(b, true, i + 6); return { w: r.u16(), h: r.u16(), blob: { type: 'image/gif', data: b.slice(i) } }; }
    i = find(b, [0x42, 0x4d], 600); if (i >= 0) { const r = new Reader(b, true, i + 2), n = r.u32(), w = r.seek(i + 18).i32(), h = Math.abs(r.i32()); if (r.u16() === 1 && n > 54 && w > 0 && w < 20000 && h > 0 && h < 20000) return { w, h, blob: { type: 'image/bmp', data: b.slice(i, i + Math.max(n, 54)) } }; }
    i = find(b, [0xff, 0xd8, 0xff], 600); if (i >= 0) { const r = new Reader(b, false, i + 2); while (r.left > 9) { if (r.u8() !== 0xff) break; const m = r.u8(), n = r.u16(); if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { r.skip(1); const h = r.u16(), w = r.u16(); return { w, h, blob: { type: 'image/jpeg', data: b.slice(i) } }; } r.skip(n - 2); } }
  } catch { /* not a picture after all */ } return null;
}
/** A field of bytes in words. */
export const held = (b: Bytes): string => { const p = b.length > 60 && picture(b); return p ? `Picture, ${p.w} × ${p.h}` : blob(b); };
/** Records that carry a picture, as cards beside the table. */
export function cards(from: { names: string[]; rows: (Cell | Bytes)[][] }[]): Opened['also'] {
  const out: { title?: string; lines: [string, string][]; image?: Bitmap }[] = [];
  for (const t of from) for (const r of t.rows) {
    if (out.length >= 200) break; let image: Bitmap | null = null; for (const v of r) if (v instanceof Uint8Array && (image = picture(v))) break; if (!image) continue;
    const say = r.map((v, i) => [t.names[i], v instanceof Uint8Array || v === null ? '' : String(v)] as [string, string]).filter(([, v]) => v), title = say.find(([, v]) => /\p{L}{2}/u.test(v) && v.length < 60);
    out.push({ title: title?.[1], lines: say.filter(l => l !== title).slice(0, 6), image });
  }
  return out.length ? [{ name: 'Pictures', view: { kind: 'cards', cards: out } }] : undefined;
}

/** A record of the Caffe kind: size, then one plane of bytes for each colour (blue first), or a whole picture file. */
function datum(b: Bytes): { image: Bitmap; label?: number } | null {
  const r = new Reader(b), n: Record<number, number> = {}; let data: Bytes | null = null; if (b[0] !== 8) return null;
  const int = () => { let v = 0, k = 1; for (let i = 0; i < 10; i++) { const c = r.u8(); v += (c & 127) * k; if (c < 128) return v; k *= 128; } throw new Error('damaged'); };
  try { while (!r.end) { const t = int(), f = t >> 3; if ((t & 7) === 0 && f < 8) n[f] = int(); else if ((t & 7) === 2 && f === 4) data = r.bytes(int()); else return null; } } catch { return null; }
  if (!data) return null; const label = n[5], whole = picture(data); if (whole) return { image: whole, label }; const [c, h, w] = [n[1], n[2], n[3]]; if (c !== 1 && c !== 3 || !(w > 0 && h > 0) || w * h * c !== data.length) return null;
  const rgba = new Uint8Array(w * h * 4), k = w * h; for (let i = 0; i < k; i++) { rgba[i * 4] = data[c === 3 ? 2 * k + i : i]; rgba[i * 4 + 1] = data[c === 3 ? k + i : i]; rgba[i * 4 + 2] = data[i]; rgba[i * 4 + 3] = 255; } return { image: { w, h, rgba }, label };
}
/** A store of pictures, as sets for teaching machines are. Texts kept under the same number go with their picture. */
export function pictured(list: [string, Bytes][]): Extract<View, { kind: 'cards' }> | null {
  const cards: Extract<View, { kind: 'cards' }>['cards'] = [], by = new Map(list.filter(e => e[1].length < 400)), full = list.filter(e => e[1].length > 60); if (!full.length || !full.slice(0, 3).every(([, v]) => datum(v) || picture(v))) return null; let room = 64e6;
  for (const [key, v] of full) { if (cards.length >= 400 || room < 0) break; const d = datum(v), image = d?.image ?? picture(v); if (!image) continue; room -= v.length; const twin = /^image/i.test(key) ? by.get(key.replace(/^image/i, 'label')) : undefined; cards.push({ title: (twin && words(twin)) || key.replace(/^\d+(_\d+)?[\/_-](?=.*\p{L})/u, '').replace(/\.(jpe?g|png|bmp|gif|webp)$/i, ''), lines: d?.label !== undefined ? [['Label', String(d.label)]] : [], image }); }
  return cards.length ? { kind: 'cards', cards } : null;
}
