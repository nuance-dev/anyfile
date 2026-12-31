// Buildings arrive as flat faces with holes. This gathers them by what they are made of, moved near zero so that map coordinates stay exact.
import type { Bitmap, Mesh } from '../../core/types.ts';
import earcut from 'earcut';

export type V3 = [number, number, number];
export interface Paint { color: V3; opacity?: number; metal?: number; rough?: number; texture?: Bitmap; key?: string }
export const LIMIT = 4e6;   // triangles

const c = (hex: string): V3 => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as V3;
export const hex = c;
export const CLAY: Paint = { color: c('ddd5c9') }, INNER: Paint = { color: c('ebe6de') }, ROOF: Paint = { color: c('b8705a') }, FLOOR: Paint = { color: c('b9a68f') }, SLAB: Paint = { color: c('c4c0b8') }, GLASS: Paint = { color: c('9cc3d8'), opacity: .32, rough: .1 }, DOOR: Paint = { color: c('8d6a4f') },
  SHADE: Paint = { color: c('9aa0a6'), opacity: .55 }, GROUND: Paint = { color: c('a9ab98') }, ROAD: Paint = { color: c('8b8d92') }, WATER: Paint = { color: c('7fb0d0'), opacity: .8, rough: .15 }, GREEN: Paint = { color: c('86a56e') }, METAL: Paint = { color: c('a7adb5'), metal: .5, rough: .4 }, AIR: Paint = { color: c('b7c7d2'), opacity: .14 };

/** Newell: the direction a ring faces, right also when its corners are not quite flat. */
export function facing(r: V3[]): V3 { let x = 0, y = 0, z = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[j], b = r[i]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); } const l = Math.hypot(x, y, z); return l > 0 ? [x / l, y / l, z / l] : [0, 0, 0]; }

interface Group { paint: Paint; pos: number[]; uv: number[] }
export class Model {
  groups = new Map<string, Group>(); lines = new Map<string, { color: V3; size: number; pos: number[] }>(); origin: V3 | null = null; triangles = 0;
  private at(p: V3): V3 { const o = this.origin ??= Math.hypot(...p) > 2000 ? [Math.round(p[0]), Math.round(p[1]), Math.abs(p[2]) > 2000 ? Math.round(p[2]) : 0] : [0, 0, 0]; return [p[0] - o[0], p[1] - o[1], p[2] - o[2]]; }
  group(p: Paint): Group { const k = p.key ?? `${p.color.map(v => v.toFixed(3))}|${p.opacity ?? 1}|${p.metal ?? 0}`; let g = this.groups.get(k); if (!g) this.groups.set(k, g = { paint: p, pos: [], uv: [] }); return g; }
  /** First ring outside, the others holes. uv in the same shape as the rings. */
  face(rings: V3[][], paint: Paint, uv?: [number, number][][]) {
    const clean = rings.map((r, k) => { const n = r.length, shut = n > 1 && r[0][0] === r[n - 1][0] && r[0][1] === r[n - 1][1] && r[0][2] === r[n - 1][2]; return { r: shut ? r.slice(0, -1) : r, t: uv?.[k] }; }).filter((x, k) => k === 0 || x.r.length > 2);
    if (!clean.length || clean[0].r.length < 3 || clean.some(x => x.r.some(p => !Number.isFinite(p[0] + p[1] + p[2])))) return;
    const pts = clean.map(x => x.r.map(p => this.at(p))), all = pts.flat(), n = facing(pts[0]), g = this.group(paint), tex = !!uv && clean.every(x => x.t && x.t.length >= x.r.length), st = clean.flatMap(x => x.r.map((_, i) => x.t?.[i] ?? [0, 0])); let ix: number[];
    if (!n[0] && !n[1] && !n[2]) return;
    if (all.length === 3) ix = [0, 1, 2]; else {
      const a = Math.abs(n[0]), b = Math.abs(n[1]), d = Math.abs(n[2]), [u, v] = a >= b && a >= d ? (n[0] > 0 ? [1, 2] : [2, 1]) : b >= d ? (n[1] > 0 ? [2, 0] : [0, 2]) : n[2] > 0 ? [0, 1] : [1, 0], flat: number[] = [], holes: number[] = []; let k = 0; for (const [i, r] of pts.entries()) { if (i) holes.push(k); k += r.length; for (const p of r) flat.push(p[u], p[v]); }
      ix = earcut(flat, holes);
      // earcut may wind either way; keep the way the file had it
      if (ix.length) { const t = facing([all[ix[0]], all[ix[1]], all[ix[2]]]); if (t[0] * n[0] + t[1] * n[1] + t[2] * n[2] < 0) ix.reverse(); }
    }
    if ((this.triangles += ix.length / 3) > LIMIT) throw new Error('This model is too large to show.');
    for (const i of ix) { g.pos.push(...all[i]); if (paint.texture) g.uv.push(tex ? st[i][0] : 0, tex ? st[i][1] : 0); }
  }
  line(pts: V3[], color: V3, size = 1.5) { const k = `${color}|${size}`; let l = this.lines.get(k); if (!l) this.lines.set(k, l = { color, size, pos: [] }); for (let i = 1; i < pts.length; i++) { const a = this.at(pts[i - 1]), b = this.at(pts[i]); if (Number.isFinite(a[0] + a[1] + a[2] + b[0] + b[1] + b[2])) l.pos.push(...a, ...b); } }
  box(at: V3, size: V3, paint: Paint) { const [x, y, z] = at, [w, d, h] = size, p = (i: number): V3 => [x + (i & 1 ? w : 0), y + (i & 2 ? d : 0), z + (i & 4 ? h : 0)]; for (const f of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) this.face([f.map(p)], paint); }
  done(): Mesh[] {
    const out: Mesh[] = [];
    // see-through parts last
    for (const { paint: p, pos, uv } of [...this.groups.values()].sort((a, b) => (b.paint.opacity ?? 1) - (a.paint.opacity ?? 1))) if (pos.length) out.push({ positions: Float32Array.from(pos), color: p.texture ? [1, 1, 1] : p.color, opacity: p.opacity, metal: p.metal, rough: p.rough ?? .85, ...(p.texture ? { texture: p.texture, uvs: Float32Array.from(uv) } : {}) });
    for (const l of this.lines.values()) if (l.pos.length) out.push({ positions: Float32Array.from(l.pos), mode: 'lines', color: l.color, size: l.size });
    if (!out.length) throw new Error('There is nothing to draw in this file.'); return out;
  }
}

export const num = (s: unknown) => { const v = typeof s === 'number' ? s : parseFloat(String(s ?? '')); return Number.isFinite(v) ? v : 0; };
