// TinyVG, in its binary form and its text form. Both become the same list of shapes.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { ink, n, stop, wrap, type Drawing, type Rgba } from './draw.ts';

interface Style { k: number; p: number[]; c: number[] }
type Step = [op: number, width: number | null, ...rest: number[]];
interface Segment { x: number; y: number; steps: Step[] }
type Sheet = { fill?: Style; line?: Style; width: number } & ({ rects: number[][] } | { lines: number[][] } | { points: number[][]; closed: boolean } | { path: Segment[] });

function draw(W: number, H: number, colors: Rgba[], list: Sheet[]): Drawing {
  let defs = '', body = '', made = 0; const col = (i: number) => { const c = colors[i]; if (!c) throw new Error('no such colour'); return c; }, lin = (v: number) => (v / 255) ** 2.2, srgb = (v: number) => 255 * v ** (1 / 2.2);
  const paint = (k: 'fill' | 'stroke', s: Style) => {
    if (s.k === 0) return ink(k, col(s.c[0])); const a = col(s.c[0]), z = col(s.c[1]), id = `g${made++}`, [x0, y0, x1, y1] = s.p; let q = '';
    for (let i = 0; i <= 8; i++) { const t = i / 8; q += stop(t, [0, 1, 2].map(j => srgb(lin(a[j]) + (lin(z[j]) - lin(a[j])) * t)).concat(a[3] + (z[3] - a[3]) * t) as Rgba); }   // colours are mixed in linear light
    defs += s.k === 1 ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(x0)}" y1="${n(y0)}" x2="${n(x1)}" y2="${n(y1)}">${q}</linearGradient>` : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${n(x0)}" cy="${n(y0)}" r="${n(Math.hypot(x1 - x0, y1 - y0))}">${q}</radialGradient>`; return `${k}="url(#${id})"`;
  };
  const put = (d: string, s: Sheet, width = s.width, only?: 'fill' | 'line') => { if (s.fill && only !== 'line') body += `<path d="${d}" fill-rule="evenodd" ${paint('fill', s.fill)}/>`; if (s.line && only !== 'fill') body += `<path d="${d}" fill="none" ${paint('stroke', s.line)} stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"/>`; };
  const step = (s: Step) => { const [o, , ...v] = s; if (o === 6) return 'Z'; if (o === 4) return `A${n(v[2])} ${n(v[2])} 0 ${v[0]} ${1 - v[1]} ${n(v[3])} ${n(v[4])}`; if (o === 5) return `A${n(v[2])} ${n(v[3])} ${n(v[4])} ${v[0]} ${1 - v[1]} ${n(v[5])} ${n(v[6])}`; return 'LHVC   Q'[o] + v.map(n).join(' '); };
  for (const s of list) {
    if ('rects' in s) for (const [x, y, w, h] of s.rects) put(`M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`, s);
    else if ('lines' in s) put(s.lines.map(([a, b, c, d]) => `M${n(a)} ${n(b)}L${n(c)} ${n(d)}`).join(''), s);
    else if ('points' in s) put(`M${s.points.map(p => p.map(n).join(' ')).join('L')}${s.closed ? 'Z' : ''}`, s);
    else {
      const d = s.path.map(g => `M${n(g.x)} ${n(g.y)}${g.steps.map(step).join('')}`).join(''), plain = s.path.every(g => g.steps.every(q => q[1] === null)); if (plain) { put(d, s); continue; }
      put(d, s, 0, 'fill'); let w = s.width;   // a line that changes width on its way is drawn in pieces
      for (const g of s.path) { let x = g.x, y = g.y, now = `M${n(x)} ${n(y)}`; for (const q of g.steps) { if (q[1] !== null && q[1] !== w) { if (now.includes(' ', now.indexOf(' ') + 1)) put(now, s, w, 'line'); now = `M${n(x)} ${n(y)}`; w = q[1]; } const v = q.slice(2) as number[]; if (q[0] === 6) { now += `L${n(g.x)} ${n(g.y)}`; x = g.x; y = g.y; continue; } now += step(q); if (q[0] === 1) x = v[0]; else if (q[0] === 2) y = v[0]; else { y = v[v.length - 1]; x = v[v.length - 2]; } } put(now, s, w, 'line'); }
    }
  }
  if (!body) throw new Error('nothing drawn');
  return { svg: wrap(`<defs>${defs}</defs>${body}`, 0, 0, W, H), w: W, h: H, facts: { Shapes: list.length, Colours: colors.length } };
}

