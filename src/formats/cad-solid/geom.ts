// Solids made of triangles: joining, cutting and hulls by Manifold, letters by Liberation Sans.
import type { Mesh } from '../../core/types.ts';
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import { bytesOf, fn, once } from './wasm.ts';
import { joined } from './occt.ts';

export type RGB = [number, number, number];
export type P2 = [number, number];
export interface Loose { positions: Float32Array; color?: RGB }
/** Something flat or something solid, and faces that never closed into a solid. */
export interface Shape { flat?: CrossSection; solid?: Manifold; loose?: Loose[] }
export type M4 = number[];

export const manifold = once(async () => { const m = await fn<(o: object) => Promise<ManifoldToplevel>>(await import('manifold-3d'))({ wasmBinary: await bytesOf(new URL('../../../node_modules/manifold-3d/manifold.wasm', import.meta.url)) }); m.setup(); return m; });

export const at = (m: M4, x: number, y: number, z: number) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
const det = (m: M4) => m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);

/** Everything one model needs. Shapes live in wasm memory, so they are counted and freed together. */
export class Kernel {
  private made: { delete(): void }[] = []; private paint = new Map<number, RGB>(); readonly m: ManifoldToplevel;
  constructor(m: ManifoldToplevel) { this.m = m; }
  keep<T extends { delete(): void }>(x: T): T { this.made.push(x); return x; }
  free() { for (const x of this.made) try { x.delete(); } catch { /* already gone */ } this.made = []; }
  solid(x: Manifold, color?: RGB): Shape { const o = this.keep(this.keep(x).asOriginal()); if (color) this.paint.set(o.originalID(), color); return { solid: o }; }
  flat(loops: P2[][], rule: 'evenOdd' | 'nonZero' = 'evenOdd'): Shape { return { flat: this.keep(this.m.CrossSection[rule](loops.filter(l => l.length > 2))) }; }
  /** A solid from triangles that only share places, not points. Throws when it does not close. */
  weld(v: Float64Array, t?: ArrayLike<number>): Manifold {
    let size = 1e-9; for (const x of v) if (Math.abs(x) > size) size = Math.abs(x); const grid = 1e7 / size, id = new Map<string, number>(), pts: number[] = [], of = new Uint32Array(v.length / 3), ix: number[] = [];
    for (let i = 0; i < of.length; i++) { const q = `${Math.round(v[i * 3] * grid)},${Math.round(v[i * 3 + 1] * grid)},${Math.round(v[i * 3 + 2] * grid)}`; let n = id.get(q); if (n === undefined) { id.set(q, n = id.size); pts.push(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]); } of[i] = n; }
    for (let i = 0, n = t?.length ?? of.length; i + 2 < n; i += 3) { const [a, b, c] = [0, 1, 2].map(k => of[t ? t[i + k] : i + k]); if (a !== b && b !== c && a !== c) ix.push(a, b, c); }
    return this.keep(new this.m.Manifold(new this.m.Mesh64({ numProp: 3, vertProperties: Float64Array.from(pts), triVerts: Uint32Array.from(ix) })));
  }
  /** Faces as lists of point numbers, seen from outside counterclockwise. */
  faces(points: number[][], faces: number[][], color?: RGB): Shape {
    const v = new Float64Array(points.length * 3), t: number[] = []; points.forEach((p, i) => { for (let k = 0; k < 3; k++) v[i * 3 + k] = Number.isFinite(p[k]) ? p[k] : 0; });
    for (const f of faces) {
      if (f.length < 3 || f.some(i => !(i >= 0 && i < points.length))) continue; if (f.length === 3) { t.push(...f); continue; }
      const n = [0, 0, 0]; f.forEach((i, j) => { const a = i * 3, b = f[(j + 1) % f.length] * 3; n[0] += (v[a + 1] - v[b + 1]) * (v[a + 2] + v[b + 2]); n[1] += (v[a + 2] - v[b + 2]) * (v[a] + v[b]); n[2] += (v[a] - v[b]) * (v[a + 1] + v[b + 1]); });
      const s = n.map(Math.abs), k = s[0] > s[1] && s[0] > s[2] ? 0 : s[1] > s[2] ? 1 : 2, up = n[k] > 0, x = (k + 1) % 3, y = (k + 2) % 3, flat = f.map((i): P2 => up ? [v[i * 3 + x], v[i * 3 + y]] : [v[i * 3 + y], v[i * 3 + x]]);
      let cut: number[][] = []; try { cut = this.m.triangulate([flat]) as number[][]; } catch { /* the face crosses itself */ } if (!cut.length) for (let i = 2; i < f.length; i++) cut.push([0, i - 1, i]); for (const c of cut) t.push(f[c[0]], f[c[1]], f[c[2]]);
    }
    try { const made = this.weld(v, t); if (made.volume() < 0) return this.faces(points, faces.map(f => [...f].reverse()), color); return this.solid(made, color); } catch { return { loose: [{ positions: Float32Array.from(t.flatMap(i => [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]])), color }] }; }
  }
  move(s: Shape, m: M4): Shape {
    const flip = det(m) < 0, o: Shape = {};
    if (s.solid) o.solid = this.keep(s.solid.transform(m as never)); if (s.flat) o.flat = this.keep(s.flat.transform([m[0], m[1], 0, m[4], m[5], 0, m[12], m[13], 1]));
    if (s.loose) o.loose = s.loose.map(l => { const p = new Float32Array(l.positions.length); for (let i = 0; i < p.length; i += 3) p.set(at(m, l.positions[i], l.positions[i + 1], l.positions[i + 2]), flip ? i - i % 9 + 6 - i % 9 : i); return { ...l, positions: p }; }); return o;
  }
  join(l: Shape[]): Shape { return this.many(l, 'union'); }
  many(l: Shape[], how: 'union' | 'difference' | 'intersection'): Shape {
    l = l.filter(s => s.solid || s.flat || s.loose || how === 'intersection'); if (!l.length) return {}; if (l.length === 1) return l[0]; const o: Shape = {}, deep = l.some(s => s.solid || s.loose);
    if (how === 'difference' && !(deep ? l[0].solid : l[0].flat)) return l[0].loose ? { loose: l[0].loose } : {};
    if (deep) { const v = l.flatMap(s => s.solid ? [s.solid] : []); if (how === 'intersection' && v.length < l.length) return {}; if (v.length) o.solid = v.length === 1 ? v[0] : this.keep(this.m.Manifold[how](v)); const loose = how === 'union' ? l.flatMap(s => s.loose ?? []) : how === 'difference' ? l[0].loose : undefined; if (loose?.length) o.loose = loose; }
    else { const v = l.flatMap(s => s.flat ? [s.flat] : []); if (how === 'intersection' && v.length < l.length) return {}; o.flat = this.keep(this.m.CrossSection[how](v)); }
    return o;
  }
  hull(l: Shape[], color?: RGB): Shape { const v = l.flatMap(s => s.solid ? [s.solid] : []), f = l.flatMap(s => s.flat ? [s.flat] : []); return v.length ? this.solid(this.m.Manifold.hull(v), color) : f.length ? { flat: this.keep(this.m.CrossSection.hull(f)) } : {}; }
  /** Sweeps one shape over the other. */
  sum(l: Shape[], color?: RGB): Shape {
    if (l.length < 2) return l[0] ?? {}; if (l.every(s => s.solid) && l.reduce((n, s) => n * s.solid!.numVert(), 1) > 2e7) throw new Error('This model is too big to build here.');
    if (l.every(s => s.solid)) return this.solid(l.slice(1).reduce((a, s) => this.keep(a.minkowskiSum(s.solid!)), l[0].solid!), color);
    if (l.every(s => s.flat)) { const v = l.map(s => this.keep(s.flat!.extrude(1))); return { flat: this.keep(v.slice(1).reduce((a, s) => this.keep(a.minkowskiSum(s)), v[0]).slice(l.length / 2)) }; } return {};
  }
  /** What people see. Flat shapes become a thin sheet so both sides show. */
  drawn(s: Shape, sheet = 0): Mesh[] {
    const out: Mesh[] = []; let v = s.solid; if (!v && s.flat && !s.flat.isEmpty()) { const b = s.flat.bounds(), size = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]); v = this.solid(s.flat.extrude(sheet || size / 400 || 1)).solid; }
    if (v && !v.isEmpty()) {
      const m = v.getMesh(), n = m.numProp, positions = new Float32Array(m.vertProperties.length / n * 3); for (let i = 0, j = 0; i < m.vertProperties.length; i += n) { positions[j++] = m.vertProperties[i]; positions[j++] = m.vertProperties[i + 1]; positions[j++] = m.vertProperties[i + 2]; }
      const groups = new Map<string, { color?: RGB; ix: Uint32Array[] }>(); m.runOriginalID.forEach((id, i) => { const color = this.paint.get(id), k = String(color); let g = groups.get(k); if (!g) groups.set(k, g = { color, ix: [] }); g.ix.push(m.triVerts.subarray(m.runIndex[i], m.runIndex[i + 1])); });
      for (const g of groups.values()) { const ix = new Uint32Array(g.ix.reduce((a, x) => a + x.length, 0)); let k = 0; for (const x of g.ix) { ix.set(x, k); k += x.length; } const p = new Float32Array(ix.length * 3), of = new Map<number, number>(), to = new Uint32Array(ix.length); ix.forEach((v, i) => { let q = of.get(v); if (q === undefined) { of.set(v, q = of.size); p.set(positions.subarray(v * 3, v * 3 + 3), q * 3); } to[i] = q; }); if (ix.length) out.push({ positions: p.slice(0, of.size * 3), indices: to, color: g.color }); }
    }
    const by = new Map<string, Loose[]>(); for (const l of s.loose ?? []) { const k = String(l.color); by.set(k, [...by.get(k) ?? [], l]); } for (const l of by.values()) out.push({ positions: joined(l.map(x => x.positions)), color: l[0].color }); return out;
  }
}

