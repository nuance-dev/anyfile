// CityGML and IndoorGML. Both hang plain polygons under named parts; the names give the colours, unless the file brings pictures of the walls.
import type { Bitmap, Input, Opened } from '../../core/types.ts';
import { decodeText, Xml } from '../../core/bytes.ts';
import { AIR, CLAY, DOOR, facing, FLOOR, GLASS, GREEN, GROUND, hex, INNER, METAL, Model, num, ROAD, ROOF, SLAB, WATER, type Paint, type V3 } from './build.ts';

const KIND: [RegExp, Paint][] = [[/Window/, GLASS], [/Door/, DOOR], [/Roof/, ROOF], [/InteriorWall|Ceiling|Room/, INNER], [/^FloorSurface|OuterFloor/, FLOOR], [/GroundSurface/, SLAB], [/ClosureSurface/, AIR], [/WallSurface|Building|Construction|Storey/, CLAY], [/Installation|Furniture/, METAL], [/Vegetation|Plant/, GREEN], [/Water/, WATER], [/Railway|Track/, METAL], [/Road|Traffic|Square|Transport|Intersection|Section|Marking|Parking/, ROAD], [/LandUse|Relief|TIN/, GROUND], [/Bridge|Tunnel/, SLAB]];
export const paintOf = (kind: string): Paint | undefined => KIND.find(k => k[0].test(kind))?.[1];
const local = (t: string) => t.slice(t.indexOf(':') + 1);

