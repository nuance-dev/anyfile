import { Reader, ascii } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { decode, enough, flip, indexed, masked, px, type Px } from './pix.ts';
import { film, packed, sheet, show, wrapped } from './lay.ts';

const rgb = (d: Bytes, clear = -1) => { const n = Math.min(256, Math.floor(d.length / 3)), o = new Uint8ClampedArray(1024); for (let i = 0; i < n; i++) { o[i * 4] = d[i * 3]; o[i * 4 + 1] = d[i * 3 + 1]; o[i * 4 + 2] = d[i * 3 + 2]; o[i * 4 + 3] = i === clear ? 0 : 255; } return o; };

/** Blizzard: Warcraft III and World of Warcraft. */
export async function blp(b: Bytes, id: string): Promise<Opened> {
  const r = new Reader(b, true, 4), kind = r.u32(); let enc, ad, at = 0, w, h; if (id === 'blp1') { ad = r.u32(); w = r.u32(); h = r.u32(); r.skip(8); enc = kind === 0 ? 0 : 1; } else { enc = r.u8(); ad = r.u8(); at = r.u8(); r.u8(); w = r.u32(); h = r.u32(); if (kind === 0) enc = 0; } const off = r.u32(); r.skip(60); const len = r.u32(); r.skip(60); px(w, h); const d = b.subarray(off, off + len);
  if (enc === 0) { const n = r.u32(); if (n > 65536) throw new Error('damaged'); const head = r.bytes(n), all = new Uint8Array(n + d.length); all.set(head); all.set(d, n); const j = (await import('./jpg.ts')).channels(all), o = px(j.w, j.h), [B, G, R, A] = j.n === 1 ? [j.data[0], j.data[0], j.data[0]] : j.data; for (let i = 0; i < j.w * j.h; i++) { o.rgba[i * 4] = R[i]; o.rgba[i * 4 + 1] = G[i]; o.rgba[i * 4 + 2] = B[i]; o.rgba[i * 4 + 3] = A && ad ? A[i] : 255; } return show(o, { Compression: 'JPEG' }); }
  if (enc === 1) { const p = r.bytes(1024), pal = new Uint8ClampedArray(1024), n = w * h, q = enough(d, n + Math.ceil(n * ad / 8)); for (let i = 0; i < 256; i++) pal.set([p[i * 4 + 2], p[i * 4 + 1], p[i * 4], 255], i * 4); const o = indexed(w, h, i => q[i], pal); if (ad) for (let i = 0; i < n; i++) o.rgba[i * 4 + 3] = ad === 1 ? (q[n + (i >> 3)] >> (i & 7) & 1) * 255 : ad === 4 ? (q[n + (i >> 1)] >> (i & 1) * 4 & 15) * 17 : q[n + i]; return show(o, { Colours: '256 colours' }); }
  const f = enc === 2 ? (at === 7 ? 'bc3' : at === 1 ? 'bc2' : ad ? 'bc1' : 'bc1x') : 'bgra8'; return show(await decode(f, d, w, h), { Compression: packed(f) });
}

