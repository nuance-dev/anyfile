// Lines and rings in world units (0..1 across the globe), cut in short runs so that a frame only touches what the window can see.
import type { Bytes } from '../core/types.ts';
import { inflate } from '../core/bytes.ts';

const N = 48, R = Math.PI / 180;
/** Where the window is: world point of its corner, pixels per world unit, size. */
export interface Eye { x: number; y: number; s: number; w: number; h: number }
export type Place = [name: string, lon: number, lat: number, min: number, max: number];
export type Project = (lon: number, lat: number) => [number, number];

export const mercator: Project = (lon, lat) => [lon / 360 + .5, .5 - Math.log(Math.tan(Math.PI / 4 + Math.max(-85.0511, Math.min(85.0511, lat)) * R / 2)) / (2 * Math.PI)];
/** Seen from above a pole, for data Mercator would tear apart. sign is 1 for north. */
export const polar = (sign: number): Project => (lon, lat) => { const r = Math.tan((90 - Math.max(-50, sign * lat)) * R / 2) / Math.PI; return [.5 + r * Math.sin(lon * R), .5 + sign * r * Math.cos(lon * R)]; };
export const latOf = (y: number) => Math.atan(Math.sinh((.5 - y) * 2 * Math.PI)) / R;
export const metres = (a: number, b: number, c: number, d: number) => { const s = Math.sin((d - b) * R / 2), t = Math.sin((c - a) * R / 2); return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(s * s + Math.cos(b * R) * Math.cos(d * R) * t * t))); };

export class Shapes {
  /** part p owns the points part[p] .. part[p + 1] and the runs cut[p] .. cut[p + 1]. */
  readonly xy: Float64Array; readonly part: Uint32Array; readonly cut: Uint32Array; readonly box: Float64Array; readonly pbox: Float64Array; seam: Set<number> | null = null;
  constructor(xy: Float64Array, part: Uint32Array) {
    const n = part.length - 1; this.xy = xy; this.part = part; this.cut = new Uint32Array(n + 1); this.pbox = new Float64Array(n * 4);
    for (let p = 0; p < n; p++) this.cut[p + 1] = this.cut[p] + Math.max(1, Math.ceil((part[p + 1] - part[p] - 1) / N)); this.box = new Float64Array(this.cut[n] * 4);
    for (let p = 0; p < n; p++) { let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity; for (let c = this.cut[p]; c < this.cut[p + 1]; c++) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const a = part[p] + (c - this.cut[p]) * N, b = Math.min(a + N, part[p + 1] - 1); for (let i = a; i <= b; i++) { const x = xy[2 * i], y = xy[2 * i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } this.box.set([x0, y0, x1, y1], c * 4); X0 = Math.min(X0, x0); Y0 = Math.min(Y0, y0); X1 = Math.max(X1, x1); Y1 = Math.max(Y1, y1); } this.pbox.set([X0, Y0, X1, Y1], p * 4); }
  }
  get parts() { return this.part.length - 1; }

