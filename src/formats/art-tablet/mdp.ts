import { Reader, Xml, ascii, inflate } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { fastlz, snappy } from './codecs.ts';
import { apart, known, paint, sane, type Layer, type Pixels } from './paint.ts';

const MODES: Record<string, string> = { through: 'pass', mul: 'multiply', dark: 'darken', light: 'lighten', diff: 'difference', color: 'color', hue: 'hue', sat: 'saturation', lum: 'luminosity', softlight: 'soft light', hardlight: 'hard light', add: 'add', screen: 'screen', overlay: 'overlay', burn: 'burn', dodge: 'dodge', exclusion: 'exclusion', subtract: 'subtract', divide: 'divide' };

export async function mdp(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true).seek(12), xl = r.u32(); r.u32(); const xml = Xml.parse(new TextDecoder().decode(r.bytes(xl))), top = xml.tag === 'Mdiapp' ? xml : xml.find('Mdiapp'); if (!top) throw new Error('no artwork');
  const int = (x: Xml, k: string, or = 0) => { const v = Number(x.attr[k] ?? or); return Number.isFinite(v) ? v : or; }, yes = (x: Xml, k: string, or = false) => (x.attr[k] ?? String(or)) === 'true', W = int(top, 'width'), H = int(top, 'height'); sane(W, H);
  const bins = new Map<string, { how: number; raw: number; data: Bytes }>(); while (r.left >= 132) { const at = r.pos; if (r.str(4) !== 'PAC ') break; const total = r.u32(), how = r.u32(), len = r.u32(), raw = r.u32(); r.skip(48); const name = ascii(r.bytes(64)).split('\0')[0]; bins.set(name, { how, raw, data: r.bytes(len) }); if (total < 132) break; r.seek(at + total); }
  const bin = async (n: string) => { const c = bins.get(n); if (!c) return null; return c.how === 1 ? inflate(c.data, 'deflate', 2 ** 30) : c.data; };

  /** A layer's tiles, cut to the part that is painted. n is bytes a pixel, 0 for one bit. */
  const tiles = async (name: string, w: number, h: number, n: number) => {
    sane(w, h); const d = await bin(name); if (!d) return null; const t = new Reader(d, true); if (t.left < 8) return null; const count = t.u32(), z = t.u32(); if (!count) return null; if (!z || z > 4096 || count > 1e6) throw new Error('damaged layer');
    const list: { x: number; y: number; how: number; data: Bytes }[] = []; let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let i = 0; i < count; i++) { const x = t.u32() * z, y = t.u32() * z, how = t.u32(), len = t.u32(), data = t.bytes(len); t.seek(Math.min(d.length, t.pos + 3 & ~3)); if (x >= w || y >= h) continue; list.push({ x, y, how, data }); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, Math.min(w, x + z)); y1 = Math.max(y1, Math.min(h, y + z)); }
    if (!list.length) return null; const cw = x1 - x0, ch = y1 - y0, m = n || 1, px = new Uint8Array(cw * ch * m), line = n ? z * n : Math.ceil(z / 8), size = line * z;
    for (const q of list) {
      const s = q.how === 0 ? await inflate(q.data, 'deflate', size + 64) : q.how === 1 ? snappy(q.data, size) : q.how === 2 ? fastlz(q.data, size) : null; if (!s || s.length < size) throw new Error('unusual layer'); const tw = Math.min(z, x1 - q.x), th = Math.min(z, y1 - q.y);
      for (let y = 0; y < th; y++) { const o = ((q.y - y0 + y) * cw + q.x - x0) * m, a = y * line; if (n) px.set(s.subarray(a, a + tw * n), o); else for (let x = 0; x < tw; x++) px[o + x] = s[a + (x >> 3)] >> (7 - (x & 7)) & 1 ? 255 : 0; }
    }
    return { x: x0, y: y0, w: cw, h: ch, px };
  };
  const swap = (px: Uint8Array) => { for (let i = 0; i < px.length; i += 4) { const c = px[i]; px[i] = px[i + 2]; px[i + 2] = c; } return px; };

  let count = 0, plain = true; const roots: Layer[] = [], folders = new Map<number, Layer[]>(), all = top.one('Layers')?.of('Layer') ?? []; for (const l of all) if (l.attr.type === 'folder') folders.set(int(l, 'id'), []);
  for (const l of all) {
    const type = l.attr.type, folder = type === 'folder', up = folders.get(int(l, 'parentId', -1)) ?? roots, mode = MODES[l.attr.mode] ?? l.attr.mode ?? 'normal'; if (!folder) count++; if (!yes(l, 'visible', true) || yes(l, 'draft')) continue; if (!known(mode) || yes(l, 'masking') || !/^(32bpp|8bpp|1bpp|folder|text)$/.test(type)) plain = false;
    const load = async (): Promise<Pixels | null> => {
      const n = type === '8bpp' ? 1 : type === '1bpp' ? 0 : 4, text = type === 'text', p = await tiles(l.attr.bin, int(l, 'width', W), int(l, 'height', H), n); if (!p) return null; const x = p.x + int(l, text ? 'tofsx' : 'ofsx'), y = p.y + int(l, text ? 'tofsy' : 'ofsy'); if (n === 4) return { ...p, x, y, px: swap(p.px) };
      const c = parseInt(l.attr.color ?? 'FF000000', 16), px = new Uint8Array(p.px.length * 4); for (let i = 0, o = 0; i < p.px.length; i++, o += 4) { px[o] = c >>> 16; px[o + 1] = c >>> 8; px[o + 2] = c; px[o + 3] = p.px[i]; } return { ...p, x, y, px };
    };
    up.push({ name: l.attr.name, alpha: int(l, 'alpha', 255) / 255, mode, clip: yes(l, 'clipping'), ...(folder ? { kids: folders.get(int(l, 'id'))! } : { load }) });
  }
  const facts = { Dimensions: `${W} × ${H}`, Layers: count, Resolution: int(top, 'dpi') ? `${int(top, 'dpi')} dpi` : undefined }, th = top.find('Thumb'), tw = th ? int(th, 'width') : 0, hh = th ? int(th, 'height') : 0, raw = th && tw && hh ? await bin(th.attr.bin) : null, small = raw && raw.length >= tw * hh * 4 ? swap(raw.slice(0, tw * hh * 4)) : null;
  try {
    const px = new Uint8Array(W * H * 4); { /* the program's own preview has this paper too, even when the canvas is see-through */ const c = ['bgColorR', 'bgColorG', 'bgColorB'].map(k => int(top, k, 255)); for (let i = 0; i < px.length; i += 4) { px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255; } }
    await paint(px, W, H, roots); const d = small ? apart(px, W, H, small, tw, hh) : plain ? 0 : 99; if (d < (plain ? 8 : 3)) return { view: { kind: 'image', w: W, h: H, rgba: px }, facts };
  } catch (e) { if (!small) throw e; }
  if (!small) throw new Error('unusual layers'); return { view: { kind: 'image', w: tw, h: hh, rgba: small }, facts: { ...facts, Shown: `the preview, ${tw} × ${hh}` } };
}
