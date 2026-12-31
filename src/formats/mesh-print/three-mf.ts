import { Zip, decodeText } from '../../core/bytes.ts';
import type { Bytes, Mesh, Opened } from '../../core/types.ts';
import { Floats, Ints, ONE, count, extent, hex, mm, mul, picture, type Mat, type Shape } from './geo.ts';
import { sax } from './sax.ts';

type RGBA = [number, number, number, number];
type Prop = { kind: 'colour'; list: RGBA[] } | { kind: 'picture'; tex: string; uv: number[] } | { kind: 'many'; groups: string[]; rows: number[][] };
interface Part { type: string; name: string; v: Floats; t: Ints; p: Int32Array | null; pid: string; pi: number; paint: Map<number, string>; pidOf: string[]; pids: Map<string, number>; beams: number[]; radius: number; kids: { id: string; path: string; m: Mat }[] }
interface Doc { parts: Map<string, Part>; props: Map<string, Prop>; pics: Map<string, string>; items: { id: string; path: string; m: Mat; show: boolean }[]; unit: number; meta: Map<string, string>; implicit: boolean }

const matrix = (s: string | undefined): Mat => { const n = s?.trim().split(/\s+/).map(Number); return n?.length === 12 && n.every(Number.isFinite) ? [n[0], n[1], n[2], 0, n[3], n[4], n[5], 0, n[6], n[7], n[8], 0, n[9], n[10], n[11], 1] : ONE; };
const UNIT: Record<string, number> = { micron: .001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
const tidy = (p: string) => p.replace(/^\/+/, '');

function parse(s: string): Doc {
  const d: Doc = { parts: new Map(), props: new Map(), pics: new Map(), items: [], unit: 1, meta: new Map(), implicit: false }; let o: Part | null = null, group: Prop | null = null, key = '';
  sax(s, (tag, a) => {
    const n = (k: string) => +(a(k) ?? NaN);
    if (tag === 'vertex' && o) o.v.add(n('x'), n('y'), n('z'));
    else if (tag === 'triangle' && o) {
      const i = o.t.n / 3; o.t.add(n('v1'), n('v2'), n('v3')); const p1 = a('p1'), pid = a('pid');
      if (p1 !== undefined || pid !== undefined) { if (!o.p) o.p = new Int32Array(4096).fill(-1); while (o.p.length < i * 4 + 4) { const b = new Int32Array(o.p.length * 2).fill(-1); b.set(o.p); o.p = b; } const g = pid ?? o.pid; let gi = o.pids.get(g); if (gi === undefined) { o.pids.set(g, gi = o.pidOf.length); o.pidOf.push(g); } const x = p1 === undefined ? o.pi : +p1, y = a('p2'), z = a('p3'); o.p[i * 4] = gi; o.p[i * 4 + 1] = x; o.p[i * 4 + 2] = y === undefined ? x : +y; o.p[i * 4 + 3] = z === undefined ? x : +z; }
      const paint = a('paint_color') ?? a('mmu_segmentation'); if (paint) o.paint.set(i, paint);
    } else if (tag === 'object') d.parts.set(a('id') ?? '', o = { type: a('type') ?? 'model', name: a('name') ?? '', v: new Floats(300), t: new Ints(300), p: null, pid: a('pid') ?? '', pi: +(a('pindex') ?? 0), paint: new Map(), pidOf: [], pids: new Map(), beams: [], radius: 0, kids: [] });
    else if (tag === 'component' && o) o.kids.push({ id: a('objectid') ?? '', path: tidy(a('path') ?? ''), m: matrix(a('transform')) });
    else if (tag === 'item') d.items.push({ id: a('objectid') ?? '', path: tidy(a('path') ?? ''), m: matrix(a('transform')), show: a('printable') !== '0' });
    else if (tag === 'beamlattice' && o) o.radius = n('radius'); else if (tag === 'beam' && o) { const r = +(a('r1') ?? o.radius); o.beams.push(n('v1'), n('v2'), r, +(a('r2') ?? r)); }
    else if (tag === 'basematerials' || tag === 'colorgroup') d.props.set(a('id') ?? '', group = { kind: 'colour', list: [] });
    else if ((tag === 'base' || tag === 'color') && group?.kind === 'colour') group.list.push(hex(a(tag === 'base' ? 'displaycolor' : 'color')) ?? [.8, .8, .8, 1]);
    else if (tag === 'texture2d') d.pics.set(a('id') ?? '', tidy(a('path') ?? '')); else if (tag === 'texture2dgroup') d.props.set(a('id') ?? '', group = { kind: 'picture', tex: a('texid') ?? '', uv: [] }); else if (tag === 'tex2coord' && group?.kind === 'picture') group.uv.push(n('u'), 1 - n('v'));
    else if (tag === 'multiproperties') d.props.set(a('id') ?? '', group = { kind: 'many', groups: (a('pids') ?? '').trim().split(/\s+/), rows: [] }); else if (tag === 'multi' && group?.kind === 'many') group.rows.push((a('pindices') ?? '').trim().split(/\s+/).map(Number));
    else if (tag === 'compositematerials') d.props.set(a('id') ?? '', group = { kind: 'many', groups: [a('matid') ?? ''], rows: [] }); else if (tag === 'composite' && group?.kind === 'many') { const v = (a('values') ?? '1').trim().split(/\s+/).map(Number); group.rows.push([v.indexOf(Math.max(...v))]); }
    else if (tag === 'model') d.unit = UNIT[a('unit') ?? ''] ?? 1; else if (tag === 'metadata') key = a('name') ?? ''; else if (tag === 'implicitfunction' || tag === 'levelset' || tag === 'volumetricstack') d.implicit = true;
  }, (tag, text) => { if (tag === 'object') o = null; else if (tag === 'metadata' && key) { d.meta.set(key.slice(key.indexOf(':') + 1), text.trim()); key = ''; } });
  return d;
}

/** Colour painted by hand is a tree per triangle: each step halves some sides, each leaf names a filament. */
function painted(code: string, a: number[], b: number[], c: number[], leaf: (tool: number, a: number[], b: number[], c: number[]) => void) {
  let i = code.length - 1; const next = () => i < 0 ? 0 : parseInt(code[i--], 16) || 0, mid = (p: number[], q: number[]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
  const walk = (t: number[][], deep: number) => {
    const n = next(), split = n & 3, top = n >> 2; if (!split || deep > 24) { let tool = top; if (top === 3) { let x = next(), k = 0; while (x === 15 && i >= 0) { k++; x = next(); } tool = k * 15 + x + 3; } return leaf(tool, t[0], t[1], t[2]); }
    const [p, q, r] = [t[top % 3], t[(top + 1) % 3], t[(top + 2) % 3]]; let kids: number[][][];
    if (split === 1) { const m = mid(q, r); kids = [[p, q, m], [m, r, p]]; } else if (split === 2) { const m = mid(p, q), o = mid(p, r); kids = [[p, m, o], [m, q, o], [q, r, o]]; } else { const m = mid(p, q), o = mid(q, r), s = mid(r, p); kids = [[p, m, s], [m, q, o], [o, r, s], [m, o, s]]; }
    for (let k = kids.length - 1; k >= 0; k--) walk(kids[k], deep + 1);
  };
  walk([a, b, c], 0);
}

interface Setup { colours: RGBA[]; tool: Map<string, number>; hidden: Set<string>; ranges: Map<string, { from: number; to: number; tool: number; hide: boolean }[]>; plates: number; by: string }
async function setup(z: Zip): Promise<Setup> {
  const s: Setup = { colours: [], tool: new Map(), hidden: new Set(), ranges: new Map(), plates: 0, by: '' }, list = (t: string | undefined) => (t ?? '').split(/[;,]/).map(x => hex(x.replace(/"/g, ''))).filter(x => !!x);
  if (z.has('Metadata/project_settings.config')) { try { const j = JSON.parse(await z.text('Metadata/project_settings.config')); const c = j.filament_colour ?? j.extruder_colour; if (Array.isArray(c)) s.colours = c.map(x => hex(String(x))).filter(x => !!x); s.by = String(j.printer_model ?? ''); } catch { /* older projects keep it as plain lines */ } }
  if (z.has('Metadata/Slic3r_PE.config')) { const t = await z.text('Metadata/Slic3r_PE.config'), at = (k: string) => new RegExp(`^; ${k} = (.*)$`, 'm').exec(t)?.[1]; const e = list(at('extruder_colour')), f = list(at('filament_colour')); s.colours = e.length && e.length >= f.length ? e : f; s.by = at('printer_model') ?? ''; }
  if (z.has('Metadata/model_settings.config')) { let obj = '', part = '', plate = false; sax(await z.text('Metadata/model_settings.config'), (tag, a) => { if (tag === 'object') { obj = a('id') ?? ''; part = ''; } else if (tag === 'part') { part = a('id') ?? ''; const t = a('subtype') ?? ''; if (t && t !== 'normal_part') s.hidden.add(`${obj}/${part}`); } else if (tag === 'plate') { plate = true; s.plates++; } else if (tag === 'metadata' && a('key') === 'extruder' && !plate) { const v = +(a('value') ?? 0); if (v) s.tool.set(part ? `${obj}/${part}` : obj, v); } }, tag => { if (tag === 'object') obj = part = ''; else if (tag === 'part') part = ''; else if (tag === 'plate') plate = false; }); }
  if (z.has('Metadata/Slic3r_PE_model.config')) { let obj = '', r: { from: number; to: number; tool: number; hide: boolean } | null = null; sax(await z.text('Metadata/Slic3r_PE_model.config'), (tag, a) => { if (tag === 'object') { obj = a('id') ?? ''; s.ranges.set(obj, []); } else if (tag === 'volume') s.ranges.get(obj)?.push(r = { from: +(a('firstid') ?? 0), to: +(a('lastid') ?? 0), tool: 0, hide: false }); else if (tag === 'metadata') { const k = a('key'), v = a('value') ?? ''; if (k === 'extruder') { if (r) r.tool = +v; else if (+v) s.tool.set(obj, +v); } else if (r && (k === 'modifier' && v === '1' || k === 'volume_type' && v !== 'ModelPart')) r.hide = true; } }, tag => { if (tag === 'volume') r = null; }); }
  return s;
}

export async function threeMf(b: Bytes): Promise<Opened> {
  const z = new Zip(b), docs = new Map<string, Doc>(), models = z.list().filter(e => /\.model$/i.test(e.path)).map(e => e.path); let main = 'smaller';
  const rels = z.has('_rels/.rels') ? await z.text('_rels/.rels') : ''; sax(rels, (tag, a) => { if (tag === 'Relationship' && /3dmodel$/.test(a('Type') ?? '')) main = tidy(a('Target') ?? ''); }); if (!z.has(main)) main = models.find(m => /3dmodel\.model$/i.test(m)) ?? models[0] ?? ''; if (!main) throw new Error('There is no model in this file.');
  for (const m of [main, ...models.filter(m => m !== main)]) docs.set(m, parse(decodeText(await z.read(m)))); const doc = docs.get(main)!, cfg = await setup(z), shown = cfg.colours.length > 0;
  const pics = new Map<string, ReturnType<typeof picture>>(); for (const [, d] of docs) for (const p of d.pics.values()) if (z.has(p) && !pics.has(p)) pics.set(p, picture(await z.read(p), p));
  const ready = new Map<string, Mesh[]>();

  const colourOf = (d: Doc, pid: string, i: number, deep = 0): RGBA | null => { const g = d.props.get(pid); if (!g || deep > 4) return null; if (g.kind === 'colour') return g.list[i] ?? null; if (g.kind === 'many') { for (let k = g.groups.length - 1; k >= 0; k--) { const c = colourOf(d, g.groups[k], g.rows[i]?.[k] ?? 0, deep + 1); if (c && c[3] > 0) return c; } } return null; };
  const pictureOf = (d: Doc, pid: string, i: number): { tex: string; u: number; v: number } | null => { const g = d.props.get(pid); if (g?.kind === 'picture') return { tex: d.pics.get(g.tex) ?? '', u: g.uv[i * 2], v: g.uv[i * 2 + 1] }; if (g?.kind === 'many') for (let k = 0; k < g.groups.length; k++) { if (d.props.get(g.groups[k])?.kind === 'picture') return pictureOf(d, g.groups[k], g.rows[i]?.[k] ?? 0); } return null; };
  const build = (path: string, id: string, tool: number, ranges: { from: number; to: number; tool: number; hide: boolean }[] | undefined): Mesh[] => {
    const k = `${path}|${id}|${tool}|${ranges ? 'r' : ''}`, had = ready.get(k); if (had) return had; const d = docs.get(path)!, o = d.parts.get(id)!, v = o.v.a, V = o.v.n / 3, T = o.t.n / 3, t = o.t.a, out: Mesh[] = [];
    const filament = (n: number): RGBA | null => shown ? cfg.colours[(n || 1) - 1] ?? cfg.colours[0] : null, base = filament(tool) ?? colourOf(d, o.pid, o.pi), range = ranges && ranges.some(r => r.tool || r.hide) ? ranges : undefined;
    if (T && !o.p && !o.paint.size && !range && !(d.props.get(o.pid)?.kind === 'picture')) out.push({ name: o.name, positions: o.v.done(), indices: o.t.done(), ...tint(base) });
    else if (T) {
      type B = { p: Floats; c: Floats | null; uv: Floats | null; tex?: string; alpha: number }; const bins = new Map<string, B>(), bin = (tex: string, alpha: number) => { const key = tex || `c${alpha}`; let q = bins.get(key); if (!q) bins.set(key, q = { p: new Floats(), c: tex ? null : new Floats(), uv: tex ? new Floats() : null, tex, alpha }); return q; }; let r = 0; const clay: RGBA = base ?? [.78, .78, .79, 1];
      for (let i = 0; i < T; i++) {
        const a = t[i * 3], b = t[i * 3 + 1], c = t[i * 3 + 2]; if (a >= V || b >= V || c >= V) continue; let own = base; if (range) { while (r < range.length - 1 && i > range[r].to) r++; const q = range[r]; if (i >= q.from && i <= q.to) { if (q.hide) continue; if (q.tool) own = filament(q.tool); } }
        const code = shown ? o.paint.get(i) : undefined, A = [v[a * 3], v[a * 3 + 1], v[a * 3 + 2]], B2 = [v[b * 3], v[b * 3 + 1], v[b * 3 + 2]], C = [v[c * 3], v[c * 3 + 1], v[c * 3 + 2]];
        if (code) { painted(code, A, B2, C, (n, x, y, w) => { const q = (n ? filament(n) : own) ?? clay, g = bin('', 1); for (const e of [x, y, w]) { g.p.add(e[0], e[1], e[2]); g.c!.add(q[0], q[1], q[2]); } }); continue; }
        const has = o.p && o.p[i * 4] >= 0, pid = has ? o.pidOf[o.p![i * 4]] : o.pid, ps = has ? [o.p![i * 4 + 1], o.p![i * 4 + 2], o.p![i * 4 + 3]] : [o.pi, o.pi, o.pi], pc = ps.map(x => pictureOf(d, pid, x));
        if (pc[0] && pc[1] && pc[2] && pics.get(pc[0].tex)) { const g = bin(pc[0].tex, 1); g.p.add(A[0], A[1], A[2]); g.p.add(B2[0], B2[1], B2[2]); g.p.add(C[0], C[1], C[2]); for (const q of pc) g.uv!.two(q!.u, q!.v); continue; }
        const cs = ps.map(x => (shown ? own : colourOf(d, pid, x) ?? own) ?? clay), g = bin('', Math.round(cs[0][3] * 20) / 20); g.p.add(A[0], A[1], A[2]); g.p.add(B2[0], B2[1], B2[2]); g.p.add(C[0], C[1], C[2]); for (const q of cs) g.c!.add(q[0], q[1], q[2]);
      }
      for (const g of bins.values()) out.push({ name: o.name, positions: g.p.done(), colors: g.c?.done(), uvs: g.uv?.done(), texture: g.tex ? pics.get(g.tex) : undefined, opacity: g.alpha < 1 && g.alpha > 0 ? g.alpha : undefined });
    }
    if (o.beams.length) { const s = lattice(v, V, o.beams); if (s) out.push({ name: o.name, ...s, ...tint(base) }); } ready.set(k, out); return out;
  };
  const meshes: Mesh[] = [], walk = (path: string, id: string, m: Mat, deep: number, top: string, tool: number) => {
    const d = docs.get(path), o = d?.parts.get(id); if (!o || deep > 12 || meshes.length > 50000) return; if (o.type === 'other' && !deep) return;
    const key = deep ? `${top}/${id}` : top; if (deep && cfg.hidden.has(key)) return; const n = cfg.tool.get(key) ?? tool; if (o.t.n || o.beams.length) for (const x of build(path, id, n, cfg.ranges.get(top))) meshes.push({ ...x, matrix: m });
    for (const c of o.kids) walk(c.path && docs.has(c.path) ? c.path : path, c.id, mul(m, c.m), deep + 1, top, n);
  };
  const S = doc.unit === 1 ? ONE : [doc.unit, 0, 0, 0, 0, doc.unit, 0, 0, 0, 0, doc.unit, 0, 0, 0, 0, 1]; for (const i of doc.items) walk(i.path && docs.has(i.path) ? i.path : main, i.id, mul(S, i.m), 0, i.id, 0);
  if (!meshes.length && !doc.items.length) for (const id of doc.parts.keys()) walk(main, id, S, 0, id, 0); if (!meshes.length) throw new Error([...docs.values()].some(d => d.implicit) ? 'This model is described by formulas, which cannot be drawn yet.' : 'This project has no model in it.');
  const e = extent(meshes), title = doc.meta.get('Title'); return { view: { kind: 'mesh', up: 'z', meshes }, facts: { Title: title && title.length < 90 ? title : undefined, Triangles: count(meshes), Size: mm(e.size), Objects: doc.items.length > 1 ? doc.items.length : undefined, Plates: cfg.plates > 1 ? cfg.plates : undefined, Colours: cfg.colours.length > 1 ? cfg.colours.length : undefined, Printer: cfg.by || undefined, Designer: doc.meta.get('Designer')?.slice(0, 80) || undefined, Note: [...docs.values()].some(d => d.implicit) ? 'Shapes described by formulas are not drawn' : undefined } };
}
const tint = (c: RGBA | null): Partial<Mesh> => c ? { color: [c[0], c[1], c[2]], opacity: c[3] < 1 && c[3] > 0 ? c[3] : undefined } : {};

/** Struts between points, as thin tubes. */
function lattice(v: Float32Array, V: number, beams: number[]): Shape | null {
  const N = Math.min(beams.length / 4, 400000), seg = N > 60000 ? 4 : N > 12000 ? 6 : 10, p = new Floats(N * seg * 6), ix = new Ints(N * seg * 6), turnBy = Math.PI * 2 / seg;
  for (let i = 0; i < N; i++) {
    const [a, b, r0, r1] = beams.slice(i * 4, i * 4 + 4); if (!(a < V && b < V && r0 > 0)) continue; const A = [v[a * 3], v[a * 3 + 1], v[a * 3 + 2]], d = [v[b * 3] - A[0], v[b * 3 + 1] - A[1], v[b * 3 + 2] - A[2]], l = Math.hypot(d[0], d[1], d[2]); if (!l) continue; for (let k = 0; k < 3; k++) d[k] /= l;
    const h = Math.abs(d[2]) < .9 ? [0, 0, 1] : [1, 0, 0], x = [d[1] * h[2] - d[2] * h[1], d[2] * h[0] - d[0] * h[2], d[0] * h[1] - d[1] * h[0]], n = Math.hypot(x[0], x[1], x[2]); for (let k = 0; k < 3; k++) x[k] /= n; const y = [d[1] * x[2] - d[2] * x[1], d[2] * x[0] - d[0] * x[2], d[0] * x[1] - d[1] * x[0]], o = p.n / 3;
    for (let j = 0; j < seg * 2; j++) { const r = j < seg ? r0 : r1, f = j < seg ? 0 : l, c = Math.cos(j * turnBy) * r, q = Math.sin(j * turnBy) * r; p.add(A[0] + d[0] * f + x[0] * c + y[0] * q, A[1] + d[1] * f + x[1] * c + y[1] * q, A[2] + d[2] * f + x[2] * c + y[2] * q); } for (let j = 0; j < seg; j++) { const k = (j + 1) % seg; ix.add(o + j, o + k, o + j + seg); ix.add(o + k, o + k + seg, o + j + seg); }
  }
  return p.n ? { positions: p.done(), indices: ix.done() } : null;
}

/* AMF */
export async function amf(b: Bytes): Promise<Opened> {
  if (b[0] === 0x50 && b[1] === 0x4b) { const z = new Zip(b), e = z.list().find(x => /\.amf$/i.test(x.path)) ?? z.list().find(x => !x.dir); if (!e) throw new Error('This file is empty.'); b = await z.read(e.path); }
  interface Vol { t: Ints; mat: string; c: number[] | null; tc: Map<number, number[]> } interface Ob { v: Floats; vc: Map<number, number[]>; vols: Vol[]; c: number[] | null } interface Put { id: string; n: Record<string, number> }
  const obs = new Map<string, Ob>(), mats = new Map<string, number[]>(), groups = new Map<string, Put[]>(); let unit = 1, o: Ob | null = null, vol: Vol | null = null, mat = '', group: Put[] | null = null, put: Put | null = null, inV = false, inT = false; const n: Record<string, number> = {}; let title = '', key = '';
  sax(decodeText(b), (tag, a) => {
    if (tag === 'amf') { const u = (a('unit') ?? 'millimeter').toLowerCase(); unit = UNIT[u] ?? 1; } else if (tag === 'object') obs.set(a('id') ?? '', o = { v: new Floats(), vc: new Map(), vols: [], c: null }); else if (tag === 'volume' && o) o.vols.push(vol = { t: new Ints(), mat: a('materialid') ?? '', c: null, tc: new Map() }); else if (tag === 'vertex') inV = true; else if (tag === 'triangle') inT = true; else if (tag === 'color') { n.r = n.g = n.b = 0; n.a = 1; } else if (tag === 'material') mat = a('id') ?? ''; else if (tag === 'constellation') groups.set(a('id') ?? '', group = []); else if (tag === 'instance' && group) group.push(put = { id: a('objectid') ?? '', n: {} }); else if (tag === 'metadata') key = a('type') ?? '';
  }, (tag, text) => {
    if (put && /^(delta[xyz]|r[xyz])$/.test(tag)) put.n[tag] = +text; else if (tag.length <= 2) n[tag] = +text;
    if (tag === 'coordinates' && o) o.v.add(n.x, n.y, n.z); else if (tag === 'triangle' && vol) { vol.t.add(n.v1, n.v2, n.v3); inT = false; } else if (tag === 'vertex') inV = false; else if (tag === 'volume') vol = null; else if (tag === 'object') o = null; else if (tag === 'instance') put = null; else if (tag === 'constellation') group = null; else if (tag === 'material') mat = '';
    else if (tag === 'color') { const c = [n.r, n.g, n.b, n.a].map(x => Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 1); if (inT && vol) vol.tc.set(vol.t.n / 3, c); else if (inV && o) o.vc.set(o.v.n / 3 - 1, c); else if (vol) vol.c = c; else if (o) o.c = c; else if (mat) mats.set(mat, c); } else if (tag === 'metadata') { if (key === 'name' && !title && !o) title = text.trim(); key = ''; }
  });
  const made = new Map<string, Mesh[]>(); for (const [id, x] of obs) {
    const pos = x.v.done(), V = pos.length / 3; made.set(id, x.vols.filter(q => q.t.n).map(q => {
      const c = q.c ?? mats.get(q.mat) ?? x.c, look: Partial<Mesh> = c ? { color: [c[0], c[1], c[2]], opacity: c[3] < 1 && c[3] > 0 ? c[3] : undefined } : {}; if (!q.tc.size && !x.vc.size) return { positions: pos, indices: q.t.done(), ...look };
      const p = new Floats(), k = new Floats(), clay = c ?? [.78, .78, .79]; for (let i = 0; i < q.t.n; i += 3) { if (q.t.a[i] >= V || q.t.a[i + 1] >= V || q.t.a[i + 2] >= V) continue; for (let j = 0; j < 3; j++) { const a = q.t.a[i + j], h = q.tc.get(i / 3) ?? x.vc.get(a) ?? clay; p.add(pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]); k.add(h[0], h[1], h[2]); } } return { positions: p.done(), colors: k.done(), opacity: look.opacity };
    }));
  }
  const S: Mat = [unit, 0, 0, 0, 0, unit, 0, 0, 0, 0, unit, 0, 0, 0, 0, 1], meshes: Mesh[] = [], place = (id: string, m: Mat, deep: number) => { if (deep > 10 || meshes.length > 50000) return; for (const x of made.get(id) ?? []) meshes.push({ ...x, matrix: m }); for (const p of groups.get(id) ?? []) place(p.id, mul(m, turn(p.n)), deep + 1); };
  const inside = new Set([...groups.values()].flat().map(p => p.id)); for (const id of [...groups.keys(), ...obs.keys()]) if (!inside.has(id)) place(id, S, 0); if (!meshes.length) throw new Error('This file has no model in it.');
  return { view: { kind: 'mesh', up: 'z', meshes }, facts: { Title: title || undefined, Triangles: count(meshes), Size: mm(extent(meshes).size) } };
}
const turn = (n: Record<string, number>): Mat => { const r = (v = 0) => v * Math.PI / 180, [a, b, c] = [r(n.rx), r(n.ry), r(n.rz)], X = [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1], Y = [Math.cos(b), 0, -Math.sin(b), 0, 0, 1, 0, 0, Math.sin(b), 0, Math.cos(b), 0, 0, 0, 0, 1], Z = [Math.cos(c), Math.sin(c), 0, 0, -Math.sin(c), Math.cos(c), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; return mul([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, n.deltax || 0, n.deltay || 0, n.deltaz || 0, 1], mul(Z, mul(Y, X))); };
