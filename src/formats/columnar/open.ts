import type { Open } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { present } from './grid.ts';

const read: Open = async (id, { bytes: b, name, far }) => {
  switch (id) {
    case 'parquet': case 'geoparquet': { const { readParquet } = await import('./parquet.ts'), r = await readParquet(far ?? b, name); return present(r.grid, { Packed: r.packed || undefined, 'Left out': r.left.join(', ') || undefined }, r.geo); }
    case 'arrow': case 'arrow-stream': { const { readArrow } = await import('./arrow.ts'), r = await readArrow(b, name); return present(r.grid, { Packed: r.packed || undefined }); }
    case 'feather': { const { readFeather } = await import('./arrow.ts'), r = readFeather(b, name); return present(r.grid, { About: r.about || undefined }); }
    case 'orc': { const { readOrc } = await import('./orc.ts'), r = await readOrc(b, name); return present(r.grid, { Packed: r.packed || undefined }); }
    case 'qvd': { const { readQvd } = await import('./qvd.ts'), r = readQvd(b); return present(r.grid, { Table: r.grid.name, Saved: r.made || undefined }); }
    case 'kdb-table': { const { readKdb } = await import('./kdb.ts'), r = readKdb(b, name); return present(r.grid, { Key: r.keys.join(', ') || undefined }); }
    case 'duckdb': { const { openDuck } = await import('./duckdb.ts'); return openDuck(b); }
    case 'vortex': { const { readVortex } = await import('./vortex.ts'), r = await readVortex(b, name); return present(r.grid, { 'Left out': r.left.join(', ') || undefined }); }
    case 'lance': { const { readLance } = await import('./lance.ts'), r = await readLance(b, name.replace(/\.lance$/i, '')); return present(r.grid, { 'Left out': r.left.join(', ') || undefined }); }
    case 'lance-table': return (await import('./lake.ts')).openLance(b, name);
    case 'delta': return (await import('./lake.ts')).openDelta(b, name);
    case 'iceberg': return (await import('./lake.ts')).openIceberg(b, name);
    case 'iceberg-metadata': return (await import('./lake.ts')).openIcebergMetadata(decodeText(b));
    case 'parquet-dataset': return (await import('./lake.ts')).openDataset(b, name);
  }
  throw new Error('This kind of table is not known here.');
};
/* People see one plain sentence, not the word of a decoder. */
const open: Open = async (id, input) => { try { return await read(id, input); } catch (e) { const m = e instanceof Error ? e.message : ''; throw /^(This|The|A|There) .*\.$/.test(m) ? e : new Error('This table is damaged or cut short.', { cause: e }); } };
export default open;
