import { esc } from '../../core/bytes.ts';
import type { Page } from '../../core/types.ts';

/** A molecule as chemists write it. x runs right, y up. h: hydrogens written beside the symbol, worked out when missing. */
export interface GAtom { el: string; x: number; y: number; z: number; q?: number; iso?: number; h?: number; rad?: number; label?: string }
export interface GBond { a: number; b: number; o: number; s?: 'up' | 'down' | 'wavy' | 'either' }   // o: 1 2 3, 4 for a ring that shares, 8 for any, 9 for a dative bond; s: starts at a
export interface Graph { atoms: GAtom[]; bonds: GBond[]; name?: string; props?: Record<string, string>; solid?: boolean; note?: string }
export interface Art { svg: string; w: number; h: number; ox: number; oy: number }   // ox, oy: where the drawing's own zero lies

const U = 32, F = 15.5, LW = 1.55, INK = '#1b1c20', HUE: Record<string, string> = { O: '#d2343c', N: '#2b5cd0', S: '#a77b00', P: '#cf6a10', F: '#2a9455', Cl: '#2a9455', Br: '#96402a', I: '#6f3fb5', B: '#b9674a', Se: '#b9730a', Si: '#8a7146' };
const WIDE: Record<string, number> = { A: .667, B: .667, C: .722, D: .722, E: .667, F: .611, G: .778, H: .722, I: .278, J: .5, K: .667, L: .556, M: .833, N: .722, O: .778, P: .667, Q: .778, R: .722, S: .667, T: .611, U: .722, V: .667, W: .944, X: .667, Y: .667, Z: .611, f: .278, i: .222, j: .222, l: .222, m: .833, r: .333, s: .5, t: .278, w: .722, c: .5, k: .5, v: .5, x: .5, y: .5, z: .5, ' ': .278, '.': .278, ',': .278, '-': .333, '+': .584, '(': .333, ')': .333, "'": .191, '/': .278, ':': .278, '=': .584 };
export const width = (s: string, size: number) => { let w = 0; for (const c of s) w += WIDE[c] ?? .556; return w * size; };
const VAL: Record<string, number[]> = { H: [1], B: [3], C: [4], N: [3, 5], O: [2], F: [1], Si: [4], P: [3, 5], S: [2, 4, 6], Cl: [1, 3, 5, 7], Br: [1, 3, 5], I: [1, 3, 5, 7], Se: [2, 4, 6], As: [3, 5], Te: [2, 4, 6], Ge: [4] };
/** Hydrogens left unsaid. A charge moves an atom to its neighbour's row in the table: N+ binds like C. */
export function hidden(e: string, q: number, sum: number, rad = 0): number { let v = VAL[e]; if (!v) return 0; if (q) v = e === 'C' || e === 'Si' || e === 'Ge' ? [4 - Math.abs(q)] : e === 'B' ? [3 - q] : e === 'H' ? [0] : v.map(x => x + q); const t = v.find(x => x >= sum); return t === undefined ? 0 : Math.max(0, Math.floor(t - sum + 1e-6) - rad); }

/** Rings of up to eight, the smallest one through each bond. */
function rings(n: number, B: GBond[]): (number[] | null)[] {
  const near: number[][] = Array.from({ length: n }, () => []); B.forEach(b => { near[b.a].push(b.b); near[b.b].push(b.a); });
  return B.map(b => { const from = new Map([[b.a, -1]]); let q = [b.a]; for (let d = 0; d < 7 && q.length; d++) { const nx: number[] = []; for (const u of q) for (const v of near[u]) { if (u === b.a && v === b.b || from.has(v)) continue; from.set(v, u); if (v === b.b) { const r = [v]; let k = u; while (k >= 0) { r.push(k); k = from.get(k)!; } return r; } nx.push(v); } q = nx; } return null; });
}
type Box = [number, number, number, number];
const r1 = (x: number) => Math.round(x * 100) / 100;

