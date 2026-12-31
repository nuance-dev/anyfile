import { inflateSync } from 'fflate';
import { concat, decodeText, inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Cell, View } from '../../core/types.ts';

export type Table = Extract<View, { kind: 'table' }>;
const MAX = 400e6;
/** Block gzip is many small gzip members; the native inflater stops after the first. */
export async function unzip(b: Bytes): Promise<{ data: Bytes; cut: boolean }> {
  if (b[0] !== 0x1f || b[1] !== 0x8b) return { data: b, cut: false };
  if (!(b[3] & 4 && b[12] === 66 && b[13] === 67)) { const data = await inflate(b, 'gzip', MAX); return { data, cut: data.length >= MAX }; }
  const out: Uint8Array[] = []; let p = 0, n = 0, cut = false;
  while (p + 26 <= b.length) {
    if (b[p] !== 0x1f || b[p + 1] !== 0x8b) { cut = true; break; } const xl = b[p + 10] | b[p + 11] << 8, size = (b[p + 16] | b[p + 17] << 8) + 1; if (size < xl + 20) { cut = true; break; }
    if (p + size > b.length) { cut = true; break; } const e = p + size, raw = b[e - 4] | b[e - 3] << 8 | b[e - 2] << 16; if (raw > 65536) { cut = true; break; }
    if (raw) { try { out.push(inflateSync(b.subarray(p + 12 + xl, e - 8), { out: new Uint8Array(raw) })); } catch { cut = true; break; } } n += raw; p = e; if (n > MAX) { cut = true; break; }
  }
  if (!n && cut) throw new Error('damaged'); return { data: concat(out), cut };
}
export const words = (b: Bytes) => decodeText(b).replace(/^\ufeff/, '');
export const many = (n: number) => n.toLocaleString('en');
export const bases = (n: number, unit = 'bases') => n >= 1e6 ? `${(n / 1e6).toFixed(n < 1e7 ? 2 : 1)} million ${unit}` : `${many(n)} ${unit}`;
export const table = (name: string, head: string[], rows: Cell[][], total?: number): Table => ({ kind: 'table', sheets: [{ name, rows: [head, ...rows], header: true, ...(total && total > rows.length ? { total } : {}) }] });
/** Lines without a second copy of the whole text. */
export function* linesOf(s: string): Generator<string> { let p = 0; while (p < s.length) { let e = s.indexOf('\n', p); if (e < 0) e = s.length; yield s.charCodeAt(e - 1) === 13 && e > p ? s.slice(p, e - 1) : s.slice(p, e); p = e + 1; } }
export const cell = (s: string | undefined): Cell => { if (s === undefined || s === '') return null; return s.length < 16 && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s) ? +s : s; };
/** chr2 before chr10, X Y M last, scaffolds after. */
export const natural = (a: string, b: string) => { const k = (s: string) => { const m = /^(?:chr)?(\d+|[XYMWZ]|MT)$/i.exec(s); return m ? /\d/.test(m[1]) ? +m[1] : 1000 + 'XYWZM'.indexOf(m[1][0].toUpperCase()) : 1e6; }; return k(a) - k(b) || a.localeCompare(b, 'en', { numeric: true }); };
/** "15-APR-2009" and "Fri Feb 13 09:16:11 2004" as 2009-04-15. Anything else stays as it was written. */
export const day = (s?: string) => { const m = /^(\d{1,2})-([a-z]{3})-(\d{4})$/i.exec(s ?? ''), k = /^[a-z]{3} ([a-z]{3}) +(\d{1,2}) [\d:]+ (\d{4})$/i.exec(s ?? ''), p = m ? [m[3], m[2], m[1]] : k ? [k[3], k[1], k[2]] : null, i = p ? 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(p[1].toLowerCase()) : -1; return p && i >= 0 && i % 3 === 0 ? `${p[0]}-${String(i / 3 + 1).padStart(2, '0')}-${p[2].padStart(2, '0')}` : s; };
export { Reader };
