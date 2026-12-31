// Components: an instance is its component drawn again with changes laid over it, and instances sit inside instances.
import { now, type Msg } from './kiwi.ts';
import { gid, type Doc } from './file.ts';

/** The changes one instance makes to what is inside it. `path` says how deep inside we are. */
interface Scope { own: Map<string, Msg[]>; path: string }
export interface Env { scopes: Scope[]; props: Map<string, Msg>; modes: Map<string, string>; deep: number; inside: boolean }
export const START: Env = { scopes: [], props: new Map(), modes: new Map(), deep: 0, inside: false };
export const SHAPE = Symbol('size the outline was made for');
const LAID = Symbol('what the instances around it changed'); type Node = Msg & { [SHAPE]?: { x: number; y: number }; [LAID]?: Set<string> };
const NONE = '4294967295:4294967295', key = (n: Msg) => { const k = gid(n.overrideKey); return k && k !== NONE ? k : gid(n.guid); };
const NOT = new Set(['guid', 'guidPath', 'parentIndex', 'type', 'symbolData', 'derivedSymbolData', 'overrideKey', 'styleID']);
const LOOK = ['fillPaints', 'strokePaints', 'strokeWeight', 'strokeAlign', 'strokeCap', 'strokeJoin', 'dashPattern', 'borderTopWeight', 'borderBottomWeight', 'borderLeftWeight', 'borderRightWeight', 'borderStrokeWeightsIndependent', 'cornerRadius', 'cornerSmoothing', 'rectangleTopLeftCornerRadius', 'rectangleTopRightCornerRadius', 'rectangleBottomLeftCornerRadius', 'rectangleBottomRightCornerRadius', 'effects', 'frameMaskDisabled', 'blendMode', 'stackReverseZIndex', 'size'];

const plain = (v?: Msg): Msg | undefined => v && { value: { boolValue: v.boolValue, symbolIdValue: v.guidValue && { guid: v.guidValue } } };

export class Scene {
  readonly doc: Doc; private defs = new Map<string, Msg>(); private maps = new WeakMap<Msg, Map<string, Msg[]>>();
  constructor(doc: Doc) { this.doc = doc; for (const n of doc.nodes.values()) for (const d of n.componentPropDefs ?? []) if (d.id && !d.isDeleted) this.defs.set(gid(d.id), d); }
  /** What a property is when nobody sets it. */
  private usual(id: string): Msg | undefined { for (let i = 0; i < 8; i++) { const d = this.defs.get(id); if (!d) return; if (d.varValue) return d.varValue; if (d.initialValue) return plain(d.initialValue); id = gid(d.parentPropDefId); } }
  /** Lets go of what was read for the last drawing. */
  rest() { this.maps = new WeakMap(); }
  ref(id?: Msg): Msg | undefined { if (!id) return; const g = gid(id.guid ?? (id.sessionID !== undefined ? id : undefined) as never); return this.doc.nodes.get(g) ?? (id.assetRef?.key ? this.doc.keyed.get(id.assetRef.key) : undefined); }

