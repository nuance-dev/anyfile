// What every table store here has in common: how a value reads, how rows become a sheet, a map or pictures.
import { ascii } from '../../core/bytes.ts';
import type { Bitmap, Bytes, Cell, Opened, View } from '../../core/types.ts';

export type Val = null | undefined | boolean | number | bigint | string | Bytes | Val[] | { [k: string]: Val };
export interface Grid { name: string; names: string[]; rows: number; total: number; at(r: number, c: number): Val }
export type Sheet = Extract<View, { kind: 'table' }>['sheets'][number];
type Features = Extract<View, { kind: 'map' }>['features'];

/** How many rows are worth reading. The rest is counted, not shown. */
export const rowsFor = (cols: number) => Math.max(1000, Math.min(500000, Math.floor(3e6 / Math.max(1, cols))));

const pad = (n: number, w = 2) => String(n).padStart(w, '0'), DAY = 86400000;
export const date = (days: number): Val => { const d = new Date(days * DAY); if (isNaN(+d)) return days; const y = d.getUTCFullYear(); return `${y < 0 ? '-' : ''}${pad(Math.abs(y), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const PER: Record<string, bigint> = { s: 1n, ms: 1000n, us: 1000000n, ns: 1000000000n };
export type Unit = 's' | 'ms' | 'us' | 'ns';
const split = (v: bigint | number, unit: Unit) => { const n = typeof v === 'bigint' ? v : BigInt(Math.trunc(v)), p = PER[unit]; let s = n / p, f = n % p; if (f < 0n) { f += p; s--; } let t = f ? String(f).padStart(String(p).length - 1, '0') : ''; while (t.length > 3 && t.endsWith('000')) t = t.slice(0, -3); return [Number(s), t && '.' + t] as const; };
const clock = (s: number) => `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
export const stamp = (v: Val, unit: Unit, utc = false): Val => { if (typeof v !== 'bigint' && typeof v !== 'number' || typeof v === 'number' && !Number.isFinite(v)) return null; const [s, f] = split(v, unit), d = Math.floor(s / 86400), day = date(d); return typeof day === 'string' ? `${day} ${clock(s - d * 86400)}${f}${utc ? 'Z' : ''}` : v; };
export const time = (v: Val, unit: Unit): Val => { if (typeof v !== 'bigint' && typeof v !== 'number') return null; const [s, f] = split(v, unit); return clock(s) + f; };
export const decimal = (v: bigint, scale: number): string => { if (scale <= 0) return String(v * 10n ** BigInt(Math.min(100, -scale))); const neg = v < 0n, s = String(neg ? -v : v).padStart(scale + 1, '0'); return `${neg ? '-' : ''}${s.slice(0, -scale)}.${s.slice(-scale)}`; };
export const bigBE = (b: Bytes) => { let v = 0n; for (const x of b) v = v << 8n | BigInt(x); return b.length && b[0] & 128 ? v - (1n << BigInt(b.length * 8)) : v; };
export const bigLE = (b: Bytes) => bigBE(b.slice().reverse());
/** The shortest number that is still the same 32-bit float, so 0.1 reads as 0.1. */
export const f32 = (x: number) => { if (Number.isInteger(x) || !Number.isFinite(x)) return x; for (let p = 6; p < 9; p++) { const n = +x.toPrecision(p); if (Math.fround(n) === x) return n; } return +x.toPrecision(9); };
/** The same for 16-bit floats, given as their bits. */
export const half = (h: number) => { const s = h >> 15 ? -1 : 1, e = h >> 10 & 31, m = h & 1023; if (e === 31) return m ? NaN : s * Infinity; const x = e ? s * (1 + m / 1024) * 2 ** (e - 15) : s * m * 2 ** -24, near = 2 ** (Math.max(e, 1) - 26); for (let p = 2; p < 6; p++) { const n = +x.toPrecision(p); if (Math.abs(n - x) < near) return n; } return x; };
export const uuid = (b: Bytes) => { const h = hex(b); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };
/** Months, days and a rest in nanoseconds, in words. */
export const span = (months: number, days: number, ns: bigint) => { const out: string[] = [], y = Math.trunc(months / 12), m = months % 12; if (y) out.push(`${y} y`); if (m) out.push(`${m} mo`); if (days) out.push(`${days} d`); if (ns || !out.length) out.push((ns < 0n ? '-' : '') + time(ns < 0n ? -ns : ns, 'ns')); return out.join(' '); };

const hex = (b: Bytes) => { let s = ''; for (const x of b) s += x.toString(16).padStart(2, '0'); return s; };
const strict = new TextDecoder('utf-8', { fatal: true });
const blob = (b: Bytes) => { if (!b.length) return ''; if (b.length < 1e5) try { const s = strict.decode(b); if (!/[\x00-\x08\x0e-\x1f\x7f]/.test(s)) return s; } catch { /* not text */ } const p = picture(b); return p ? `${p} ${b.length.toLocaleString('en')} bytes` : b.length <= 32 ? hex(b) : `${hex(b.subarray(0, 16))}… ${b.length.toLocaleString('en')} bytes`; };
const plain = (v: Val): unknown => v === undefined ? null : typeof v === 'bigint' ? (Number.isSafeInteger(Number(v)) ? Number(v) : String(v)) : v instanceof Uint8Array ? blob(v) : ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>, x => plain(x as Val)) : Array.isArray(v) ? v.map(plain) : v instanceof Date ? stamp(+v, 'ms') : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;
/** A shape in words, a picture by its own name: the bytes themselves say nothing in a cell. */
const spoken = (v: Val): string | null => {
  if (v instanceof Uint8Array) { if (!isWkb(v)) return null; const le = v[0] === 1, t = new DataView(v.buffer, v.byteOffset).getUint32(1, le) & 0xffff, s = wkb(v)!, n = s.reduce((a, f) => a + f.coords.reduce((x, r) => x + r.length, 0), 0), p = s[0]?.coords[0]?.[0]; return `${['', 'Point', 'Line', 'Polygon', 'Points', 'Lines', 'Polygons', 'Shapes'][t % 1000] || 'Shape'}${n === 1 && p ? ` ${+p[0].toFixed(5)}, ${+p[1].toFixed(5)}` : n ? `, ${n.toLocaleString('en')} points` : ', empty'}`; }
  if (v && typeof v === 'object' && !Array.isArray(v)) { const b = (v as Record<string, Val>).bytes, k = Object.keys(v); if (b instanceof Uint8Array && k.length <= 2 && k.every(x => x === 'bytes' || x === 'path')) { const p = (v as Record<string, Val>).path, t = picture(b); return `${typeof p === 'string' && p ? `${p.split('/').pop()}, ` : ''}${t && !(typeof p === 'string' && p) ? `${t} picture, ` : ''}${b.length.toLocaleString('en')} bytes`; } } return null;
};
export const cell = (v: Val): Cell => { if (v === null || v === undefined) return null; if (typeof v === 'object') { const s = spoken(v); if (s) return s; } if (typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number') return v; const p = plain(v); if (typeof p !== 'object' || p === null) return p as Cell; const s = JSON.stringify(p); return s.length > 20000 ? s.slice(0, 20000) + '…' : s; };

/* A clock that says Z on every line is noise in a column; it is said once, in the facts. */
const Z = /^-?\d{4,}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?Z$/, world = new WeakSet<Sheet>();
export function calm(s: Sheet): Sheet {
  const w = s.rows[0]?.length ?? 0; for (let c = 0; c < w; c++) { let n = 0, all = true; for (let r = 1; r < s.rows.length && all; r++) { const v = s.rows[r][c]; if (v === null) continue; if (typeof v === 'string' && Z.test(v)) n++; else all = false; } if (n && all) { world.add(s); for (let r = 1; r < s.rows.length; r++) { const v = s.rows[r][c]; if (v) s.rows[r][c] = (v as string).slice(0, -1); } } } return s;
}
export const times = (sheets: Sheet[]) => sheets.some(s => world.has(s)) ? 'in UTC' : undefined;

export function sheet(g: Grid): Sheet {
  const rows: Cell[][] = [g.names]; for (let r = 0; r < g.rows; r++) { const row: Cell[] = new Array(g.names.length); for (let c = 0; c < g.names.length; c++) row[c] = cell(g.at(r, c)); rows.push(row); }
  return calm({ name: g.name, rows, header: true, total: g.total + 1 });
}
export const count = (n: number) => n.toLocaleString('en');

/* Shapes on the earth, stored as well known binary. */
type Shape = { type: 'point' | 'line' | 'polygon'; coords: number[][][] };
export function wkb(b: Bytes): Shape[] | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let p = 0; const out: Shape[] = [];
  const one = (deep: number) => {
    const le = v.getUint8(p++) === 1; let t = v.getUint32(p, le); p += 4; let dims = 2; if (t & 0x80000000) dims++; if (t & 0x40000000) dims++; if (t & 0x20000000) p += 4; t &= 0xffff; if (t > 1000) { const k = Math.floor(t / 1000); dims = k === 3 ? 4 : 3; t %= 1000; }
    const n32 = () => { const n = v.getUint32(p, le); p += 4; if (n > b.length) throw new RangeError('count'); return n; }, pt = () => { const q = [v.getFloat64(p, le), v.getFloat64(p + 8, le)]; p += dims * 8; return q; }, run = () => Array.from({ length: n32() }, pt);
    if (t === 1) { const q = pt(); if (!isNaN(q[0])) out.push({ type: 'point', coords: [[q]] }); } else if (t === 2) out.push({ type: 'line', coords: [run()] }); else if (t === 3) out.push({ type: 'polygon', coords: Array.from({ length: n32() }, run) });
    else if (t >= 4 && t <= 7 && deep < 8) { for (let i = n32(); i > 0; i--) one(deep + 1); } else throw new Error('shape');
  };
  try { one(0); } catch { return null; }
  const by = new Map<string, Shape>(); for (const s of out) { const had = by.get(s.type); if (had) had.coords.push(...s.coords); else by.set(s.type, s); } return [...by.values()];
}
const isWkb = (v: Val): v is Bytes => v instanceof Uint8Array && v.length >= 9 && v[0] < 2 && (v[0] ? v[2] === 0 || v[2] < 16 && v[2] > 2 : v[3] < 16) && wkb(v) !== null;
/** The map in a table: a column of shapes, if one was named or can be found. */
export function geoMap(g: Grid, shapeCol?: string, shapes: (v: Val) => Shape[] | null = v => v instanceof Uint8Array ? wkb(v) : null): Extract<View, { kind: 'map' }> | null {
  let gc = shapeCol ? g.names.indexOf(shapeCol) : -1;
  if (gc < 0 && !shapeCol) gc = g.names.findIndex((_, c) => { let seen = 0; for (let r = 0; r < g.rows && r < 200; r++) { const v = g.at(r, c); if (v === null || v === undefined) continue; if (!isWkb(v)) return false; if (++seen > 4) break; } return seen > 0; });
  if (gc < 0) return null;
  const words = g.names.map((n, i) => i).filter(c => c !== gc && typeof g.at(0, c) === 'string'), title = words.find(c => /^(name|title|label)/i.test(g.names[c])) ?? words.find(c => /name|title|place|label/i.test(g.names[c])) ?? words[0];
  const features: Features = []; let big = false, points = 0;
  for (let r = 0; r < g.rows && points < 4e6; r++) {
    const v = g.at(r, gc), s = v === null || v === undefined ? null : shapes(v); if (!s) continue; const props: Record<string, Cell> = {}; let k = 0; for (let c = 0; c < g.names.length && k < 8; c++) if (c !== gc && c !== title) { const x = cell(g.at(r, c)); if (x !== null && x !== '' && !(typeof x === 'string' && x.length > 80)) { props[g.names[c]] = x; k++; } }
    for (const f of s) { for (const ring of f.coords) { points += ring.length; for (const q of ring) if (Math.abs(q[0]) > 181 || Math.abs(q[1]) > 91) big = true; } features.push({ ...f, name: title === undefined ? undefined : String(cell(g.at(r, title)) ?? '') || undefined, props }); }
  }
  return features.length ? { kind: 'map', features, ...(big ? { projected: true } : {}) } : null;
}
/** Two number columns that can only be a place. */
export function placeMap(g: Grid) {
  const find = (re: RegExp, max: number) => g.names.findIndex((n, c) => re.test(n) && [0, 1, 2].some(r => typeof g.at(r, c) === 'number') && [0, 1, 2].every(r => { const v = g.at(r, c); return v === null || v === undefined || typeof v === 'number' && Math.abs(v) <= max; })), la = find(/^(lat|latitude)$/i, 90), lo = find(/^(lon|lng|long|longitude)$/i, 180);
  if (la < 0 || lo < 0 || g.rows < 2) return null;
  const names = [...g.names, '\u0000at'], pts: Grid = { ...g, names, rows: Math.min(g.rows, 100000), at: (r, c) => c < g.names.length ? g.at(r, c) : [g.at(r, lo), g.at(r, la)] };
  return geoMap(pts, '\u0000at', v => { const [x, y] = v as number[]; return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) ? [{ type: 'point', coords: [[[x, y]]] }] : null; });
}

