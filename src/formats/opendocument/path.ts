// Outlines: SVG paths brought to size, and the little formula language in which offices write their ready-made shapes.
import type { Xml } from '../../core/bytes.ts';
import { kids } from './pack.ts';

/** Commands with absolute coordinates only: M L C Z. */
export type Seg = [c: 'M' | 'L' | 'C' | 'Z', ...n: number[]];
export interface Piece { segs: Seg[]; fill: boolean; stroke: boolean; shade: number }
const f2 = (v: number) => Math.round(v * 100) / 100, ok = (v: number) => Number.isFinite(v) ? Math.max(-1e6, Math.min(1e6, v)) : 0;
export const print = (s: Seg[]) => s.map(([c, ...n]) => c + n.map(v => f2(ok(v))).join(' ')).join('');
/** Part of an ellipse as curves, angles in radians, growing clockwise on screen. */
export function arc(cx: number, cy: number, rx: number, ry: number, a: number, b: number): Seg[] {
  const n = Math.min(64, Math.max(1, Math.ceil(Math.abs(b - a) / (Math.PI / 2) - 1e-9))), d = (b - a) / n, k = 4 / 3 * Math.tan(d / 4), out: Seg[] = [];
  for (let i = 0; i < n; i++) { const p = a + i * d, q = p + d; out.push(['C', cx + rx * (Math.cos(p) - k * Math.sin(p)), cy + ry * (Math.sin(p) + k * Math.cos(p)), cx + rx * (Math.cos(q) + k * Math.sin(q)), cy + ry * (Math.sin(q) - k * Math.cos(q)), cx + rx * Math.cos(q), cy + ry * Math.sin(q)]); } return out;
}
function svgArc(x0: number, y0: number, rx: number, ry: number, rot: number, big: number, sweep: number, x: number, y: number): Seg[] {
  if (!rx || !ry || x0 === x && y0 === y) return [['L', x, y]]; rx = Math.abs(rx); ry = Math.abs(ry); const f = rot * Math.PI / 180, c = Math.cos(f), s = Math.sin(f), dx = (x0 - x) / 2, dy = (y0 - y) / 2, u = c * dx + s * dy, v = -s * dx + c * dy, l = u * u / rx / rx + v * v / ry / ry; if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
  const q = (big === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * v * v - ry * ry * u * u) / (rx * rx * v * v + ry * ry * u * u))), cu = q * rx * v / ry, cv = -q * ry * u / rx, a = Math.atan2((v - cv) / ry, (u - cu) / rx); let b = Math.atan2((-v - cv) / ry, (-u - cu) / rx); if (sweep && b < a) b += 2 * Math.PI; if (!sweep && b > a) b -= 2 * Math.PI;
  const mx = (x0 + x) / 2, my = (y0 + y) / 2, t = (p: number, r: number): [number, number] => [c * p - s * r + mx, s * p + c * r + my]; return arc(cu, cv, rx, ry, a, b).map(([, ...n]) => ['C', ...t(n[0], n[1]), ...t(n[2], n[3]), ...t(n[4], n[5])]);
}
export function parse(d: string): Seg[] {
  const tok = d.match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [], out: Seg[] = []; let i = 0, c = '', x = 0, y = 0, sx = 0, sy = 0, px = 0, py = 0, was = ''; const num = () => +(tok[i++] ?? 0) || 0;
  while (i < tok.length && out.length < 200000) {
    if (/^[a-z]$/i.test(tok[i])) c = tok[i++]; else if (!c || /z/i.test(c)) { i++; continue; } const r = c === c.toLowerCase(), C = c.toUpperCase(), ax = () => num() + (r ? x : 0), ay = () => num() + (r ? y : 0);
    if (C === 'Z') { out.push(['Z']); x = sx; y = sy; was = C; continue; } if (i >= tok.length) break;
    if (C === 'M') { const a = ax(), b = ay(); out.push(['M', x = sx = a, y = sy = b]); c = r ? 'l' : 'L'; } else if (C === 'L') { const a = ax(), b = ay(); out.push(['L', x = a, y = b]); } else if (C === 'H') out.push(['L', x = ax(), y]); else if (C === 'V') out.push(['L', x, y = ay()]);
    else if (C === 'C' || C === 'S') { const a = C === 'C' ? ax() : /[CS]/.test(was) ? 2 * x - px : x, b = C === 'C' ? ay() : /[CS]/.test(was) ? 2 * y - py : y, e = ax(), f = ay(), g = ax(), h = ay(); out.push(['C', a, b, e, f, g, h]); px = e; py = f; x = g; y = h; }
    else if (C === 'Q' || C === 'T') { const a = C === 'Q' ? ax() : /[QT]/.test(was) ? 2 * x - px : x, b = C === 'Q' ? ay() : /[QT]/.test(was) ? 2 * y - py : y, g = ax(), h = ay(); out.push(['C', x + (a - x) * 2 / 3, y + (b - y) * 2 / 3, g + (a - g) * 2 / 3, h + (b - h) * 2 / 3, g, h]); px = a; py = b; x = g; y = h; }
    else if (C === 'A') { const rx = num(), ry = num(), t = num(), big = num(), sw = num(), g = ax(), h = ay(); out.push(...svgArc(x, y, rx, ry, t, big, sw, g, h)); x = g; y = h; } else i++; was = C;
  } return out;
}
export const map = (s: Seg[], f: (x: number, y: number) => [number, number]): Seg[] => s.map(([c, ...n]) => { const o: number[] = []; for (let i = 0; i < n.length; i += 2) o.push(...f(n[i], n[i + 1])); return [c, ...o] as Seg; });
export const viewBox = (x: Xml): number[] | null => { const v = (x.attr['svg:viewBox'] ?? '').trim().split(/[\s,]+/).map(Number); return v.length === 4 && v.every(Number.isFinite) ? v : null; };
/** A drawn outline, stretched from its own units to the size of its shape. */
export const fit = (s: Seg[], v: number[] | null, w: number, h: number) => { if (!v) return s; const kx = v[2] ? w / v[2] : 1, ky = v[3] ? h / v[3] : 1; return map(s, (x, y) => [(x - v[0]) * kx, (y - v[1]) * ky]); };

