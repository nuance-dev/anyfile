// Draws one page as SVG. Every reader here turns its own commands into these few. Points go through the matrix at once, so the page knows its own edges.
import { esc } from '../../core/bytes.ts';
import type { Bytes, Page } from '../../core/types.ts';

export type M = [number, number, number, number, number, number];
export const ID: M = [1, 0, 0, 1, 0, 0];
/** First b, then a. */
export const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export const inv = (m: M): M => { const d = m[0] * m[3] - m[1] * m[2] || 1e-12; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
export const at = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const move = (x: number, y: number): M => [1, 0, 0, 1, x, y];
export const scale = (x: number, y = x): M => [x, 0, 0, y, 0, 0];
export const turn = (a: number): M => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
export const size = (m: M) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]));
export const hex = (r: number, g: number, b: number) => '#' + ((1 << 24) + (clip8(r) << 16) + (clip8(g) << 8) + clip8(b)).toString(16).slice(1);
const clip8 = (v: number) => v < 0 || v !== v ? 0 : v > 255 ? 255 : Math.round(v);
/** Ink on coated paper, after the curve pdf.js fits to a press profile (Apache-2.0), with black kept black. */
export const cmyk = (c: number, m: number, y: number, k: number) => { const u = (v: number) => v < 0 || v !== v ? 0 : v > 1 ? 1 : v; c = u(c); m = u(m); y = u(y); k = 1 - u(k); const q = (v: number) => Math.max(0, Math.min(255, v)) * k; return hex(q(255 + c * (-4.387 * c + 54.486 * m + 18.823 * y - 285.233) + m * (1.715 * m - 27 * y - 5.497) + y * (-2.522 * y + 17.512)), q(255 + c * (8.841 * c + 60.118 * m + 6.871 * y - 79.297) + m * (-15.31 * m - 190.945) + y * (4.444 * y - 24.867)), q(255 + c * (.884 * c + 8.079 * m + 90 * y - 14.184) + m * (10.496 * m + (130 - 85 * c) * y - 112.239) + y * (-55 * y - 193.582))); };
export const hsb = (h: number, s: number, v: number) => { const f = (n: number) => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); }; return hex(f(5), f(3), f(1)); };
/** Mixes two "#rrggbb". */
export const mix = (a: string, b: string, t: number) => { const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16), f = (s: number) => (p >> s & 255) * (1 - t) + (q >> s & 255) * t; return hex(f(16), f(8), f(0)); };

export interface Style { fill?: string | null; fo?: number; stroke?: string | null; so?: number; w?: number; dash?: number[]; cap?: 'round' | 'square' | 'butt'; join?: 'round' | 'bevel' | 'miter'; miter?: number; rule?: 'evenodd' | 'nonzero'; blend?: string }
export interface Type { size: number; font?: string; bold?: boolean | number; italic?: boolean; under?: boolean; strike?: boolean; fill?: string | null; fo?: number; stroke?: string; sw?: number; anchor?: 'start' | 'middle' | 'end'; xs?: number[]; length?: number; gap?: number }
export type Stop = [at: number, color: string, opacity?: number];

