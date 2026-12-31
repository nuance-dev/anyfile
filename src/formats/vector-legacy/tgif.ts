// Tgif: a drawing as Prolog facts. The facts are read as text; attributes and their little programs are left alone.
import { ascii } from '../../core/bytes.ts';
import type { Bytes, Page } from '../../core/types.ts';
import { letters } from './letters.ts';
import { hex, mix, move, mul, Path, Pen, type Style, turn, type Type } from './pen.ts';

interface Call { f: string; a: Term[] }
type Term = string | number | Term[] | Call;
const FONTS = ['Times New Roman', 'Courier New', 'Helvetica', 'New Century Schoolbook', 'Symbol'], SIZES = [8, 10, 12, 14, 18, 24], DASH = [[], [4, 4], [8, 8], [12, 4], [12, 4, 4, 4], [8, 4, 4, 4, 4, 4], [2, 2], [16, 4, 4, 4], [16, 8]], K = 72 / 128;
const NAMED: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#00ff00', blue: '#0000ff', yellow: '#ffff00', cyan: '#00ffff', magenta: '#ff00ff', pink: '#ffc0cb', cadetblue: '#5f9ea0', darkslategray: '#2f4f4f', orange: '#ffa500', brown: '#a52a2a', gray: '#bebebe', purple: '#a020f0' };

