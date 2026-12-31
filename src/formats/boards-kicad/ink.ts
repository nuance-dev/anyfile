// One layer of a board: strokes and filled shapes in millimetres, y down. Clear shapes (Gerber's eraser) are kept in order.
import { LETTERS } from './letters.ts';
export type Pt = [number, number];
export const f = (v: number) => { const s = v.toFixed(3); return s.includes('.') ? s.replace(/\.?0+$/, '') || '0' : s; };
export const rad = (d: number) => d * Math.PI / 180;
/** Turned counterclockwise as seen, y down. */
export const turn = (x: number, y: number, deg: number): Pt => { if (!deg) return [x, y]; const a = rad(deg), c = Math.cos(a), s = Math.sin(a); return [x * c + y * s, -x * s + y * c]; };
export const place = (p: Pt[], x: number, y: number, deg = 0, flip = false): Pt[] => p.map(q => { const t = turn(flip ? -q[0] : q[0], q[1], deg); return [t[0] + x, t[1] + y]; });
export const area = (p: Pt[]) => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return a / 2; };

/** Points along an arc from angle a over sweep s (radians, y down so positive is clockwise as seen). */
export function arc(cx: number, cy: number, r: number, a: number, s: number): Pt[] { const n = Math.max(2, Math.min(180, Math.ceil(Math.abs(s) / (r > 5 ? .05 : r > .6 ? .12 : .3)))), out: Pt[] = []; for (let i = 0; i <= n; i++) { const t = a + s * i / n; out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); } return out; }
/** Through three points. */
export function arc3(a: Pt, m: Pt, b: Pt): Pt[] {
  const d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1])); if (Math.abs(d) < 1e-9) return [a, b]; const A = a[0] ** 2 + a[1] ** 2, M = m[0] ** 2 + m[1] ** 2, B = b[0] ** 2 + b[1] ** 2;
  const cx = (A * (m[1] - b[1]) + M * (b[1] - a[1]) + B * (a[1] - m[1])) / d, cy = (A * (b[0] - m[0]) + M * (a[0] - b[0]) + B * (m[0] - a[0])) / d, T = 2 * Math.PI, w = (x: number) => ((x % T) + T) % T, sa = Math.atan2(a[1] - cy, a[0] - cx), sm = w(Math.atan2(m[1] - cy, m[0] - cx) - sa), sb = w(Math.atan2(b[1] - cy, b[0] - cx) - sa);
  const p = arc(cx, cy, Math.hypot(a[0] - cx, a[1] - cy), sa, sm <= sb ? sb : sb - T); p[0] = a; p[p.length - 1] = b; return p;
}
/** From a to b, bent by a sweep in radians (positive is clockwise as seen). */
export function bent(a: Pt, b: Pt, sweep: number): Pt[] { if (Math.abs(sweep) < 1e-4) return [a, b]; const dx = b[0] - a[0], dy = b[1] - a[1], k = 1 / (2 * Math.tan(sweep / 2)), cx = (a[0] + b[0]) / 2 - dy * k, cy = (a[1] + b[1]) / 2 + dx * k, p = arc(cx, cy, Math.hypot(a[0] - cx, a[1] - cy), Math.atan2(a[1] - cy, a[0] - cx), sweep); p[0] = a; p[p.length - 1] = b; return p; }
export function bezier(p: Pt[]): Pt[] { const out: Pt[] = []; for (let i = 0; i + 3 < p.length; i += 3) for (let t = i ? 1 : 0; t <= 16; t++) { const u = t / 16, v = 1 - u, g = (k: 0 | 1) => v ** 3 * p[i][k] + 3 * v * v * u * p[i + 1][k] + 3 * v * u * u * p[i + 2][k] + u ** 3 * p[i + 3][k]; out.push([g(0), g(1)]); } return out; }

