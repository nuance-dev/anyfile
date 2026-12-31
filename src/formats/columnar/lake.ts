// Tables that are a folder of files, zipped: Delta Lake, Iceberg, and plain partitioned Parquet or ORC.
import { Zip } from '../../core/bytes.ts';
import type { Bytes, Json, Opened, View } from '../../core/types.ts';
import { readAvro } from './avro.ts';
import { calm, cell, count, present, rowsFor, stamp, uuid, type Grid, type Sheet, type Val } from './grid.ts';
import { readOrc } from './orc.ts';
import { readParquet } from './parquet.ts';

type Rec = Record<string, Val>;
interface Part { path: string; fixed?: Record<string, Val>; gone?: Set<number>; rename?: (name: string, id?: number) => string | undefined }
const rec = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, any>;
const title = (n: string) => n.replace(/(\.(delta|iceberg|parquet|orc|lance))?\.zip$/i, '');
const unesc = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

async function load(b: Bytes, path: string, max: number): Promise<{ grid: Grid; ids?: (number | undefined)[] }> {
  if (/\.orc$/i.test(path)) return readOrc(b, path); if (/\.avro$/i.test(path)) { const { rows, schema } = await readAvro(b, max), names = rec(schema).fields.map((f: { name: string }) => f.name); return { grid: { name: path, names, rows: rows.length, total: rows.length, at: (r, c) => rows[r][names[c]] } }; } return readParquet(b, path, max);
}
/** Puts the parts under each other. Columns are matched by name, because parts written later may have more of them. */
async function join(zip: Zip, name: string, parts: Part[], known: string[]): Promise<Grid> {
  const names = [...known], cols: Val[][] = names.map(() => []); let rows = 0, total = 0; const col = (n: string) => { let i = names.indexOf(n); if (i < 0) { i = names.length; names.push(n); cols.push(new Array(rows).fill(null)); } return i; };
  for (const p of parts) {
    const cap = rowsFor(Math.max(names.length, 1)), { grid: g, ids } = await load(await zip.read(p.path), p.path, Math.max(1, cap - rows)), gone = p.gone?.size ?? 0; total += g.total - gone; if (rows >= cap) continue; const pick: number[] = []; for (let r = 0; r < g.rows && rows + pick.length < cap; r++) if (!p.gone?.has(r)) pick.push(r);
    const done = new Set<number>(); g.names.forEach((n, c) => { const as = p.rename ? p.rename(n, ids?.[c]) : n; if (as === undefined) return; const i = col(as); done.add(i); for (const r of pick) cols[i].push(g.at(r, c)); }); for (const [n, v] of Object.entries(p.fixed ?? {})) { const i = col(n); if (done.has(i)) continue; done.add(i); for (let r = 0; r < pick.length; r++) cols[i].push(v); }
    rows += pick.length; cols.forEach((c, i) => { if (!done.has(i)) for (let r = 0; r < pick.length; r++) c.push(null); });
  }
  return { name, names, rows, total, at: (r, c) => cols[c][r] };
}
const typed = (v: string | null | undefined, type?: Json): Val => v === null || v === undefined || v === '__HIVE_DEFAULT_PARTITION__' ? null : /^(long|integer|short|byte|double|float)$/.test(String(type ?? '')) && v !== '' && Number.isSafeInteger(Math.trunc(+v)) ? +v : v;
const hive = (v: string) => typed(v, /^(0|[1-9]\d{0,14})$/.test(v) ? 'long' : '');
const files = (zip: Zip): { name: string; view: View } => ({ name: 'Files', view: { kind: 'files', entries: zip.list().map(({ path, size, dir, date }) => ({ path, size, dir, date })) } });
const finish = (zip: Zip, o: Opened): Opened => ({ ...o, also: [...o.also ?? [], files(zip)].slice(0, 3), read: p => zip.read(p) });
const listed = (name: string, head: string[], rows: Val[][]): Sheet => calm({ name, header: true, rows: [head, ...rows.map(r => r.map(cell))] });

