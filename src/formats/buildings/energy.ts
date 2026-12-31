// Buildings as energy programs see them: flat surfaces round every room, with the windows and doors lying on them.
import type { Input, Opened } from '../../core/types.ts';
import { decodeText, Xml } from '../../core/bytes.ts';
import { AIR, CLAY, DOOR, facing, FLOOR, GLASS, INNER, Model, num, ROOF, SHADE, SLAB, type Paint, type V3 } from './build.ts';

interface Surface { name: string; kind: string; inside: boolean; ring: V3[]; holes?: V3[][] }
interface Opening { kind: string; parent: string; ring: V3[] }
const paint = (kind: string, inside: boolean): Paint | null => /shad/i.test(kind) ? SHADE : /air/i.test(kind) ? AIR : /column/i.test(kind) ? SLAB : /roof/i.test(kind) && !inside ? ROOF : /ceiling|roof/i.test(kind) ? null : /floor|slab/i.test(kind) ? FLOOR : inside ? INNER : CLAY;
const pane = (kind: string) => /window|skylight|glass|glaz|sliding(?!.*non)|aperture|diffuser|dome/i.test(kind) && !/nonsliding/i.test(kind) ? GLASS : /air/i.test(kind) ? AIR : DOOR;

function draw(surfaces: Surface[], openings: Opening[], facts: Opened['facts']): Opened {
  const m = new Model(), on = new Map<string, Opening[]>(); for (const o of openings) { const k = o.parent.toLowerCase(); on.set(k, [...on.get(k) ?? [], o]); }
  // A ceiling seen from the room below is the floor of the room above, so only one of them is drawn.
  const done = new Set<Opening>(); let glass = 0;
  for (const s of surfaces) { const p = paint(s.kind, s.inside), l = on.get(s.name.toLowerCase()) ?? []; if (p) m.face([s.ring, ...s.holes ?? [], ...l.map(o => o.ring)], p); for (const o of l) { done.add(o); m.face([o.ring], pane(o.kind)); } }
  for (const o of openings) { if (pane(o.kind) === GLASS) glass++; if (!done.has(o)) m.face([o.ring], pane(o.kind)); }
  return { view: { kind: 'mesh', meshes: m.done(), up: 'z' }, facts: { ...facts, Windows: glass || undefined } };
}

/* gbXML */
export function gbxml(input: Input): Opened {
  const x = Xml.parse(decodeText(input.bytes)), campus = x.find('Campus') ?? x, surfaces: Surface[] = [], openings: Opening[] = [], loop = (n: Xml | undefined): V3[] => { const p = n?.find('PolyLoop'); return p ? p.of('CartesianPoint').map(c => { const q = c.of('Coordinate').map(v => num(v.text)); return [q[0] ?? 0, q[1] ?? 0, q[2] ?? 0]; }) : []; };
  for (const [i, s] of campus.all('Surface').entries()) { const kind = s.attr.surfaceType ?? 'ExteriorWall', name = s.attr.id ?? `s${i}`, ring = loop(s.one('PlanarGeometry')); if (ring.length < 3) continue; surfaces.push({ name, kind, inside: /^Interior|^Ceiling$/.test(kind), ring }); for (const o of s.of('Opening')) openings.push({ kind: o.attr.openingType ?? 'FixedWindow', parent: name, ring: loop(o.one('PlanarGeometry')) }); }
  // Some files only describe the rooms.
  if (!surfaces.length) for (const s of campus.all('Space')) for (const l of (s.one('ShellGeometry') ?? s).all('PolyLoop')) { const w = new Xml('w'); w.kids.push(l); const ring = loop(w), n = facing(ring); surfaces.push({ name: '', kind: n[2] > .7 ? 'Ceiling' : n[2] < -.7 ? 'Floor' : 'InteriorWall', inside: true, ring }); }
  if (!surfaces.length) throw new Error('There is no building shape in this file.'); const b = campus.find('Building'), place = campus.find('Location')?.one('Name')?.text.trim();
  return draw(surfaces, openings, { Place: place || undefined, Kind: b?.attr.buildingType && b.attr.buildingType !== 'Unknown' ? b.attr.buildingType.replace(/([a-z])([A-Z])/g, '$1 $2') : undefined, Floors: b?.of('BuildingStorey').length || undefined, Rooms: campus.all('Space').length || undefined });
}

