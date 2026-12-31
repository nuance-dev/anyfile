import type { Page } from '../../core/types.ts';
import { compose, fits } from './compose.ts';
import type { Colors } from './color.ts';
import { at, num, rgb } from './desc.ts';
import type { Doc, Layer } from './psd.ts';

/** Artboards, cut out of the finished picture at their own places. */
export async function artboards(doc: Doc, col: Colors, shot: { w: number; h: number; rgba: Uint8ClampedArray; step: number }): Promise<(Page & { x: number; y: number })[] | null> {
  const list: { l: Layer; x: number; y: number; w: number; h: number; back: number[] | null }[] = [], k = shot.step;
  for (const l of doc.layers) { const d = l.kids && at(l.blocks.get('artb') ?? l.blocks.get('artd'), 4), r = d && d.artboardRect; if (!r || l.hidden) continue; const x = num(r.Left), y = num(r['Top'] ?? r['Top ']), w = num(r.Rght) - x, h = num(r.Btom) - y; if (w > 0 && h > 0) list.push({ l, x, y, w, h, back: d.artboardBackgroundType === 1 ? [255, 255, 255] : d.artboardBackgroundType === 2 ? [0, 0, 0] : d.artboardBackgroundType === 4 && d.Clr ? rgb(d.Clr, col) : null }); }
  if (!list.length) return null;
  const cut = (src: Uint8ClampedArray, x: number, y: number, w: number, h: number, back: number[] | null) => { const X = Math.round(x / k), Y = Math.round(y / k), W = Math.max(1, Math.round(w / k)), H = Math.max(1, Math.round(h / k)); if (W * H > 7e7) return null; const o = new Uint8ClampedArray(W * H * 4); for (let j = 0; j < H; j++) { const v = Y + j; if (v < 0 || v >= shot.h) continue; const a = Math.max(0, X), b = Math.min(shot.w, X + W); if (b > a) o.set(src.subarray((v * shot.w + a) * 4, (v * shot.w + b) * 4), (j * W + a - X) * 4); } if (back) for (let i = 0; i < o.length; i += 4) { const a = o[i + 3]; if (a === 255) continue; for (let c = 0; c < 3; c++) o[i + c] = back[c] + (o[i + c] - back[c]) * a / 255; o[i + 3] = 255; } return { w: W, h: H, rgba: o }; };
  const out: (Page & { x: number; y: number })[] = []; for (const a of list) { const image = cut(shot.rgba, a.x, a.y, a.w, a.h, a.back); if (image) out.push({ x: a.x, y: a.y, w: a.w, h: a.h, name: a.l.name, image }); }
  const loose = doc.layers.filter(l => !list.some(a => a.l === l) && !l.hidden); if (loose.some(l => l.kids?.length || l.right > l.left) && fits(doc) && k === 1) { const c = await compose(doc, col, new Set(), loose).catch(() => null); if (c) { let x0 = c.w, y0 = c.h, x1 = -1, y1 = -1; for (let y = 0, i = 3; y < c.h; y++) for (let x = 0; x < c.w; x++, i += 4) if (c.rgba[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } if (x1 >= x0) { const image = cut(c.rgba, x0, y0, x1 - x0 + 1, y1 - y0 + 1, null); if (image) out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, name: '', image }); } } }
  return out.length ? out : null;
}
