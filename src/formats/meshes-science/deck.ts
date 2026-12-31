// Collects numbered points and cells that belong to named parts, the way nearly every simulation program writes them.
import { Grid, Ids, ints, plate, reals, skin, solid, type Field, type Nums } from './grid.ts';

/** Middle points, from the order of a program to the order used here. */
export const ORDER: Record<string, number[]> = {
  tet10gmsh: [0, 1, 2, 3, 4, 5, 6, 7, 9, 8], hex20gmsh: [0, 1, 2, 3, 4, 5, 6, 7, 8, 11, 13, 9, 16, 18, 19, 17, 10, 12, 14, 15], wedge15gmsh: [0, 1, 2, 3, 4, 5, 6, 9, 7, 12, 14, 13, 8, 10, 11], pyr13gmsh: [0, 1, 2, 3, 4, 5, 8, 10, 6, 7, 9, 11, 12],
  hex20up: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 17, 18, 19, 12, 13, 14, 15], wedge15up: [0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 13, 14, 9, 10, 11],   // the upright edges come before the top ones
  tri6turn: [0, 2, 4, 1, 3, 5], quad8turn: [0, 2, 4, 6, 1, 3, 5, 7], tet10turn: [0, 2, 4, 9, 1, 3, 5, 6, 7, 8], hex20turn: [0, 2, 4, 6, 12, 14, 16, 18, 1, 3, 5, 7, 13, 15, 17, 19, 8, 9, 10, 11], wedge15turn: [0, 2, 4, 9, 11, 13, 1, 3, 5, 10, 12, 14, 6, 7, 8],
};
export class Deck {
  ids = new Ids(); xyz = reals(); g = new Grid(); part = ints(); cells = new Ids(); names = new Map<number, string>(); private known = new Map<string, number>(); extra: Field[] = [];
  point(id: number, x: number, y: number, z: number) { this.ids.set(id, this.xyz.n / 3); this.xyz.push(x); this.xyz.push(y); this.xyz.push(z); }
  /** A number for a named part. */
  named(n: string) { let k = this.known.get(n); if (k === undefined) { k = this.known.size + 1; this.known.set(n, k); this.names.set(k, n); } return k; }
  /** Points may come after the cells that use them, so they are looked up at the end. */
  cell(type: number, ids: ArrayLike<number>, part = 0, id = NaN, order?: number[]) { if (!type) return; const l = order && ids.length >= order.length ? order.map(i => ids[i]) : ids; const k = this.g.add(type, l); this.part.push(part); if (id === id) this.cells.set(id, k); }
  /** Eight places where some say the same point twice. */
  brick(n: number[], part = 0, id = NaN) {
    const [a, b, c, d, e, f, g, h] = n;
    if (n.length < 8) return this.cell(solid(n.length), n, part, id);
    if (e === f && f === g && g === h) return c === d ? this.cell(10, [a, b, c, e], part, id) : d === e ? this.cell(10, [a, b, c, d], part, id) : this.cell(14, [a, b, c, d, e], part, id);
    if (c === d && g === h) return this.cell(13, [a, b, c, e, f, g], part, id); if (e === f && g === h) return this.cell(13, [a, b, e, d, c, g], part, id); this.cell(12, n.slice(0, 8), part, id);
  }
  shell(n: number[], part = 0, id = NaN) { if (n.length === 4 && n[2] === n[3]) n = n.slice(0, 3); this.cell(plate(n.length), n, part, id); }
  has(id: number) { return this.ids.get(id) >= 0; }
  /** Values given by point number, put in the order of the points; what is not given stays empty. */
  values(name: string, n: number, ids: Nums, v: Nums, cell = false): Field { const c = cell ? this.g.cells : this.xyz.n / 3, a = new Float64Array(c * n).fill(NaN), m = cell ? this.cells : this.ids; for (let i = 0; i < ids.length; i++) { const k = m.get(ids[i]); if (k >= 0) for (let j = 0; j < n; j++) a[k * n + j] = v[i * n + j]; } return { name, n, a }; }
  done(label = 'Parts') { const g = this.g, c = g.conn.a; g.pts = this.xyz.done; for (let i = 0; i < g.conn.n; i++) c[i] = this.ids.get(c[i]); if (this.part.n) g.cd.unshift({ name: label, n: 1, a: this.part.done, cat: true, names: this.names }); return g; }
  /** Names for the facts, when they are few enough to read. */
  get list() { const u = new Set(this.part.done), l = [...this.names].filter(([k]) => u.has(k)).map(([, n]) => n); return l.length > 1 && l.length <= 6 ? l.join(', ') : l.length > 6 ? l.length : undefined; }
}

