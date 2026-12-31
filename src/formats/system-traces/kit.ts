// Small pieces every reader here shares.
import { esc } from '../../core/bytes.ts';
import type { Bytes, Cell, Opened, View } from '../../core/types.ts';

export type Facts = NonNullable<Opened['facts']>;
export type Sheet = Extract<View, { kind: 'table' }>['sheets'][number];
export type Card = Extract<View, { kind: 'cards' }>['cards'][number];
export const ROWS = 400000;

const p2 = (n: number) => String(n).padStart(2, '0');
/** Milliseconds since 1970 as "2026-01-31 08:05:09". Empty when it is no date anyone meant. */
export function when(ms: number, part = 0): string {
  if (!Number.isFinite(ms) || ms <= 0 || ms > 7e12) return ''; const d = new Date(ms); let s = `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`;
  if (part) s += '.' + (ms % 1000 / 1000).toFixed(part).slice(2); return s;
}
/** Windows counts tenths of microseconds since 1601. */
export const filetime = (v: DataView, p: number) => { const t = v.getBigUint64(p, true); return t ? Number(t / 10n) / 1000 - 11644473600000 : 0; };
export const count = (n: number) => n.toLocaleString('en-US');
export const plural = (n: number, w: string) => `${count(n)} ${w}${n === 1 ? '' : 's'}`;
export const hex = (n: number | bigint, w = 0) => '0x' + n.toString(16).toUpperCase().padStart(w, '0');
export const took = (ms: number) => ms >= 172800000 ? `${+(ms / 86400000).toFixed(1)} days` : ms >= 3600000 ? `${Math.floor(ms / 3600000)} h ${Math.floor(ms % 3600000 / 60000)} min` : ms >= 60000 ? `${Math.floor(ms / 60000)} min ${Math.round(ms % 60000 / 1000)} s` : ms >= 1000 ? `${+(ms / 1000).toFixed(2)} s` : ms >= 1 ? `${+ms.toFixed(ms < 10 ? 2 : 1)} ms` : ms > 0 ? `${+(ms * 1000).toFixed(1)} µs` : '0';
export const utf16 = (b: Bytes, p = 0, n = b.length - p) => new TextDecoder('utf-16le').decode(b.subarray(p, p + Math.max(0, n)));
/** UTF-16 up to its closing zero. */
export function wide(b: Bytes, p: number, max = 65536): string { let e = p; const z = Math.min(b.length - 1, p + max); while (e < z && (b[e] || b[e + 1])) e += 2; return utf16(b, p, e - p); }
export function narrow(b: Bytes, p: number, max = 65536): string { let e = p; const z = Math.min(b.length, p + max); while (e < z && b[e]) e++; return new TextDecoder('windows-1252').decode(b.subarray(p, e)); }

export const table = (sheets: Sheet[], facts?: Facts, also?: Opened['also']): Opened => { const s = sheets.filter(x => x.rows.length > 1 || (x.header === false && x.rows.length)); if (!s.length) throw new Error('There is nothing in this file'); return { view: { kind: 'table', sheets: s }, facts, also }; };
export const sheet = (name: string, head: string[], rows: Cell[][], total?: number): Sheet => {
  const used = head.map((_, i) => rows.some(r => r[i] !== null && r[i] !== undefined && r[i] !== '')), all = used.every(Boolean) || !rows.length;
  return { name, header: true, total, rows: all ? [head, ...rows] : [head.filter((_, i) => used[i]), ...rows.map(r => r.filter((_, i) => used[i]))] };
};
export const cards = (c: Card[], facts?: Facts, also?: Opened['also']): Opened => { if (!c.length) throw new Error('There is nothing in this file'); return { view: { kind: 'cards', cards: c }, facts, also }; };
export const line = (k: string, v: unknown): [string, string][] => v === undefined || v === null || v === '' ? [] : [[k, String(v)]];

/** A report: words first, tables after. */
export const CSS = `.doc{max-width:62em}h1{font-size:1.75em}h2{font-size:1.15em;margin-top:2em}p.lead{font-size:1.06em;margin-bottom:1.2em}table.kv{border-collapse:collapse}table.kv td,table.kv th{border:0;padding:.16em 0;text-align:left;font-weight:400;vertical-align:top}table.kv th{color:var(--soft);padding-right:1.8em;white-space:nowrap}
table.stack{border-collapse:collapse;font:13px/1.55 var(--mono);width:100%}table.stack td{border:0;padding:.12em 1.4em .12em 0;vertical-align:top;white-space:nowrap}table.stack td:first-child{color:var(--faint);text-align:right;padding-right:1em;width:1%}table.stack td.f{white-space:normal;overflow-wrap:anywhere}table.stack td.m{color:var(--soft)}table.stack tr.own td{color:var(--ink)}table.stack tr.own td.f{font-weight:600}
table.list{border-collapse:collapse;font-size:14px;line-height:1.45}table.list th{text-align:left;font-weight:500;color:var(--soft)}table.list td,table.list th{padding:.34em 1.6em .34em 0;vertical-align:top;border:0;border-bottom:1px solid var(--line)}
.pill{display:inline-block;border-radius:99px;padding:.05em .7em;font-size:.82em;font-weight:600;color:#fff}`;
export const kv = (l: [string, unknown][]) => { const f = l.filter(([, v]) => v !== undefined && v !== null && v !== ''); return f.length ? `<table class="kv">${f.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>` : ''; };
export const list = (head: string[], rows: unknown[][]) => rows.length ? `<table class="list"><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>` : '';
export const doc = (html: string, facts?: Facts, also?: Opened['also']): Opened => ({ view: { kind: 'doc', html, css: CSS }, facts, also });
export { esc };