export class Path {
  d = ''; x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity; px = 0; py = 0; m: M; private q: number; empty = true; private sx = 0; private sy = 0;
  constructor(m: M = ID, digits = 2) { this.m = m; this.q = 10 ** digits; }
  private p(x: number, y: number) { const m = this.m, X = m[0] * x + m[2] * y + m[4], Y = m[1] * x + m[3] * y + m[5]; if (!(Math.abs(X) < 1e9 && Math.abs(Y) < 1e9)) throw new Error('point out of range'); if (X < this.x0) this.x0 = X; if (X > this.x1) this.x1 = X; if (Y < this.y0) this.y0 = Y; if (Y > this.y1) this.y1 = Y; return `${Math.round(X * this.q) / this.q} ${Math.round(Y * this.q) / this.q}`; }
  to(x: number, y: number) { this.d += `M${this.p(x, y)}`; this.px = this.sx = x; this.py = this.sy = y; this.empty = false; return this; }
  line(x: number, y: number) { if (this.empty) return this.to(x, y); this.d += `L${this.p(x, y)}`; this.px = x; this.py = y; return this; }
  curve(a: number, b: number, c: number, d: number, x: number, y: number) { if (this.empty) this.to(a, b); this.d += `C${this.p(a, b)} ${this.p(c, d)} ${this.p(x, y)}`; this.px = x; this.py = y; return this; }
  quad(a: number, b: number, x: number, y: number) { const px = this.px, py = this.py; return this.curve(px + (a - px) * 2 / 3, py + (b - py) * 2 / 3, x + (a - x) * 2 / 3, y + (b - y) * 2 / 3, x, y); }
  close() { if (!this.empty) { this.d += 'Z'; this.px = this.sx; this.py = this.sy; } return this; }
  poly(p: ArrayLike<number>, closed = false) { for (let i = 0; i + 1 < p.length; i += 2) i ? this.line(p[i], p[i + 1]) : this.to(p[i], p[i + 1]); return closed ? this.close() : this; }
  rect(x: number, y: number, w: number, h: number, rx = 0, ry = rx) {
    if (!rx || !ry) return this.to(x, y).line(x + w, y).line(x + w, y + h).line(x, y + h).close();
    rx = Math.sign(w) * Math.min(Math.abs(rx), Math.abs(w) / 2); ry = Math.sign(h) * Math.min(Math.abs(ry), Math.abs(h) / 2); const k = .4477, X = x + w, Y = y + h;
    return this.to(x + rx, y).line(X - rx, y).curve(X - rx * k, y, X, y + ry * k, X, y + ry).line(X, Y - ry).curve(X, Y - ry * k, X - rx * k, Y, X - rx, Y).line(x + rx, Y).curve(x + rx * k, Y, x, Y - ry * k, x, Y - ry).line(x, y + ry).curve(x, y + ry * k, x + rx * k, y, x + rx, y).close();
  }
  /** Angles in radians, in the direction from x to y. join: how the start is reached. */
  arc(cx: number, cy: number, rx: number, ry: number, a: number, sweep: number, rot = 0, join: 'to' | 'line' | 'none' = 'to') {
    if (!Number.isFinite(sweep)) return this; sweep = Math.max(-Math.PI * 2, Math.min(Math.PI * 2, sweep)); const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-6)), s = sweep / n, k = 4 / 3 * Math.tan(s / 4), C = Math.cos(rot), S = Math.sin(rot);
    const pt = (u: number, v: number): [number, number] => [cx + u * rx * C - v * ry * S, cy + u * rx * S + v * ry * C];
    if (join !== 'none') { const p = pt(Math.cos(a), Math.sin(a)); join === 'to' ? this.to(...p) : this.line(...p); }
    for (let i = 0; i < n; i++) { const p = a + i * s, q = p + s, c0 = Math.cos(p), s0 = Math.sin(p), c1 = Math.cos(q), s1 = Math.sin(q); this.curve(...pt(c0 - k * s0, s0 + k * c0), ...pt(c1 + k * s1, s1 - k * c1), ...pt(c1, s1)); }
    return this;
  }
  ellipse(cx: number, cy: number, rx: number, ry = rx, rot = 0) { return this.arc(cx, cy, rx, ry, 0, Math.PI * 2, rot).close(); }
}

