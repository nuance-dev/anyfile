import { decodeText, Xml, Zip } from '../../core/bytes.ts';
import type { Bitmap, Bytes, Opened, Page, View } from '../../core/types.ts';
import { compose, knows, type Layer } from './blend.ts';
import { png, isPng, tiff } from './png.ts';
import { layersOf } from './krita.ts';
import { Sqlite } from './sqlite.ts';

/** Width and height from the front of a PNG, JPEG or WebP. */
export function shape(b: Bytes): [number, number] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (isPng(b)) return [v.getUint32(16), v.getUint32(20)];
  if (b[0] === 0x52 && b[8] === 0x57) { const k = b[15]; if (k === 0x58) return [1 + (b[24] | b[25] << 8 | b[26] << 16), 1 + (b[27] | b[28] << 8 | b[29] << 16)]; if (k === 0x4c) { const q = v.getUint32(21, true); return [1 + (q & 0x3fff), 1 + (q >> 14 & 0x3fff)]; } return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff]; }
  if (b[0] === 0xff && b[1] === 0xd8) for (let p = 2; p + 9 < b.length;) { if (b[p] !== 0xff) { p++; continue; } const m = b[p + 1]; if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [v.getUint16(p + 7), v.getUint16(p + 5)]; p += m === 0xff ? 1 : 2 + v.getUint16(p + 2); }
  return [0, 0];
}
export const mime = (b: Bytes) => isPng(b) ? 'image/png' : b[0] === 0xff ? 'image/jpeg' : b[0] === 0x52 ? 'image/webp' : '';
export function picture(b: Bytes): Extract<View, { kind: 'image' }> { const type = mime(b); if (type) { const [w, h] = shape(b); if (!w || !h) throw new Error('empty picture'); return { kind: 'image', w, h, blob: { type, data: b } }; } if (b[0] === 0x49 || b[0] === 0x4d) return { kind: 'image', ...tiff(b) }; throw new Error('unknown picture'); }

