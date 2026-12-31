// IFC: the drawing is done by web-ifc, a separate wasm file under the MPL.
import type { Bytes, Input, Json, Opened } from '../../core/types.ts';
import { decodeText, Xml, Zip } from '../../core/bytes.ts';
import type { IfcAPI } from 'web-ifc';
import { CLAY, DOOR, GLASS, GREEN, GROUND, INNER, METAL, ROAD, ROOF, SLAB, WATER, LIMIT, type Paint, type V3 } from './build.ts';
import type { Mesh } from '../../core/types.ts';
import { flat, type Schema } from './ifc-tree.ts';

type Lib = typeof import('web-ifc'); let ready: Promise<{ W: Lib; api: IfcAPI }> | undefined;
const engine = () => ready ??= (async () => {
  let W = await import('web-ifc') as Lib & { default?: Lib }; if (!W.IfcAPI && W.default) W = W.default; const api = new W.IfcAPI(), web = !import.meta.url.startsWith('file:');
  // Node reads another build of the same engine; its name is put together here so that it is not packed into the app.
  const other = ['../../../node_modules/web-ifc/web-ifc', 'node.wasm'].join('-'), at = web ? new URL('../../../node_modules/web-ifc/web-ifc.wasm', import.meta.url).href : decodeURIComponent(new URL(/* @vite-ignore */ other, import.meta.url).pathname);
  await api.Init(() => at, true); api.SetLogLevel(W.LogLevel.LOG_LEVEL_OFF); return { W, api };
})().catch(e => { ready = undefined; throw e; });

// Most programs write colours. Where none is given, the kind of part decides.
const KIND: [RegExp, Paint][] = [[/WINDOW|CURTAINWALL|PLATE$/, GLASS], [/DOOR/, DOOR], [/ROOF/, ROOF], [/SLAB|FOOTING|PILE|STAIR|RAMP/, SLAB], [/COVERING/, INNER], [/BEAM|COLUMN|MEMBER|RAILING|REINFORC|TENDON|FASTENER|PIPE|DUCT|RAIL$|CABLE|TERMINAL|VALVE|FITTING|SEGMENT/, METAL], [/SITE|EARTHWORKS|GEOTECH/, GROUND], [/GEOGRAPHIC/, GREEN], [/ROAD|PAVEMENT|COURSE|KERB/, ROAD], [/SANITARY|WASTE/, INNER], [/MARINE/, WATER]];

export async function ifc(id: string, input: Input): Promise<Opened> {
  let { bytes } = input, kind = id;
  if (id === 'ifczip') { const z = new Zip(bytes), e = z.list().filter(e => /\.ifc(xml)?$/i.test(e.path)).sort((a, b) => b.size - a.size)[0]; if (!e) throw new Error('There is no building in this archive.'); bytes = await z.read(e.path); kind = /xml$/i.test(e.path) ? 'ifcxml' : 'ifc'; }
  const { W, api } = await engine(); let schema = '';
  if (kind === 'ifcxml' || kind === 'ifcjson') { const t = decodeText(bytes).replace(/^\ufeff/, ''), f = flat(kind === 'ifcxml' ? Xml.parse(t) : JSON.parse(t), W as unknown as Schema); bytes = new TextEncoder().encode(f.text); schema = f.schema; }
  if (kind === 'ifc') { if (bytes[0] === 0xef) bytes = bytes.subarray(3); if (!/ISO-10303-21/.test(new TextDecoder('latin1').decode(bytes.subarray(0, 200)))) throw new Error('This is not an IFC file.'); }
  const m = api.OpenModel(bytes as Uint8Array, { COORDINATE_TO_ORIGIN: true, CIRCLE_SEGMENTS: 24, MEMORY_LIMIT: 2 ** 31 - 65536 }); if (m < 0) throw new Error('This version of IFC is not known.');
  try { const o = shown(W, api, m, schema, bytes); api.CloseModel(m); return o; } catch (e) { ready = undefined; throw e; }   // an engine that failed once is not trusted again
}