const SERIF = /times|roman|serif|georgia|garamond|palatino|book ?man|century(?! ?gothic)|cambria|minion|caslon|baskerv|bodoni|didot|goudy|trinity|homerton\.serif|ming|song|batang|sabon|utopia|charter|swiss.*serif/i, MONO = /courier|mono|consol|typewriter|corpus|terminal|fixed|lucida ?con|letter ?gothic|monaco|menlo|ocr|system.fixed/i, SCRIPT = /script|brush|hand|cursive|chancery|zapfino|kaufmann|mistral|comic/i;
/** The file's own font first, then the nearest kind of letter. */
export const face = (f = '') => { f = f.replace(/[\x00-\x1f"'<>&;{}\\]/g, '').trim(); const g = MONO.test(f) ? "'Courier New',Courier,'Liberation Mono',monospace" : /sans/i.test(f) || !SERIF.test(f) ? SCRIPT.test(f) ? "'Comic Sans MS',cursive" : "Arial,Helvetica,'Liberation Sans',sans-serif" : "'Times New Roman',Times,'Liberation Serif',serif"; return f && !g.includes(f) ? `'${f}',${/calibri/i.test(f) ? 'Carlito,' : /cambria/i.test(f) ? 'Caladea,' : ''}${g}` : g; };

export interface Pix { w: number; h: number; rgba?: Uint8Array | Uint8ClampedArray; blob?: { type: string; data: Bytes }; hard?: boolean }
export class Pen {
  out: string[] = []; defs: string[] = []; x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity; digits = 2; clip = ''; any = false; facts: Record<string, string> = {};
  private open = ''; private stack: { open: string; clip: string }[] = []; private n = 0; private seen = new Map<string, string>(); private pix: Pix[] = []; private room = 48e6;
  path(m?: M) { return new Path(m, this.digits); }
  private f(v: number) { const q = 10 ** this.digits; return Math.round(v * q) / q; }
  put(s: string) {
    if ((this.room -= s.length) < 0) throw new Error('drawing too large');
    if (this.open !== this.clip) { if (this.open) this.out.push('</g>'); this.open = this.clip; if (this.clip) this.out.push(`<g clip-path="url(#${this.clip})">`); } this.out.push(s); this.any = true;
  }
  private grow(x0: number, y0: number, x1: number, y1: number) { if (x0 < this.x0) this.x0 = x0; if (y0 < this.y0) this.y0 = y0; if (x1 > this.x1) this.x1 = x1; if (y1 > this.y1) this.y1 = y1; }
  css(s: Style) {
    let a = s.fill ? s.fill === '#000000' ? '' : ` fill="${s.fill}"` : ' fill="none"'; if (s.fill && s.fo !== undefined && s.fo < 1) a += ` fill-opacity="${Math.round(s.fo * 1000) / 1000}"`; if (s.fill && s.rule === 'evenodd') a += ' fill-rule="evenodd"';
    if (s.stroke) { a += ` stroke="${s.stroke}"`; const w = s.w ?? 1; if (w <= 0) a += ' vector-effect="non-scaling-stroke"'; else if (w !== 1) a += ` stroke-width="${Math.round(w * 1000) / 1000}"`; if (s.so !== undefined && s.so < 1) a += ` stroke-opacity="${Math.round(s.so * 1000) / 1000}"`; if (s.dash?.length && s.dash.some(v => v > 0) && s.dash.every(v => v >= 0 && Number.isFinite(v))) a += ` stroke-dasharray="${s.dash.map(v => this.f(v)).join(' ')}"`; if (s.cap && s.cap !== 'butt') a += ` stroke-linecap="${s.cap}"`; if (s.join && s.join !== 'miter') a += ` stroke-linejoin="${s.join}"`; else if (s.miter && s.miter !== 4) a += ` stroke-miterlimit="${Math.max(1, s.miter)}"`; }
    return a + (s.blend ? ` style="mix-blend-mode:${s.blend}"` : '');
  }
  draw(p: Path, s: Style, box = true) { if (p.empty || (!s.fill && !s.stroke)) return; const g = s.stroke ? Math.max(0, s.w ?? 1) / 2 : 0; if (box) this.grow(p.x0 - g, p.y0 - g, p.x1 + g, p.y1 + g); this.put(`<path d="${p.d}"${this.css(s)}/>`); }
  /** m puts the start of the baseline; y grows downwards in it. */
  text(m: M, t: string, s: Type) {
    t = t.replace(/[\x00-\x08\x0b-\x1f\ufffe\uffff]/g, '').replace(/[\t\n]/g, ' '); if (!t.trim() || !(s.size > 0)) return; const f = (v: number) => this.f(v), n = [...t].length, wide = s.xs?.length ? s.xs[s.xs.length - 1] - s.xs[0] + s.size * .5 : s.length ?? n * s.size * .5, x0 = s.xs?.length ? s.xs[0] : s.anchor === 'middle' ? -wide / 2 : s.anchor === 'end' ? -wide : 0;
    for (const [x, y] of [[x0, -s.size * .75], [x0 + wide, -s.size * .75], [x0, s.size * .2], [x0 + wide, s.size * .2]]) { const p = at(m, x, y); this.grow(p[0], p[1], p[0], p[1]); }
    const k = size(m), plain = Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9 && m[0] > 0 && Math.abs(m[0] - m[3]) < 1e-6 * k, z = plain ? k : 1, r5 = (v: number) => Math.round(v * 1e5) / 1e5, pos = plain ? s.xs?.length ? `x="${s.xs.map(x => f(m[4] + x * k)).join(' ')}" y="${f(m[5])}"` : `x="${f(m[4])}" y="${f(m[5])}"` : `transform="matrix(${m.slice(0, 4).map(r5).join(' ')} ${f(m[4])} ${f(m[5])})"${s.xs?.length ? ` x="${s.xs.map(f).join(' ')}"` : ''}`;
    let a = ` font-family="${face(s.font)}" font-size="${f(s.size * z)}"`; if (s.bold) a += ` font-weight="${s.bold === true ? 'bold' : s.bold}"`; if (s.italic) a += ' font-style="italic"'; if (s.under || s.strike) a += ` text-decoration="${[s.under && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ')}"`;
    if (s.anchor && s.anchor !== 'start') a += ` text-anchor="${s.anchor}"`; if (s.length && s.length > 0 && !s.xs?.length && n > 1) a += ` textLength="${f(s.length * z)}" lengthAdjust="spacingAndGlyphs"`; if (s.gap) a += ` letter-spacing="${f(s.gap * z)}"`;
    a += s.fill === null ? ' fill="none"' : s.fill && s.fill !== '#000000' ? ` fill="${s.fill}"` : ''; if (s.fo !== undefined && s.fo < 1) a += ` fill-opacity="${s.fo}"`; if (s.stroke) a += ` stroke="${s.stroke}" stroke-width="${f((s.sw ?? 1) * z)}"`;
    this.put(`<text ${pos}${a} xml:space="preserve">${esc(t)}</text>`);
  }
  /** One line in several styles. The browser lays the pieces out one after the other, so a wrong guess of a width shows nowhere. */
  runs(m: M, rs: (Type & { t: string; up?: number })[], anchor: 'start' | 'middle' | 'end' = 'start', fill?: number) {
    rs = rs.map(r => ({ ...r, t: r.t.replace(/[\x00-\x08\x0b-\x1f\ufffe\uffff]/g, '').replace(/[\t\n]/g, ' ') })).filter(r => r.t && r.size > 0); if (!rs.some(r => r.t.trim())) return; const f = (v: number) => this.f(v), s = Math.max(...rs.map(r => r.size)), w = rs.reduce((n, r) => n + [...r.t].length * r.size * .5, 0), x0 = anchor === 'middle' ? -w / 2 : anchor === 'end' ? -w : 0;
    for (const [x, y] of [[x0, -s * .75], [x0 + w, -s * .75], [x0, s * .2], [x0 + w, s * .2]]) { const p = at(m, x, y); this.grow(p[0], p[1], p[0], p[1]); } const k = size(m), even = Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9 && m[0] > 0 && Math.abs(m[0] - m[3]) < 1e-6 * k, z = even ? k : 1, r5 = (v: number) => Math.round(v * 1e5) / 1e5; let up = 0;
    const css = (r: Type & { up?: number }) => ` font-family="${face(r.font)}" font-size="${f(r.size * z)}"${r.bold ? ' font-weight="bold"' : ''}${r.italic ? ' font-style="italic"' : ''}${r.under || r.strike ? ` text-decoration="${[r.under && 'underline', r.strike && 'line-through'].filter(Boolean).join(' ')}"` : ''}${r.fill === null ? ' fill="none"' : r.fill && r.fill !== '#000000' ? ` fill="${r.fill}"` : ''}${r.fo !== undefined && r.fo < 1 ? ` fill-opacity="${r.fo}"` : ''}${r.stroke ? ` stroke="${r.stroke}" stroke-width="${f((r.sw ?? 1) * z)}"` : ''}${r.gap ? ` letter-spacing="${f(r.gap * z)}"` : ''}`;
    const one = rs.length === 1 && !rs[0].up; this.put(`<text ${even ? `x="${f(m[4])}" y="${f(m[5])}"` : `transform="matrix(${m.slice(0, 4).map(r5).join(' ')} ${f(m[4])} ${f(m[5])})"`}${anchor === 'start' ? '' : ` text-anchor="${anchor}"`}${fill && anchor === 'start' ? ` textLength="${f(fill * z)}" lengthAdjust="spacing"` : ''}${one ? css(rs[0]) : ''} xml:space="preserve">${one ? esc(rs[0].t) : rs.map(r => { const dy = (up - (r.up ?? 0)) * z; up = r.up ?? 0; return `<tspan${dy ? ` dy="${f(dy)}"` : ''}${css(r)}>${esc(r.t)}</tspan>`; }).join('')}</text>`);
  }
  /** m takes the unit square, top left to bottom right, to the page. */
  image(p: Pix, m: M, o = 1, blend = '') {
    if (!(p.w > 0 && p.h > 0)) return; for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const q = at(m, x, y); this.grow(q[0], q[1], q[0], q[1]); } let i = this.pix.indexOf(p); if (i < 0) i = this.pix.push(p) - 1; const r = (v: number) => Math.round(v * 1e6) / 1e6;
    this.put(`<image width="${p.w}" height="${p.h}" preserveAspectRatio="none" transform="matrix(${r(m[0] / p.w)} ${r(m[1] / p.w)} ${r(m[2] / p.h)} ${r(m[3] / p.h)} ${r(m[4])} ${r(m[5])})"${o < 1 ? ` opacity="${o}"` : ''}${blend || p.hard ? ` style="${blend ? `mix-blend-mode:${blend};` : ''}${p.hard ? 'image-rendering:pixelated' : ''}"` : ''} href="\u0001${i}\u0002"/>`);
  }
  /** The address of a picture, for markup made elsewhere. */
  ref(p: Pix) { let i = this.pix.indexOf(p); if (i < 0) i = this.pix.push(p) - 1; return `\u0001${i}\u0002`; }
  /** Adds a definition once and gives its id. */
  def(s: (id: string) => string) { const k = s(''), had = this.seen.get(k); if (had) return had; const id = `d${++this.n}`; this.seen.set(k, id); const v = s(id); if ((this.room -= v.length) < 0) throw new Error('drawing too large'); this.defs.push(v); return id; }
  /** What is inside p, and inside the clip that was there. Null takes the clip away. */
  cut(p: Path | null, rule = 'nonzero', and = '') { this.clip = p ? this.def(id => `<clipPath id="${id}"${and ? ` clip-path="url(#${and})"` : ''}><path d="${p.d || 'M0 0'}"${rule === 'evenodd' ? ' clip-rule="evenodd"' : ''}/></clipPath>`) : and; return this.clip; }
  private stops(s: Stop[]) { return s.map(([a, c, o]) => `<stop offset="${Math.round(Math.min(1, Math.max(0, a)) * 1e4) / 1e4}" stop-color="${c}"${o !== undefined && o < 1 ? ` stop-opacity="${Math.round(o * 1000) / 1000}"` : ''}/>`).join(''); }
  private gm(m?: M) { return m ? ` gradientTransform="matrix(${m.map(v => +v.toPrecision(7)).join(' ')})"` : ''; }
  linear(x0: number, y0: number, x1: number, y1: number, s: Stop[], m?: M, spread = '') { const f = (v: number) => +v.toPrecision(7); return `url(#${this.def(id => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}"${this.gm(m)}${spread ? ` spreadMethod="${spread}"` : ''}>${this.stops(s)}</linearGradient>`)})`; }
  radial(cx: number, cy: number, r: number, s: Stop[], m?: M, spread = '') { const f = (v: number) => +v.toPrecision(7); return `url(#${this.def(id => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}"${this.gm(m)}${spread ? ` spreadMethod="${spread}"` : ''}>${this.stops(s)}</radialGradient>`)})`; }
  pattern(w: number, h: number, inside: string, m?: M) { return `url(#${this.def(id => `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${+w.toPrecision(7)}" height="${+h.toPrecision(7)}"${m ? ` patternTransform="matrix(${m.map(v => +v.toPrecision(7)).join(' ')})"` : ''}>${inside}</pattern>`)})`; }
  tile(p: Pix, w = p.w, h = p.h, m?: M) { let i = this.pix.indexOf(p); if (i < 0) i = this.pix.push(p) - 1; return this.pattern(w, h, `<image width="${w}" height="${h}" preserveAspectRatio="none" style="image-rendering:pixelated" href="\u0001${i}\u0002"/>`, m); }
  /** Lines at an angle in degrees, gap apart. */
  hatch(color: string, angles: number[], gap: number, w: number, back?: string | null) { const g = gap, c = angles.map(a => { const r = ((a % 180) + 180) % 180; return r === 0 ? `M0 ${g / 2}H${g}` : r === 90 ? `M${g / 2} 0V${g}` : r < 90 ? `M${-g / 2} ${g / 2}L${g / 2} ${-g / 2}M0 ${g}L${g} 0M${g / 2} ${g * 1.5}L${g * 1.5} ${g / 2}` : `M${-g / 2} ${g / 2}L${g / 2} ${g * 1.5}M0 0L${g} ${g}M${g / 2} ${-g / 2}L${g * 1.5} ${g / 2}`; }).join(''); return this.pattern(g, g, `${back ? `<rect width="${g}" height="${g}" fill="${back}"/>` : ''}<path d="${c}" fill="none" stroke="${color}" stroke-width="${w}"/>`); }
  /** Colour worked out dot by dot, for fills SVG has no word for. It lies under the shape as a clip. */
  raster(p: Path, s: Style, f: (x: number, y: number) => number[], most = 112) {
    const w = p.x1 - p.x0 || 1, h = p.y1 - p.y0 || 1, n = Math.min(most, Math.max(12, Math.ceil(Math.max(w, h) * 1.5))), W = Math.max(2, Math.round(w >= h ? n : n * w / h)), H = Math.max(2, Math.round(h >= w ? n : n * h / w)), a = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = f(p.x0 + (x + .5) / W * w, p.y0 + (y + .5) / H * h), i = (y * W + x) * 4; a[i] = c[0]; a[i + 1] = c[1]; a[i + 2] = c[2]; a[i + 3] = 255; }
    this.grow(p.x0, p.y0, p.x1, p.y1); const id = this.def(id => `<clipPath id="${id}"><path d="${p.d}"${s.rule === 'evenodd' ? ' clip-rule="evenodd"' : ''}/></clipPath>`); this.put(`<g clip-path="url(#${id})"${s.fo !== undefined && s.fo < 1 ? ` opacity="${s.fo}"` : ''}><image x="${this.f(p.x0)}" y="${this.f(p.y0)}" width="${this.f(w)}" height="${this.f(h)}" preserveAspectRatio="none" href="${this.ref({ w: W, h: H, rgba: a })}"/></g>`);
  }
  /** What was drawn, as markup for another pen: its pictures and definitions move over under new names. */
  inner(to: Pen) { while (this.stack.length) this.pop(); if (this.open) { this.out.push('</g>'); this.open = ''; } const key = `t${++to.n}`, fix = (s: string) => s.replace(/\u0001(\d+)\u0002/g, (_, i) => to.ref(this.pix[+i])).replace(/(id="|url\(#)d/g, `$1${key}d`); to.defs.push(...this.defs.map(fix)); return fix(this.out.join('')); }
  push(attr = '') { if (this.open) this.out.push('</g>'); if (this.clip) this.out.push(`<g clip-path="url(#${this.clip})">`); this.out.push(`<g${attr}>`); this.stack.push({ open: '', clip: this.clip }); this.open = ''; this.clip = ''; }
  pop() { const s = this.stack.pop(); if (!s) return; if (this.open) this.out.push('</g>'); this.out.push('</g>'); if (s.clip) this.out.push('</g>'); this.open = ''; this.clip = s.clip; }
  get box(): [number, number, number, number] { return [this.x0, this.y0, this.x1, this.y1]; }
  /** box: the paper, in drawing units. Left out, the paper is the drawing with a margin. k: page points for each unit. */
  async page(box?: [number, number, number, number] | null, name?: string, k = 1, back = '', snug = false): Promise<Page> {
    while (this.stack.length) this.pop(); if (this.open) { this.out.push('</g>'); this.open = ''; }
    if (!box) { if (!(this.x1 >= this.x0 && this.y1 >= this.y0)) throw new Error('nothing drawn'); const g = Math.max(this.x1 - this.x0, this.y1 - this.y0) * .04 || 1; box = [this.x0 - g, this.y0 - g, this.x1 + g, this.y1 + g]; }
    // A small drawing on a big empty sheet: the drawing is the page.
    if (snug && this.x1 > this.x0 && this.y1 > this.y0) { const g = Math.max(this.x1 - this.x0, this.y1 - this.y0) * .06, q = [Math.max(box[0], this.x0 - g), Math.max(box[1], this.y0 - g), Math.min(box[2], this.x1 + g), Math.min(box[3], this.y1 + g)]; if (q[2] > q[0] && q[3] > q[1] && (q[2] - q[0]) * (q[3] - q[1]) < (box[2] - box[0]) * (box[3] - box[1]) * .72) box = [this.x0 - g, this.y0 - g, this.x1 + g, this.y1 + g]; }
    const w = box[2] - box[0], h = box[3] - box[1]; if (!(w > 0 && h > 0 && w < 1e9 && h < 1e9)) throw new Error('no page size'); let u = k; const big = Math.max(w, h) * u; if (big < 200) u *= 200 / big; if (big > 20000) u *= 20000 / big;
    const urls: string[] = []; for (const p of this.pix) urls.push(await url(p)); const fill = (s: string) => s.replace(/\u0001(\d+)\u0002/g, (_, i) => urls[+i]);
    const r = (v: number) => +v.toFixed(4); return { w: w * u, h: h * u, name, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r(box[0])} ${r(box[1])} ${r(w)} ${r(h)}">${this.defs.length ? `<defs>${fill(this.defs.join(''))}</defs>` : ''}${back ? `<rect x="${r(box[0])}" y="${r(box[1])}" width="${r(w)}" height="${r(h)}" fill="${back}"/>` : ''}${fill(this.out.join(''))}</svg>` };
  }
}

const url = async (p: Pix) => { const b = p.blob ?? { type: 'image/png', data: await png(p.w, p.h, p.rgba!) }; return `data:${b.type};base64,${b64(b.data)}`; };
export function b64(b: Bytes) { let s = ''; for (let i = 0; i < b.length; i += 24573) s += btoa(String.fromCharCode(...b.subarray(i, Math.min(b.length, i + 24573)))); return s; }
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; return c; });
export async function png(w: number, h: number, rgba: Uint8Array | Uint8ClampedArray): Promise<Uint8Array> {
  const raw = new Uint8Array((w * 4 + 1) * h); for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()), out = new Uint8Array(57 + z.length), v = new DataView(out.buffer); let p = 8; out.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunk = (t: string, d: Uint8Array) => { v.setUint32(p, d.length); for (let i = 0; i < 4; i++) out[p + 4 + i] = t.charCodeAt(i); out.set(d, p + 8); let c = -1; for (let i = p + 4; i < p + 8 + d.length; i++) c = CRC[(c ^ out[i]) & 255] ^ c >>> 8; v.setUint32(p + 8 + d.length, ~c); p += 12 + d.length; };
  const head = new Uint8Array(13), hv = new DataView(head.buffer); hv.setUint32(0, w); hv.setUint32(4, h); head[8] = 8; head[9] = 6; chunk('IHDR', head); chunk('IDAT', z); chunk('IEND', new Uint8Array()); return out;
}