/* EnergyPlus and OpenStudio */
type Row = string[];
const turn = (p: V3, deg: number, o: V3): V3 => { const a = -deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s + o[0], p[0] * s + p[1] * c + o[1], p[2] + o[2]]; };
/** The corners stand at the end, after a count whose place moved between versions. */
function corners(f: Row, from: number): V3[] {
  while (f.length && f[f.length - 1] === '') f = f.slice(0, -1);
  for (let k = from; k < from + 4; k++) { const n = f.length - k - 1; if (n < 9 || n % 3) continue; const c = f[k]; if (c !== '' && !/^auto/i.test(c) && Math.round(Number(c)) !== n / 3) continue; const v = f.slice(k + 1).map(Number); if (v.some(x => !Number.isFinite(x))) continue; return Array.from({ length: n / 3 }, (_, i) => [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]] as V3); } return [];
}
/** A flat rectangle from where its lower left corner is and which way it looks. */
const tilted = (az: number, tilt: number, at: V3, w: number, h: number): V3[] => { const a = az * Math.PI / 180, t = tilt * Math.PI / 180, r: V3 = [-Math.cos(a), Math.sin(a), 0], u: V3 = [-Math.sin(a) * Math.cos(t), -Math.cos(a) * Math.cos(t), Math.sin(t)], p = (x: number, y: number): V3 => [0, 1, 2].map(i => at[i] + r[i] * x + u[i] * y) as V3; return [p(0, 0), p(w, 0), p(w, h), p(0, h)]; };
const inner = (s: string) => /^(surface|zone|space|adiabatic)$/i.test(s);