  /** Lays one set of changes over a node. A style named without its colours brings its own. */
  private lay(n: Node, c: Msg) {
    const laid = n[LAID] ??= new Set(); for (const k in c) laid.add(k); if (c.styleIdForFill) laid.add('fillPaints'); if (c.styleIdForStrokeFill) laid.add('strokePaints'); if (c.styleIdForEffect) laid.add('effects');
    for (const k in c) if (!NOT.has(k)) n[k] = k === 'componentPropAssignments' && n[k] ? [...n[k], ...c[k]] : c[k];
    if (c.fillGeometry || c.strokeGeometry) n[SHAPE] = c.size ?? n.size;
    this.wear(n, c);
    if (c.textData && !c.derivedTextData) n.derivedTextData = undefined;
  }
  /** A shared style is the truth; the colours kept beside its name may be older. */
  private wear(n: Node, c: Msg) { const f = this.style(c.styleIdForFill)?.fillPaints, s = this.style(c.styleIdForStrokeFill)?.fillPaints, e = this.style(c.styleIdForEffect)?.effects; if (f) n.fillPaints = f; if (s) n.strokePaints = s; if (e) n.effects = e; }
  style(id?: Msg) { return id && gid(id.guid) !== NONE ? this.ref(id) : undefined; }
  private changes(i: Msg, data: Msg | undefined, made: Msg[] | undefined): Map<string, Msg[]> {
    let m = this.maps.get(i); if (m) return m; m = new Map(); for (const l of [data?.symbolOverrides, made]) for (const c of now(l) ?? []) { const p = (c.guidPath?.guids ?? []).map(gid).join('/'), o = m.get(p); if (o) o.push(c); else m.set(p, [c]); } this.maps.set(i, m); return m;
  }
  /** The node as it is here: its own record, then what every instance around it says, the outermost last. */
  settle(raw: Msg, env: Env): Node {
    const n: Node = { ...raw }; n[SHAPE] = raw.size; this.wear(n, raw); const k = key(raw);
    for (let i = env.scopes.length - 1; i >= 0; i--) { const s = env.scopes[i], c = s.own.get(s.path + k); if (c) for (const x of c) this.lay(n, x); }
    for (const e of now(n.parameterConsumptionMap)?.entries ?? []) this.bind(n, e.variableField, e.variableData, env); if (!n.parameterConsumptionMap) for (const r of n.componentPropRefs ?? []) if (!r.isDeleted) this.bind(n, r.componentPropNodeField, { value: { propRefValue: { defId: r.defID } } }, env);
    return n;
  }
  private bind(n: Node, field: string, d: Msg | undefined, env: Env) {
    if (field !== 'VISIBLE' && field !== 'OVERRIDDEN_SYMBOL_ID' && field !== 'SLOT_CONTENT_ID') return; const v = this.value(d, env); if (!v) return;
    if (field === 'VISIBLE' && typeof v.boolValue === 'boolean') n.visible = v.boolValue; if (field === 'OVERRIDDEN_SYMBOL_ID' && v.symbolIdValue && this.ref(v.symbolIdValue)) n.overriddenSymbolID = v.symbolIdValue.guid ?? this.ref(v.symbolIdValue)!.guid; if (field === 'SLOT_CONTENT_ID' && v.slotContentIdValue) n.slotFrom = gid(v.slotContentIdValue.guid);
  }
  /** Follows a property or a variable to the plain value behind it. */
  value(d: Msg | undefined, env: Env, hops = 0): Msg | undefined {
    const v = d?.value; if (!v || hops > 12) return; if (v.propRefValue) { const id = gid(v.propRefValue.defId); return this.value(env.props.get(id) ?? this.usual(id), env, hops + 1); }
    if (v.expressionValue) { const e = v.expressionValue, a = (e.expressionArguments ?? []).map((x: Msg) => this.value(x, env, hops + 1)), b = (x?: Msg) => x && (x.boolValue ?? x.textValue ?? x.floatValue); if (a.some((x?: Msg) => !x)) return; switch (e.expressionFunction) { case 'IS_TRUTHY': return { boolValue: !!b(a[0]) }; case 'NOT': return { boolValue: !b(a[0]) }; case 'EQUALS': return { boolValue: b(a[0]) === b(a[1]) }; case 'NOT_EQUAL': return { boolValue: b(a[0]) !== b(a[1]) }; case 'AND': return { boolValue: a.every(b) }; case 'OR': return { boolValue: a.some(b) }; } return; }
    if (!v.alias) return v; const n = this.ref(v.alias), l: Msg[] = n?.variableDataValues?.entries ?? []; if (!n || !l.length) return; const set = this.ref(n.variableSetID), mode = env.modes.get(gid(set?.guid)) ?? gid([...set?.variableSetModes ?? []].sort((a: Msg, b: Msg) => a.sortPosition < b.sortPosition ? -1 : 1)[0]?.id);
    return this.value((l.find(e => gid(e.modeID) === mode) ?? l[0]).variableData, env, hops + 1);
  }
  modes(n: Msg, env: Env): Env { const l: Msg[] = n.variableModeBySetMap?.entries ?? []; if (!l.length) return env; const modes = new Map(env.modes); for (const e of l) { const s = this.ref(e.variableSetID); if (s && e.variableModeID) modes.set(gid(s.guid), gid(e.variableModeID)); } return { ...env, modes }; }

  /** What to draw inside a settled node, and the surroundings to draw it in. */
  open(n: Node, raw: Msg, env: Env): { n: Node; kids: Msg[]; env: Env } {
    env = this.modes(n, env); const own = () => this.doc.kids.get(gid(raw.guid)) ?? [];
    if (n.type !== 'INSTANCE') { if (n.slotFrom && n.slotFrom !== NONE && this.doc.nodes.has(n.slotFrom)) return { n, kids: this.doc.kids.get(n.slotFrom) ?? [], env }; return { n, kids: own(), env }; }
    const sym = this.ref(n.overriddenSymbolID) ?? this.ref(n.symbolData?.symbolID); if (!sym || env.deep > 40) return { n, kids: own(), env };
    const k = key(raw), scopes = env.scopes.map(s => ({ own: s.own, path: `${s.path}${k}/` })), props = new Map(env.props); scopes.push({ own: this.changes(raw, raw.symbolData, raw.derivedSymbolData), path: '' });
    for (const a of n.componentPropAssignments ?? []) { let v: Msg | undefined = a.varValue ?? plain(a.value); if (v?.value?.propRefValue || v?.value?.alias) { const r = this.value(v, env); v = r && { value: r }; } if (v) props.set(gid(a.defID), v); }
    for (const d of [...sym.componentPropDefs ?? [], ...this.doc.nodes.get(gid(sym.parentIndex?.guid))?.componentPropDefs ?? []]) { const a = gid(d.id), p = gid(d.parentPropDefId); if (p) { if (props.has(p) && !props.has(a)) props.set(a, props.get(p)!); else if (props.has(a) && !props.has(p)) props.set(p, props.get(a)!); } }
    const inner: Env = { scopes, props, modes: env.modes, deep: env.deep + 1, inside: true }, base = this.settle(sym, inner), out: Node = { ...n };
    // Swapped for another component from outside: its looks were those of the old one, except for what was set along with the swap.
    if (gid(sym.guid) !== gid((this.ref(raw.overriddenSymbolID) ?? this.ref(raw.symbolData?.symbolID))?.guid)) for (const f of [...LOOK, 'fillGeometry', 'strokeGeometry']) if (f !== 'size' && !n[LAID]?.has(f)) out[f] = undefined;
    for (const f of LOOK) if (out[f] === undefined && base[f] !== undefined) out[f] = base[f];
    if (!out.fillGeometry && !out.strokeGeometry && (base.fillGeometry || base.strokeGeometry)) { out.fillGeometry = base.fillGeometry; out.strokeGeometry = base.strokeGeometry; out[SHAPE] = base[SHAPE]; }
    return { n: out, kids: this.doc.kids.get(gid(sym.guid)) ?? [], env: this.modes(sym, inner) };
  }
}
