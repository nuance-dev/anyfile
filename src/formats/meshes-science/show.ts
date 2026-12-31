// From meshes with numbers on them to something to look at: the outside, its edges, and the most telling numbers as colour.
import type { Mesh, Opened, View } from '../../core/types.ts';
import { skin, lengths, type Field, type Grid, type Skin } from './grid.ts';

const map = (s: string) => { const c = s.split(' ').map(h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255)), o = new Float32Array(256 * 3); for (let i = 0; i < 256; i++) { const t = i / 255 * (c.length - 1), k = Math.min(c.length - 2, t | 0); for (let j = 0; j < 3; j++) o[i * 3 + j] = c[k][j] + (c[k + 1][j] - c[k][j]) * (t - k); } return o; };
const CALM = map('440154 482475 414487 355f8d 2a788e 21918c 22a884 44bf70 7ad151 bddf26 fde725'), HEAT = map('45106e 6a176e 932667 bc3754 dd513a f37819 fca50a f6d746 fcffa4'), SIGN = map('3b4cc0 5d7ce6 82a6fb a7c5fe c9d7f0 dddddd edd1c2 f7b89c f18d6f d95847 b40426');
const KINDS = '4e88c7 e39a3b 58a87c c9605b 8b78c2 d9c14a 53b1bd c77ba8 9a7b5f 7f8fa6 a3b85a e07f5a'.split(' ').map(h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255));
const kind = (i: number) => { if (i < KINDS.length) return KINDS[i]; const h = i * .618034 % 1 * 6, f = (n: number) => { const k = (n + h) % 6; return .72 - .34 * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; };
const GREY = [.62, .63, .65];

const ID = /(^|[^a-z])(id|ids|gid|index|number|numbering|labels?)$|globalids?|original.*ids?|procid|_id_|elem_?num|ghost/i, KIND = /material|region|part|group|physical|geometrical|entity|ref(erence)?$|marker|block|zone|domain|subdomain|label|family|tag|mat(id)?$|component|cell_?type|attribute/i, DULL = /normal|tcoord|texture|tangent|coord|quality|partition|rank/i;
const BEST = [/mises/i, /veloc|speed|^u$/i, /temp|^nt11?$/i, /stress|^s$/i, /pressure|^cp$|^p(rgh)?$/i, /vort/i, /disp/i, /mach/i, /elev|depth|bathy|height/i, /strain|energy|density/i];
const words = (s: string) => { const t = s.replace(/[_\s]+/g, ' ').trim() || 'Values'; return t[0].toUpperCase() + t.slice(1); };
export const short = (v: number) => { const a = Math.abs(v); return !Number.isFinite(v) ? '?' : (a !== 0 && (a < 1e-3 || a >= 1e7) ? v.toExponential(2).replace('e+', 'e') : String(+v.toPrecision(4))).replace('-', '\u2212'); };

/** Six or nine numbers of a stress say most as one. */
const mises = (f: Field) => { const k = f.a.length / f.n | 0, o = new Float64Array(k), nine = f.n === 9; for (let i = 0; i < k; i++) { const p = i * f.n, a = f.a, x = a[p], y = a[p + (nine ? 4 : 1)], z = a[p + (nine ? 8 : 2)], q = a[p + (nine ? 1 : 3)], r = a[p + (nine ? 5 : 4)], s = a[p + (nine ? 2 : 5)]; o[i] = Math.sqrt(Math.max(0, ((x - y) ** 2 + (y - z) ** 2 + (z - x) ** 2) / 2 + 3 * (q * q + r * r + s * s))); } return o; };
interface Amount { key: string; title: string; score: number; cell: boolean; cat: boolean; lo: number; hi: number; sign: boolean; min: number; max: number; pick?: boolean }
const values = new WeakMap<Field, ArrayLike<number>>();
const amount = (f: Field) => { let v = values.get(f); if (!v) { v = f.n === 1 ? f.a : (f.n === 6 || f.n === 9) && /stress|^s$|sigma/i.test(f.name) ? mises(f) : lengths(f); values.set(f, v); } return v; };

function survey(blocks: Grid[]): Amount[] {
  const all = new Map<string, Amount & { v: number[]; n: number }>();
  for (const g of blocks) for (const cell of [false, true]) for (const f of cell ? g.cd : g.pd) {
    const count = cell ? g.cells : g.points; if (f.rgb || f.n < 1 || f.a.length < count * f.n || !count) continue; const v = amount(f), key = (cell ? 'c' : 'p') + f.name; let e = all.get(key);
    if (!e) all.set(key, e = { key, title: words(f.name) + (f.n === 6 || f.n === 9 ? /stress|^s$|sigma/i.test(f.name) ? ', von Mises' : '' : ''), score: 0, cell, cat: !!f.cat, lo: 0, hi: 0, sign: false, min: Infinity, max: -Infinity, v: [], n: 0 });
    const step = Math.max(1, Math.floor(count / 20000)); for (let i = 0; i < count; i++) { const x = v[i]; if (!Number.isFinite(x)) continue; if (x < e.min) e.min = x; if (x > e.max) e.max = x; if (i % step === 0) e.v.push(x); } e.n += count; if (f.cat) e.cat = true; if (f.pick) e.pick = true;
  }
  const out: Amount[] = []; let order = 0;
  for (const e of all.values()) {
    if (!e.v.length) continue; const s = Float64Array.from(e.v).sort(), whole = !e.v.some(x => !Number.isInteger(x)), id = whole && ID.test(e.title); if (!e.cat && whole && KIND.test(e.title)) { const u = new Set(e.v); if (u.size <= 200) e.cat = true; } if (id && !e.cat) continue;
    const a = s[s.length * .005 | 0], b = s[Math.min(s.length - 1, s.length * .995 | 0)]; e.lo = e.min; e.hi = e.max; if (b > a && e.max - e.min > 3 * (b - a)) { e.lo = a; e.hi = b; }
    if (e.lo < 0 && e.hi > 0 && Math.min(-e.lo, e.hi) / Math.max(-e.lo, e.hi) > .15) { e.sign = true; e.hi = Math.max(-e.lo, e.hi); e.lo = -e.hi; }
    const best = BEST.findIndex(r => r.test(e.title)); if (e.pick) e.score = 5; e.score += (best >= 0 ? 40 - best * 2 : 10) - (DULL.test(e.title) ? 25 : 0) - (e.max - e.min <= 1e-9 * Math.max(Math.abs(e.max), Math.abs(e.min)) ? 60 : 0) - order++ * .1; out.push(e);
  }
  return out.sort((a, b) => b.score - a.score);
}

interface Shape { s: Skin; faces: number; tris: Int32Array; face: Int32Array; pos: Float32Array; at: Int32Array; index: Uint32Array; edges?: Uint32Array; used: Int32Array }
/** Triangles from faces. Corners are places in s.corner. */
function triangles(g: Grid, s: Skin) {
  const n = s.start.length - 1; let cap = 0; for (let i = 0; i < n; i++) cap += Math.max(0, s.start[i + 1] - s.start[i] - 2); const t = new Int32Array(cap * 3), face = new Int32Array(cap); let k = 0; const put = (f: number, a: number, b: number, c: number) => { face[k] = f; t[k * 3] = a; t[k * 3 + 1] = b; t[k * 3 + 2] = c; k++; };
  for (let i = 0; i < n; i++) {
    const p = s.start[i], m = s.start[i + 1] - p; if (s.mid[i]) { const h = m / 2; for (let j = 0; j < h; j++) put(i, p + j * 2, p + j * 2 + 1, p + (j * 2 + m - 1) % m); for (let j = 1; j + 1 < h; j++) put(i, p + 1, p + j * 2 + 1, p + j * 2 + 3); continue; }
    if (m > 4 && m < 3000) { const cut = ears(g, s.corner, p, m); if (cut) { for (let j = 0; j < cut.length; j += 3) put(i, p + cut[j], p + cut[j + 1], p + cut[j + 2]); continue; } }
    for (let j = 1; j + 1 < m; j++) put(i, p, p + j, p + j + 1);
  }
  return { tris: t.subarray(0, k * 3), face: face.subarray(0, k) };
}
/** Only for faces that bend inwards; null when a simple fan will do. */
function ears(g: Grid, c: Int32Array, p: number, m: number): number[] | null {
  const P = g.pts; let nx = 0, ny = 0, nz = 0; for (let i = 0; i < m; i++) { const a = c[p + i] * 3, b = c[p + (i + 1) % m] * 3; nx += (P[a + 1] - P[b + 1]) * (P[a + 2] + P[b + 2]); ny += (P[a + 2] - P[b + 2]) * (P[a] + P[b]); nz += (P[a] - P[b]) * (P[a + 1] + P[b + 1]); }
  const u = Math.abs(nx) > Math.abs(ny) && Math.abs(nx) > Math.abs(nz) ? 1 : Math.abs(ny) > Math.abs(nz) ? 2 : 0, w = (u + 1) % 3, sgn = [nz, nx, ny][u] < 0 ? -1 : 1, X = (i: number) => P[c[p + i] * 3 + u], Y = (i: number) => P[c[p + i] * 3 + w], turn = (a: number, b: number, d: number) => ((X(b) - X(a)) * (Y(d) - Y(a)) - (Y(b) - Y(a)) * (X(d) - X(a))) * sgn;
  let bent = false; for (let i = 0; i < m; i++) if (turn(i, (i + 1) % m, (i + 2) % m) < 0) { bent = true; break; } if (!bent) return null;
  const l = Array.from({ length: m }, (_, i) => i), o: number[] = []; let miss = 0, i = 0;
  while (l.length > 3 && miss < l.length) { const n = l.length, a = l[(i + n - 1) % n], b = l[i % n], d = l[(i + 1) % n]; let ok = turn(a, b, d) > 0; if (ok) for (const q of l) if (q !== a && q !== b && q !== d && turn(a, b, q) >= 0 && turn(b, d, q) >= 0 && turn(d, a, q) >= 0) { ok = false; break; } if (ok) { o.push(a, b, d); l.splice(i % n, 1); miss = 0; } else { i++; miss++; } i %= l.length; }
  for (let j = 1; j + 1 < l.length; j++) o.push(l[0], l[j], l[j + 1]); return o;
}

/** Turns every face to look outwards. Light falls wrongly on the others when seen from the side. */
function outwards(g: Grid, s: Skin) {
  const P = g.pts, C = s.corner, A = s.start, n = A.length - 1, N = g.points, T = g.type.a, nor = new Float64Array(n * 3), mid = new Float64Array(n * 3), flip = new Int8Array(n), loose: number[] = [];
  for (let f = 0; f < n; f++) { const p = A[f], m = A[f + 1] - p; for (let i = 0; i < m; i++) { const a = C[p + i] * 3, b = C[p + (i + 1) % m] * 3; nor[f * 3] += (P[a + 1] - P[b + 1]) * (P[a + 2] + P[b + 2] - 2 * P[C[p] * 3 + 2]); nor[f * 3 + 1] += (P[a + 2] - P[b + 2]) * (P[a] + P[b] - 2 * P[C[p] * 3]); nor[f * 3 + 2] += (P[a] - P[b]) * (P[a + 1] + P[b + 1] - 2 * P[C[p] * 3 + 1]); for (let j = 0; j < 3; j++) mid[f * 3 + j] += P[a + j] / m; } }
  const away = (f: number, c: number[]) => nor[f * 3] * (mid[f * 3] - c[0]) + nor[f * 3 + 1] * (mid[f * 3 + 1] - c[1]) + nor[f * 3 + 2] * (mid[f * 3 + 2] - c[2]);
  for (let f = 0; f < n; f++) { const c = s.cell[f]; if (g.dim(T[c]) !== 3) { loose.push(f); continue; } const q = [0, 0, 0], e = g.end(c); let k = 0; if (T[c] === 42) { for (let i = g.at.a[c] + 1; i < e; i += g.conn.a[i] + 1) for (let j = 1; j <= g.conn.a[i] && i + j < e; j++) { const v = g.conn.a[i + j] * 3; for (let h = 0; h < 3; h++) q[h] += P[v + h]; k++; } } else for (let i = g.at.a[c]; i < e; i++) { const v = g.conn.a[i] * 3; if (v < 0) continue; for (let h = 0; h < 3; h++) q[h] += P[v + h]; k++; } if (away(f, q.map(v => v / k)) < 0) flip[f] = 1; }
  if (loose.length && loose.length < 4e5) {   // plates: neighbours agree first, then each piece as a whole looks out, or up
    const side = new Map<number, number>(), link: number[][] = Array.from({ length: n }, () => []); for (const f of loose) { const p = A[f], m = A[f + 1] - p; for (let i = 0; i < m; i++) { const a = C[p + i], b = C[p + (i + 1) % m], k = a < b ? a * N + b : b * N + a, e = (f + 1) * (a < b ? 1 : -1), o = side.get(k); if (o === undefined) side.set(k, e); else { const h = Math.abs(o) - 1; if (h === f) continue; const same = o > 0 === e > 0 ? 1 : 0; link[f].push(h * 2 + same); link[h].push(f * 2 + same); } } }
    const seen = new Uint8Array(n); for (const f0 of loose) { if (seen[f0]) continue; const part = [f0]; seen[f0] = 1; const c = [0, 0, 0]; for (let i = 0; i < part.length; i++) { const f = part[i]; for (let j = 0; j < 3; j++) c[j] += mid[f * 3 + j]; for (const l of link[f]) { const h = l >> 1; if (seen[h]) continue; seen[h] = 1; flip[h] = flip[f] ^ (l & 1); part.push(h); } } for (let j = 0; j < 3; j++) c[j] /= part.length; let v = 0, all = 0, up = 0, area = 0; const sum = [0, 0, 0]; for (const f of part) { const w = flip[f] ? -1 : 1, x = away(f, c) * w; v += x; all += Math.abs(x); up += nor[f * 3 + 2] * w; for (let j = 0; j < 3; j++) sum[j] += nor[f * 3 + j] * w; area += Math.hypot(nor[f * 3], nor[f * 3 + 1], nor[f * 3 + 2]); } const shut = Math.hypot(...sum) < 1e-4 * area; if (shut || Math.abs(v) > .15 * all ? v < 0 : up < 0) for (const f of part) flip[f] ^= 1; }
  }
  for (let f = 0; f < n; f++) if (flip[f]) { const l = Array.from(C.subarray(A[f], A[f + 1])).reverse(); if (s.mid[f]) l.push(l.shift()!); C.set(l, A[f]); }
}

const MANY = 45000;
function shape(g: Grid, o: number[], edges: boolean): Shape {
  const s = skin(g), n = s.start.length - 1; outwards(g, s); const { tris, face } = triangles(g, s), at = new Int32Array(g.points).fill(-1), used: number[] = [], P = g.pts, take = (i: number) => { if (at[i] < 0) { at[i] = used.length; used.push(i); } return at[i]; };
  const index = new Uint32Array(tris.length); for (let i = 0; i < tris.length; i++) index[i] = take(s.corner[tris[i]]); for (const i of s.lines) take(i); for (const i of s.dots) take(i);
  const pos = new Float32Array(used.length * 3); used.forEach((i, k) => { for (let j = 0; j < 3; j++) pos[k * 3 + j] = P[i * 3 + j] - o[j]; });
  let ed: Uint32Array | undefined; if (edges && n && g.wires) ed = Uint32Array.from(g.wires.filter((_, i, a) => at[a[i & ~1]] >= 0 && at[a[i | 1]] >= 0), i => at[i]); else if (edges && n) { const seen = new Set<number>(), l: number[] = [], N = g.points; for (let i = 0; i < n; i++) { const a = s.start[i], b = s.start[i + 1]; for (let j = a; j < b; j++) { const x = s.corner[j], y = s.corner[j + 1 < b ? j + 1 : a], k = x < y ? x * N + y : y * N + x; if (!seen.has(k)) { seen.add(k); l.push(at[x], at[y]); } } } ed = Uint32Array.from(l); }
  return { s, faces: n, tris, face, pos, at, index, edges: ed, used: Int32Array.from(used) };
}

const colour = (v: number, a: Amount, m: Float32Array, o: Float32Array, k: number) => { if (!Number.isFinite(v)) { o[k] = GREY[0]; o[k + 1] = GREY[1]; o[k + 2] = GREY[2]; return; } const i = Math.max(0, Math.min(255, Math.round((v - a.lo) / (a.hi - a.lo || 1) * 255))) * 3; o[k] = m[i]; o[k + 1] = m[i + 1]; o[k + 2] = m[i + 2]; };
const mapFor = (a: Amount) => a.sign ? SIGN : /temp|heat|^t$|thermal/i.test(a.title) ? HEAT : CALM;

export interface Look { up?: 'y' | 'z'; facts?: Record<string, string | number | undefined>; flat?: boolean; first?: string }

function paint(blocks: Grid[], shapes: Shape[], a: Amount | null, kinds: Map<number, number> | null): Mesh[] {
  const out: Mesh[] = [], faces = shapes.reduce((n, s) => n + s.faces, 0), any = faces > 0;
  blocks.forEach((g, b) => {
    const h = shapes[b], f = a && (a.cell ? g.cd : g.pd).find(f => f.name === a.key.slice(1)), v = f && f.a.length >= (a.cell ? g.cells : g.points) * f.n ? amount(f) : null, rgb = !a && [...g.pd, ...g.cd].find(f => f.rgb), m = a && mapFor(a);
    const paintCell = (c: number, o: Float32Array, k: number) => { if (kinds) { const q = kind(kinds.get(v![c]) ?? 0); o[k] = q[0]; o[k + 1] = q[1]; o[k + 2] = q[2]; } else if (rgb) for (let j = 0; j < 3; j++) o[k + j] = rgb.a[c * rgb.n + j]; else colour(v![c], a!, m!, o, k); };
    const byPoint = v && !a!.cell || rgb && g.pd.includes(rgb), byCell = !byPoint && (v || rgb), n = h.used.length; let col: Float32Array | undefined; if (byPoint) { col = new Float32Array(n * 3); for (let i = 0; i < n; i++) paintCell(h.used[i], col, i * 3); }
    if (h.tris.length) {
      if (byCell) { const T = h.face.length, p = new Float32Array(T * 9), c = new Float32Array(T * 9), q = new Float32Array(3); for (let t = 0; t < T; t++) { paintCell(h.s.cell[h.face[t]], q, 0); for (let j = 0; j < 3; j++) { const x = h.index[t * 3 + j] * 3, k = t * 9 + j * 3; p[k] = h.pos[x]; p[k + 1] = h.pos[x + 1]; p[k + 2] = h.pos[x + 2]; c[k] = q[0]; c[k + 1] = q[1]; c[k + 2] = q[2]; } } out.push({ positions: p, colors: c, name: g.name, rough: .6 }); }
      else out.push({ positions: h.pos, indices: h.index, colors: col, name: g.name, rough: .6 });
      if (h.edges?.length) out.push({ positions: h.pos, indices: h.edges, mode: 'lines', color: [.07, .08, .1], opacity: faces < 1500 ? .55 : faces < 4000 ? .36 : faces < 8000 ? .26 : faces < 20000 ? .18 : .12, size: 1 });
    }
    const thin = (l: Int32Array, cells: Int32Array, mode: 'lines' | 'points') => {
      if (!l.length) return; const w = mode === 'lines' ? 2 : 1, p = new Float32Array(l.length * 3), c = byPoint || byCell ? new Float32Array(l.length * 3) : undefined; for (let i = 0; i < l.length; i++) { const x = h.at[l[i]]; for (let j = 0; j < 3; j++) p[i * 3 + j] = h.pos[x * 3 + j]; if (c) { if (byPoint) for (let j = 0; j < 3; j++) c[i * 3 + j] = col![x * 3 + j]; else paintCell(cells[i / w | 0], c, i * 3); } }
      out.push({ positions: p, colors: c, mode, size: mode === 'lines' ? (any ? 1.8 : l.length > 60000 ? 1.4 : 2.4) : any ? 5 : undefined, name: g.name });
    }; thin(h.s.lines, h.s.lineCell, 'lines'); if (!any || h.s.dots.length < 200) thin(h.s.dots, h.s.dotCell, 'points');
  });
  return out;
}

export function show(blocks: Grid[], look: Look = {}): Opened {
  blocks = blocks.filter(g => g.points); for (const g of blocks) { const P = g.pts; if (!g.cells) for (let i = 0; i < g.points; i++) g.add(1, [i]); void P; } if (!blocks.length) throw new Error('There is no mesh in this file.');
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const g of blocks) for (let i = 0; i < g.pts.length; i++) { const v = g.pts[i], k = i % 3; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; } const d = hi.map((h, k) => h - lo[k]), span = Math.max(...d); if (!(span > 0) || !Number.isFinite(span)) throw new Error('There is no mesh in this file.');
  const o = lo.map((l, k) => Math.abs(l + hi[k]) / 2 > 50 * span ? (l + hi[k]) / 2 : 0); let shapes = blocks.map(g => shape(g, o, false)); const faces = shapes.reduce((n, s) => n + s.faces, 0); if (faces && faces <= MANY) shapes = blocks.map(g => shape(g, o, true)); if (!faces && !shapes.some(s => s.s.lines.length || s.s.dots.length)) throw new Error('There is no mesh in this file.');
  const up = d[2] < 1e-6 * span ? 'y' : d[1] < 1e-6 * span ? 'z' : d[2] < .3 * Math.min(d[0], d[1]) ? 'z' : look.up ?? 'z', view = (m: Mesh[]): View => ({ kind: 'mesh', meshes: m, up });
  const all = survey(blocks), amounts = all.filter(a => !a.cat && a.score > -20), first = look.first && amounts.findIndex(a => a.key.slice(1) === look.first); if (typeof first === 'number' && first > 0) amounts.unshift(...amounts.splice(first, 1));
  const cats = all.filter(a => a.cat && a.max > a.min).map(a => { const u = new Set<number>(); for (const g of blocks) { const f = (a.cell ? g.cd : g.pd).find(f => f.name === a.key.slice(1)); if (f) { const v = amount(f), n = a.cell ? g.cells : g.points; for (let i = 0; i < n && u.size < 4000; i++) if (Number.isFinite(v[i])) u.add(v[i]); } } return { a, u: new Map([...u].sort((x, y) => x - y).map((x, i) => [x, i])) }; }).filter(c => c.u.size > 1 && c.u.size < 4000);
  const rgb = blocks.some(g => [...g.pd, ...g.cd].some(f => f.rgb)), views: { name: string; view: () => View; words?: string }[] = [];
  if (rgb) views.push({ name: 'Colours', view: () => view(paint(blocks, shapes, null, null)) });
  for (const a of amounts.slice(0, 3)) views.push({ name: a.title, words: `${a.title}, ${short(a.min)} to ${short(a.max)}`, view: () => view(paint(blocks, shapes, a, null)) });
  if (cats[0]) views.splice(Math.min(views.length, 3), 0, { name: cats[0].a.title, words: `${cats[0].a.title}, ${cats[0].u.size} kinds`, view: () => view(paint(blocks, shapes, cats[0].a, cats[0].u)) });
  if (!rgb && views.length < 4) views.push({ name: 'Mesh', view: () => view(paint(blocks.map(plain), shapes, null, null)) });
  const made = new Map<string, number>(); for (const g of blocks) for (const [k, n] of g.made()) made.set(k, (made.get(k) ?? 0) + n); const parts = [...made].filter(([k]) => k !== 'points' || made.size === 1).sort((a, b) => b[1] - a[1]);
  const seen = new Set([views[0].name]), heavy = faces > 1.5e6, also = heavy ? [] : views.slice(1, 4).filter(v => !seen.has(v.name) && seen.add(v.name)).map(v => ({ name: v.name, view: v.view() }));
  return { view: views[0].view(), also: also.length ? also : undefined, facts: { Points: blocks.reduce((n, g) => n + g.points, 0), 'Made of': parts.slice(0, 3).map(([k, n]) => k === 'points' ? k : `${n.toLocaleString('en')} ${k}`).join(', ') || undefined, Colours: views[0].words, ...look.facts } };
}
const plain = (g: Grid) => { const h = Object.create(g) as Grid; h.pd = []; h.cd = []; return h; };