/* Pictures kept inside a table, as data sets for teaching machines do. */
export const picture = (b: Bytes) => b.length < 24 ? '' : b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' ? 'PNG' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'JPEG' : ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP' ? 'WebP' : ascii(b, 0, 4) === 'GIF8' ? 'GIF' : '';
const sizeOf = (b: Bytes, t: string): [number, number] => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (t === 'PNG') return [v.getUint32(16), v.getUint32(20)]; if (t === 'GIF') return [v.getUint16(6, true), v.getUint16(8, true)]; if (t === 'JPEG') for (let p = 2; p + 9 < b.length;) { if (b[p] !== 0xff) { p++; continue; } const m = b[p + 1]; if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [v.getUint16(p + 7), v.getUint16(p + 5)]; p += m === 0xff ? 1 : m === 1 || m >= 0xd0 && m <= 0xd9 ? 2 : 2 + v.getUint16(p + 2); } return [0, 0]; };
export function pictures(g: Grid): Extract<View, { kind: 'cards' }> | null {
  const bytesOf = (v: Val): Bytes | null => { const b = v instanceof Uint8Array ? v : v && typeof v === 'object' && !Array.isArray(v) && (v as Record<string, Val>).bytes; return b instanceof Uint8Array ? b : null; };
  const pc = g.names.findIndex((_, c) => { for (let r = 0; r < g.rows && r < 20; r++) { const b = bytesOf(g.at(r, c)); if (b) return !!picture(b); } return false; }); if (pc < 0) return null;
  const cards: Extract<View, { kind: 'cards' }>['cards'] = [], text = g.names.findIndex((n, c) => c !== pc && /name|title|text|caption|label/i.test(n)); let room = 64e6;
  for (let r = 0; r < g.rows && cards.length < 600 && room > 0; r++) { const b = bytesOf(g.at(r, pc)), t = b && picture(b); if (!b || !t) continue; room -= b.length; const [w, h] = sizeOf(b, t), image: Bitmap = { w, h, blob: { type: `image/${t.toLowerCase()}`, data: b.slice() } }; cards.push({ title: text < 0 ? undefined : String(cell(g.at(r, text)) ?? ''), image, lines: g.names.flatMap((n, c): [string, string][] => { const v = c === pc || c === text ? null : cell(g.at(r, c)); return v === null || String(v).length > 200 ? [] : [[n, String(v)]]; }).slice(0, 8) }); }
  return cards.length ? { kind: 'cards', cards } : null;
}

/** One table, shown the way it is best seen, with the other ways beside it. */
export function present(g: Grid, facts: Opened['facts'], geo?: string, more: Sheet[] = []): Opened {
  if (!g.names.length) throw new Error('This table has no columns.');
  const table: Extract<View, { kind: 'table' }> = { kind: 'table', sheets: [sheet(g), ...more] }, map = geo === undefined ? geoMap(g) : geoMap(g, geo), dots = map ? null : placeMap(g), cards = pictures(g);
  facts = { Rows: count(g.total), Columns: g.names.length, ...facts, Times: times(table.sheets), ...(g.rows < g.total ? { Shown: `the first ${count(g.rows)} rows` } : {}) };
  if (map) return { view: map, facts, also: [{ name: 'Table', view: table }] };
  if (cards) return { view: cards, facts: { ...facts, Pictures: cards.cards.length < g.total ? `the first ${count(cards.cards.length)} are shown` : undefined }, also: [{ name: 'Table', view: table }] };
  return { view: table, facts, ...(dots ? { also: [{ name: 'Map', view: dots }] } : {}) };
}