function shown(W: Lib, api: IfcAPI, m: number, schema: string, bytes: Bytes): Opened {
  interface Part { paint: Paint; geo: number; at: number[] } const parts: Part[] = [], shapes = new Map<number, { v: Float32Array; ix: Uint32Array }>(), kinds = new Map<number, string>(); let elements = 0;
  const kindOf = (e: number) => { const t = api.GetLineType(m, e) as number; let n = kinds.get(t); if (n === undefined) kinds.set(t, n = (api.GetNameFromTypeCode(t) || '').toUpperCase()); return n; };
  // Marks for the zero point of the map stand far from the building and would leave it tiny.
  const marks = new Set<number>(); let left = 0; const some = api.GetLineIDsWithType(m, W.IFCBUILDINGELEMENTPROXY); for (let i = 0; i < some.size() && i < 2e4; i++) try { const e = some.get(i); if (/^(origin|geo-?reference|(project )?base ?point|survey ?point)$/i.test(String((api.GetLine(m, e) as { Name?: { value?: unknown } }).Name?.value ?? '').trim())) marks.add(e); } catch { /* unnamed */ }
  api.StreamAllMeshes(m, mesh => {
    if (marks.has(mesh.expressID)) { left++; return; }
    // IfcSpace is a room volume. IfcSpaceHeater is physical equipment.
    const kind = kindOf(mesh.expressID);
    if (kind === 'IFCSPACE' || /^IFC(SPATIALZONE|OPENING|VIRTUAL|ANNOTATION|GRID)/.test(kind)) return;
    const n = mesh.geometries.size(); if (n) elements++;
    for (let i = 0; i < n; i++) {
      const g = mesh.geometries.get(i); if (!shapes.has(g.geometryExpressID)) { const q = api.GetGeometry(m, g.geometryExpressID); shapes.set(g.geometryExpressID, { v: api.GetVertexArray(q.GetVertexData(), q.GetVertexDataSize()).slice(), ix: api.GetIndexArray(q.GetIndexData(), q.GetIndexDataSize()).slice() }); (q as unknown as { delete(): void }).delete(); }
      const { x, y, z, w } = g.color, bare = x === y && y === z && x > .99 || x === .8 && y === .8 && z === .8, own = bare && w === 1 ? KIND.find(k => k[0].test(kind))?.[1] ?? CLAY : { color: [x, y, z] as V3, opacity: w < 1 ? Math.max(.12, w) : /WINDOW/.test(kind) && w === 1 && z > x + .08 && z > .5 ? .4 : 1 };
      parts.push({ paint: own, geo: g.geometryExpressID, at: g.flatTransformation });
    }
  });
  if (!parts.length && left) throw new Error('There is no building in this file, only position marks.');
  const meshes = merged(parts, shapes), tree = structure(W, api, m, kindOf), name = schema || String(api.GetModelSchema(m) || '').toUpperCase(), facts = { Parts: elements || undefined, Storeys: tree.storeys || undefined, Rooms: tree.rooms || undefined, Version: name.replace(/^IFC(\d)X(\d).*/, 'IFC $1x$2').replace(/^IFC4$/, 'IFC 4'), 'Left out': left ? `${left} position ${left === 1 ? 'mark' : 'marks'}` : undefined };
  if (!meshes.length) { if (tree.root) return { view: { kind: 'tree', root: tree.root }, facts }; if (bytes.length > 400 && /=\s*IFC/i.test(new TextDecoder('latin1').decode(bytes.subarray(0, 4e6)))) return { view: { kind: 'text', text: decodeText(bytes) }, facts }; throw new Error('There is no building in this file.'); }
  return { view: { kind: 'mesh', meshes, up: 'y' }, facts, also: tree.root ? [{ name: 'Contents', view: { kind: 'tree', root: tree.root } }] : undefined };
}

