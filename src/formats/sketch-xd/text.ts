// Lines for programs that only say how wide the box is.
import type { Line, Run } from './draw.ts';
import { rise, width } from './type.ts';
export interface Para { runs: Run[]; align?: 'left' | 'center' | 'right' | 'justify'; line?: number; after?: number }
/** tall: the height was made for exactly these lines. */
export interface Box { w: number; h: number; auto?: boolean; tall?: boolean; valign?: 'top' | 'middle' | 'bottom' }

const wide = (r: Run) => width(r.s, r.face, r.size, r.spacing);
/** Cuts runs at line breaks. */
export function paras(runs: Run[]): Run[][] { const out: Run[][] = [[]]; for (const r of runs) r.s.split(/\r\n|[\n\r\u2028\u2029]/).forEach((s, i) => { if (i) out.push([]); out[out.length - 1].push({ ...r, s }); }); return out; }
function wrap(runs: Run[], max: number): Run[][] {
  const words: Run[][] = []; let open = false;   // a word may change style in its middle
  for (const r of runs) for (const s of r.s.match(/[^\s\u200b\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef-]*(?:-+|[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]|[ \t\u200b\u3000]+)?/g) ?? []) { if (!s) continue; const w = { ...r, s }; if (open) words[words.length - 1].push(w); else words.push([w]); open = !/[-\s\u200b\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]$/.test(s); }
  const lines: Run[][] = [[]]; let x = 0;
  for (const w of words) {
    const all = w.reduce((a, r) => a + wide(r), 0), ink = w.reduce((a, r, i) => a + wide(i === w.length - 1 ? { ...r, s: r.s.trimEnd() } : r), 0), cur = lines[lines.length - 1];
    if (x > 0 && x + ink > max + .5) { lines.push([...w]); x = all; } else { cur.push(...w); x += all; }
    if (x > max * 1.02 && w.length === 1 && ink > max && max > 0) { const r = w[0], line = lines[lines.length - 1]; line.pop(); let s = '', lw = x - all; for (const c of r.s) { const cw = width(c, r.face, r.size, r.spacing); if (s && lw + cw > max) { lines[lines.length - 1].push({ ...r, s }); lines.push([]); s = ''; lw = 0; } s += c; lw += cw; } lines[lines.length - 1].push({ ...r, s }); x = lw; }
  }
  return lines.map(l => { const out: Run[] = []; for (const r of l) { const p = out[out.length - 1]; if (p && p.face === r.face && p.size === r.size && p.paint === r.paint && p.spacing === r.spacing && p.under === r.under && p.strike === r.strike && p.rise === r.rise) p.s += r.s; else out.push({ ...r }); } return out; });
}
const high = (p: Para) => { let up = 0, down = 0; for (const r of p.runs) { const [a, d] = rise(r.face.family); up = Math.max(up, a * r.size); down = Math.max(down, d * r.size); } return { up: up || 12, h: p.line && p.line > 0 ? p.line : Math.round(up + down) || 14, down }; };
/** Rows as the author saw them. Another font than theirs breaks elsewhere, so the box is asked how many rows it was made for. */
function rowsOf(ps: Para[], box: Box): { rows: Run[][][]; k: number } {
  if (box.auto) return { rows: ps.map(p => [p.runs]), k: 1 }; const at = (k: number) => ps.map(p => wrap(p.runs, box.w * k)), tall = (r: Run[][][]) => r.reduce((a, x, i) => a + x.length * high(ps[i]).h + (i < r.length - 1 ? ps[i].after ?? 0 : 0), 0); let rows = at(1), t = tall(rows); const one = ps.length ? high(ps[0]).h : 14, room = Math.max(box.h, one) + one * .45;
  if (t > room && ps.length < 60) for (let k = 1.03; k < 1.36; k += .03) { const r = at(k); if (tall(r) <= room) return { rows: r, k }; } else if (box.tall && t < box.h - one * .55 && ps.length < 60) for (let k = .97; k > .8; k -= .03) { const r = at(k), h = tall(r); if (h > box.h + one * .45) break; if (h > box.h - one * .55) return { rows: r, k }; }
  return { rows, k: 1 };
}
/** Sets paragraphs in a box. Returns the lines and how high they stand. */
export function set(ps: Para[], box: Box): { lines: Line[]; h: number; w: number } {
  const lines: Line[] = []; let y = 0, most = 0; const alone = ps.length === 1, { rows: all, k } = rowsOf(ps, box);
  ps.forEach((p, pi) => {
    const rows = all[pi];
    rows.forEach((l, i) => {
      const rs = l.length ? l : p.runs; let up = 0, down = 0; for (const r of rs) { const [a, d] = rise(r.face.family); up = Math.max(up, a * r.size); down = Math.max(down, d * r.size); } if (!up) up = 12; const h = p.line && p.line > 0 ? p.line : Math.round(up + down), base = y + (h - up - down) / 2 + up; y += h;
      const last = l[l.length - 1]; if (last && p.align && p.align !== 'left') l[l.length - 1] = { ...last, s: last.s.trimEnd() }; const w = l.reduce((a, r) => a + wide(r), 0); most = Math.max(most, w);
      const x = p.align === 'center' ? box.w / 2 : p.align === 'right' ? box.w : 0, fit = k > 1 && w > box.w ? Math.max(box.w * .985, w / k) : p.align === 'justify' && !box.auto && i < rows.length - 1 && w > box.w * .7 ? box.w : box.auto && alone && box.w > 0 && w / box.w > .72 && w / box.w < 1.35 ? box.w : undefined;
      if (l.some(r => r.s)) lines.push({ x, y: base, anchor: p.align === 'center' ? 'middle' : p.align === 'right' ? 'end' : 'start', fit, runs: l });
    }); if (pi < ps.length - 1) y += p.after ?? 0;
  });
  const off = box.valign === 'middle' ? (box.h - y) / 2 : box.valign === 'bottom' ? box.h - y : 0; if (off) for (const l of lines) l.y += off; return { lines, h: y, w: most };
}
