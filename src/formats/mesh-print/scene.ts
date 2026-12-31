import { Xml, decodeText, inflate } from '../../core/bytes.ts';
import type { Bitmap, Bytes, Input, Mesh, Opened } from '../../core/types.ts';
import { Floats, ONE, Scan, apply, ball, box, count, grow, lathe, move, mul, picture, polygon, spin, tube, type Mat, type Shape } from './geo.ts';

/** One node of a scene, whichever of the four spellings it came in. */
interface Node { type: string; f: Record<string, Val>; kids: Node[]; as?: string }
type Val = number[] | string | string[] | boolean | { is: string };
interface Proto { fields: Map<string, Val | Node[]>; body: Node[] }

/* Reading the curly spelling: VRML 1, VRML 97, X3D classic, Open Inventor */
function classic(b: Bytes): Node {
  const s = new Scan(b), names = new Map<string, Node>(), protos = new Map<string, Proto>(); let budget = 4e6;
  const skip = () => { for (;;) { s.space(); if (b[s.p] === 44) s.p++; else return b[s.p]; } };
  const id = () => { skip(); const st = s.p; let p = st; for (; p < b.length; p++) { const c = b[p]; if (c <= 32 || c === 44 || c === 91 || c === 93 || c === 123 || c === 125 || c === 34 || c === 35 || c === 40 || c === 41 || c === 124) break; } s.p = p; let o = ''; for (let i = st; i < Math.min(p, st + 200); i++) o += String.fromCharCode(b[i]); if (p === st) s.p++; if (--budget < 0) throw new Error('This scene is too tangled to read.'); return o; };
  const str = () => { let p = ++s.p, plain = true; while (p < b.length && b[p] !== 34) { if (b[p] === 92) { p++; plain = false; } p++; } const t = decodeText(b.subarray(s.p, p)); s.p = p + 1; return plain ? t : t.replace(/\\(.)/gs, '$1'); };
  const digit = (c: number) => c >= 48 && c <= 57 || c === 45 || c === 43 || c === 46;
  const nums = (out: number[], shut: boolean) => { for (;;) { const c = skip(); if (!digit(c)) { if (shut && c !== 93 && c !== undefined) { s.p++; while (b[s.p] > 32 && b[s.p] !== 93) s.p++; continue; } return out; } if (c === 48 && (b[s.p + 1] | 32) === 120) { const w = id(); out.push(parseInt(w, 16)); } else out.push(s.num()); } };
  const value = (deep: number): Val | Node[] => {
    const c = skip(); if (digit(c)) return nums([], false); if (c === 34) return str();
    if (c === 91) { s.p++; const d = skip(); if (d === 93) { s.p++; return []; } if (digit(d)) { const o = nums([], true); s.p++; return o; } if (d === 34) { const o: string[] = []; while (skip() === 34) o.push(str()); if (b[s.p] === 93) s.p++; return o; } const o: Node[] = [], w: string[] = []; while (!s.end && skip() !== 93) { const n = item(deep); if (typeof n === 'string') w.push(n); else if (n) o.push(n); } s.p++; return o.length ? o : w; }
    if (c === 40) { const st = s.p; while (!s.end && b[s.p] !== 41) s.p++; return decodeText(b.subarray(st + 1, s.p++)).split('|').map(x => x.trim()); }
    const n = item(deep); if (typeof n === 'string') { if (n === 'IS') return { is: id() }; return n === 'TRUE' || n === 'true' ? true : n === 'FALSE' || n === 'false' ? false : n; } return n ? [n] : [];
  };
  /** A node, or a bare word when no brace follows. */
  const item = (deep: number): Node | string | null => {
    let w = id(), def = ''; if (deep > 200) throw new Error('This scene is too tangled to read.'); if (w === 'NULL') return null; if (w === 'USE') return names.get(id()) ?? null; if (w === 'DEF') { def = id(); w = id(); }
    if (w === 'PROTO' || w === 'EXTERNPROTO') { proto(w === 'EXTERNPROTO', deep); return null; } if (w === 'ROUTE') { id(); id(); id(); return null; }
    if (skip() !== 123) return w; s.p++; const n: Node = { type: w.replace(/^So(?=[A-Z])/, ''), f: {}, kids: [] }; if (def) names.set(def, n); body(n, deep + 1); const p = protos.get(w); if (!p) return n; const made = instance(p, n); if (def && made) names.set(def, made); return made;
  };
  const DECL = /^(eventIn|eventOut|field|exposedField|inputOnly|outputOnly|initializeOnly|inputOutput)$/;
  const body = (n: Node, deep: number) => {
    while (!s.end) {
      const c = skip(); if (c === 125) { s.p++; return; } if (c === undefined) return; const at = s.p, w = id();
      if (w === 'DEF' || w === 'USE' || w === 'PROTO' || w === 'EXTERNPROTO' || w === 'ROUTE' || skip() === 123) { s.p = at; const k = item(deep); if (k && typeof k !== 'string') n.kids.push(k); continue; }
      if (DECL.test(w)) { id(); const f = id(), at2 = s.p; if (/^(field|exposedField|initializeOnly|inputOutput)$/.test(w)) put(n, f, value(deep)); else if (id() === 'IS') id(); else s.p = at2; continue; }
      if (w === 'fields' && skip() === 91) { while (!s.end && b[s.p] !== 93) s.p++; s.p++; continue; } put(n, w, value(deep));
    }
  };
  const proto = (far: boolean, deep: number) => {
    const name = id(), p: Proto = { fields: new Map(), body: [] }; if (skip() !== 91) return; s.p++; while (!s.end && skip() !== 93) { const w = id(); id(); const f = id(); if (!far && /^(field|exposedField|initializeOnly|inputOutput)$/.test(w)) p.fields.set(f, value(deep)); } s.p++;
    if (far) { value(deep); return; } if (skip() !== 123) return; s.p++; const n: Node = { type: '', f: {}, kids: [] }; body(n, deep + 1); p.body = n.kids; protos.set(name, p);
  };
  const root: Node = { type: 'Group', f: {}, kids: [] }; while (!s.end && skip() !== undefined) { if (b[s.p] === 125 || b[s.p] === 93) { s.p++; continue; } const w = s.p, n = item(0); if (n && typeof n !== 'string') root.kids.push(n); if (typeof n === 'string' && /^(PROFILE|COMPONENT|META|UNIT|IMPORT|EXPORT)$/.test(n)) s.next(); if (s.p === w) s.p++; } return root;
}
const put = (n: Node, k: string, v: Val | Node[]) => { if (Array.isArray(v) && typeof v[0] === 'object') for (const c of v as Node[]) n.kids.push(k === 'children' ? c : { ...c, as: k }); else n.f[k] = v as Val; };
/** A copy of a prototype's body with the caller's values in place. */
function instance(p: Proto, n: Node): Node | null {
  let left = 200000; const val = (k: string): Val | Node[] | undefined => { const own = n.kids.filter(c => c.as === k); return own.length ? own : n.f[k] ?? p.fields.get(k); };
  const copy = (x: Node): Node => { if (--left < 0) throw new Error('This scene is too large to read.'); const o: Node = { type: x.type, f: {}, kids: x.kids.map(copy), as: x.as }; for (const k in x.f) { const v = x.f[k]; if (typeof v === 'object' && !Array.isArray(v)) { const q = val(v.is); if (q !== undefined) put(o, k, q); } else o.f[k] = v; } return o; };
  const l = p.body.map(copy); return l[0] ?? null;
}

