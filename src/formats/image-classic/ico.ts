import { ascii, Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { bad, room, type Pic } from './pix.ts';
import { dib } from './bmp.ts';

type One = { w: number; h: number; rgba?: Uint8Array; blob?: { type: string; data: Bytes }; deep: number };
const isPng = (b: Bytes, p = 0) => b[p] === 0x89 && b[p + 1] === 0x50 && b[p + 2] === 0x4e;
export const pngSize = (b: Bytes) => { const r = new Reader(b, false, 16); return { w: r.u32(), h: r.u32() }; };
/** Biggest first; the biggest is the picture, the rest are kept beside it. */
export function sizes(all: One[], facts: Pic['facts'] = {}): Pic {
  if (!all.length) bad('empty'); all.sort((a, b) => b.w * b.h - a.w * a.h || b.deep - a.deep); const t = all[0], seen = new Set<string>(), uniq = all.filter(a => { const k = `${a.w}x${a.h}`; return !seen.has(k) && !!seen.add(k); });
  return { w: t.w, h: t.h, rgba: t.rgba, blob: t.blob, pixelated: t.w <= 64, facts: { Sizes: uniq.length > 1 ? uniq.map(u => u.w).join(', ') : undefined, ...facts }, also: uniq.length > 1 ? [{ name: 'All sizes', pics: uniq.map(u => ({ ...u, name: `${u.w}` })) }] : undefined };
}
function one(b: Bytes, deep: number): One {
  if (isPng(b)) return { ...pngSize(b), blob: { type: 'image/png', data: b }, deep: 32 };
  const r = new Reader(b), hs = r.u32(), bpp = r.seek(hs === 12 ? 10 : 14).u16(), p = dib(b, 0, 0, true), { w, h, rgba } = p; let clear = bpp !== 32; if (bpp === 32) { clear = true; for (let i = 3; i < rgba!.length; i += 4) if (rgba![i]) { clear = false; break; } }
  if (clear) { // the mask below the colours: 1 is see-through
    const n = bpp <= 8 ? (hs === 12 ? 1 << bpp : r.seek(32).u32() || 1 << bpp) * (hs === 12 ? 3 : 4) : 0, at = hs + n + Math.floor((w * bpp + 31) / 32) * 4 * h, st = Math.floor((w + 31) / 32) * 4;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const j = at + (h - 1 - y) * st + (x >> 3), m = j < b.length ? b[j] >> (7 - (x & 7)) & 1 : 0, q = (y * w + x) * 4; if (!m) rgba![q + 3] = 255; else { const lit = rgba![q] | rgba![q + 1] | rgba![q + 2]; rgba![q + 3] = lit ? 128 : 0; if (lit) rgba!.fill(128, q, q + 3); } }
  }
  return { w, h, rgba, deep: deep || bpp };
}
export function ico(b: Bytes): Pic {
  const r = new Reader(b); r.skip(2); const kind = r.u16(), n = r.u16(), all: One[] = []; let hot = ''; if (kind !== 1 && kind !== 2 || !n || n > 4096) bad('not an icon');
  for (let i = 0; i < n && r.left >= 16; i++) { r.skip(4); const a = r.u16(), c = r.u16(), size = r.u32(), off = r.u32(); try { all.push(one(b.subarray(off, off + size), kind === 1 ? c : 0)); if (kind === 2 && !hot) hot = `${a}, ${c}`; } catch { /* one damaged size does not spoil the others */ } }
  return sizes(all, kind === 2 ? { Hotspot: hot } : {});
}
/** The windows 1 and 2 icon and cursor, before there were colours. */
export function oldIcon(b: Bytes): Pic {
  const r = new Reader(b), kind = r.u8(), fmt = r.u8(); if (kind !== 1 && kind !== 3) bad(); r.skip(4); let at = 14; if (fmt === 2) { r.seek(6); } r.seek(6); const w = r.u16(), h = r.u16(), st = r.u16(); if (st < w / 8 || w > 256 || h > 256 || at + st * h * 2 > b.length) bad(); const out = room(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const g = (o: number) => b[o + y * st + (x >> 3)] >> (7 - (x & 7)) & 1, m = g(at), c = g(at + st * h), q = (y * w + x) * 4; if (m && c) out.fill(128, q, q + 4); else { out.fill(c ? 255 : 0, q, q + 3); out[q + 3] = m ? 0 : 255; } }
  return { w, h, rgba: out, pixelated: true };
}
export function ani(b: Bytes): Pic {
  const r = new Reader(b); if (r.str(4) !== 'RIFF') bad(); r.skip(4); if (r.str(4) !== 'ACON') bad(); let rate = 6, steps = 0, rates: number[] = [], seq: number[] = [], flags = 1, title: string | undefined, by: string | undefined; const pics: Pic[] = [];
  const walk = (end: number) => { while (r.pos + 8 <= end) { const id = r.str(4), n = r.u32(), p = r.pos, e = Math.min(p + n, end);
    if (id === 'LIST') { r.skip(4); walk(e); } else if (id === 'anih') { r.skip(8); steps = r.u32(); r.skip(16); rate = r.u32(); flags = r.u32(); } else if (id === 'rate') while (r.pos + 4 <= e) rates.push(r.u32()); else if (id === 'seq ') while (r.pos + 4 <= e) seq.push(r.u32());
    else if (id === 'icon') { const c = b.subarray(p, e); pics.push(c[2] === 1 || c[2] === 2 ? ico(c) : { ...dib(c, 0, 0, true) }); } else if (id === 'INAM') title = ascii(b, p, n).split('\0')[0].trim(); else if (id === 'IART') by = ascii(b, p, n).split('\0')[0].trim();
    r.seek(e + (n & 1)); } };
  walk(b.length); if (!pics.length) bad('empty'); const { w, h } = pics[0], same = pics.map(p => p.w === w && p.h === h ? p.rgba! : (() => { const o = room(w, h); if (p.rgba) for (let y = 0; y < Math.min(h, p.h); y++) o.set(p.rgba.subarray(y * p.w * 4, y * p.w * 4 + Math.min(w, p.w) * 4), y * w * 4); return o; })());
  if (!(flags & 1) && !pics[0].rgba) bad(); if (!seq.length) seq = pics.map((_, i) => i); if (steps && steps < seq.length) seq.length = steps;
  const frames = seq.slice(0, 2000).filter(i => i < same.length).map((i, k) => ({ rgba: same[i], ms: Math.max(1, Math.min(rates[k] ?? rate, 600)) * 1000 / 60 }));
  return { w, h, rgba: same[0], blob: pics[0].blob, frames: frames.length > 1 && !pics[0].blob ? frames : undefined, pixelated: w <= 64, facts: { Title: title || undefined, Artist: by || undefined, Frames: frames.length } };
}

