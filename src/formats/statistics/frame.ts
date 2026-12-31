// What every statistics program has in common: named columns with labels, codes that stand for words, and numbers that stand for dates.
import type { Cell, Opened, View } from '../../core/types.ts';

export interface Var { name: string; label?: string; type?: string; format?: string; measure?: string; missing?: string; values: Cell[]; codes?: Map<Cell, string> }
export interface Frame { name: string; vars: Var[]; n: number; read: number }
export type Sheet = Extract<View, { kind: 'table' }>['sheets'][number];

/** The curves in a sheet whose first column only climbs or only falls. Null when it holds something else. */
export function plot(s: Sheet): { name: string; view: View } | null {
  const [head, ...rows] = s.rows, x = rows.map(r => r[0]); if (rows.length < 5 || head.length < 2 || head.length > 24 || x.some(v => typeof v !== 'number')) return null; const up = (x[1] as number) > (x[0] as number); for (let i = 1; i < x.length; i++) if (up ? !(x[i]! > x[i - 1]!) : !(x[i]! < x[i - 1]!)) return null;
  const series = head.slice(1).flatMap((h, c) => { const at = rows.filter(r => typeof r[c + 1] === 'number'); return at.length > 1 ? [{ name: String(h ?? ''), x: Float64Array.from(at, r => r[0] as number), y: Float64Array.from(at, r => r[c + 1] as number) }] : []; });
  return series.length ? { name: 'Plot', view: { kind: 'chart', series, x: String(head[0] ?? '') || undefined } } : null;
}

const MOST = 4e6;
/** How many rows to read: all of them unless the table would not fit in memory. */
export const room = (rows: number, cols: number) => { if (!Number.isSafeInteger(rows) || rows < 0 || !Number.isSafeInteger(cols) || cols < 0 || cols > 1e6) throw new Error('This file is damaged.'); return Math.min(rows, Math.max(1, Math.floor(MOST / Math.max(1, cols)))); };

export function dataSheet(f: Frame, words = true): Sheet {
  const rows: Cell[][] = [f.vars.map(v => v.name)], maps = f.vars.map(v => words && v.codes?.size ? v.codes : null);
  for (let i = 0; i < f.read; i++) rows.push(f.vars.map((v, c) => { const x = v.values[i] ?? null, m = maps[c]; return m && x !== null ? m.get(x) ?? x : x; }));
  return { name: f.name, rows, header: true, ...(f.n > f.read ? { total: f.n + 1 } : {}) };
}

const listed = (m?: Map<Cell, string>) => m?.size ? [...m].slice(0, 200).map(([k, v]) => `${k} = ${v}`).join(', ') : null;
/** The list of columns, as the programs show it on their second tab. Null when it would say nothing new. */
export function varSheet(f: Frame): Sheet | null {
  const all: [string, (v: Var) => Cell][] = [['Name', v => v.name], ['Label', v => v.label || null], ['Type', v => v.type || null], ['Format', v => v.format || null], ['Values', v => listed(v.codes)], ['Missing', v => v.missing || null], ['Measure', v => v.measure || null]];
  const use = all.filter(([, get], i) => !i || f.vars.some(v => get(v) !== null)); const vars = f.vars.filter(v => v.name); if (use.length < 2 || !vars.length) return null;
  return { name: 'Variables', header: true, rows: [use.map(u => u[0]), ...vars.map(v => use.map(u => u[1](v)))] };
}

/** Data first, then the columns; codes instead of words one click away. */
export function framed(frames: Frame[], facts: Opened['facts'] = {}): Opened {
  const sheets = (words: boolean) => frames.flatMap(f => { const d = dataSheet(f, words), v = varSheet(f); if (v && frames.length > 1) v.name = `${f.name} variables`; return v ? [d, v] : [d]; });
  const coded = frames.some(f => f.vars.some(v => v.codes?.size && v.values.some(x => v.codes!.has(x)))), one = frames.length === 1 ? frames[0] : null;
  return { view: { kind: 'table', sheets: sheets(true) }, facts: { ...(one ? { Rows: one.n, Columns: one.vars.length } : { Tables: frames.length }), ...facts }, ...(coded ? { also: [{ name: 'Codes', view: { kind: 'table', sheets: sheets(false) } as View }] } : {}) };
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const p2 = (n: number, w = 2) => String(Math.abs(n)).padStart(w, '0');
/** A moment by its pattern: yyyy yy MM MMM MMMM dd d EEE EEEE HH mm ss SSS. Null when no calendar goes that far. */
export function stamp(ms: number, pat: string): string | null {
  const t = new Date(Math.round(ms)); if (!Number.isFinite(ms) || Number.isNaN(+t)) return null; const y = t.getUTCFullYear(), m = t.getUTCMonth(), d = t.getUTCDate();
  return pat.replace(/y{4}|yy|M{1,4}|dd?|E{3,4}|HH|hh|mm|ss|SSS|aa/g, k => ({ yyyy: (y < 0 ? '-' : '') + p2(y, 4), yy: p2(y % 100), M: String(m + 1), MM: p2(m + 1), MMM: MON[m], MMMM: stampLong(m), d: String(d), dd: p2(d), EEE: DAY[t.getUTCDay()].slice(0, 3), EEEE: DAY[t.getUTCDay()], HH: p2(t.getUTCHours()), hh: p2(t.getUTCHours() % 12 || 12), mm: p2(t.getUTCMinutes()), ss: p2(t.getUTCSeconds()), SSS: p2(t.getUTCMilliseconds(), 3), aa: t.getUTCHours() < 12 ? 'AM' : 'PM' })[k] ?? k);
}
const stampLong = (m: number) => ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m];
/** Seconds as a length of time, 27:46:40. */
export function clock(s: number, sec = true, dec = 0): string { const neg = s < 0; let a = Math.abs(s); if (!dec) a = Math.round(a); const h = Math.floor(a / 3600), m = Math.floor(a % 3600 / 60), r = a % 60; return `${neg ? '-' : ''}${h}:${p2(m)}${sec ? `:${dec ? r.toFixed(dec).padStart(3 + dec, '0') : p2(r)}` : ''}`; }
export const DAY_MS = 864e5;

const decoders = new Map<string, TextDecoder>();
/** Decodes one cell of text. Unknown names fall back to the Western one. */
export function decoder(name: string): (b: Uint8Array) => string {
  let d = decoders.get(name); if (!d) { try { d = new TextDecoder(name); } catch { d = new TextDecoder('windows-1252'); } decoders.set(name, d); } const t = d;
  return b => t.decode(b);
}
/** For files that do not say: UTF-8 when everything reads as UTF-8. */
export function guess(parts: Uint8Array[]) { try { const u = new TextDecoder('utf-8', { fatal: true }); for (const p of parts) u.decode(p); return 'utf-8'; } catch { return 'windows-1252'; } }
