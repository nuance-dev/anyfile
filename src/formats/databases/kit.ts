import type { Bytes, Cell, Opened, View } from '../../core/types.ts';
import { placeMap } from '../columnar/grid.ts';

export type Sheet = Extract<View, { kind: 'table' }>['sheets'][number];
/** Rows kept per table. More would only make the first paint wait. */
export const CAP = 100000;
const strict = new TextDecoder('utf-8', { fatal: true });
export const hex = (b: Bytes, n = b.length) => { let s = ''; for (let i = 0; i < Math.min(n, b.length); i++) s += b[i].toString(16).padStart(2, '0'); return s; };
const short = (n: number) => n < 1000 ? `${n} bytes` : n < 1e6 ? `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0)} KB` : `${(n / 1e6).toFixed(1)} MB`;
const KNOWN: [string, string][] = [['89504e47', 'PNG picture'], ['ffd8ff', 'JPEG picture'], ['47494638', 'GIF picture'], ['424d', 'BMP picture'], ['25504446', 'PDF'], ['504b0304', 'ZIP'], ['1f8b08', 'gzip'], ['62706c697374', 'property list']];
/** Bytes in a cell: what they are when that is plain to see, otherwise their first few. */
export function blob(b: Bytes): string {
  if (!b.length) return ''; const h = hex(b, 8), k = KNOWN.find(([m]) => h.startsWith(m) && (m !== '424d' || b.length > 60)); if (k) return `${k[1]}, ${short(b.length)}`;
  return b.length <= 20 ? hex(b) : `${hex(b, 12)}… ${short(b.length)}`;
}
/** Text when the bytes read as text, null when they do not. */
export function words(b: Bytes): string | null {
  try { const s = strict.decode(b); let bad = 0; for (let i = 0; i < s.length && i < 4000; i++) { const c = s.charCodeAt(i); if (c < 9 || (c > 13 && c < 32) || c === 127) bad++; } return bad ? null : s; } catch { return null; }
}
/** Text or bytes, for stores that do not say which. */
export const guess = (b: Bytes): string => words(b) ?? blob(b);
export const big = (v: bigint): Cell => v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : v.toString();
const p2 = (n: number) => String(n).padStart(2, '0');
export function day(y: number, m: number, d: number): string { return `${String(y).padStart(4, '0')}-${p2(m)}-${p2(d)}`; }
/** Milliseconds since 1970 as "2024-05-01 13:20:05", without the time when it is midnight. */
export function when(ms: number, always = false): string | null {
  if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) return null; const d = new Date(Math.round(ms)), t = Math.round(ms) - Math.floor(Math.round(ms) / 864e5) * 864e5, s = day(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  return t || always ? `${s} ${clock(t)}` : s;
}
export const clock = (ms: number) => { const t = Math.floor(ms / 1000), f = Math.round(ms % 1000); return `${p2(Math.floor(t / 3600))}:${p2(Math.floor(t / 60) % 60)}:${p2(t % 60)}${f ? '.' + String(f).padStart(3, '0') : ''}`; };
/** A whole number written by hand with the point moved in: decimal(-12345, 2) is "-123.45". */
export function decimal(v: bigint, scale: number): string { const neg = v < 0n, s = (neg ? -v : v).toString().padStart(scale + 1, '0'); return (neg ? '-' : '') + (scale > 0 ? `${s.slice(0, -scale)}.${s.slice(-scale)}` : s + '0'.repeat(-scale)); }
/** A decimal as a number when a number can hold it exactly enough, else as text. */
export const exact = (s: string): Cell => s.replace(/[-.]/g, '').length <= 15 ? +s : s;
export const many = (n: number, w: string) => `${n.toLocaleString('en')} ${w}${n === 1 ? '' : 's'}`;
/** Tables with something to read come first, a lone row after them, empty ones last; the order is otherwise the file's own. */
export function tables(sheets: Sheet[], facts: Opened['facts'], also?: Opened['also']): Opened {
  if (!sheets.length) throw new Error('There are no tables in this file.');
  const rank = (s: Sheet) => s.rows.length > 2 ? 0 : s.rows.length > 1 ? 1 : 2, count = sheets.reduce((a, s) => a + (s.total ?? s.rows.length) - 1, 0);
  let places: View | null = null; for (const s of sheets) if (s.rows.length > 2 && (places = placeMap({ name: s.name, names: s.rows[0].map(String), rows: s.rows.length - 1, total: s.rows.length - 1, at: (r, c) => s.rows[r + 1][c] }))) break;
  return { view: { kind: 'table', sheets: [...sheets].sort((a, b) => rank(a) - rank(b)) }, facts: { Tables: sheets.length > 1 ? sheets.length : undefined, Rows: count.toLocaleString('en'), ...facts }, also: also?.length || places ? [...(places ? [{ name: 'Map', view: places }] : []), ...(also ?? [])].slice(0, 3) : undefined };
}
/** A key and value store. */
export function pairs(list: { k: string; v: Cell; more?: Cell[] }[], facts: Opened['facts'], head: string[] = ['Key', 'Value'], total?: number): Opened {
  return { view: { kind: 'table', sheets: [{ name: 'Entries', header: true, rows: [head, ...list.map(e => [e.k, e.v, ...(e.more ?? [])])], total: total && total > list.length ? total + 1 : undefined }] }, facts: { Entries: (total ?? list.length).toLocaleString('en'), ...facts } };
}
export { short };