function merged(parts: { paint: Paint; geo: number; at: number[] }[], shapes: Map<number, { v: Float32Array; ix: Uint32Array }>): Mesh[] {
  const by = new Map<string, typeof parts>(); let total = 0; for (const p of parts) { const s = shapes.get(p.geo)!; if (!s.ix.length) continue; if ((total += s.ix.length / 3) > LIMIT * 3) throw new Error('This model is too large to show.'); const k = `${p.paint.color}|${p.paint.opacity ?? 1}`; const l = by.get(k); if (l) l.push(p); else by.set(k, [p]); }
  const out: Mesh[] = [];
  for (const l of [...by.values()].sort((a, b) => (b[0].paint.opacity ?? 1) - (a[0].paint.opacity ?? 1))) {
    let nv = 0, ni = 0; for (const p of l) { const s = shapes.get(p.geo)!; nv += s.v.length / 6; ni += s.ix.length; } const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), ix = new Uint32Array(ni); let v = 0, i = 0;
    for (const p of l) { const s = shapes.get(p.geo)!, a = p.at, base = v / 3; for (const q of s.ix) ix[i++] = q + base; for (let k = 0; k + 5 < s.v.length; k += 6, v += 3) { const [x, y, z, X, Y, Z] = s.v.subarray(k, k + 6); for (let r = 0; r < 3; r++) pos[v + r] = a[r] * x + a[4 + r] * y + a[8 + r] * z + a[12 + r]; const n = [0, 1, 2].map(r => a[r] * X + a[4 + r] * Y + a[8 + r] * Z), h = Math.hypot(...n) || 1; for (let r = 0; r < 3; r++) nor[v + r] = n[r] / h; } }
    const p = l[0].paint; out.push({ positions: pos, normals: nor, indices: ix, color: p.color, opacity: p.opacity, metal: p.metal, rough: p.rough ?? (p.opacity && p.opacity < 1 ? .1 : .8) });
  }
  return out;
}

/** Site, building, storeys and what stands in them. */
function structure(W: Lib, api: IfcAPI, m: number, kindOf: (e: number) => string) {
  const kids = new Map<number, number[]>(), text = (v: unknown) => { const s = (v as { value?: unknown } | null)?.value; return typeof s === 'string' ? s.trim() : ''; }; let rooms = 0, storeys = 0, seen = 0;
  const each = (type: number, f: (l: Record<string, { value: number } & { value: number }[]>) => void) => { const v = api.GetLineIDsWithType(m, type); for (let i = 0; i < v.size() && i < 5e4; i++) try { f(api.GetLine(m, v.get(i))); } catch { /* a line that cannot be read is left out */ } };
  const add = (a: number | undefined, b: { value: number }[] | undefined) => { if (a && Array.isArray(b)) kids.set(a, [...kids.get(a) ?? [], ...b.map(x => x.value)]); };
  each(W.IFCRELAGGREGATES, l => add(l.RelatingObject?.value, l.RelatedObjects)); each(W.IFCRELCONTAINEDINSPATIALSTRUCTURE, l => add(l.RelatingStructure?.value, l.RelatedElements));
  for (const [t, f] of [[W.IFCSPACE, () => rooms++], [W.IFCBUILDINGSTOREY, () => storeys++]] as const) each(t, f);
  const plain = (k: string) => { const s = k.replace(/^IFC/, '').replace(/STANDARDCASE$|ELEMENTEDCASE$/, '').replace(/^BUILDINGSTOREY$/, 'STOREY').replace(/^BUILDINGELEMENTPROXY$/, 'OBJECT').replace(/^SPACE$/, 'ROOM').replace(/(SPACE|CURTAIN|FLOW|FURNISHING|GEOGRAPHIC|TRANSPORT|CIVIL|DISTRIBUTION|SANITARY|REINFORCING|ROAD|RAILWAY|BRIDGE|FACILITY|BUILDING)(?=[A-Z])/, '$1 ').toLowerCase(); return s[0]?.toUpperCase() + s.slice(1); };
  const label = (e: number) => { let l: Record<string, unknown> = {}; try { l = api.GetLine(m, e); } catch { /* unnamed */ } return [plain(kindOf(e)), text(l.LongName) || text(l.Name)] as const; };
  const node = (e: number, depth: number): Json => {
    const list = kids.get(e); if (!list || depth > 12 || seen > 2e4) return null; const out: { [k: string]: Json } = {}, groups = new Map<string, Json[]>();
    for (const k of new Set(list)) { if (++seen > 2e4) break; const [kind, name] = label(k); if (kids.has(k)) { let key = name && name.toLowerCase() !== kind.toLowerCase() ? `${kind}: ${name}` : kind; while (key in out) key += ' '; out[key] = node(k, depth + 1); } else groups.set(kind, [...groups.get(kind) ?? [], name || 'Unnamed']); }
    for (const [k, l] of groups) { let key = k; while (key in out) key += ' '; out[key] = l.length === 1 ? l[0] : l; } return out;
  };
  const top = api.GetLineIDsWithType(m, W.IFCPROJECT), p = top.size() ? top.get(0) : 0, root = p && kids.has(p) ? node(p, 0) : null; return { root, rooms, storeys };
}
