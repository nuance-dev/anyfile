import { decodeText, Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { crs, DEGREES, type Crs } from './crs.ts';
import { atlas, bent, cell, MANY, MOST, type Feat, type Geom, type Layer, type Props, type Pt } from './kit.ts';
import { merge } from './wkb.ts';
import { proto, type Msg, nums, num, str, subs, strs } from './proto.ts';

type J = Record<string, any>;
/** Whole numbers too long for a double stay as they were written. */
export function parse(t: string): any { t = t.replace(/^\ufeff/, ''); return /[^\d.]\d{17}/.test(t) ? JSON.parse(t, function (this: unknown, _k: string, v: unknown, c?: { source?: string }) { return typeof v === 'number' && c?.source && !Number.isSafeInteger(v) && /^-?\d+$/.test(c.source) ? c.source : v; } as (k: string, v: any) => any) : JSON.parse(t); }
const nice = (t: string, v: unknown) => t.length < 1e6 && (t.match(/\n/g)?.length ?? 0) < t.length / 400 ? JSON.stringify(v, null, 2) : t;
const ok = (p: unknown): p is Pt => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]), row = (c: unknown): Pt[] => Array.isArray(c) ? c.filter(ok) : [];

class MapLimit extends Error {}
const lonLat = (p: Pt) => Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
/** Validate parts before flattening: a lost vertex must not create a shortcut or turn a hole into land. */
function checks(system: Crs | null = null) {
  const geographic = !system || system.geographic, convert = system?.to;
  let damaged = false, points = 0, objects = 0;
  const bad = () => { damaged = true; return false; };
  const position = (p: unknown): p is Pt => {
    if (++points > MOST) throw new MapLimit('This map has too many points.');
    if (!ok(p) || !p.every(Number.isFinite) || geographic && !lonLat(p)) return bad();
    // Leave room for subtracting opposite bounds on an unknown local grid.
    if (!convert) return Math.max(Math.abs(p[0]), Math.abs(p[1])) <= Number.MAX_VALUE / 2 || bad();
    if (convert !== DEGREES.to) {
      // The source text has already been saved. Convert the private parse tree once, before flattening.
      try {
        const q = convert(p[0], p[1]); if (!lonLat(q)) return bad();
        p[0] = q[0]; p[1] = q[1];
      } catch { return bad(); }
    }
    return true;
  };
  const line = (p: unknown): p is Pt[] => Array.isArray(p) && p.length >= 2 && p.every(position) || bad();
  const ring = (p: unknown): p is Pt[] => line(p) && p.length >= 4 && p[0].length === p.at(-1)!.length && p[0].every((v, i) => v === p.at(-1)![i]) || bad();
  const polygon = (p: unknown): p is Pt[][] => Array.isArray(p) && p.length > 0 && p.every(ring) || bad();
  const list = (p: unknown): any[] => { if (Array.isArray(p)) return p; bad(); return []; };
  const visit = () => { if (++objects > MANY) throw new MapLimit('This map has too many geometries.'); };
  return { position, line, polygon, list, visit, bad, damage: () => damaged ? 'Invalid coordinates or geometry omitted' : undefined };
}
export function geometry(g: J | null | undefined, depth = 0, check = checks()): Geom[] {
  if (!g) return []; check.visit(); if (depth > 8) { check.bad(); return []; }
  const c = g.coordinates, has = (type: Geom['type'], coords: Pt[][]): Geom[] => coords.length ? [{ type, coords }] : [];
  switch (g.type) {
    case 'Point': return check.position(c) ? has('point', [[c]]) : [];
    case 'MultiPoint': { const p = check.list(c).filter(check.position); return p.length ? has('point', [p]) : []; }
    case 'LineString': return check.line(c) ? has('line', [c]) : [];
    case 'MultiLineString': return has('line', check.list(c).filter(check.line));
    case 'Polygon': return check.polygon(c) ? has('polygon', c) : [];
    case 'MultiPolygon': return has('polygon', check.list(c).flatMap(p => check.polygon(p) ? p : []));
    case 'GeometryCollection': return merge(check.list(g.geometries).flatMap(x => geometry(x, depth + 1, check)));
  }
  check.bad(); return [];
}
const props = (p: J | null | undefined): Props => { const o: Props = {}; if (p && typeof p === 'object') for (const k of Object.keys(p)) o[k] = cell(p[k]); return o; };
/** Colours written into the file by the simplestyle convention that GitHub and geojson.io draw. */
function painted(p: J | null | undefined, type: string): string | undefined { if (!p) return; const s = (k: string) => typeof p[k] === 'string' && /^(#[\da-f]{3,8}|rgba?\([\d\s.,%/]+\)|[a-z]+)$/i.test(p[k]) ? p[k] as string : undefined, c = type === 'point' ? s('marker-color') ?? s('fill') : type === 'line' ? s('stroke') : s('fill') ?? s('stroke'); if (!c) return; const a = p['fill-opacity']; if (type === 'polygon' && typeof a === 'number' && a < .97) { const m = /^#([\da-f]{6})$/i.exec(c); if (m) return `#${m[1]}${Math.round(Math.max(.02, a) * 255).toString(16).padStart(2, '0')}`; } return c; }
const feature = (f: J, out: Feat[], check: ReturnType<typeof checks>) => { const p = props(f.properties); if (f.id !== undefined && f.id !== null && !('id' in p)) p.id = cell(f.id); for (const g of geometry(f.type === 'Feature' ? f.geometry : f, 0, check)) out.push({ ...g, props: p, color: painted(f.properties, g.type) }); };

export async function geojson(b: Bytes, name: string): Promise<Opened> {
  const text = decodeText(b); let j: J; try { j = parse(text); } catch (e) { const r = await lines(text, name).catch(() => null); if (r) return r; throw e; } const feats: Feat[] = [], list: J[] = Array.isArray(j) ? j : j?.type === 'FeatureCollection' && Array.isArray(j.features) ? j.features : [j];
  const said = j?.crs?.properties?.name ?? j?.crs?.properties?.href, system = typeof said === 'string' ? await crs(said) : null;
  const source = nice(text, j), check = checks(system);
  for (const f of list) if (f && typeof f === 'object') feature(f, feats, check);
  if (!feats.length && !(j?.type === 'FeatureCollection' || j?.type === 'Feature')) throw new Error('This is not a map.');
  return atlas([{ name: j.name ?? name, feats, total: list.length, crs: system?.to ? null : system }], { source, lang: 'json', facts: { Projection: system?.name, Empty: feats.length ? undefined : 'No places inside', Damage: check.damage() }, keep: !feats.length });
}
export async function lines(text: string, name: string): Promise<Opened> {
  const feats: Feat[] = [], check = checks(); let n = 0, bad = 0;
  for (const [l] of text.matchAll(/[^\x1e\n]+/g)) {
    const s = l.trim(); if (!s) continue;
    try {
      const f = JSON.parse(s);
      for (const x of f?.type === 'FeatureCollection' ? check.list(f.features) : [f]) { feature(x, feats, check); n++; }
    } catch (e) { if (e instanceof MapLimit) throw e; if (++bad > 20 && bad > n) throw new Error('This is not a map.'); }
  }
  if (!feats.length) throw new Error('This is not a map.'); return atlas([{ name, feats, total: n }], { source: text, lang: 'json', facts: { Damage: [bad ? `${bad} lines could not be read` : '', check.damage()].filter(Boolean).join('. ') || undefined } });
}

export async function topojson(b: Bytes, name: string): Promise<Opened> {
  const text = decodeText(b), j = parse(text) as J; if (j.type !== 'Topology' || !Array.isArray(j.arcs)) throw new Error('This is not a TopoJSON map.'); const s = j.transform?.scale ?? [1, 1], t = j.transform?.translate ?? [0, 0], delta = !!j.transform;
  const at = (p: Pt): Pt => delta ? [p[0] * s[0] + t[0], p[1] * s[1] + t[1]] : p, arcs: Pt[][] = j.arcs.map((a: unknown) => { let x = 0, y = 0; return row(a).map(p => delta ? at([x += p[0], y += p[1]]) : p); });
  const join = (l: unknown): Pt[] => { const o: Pt[] = []; if (Array.isArray(l)) for (const i of l) { const a = arcs[i < 0 ? ~i : i]; if (!a) continue; const p = i < 0 ? [...a].reverse() : a; for (let k = o.length ? 1 : 0; k < p.length; k++) o.push(p[k]); } return o; }, many = (l: unknown): Pt[][] => Array.isArray(l) ? l.map(join).filter(p => p.length) : [];
  const shape = (g: J, d = 0): Geom[] => { const as = (type: Geom['type'], coords: Pt[][]): Geom[] => coords.length ? [{ type, coords }] : []; if (d > 8) return []; switch (g.type) { case 'Point': return ok(g.coordinates) ? as('point', [[at(g.coordinates)]]) : []; case 'MultiPoint': return as('point', [row(g.coordinates).map(at)]); case 'LineString': return as('line', [join(g.arcs)]); case 'MultiLineString': return as('line', many(g.arcs)); case 'Polygon': return as('polygon', many(g.arcs)); case 'MultiPolygon': return as('polygon', Array.isArray(g.arcs) ? g.arcs.flatMap(many) : []); case 'GeometryCollection': return merge((g.geometries ?? []).flatMap((x: J) => shape(x, d + 1))); } return []; };
  const layers: Layer[] = [], c = await crs(j.crs?.properties?.name); for (const [n, o] of Object.entries(j.objects ?? {}) as [string, J][]) { const feats: Feat[] = [], add = (g: J) => { const p = props(g.properties); if (g.id !== undefined) p.id = cell(g.id); for (const x of shape(g)) feats.push({ ...x, props: p, color: painted(g.properties, x.type) }); }; if (o?.type === 'GeometryCollection') (o.geometries ?? []).forEach(add); else if (o) add(o); layers.push({ name: n, feats, crs: c }); }
  layers.sort((a, b) => rank(a) - rank(b)); return atlas(layers, { source: nice(text, j), lang: 'json', facts: { 'Shared borders': arcs.length } });
}
const rank = (l: Layer) => ({ polygon: 0, line: 1, point: 2 })[l.feats[0]?.type ?? 'point'];

/** What ArcGIS servers answer with, and what ArcGIS saves as JSON features. */
export async function esri(b: Bytes, name: string): Promise<Opened> {
  const text = decodeText(b), j = parse(text) as J; if (!Array.isArray(j.features)) throw new Error('This is not an ArcGIS feature set.'); const sr = j.spatialReference ?? j.features.find((f: J) => f.geometry?.spatialReference)?.geometry.spatialReference, feats: Feat[] = [];
  const alias = new Map<string, string>((j.fields ?? []).map((f: J) => [f.name, f.alias || f.name])), when = new Set((j.fields ?? []).filter((f: J) => f.type === 'esriFieldTypeDate').map((f: J) => f.name));
  const curve = (c: unknown[]): Pt[] => { const o: Pt[] = []; for (const q of c) { if (ok(q)) o.push(q); else if (q && typeof q === 'object') { const k = q as J, l = o.at(-1); if (Array.isArray(k.c) && l) o.push(...bent([l, k.c[1], k.c[0]]).slice(1)); else if (Array.isArray(k.b) && l) { const [e, c1, c2] = k.b; for (let i = 1; i <= 16; i++) { const t = i / 16, u = 1 - t; o.push([0, 1].map(d => u * u * u * l[d] + 3 * u * u * t * c1[d] + 3 * u * t * t * c2[d] + t * t * t * e[d])); } } else { const e = Object.values(k)[0]?.[0]; if (ok(e)) o.push(e); } } } return o; };
  for (const f of j.features) { const g = f?.geometry, p: Props = {}; for (const [k, v] of Object.entries(f?.attributes ?? {})) p[alias.get(k) ?? k] = when.has(k) && typeof v === 'number' ? new Date(v).toISOString().replace(/T00:00:00.*/, '') : cell(v); if (!g) continue; const d = j.displayFieldName && f.attributes?.[j.displayFieldName], put = (type: Geom['type'], coords: Pt[][]) => { if (coords.length) feats.push({ type, coords, props: p, name: d ? String(d) : undefined }); }; if (ok([g.x, g.y])) put('point', [[[g.x, g.y]]]); if (g.points) put('point', [row(g.points)]); if (g.paths || g.curvePaths) put('line', (g.paths ?? g.curvePaths).map(curve)); if (g.rings || g.curveRings) put('polygon', (g.rings ?? g.curveRings).map(curve)); }
  return atlas([{ name, feats, crs: sr ? await crs(sr.latestWkid ?? sr.wkid ?? sr.wkt) : null }], { source: nice(text, j), lang: 'json' });
}

/** Geobuf: GeoJSON packed small. */
export function geobuf(b: Bytes): Feat[] {
  const d = proto(b), keys = strs(d, 1), dim = num(d, 2, 2), e = 10 ** num(d, 3, 6), out: Feat[] = []; if (![4, 5, 6].some(k => d.has(k)) || dim < 2 || dim > 4) throw new Error('This is not a Geobuf map.');
  const value = (m: Msg) => m.has(1) ? str(m, 1) : m.has(2) ? num(m, 2) : m.has(3) ? num(m, 3) : m.has(4) ? -num(m, 4) : m.has(5) ? !!num(m, 5) : m.has(6) ? str(m, 6) : null;
  const geo = (m: Msg, depth = 0): Geom[] => {
    const t = num(m, 1), len = nums(m, 2), c = nums(m, 3).map(v => v % 2 ? -(v + 1) / 2 : v / 2); let p = 0; const run = (n: number, shut = false): Pt[] => { const s = new Array(dim).fill(0), o: Pt[] = []; for (let i = 0; i < n && p + dim <= c.length; i++) { for (let k = 0; k < dim; k++) s[k] += c[p++]; o.push([s[0] / e, s[1] / e]); } if (shut && o.length) o.push(o[0]); return o; }, all = Math.floor(c.length / dim);
    if (t === 0) return c.length >= dim ? [{ type: 'point', coords: [run(1)] }] : []; if (t === 1) return [{ type: 'point', coords: [run(all)] }]; if (t === 2) return [{ type: 'line', coords: [run(all)] }]; if (t === 3) return [{ type: 'line', coords: len.length ? len.map(n => run(n)) : [run(all)] }]; if (t === 4) return [{ type: 'polygon', coords: len.length ? len.map(n => run(n, true)) : [run(all, true)] }];
    if (t === 5) { if (!len.length) return [{ type: 'polygon', coords: [run(all, true)] }]; const o: Pt[][] = []; let i = 1; for (let k = 0; k < len[0]; k++) { const rings = len[i++] ?? 0; for (let q = 0; q < rings && i < len.length; q++) o.push(run(len[i++], true)); } return [{ type: 'polygon', coords: o }]; }
    if (t === 6 && depth < 8) return merge(subs(m, 4).flatMap(x => geo(x, depth + 1))); return [];
  };
  const feat = (m: Msg) => { const vals = subs(m, 13).map(value), pr = nums(m, 14), p: Props = {}; if (m.has(11)) p.id = str(m, 11); else if (m.has(12)) { const v = num(m, 12); p.id = v % 2 ? -(v + 1) / 2 : v / 2; } for (let i = 0; i + 1 < pr.length; i += 2) if (keys[pr[i]] !== undefined) p[keys[pr[i]]] = cell(vals[pr[i + 1]]); for (const g of subs(m, 1).flatMap(x => geo(x))) out.push({ ...g, props: p }); };
  for (const f of subs(d, 4)) subs(f, 1).forEach(feat); for (const f of subs(d, 5)) feat(f); for (const g of subs(d, 6)) out.push(...geo(g)); if (!out.length) throw new Error('This is not a Geobuf map.'); return out;
}

const FGB = ['i8', 'u8', 'bool', 'i16', 'u16', 'i32', 'u32', 'i64', 'u64', 'f32', 'f64', 'str', 'str', 'str', 'bin'];
/** A table of the FlatBuffers kind, read by hand. */
class Tab { r: Reader; at: number; constructor(r: Reader, at: number) { this.r = r; this.at = at; }
  private off(i: number) { const v = this.r.v, vt = this.at - v.getInt32(this.at, true), n = v.getUint16(vt, true); return 4 + i * 2 + 2 <= n ? v.getUint16(vt + 4 + i * 2, true) : 0; }
  private go(i: number) { const o = this.off(i); return o ? this.at + o + this.r.v.getUint32(this.at + o, true) : 0; }
  u8(i: number, d = 0) { const o = this.off(i); return o ? this.r.b[this.at + o] : d; } u16(i: number, d = 0) { const o = this.off(i); return o ? this.r.v.getUint16(this.at + o, true) : d; } i32(i: number, d = 0) { const o = this.off(i); return o ? this.r.v.getInt32(this.at + o, true) : d; } u64(i: number) { const o = this.off(i); return o ? this.r.seek(this.at + o).u64() : 0; }
  vec(i: number): [number, number] { const p = this.go(i); return p ? [p + 4, this.r.v.getUint32(p, true)] : [0, 0]; } str(i: number) { const [p, n] = this.vec(i); return p ? new TextDecoder().decode(this.r.seek(p).bytes(n)) : ''; } bytes(i: number) { const [p, n] = this.vec(i); return p ? this.r.seek(p).bytes(n) : new Uint8Array(); } tab(i: number) { const p = this.go(i); return p ? new Tab(this.r, p) : null; }
  tabs(i: number) { const [p, n] = this.vec(i), o: Tab[] = []; for (let k = 0; k < n && p + k * 4 + 4 <= this.r.b.length; k++) o.push(new Tab(this.r, p + k * 4 + this.r.v.getUint32(p + k * 4, true))); return o; } }
export async function flatgeobuf(b: Bytes, name: string): Promise<Opened> {
  const r = new Reader(b), root = (at: number) => new Tab(r, at + r.v.getUint32(at, true)), hs = r.seek(8).u32(); if (hs > b.length) throw new Error('This map is cut short.'); const h = root(12), count = h.u64(8), size = h.u16(9, 16), type = h.u8(2), cols = (t: Tab, i: number) => t.tabs(i).map(c => ({ name: c.str(0), type: FGB[c.u8(1)] })), fields = cols(h, 7), c = h.tab(10); let at = 12 + hs;
  if (count && size) { let n = count, nodes = n; do { n = Math.ceil(n / size); nodes += n; } while (n !== 1); at += nodes * 40; } const feats: Feat[] = []; let hurt = false;
  const values = (b: Bytes, cs: typeof fields): Props => { const v = new Reader(b), p: Props = {}; while (v.left > 2) { const f = cs[v.u16()]; if (!f) break; const t = f.type; p[f.name] = t === 'str' ? new TextDecoder().decode(v.bytes(v.u32())) : t === 'bin' ? `${(n => (v.skip(n), n))(v.u32())} bytes` : t === 'bool' ? !!v.u8() : t === 'i64' || t === 'u64' ? cell(v.v[t === 'i64' ? 'getBigInt64' : 'getBigUint64']((v.pos += 8) - 8, true)) : v[t as 'u8'](); } return p; };
  const geo = (g: Tab, t: number, d = 0): Geom[] => {
    t = g.u8(6) || t; if (d > 8) return []; const parts = g.tabs(7); if (parts.length) { const s = parts.flatMap(p => geo(p, t === 6 || t === 15 ? 3 : t === 16 ? 17 : 0, d + 1)); if (t === 9) return [{ type: 'line', coords: [s.flatMap((x, i) => i ? x.coords[0].slice(1) : x.coords[0])] }]; if (t === 10) return [{ type: 'polygon', coords: s.flatMap(x => x.coords) }]; return merge(s); }
    const [xy, n] = g.vec(1), [ep, en] = g.vec(0); if (!n) return []; if (xy + n * 8 > b.length) throw new RangeError('cut short'); const pts: Pt[] = []; for (let i = 0; i + 1 < n; i += 2) pts.push([r.v.getFloat64(xy + i * 8, true), r.v.getFloat64(xy + i * 8 + 8, true)]); const rings: Pt[][] = []; let from = 0; for (let i = 0; i < en; i++) { const e = r.v.getUint32(ep + i * 4, true); rings.push(pts.slice(from, e)); from = e; } if (!en) rings.push(pts);
    return t === 1 || t === 4 ? [{ type: 'point', coords: [pts] }] : t === 2 || t === 5 ? [{ type: 'line', coords: rings }] : t === 8 ? [{ type: 'line', coords: [bent(pts)] }] : [{ type: 'polygon', coords: rings }];
  };
  while (at + 4 < b.length && feats.length < 5e5) { const n = r.v.getUint32(at, true); if (!n || at + 4 + n > b.length) { hurt = true; break; } try { const f = root(at + 4), own = cols(f, 2), p = values(f.bytes(1), own.length ? own : fields), g = f.tab(0); if (g) for (const x of geo(g, type)) feats.push({ ...x, props: p }); } catch { hurt = true; } at += 4 + n; }
  const wkt = c?.str(4), no = c?.i32(1), sys = (no ? await crs(no) : null) ?? (wkt ? await crs(wkt) : null); return atlas([{ name: h.str(11) || h.str(0) || name, feats, total: count || undefined, crs: sys?.to || !wkt ? sys : await crs(wkt) }], { facts: { Damage: hurt ? 'Some of it could not be read' : undefined } });
}
