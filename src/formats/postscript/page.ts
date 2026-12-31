import { zlibSync } from 'fflate';
import type { Bytes } from '../../core/types.ts';

/* Paths are flat lists in device space, y up: 0 x y moves, 1 x y draws, 2 x1 y1 x2 y2 x3 y3 curves, 3 closes. */
export type Path = number[]; export type M6 = [number, number, number, number, number, number]; export type Box = [number, number, number, number];
export const LEN = [3, 3, 7, 1];
export const mul = (a: ArrayLike<number>, b: ArrayLike<number>): M6 => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
export const inv = (m: ArrayLike<number>): M6 | null => { const d = m[0] * m[3] - m[1] * m[2]; if (!d || !Number.isFinite(d)) return null; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
export const map = (p: Path, m: ArrayLike<number>, out: Path = []): Path => { const [a, b, c, d, e, f] = m as M6; for (let i = 0; i < p.length;) { const o = p[i], n = LEN[o]; out.push(o); for (let k = 1; k < n; k += 2) { const x = p[i + k], y = p[i + k + 1]; out.push(a * x + c * y + e, b * x + d * y + f); } i += n; } return out; };
export const boxOf = (p: Path): Box => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i < p.length;) { const n = LEN[p[i]]; for (let k = 1; k < n; k += 2) { const x = p[i + k], y = p[i + k + 1]; if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } i += n; } return [a, b, c, d]; };
export const meet = (a: Box, b: Box): Box => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
export const rectPath = (b: Box): Path => [0, b[0], b[1], 1, b[2], b[1], 1, b[2], b[3], 1, b[0], b[3], 3];
export const nf = (v: number) => { const r = Math.round(v * 10) / 10; return r === 0 ? '0' : String(r); }, nm = (v: number) => { const r = +v.toPrecision(6); return Math.abs(r) < 1e-9 ? '0' : String(r); };
const flip = (m: ArrayLike<number>) => `matrix(${nm(m[0])} ${nm(-m[1])} ${nm(-m[2])} ${nm(m[3])} ${nm(m[4])} ${nm(-m[5])})`;
/** For things whose own y already points down. */
export const flipIn = (m: ArrayLike<number>) => `matrix(${nm(m[0])} ${nm(-m[1])} ${nm(m[2])} ${nm(-m[3])} ${nm(m[4])} ${nm(-m[5])})`;
export { flip };

/** SVG path data, relative where that is shorter. */
export function dOf(p: Path): string {
  let s = '', last = -1, x = 0, y = 0, sx = 0, sy = 0; const q = (v: number) => Math.round(v * 10); const w = (v: number) => { const t = v / 10, r = t === 0 ? '0' : String(t); return r.startsWith('0.') ? r.slice(1) : r.startsWith('-0.') ? '-' + r.slice(2) : r; };
  const add = (c: string, ...v: number[]) => { let o = c; for (const n of v) { const t = w(n); if (t[0] !== '-' && (o !== c || !c)) o += ' '; o += t; } s += o; };
  for (let i = 0; i < p.length;) {
    const o = p[i];
    if (o === 3) { if (last !== 3 && last >= 0) s += 'z'; x = sx; y = sy; last = 3; i++; continue; }
    if (o === 0) { const nx = q(p[i + 1]), ny = q(-p[i + 2]); i += 3; if (p[i] === undefined || p[i] === 0) { last = 0; continue; } add('M', nx, ny); x = sx = nx; y = sy = ny; last = 0; continue; }
    if (last === 3) { s += 'M' + w(x) + ' ' + w(y); }
    if (o === 1) { const nx = q(p[i + 1]), ny = q(-p[i + 2]), dx = nx - x, dy = ny - y; if (!dx) add('v', dy); else if (!dy) add('h', dx); else add(last === 1 && /l[^a-zA-Z]*$/.test(s.slice(-24)) ? '' : 'l', dx, dy); if (dx && dy && last === 1) { /* joined above */ } x = nx; y = ny; last = 1; i += 3; }
    else { const v: number[] = []; for (let k = 1; k < 7; k += 2) v.push(q(p[i + k]) - x, q(-p[i + k + 1]) - y); add('c', ...v); x += v[4]; y += v[5]; last = 2; i += 7; }
  }
  return s;
}

export interface Clip { p: Path; eo: boolean; up: Clip | null; box: Box; rect: boolean; id: number }
interface Item { clip: Clip | null; k: 's' | 'f' | 'u' | 'r'; a: string; d: string }
interface Run { m: M6; t: string; x: number; y: number; w: number; em: number }
export interface Raster { w: number; h: number; rgba?: Uint8ClampedArray; jpeg?: Bytes; m: M6; clip: Clip | null; smooth: boolean }
let ids = 0; export const nextId = () => ++ids;

