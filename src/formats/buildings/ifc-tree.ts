// IFC written as XML or JSON says the same as the usual text form, nested. This writes it back flat, with the schema the engine already carries.
import { Xml } from '../../core/bytes.ts';

/** One thing in the file: an object with a type, a list, or a bare value. */
interface Item { type?: string; id?: string; ref?: string; text?: string; list?: Item[]; get?(name: string): Item | undefined; names?: string[] }
type Raw = { type?: number; name?: string; list?: unknown; value?: unknown } & Record<string, unknown>;
export interface Schema {
  FromRawLineData: Record<number, Record<number, (v: unknown[]) => Raw>>; InversePropertyDef: Record<number, Record<number, [string, number, number, boolean][]>>; SchemaNames: string[][];
  [k: string]: unknown;
}
// What an unnamed part is, when only one kind can stand there.
const PLAIN: Record<string, string> = {}; for (const s of ('Application:OwningApplication,LastModifyingApplication Axis2Placement3D:Position,RelativePlacement,WorldCoordinateSystem,MappingOrigin CartesianPoint:Location,Points,Polygon,LocalOrigin,Pnt,Corner,ControlPointsList CartesianPointList3D:Coordinates ClosedShell:Outer,Voids ColourRgb:SurfaceColour,DiffuseColour,SpecularColour,TransmissionColour,ReflectionColour ColourRgbList:Colours CompositeCurveSegment:Segments '
  + 'DimensionalExponents:Dimensions Direction:Axis,RefDirection,Axis1,Axis2,Axis3,ExtrudedDirection,TrueNorth,Orientation Face:CfsFaces FaceOuterBound:Bounds GeometricRepresentationContext:ParentContext,ContextOfItems,RepresentationContexts IndexedPolygonalFace:Faces ConnectedFaceSet:FbsmFaces MaterialLayer:MaterialLayers MaterialLayerSet:ForLayerSet Material:Material,Materials,RelatingMaterial MeasureWithUnit:ConversionFactor Organization:ApplicationDeveloper,TheOrganization OrientedEdge:EdgeList '
  + 'OwnerHistory:OwnerHistory Person:ThePerson PersonAndOrganization:OwningUser,LastModifyingUser PostalAddress:BuildingAddress,SiteAddress ProductDefinitionShape:Representation RepresentationMap:MappingSource,RepresentationMaps UnitAssignment:UnitsInContext Vector:Dir LocalPlacement:ObjectPlacement,PlacementRelTo ShapeRepresentation:Representations,MappedRepresentation PolyLoop:Bound PresentationStyleAssignment:Styles').split(' ')) { const [t, a] = s.split(':'); for (const n of a.split(',')) PLAIN[n] = 'Ifc' + t; }