/* Reading the XML spelling */
function fromXml(text: string): Node {
  const names = new Map<string, Node>(), protos = new Map<string, Proto>(); let left = 3e6;
  const conv = (x: Xml, deep: number): Node | null => {
    if (deep > 300 || --left < 0) throw new Error('This scene is too tangled to read.'); if (x.attr.USE) return names.get(x.attr.USE) ?? null; const type = x.tag.slice(x.tag.indexOf(':') + 1);
    if (type === 'ProtoDeclare') { const p: Proto = { fields: new Map(), body: [] }; for (const f of x.one('ProtoInterface')?.of('field') ?? []) { const kids = f.nodes.map(k => conv(k, deep + 1)).filter(k => !!k); if (kids.length) p.fields.set(f.attr.name, kids); else if (f.attr.value !== undefined) p.fields.set(f.attr.name, f.attr.value); } p.body = (x.one('ProtoBody')?.nodes ?? []).map(k => conv(k, deep + 1)).filter(k => !!k); protos.set(x.attr.name, p); return null; }
    if (type === 'ProtoInstance') { const n: Node = { type, f: {}, kids: [] }; for (const f of x.of('fieldValue')) { const kids = f.nodes.map(k => conv(k, deep + 1)).filter(k => !!k); if (kids.length) put(n, f.attr.name, kids); else if (f.attr.value !== undefined) n.f[f.attr.name] = f.attr.value; } const p = protos.get(x.attr.name), made = p ? instance(p, n) : null; if (made && x.attr.DEF) names.set(x.attr.DEF, made); return made; }
    if (type === 'IS' || type === 'ROUTE' || type === 'head') return null; const n: Node = { type, f: { ...x.attr }, kids: [], as: x.attr.containerField }; if (x.attr.DEF) names.set(x.attr.DEF, n); for (const c of x.one('IS')?.of('connect') ?? []) n.f[c.attr.nodeField] = { is: c.attr.protoField }; for (const k of x.nodes) { const c = conv(k, deep + 1); if (c) n.kids.push(c); } return n;
  };
  const x = Xml.parse(text).find('X3D'); if (!x) throw new Error('This file does not hold a scene.'); return conv(x, 0) ?? { type: 'Group', f: {}, kids: [] };
}