export class Layer {
  items: Item[] = []; used = new Set<number>(); defs: string[] = []; box: Box = [Infinity, Infinity, -Infinity, -Infinity]; runs: Run[] = []; size = 0; private pend: Raster | null = null; turn = [0, 0, 0, 0]; marks = 0;
  readonly glyphs: Map<number, string>; constructor(glyphs: Map<number, string>) { this.glyphs = glyphs; }
  get empty() { return !this.items.length && !this.pend; }
  /** Notes where ink goes. False when the clip hides all of it. */
  private sees(b: Box, clip: Clip | null) { if (clip) b = meet(b, clip.box); if (!(b[2] >= b[0] && b[3] >= b[1])) return false; const o = this.box; if (b[0] < o[0]) o[0] = b[0]; if (b[1] < o[1]) o[1] = b[1]; if (b[2] > o[2]) o[2] = b[2]; if (b[3] > o[3]) o[3] = b[3]; this.marks++; return true; }
  /** Rectangles that hold the whole mark need not cut it. */
  private trim(clip: Clip | null, b: Box): Clip | null { while (clip && clip.rect && clip.box[0] <= b[0] && clip.box[1] <= b[1] && clip.box[2] >= b[2] && clip.box[3] >= b[3]) clip = clip.up; return clip; }
  private add(it: Item) { this.flush(); const l = this.items[this.items.length - 1]; this.size += it.d.length + 24; if (this.size > 9e7) throw new RangeError('page too large'); if (l && l.k === it.k && l.a === it.a && l.clip === it.clip && l.d.length < 2e5 && it.k !== 'r') l.d += it.d; else this.items.push(it); }
  fill(p: Path, eo: boolean, paint: string, clip: Clip | null, own = '') { const b = boxOf(p); if (!this.sees(b, clip)) return; const d = dOf(p); if (d) this.add({ clip: this.trim(clip, b), k: 'f', a: `${paint}${eo ? ' fill-rule="evenodd"' : ''}`, d: `<path${own} d="${d}"/>` }); }
  stroke(p: Path, attr: string, half: number, clip: Clip | null, wrap?: { m: M6; d: Path }) { let b = boxOf(p); b = [b[0] - half, b[1] - half, b[2] + half, b[3] + half]; if (!this.sees(b, clip)) return; const c = this.trim(clip, b); if (wrap) { const d = dOf(wrap.d); if (d) this.add({ clip: c, k: 'r', a: '', d: `<path ${attr} transform="${flip(wrap.m)}" d="${d}"/>` }); } else { const d = dOf(p); if (d) this.add({ clip: c, k: 's', a: attr, d }); } }
  use(id: number, x: number, y: number, b: Box, paint: string, clip: Clip | null) { const c: Box = [b[0] + x, b[1] + y, b[2] + x, b[3] + y]; if (!this.sees(c, clip)) return; this.used.add(id); this.add({ clip: this.trim(clip, c), k: 'u', a: paint, d: `<use href="#g${id}" x="${nf(x)}" y="${nf(-y)}"/>` }); }
  raw(svg: string, b: Box, clip: Clip | null) { if (this.sees(b, clip)) this.add({ clip: this.trim(clip, b), k: 'r', a: '', d: svg }); }
  image(r: Raster) {
    const c = boxOf(map([0, 0, 0, 1, r.w, 0, 1, r.w, r.h, 1, 0, r.h], r.m)); if (!this.sees(c, r.clip)) return; const l = this.pend, t = r.m;
    // Print drivers cut pictures into strips. Put back together they show no seams.
    if (l?.rgba && r.rgba && l.w === r.w && l.clip === r.clip && l.smooth === r.smooth && [0, 1, 2, 3].every(i => Math.abs(l.m[i] - t[i]) < 1e-3 + Math.abs(t[i]) * .01) && Math.abs(l.m[4] + l.m[2] * l.h - t[4]) < .6 && Math.abs(l.m[5] + l.m[3] * l.h - t[5]) < .6 && l.w * (l.h + r.h) < 4e7) { const j = new Uint8ClampedArray(l.w * (l.h + r.h) * 4); j.set(l.rgba); j.set(r.rgba, l.rgba.length); l.rgba = j; l.h += r.h; return; }
    this.flush(); this.pend = r;
  }
  private flush() {
    const r = this.pend; if (!r) return; this.pend = null; const b = boxOf(map([0, 0, 0, 1, r.w, 0, 1, r.w, r.h, 1, 0, r.h], r.m)), sx = Math.hypot(r.m[0], r.m[1]), sy = Math.hypot(r.m[2], r.m[3]);
    const href = r.jpeg ? `data:image/jpeg;base64,${b64(r.jpeg)}` : `data:image/png;base64,${b64(png(r.w, r.h, r.rgba!))}`, crisp = !r.smooth && Math.max(sx, sy) > 14;
    this.add({ clip: this.trim(r.clip, b), k: 'r', a: '', d: `<image width="${r.w}" height="${r.h}" preserveAspectRatio="none"${crisp ? ' style="image-rendering:pixelated"' : ''} transform="${flipIn(r.m)}" href="${href}"/>` });
  }
  /** Words, kept beside the drawn letters so they can be found and copied. */
  say(m: M6, t: string, w: number, em: number) {
    if (!t.trim()) return; const n = Math.hypot(m[0], m[1]) || 1, ux = m[0] / n, uy = m[1] / n; this.turn[Math.abs(ux) > Math.abs(uy) ? (ux > 0 ? 0 : 2) : uy > 0 ? 1 : 3] += t.length; const l = this.runs[this.runs.length - 1];
    if (l && [0, 1, 2, 3].every(i => Math.abs(l.m[i] - m[i]) < Math.abs(em) * 1e-3 + 1e-6)) { const dx = m[4] - l.x, dy = m[5] - l.y, along = dx * ux + dy * uy, off = Math.abs(-dx * uy + dy * ux); if (off < em * .06 && along > -em * .3 && along < em * 2 && l.t.length < 400) { l.t += (along > em * .16 && !/\s$/.test(l.t) && !/^\s/.test(t) ? ' ' : '') + t; l.w += along + w; l.x = m[4] + ux * w; l.y = m[5] + uy * w; return; } }
    this.runs.push({ m, t, x: m[4] + ux * w, y: m[5] + uy * w, w, em });
  }
  body(): string {
    this.flush(); const out: string[] = [], clips = new Map<Clip, number>(); let open: Clip | null = null, grp = '';
    const need = (c: Clip): number => { let id = clips.get(c); if (id) return id; id = nextId(); clips.set(c, id); let up = c.up; while (up && up.rect && up.box[0] <= c.box[0] && up.box[1] <= c.box[1] && up.box[2] >= c.box[2] && up.box[3] >= c.box[3]) up = up.up; const u = up ? ` clip-path="url(#c${need(up)})"` : ''; this.defs.push(`<clipPath id="c${id}"${u}><path${c.eo ? ' clip-rule="evenodd"' : ''} d="${dOf(c.p) || 'M0 0z'}"/></clipPath>`); return id; };
    for (const it of this.items) {
      if (it.clip !== open) { if (grp) { out.push('</g>'); grp = ''; } if (open) out.push('</g>'); open = it.clip; if (open) out.push(`<g clip-path="url(#c${need(open)})">`); }
      if (it.k === 'f' || it.k === 'u') { if (grp !== it.a) { if (grp) out.push('</g>'); out.push(`<g ${it.a}>`); grp = it.a; } out.push(it.d); } else { if (grp) { out.push('</g>'); grp = ''; } out.push(it.k === 's' ? `<path ${it.a} d="${it.d}"/>` : it.d); }
    }
    if (grp) out.push('</g>'); if (open) out.push('</g>'); return out.join('');
  }
  defsText() { return [...this.used].map(i => this.glyphs.get(i) ?? '').join('') + this.defs.join(''); }
}

