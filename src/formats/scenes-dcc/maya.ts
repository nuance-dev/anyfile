// Maya scenes. The text is a list of commands that build the scene; the binary keeps the same nodes, attributes and wires in chunks.
import type { Bytes, Input, Mesh, Opened } from '../../core/types.ts';
import { Reader, ascii, decodeText } from '../../core/bytes.ts';
import { grid } from './curves.ts';
import { ID, apply, build, count, done, euler, faces, lines, move, mul, pictures, rad, scale, type Mat, type Poly, type RGB } from './scene.ts';

type Attr = number[] | string | { faces: number[] };
interface Shape { p: ArrayLike<number>; f: number[][]; uv?: ArrayLike<number>; at?: number[][]; }
interface Node { type: string; name: string; up?: string; also: string[]; a: Map<string, Attr>; vt: number[]; pt: Map<number, number[]>; ed: number[]; fc: number[][]; mu: number[][]; uv: number[]; shape?: Shape; cc?: string[] | Bytes }
interface Scene { nodes: Node[]; wires: [string, string][]; files: { path: string; space: string }[]; deg: number; made?: string }
const LONG: Record<string, string> = { translate: 't', rotate: 'r', scale: 's', translateX: 'tx', translateY: 'ty', translateZ: 'tz', rotateX: 'rx', rotateY: 'ry', rotateZ: 'rz', scaleX: 'sx', scaleY: 'sy', scaleZ: 'sz', visibility: 'v', color: 'c', rotateOrder: 'ro', intermediateObject: 'io', fileTextureName: 'ftn', outColor: 'oc', vrts: 'vt', edge: 'ed', face: 'fc', pnts: 'pt' };
const node = (type: string, name: string, up?: string): Node => ({ type, name, up, also: [], a: new Map(), vt: [], pt: new Map(), ed: [], fc: [], mu: [], uv: [] });

