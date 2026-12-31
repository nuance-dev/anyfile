import type { Open, Page, View } from '../../core/types.ts';
import { colors, spots, type Colors } from './color.ts';
import { compose, fits, picture } from './compose.ts';
import { artboards } from './boards.ts';
import { parse, row, rows, type Doc, type Layer } from './psd.ts';

const MODE = ['Bitmap', 'Grayscale', 'Indexed', 'RGB', 'CMYK', '', '', 'Multichannel', 'Duotone', 'Lab'], MAX = 64e6;
export interface Shot { w: number; h: number; rgba: Uint8ClampedArray; step: number }

/** The finished picture Photoshop saves after the layers. Very large ones are averaged down while reading.
 *  Old versions could save a note there instead ("Photoshop 3.0 is required"): black on white, nothing else. That counts as empty. */
async function merged(doc: Doc, col: Colors): Promise<{ shot: Shot; empty: boolean }> {
  const { w, h } = doc, step = Math.max(1, Math.ceil(Math.sqrt(w * h / MAX)), Math.ceil(Math.max(w, h) / 16000)), src = await rows(doc.bytes.subarray(doc.merged), w, h, doc.channels, doc.depth, doc.psb); if (!src.whole) throw new Error('cut short');
  const W = Math.ceil(w / step), H = Math.ceil(h / step), out = new Uint8ClampedArray(W * H * 4), rs = Array.from({ length: col.planes }, () => row(doc.depth, w)), ids = doc.res.get(1053), first = ids && ids.length >= 4 ? ids[0] | ids[1] | ids[2] | ids[3] : -1;
  const nameless = doc.count > 0 && ![1006, 1007, 1045, 1053, 1077].some(k => doc.res.has(k)), alpha = doc.channels > col.planes && (doc.mergedAlpha || nameless || first === 0 && doc.names[0]?.startsWith('Transparen')) ? row(doc.depth, w) : null, line = step > 1 ? new Uint8ClampedArray(w * 4) : out, acc = new Float64Array(step > 1 ? W * 4 : 0); let empty = true; const extra = spots(doc, col, col.planes + (alpha ? 1 : 0)), plate = row(doc.depth, w);
  const clear = doc.mode === 2 && doc.res.get(1047), hole = clear && clear.length >= 2 ? clear[0] << 8 | clear[1] : -1;
  const flush = (y: number) => { const o = (y / step | 0) * W * 4; for (let x = 0; x < W; x++) { const a = acc[x * 4 + 3], n = ny * Math.min(step, w - x * step); if (a) for (let c = 0; c < 3; c++) out[o + x * 4 + c] = acc[x * 4 + c] / a; out[o + x * 4 + 3] = a / n; } acc.fill(0); ny = 0; };
  const skim = (y: number) => step > 2 && y % step !== 0 && y % step !== step >> 1 && y !== h - 1; let ny = 0;   // two rows of each block are enough at this size
  for (let y = 0; y < h; y++) {
    if (skim(y)) { if (y % step === step - 1) flush(y); continue; }
    for (let c = 0; c < rs.length; c++) src.read(c, y, rs[c]); if (alpha) src.read(col.planes, y, alpha); const at = step > 1 ? 0 : y * w * 4; col.convert(rs, w, line, at);
    for (const { plane, ink, solid } of extra) { src.read(plane, y, plate); for (let x = 0, p = at; x < w; x++, p += 4) { const a = 1 - plate[x] / 255; if (a > 0) for (let c = 0; c < 3; c++) { const v = line[p + c]; line[p + c] = v * (1 - a) + a * ((1 - solid) * v * ink[c] / 255 + solid * ink[c]); } } }
    if (alpha) for (let x = 0, p = at; x < w; x++, p += 4) { const a = alpha[x]; line[p + 3] = a; if (a > 0 && a < 255 && !nameless) { const k = 255 / a, m = 255 - a; line[p] = (line[p] - m) * k; line[p + 1] = (line[p + 1] - m) * k; line[p + 2] = (line[p + 2] - m) * k; } }   // it was saved over white
    else for (let x = 0, p = at + 3; x < w; x++, p += 4) line[p] = rs[0][x] === hole ? 0 : 255;
    if (empty) for (let p = at; p < at + w * 4; p += 4) if (line[p + 3] && (line[p] !== line[p + 1] || line[p] !== line[p + 2] || line[p] > 3 && line[p] < 252)) { empty = false; break; }
    if (step > 1) {
      for (let x = 0; x < w; x++) { const q = (x / step | 0) * 4, a = line[x * 4 + 3]; acc[q] += line[x * 4] * a; acc[q + 1] += line[x * 4 + 1] * a; acc[q + 2] += line[x * 4 + 2] * a; acc[q + 3] += a; }
      ny++; if (y % step === step - 1 || y === h - 1) flush(y);
    }
  }
  return { shot: { w: W, h: H, rgba: out, step }, empty };
}

