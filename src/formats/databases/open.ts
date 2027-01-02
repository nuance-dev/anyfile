import type { Input, Open, Opened } from '../../core/types.ts';
type Run = (i: Input) => Promise<Opened> | Opened;
const lite: Run = async i => (await import('./sqlite.ts')).sqlite(i), jet: Run = async i => (await import('./access.ts')).access(i), base: Run = async i => (await import('./dbf.ts')).dbf(i);
const level = async (id: string, i: Input) => (await import('./leveldb.ts')).leveldb(id, i);
const sql = async (id: string, i: Input) => (await import('./mysql.ts')).mysql(id, i);
const RUN: Record<string, Run> = {
  lrcat: async i => (await import('./lightroom.ts')).lightroom(i), sqlite: lite, coredata: lite, mdb: jet, accdb: jet, dbf: base, foxpro: base,
  dbt: async i => (await import('./dbf.ts')).memos('dbt', i), fpt: async i => (await import('./dbf.ts')).memos('fpt', i),
  paradox: async i => (await import('./paradox.ts')).paradox(i), 'paradox-mb': async i => (await import('./paradox.ts')).parts(i), 'sql-dump': async i => (await import('./sqldump.ts')).sqldump(i), 'pg-dump': async i => (await import('./pgdump.ts')).pgdump(i),
  'redis-rdb': async i => (await import('./redis.ts')).rdb(i), 'redis-aof': async i => (await import('./redis.ts')).aof(i),
  'dbase-index': async i => (await import('./dbase-index.ts')).dbaseIndex(i),
  fp3: async i => (await import('./filemaker-old.ts')).filemakerOld(i),
  fmp12: async i => (await import('./filemaker.ts')).filemaker(i),
  leveldb: i => level('leveldb', i), 'leveldb-log': i => level('leveldb-log', i), 'leveldb-folder': i => level('leveldb-folder', i),
  lmdb: async i => (await import('./stores.ts')).lmdb(i), bolt: async i => (await import('./stores.ts')).bolt(i), cdb: async i => (await import('./stores.ts')).cdb(i), gdbm: async i => (await import('./stores.ts')).gdbm(i), berkeley: async i => (await import('./stores.ts')).berkeley(i),
  frm: i => sql('frm', i), ibd: i => sql('ibd', i), myd: i => sql('myd', i),
  'notes-nsf': async i => (await import('./notes.ts')).notes(i),
  realm: async i => (await import('./realm.ts')).realm(i),
  mdf: async i => (await import('./mssql.ts')).mssql(i),
};
const open: Open = async (id, input) => { try { return await RUN[id](input); } catch (e) { throw /^[A-Z].*\.$/.test((e as Error).message) ? e : new Error('This file is damaged or cut short.'); } };
export default open;