/** Points in even rows: a picture when flat, a volume when solid. Null when it is better drawn as a block. */
export function box(g: Grid, dims: number[], spacing: number[]): Opened | null {
  const wide = dims.map((d, i) => ({ d, i })).filter(x => x.d > 1), size = dims.reduce((a, b) => a * b, 1), all = survey([g]), at = all.filter(a => !a.cell && a.score > -40), rgb = g.pd.find(f => f.rgb);
  const facts = { Points: dims.filter(d => d > 1).join(' × '), Colours: at[0] && `${at[0].title}, ${short(at[0].min)} to ${short(at[0].max)}` };
  if (wide.length === 2 && Math.min(wide[0].d, wide[1].d) >= 24 && (rgb || at.length)) {
    const w = wide[0].d, h = wide[1].d, draw = (a: Amount | null): View => { const f = a ? g.pd.find(f => f.name === a.key.slice(1))! : rgb!, v = a ? amount(f) : f.a, m = a && mapFor(a), o = new Uint8ClampedArray(w * h * 4), q = new Float32Array(3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (h - 1 - y) * w + x, p = (y * w + x) * 4; if (a) colour(v[i], a, m!, q, 0); for (let j = 0; j < 3; j++) o[p + j] = 255 * (a ? q[j] : v[i * f.n + j]); o[p + 3] = 255; } return { kind: 'image', w, h, rgba: o, aspect: Math.abs(spacing[wide[0].i] / spacing[wide[1].i]) || 1 }; };
    const views = rgb ? [{ name: 'Colours', view: draw(null) }] : at.slice(0, 4).map(a => ({ name: a.title, view: draw(a) })); return { view: views[0].view, also: views.length > 1 ? views.slice(1) : undefined, facts };
  }
  if (wide.length === 3 && Math.min(...dims) >= 12 && at.length) {
    const views = at.slice(0, 3).map(a => { const v = amount(g.pd.find(f => f.name === a.key.slice(1))!), n = size, d = v instanceof Uint8Array || v instanceof Int16Array || v instanceof Uint16Array ? v.slice(0, n) : Float32Array.from({ length: n }, (_, i) => Number.isFinite(v[i]) ? v[i] : a.lo); return { name: a.title, view: { kind: 'volume', w: dims[0], h: dims[1], d: dims[2], data: d, spacing: spacing.map(Math.abs) as [number, number, number], window: [(a.lo + a.hi) / 2, a.hi - a.lo || 1] } satisfies View }; });
    const also: { name: string; view: View }[] = views.slice(1); if (g.points) { try { const s = show([g], { up: 'z' }); also.push({ name: 'Outside', view: s.view }); } catch { /* only the volume */ } } return { view: views[0].view, also: also.length ? also : undefined, facts };
  }
  if (!g.points) throw new Error('This block of numbers is too large to show.'); return null;
}
