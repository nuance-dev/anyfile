import { Zip, esc } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { Ext, msgpack, type Pack } from './msgpack.ts';
import { Archive, type Node } from './plist.ts';

type M = number[];   // a b c d x y
type Item = { m: M; tool: number; width: number; color: number[]; alpha: number; closed?: boolean; pts?: Uint8Array; text?: string; href?: string; size?: [number, number] };
type Layer = { alpha: number; items: Item[] };
const n2 = (x: number) => String(Math.round(x * 100) / 100), b64 = (b: Bytes) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
const matrix = (d: Uint8Array | null | undefined): M => { if (!d || d.length < 64) return [1, 0, 0, 1, 0, 0]; const v = new DataView(d.buffer, d.byteOffset), m = [0, 1, 4, 5, 12, 13].map(i => v.getFloat32(i * 4, true)); if (!m.every(isFinite)) throw new Error('damaged drawing'); return m; };
const hex = (c: number[]) => '#' + c.slice(0, 3).map(x => Math.round(Math.max(0, Math.min(1, x || 0)) * 255).toString(16).padStart(2, '0')).join(''), clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** How wide and how strong each tool draws. The file does not say; these follow what the app writes when it exports the same strokes. */
function ink(tool: number, w: number, p: number, s: number): [width: number, alpha: number, blur: number] {
  switch (tool) {
    case 0: case 13: return [w * (.9 + p * 1.05), 1, tool ? w * .15 : 0]; case 2: case 16: return [w * (1.7 - clamp((s - .03) / .05, 0, 1) * .7), 1, 0]; case 3: return [w * clamp(.5 + (s - .02) * 7.5, .5, 1.4), 1, 0];
    case 5: return [w * .63, clamp(6.8 * p ** 3, .02, .9), clamp(w * .16, .3, 8)]; case 6: return [w * .5, 1, 0]; case 8: return [w, clamp(2.75 * p, .1, .9), 0]; case 12: return [w, .45, clamp(w * .04, 0, 4)]; case 14: case 15: return [w * 1.5, clamp(2.4 * p, .1, .8), 0]; default: return [w, 1, 0];
  }
}

const box = [0, 0, 0, 0], grow = (x: number, y: number, r: number) => { if (x - r < box[0]) box[0] = x - r; if (y - r < box[1]) box[1] = y - r; if (x + r > box[2]) box[2] = x + r; if (y + r > box[3]) box[3] = y + r; };
function draw(t: Item, mask: boolean): string {
  const [a, b, c, d, e, f] = t.m;
  if (t.href) { const [w, h] = t.size!; for (const [x, y] of [[-w, -h], [w, -h], [w, h], [-w, h]]) grow((a * x + c * y) / 2 + e, -(b * x + d * y) / 2 - f, 0); return `<image x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" preserveAspectRatio="none" opacity="${n2(t.alpha)}" transform="matrix(${[a, -b, -c, d, e, -f].join(' ')})" href="${t.href}"/>`; }
  if (t.text !== undefined) { const lines = t.text.split('\n'), top = -lines.length * 15, half = Math.max(...lines.map(l => l.length)) * 7; for (const [x, y] of [[-half, top], [half, top], [half, -top], [-half, -top]]) grow(a * x - c * y + e, -b * x + d * y - f, 0); return `<g transform="matrix(${[a, -b, -c, d, e, -f].join(' ')})" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="24" font-weight="300" text-anchor="middle" fill="${hex(t.color)}" opacity="${n2(t.alpha)}">${lines.map((l, i) => `<text y="${top + i * 30 + 24}">${esc(l)}</text>`).join('')}</g>`; }
  const v = new DataView(t.pts!.buffer, t.pts!.byteOffset, t.pts!.length), n = t.pts!.length >> 4; if (!n) return ''; let p = 0, s = 0; const x: number[] = [], y: number[] = [];
  for (let i = 0; i < n; i++) { const o = i * 16, u = v.getFloat32(o, true), w = v.getFloat32(o + 4, true); s += v.getUint16(o + 8, true); p += v.getUint16(o + 10, true); const X = a * u + c * w + e, Y = -(b * u + d * w + f); if (isFinite(X) && isFinite(Y)) { x.push(X); y.push(Y); } } if (!x.length) return '';
  const [w, strong, blur] = ink(t.tool, t.width, p / n / 65535, s / n / 65535), k = x.length, last = k - 1, r = t.tool === 11 ? 0 : w / 2 + blur; if (!mask) for (let i = 0; i < k; i++) grow(x[i], y[i], r);
  let path = `M${n2(x[0])} ${n2(y[0])}`; if (t.closed || k < 3) { for (let i = 1; i < k; i++) path += `L${n2(x[i])} ${n2(y[i])}`; if (k === 1) path += 'h.01'; if (t.closed) path += 'Z'; } else { for (let i = 1; i < last; i++) path += `Q${n2(x[i])} ${n2(y[i])} ${n2((x[i] + x[i + 1]) / 2)} ${n2((y[i] + y[i + 1]) / 2)}`; path += `L${n2(x[last])} ${n2(y[last])}`; }
  const color = mask ? '#000' : hex(t.color), op = t.alpha * strong; if (t.tool === 11) return `<path d="${path}" fill="${color}"${op < 1 ? ` opacity="${n2(op)}"` : ''}/>`;
  return `<path d="${path}" fill="none" stroke="${color}" stroke-width="${n2(w)}" stroke-linecap="round" stroke-linejoin="round"${t.tool === 6 ? ` stroke-dasharray="0 ${n2(w * 2)}"` : ''}${op < 1 ? ` opacity="${n2(op)}"` : ''}${blur ? ` style="filter:blur(${n2(blur)}px)"` : ''}/>`;
}