function ring(x: Xml, dim = 3): V3[] {
  const l = x.one('posList') ?? x.one('coordinates'), out: V3[] = [];
  if (l) { const v = l.text.trim().split(/[\s,]+/).map(Number), d = num(l.attr.srsDimension) || (v.length % 3 && !(v.length % 2) ? 2 : dim); for (let i = 0; i + d <= v.length; i += d) out.push([v[i], v[i + 1], d > 2 ? v[i + 2] : 0]); return out; }
  for (const p of x.nodes) { const q = p.is('pos') ? p : p.is('pointProperty') || p.is('pointRep') ? p.find('pos') : undefined; if (q) { const v = q.text.trim().split(/\s+/).map(Number); out.push([v[0], v[1], v[2] ?? 0]); } } return out;
}
const rings = (p: Xml) => { const e = p.one('exterior') ?? p.one('outerBoundaryIs'), r = [...e ? [e] : [], ...p.of('interior'), ...p.of('innerBoundaryIs')].map(x => x.nodes[0]).filter(x => x?.is('LinearRing') || x?.is('Ring')); return r.map(x => ({ id: idOf(x), pts: x.is('Ring') ? x.all('LineString').flatMap(l => ring(l).slice(0, -1)) : ring(x) })); };
const idOf = (x: Xml) => x.attr['gml:id'] ?? x.attr.id ?? '', href = (x: Xml) => (x.attr['xlink:href'] ?? x.attr.href)?.replace(/^.*#/, '');

export async function citygml(input: Input): Promise<Opened> {
  const x = Xml.parse(decodeText(input.bytes)), city = x.find('CityModel'); if (!city) throw new Error('There is no city in this file.');
  const { looks, pictures } = await appearance(city, input), m = new Model(), ids = new Map<string, Xml>(); let buildings = 0; const index = (n: Xml) => { for (const k of n.nodes) { const id = idOf(k); if (id) ids.set(id, k); index(k); } }; index(city);
  const lodOf = (t: string) => { const q = /^lod(\d)/i.exec(local(t)); return q ? +q[1] : -1; }, best = (n: Xml): number => { let b = lodOf(n.tag); for (const k of n.nodes) b = Math.max(b, best(k)); return b; };
  // Surfaces can be named in one place and drawn in another; each is drawn once.
  const drawn = new Set<Xml>(); type M4 = number[] | undefined; let budget = 3e6;
  const polygon = (p: Xml, paint: Paint, look: string[], at: M4) => {
    if (!at && drawn.has(p)) return; drawn.add(p); const r = rings(p); if (!r.length) return; const own = [idOf(p), ...look].map(i => looks.get(i)).find(l => l), tex = own?.picture && r.every(q => own.uv.has(q.id)) ? own : [idOf(p), ...look].map(i => looks.get(i)).find(l => l?.picture && r.every(q => l.uv.has(q.id))) ?? r.map(q => pictures.get(q.id)).find(l => l && r.every(q => l.uv.has(q.id))), move = (q: V3): V3 => at ? [at[0] * q[0] + at[1] * q[1] + at[2] * q[2] + at[3], at[4] * q[0] + at[5] * q[1] + at[6] * q[2] + at[7], at[8] * q[0] + at[9] * q[1] + at[10] * q[2] + at[11]] : q;
    m.face(r.map(q => q.pts.map(move)), tex?.picture ? { color: [1, 1, 1], texture: tex.picture, key: tex.key } : own?.paint ?? paint, tex?.picture ? r.map(q => tex.uv.get(q.id)!) : undefined);
  };
  const shape = (g: Xml, paint: Paint, look: string[], at: M4, depth = 0) => {
    if (depth > 60 || --budget < 0) return; const id = idOf(g), l = id ? [id, ...look] : look; if (g.is('Polygon') || g.is('PolygonPatch') || g.is('Triangle') || g.is('Rectangle')) { polygon(g, paint, l, at); return; }
    for (const k of g.nodes) { const h = href(k); if (h && !k.nodes.length) { const t = ids.get(h); if (t && t !== g && (at || !drawn.has(t))) shape(t, paint, l, at, depth + 1); } else shape(k, paint, l, at, depth + 1); }
  };
  const walk = (n: Xml, paint: Paint, lod: number, depth = 0) => {
    if (depth > 60) return; for (const k of n.nodes) {
      const t = local(k.tag), l = lodOf(t); if (/^(appearance|appearanceMember|externalReference|address|boundedBy)$/.test(t) && !(t === 'boundedBy' && !k.one('Envelope'))) continue;
      if (l >= 0) { if (l !== lod) continue; const g = k.find('ImplicitGeometry'); if (g) { const w = (g.one('transformationMatrix')?.text ?? '').trim().split(/\s+/).map(Number), p = g.one('referencePoint')?.find('pos')?.text.trim().split(/\s+/).map(Number) ?? [0, 0, 0], a = w.length === 16 && w.every(Number.isFinite) ? w : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], r = g.one('relativeGMLGeometry') ?? g.one('relativeGeometry'), at = [a[0], a[1], a[2], a[3] + p[0], a[4], a[5], a[6], a[7] + p[1], a[8], a[9], a[10], a[11] + p[2]]; const h = r && href(r), s = h ? ids.get(h) : r; if (s) shape(s, paint, [], at); } else shape(k, paint, [], undefined); continue; }
      if (t === 'tin' || t === 'TriangulatedSurface' || t === 'MultiSurface' && lod < 0) { shape(k, paint, [], undefined); continue; }
      walk(k, /^[A-Z]/.test(t) ? paintOf(t) ?? paint : paint, lod, depth + 1);
    }
  };
  // Walls before the solids that only repeat them, so they keep their own colour.
  const members = city.nodes.filter(n => /Member$/i.test(n.tag) && !/appearance/i.test(n.tag)).flatMap(n => n.nodes);
  for (const o of members) { const kind = local(o.tag), p = paintOf(kind) ?? CLAY, lod = best(o); if (/^Building$/.test(kind)) buildings++; o.kids.sort((a, b) => Number(typeof a !== 'string' && lodOf(a.tag) >= 0) - Number(typeof b !== 'string' && lodOf(b.tag) >= 0)); walk(o, p, lod); }
  const name = (city.one('name') ?? (members.length === 1 ? members[0].one('name') : undefined))?.text.trim(); return { view: { kind: 'mesh', meshes: m.done(), up: 'z' }, facts: { Name: name && name.length < 60 ? name : undefined, Buildings: buildings > 1 ? buildings : undefined, Objects: members.length > buildings ? members.length : undefined } };
}