/* Rows a Delta table has marked as deleted: a compressed set of row numbers, written in base 85. */
const Z85 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?&<>()[]{}@%$#', z85 = (s: string) => { const out = new Uint8Array(Math.floor(s.length / 5) * 4), v = new DataView(out.buffer); for (let i = 0; i * 5 + 5 <= s.length; i++) { let n = 0; for (const c of s.slice(i * 5, i * 5 + 5)) n = n * 85 + Z85.indexOf(c); v.setUint32(i * 4, n >>> 0); } return out; };
export function rowSet(b: Bytes): Set<number> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = new Set<number>(); let p = 0; const u16 = () => { p += 2; return v.getUint16(p - 2, true); }, u32 = () => { p += 4; return v.getUint32(p - 4, true); }; const many = u32() === 1681511377, maps = many ? u32() : 1; p = many ? 12 : 0;
  for (let m = 0; m < maps; m++) { const high = many ? u32() * 2 ** 32 : 0, c = u32(), runs = (c & 0xffff) === 12347, n = runs ? (c >>> 16) + 1 : u32(); if (n > 65536) throw new RangeError('damaged'); const flags = runs ? b.subarray(p, p += Math.ceil(n / 8)) : null, keys = Array.from({ length: n }, () => [u16(), u16() + 1]); if (!runs || n >= 4) p += n * 4;
    keys.forEach(([k, card], i) => { const base = high + k * 65536; if (flags && flags[i >> 3] >> (i & 7) & 1) for (let r = u16(); r > 0; r--) { const s = u16(), l = u16(); for (let x = 0; x <= l; x++) out.add(base + s + x); } else if (card <= 4096) for (let x = 0; x < card; x++) out.add(base + u16()); else { for (let x = 0; x < 65536; x++) if (b[p + (x >> 3)] >> (x & 7) & 1) out.add(base + x); p += 8192; } }); }
  return out;
}

export async function openDelta(b: Bytes, name: string): Promise<Opened> {
  const zip = new Zip(b), logs = zip.list().map(f => f.path).filter(p => /(^|\/)_delta_log\/[^/]+\.(json|parquet)$/.test(p)).sort(); if (!logs.length) throw new Error('The log of this table is missing.'); const root = logs[0].slice(0, logs[0].indexOf('_delta_log/')), own = logs.filter(p => p.startsWith(root + '_delta_log/')), num = (p: string) => parseInt(p.split('/').pop()!, 10);
  const live = new Map<string, Record<string, any>>(), history: Val[][] = []; let meta: Record<string, any> = {}; const act = (a: Record<string, any>) => { if (a.metaData) meta = a.metaData; if (a.remove) live.delete(a.remove.path); if (a.add) live.set(a.add.path, a.add); };
  const marks = own.filter(p => /\.checkpoint(\.\d+\.\d+)?\.parquet$/.test(p)), from = marks.length ? Math.max(...marks.map(num)) : -1;
  for (const p of marks.filter(p => num(p) === from)) { const { grid: g } = await readParquet(await zip.read(p), p); for (let r = 0; r < g.rows; r++) act(Object.fromEntries(g.names.map((n, c) => [n, g.at(r, c)]))); }
  for (const p of own.filter(p => /\/\d+\.json$/.test(p))) for (const l of (await zip.text(p)).split('\n')) { if (!l.trim()) continue; const a = JSON.parse(l); if (num(p) > from) act(a); if (a.commitInfo) { const i = a.commitInfo, m = i.operationMetrics ?? {}; history.push([num(p), i.timestamp ? stamp(i.timestamp, 'ms', true) : null, String(i.operation ?? '').toLowerCase(), m.numOutputRows ?? m.num_added_rows ?? m.numAddedRows ?? null]); } }
  const schema = meta.schemaString ? rec(JSON.parse(meta.schemaString)).fields as { name: string; type: Json; metadata?: Record<string, Json> }[] : [], real = new Map(schema.map(f => [String(f.metadata?.['delta.columnMapping.physicalName'] ?? f.name), f]));
  const parts: Part[] = []; for (const [path, a] of live) {
    const at = root + unesc(path); if (!zip.has(at)) throw new Error('A part of this table is missing from the archive.'); let gone: Set<number> | undefined; const dv = a.deletionVector;
    if (dv?.storageType) { let d: Bytes; if (dv.storageType === 'i') d = z85(dv.pathOrInlineDv); else { const s = String(dv.pathOrInlineDv), pre = s.slice(0, -20), f = `${root}${pre ? pre + '/' : ''}deletion_vector_${uuid(z85(s.slice(-20)))}.bin`, raw = await zip.read(f), o = Number(dv.offset ?? 1); d = raw.subarray(o + 4, o + 4 + Number(dv.sizeInBytes)); } gone = rowSet(d); }
    parts.push({ path: at, gone, fixed: Object.fromEntries(Object.entries(rec(a.partitionValues ?? a.partitionValues_parsed)).map(([k, v]) => { const f = real.get(k); return [f?.name ?? k, typed(v, f?.type)]; })), rename: n => real.get(n)?.name ?? (schema.length ? undefined : n) });
  }
  const g = await join(zip, meta.name || title(name), parts, schema.map(f => f.name)); history.reverse();
  return finish(zip, present(g, { Version: Math.max(...own.map(num)), Parts: parts.length }, undefined, history.length > 1 ? [listed('History', ['Version', 'Time', 'Change', 'Rows added'], history)] : []));
}