function picture(layers: Layer[], back: number[], facts: Record<string, string | number | undefined>): Opened {
  box[0] = box[1] = Infinity; box[2] = box[3] = -Infinity; let body = '', masks = 0, strokes = 0; const defs: string[] = [];
  for (const l of layers) {
    let g = ''; for (let i = 0; i < l.items.length; i++) {
      const t = l.items[i]; if (t.pts) strokes++; if (!t.pts || (t.tool !== 0 && t.tool !== 13)) { g += draw(t, false); continue; }
      let m = draw(t, true); while (i + 1 < l.items.length && l.items[i + 1].pts && (l.items[i + 1].tool === 0 || l.items[i + 1].tool === 13)) { m += draw(l.items[++i], true); strokes++; } if (g) { defs.push(m); g = `<g mask="url(#e${masks++})">${g}</g>`; }
    } if (g) body += l.alpha < 1 ? `<g opacity="${n2(l.alpha)}">${g}</g>` : g;
  }
  if (!(box[2] > box[0])) throw new Error('an empty drawing'); const pad = Math.max(box[2] - box[0], box[3] - box[1]) * .05 + 4, X = Math.floor(box[0] - pad), Y = Math.floor(box[1] - pad), w = Math.ceil(box[2] + pad) - X, h = Math.ceil(box[3] + pad) - Y, full = `x="${X}" y="${Y}" width="${w}" height="${h}"`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${X} ${Y} ${w} ${h}"><defs>${defs.map((m, i) => `<mask id="e${i}" maskUnits="userSpaceOnUse" ${full}><rect ${full} fill="#fff"/>${m}</mask>`).join('')}</defs><rect ${full} fill="${hex(back)}"/>${body}</svg>`;
  return { view: { kind: 'boards', boards: [{ x: 0, y: 0, w, h, svg }], background: hex(back) }, facts: { Strokes: strokes, Layers: layers.length, ...facts } };
}