export interface Glyphs { unitsPerEm: number; ascender: number; descender: number; charToGlyph(c: string): { advanceWidth: number }; getKerningValue(a: unknown, b: unknown): number; getPath(s: string, x: number, y: number, size: number, o?: object): { commands: { type: string; x: number; y: number; x1: number; y1: number; x2: number; y2: number }[] } }
const FACES = { '': () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf', import.meta.url), Bold: () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf', import.meta.url), Italic: () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Italic.ttf', import.meta.url), BoldItalic: () => new URL('../../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-BoldItalic.ttf', import.meta.url) };
export type Face = keyof typeof FACES;
const fonts = new Map<Face, Promise<Glyphs>>();
export const font = (f: Face) => { let p = fonts.get(f); if (!p) fonts.set(f, p = (async () => { const o = await import('opentype.js') as never as { parse?: unknown; default?: { parse: unknown } }, b = await bytesOf(FACES[f]()); return ((o.parse ?? o.default!.parse) as (b: ArrayBufferLike) => Glyphs)(b.slice().buffer); })()); return p; };
/** A line of letters as closed outlines. em: the size of the em square. */
export function letters(g: Glyphs, text: string, em: number, spacing: number, steps: number): { loops: P2[][]; width: number } {
  const loops: P2[][] = []; let x = 0;
  for (const ch of [...text].slice(0, 2000)) {
    let l: P2[] = []; const push = () => { if (l.length > 2) loops.push(l); l = []; };
    for (const c of g.getPath(ch, x, 0, em).commands) {
      const p = l[l.length - 1] ?? [0, 0]; if (c.type === 'Z') push(); else if (c.type === 'M') { push(); l.push([c.x, -c.y]); } else if (c.type === 'L') l.push([c.x, -c.y]);
      else for (let i = 1; i <= steps; i++) { const t = i / steps, u = 1 - t; l.push(c.type === 'Q' ? [u * u * p[0] + 2 * u * t * c.x1 + t * t * c.x, u * u * p[1] - 2 * u * t * c.y1 - t * t * c.y] : [u ** 3 * p[0] + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t ** 3 * c.x, u ** 3 * p[1] - 3 * u * u * t * c.y1 - 3 * u * t * t * c.y2 - t ** 3 * c.y]); }
    } push(); x += g.charToGlyph(ch).advanceWidth / g.unitsPerEm * em * spacing;
  } return { loops, width: x };
}
