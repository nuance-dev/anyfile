import { Zip, esc } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { lz4, lzo, png } from './codecs.ts';
import { Archive, type Node } from './plist.ts';
import { paint, paper, sane, type Layer, type Mask } from './paint.ts';

const MODES: Record<number, string> = { 0: 'normal', 1: 'multiply', 2: 'screen', 3: 'add', 4: 'lighten', 5: 'exclusion', 6: 'difference', 7: 'subtract', 8: 'linear burn', 9: 'dodge', 10: 'burn', 11: 'overlay', 12: 'hard light', 13: 'color', 14: 'luminosity', 15: 'hue', 16: 'saturation', 17: 'soft light', 19: 'darken', 20: 'hard mix', 21: 'vivid light', 22: 'linear light', 23: 'pin light', 24: 'lighter color', 25: 'darker color', 26: 'divide' };

/** Tiles of one layer, rows counted from the bottom, into a picture the right way up. */
async function tiles(zip: Zip, id: string, w: number, h: number, size: number, n: 1 | 4): Promise<Uint8Array | null> {
  const mine = byLayer(zip).get(id); if (!mine) return null; const px = new Uint8Array(w * h * n); if (n === 1) px.fill(255);
  for (const [path, cx, cy] of mine) {
    const x0 = cx * size, y0 = cy * size, tw = Math.min(size, w - x0), th = Math.min(size, h - y0); if (tw <= 0 || th <= 0) continue;
    const raw = await zip.read(path), t = path.endsWith('.lz4') ? lz4(raw, tw * th * n) : lzo(raw, tw * th * n);
    for (let y = 0; y < th; y++) px.set(t.subarray(y * tw * n, (y + 1) * tw * n), ((h - 1 - y0 - y) * w + x0) * n);
  }
  if (n === 4) for (let i = 3; i < px.length; i += 4) { const a = px[i]; if (a && a < 255) { const k = 255 / a; px[i - 3] = Math.min(255, px[i - 3] * k + .5); px[i - 2] = Math.min(255, px[i - 2] * k + .5); px[i - 1] = Math.min(255, px[i - 1] * k + .5); } }
  return px;
}
const lists = new WeakMap<Zip, Map<string, [string, number, number][]>>();
function byLayer(zip: Zip) { let m = lists.get(zip); if (!m) { lists.set(zip, m = new Map()); for (const p of zip.entries.keys()) { const x = /(?:^|\/)([^/]+)\/(\d+)~(\d+)\.(?:chunk|lz4)$/.exec(p); if (x) { let l = m.get(x[1]); if (!l) m.set(x[1], l = []); l.push([p, +x[2], +x[3]]); } } } return m; }

function layer(n: Node, zip: Zip, w: number, h: number, size: number): Layer | null {
  const alpha = Math.max(0, Math.min(1, n.num('opacity', 1)));
  if (n.cls === 'SilicaGroup') return n.num('isHidden') ? null : { name: n.str('name'), alpha, mode: 'pass', clip: !!n.num('isClipped'), kids: stack(n.list('children'), zip, w, h, size) };
  if (n.num('hidden')) return null; const mode = MODES[n.num('extendedBlend', n.num('blend'))]; if (!mode) throw new Error('unknown blend mode'); const mask = n.node('mask');
  return { name: n.str('name'), alpha, mode, clip: !!n.num('clipped'), load: async () => { const px = await tiles(zip, n.str('UUID'), w, h, size, 4); return px && { x: 0, y: 0, w, h, px }; }, mask: mask ? async (): Promise<Mask | null> => { const px = await tiles(zip, mask.str('UUID'), w, h, size, 1); return px && { x: 0, y: 0, w, h, px, out: 255 }; } : undefined };
}
const stack = (l: Node[], zip: Zip, w: number, h: number, size: number) => l.map(n => layer(n, zip, w, h, size)).filter((x): x is Layer => !!x).reverse();

function turn(px: Uint8Array, w: number, h: number, o: number, fx: boolean, fy: boolean): [Uint8Array, number, number] {
  if (o < 2 && !fx && !fy) return [px, w, h]; const side = o > 2, W = side ? h : w, H = side ? w : h, s = new Uint32Array(px.buffer, px.byteOffset, w * h), d = new Uint32Array(w * h);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = fx ? W - 1 - x : x, v = fy ? H - 1 - y : y; let sx = u, sy = v; if (o === 2) { sx = w - 1 - u; sy = h - 1 - v; } else if (o === 3) { sx = w - 1 - v; sy = u; } else if (o === 4) { sx = v; sy = h - 1 - u; } d[y * W + x] = s[sy * w + sx]; }
  return [new Uint8Array(d.buffer), W, H];
}