export async function concept(b: Bytes): Promise<Opened> {
  const zip = new Zip(b); if (zip.has('tree.pack')) return packed(zip); const root = new Archive(await zip.read('Strokes.plist')).root, layers: Layer[] = []; let pdf = 0, other = 0, back = [1, 1, 1];
  try { const c = new Archive(await zip.read('Drawing.plist')).root.node('canvasState')?.node('backgroundSettings')?.node('drawingBackgroundColor'); if (c) back = rgb(c); } catch { /* plain paper */ }
  const names = [...zip.entries.keys()], pictures = new Map<string, string>();
  for (const l of root.list('rootGroupLayers')) {
    if (l.keys.includes('diVisible') && !l.num('diVisible')) continue; const items: Item[] = [];
    for (const s of l.list('groupItems')) {
      const m = matrix(s.data('diSavedTransform'));
      if (s.cls === 'Stroke') { const p = s.node('brushProperties'), c = p?.node('brushColor'), pts = s.data('strokePointsNonOptionalAngles') ?? s.data('strokePoints45'); if (!p || !pts) { other++; continue; } items.push({ m, pts, tool: p.num('brushToolNew', 1), width: p.num('brushWidth', 1), color: c ? rgb(c) : [0, 0, 0], alpha: p.num('brushAlpha', 1) * (c ? c.num('UIAlpha', 1) : 1), closed: !!s.num('closed') }); }
      else if (s.cls === 'TextItem') { const p = s.node('properties'), c = p?.node('brushColor'); items.push({ m, tool: 7, width: 0, text: s.str('text').slice(0, 20000), color: c ? rgb(c) : [0, 0, 0], alpha: p?.num('brushAlpha', 1) ?? 1 }); }
      else if (s.cls === 'ImageItem') { const id = s.str('imageIdentifier'), name = id && names.find(n => n.startsWith('ImportedImages/' + id)), size = /\{([^,{}]+),\s*([^{}]+)\}/.exec(s.str('size')); if (!name || !size) { other++; continue; } let href = pictures.get(name); if (!href) { const d = await zip.read(name); href = `data:image/${d[0] === 0x89 ? 'png' : d[0] === 0xff ? 'jpeg' : d[0] === 0x47 ? 'gif' : 'webp'};base64,${b64(d)}`; pictures.set(name, href); } items.push({ m, tool: 10, width: 0, href, size: [Number(size[1]), Number(size[2])], color: [], alpha: s.node('imageProperties')?.num('brushAlpha', 1) ?? 1 }); }
      else if (s.cls === 'TiledPDFPage') pdf++; else other++;
    } layers.push({ alpha: l.num('alpha', 1), items });
  }
  return picture(layers, back, { 'Left out': [pdf && `${pdf} PDF ${pdf > 1 ? 'pages' : 'page'}`, other && `${other} other ${other > 1 ? 'things' : 'thing'}`].filter(Boolean).join(', ') || undefined });
}
const rgb = (c: Node) => ['UIRed', 'UIGreen', 'UIBlue'].map(k => c.num(k));

/** The same drawing as the Android and Windows apps keep it. */
async function packed(zip: Zip): Promise<Opened> {
  const at = (x: Pack | undefined, ...path: number[]): Pack | undefined => { for (const i of path) { if (!Array.isArray(x)) return undefined; x = x[i]; } return x; }, num = (x: Pack | undefined, or: number) => typeof x === 'number' && isFinite(x) ? x : or, tree = msgpack(await zip.read('tree.pack')), list = at(tree, 1, 4), layers: Layer[] = []; let other = 0, back = [1, 1, 1]; if (!Array.isArray(list)) throw new Error('unusual drawing');
  try { const c = /^#(..)(..)(..)$/.exec(JSON.parse(await zip.text('metadata.json')).backgroundSolidColor); if (c) back = c.slice(1).map(x => parseInt(x, 16) / 255); } catch { /* plain paper */ }
  for (const l of list) {
    const items: Item[] = [], all = at(l, 2); if (!Array.isArray(all) || at(l, 1, 6) === false) continue;
    for (const i of all) { const s = at(i, 1, 1), pts = at(s, 17), brush = at(s, 1, 1, 1), c = at(brush, 1, 2), m = at(s, 1, 7); if (at(i, 0) !== 4 || at(s, 0) !== 6 || !(pts instanceof Uint8Array)) { other++; continue; } const v = c instanceof Ext && c.data.length === 16 ? new DataView(c.data.buffer, c.data.byteOffset) : null, color = v ? [0, 4, 8, 12].map(o => v.getFloat32(o, true)) : [0, 0, 0, 1]; items.push({ m: matrix(m instanceof Ext ? m.data : null), pts, tool: num(at(brush, 1, 1, 1), 1), width: num(at(brush, 3), 1), color, alpha: color[3] * num(at(brush, 1, 3), 1), closed: at(s, 5) === true }); }
    if (items.length) layers.push({ alpha: num(at(l, 1, 7), 1), items });
  }
  return picture(layers, back, { 'Left out': other ? `${other} other ${other > 1 ? 'things' : 'thing'}` : undefined });
}