/** Content for XNA and MonoGame games: textures, the sheets fonts are drawn from, and sounds. */
export async function xnb(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, 4), ver = r.u8(), fl = r.u8(); r.u32(); let d: Bytes = b.subarray(10);
  if (fl & 0xc0) {
    const n = r.u32(); if (n > 1e9 || n > b.length * 1200) throw new Error('damaged'); const out = new Uint8Array(n), z = await import('./lz.ts');
    if (fl & 0x40) z.lz4(b.subarray(14), out); else { const x = new z.Lzx(); let o = 0; while (o < n && r.left > 2) { let size = 32768, c = r.u8(); if (c === 255) { size = r.u16(false); c = r.u16(false); } else c = c << 8 | r.u8(); if (!c || !size) break; o = x.frame(r.bytes(c), out, o, Math.min(size, n - o)); } } d = out;
  }
  const q = new Reader(d), names = Array.from({ length: Math.min(q.varint(), 256) }, () => { const s = q.str(q.varint()); q.u32(); return s.split(',')[0].split('`')[0].split('.').pop()!; }); q.varint(); const next = () => names[q.varint() - 1];
  let kind = next(); const font = kind === 'SpriteFontReader'; if (font) kind = next();
  if (kind === 'SoundEffectReader') { const fmt = q.bytes(q.u32()), pcm = q.bytes(q.u32()), o = new Uint8Array(28 + fmt.length + pcm.length), v = new DataView(o.buffer), t = (p: number, s: string) => { for (let i = 0; i < 4; i++) o[p + i] = s.charCodeAt(i); }; t(0, 'RIFF'); v.setUint32(4, o.length - 8, true); t(8, 'WAVE'); t(12, 'fmt '); v.setUint32(16, fmt.length, true); o.set(fmt, 20); t(20 + fmt.length, 'data'); v.setUint32(24 + fmt.length, pcm.length, true); o.set(pcm, 28 + fmt.length); return { view: { kind: 'audio', blob: { type: 'audio/wav', data: o } } }; }
  if (kind !== 'Texture2DReader') throw new Error(`${kind} is not a picture`);
  const code = q.u32(), w = q.u32(), h = q.u32(), mips = q.u32(), n = q.u32(), f = (ver < 5 ? { 1: 'bgra8', 28: 'bc1', 30: 'bc2', 32: 'bc3', 15: 'a8' } as Record<number, string> : { 0: 'rgba8', 1: 'rgb565', 2: 'argb1555', 3: 'argb4', 4: 'bc1', 5: 'bc2', 6: 'bc3', 9: 'rgb10a2', 10: 'rg16', 11: 'rgba16', 12: 'a8', 13: 'r32f', 15: 'rgba32f', 16: 'r16f', 18: 'rgba16f', 60: 'etc1', 70: 'bc1', 80: 'atce', 81: 'atci', 90: 'etc2', 93: 'etc2a8', 96: 'astc4x4' } as Record<number, string>)[code]; if (!f) throw new Error(`layout ${code} is not known`); void mips;
  return show(straight(await decode(f, q.bytes(Math.min(n, q.left)), w, h)), { Compression: packed(f), Kind: font ? 'Font sheet' : undefined });
}
/** Colours already multiplied by their transparency are divided back, or soft edges would look dirty. */
function straight(o: Px): Px { const a = o.rgba; let soft = false; for (let i = 0; i < a.length; i += 4) { const k = a[i + 3] + 1; if (a[i] > k || a[i + 1] > k || a[i + 2] > k) return o; if (k > 8 && k < 250) soft = true; } if (soft) for (let i = 0; i < a.length; i += 4) { const k = a[i + 3]; if (k && k < 255) for (let c = 0; c < 3; c++) a[i + c] = a[i + c] * 255 / k; } return o; }

/** Quake II walls, and the Quake and Half-Life textures they grew from. */
export async function wal(b: Bytes): Promise<Opened> { const r = new Reader(b, true), name = r.text(32), w = r.u32(), h = r.u32(), at = r.u32(); r.skip(12); const next = r.text(32), d = enough(b.subarray(at), w * h); return show(indexed(w, h, i => d[i], rgb((await import('./quake.ts')).Q2)), { Name: name, 'Next frame': next }); }
export async function mip(b: Bytes): Promise<Opened> { const r = new Reader(b), name = r.text(16), w = r.u32(), h = r.u32(), at = r.u32(); r.skip(8); const last = r.u32(), end = last + (w >> 3) * (h >> 3), own = end + 2 + 768 <= b.length && (b[end] | b[end + 1] << 8) === 256, pal = own ? b.subarray(end + 2) : (await import('./quake.ts')).Q1, d = enough(b.subarray(at), w * h); return show(indexed(w, h, i => d[i], rgb(pal, name[0] === '{' ? 255 : -1)), { Name: name, Game: own ? 'Half-Life' : 'Quake' }); }
export async function lmp(b: Bytes): Promise<Opened> { const r = new Reader(b), w = r.u32(), h = r.u32(); px(w, h); const d = enough(b.subarray(8), w * h); return show(indexed(w, h, i => d[i], rgb((await import('./quake.ts')).Q1, 255))); }
export async function spr(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, 4), v = r.u32(), hl = v === 2; if (v !== 1 && v !== 2) throw new Error('unknown version'); r.u32(); const how = hl ? r.u32() : 0; r.f32(); const W = r.u32(), H = r.u32(), n = r.u32(); r.skip(8); let pal; if (hl) { const c = Math.min(256, r.u16()); pal = rgb(r.bytes(c * 3), how === 3 ? 255 : -1); if (how === 2) for (let i = 0; i < 256; i++) pal.set([pal[1020], pal[1021], pal[1022], i], i * 4); } else pal = rgb((await import('./quake.ts')).Q1, 255);
  const out: { p: Px; x: number; y: number }[] = [], add = v === 2 && how === 1; let ms = 100; if (!n || n > 4096) throw new Error('impossible count'); const one = () => { const x = r.i32(), y = r.i32(), w = r.u32(), h = r.u32(); px(w, h); const d = r.bytes(w * h); out.push({ p: indexed(w, h, i => d[i], pal), x, y }); };
  for (let i = 0; i < n; i++) if (r.u32() === 0) one(); else { const k = r.u32(); if (k > 1024) throw new Error('damaged'); for (let j = 0; j < k; j++) { const t = r.f32() * 1000; if (!j && t > 10) ms = t; } for (let j = 0; j < k; j++) one(); }
  if (add) for (const { p } of out) for (let i = 0; i < p.rgba.length; i += 4) p.rgba[i + 3] = Math.max(p.rgba[i], p.rgba[i + 1], p.rgba[i + 2]);
  const same = out.every(o => o.p.w === out[0].p.w && o.p.h === out[0].p.h && o.x === out[0].x && o.y === out[0].y); if (same) return film(out.map(o => o.p), ms);
  const L = Math.min(...out.map(o => o.x)), T = Math.max(...out.map(o => o.y)), cw = Math.max(W, ...out.map(o => o.x + o.p.w - L)), ch = Math.max(H, ...out.map(o => T - o.y + o.p.h)); if (cw * ch * out.length > 2e8) throw new Error('too large'); return film(out.map(o => { const c = px(cw, ch), X = o.x - L, Y = T - o.y; for (let y = 0; y < o.p.h; y++) c.rgba.set(o.p.rgba.subarray(y * o.p.w * 4, (y + 1) * o.p.w * 4), ((Y + y) * cw + X) * 4); return c; }), ms);
}
/** Heretic II keeps its own palette in the file; its successor keeps full colour. */
export function m8(b: Bytes): Opened { const r = new Reader(b, true, 4), name = r.text(32), w = r.u32(); r.skip(60); const h = r.u32(); r.skip(60); const at = r.u32(); r.skip(60 + 32); const pal = rgb(r.bytes(768)), d = enough(b.subarray(at), w * h); return show(indexed(w, h, i => d[i], pal), { Name: name }); }
export async function m32(b: Bytes): Promise<Opened> { const r = new Reader(b, true, 4), name = r.text(128); r.seek(4 + 512); const w = r.u32(); r.skip(60); const h = r.u32(); r.skip(60); return show(await decode('rgba8', b.subarray(r.u32()), w, h), { Name: name }); }