const OPS: Record<string, string> = { 'src-over': 'normal', 'dst-in': 'in', 'dst-out': 'erase', 'src-atop': 'atop', 'dst-over': 'behind', plus: 'merge', 'color-dodge': 'dodge', 'color-burn': 'burn', 'hard-light': 'hardlight', 'soft-light': 'softlight' };
/** OpenRaster: the finished picture is in there; when it is not, the layers are put together here. */
export async function ora(b: Bytes): Promise<Opened> {
  const z = new Zip(b);
  async function read(path: string, max: number) {
    const e = z.entries.get(path);
    if (!e || e.size > max || e.packed > max) throw new Error('missing or oversized OpenRaster entry');
    const bytes = await z.read(path, e.size);
    if (bytes.length !== e.size) throw new Error('damaged OpenRaster entry');
    return bytes;
  }
  const img = Xml.parse(decodeText(await read('stack.xml', 4 << 20))).one('image');
  if (!img) throw new Error('no layer list');
  const W = +img.attr.w, H = +img.attr.h;
  if (![W, H].every(n => Number.isSafeInteger(n) && n > 0)) throw new Error('bad image dimensions');
  // Count even the hidden layers without recursing through untrusted XML.
  let count = 0, annotations = 0;
  const pending = [img];
  for (let i = 0; i < pending.length; i++) {
    for (const n of pending[i].nodes) {
      if (pending.length >= 65536) throw new Error('too many OpenRaster elements');
      pending.push(n);
      if (n.is('layer')) count++;
      if (n.is('a')) annotations++;
    }
  }
  const facts: Opened['facts'] = { Dimensions: `${W} × ${H}`, Layers: count, Annotations: annotations || undefined };
  if (z.has('mergedimage.png')) try { const view = picture(await read('mergedimage.png', 256 << 20)); if (view.w === W && view.h === H) return { view, facts }; } catch { /* fall through to the layers */ }
  const root = img.one('stack'); if (!root) throw new Error('no layer list');
  if (W * H > 64e6 || W > 300000 || H > 300000) throw new Error('too big to rebuild from layers');
  // Bound retained PNG pixels and the canvas passes needed for isolated groups.
  let pixels = 64e6, passes = 256e6, remaining = 256 << 20, left = false;
  async function build(s: Xml, out: Layer[], inherited: number, depth: number) {
    if (depth > 24) { left = true; return; }
    for (const n of s.nodes.reverse()) {
      const a = n.attr;
      if (a.visibility === 'hidden' || !(n.is('stack') || n.is('layer'))) continue;
      const opacity = inherited * Math.min(1, +(a.opacity ?? 1));
      if (!Number.isFinite(opacity)) { left = true; continue; }
      if (opacity <= 0) continue;
      // Only auto stacks share the backdrop. Their opacity applies to each child.
      if (n.is('stack') && a.isolation === 'auto') { await build(n, out, opacity, depth + 1); continue; }
      const value = a['composite-op'] ?? 'svg:src-over', op = value.slice(value.lastIndexOf(':') + 1);
      const mode = Object.hasOwn(OPS, op) ? OPS[op] : op;
      const base = { opacity, mode: knows(mode) ? mode : 'normal' };
      if (n.is('stack')) {
        if ((passes -= W * H) < 0) throw new Error('too many isolated groups');
        const kids: Layer[] = [];
        await build(n, kids, 1, depth + 1);
        out.push({ ...base, x: 0, y: 0, w: 0, h: 0, kids });
      } else {
        // OpenRaster coordinates are canvas-relative. Legacy stack offsets are ignored.
        const x = +(a.x ?? 0), y = +(a.y ?? 0);
        if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) { left = true; continue; }
        try {
          const entry = z.entries.get(a.src);
          if (!entry) { left = true; continue; }
          remaining -= Math.max(entry.size, entry.packed);
          if (remaining < 0) { left = true; continue; }
          const p = png(await read(a.src, 128 << 20), pixels);
          pixels -= p.w * p.h;
          out.push({ ...base, x, y, w: p.w, h: p.h, rows: p.h, band: () => p.rgba });
        } catch { left = true; }
      }
    }
  }
  const layers: Layer[] = [];
  await build(root, layers, 1, 0);
  return { view: { kind: 'image', w: W, h: H, rgba: compose(W, H, layers) }, facts: { ...facts, 'Not shown': left ? 'some layers' : undefined } };
}

/** Krita: its own finished picture when it saved one, otherwise the layers. */
export async function kra(b: Bytes): Promise<Opened> {
  const z = new Zip(b), img = Xml.parse(await z.text('maindoc.xml')).find('IMAGE'); if (!img) throw new Error('no picture inside'); const W = +img.attr.width, H = +img.attr.height, n = img.all('layer').length, facts: Opened['facts'] = { Dimensions: `${W} × ${H}`, Layers: n, Colour: { RGBA: undefined, GRAYA: 'Greyscale', CMYK: 'CMYK', LABA: 'Lab', RGBA16: '16 bit', RGBAF16: '16 bit float', RGBAF32: '32 bit float' }[img.attr.colorspacename as 'RGBA'] };
  if (z.has('documentinfo.xml')) try { const t = Xml.parse(await z.text('documentinfo.xml')).find('title')?.text.trim(); if (t) facts.Title = t; } catch { /* not needed */ }
  if (z.has('mergedimage.png')) try { return { view: picture(await z.read('mergedimage.png')), facts }; } catch { /* fall through to the layers */ }
  const { layers, left } = await layersOf(z, img); if (!layers.length) throw new Error('no layers that can be drawn'); return { view: { kind: 'image', w: W, h: H, rgba: compose(W, H, layers) }, facts: { ...facts, 'Not shown': left.size ? [...left].join(', ') : undefined } };
}