export function b64(b: Bytes) { let s = ''; for (let i = 0; i < b.length; i += 24573) s += btoa(String.fromCharCode(...b.subarray(i, i + 24573))); return s; }
const CRC = Int32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
export function png(w: number, h: number, rgba: Uint8ClampedArray): Uint8Array {
  let grey = true, solid = true; for (let i = 0; i < rgba.length && (grey || solid); i += 4) { if (rgba[i + 3] !== 255) solid = false; if (rgba[i] !== rgba[i + 1] || rgba[i] !== rgba[i + 2]) grey = false; }
  const n = grey && solid ? 1 : solid ? 3 : grey ? 2 : 4, row = w * n + 1, raw = new Uint8Array(row * h); for (let y = 0, i = 0; y < h; y++) { let o = y * row + 1; for (let x = 0; x < w; x++, i += 4) { raw[o++] = rgba[i]; if (n >= 3) { raw[o++] = rgba[i + 1]; raw[o++] = rgba[i + 2]; } if (!solid) raw[o++] = rgba[i + 3]; } }
  for (let y = h - 1; y > 0; y--) { const o = y * row; raw[o] = 2; for (let x = 1; x < row; x++) raw[o + x] -= raw[o - row + x]; }
  const z = zlibSync(raw, { level: 3 }), out = new Uint8Array(57 + z.length), v = new DataView(out.buffer); out.set([137, 80, 78, 71, 13, 10, 26, 10]); let p = 8;
  const chunk = (t: string, d: Uint8Array) => { v.setUint32(p, d.length); for (let i = 0; i < 4; i++) out[p + 4 + i] = t.charCodeAt(i); out.set(d, p + 8); let c = -1; for (let i = p + 4; i < p + 8 + d.length; i++) c = CRC[(c ^ out[i]) & 255] ^ c >>> 8; v.setInt32(p + 8 + d.length, ~c); p += 12 + d.length; };
  const hd = new Uint8Array(13), hv = new DataView(hd.buffer); hv.setUint32(0, w); hv.setUint32(4, h); hd[8] = 8; hd[9] = grey ? (solid ? 0 : 4) : solid ? 2 : 6; chunk('IHDR', hd); chunk('IDAT', z); chunk('IEND', new Uint8Array(0)); return out;
}