// Classic Mac icons: the system palettes, then the pieces of an icon family.
export const MAC16 = Uint8Array.from('FFFFFF FCF305 FF6402 DD0806 F20884 4600A5 0000D4 02ABEA 1FB714 006411 562C05 90713A C0C0C0 808080 404040 000000'.split(' ').flatMap(h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16))));
export const MAC256 = (() => { const p: number[] = [], L = [255, 204, 153, 102, 51, 0], T = [238, 221, 187, 170, 136, 119, 85, 68, 34, 17]; for (const r of L) for (const g of L) for (const b of L) if (r || g || b) p.push(r, g, b); for (const k of [0, 1, 2]) for (const t of T) p.push(k === 0 ? t : 0, k === 1 ? t : 0, k === 2 ? t : 0); for (const t of T) p.push(t, t, t); p.push(0, 0, 0); return Uint8Array.from(p); })();
const RLE: Record<string, [number, string]> = { is32: [16, 's8mk'], il32: [32, 'l8mk'], ih32: [48, 'h8mk'], it32: [128, 't8mk'], icp4: [16, 's8mk'], icp5: [32, 'l8mk'] };
const OLD: Record<string, [number, number, number, string]> = { 'ICN#': [32, 32, 1, 'ICN#'], icl4: [32, 32, 4, 'ICN#'], icl8: [32, 32, 8, 'ICN#'], 'ics#': [16, 16, 1, 'ics#'], ics4: [16, 16, 4, 'ics#'], ics8: [16, 16, 8, 'ics#'], 'icm#': [16, 12, 1, 'icm#'], icm4: [16, 12, 4, 'icm#'], icm8: [16, 12, 8, 'icm#'], 'ich#': [48, 48, 1, 'ich#'], ich4: [48, 48, 4, 'ich#'], ich8: [48, 48, 8, 'ich#'], ICON: [32, 32, 1, ''] };
const channels = (d: Bytes, n: number, k: number, from = 0) => { const o = new Uint8Array(n * k); let i = from, q = 0; while (i < d.length && q < o.length) { const c = d[i++]; if (c >= 128) { o.fill(d[i++], q, q += c - 125); } else { o.set(d.subarray(i, Math.min(i + c + 1, i + o.length - q)), q); q += c + 1; i += c + 1; } } return o; };
export function icns(b: Bytes): Pic {
  const r = new Reader(b, false); if (r.str(4) !== 'icns') bad(); const end = Math.min(r.u32() || b.length, b.length), parts = new Map<string, Bytes>(), all: One[] = []; let skipped = 0, dark = false;
  while (r.pos + 8 <= end) { const id = r.str(4), n = r.u32(); if (n < 8) break; if (!parts.has(id)) parts.set(id, b.subarray(r.pos, r.pos + n - 8)); if (id === '\xfd\xd9\x2f\xa8') dark = true; r.skip(n - 8); }
  for (const [id, d] of parts) try {
    if (isPng(d)) all.push({ ...pngSize(d), blob: { type: 'image/png', data: d }, deep: 33 });
    else if (d[0] === 0 && d[4] === 0x6a && d[5] === 0x50 || d[0] === 0xff && d[1] === 0x4f) skipped++;
    else if (ascii(d, 0, 4) === 'ARGB') { const s = id === 'ic04' ? 16 : id === 'ic05' ? 32 : id === 'icsb' ? 18 : 0; if (!s) continue; const n = s * s, c = channels(d, n, 4, 4), o = room(s, s); for (let i = 0; i < n; i++) { o[i * 4 + 3] = c[i]; for (let k = 0; k < 3; k++) o[i * 4 + k] = c[n * (k + 1) + i]; } all.push({ w: s, h: s, rgba: o, deep: 32 }); }
    else if (RLE[id]) { const [s, mk] = RLE[id], n = s * s, raw = d.length >= n * 4, c = raw ? null : channels(d, n, 3, id === 'it32' && !(d[0] | d[1] | d[2] | d[3]) ? 4 : 0), m = parts.get(mk), o = room(s, s); for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) o[i * 4 + k] = c ? c[n * k + i] : d[i * 4 + k + 1]; o[i * 4 + 3] = m && m.length >= n ? m[i] : 255; } all.push({ w: s, h: s, rgba: o, deep: 24 }); }
    else if (OLD[id]) { const [w, h, bits, mk] = OLD[id], P = bits === 8 ? MAC256 : bits === 4 ? MAC16 : MAC16.subarray(0, 3), m = mk ? parts.get(mk) : undefined, o = room(w, h), half = w * h / 8; if (d.length < w * h * bits / 8) continue;
      for (let i = 0; i < w * h; i++) { const v = bits === 1 ? (d[i >> 3] >> (7 - (i & 7)) & 1) * 15 : bits === 4 ? d[i >> 1] >> (i & 1 ? 0 : 4) & 15 : d[i], q = bits === 1 ? MAC16 : P; o[i * 4] = q[v * 3]; o[i * 4 + 1] = q[v * 3 + 1]; o[i * 4 + 2] = q[v * 3 + 2]; o[i * 4 + 3] = m && m.length >= half * 2 ? (m[half + (i >> 3)] >> (7 - (i & 7)) & 1) * 255 : 255; } all.push({ w, h, rgba: o, deep: bits }); }
  } catch { /* the other sizes may be fine */ }
  if (!all.length) bad(skipped ? 'only JPEG 2000 inside' : 'empty'); return sizes(all, { 'Dark version': dark ? 'Yes' : undefined, 'Left out': skipped ? `${skipped} sizes kept as JPEG 2000` : undefined });
}
export function xcursor(b: Bytes): Pic {
  const r = new Reader(b); if (r.str(4) !== 'Xcur') bad(); r.seek(r.u32()); r.seek(12); const n = r.u32(), all: (One & { nominal: number; ms: number })[] = []; let total = 0, note: string | undefined;
  for (let i = 0; i < Math.min(n, 4096); i++) { r.seek(16 + i * 12); const type = r.u32(), nominal = r.u32(), at = r.u32(); r.seek(at); const hs = r.u32();
    if (type === 0xfffe0001) { r.skip(8); const l = r.u32(); if (nominal !== 1) note ??= r.text(Math.min(l, 200)); } if (type !== 0xfffd0002) continue;
    r.skip(12); const w = r.u32(), h = r.u32(); r.skip(8); const ms = r.u32(), o = room(w, h, b, 1); if ((total += w * h) > 1e8) bad('too big'); r.seek(at + hs); const d = r.bytes(w * h * 4);
    for (let q = 0; q < o.length; q += 4) { const a = d[q + 3]; o[q + 3] = a; if (a) { const f = 255 / a; o[q] = Math.min(255, d[q + 2] * f + .5); o[q + 1] = Math.min(255, d[q + 1] * f + .5); o[q + 2] = Math.min(255, d[q] * f + .5); } } all.push({ w, h, rgba: o, deep: 32, nominal, ms }); }
  if (!all.length) bad('empty'); const big = Math.max(...all.map(a => a.nominal)), f = all.filter(a => a.nominal === big && a.w === all.find(x => x.nominal === big)!.w), firsts = [...new Map(all.slice().reverse().map(a => [a.nominal, a])).values()], p = sizes(firsts, { Frames: f.length > 1 ? f.length : undefined, Note: note });
  if (f.length > 1) return { ...p, w: f[0].w, h: f[0].h, rgba: f[0].rgba, frames: f.filter(a => a.h === f[0].h).map(a => ({ rgba: a.rgba!, ms: a.ms || 50 })) }; return p;
}
