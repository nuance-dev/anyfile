import { Reader, inflate } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { isPng, png } from './codecs.ts';
import { apart, known, paint, sane, type Layer, type Mask, type Pixels } from './paint.ts';
import { Sqlite, type Row } from './sqlite.ts';

const MODES: Record<number, string> = { 0: 'normal', 1: 'darken', 2: 'multiply', 3: 'burn', 4: 'linear burn', 5: 'subtract', 6: 'darker color', 7: 'lighten', 8: 'screen', 9: 'dodge', 10: 'dodge', 11: 'add', 12: 'add', 13: 'lighter color', 14: 'overlay', 15: 'soft light', 16: 'hard light', 17: 'vivid light', 18: 'linear light', 19: 'pin light', 20: 'hard mix', 21: 'difference', 22: 'exclusion', 23: 'hue', 24: 'saturation', 25: 'color', 26: 'luminosity', 30: 'pass', 36: 'divide' };
const PAPER = 1584, FILTER = 4096, FILL = 2, latin = new TextDecoder('latin1'), num = (r: Row | undefined, k: string, or = 0) => typeof r?.[k] === 'number' ? r[k] as number : or;

export async function clip(b: Bytes): Promise<Opened> {
  const r = new Reader(b, false), head = r.seek(16).u64(); if (r.seek(head).str(8) !== 'CHNKHead') throw new Error('damaged file'); const at = r.seek(head + 24).u64(); if (r.seek(at).str(8) !== 'CHNKSQLi') throw new Error('damaged file'); const db = new Sqlite(r.bytes(Math.min(r.u64(), r.left)));
  const canvas = db.rows('Canvas')[0], rows = db.rows('Layer').filter(l => l.CanvasId === canvas?.MainId), by = new Map(rows.map(l => [l.MainId as number, l])), root = by.get(num(canvas, 'CanvasRootFolder')); if (!root) throw new Error('no canvas');
  const index = (t: string) => new Map(db.rows(t).map(x => [x.MainId as number, x])), mip = index('Mipmap'), info = index('MipmapInfo'), off = index('Offscreen'), ext = new Map(db.rows('ExternalChunk').map(x => [typeof x.ExternalID === 'string' ? x.ExternalID : latin.decode(x.ExternalID as Uint8Array), Number(x.Offset)]));

  const shape = (o: Row | undefined) => {
    if (!(o?.Attribute instanceof Uint8Array)) return null; const a = new Reader(o.Attribute, false), word = () => { const n = a.u32(); if (n > 64) throw new Error('damaged layer'); a.skip(n * 2); }; a.skip(16); word(); const w = a.u32(), h = a.u32(), cols = a.u32(), lines = a.u32(), v = Array.from({ length: 16 }, () => a.u32()); word(); a.skip(4); const full = a.u32(), color = a.left >= 28 ? (a.skip(12), [a.u32() >>> 24, a.u32() >>> 24, a.u32() >>> 24]) : [255, 255, 255];
    return { w, h, cols, lines, planes: v[1], mixed: v[2], bits: v[8], full: !!full, color };
  };
  const screen = (id: number) => off.get(num(info.get(num(mip.get(id), 'BaseMipmapInfo')), 'Offscreen')), size = shape(screen(num(root, 'LayerRenderMipmap'))), W = size?.w ?? Math.round(num(canvas, 'CanvasWidth')), H = size?.h ?? Math.round(num(canvas, 'CanvasHeight')); sane(W, H);

  /** The tiles of a layer (n = 4) or a mask (n = 1). */
  const pixels = async (id: number, n: 1 | 4): Promise<{ w: number; h: number; px: Uint8Array; full: boolean } | null> => {
    const o = screen(id), s = shape(o); if (!o || !s) return null; sane(s.w, s.h); const kind = `${s.planes},${s.mixed}`; if (s.bits === 32 || (n === 4 ? kind !== '1,4' && kind !== '1,1' : s.planes + s.mixed !== 1)) throw new Error('unusual layer');
    const px = new Uint8Array(s.w * s.h * n); if (s.full) { if (n === 1) px.fill(255); else for (let i = 0; i < px.length; i += 4) { px[i] = s.color[0]; px[i + 1] = s.color[1]; px[i + 2] = s.color[2]; px[i + 3] = 255; } }
    const key = o.BlockData instanceof Uint8Array ? latin.decode(o.BlockData) : String(o.BlockData), p = ext.get(key); if (p === undefined) return { w: s.w, h: s.h, px, full: s.full }; r.seek(p); if (r.str(8) !== 'CHNKExta') throw new Error('damaged layer'); r.skip(8); r.skip(r.u64()); const stop = Math.min(b.length, r.u64() + r.pos);
    for (let i = 0; r.pos + 8 < stop && i < s.cols * s.lines; i++) {
      const start = r.pos, len = r.u32(), nl = r.u32(); if (nl !== 19 || len < 60) break; r.skip(38 + 16);
      if (r.u32() === 1) {
        r.skip(4); const t = await inflate(r.bytes(r.u32(true)), 'deflate', 330000), T = 65536, x0 = i % s.cols * 256, y0 = Math.floor(i / s.cols) * 256, tw = Math.min(256, s.w - x0), th = Math.min(256, s.h - y0); if (t.length < (s.planes + s.mixed) * T) throw new Error('cut short');
        for (let y = 0; y < th; y++) for (let x = 0, q = y * 256, d = ((y0 + y) * s.w + x0) * n; x < tw; x++, q++, d += n) if (n === 1) px[d] = t[q]; else { px[d + 3] = t[q]; if (s.mixed === 4) { const c = T + q * 4; px[d] = t[c + 2]; px[d + 1] = t[c + 1]; px[d + 2] = t[c]; } else px[d] = px[d + 1] = px[d + 2] = t[T + q]; }
      }
      r.seek(start + len);
    }
    return { w: s.w, h: s.h, px, full: s.full };
  };

  let count = 0, plain = true; const seen = new Set<number>();
  const tree = (first: number): Layer[] => {
    const out: Layer[] = [];
    for (let id = first; id && !seen.has(id); id = num(by.get(id), 'LayerNextIndex')) {
      seen.add(id); const l = by.get(id); if (!l) break; const type = num(l, 'LayerType'), folder = num(l, 'LayerFolder') & 1, vis = num(l, 'LayerVisibility'); if (!folder) count++; const kids = folder ? tree(num(l, 'LayerFirstChildIndex')) : undefined; if (!(vis & 1)) continue;
      const mode = MODES[num(l, 'LayerComposite')] ?? '?', dx = num(l, 'LayerOffsetX'), dy = num(l, 'LayerOffsetY'), mm = num(l, 'LayerLayerMaskMipmap'), alpha = Math.min(1, num(l, 'LayerOpacity', 256) / 256); if (!known(mode) || type & FILTER && type !== PAPER) plain = false;
      const mask = mm && vis & 2 && type !== PAPER ? async (): Promise<Mask | null> => { const m = await pixels(mm, 1); return m && { x: dx + num(l, 'LayerMaskOffsetX') + num(l, 'LayerMaskOffscrOffsetX'), y: dy + num(l, 'LayerMaskOffsetY') + num(l, 'LayerMaskOffscrOffsetY'), ...m, out: m.full ? 255 : 0 }; } : undefined;
      const load = async (): Promise<Pixels | null> => {
        if (type === PAPER || (type & FILL && num(l, 'DrawColorEnable'))) { const px = new Uint8Array(W * H * 4), c = ['Red', 'Green', 'Blue'].map(k => Math.floor(num(l, `DrawColorMain${k}`) / 2 ** 24)); for (let i = 0; i < px.length; i += 4) { px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255; } return { x: 0, y: 0, w: W, h: H, px }; }
        const p = await pixels(num(l, 'LayerRenderMipmap'), 4); return p && { x: dx + num(l, 'LayerRenderOffscrOffsetX'), y: dy + num(l, 'LayerRenderOffscrOffsetY'), ...p };
      };
      out.push({ name: String(l.LayerName ?? ''), alpha, mode: !folder && mode === 'pass' ? 'normal' : mode, clip: !!num(l, 'LayerClip'), mask, ...(kids ? { kids } : { load }) });
    } return out;
  };
  const layers = tree(num(root, 'LayerFirstChildIndex')), facts = { Dimensions: `${W} × ${H}`, Layers: count, Resolution: num(canvas, 'CanvasResolution') ? `${Math.round(num(canvas, 'CanvasResolution'))} dpi` : undefined };
  const shot = db.rows('CanvasPreview').find(p => p.ImageData instanceof Uint8Array && isPng(p.ImageData)), small = shot?.ImageData as Uint8Array | undefined, sw = num(shot, 'ImageWidth'), sh = num(shot, 'ImageHeight');
  const saved = (note?: string): Opened => ({ view: { kind: 'image', w: sw, h: sh, blob: { type: 'image/png', data: small!.slice() } }, facts: { ...facts, Shown: note } });
  if (small && sw >= W && sh >= H) return saved();   // the program's own flattened picture, nothing lost
  if (plain || !small) try { const px = new Uint8Array(W * H * 4); await paint(px, W, H, layers); if (!small) return { view: { kind: 'image', w: W, h: H, rgba: px }, facts }; const p = await png(small); if (apart(px, W, H, p.px, p.w, p.h) < 4) return { view: { kind: 'image', w: W, h: H, rgba: px }, facts }; } catch (e) { if (!small) throw e; }
  return saved(`the preview, ${sw} × ${sh}`);
}
