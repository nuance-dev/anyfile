import type { AsyncBuffer, FileMetaData, SchemaElement } from 'hyparquet';
import { near } from '../../core/far.ts';
import type { Bytes, Far } from '../../core/types.ts';
import { bigBE, date, decimal, f32, rowsFor, span, stamp, time, type Grid, type Unit, type Val } from './grid.ts';

const U: Record<string, Unit> = { MILLIS: 'ms', MICROS: 'us', NANOS: 'ns' };
/** The library reads raw values; what they mean is decided here, so that decimals and nanoseconds stay exact. */
function meaning(e: SchemaElement): ((v: Val) => Val) | null {
  const l = e.logical_type as (Record<string, unknown> & { type: string }) | undefined, c = e.converted_type, is = (x: string) => l?.type === x || c === x, some = (f: (v: Val) => Val) => (v: Val) => v === null || v === undefined ? null : f(v);
  if (is('DECIMAL')) { const s = e.scale ?? Number(l?.scale ?? 0); return some(v => decimal(v instanceof Uint8Array ? bigBE(v) : BigInt(v as number), s)); }
  if (is('DATE')) return some(v => date(Number(v)));
  if (l?.type === 'TIMESTAMP') return some(v => stamp(v, U[l.unit as string], !!l.isAdjustedToUTC)); if (c === 'TIMESTAMP_MILLIS' || c === 'TIMESTAMP_MICROS') return some(v => stamp(v, c === 'TIMESTAMP_MILLIS' ? 'ms' : 'us', true));
  if (l?.type === 'TIME') return some(v => time(v, U[l.unit as string])); if (c === 'TIME_MILLIS' || c === 'TIME_MICROS') return some(v => time(v, c === 'TIME_MILLIS' ? 'ms' : 'us'));
  if (is('INTERVAL')) return some(v => { const b = v as Uint8Array, d = new DataView(b.buffer, b.byteOffset, 12); return span(d.getUint32(0, true), d.getUint32(4, true), BigInt(d.getUint32(8, true)) * 1000000n); });
  if (e.type === 'INT96') return some(v => { const x = BigInt.asUintN(96, v as bigint), day = x >> 64n, ns = x & 0xffffffffffffffffn; return stamp((day - 2440588n) * 86400000000000n + ns, 'ns'); });
  if (e.type === 'FLOAT') return some(v => f32(v as number)); if (is('BSON')) return some(v => v); return null;
}
export interface Parquet { grid: Grid; meta: Record<string, string>; by: string; packed: string; left: string[]; geo?: string; crs84: boolean; ids: (number | undefined)[] }

export async function readParquet(all: Bytes | Far, name: string, max?: number): Promise<Parquet> {
  const [{ parquetMetadata, parquetRead, parquetSchema }, { compressors }] = await Promise.all([import('hyparquet'), import('hyparquet-compressors')]);
  const f = 'get' in all ? all : near(all), end = new Uint8Array(f.get(f.size - 8, 8)), tail = String.fromCharCode(...end.subarray(4)); if (tail === 'PARE') throw new Error('This table is encrypted.'); if (tail !== 'PAR1') throw new Error('This file ends too early, and a Parquet table keeps its index at the end.');
  const n = new DataView(end.buffer).getUint32(0, true); if (n + 12 > f.size) throw new Error('The index of this table is damaged.');
  const md: FileMetaData = parquetMetadata(f.get(f.size - 8 - n, n + 8).slice().buffer as ArrayBuffer, { geoparquet: false }), tree = parquetSchema(md), names = tree.children.map(c => c.element.name), meta = Object.fromEntries((md.key_value_metadata ?? []).map(k => [k.key, k.value ?? '']));
  const fix = tree.children.map(c => { const e = c.element; if (c.children.length || e.repetition_type === 'REPEATED') return null; const f = meaning(e), geo = /^GEO/.test(e.logical_type?.type ?? ''); if (f || geo) { delete e.logical_type; delete e.converted_type; if (e.type === 'INT96') e.converted_type = 'INT_64'; } return f; });
  const file: AsyncBuffer = { byteLength: f.size, slice: (s, e = f.size) => f.get(s, e - s).slice().buffer as ArrayBuffer }, total = Number(md.num_rows), cap = Math.min(total, max ?? rowsFor(names.length)), parsers = { timestampFromMilliseconds: (v: bigint) => stamp(v, 'ms'), timestampFromMicroseconds: (v: bigint) => stamp(v, 'us'), timestampFromNanoseconds: (v: bigint) => stamp(v, 'ns'), dateFromDays: (v: number) => date(v), geometryFromBytes: (x: Uint8Array) => x, geographyFromBytes: (x: Uint8Array) => x };
  if (!Number.isSafeInteger(total) || total < 0 || total > 1 && !md.row_groups.length) throw new Error('The index of this table is damaged.');
  const read = async (columns?: string[]) => { let rows: Val[][] = []; await parquetRead({ file, metadata: md, compressors, utf8: false, geoparquet: false, parsers, rowStart: 0, rowEnd: cap, columns, onComplete: r => { rows = r; } }); return rows; };
  let at: (r: number, c: number) => Val; const left: string[] = [];
  try { const rows = cap ? await read() : []; if (rows.length < cap) throw new Error('rows missing'); at = (r, c) => rows[r][c]; }
  catch (e) { const cols: (Val[] | null)[] = []; for (const c of names) try { const r = await read([c]); if (r.length < cap) throw e; cols.push(r.map(x => x[0])); } catch { cols.push(null); left.push(c); } if (left.length === names.length) throw e; at = (r, c) => cols[c]?.[r]; }
  const keep = names.map((_, i) => i).filter(i => !left.includes(names[i]));
  let geo: string | undefined, crs84 = true; if (meta.geo) try { const g = JSON.parse(meta.geo); geo = g.primary_column; const id = g.columns?.[geo!]?.crs?.id; crs84 = !id || id.code === 'CRS84' || id.code === 4326; if (g.columns?.[geo!]?.encoding !== 'WKB') geo = undefined; } catch { /* no map then */ }
  const packed = [...new Set(md.row_groups.flatMap(g => g.columns.map(c => c.meta_data?.codec ?? '')))].filter(c => c && c !== 'UNCOMPRESSED').map(c => ({ SNAPPY: 'Snappy', GZIP: 'Gzip', ZSTD: 'Zstandard', BROTLI: 'Brotli', LZ4: 'LZ4', LZ4_RAW: 'LZ4' }[c as string] ?? c)).join(', ');
  return { grid: { name: name.replace(/\.[^.]+$/, ''), names: keep.map(i => names[i]), rows: cap, total, at: (r, c) => { const i = keep[c], v = at(r, i), f = fix[i]; return f ? f(v) : v; } }, meta, by: md.created_by ?? '', packed, left, geo, crs84, ids: keep.map(i => tree.children[i].element.field_id) };
}
