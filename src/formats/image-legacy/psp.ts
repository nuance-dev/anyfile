import { inflate } from '../../core/bytes.ts';
import type { Bytes, Input } from '../../core/types.ts';
import { jpeg } from './jpg.ts';
import { area, bgra, BW, canvas, paint, u16, u32, type Img } from './px.ts';

interface Block { id: number; at: number; end: number }
interface Head { major: number; w: number; h: number; pack: number; bpp: number; gray: boolean }
const blocks = (b: Bytes, p: number, end: number, major: number): Block[] => { const o: Block[] = []; while (p + 10 <= end && u32(b, p) === 0x004b427e) { const v3 = major < 4 ? 4 : 0, at = p + 10 + v3, n = u32(b, p + 6 + v3); if (at + n > b.length + 4) { o.push({ id: u16(b, p + 4), at, end: b.length }); break; } o.push({ id: u16(b, p + 4), at, end: at + n }); p = at + n; } return o; };

/** One channel: pixels of a colour, or a mask. */
async function channel(b: Bytes, k: Block, h: Head, pack = h.pack): Promise<{ kind: number; colour: number; d: Bytes }> {
  let p = k.at; const n = h.major < 4 ? 0 : u32(b, p); if (n) p += 4; const packed = u32(b, p), full = u32(b, p + 4), kind = u16(b, p + 8), colour = u16(b, p + 10), at = n ? k.at + n : p + 12, src = b.subarray(at, Math.min(at + packed, b.length)); area(Math.ceil(full / 65535) || 1, 65535 > full ? Math.max(full, 1) : 1); if (full > 6e8) throw new Error('damaged'); let d: Bytes;
  if (pack === 2) d = await inflate(src, 'deflate', full + 16); else if (pack === 1) { const o = new Uint8Array(full); let q = 0, i = 0; while (i < src.length && q < full) { const c = src[i++]; if (c > 128) { o.fill(src[i++], q, q + c - 128); q += c - 128; } else { o.set(src.subarray(i, Math.min(i + c, i + full - q)), q); i += c; q += c; } } d = o; } else if (pack === 0) d = src; else throw new Error('packed in a way that is not known'); return { kind, colour, d };
}
function build(l: { kind: number; colour: number; d: Bytes }[], w: number, h: number, bpp: number, pal: Uint8Array): Img {
  let i: Img; const get = (kind: number, colour: number) => l.find(c => (c.kind === kind || c.kind === kind + 8) && c.colour === colour)?.d, stride = (d: Bytes) => Math.floor(d.length / h);
  if (bpp <= 8) { const d = get(0, 0); if (!d) throw new Error('no pixels'); const s = stride(d); i = paint(w, h, bpp === 8 && s === w ? d : (() => { const o = new Uint8Array(w * h), m = (1 << bpp) - 1; for (let y = 0, q = 0; y < h; y++) for (let x = 0; x < w; x++) o[q++] = d[y * s + (x * bpp >> 3)] >> (8 - bpp - x * bpp % 8) & m; return o; })(), pal, false); }
  else { i = canvas(w, h); [1, 2, 3].forEach((c, k) => { const d = get(0, c) ?? get(0, 0); if (!d) throw new Error('no pixels'); const s = stride(d), wide = s >= w * 2 ? 2 : 1; for (let y = 0, q = k; y < h; y++) for (let x = 0; x < w; x++, q += 4) i.rgba[q] = d[y * s + x * wide + wide - 1]; }); for (let q = 3; q < i.rgba.length; q += 4) i.rgba[q] = 255; }
  const a = get(1, 0); if (a) { const s = stride(a), wide = s >= w * 2 ? 2 : 1; if (s >= w) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) i.rgba[(y * w + x) * 4 + 3] = a[y * s + x * wide + wide - 1]; } return i;
}
const MODE: Record<number, (a: number, b: number) => number> = { 1: Math.min, 2: Math.max, 7: (a, b) => a * b, 8: (a, b) => a + b - a * b, 10: (a, b) => a < .5 ? 2 * a * b : 1 - 2 * (1 - a) * (1 - b), 11: (a, b) => b < .5 ? 2 * a * b : 1 - 2 * (1 - a) * (1 - b), 12: (a, b) => b < .5 ? a - (1 - 2 * b) * a * (1 - a) : a + (2 * b - 1) * ((a <= .25 ? ((16 * a - 12) * a + 4) * a : Math.sqrt(a)) - a), 13: (a, b) => Math.abs(a - b), 14: (a, b) => b >= 1 ? 1 : Math.min(1, a / (1 - b)), 15: (a, b) => b <= 0 ? 0 : 1 - Math.min(1, (1 - a) / b), 16: (a, b) => a + b - 2 * a * b };