/** Arma, DayZ and Operation Flashpoint. */
export async function paa(b: Bytes): Promise<Opened> {
  const r = new Reader(b), z = await import('./lz.ts'); let code = r.u16(), swiz: number[] | null = null; const KIND: Record<number, string> = { 0xff01: 'bc1', 0xff02: 'bc2', 0xff03: 'bc2', 0xff04: 'bc3', 0xff05: 'bc3', 0x4444: 'argb4', 0x1555: 'argb1555', 0x8888: 'bgra8', 0x8080: 'la8' }; if (!KIND[code]) { r.seek(0); code = 0; }
  while (r.left > 12 && ascii(b, r.pos, 4) === 'GGAT') { r.skip(4); const t = r.str(4), d = r.bytes(r.u32()); if (t === 'ZIWS') swiz = [...d.subarray(0, 4)]; }
  const nc = r.u16(), pal = new Uint8ClampedArray(1024); for (let i = 0; i < nc; i++) { const B = r.u8(), G = r.u8(), R = r.u8(); if (i < 256) pal.set([R, G, B, 255], i * 4); }
  let w = r.u16(), h = r.u16(), old = false; if (w === 1234 && h === 8765) { old = true; w = r.u16(); h = r.u16(); } const packedLzo = !!(w & 0x8000); w &= 0x7fff; const d = r.bytes(Math.min(r.u24(), r.left)); if (!w || !h) throw new Error('no picture'); const f = KIND[code]; let o: Px;
  if (!f) { const out = new Uint8Array(w * h); if (old) z.lzss(d, out); else { let p = 0, k = 0; while (p < d.length && k < out.length) { const c = d[p++]; if (c & 128) { out.fill(d[p++], k, k += (c & 127) + 1); } else { out.set(d.subarray(p, Math.min(p + c + 1, p + out.length - k)), k); p += c + 1; k += c + 1; } } } o = indexed(w, h, i => out[i], pal); }
  else { const n = f.startsWith('bc') ? Math.ceil(w / 4) * Math.ceil(h / 4) * (f === 'bc1' ? 8 : 16) : w * h * (f === 'bgra8' ? 4 : 2); let q: Bytes = d; if (packedLzo) { q = new Uint8Array(n); z.lzo(d, q as Uint8Array); } else if (!f.startsWith('bc') && d.length !== n) { q = new Uint8Array(n); z.lzss(d, q as Uint8Array); } o = await decode(f, q, w, h); }
  if (swiz && swiz.some((v, i) => v !== i)) { const a = o.rgba, src = [3, 0, 1, 2]; for (let i = 0; i < a.length; i += 4) { const t = [a[i], a[i + 1], a[i + 2], a[i + 3]], n = [255, 255, 255, 255]; swiz.forEach((v, k) => { if (v < 8) { const c = t[src[k]]; n[src[v & 3]] = v & 4 ? 255 - c : c; } }); a.set(n, i); } }
  return show(o, { Compression: f ? packed(f) : undefined, Colours: f ? undefined : `${nc} colours` });
}

