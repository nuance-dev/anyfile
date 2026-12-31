// Maps kept in an SQLite database: GeoPackage, SpatiaLite, MBTiles.
import type { Bytes, Cell, Opened } from '../../core/types.ts';
import { Sqlite, type Value } from '../sketch-xd/sqlite.ts';
import { crs, type Crs } from './crs.ts';
import { atlas, type Facts, type Layer, type Props } from './kit.ts';
import { show, open } from './tiles.ts';
import { gpkgGeom, spatialite, wkb } from './wkb.ts';
import { paint } from './projects.ts';

type Row = Record<string, Value>;
class Base extends Sqlite {
  sql = new Map<string, string>(); names: string[] = [];
  constructor(b: Bytes) { super(b); this.tables.set('sqlite_master', { root: 1, cols: ['type', 'name', 'tbl_name', 'rootpage', 'sql'] }); for (const r of this.all('sqlite_master')) if (r.type === 'table' && typeof r.name === 'string') { const t = this.tables.get(r.name.toLowerCase()); this.names.push(r.name); if (t && typeof r.sql === 'string') t.cols = columns(r.sql); } }
  has(t: string) { return this.tables.has(t); } list(t: string): Row[] { return this.has(t) ? [...this.all(t)] : []; }
  *each(t: string): Generator<Row> { try { yield* this.all(t); } catch { this.hurt = true; } } hurt = false;
}
/** Column names as they were typed, quotes and spaces and all. */
function columns(sql: string): string[] {
  const s = sql.slice(sql.indexOf('(') + 1, sql.lastIndexOf(')')), out: string[] = []; let d = 0, from = 0; const push = (e: number) => { const t = s.slice(from, e).replace(/^(\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)+/, ''), m = /^(?:"((?:[^"]|"")*)"|`([^`]*)`|\[([^\]]*)\]|'([^']*)'|([^\s(,]+))/.exec(t); if (m && !(m[5] && /^(constraint|primary|unique|check|foreign)$/i.test(m[5]))) out.push((m[1]?.replace(/""/g, '"') ?? m[2] ?? m[3] ?? m[4] ?? m[5]).toLowerCase()); };
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === "'" || c === '"' || c === '`') { i = s.indexOf(c, i + 1); if (i < 0) break; } else if (c === '-' && s[i + 1] === '-') { i = s.indexOf('\n', i); if (i < 0) break; } else if (c === '(') d++; else if (c === ')') d--; else if (c === ',' && !d) { push(i); from = i + 1; } } push(s.length); return out;
}
const S = (v: Value | undefined) => v === null || v === undefined ? '' : String(v), low = (v: Value | undefined) => S(v).toLowerCase();
/** Names keep the capitals the table was made with. */
const spelled = (sql: string | undefined, cols: string[]) => new Map(cols.map(c => { const i = sql?.toLowerCase().indexOf(c) ?? -1; return [c, i >= 0 ? sql!.slice(i, i + c.length) : c]; }));
function table(db: Base, name: string, geo: string, read: (b: Bytes) => Layer['feats'], sql?: string): { feats: Layer['feats']; rows: { props: Props }[]; total: number } {
  const t = db.tables.get(name.toLowerCase()), feats: Layer['feats'] = [], rows: { props: Props }[] = []; let total = 0; if (!t) return { feats, rows, total }; const g = geo.toLowerCase(), names = spelled(sql, t.cols);
  for (const r of db.each(name)) { total++; if (total > 6e5) continue; const p: Props = {}; for (const c of t.cols) if (c !== g) { const v = r[c]; p[names.get(c)!] = v instanceof Uint8Array ? `${v.length} bytes` : v as Cell; } rows.push({ props: p }); const b = r[g]; if (b instanceof Uint8Array && b.length) try { for (const x of read(b)) feats.push({ ...x, props: p }); } catch { /* one bad shape */ } } return { feats, rows, total };
}
const sqlOf = (db: Base) => { const m = new Map<string, string>(); for (const r of db.all('sqlite_master')) if (r.type === 'table') m.set(low(r.name), S(r.sql)); return m; };
const rank = (l: Layer) => ({ polygon: 0, line: 1, point: 2 })[l.feats[0]?.type ?? 'point'];
export async function gpkg(b: Bytes, name: string, only?: string): Promise<Opened> {
  const db = new Base(b); if (!db.has('gpkg_contents')) throw new Error('This is not a GeoPackage.'); const sqls = sqlOf(db), geo = db.list('gpkg_geometry_columns'), srs = new Map(db.list('gpkg_spatial_ref_sys').map(r => [Number(r.srs_id), r])), layers: Layer[] = [], plain: { name: string; rows: { props: Props }[] }[] = [], contents = db.list('gpkg_contents'), styles = new Map(db.list('layer_styles').map(r => [low(r.f_table_name), S(r.styleqml)]));
  const system = async (id: number): Promise<Crs | null> => { if (id <= 0) return null; const r = srs.get(id); return (/^epsg$/i.test(S(r?.organization)) ? await crs(Number(r!.organization_coordsys_id)).then(c => c?.to ? c : null) : null) ?? await crs(S(r?.definition) && S(r?.definition) !== 'undefined' ? S(r?.definition) : id); };
  for (const c of contents) { const n = S(c.table_name); if (only && n !== only) continue; const type = low(c.data_type), g = geo.find(x => low(x.table_name) === n.toLowerCase()); if (type === 'attributes') { const t = table(db, n, '', () => [], sqls.get(n.toLowerCase())); if (t.rows.length) plain.push({ name: n, rows: t.rows }); continue; } if (!g || type.includes('tile') || type.includes('coverage')) continue; layers.push({ name: S(c.identifier) || n, ...table(db, n, S(g.column_name), gpkgGeom, sqls.get(n.toLowerCase())), crs: await system(Number(g.srs_id)), color: paint(styles.get(n.toLowerCase())) }); }
  const pics = contents.filter(c => low(c.data_type) === 'tiles' && db.has(low(c.table_name))); if (!layers.some(l => l.feats.length) && pics.length) return raster(db, low(pics[0].table_name), 'tile_data', false, name, { Pictures: pics.length > 1 ? pics.length : undefined });
  const o = await atlas(layers.sort((a, b) => rank(a) - rank(b)), { keep: true, facts: { 'Tile pictures': pics.length || undefined, Damage: db.hurt ? 'Some of it could not be read' : undefined } }); if (plain.length) { const t = o.also?.find(a => a.name === 'Table'), extra = plain.map(p => { const k = Object.keys(p.rows[0].props); return { name: p.name, header: true, rows: [k, ...p.rows.slice(0, 20000).map(r => k.map(x => r.props[x] ?? null))] }; }); if (t?.view.kind === 'table') t.view.sheets.push(...extra); else (o.also ??= []).push({ name: 'Table', view: { kind: 'table', sheets: extra } }); if (!layers.some(l => l.feats.length)) return { view: { kind: 'table', sheets: extra }, facts: { Tables: extra.length } }; } return o;
}
async function raster(db: Base, t: string, col: string, flip: boolean, name: string, facts: Facts): Promise<Opened> {
  const zooms = new Map<number, [number, number, number][]>(), at = new Map<string, Bytes>(); let n = 0; for (const r of db.each(t)) { const z = Number(r.zoom_level), x = Number(r.tile_column), y = flip ? 2 ** z - 1 - Number(r.tile_row) : Number(r.tile_row), d = r[col]; if (!(d instanceof Uint8Array) || !(z >= 0 && z < 40) || n++ > 2e6) continue; let l = zooms.get(z); if (!l) zooms.set(z, l = []); l.push([x, y, d.length]); at.set(`${z}/${x}/${y}`, d); }
  return show({ count: () => zooms, get: async (z, x, y) => { const d = at.get(`${z}/${x}/${y}`); return d ? open(d) : null; } }, name, { ...facts, Damage: db.hurt ? 'Some of it could not be read' : undefined });
}
export async function mbtiles(b: Bytes, name: string): Promise<Opened> {
  const db = new Base(b), meta = new Map(db.list('metadata').map(r => [S(r.name), S(r.value)])), say = (k: string) => meta.get(k)?.replace(/<[^>]*>/g, '').trim() || undefined, facts: Facts = { Title: say('name'), Credits: say('attribution') }; if (db.has('tiles')) return raster(db, 'tiles', 'tile_data', true, name, facts);
  if (!db.has('map') || !db.has('images')) throw new Error('There are no tiles in this map.'); const pics = new Map(db.list('images').map(r => [S(r.tile_id), r.tile_data])), zooms = new Map<number, [number, number, number][]>(), at = new Map<string, Bytes>(); for (const r of db.each('map')) { const d = pics.get(S(r.tile_id)), z = Number(r.zoom_level), x = Number(r.tile_column), y = 2 ** z - 1 - Number(r.tile_row); if (!(d instanceof Uint8Array)) continue; let l = zooms.get(z); if (!l) zooms.set(z, l = []); l.push([x, y, d.length]); at.set(`${z}/${x}/${y}`, d); }
  return show({ count: () => zooms, get: async (z, x, y) => { const d = at.get(`${z}/${x}/${y}`); return d ? open(d) : null; } }, name, facts);
}
export async function spatial(b: Bytes, name: string): Promise<Opened> {
  const db = new Base(b), sqls = sqlOf(db), refs = new Map(db.list('spatial_ref_sys').map(r => [Number(r.srid), r])), layers: Layer[] = [];
  for (const g of db.list('geometry_columns')) { const n = S(g.f_table_name), srid = Number(g.srid), r = refs.get(srid), form = low(g.geometry_format), text = [S(r?.proj4text), S(r?.srtext), S(r?.srs_wkt)].find(t => t && t !== 'Undefined'); layers.push({ name: n, ...table(db, n, S(g.f_geometry_column), x => form === 'wkb' ? wkb(x).geoms : x[0] === 0 && x[x.length - 1] === 0xfe ? spatialite(x).geoms : wkb(x).geoms, sqls.get(n.toLowerCase())), crs: srid > 0 ? await crs(Number(r?.auth_srid) || srid).then(async c => c?.to || !text ? c : { ...await crs(text) as Crs, name: S(r?.ref_sys_name) || undefined }) : null }); }
  if (!layers.length) throw new Error('This database holds no map.'); return atlas(layers.sort((a, b) => rank(a) - rank(b)), { keep: true, facts: { Damage: db.hurt ? 'Some of it could not be read' : undefined } });
}