export function energyplus(id: string, input: Input): Opened {
  const text = decodeText(input.bytes), rows = new Map<string, Row[]>(), put = (k: string, r: Row) => { k = k.toLowerCase(); const l = rows.get(k); if (l) l.push(r); else rows.set(k, [r]); }, get = (k: string) => rows.get(k.toLowerCase()) ?? [];
  if (id === 'epjson') fromJson(JSON.parse(text), put); else for (const o of text.replace(/![^\n]*/g, '').split(';')) { const f = o.split(',').map(s => s.trim()); if (f[0]) put(f[0], f.slice(1)); }
  const surfaces: Surface[] = [], openings: Opening[] = [], studio = id === 'openstudio', world = !studio && /^(world|absolute)/i.test(get('GlobalGeometryRules')[0]?.[2] ?? 'relative'), frame = new Map<string, { o: V3; deg: number }>(), zones = studio ? get('OS:Space') : get('Zone');
  if (studio) { for (const z of zones) for (const k of [z[0], z[1]]) frame.set(k.toLowerCase(), { deg: num(z[5]), o: [num(z[6]), num(z[7]), num(z[8])] }); for (const g of get('OS:ShadingSurfaceGroup')) { const s = /^space$/i.test(g[2]) ? frame.get((g[3] ?? '').toLowerCase()) : undefined, o: V3 = [num(g[5]), num(g[6]), num(g[7])]; for (const k of [g[0], g[1]]) frame.set(k.toLowerCase(), s ? { deg: num(g[4]) + s.deg, o: turn(o, s.deg, s.o) } : { deg: num(g[4]), o }); } }
  else for (const z of zones) frame.set((z[0] ?? '').toLowerCase(), { deg: num(z[1]), o: [num(z[2]), num(z[3]), num(z[4])] });
  const put3 = (r: V3[], zone: string, simple = false) => { const f = world && !simple ? undefined : frame.get((zone ?? '').toLowerCase()); return f ? r.map(p => turn(p, f.deg, f.o)) : r; }, home = new Map<string, string>();
  const add = (names: string[], kind: string, zone: string, out: string, ring: V3[], simple = false) => { if (ring.length < 3) return; const name = names[0] ?? ''; for (const n of names) { home.set(n.toLowerCase(), zone); alias.set(n.toLowerCase(), name); } surfaces.push({ name, kind, inside: inner(out), ring: put3(ring, zone, simple) }); }, alias = new Map<string, string>();
  const hang = (kind: string, parent: string, ring: V3[]) => { if (ring.length > 2) openings.push({ kind, parent: alias.get(parent.toLowerCase()) ?? parent, ring: put3(ring, home.get(parent.toLowerCase()) ?? '') }); };
  if (studio) {
    for (const f of get('OS:Surface')) add([f[0], f[1]], f[2], f[4], f[5], corners(f, 10)); for (const f of get('OS:SubSurface')) hang(f[2], f[4], corners(f, 8)); for (const f of get('OS:ShadingSurface')) add([f[0], f[1]], 'Shading', f[3], '', corners(f, 4));
  } else {
    for (const f of get('BuildingSurface:Detailed')) { const spaced = !/^(adiabatic|surface|zone|outdoors|ground|foundation|othersidec|space$)/i.test(f[4] ?? ''); add([f[0]], f[1], f[3], f[spaced ? 5 : 4], corners(f, 9)); }
    for (const [k, kind] of [['Wall:Detailed', 'Wall'], ['RoofCeiling:Detailed', 'Roof'], ['Floor:Detailed', 'Floor']]) for (const f of get(k)) { const spaced = !/^(adiabatic|surface|zone|outdoors|ground|foundation|othersidec|space$)/i.test(f[3] ?? ''); add([f[0]], kind, f[2], f[spaced ? 4 : 3], corners(f, 8)); }
    for (const [k, kind, out, at] of [['Wall:Exterior', 'Wall', 'outdoors', 3], ['Wall:Adiabatic', 'Wall', 'zone', 3], ['Wall:Underground', 'Wall', 'ground', 3], ['Wall:Interzone', 'Wall', 'zone', 4], ['Roof', 'Roof', 'outdoors', 3], ['Ceiling:Adiabatic', 'Ceiling', 'zone', 3], ['Ceiling:Interzone', 'Ceiling', 'zone', 4], ['Floor:GroundContact', 'Floor', 'ground', 3], ['Floor:Adiabatic', 'Floor', 'zone', 3], ['Floor:Interzone', 'Floor', 'zone', 4]] as const) for (const f of get(k)) { let a = f.slice(at); if (a.length > 7) a = a.slice(-7); if (a.length === 7) add([f[0]], kind, f[2], out, tilted(num(a[0]), a[1] === '' ? (kind === 'Wall' ? 90 : kind === 'Floor' ? 180 : 0) : num(a[1]), [num(a[2]), num(a[3]), num(a[4])], num(a[5]), num(a[6])), /relative/i.test(get('GlobalGeometryRules')[0]?.[4] ?? 'relative')); }
    for (const f of get('FenestrationSurface:Detailed')) hang(f[1], f[3], corners(f, 7)); for (const [k, kind] of [['Window:Detailed', 'Window'], ['Door:Detailed', 'Door'], ['GlazedDoor:Detailed', 'GlassDoor']]) for (const f of get(k)) hang(kind, f[2], corners(f, 5));
    for (const k of ['Shading:Site:Detailed', 'Shading:Building:Detailed']) for (const f of get(k)) if (corners(f, 1).length) surfaces.push({ name: '', kind: 'Shading', inside: false, ring: corners(f, 1) }); for (const f of get('Shading:Zone:Detailed')) { const r = corners(f, 2); if (r.length) surfaces.push({ name: '', kind: 'Shading', inside: false, ring: put3(r, home.get((f[1] ?? '').toLowerCase()) ?? '') }); }
    for (const k of ['Shading:Site', 'Shading:Building']) for (const f of get(k)) if (f.length >= 8) surfaces.push({ name: '', kind: 'Shading', inside: false, ring: tilted(num(f[1]), num(f[2]), [num(f[3]), num(f[4]), num(f[5])], num(f[6]), num(f[7])) });
    // Windows given only by their place on the wall
    const by = new Map(surfaces.map(s => [s.name.toLowerCase(), s])); for (const [k, kind] of [['Window', 'Window'], ['Door', 'Door'], ['GlazedDoor', 'GlassDoor'], ['Window:Interzone', 'Window'], ['Door:Interzone', 'Door']]) for (const f of get(k)) { const s = by.get((f[2] ?? '').toLowerCase()); if (!s || f.length < 7) continue; const [x, y, w, h] = f.slice(-4).map(num), n = facing(s.ring), l = Math.hypot(n[0], n[1]); if (l < .1 || !w || !h) continue; const r: V3 = [-n[1] / l, n[0] / l, 0], u: V3 = [-n[0] * n[2] / l, -n[1] * n[2] / l, l], dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], x0 = Math.min(...s.ring.map(p => dot(p, r))), y0 = Math.min(...s.ring.map(p => dot(p, u))), d = dot(s.ring[0], n), at = (a: number, b: number): V3 => [0, 1, 2].map(i => r[i] * (x0 + a) + u[i] * (y0 + b) + n[i] * d) as V3; openings.push({ kind, parent: s.name, ring: [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)] }); }
  }
  const place = (studio ? get('OS:Site')[0]?.[1] : get('Site:Location')[0]?.[0] ?? '')?.replace(/_/g, ' ').trim();
  const facts = { Place: place || undefined, Rooms: zones.length || undefined }; if (!surfaces.some(s => s.ring.length > 2)) { const t = input.bytes.length && [...rows.keys()].length; if (!t || id === 'epjson') throw new Error('There is no building shape in this file.'); return { view: { kind: 'text', text }, facts }; } return draw(surfaces, openings, facts);
}

