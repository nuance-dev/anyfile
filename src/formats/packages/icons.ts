// Pictures that stand for a package, taken from wherever the format keeps them.
import type { Bitmap, Bytes } from '../../core/types.ts';
import { ascii, Reader } from '../../core/bytes.ts';
import { icns, ico } from '../image-classic/ico.ts';

export const to64 = (b: Bytes) => { let s = ''; for (let i = 0; i < b.length; i += 0x6000) s += String.fromCharCode(...b.subarray(i, i + 0x6000)); return btoa(s); };
export function imageOf(b: Bytes, name = ''): Bitmap | undefined {
  try {
    const r = new Reader(b, false); if (r.u32() === 0x89504e47) { if (ascii(b, 12, 4) === 'CgBI') return; r.seek(16); return { w: r.u32(), h: r.u32(), blob: { type: 'image/png', data: b } }; }
    if (b[0] === 0xff && b[1] === 0xd8) return { w: 0, h: 0, blob: { type: 'image/jpeg', data: b } }; if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return { w: 0, h: 0, blob: { type: 'image/webp', data: b } }; if (ascii(b, 0, 4) === 'GIF8') return { w: b[6] | b[7] << 8, h: b[8] | b[9] << 8, blob: { type: 'image/gif', data: b } };
    if (ascii(b, 0, 2) === 'BM') { const l = new Reader(b, true, 18); return { w: l.i32(), h: Math.abs(l.i32()), blob: { type: 'image/bmp', data: b } }; }
    if (ascii(b, 0, 4) === 'icns') { const p = icns(b); return { w: p.w, h: p.h, rgba: p.rgba, blob: p.blob as Bitmap['blob'] }; } if (!b[0] && !b[1] && b[2] === 1 && !b[3]) { const p = ico(b); return { w: p.w, h: p.h, rgba: p.rgba, blob: p.blob as Bitmap['blob'] }; }
    if (/\.svg$/i.test(name) || /^\s*(<\?xml|<svg|<!--|<!DOCTYPE svg)/.test(ascii(b, 0, 80)) && ascii(b, 0, Math.min(b.length, 4096)).includes('<svg')) return { w: 128, h: 128, blob: { type: 'image/svg+xml', data: b } };
  } catch { /* no picture then */ }
}

/** The first icon of a Windows program, rebuilt as an .ico. */
export function exeIcon(b: Bytes): Bitmap | undefined {
  try {
    const r = new Reader(b); if (r.str(2) !== 'MZ') return; const pe = r.seek(60).u32(); if (r.seek(pe).str(4) !== 'PE\0\0') return; r.skip(2); const ns = r.u16(); r.skip(12); const os = r.u16(); r.skip(2); const opt = r.pos, wide = r.u16() === 0x20b, rva = r.seek(opt + (wide ? 112 : 96) + 16).u32(); if (!rva) return;
    const secs = Array.from({ length: Math.min(ns, 96) }, (_, i) => { r.seek(opt + os + i * 40 + 8); return { vs: r.u32(), va: r.u32(), rs: r.u32(), at: r.u32() }; }), off = (v: number) => { const s = secs.find(x => v >= x.va && v < x.va + Math.max(x.vs, x.rs)); if (!s) throw new Error('damaged'); return v - s.va + s.at; }, base = off(rva);
    const dir = (at: number) => { r.seek(base + at + 12); const n = r.u16() + r.u16(); return Array.from({ length: Math.min(n, 4096) }, () => ({ id: r.u32(), to: r.u32() })); }, leaf = (to: number): Bytes => { let t = to, k = 0; while (t >>> 31 && k++ < 4) t = dir(t & 0x7fffffff)[0].to; const v = r.seek(base + t).u32(), n = r.u32(); return r.seek(off(v)).bytes(n); };
    const top = dir(0), group = top.find(e => e.id === 14), icons = top.find(e => e.id === 3); if (!group || !icons) return; const g = leaf(group.to), parts = new Map(dir(icons.to & 0x7fffffff).map(e => [e.id, e.to])), q = new Reader(g, true, 4), n = q.u16(), heads: Bytes[] = [], datas: Bytes[] = [];
    for (let i = 0; i < n; i++) { const h = q.bytes(12), id = q.u16(), to = parts.get(id); if (to === undefined) continue; heads.push(h); datas.push(leaf(to)); } const out = new Uint8Array(6 + heads.length * 16 + datas.reduce((a, d) => a + d.length, 0)), v = new DataView(out.buffer); v.setUint16(2, 1, true); v.setUint16(4, heads.length, true); let at = 6 + heads.length * 16; heads.forEach((h, i) => { out.set(h.subarray(0, 8), 6 + i * 16); v.setUint32(14 + i * 16, datas[i].length, true); v.setUint32(18 + i * 16, at, true); out.set(datas[i], at); at += datas[i].length; }); return imageOf(out);
  } catch { /* no picture then */ }
}

/** Apple squeezes PNGs its own way: raw deflate, blue first, colours already multiplied. */
export async function applePng(b: Bytes): Promise<Bitmap | undefined> {
  if (ascii(b, 1, 3) !== 'PNG') return; if (ascii(b, 12, 4) !== 'CgBI') return imageOf(b); const { inflateSync } = await import('fflate'), r = new Reader(b, false, 8), parts: Bytes[] = []; let w = 0, h = 0, kind = 0, lace = 0;
  while (r.left >= 12) { const n = r.u32(), t = r.str(4), d = r.bytes(n); r.u32(); if (t === 'IHDR') { const q = new Reader(d, false); w = q.u32(); h = q.u32(); q.u8(); kind = q.u8(); q.u16(); lace = q.u8(); } else if (t === 'IDAT') parts.push(d); } if (!w || w * h > 1e8 || lace || kind !== 6 && kind !== 2) return; const ch = kind === 6 ? 4 : 3;
  let len = 0; for (const p of parts) len += p.length; const all = new Uint8Array(len); len = 0; for (const p of parts) { all.set(p, len); len += p.length; } const d = inflateSync(all, { out: new Uint8Array((w * ch + 1) * h) }), out = new Uint8Array(w * h * 4), st = w * ch; let prev = new Uint8Array(st);
  for (let y = 0; y < h; y++) { const f = d[y * (st + 1)], row = d.slice(y * (st + 1) + 1, (y + 1) * (st + 1)); for (let i = 0; i < st; i++) { const a = i >= ch ? row[i - ch] : 0, u = prev[i], c = i >= ch ? prev[i - ch] : 0; if (f === 1) row[i] += a; else if (f === 2) row[i] += u; else if (f === 3) row[i] += a + u >> 1; else if (f === 4) { const p = a + u - c, pa = Math.abs(p - a), pu = Math.abs(p - u), pc = Math.abs(p - c); row[i] += pa <= pu && pa <= pc ? a : pu <= pc ? u : c; } } for (let x = 0; x < w; x++) { const o = (y * w + x) * 4, i = x * ch, al = ch === 4 ? row[i + 3] : 255, k = al ? 255 / al : 0; out[o] = Math.min(255, row[i + 2] * k + .5); out[o + 1] = Math.min(255, row[i + 1] * k + .5); out[o + 2] = Math.min(255, row[i] * k + .5); out[o + 3] = al; } prev = row; }
  return { w, h, rgba: out };
}