const kindOf = (t: unknown): string => typeof t === 'string' ? t : rec(t).type === 'struct' ? `struct<${rec(t).fields.map((f: any) => `${f.name}: ${kindOf(f.type)}`).join(', ')}>` : rec(t).type === 'list' ? `list<${kindOf(rec(t).element)}>` : rec(t).type === 'map' ? `map<${kindOf(rec(t).key)}, ${kindOf(rec(t).value)}>` : '';
const schemaOf = (m: Record<string, any>) => (m.schemas?.find((s: any) => s['schema-id'] === m['current-schema-id']) ?? m.schema ?? { fields: [] }).fields as { id: number; name: string; required: boolean; type: unknown; doc?: string }[];
const snapshots = (m: Record<string, any>): Sheet[] => m.snapshots?.length ? [listed('History', ['Time', 'Change', 'Rows added', 'Rows in all', 'Snapshot'], [...m.snapshots].reverse().map((s: any) => [stamp(Number(s['timestamp-ms']), 'ms', true), s.summary?.operation ?? null, s.summary?.['added-records'] ? +s.summary['added-records'] : null, s.summary?.['total-records'] ? +s.summary['total-records'] : null, String(s['snapshot-id'])]))] : [];
/** Snapshot numbers are longer than JSON.parse can hold. */
const bigJson = (s: string) => JSON.parse(s.replace(/([:[,]\s*)(-?\d{16,})(?=\s*[,}\]])/g, '$1"$2"')) as Record<string, any>;