/** One command at a time, as words. */
function* commands(s: string): Generator<string[]> {
  let i = 0, w: string[] = []; const n = s.length;
  while (i < n) {
    const c = s.charCodeAt(i); if (c <= 32) { i++; continue; } if (c === 59) { i++; if (w.length) yield w; w = []; continue; }
    if (c === 47 && s[i + 1] === '/') { const e = s.indexOf('\n', i); i = e < 0 ? n : e; continue; }
    if (c === 34) { let e = i + 1; while (e < n && s[e] !== '"') e += s[e] === '\\' ? 2 : 1; w.push(s.slice(i + 1, e).replace(/\\(.)/g, (_, k) => k === 'n' ? '\n' : k === 't' ? '\t' : k)); i = e + 1; continue; }
    let e = i; while (e < n) { const k = s.charCodeAt(e); if (k <= 32 || k === 59 || k === 34) break; e++; } w.push(s.slice(i, e)); i = e;
  }
  if (w.length) yield w;
}
const number = (w: string) => w === 'yes' || w === 'on' || w === 'true' ? 1 : w === 'no' || w === 'off' || w === 'false' ? 0 : +w;
const ranges = (l: string[]) => { const o: number[] = []; for (const w of l) { const m = /^f\[(\d+|\*)(?::(\d+))?\]$/.exec(w); if (m) m[1] === '*' ? o.push(0, 1e9) : o.push(+m[1], +(m[2] ?? m[1])); } return { faces: o }; };
const first = (n: string) => +(/\[(\d+)/.exec(n)?.[1] ?? 0);
/** Turns edge numbers into the points around a face; -1 and below run backwards. */
const ring = (e: number[], ed: number[]) => e.map(x => x < 0 ? ed[(-x - 1) * 2 + 1] : ed[x * 2]);

function text(s: string): Scene {
  const out: Scene = { nodes: [], wires: [], files: [], deg: rad }; let at: Node | undefined; out.made = /requires maya "([^"]+)"/.exec(s.slice(0, 8000))?.[1];
  for (const w of commands(s)) {
    const cmd = w[0], opt = (f: string) => { const i = w.indexOf(f); return i > 0 ? w[i + 1] : undefined; };
    if (cmd === 'createNode') { at = node(w[1], opt('-n') ?? '', opt('-p')); out.nodes.push(at); }
    else if (cmd === 'select') at = undefined;
    else if (cmd === 'connectAttr') { let i = 1; while (w[i]?.[0] === '-') i++; if (w[i + 1]) out.wires.push([w[i], w[i + 1]]); }
    else if (cmd === 'currentUnit') { if (/^rad/.test(opt('-a') ?? '')) out.deg = 1; }
    else if (cmd === 'file') { if (opt('-r') !== undefined && !w.includes('-rdi')) { const path = w[w.length - 1], q = w.indexOf('-ns'); out.files.push({ path, space: q > 0 ? w[q + 1] : '' }); } }
    else if (cmd === 'parent' && w.includes('-add')) { const l = w.slice(1).filter(x => x[0] !== '-'); if (l.length === 2) { const n = l[0].split('|').pop(), t = out.nodes.find(k => k.name === n); t?.also.push(l[1]); } }
    else if (cmd === 'setAttr' && at) {
      let i = 1, kind = '', name = ''; for (; i < w.length; i++) { const k = w[i]; if (k === '-type' || k === '-typ') { kind = w[++i]; } else if (/^-(s|k|l|ch|cb|ca|av|size|keyable|lock|channelBox)$/.test(k)) i++; else if (/^-[a-zA-Z]/.test(k)) continue; else if (!name) { name = k; if (k[0] !== '.') { name = ''; break; } } else break; }
      if (!name) continue; name = name.slice(1); const base = name.replace(/\[[\d:]*\]$/, ''), short = LONG[base] ?? base; let v = w.slice(i);
      if (kind === 'string') { at.a.set(short, v[0] ?? ''); continue; } if (kind === 'componentList') { at.a.set(name, ranges(v)); continue; }
      if (kind === 'nurbsSurface' || kind === 'nurbsCurve') { at.cc = v; continue; }
      if (kind === 'polyFaces') { for (let j = 0; j < v.length;) { const k = v[j++]; if (k === 'f' || k === 'h') { const n = +v[j++], e: number[] = []; for (let q = 0; q < n; q++) e.push(+v[j++]); if (k === 'f') { at.fc.push(e); at.mu.push([]); } } else if (k === 'mu') { const set = +v[j++], n = +v[j++], e: number[] = []; for (let q = 0; q < n; q++) e.push(+v[j++]); if (!set && at.mu.length) at.mu[at.mu.length - 1].push(...e); } else if (k === 'mc') { j++; j += +v[j] + 1; } } continue; }
      if (kind === 'mesh') { continue; } if (/^data|Array$|^matrix/.test(kind) && short !== 'ktv') { if (kind === 'matrix') at.a.set(short, v.map(number)); continue; }
      const num = v.map(number); put(at, short, name, num);
    }
  }
  return out;
}
const many = (to: number[], at: number, v: ArrayLike<number>) => { if (at > 3e7) return; while (to.length < at) to.push(0); for (let i = 0; i < v.length; i++) to[at + i] = v[i]; };
function put(at: Node, short: string, name: string, v: number[]) {
  if (short === 'vt') many(at.vt, first(name) * 3, v); else if (short === 'ed') many(at.ed, first(name) * 2, v.filter((_, i) => i % 3 !== 2)); else if (short === 'pt') { const f = first(name); for (let i = 0; i + 2 < v.length; i += 3) at.pt.set(f + i / 3, v.slice(i, i + 3)); }
  else if (/^uvst\[0\]\.uvsp$/.test(short)) many(at.uv, first(name.slice(8)) * 2, v); else if (short === 'ktv') { if (!at.a.has('ktv')) at.a.set('ktv', v); } else if (v.length) at.a.set(short, v);
}

