// Small things the whole family needs.
import { Xml, Zip, decodeText, inflate } from '../../core/bytes.ts';
import type { Bytes, Cell } from '../../core/types.ts';
import type { Picture } from './mind.ts';

export type Any = Record<string, any>;
/** One text out of a ZIP, or the file itself when it is not packed. */
export async function zipped(b: Bytes, want: RegExp): Promise<string> { if (b[0] === 0x50 && b[1] === 0x4b) { const z = new Zip(b), e = z.list().find(f => want.test(f.path)); if (!e) throw new Error('nothing to read in this package'); return z.text(e.path); } return gunzipped(b); }
export const unpack = async (b: Bytes): Promise<Bytes> => b[0] === 0x1f && b[1] === 0x8b ? inflate(b, 'gzip', 4e8) : b;
export const gunzipped = async (b: Bytes) => decodeText(await unpack(b)).replace(/^\ufeff/, '');
export function b64(b: Bytes): string { let s = ''; for (let i = 0; i < b.length; i += 32766) s += btoa(String.fromCharCode(...b.subarray(i, i + 32766))); return s; }
export function unb64(s: string): Uint8Array { const t = atob(s.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z\d+/]/g, '')), o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; }
export function pixels(b: Bytes): [number, number, string] | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (b[0] === 0x89 && b[1] === 0x50) return [v.getUint32(16), v.getUint32(20), 'image/png']; if (b[0] === 0x47 && b[1] === 0x49) return [v.getUint16(6, true), v.getUint16(8, true), 'image/gif'];
  if (b[0] === 0xff && b[1] === 0xd8) { let p = 2; while (p + 9 < b.length) { if (b[p] !== 0xff) { p++; continue; } const m = b[p + 1]; if (m === 0xff || m === 0 || m >= 0xd0 && m <= 0xd9) { p += m === 0xff ? 1 : 2; continue; } if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [v.getUint16(p + 7), v.getUint16(p + 5), 'image/jpeg']; p += 2 + v.getUint16(p + 2); } }
  return null;
}
export function picture(b: Bytes, w?: number, h?: number): Picture | undefined { const s = pixels(b); if (!s || !s[0] || !s[1]) return; const f = s[0] / s[1]; return { href: `data:${s[2]};base64,${b64(b)}`, w: w || (h ? h * f : s[0]), h: h || (w ? w / f : s[1]) }; }
/** A property list in either of its spellings. */
export function data(b: Bytes, binary: (b: Bytes) => any): unknown {
  if (String.fromCharCode(...b.subarray(0, 6)) === 'bplist') return binary(b); const top = Xml.parse(decodeText(b)).find('plist')?.nodes[0]; if (!top) throw new Error('not a property list');
  const val = (x: Xml, d = 0): any => { if (d > 900) throw new Error('nested too deep'); switch (x.tag) { case 'dict': { const o: Any = {}, k = x.nodes; for (let i = 0; i + 1 < k.length; i += 2) o[k[i].text] = val(k[i + 1], d + 1); return o; } case 'array': return x.nodes.map(n => val(n, d + 1)); case 'integer': case 'real': return Number(x.text); case 'true': return true; case 'false': return false; case 'data': return unb64(x.text); default: return x.text; } };
  return val(top);
}

/* Dates and money */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const months = MON;
/** 2024-03-09 or 20240309 as "9 Mar 2024". What is not a date comes back as it was. */
export function day(s: string | undefined | null): string { const m = /^(\d{4})-?(\d\d)-?(\d\d)/.exec(String(s ?? '').trim()); if (!m || +m[2] < 1 || +m[2] > 12) return String(s ?? '').trim(); return `${+m[3]} ${MON[+m[2] - 1]} ${m[1]}`; }
export const iso = (s: string | undefined | null) => { const m = /^(\d{4})-?(\d\d)-?(\d\d)/.exec(String(s ?? '').trim()); return m ? `${m[1]}-${m[2]}-${m[3]}` : String(s ?? '').trim(); };
export const stamp = (ms: number) => Number.isFinite(ms) && Math.abs(ms) < 8e15 ? new Date(ms).toISOString().slice(0, 10) : '';
/** Any way of writing an amount: 1,234.50 and 1.234,50 and (12.00) and 12.00-. */
export function amount(s: unknown): number | null {
  let t = String(s ?? '').trim().replace(/[\s'\u00a0\u202f]/g, ''); if (!t) return null; let sign = 1; if (/^\(.*\)$/.test(t)) { sign = -1; t = t.slice(1, -1); } if (/-$/.test(t)) { sign = -1; t = t.slice(0, -1); }
  t = t.replace(/^[^\d.,+-]+|[^\d.,]+$/g, ''); const c = t.lastIndexOf(','), d = t.lastIndexOf('.'); if (c > d && (t.length - c <= 3 || d >= 0) || c >= 0 && d < 0 && t.length - c !== 4) t = t.replace(/\./g, '').replace(',', '.'); else t = t.replace(/,/g, ''); const n = parseFloat(t); return Number.isFinite(n) ? n * sign : null;
}
const FEW: Record<string, number> = { JPY: 0, KRW: 0, CLP: 0, VND: 0, ISK: 0, PYG: 0, UGX: 0, KWD: 3, BHD: 3, OMR: 3, JOD: 3, TND: 3 };
export const places = (cur?: string) => FEW[cur ?? ''] ?? 2;
export const money = (n: number | null | undefined, cur?: string): string => { if (n === null || n === undefined || !Number.isFinite(n)) return ''; const d = places(cur), [a, b] = Math.abs(n).toFixed(d).split('.'); return `${n < 0 && +Math.abs(n).toFixed(d) ? '−' : ''}${a.replace(/\B(?=(\d{3})+$)/g, ',')}${b ? `.${b}` : ''}${cur ? ` ${cur}` : ''}`; };
export const plural = (n: number, w: string) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;
/** Drops the columns in which nothing was ever written. */
export function slim(rows: Cell[][]): Cell[][] { const keep = (rows[0] ?? []).map((_, c) => rows.some((r, i) => i > 0 && r[c] !== null && r[c] !== undefined && r[c] !== '')); return rows.map(r => r.filter((_, c) => keep[c])); }