interface Look { paint?: Paint; picture?: Bitmap; key?: string; uv: Map<string, [number, number][]> }
async function appearance(city: Xml, input: Input) {
  const looks = new Map<string, Look>(), pictures = new Map<string, Look>(), files = new Map<string, Bitmap | null>(); let n = 0;
  for (const a of city.all('X3DMaterial')) { const c = a.one('diffuseColor')?.text.trim().split(/\s+/).map(Number), t = num(a.one('transparency')?.text); if (c?.length === 3 && c.every(Number.isFinite)) for (const g of a.of('target')) { const id = g.text.trim().replace(/^.*#/, ''); if (id) looks.set(id, { ...looks.get(id), uv: looks.get(id)?.uv ?? new Map(), paint: { color: c as V3, opacity: Math.max(.15, 1 - t) } }); } }
  for (const a of city.all('ParameterizedTexture')) {
    const uri = a.one('imageURI')?.text.trim(); if (!uri) continue; if (!files.has(uri)) { let b = files.size < 400 && !/^https?:/.test(uri) ? await input.sibling(uri).catch(() => null) : null; if (!b && /[\\/]/.test(uri)) b = await input.sibling(uri.split(/[\\/]/).pop()!).catch(() => null); files.set(uri, b ? { w: 0, h: 0, blob: { type: /\.png$/i.test(uri) ? 'image/png' : 'image/jpeg', data: b } } : null); }
    const picture = files.get(uri) ?? undefined; if (!picture) continue; const key = `t${[...files.keys()].indexOf(uri)}`;
    for (const g of a.of('target')) { const id = (g.attr.uri ?? '').replace(/^.*#/, ''), old = looks.get(id), l: Look = old?.picture ? old : { paint: old?.paint, picture, key, uv: new Map() }; for (const t of g.all('textureCoordinates')) { const v = t.text.trim().split(/\s+/).map(Number), uv: [number, number][] = []; for (let i = 0; i + 1 < v.length; i += 2) uv.push([v[i], 1 - v[i + 1]]); const r = (t.attr.ring ?? '').replace(/^.*#/, ''); if (!l.uv.has(r)) l.uv.set(r, uv); pictures.set(r, l); } if (id) looks.set(id, l); n++; }
  }
  return { looks, pictures };
}

/* IndoorGML: rooms as glass boxes, and the ways between them. */
const ROOMS = ['8fb8de', 'f0b48a', '9fd0a8', 'd9a6c8', 'e6cf7a', 'a7a4dd', '8ecfcf', 'e09a94'].map(hex);
export function indoorgml(input: Input): Opened {
  const x = Xml.parse(decodeText(input.bytes)).find('IndoorFeatures'); if (!x) throw new Error('There is no indoor map in this file.'); const m = new Model(), rooms = x.all('cellSpaceMember').flatMap(c => c.nodes).filter(c => /Space$/.test(local(c.tag))), polys = (g: Xml) => g.all('Polygon').concat(g.all('PolygonPatch'), g.is('Polygon') ? [g] : []); let ways = 0;
  rooms.forEach((r, i) => { const kind = local(r.tag), door = /Connection|Anchor|Transition/.test(kind), paint: Paint = door ? { ...DOOR, opacity: .6 } : { color: ROOMS[i % ROOMS.length], opacity: .3, rough: .4 }, g = r.one('cellSpaceGeometry') ?? r.one('Geometry3D') ?? r.one('Geometry2D') ?? r; for (const p of polys(g.find('Geometry3D') ?? g)) m.face(rings(p).map(q => q.pts), paint); edges(polys(g).map(p => rings(p)[0]?.pts).filter(e => e?.length > 2)).forEach(e => m.line(e, [.36, .39, .45], 1)); });
  const at = new Map<string, V3>(); for (const s of [...x.all('State'), ...x.all('Node')]) { const p = s.find('pos'); if (p) { const v = p.text.trim().split(/\s+/).map(Number); at.set(idOf(s), [v[0], v[1], v[2] ?? 0]); } }
  for (const t of [...x.all('Transition'), ...x.all('Edge')]) { const l = t.find('LineString'), p = l ? ring(l) : t.of('connects').map(c => at.get(href(c) ?? '')).filter(q => !!q) as V3[]; if (p.length > 1) { m.line(p, [.86, .25, .2], 2.5); ways++; } }
  return { view: { kind: 'mesh', meshes: m.done(), up: 'z' }, facts: { Rooms: rooms.length || undefined, Paths: ways || undefined } };
}
/** The outline of a room: where two faces meet at an angle, not where one wall was cut into triangles. */
function edges(faces: V3[][]): V3[][] {
  const seen = new Map<string, { e: V3[]; n: V3[] }>(), key = (p: V3) => p.map(v => v.toFixed(3)).join(); for (const f of faces) { const n = facing(f); f.forEach((p, i) => { const q = f[(i + 1) % f.length], a = key(p), b = key(q); if (a === b) return; const k = a < b ? a + ' ' + b : b + ' ' + a, o = seen.get(k); if (o) o.n.push(n); else seen.set(k, { e: [p, q], n: [n] }); }); }
  return [...seen.values()].filter(({ n }) => n.length !== 2 || Math.abs(n[0][0] * n[1][0] + n[0][1] * n[1][1] + n[0][2] * n[1][2]) < .985).map(x => x.e);
}