export const rect = (w: number, h: number): Pt[] => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
/** Rounded, or cut, at the corners asked for: top left, top right, bottom right, bottom left. */
export function rrect(w: number, h: number, r: number, cut = 0, which = [true, true, true, true]): Pt[] {
  const m = Math.min(w, h) / 2; r = Math.max(0, Math.min(r, m)); cut = Math.min(cut, m * 2); const out: Pt[] = [], X = w / 2, Y = h / 2, c: [number, number, number][] = [[-1, -1, Math.PI], [1, -1, -Math.PI / 2], [1, 1, 0], [-1, 1, Math.PI / 2]];
  c.forEach(([sx, sy, a], i) => { if (cut && which[i]) { const p: Pt = [sx * (X - cut), sy * Y], q: Pt = [sx * X, sy * (Y - cut)]; i % 2 ? out.push(p, q) : out.push(q, p); } else if (r > 1e-6 && (cut || which[i])) out.push(...arc(sx * (X - r), sy * (Y - r), r, a, Math.PI / 2)); else out.push([sx * X, sy * Y]); });
  return out;
}
export const oval = (w: number, h: number) => rrect(w, h, Math.min(w, h) / 2);
export const ngon = (d: number, n: number, deg = 0): Pt[] => Array.from({ length: Math.max(3, Math.min(64, n)) }, (_, i) => { const a = rad(-deg) - 2 * Math.PI * i / n; return [d / 2 * Math.cos(a), d / 2 * Math.sin(a)]; });

/* The drawn letters */
interface Glyph { w: number; s: Pt[][] }
let glyphs: Map<string, Glyph> | null = null;
function letter(c: string): Glyph {
  if (!glyphs) { glyphs = new Map(); for (const l of LETTERS.split('\n')) { const s = l.slice(2).split(' ').filter(Boolean).map(t => { const p: Pt[] = []; for (let i = 0; i + 1 < t.length; i += 2) p.push([(t.charCodeAt(i) - 45) / 21, (t.charCodeAt(i + 1) - 60) / 21]); return p; }); glyphs.set(l[0], { w: s.length ? Math.max(...s.flat().map(p => p[0])) : (l.charCodeAt(1) - 48) / 21, s }); } }
  return glyphs.get(c) ?? glyphs.get({ '\u2126': 'Ω', '\u00b5': 'μ', '\u03bc': '\u00b5', '\t': ' ' }[c] ?? '?')!;
}
export interface Words { w: number; h: number; pen: number; deg?: number; hj?: number; vj?: number; mirror?: boolean; italic?: boolean; gap?: number }
/** Lettering as strokes. hj, vj: -1 left or top, 0 middle, 1 right or bottom, 2 for vj: the baseline. */
export function lettering(text: string, x: number, y: number, o: Words): Pt[][] {
  const lines = text.replace(/[~^_]\{([^}]*)\}/g, '$1').split(/\r?\n|\\n/).slice(0, 200), pitch = o.h * (o.gap ?? 1.62), out: Pt[][] = [], tall = o.h + (lines.length - 1) * pitch, vj = o.vj ?? 0, top = vj === -1 ? 0 : vj === 0 ? -tall / 2 : vj === 1 ? -tall : -o.h;
  lines.forEach((l, i) => {
    let at = 0; const s: Pt[][] = []; for (const c of l.slice(0, 2000)) { const g = letter(c); for (const p of g.s) s.push(p.map(q => [at + (q[0] + (o.italic ? q[1] / 8 : 0)) * o.w, q[1] * o.h])); at += (g.w + 4.2 / 21) * o.w; }
    at -= .2 * o.w; const dx = (o.hj ?? 0) < 0 ? 0 : (o.hj ?? 0) > 0 ? -at : -at / 2, base = top + o.h + i * pitch;
    for (const p of s) out.push(p.map(q => { const t = turn((q[0] + dx) * (o.mirror ? -1 : 1), base - q[1], o.deg ?? 0); return [t[0] + x, t[1] + y]; }));
  });
  return out;
}

