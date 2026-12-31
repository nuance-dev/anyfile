import { inflate } from '../../core/bytes.ts';
import type { Bytes, Input } from '../../core/types.ts';
import { grid } from './sci.ts';
import { jpeg } from './jpg.ts';
import { area, canvas, u16, u32, w16, w32, type Img } from './px.ts';

/** Heat cameras: every pixel is a temperature in kelvin. Shown dark for cold and light for hot. */
export function fpf({ bytes: b }: Input): Img {
  const head = u32(b, 36), kind = u16(b, 42), w = u16(b, 44), h = u16(b, 46); if (kind !== 0 && kind !== 2) throw new Error('colour pictures from this camera are not understood yet'); const s = kind ? 4 : 2, i = grid(b, kind ? 'f32' : 'u16', true, w, h, 1, (x, y) => head + (y * w + x) * s), o = i.rgba; for (let q = 0; q < o.length; q += 4) { const [r, g, l] = iron(o[q] / 255); o[q] = r; o[q + 1] = g; o[q + 2] = l; }
  const cam = String.fromCharCode(...b.subarray(120, 152)).replace(/\0.*$/s, ''); if (!kind) return Object.assign(i, { facts: { Camera: cam || undefined } }); const v = new DataView(b.buffer, b.byteOffset), t: number[] = []; for (let q = 0; q < w * h; q++) { const k = v.getFloat32(head + q * 4, true); if (k > 0 && k < 5000) t.push(k); } let lo = Infinity, hi = -Infinity; for (const k of t) { if (k < lo) lo = k; if (k > hi) hi = k; } i.facts = { Coldest: t.length ? `${(lo - 273.15).toFixed(1)} °C` : undefined, Hottest: t.length ? `${(hi - 273.15).toFixed(1)} °C` : undefined, Camera: cam || undefined }; return i;
}
const HOT = [[0, 0, 18], [44, 0, 110], [136, 8, 148], [208, 54, 84], [243, 118, 22], [254, 190, 34], [255, 252, 226]];
const iron = (t: number) => { const p = t * (HOT.length - 1), k = Math.min(HOT.length - 2, Math.floor(p)); return HOT[k].map((v, c) => v + (HOT[k + 1][c] - v) * (p - k)); };

/** Macromedia xRes: planes of 128 by 128 tiles, whole or a single value. Smaller copies follow the full picture. */
export function xres({ bytes: b }: Input): Img {
  const w = u32(b, 22), h = u32(b, 26), ch = u16(b, 38), i = canvas(w, h), cols = Math.ceil(w / 128), rows = Math.ceil(h / 128), o = i.rgba; if (ch !== 3 && ch !== 4 && ch !== 1) throw new Error('damaged'); let bad = 0;
  for (let t = 0; t < cols * rows; t++) { let p = u32(b, 512 + t * 4); for (let c = 0; c < ch; c++) { const flat = b[p] === 2, v = b[p + 1], at = p + 1; if (p + 2 > b.length || b[p] !== 0 && !flat || !flat && at + 16384 > b.length) { bad++; break; } p += flat ? 2 : 16385; for (let y = 0; y < 128 && (t / cols | 0) * 128 + y < h; y++) for (let x = 0; x < 128 && t % cols * 128 + x < w; x++) { const q = (((t / cols | 0) * 128 + y) * w + t % cols * 128 + x) * 4, k = flat ? v : b[at + y * 128 + x]; if (ch === 1) o[q] = o[q + 1] = o[q + 2] = k; else o[q + c] = k; if (ch < 4) o[q + 3] = 255; } } }
  if (bad > cols * rows / 2) throw new Error('cut off'); i.facts = { Missing: bad ? `${bad} damaged tiles` : undefined }; return i;
}

/** Electric Image, one frame of it. */
export function electricimage({ bytes: b }: Input): Img {
  const frames = w32(b, 2), h = w16(b, 14), w = w16(b, 16), depth = b[18], i = canvas(w, h), o = i.rgba; if (depth !== 24) throw new Error('only its 24 bit frames are understood'); let p = 41, q = 0; const n = w * h; while (q < n && p < b.length) { const c = b[p++], k = (c & 127) + 1; if (c < 128) { for (let j = 0; j < k && q < n; j++, q++) { o[q * 4] = b[p + 1]; o[q * 4 + 1] = b[p + 2]; o[q * 4 + 2] = b[p + 3]; o[q * 4 + 3] = 255; } p += 4; } else for (let j = 0; j < k && q < n; j++, q++, p += 4) { o[q * 4] = b[p + 1]; o[q * 4 + 1] = b[p + 2]; o[q * 4 + 2] = b[p + 3]; o[q * 4 + 3] = 255; } } if (q < n / 2) throw new Error('cut off'); i.facts = { Frames: frames > 1 ? frames : undefined }; return i;
}