/** The JSON form has names where the other has places in a row. */
function fromJson(j: Record<string, Record<string, Record<string, unknown>>>, put: (k: string, r: Row) => void) {
  const s = (v: unknown) => v === undefined || v === null || typeof v === 'object' ? '' : String(v), ends = (o: Record<string, unknown>): Row => { const v = Array.isArray(o.vertices) ? (o.vertices as Record<string, unknown>[]).flatMap(p => [s(p.vertex_x_coordinate), s(p.vertex_y_coordinate), s(p.vertex_z_coordinate)]) : []; if (!v.length) for (let i = 1; i < 121 && o[`vertex_${i}_x_coordinate`] !== undefined; i++) for (const a of 'xyz') v.push(s(o[`vertex_${i}_${a}_coordinate`])); return [String(v.length / 3), ...v]; }, flat = (o: Record<string, unknown>, ...n: string[]) => n.map(k => s(o[k]));
  for (const [k, list] of Object.entries(j)) if (list && typeof list === 'object') for (const [name, o] of Object.entries(list)) {
    if (!o || typeof o !== 'object') continue; const box = () => [...flat(o, 'azimuth_angle', 'tilt_angle', 'starting_x_coordinate', 'starting_y_coordinate', 'starting_z_coordinate', 'length'), s(o.height ?? o.width)];
    if (k === 'GlobalGeometryRules') put(k, [s(o.starting_vertex_position), s(o.vertex_entry_direction), s(o.coordinate_system), '', s(o.rectangular_surface_coordinate_system) || 'relative']);
    else if (k === 'Zone') put(k, [name, ...flat(o, 'direction_of_relative_north', 'x_origin', 'y_origin', 'z_origin')]); else if (k === 'Site:Location') put(k, [name]);
    else if (k === 'BuildingSurface:Detailed') put(k, [name, ...flat(o, 'surface_type', 'construction_name', 'zone_name', 'outside_boundary_condition'), '', '', '', '', ...ends(o)]);
    else if (/^(Wall|RoofCeiling|Floor):Detailed$/.test(k)) put(k, [name, ...flat(o, 'construction_name', 'zone_name', 'outside_boundary_condition'), '', '', '', '', ...ends(o)]);
    else if (k === 'FenestrationSurface:Detailed') put(k, [name, ...flat(o, 'surface_type', 'construction_name', 'building_surface_name'), '', '', '', '', ...ends(o)]); else if (/^(Window|Door|GlazedDoor):Detailed$/.test(k)) put(k, [name, '', s(o.building_surface_name), '', '', '', ...ends(o)]);
    else if (/^Shading:(Site|Building):Detailed$/.test(k)) put(k, [name, '', ...ends(o)]); else if (k === 'Shading:Zone:Detailed') put(k, [name, s(o.base_surface_name), '', ...ends(o)]); else if (/^Shading:(Site|Building)$/.test(k)) put(k, [name, ...box()]);
    else if (/^(Window|Door|GlazedDoor)(:Interzone)?$/.test(k)) put(k, [name, '', s(o.building_surface_name), ...flat(o, 'starting_x_coordinate', 'starting_z_coordinate', 'length', 'height')]);
    else if (/^((Wall|Ceiling|Floor):(Exterior|Adiabatic|Underground|Interzone|GroundContact)|Roof)$/.test(k)) put(k, [name, '', s(o.zone_name), ...(/Interzone/.test(k) ? [''] : []), ...box()]);
  }
}