export function tinyvg(b: Bytes): Drawing {
  const r = new Reader(b); if (r.u16(false) !== 0x7256) throw new Error('not TinyVG'); if (r.u8() !== 1) throw new Error('newer TinyVG');
  const h = r.u8(), scale = 2 ** (h & 15), enc = h >> 4 & 3, range = h >> 6, size = () => range === 0 ? r.u16() || 65536 : range === 1 ? r.u8() || 256 : r.u32(), W = size(), H = size(), count = r.varint(); if (enc === 3) throw new Error('private colours'); if (count * [4, 2, 16][enc] > r.left) throw new Error('cut short');
  const colors: Rgba[] = []; for (let i = 0; i < count; i++) if (enc === 0) colors.push([r.u8(), r.u8(), r.u8(), r.u8()]); else if (enc === 1) { const v = r.u16(); colors.push([(v & 31) * 255 / 31, (v >> 5 & 63) * 255 / 63, (v >> 11) * 255 / 31, 255]); } else { const s = (v: number) => 255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055); colors.push([s(r.f32()), s(r.f32()), s(r.f32()), 255 * r.f32()]); }
  const u = () => (range === 0 ? r.i16() : range === 1 ? r.i8() : r.i32()) / scale, us = (k: number) => Array.from({ length: k }, u), many = <T>(k: number, f: () => T): T[] => { if (k > r.left) throw new Error('cut short'); return Array.from({ length: k }, f); };
  const style = (k: number): Style => { if (k === 0) return { k, p: [], c: [r.varint()] }; if (k > 2) throw new Error('unknown paint'); return { k, p: us(4), c: [r.varint(), r.varint()] }; };
  const path = (k: number): Segment[] => many(k, () => r.varint() + 1).map(len => { const x = u(), y = u(); return { x, y, steps: many(len, () => { const t = r.u8(), o = t & 7, w = t & 16 ? u() : null; if (o === 4 || o === 5) { const f = r.u8(); return [o, w, f & 1, f >> 1 & 1, ...us(o === 4 ? 3 : 5)] as Step; } return [o, w, ...us([2, 1, 1, 6, 0, 0, 0, 4][o])] as Step; }) }; });
  const out: Sheet[] = [];
  for (;;) {
    const t = r.u8(), o = t & 63, k = t >> 6; if (o === 0) break; if (o > 10) throw new Error('unknown shape'); let c: number, k2 = 0; if (o >= 8) { const v = r.u8(); c = (v & 63) + 1; k2 = v >> 6; } else c = r.varint() + 1;
    const first = style(k), line = o >= 8 ? style(k2) : first, width = o >= 4 ? u() : 0, base = { fill: o <= 3 || o >= 8 ? first : undefined, line: o >= 4 ? line : undefined, width };
    if (o === 2 || o === 9) out.push({ ...base, rects: many(c, () => us(4)) }); else if (o === 4) out.push({ ...base, lines: many(c, () => us(4)) }); else if (o === 3 || o === 7 || o === 10) out.push({ ...base, path: path(c) }); else out.push({ ...base, points: many(c, () => us(2)), closed: o !== 6 });
  }
  return draw(W, H, colors, out);
}

type Node = string | Node[];
export function tinyvgText(text: string): Drawing {
  const root: Node[] = [], up: Node[][] = [root]; for (const m of text.matchAll(/"((?:[^"\\]|\\.)*)"|[()]|[^\s()"]+/g)) { if (m[0] === '(') { const l: Node[] = []; up[up.length - 1].push(l); up.push(l); if (up.length > 40) throw new Error('too deep'); } else if (m[0] === ')') { if (up.length > 1) up.pop(); } else up[up.length - 1].push(m[1] ?? m[0]); }
  const L = (v: Node | undefined): Node[] => { if (!Array.isArray(v)) throw new Error('not TinyVG text'); return v; }, N = (v: Node | undefined): number => { const x = typeof v === 'string' ? v.includes('/') ? +v.split('/')[0] / +v.split('/')[1] : +v : NaN; if (!Number.isFinite(x)) throw new Error('not a number'); return x; }, all = (v: Node | undefined) => L(v).map(N);
  const [tag, , head, table, cmds] = L(root[0]); if (tag !== 'tvg') throw new Error('not TinyVG text'); const [w, h] = L(head), colors = L(table).map(c => { const v = all(c); return [v[0] * 255, v[1] * 255, v[2] * 255, (v[3] ?? 1) * 255] as Rgba; });
  const style = (v: Node): Style => { const s = L(v), k = ['flat', 'linear', 'radial'].indexOf(String(s[0])); if (k < 0) throw new Error('unknown paint'); return k ? { k, p: [...all(s[1]), ...all(s[2])], c: [N(s[3]), N(s[4])] } : { k, p: [], c: [N(s[1])] }; };
  const OPS = ['line', 'horiz', 'vert', 'bezier', 'arc_circle', 'arc_ellipse', 'close', 'quadratic_bezier'], bit = (v: Node) => v === 'true' || v === '1' ? 1 : 0;
  const path = (v: Node): Segment[] => { const l = L(v), out: Segment[] = []; for (let i = 0; i + 1 < l.length; i += 2) { const [x, y] = all(l[i]); out.push({ x, y, steps: L(l[i + 1]).map(q => { const s = L(q), o = OPS.indexOf(String(s[0])), wd = s[1] === '-' || s[1] === undefined ? null : N(s[1]); if (o < 0) throw new Error('unknown step'); if (o === 4) return [o, wd, bit(s[3]), bit(s[4]), N(s[2]), ...all(s[5])]; if (o === 5) return [o, wd, bit(s[5]), bit(s[6]), N(s[2]), N(s[3]), N(s[4]), ...all(s[7])]; return [o, wd, ...s.slice(2).flatMap(a => Array.isArray(a) ? all(a) : [N(a)])]; }) }); } return out; };
  const out: Sheet[] = [];
  for (const c of L(cmds)) {
    const s = L(c), name = String(s[0]), both = name.startsWith('outline_'), line = name.startsWith('draw_'), fill = name.startsWith('fill_'); if (!both && !line && !fill) continue;
    const base = { fill: line ? undefined : style(s[1]), line: fill ? undefined : style(s[both ? 2 : 1]), width: fill ? 0 : N(s[both ? 3 : 2]) }, d = s[both ? 4 : line ? 3 : 2];
    if (name.endsWith('rectangles')) out.push({ ...base, rects: L(d).map(all) }); else if (name === 'draw_lines') out.push({ ...base, lines: L(d).map(v => L(v).flatMap(all)) }); else if (name.endsWith('path')) out.push({ ...base, path: path(d) }); else out.push({ ...base, points: L(d).map(all), closed: name !== 'draw_line_strip' });
  }
  return draw(N(w), N(h), colors, out);
}
