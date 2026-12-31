// One drawing surface for every drawing format here: lines that stay thin at any zoom, fills, letters, clipped parts. Y points up.
import { esc } from '../../core/bytes.ts';

/** x' = ax + cy + e, y' = bx + dy + f */
export type M = readonly [number, number, number, number, number, number];
export const ONE: M = [1, 0, 0, 1, 0, 0];
export const mul = (m: M, n: M): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const move = (x: number, y: number): M => [1, 0, 0, 1, x, y], turn = (a: number): M => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0], grow = (x: number, y = x): M => [x, 0, 0, y, 0, 0];
export const at = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const inverse = (m: M): M => { const d = m[0] * m[3] - m[1] * m[2] || 1e-300; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
export const size = (m: M) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

/** Path in one flat list: 0 x y starts, 1 x y draws, 2 x1 y1 x2 y2 x y bends, 3 closes. */
export type Path = number[];
const LEN = [3, 3, 7, 1];
export function poly(p: ArrayLike<number>, closed = false, out: Path = []): Path { for (let i = 0; i + 1 < p.length; i += 2) out.push(i ? 1 : 0, p[i], p[i + 1]); if (closed && p.length > 2) out.push(3); return out; }
export function mapped(p: Path, m: M): Path { if (m === ONE) return p; const out: Path = new Array(p.length); for (let i = 0; i < p.length;) { const n = LEN[p[i]]; out[i] = p[i]; for (let k = 1; k < n; k += 2) { const x = p[i + k], y = p[i + k + 1]; out[i + k] = m[0] * x + m[2] * y + m[4]; out[i + k + 1] = m[1] * x + m[3] * y + m[5]; } i += n; } return out; }
/** Part of an ellipse as curves. go: carry on from where the path is. */
export function arc(cx: number, cy: number, rx: number, ry: number, rot: number, from: number, sweep: number, out: Path = [], go = false): Path {
  if (![cx, cy, rx, ry, rot, from, sweep].every(Number.isFinite)) return out; sweep = Math.max(-2 * Math.PI, Math.min(2 * Math.PI, sweep));
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 4) - 1e-9)), d = sweep / n, k = 4 / 3 * Math.tan(d / 4), c = Math.cos(rot), s = Math.sin(rot), pt = (x: number, y: number) => { out.push(cx + x * rx * c - y * ry * s, cy + x * rx * s + y * ry * c); };
  out.push(go ? 1 : 0); pt(Math.cos(from), Math.sin(from));
  for (let i = 0; i < n; i++) { const a = from + i * d, b = a + d, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b); out.push(2); pt(ca - k * sa, sa + k * ca); pt(cb + k * sb, sb - k * cb); pt(cb, sb); }
  if (!go && Math.abs(Math.abs(sweep) - 2 * Math.PI) < 1e-9) out.push(3); return out;
}
/** From the point before to x2, y2 with a bulge (the tangent of a quarter of the angle). */
export function bulge(x1: number, y1: number, x2: number, y2: number, b: number, out: Path): Path {
  const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy); if (!b || l < 1e-12 || !Number.isFinite(b)) { out.push(1, x2, y2); return out; }
  const f = (1 / b - b) / 4, cx = (x1 + x2) / 2 - dy * f, cy = (y1 + y2) / 2 + dx * f, r = Math.hypot(x1 - cx, y1 - cy); if (r > l * 1e6) { out.push(1, x2, y2); return out; }
  return arc(cx, cy, r, r, 0, Math.atan2(y1 - cy, x1 - cx), 4 * Math.atan(b), out, true);
}
/** Straight pieces only: a list of runs, each x y x y ... */
export function flat(p: Path, steps = 6): number[][] {
  const out: number[][] = []; let c: number[] = [];
  for (let i = 0; i < p.length;) { const o = p[i]; if (o === 0) { if (c.length > 2) out.push(c); c = [p[i + 1], p[i + 2]]; } else if (o === 1) c.push(p[i + 1], p[i + 2]); else if (o === 3) { if (c.length > 2) c.push(c[0], c[1]); } else { const x = c[c.length - 2], y = c[c.length - 1]; for (let k = 1; k <= steps; k++) { const t = k / steps, u = 1 - t, a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, e = t * t * t; c.push(a * x + b * p[i + 1] + d * p[i + 3] + e * p[i + 5], a * y + b * p[i + 2] + d * p[i + 4] + e * p[i + 6]); } } i += LEN[o]; }
  if (c.length > 2) out.push(c); return out;
}
export type Mark = { at: number; draw(m: M): void };
export const patience = { dashes: 400000 };
/** Cuts a path into dashes. Lengths: drawn above 0, gap below 0, dot at 0. Marks sit along the pattern (letters in a gas line). */
export function dash(p: Path, pat: number[], marks: Mark[] = []): Path {
  const full = pat.reduce((a, b) => a + Math.abs(b), 0); if (!(full > 0) || pat.length < 2) return p; const out: Path = [];
  for (const r of flat(p, 16)) {
    let len = 0; for (let i = 2; i < r.length; i += 2) len += Math.hypot(r[i] - r[i - 2], r[i + 1] - r[i - 1]);
    const n = len / full * pat.length; if (!(len > 0)) continue; if (len < full || n > 20000 || (patience.dashes -= n) < 0) { poly(r, false, out); continue; }
    // As a plotter does it: the pattern is centred so both ends begin with ink.
    let k = 0, first = pat[0] > 0 ? pat[0] : 0, left = (len % full + first) / 2 || first; if (left > first && first) left = first; if (!first) left = 0;
    let x = r[0], y = r[1], down = pat[0] >= 0, run = 0; if (down) out.push(0, x, y); if (down && left <= 0) { out.push(1, x, y); k = 1 % pat.length; left = Math.abs(pat[k]); down = pat[k] > 0; }
    const drop = (bx: number, by: number, a: number) => { for (const m of marks) if (m.at === k) m.draw(mul(move(bx, by), turn(a))); };
    for (let i = 2; i < r.length; i += 2) {
      const X = r[i], Y = r[i + 1]; let l = Math.hypot(X - x, Y - y); if (!(l > 0)) continue; const ux = (X - x) / l, uy = (Y - y) / l;
      while (l > left) { x += ux * left; y += uy * left; l -= left; run += left; if (down) out.push(1, x, y); drop(x, y, Math.atan2(uy, ux)); let guard = 0; do { k = (k + 1) % pat.length; left = Math.abs(pat[k]); if (pat[k] === 0) { out.push(0, x, y, 1, x, y); drop(x, y, Math.atan2(uy, ux)); } } while (left === 0 && ++guard < pat.length); down = pat[k] > 0; if (down) out.push(0, x, y); }
      left -= l; run += l; x = X; y = Y; if (down) out.push(1, x, y);
    }
  }
  return out;
}