export function sketch(g: Graph): Art {
  const { atoms: A, bonds: B } = g, n = A.length, near: GBond[][] = A.map(() => []); for (const b of B) { near[b.a].push(b); near[b.b].push(b); }
  const len = B.map(b => Math.hypot(A[b.a].x - A[b.b].x, A[b.a].y - A[b.b].y)).filter(l => l > 1e-6).sort((a, b) => a - b); let mid = len[len.length >> 1] || 0; if (!mid) { let m = Infinity; for (let i = 1; i < Math.min(n, 200); i++) m = Math.min(m, Math.hypot(A[i].x - A[0].x, A[i].y - A[0].y) || Infinity); mid = Number.isFinite(m) ? m / 2 : 1; } const k = U / mid, X = A.map(a => a.x * k), Y = A.map(a => -a.y * k), ring = rings(n, B), out: string[] = [], boxes: Box[][] = [], text: string[] = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const grow = (x: number, y: number, w = 0, h = 0) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h); };
  const put = (s: string, x: number, y: number, size: number, hue: string) => { text.push(`<text x="${r1(x)}" y="${r1(y)}" font-size="${size}" fill="${hue}">${esc(s)}</text>`); return width(s, size); };
  A.forEach((a, i) => {
    boxes[i] = []; grow(X[i], Y[i]); const mine = near[i], sum = mine.reduce((t, b) => t + (b.o === 4 ? 1.5 : b.o === 8 || b.o === 9 ? (b.o === 9 && b.a === i ? 0 : 1) : b.o), 0), q = a.q ?? 0, plain = a.el === 'C' && !a.label && !q && !a.iso && !a.rad; const h = a.h ?? hidden(a.el, q, mine.some(b => b.o === 4) ? Math.ceil(sum - .01) : sum, a.rad);
    const line = mine.length === 2 && plain && mine.every(b => b.o === 2); if (plain && mine.length && !line) return; if (line) { out.push(`<circle cx="${r1(X[i])}" cy="${r1(Y[i])}" r="1.9" fill="${INK}"/>`); return; }
    const hue = a.label ? INK : HUE[a.el] ?? INK, s = a.label ?? (a.el === 'X' ? '*' : a.el), sw = width(s, F), base = Y[i] + F * .36, small = F * .68; let dx = 0, dy = 0; for (const b of mine) { const j = b.a === i ? b.b : b.a, l = Math.hypot(X[j] - X[i], Y[j] - Y[i]) || 1; dx += (X[j] - X[i]) / l; dy += (Y[j] - Y[i]) / l; }
    const flip = !mine.length ? h && /^(O|S|F|Cl|Br|I|Se)$/.test(a.el) : dx > .15, xs = a.label && mine.length ? (dx > .15 ? X[i] - sw + width(s[s.length - 1], F) / 2 : X[i] - width(s[0], F) / 2) : X[i] - sw / 2, up = F * .86; let L = xs, R = xs + sw; put(s, xs, base, F, hue); boxes[i].push([xs, base - F * .74, sw, F * .76]); if (a.iso) { const w = width(String(a.iso), small); L -= w + .5; put(String(a.iso), L, base - F * .38, small, hue); boxes[i].push([L, base - up, w, F * .5]); }
    if (h && !a.label) {
      const hw = width('H', F), nw = h > 1 ? width(String(h), small) : 0, updown = !flip && mine.length === 2 && Math.abs(dx) < .3 && Math.abs(dy) > .3 && !q;   // between two bonds the hydrogen stands above or below
      if (updown) { const b = dy > 0 ? base - F * .82 : base + F * .82, hx = X[i] - hw / 2; put('H', hx, b, F, hue); if (h > 1) put(String(h), hx + hw, b + F * .22, small, hue); boxes[i].push([hx, b - F * .74, hw + nw, F * .76]); grow(hx - 1, b - F * .8, hw + nw + 2, F * 1.05); }
      else if (flip) { L -= hw + nw + .4; put('H', L, base, F, hue); if (h > 1) put(String(h), L + hw, base + F * .22, small, hue); boxes[i].push([L, base - F * .74, hw + nw, F * (h > 1 ? .96 : .76)]); } else { put('H', R + .4, base, F, hue); if (h > 1) put(String(h), R + .4 + hw, base + F * .22, small, hue); boxes[i].push([R, base - F * .74, hw + nw + .4, F * (h > 1 ? .96 : .76)]); R += hw + nw + .4; }
    }
    const c = (q ? (Math.abs(q) > 1 ? String(Math.abs(q)) : '') + (q > 0 ? '+' : '−') : '') + (a.rad ? '•'.repeat(Math.min(2, a.rad)) : ''); if (c) { const w = c.length * small * .58; put(c, R + .6, base - F * .4, small * 1.06, hue); boxes[i].push([R, base - up - 1, w, F * .5]); R += w + .6; } grow(L - 1, base - F, R - L + 2, F * 1.3);
  });
  const cut = (i: number, j: number): number => { let t = 0; const dx = X[j] - X[i], dy = Y[j] - Y[i], l = Math.hypot(dx, dy) || 1; for (const [x, y, w, h] of boxes[i]) { const p = 2.2; let a = 0, b = 1, ok = true; for (const [o, d, lo, hi] of [[X[i], dx, x - p, x + w + p], [Y[i], dy, y - p, y + h + p]]) { if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) ok = false; continue; } let u = (lo - o) / d, v = (hi - o) / d; if (u > v) [u, v] = [v, u]; a = Math.max(a, u); b = Math.min(b, v); } if (ok && a <= b && a * l < 14) t = Math.max(t, b); } return Math.min(t, .8); };
  const line = (x: number, y: number, u: number, v: number, extra = '') => out.push(`<path d="M${r1(x)} ${r1(y)}L${r1(u)} ${r1(v)}"${extra}/>`);
  B.forEach((b, bi) => {
    const { a: i, b: j } = b, dx = X[j] - X[i], dy = Y[j] - Y[i], l = Math.hypot(dx, dy); if (l < 1e-6) return; const t0 = cut(i, j), t1 = 1 - cut(j, i); if (t1 - t0 < .06) return; const P = (t: number, o = 0) => [X[i] + dx * t - dy / l * o, Y[i] + dy * t + dx / l * o] as const, seg = (o: number, a = t0, e = t1, x = '') => { const p = P(a, o), q = P(e, o); line(p[0], p[1], q[0], q[1], x); }, G = 5.2;
    if (b.s === 'up' && b.o === 1) { const p = P(t0, 0), q = P(t1, 3), r = P(t1, -3); out.push(`<path d="M${r1(p[0])} ${r1(p[1])}L${r1(q[0])} ${r1(q[1])}L${r1(r[0])} ${r1(r[1])}Z" fill="${INK}" stroke-width=".7"/>`); return; }
    if (b.s === 'down' && b.o === 1) { const m = Math.min(64, Math.max(4, Math.round((t1 - t0) * l / 3.4))); for (let q = 0; q <= m; q++) { const t = t0 + (t1 - t0) * q / m, w = .5 + 2.7 * (t - t0) / (t1 - t0), p = P(t, w), r = P(t, -w); line(p[0], p[1], r[0], r[1], ' stroke-width="1.15"'); } return; }
    if (b.s === 'wavy' && b.o === 1) { const m = 5; let d = ''; for (let q = 0; q < m; q++) { const s = t0 + (t1 - t0) * q / m, e = t0 + (t1 - t0) * (q + 1) / m, a = P(s), c = P((s + e) / 2, q & 1 ? -5 : 5), z = P(e); d += `${q ? '' : `M${r1(a[0])} ${r1(a[1])}`}Q${r1(c[0])} ${r1(c[1])} ${r1(z[0])} ${r1(z[1])}`; } out.push(`<path d="${d}"/>`); return; }
    if (b.o === 1) return seg(0); if (b.o === 8) return seg(0, t0, t1, ' stroke-dasharray="3 3"'); if (b.o === 9) { seg(0, t0, t1 - 5 / l); const p = P(t1), q = P(t1 - 7 / l, 3), r = P(t1 - 7 / l, -3); out.push(`<path d="M${r1(p[0])} ${r1(p[1])}L${r1(q[0])} ${r1(q[1])}L${r1(r[0])} ${r1(r[1])}Z" fill="${INK}" stroke="none"/>`); return; }
    if (b.o === 3) { seg(0); seg(4.4); seg(-4.4); return; }
    if (b.s === 'either') { const p = P(t0, 2.4), q = P(t1, -2.4), r = P(t0, -2.4), s = P(t1, 2.4); line(p[0], p[1], q[0], q[1]); line(r[0], r[1], s[0], s[1]); return; }
    // The second line goes inside the ring, or to the busier side.
    let side = 0; const rg = ring[bi]; if (rg) { let cx = 0, cy = 0; for (const q of rg) { cx += X[q] / rg.length; cy += Y[q] / rg.length; } side = Math.sign(-(cx - X[i]) * dy + (cy - Y[i]) * dx) || 1; } else for (const e of [i, j]) for (const c of near[e]) { if (c === b) continue; const o = c.a === e ? c.b : c.a, s = -(X[o] - X[i]) * dy + (Y[o] - Y[i]) * dx; side += Math.sign(Math.round(s)); }
    const di = near[i].length, dj = near[j].length; if (!rg && (di === 1 || dj === 1) && (boxes[i].length || boxes[j].length || di === 1 && dj === 1) || !rg && !side && di !== 2) { seg(G / 2); seg(-G / 2); return; } side = Math.sign(side) || 1;
    const trim = (e: number, o: number, t: number) => { if (boxes[e].length || near[e].length === 1) return t; const s = near[e].some(c => { if (c === b) return false; const w = c.a === e ? c.b : c.a; return (-(X[w] - X[i]) * dy + (Y[w] - Y[i]) * dx) * o > 1; }); return s ? .11 : 0; }; seg(0); seg(side * G, Math.max(trim(i, side, t0), t0), 1 - Math.max(trim(j, side, 1 - t1), 1 - t1), b.o === 4 ? ' stroke-dasharray="3.4 2.6"' : '');
  });
  return { svg: `<g fill="none" stroke="${INK}" stroke-width="${LW}" stroke-linecap="round" stroke-linejoin="round">${out.join('')}</g><g font-family="Helvetica,Arial,Liberation Sans,sans-serif">${text.join('')}</g>`, w: x1 - x0, h: y1 - y0, ox: x0, oy: y0 };
}
const paper = (w: number, h: number, inside: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r1(w)} ${r1(h)}" width="${r1(w)}" height="${r1(h)}">${inside}</svg>`;
export type Board = Page & { x: number; y: number };
/** One drawing by itself, or a tidy shelf of them. */
export function shelf(gs: Graph[]): Board[] {
  const arts = gs.map(sketch), many = gs.length > 1; if (!many) { const a = arts[0], p = 26, w = Math.max(120, a.w + p * 2), h = Math.max(90, a.h + p * 2); return [{ x: 0, y: 0, w, h, name: gs[0].name, svg: paper(w, h, `<g transform="translate(${r1((w - a.w) / 2 - a.ox)} ${r1((h - a.h) / 2 - a.oy)})">${a.svg}</g>`) }]; }
  const size = (f: (a: Art) => number) => { const v = arts.map(f).sort((a, b) => a - b); return v[Math.floor((v.length - 1) * .9)]; }, W = Math.max(190, Math.min(460, size(a => a.w) + 48)), H = Math.max(150, Math.min(420, size(a => a.h) + 48)), cols = Math.max(1, Math.round(Math.sqrt(gs.length * 1.55 * H / W))), gx = 22, gy = 46;
  return arts.map((a, i) => { const s = Math.min(1, (W - 28) / a.w, (H - 28) / a.h) || 1; return { x: i % cols * (W + gx), y: Math.floor(i / cols) * (H + gy), w: W, h: H, name: gs[i].name || undefined, svg: paper(W, H, `<g transform="translate(${r1((W - a.w * s) / 2 - a.ox * s)} ${r1((H - a.h * s) / 2 - a.oy * s)}) scale(${r1(s * 100) / 100})">${a.svg}</g>`) }; });
}
/** Reactants, an arrow, products, all on one line. */
export function scheme(left: Graph[], right: Graph[], over: Graph[] = [], name?: string): Board {
  let x = 24; const out: string[] = [], L = left.map(sketch), R = right.map(sketch), O = over.map(sketch), H = Math.max(80, ...[...L, ...R].map(a => a.h)) + 48 + (O.length ? 30 : 0), my = H / 2, put = (a: Art) => { out.push(`<g transform="translate(${r1(x - a.ox)} ${r1(my - a.h / 2 - a.oy)})">${a.svg}</g>`); x += a.w; }, plus = () => { out.push(`<path d="M${r1(x + 20)} ${r1(my)}h12m-6-6v12" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/>`); x += 52; };
  L.forEach((a, i) => { if (i) plus(); put(a); }); const s = .72, ow = O.reduce((t, a) => t + a.w * s + 12, 0), len = Math.max(78, ow + 20); x += 22; let ax = x + (len - ow + 12) / 2; for (const a of O) { out.push(`<g transform="translate(${r1(ax - a.ox * s)} ${r1(my - 10 - a.h * s - a.oy * s)}) scale(${s})">${a.svg}</g>`); ax += a.w * s + 12; } out.push(`<path d="M${r1(x)} ${r1(my)}h${r1(len - 8)}" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/><path d="M${r1(x + len)} ${r1(my)}l-11 -4.2l2.6 4.2l-2.6 4.2z" fill="${INK}"/>`); x += len + 22; R.forEach((a, i) => { if (i) plus(); put(a); }); x += 24;
  return { x: 0, y: 0, w: x, h: H, name, svg: paper(x, H, out.join('')) };
}
export const stack = (b: Board[]): Board[] => { let y = 0; return b.map(o => { const r = { ...o, y }; y += o.h + 46; return r; }); };
export { paper, r1, INK };
