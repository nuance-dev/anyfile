import type { Meta } from '../../core/types.ts';
const text = (h: Uint8Array) => new TextDecoder('latin1').decode(h), zip = (h: Uint8Array) => h[0] === 0x50 && h[1] === 0x4b && h[2] === 3;
const inZip = (h: Uint8Array) => { const s = text(h); return /_delta_log\//.test(s) ? 'delta' : /(_versions\/|data\/[^/\x00]*\.lance|\.lance\/)/.test(s) ? 'lance' : /metadata\/[^/\x00]*\.(metadata\.json|avro)/.test(s) ? 'iceberg' : /^PK\x03\x04[\s\S]{26}[^\x00]*\.(parquet|parq|orc)/.test(s) || /PK\x03\x04[\s\S]{26}[^\x00]{0,200}\.(parquet|parq)/.test(s) ? 'dataset' : ''; };
export default [
  { id: 'parquet', far: true, name: 'Parquet table', ext: ['parquet', 'parq', 'pq'], group: 'table', magic: [{ is: "'PAR1" }, { is: "'PARE" }] },
  { id: 'geoparquet', far: true, name: 'GeoParquet map', ext: ['geoparquet', 'parquet'], group: 'map', magic: [{ is: "'PAR1" }], sniff: h => h[0] === 0x50 && h[1] === 0x41 && h[2] === 0x52 && h[3] === 0x31 && /"primary_column"/.test(text(h)) },
  { id: 'arrow', name: 'Arrow table', ext: ['arrow', 'feather', 'ipc'], group: 'table', magic: [{ is: "'ARROW1" }] },
  { id: 'arrow-stream', name: 'Arrow stream', ext: ['arrows', 'stream'], group: 'table', sniff: h => h[0] === 255 && h[1] === 255 && h[2] === 255 && h[3] === 255 && h[4] % 8 === 0 && (h[4] | h[5] << 8 | h[6] << 16) > 40 && h[7] === 0 && h[8] > 7 && h[8] < 33 && h[9] === 0 && h[10] === 0 && h[11] === 0 },
  { id: 'feather', name: 'Feather table, version 1', ext: ['feather'], group: 'table', magic: [{ is: "'FEA1" }] },
  { id: 'orc', name: 'ORC table', ext: ['orc'], group: 'table', magic: [{ is: "'ORC" }] },
  { id: 'qvd', name: 'Qlik data', ext: ['qvd'], group: 'table', sniff: h => /^\s*(<\?xml[^>]*>)?\s*<QvdTableHeader>/.test(text(h.subarray(0, 400))) },
  { id: 'vortex', name: 'Vortex table', ext: ['vortex', 'vtx'], group: 'table', magic: [{ is: "'VTXF" }] },
  { id: 'lance', name: 'Lance data file', ext: ['lance'], group: 'table' },
  { id: 'lance-table', name: 'Lance table', ext: ['lance.zip', 'zip'], group: 'table', sniff: h => zip(h) && inZip(h) === 'lance' },
  { id: 'duckdb', name: 'DuckDB database', ext: ['duckdb', 'ddb', 'db'], group: 'table', magic: [{ at: 8, is: "'DUCK" }] },
  { id: 'kdb-table', name: 'kdb+ table', ext: [], group: 'table', magic: [{ is: 'ff 01 62 ?? 63 0b' }, { is: 'ff 01 63 62 ?? 63 0b' }] },
  { id: 'delta', name: 'Delta Lake table', ext: ['delta.zip', 'zip'], group: 'table', sniff: h => zip(h) && inZip(h) === 'delta' },
  { id: 'iceberg', name: 'Iceberg table', ext: ['iceberg.zip', 'zip'], group: 'table', sniff: h => zip(h) && inZip(h) === 'iceberg' },
  { id: 'iceberg-metadata', name: 'Iceberg table description', ext: ['metadata.json'], group: 'table', sniff: h => h[0] === 0x7b && /"format-version"\s*:/.test(text(h)) && /"last-column-id"\s*:/.test(text(h)) },
  { id: 'parquet-dataset', name: 'Folder of tables', ext: ['parquet.zip', 'zip'], group: 'table', sniff: h => zip(h) && inZip(h) === 'dataset' },
] satisfies Meta[];