  /** Adds one part to the path. A run outside the window becomes one straight segment: it stays outside, so fills are still right. */
  trace(g: CanvasRenderingContext2D, p: number, e: Eye, k: number, closed: boolean, stroke = false) {
    const { xy, box, pbox } = this, s = e.s, ox = e.x - k, oy = e.y, m = 12 / s, l = ox - m, t = oy - m, r = ox + e.w / s + m, b = oy + e.h / s + m, q = p * 4;
    if (pbox[q] > r || pbox[q + 2] < l || pbox[q + 1] > b || pbox[q + 3] < t || pbox[q + 2] - pbox[q] < .4 / s && pbox[q + 3] - pbox[q + 1] < .4 / s) return false;
    const a = this.part[p], end = this.part[p + 1] - 1, seam = stroke ? this.seam : null; let lx = (xy[2 * a] - ox) * s, ly = (xy[2 * a + 1] - oy) * s, up = false; g.moveTo(lx, ly);
    for (let c = this.cut[p]; c < this.cut[p + 1]; c++) {
      const i0 = a + (c - this.cut[p]) * N, i1 = Math.min(i0 + N, end), o = c * 4;
      if (box[o] > r || box[o + 2] < l || box[o + 1] > b || box[o + 3] < t) { if (closed && !stroke) { lx = (xy[2 * i1] - ox) * s; ly = (xy[2 * i1 + 1] - oy) * s; g.lineTo(lx, ly); } else up = true; continue; }
      if (up) { lx = (xy[2 * i0] - ox) * s; ly = (xy[2 * i0 + 1] - oy) * s; g.moveTo(lx, ly); up = false; }
      for (let i = i0 + 1; i <= i1; i++) { const x = (xy[2 * i] - ox) * s, y = (xy[2 * i + 1] - oy) * s; if (seam?.has(i)) { g.moveTo(x, y); lx = x; ly = y; continue; } const dx = x - lx, dy = y - ly; if (dx * dx + dy * dy < .4 && i < end) continue; g.lineTo(x, y); lx = x; ly = y; }
    }
    if (closed && !stroke) g.closePath(); return true;
  }
  /** Even and odd crossings over a run of parts. */
  inside(p0: number, p1: number, x: number, y: number) { const { xy, box } = this; let on = false; for (let p = p0; p < p1; p++) { const q = p * 4; if (this.pbox[q + 1] > y || this.pbox[q + 3] < y || this.pbox[q + 2] < x) continue; for (let c = this.cut[p]; c < this.cut[p + 1]; c++) { const o = c * 4; if (box[o + 1] > y || box[o + 3] < y || box[o + 2] < x) continue; const i0 = this.part[p] + (c - this.cut[p]) * N, i1 = Math.min(i0 + N, this.part[p + 1] - 1); for (let i = i0; i < i1; i++) { const ay = xy[2 * i + 1], by = xy[2 * i + 3]; if (ay > y !== by > y && x < (xy[2 * i + 2] - xy[2 * i]) * (y - ay) / (by - ay) + xy[2 * i]) on = !on; } } } return on; }
  /** Nearest place on a run of parts, if closer than far. */
  near(p0: number, p1: number, x: number, y: number, far: number) { const { xy, box } = this; let best: { d: number; i: number; t: number } | null = null; for (let p = p0; p < p1; p++) for (let c = this.cut[p]; c < this.cut[p + 1]; c++) { const o = c * 4; if (box[o] > x + far || box[o + 2] < x - far || box[o + 1] > y + far || box[o + 3] < y - far) continue; const i0 = this.part[p] + (c - this.cut[p]) * N, i1 = Math.min(i0 + N, this.part[p + 1] - 1); for (let i = i0; i < i1; i++) { const ax = xy[2 * i], ay = xy[2 * i + 1], dx = xy[2 * i + 2] - ax, dy = xy[2 * i + 3] - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0, d = Math.hypot(x - ax - t * dx, y - ay - t * dy); if (d < far) { far = d; best = { d, i, t }; } } } return best; }
}

export interface Earth { layers: Record<string, Shapes & { kind: Uint8Array }>; countries: Place[]; seas: [...Place, number][]; lands: string[]; places: [string, number, number, number, number, number][] }
/** Reads a file written by map-earth.mjs. */
export async function earth(url: string, to: Project): Promise<Earth> {
  const b: Bytes = await inflate(new Uint8Array(await (await fetch(url)).arrayBuffer())), n = new DataView(b.buffer, b.byteOffset).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n))); let at = 4 + n;
  const v = () => { let r = 0, m = 1, c; do { c = b[at++]; r += (c & 127) * m; m *= 128; } while (c & 128); return r; }, z = () => { const n = v(); return n & 1 ? -(n + 1) / 2 : n / 2; }, layers: Earth['layers'] = {}, q: number = head.q;
  for (const name of head.layers as string[]) {
    const n = v(), part = new Uint32Array(n + 1), kind = new Uint8Array(n), seam = new Set<number>(); let xy = new Float64Array(1 << 16), k = 0, x = 0, y = 0;
    for (let p = 0; p < n; p++) { kind[p] = v(); const len = v(); if ((k + len) * 2 > xy.length) { const big = new Float64Array(Math.max(xy.length * 2, (k + len) * 2)); big.set(xy); xy = big; } for (let i = 0; i < len; i++) { const px = x, py = y; x += z(); y += z(); if (i && (px === x && Math.abs(x) === 180 * q || py < -89 * q && y < -89 * q)) seam.add(k); const w = to(x / q, y / q); xy[2 * k] = w[0]; xy[2 * k + 1] = w[1]; k++; } part[p + 1] = k; }
    layers[name] = Object.assign(new Shapes(xy.slice(0, k * 2), part), { kind, seam: seam.size ? seam : null });
  }
  return { layers, countries: head.countries ?? [], seas: head.seas ?? [], lands: head.lands ?? [], places: head.places };
}