interface Stage { clear: boolean; strokes: Map<string, string[]>; plain: string[]; holed: string[] }
const path = (p: Pt[], shut: boolean) => { let s = 'M', lx = NaN, ly = NaN, n = 0; for (const [x, y] of p) { const a = Math.round(x * 1000), b = Math.round(y * 1000); if (a === lx && b === ly) continue; s += (n++ ? ' ' : '') + a / 1000 + ' ' + b / 1000; lx = a; ly = b; } return n === 0 ? '' : s + (shut ? 'z' : n === 1 ? 'h0' : ''); };
export class Ink {
  x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity; count = 0; private stages: Stage[] = []; private on: Stage | null = null; private erasing = false;
  private stage() { if (!this.on || this.on.clear !== this.erasing) this.stages.push(this.on = { clear: this.erasing, strokes: new Map(), plain: [], holed: [] }); this.count++; return this.on; }
  private see(p: Pt[], r = 0) { if (this.erasing) return; for (const [x, y] of p) { if (x - r < this.x0) this.x0 = x - r; if (y - r < this.y0) this.y0 = y - r; if (x + r > this.x1) this.x1 = x + r; if (y + r > this.y1) this.y1 = y + r; } }
  get empty() { return !this.count; }
  /** Everything of another layer, on top. */
  take(o: Ink, wipe = false) { this.stages.push(...(wipe ? o.stages.map(s => ({ ...s, clear: true })) : o.stages)); this.on = null; this.count += o.count; this.x0 = Math.min(this.x0, o.x0); this.y0 = Math.min(this.y0, o.y0); this.x1 = Math.max(this.x1, o.x1); this.y1 = Math.max(this.y1, o.y1); }
  /** From here on, erase instead of draw. */
  erase(on: boolean) { this.erasing = on; }
  line(p: Pt[], w: number, shut = false) { if (!p.length || !p.every(q => Number.isFinite(q[0]) && Number.isFinite(q[1]))) return; const k = f(Math.max(w, .01)), d = path(p, shut), s = this.stage().strokes, l = s.get(k); if (l) l.push(d); else s.set(k, [d]); this.see(p, w / 2); }
  /** One ring, or a ring and its holes; grow makes it fatter all round. */
  fill(p: Pt[], holes: Pt[][] = [], grow = 0) {
    if (p.length < 3 || !p.every(q => Number.isFinite(q[0]) && Number.isFinite(q[1]))) return; if (holes.length) this.stage().holed.push([p, ...holes].map(r => path(r, true)).join('')); else this.stage().plain.push(path(area(p) < 0 ? [...p].reverse() : p, true)); this.see(p, Math.max(0, grow)); if (grow > 1e-6) this.line(p, grow * 2, true);
  }
  dot(x: number, y: number, r: number) { if (!(r > 0) || !Number.isFinite(x + y)) return; const a = f(r); this.stage().plain.push(`M${f(x - r)} ${f(y)}a${a} ${a} 0 1 1 ${f(2 * r)} 0a${a} ${a} 0 1 1 ${f(-2 * r)} 0z`); this.see([[x, y]], r); }
  words(t: string, x: number, y: number, o: Words) { for (const s of lettering(t, x, y, o)) this.line(s, o.pen); }
  /** Markup that takes its colour from whatever holds it, or, where something was erased, white and black for a mask. */
  get marks() {
    const two = this.erased; return this.stages.map(s => { let o = ''; if (s.plain.length) o += `<path stroke="none" d="${s.plain.join('')}"/>`; for (const h of s.holed) o += `<path stroke="none" fill-rule="evenodd" d="${h}"/>`; for (const [w, d] of s.strokes) o += `<path fill="none" stroke-width="${w}" d="${d.join('')}"/>`; return two ? `<g fill="${s.clear ? '#000' : '#fff'}" stroke="${s.clear ? '#000' : '#fff'}">${o}</g>` : o; }).join('');
  }
  get erased() { return this.stages.some(s => s.clear); }
}

