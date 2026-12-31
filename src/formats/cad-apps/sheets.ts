// A SolidWorks drawing is redrawn from its parts, which are other files. What it keeps of itself is a sharp picture of the sheet it was saved on, and a smaller one of each.
import type { Bitmap, Input, Opened } from '../../core/types.ts';
import { members } from './solidworks.ts';
import { bitmap, dib, ONLY, pictures, sizeOf } from './see.ts';

/** Without the empty white around the paper. */
function trim(g: Bitmap): Bitmap {
  const d = g.rgba; if (!d) return g; const { w, h } = g, white = (i: number) => d[i * 4] > 253 && d[i * 4 + 1] > 253 && d[i * 4 + 2] > 253; let t = h, l = w, r = 0, b = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!white(y * w + x)) { if (y < t) t = y; b = y; if (x < l) l = x; if (x > r) r = x; } if (b - t < 40 || r - l < 40) return g;
  l = Math.max(0, l - 12); t = Math.max(0, t - 12); r = Math.min(w - 1, r + 12); b = Math.min(h - 1, b + 12); const W = r - l + 1, H = b - t + 1, o = new Uint8Array(W * H * 4); for (let y = 0; y < H; y++) o.set(d.subarray(((t + y) * w + l) * 4, ((t + y) * w + l + W) * 4), y * W * 4); return { w: W, h: H, rgba: o };
}
const wide = new TextDecoder('utf-16le');
export async function drawing({ bytes }: Input): Promise<Opened> {
  const m = members(bytes), raw = await m.read('Preview').catch(() => null), sharp = raw && dib(raw, 4), list = await m.read('SheetPreviews/SheetNames').catch(() => null), names: string[] = [];
  if (list) for (let p = 0; p + 4 < list.length; p++) if (list[p] === 0xff && list[p + 1] === 0xfe && list[p + 2] === 0xff) { const n = list[p + 3]; names.push(wide.decode(list.subarray(p + 4, p + 4 + n * 2))); p += 3 + n * 2; }
  const sheets: { name: string; g: Bitmap }[] = []; for (const n of m.names.filter(n => /^Images\/Sheet_\d+$/.test(n)).sort((a, b) => +a.slice(13) - +b.slice(13))) { const d = await m.read(n), p = d && pictures(d, 2)[0]; if (p) sheets.push({ name: names[+n.slice(13)] || `Sheet ${+n.slice(13) + 1}`, g: bitmap(p) }); }
  const made = Math.max(0, ...m.names.map(n => +(/^_MO_VERSION_(\d+)/.exec(n)?.[1] ?? 0))), facts = { Shown: ONLY, Sheets: Math.max(names.length, sheets.length) || undefined, 'Saved with': made >= 1000 ? `SolidWorks ${Math.floor(made / 1000) + 2007}` : undefined };
  if (!sharp && !sheets.length) { const d = await m.read('PreviewPNG').catch(() => null), p = d && pictures(d, 2)[0]; if (!p || sizeOf(p)[0] < 32) throw new Error('This drawing keeps no picture of itself.'); sheets.push({ name: 'Preview', g: bitmap(p) }); }
  const show = (g: Bitmap): Opened['view'] => ({ kind: 'image', ...g }), first = sharp ? trim(sharp) : sheets[0].g;
  return { view: show(first), facts, also: sheets.length > 1 ? sheets.slice(sharp ? 0 : 1).map(s => ({ name: s.name, view: show(s.g) })) : undefined };
}