export interface Words { s: string; m: M; font?: string; bold?: boolean; italic?: boolean; anchor?: 'start' | 'middle' | 'end'; length?: number; color: string }
interface Box { x: number; y: number; r: number; b: number }
type Item = { line: Path; color: string; w: number; cap: number } | { fill: Path; color: string; even: boolean; alpha: number } | { words: Words } | { image: string; m: M } | { clip: Path; on: Sheet };
const none = (): Box => ({ x: Infinity, y: Infinity, r: -Infinity, b: -Infinity }), hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
export const rgb = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`, rgbOf = (n: number) => rgb(n >> 16 & 255, n >> 8 & 255, n & 255);
export const DARK = '#1b1d21', PAPER = '#ffffff';
/** Ink that would vanish on its paper is moved just far enough to be seen. */
function seen(c: string, paper: string): string {
  if (c.length !== 7) return c; const v = (s: string) => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)), a = v(c), p = v(paper), l = (q: number[]) => q[0] * .3 + q[1] * .55 + q[2] * .15, d = l(a), e = l(p);
  if (e < 128) { const need = e + 46; if (d >= need) return c; const t = Math.min(1, (need - d) / (255 - d)); return rgb(a[0] + (255 - a[0]) * t, a[1] + (255 - a[1]) * t, a[2] + (255 - a[2]) * t); }
  return d > 232 && Math.max(...a) - Math.min(...a) < 40 ? rgb(a[0] * .75, a[1] * .75, a[2] * .75) : c;
}
const FONT = "font-family";
export class Sheet {
  items: Item[] = []; box = none(); points = 0; private open = new Map<string, Item & { line: Path }>(); readonly root: Sheet;
  constructor(root?: Sheet) { this.root = root ?? this; }
  private see(p: Path) { const b = this.box; for (let i = 0; i < p.length;) { const n = LEN[p[i]]; for (let k = 1; k < n; k += 2) { const x = p[i + k], y = p[i + k + 1]; if (x < b.x) b.x = x; if (x > b.r) b.r = x; if (y < b.y) b.y = y; if (y > b.b) b.b = y; } i += n; } }
  private sane(p: Path) { if ((this.root.points += p.length) > 3e7) throw new Error('This drawing is too big to show.'); for (let i = 0; i < p.length; i++) if (!(Math.abs(p[i]) < 1e15)) return false; return p.length > 3; }
  /** w: 0 a hairline, below 0 pixels on the screen, above 0 a width in the drawing's own units. */
  line(p: Path, color: string, w = 0, cap = 0) {
    if (!this.sane(p)) return; this.see(p); const k = `${color} ${w} ${cap}`; let o = this.open.get(k); if (!o || o.line.length > 60000) { o = { line: [], color, w, cap }; this.items.push(o); this.open.set(k, o); } for (let i = 0; i < p.length; i++) o.line.push(p[i]);
  }
  fill(p: Path, color: string, even = true, alpha = 1) {
    if (!this.sane(p)) return; this.see(p); this.open.clear(); const last = this.items[this.items.length - 1];
    if (!even && last && 'fill' in last && !last.even && last.color === color && last.alpha === alpha && alpha === 1 && last.fill.length < 60000) for (let i = 0; i < p.length; i++) last.fill.push(p[i]); else this.items.push({ fill: p.slice(), color, even, alpha });
  }
  words(w: Words, width: number, up = .74, down = .2) { if (!w.s.trim() || !w.m.every(Number.isFinite) || Math.abs(w.m[0]) + Math.abs(w.m[1]) + Math.abs(w.m[2]) + Math.abs(w.m[3]) < 1e-12 || Math.max(...w.m.map(Math.abs)) > 1e15) return; this.root.points += 20; const l = w.anchor === 'middle' ? -width / 2 : w.anchor === 'end' ? -width : 0, q: Path = []; for (const [x, y] of [[l, -down], [l + width, -down], [l + width, up], [l, up]]) q.push(q.length ? 1 : 0, ...at(w.m, x, y)); this.see(q); this.items.push({ words: w }); }
  /** A picture on the unit square, its top edge at y = 1. */
  image(href: string, m: M) { if (!m.every(Number.isFinite)) return; this.see(mapped([0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1], m)); this.open.clear(); this.items.push({ image: href, m }); }
  clip(p: Path, on: Sheet) { if (!on.items.length) return; const c = new Sheet(); c.see(p); const b = { x: Math.max(c.box.x, on.box.x), y: Math.max(c.box.y, on.box.y), r: Math.min(c.box.r, on.box.r), b: Math.min(c.box.b, on.box.b) }; if (b.r < b.x || b.b < b.y) return; this.see([0, b.x, b.y, 1, b.r, b.b]); this.open.clear(); this.items.push({ clip: p, on }); }
  get empty() { return !this.items.length || !(this.box.r >= this.box.x); }

  page(o: { name?: string; paper?: string; box?: [number, number, number, number]; margin?: number; under?: string } = {}) {
    if (this.empty && !o.box) throw new Error('This drawing is empty.'); let { x, y, r, b } = this.box; if (o.box) [x, y, r, b] = o.box; const big = Math.max(r - x, b - y) || 1, pad = (o.margin ?? .03) * big; x -= pad; y -= pad; r += pad; b += pad;
    if (r - x < big * .02) { const c = (x + r) / 2; x = c - big * .01; r = c + big * .01; } if (b - y < big * .02) { const c = (y + b) / 2; y = c - big * .01; b = c + big * .01; }
    const S = 2e6 / Math.max(r - x, b - y), W = Math.round((r - x) * S), H = Math.round((b - y) * S), paper = o.paper ?? DARK, X = (v: number) => Math.round((v - x) * S), Y = (v: number) => Math.round((b - v) * S), n4 = (v: number) => +v.toPrecision(7); let ids = 0; const defs: string[] = [];
    const d = (p: Path) => { let s = '', px = 0, py = 0; const parts: string[] = []; for (let i = 0; i < p.length;) { const o = p[i]; if (o === 3) { s += 'z'; i++; if (i < p.length && p[i] !== 0) i += 0; continue; } const n = LEN[o]; if (o === 0) { px = X(p[i + 1]); py = Y(p[i + 2]); s += `M${px} ${py}`; } else if (o === 1) { const a = X(p[i + 1]), c = Y(p[i + 2]); s += a === px && c !== py ? `v${c - py}` : c === py && a !== px ? `h${a - px}` : `l${a - px} ${c - py}`; px = a; py = c; } else { const a = X(p[i + 5]), c = Y(p[i + 6]); s += `c${X(p[i + 1]) - px} ${Y(p[i + 2]) - py} ${X(p[i + 3]) - px} ${Y(p[i + 4]) - py} ${a - px} ${c - py}`; px = a; py = c; } i += n; if (s.length > 8000) { parts.push(s); s = ''; } } parts.push(s); return parts.join(''); };
    const draw = (sh: Sheet): string => sh.items.map(i => {
      if ('line' in i) { const c = seen(i.color, paper); return `<path d="${d(i.line)}" fill="none" stroke="${c}" stroke-linejoin="round" ${i.w * S * 8e-4 > 1.2 ? `stroke-width="${Math.round(i.w * S)}"${i.cap ? ' stroke-linecap="round"' : ''}` : `stroke-width="${i.w < 0 ? +(-i.w).toFixed(2) : 1}" stroke-linecap="round" vector-effect="non-scaling-stroke"`}/>`; }
      if ('fill' in i) return `<path d="${d(i.fill)}" fill="${seen(i.color, i.color === paper ? '#808080' : paper)}"${i.even ? ' fill-rule="evenodd"' : ''}${i.alpha < 1 ? ` fill-opacity="${n4(i.alpha)}"` : ''}/>`;
      if ('words' in i) { const t = i.words, m = t.m; return `<text transform="matrix(${[m[0] * S / 100, -m[1] * S / 100, -m[2] * S / 100, m[3] * S / 100].map(n4).join(' ')} ${X(m[4])} ${Y(m[5])})" font-size="100" ${FONT}="${esc(t.font ?? SANS)}"${t.bold ? ' font-weight="700"' : ''}${t.italic ? ' font-style="italic"' : ''}${t.anchor && t.anchor !== 'start' ? ` text-anchor="${t.anchor}"` : ''}${t.length ? ` textLength="${n4(t.length * 100)}" lengthAdjust="spacingAndGlyphs"` : ''} fill="${seen(t.color, paper)}" xml:space="preserve">${esc(clean(t.s))}</text>`; }
      if ('image' in i) { const m = i.m; return `<image width="1" height="1" preserveAspectRatio="none" transform="matrix(${[m[0] * S, -m[1] * S, -m[2] * S, m[3] * S].map(n4).join(' ')} ${X(m[4])} ${Y(m[5])}) translate(0 -1)" href="${i.image}"/>`; }
      const id = `c${ids++}`; defs.push(`<clipPath id="${id}"><path clip-rule="evenodd" d="${d(i.clip)}"/></clipPath>`); return `<g clip-path="url(#${id})">${draw(i.on)}</g>`;
    }).join('');
    const body = draw(this), k = 1600 / 2e6;
    return { w: Math.max(1, W * k), h: Math.max(1, H * k), name: o.name, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${o.under ? `<rect width="${W}" height="${H}" fill="${o.under}"/>` : ''}${body}</svg>` };
  }
}
const clean = (s: string) => s.replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '');
export const SANS = "Arial, 'Liberation Sans', 'Helvetica Neue', Helvetica, sans-serif", SERIF = "'Times New Roman', 'Liberation Serif', Times, serif", MONO = "'Courier New', 'Liberation Mono', Menlo, monospace";
export type Drawn = ReturnType<Sheet['page']>;
/** One picture on the canvas, or named sheets to choose from. */
export const canvas = (p: Drawn[], background = DARK) => ({ kind: 'boards' as const, background, boards: p.map(b => ({ ...b, x: 0, y: 0, ...(p.length > 1 ? { page: b.name } : {}) })) });