/** RenderWare dictionaries: every texture of a GTA model or level in one file. */
export async function txd(b: Bytes): Promise<Opened> {
  const r = new Reader(b), out: Px[] = []; r.u32(); const end = Math.min(b.length, 12 + r.u32()); r.seek(12); let why = '', last = '';
  while (r.pos + 12 <= end) {
    const t = r.u32(), n = r.u32(); r.u32(); const s = r.pos; if (t === 0x15 && r.left > 100) try {
      r.skip(12); const plat = r.u32(); if (plat !== 8 && plat !== 9) throw new Error(plat === 0x325350 ? 'PlayStation 2 textures are not known here' : 'console textures are not known here'); r.u32(); const name = r.text(32); r.skip(32); const rf = r.u32(), x = r.u32(), w = r.u16(), h = r.u16(), depth = r.u8(); r.skip(2); const c = r.u8(); let f = '', pal: Uint8ClampedArray | null = null;
      if (plat === 8 ? c : c & 8) f = plat === 8 ? ['', 'bc1', 'bc2', 'bc2', 'bc3', 'bc3'][c] : { 0x31545844: 'bc1', 0x32545844: 'bc2', 0x33545844: 'bc2', 0x34545844: 'bc3', 0x35545844: 'bc3' }[x] ?? ''; else if (rf & 0x6000) { const N = rf & 0x2000 ? 256 : 32; pal = new Uint8ClampedArray(1024); pal.set(r.bytes(N * 4)); if ((rf & 0xf00) === 0x600) for (let i = 3; i < 1024; i += 4) pal[i] = 255; }
      else f = ({ 0x100: 'argb1555', 0x200: 'rgb565', 0x300: 'argb4', 0x400: 'l8', 0x500: 'bgra8', 0x600: depth === 24 ? 'bgr8' : 'bgrx8', 0xa00: 'xrgb1555' } as Record<number, string>)[rf & 0xf00] ?? ''; const d = r.bytes(Math.min(r.u32(), r.left)); let o: Px; if (pal) { const q = enough(d, w * h); o = indexed(w, h, i => q[i], pal); } else { if (!f) throw new Error('unknown layout'); last = f; o = await decode(f, d, w, h); } out.push({ ...o, name });
    } catch (e) { why ||= (e as Error).message; }
    r.seek(s + n);
  } if (!out.length) throw new Error(why || 'no textures inside'); return sheet(out, { Compression: packed(last), Note: why || undefined });
}

/** The Metal Gear Solid collections on PlayStation 3, Vita and Xbox 360: big-endian colour, largest copy first. */
export async function ctxr(b: Bytes): Promise<Opened> { const r = new Reader(b, false, 8), w = r.u16(), h = r.u16(); return show(await decode('argb8', b.subarray(132), w, h)); }
/** Independence War 2. */
export async function ftex(b: Bytes): Promise<Opened> { const r = new Reader(b, true, 8), w = r.u32(), h = r.u32(); r.u32(); r.u32(); const k = r.u32(), at = r.u32(), f = k === 0 ? 'bc1' : k === 1 ? 'rgb8' : ''; if (!f) throw new Error('unknown layout'); r.seek(at); const n = r.u32(); return show(await decode(f, r.bytes(Math.min(n, r.left)), w, h), { Compression: packed(f) }); }
/** Mu Online puts a few bytes in front of an ordinary JPEG or Targa. */
export function mu(b: Bytes, id: string): Opened {
  if (id === 'ozj' && b[24] === 0xff) return wrapped(b.subarray(24)); const r = new Reader(b, true, id === 'ozj' ? 24 : 4), idn = r.u8(), cm = r.u8(), t = r.u8(); r.skip(9); const w = r.u16(), h = r.u16(), bits = r.u8(), fl = r.u8(); r.skip(idn); if (cm || t !== 2 || (bits !== 32 && bits !== 24)) throw new Error('unusual Targa'); const n = bits >> 3, o = masked(b.subarray(r.pos), w, h, n, [0xff0000, 0xff00, 0xff, n === 4 ? 0xff000000 : 0]); return show(fl & 0x20 ? o : flip(o));
}