/* Honeybee */
interface Flat { boundary?: V3[]; holes?: V3[][] | null; vertices?: V3[]; faces?: number[][] } interface Bee { type?: string; identifier?: string; display_name?: string; face_type?: string; is_glass?: boolean; geometry?: Flat; boundary_condition?: { type?: string }; [k: string]: unknown }
export function honeybee(input: Input): Opened {
  const j = JSON.parse(decodeText(input.bytes)) as Bee, surfaces: Surface[] = [], openings: Opening[] = [], list = (v: unknown) => Array.isArray(v) ? v as Bee[] : []; let n = 0;
  const shade = (s: Bee) => { const g = s.geometry; if (g?.boundary) surfaces.push({ name: '', kind: 'Shading', inside: false, ring: g.boundary }); else for (const f of g?.faces ?? []) surfaces.push({ name: '', kind: 'Shading', inside: false, ring: f.map(i => g!.vertices?.[i]).filter(p => !!p) as V3[] }); }, shades = (o: Bee) => { for (const k of ['indoor_shades', 'outdoor_shades']) list(o[k]).forEach(shade); };
  const open = (o: Bee, parent: string) => { if (o.geometry?.boundary) openings.push({ kind: o.type === 'Door' && !o.is_glass ? 'Door' : 'Window', parent, ring: o.geometry.boundary }); shades(o); };
  const face = (f: Bee) => { const g = f.geometry; if (!g?.boundary) return; const name = f.identifier ?? `f${n++}`, r = f.boundary_condition?.type ?? 'Outdoors'; surfaces.push({ name, kind: (f.face_type ?? 'Wall').replace('AirBoundary', 'Air').replace('RoofCeiling', 'Roof'), inside: /Surface|Adiabatic/.test(r), ring: g.boundary, holes: g.holes ?? undefined }); for (const o of [...list(f.apertures), ...list(f.doors)]) open(o, name); shades(f); };
  const rooms = j.type === 'Room' ? [j] : list(j.rooms); for (const r of rooms) { list(r.faces).forEach(face); shades(r); } if (j.type === 'Face') face(j); list(j.orphaned_faces).forEach(face); list(j.orphaned_shades).forEach(shade); list(j.shade_meshes).forEach(shade); for (const o of [...list(j.orphaned_apertures), ...list(j.orphaned_doors)]) open(o, '');
  if (!surfaces.length && !openings.length) throw new Error('There is no building shape in this file.'); return draw(surfaces, openings, { Rooms: rooms.length || undefined });
}