/** Krita's small files that carry a script or a drawing and a picture of it. */
export async function carried(b: Bytes, inner: string): Promise<Opened> { const z = new Zip(b), view = picture(await z.read('preview.png')); let text = ''; try { text = await z.text(inner); } catch { /* the picture is what matters */ } const svg = inner.endsWith('.svg'); return { view, facts: { Name: svg ? /<title>([^<]*)/.exec(text)?.[1] : undefined, Lines: svg || !text ? undefined : text.split('\n').length }, also: text ? [{ name: svg ? 'Drawing' : 'Script', view: { kind: 'text', text, lang: svg ? 'xml' : 'c' } }] : undefined }; }

/** A sheet of small pictures with their names, laid out in rows. */
export function sheet(items: { name: string; image: Bitmap }[], cell = 200): Extract<View, { kind: 'boards' }> {
  const cols = Math.max(1, Math.min(40, Math.ceil(Math.sqrt(items.length * 1.7)))), gap = Math.round(cell * 0.32); return { kind: 'boards', boards: items.map(({ name, image }, i): Page & { x: number; y: number } => { const k = Math.min(3, cell / Math.max(image.w, image.h)), w = image.w * k, h = image.h * k; return { x: (i % cols) * (cell + gap) + (cell - w) / 2, y: Math.floor(i / cols) * (cell + gap) + (cell - h) / 2, w, h, image, name }; }) };
}

/** A Krita bundle: brushes and textures handed around as one file. */
export async function bundle(b: Bytes): Promise<Opened> {
  const z = new Zip(b), items: { name: string; image: Bitmap }[] = [], meta = z.has('meta.xml') ? Xml.parse(await z.text('meta.xml')) : null, facts: Opened['facts'] = {}; let more = 0;
  const seen = new Set<string>(); for (const e of [...z.list()].sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true }))) { const m = /^(paintoppresets|brushes|patterns|seexpr_scripts|gamutmasks)\/(?:.*\/)?([^/]+)\.(kpp|png|jpe?g|gbr|gih|pat|kse|kgm)$/i.exec(e.path); if (!m || seen.has(e.path)) continue; seen.add(e.path); if (items.length >= 600) { more++; continue; } try { let d = await z.read(e.path); if (d[0] === 0x50 && d[1] === 0x4b) d = await new Zip(d).read('preview.png'); let image: Bitmap; if (mime(d)) { const [w, h] = shape(d); if (!w) continue; image = { w, h, blob: { type: mime(d), data: d } }; } else { const v = (await import('./gimp.ts')).stamp(d); image = v; } items.push({ name: m[2].replace(/_/g, ' '), image }); } catch { more++; } }
  if (!items.length) throw new Error('nothing to show'); const val = (t: string) => meta?.find(t)?.text.trim() || undefined; facts.Title = val('title'); facts.Contents = `${items.length} ${[...seen].every(p => /^seexpr/.test(p)) ? 'textures' : [...seen].some(p => /^(patterns|seexpr)/.test(p)) ? 'brushes and textures' : 'brushes'}`; facts.Licence = val('license'); facts['Not shown'] = more || undefined;
  return { view: sheet(items), facts, read: p => z.read(p) };
}

export async function pxd(b: Bytes): Promise<Opened> {
  const z = new Zip(b), info = z.list().find(e => /(^|\/)metadata\.info$/.test(e.path)); if (!info) throw new Error('not a Pixelmator document'); const dir = info.path.slice(0, -13), db = new Sqlite(await z.read(info.path)), size = [...db.rows('document_info')].find(r => r.key === 'size')?.value; let W = 0, H = 0; if (size instanceof Uint8Array && size.length >= 28) { const v = new DataView(size.buffer, size.byteOffset); W = v.getUint32(12, true); H = v.getUint32(20, true); }
  const q = z.list().filter(e => e.path.startsWith(`${dir}QuickLook/`) && !e.dir).sort((a, b) => b.size - a.size)[0]; if (!q) throw new Error('saved without a preview'); const view = picture(await z.read(q.path)), full = view.w >= W && view.h >= H;
  return { view, facts: { Dimensions: W ? `${W} × ${H}` : undefined, Layers: [...db.rows('document_layers')].length, Shown: full ? 'The picture as Pixelmator saved it' : `Pixelmator's preview, ${view.w} × ${view.h}` } };
}
