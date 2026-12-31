import { decodeText } from '../../core/bytes.ts';
import type { Bytes, Cell } from '../../core/types.ts';
import { answers, place, type Source } from './formula.ts';
import { tidy, type Format, type Grid } from './grid.ts';

const rowsOf = (cells: Map<string, Source>, show: (r: number, c: number, s: Source) => Cell) => { const rows: Cell[][] = []; for (const [k, s] of cells) { const [r, c] = k.split(',').map(Number); (rows[r] ??= [])[c] = show(r, c, s); } return rows; };
/** Fits a number into a column the way VisiCalc did: fewer decimals, then an exponent. */
const fit = (v: number, w: number) => { let s = String(+v.toPrecision(11)); if (s.length <= w) return s; const whole = String(Math.trunc(v)).length; if (!s.includes('e') && whole <= w) return String(+v.toFixed(Math.max(0, Math.min(10, w - whole - 1)))); for (let d = Math.max(0, w - 6); d >= 0; d--) if ((s = v.toExponential(d)).length <= w) return s; return '>'.repeat(w); };

/** VisiCalc saves the keys one would press to type the sheet again. */
export function visicalc(b: Bytes): Grid {
  const cells = new Map<string, Source>(); let wide = 9, all = 'G'; const own = new Map<number, number>();
  for (const l of decodeText(b.includes(0) ? b.subarray(0, b.indexOf(0)) : b).split(/[\r\n]+/)) {
    const m = /^>([A-Z]{1,2}\d{1,3}):(.*)$/i.exec(l); if (!m) { const g = /^\/G(C|F)(.+)$/.exec(l); if (g?.[1] === 'C') wide = Math.max(3, Math.min(77, parseInt(g[2]) || 9)); else if (g) all = g[2][0]; continue; }
    const [r, c] = place(m[1]); let s = m[2], format: string | undefined; const f = /^\/F(.)/.exec(s); if (f) { format = f[1]; s = s.slice(3); } if (cells.size > 1e5) break;
    if (s.startsWith('/-')) cells.set(`${r - 1},${c}`, { label: s.slice(2) ? s.slice(2).repeat(80) : '', format: '-' }); else if (s) cells.set(`${r - 1},${c}`, /^[\d+\-(.@#]/.test(s) ? { formula: s, format } : { label: s.replace(/^"/, ''), format });
  }
  // Rows are counted from 0 here and from 1 inside the formulas.
  const shifted = new Map([...cells].map(([k, v]) => { const [r, c] = k.split(',').map(Number); return [`${r + 1},${c}`, v]; })), value = answers(shifted, true); let cols = 0; for (const k of cells.keys()) cols = Math.max(cols, +k.split(',')[1] + 1); if (!cells.size) throw new Error('This worksheet is empty.');
  const rows = rowsOf(cells, (r, c, s) => { if (s.formula === undefined) return s.format === '-' ? s.label!.slice(0, wide) : s.label!; const v = value(r + 1, c); if (typeof v !== 'number') return v ?? 'ERROR'; const f = s.format && s.format !== 'D' ? s.format : all; return f === '$' ? v.toFixed(2) : f === 'I' ? tidy(String(Math.round(v))) : f === '*' ? '*'.repeat(Math.max(0, Math.min(wide - 1, Math.trunc(v)))) : tidy(fit(v, wide - 1)); });
  return { name: '', rows, header: false, widths: Array.from({ length: cols }, (_, c) => (own.get(c) ?? wide) * 7.5 + 16) };
}

/** The Unix calculator keeps its sheet as commands. */
export function sc(b: Bytes, format: Format): Grid {
  const cells = new Map<string, Source>(), names = new Map<string, string>(), cols = new Map<number, [number, number, number]>(), hidden = new Set<number>(); let max = 0;
  const at = (s: string) => { const [r, c] = place(s); max = Math.max(max, c + 1); return `${r},${c}`; }, quoted = (s: string) => s.replace(/^\s*"|"\s*$/g, '').replace(/\\(["\\])/g, '$1');
  for (const l of decodeText(b).split(/\r?\n/)) {
    if (cells.size > 5e5) break; let m = /^(let|leftstring|rightstring|label|fmt)\s+([A-Z]{1,2}\d{1,5})\s*(?:=\s*)?(.*)$/.exec(l);
    if (m) { const k = at(m[2]), was = cells.get(k) ?? {}; cells.set(k, m[1] === 'let' ? { ...was, formula: m[3] } : m[1] === 'fmt' ? { ...was, format: quoted(m[3]) } : { ...was, label: quoted(m[3]) }); continue; }
    if ((m = /^format\s+([A-Z]{1,2})\s+(\d+)\s+(\d+)\s*(\d*)/.exec(l))) cols.set(place(m[1] + '0')[1], [Math.min(200, +m[2]), Math.min(20, +m[3]), +m[4]]); else if ((m = /^hide\s+([A-Z]{1,2})\s*$/.exec(l))) hidden.add(place(m[1] + '0')[1]); else if ((m = /^define\s+(?:"([^"]+)"|(\w+))\s+(\S+)/.exec(l))) names.set((m[1] ?? m[2]).toLowerCase(), m[3]);
  }
  if (!cells.size) throw new Error('This sheet is empty.'); const value = answers(cells, false, s => names.get(s.toLowerCase()));
  const rows = rowsOf(cells, (r, c, s) => { const v = s.formula === undefined ? undefined : value(r, c), [, d, kind] = cols.get(c) ?? [10, 2, 0]; if (s.formula !== undefined && s.label === undefined && typeof v === 'string') return v; if (typeof v !== 'number') return s.label ?? ''; if (s.format && !s.format.startsWith('\u0004') && !s.format.startsWith('^D')) { try { return tidy(format(s.format.replace(/&/g, ''), v)); } catch { /* the plain way below */ } } return tidy(kind === 1 ? v.toExponential(d) : v.toFixed(d)); });
  return { name: '', rows, header: false, widths: Array.from({ length: max }, (_, c) => hidden.has(c) ? 0 : (cols.get(c)?.[0] ?? 10) * 7.5 + 16) };
}
