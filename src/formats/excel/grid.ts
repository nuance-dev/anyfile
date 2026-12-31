import type { Cell } from '../../core/types.ts';
export interface Grid { name: string; rows: Cell[][]; widths?: number[]; header?: boolean; total?: number }
/** Elapsed time, unlike a calendar date, is independent of the workbook epoch. */
export const SPAN = /\[[hms]+\]/i;
export type Format = (code: string, v: number | string) => string;
/** What the cell shows. It stays a number when nothing but digits is shown, so that sums work. */
export const tidy = (s: string): Cell => { s = s.trim(); const n = Number(s); return s && String(n) === s ? n : s; };
const NONE: Cell[] = [], WIDE = 340;
const none = (v: Cell | undefined) => v === null || v === undefined || typeof v === 'string' && !/[^\s\x00-\x1f]/.test(v);
/** Where the content starts: people often leave a row and a column free. */
export function corner(g: Grid): [number, number] {
  let top = 0, left = Infinity; while (top < g.rows.length && !g.rows[top]?.some(v => !none(v))) top++; if (top === g.rows.length) return [0, 0];
  for (let y = top; y < g.rows.length && left; y++) { const r = g.rows[y]; if (r) for (let x = 0; x < r.length && x < left; x++) if (!none(r[x])) left = x; } return [top, left];
}
/** Columns fit their content. The width from the file counts only where a long text would otherwise be cut short, or where a column is hidden. */
function fair(rows: Cell[][], widths: number[]) {
  const long: number[] = []; for (let y = 0; y < rows.length && y < 5000; y++) { const r = rows[y]; for (let x = 0; x < r.length && x < widths.length; x++) { const v = r[x]; if (v === null || typeof v === 'string' && v.length > 18 && none(r[x + 1])) continue; const n = typeof v === 'string' ? Math.max(...v.split('\n', 20).map(l => l.length)) : String(v).length; if (!(long[x] >= n)) long[x] = n; } }
  return widths.map((w, x) => { if (!w) return w; const need = (long[x] ?? 0) * 8 + 24; return need > WIDE && w > WIDE ? Math.min(w, need, 700) : undefined; }) as number[];
}
/** Dense rows, without the empty ones around and without holes that a view would trip on. */
export function square(g: Grid, [top, left] = corner(g)): Grid {
  let end = g.rows.length; while (end > top && !g.rows[end - 1]?.some(v => !none(v))) end--;
  const rows: Cell[][] = new Array(end - top); let room = 3e7;
  for (let y = top; y < end; y++) { const r = g.rows[y]; if (!r?.length) { rows[y - top] = NONE; continue; } let w = r.length; while (w > left && none(r[w - 1])) w--; if ((room -= w) < 0) { rows.length = y - top; g.total ??= end - top; break; } const o: Cell[] = rows[y - top] = new Array(Math.max(0, w - left)); for (let x = left; x < w; x++) o[x - left] = r[x] ?? null; }
  return { ...g, rows, widths: g.widths && fair(rows, Array.from(g.widths.slice(left))), header: top ? undefined : g.header };
}
