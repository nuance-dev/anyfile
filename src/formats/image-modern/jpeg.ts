// JPEGs that hold more than one picture: 3D pairs, gain maps, motion photos. The window's own decoder draws the main one.
import { ascii, Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { dims, exif, png, room, type Pic } from './kit.ts';

type Also = NonNullable<Opened['also']>;
interface Seg { m: number; at: number; end: number }
/** Marker segments up to the first scan. */
export function segs(b: Bytes, from = 0): Seg[] { const out: Seg[] = []; let p = from + 2; if (b[from] !== 255 || b[from + 1] !== 0xd8) return out; while (p + 4 <= b.length && out.length < 500) { if (b[p] !== 255) break; const m = b[p + 1]; if (m === 255) { p++; continue; } const n = b[p + 2] << 8 | b[p + 3]; out.push({ m, at: p + 4, end: Math.min(b.length, p + 2 + n) }); if (m === 0xda || n < 2) break; p += 2 + n; } return out; }
const size = (b: Bytes, l: Seg[]): [number, number] => { const f = l.find(s => s.m >= 0xc0 && s.m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(s.m)); return f ? [b[f.at + 3] << 8 | b[f.at + 4], b[f.at + 1] << 8 | b[f.at + 2]] : [0, 0]; };
const app = (b: Bytes, l: Seg[], m: number, tag: string) => { const s = l.find(s => s.m === m && ascii(b, s.at, tag.length) === tag); return s ? b.subarray(s.at + tag.length, s.end) : null; };
const xmp = (b: Bytes, l: Seg[]) => { const x = app(b, l, 0xe1, 'http://ns.adobe.com/xap/1.0/\0'); return x ? new TextDecoder().decode(x) : ''; };
const orient = (b: Bytes | null) => { if (!b || b.length < 14) return 1; try { const r = new Reader(b, b[0] === 0x49); r.seek(4); r.seek(r.u32()); let n = Math.min(r.u16(), 100); while (n--) { const t = r.u16(); r.skip(6); const v = r.u16(); r.skip(2); if (t === 0x112) return v; } } catch { /* as it lies */ } return 1; };

/** Multi-Picture Format: where the other pictures are and what they are for. */
function mpf(b: Bytes, l: Seg[]): { type: number; at: number; size: number }[] {
  const s = l.find(s => s.m === 0xe2 && ascii(b, s.at, 4) === 'MPF\0'); if (!s) return []; const base = s.at + 4, d = b.subarray(base, s.end), out: { type: number; at: number; size: number }[] = [];
  try { const r = new Reader(d, d[0] === 0x49); r.seek(r.seek(4).u32()); let n = Math.min(r.u16(), 100); while (n--) { const t = r.u16(); r.skip(2); const c = r.u32(), v = r.u32(); if (t !== 0xb002) continue; r.seek(v); for (let i = 0; i < Math.min(c / 16, 100); i++) { const a = r.u32(), z = r.u32(), o = r.u32(); r.skip(4); const at = o ? base + o : 0; if (at && at + 4 < b.length && b[at] === 255 && b[at + 1] === 0xd8) out.push({ type: a & 0xffffff, at, size: Math.min(z, b.length - at) }); } break; } } catch { /* the first picture still opens */ } return out;
}
const blob = (data: Bytes, type = 'image/jpeg') => ({ type, data });

export async function pixels(b: Bytes): Promise<Pic> { const m = await import('jpeg-js') as unknown as { default?: { decode: Dec }; decode?: Dec }; type Dec = (b: Bytes, o: object) => { width: number; height: number; data: Uint8Array }; const [w, h] = size(b, segs(b)); room(w, h, 120e6); const r = (m.decode ?? m.default!.decode)(b, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 2000, maxResolutionInMP: 120 }); return { w: r.width, h: r.height, rgba: r.data }; }
/** Red from the left eye, green and blue from the right: for the paper glasses. */
export function glasses(l: Pic, r: Pic): Pic { const w = Math.min(l.w, r.w), h = Math.min(l.h, r.h), o = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0, i = y * w * 4, a = y * l.w * 4, c = y * r.w * 4; x < w; x++, i += 4, a += 4, c += 4) { o[i] = .299 * l.rgba[a] + .587 * l.rgba[a + 1] + .114 * l.rgba[a + 2]; o[i + 1] = r.rgba[c + 1]; o[i + 2] = r.rgba[c + 2]; o[i + 3] = 255; } return { w, h, rgba: o }; }
const crop = (p: Pic, x0: number, w: number): Pic => { const o = new Uint8Array(w * p.h * 4); for (let y = 0; y < p.h; y++) o.set(p.rgba.subarray((y * p.w + x0) * 4, (y * p.w + x0 + w) * 4), y * w * 4); return { w, h: p.h, rgba: o }; };