/* The binary kind */
const KIND: Record<string, string> = { XFRM: 'transform', JOIN: 'joint', DMSH: 'mesh', NSRF: 'nurbsSurface', NCRV: 'nurbsCurve', SHAD: 'shadingEngine', RTFT: 'file', PCTA: 'animCurveTA', PCTU: 'animCurveTU', PCTL: 'animCurveTL', PSPH: 'polySphere', PCUB: 'polyCube', PMES: 'polyPlane', PCYL: 'polyCylinder', PCON: 'polyCone', PTOR: 'polyTorus', NSPH: 'makeNurbSphere', NPLN: 'makeNurbPlane', GPID: 'groupId', GRPP: 'groupParts', DSPL: 'displayLayer', RLAM: 'lambert', RPHO: 'phong', RBLN: 'blinn', RPHE: 'phongE' };
const NAMES: Record<string, string> = { DCAM: 'camera', RLLK: 'lightLinker', DPLM: 'displayLayerManager', RNLM: 'renderLayerManager', RNDL: 'renderLayer', SCRP: 'script', OBST: 'objectSet', FSCL: 'skinCluster', FPOS: 'dagPose', FMPT: 'tweak' };
function binary(b: Bytes): Scene {
  const out: Scene = { nodes: [], wires: [], files: [], deg: 1 }, r = new Reader(b, false); let budget = 5e6;
  const strings = (d: Bytes) => ascii(d, 0, d.length).split('\0');
  const value = (n: Node, tag: string, d: Bytes) => {
    const z = d.indexOf(0); if (z < 1 || z > 200) return; const name = ascii(d, 0, z), base = name.replace(/\[[\d:]*\]$/, ''), v = new Reader(d, false, z + 2);
    if (tag === 'DBLE' || tag === 'DBL3' || tag === 'DBL2') { const l: number[] = []; while (v.left >= 8) l.push(v.f64()); put(n, base, name, l); }
    else if (tag === 'FLT3' || tag === 'FLT2') { const l: number[] = []; while (v.left >= 4) l.push(v.f32()); put(n, base, name, l); } else if (tag === 'LNG2' || tag === 'LNG3' || tag === 'SRT2') return;
    else if (tag === 'STR ') n.a.set(base, new TextDecoder().decode(d.subarray(z + 2)).replace(/\0.*/s, '')); else if (tag === 'MATR') { const l: number[] = []; while (v.left >= 8 && l.length < 16) l.push(v.f64()); n.a.set(base, l); }
    else if (tag === 'CMPD' && base === 'ktv') { if (v.left >= 12) { v.skip(4); n.a.set('ktv', [0, v.f64()]); } } else if (tag === 'CMP#') { let k = v.u32(); const l: number[] = []; while (k-- > 0 && v.left > 8) { const t = v.str(4); let c = v.u32(); while (c-- > 0 && v.left >= 8) { const p = v.u32(), q = v.u32(); if (t === 'CMDF') l.push(p, q); } } n.a.set(name, { faces: l }); }
    else if (tag === 'NRBS' || tag === 'NRBC') n.cc = d.subarray(z + 2);
    else if (tag === 'MESH') {
      const need = (k: number) => { if (k * 4 > v.left) throw new Error('damaged'); return k; }, floats = () => { const l = new Float32Array(need(v.u32())); for (let i = 0; i < l.length; i++) l[i] = v.f32(); return l; }, p = floats(), ed: number[] = []; for (let k = need(v.u32()); k > 0; k--) ed.push(v.u32() & 0x1fffffff);
      const f: number[][] = []; let cur: number[] = []; for (let k = need(v.u32()); k > 0; k--) { const e = v.u32(), x = e & 0x1fffffff; cur.push(ed[x * 2 + (e >>> 31)]); if (e & 0x60000000) { f.push(cur); cur = []; } }
      const s: Shape = { p, f }; n.shape = s; try { floats(); if (v.u32()) { v.u32(); while (v.u8()); const uv = floats(), k = need(v.u32()), ids: number[] = []; for (let i = 0; i < k; i++) ids.push(v.u32()); if (k === f.reduce((a, c) => a + c.length, 0)) { let q = 0; s.uv = uv; s.at = f.map(c => ids.slice(q, q += c.length)); } } } catch { /* the shape stands without them */ }
    }
  };
  const walk = (at: number, end: number, wide: boolean, n: Node | undefined, deep: number) => {
    while (at + 8 <= end && budget-- > 0) {
      const tag = ascii(b, at, 4), size = wide ? r.seek(at + 8).u32() * 2 ** 32 + r.u32() : r.seek(at + 4).u32(), q = at + (wide ? 16 : 8), stop = Math.min(q + size, end); if (!/^[\x20-\x7e]{4}$/.test(tag)) return;
      if (/^(FOR|LIS|CAT|PRO)[48]$/.test(tag) || /^(FORM|LIST|CAT )$/.test(tag)) { const kind = ascii(b, q, 4); if (deep < 20) { const k = deep && !['HEAD', 'CONN', 'CONS', 'FREF', 'FRDI', 'SLCT'].includes(kind) ? node(KIND[kind] ?? kind, '') : undefined; if (k) out.nodes.push(k); walk(q + 4, stop, tag[3] === '8', kind === 'SLCT' ? undefined : k, deep + 1); if (k && !k.name) out.nodes.splice(out.nodes.indexOf(k, -1), out.nodes[out.nodes.length - 1] === k ? 1 : 0); } }
      else { const d = b.subarray(q, stop); if (tag === 'CREA' && n) { const l = strings(d.subarray(1)); n.name = l[0]; n.up = d[0] & 0x80 ? undefined : l[1] || undefined; } else if (tag === 'CWFL') { const l = strings(d.subarray(1)); if (l[1]) out.wires.push([l[0], l[1]]); } else if (tag === 'VERS') out.made = strings(d)[0]; else if (tag === 'FREF') { const l = strings(d); if (/\.m[ab]$/i.test(l[0])) out.files.push({ path: l[0], space: l[1] ?? '' }); } else if (n) try { value(n, tag, d); } catch { /* one broken value */ } }
      const bare = q + size; at = /^(FOR|LIS|CAT|PRO)/.test(tag) && /^[A-Z]{3}[48A-Z ]$/.test(ascii(b, bare, 4)) ? bare : bare + (wide ? -size & 7 : -size & 3); if (size > b.length) return;
    }
  };
  walk(0, b.length, b[3] === 0x38, undefined, 0); return out;
}
const read = (b: Bytes) => /^FO(R[48]|RM)/.test(ascii(b, 0, 4)) ? binary(b) : text(decodeText(b));

