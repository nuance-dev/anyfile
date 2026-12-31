import { concat } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { channels } from './jpg.ts';
import { ole, type Entry } from './ole.ts';
import { ycc } from './pcd.ts';
import { area, canvas, u16, u32, type Img } from './px.ts';

type Prop = number | string | Bytes;
/** A property set: numbered values. */
export function props(b: Bytes): Map<number, Prop> {
  const o = new Map<number, Prop>(); if (b.length < 56 || u16(b, 0) !== 0xfffe) return o; const at = u32(b, 44), n = Math.min(u32(b, at + 4), 4096); for (let i = 0; i < n; i++) { const id = u32(b, at + 8 + i * 8), p = at + u32(b, at + 12 + i * 8); if (p + 8 > b.length) continue; const t = u16(b, p), v = u32(b, p + 4); if (t === 2 || t === 18) o.set(id, v & 65535); else if (t === 3 || t === 19) o.set(id, v); else if (t === 4) o.set(id, new DataView(b.buffer, b.byteOffset + p + 4, 4).getFloat32(0, true)); else if (t === 65 || t === 71) o.set(id, b.subarray(p + 8, Math.min(b.length, p + 8 + v + (t === 71 ? 8 : 0)))); else if (t === 30) o.set(id, String.fromCharCode(...b.subarray(p + 8, Math.min(b.length, p + 7 + Math.min(v, 400))))); } return o;
}
const kid = (e: Entry, n: RegExp) => e.kids.find(k => n.test(k.name)), num = (v: Prop | undefined) => typeof v === 'number' ? v : 0;

/** One FlashPix picture: the largest of its sizes, tile by tile. */
export function store(s: Entry): Img | null {
  const pc = kid(s, /^\x05Image Contents/); if (!pc) return null; const c = props(pc.read()), res = s.kids.filter(k => /^Resolution \d{4}$/.test(k.name)).sort((a, b) => b.name < a.name ? -1 : 1);
  for (const r of res) {
    const hd = kid(r, /Subimage 0000 Header/)?.read(), data = kid(r, /Subimage 0000 Data/)?.read(); if (!hd || !data || hd.length < 64 || data.length <= 28) continue; const w = u32(hd, 32), h = u32(hd, 36), n = u32(hd, 40), tw = u32(hd, 44), th = u32(hd, 48), ch = u32(hd, 52), tab = 28 + u32(hd, 56), step = u32(hd, 60); area(w, h); if (!tw || !th || tw > 4096 || th > 4096 || ch < 1 || ch > 4 || step < 16) throw new Error('damaged'); const cols = Math.ceil(w / tw);
    const key = (0x02000000 | parseInt(r.name.slice(-4), 10) << 16) >>> 0, desc = c.get(key + 2), first = desc instanceof Uint8Array ? u32(desc, 8) : 0, space = first >>> 16 & 0x7fff, ph = desc instanceof Uint8Array && desc.length >= 8 + ch * 4 && ch % 2 === 0 ? (u32(desc, 8 + (ch - 1) * 4) & 0x7fff) === 0x7ffe || ch === 4 : ch % 2 === 0, colours = ph ? ch - 1 : ch, i = canvas(w, h), o = i.rgba; let bad = 0;
    for (let t = 0; t < n && t < cols * Math.ceil(h / th); t++) {
      const e = tab + t * step; if (e + 16 > hd.length) { bad++; continue; } const p = 28 + u32(hd, e), size = u32(hd, e + 4), type = u32(hd, e + 8), src = data.subarray(p, p + size), x0 = t % cols * tw, y0 = Math.floor(t / cols) * th; let get: (k: number, q: number) => number, conv = 0;
      if (type === 0) { if (src.length < tw * th * ch) { bad++; continue; } get = (k, q) => src[q * ch + k]; } else if (type === 1) get = k => hd[e + 12 + k]; else if (type === 2) { try { const tb = c.get((0x03000001 | hd[e + 15] << 16) >>> 0), full = hd[e + 15] && tb instanceof Uint8Array ? concat([tb.subarray(0, tb[tb.length - 1] === 0xd9 ? tb.length - 2 : tb.length), src.subarray(2)]) : src, j = channels(full); if (j.w !== tw || j.h !== th) throw 0; get = (k, q) => j.c[Math.min(k, j.c.length - 1)][q]; conv = hd[e + 14]; } catch { bad++; continue; } } else { bad++; continue; }
      for (let y = 0; y < th && y0 + y < h; y++) for (let x = 0; x < tw && x0 + x < w; x++) { const q = y * tw + x, d = ((y0 + y) * w + x0 + x) * 4; let R = get(0, q), G = colours > 1 ? get(1, q) : R, B = colours > 2 ? get(2, q) : R; if (conv && colours > 2) { const Y = R, u = G - 128, v = B - 128; R = clip(Y + 1.402 * v); G = clip(Y - .344136 * u - .714136 * v); B = clip(Y + 1.772 * u); if (ch === 4) { R = 255 - R; G = 255 - G; B = 255 - B; } } if (space === 2 && colours > 2) [R, G, B] = ycc(R, G, B); o[d] = R; o[d + 1] = G; o[d + 2] = B; o[d + 3] = ph ? get(ch - 1, q) : 255; if (ph && o[d + 3] && o[d + 3] < 255) for (let k = 0; k < 3; k++) o[d + k] = Math.min(255, o[d + k] * 255 / o[d + 3]); }
    }
    if (bad >= n) throw new Error('its tiles are packed in a way that is not known'); i.facts = { Sizes: res.length, Tiles: n, Missing: bad ? `${bad} damaged tiles` : undefined }; return i;
  } return null;
}
const clip = (v: number) => v < 0 ? 0 : v > 255 ? 255 : v;