const local = (t: string) => t.slice(t.indexOf(':') + 1);
function fromXml(x: Xml): Item {
  const at = (n: string) => { for (const k in x.attr) if (local(k) === n && (n !== 'type' || k !== 'type' || !!x.attr[k])) return x.attr[k]; }, t = local(x.tag), said = at('type'), kids = x.nodes, type = said && /^(\w+:)?Ifc/.test(said) ? local(said) : /^Ifc[A-Z]/.test(t) ? t.replace(/-wrapper$/, '') : undefined;
  const ref = at('href') ?? at('ref'), value = at('value'); if (ref && at('nil') !== undefined || ref && !kids.length) return { ref: ref.replace(/^#/, '') };
  if (value !== undefined && !kids.length) return { type, text: value }; const wrapped = /^(Ifc|Seq-|double|long|string|integer|boolean|logical)/i;
  const own = new Map<string, Xml[]>(); for (const k of kids) { const n = local(k.tag).toLowerCase(); own.set(n, [...own.get(n) ?? [], k]); }
  return {
    type, id: at('id') ?? at('globalId') ?? at('GlobalId'), text: kids.length ? undefined : x.text.trim(), list: kids.length && kids.every(k => wrapped.test(local(k.tag))) ? kids.map(fromXml) : undefined, names: [...own.keys(), ...Object.keys(x.attr).map(k => local(k).toLowerCase())],
    get(n) { const l = own.get(n.toLowerCase()); if (l) return l.length > 1 ? { list: l.map(fromXml) } : fromXml(l[0]); for (const k in x.attr) if (local(k).toLowerCase() === n.toLowerCase()) return { text: x.attr[k] }; },
  };
}
function fromJson(j: unknown): Item {
  if (Array.isArray(j)) return { list: j.map(fromJson) }; if (j === null || typeof j !== 'object') return j === null ? {} : { text: String(j) };
  const o = j as Record<string, unknown>, keys = new Map(Object.keys(o).map(k => [k.toLowerCase(), k])), type = typeof o.type === 'string' && /^ifc/i.test(o.type) ? o.type : undefined, id = o.globalId ?? o.GlobalId ?? o.id, ref = o.ref ?? o.$ref ?? o.href;
  if (ref !== undefined && typeof ref !== 'object') return { ref: String(ref).replace(/^#/, '') }; if ('value' in o && Object.keys(o).length <= 2) { const v = o.value; return Array.isArray(v) ? { type, list: v.map(fromJson) } : { type, text: String(v) }; }
  return { type, id: id === undefined ? undefined : String(id), names: [...keys.keys()], get: n => { const k = keys.get(n.toLowerCase()); return k === undefined ? undefined : fromJson(o[k]); } };
}

const quoted = (s: string) => { let o = ''; for (const c of s) { const n = c.codePointAt(0)!; o += c === "'" ? "''" : c === '\\' ? '\\\\' : n < 32 ? ' ' : n < 127 ? c : n < 0x10000 ? `\\X2\\${n.toString(16).toUpperCase().padStart(4, '0')}\\X0\\` : `\\X4\\${n.toString(16).toUpperCase().padStart(8, '0')}\\X0\\`; } return `'${o}'`; };
const real = (s: string) => { const v = Number(s.trim().replace(',', '.')); if (!Number.isFinite(v)) return '$'; const t = String(v).toUpperCase(); return t.includes('.') ? t : t.includes('E') ? t.replace('E', '.E') : t + '.'; };
const truth = (s: string) => /^(true|t|\.t\.|1)$/i.test(s) ? '.T.' : /^(false|f|\.f\.|0)$/i.test(s) ? '.F.' : '.U.';

export function flat(source: Xml | unknown, W: Schema): { text: string; schema: string } {
  const head = source instanceof Xml ? JSON.stringify(source.nodes[0]?.attr ?? {}) : JSON.stringify(source).slice(0, 4000), schema = /ifc4_?x\d|ifc4\.[1-3]/i.test(head) ? 'IFC4X3' : /ifc_?2x/i.test(head) ? 'IFC2X3' : 'IFC4', S = W.SchemaNames.findIndex(l => l?.includes(schema)), space = W[schema] as Record<string, new (v?: unknown) => Raw>;
  const code = (t: string) => { const n = W[t.toUpperCase()]; return typeof n === 'number' && W.FromRawLineData[S][n] ? n : 0; }, lines: string[] = [], ids = new Map<string, number>(), shapes = new Map<number, [string, Raw][]>(); let next = 0, depth = 0;
  // The engine's own constructors, fed with markers, tell the order and kind of every property.
  const mark = (n: string): object => ({ value: n, map: (f: (v: object) => unknown) => ({ list: f(mark(n)) }) });
  const shape = (c: number) => { let s = shapes.get(c); if (!s) { const o = W.FromRawLineData[S][c](new Proxy([], { get: (t, k) => /^\d+$/.test(String(k)) ? mark(String(k)) : Reflect.get(t, k) })); shapes.set(c, s = Object.entries(o).filter(([k]) => k !== 'expressID' && k !== 'type') as [string, Raw][]); } return s; };
  const number = (key: string | undefined) => { if (key === undefined) return ++next; let n = ids.get(key); if (!n) ids.set(key, n = ++next); return n; };
  const measure = (type: string, text: string) => { let kind = 1; try { const m = new space[type]('0'); kind = m.type ?? 1; } catch { /* taken as text */ } return `${type.toUpperCase()}(${bare(kind, text)})`; };
  const bare = (kind: number, t: string) => kind === 1 ? quoted(t) : kind === 4 ? real(t) : kind === 10 ? String(Math.trunc(Number(t)) || 0) : kind === 3 ? truth(t) : quoted(t);
  const entity = (it: Item, as?: string): string => {
    if (it.ref !== undefined) return '#' + number(it.ref); const t = it.type && code(it.type) ? it.type : as, c = t ? code(t) : 0;
    if (!c) return it.list?.length === 1 ? entity(it.list[0], as) : it.type && it.text !== undefined ? measure(it.type, it.text) : it.text !== undefined && !it.get && /^[\w$-]{8,}$/.test(it.text) ? '#' + number(it.text) : '$';
    if (it.text !== undefined && !it.names?.length) return '#' + number(it.text);
    if (it.list?.length === 1 && !it.type && !shape(c).some(([n]) => it.names?.includes(n.toLowerCase()))) return entity(it.list[0], as);
    if (++depth > 400) throw new Error('This model is nested too deeply.'); const n = number(it.id), args = shape(c).map(([name, raw]) => { if (/SIUnit$/.test(t!) && name === 'Dimensions') return '*'; const v = it.get?.(name); return v ? write(v, raw, name, t!, it) : '$'; }); emit(n, t!, args, it, c); depth--; return '#' + n;
  };
  const given = new Map<number, string>();
  const emit = (n: number, t: string, args: string[], it: Item, c: number) => {
    if (!given.has(n)) { given.set(n, t); lines.push(`#${n}=${t.toUpperCase()}(${args.join(',')});`); }
    // Relations are nested in one of their two ends; that end is not repeated.
    for (const [name, rel, at] of W.InversePropertyDef[S]?.[c] ?? []) { const v = it.get?.(name); if (!v) continue; for (const r of v.list ?? [v]) { const rt = r.type ? code(r.type) : rel; if (!rt || !r.get || r.ref !== undefined) continue; const sh = shape(rt), k = number(r.id); if (!sh[at] || given.has(k)) continue; emit(k, r.type ?? names.get(rel) ?? 'IfcRelAggregates', sh.map(([p, raw], i) => { const w = r.get!(p); return w ? write(w, raw, p, r.type ?? '', r) : i === at ? (raw.list ? `(#${n})` : `#${n}`) : '$'; }), r, rt); } }
  };
  const names = new Map<number, string>(); for (const k in space) if (/^Ifc/.test(k)) { const c = code(k); if (c) names.set(c, k); }
  // A list in a list is sometimes wrapped in a part of its own, and sometimes not grouped at all.
  const open = (x: Item, through = false): Item => { for (let i = 0; i < 4 && !x.list && (through || !(x.type && code(x.type))) && x.ref === undefined && x.text === undefined; i++) { const n = x.names?.filter(n => n !== 'type') ?? []; if (n.length !== 1) break; x = x.get!(n[0]) ?? {}; } return x; };
  const across = (name: string, owner: string, it: Item) => { if (/^(ControlPointsList|WeightsData)$/.test(name)) { const m = it.get?.('VMultiplicities'), n = (m?.list?.map(x => x.text) ?? m?.text?.trim().split(/\s+/) ?? []).reduce((a, x) => a + (Number(x) || 0), 0) - Number(it.get?.('VDegree')?.text ?? 0) - 1; return n > 0 ? n : 1; } return name === 'CoordList' ? (/2D$/.test(owner) ? 2 : 3) : name === 'TexCoordsList' ? 2 : 3; };
  const write = (v: Item, raw: Raw | string, name: string, owner: string, it: Item): string => {
    if (typeof raw === 'object' && raw?.list !== undefined) {
      const inner = raw.list as Raw, deep = typeof inner === 'object' && inner.list !== undefined; let l = v.list ?? (v.get && !v.text && (deep || !(v.type && code(v.type)) && !(typeof inner === 'object' && inner.type === 5 && PLAIN[name])) ? open(v).list : undefined) ?? (v.get && !v.text ? [v] : undefined);
      if (!l) { const parts = (v.text ?? '').trim().split(/\s+/).filter(Boolean); l = typeof inner === 'object' && inner.type === 1 ? [v] : parts.map(text => ({ text })); }
      if (deep) { const plain = typeof inner.list === 'object' && (inner.list as Raw).type !== 5; l = l.map(x => open(x, plain)); if (l.length && !l.some(x => x.list || x.text && /\s/.test(x.text))) { const w = across(name, owner, it), rows: Item[] = []; for (let i = 0; i + w <= l.length; i += w) rows.push({ list: l.slice(i, i + w) }); l = rows; } }
      return l.length ? `(${l.map(x => write(x, inner, name, owner, it)).join(',')})` : '$';
    }
    if (v.type && /Index$/.test(v.type)) { const l = v.list ?? (v.get ? open(v).list : undefined) ?? (v.text ?? '').trim().split(/\s+/).map(text => ({ text } as Item)); return `${v.type.toUpperCase()}((${l.map(x => Math.trunc(Number(x.text)) || 1).join(',')}))`; }
    if (typeof raw === 'string') return v.type && !code(v.type) && v.text !== undefined ? measure(v.type, v.text) : v.list?.length === 1 ? write(v.list[0], raw, name, owner, it) : v.text !== undefined && !v.type ? (Number.isFinite(Number(v.text)) && v.text !== '' ? real(v.text) : quoted(v.text)) : entity(v, PLAIN[name]);
    if (raw.type === 5) return entity(v, name === 'Position' && /ProfileDef$/.test(owner) || name === 'Position' && /^Ifc(Circle|Ellipse)$/.test(owner) ? 'Ifc' + (/ProfileDef$/.test(owner) ? 'Axis2Placement2D' : 'Axis2Placement3D') : PLAIN[name]);
    const text = v.text ?? v.list?.[0]?.text; if (text === undefined || text === '' && raw.type !== 1) return '$';
    return raw.type === undefined ? (/^(true|false|unknown)$/i.test(text) ? truth(text) : /^-?[\d.]+$/.test(text) ? real(text) : `.${text.replace(/\W/g, '').toUpperCase()}.`) : bare(raw.type, text);
  };
  const top: Item[] = []; if (source instanceof Xml) { const find = (x: Xml) => { for (const k of x.nodes) { const t = local(k.tag); if (/^Ifc[A-Z]/.test(t) && code(t)) top.push(fromXml(k)); else if (!/^header$/i.test(t)) find(k); } }; find(source); }
  else { const j = source as Record<string, unknown>, d = Array.isArray(j) ? j : Array.isArray(j.data) ? j.data : [j]; top.push(...d.map(fromJson)); }
  for (const t of top) entity(t); if (!lines.length) throw new Error('There is no building in this file.');
  return { schema, text: `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n` };
}
