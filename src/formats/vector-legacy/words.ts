// Breaks text into lines. There is no browser to ask in a worker, so widths come from the two faces most documents used.
import type { M, Pen, Type } from './pen.ts';
import { mul, move } from './pen.ts';
const SANS = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const SERIF = [250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444, 921, 722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611, 333, 278, 333, 469, 500, 333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541];
const WIDE: [RegExp, number][] = [[/narrow|condensed|compressed/i, .82], [/calibri|carlito/i, .9], [/verdana|dejavu/i, 1.15], [/tahoma/i, .97], [/segoe|open sans/i, 1.02], [/garamond/i, .93], [/georgia|bookman|century/i, 1.1]];
const plain = (c: string) => c.normalize('NFD')[0];
export function wide(t: string, s: Type) {
  const f = s.font ?? ''; if (/courier|mono|consol/i.test(f)) return [...t].length * .6 * s.size; const T = /times|roman|serif|georgia|garamond|palatino|book|century(?! ?gothic)|cambria|minion/i.test(f) && !/sans/i.test(f) ? SERIF : SANS; let n = 0;
  for (const c of t) { let k = c.charCodeAt(0); if (k > 126) k = k > 0x2e80 ? -1 : plain(c).charCodeAt(0); n += k < 0 ? 1000 : k < 32 ? 0 : T[k - 32] ?? 556; }
  return n / 1000 * s.size * (WIDE.find(w => w[0].test(f))?.[1] ?? 1) * (s.bold ? 1.06 : 1) + (s.gap ?? 0) * t.length;
}
export interface Run extends Type { t: string; up?: number }
export interface Para { runs: Run[]; align?: 'start' | 'middle' | 'end' | 'justify'; left?: number; right?: number; first?: number; before?: number; after?: number; lead?: (size: number) => number; bullet?: string; tab?: number }
export interface Line { runs: Run[]; x: number; y: number; w: number; h: number; align: 'start' | 'middle' | 'end'; fill?: number }
/** Lines with y at the baseline, counted down from the top of the block. */
export function flow(paras: Para[], width = Infinity): { lines: Line[]; h: number; w: number } {
  const lines: Line[] = []; let y = 0, W = 0;
  paras.forEach((p, pi) => {
    const L = p.left ?? 0, R = p.right ?? 0, align = p.align === 'justify' ? 'start' : p.align ?? 'start'; if (pi) y += p.before ?? 0; let cur: Run[] = [], w = 0, first = true; const base = p.runs[0]?.size ?? 12;
    const room = () => width - L - R - (first ? p.first ?? 0 : 0);
    const flush = (last: boolean) => {
      while (cur.length && !cur[cur.length - 1].t.trimEnd() && cur.length > 1) w -= wide(cur.pop()!.t, base ? { size: base } : { size: 12 }); if (cur.length) cur[cur.length - 1].t = cur[cur.length - 1].t.trimEnd();
      w = cur.reduce((n, r) => n + wide(r.t, r), 0); const s = Math.max(...cur.map(r => r.size), 0) || base, h = p.lead?.(s) ?? s * 1.2, x0 = L + (first ? p.first ?? 0 : 0), x = align === 'start' ? x0 : align === 'end' ? width - R : x0 + (width - R - x0) / 2; if (w > W) W = w;
      if (cur.length) lines.push({ runs: cur, x: Number.isFinite(x) ? x : 0, y: y + h / 2 + s * .32, w, h, align, fill: p.align === 'justify' && !last && Number.isFinite(width) ? room() : undefined }); y += h; cur = []; w = 0; first = false;
    };
    const add = (r: Run, t: string) => { const l = cur[cur.length - 1]; if (l && l.size === r.size && (l as { src?: Run }).src === r) l.t += t; else cur.push(Object.assign({ ...r, t }, { src: r })); };
    if (p.bullet && p.runs[0]) add({ ...p.runs[0] }, p.bullet + ' ');
    for (const r of p.runs) for (const piece of r.t.split(/(\n)/)) {
      if (piece === '\n') { flush(true); continue; }
      for (const word of piece.replace(/\t/g, '    ').match(/[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]|[^\s\u2e80-\u9fff\uac00-\ud7af-]*-?\s*/g) ?? []) {
        if (!word) continue; const ww = wide(word.trimEnd(), r); if (w && w + ww > room() * 1.01 + .01 && cur.some(c => c.t.trim())) flush(false); add(r, word); w += wide(word, r);
      }
    }
    flush(true); y += pi < paras.length - 1 ? p.after ?? 0 : 0;
  });
  return { lines, h: y, w: W };
}
/** m puts the top left of the block, y down. */
export function write(pen: Pen, m: M, lines: Line[]) { for (const l of lines) pen.runs(mul(m, move(l.x, l.y)), l.runs, l.align, l.fill); }