/** One TIFF inside a Picture Publisher file. Its pixels are a single zlib stream, whatever the strip table says. */
async function plate(b: Bytes, from: number): Promise<{ w: number; h: number; ch: number; d: Bytes; pal?: Uint8Array; end: number }> {
  let s = from; const far = Math.min(b.length - 8, from + 4096); while (s < far && u32(b, s) !== 0x002a4949) s++; if (s >= far) throw new Error('no picture inside'); const t = new Map<number, number>(), d = s + u32(b, s + 4), n = Math.min(u16(b, d), 256); let strips = 1; for (let k = 0; k < n; k++) { const e = d + 2 + k * 12; t.set(u16(b, e), u16(b, e + 2) === 3 && u32(b, e + 4) < 3 ? u16(b, e + 8) : u32(b, e + 8)); if (u16(b, e) === 273) strips = u32(b, e + 4); }
  const w = t.get(256) ?? 0, h = t.get(257) ?? 0, ch = t.get(277) ?? 1, comp = t.get(259) ?? 1, off = t.get(273) ?? 0, at = s + (strips > 1 ? u32(b, s + off) : off), lut = t.get(320), size = area(w, h) * ch; if (![1, 3].includes(ch) || comp !== 213 && comp !== 99 && comp !== 1) throw new Error(`packed in a way that is not known (${comp}, ${ch})`); let end = at; while (end < b.length && u32(b, end) !== 0x404080) end++; const r = comp === 1 ? b.subarray(at, at + size) : await inflate(b.subarray(at, end), 'deflate', size + 64); if (r.length < size) throw new Error('cut off');
  return { w, h, ch, d: r, pal: lut && ch === 1 ? Uint8Array.from({ length: 768 }, (_, i) => b[s + lut + (i % 3 * 256 + (i / 3 | 0)) * 2 + 1]) : undefined, end };
}
/** Micrografx Picture Publisher: a base picture and the objects that float on it. */
export async function picturepublisher({ bytes: b }: Input): Promise<Img> {
  const base = await plate(b, 32), out = canvas(base.w, base.h), o = out.rgba; let p = base.end, objects = 0; const put = (c: typeof base, m: typeof base | null, X: number, Y: number) => { for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) { const s = y * c.w + x, a = m ? m.d[s] / 255 : 1, u = X + x, v = Y + y; if (!a || u < 0 || v < 0 || u >= out.w || v >= out.h) continue; const q = (v * out.w + u) * 4; for (let k = 0; k < 3; k++) { const z = c.ch === 3 ? c.d[s * 3 + k] : c.pal ? c.pal[c.d[s] * 3 + k] : c.d[s]; o[q + k] = z * a + o[q + k] * (1 - a) + .5; } o[q + 3] = 255; } }; put(base, null, 0, 0);
  while (p + 120 < b.length && objects < 4096) { let q = p; while (q < p + 64 && u32(b, q) !== 0x404080) q++; if (u32(b, q) !== 0x404080 || u32(b, q + 4) !== 0x6a) break; const X = u32(b, q + 48) | 0, Y = u32(b, q + 52) | 0; try { const c = await plate(b, q), m = await plate(b, c.end); if (m.w !== c.w || m.h !== c.h || m.ch !== 1) break; put(c, m, X, Y); p = m.end; objects++; } catch { out.facts = { Missing: 'Some of its objects' }; break; } }
  out.facts = { Objects: objects || undefined, ...out.facts }; return out;
}

/** ArcSoft PhotoStudio: layers as JPEGs with a mask each, and sometimes the finished page. */
export async function photostudio({ bytes: b }: Input): Promise<Img> {
  const w = u32(b, 8), h = u32(b, 12), n = u32(b, 28), done = u32(b, 36), out = canvas(w, h), o = out.rgba; if (!n || n > 1000) throw new Error('damaged'); const pic = (a: number) => { if (a + 16 > b.length) throw new Error('cut off'); return jpeg(b.subarray(a + 16)); }, facts = { Layers: n > 1 ? n : undefined }; if (done) try { const r = await pic(done); if (r.w === w && r.h === h) { r.facts = facts; return r; } } catch { /* the layers remain */ }
  for (let k = 0; k < n; k++) {
    const p = 48 + k * 48, X = u32(b, p + 16) | 0, Y = u32(b, p + 20) | 0, op = Math.min(100, u32(b, p + 24)) / 100, i = await pic(u32(b, p + 28)), at = u32(b, p + 32); let m: Uint8Array | null = null; if (at) { const s = at + 16; if (u16(b, s) !== 0x4d42 || u32(b, s + 18) !== i.w || u32(b, s + 22) !== i.h || u16(b, s + 28) !== 8) throw new Error('a mask that is not understood'); m = mask(b, s + u32(b, s + 10), i.w, i.h, u32(b, s + 30)); }
    for (let y = Math.max(0, -Y); y < i.h && y + Y < h; y++) for (let x = Math.max(0, -X); x < i.w && x + X < w; x++) { const s = (y * i.w + x) * 4, q = ((y + Y) * w + x + X) * 4, a = op * (m ? m[y * i.w + x] / 255 : 1), e = o[q + 3] / 255, t = a + e * (1 - a); if (a <= 0) continue; for (let c = 0; c < 3; c++) o[q + c] = (i.rgba[s + c] * a + o[q + c] * e * (1 - a)) / t + .5; o[q + 3] = t * 255 + .5; }
  } out.facts = facts; return out;
}
/** An 8 bit bitmap, bottom row first, plain or in the RLE8 of Windows. */
function mask(b: Bytes, p: number, w: number, h: number, packed: number): Uint8Array { const o = new Uint8Array(area(w, h)); if (!packed) { const s = w + 3 & ~3; for (let y = 0; y < h; y++) o.set(b.subarray(p + y * s, p + y * s + w), (h - 1 - y) * w); return o; } let x = 0, y = 0; while (p + 2 <= b.length && y < h) { const n = b[p++], v = b[p++]; if (n) { o.fill(v, (h - 1 - y) * w + x, (h - 1 - y) * w + Math.min(w, x + n)); x += n; } else if (v === 0) { x = 0; y++; } else if (v === 1) break; else if (v === 2) { x += b[p++]; y += b[p++]; } else { for (let k = 0; k < v; k++) if (x + k < w) o[(h - 1 - y) * w + x + k] = b[p + k]; x += v; p += v + (v & 1); } } return o; }