/* Fields, whatever way they were written */
const nums = (n: Node | undefined, k: string, or: number[] = []): number[] => { const v = n?.f[k]; if (Array.isArray(v)) return typeof v[0] === 'number' ? v as number[] : or; if (typeof v === 'string') { const s = new Scan(new TextEncoder().encode(v.replace(/[,"]/g, ' '))), o: number[] = []; for (;;) { while (s.b[s.p] <= 32) s.p++; if (s.end) break; const q = s.num(); if (q === q) o.push(q); } n!.f[k] = o; return o.length ? o : or; } return or; };
const one = (n: Node | undefined, k: string, or: number) => nums(n, k)[0] ?? or, flag = (n: Node, k: string, or: boolean) => { const v = n.f[k]; return typeof v === 'boolean' ? v : typeof v === 'string' ? v.toLowerCase() === 'true' : or; };
const words = (n: Node | undefined, k: string): string[] => { const v = n?.f[k]; if (typeof v === 'string') return v.includes('"') ? [...v.matchAll(/"([^"]*)"/g)].map(m => m[1]) : [v]; return Array.isArray(v) && typeof v[0] === 'string' ? v as string[] : []; };
const kid = (n: Node | undefined, r: RegExp) => n?.kids.find(k => r.test(k.type));
type V3 = [number, number, number]; const v3 = (n: Node | undefined, k: string, or: V3): V3 => { const v = nums(n, k); return v.length >= 3 ? [v[0], v[1], v[2]] : or; };

const place = (n: Node, scale = 'scale'): Mat => {
  const t = v3(n, 'translation', [0, 0, 0]), c = v3(n, 'center', [0, 0, 0]), r = nums(n, 'rotation', [0, 0, 1, 0]), s = v3(n, scale, [1, 1, 1]), o = nums(n, 'scaleOrientation', [0, 0, 1, 0]); let m = mul(move(t[0] + c[0], t[1] + c[1], t[2] + c[2]), spin(r[0], r[1], r[2], r[3] ?? 0));
  if (s.some(x => x !== 1)) m = mul(mul(mul(m, spin(o[0], o[1], o[2], o[3] ?? 0)), grow(...s)), spin(o[0], o[1], o[2], -(o[3] ?? 0))); return c.some(x => x) ? mul(m, move(-c[0], -c[1], -c[2])) : m;
};

interface Look { color?: V3; opacity?: number; rough?: number; metal?: number; texture?: Bitmap; glow?: V3; uv?: (u: number, v: number) => [number, number] }
type Binding = (face: number, corner: number, point: number) => number;
const binding = (perVertex: boolean, indices: number[]): Binding => perVertex
  ? (_face, corner, point) => indices.length ? indices[corner] : point
  : face => indices.length ? indices[face] : face;

/** Attribute indices refer to the original corners and faces, before triangulation or winding changes. */
function faces(pts: number[], index: number[], look: Look, o: {
  ccw?: boolean; col?: number[]; colAt?: Binding; uvs?: number[]; uvAt?: number[];
  normal?: number[]; normalAt?: Binding; notes?: Set<string>;
}): Mesh | null {
  let normals = o.normal?.length && o.normalAt ? new Floats(Math.min(index.length * 3, 3072)) : undefined;
  const p = new Floats(index.length * 3), c = o.col?.length && o.colAt ? new Floats() : null, wantUv = !!look.texture, t = wantUv ? new Floats() : null, V = Math.floor(pts.length / 3), poly: number[] = []; let f = 0, start = 0, map: ((i: number) => [number, number]) | null = null;
  if (wantUv && !o.uvs?.length) { const lo = [1e99, 1e99, 1e99], hi = [-1e99, -1e99, -1e99]; for (let i = 0; i < pts.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pts[i]); hi[i % 3] = Math.max(hi[i % 3], pts[i]); } const d = hi.map((h, k) => h - lo[k]), [a, b] = [0, 1, 2].sort((x, y) => d[y] - d[x]); map = i => [(pts[i * 3 + a] - lo[a]) / (d[a] || 1), (pts[i * 3 + b] - lo[b]) / (d[a] || 1)]; }
  const shut = (end: number) => {
    // Removing just one bad index would invent an edge and shift the corner attributes.
    if (poly.length !== end - start) o.notes?.add('Damaged faces are left out');
    else if (poly.length > 2) polygon(poly.length, i => { const q = poly[i] * 3; return [pts[q], pts[q + 1], pts[q + 2]]; }, (x, y, z) => {
      for (const i of o.ccw === false ? [x, z, y] : [x, y, z]) {
        const q = poly[i], at = start + i; p.add(pts[q * 3], pts[q * 3 + 1], pts[q * 3 + 2]);
        if (normals) {
          const j = o.normalAt!(f, at, q), k = j * 3, v = o.normal!;
          const length = Number.isInteger(j) && j >= 0 && k + 2 < v.length ? Math.hypot(v[k], v[k + 1], v[k + 2]) : 0;
          if (length > 0 && Number.isFinite(length)) normals.add(v[k] / length, v[k + 1] / length, v[k + 2] / length);
          else { normals = undefined; o.notes?.add('Damaged normals are left out'); }
        }
        if (c) { const k = Math.max(0, o.colAt!(f, at, q) ?? 0) * 3; k + 2 < o.col!.length ? c.add(o.col![k], o.col![k + 1], o.col![k + 2]) : c.add(o.col![0], o.col![1], o.col![2]); }
        if (t) { const w = map ? map(q) : (e => [o.uvs![e * 2] ?? 0, o.uvs![e * 2 + 1] ?? 0] as [number, number])(o.uvAt?.length ? o.uvAt[at] ?? 0 : q), [u, v] = look.uv ? look.uv(w[0], w[1]) : w; t.two(u, 1 - v); }
      }
    }); if (end > start) f++; poly.length = 0;
  };
  for (let i = 0; i < index.length; i++) { const k = index[i]; if (k === -1) { shut(i); start = i + 1; } else if (Number.isInteger(k) && k >= 0 && k < V) poly.push(k); } shut(index.length);
  return p.n ? { positions: p.done(), normals: normals?.done(), colors: c?.done(), uvs: t?.done(), color: c ? undefined : look.color, opacity: look.opacity, rough: look.rough, metal: look.metal, texture: look.texture } : null;
}
const wire = (pts: number[], index: number[], look: Look, col?: number[], colAt?: (line: number, corner: number, pt: number) => number): Mesh | null => { const p = new Floats(), c = col?.length && colAt ? new Floats() : null, V = pts.length / 3; let last = -1, line = 0; for (let i = 0; i < index.length; i++) { const k = index[i]; if (k < 0 || k >= V) { last = -1; line++; continue; } if (last >= 0) for (const j of [last, i]) { const q = index[j] * 3; p.add(pts[q], pts[q + 1], pts[q + 2]); if (c) { const e = Math.max(0, colAt!(line, j, index[j])) * 3; c.add(col![e] ?? 1, col![e + 1] ?? 1, col![e + 2] ?? 1); } } last = i; } return p.n ? { positions: p.done(), colors: c?.done(), color: c ? undefined : look.glow ?? look.color, mode: 'lines', size: 1.5 } : null; };
const solidOf = (s: Shape, look: Look): Mesh => { const uvs = look.texture && s.uvs ? s.uvs.slice() : undefined; if (uvs && look.uv) for (let i = 0; i < uvs.length; i += 2) { const [u, v] = look.uv(uvs[i], 1 - uvs[i + 1]); uvs[i] = u; uvs[i + 1] = 1 - v; } return { positions: s.positions, indices: s.indices, uvs, color: look.color, opacity: look.opacity, rough: look.rough, metal: look.metal, texture: uvs ? look.texture : undefined }; };
/** Six faces, each with the whole picture. */
const crate = (x: number, y: number, z: number): Shape => { const b = box(x, y, z), positions = new Float32Array(108), uvs = new Float32Array(72), n = [2, 2, 1, 1, 0, 0]; for (let i = 0; i < 36; i++) { const v = b.indices[i] * 3, f = i / 6 | 0, P = [b.positions[v], b.positions[v + 1], b.positions[v + 2]], u = [P[0] / x, P[1] / y, P[2] / z], s = f & 1 ? 1 : -1; positions.set(P, i * 3); const a = n[f] === 2 ? [u[0] * s, u[1]] : n[f] === 1 ? [u[0], -u[2] * s] : [-u[2] * s, u[1]]; uvs[i * 2] = a[0] + .5; uvs[i * 2 + 1] = .5 - a[1]; } return { positions, uvs, indices: Uint32Array.from({ length: 36 }, (_, i) => i) }; };

function extrusion(n: Node, look: Look): Mesh | null {
  const cross = nums(n, 'crossSection', [1, 1, 1, -1, -1, -1, -1, 1, 1, 1]), spine = nums(n, 'spine', [0, 0, 0, 0, 1, 0]), sc = nums(n, 'scale', [1, 1]), ro = nums(n, 'orientation', [0, 0, 1, 0]), M = cross.length / 2 | 0, N = spine.length / 3 | 0; if (N < 2 || M < 2 || N * M > 4e6) return null;
  const P = (i: number) => [spine[i * 3], spine[i * 3 + 1], spine[i * 3 + 2]], sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cr = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a: number[]) => Math.hypot(a[0], a[1], a[2]), unit = (a: number[]) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const loop = len(sub(P(0), P(N - 1))) < 1e-6, ys: number[][] = [], zs: (number[] | null)[] = [];
  for (let i = 0; i < N; i++) { const a = i ? P(i - 1) : loop ? P(N - 2) : P(0), b = i < N - 1 ? P(i + 1) : loop ? P(1) : P(N - 1); ys.push(unit(sub(b, a))); const z = i > 0 && i < N - 1 || loop ? cr(sub(b, P(i)), sub(a, P(i))) : null; zs.push(z && len(z) > 1e-9 ? unit(z) : null); }
  const first = zs.find(z => z); if (!first) { const y = ys[0], up = [0, 1, 0], ax = cr(up, y), m = len(ax) > 1e-9 ? spin(ax[0], ax[1], ax[2], Math.acos(Math.max(-1, Math.min(1, dot(up, y))))) : dot(up, y) < 0 ? spin(1, 0, 0, Math.PI) : ONE; zs.fill(apply(m, 0, 0, 1)); } else { let last = first; for (let i = 0; i < N; i++) { let z = zs[i] ?? last; if (dot(z, last) < 0) z = z.map(x => -x); zs[i] = last = z; } }
  const pts: number[] = [], uvs: number[] = []; for (let i = 0; i < N; i++) { const y = ys[i], z = zs[i]!, x = unit(cr(y, z)), s = Math.min(i, (sc.length >> 1) - 1) * 2, r = Math.min(i, (ro.length >> 2) - 1) * 4, q = spin(ro[r], ro[r + 1], ro[r + 2], ro[r + 3]), c = P(i); for (let j = 0; j < M; j++) { const [a, b, d] = apply(q, cross[j * 2] * sc[s], 0, cross[j * 2 + 1] * sc[s + 1]); for (let k = 0; k < 3; k++) pts.push(c[k] + x[k] * a + y[k] * b + z[k] * d); uvs.push(j / (M - 1), i / (N - 1)); } }
  const ix: number[] = []; for (let i = 0; i + 1 < N; i++) for (let j = 0; j + 1 < M; j++) { const a = i * M + j; ix.push(a, a + 1, a + M + 1, a + M, -1); } const ring = cross[0] === cross[M * 2 - 2] && cross[1] === cross[M * 2 - 1] ? M - 1 : M;
  if (flag(n, 'beginCap', true)) { for (let j = ring - 1; j >= 0; j--) ix.push(j); ix.push(-1); } if (flag(n, 'endCap', true)) { for (let j = 0; j < ring; j++) ix.push((N - 1) * M + j); ix.push(-1); } return faces(pts, ix, look, { uvs, ccw: flag(n, 'ccw', true) });
}

const LINES = /LineSet$|^(Polyline2D|Circle2D|Arc2D)$/;
function geometry(n: Node, look: Look, notes: Set<string>): (Mesh | null)[] {
  const pts = nums(kid(n, /^Coordinate(Double)?$/), 'point'), V = pts.length / 3, col = kid(n, /^Color(RGBA)?$/), wide = col?.type === 'ColorRGBA', raw = nums(col, 'color'), cv = wide ? raw.filter((_, i) => i % 4 < 3) : raw, ci = nums(n, 'colorIndex'), per = flag(n, 'colorPerVertex', true), uvs = nums(kid(n, /^TextureCoordinate$/), 'point'), ccw = flag(n, 'ccw', true), seq = n.type === 'IndexedFaceSet' ? [] : Array.from({ length: Math.min(V, 5e6) }, (_, i) => i);
  const tris = (ix: number[]) => { const o: number[] = []; for (let i = 0; i + 2 < ix.length; i += 3) o.push(ix[i], ix[i + 1], ix[i + 2], -1); return [faces(pts, o, look, { ccw, col: cv, colAt: (_f, _c, p) => p, uvs })]; }, strip = (ix: number[], sizes: number[] | null, fan: boolean) => { const o: number[] = [], runs: number[][] = []; if (sizes) { let a = 0; for (const s of sizes) { runs.push(ix.slice(a, a + s)); a += s; } } else { let r: number[] = []; for (const i of ix) if (i < 0) { runs.push(r); r = []; } else r.push(i); runs.push(r); } for (const r of runs) for (let i = 2; i < r.length; i++) fan ? o.push(r[0], r[i - 1], r[i]) : i & 1 ? o.push(r[i - 1], r[i - 2], r[i]) : o.push(r[i - 2], r[i - 1], r[i]); return tris(o); };
  switch (n.type) {
    case 'Box': { const s = v3(n, 'size', [2, 2, 2]); return [solidOf(crate(...s), look)]; }
    case 'Sphere': return [solidOf(ball(one(n, 'radius', 1)), look)];
    case 'Cylinder': case 'Cone': { const r = one(n, n.type === 'Cone' ? 'bottomRadius' : 'radius', 1), h = one(n, 'height', 2), top = n.type === 'Cone' ? one(n, 'topRadius', 0) : r, side = flag(n, 'side', true), low = flag(n, 'bottom', true), up = flag(n, 'top', true) && top > 0; return [...side ? [solidOf(lathe([[r, -h / 2], [top, h / 2]]), look)] : [], ...low || up ? [solidOf(tube(r, top, h, low, up, false), look)] : []]; }
    case 'IndexedFaceSet': {
      const ix = nums(n, 'coordIndex'), normal = nums(kid(n, /^Normal$/), 'vector');
      let normalAt: Binding | undefined;
      if (normal.length) {
        const ni = nums(n, 'normalIndex'), perVertex = flag(n, 'normalPerVertex', true);
        if (perVertex && ni.length && ix.some((k, i) => k === -1 && ni[i] !== -1)) notes.add('Damaged normals are left out');
        else normalAt = binding(perVertex, ni);
      }
      return [faces(pts, ix, look, { ccw, col: cv, colAt: binding(per, ci), uvs, uvAt: nums(n, 'texCoordIndex'), normal, normalAt, notes })];
    }
    case 'IndexedTriangleSet': return tris(nums(n, 'index')); case 'TriangleSet': return tris(seq); case 'IndexedTriangleStripSet': return strip(nums(n, 'index'), null, false); case 'IndexedTriangleFanSet': return strip(nums(n, 'index'), null, true); case 'TriangleStripSet': return strip(seq, nums(n, 'stripCount'), false); case 'TriangleFanSet': return strip(seq, nums(n, 'fanCount'), true);
    case 'QuadSet': case 'IndexedQuadSet': { const ix = n.type === 'QuadSet' ? seq : nums(n, 'index'), o: number[] = []; for (let i = 0; i + 3 < ix.length; i += 4) o.push(ix[i], ix[i + 1], ix[i + 2], ix[i + 3], -1); return [faces(pts, o, look, { ccw, col: cv, colAt: (_f, _c, p) => p, uvs })]; }
    case 'IndexedLineSet': return [wire(pts, nums(n, 'coordIndex'), look, cv, per ? ci.length ? (_l, c) => ci[c] ?? 0 : (_l, _c, p) => p : ci.length ? l => ci[l] ?? 0 : l => l)];
    case 'LineSet': { const o: number[] = []; let a = 0; for (const c of nums(n, 'vertexCount')) { for (let i = 0; i < c && a < V; i++) o.push(a++); o.push(-1); } return [wire(pts, o, look, cv, (_l, _c, p) => p)]; }
    case 'PointSet': return [{ positions: Float32Array.from(pts), colors: cv.length >= pts.length && pts.length ? Float32Array.from(cv.slice(0, pts.length)) : undefined, color: look.glow ?? look.color, mode: 'points', size: V < 2000 ? 4 : undefined }];
    case 'ElevationGrid': {
      const X = one(n, 'xDimension', 0), Z = one(n, 'zDimension', 0), dx = one(n, 'xSpacing', 1), dz = one(n, 'zSpacing', 1), h = nums(n, 'height'), p: number[] = [], t: number[] = [], ix: number[] = []; if (!(X > 1 && Z > 1) || X * Z > Math.max(16, h.length)) return [];
      for (let j = 0; j < Z; j++) for (let i = 0; i < X; i++) { p.push(i * dx, h[j * X + i] ?? 0, j * dz); t.push(i / (X - 1), j / (Z - 1)); } for (let j = 0; j + 1 < Z; j++) for (let i = 0; i + 1 < X; i++) { const a = j * X + i; ix.push(a, a + X, a + X + 1, a + 1, -1); } return [faces(p, ix, look, { ccw, col: cv, colAt: per ? (_f, _c, q) => q : f => f, uvs: uvs.length ? uvs : t })];
    }
    case 'Extrusion': return [extrusion(n, look)];
    case 'Rectangle2D': { const s = nums(n, 'size', [2, 2]), [a, b] = [s[0] / 2, s[1] / 2]; return [faces([-a, -b, 0, a, -b, 0, a, b, 0, -a, b, 0], [0, 1, 2, 3, -1], look, {})]; }
    case 'Disk2D': { const r = one(n, 'outerRadius', 1), q = one(n, 'innerRadius', 0), p: number[] = [], ix: number[] = []; for (let i = 0; i < 64; i++) { const a = i / 32 * Math.PI, c = Math.cos(a), s = Math.sin(a); p.push(q * c, q * s, 0, r * c, r * s, 0); const j = (i + 1) % 64; ix.push(i * 2, i * 2 + 1, j * 2 + 1, -1, i * 2, j * 2 + 1, j * 2, -1); } return [faces(p, ix, look, {})]; }
    case 'Circle2D': case 'Arc2D': { const r = one(n, 'radius', 1), a0 = one(n, 'startAngle', 0), a1 = n.type === 'Circle2D' ? Math.PI * 2 : one(n, 'endAngle', Math.PI / 2), p: number[] = []; for (let i = 0; i <= 64; i++) { const a = a0 + (a1 - a0) * i / 64; p.push(r * Math.cos(a), r * Math.sin(a), 0); } return [wire(p, Array.from({ length: 65 }, (_, i) => i), look)]; }
    case 'Polyline2D': case 'TriangleSet2D': { const l = nums(n, n.type === 'Polyline2D' ? 'lineSegments' : 'vertices'), p: number[] = []; for (let i = 0; i + 1 < l.length; i += 2) p.push(l[i], l[i + 1], 0); if (n.type === 'Polyline2D') return [wire(p, p.map((_, i) => i).slice(0, p.length / 3), look)]; const o: number[] = []; for (let i = 0; i + 2 < p.length / 3; i += 3) o.push(i, i + 1, i + 2, -1); return [faces(p, o, look, {})]; }
  }
  return [];
}

function pixels(v: number[]): Bitmap | undefined { const [w, h, k] = v; if (!(w > 0 && h > 0 && k > 0 && k < 5) || w * h > v.length) return undefined; const rgba = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = v[3 + (h - 1 - y) * w + x], o = (y * w + x) * 4; if (k < 3) { const g = k === 1 ? c : c >> 8; rgba[o] = rgba[o + 1] = rgba[o + 2] = g; rgba[o + 3] = k === 1 ? 255 : c; } else { rgba[o] = c >> (k - 1) * 8; rgba[o + 1] = c >> (k - 2) * 8; rgba[o + 2] = c >> (k - 3) * 8; rgba[o + 3] = k === 4 ? c : 255; } } return { w, h, rgba }; }
const uvMove = (n: Node | undefined, scale = 'scale') => { if (!n) return undefined; const t = nums(n, 'translation', [0, 0]), s = nums(n, scale, [1, 1]), c = nums(n, 'center', [0, 0]), r = one(n, 'rotation', 0), C = Math.cos(r), S = Math.sin(r); return (u: number, v: number): [number, number] => { u += t[0] - c[0]; v += t[1] - c[1]; const x = u * C - v * S, y = u * S + v * C; return [x * s[0] + c[0], y * s[1] + c[1]]; }; };

export async function scene(input: Input, kind: 'text' | 'xml', old: boolean): Promise<Opened> {
  const meshes: Mesh[] = [], cache = new Map<string, Bitmap | undefined>(), lost = new Set<string>(), notes = new Set<string>(); let text = 0, left = 400000, files = 0;
  const load = async (b: Bytes) => { if (b[0] === 0x1f && b[1] === 0x8b) b = await inflate(b, 'gzip', 1 << 29); return /^\s*(\ufeff)?<(\?xml|!DOCTYPE X3D|X3D)/i.test(decodeText(b.subarray(0, 300))) ? fromXml(decodeText(b)) : classic(b); };
  const near = async (url: string[]) => { for (const u of url) { const p = u.replace(/\\/g, '/').replace(/^\.\//, ''); for (const q of new Set([p, p.split('/').pop()!])) { if (!q || /^[a-z]+:/i.test(q)) continue; const b = await input.sibling(q).catch(() => null); if (b?.length) return b; } } if (url[0]) lost.add(url[0].split('/').pop()!); return null; };
  const image = async (url: string[]) => { const k = url.join(); if (!cache.has(k)) { const d = url.find(u => /^data:image\/\w+;base64,/.test(u)), b = d ? Uint8Array.from(atob(d.slice(d.indexOf(',') + 1)), c => c.charCodeAt(0)) : await near(url); cache.set(k, b ? picture(b, url[0]) : undefined); } return cache.get(k); };
  const add = (l: (Mesh | null)[], m: Mat) => { for (const x of l) if (x && x.positions.length) meshes.push({ ...x, matrix: m }); };
  const tone = (d: V3, e: V3): V3 => Math.max(...d) < .03 && Math.max(...e) > .03 ? e : d;

  // A part that holds itself, which only a damaged file has, is drawn once.
  const busy = new Set<Node>(); const walk = async (n: Node, m: Mat, deep: number): Promise<void> => { if (busy.has(n)) return; busy.add(n); try { await visit(n, m, deep); } finally { busy.delete(n); } };
  const visit = async (n: Node, m: Mat, deep: number): Promise<void> => {
    if (deep > 200 || --left < 0) return;
    if (n.type === 'Shape') {
      const ap = kid(n, /^Appearance$/), mt = kid(ap, /^(Material|TwoSidedMaterial|UnlitMaterial|PhysicalMaterial)$/), look: Look = {}, geo = n.kids.find(k => k !== ap && !/^(Appearance|Metadata\w+)$/.test(k.type)); if (!geo) return; if (geo.type === 'Text') { text++; return; }
      if (mt) { const e = v3(mt, 'emissiveColor', [0, 0, 0]); look.color = mt.type === 'PhysicalMaterial' ? v3(mt, 'baseColor', [1, 1, 1]) : mt.type === 'UnlitMaterial' ? v3(mt, 'emissiveColor', [1, 1, 1]) : tone(v3(mt, 'diffuseColor', [.8, .8, .8]), e); if (Math.max(...e) > 0) look.glow = e; const o = 1 - one(mt, 'transparency', 0); if (o < 1 && (o > 0 || !LINES.test(geo.type))) { if (o <= .01) return; look.opacity = o; } if (mt.type === 'PhysicalMaterial') { look.rough = one(mt, 'roughness', 1); look.metal = one(mt, 'metallic', 1); } else look.rough = Math.max(.15, .75 - one(mt, 'shininess', .2) * .6); }
      const tx = kid(ap, /Texture$/), src = tx?.type === 'MultiTexture' ? tx.kids[0] : tx; if (src?.type === 'ImageTexture') look.texture = await image(words(src, 'url')); else if (src?.type === 'PixelTexture') look.texture = pixels(nums(src, 'image')); if (look.texture) { look.uv = uvMove(kid(ap, /^TextureTransform$/)); if (mt && Math.max(...look.color!) < .03) look.color = [1, 1, 1]; }
      return add(geometry(geo, look, notes), m);
    }
    if (n.type === 'Inline') { if (++files > 200 || deep > 60) return; const b = await near(words(n, 'url')); if (b) await walk(await load(b), m, deep + 40); return; }
    const kids = n.kids.filter(k => k.as !== 'proxy'); if (/^(Transform|CADPart|HAnimJoint|HAnimSite|HAnimHumanoid|EspduTransform)$/.test(n.type)) m = mul(m, place(n)); if (n.type === 'HAnimHumanoid') { for (const k of kids) if (k.as === 'skeleton' || k.as === undefined && k.type === 'HAnimJoint') await walk(k, m, deep + 1); return; }
    if (n.type === 'Switch') { const w = one(n, 'whichChoice', -1); if (kids[w]) await walk(kids[w], m, deep + 1); return; } if (n.type === 'LOD') { if (kids[0]) await walk(kids[0], m, deep + 1); return; }
    if (!/^(Script|Appearance|Material|Metadata\w*|\w*Sensor|\w*Interpolator|Background|Viewpoint)$/.test(n.type)) for (const k of kids) await walk(k, m, deep + 1);
  };

  /* The older language is a list of orders: each node changes what the next ones look like */
  interface State { m: Mat; pts: number[]; mt?: Node; bind: string; tex?: Bitmap; uvs: number[]; uvMove?: Look['uv']; ccw: boolean }
  const run = async (n: Node, s: State, deep: number): Promise<void> => { if (busy.has(n)) return; busy.add(n); try { await draw(n, s, deep); } finally { busy.delete(n); } };
  const draw = async (n: Node, s: State, deep: number): Promise<void> => {
    if (deep > 200 || --left < 0) return; const mt = s.mt, diff = nums(mt, 'diffuseColor', [.8, .8, .8]), glow = nums(mt, 'emissiveColor'), many = diff.length >= 6 || glow.length >= 6 && diff.length < 6, cols = diff.length < 6 && glow.length >= 6 ? glow : diff, o = 1 - one(mt, 'transparency', 0);
    const look = (): Look => ({ color: mt ? tone([diff[0], diff[1], diff[2]], [glow[0] ?? 0, glow[1] ?? 0, glow[2] ?? 0]) : undefined, opacity: o < 1 && o > .01 ? o : undefined, rough: Math.max(.15, .75 - one(mt, 'shininess', .2) * .6), texture: s.tex, uv: s.uvMove, glow: glow.some(x => x > 0) ? [glow[0], glow[1], glow[2]] : undefined });
    const parts = (all: string) => { const w = words(n, 'parts'); return (k: string) => !w.length || w.includes('ALL') || w.includes(all) || w.includes(k); };
    const binder = (mi: number[]) => { if (!many) return {}; const b = s.bind; return { col: cols, colAt: /^PER_FACE_INDEXED|^PER_PART_INDEXED/.test(b) ? (f: number) => mi[f] ?? f : /^PER_(FACE|PART)/.test(b) ? (f: number) => f : /^PER_VERTEX_INDEXED/.test(b) ? (_f: number, c: number, p: number) => mi[c] ?? p : /^PER_VERTEX/.test(b) ? (_f: number, c: number, p: number) => mi.length ? mi[c] : p : (): number => 0 }; };
    const vp = kid(n, /^VertexProperty$/), pts = vp ? nums(vp, 'vertex') : s.pts, first = one(n, 'startIndex', 0), runs = (l: number[]) => { const o: number[] = []; let a = first; for (const c of l) { for (let i = 0; i < c && a < pts.length / 3; i++) o.push(a++); o.push(-1); } return o; };
    switch (n.type) {
      case 'Separator': case 'WWWAnchor': case 'TransformSeparator': case 'Annotation': case 'Selection': { const t = { ...s }; for (const k of n.kids) await run(k, t, deep + 1); return; }
      case 'Switch': { const w = one(n, 'whichChild', -1), l = w === -3 ? n.kids : n.kids[w] ? [n.kids[w]] : []; for (const k of l) await run(k, s, deep + 1); return; } case 'LOD': case 'LevelOfDetail': { if (n.kids[0]) await run(n.kids[0], { ...s }, deep + 1); return; }
      case 'Transform': s.m = mul(s.m, place(n, 'scaleFactor')); return; case 'Translation': s.m = mul(s.m, move(...v3(n, 'translation', [0, 0, 0]))); return; case 'Scale': s.m = mul(s.m, grow(...v3(n, 'scaleFactor', [1, 1, 1]))); return; case 'Rotation': case 'RotationXYZ': { const r = nums(n, 'rotation', [0, 0, 1, 0]); s.m = mul(s.m, spin(r[0], r[1], r[2], r[3] ?? 0)); return; } case 'MatrixTransform': { const x = nums(n, 'matrix'); if (x.length === 16) s.m = mul(s.m, x); return; }
      case 'Coordinate3': s.pts = nums(n, 'point'); return; case 'Material': case 'BaseColor': s.mt = n.type === 'BaseColor' ? { ...n, f: { diffuseColor: n.f.rgb ?? [] } } : n; return; case 'MaterialBinding': s.bind = words(n, 'value')[0] ?? 'OVERALL'; return; case 'ShapeHints': s.ccw = words(n, 'vertexOrdering')[0] !== 'CLOCKWISE'; return;
      case 'Texture2': { const u = words(n, 'filename').filter(Boolean); s.tex = u.length ? await image(u) : pixels(nums(n, 'image')); return; } case 'TextureCoordinate2': s.uvs = nums(n, 'point'); return; case 'Texture2Transform': s.uvMove = uvMove(n, 'scaleFactor'); return;
      case 'Cube': return add([solidOf(crate(one(n, 'width', 2), one(n, 'height', 2), one(n, 'depth', 2)), look())], s.m); case 'Sphere': return add([solidOf(ball(one(n, 'radius', 1)), look())], s.m);
      case 'Cylinder': case 'Cone': { const has = parts('ALL'), cone = n.type === 'Cone', r = one(n, cone ? 'bottomRadius' : 'radius', 1), h = one(n, 'height', 2), top = cone ? 0 : r; return add([...has('SIDES') ? [solidOf(lathe([[r, -h / 2], [top, h / 2]]), look())] : [], solidOf(tube(r, top, h, has('BOTTOM'), !cone && has('TOP'), false), look())], s.m); }
      case 'IndexedFaceSet': case 'IndexedTriangleSet': return add([faces(pts, nums(n, 'coordIndex'), look(), { ccw: s.ccw, uvs: s.uvs, uvAt: nums(n, 'textureCoordIndex'), ...binder(nums(n, 'materialIndex')) })], s.m);
      case 'FaceSet': { const l = nums(n, 'numVertices', [pts.length / 3 - first]); return add([faces(pts, runs(l), look(), { ccw: s.ccw, uvs: s.uvs, ...binder([]) })], s.m); }
      case 'IndexedTriangleStripSet': case 'TriangleStripSet': { const l = n.type === 'TriangleStripSet' ? runs(nums(n, 'numVertices')) : nums(n, 'coordIndex'), out: number[] = []; let a = -1, b = -1, odd = false; for (const c of l) { if (c < 0) { a = b = -1; odd = false; continue; } if (a >= 0) { odd ? out.push(b, a, c, -1) : out.push(a, b, c, -1); odd = !odd; } a = b; b = c; } return add([faces(pts, out, look(), { ccw: s.ccw, uvs: s.uvs })], s.m); }
      case 'QuadMesh': { const R = one(n, 'verticesPerColumn', 1), C = one(n, 'verticesPerRow', 1), out: number[] = []; if (R * C * 3 > pts.length) return; for (let i = 0; i + 1 < R; i++) for (let j = 0; j + 1 < C; j++) { const a = first + i * C + j; out.push(a, a + 1, a + C + 1, a + C, -1); } return add([faces(pts, out, look(), { ccw: s.ccw, uvs: s.uvs, ...binder([]) })], s.m); }
      case 'IndexedLineSet': return add([wire(pts, nums(n, 'coordIndex'), look(), many ? cols : undefined, binder(nums(n, 'materialIndex')).colAt)], s.m); case 'LineSet': return add([wire(pts, runs(nums(n, 'numVertices', [pts.length / 3])), look())], s.m);
      case 'PointSet': { const c = one(n, 'numPoints', -1), a = Float32Array.from(pts.slice(first * 3, c < 0 ? undefined : (first + c) * 3)); return add([{ positions: a, colors: many && cols.length >= a.length ? Float32Array.from(cols.slice(0, a.length)) : undefined, color: look().color, mode: 'points', size: a.length < 6000 ? 4 : undefined }], s.m); }
      case 'WWWInline': { if (++files > 200 || deep > 60) return; const b = await near(words(n, 'name')); if (b) await run(await load(b), { ...s }, deep + 40); return; } case 'AsciiText': case 'Text2': case 'Text3': text++; return;
    }
    for (const k of n.kids) await run(k, s, deep + 1);
  };
  let b = input.bytes; if (b[0] === 0x1f && b[1] === 0x8b) { b = await inflate(b, 'gzip', 1 << 29); old = /^#(VRML V1|Inventor)/.test(decodeText(b.subarray(0, 64))); }
  const root = kind === 'xml' ? fromXml(decodeText(b)) : await load(b); if (old) await run(root, { m: ONE, pts: [], bind: 'OVERALL', uvs: [], ccw: true }, 0); else await walk(root, ONE, 0);
  if (!meshes.length) throw new Error(text ? 'This scene holds only words, which cannot be drawn yet.' : 'This scene has no shapes in it.'); const t = count(meshes); if (text) notes.add('Words in the scene are not drawn');
  return { view: { kind: 'mesh', meshes }, facts: { Triangles: t || undefined, Shapes: meshes.length, 'Not found': [...lost].slice(0, 4).join(', ') || undefined, Note: [...notes].join('. ') || undefined }, also: b.length < 3e6 ? [{ name: 'Text', view: { kind: 'text', text: decodeText(b), lang: kind === 'xml' ? 'xml' : undefined } }] : undefined };
}
