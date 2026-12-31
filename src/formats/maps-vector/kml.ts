import { decodeText, esc, Xml, Zip } from '../../core/bytes.ts';
import type { Bytes, Opened, View } from '../../core/types.ts';
import { atlas, rgba, stem, type Feat, type Geom, type Layer, type Props, type Pt } from './kit.ts';
import { DEGREES } from './crs.ts';
import { merge } from './wkb.ts';

interface Style { line?: string; poly?: string; icon?: string; fill: boolean; edge: boolean }
/** aabbggrr, backwards from the rest of the world. */
const colour = (x: Xml | undefined, most = 1): string | undefined => { const m = /^#?([\da-f]{8})$/i.exec(x?.one('color')?.text.trim() ?? ''); if (!m) return; const n = parseInt(m[1], 16); return rgba(n, n >> 8, n >> 16, Math.max(.02, Math.min(most, (n >>> 24) / 255))); };
const flag = (x: Xml | undefined, t: string) => !/^(0|false)$/i.test(x?.one(t)?.text.trim() ?? '1');
function style(s: Xml): Style { const p = s.one('PolyStyle'), l = s.one('LineStyle'), i = s.one('IconStyle'); return { line: colour(l), poly: p && (colour(p, .9) ?? 'rgb(255 255 255 / .9)'), icon: colour(i), fill: flag(p, 'fill'), edge: flag(p, 'outline') }; }
const tuples = (s: string): Pt[] => { const o: Pt[] = []; for (const t of s.replace(/\s*,\s*/g, ',').split(/\s+/)) { const p = t.split(','); if (p.length > 1 && p[0] !== '' && Number.isFinite(+p[0]) && Number.isFinite(+p[1])) o.push([+p[0], +p[1]]); } return o; }, coords = (x: Xml | undefined) => tuples(x?.one('coordinates')?.text ?? '');
function geoms(x: Xml, depth = 0): Geom[] {
  if (x.is('Point')) { const p = coords(x); return p.length ? [{ type: 'point', coords: [p.slice(0, 1)] }] : []; } if (x.is('LineString') || x.is('LinearRing')) { const p = coords(x); return p.length > 1 ? [{ type: 'line', coords: [p] }] : []; }
  if (x.is('Polygon')) { const c = [...x.of('outerBoundaryIs'), ...x.of('innerBoundaryIs')].flatMap(b => b.of('LinearRing')).map(coords).filter(p => p.length > 2); return c.length ? [{ type: 'polygon', coords: c }] : []; }
  if (x.is('Track')) { const p = x.of('coord').map(c => c.text.trim().split(/\s+/).map(Number)).filter(q => Number.isFinite(q[0]) && Number.isFinite(q[1])); return p.length > 1 ? [{ type: 'line', coords: [p] }] : p.length ? [{ type: 'point', coords: [p] }] : []; }
  if (x.is('Model')) { const l = x.one('Location'), p = [+(l?.one('longitude')?.text ?? NaN), +(l?.one('latitude')?.text ?? NaN)]; return Number.isFinite(p[0] + p[1]) ? [{ type: 'point', coords: [[p]] }] : []; }
  if (['MultiGeometry', 'MultiTrack', 'MultiPolygon', 'MultiLineString', 'MultiPoint'].some(t => x.is(t)) && depth < 9) return merge(x.nodes.flatMap(k => geoms(k, depth + 1))); return [];
}
interface Picture { href: string; box: [number, number, number, number]; name: string; turn: number }
function read(text: string, name: string) {
  const root = Xml.parse(text), kml = root.find('kml') ?? root, styles = new Map<string, Style | string>(), layers = new Map<string, Layer>(), pictures: Picture[] = [], links: string[] = []; let title: string | undefined;
  for (const s of kml.all('Style')) if (s.attr.id) styles.set(s.attr.id, style(s)); for (const m of kml.all('StyleMap')) if (m.attr.id) { const n = m.of('Pair').find(p => p.one('key')?.text.trim() === 'normal') ?? m.of('Pair')[0], u = n?.one('styleUrl')?.text.trim(), own = n?.one('Style'); if (own) styles.set(m.attr.id, style(own)); else if (u) styles.set(m.attr.id, u.replace(/^.*#/, '')); }
  const look = (id: string | undefined): Style | undefined => { for (let i = 0; i < 5 && id; i++) { const s = styles.get(id.replace(/^.*#/, '')); if (typeof s !== 'string') return s; id = s; } }, schema = new Map(kml.all('SimpleField').map(f => [f.attr.name, f.one('displayName')?.text.trim() || f.attr.name]));
  const mark = (p: Xml, layer: string) => {
    const props: Props = {}, put = (k: string, v: string | undefined) => { if (v?.trim()) props[k] = v.trim(); }; put('description', p.one('description')?.text); put('address', p.one('address')?.text); const t = p.one('TimeStamp'), s = p.one('TimeSpan'); put('time', t?.one('when')?.text); put('begin', s?.one('begin')?.text); put('end', s?.one('end')?.text);
    const e = p.one('ExtendedData'); if (e) { for (const d of e.of('Data')) put(d.one('displayName')?.text.trim() || d.attr.name, d.one('value')?.text); for (const d of e.all('SimpleData')) put(schema.get(d.attr.name) ?? d.attr.name, d.text); }
    const inline = p.one('Style'), own = inline ? style(inline) : undefined, st = own ?? look(p.one('styleUrl')?.text.trim()), label = p.one('name')?.text.trim() || undefined; let l = layers.get(layer); if (!l) layers.set(layer, l = { name: layer.split('\0').pop() || name, feats: [], crs: DEGREES });
    for (const g of p.nodes.flatMap(k => geoms(k))) { const c = !st ? undefined : g.type === 'line' ? st.line : g.type === 'point' ? st.icon : st.poly && st.fill ? st.poly : st.line ? st.line.replace(/\/ [\d.]+\)/, st.fill ? '/ .3)' : '/ .02)') : st.poly; l.feats.push({ ...g, name: label, props, color: /^rgb\(255 255 255/.test(c ?? '') && g.type === 'point' ? undefined : c }); }
  };
  const walk = (x: Xml, path: string, d: number) => { for (const k of x.nodes) { if (k.is('Placemark')) mark(k, path); else if (k.is('Folder') || k.is('Document')) { const n = k.one('name')?.text.trim() ?? ''; if (k.is('Document')) title ??= n; if (d < 40) walk(k, k.is('Folder') ? `${path}\0${n}` : path, d + 1); } else if (k.is('NetworkLink')) links.push(k.find('href')?.text.trim() ?? ''); else if (k.is('GroundOverlay')) { const b = k.one('LatLonBox') ?? k.one('LatLonAltBox'), v = (t: string) => +(b?.one(t)?.text ?? NaN), box: Picture['box'] = [v('west'), v('south'), v('east'), v('north')], q = k.one('LatLonQuad'); if (q) { const p = coords(q); if (p.length === 4) { box[0] = Math.min(...p.map(c => c[0])); box[2] = Math.max(...p.map(c => c[0])); box[1] = Math.min(...p.map(c => c[1])); box[3] = Math.max(...p.map(c => c[1])); } } const href = k.one('Icon')?.one('href')?.text.trim(); if (href && box.every(Number.isFinite)) pictures.push({ href, box, name: k.one('name')?.text.trim() ?? '', turn: q ? 0 : v('rotation') || 0 }); } } };
  walk(kml, '', 0); return { layers: [...layers.values()], pictures, links, title };
}
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
/** Pictures laid over the ground, each where it belongs. */
async function overlays(p: Picture[], zip: Zip, dir: string): Promise<{ view: View; n: number } | null> {
  const boards: Extract<View, { kind: 'boards' }>['boards'] = [], y = (lat: number) => -Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * Math.PI / 360)) * 180 / Math.PI; const x0 = Math.min(...p.map(q => q.box[0])), span = Math.max(1e-9, Math.max(...p.map(q => q.box[2])) - x0), y0 = Math.min(...p.map(q => y(q.box[3]))), k = 2000 / span;
  for (const q of p.slice(0, 400)) { const path = [dir + q.href, q.href].map(s => decodeURI(s.replace(/%(?![\da-f]{2})/gi, '%25')).replace(/^\.\//, '')).find(s => zip.has(s)), type = TYPES[q.href.split('.').pop()!.toLowerCase()]; if (!path || !type) continue; const w = (q.box[2] - q.box[0]) * k, top = y(q.box[3]), h = (y(q.box[1]) - top) * k; if (!(w > 0) || !(h > 0)) continue; boards.push({ x: (q.box[0] - x0) * k, y: (top - y0) * k, w, h, name: p.length > 1 && p.length < 12 ? esc(q.name) || undefined : undefined, image: { w: Math.round(w), h: Math.round(h), blob: { type, data: await zip.read(path) } } }); }
  return boards.length ? { view: { kind: 'boards', boards }, n: boards.length } : null;
}
async function show(text: string, name: string, zip?: Zip, dir = ''): Promise<Opened> {
  const { layers, pictures, links: all, title } = read(text, name), links: string[] = []; let budget = 2e8;
  for (const l of all) { const p = zip && [dir + l, l].map(s => s.replace(/^\.\//, '')).find(s => /\.kml$/i.test(s) && zip.has(s)), t = p && zip && layers.length < 200 && budget > 0 ? await zip.text(p).catch(() => null) : null; if (!t) { links.push(l); continue; } budget -= t.length; const m = read(t, stem(p!)); layers.push(...m.layers); if (all.length === 1) text = t; }
  const o = zip && pictures.length ? await overlays(pictures, zip, dir).catch(() => null) : null, any = layers.some(l => l.feats.length);
  const facts = { Title: title && title !== name ? title : undefined, 'Pictures on the ground': pictures.length ? o ? o.n : `${pictures.length}, not in this file` : undefined, 'Linked maps': links.length ? `${links.length}, not loaded` : undefined };
  if (!any) { if (o) return { view: o.view, facts, also: [{ name: 'Source', view: { kind: 'text', text, lang: 'xml' } }] }; if (links.length || pictures.length) return atlas([{ name, feats: pictures.map((p): Feat => ({ type: 'polygon', coords: [[[p.box[0], p.box[1]], [p.box[2], p.box[1]], [p.box[2], p.box[3]], [p.box[0], p.box[3]], [p.box[0], p.box[1]]]], name: p.name })) }], { facts, keep: true, source: text, lang: 'xml' }); if (!/<(\w+:)?kml[\s>]/i.test(text)) throw new Error('This is not a KML map.'); }
  const plainly = layers.some(l => l.feats.some(f => f.color)); if (plainly) for (const l of layers) l.color = '#2f7de1'; return atlas(layers, { facts, also: o ? [{ name: 'Pictures', view: o.view }] : [], source: text, lang: 'xml', keep: !any });
}
export const kml = (b: Bytes, name: string) => show(decodeText(b), name);
export async function kmz(b: Bytes, name: string): Promise<Opened> { const z = new Zip(b), docs = z.list().filter(e => /\.kml$/i.test(e.path)), d = docs.find(e => /^doc\.kml$/i.test(e.path)) ?? docs.sort((a, b) => a.path.split('/').length - b.path.split('/').length)[0]; if (!d) throw new Error('There is no map in this file.'); return show(await z.text(d.path), name, z, d.path.replace(/[^/]*$/, '')); }