/* Shapes that are kept as a recipe */
function recipe(n: Node): { g: Poly; soft: boolean } | null {
  const v = (k: string, d: number) => { const x = n.a.get(k); return Array.isArray(x) ? x[0] : d; }, ax = n.a.get('ax'), f: number[][] = [], p: number[] = []; let soft = true;
  const round = (rows: [number, number][], U: number, loop = false) => { for (const [r, y] of rows) for (let i = 0; i < U; i++) { const a = -i / U * 2 * Math.PI; p.push(Math.cos(a) * r, y, Math.sin(a) * r); } const R = rows.length; for (let j = 0; j < (loop ? R : R - 1); j++) for (let i = 0; i < U; i++) { const a = j * U + i, b = j * U + (i + 1) % U, c = (j + 1) % R * U; f.push([a, b, c + (i + 1) % U, c + i]); } };
  const cap = (n: number) => Math.min(400, Math.max(3, Math.round(n)));
  if (n.type === 'polySphere' || n.type === 'makeNurbSphere') { const nurb = n.type[0] === 'm', r = v('r', 1), V = cap(nurb ? 24 : v('sh', 20)); round(Array.from({ length: V + 1 }, (_, i) => [Math.sin(i / V * Math.PI) * r, -Math.cos(i / V * Math.PI) * r]), cap(nurb ? 40 : v('sa', 20))); }
  else if (n.type === 'polyCube') { const x = v('w', 1) / 2, y = v('h', 1) / 2, z = v('d', 1) / 2; p.push(-x, -y, z, x, -y, z, x, y, z, -x, y, z, -x, -y, -z, x, -y, -z, x, y, -z, -x, y, -z); f.push([0, 1, 2, 3], [5, 4, 7, 6], [3, 2, 6, 7], [4, 5, 1, 0], [1, 5, 6, 2], [4, 0, 3, 7]); soft = false; }
  else if (n.type === 'polyPlane' || n.type === 'makeNurbPlane') { const x = v('w', 1) / 2, y = (n.type === 'polyPlane' ? v('h', 1) : v('w', 1) * v('lr', 1)) / 2; p.push(-x, 0, y, x, 0, y, x, 0, -y, -x, 0, -y); f.push([0, 1, 2, 3]); soft = false; }
  else if (n.type === 'polyCylinder' || n.type === 'polyCone') { const r = v('r', 1), h = v('h', 2) / 2; round([[0, -h], [r, -h], [n.type === 'polyCone' ? 0 : r, h], ...(n.type === 'polyCone' ? [] : [[0, h] as [number, number]])], cap(v('sa', 20))); soft = v('sa', 20) > 8; }
  else if (n.type === 'polyTorus') { const r = v('r', 1), s = v('sr', .5), V = cap(v('sh', 20)); round(Array.from({ length: V }, (_, i) => [r + Math.cos(i / V * 2 * Math.PI) * s, Math.sin(i / V * 2 * Math.PI) * s]), cap(v('sa', 20)), true); }
  else return null;
  if (Array.isArray(ax) && ax.length === 3 && !(ax[1] > .99)) { const [x, y, z] = ax, m = Math.abs(z) > .9 ? euler(Math.PI / 2 * z, 0, 0) : Math.abs(x) > .9 ? euler(0, 0, -Math.PI / 2 * x) : y < 0 ? euler(Math.PI, 0, 0) : ID; for (let i = 0; i < p.length; i += 3) { const q = apply(m, p[i], p[i + 1], p[i + 2]); p[i] = q[0]; p[i + 1] = q[1]; p[i + 2] = q[2]; } }
  return { g: { p, ...faces(f), smooth: soft, crease: 1 }, soft };
}
/** Curved surfaces and curves: degrees, forms, knots, then points. */
function curved(n: Node): { p: number[][]; faces: number[][] } | null {
  const c = n.cc, line = n.type === 'nurbsCurve'; if (!c) return null; const list = Array.isArray(c), r = list ? null : new Reader(c, false); let i = 0; const int = () => list ? +c[i++] : r!.u32(), num = () => list ? +c[i++] : r!.f64(), knots = () => { const k = int(), o: number[] = []; if (!(k < 1e5)) throw new Error('damaged'); for (let j = 0; j < k; j++) o.push(num()); return [o[0], ...o, o[k - 1]]; };
  const du = int(), dv = line ? 0 : list ? int() : int(); if (list) { if (!line) { i += 2; } else i += 2; } else { r!.skip(line ? 8 : 16); } const rational = list ? line ? (i--, number(c[i++])) : number(c[i++]) : r!.u8();
  if (line) { if (list) { i = 2; const form = c[i++]; void form; } }
  if (line && list) { const w = number(c[i++]), dim = int(), k = knots(), m = int(), p: number[][] = []; for (let j = 0; j < Math.min(m, 1e5); j++) { const q = [num(), num(), dim > 2 ? num() : 0, w ? num() : 1]; p.push(q); } return grid(p, { n: m, order: du + 1, knots: k }, { n: 1, order: 1 }, Math.min(400, m * 6), 1); }
  if (!list) { const dim = r!.u32(); const ku = knots(), kv = line ? [] : knots(), m = r!.u32(), nu = ku.length - du - 1, p: number[][] = []; if (m > 1e6) return null; for (let j = 0; j < m; j++) p.push([num(), num(), dim > 2 ? num() : 0, rational ? num() : 1]); if (line) return grid(p, { n: m, order: du + 1, knots: ku }, { n: 1, order: 1 }, Math.min(400, m * 6), 1); const nv = kv.length - dv - 1; return m === nu * nv ? sheet(p, nu, nv, du, dv, ku, kv) : null; }
  const ku = knots(), kv = knots(), m = int(), nu = ku.length - du - 1, nv = kv.length - dv - 1, p: number[][] = []; if (m !== nu * nv || m > 1e6) return null; for (let j = 0; j < m; j++) p.push([num(), num(), num(), rational ? num() : 1]); return sheet(p, nu, nv, du, dv, ku, kv);
}
/** Points run along v first here, so v takes the place of u. */
const sheet = (p: number[][], nu: number, nv: number, du: number, dv: number, ku: number[], kv: number[]) => grid(p, { n: nv, order: dv + 1, knots: kv }, { n: nu, order: du + 1, knots: ku }, Math.min(120, Math.max(6, (nv - dv) * 5)), Math.min(120, Math.max(6, (nu - du) * 5)));

