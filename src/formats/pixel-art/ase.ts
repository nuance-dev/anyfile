import { Reader, inflate } from '../../core/bytes.ts';
import type { Bytes, Opened, View } from '../../core/types.ts';
import { lay, paint, pix, room, stretch, type Mode, type Pix, type Shot } from './raster.ts';

const MODES: Mode[] = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'dodge', 'burn', 'hard', 'soft', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'add', 'subtract', 'divide'];
interface Layer { on: boolean; back: boolean; ref: boolean; type: number; level: number; mode: Mode; alpha: number; name: string; tiles: number; kids: number[]; up: number }
interface Cel { x: number; y: number; alpha: number; z: number; link?: number; pix?: () => Promise<Pix> }
interface Tag { name: string; from: number; to: number; dir: number }

/** Frames as an image view; one frame is a still. */
export const moving = (w: number, h: number, shots: Shot[]): View => shots.length > 1 ? { kind: 'image', w, h, frames: shots, pixelated: true } : { kind: 'image', w, h, rgba: shots[0].rgba, pixelated: true };
/** Tags become things to pick from, when there is a choice. */
export function tagged(w: number, h: number, shots: Shot[], tags: Tag[]): Opened['also'] {
  const good = tags.filter(t => t.from >= 0 && t.from <= t.to && t.from < shots.length); if (!good.length || good.length > 40 || good.length === 1 && good[0].from === 0 && good[0].to >= shots.length - 1) return undefined;
  return good.map(t => { let s = shots.slice(t.from, t.to + 1); if (t.dir & 1) s = s.reverse(); if (t.dir > 1 && s.length > 2) s = [...s, ...s.slice(1, -1).reverse()]; return { name: t.name || `${t.from + 1} to ${t.to + 1}`, view: moving(w, h, s) }; });
}

