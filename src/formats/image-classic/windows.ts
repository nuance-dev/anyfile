import { ascii, decodeText, Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { bad, packed, pal, planar, WB, type Pic } from './pix.ts';
import { dib } from './bmp.ts';

/** Pictures with hot spots from Windows help files, and their many-resolutions kind (.mrb). */
export function shg(b: Bytes): Pic {
  const r = new Reader(b), id = r.u16(); if (id !== 0x506c && id !== 0x706c) bad(); const n = r.u16(); if (!n || n > 64) bad(); const at = Array.from({ length: n }, () => r.u32()); let best: Pic | null = null, spots = 0;
  const cw = () => { const v = r.u8(); return v & 1 ? (v | r.u8() << 8) >> 1 : v >> 1; }, cd = () => { const v = r.u16(); return v & 1 ? (v + r.u16() * 65536 - 1) / 2 : v >> 1; };
  for (const o of at) try {
    r.seek(o); const kind = r.u8(), pack = r.u8(); if (kind !== 5 && kind !== 6) continue; cd(); cd(); cw(); const bits = cw(), w = cd(), h = cd(); let nc = cd(); cd(); const size = cd(), hs = cd(), so = r.u32(), ho = r.u32(); if (kind === 5) nc = 0; else if (!nc && bits <= 8) nc = 1 << bits; const colours = r.bytes(kind === 6 ? nc * 4 : 0), st = kind === 5 ? Math.ceil(w * bits / 16) * 2 : Math.ceil(w * bits / 32) * 4, need = st * h; if (w * h > 5e7 || pack > 3) bad(); let d: Bytes = b.subarray(o + so, o + so + size);
    if (pack & 2) { const u = new Uint8Array(need * 2 + 64); let p = 0, q = 0; while (p < d.length && q < u.length) { const f = d[p++]; for (let k = 0; k < 8 && p < d.length && q < u.length; k++) if (f >> k & 1) { const v = d[p] | d[p + 1] << 8; p += 2; const s = q - (v & 4095) - 1; if (s < 0) bad(); for (let i = 0; i < (v >> 12) + 3 && q < u.length; i++) u[q++] = u[s + i]; } else u[q++] = d[p++]; } d = u.subarray(0, q); }
    if (pack & 1) { const u = new Uint8Array(need); let p = 0, q = 0; while (p < d.length && q < need) { const c = d[p++], k = c & 127; if (c & 128) { u.set(d.subarray(p, Math.min(p + k, p + need - q)), q); p += k; } else u.fill(d[p++], q, q + k); q += k; } d = u; }
    let pic: Pic; if (kind === 5) pic = { w, h, rgba: packed(w, h, d, { bits, stride: st, pal: bits === 1 ? pal('000000 FFFFFF') : WB }) }; else { const f = new Uint8Array(40 + colours.length + need), v = new DataView(f.buffer); v.setUint32(0, 40, true); v.setInt32(4, w, true); v.setInt32(8, h, true); v.setUint16(12, 1, true); v.setUint16(14, bits, true); v.setUint32(32, nc, true); f.set(colours, 40); f.set(d.subarray(0, need), 40 + colours.length); pic = dib(f, 0, 40 + colours.length); }
    if (hs && ho) { const p = o + ho; if (b[p] === 1) spots = b[p + 1] | b[p + 2] << 8; } if (!best || w * h > best.w * best.h) best = pic;
  } catch (e) { if (at.length === 1) throw e; }
  if (!best) bad('a drawing, not a picture'); return { ...best!, facts: { 'Clickable areas': spots || undefined, Versions: n > 1 ? n : undefined } };
}
/** What was on the clipboard, saved by the Windows clipboard viewer. */
export function clp(b: Bytes): Pic | { text: string } {
  const r = new Reader(b); if (r.u16() !== 0xc350) bad(); const n = r.u16(), all: { f: number; at: number; len: number }[] = []; if (!n || n > 200) bad(); const nt = b.length >= 4 + n * 92 && (() => { const v = r.v; return n * 92 + 4 === v.getUint32(12, true); })(); for (let i = 0; i < n; i++) { const p = 4 + i * (nt ? 92 : 89); r.seek(p); const f = nt ? r.u32() : r.u16(), len = r.u32(), at = r.u32(); if (at + len <= b.length) all.push({ f, at, len }); }
  const get = (k: number) => all.find(a => a.f === k), D = get(8), T = get(13) ?? get(1) ?? get(7), M = get(2) ?? get(0x82); if (D) return dib(b.subarray(D.at, D.at + D.len), 0); if (T) { const s = b.subarray(T.at, T.at + T.len), t = T.f === 13 ? new TextDecoder('utf-16le').decode(s) : decodeText(s); return { text: t.split('\0')[0] }; }
  if (M) { r.seek(M.at); r.skip(2); const w = r.u16(), h = r.u16(), st = r.u16(), planes = r.u8(), bits = r.u8(); r.skip(4); if (planes === 1 && bits === 1) return { w, h, rgba: packed(w, h, b, { at: r.pos, stride: st, pal: pal('000000 FFFFFF') }) }; if (planes === 4 && bits === 1 && M.len >= 14 + st * 4 * h) return { w, h, rgba: planar(w, h, 4, b.subarray(r.pos), st, pal('000000 000080 008000 008080 800000 800080 808000 C0C0C0 808080 0000FF 00FF00 00FFFF FF0000 FF00FF FFFF00 FFFFFF')) }; } return bad(`nothing to show from ${ascii(b, 14, 20)}`);
}