function parse(s: string): Call[] {
  let i = 0, deep = 0; const gap = () => { for (;;) { while (/\s/.test(s[i] ?? '')) i++; if (s[i] !== '%') return; while (i < s.length && s[i] !== '\n') i++; } };
  const list = (end: string): Term[] => { const o: Term[] = []; if (++deep > 200) throw new Error('nested too deep'); for (;;) { gap(); const c = s[i]; if (c === undefined || c === end) { i++; deep--; return o; } if (c === ',' || c === ')' || c === ']') { i++; continue; } o.push(term()); } };
  const term = (): Term => {
    gap(); const c = s[i]; if (c === '[') { i++; return list(']'); } if (c === '"' || c === "'") { let t = ''; i++; while (i < s.length) { if (s[i] === c) { if (s[i + 1] !== c) break; i++; } else if (s[i] === '\\' && c === '"') { const m = /^[0-7]{3}/.exec(s.slice(i + 1, i + 4)); if (m) { t += String.fromCharCode(parseInt(m[0], 8)); i += 4; continue; } i++; } t += s[i++] ?? ''; } i++; return t; }
    const m = /^[^\s,()[\]'"]+/.exec(s.slice(i, i + 400)); if (!m) { i++; return 0; } i += m[0].length; if (s[i] === '(') { i++; return { f: m[0], a: list(')') }; } const v = Number(m[0]); return v === v ? v : m[0];
  };
  const out: Call[] = []; while (i < s.length) { gap(); if (i >= s.length) break; if (s[i] === '.') { i++; continue; } const t = term(); if (typeof t === 'object' && !Array.isArray(t)) out.push(t); } return out;
}
const isCall = (t: Term): t is Call => typeof t === 'object' && !Array.isArray(t), num = (t: Term | undefined) => typeof t === 'number' ? t : 0, row = (t: Term | undefined) => Array.isArray(t) ? t.filter(x => typeof x === 'number') as number[] : [];

export async function tgif(b: Bytes): Promise<Page> {
  const src = ascii(b); if (!src.startsWith('%TGIF')) throw new Error('not a Tgif drawing'); const all = parse(src), pen = new Pen(), names = new Map(Object.entries(NAMED)), used: string[] = []; let paper = '#ffffff';
  for (const c of all) if (c.f === 'color_info') { const v = c.a.find(Array.isArray) as Term[] ?? []; for (let i = 0; i + 7 < v.length; i += 8) names.set(String(v[i]).toLowerCase(), hex(num(v[i + 1]) / 257, num(v[i + 2]) / 257, num(v[i + 3]) / 257)); }
  const col = (t: Term) => { const s = String(t).toLowerCase(), h = /^#([0-9a-f]{12}|[0-9a-f]{6})$/.exec(s)?.[1]; return h ? '#' + (h.length === 12 ? h.slice(0, 2) + h.slice(4, 6) + h.slice(8, 10) : h) : names.get(s) ?? '#000000'; };
  const look = (c: string, fill: number, w: number, ink: number, dash: number): Style => { used.push(c); return { fill: fill <= 0 ? null : fill === 1 ? c : fill === 2 ? paper : fill < 11 ? mix(c, paper, (fill - 2) / 10) : pen.hatch(c, [[0], [90], [45], [135], [0, 90], [45, 135]][fill % 6], 6, 1, paper), stroke: ink > 0 ? c : null, w: Math.max(.5, w) * K, dash: (DASH[dash] ?? []).map(v => v * K), rule: 'evenodd', miter: 10 }; };
  const base = move(0, 0), P = () => new Path(mul(base, [K, 0, 0, K, 0, 0]));
  const bent = (p: Path, v: number[], closed: boolean) => { const n = v.length / 2 - (closed ? 1 : 0), X = (i: number) => v[(closed ? (i % n + n) % n : i) * 2], Y = (i: number) => v[(closed ? (i % n + n) % n : i) * 2 + 1]; if (n < 3) return p.poly(v, closed); const mid = (a: number, c: number) => (a + c) / 2; if (closed) { p.to(mid(X(-1), X(0)), mid(Y(-1), Y(0))); for (let i = 0; i < n; i++) p.quad(X(i), Y(i), mid(X(i), X(i + 1)), mid(Y(i), Y(i + 1))); return p.close(); } p.to(X(0), Y(0)); for (let i = 1; i < n - 1; i++) p.quad(X(i), Y(i), i === n - 2 ? X(n - 1) : mid(X(i), X(i + 1)), i === n - 2 ? Y(n - 1) : mid(Y(i), Y(i + 1))); return p; };
  const head = (x: number, y: number, fx: number, fy: number, w: number, h: number, c: string) => { const d = Math.hypot(x - fx, y - fy); if (!d || !w) return; const u = (x - fx) / d, v = (y - fy) / d, p = P().poly([x, y, x - u * w - v * h, y - v * w + u * h, x - u * w + v * h, y - v * w - u * h], true); pen.draw(p, { fill: c }); };
  const type = (font: Term, style: number, z: number): Type => { const f = typeof font === 'number' ? FONTS[font] ?? 'Times New Roman' : String(font).replace(/-.*/, ''), n = typeof font === 'string' ? font : ''; return { font: f, size: z * K, bold: style === 1 || style === 3 || /bold|demi/i.test(n), italic: style === 2 || style === 3 || /ital|obli/i.test(n) }; };
  const words = (a: Term[], c: string) => {
    const x = num(a[1]), y = num(a[2]); used.push(c); const lines = a.find(t => Array.isArray(t) && t.some(k => isCall(k) && k.f === 'minilines')) as Term[] | undefined;
    if (lines) {
      const just = num(a[4]); let Y = y; const block = lines.find(k => isCall(k) && k.f === 'minilines') as Call;
      for (const l of (block.a.find(Array.isArray) as Term[] ?? [])) { if (!isCall(l) || l.f !== 'mini_line') continue; const asc = num(l.a[1]), des = num(l.a[2]), rs: (Type & { t: string; up?: number })[] = []; Y += asc; const walk = (v: Term, up: number): void => { if (Array.isArray(v)) v.forEach(k => walk(k, up)); else if (isCall(v)) { if (v.f === 'str_seg') { const q = v.a, s = num(q[3]), z = s > 1000 ? s / 5760 : s > 0 ? s : num(q[5]) + num(q[6]), t = q.filter(k => typeof k === 'string').pop() as string, tp = type(q[1], num(q[2]), z); rs.push({ ...tp, t: letters(t, tp.font), fill: col(q[0]), up }); } else v.a.forEach(k => walk(k, up + (v.f === 'str_block' ? (num(v.a[0]) === 1 ? asc * .4 * K : num(v.a[0]) === 2 ? -asc * .2 * K : 0) : 0))); } }; walk(l.a, 0); pen.runs([1, 0, 0, 1, x * K, Y * K], rs, just === 1 ? 'middle' : just === 2 ? 'end' : 'start'); Y += des; }
      return;
    }
    const strs = (a[a.length - 1] as Term[]); if (!Array.isArray(strs)) return; const n = num(a[6]), just = num(a[7]), rot = num(a[8]), h = num(a[11]), zs = num(a[5]), z = zs < SIZES.length ? SIZES[zs] * 1.15 : zs, t = type(a[3], num(a[4]), z), asc = num(a[14]) || z * .8, step = n > 0 && h > 0 ? h / n : z * 1.2, m = mul([1, 0, 0, 1, x * K, y * K], turn((rot % 360) * (Math.abs(rot) < 4 ? 90 : 1) * Math.PI / 180));
    strs.filter(s => typeof s === 'string').forEach((s, i) => pen.text(mul(m, move(0, (asc + i * step) * K)), letters(s as string, t.font), { ...t, fill: c, anchor: just === 1 ? 'middle' : just === 2 ? 'end' : 'start' }));
  };
  const go = (c: Call, deep = 0): void => {
    if (deep > 60) return; const a = c.a.slice(), k = col(a[0]); if (c.f === 'group' || c.f === 'comp' || c.f === 'icon' || c.f === 'sym') { for (const t of (a.find(Array.isArray) as Term[] ?? []).slice().reverse()) if (isCall(t) && t.f !== 'attr') go(t, deep + 1); return; }
    if (typeof a[1] === 'string' && c.f !== 'page') a.splice(1, 1); const n = a.map(num);
    if (c.f === 'text') words(a, k);
    else if (c.f === 'box') pen.draw(P().rect(n[1], n[2], n[3] - n[1], n[4] - n[2]), look(k, n[5], n[6], n[7], n[9]));
    else if (c.f === 'oval') pen.draw(P().ellipse((n[1] + n[3]) / 2, (n[2] + n[4]) / 2, Math.abs(n[3] - n[1]) / 2, Math.abs(n[4] - n[2]) / 2), look(k, n[5], n[6], n[7], n[9]));
    else if (c.f === 'rcbox') pen.draw(P().rect(n[1], n[2], n[3] - n[1], n[4] - n[2], n[9] || 16), look(k, n[5], n[6], n[7], n[8]));
    else if (c.f === 'arc') { const full = Math.PI / 180 / 64, p = P().arc(n[7], n[8], n[14] / 2, n[15] / 2, -n[16] * full, -n[17] * full); if (n[1]) { p.line(n[7], n[8]).close(); pen.draw(p, { ...look(k, n[1], 0, 0, 0) }); } pen.draw(P().arc(n[7], n[8], n[14] / 2, n[15] / 2, -n[16] * full, -n[17] * full), { ...look(k, 0, n[2], n[3], n[4]) }); }
    else if (c.f === 'poly') { const v = row(a[2]); if (v.length < 4) return; const st = look(k, n[8] || 0, n[4], n[5], n[9]), p = P(); if (n[7] === 1) bent(p, v, false); else p.poly(v); pen.draw(p, st); const z = v.length, w = n[11] || 8 + n[4] * 2, h = n[12] || 3 + n[4]; if (n[3] & 1) head(v[z - 2], v[z - 1], v[z - 4], v[z - 3], w, h, k); if (n[3] & 2) head(v[0], v[1], v[2], v[3], w, h, k); }
    else if (c.f === 'polygon') { const v = row(a[2]); if (v.length < 6) return; const p = P(); if (n[6] === 1) bent(p, v, true); else p.poly(v, true); pen.draw(p, look(k, n[3], n[4], n[5], n[8])); }
  };
  const bg = all.find(c => c.f === 'fg_bg_colors'); if (bg) paper = col(bg.a[1]); const shapes = all.filter(c => !/^(state|page|unit|color_info|script_frac|fg_bg_colors|page_layout|tiled_page|attr|file_attr|generated_by|dont_reencode|objshadow_info|rotate_pivot|spline_tension|passwd|export_clip_rect|version|bg_|shadow)/.test(c.f)); let pages = 0; const first: Call[] = []; for (const c of all) { if (c.f === 'page' && ++pages > 1) break; if (shapes.includes(c)) first.push(c); }
  // Drawings from the days of black screens use yellow and cyan lines: on white they could not be read.
  const pale = (list: Call[]) => { let l = 0, n = 0; const see = (c: Call, d = 0) => { if (d < 60 && /^(text|box|oval|rcbox|arc|poly|polygon)$/.test(c.f)) { const v = parseInt(col(c.a[0]).slice(1), 16); l += (.3 * (v >> 16) + .59 * (v >> 8 & 255) + .11 * (v & 255)) / 255; n++; } else if (d < 60 && c.f === 'group') for (const t of (c.a[0] as Term[] ?? [])) if (isCall(t)) see(t, d + 1); }; list.forEach(c => see(c)); return n > 0 && l / n > .6; };
  if (!bg && pale(first)) paper = '#101010'; for (const c of first.reverse()) go(c); return pen.page(null, undefined, 1, paper === '#ffffff' ? '' : paper);
}
