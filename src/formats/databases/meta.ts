import type { Bytes, Meta } from '../../core/types.ts';
const u16 = (b: Bytes, i: number) => b[i] | b[i + 1] << 8, u32 = (b: Bytes, i: number) => (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0, be = (b: Bytes, i: number) => (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0;
const latin = (b: Bytes, n = 65536) => new TextDecoder('latin1').decode(b.subarray(0, n)), letter = (c: number) => c > 64 && c < 91 || c > 96 && c < 123 || c === 95 || c > 127;
const SQLITE = "'SQLite format 3\0", fox = [0x30, 0x31, 0x32, 0xf5, 0xfb];
/** A plausible date, sizes that add up, and a field whose name starts with a letter and whose type is known. */
const table = (b: Bytes) => { const v = b[0], seven = v === 4 || v === 0x8c, two = v === 2; if (two) return b[3] < 13 && b[4] < 32 && u16(b, 6) > 1 && letter(b[8]) && 'CNLDF'.includes(String.fromCharCode(b[19])); const at = seven ? 68 : 32, head = u16(b, 8); return b[2] < 13 && b[3] < 32 && head > 32 && u16(b, 10) > 1 && letter(b[at]) && 'CNLDMFBGPYTIVWQO@+0'.includes(String.fromCharCode(b[at + (seven ? 32 : 11)])); };
const SQL = /^[ \t]*(CREATE\s+(TEMP\w*\s+|UNLOGGED\s+|EXTERNAL\s+)?TABLE\b|INSERT\s+(INTO|IGNORE|\[|N?")|COPY\s+\S+.*\bFROM\s+stdin)|^-- (MySQL|MariaDB|PostgreSQL|phpMyAdmin|Adminer)\b.*\b(dump|database)/im;
export default [
  { id: 'lrcat', far: true, name: 'Lightroom catalog', ext: ['lrcat'], group: 'data', sniff: (b, n) => b[0] === 0x53 && b[1] === 0x51 && b[2] === 0x4c && (/\.lrcat$/i.test(n) || /Adobe_images/.test(latin(b)) && /AgLibrary/.test(latin(b))) },
  { id: 'sqlite', far: true, name: 'SQLite database', ext: ['sqlite', 'sqlite3', 'db', 'db3', 's3db', 'sl3', 'sdb'], group: 'data', magic: [{ is: SQLITE }] },
  { id: 'coredata', far: true, name: 'Core Data store', ext: ['storedata', 'sqlite'], group: 'data', magic: [{ is: SQLITE }], sniff: b => b[0] === 0x53 && b[1] === 0x51 && /Z_METADATA/.test(latin(b)) && /Z_PRIMARYKEY/.test(latin(b)) },
  { id: 'mdb', name: 'Access database', ext: ['mdb', 'mde', 'mda', 'mdt'], group: 'data', magic: [{ at: 4, is: "'Standard Jet DB" }] },
  { id: 'accdb', name: 'Access database', ext: ['accdb', 'accde', 'accdt', 'accda'], group: 'data', magic: [{ at: 4, is: "'Standard ACE DB" }] },
  { id: 'dbf', name: 'dBASE table', ext: ['dbf'], group: 'table', sniff: b => [2, 3, 4, 0x43, 0x63, 0x7b, 0x83, 0x8b, 0x8c, 0xcb].includes(b[0]) && table(b) },
  { id: 'dbase-index', name: 'dBASE index', ext: ['mdx', 'ndx'], group: 'table', sniff: b => b[0] === 2 && b[24] < 2 && b[25] === 0x30 && b[26] === 0x20 && u16(b, 20) > 0 && u16(b, 22) === u16(b, 20) * 512 || b.length >= 512 && u16(b, 12) > 0 && u16(b, 12) <= 100 && u16(b, 18) === (u16(b, 12) + 3 & ~3) + 8 && u16(b, 14) > 0 && u16(b, 14) <= 508 / u16(b, 18) && !u16(b, 2) && !u16(b, 6) && u16(b, 0) > 0 && u16(b, 0) < u16(b, 4) && letter(b[24]) },
  { id: 'foxpro', name: 'FoxPro table', ext: ['dbc', 'dbf'], group: 'table', sniff: b => fox.includes(b[0]) && table(b) },
  { id: 'dbt', name: 'dBASE memos', ext: ['dbt'], group: 'data' },
  { id: 'fpt', name: 'FoxPro memos', ext: ['fpt'], group: 'data' },
  { id: 'paradox', name: 'Paradox table', ext: ['db'], group: 'table', sniff: b => { const n = b[0x21], v = b[0x39], at = v > 4 ? 0x78 : 0x58; if (b[4] > 8 || !b[5] || b[5] > 32 || !n || v < 3 || v > 13 || u16(b, 0) < 1 || u16(b, 2) < 0x58 || u16(b, 2) % 256) return false; for (let i = 0; i < n && at + i * 2 < b.length; i++) if (!b[at + i * 2] || b[at + i * 2] > 0x18) return false; return true; } },
  { id: 'paradox-mb', name: 'Paradox pictures and long texts', ext: ['mb'], group: 'data', sniff: b => !b[0] && b[1] === 1 && !b[2] && !(b[3] === 0 && b[4] === 0 && b[12] > 32 && b[13] > 32 && b[14] > 32) && b[4] !== 83 && b.length > 4096 && [2, 3, 4].includes(b[4096]) },
  { id: 'sql-dump', far: 'lines', name: 'SQL dump', ext: ['sql', 'mysql', 'pgsql'], group: 'data', sniff: (b, n) => (!/[^\\/]\.\w+$/.test(n) || /\.(sql|mysql|pgsql|psql|ddl|dump|dmp|txt|bak|tab)$/i.test(n)) && !b.subarray(0, 512).includes(0) && SQL.test(latin(b)) },
  { id: 'pg-dump', name: 'PostgreSQL backup', ext: ['dump', 'pgdump', 'backup'], group: 'data', magic: [{ is: "'PGDMP" }] },
  { id: 'redis-rdb', name: 'Redis snapshot', ext: ['rdb'], group: 'data', magic: [{ is: "'REDIS00" }] },
  { id: 'redis-aof', name: 'Redis command log', ext: ['aof'], group: 'data', sniff: b => /^(#TS:\d+\r\n)?\*\d+\r\n\$\d+\r\n[A-Za-z]/.test(latin(b, 80)) },
  { id: 'fp3', name: 'FileMaker database, versions 2 to 6', ext: ['fp3', 'fp5', 'fm'], group: 'data', magic: [{ at: 525, is: "'HBAM2" }] },
  { id: 'fmp12', name: 'FileMaker database', ext: ['fmp12', 'fp7'], group: 'data', magic: [{ is: '00 01 00 00 00 02 00 01 00 05 00 02 00 02 C0 48 42 41 4D' }] },
  { id: 'leveldb', name: 'LevelDB table', ext: ['ldb', 'sst'], group: 'data', sniff: b => b.length > 48 && u32(b, b.length - 8) === 0x8b80fb57 && u32(b, b.length - 4) === 0xdb477524 },
  // Never by name alone: most .log files are plain text.
  { id: 'leveldb-log', name: 'LevelDB log', ext: [], group: 'data', sniff: b => { const n = u16(b, 4), t = b[6], many = u32(b, 15); return n > 12 && n <= 32761 && (t === 1 || t === 2) && !b[14] && !b[13] && many > 0 && many < 1e6 && b[19] < 2 && (t === 2 || 7 + n >= b.length || b[7 + n + 6] < 5); } },
  { id: 'leveldb-folder', name: 'LevelDB folder', ext: ['leveldb', 'zip'], group: 'data', sniff: b => { if (b[0] !== 0x50 || b[1] !== 0x4b) return false; const s = latin(b); return /PK\x03\x04[\s\S]{26}([^\0]{0,200}\/)?CURRENT/.test(s) && /PK\x03\x04[\s\S]{26}([^\0]{0,200}\/)?MANIFEST-\d{6}/.test(s); } },
  { id: 'lmdb', name: 'LMDB database', ext: ['lmdb', 'mdb'], group: 'data', magic: [{ at: 16, is: 'DE C0 EF BE' }] },
  { id: 'bolt', name: 'Bolt database', ext: ['bolt', 'boltdb', 'db'], group: 'data', magic: [{ at: 16, is: 'ED DA 0C ED' }] },
  { id: 'cdb', name: 'Constant database', ext: ['cdb'], group: 'data', sniff: b => { if (b.length < 2048) return false; let next = 0, n = 0; for (let i = 0; i < 256; i++) { const p = u32(b, i * 8), c = u32(b, i * 8 + 4); if (p < 2048 || c > 1e8 || next && p !== next) return false; next = p + c * 8; n += c; } return n > 0; } },
  { id: 'gdbm', name: 'GDBM database', ext: ['gdbm', 'db'], group: 'data', magic: ['CD', 'CE', 'CF', 'D0', 'D1'].flatMap(x => [{ is: `${x} 9A 57 13` }, { is: `13 57 9A ${x}` }]) },
  { id: 'berkeley', name: 'Berkeley DB', ext: ['bdb', 'db'], group: 'data', magic: ['62 31 05 00', '00 05 31 62', '61 15 06 00', '00 06 15 61', '53 22 04 00', '00 04 22 53'].map(is => ({ at: 12, is })) },
  { id: 'frm', name: 'MySQL table layout', ext: ['frm'], group: 'data', magic: [{ is: 'FE 01' }, { is: "'TYPE=VIEW" }] },
  { id: 'ibd', name: 'MySQL InnoDB table', ext: ['ibd'], group: 'table', sniff: b => b.length > 16384 && !be(b, 4) && b[24] === 0 && b[25] === 8 && be(b, 34) === be(b, 38) },
  { id: 'myd', name: 'MySQL MyISAM table', ext: ['myd'], group: 'table' },
  { id: 'realm', name: 'Realm database', ext: ['realm'], group: 'data', magic: [{ at: 16, is: "'T-DB" }] },
  { id: 'mdf', name: 'SQL Server database', ext: ['mdf'], group: 'data', sniff: b => b[0] === 1 && b[1] === 15 && b.length > 8192 && !u32(b, 32) && u16(b, 36) === 1 },
  { id: 'notes-nsf', name: 'Lotus Notes database', ext: ['nsf', 'ntf', 'ns2', 'ns3', 'ns4'], group: 'data', sniff: b => b[0] === 0x1a && !b[1] && u32(b, 2) >= 256 && u32(b, 2) <= 4096 && u16(b, 6) >= 14 && u16(b, 6) <= 60 },
] satisfies Meta[];