export function openIcebergMetadata(text: string): Opened {
  const m = bigJson(text), f = schemaOf(m), props = Object.entries(rec(m.properties)); if (!f.length) throw new Error('This table has no columns.'); const must = f.some(x => x.required), keys = (m['partition-specs']?.find((s: any) => s['spec-id'] === m['default-spec-id'])?.fields ?? m['partition-spec'] ?? []) as { name: string; transform: string }[];
  return { view: { kind: 'table', sheets: [listed('Columns', ['Column', 'Type', ...(must ? ['Required'] : []), ...(f.some(x => x.doc) ? ['About'] : [])], f.map(x => [x.name, kindOf(x.type), ...(must ? [x.required ? 'Yes' : null] : []), ...(f.some(y => y.doc) ? [x.doc ?? null] : [])])), ...snapshots(m), ...(props.length ? [listed('Settings', ['Name', 'Value'], props.map(([k, v]) => [k, String(v)]))] : [])] }, facts: { Columns: f.length, Snapshots: m.snapshots?.length ?? 0, 'Split by': keys.map(k => k.transform === 'identity' ? k.name : `${k.name} (${k.transform})`).join(', ') || undefined, Changed: String(stamp(Number(m['last-updated-ms']), 'ms') ?? '').slice(0, 16) || undefined } };
}
export async function openIceberg(b: Bytes, name: string): Promise<Opened> {
  const zip = new Zip(b), all = zip.list().map(f => f.path), metas = all.filter(p => /(^|\/)metadata\/[^/]*\.metadata\.json$/.test(p)); if (!metas.length) throw new Error('The description of this table is missing.'); const no = (p: string) => parseInt(p.split('/').pop()!.replace(/^v/, ''), 10) || 0; metas.sort((a, c) => no(a) - no(c));
  const at = metas.at(-1)!, m = bigJson(await zip.text(at)), root = at.slice(0, at.lastIndexOf('metadata/')), find = (p: string) => { const loc = String(m.location ?? ''), q = root + (p.startsWith(loc) ? p.slice(loc.length).replace(/^\/+/, '') : p.replace(/^.*\/(?=(data|metadata)\/)/, '')); if (zip.has(q)) return q; if (zip.has(unesc(q))) return unesc(q); throw new Error('A part of this table is missing from the archive.'); };
  const fields = schemaOf(m), byId = new Map(fields.map(f => [f.id, f.name])), snap = m.snapshots?.find((s: any) => String(s['snapshot-id']) === String(m['current-snapshot-id'])), parts: Part[] = []; let deletes = 0;
  if (snap) {
    const lists: string[] = snap['manifest-list'] ? (await readAvro(await zip.read(find(snap['manifest-list'])))).rows.map(r => String(r.manifest_path)) : snap.manifests ?? [], gone = new Map<string, Set<number>>(), mark = (f: string) => { let g = gone.get(f); if (!g) gone.set(f, g = new Set()); return g; };
    for (const l of lists) for (const e of (await readAvro(await zip.read(find(l)))).rows) {
      if (Number(e.status) === 2) continue; const f = e.data_file as Rec, path = find(String(f.file_path)), kind = Number(f.content ?? 0);
      if (!kind) parts.push({ path, gone: mark(path), rename: (n, id) => id === undefined ? (fields.some(x => x.name === n) ? n : undefined) : byId.get(id) });
      else if (kind === 1 && /puffin/i.test(String(f.file_format))) { const o = Number(f.content_offset), g = mark(find(String(f.referenced_data_file))); for (const r of rowSet((await zip.read(path)).subarray(o + 4, o + Number(f.content_size_in_bytes)))) g.add(r); }
      else if (kind === 1) { const { grid: d } = await load(await zip.read(path), path, 5e6), pc = d.names.indexOf('file_path'), rc = d.names.indexOf('pos'); for (let r = 0; r < d.rows; r++) mark(find(String(cell(d.at(r, pc))))).add(Number(d.at(r, rc))); }
      else deletes += Number(f.record_count ?? 0);
    }
  }
  const g = await join(zip, title(name), parts, fields.map(f => f.name)); return finish(zip, present(g, { Parts: parts.length, Snapshots: m.snapshots?.length ?? 0, ...(deletes ? { Note: `${count(deletes)} deletions by value are not applied here` } : {}) }, undefined, snapshots(m)));
}
export async function openLance(b: Bytes, name: string): Promise<Opened> { const zip = new Zip(b), r = await (await import('./lance.ts')).readLanceFolder(zip, title(name), rowSet); return finish(zip, present(r.grid, { Version: r.version, Parts: r.parts, 'Left out': r.left.join(', ') || undefined })); }
export async function openDataset(b: Bytes, name: string): Promise<Opened> {
  const zip = new Zip(b), parts = zip.list().map(f => f.path).filter(p => /\.(parquet|parq|orc)$/i.test(p) && !/(^|\/)[_.]|__MACOSX/.test(p)).sort(); if (!parts.length) throw new Error('There are no tables in this archive.');
  const keyed = (p: string) => Object.fromEntries(p.split('/').slice(0, -1).filter(d => d.includes('=')).map(d => [unesc(d.slice(0, d.indexOf('='))), hive(unesc(d.slice(d.indexOf('=') + 1)))])), split = parts.some(p => Object.keys(keyed(p)).length), dir = (p: string) => p.slice(0, p.lastIndexOf('/') + 1), one = split || parts.length === 1 || new Set(parts.map(dir)).size === 1 && parts.every(p => /part|\d/i.test(p.split('/').pop()!));
  if (one) { const g = await join(zip, title(name), parts.map(path => ({ path, fixed: keyed(path) })), []); return finish(zip, present(g, { Parts: parts.length })); }
  const sheets: Sheet[] = []; const { sheet } = await import('./grid.ts'); for (const p of parts.slice(0, 60)) { const { grid } = await load(await zip.read(p), p, 100000); sheets.push(sheet({ ...grid, name: p.split('/').pop()!.replace(/\.[^.]+$/, '') })); } return finish(zip, { view: { kind: 'table', sheets }, facts: { Tables: parts.length } });
}