/** Paint Shop Pro, 5 to X9: the finished picture when the file keeps one at full size, otherwise its layers put together. */
export async function psp({ bytes: b }: Input): Promise<Img> {
  const major = u16(b, 32), top = blocks(b, 36, b.length, major), g = top.find(k => k.id === 0); if (!g) throw new Error('no picture inside'); let p = g.at + (major < 4 ? 0 : 4);
  const h: Head = { major, w: u32(b, p), h: u32(b, p + 4), pack: u16(b, p + 17), bpp: u16(b, p + 19), gray: !!b[p + 27] }; area(h.w, h.h); const count = u16(b, p + 36), palette = (l: Block[]) => { const c = l.find(k => k.id === 2); if (!c) return null; const q = major < 4 ? c.at : c.at + u32(b, c.at), n = u32(b, major < 4 ? c.at : c.at + 4); return bgra(b, major < 4 ? c.at + 4 : q, Math.min(n, 256)); }, grey = Uint8Array.from({ length: 768 }, (_, i) => i / 3), pal = palette(top) ?? (h.bpp === 1 ? BW : grey), facts: Record<string, string | number | undefined> = { Layers: count > 1 ? count : undefined, 'Made with': `Paint Shop Pro ${({ 3: '5', 4: '6', 5: '7', 6: '8', 7: '9', 8: 'X' } as Record<number, string>)[major] ?? 'X or later'}` };
  const bank = top.find(k => k.id === 16); if (bank) {
    const l = blocks(b, bank.at + u32(b, bank.at), bank.end, major), info = l.filter(k => k.id === 17).map(k => ({ w: u32(b, k.at + 4), h: u32(b, k.at + 8), bpp: u16(b, k.at + 12), pack: u16(b, k.at + 14) })), data = l.filter(k => k.id === 9 || k.id === 18);
    for (let i = 0; i < info.length; i++) if (info[i].w === h.w && info[i].h === h.h && data[i]) { const k = data[i]; try { let r: Img; if (k.id === 18) r = await jpeg(b.subarray(k.at + u32(b, k.at), k.end)); else { const inner = blocks(b, k.at + u32(b, k.at), k.end, major); r = build(await Promise.all(inner.filter(c => c.id === 5).map(c => channel(b, c, h, info[i].pack))), h.w, h.h, info[i].bpp, palette(inner) ?? pal); } r.facts = facts; return r; } catch { /* its layers may still be whole */ } }
  }
  const start = top.find(k => k.id === 3); if (!start) throw new Error('no layers inside'); const out = canvas(h.w, h.h), o = out.rgba, skipped = new Set<string>(); let drawn = 0, first = true;
  const layer = async (k: Block) => {
    let q = k.at; const n0 = major < 4 ? 0 : u32(b, q); q += major < 4 ? 256 : 6 + u16(b, q + 4); const type = b[q]; q += 1; const L = u32(b, q + 16) | 0, T = u32(b, q + 20) | 0, R = u32(b, q + 24) | 0, B = u32(b, q + 28) | 0, alpha = b[q + 32], mode = b[q + 33], seen = b[q + 34], mx = u32(b, q + 53) | 0, my = u32(b, q + 57) | 0, mr = u32(b, q + 61) | 0, mb = u32(b, q + 65) | 0, off = b[q + 70];
    if (!seen && !(count === 1)) return; if (major >= 4 && type >= 3) { skipped.add(type === 3 ? 'vector layers' : type === 4 ? 'adjustments' : type === 5 ? '' : type === 6 ? 'mask layers' : 'effects'); return; }
    let c = major < 4 ? q : k.at + n0; const seenIn: Block[] = []; while (c < k.end) { if (b[c] === 0x7e && u32(b, c) === 0x004b427e) { const l = blocks(b, c, k.end, major); seenIn.push(...l); c = l[l.length - 1].end; } else c++; } const ch = await Promise.all(seenIn.filter(x => x.id === 5).map(x => channel(b, x, h))), w = R - L, hh = B - T; if (w <= 0 || hh <= 0 || !ch.length) return; const i = build(ch, w, hh, h.bpp, pal), f = MODE[mode]; if (mode && !f) skipped.add('one blend mode');
    const mask = ch.find(x => x.kind === 2)?.d, ms = mask ? Math.floor(mask.length / Math.max(1, mb - my)) : 0; drawn++;
    for (let y = Math.max(0, T); y < Math.min(h.h, B); y++) for (let x = Math.max(0, L); x < Math.min(h.w, R); x++) {
      const s = ((y - T) * w + x - L) * 4, d = (y * h.w + x) * 4; let a = i.rgba[s + 3] * alpha / 65025; if (mask && !off && ms) a *= x >= mx && x < mr && y >= my && y < mb ? mask[(y - my) * ms + x - mx] / 255 : 1; if (a <= 0) continue; const e = o[d + 3] / 255; if (a >= 1 && (!f || first || !e)) { o[d] = i.rgba[s]; o[d + 1] = i.rgba[s + 1]; o[d + 2] = i.rgba[s + 2]; o[d + 3] = 255; continue; }
      const t = a + e * (1 - a); for (let z = 0; z < 3; z++) { const cs = i.rgba[s + z] / 255, cb = o[d + z] / 255, m = f ? (1 - e) * cs + e * f(cb, cs) : cs; o[d + z] = (a * m + e * (1 - a) * cb) / t * 255 + .5; } o[d + 3] = t * 255 + .5;
    } first = false;
  };
  for (const k of blocks(b, start.at, start.end, major)) if (k.id === 4) await layer(k); if (!drawn) throw new Error('no layer can be drawn'); skipped.delete(''); out.facts = { ...facts, Missing: [...skipped].join(', ') || undefined }; return out;
}