/** Wide-gamut canvases, usually Display P3, brought to sRGB. */
function toSrgb(px: Uint8Array, icc: Bytes | null) {
  if (!icc || icc.length < 132) return; const v = new DataView(icc.buffer, icc.byteOffset, icc.length), tag = (s: string) => { const n = Math.min(v.getUint32(128), 60); for (let i = 0; i < n; i++) { const p = 132 + i * 12; if (p + 12 > icc.length) return -1; if (String.fromCharCode(...icc.subarray(p, p + 4)) === s) return v.getUint32(p + 4); } return -1; };
  const xyz = ['rXYZ', 'gXYZ', 'bXYZ'].map(tag); if (xyz.some(p => p < 0 || p + 20 > icc.length)) return; const M = xyz.map(p => [8, 12, 16].map(o => v.getInt32(p + o) / 65536)); if (Math.abs(M[0][0] - .4361) < .004 && Math.abs(M[1][0] - .3851) < .004) return;
  const I = [[3.1338561, -1.6168667, -.4906146], [-.9787684, 1.9161415, .033454], [.0719453, -.2289914, 1.4052427]], m = I.map(r => M.map(c => r[0] * c[0] + r[1] * c[1] + r[2] * c[2]));
  const lin = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }), out = Uint8Array.from({ length: 4097 }, (_, i) => { const c = i / 4096; return 255 * (c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055) + .5; }), q = (x: number) => out[x <= 0 ? 0 : x >= 1 ? 4096 : x * 4096 + .5 | 0];
  let k0 = -1, r = 0, g = 0, b = 0;
  for (let i = 0; i < px.length; i += 4) { if (!px[i + 3]) continue; const k = px[i] << 16 | px[i + 1] << 8 | px[i + 2]; if (k !== k0) { k0 = k; const R = lin[px[i]], G = lin[px[i + 1]], B = lin[px[i + 2]]; r = q(m[0][0] * R + m[0][1] * G + m[0][2] * B); g = q(m[1][0] * R + m[1][1] * G + m[1][2] * B); b = q(m[2][0] * R + m[2][1] * G + m[2][2] * B); } px[i] = r; px[i + 1] = g; px[i + 2] = b; }
}
const span = (s: number) => s < 60 ? '' : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;

export async function procreate(b: Bytes): Promise<Opened> {
  const zip = new Zip(b), root = new Archive(await zip.read('Document.archive')).root, m = /([\d.]+)\s*,\s*([\d.]+)/.exec(root.str('size')); if (!m) throw new Error('no size'); let w = Math.round(+m[1]), h = Math.round(+m[2]); sane(w, h);
  const size = Math.max(16, Math.min(4096, root.num('tileSize', 256))), whole = root.node('composite'), layers = root.list('layers').length || undefined, facts: Opened['facts'] = { Layers: layers, 'Time spent': span(root.num('SilicaDocumentTrackedTimeKey')), Strokes: root.num('strokeCount') || undefined };
  try {
    let px = whole && await tiles(zip, whole.str('UUID'), w, h, size, 4);
    if (!px) { const c = root.data('backgroundColor'), v = c && new DataView(c.buffer, c.byteOffset, c.length), hide = root.num('backgroundHidden'), q = (i: number) => v && c.length >= 16 ? Math.round(v.getFloat32(i * 4, true) * 255) : 255; px = hide ? new Uint8Array(w * h * 4) : paper(w, h, q(0), q(1), q(2)); const l = stack(root.list('unwrappedLayers').length ? root.list('unwrappedLayers') : root.list('layers'), zip, w, h, size); if (!byLayer(zip).size && l.length) throw new Error('no pixels'); await paint(px, w, h, l); }
    toSrgb(px, root.node('colorProfile')?.data('SiColorProfileArchiveICCDataKey') ?? null);
    [px, w, h] = turn(px, w, h, root.num('orientation', 1), !!root.num('flippedHorizontally'), !!root.num('flippedVertically'));
    return { view: { kind: 'image', w, h, rgba: px }, facts: { Dimensions: `${w} × ${h}`, ...facts } };
  } catch (e) {
    if (!zip.has('QuickLook/Thumbnail.png')) throw e; const t = await zip.read('QuickLook/Thumbnail.png'), p = await png(t);
    return { view: { kind: 'image', w: p.w, h: p.h, blob: { type: 'image/png', data: t } }, facts: { Dimensions: `${w} × ${h}`, ...facts, Shown: 'the small preview' } };
  }
}

const FONT = 'font-family="-apple-system,BlinkMacSystemFont,Inter,Segoe UI,sans-serif"';
const hsb = (h: number, s: number, v: number) => { const f = (n: number) => { const k = (n + h * 6) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); }; return `rgb(${f(5)},${f(3)},${f(1)})`; };
type Swatch = { hue?: number; saturation?: number; brightness?: number; alpha?: number } | null;