const open: Open = async (_id, { bytes }) => {
  const doc = parse(bytes), col = colors(doc), { w, h } = doc, real = doc.res.get(1057)?.[4] !== 0, all: Layer[] = [], walk = (l: Layer[]) => l.forEach(x => x.kids ? walk(x.kids) : all.push(x)); walk(doc.layers);
  let shot: Shot | undefined, own = false; const missing = new Set<string>(); let why: unknown;
  try { const m = await merged(doc, col); if (real && (!m.empty || doc.mode === 0) || !doc.count) shot = m.shot; else if (fits(doc)) { const c = await compose(doc, col, missing).catch(() => null); shot = c ?? m.shot; own = !!c; } else shot = m.shot; }
  catch (e) { why = e; if (doc.count && fits(doc)) { shot = await compose(doc, col, missing); own = true; } }
  const ppi = doc.res.get(1005), dpi = ppi && ppi.length >= 4 ? Math.round((ppi[0] << 8 | ppi[1]) + (ppi[2] << 8 | ppi[3]) / 65536) : 0;
  const facts: Record<string, string | number | undefined> = { Dimensions: `${w} × ${h}`, Resolution: dpi ? `${dpi} ppi` : undefined, Colour: `${MODE[doc.mode] || 'Unknown'}${doc.depth > 1 ? `, ${doc.depth} bit` : ''}`, Profile: col.profile, Inks: spots(doc, col, col.planes).map(s => doc.names[s.plane - col.planes]).filter(Boolean).join(', ') || undefined, Layers: doc.count || undefined };
  if (!shot) { const t = doc.res.get(1036); if (!t || t.length < 40) throw why ?? new Error('no picture'); return { view: { kind: 'image', w: 0, h: 0, blob: { type: 'image/jpeg', data: t.slice(28) } }, facts: { ...facts, Shown: 'Small preview, the rest is damaged' } }; }
  if (shot.step > 1) facts.Shown = `At 1/${shot.step} size`; if (own) facts.Shown = missing.size ? `Built from layers, without ${[...missing].join(', ')}` : 'Built from layers';
  const boards = await artboards(doc, col, shot), view: View = boards?.length ? { kind: 'boards', boards } : { kind: 'image', w: shot.w, h: shot.h, rgba: shot.rgba, pixelated: doc.mode === 0 || undefined }; if (boards?.length) facts.Artboards = boards.length;
  const seen = all.filter(l => l.right > l.left && l.bottom > l.top && (l.right - l.left) * (l.bottom - l.top) < 4e7); if (seen.length < 2) return { view, facts };
  return { view, facts, also: [{ name: 'Layers', view: { kind: 'pages', count: seen.length, size: [w, h] } }], page: async (i): Promise<Page> => { const l = seen[seen.length - 1 - i], p = await picture(doc, col, l); return { w: p.w, h: p.h, name: l.name, image: { w: p.w, h: p.h, rgba: p.px } }; } };
};
export default open;
