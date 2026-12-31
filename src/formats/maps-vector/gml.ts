import { decodeText, Xml } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { code, crs, DEGREES, epsg, northFirst, type Crs } from './crs.ts';
import { arc, atlas, sweep, type Feat, type Geom, type Layer, type Props, type Pt } from './kit.ts';
import { merge } from './wkb.ts';

const local = (x: Xml) => x.tag.slice(x.tag.indexOf(':') + 1);
const SHAPES = new Set(['Point', 'LineString', 'LinearRing', 'Curve', 'OrientableCurve', 'CompositeCurve', 'Ring', 'Polygon', 'Surface', 'OrientableSurface', 'CompositeSurface', 'PolyhedralSurface', 'TriangulatedSurface', 'Tin', 'MultiPoint', 'MultiLineString', 'MultiCurve', 'MultiPolygon', 'MultiSurface', 'MultiGeometry', 'Solid', 'MultiSolid', 'CompositeSolid', 'Box', 'Envelope']);
interface Sys { flip: boolean; dim: number; srs?: string }
/** The official order of some systems is north first, and a urn means the official order. */
const sys = (x: Xml, s: Sys): Sys => { const n = x.attr.srsName, d = +(x.attr.srsDimension ?? x.attr.dimension) || s.dim; if (!n) return d === s.dim ? s : { ...s, dim: d }; const c = code(n); return { srs: n, dim: d, flip: /^urn:|\/def\/crs\//i.test(n) && !/CRS:?84/i.test(n) && northFirst(c) }; };
const floats = (t: string) => t.trim().split(/[\s,]+/).map(Number);
function points(x: Xml, s: Sys): Pt[] {
  const out: Pt[] = [], put = (a: number, b: number) => { if (Number.isFinite(a) && Number.isFinite(b)) out.push(s.flip ? [b, a] : [a, b]); };
  for (const k of x.nodes) { const t = local(k), q = sys(k, s); if (t === 'pos') { const f = floats(k.text); put(f[0], f[1]); } else if (t === 'posList') { const f = floats(k.text), n = +k.attr.count || 0, d = n && f.length / n >= 2 && Number.isInteger(f.length / n) ? f.length / n : q.dim > 1 && f.length % q.dim === 0 ? q.dim : f.length % 2 ? 3 : 2; for (let i = 0; i + 1 < f.length; i += d) put(f[i], f[i + 1]); }
    else if (t === 'coordinates') { const cs = k.attr.cs ?? ',', ts = k.attr.ts?.trim() || undefined, dec = k.attr.decimal; for (const u of ts ? k.text.split(ts) : k.text.replace(/\s*,\s*/g, ',').split(/\s+/)) { const f = u.trim().split(cs).map(v => parseFloat(dec && dec !== '.' ? v.replace(dec, '.') : v)); if (f.length > 1) put(f[0], f[1]); } } else if (t === 'coord') put(+(k.one('X')?.text ?? NaN), +(k.one('Y')?.text ?? NaN)); else if (t === 'pointProperty' || t === 'pointRep' || t === 'Point' || t === 'lowerCorner' || t === 'upperCorner') { if (t.endsWith('Corner')) { const f = floats(k.text); put(f[0], f[1]); } else out.push(...points(t === 'Point' ? k : k.one('Point') ?? k, q)); } } return out;
}
function curve(x: Xml, s: Sys, d = 0): Pt[] {
  if (d > 9) return []; s = sys(x, s); const t = local(x), join = (l: Pt[][]) => l.reduce<Pt[]>((a, p) => { a.push(...a.length && p.length && a.at(-1)![0] === p[0][0] && a.at(-1)![1] === p[0][1] ? p.slice(1) : p); return a; }, []);
  if (t === 'Curve') return join((x.one('segments')?.nodes ?? []).map(k => segment(k, s))); if (t === 'OrientableCurve') { const p = join(x.nodes.flatMap(k => k.nodes).map(k => curve(k, s, d + 1))); return x.attr.orientation === '-' ? p.reverse() : p; } if (t === 'CompositeCurve' || t === 'Ring') return join(x.nodes.flatMap(k => k.nodes).map(k => curve(k, s, d + 1))); return points(x, s);
}
function segment(k: Xml, s: Sys): Pt[] {
  const p = points(k, s), t = local(k); if (/^Arc(String)?$/.test(t) || t === 'Circle') { if (t === 'Circle' && p.length > 2) return round(p[0], p[1], p[2]) ?? p; const o: Pt[] = p.slice(0, 1); for (let i = 0; i + 2 < p.length; i += 2) o.push(...arc(p[i], p[i + 1], p[i + 2]).slice(1)); return o; }
  if (t === 'CircleByCenterPoint' || t === 'ArcByCenterPoint') { const r = k.one('radius'), c = p[0]; let R = +(r?.text ?? NaN); if (!c || !(R > 0)) return p; const deg = Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90, u = (r?.attr.uom ?? '').toLowerCase(); if (u.includes('nmi') || u.includes('nm') && !u.includes('unm')) R *= 1852; else if (u === 'km') R *= 1000; else if (/ft|foot|feet/.test(u)) R *= .3048; const ry = deg && !/deg/.test(u) ? R / 111320 : R, rx = deg && !/deg/.test(u) ? ry / Math.max(.01, Math.cos(c[1] * Math.PI / 180)) : R, a = +(k.one('startAngle')?.text ?? 0), b = +(k.one('endAngle')?.text ?? 360), w = (v: number) => deg ? Math.PI / 2 - v * Math.PI / 180 : v * Math.PI / 180; return sweep(c[0], c[1], rx, ry, w(t[0] === 'C' ? 0 : a), w(t[0] === 'C' ? 360 : b)); }
  return p;
}
function round(a: Pt, b: Pt, c: Pt): Pt[] | null { const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])); if (!d) return null; const s = (p: Pt) => p[0] ** 2 + p[1] ** 2, x = (s(a) * (b[1] - c[1]) + s(b) * (c[1] - a[1]) + s(c) * (a[1] - b[1])) / d, y = (s(a) * (c[0] - b[0]) + s(b) * (a[0] - c[0]) + s(c) * (b[0] - a[0])) / d, r = Math.hypot(a[0] - x, a[1] - y); return sweep(x, y, r, r, 0, Math.PI * 2); }
export function gmlGeom(x: Xml, s: Sys, d = 0): Geom[] {
  s = sys(x, s); const t = local(x); if (d > 12) return []; const as = (type: Geom['type'], c: Pt[][]): Geom[] => c.length ? [{ type, coords: c }] : [], ring = (b: Xml) => b.nodes.map(k => curve(k, s)).filter(p => p.length > 2);
  if (t === 'Point') { const p = points(x, s); return as('point', p.length ? [p.slice(0, 1)] : []); } if (/^(LineString|LinearRing|Curve|OrientableCurve|CompositeCurve|Ring)$/.test(t)) { const p = curve(x, s); return as('line', p.length > 1 ? [p] : []); }
  if (t === 'Polygon' || t === 'PolygonPatch' || t === 'Triangle' || t === 'Rectangle') return as('polygon', x.nodes.filter(k => /^(exterior|interior|outerBoundaryIs|innerBoundaryIs)$/.test(local(k))).flatMap(ring)); if (t === 'Box' || t === 'Envelope') { const p = points(x, s); return p.length > 1 ? as('polygon', [[p[0], [p[1][0], p[0][1]], p[1], [p[0][0], p[1][1]], p[0]]]) : []; }
  return merge(x.nodes.flatMap(k => SHAPES.has(local(k)) || /Patch$|^Triangle$|^Rectangle$/.test(local(k)) ? gmlGeom(k, s, d + 1) : k.nodes.flatMap(m => gmlGeom(m, s, d + 1))));
}
const SKIP = /^(boundedBy|metaDataProperty|location)$/;
/** Everything a feature says about itself in words, and every shape it holds. */
function feature(x: Xml, s: Sys): { geoms: Geom[]; props: Props; srs?: string } {
  const props: Props = {}, geoms: Geom[] = []; let srs: string | undefined; const id = x.attr['gml:id'] ?? x.attr.fid; if (id) props.id = id;
  const walk = (n: Xml, path: string, d: number) => { for (const k of n.nodes) { const t = local(k); if (SKIP.test(t)) continue; if (SHAPES.has(t)) { const q = sys(k, s); srs ??= q.srs ?? find(k); geoms.push(...gmlGeom(k, s)); continue; } const kids = k.nodes, p = path && path !== t ? `${path} ${t}` : t; if (!kids.length) { const v = k.text.trim() || k.attr['xlink:title'] || ''; if (v && Object.keys(props).length < 120) { let key = p.length > 60 ? t : p; for (let i = 2; key in props && props[key] !== v; i++) key = `${t} ${i}`; props[key] = /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v) ? +v : v; } } else if (d < 8) walk(k, /^[A-Z]/.test(t) ? path : p, d + 1); } };
  walk(x, '', 0); return { geoms: merge(geoms), props, srs };
}
const find = (x: Xml): string | undefined => { if (x.attr.srsName) return x.attr.srsName; for (const k of x.nodes) { const s = find(k); if (s) return s; } };
export async function gml(b: Bytes, name: string): Promise<Opened> {
  const text = decodeText(b), root = Xml.parse(text), top = root.nodes[0]; if (!top) throw new Error('This is not a map.'); const members: Xml[] = [], look = (x: Xml, d: number) => { for (const k of x.nodes) { const t = local(k); if (/^(featureMember|member|cityObjectMember|hasFeature)$/.test(t)) { for (const f of k.nodes) if (/Collection$/.test(local(f)) && d < 9) look(f, d + 1); else if (!SHAPES.has(local(f))) members.push(f); } else if (/^(featureMembers|members)$/.test(t)) members.push(...k.nodes); else if (d < 9 && !SHAPES.has(t)) look(k, d + 1); } }; look(root, 0);
  if (!members.length) { if (SHAPES.has(local(top))) members.push(new Xml('Shape')), members[0].kids.push(top); else { const hold = (x: Xml, d: number) => { for (const k of x.nodes) { if (k.nodes.some(q => SHAPES.has(local(q)) || q.nodes.some(z => SHAPES.has(local(z))))) { if (local(k) !== 'boundedBy') members.push(k); } else if (d < 12) hold(k, d + 1); } }; hold(root, 0); } }
  const by = new Map<string, Layer & { srs?: string }>(), env = top.one('boundedBy')?.nodes[0], base: Sys = env ? { ...sys(env, { flip: false, dim: 2 }) } : { flip: false, dim: 2 }, systems = new Map<string, Crs | null>();
  for (const m of members) { const t = local(m), f = feature(m, base); let l = by.get(t); if (!l) by.set(t, l = { name: t.replace(/_/g, ' '), feats: [], total: 0, rows: [] }); l.srs ??= f.srs ?? base.srs; l.rows!.push({ props: f.props }); l.total!++; for (const g of f.geoms) l.feats.push({ ...g, props: f.props }); }
  for (const l of by.values()) if (l.srs) { if (!systems.has(l.srs)) { const c = code(l.srs); systems.set(l.srs, epsg(c) ? await crs(c) : /\.xml#|local|^$/i.test(l.srs) && !c ? null : c ? await crs(c) : null); } l.crs = systems.get(l.srs); }
  return atlas([...by.values()].sort((a, b) => order(a) - order(b)), { source: text, lang: 'xml', empty: 'There is nothing to draw in this file.' });
}
const order = (l: Layer) => ({ polygon: 0, line: 1, point: 2 })[l.feats[0]?.type ?? 'point'];

/** News that happened somewhere: RSS and Atom entries with a place. */
export function georss(b: Bytes, name: string): Promise<Opened> {
  const text = decodeText(b), root = Xml.parse(text), items = [...root.all('item'), ...root.all('entry')], feats: Feat[] = [], yx = (s: string) => { const f = floats(s), o: Pt[] = []; for (let i = 0; i + 1 < f.length; i += 2) if (Number.isFinite(f[i] + f[i + 1])) o.push([f[i + 1], f[i]]); return o; };
  for (const i of items) { const geoms: Geom[] = [], props: Props = {}, g = (t: string) => i.nodes.find(k => /^georss:/i.test(k.tag) && k.is(t)) ?? i.one('where')?.one(t), add = (type: Geom['type'], c: Pt[]) => { if (c.length) geoms.push({ type, coords: [c] }); };
    const p = g('point'), l = g('line'), q = g('polygon'), x = g('box'), c = g('circle'), w = i.one('where'), lat = i.find('lat') ?? i.find('latitude'), lon = i.find('long') ?? i.find('lon') ?? i.find('longitude'); if (p) add('point', yx(p.text).slice(0, 1)); if (l) add('line', yx(l.text)); if (q) add('polygon', yx(q.text)); if (x) { const [a, e] = yx(x.text); if (a && e) add('polygon', [a, [e[0], a[1]], e, [a[0], e[1]], a]); } if (c) { const f = floats(c.text); if (f.length > 2) add('polygon', sweep(f[1], f[0], f[2] / 111320 / Math.max(.01, Math.cos(f[0] * Math.PI / 180)), f[2] / 111320, 0, Math.PI * 2)); } if (w) for (const k of w.nodes) if (SHAPES.has(local(k))) geoms.push(...gmlGeom(k, { flip: true, dim: 2 })); if (!geoms.length && lat && lon) add('point', [[+lon.text, +lat.text]].filter(v => Number.isFinite(v[0] + v[1])));
    for (const k of i.nodes) if (!k.nodes.length && !/^(georss|geo|gml):/i.test(k.tag)) { const t = local(k), v = (k.text || k.attr.href || '').trim(); if (v && t !== 'title' && !(t in props)) props[t] = v.slice(0, 1500); } const label = i.one('title')?.text.trim(); for (const s of merge(geoms)) feats.push({ ...s, name: label, props }); }
  const facts = { Title: (root.find('channel') ?? root.nodes[0])?.one('title')?.text.trim(), Entries: items.length, Features: undefined }; return atlas([{ name, feats, crs: DEGREES }], { source: text, lang: 'xml', facts, empty: 'None of these entries says where it is.' });
}