/** When a solid mesh comes with its whole surface, piece by piece, those pieces are the thing to see. Lines and points on a solid say nothing more. */
export function walls(d: Deck, dim = 3): Deck {
  if (dim !== 3) return d; const g = d.g, k = [0, 0, 0, 0], T = g.type.a; for (let i = 0; i < g.cells; i++) k[g.dim(T[i])]++; if (!k[3] || k[3] === g.cells) return d;
  const pick = (want: (i: number, n: number) => boolean) => { const n = new Grid(g.name), part: number[] = []; for (let i = 0; i < g.cells; i++) if (want(i, g.dim(T[i]))) { n.add(T[i], g.conn.a, g.at.a[i], g.end(i) - g.at.a[i]); part.push(d.part.a[i]); } n.pd = g.pd; n.pts = g.pts; return { n, part }; }, use = ({ n, part }: ReturnType<typeof pick>) => { d.g = n; d.part.n = 0; for (const p of part) d.part.push(p); return d; };
  const flat = pick((_, n) => n === 2); if (k[2] && k[2] < 3e5 && k[3] < 3e6 && !g.cd.length && new Set(flat.part).size > 1) {
    let top = 0; for (let i = 0; i < g.conn.n; i++) if (g.conn.a[i] > top) top = g.conn.a[i]; const solids = pick((_, n) => n === 3).n; solids.pts = { length: (top + 1) * 3 } as unknown as Float32Array; if (top < 1e9) { const s = skin(solids), n = s.start.length - 1, key = (a: ArrayLike<number>, p: number, e: number, by: number) => { const l: number[] = []; for (let i = p; i < e; i += by) l.push(a[i]); return l.sort((x, y) => x - y).slice(0, 3).join(); }, seen = new Set<string>(); for (let i = 0; i < n; i++) seen.add(key(s.corner, s.start[i], s.start[i + 1], s.mid[i] ? 2 : 1)); const on: number[] = [], f = flat.n; for (let i = 0; i < f.cells; i++) { const c = f.end(i) - f.at.a[i], q = f.type.a[i] === 5 || f.type.a[i] === 22 || f.type.a[i] === 34 ? 3 : Math.min(4, c); if (seen.has(key(f.conn.a, f.at.a[i], f.at.a[i] + q, 1))) on.push(i); } if (on.length >= n * .98) { const w = [...g.made()].filter(([k]) => /tetra|bricks|wedges|pyramids|solid/.test(k)).sort((a, b) => b[1] - a[1])[0]; const out = new Grid(g.name); out.pd = f.pd; out.pts = f.pts; for (const i of on) out.add(f.type.a[i], f.conn.a, f.at.a[i], f.end(i) - f.at.a[i]); if (w) out.whole = w; return use({ n: out, part: on.map(i => flat.part[i]) }); } }
  }
  if (!k[1] && !k[0] || g.cd.length || g.pd.length) return d; const on = new Set<number>(); for (let i = 0; i < g.cells; i++) if (g.dim(T[i]) === 3) for (let j = g.at.a[i]; j < g.end(i); j++) on.add(g.conn.a[j]); return use(pick((i, n) => { if (n > 1) return true; for (let j = g.at.a[i]; j < g.end(i); j++) if (!on.has(g.conn.a[j])) return true; return false; }));
}