export async function maya(input: Input): Promise<Opened> {
  const b = input.bytes, bin = /^FO(R[48]|RM)/.test(ascii(b, 0, 4)); if (!bin && !/^\s*\/\/ ?Maya ASCII/.test(ascii(b, 0, 200)) && !/^\s*(requires maya|createNode \w+)/m.test(ascii(b, 0, 20000))) throw new Error('not a Maya scene'); const sc = read(b); let missing = 0;
  /* Scenes that this one brings in */
  let left = 12; const bring = async (s: Scene, pre: string, deep: number) => { for (const f of s.files) { if (left-- <= 0 || deep > 3) break; const n = f.path.replace(/\{\d+\}$/, '').split(/[\\/]/).pop()!, d = await input.sibling(n); if (!d) { missing++; continue; } try { const k = read(d), sp = pre + (f.space ? f.space + ':' : ''), re = (x: string) => x.split('|').map(y => y && y[0] !== ':' ? sp + y : y).join('|'); for (const q of k.nodes) sc.nodes.push({ ...q, name: re(q.name), up: q.up && re(q.up), also: q.also.map(re) }); for (const [x, y] of k.wires) sc.wires.push([re(x), re(y)]); if (k.deg !== sc.deg) for (const q of k.nodes) for (const t of ['r', 'jo', 'ra']) { const v = q.a.get(t); if (Array.isArray(v)) q.a.set(t, v.map(x => x * k.deg / sc.deg)); } if (k !== s) await bring(k, sp, deep + 1); } catch { missing++; } } }; await bring({ ...sc, files: [...sc.files] }, '', 0);

  /* Names to nodes. The same short name can stand under several parents. */
  const by = new Map<string, Node[]>(); for (const n of sc.nodes) { const l = by.get(n.name); l ? l.push(n) : by.set(n.name, [n]); }
  const find = (path: string, before = 0): Node | undefined => { const l = path.split('|').filter(Boolean), c = by.get(l[l.length - 1] ?? ''); if (!c) return; if (c.length === 1 || l.length === 1) return c[before ? c.length - 1 : 0]; let best = c[0], hit = -1; for (const k of c) { const q = (k.up ?? '').split('|').filter(Boolean); let s = 0; while (s < l.length - 1 && q[q.length - 1 - s] === l[l.length - 2 - s]) s++; if (s > hit) { hit = s; best = k; } } return best; };
  const into = new Map<Node, { attr: string; from: Node; out: string }[]>(), from = new Map<Node, { attr: string; to: Node; into: string }[]>();
  for (const [x, y] of sc.wires) { const i = x.indexOf('.'), j = y.indexOf('.'), s = find(x.slice(0, i)), t = find(y.slice(0, j)); if (!s || !t) continue; const p = x.slice(i + 1), q = y.slice(j + 1); (into.get(t) ?? into.set(t, []).get(t)!).push({ attr: q, from: s, out: p }); (from.get(s) ?? from.set(s, []).get(s)!).push({ attr: p, to: t, into: q }); }
  const wire = (n: Node, a: RegExp) => into.get(n)?.find(w => a.test(w.attr));

  /* Places */
  const parents = new Map<Node, Node | undefined>(), up = (n: Node) => { if (!parents.has(n)) parents.set(n, n.up ? find(n.up) : undefined); return parents.get(n); };
  const three = (n: Node, k: string, d: number, angle = 1): RGB => { const v = n.a.get(k), o: RGB = Array.isArray(v) && v.length >= 3 ? [v[0], v[1], v[2]] : [d, d, d]; 'xyz'.split('').forEach((x, i) => { const u = n.a.get(k + x); if (Array.isArray(u)) o[i] = u[0]; const w = into.get(n)?.find(q => q.attr === k + x || q.attr === `${k}.${k + x}`), t = w && /^animCurveT/.test(w.from.type) ? w.from.a.get('ktv') : undefined; if (Array.isArray(t) && isFinite(t[1])) o[i] = t[1]; }); return o.map(x => x * angle) as RGB; };
  const ORDER = ['XYZ', 'YZX', 'ZXY', 'XZY', 'YXZ', 'ZYX'], local = new Map<Node, number[]>(), world = new Map<Node, number[]>();
  const place = (n: Node) => {
    let m = local.get(n); if (m) return m; const T = (k: string, s = 1) => { const v = three(n, k, 0); return move(v[0] * s, v[1] * s, v[2] * s); }, ro = n.a.get('ro'), R = euler(...three(n, 'r', 0, sc.deg), ORDER[Array.isArray(ro) ? ro[0] : 0] ?? 'XYZ'), RA = euler(...three(n, 'ra', 0, sc.deg)), S = scale(...three(n, 's', 1)), sh = three(n, 'sh', 0);
    if (n.type === 'joint') { const p = up(n), ssc = n.a.get('ssc'); m = T('t'); if (p?.type === 'joint' && !(Array.isArray(ssc) && !ssc[0])) { const s = three(p, 's', 1); m = mul(m, scale(1 / (s[0] || 1), 1 / (s[1] || 1), 1 / (s[2] || 1))); } m = [euler(...three(n, 'jo', 0, sc.deg)), R, RA, S].reduce((a, x) => mul(a, x), m); }
    else m = [T('rpt'), T('rp'), R, RA, T('rp', -1), T('spt'), T('sp'), [1, 0, 0, 0, sh[0], 1, 0, 0, sh[1], sh[2], 1, 0, 0, 0, 0, 1], S, T('sp', -1)].reduce(mul, T('t'));
    const opm = n.a.get('opm'); if (Array.isArray(opm) && opm.length === 16) m = mul(opm, m); local.set(n, m); return m;
  };
  const at = (n: Node, deep = 0): number[] => { let m = world.get(n); if (m) return m; const p = deep < 500 && !off(n, 'it') ? up(n) : undefined; m = p ? mul(at(p, deep + 1), place(n)) : place(n); world.set(n, m); return m; };
  const off = (n: Node, k: string) => { const v = n.a.get(k); return Array.isArray(v) && v[0] === 0; }, hidden = (n: Node | undefined): boolean => { for (let i = 0; n && i < 500; i++, n = up(n)) { if (off(n, 'v') && !wire(n, /^v$/) || off(n, 'lodv')) return true; const l = wire(n, /^(do|drawOverride)$/)?.from; if (l && l.type === 'displayLayer' && off(l, 'v')) return true; } return false; };

  /* Materials */
  const looks = new Map<Node, Mat>(), look = (sg: Node | undefined): Mat | undefined => {
    if (!sg || sg.type !== 'shadingEngine') return; const s = wire(sg, /^(ss|surfaceShader)$/)?.from; if (!s) return; let m = looks.get(s); if (m) return m; const g = (k: string) => { const v = s.a.get(k); return Array.isArray(v) && v.length >= 3 ? v.slice(0, 3) as RGB : undefined; }, one = (k: string, d: number) => { const v = s.a.get(k); return Array.isArray(v) ? v[0] : d; }, ai = /^(ai|standard)/.test(s.type) || s.a.has('bc');
    const sharp = ['phong', 'blinn', 'phongE', 'anisotropic'].includes(s.type), clear = g('it'); m = { name: s.name, color: g('c') ?? g('bc') ?? g('base_color') ?? (ai ? [.8, .8, .8] : [.5, .5, .5]), rough: ai ? one('sr', .4) : sharp ? .35 : .8, metal: ai ? one('mt', one('metalness', 0)) : 0, opacity: clear && Math.max(...clear) > 0 ? 1 - (clear[0] + clear[1] + clear[2]) / 3 : undefined }; looks.set(s, m);
    let t = wire(s, /^(c|bc|base_color|color|baseColor|TEX_color_map)$/)?.from; for (let i = 0; t && i < 8; i++) { const f = t.a.get('ftn'); if (typeof f === 'string' && f) { m.file = f; m.color = [1, 1, 1]; break; } const c = t.a.get('c') ?? t.a.get('c1'); if (Array.isArray(c) && c.length === 3) m.color = c as RGB; t = into.get(t)?.find(w => /^(c|c1|ic|cl|ct|cf|c2)\b|color/i.test(w.attr))?.from; } return m;
  };
  const PRE = /^(poly(Sphere|Cube|Plane|Cylinder|Cone|Torus)|makeNurb(Sphere|Plane))$/; let edited = 0;
  /** Where the shape comes from, when it is not kept in the node itself. */
  const origin = (n: Node, deep = 0): { g: Poly; soft: boolean } | null => { const own = solid(n); if (own) return { g: own, soft: true }; if (deep > 60) return null; const made = PRE.test(n.type) ? recipe(n) : null; if (made) return made; const w = into.get(n)?.find(q => /^(i|cr|ig|ip|geometry|is)$/.test(q.attr) || /^ip\[0\]\.ig$|^(ip|ic|i)\[0\]$/.test(q.attr)); if (!w) return null; const r = origin(w.from, deep + 1); if (r && n.type !== 'mesh' && !/^(group|GRPP|tweak|nurbs|FTWK|DMSH)/.test(n.type)) edited++; return r; };
  const solid = (n: Node): Poly | null => {
    let p: ArrayLike<number> = n.vt, f: number[][] = [], uv: ArrayLike<number> | undefined, ids: number[][] | undefined; if (n.shape) { p = n.shape.p; f = n.shape.f; uv = n.shape.uv; ids = n.shape.at; } else if (n.vt.length && n.fc.length) { f = n.fc.map(e => ring(e, n.ed)); if (n.uv.length) { uv = n.uv; ids = n.mu; } }
    if (!f.length) { const c = n.type === 'nurbsSurface' && n.cc ? curved(n) : null; return c ? { p: c.p.flat(), ...faces(c.faces), smooth: true } : null; }
    if (n.pt.size) { const q = Float64Array.from(p); for (const [i, d] of n.pt) if (i * 3 + 2 < q.length) for (let j = 0; j < 3; j++) q[i * 3 + j] += d[j]; p = q; } const { v, at } = faces(f); let k: Float32Array | undefined; if (uv && ids && ids.some(x => x.length)) { k = new Float32Array(v.length * 2); ids.forEach((l, i) => l.forEach((x, j) => { const c = (at[i] + j) * 2; if (c + 1 < k!.length) { k![c] = uv![x * 2] ?? 0; k![c + 1] = 1 - (uv![x * 2 + 1] ?? 0); } })); }
    return { p, v, at, uv: k, smooth: true, crease: .9 };
  };
  const todo: { n: Node; mats: Mat[]; g: Poly; m: number[] }[] = [], wires: Mesh[] = []; let used = 0;
  const shapes = sc.nodes.filter(n => n.type === 'mesh' || n.type === 'nurbsSurface'), io = (n: Node) => { const v = n.a.get('io'); return Array.isArray(v) && !!v[0]; };
  for (const n of shapes) {
    if (io(n) || hidden(n)) continue; const o = origin(n); if (!o) continue; let g = o.g; const mats: Mat[] = [], F = g.at.length - 1, mat = new Uint32Array(F); const slot = (m: Mat) => { let i = mats.indexOf(m); if (i < 0) i = mats.push(m) - 1; return i; };
    for (const w of from.get(n) ?? []) { const k = look(w.to); if (!k || !/^dsm/.test(w.into)) continue; const q = /^(iog(?:\[\d+\])?)\.og\[(\d+)\]/.exec(w.attr); if (!q) { slot(k); continue; } let c = n.a.get(`iog[0].og[${q[2]}].gcl`) as { faces: number[] } | undefined; if (!c?.faces) { const id = into.get(n)?.find(x => x.attr.endsWith(`og[${q[2]}].gid`))?.from; for (const x of id ? from.get(id) ?? [] : []) { const y = x.to.a.get('ic'); if (y && typeof y === 'object' && 'faces' in y) c = y; } } const s = slot(k); if (c?.faces) for (let i = 0; i < c.faces.length; i += 2) for (let j = c.faces[i]; j <= Math.min(F - 1, c.faces[i + 1]); j++) mat[j] = s; }
    if (!mats.length) mats.push({ color: [.5, .5, .5], rough: .8 }); g = { ...g, mat }; for (const p of [up(n), ...n.also.map(x => find(x))]) if (!p) todo.push({ n, mats, g, m: ID }); else if (p === up(n) || !hidden(p)) todo.push({ n, mats, g, m: at(p) }); used++; if (todo.length > 20000) break;
  }
  if (!todo.length) for (const n of sc.nodes) if (n.type === 'nurbsCurve' && n.cc && !hidden(n) && !io(n)) try { const c = curved(n); if (c && c.p.length > 1) { const p = up(n); wires.push(lines(c.p.slice(0, -1).flatMap((q, i) => [...q, ...c.p[i + 1]]), p ? at(p) : undefined)); } } catch { /* next */ }
  if (!todo.length && !wires.length) for (const n of sc.nodes) { const p = n.type === 'joint' ? up(n) : undefined; if (p?.type === 'joint') { const a = at(n), b = at(p); wires.push(lines([a[12], a[13], a[14], b[12], b[13], b[14]])); } }
  const made = sc.made ? `Maya ${sc.made.replace(/^Maya /i, '')}` : undefined;
  /* Nothing to draw: the scene is still a list of things, such as cameras, lights and what other programs put in it */
  if (!todo.length && !wires.length && !sc.files.length && sc.nodes.length) return { view: { kind: 'table', sheets: [{ name: 'Objects', header: true, rows: [['Name', 'Kind', 'Inside'], ...sc.nodes.slice(0, 1e5).map(n => [n.name, NAMES[n.type] ?? n.type, n.up?.split('|').pop() ?? ''])] }] }, facts: { Made: made, Objects: sc.nodes.length, Shapes: 'none that can be drawn here' } };
  missing += await pictures([...looks.values()], input); const meshes = [...todo.flatMap(t => build(t.g, t.mats, t.m, t.n.name)), ...wires];
  done(meshes, sc.files.length ? 'This scene only points to other Maya files, and they are not next to it.' : 'This Maya scene has no shapes that can be drawn here.');
  return { view: { kind: 'mesh', meshes, up: 'y' }, facts: { Made: made, Objects: used, Triangles: count(meshes), 'Drawn simpler': edited ? 'later edits of some shapes are not worked out' : undefined, 'Not next to the file': missing || undefined } };
}
