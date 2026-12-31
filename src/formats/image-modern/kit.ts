// Shared by the readers here: loading codecs, limits, PNG frames, EXIF.
import { ascii, inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';

export type Px = Uint8Array | Uint8ClampedArray;
export interface Pic { w: number; h: number; rgba: Px }

/** Codec bytes: fetched in the app, read from disk in the tests. */
export async function load(u: URL): Promise<Uint8Array> {
  if (u.protocol !== 'file:') { const r = await fetch(u); if (!r.ok) throw new Error('decoder missing'); return new Uint8Array(await r.arrayBuffer()); }
  const fs = (globalThis as unknown as { process: { getBuiltinModule(n: string): { readFileSync(u: URL): Uint8Array } } }).process.getBuiltinModule('node:fs'); return new Uint8Array(fs.readFileSync(u));
}
export const fn = <T,>(m: unknown): T => { let x = m as { default?: unknown }; for (let i = 0; i < 2 && x && typeof x !== 'function' && x.default; i++) x = x.default as typeof x; return x as T; };
export const once = <T,>(f: () => Promise<T>) => { let p: Promise<T> | undefined; return () => p ??= f().catch(e => { p = undefined; throw e; }); };

export const room = (w: number, h: number, max = 268e6) => { if (!(w > 0 && h > 0) || w > 65535 * 4 || h > 65535 * 4 || w * h > max) throw new Error(`unlikely size ${w} by ${h}`); };
/** Frames kept in memory at once: about 700 MB. */
export const cap = (w: number, h: number) => Math.max(1, Math.floor(700e6 / (w * h * 4)));
export const dims = (w: number, h: number) => `${w} × ${h}`;

export const image = (p: Pic, facts: Opened['facts'] = {}): Opened => ({ view: { kind: 'image', w: p.w, h: p.h, rgba: p.rgba }, facts: { Dimensions: dims(p.w, p.h), ...facts } });
export function film(w: number, h: number, frames: { rgba: Px; ms: number }[], facts: Opened['facts'] = {}): Opened {
  if (!frames.length) throw new Error('no pictures inside'); const s = frames.reduce((a, f) => a + f.ms, 0) / 1000;
  return { view: frames.length > 1 ? { kind: 'image', w, h, frames } : { kind: 'image', w, h, rgba: frames[0].rgba }, facts: { Dimensions: dims(w, h), ...(frames.length > 1 ? { Frames: frames.length, Length: `${s.toFixed(1)} s` } : {}), ...facts } };
}

/** The PNG that a decoder hands back: 8 or 16 bit, no interlace. */
export async function png(b: Bytes): Promise<{ w: number; h: number; ch: number; data: Uint8Array | Uint16Array }> {
  const r = new Reader(b, false, 8), idat: Bytes[] = []; let w = 0, h = 0, bits = 8, type = 6;
  while (r.left >= 12) { const n = r.u32(), t = r.str(4), at = r.pos; if (t === 'IHDR') { w = r.u32(); h = r.u32(); bits = r.u8(); type = r.u8(); } else if (t === 'IDAT') idat.push(r.bytes(n)); else if (t === 'IEND') break; r.seek(at + n + 4); }
  room(w, h); const ch = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[type]; if (!ch || bits < 8) throw new Error('unexpected PNG');
  const bpp = ch * bits / 8, st = w * bpp, raw = await inflate(idat.length === 1 ? idat[0] : join(idat), 'deflate', (st + 1) * h + 1).catch(() => { throw new Error('damaged PNG'); }); if (raw.length < (st + 1) * h) throw new Error('short PNG'); const out = new Uint8Array(st * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)], s = y * (st + 1) + 1, o = y * st, up = o - st;
    if (f === 0) out.set(raw.subarray(s, s + st), o);
    else for (let i = 0; i < st; i++) { const A = i >= bpp ? out[o + i - bpp] : 0, B = y ? out[up + i] : 0, C = y && i >= bpp ? out[up + i - bpp] : 0; let p = 0; if (f === 1) p = A; else if (f === 2) p = B; else if (f === 3) p = (A + B) >> 1; else { const e = A + B - C, a = Math.abs(e - A), q = Math.abs(e - B), c = Math.abs(e - C); p = a <= q && a <= c ? A : q <= c ? B : C; } out[o + i] = raw[s + i] + p; }
  }
  if (bits === 8) return { w, h, ch, data: out }; const d = new Uint16Array(w * h * ch); for (let i = 0; i < d.length; i++) d[i] = out[i * 2] << 8 | out[i * 2 + 1]; return { w, h, ch, data: d };
}
const join = (p: Bytes[]) => { const o = new Uint8Array(p.reduce((a, x) => a + x.length, 0)); let n = 0; for (const x of p) { o.set(x, n); n += x.length; } return o; };

/** The few things about a photograph that people ask for. b starts at the TIFF header. */
export function exif(b: Bytes | null | undefined): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {}; if (!b || b.length < 14) return out;
  try {
    const le = b[0] === 0x49, r = new Reader(b, le); if (r.seek(2).u16() !== 42) return out; const tags = new Map<number, string | number>();
    const dir = (at: number, depth: number) => {
      r.seek(at); const n = Math.min(r.u16(), 200);
      for (let i = 0; i < n; i++) {
        r.seek(at + 2 + i * 12); const tag = r.u16(), type = r.u16(), count = r.u32();
        if (tag === 0x8769 && depth < 2) { dir(r.u32(), depth + 1); continue; }
        if (type === 2) { if (count > 4) r.seek(r.u32()); if (count < 1000) tags.set(tag, ascii(r.bytes(count)).replace(/\0[\s\S]*$/, '').trim()); }
        else if (type === 3) tags.set(tag, r.u16()); else if (type === 5) { r.seek(r.u32()); const a = r.u32(), d = r.u32(); if (d) tags.set(tag, a / d); }
      }
    };
    dir(r.seek(4).u32(), 0); const make = String(tags.get(0x10f) ?? ''), model = String(tags.get(0x110) ?? '');
    out.Camera = model ? (model.toLowerCase().startsWith(make.toLowerCase().split(' ')[0]) ? model : `${make} ${model}`).trim() : undefined; out.Lens = tags.get(0xa434) as string || undefined;
    const d = String(tags.get(0x9003) ?? tags.get(0x132) ?? ''); if (/^[12]\d{3}:\d\d:\d\d \d\d:\d\d/.test(d)) out.Taken = d.slice(0, 10).replace(/:/g, '-') + d.slice(10, 16);
    const t = tags.get(0x829a) as number, f = tags.get(0x829d) as number, iso = tags.get(0x8827) as number;
    const e = [t > 0 && (t < 0.4 ? `1/${Math.round(1 / t)} s` : `${+t.toFixed(1)} s`), f > 0 && `f/${+f.toFixed(1)}`, iso > 0 && `ISO ${iso}`].filter(Boolean).join(', '); if (e) out.Exposure = e;
  } catch { /* damaged notes do not hide the picture */ }
  return out;
}