/** Where the short film inside a motion photo starts. */
function film(b: Bytes, x: string): Bytes | null {
  if (!/MotionPhoto|MicroVideo/.test(x) && ascii(b, Math.max(0, b.length - 4)) !== 'SEFT') return null; const ok = (p: number) => p > 0 && p + 12 < b.length && ascii(b, p + 4, 4) === 'ftyp'; const off = +(x.match(/MicroVideoOffset(?:="|>)(\d+)/)?.[1] ?? 0); if (off && ok(b.length - off)) return b.subarray(b.length - off);
  for (const m of x.matchAll(/<[^>]*Semantic="MotionPhoto"[^>]*>/g)) { const n = +(m[0].match(/Length="(\d+)"/)?.[1] ?? 0); if (n && ok(b.length - n)) return b.subarray(b.length - n); }
  for (let p = b.length - 12; p > 4; p--) if (b[p] === 0x66 && b[p + 1] === 0x74 && b[p + 2] === 0x79 && b[p + 3] === 0x70 && b[p - 4] === 0 && b[p - 3] === 0 && /^(mp4|iso|qt|avc|MSNV|hvc)/.test(ascii(b, p + 4, 4))) return b.subarray(p - 4); return null;
}

export async function photo(b: Bytes): Promise<Opened> {
  const l = segs(b), [w, h] = size(b, l), raw = app(b, l, 0xe1, 'Exif\0\0'), x = xmp(b, l), turned = orient(raw) > 4, also: Also = [], facts: Opened['facts'] = { Dimensions: w ? dims(...(turned ? [h, w] : [w, h]) as [number, number]) : undefined, ...exif(raw) }; if (!w) throw new Error('not a JPEG picture'); const parts = mpf(b, l), pair = parts.filter(p => (p.type >> 16) === 2);
  let main: Bytes = b; if (pair.length) main = b.subarray(0, pair[0].at);
  for (const [i, p] of pair.slice(0, 8).entries()) also.push({ name: pair.length === 1 && p.type === 0x020002 ? 'Other eye' : `Picture ${i + 2}`, view: { kind: 'image', w: 0, h: 0, blob: blob(b.subarray(p.at, p.at + p.size)) } });
  if (pair.length === 1 && w * h < 7e6) try { const o = glasses(await pixels(main), await pixels(b.subarray(pair[0].at, pair[0].at + pair[0].size))); also.push({ name: 'Red and cyan', view: { kind: 'image', ...o } }); } catch { /* both eyes are there already */ }
  for (const p of parts.filter(p => !pair.includes(p) && (p.type >> 16) !== 1)) { const q = b.subarray(p.at, p.at + p.size), s = segs(q), t = xmp(q, s), iso = s.some(z => z.m === 0xe2 && ascii(q, z.at, 28).startsWith('urn:iso:std:iso:ts:21496:-1')); if (!/hdrgm:|HDRGainMap|hdrgainmap/i.test(t) && !iso) continue; also.push({ name: 'Light', view: { kind: 'image', w: 0, h: 0, blob: blob(q) } }); const g = [...(t.match(/GainMapMax(?:="([^"]+)"|>([\s\S]*?)<\/hdrgm)/)?.[0] ?? '').matchAll(/-?\d+\.?\d*/g)].map(m => +m[0]); if (g.length) facts.Highlights = `up to ${(2 ** Math.max(...g)).toFixed(1)} times brighter on an HDR screen`; }
  // Some writers leave out the index and only say how long each part is.
  if (!parts.length && /GainMap/.test(x)) { const n = +(x.match(/Semantic="GainMap"[^>]*?Length="(\d+)"/)?.[1] ?? x.match(/Length="(\d+)"[^>]*?Semantic="GainMap"/)?.[1] ?? 0), v = film(b, x)?.length ?? 0, at = b.length - v - n; if (n && at > 0 && b[at] === 255 && b[at + 1] === 0xd8) also.push({ name: 'Light', view: { kind: 'image', w: 0, h: 0, blob: blob(b.subarray(at, at + n)) } }); }
  const v = film(b, x); if (v) also.push({ name: 'Motion', view: { kind: 'video', blob: blob(v, 'video/mp4') } });
  return { view: { kind: 'image', w: 0, h: 0, blob: blob(main) }, also: also.length ? also : undefined, facts };
}

/** JPS and PNS: both eyes side by side, the right eye on the left. */
export async function pairOf(b: Bytes): Promise<Opened> {
  const isPng = b[0] === 0x89; let p: Pic; if (isPng) { const q = await png(b), n = q.w * q.h, o = new Uint8Array(n * 4), k = q.data instanceof Uint16Array ? 257 : 1; for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) o[i * 4 + c] = c === 3 ? q.ch % 2 ? 255 : q.data[(i + 1) * q.ch - 1] / k : q.data[i * q.ch + (q.ch > 2 ? c : 0)] / k; p = { w: q.w, h: q.h, rgba: o }; } else p = await pixels(b);
  let swap = false, over = false; const s = segs(b), at = isPng ? null : app(b, s, 0xe3, '_JPSJPS_'); if (at && at.length >= 6) { const d = new Reader(at, false).skip(2).u32(); if ((d & 255) === 1) { over = (d >> 8 & 255) === 3; swap = !!(d >> 16 & 4); } }   // the block names its layout; without it, crossed eyes is the custom
  const half = p.w >> 1, tall = p.h >> 1, part = (y: number): Pic => ({ w: p.w, h: tall, rgba: p.rgba.subarray(y * p.w * 4, (y + tall) * p.w * 4) }); if (half < 2 || tall < 2) throw new Error('too small to hold two pictures'); const a = over ? part(0) : crop(p, 0, half), c = over ? part(p.h - tall) : crop(p, p.w - half, half), [L, R] = swap ? [a, c] : [c, a];
  return { view: { kind: 'image', ...p }, also: [{ name: 'One eye', view: { kind: 'image', w: L.w, h: L.h, rgba: L.rgba.slice() } }, { name: 'Red and cyan', view: { kind: 'image', ...glasses(L, R) } }], facts: { Dimensions: dims(p.w, p.h), Picture: over ? 'both eyes, one above the other' : 'both eyes, side by side' } };
}