/** Closed rings from loose pieces of outline. Pieces that never close are left out. */
export function rings(pieces: Pt[][]): Pt[][] {
  const out: Pt[][] = [], open: Pt[][] = [], near = (a: Pt, b: Pt, t: number) => Math.abs(a[0] - b[0]) <= t && Math.abs(a[1] - b[1]) <= t;
  for (const p of pieces) if (p.length > 1) (p.length > 3 && near(p[0], p[p.length - 1], .002) ? out : open).push(p);
  let left = open.slice(0, 60000).map(p => ({ p, used: false })); const key = (x: number, y: number) => `${x},${y}`, G = .05, grid = new Map<string, number[]>(); left.forEach((o, i) => { for (const q of [o.p[0], o.p[o.p.length - 1]]) { const k = key(Math.floor(q[0] / G), Math.floor(q[1] / G)), l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); } });
  const next = (q: Pt) => { let best = -1, bd = Infinity; const gx = Math.floor(q[0] / G), gy = Math.floor(q[1] / G); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of grid.get(key(gx + a, gy + b)) ?? []) { const o = left[i]; if (o.used) continue; const d = Math.min(Math.hypot(o.p[0][0] - q[0], o.p[0][1] - q[1]), Math.hypot(o.p[o.p.length - 1][0] - q[0], o.p[o.p.length - 1][1] - q[1])); if (d < bd) { bd = d; best = i; } } return bd <= G ? best : -1; };
  const loose: Pt[][] = [];
  for (const o of left) { if (o.used) continue; o.used = true; let run = [...o.p]; for (let side = 0; side < 2; side++) { for (;;) { const e = run[run.length - 1]; if (run.length > 3 && near(run[0], e, G)) break; const i = next(e); if (i < 0) break; const n = left[i]; n.used = true; const d0 = Math.hypot(n.p[0][0] - e[0], n.p[0][1] - e[1]), d1 = Math.hypot(n.p[n.p.length - 1][0] - e[0], n.p[n.p.length - 1][1] - e[1]); for (const q of (d0 <= d1 ? n.p : [...n.p].reverse()).slice(1)) run.push(q); } if (run.length > 3 && near(run[0], run[run.length - 1], G)) break; run.reverse(); } (near(run[0], run[run.length - 1], G) && run.length > 3 ? out : loose).push(run); }
  // What is left nearly closes in hand-drawn outlines: allow a gap that is small beside the piece.
  for (const l of loose) { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const [x, y] of l) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } if (l.length > 3 && Math.hypot(l[0][0] - l[l.length - 1][0], l[0][1] - l[l.length - 1][1]) < .06 * Math.hypot(x1 - x0, y1 - y0)) out.push(l); }
  // The same ring drawn twice would undo itself.
  const seen = new Set<string>(), kept = out.filter(r => { const a = Math.abs(area(r)); if (a < .02) return false; let x = Infinity, y = Infinity; for (const q of r) { x = Math.min(x, q[0]); y = Math.min(y, q[1]); } const k = `${x.toFixed(1)},${y.toFixed(1)},${a.toFixed(0)}`; if (seen.has(k)) return false; seen.add(k); return true; });
  // Connector shapes that hang over the edge are not part of the board.
  const big = kept.reduce<Pt[] | null>((a, r) => !a || Math.abs(area(r)) > Math.abs(area(a)) ? r : a, null); return kept.filter(r => r === big || Math.abs(area(r)) > .02 * Math.abs(area(big!)) || within(r[0], big!) || within(r[r.length >> 1], big!));
}
export function within(q: Pt, r: Pt[]): boolean { let on = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > q[1] !== r[j][1] > q[1] && q[0] < (r[j][0] - r[i][0]) * (q[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) on = !on; return on; }
/** From a to b round a centre. The same point twice is a full circle. */
export function around(a: Pt, b: Pt, c: Pt, clockwise: boolean): Pt[] {
  const r = Math.hypot(a[0] - c[0], a[1] - c[1]), T = 2 * Math.PI; if (!(r > 1e-6) || r > 1e6) return [a, b]; const s = Math.atan2(a[1] - c[1], a[0] - c[0]), e = Math.atan2(b[1] - c[1], b[0] - c[0]); let d = (((e - s) % T) + T) % T; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-5) d = T; else if (!clockwise) d -= T; if (!clockwise && d === T) d = -T;
  const p = arc(c[0], c[1], r, s, d); p[0] = a; p[p.length - 1] = b; return p;
}