/** Ten across, as Procreate lays them out, gaps kept. */
export async function swatches(b: Bytes): Promise<Opened> {
  const zip = new Zip(b), j = JSON.parse(await zip.text('Swatches.json')), all = (Array.isArray(j) ? j : [j]) as { name?: string; swatches?: Swatch[] }[]; let y = 0, count = 0; const boards: (Page & { x: number; y: number })[] = [];
  for (const p of all.slice(0, 500)) {
    if (!Array.isArray(p?.swatches)) continue; const list = p.swatches.slice(0, 3000), last = list.findLastIndex(s => !!s), rows = Math.max(3, Math.ceil((last + 1) / 10)), C = 84, w = C * 10 + 64, h = rows * C + 118; let s = '';
    list.forEach((c, i) => { if (!c) return; count++; const n = (x: unknown) => Math.max(0, Math.min(1, Number(x) || 0)); s += `<rect x="${32 + i % 10 * C}" y="${86 + Math.floor(i / 10) * C}" width="${C + .4}" height="${C + .4}" fill="${hsb(n(c.hue), n(c.saturation), n(c.brightness))}"${c.alpha !== undefined && n(c.alpha) < 1 ? ` fill-opacity="${n(c.alpha)}"` : ''}/>`; });
    boards.push({ x: 0, y, w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><defs><clipPath id="r"><rect x="32" y="86" width="${C * 10}" height="${rows * C}" rx="16"/></clipPath></defs><rect width="${w}" height="${h}" fill="#1c1c1e"/><text x="34" y="55" ${FONT} font-size="26" font-weight="600" fill="#f5f5f7">${esc((p.name ?? '').trim() || 'Palette')}</text><g clip-path="url(#r)"><rect x="32" y="86" width="${C * 10}" height="${rows * C}" fill="#2a2a2d"/>${s}</g></svg>` }); y += h + 48;
  }
  if (!boards.length) throw new Error('no colours'); return { view: { kind: 'boards', boards, background: '#1c1c1e' }, facts: { Colours: count, Palettes: boards.length > 1 ? boards.length : undefined } };
}

const b64 = (b: Bytes) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
/** The brush library: name and stroke, as the app lists them. */
export async function brushes(b: Bytes): Promise<Opened> {
  const zip = new Zip(b), names = [...zip.entries.keys()], found = names.filter(n => /(^|\/)Brush\.archive$/.test(n) && !/(^|\/)(Reset|Sub\d+)\//.test(n) && !n.startsWith('__MACOSX')); if (!found.length) throw new Error('no brushes'); let set = '';
  if (zip.has('brushset.plist')) { const t = await zip.text('brushset.plist'); set = /<key>name<\/key>\s*<string>([^<]*)/.exec(t)?.[1] ?? ''; const order = [...t.matchAll(/<string>([0-9A-Fa-f-]{36})<\/string>/g)].map(m => m[1]); const at = (n: string) => { const i = order.indexOf(n.split('/')[0]); return i < 0 ? 1e9 : i; }; found.sort((a, c) => at(a) - at(c)); }
  const W = 620, R = 178, list = found.slice(0, 400), one = list.length === 1, top = set ? 84 : 20, H = top + list.length * R + 20; let s = '', by = ''; const boards: (Page & { x: number; y: number })[] = [];
  for (let i = 0; i < list.length; i++) {
    const dir = list[i].slice(0, -13), y = top + i * R; let name = 'Brush'; try { const r = new Archive(await zip.read(list[i])).root; name = r.str('name') || name; by ||= r.str('authorName'); } catch { /* the stroke still shows */ }
    const pic = [dir + 'QuickLook/Thumbnail.png', dir + 'Shape.png'].find(p => zip.has(p)); s += `<rect x="12" y="${y + 6}" width="${W - 24}" height="${R - 12}" rx="16" fill="#2a2a2d"/><text x="32" y="${y + 38}" ${FONT} font-size="17" font-weight="500" fill="#f5f5f7">${esc(name)}</text>`;
    if (pic) { const t = await zip.read(pic); if (t.length < 4e6) s += `<image x="32" y="${y + 48}" width="${W - 64}" height="${R - 66}" preserveAspectRatio="xMidYMid meet" href="data:image/png;base64,${b64(t)}"/>`; }
    if (one) for (const [k, f] of [['Tip', 'Shape.png'], ['Grain', 'Grain.png']] as const) if (zip.has(dir + f)) { const t = await zip.read(dir + f), z = 300, x = boards.length * (z + 20); boards.push({ x, y: H + 20, w: z, h: z, name: k, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300" fill="#1c1c1e"/><image x="20" y="20" width="260" height="260" href="data:image/png;base64,${b64(t)}"/></svg>` }); }
  }
  boards.unshift({ x: 0, y: 0, w: W, h: H, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#1c1c1e"/>${set ? `<text x="26" y="54" ${FONT} font-size="26" font-weight="600" fill="#f5f5f7">${esc(set)}</text>` : ''}${s}</svg>` });
  return { view: { kind: 'boards', boards, background: '#1c1c1e' }, facts: { Brushes: found.length, 'Made by': by || undefined } };
}