export function fpx({ bytes }: Input): Img { const root = ole(bytes); for (const k of [root, ...root.kids]) for (const s of k.kids) if (/^Data Object Store/.test(s.name)) { const r = store(s); if (r) return r; } const own = store(root); if (own) return own; throw new Error('no picture inside'); }

/** Picture It! and PhotoDraw. Nobody outside knows how they put their objects together, so this shows the preview they save and the photos inside. */
export function mix({ bytes }: Input): Opened {
  const root = ole(bytes), sum = kid(root, /^\x05SummaryInformation/), p = sum ? props(sum.read()) : new Map<number, Prop>(), list: { i: Img; n: string }[] = [], th = p.get(17), by = p.get(18);
  if (th instanceof Uint8Array && th.length > 60 && u32(th, 4) === 8) { const q = 8, w = u32(th, q + 4), h = u32(th, q + 8) | 0, bpp = u16(th, q + 14), H = Math.abs(h), s = (w * bpp + 31 >> 5) * 4; if (bpp === 24 && w && H && w < 4096 && H < 4096 && th.length >= q + 40 + s * H - 4) { const i = canvas(w, H); for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) { const a = q + 40 + (h > 0 ? H - 1 - y : y) * s + x * 3, d = (y * w + x) * 4; i.rgba[d] = th[a + 2]; i.rgba[d + 1] = th[a + 1]; i.rgba[d + 2] = th[a]; i.rgba[d + 3] = 255; } list.push({ i, n: 'Preview' }); } }
  for (const s of root.kids) if (/^Data Object Store/.test(s.name)) try { const r = store(s); if (r) list.push({ i: r, n: `Photo ${list.length}` }); } catch { /* the others still count */ }
  if (!list.length) throw new Error('no preview and no photo inside'); const facts = { Photos: list.filter(l => l.n !== 'Preview').length || undefined, 'Made with': typeof by === 'string' ? by.replace(/\0.*$/s, '') : undefined, Missing: 'The arranged page at full size' };
  if (list.length === 1) { const { i } = list[0]; return { view: { kind: 'image', w: i.w, h: i.h, rgba: i.rgba }, facts }; } let x = 0; return { view: { kind: 'boards', boards: list.map(({ i, n }) => { const k = { x, y: 0, w: i.w, h: i.h, name: n, image: { w: i.w, h: i.h, rgba: i.rgba } }; x += i.w + 48; return k; }) }, facts };
}