type Fn = () => number;
const CALL: Record<string, (...a: number[]) => number> = { abs: Math.abs, sqrt: v => Math.sqrt(Math.max(0, v)), sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan, atan2: Math.atan2, min: Math.min, max: Math.max, if: (c, a, b) => c > 0 ? a : b };
function formula(src: string, look: (n: string) => number): number {
  const t = src.match(/[?$][\w.-]*\w|\d+\.?\d*(?:e[-+]?\d+)?|\.\d+|[a-z]\w*|[-+*/(),]/gi) ?? []; let i = 0, deep = 0;
  const sum: Fn = () => { let v = prod(); while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? v + prod() : v - prod(); return v; }, prod: Fn = () => { let v = one(); while (t[i] === '*' || t[i] === '/') if (t[i++] === '*') v *= one(); else { const d = one(); v = d ? v / d : 0; } return v; };
  const one: Fn = () => { if (++deep > 400) throw new Error('formula'); const k = t[i++]; let v = 0; if (k === undefined) v = 0; else if (k === '-') v = -one(); else if (k === '+') v = one(); else if (k === '(') { v = sum(); if (t[i] === ')') i++; } else if (/^[\d.]/.test(k)) v = +k; else if (t[i] === '(' && CALL[k.toLowerCase()]) { i++; const a: number[] = []; while (i < t.length && t[i] !== ')') { a.push(sum()); if (t[i] === ',') i++; else break; } i++; v = CALL[k.toLowerCase()](...a); } else v = look(k); deep--; return v; };
  return ok(sum());
}
/** Sides of solid looking shapes are lighter or darker than their front. */
const SHADE: Record<string, number[]> = { can: [0, .4], cube: [0, .2, -.3], paper: [0, -.2], 'quad-bevel': [0, .2, -.2, -.5, .4], 'diamond-bevel': [0, .2, -.2, -.5, .4], 'vertical-scroll': [0, -.2], 'horizontal-scroll': [0, -.2] };
export interface Custom { pieces: Piece[]; text: [number, number, number, number]; turned: number }
/** Ready-made shapes: modifiers, equations and a path, evaluated at the size they are drawn. */
export function custom(g: Xml, w: number, h: number, look: { fill: boolean; stroke: boolean }): Custom {
  const a = g.attr, vb = viewBox(g) ?? [0, 0, 21600, 21600], lw = w * 26.4583, lh = h * 26.4583, vw0 = vb[2] || lw || 1, vh0 = vb[3] || lh || 1, sx = +(a['draw:path-stretchpoint-x'] ?? 0) || 0, sy = +(a['draw:path-stretchpoint-y'] ?? 0) || 0, wider = w / vw0 / (h / vh0 || 1), vw = sx && wider > 1.0001 ? vw0 * wider : vw0, vh = sy && wider < .9999 && wider > 0 ? vh0 / wider : vh0, mods = (a['draw:modifiers'] ?? '').trim().split(/[\s,]+/).map(v => parseFloat(v) || 0), eq = new Map<string, string>(); for (const e of kids(g)) if (e.is('equation')) eq.set(e.attr['draw:name'] ?? '', e.attr['draw:formula'] ?? '');
  const memo = new Map<string, number>(), busy = new Set<string>(); const value = (n: string): number => {
    if (n[0] === '$') return mods[+n.slice(1)] ?? 0; if (n[0] === '?') { const k = n.slice(1), had = memo.get(k); if (had !== undefined) return had; const src = eq.get(k); if (src === undefined || busy.has(k) || busy.size > 300) return 0; busy.add(k); const v = formula(src, value); busy.delete(k); memo.set(k, v); return v; }
    switch (n.toLowerCase()) { case 'left': return vb[0]; case 'top': return vb[1]; case 'right': return vb[0] + vw; case 'bottom': return vb[1] + vh; case 'width': return vw; case 'height': return vh; case 'logwidth': return lw; case 'logheight': return lh; case 'pi': return Math.PI; case 'xstretch': return +(a['draw:path-stretchpoint-x'] ?? 0) || 0; case 'ystretch': return +(a['draw:path-stretchpoint-y'] ?? 0) || 0; case 'hasfill': return +look.fill; case 'hasstroke': return +look.stroke; } return +n || 0;
  };
  const list = (s: string) => (s.match(/[?$][\w.-]*\w|-?\d+\.?\d*(?:e[-+]?\d+)?|-?\.\d+|[a-z]+/gi) ?? []), mx = a['draw:mirror-horizontal'] === 'true', my = a['draw:mirror-vertical'] === 'true', subs = (a['drawooo:sub-view-size'] ?? '').trim().split(/\s+/).map(Number);
  let kx = w / vw, ky = h / vh;
  // A shape that keeps its corners round has a wider or taller space of its own; the far edge written as a plain number moves with it.
  const X = (x: number) => { if (x === vb[0] + vw0) x = vb[0] + vw; const v = (x - vb[0]) * kx; return mx ? w - v : v; }, Y = (y: number) => { if (y === vb[1] + vh0) y = vb[1] + vh; const v = (y - vb[1]) * ky; return my ? h - v : v; };
  const pieces: Piece[] = []; let p: Piece = { segs: [], fill: true, stroke: true, shade: 0 }, x = 0, y = 0, part = 0, steps = 0; const size = () => { if (subs[part * 2] > 0 && subs[part * 2 + 1] > 0) { kx = w / subs[part * 2]; ky = h / subs[part * 2 + 1]; } else { kx = w / vw; ky = h / vh; } }; size();
  const tok = list((a['drawooo:enhanced-path'] ?? a['draw:enhanced-path'] ?? 'M 0 0 L 21600 0 21600 21600 0 21600 0 0 Z N').replace(/([A-Z])(?=[\d?$-])/g, '$1 ')); let i = 0; const isCmd = (t: string | undefined) => t === undefined || /^[A-Z]$/.test(t), num = () => { const t = tok[i++]; return t === undefined ? 0 : t[0] === '?' || t[0] === '$' ? value(t) : /^[a-z]+$/i.test(t) ? value(t) : +t || 0; };
  const to = (s: Seg[]) => { p.segs.push(...s); const e = s.at(-1); if (e && e.length > 2) { x = e[e.length - 2] as number; y = e[e.length - 1] as number; } }, start = (px: number, py: number, line: boolean) => to([[line && p.segs.length ? 'L' : 'M', px, py]]), end = () => { if (p.segs.length) pieces.push(p); p = { segs: [], fill: true, stroke: true, shade: 0 }; part++; size(); };
  const flip = mx !== my ? -1 : 1, ang = (v: number) => { let t = v * Math.PI / 180; if (mx) t = Math.PI - t; if (my) t = -t; return t; };
  while (i < tok.length && steps++ < 20000) {
    const c = tok[i++]; if (!isCmd(c)) continue; const each = (f: () => void) => { do f(); while (!isCmd(tok[i]) && steps++ < 20000); };
    switch (c) {
      case 'M': if (!isCmd(tok[i])) { to([['M', X(num()), Y(num())]]); while (!isCmd(tok[i]) && steps++ < 20000) to([['L', X(num()), Y(num())]]); } break; case 'L': each(() => to([['L', X(num()), Y(num())]])); break;
      case 'C': each(() => to([['C', X(num()), Y(num()), X(num()), Y(num()), X(num()), Y(num())]])); break; case 'Q': each(() => { const u = X(num()), v = Y(num()), e = X(num()), f = Y(num()); to([['C', x + (u - x) * 2 / 3, y + (v - y) * 2 / 3, e + (u - e) * 2 / 3, f + (v - f) * 2 / 3, e, f]]); }); break;
      case 'Z': p.segs.push(['Z']); break; case 'N': end(); break; case 'F': p.fill = false; break; case 'S': p.stroke = false; break; case 'H': p.shade = -.4; break; case 'I': p.shade = -.2; break; case 'J': p.shade = .4; break; case 'K': p.shade = .2; break;
      case 'T': case 'U': each(() => { const cx = X(num()), cy = Y(num()), rx = Math.abs(num() * kx), ry = Math.abs(num() * ky), s = num(); let e = num(); if (e < s) e += 360; const p0 = ang(s), p1 = p0 + flip * (e - s) * Math.PI / 180; start(cx + rx * Math.cos(p0), cy + ry * Math.sin(p0), c === 'T'); to(arc(cx, cy, rx, ry, p0, p1)); }); break;
      case 'A': case 'B': case 'W': case 'V': each(() => { const l = X(num()), t = Y(num()), r = X(num()), b = Y(num()), ax = X(num()), ay = Y(num()), bx = X(num()), by = Y(num()), cx = (l + r) / 2, cy = (t + b) / 2, rx = Math.abs(r - l) / 2 || .001, ry = Math.abs(b - t) / 2 || .001, a0 = Math.atan2((ay - cy) / ry, (ax - cx) / rx); let a1 = Math.atan2((by - cy) / ry, (bx - cx) / rx); const cw = (c === 'W' || c === 'V') === (flip > 0); if (cw && a1 <= a0) a1 += 2 * Math.PI; if (!cw && a1 >= a0) a1 -= 2 * Math.PI; start(cx + rx * Math.cos(a0), cy + ry * Math.sin(a0), c === 'A' || c === 'W'); to(arc(cx, cy, rx, ry, a0, a1)); }); break;
      case 'X': case 'Y': { let flat = c === 'X'; each(() => { const e = X(num()), f = Y(num()), q = .5523; to([flat ? ['C', x + (e - x) * q, y, e, y + (f - y) * (1 - q), e, f] : ['C', x, y + (f - y) * q, x + (e - x) * (1 - q), f, e, f]]); flat = !flat; }); break; }
      case 'G': each(() => { const rx = Math.abs(num() * kx), ry = Math.abs(num() * ky), s = num(), sw = num(), p0 = Math.atan2(Math.sin(ang(s)) * rx, Math.cos(ang(s)) * ry), p1 = p0 + flip * sw * Math.PI / 180, cx = x - rx * Math.cos(p0), cy = y - ry * Math.sin(p0); to(arc(cx, cy, rx, ry, p0, p1)); }); break;
      default: while (!isCmd(tok[i])) i++;
    }
  } end(); const shades = SHADE[a['draw:type'] ?? '']; if (shades) pieces.forEach((q, n) => { q.shade ||= shades[Math.min(n, shades.length - 1)]; }); if (pieces.length === 0) pieces.push({ segs: [['M', 0, 0], ['L', w, 0], ['L', w, h], ['L', 0, h], ['Z']], fill: true, stroke: true, shade: 0 });
  part = 0; size(); const ta = list(a['draw:text-areas'] ?? '').slice(0, 4); let text: [number, number, number, number] = [0, 0, w, h]; if (ta.length === 4) { i = 0; const v = ta.map(t => /^[?$]/.test(t) || /^[a-z]/i.test(t) ? value(t) : +t), q = [X(v[0]), Y(v[1]), X(v[2]), Y(v[3])]; text = [Math.min(q[0], q[2]), Math.min(q[1], q[3]), Math.max(q[0], q[2]), Math.max(q[1], q[3])]; if (text[2] - text[0] < 2 || text[3] - text[1] < 2 && h > 4) text = [0, 0, w, h]; }
  return { pieces, text, turned: parseFloat(a['draw:text-rotate-angle'] ?? '0') || 0 };
}
/** Where an open line ends and which way it points there, and the line cut short by so much. */
export function tip(s: Seg[], atStart: boolean, cut: number): { x: number; y: number; dx: number; dy: number } | null {
  if (s.some(q => q[0] === 'Z') || s.filter(q => q[0] === 'M').length !== 1 || s.length < 2) return null; const pts = (q: Seg) => q.slice(1) as number[]; const first = pts(s[0]), i = atStart ? 1 : s.length - 1, seg = pts(s[i]), prev = pts(s[i - 1]).slice(-2);
  const e = atStart ? first : seg.slice(-2); let o = atStart ? seg.slice(0, 2) : seg.length > 2 ? seg.slice(2, 4) : prev; if (Math.hypot(o[0] - e[0], o[1] - e[1]) < .01) o = atStart ? seg.slice(-2) : prev; const d = Math.hypot(e[0] - o[0], e[1] - o[1]) || 1, dx = (e[0] - o[0]) / d, dy = (e[1] - o[1]) / d, r = { x: e[0], y: e[1], dx, dy };
  const by = Math.min(cut, d * .9); if (by > 0) { if (atStart) s[0] = ['M', e[0] - dx * by, e[1] - dy * by]; else { const q = [...s[i]] as Seg; q[q.length - 2] = e[0] - dx * by; q[q.length - 1] = e[1] - dy * by; s[i] = q; } } return r;
}