export async function aseprite(b: Bytes): Promise<Opened> {
  const r = new Reader(b); r.skip(4); if (r.u16() !== 0xa5e0) throw new Error('not a sprite');
  const count = r.u16(), W = r.u16(), H = r.u16(), depth = r.u16(), flags = r.u32(), speed = r.u16(); r.skip(8); const clear = r.u8(); r.skip(3); r.u16(); const px = r.u8() || 1, py = r.u8() || 1; r.seek(128);
  const bpp = depth >> 3; if (![1, 2, 4].includes(bpp)) throw new Error('bad depth');
  const layers: Layer[] = [], tags: Tag[] = [], sets = new Map<number, { w: number; h: number; n: number; zero: boolean; data?: Bytes }>(), pal = new Uint8Array(1024 * 4), cels: Map<number, Cel>[] = [], ms: number[] = []; let colours = 0, fresh = false;
  const str = () => r.text(r.u16());
  const colour = (raw: Uint8Array, w: number, h: number, back: boolean): Pix => {
    if (bpp === 1) return paint(raw, w, h, pal, back ? -1 : clear);
    const p = pix(w, h); if (bpp === 4) p.rgba.set(raw.subarray(0, w * h * 4)); else for (let i = 0, n = Math.min(w * h, raw.length >> 1); i < n; i++) { p.rgba[i * 4] = p.rgba[i * 4 + 1] = p.rgba[i * 4 + 2] = raw[i * 2]; p.rgba[i * 4 + 3] = raw[i * 2 + 1]; } return p;
  };
  const wall = new Map<number, Promise<Pix>>();
  const tileset = (id: number) => { const s = sets.get(id); if (!s?.data) return null; let p = wall.get(id); if (!p) wall.set(id, p = inflate(s.data, 'deflate', s.w * s.h * s.n * bpp + 64).then(d => colour(d, s.w, s.h * s.n, false))); return p; };
  for (let f = 0; f < count && r.left >= 16; f++) {
    const at = r.pos, size = r.u32(); if (r.u16() !== 0xf1fa) { if (!f) throw new Error('bad frame'); break; } const old = r.u16(); ms.push(r.u16() || speed || 100); r.skip(2); const n = r.u32() || old, stop = Math.min(b.length, at + size), here = new Map<number, Cel>(); cels.push(here);
    for (let i = 0; i < n && r.pos + 6 <= stop; i++) {
      const c = r.pos, len = r.u32(), type = r.u16(), end = Math.min(b.length, c + len); if (len < 6) break;
      if (type === 0x2004) { const fl = r.u16(), type = r.u16(), level = r.u16(); r.skip(4); const mode = MODES[r.u16()] ?? 'normal', alpha = r.u8(); r.skip(3); const name = str(), tiles = type === 2 ? r.u32() : 0; let up = layers.length - 1; while (up >= 0 && layers[up].level >= level) up--; if (up >= 0) layers[up].kids.push(layers.length); layers.push({ on: !!(fl & 1), back: !!(fl & 8), ref: !!(fl & 64), type, level, mode, alpha: flags & 1 || type === 1 ? alpha / 255 : 1, name, tiles, kids: [], up }); }
      else if (type === 0x2005) {
        const li = r.u16(), x = r.i16(), y = r.i16(), alpha = r.u8() / 255, kind = r.u16(), z = r.i16(); r.skip(5); const cel: Cel = { x, y, alpha, z }, back = layers[li]?.back ?? false;
        if (kind === 1) cel.link = r.u16();
        else if (kind === 0 || kind === 2) { const w = r.u16(), h = r.u16(), d = b.subarray(r.pos, end); if (w && h) cel.pix = async () => colour(kind ? await inflate(d, 'deflate', w * h * bpp + 64) : d, w, h, back); }
        else if (kind === 3) {
          const w = r.u16(), h = r.u16(), bits = r.u16(), id = r.u32(), fx = r.u32(), fy = r.u32(), fd = r.u32(); r.skip(10); const d = b.subarray(r.pos, end), ts = layers[li]?.tiles ?? 0;
          cel.pix = async () => {
            const s = sets.get(ts), t = await tileset(ts); if (!s || !t) throw new Error('tiles are in another file'); const m = new Reader(await inflate(d, 'deflate', w * h * bits / 8 + 64)), out = pix(w * s.w, h * s.h), S = new Uint32Array(t.rgba.buffer), D = new Uint32Array(out.rgba.buffer);
            for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w && m.left >= bits / 8; tx++) { const v = bits === 32 ? m.u32() : bits === 16 ? m.u16() : m.u8(), n = (v & id) >>> 0; if (s.zero ? n === 0 : v === 0xffffffff) continue; if (n >= s.n) continue; for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { let a = v & fx ? s.w - 1 - x : x, c = v & fy ? s.h - 1 - y : y; if (v & fd) [a, c] = [c, a]; if (a < s.w && c < s.h) D[(ty * s.h + y) * out.w + tx * s.w + x] = S[(n * s.h + c) * s.w + a]; } }
            return out;
          };
        }
        here.set(li, cel);
      }
      else if (type === 0x2018 && !tags.length) { const n = r.u16(); r.skip(8); for (let k = 0; k < n && r.pos < end; k++) { const from = r.u16(), to = r.u16(), dir = r.u8(); r.skip(12); tags.push({ from, to, dir, name: str() }); } }
      else if (type === 0x2019) { fresh = true; colours = Math.max(colours, Math.min(1024, r.u32())); const a = r.u32(), z = r.u32(); r.skip(8); for (let k = a; k <= z && r.pos < end; k++) { const named = r.u16() & 1; if (k < 1024) pal.set(r.bytes(4), k * 4); else r.skip(4); if (named) str(); } }
      else if ((type === 4 || type === 0x11) && !fresh) { const n = r.u16(); let k = 0; for (let p = 0; p < n && r.pos < end; p++) { k += r.u8(); for (let m = r.u8() || 256; m > 0; m--, k++) { const c = r.bytes(3); if (k < 256) { for (let q = 0; q < 3; q++) pal[k * 4 + q] = type === 4 ? c[q] : c[q] * 255 / 63; pal[k * 4 + 3] = 255; } } } colours = Math.max(colours, Math.min(256, k)); }
      else if (type === 0x2023) { const id = r.u32(), fl = r.u32(), n = r.u32(), w = r.u16(), h = r.u16(); r.skip(16); str(); if (fl & 1) r.skip(8); const s = { w, h, n, zero: !!(fl & 4) }; sets.set(id, fl & 2 && w && h && n && w * h * n < 6e7 ? { ...s, data: r.bytes(Math.min(r.u32(), r.left)) } : s); }
      r.seek(end);
    }
    r.seek(Math.max(r.pos, at + size));
  }
  if (!cels.length) throw new Error('no frames');
  const shown = (i: number): boolean => i < 0 || (layers[i].on && shown(layers[i].up)), groups = !!(flags & 2), missing = new Set<string>(), kept = new Map<Cel, Pix | null>();
  const get = async (f: number, li: number): Promise<[Cel, Pix] | null> => { let c = cels[f].get(li); for (let hop = 0; c?.link !== undefined && hop < 4; hop++) c = cels[c.link]?.get(li); if (!c?.pix) return null; let p = kept.get(c); if (p === undefined) { try { p = await c.pix(); } catch { p = null; missing.add(layers[li].name); } kept.set(c, p); if (kept.size > 400) kept.delete(kept.keys().next().value!); } return p && [c, p]; };
  const draw = async (f: number, dst: Pix, list: number[]): Promise<void> => {
    const flat: number[] = [], walk = (l: number[]) => { for (const i of l) { const y = layers[i]; if (!y.on || y.ref) continue; if (y.type === 1 && !(groups && (y.alpha < 1 || y.mode !== 'normal'))) walk(y.kids); else flat.push(i); } }; walk(list);
    const z = (i: number) => cels[f].get(i)?.z ?? 0; flat.sort((a, b) => a + z(a) - b - z(b) || z(a) - z(b));
    for (const i of flat) { const y = layers[i]; if (y.type === 1) { const g = pix(W, H); await draw(f, g, y.kids); lay(dst, g, 0, 0, y.alpha, y.mode, true); continue; } const c = await get(f, i); if (c) lay(dst, c[1], c[0].x, c[0].y, c[0].alpha * y.alpha, y.mode, true); }
  };
  const top = layers.flatMap((l, i) => l.up < 0 ? [i] : []), shots: Shot[] = [], kx = px > py ? Math.min(8, Math.round(px / py)) : 1, ky = py > px ? Math.min(8, Math.round(py / px)) : 1, n = room(W * kx, H * ky, cels.length);
  for (let f = 0; f < n; f++) { const p = pix(W, H); await draw(f, p, top); shots.push({ rgba: stretch(p, kx, ky).rgba, ms: ms[f] }); }
  const w = W * kx, h = H * ky, pictures = layers.filter(l => l.type !== 1).length, hidden = layers.filter((l, i) => l.type !== 1 && !shown(i)).length;
  return { view: moving(w, h, shots), also: tagged(w, h, shots, tags), facts: { Dimensions: `${W} × ${H}`, Frames: cels.length > 1 ? cels.length > n ? `${n} of ${cels.length}` : cels.length : undefined, Layers: hidden ? `${pictures}, ${hidden} hidden` : pictures, Colours: bpp === 1 ? colours || 256 : bpp === 2 ? 'Greyscale' : 'Full colour', Tags: tags.length && tags.length < 12 ? tags.map(t => t.name).join(', ') : tags.length || undefined, 'Not shown': missing.size ? [...missing].join(', ') : undefined } };
}
