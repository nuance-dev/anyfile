# Databases

| File | Where from | Licence |
| --- | --- | --- |
| solar-system.sqlite, sqlite-dump.sql | made for the test with SQLite 3 | CC0 |
| quoted.sqlite, _quoted.sql | Original SQLite 3.53.1 fixture. Create a fresh database with `sqlite3 quoted.sqlite < _quoted.sql` and verify the preview with `node --test scripts/check-sqlite.mjs` from the repository root. | CC0 |
| coredata.sqlite | made for the test: the tables Core Data writes, laid out by hand with SQLite 3 | CC0 |
| postgres-dump.sql, solar-system.dump | made for the test with pg_dump 16 | CC0 |
| cache.rdb, commands.aof | made for the test with Redis 7.0 | CC0 |
| elements.bdb, hash.bdb | made for the test with Berkeley DB 5.3 | CC0 |
| elements.gdbm | made for the test with GDBM | CC0 |
| 000005.ldb, 000003.log, leveldb-folder.zip | made for the test from the published LevelDB layout | CC0 |
| elements.bolt, elements.cdb, elements.mdb (LMDB) | made for the test from the published layouts | CC0 |
| country-shapes.mdb (LMDB) | made for the test with LMDB: outlines drawn from Natural Earth, stored the way Caffe does | public domain |
| moons.db (Paradox) | made for the test from the published layout | CC0 |
| petits-fours.dbf and .dbt, phone-calls.dbf and .fpt, cyrillic.dbf | github.com/infused/dbf, spec/fixtures (dbase_83, foxprodb/calls, cp1251) | MIT |
| access-97.mdb | github.com/jahlborn/jackcess, src/test/data/V1997/testV1997.mdb | Apache-2.0 |
| links.realm | github.com/realm/realm-core, test/test_upgrade_database_4_23.realm | Apache-2.0 |

The larger ones, and those whose licence is not clear, are in remote.json.
| holidays.lrcat | Made here with SQLite, from the tables of a Lightroom catalog as described by github.com/hfiguiere/lrcat-extractor. No Lightroom catalog with an open licence was found | MIT |
| lighthouses.fp5 | made for the test, block by block after the layout of real FileMaker 3 and 5 files | CC0 |
| lights.mdx | made for the test, page by page after the layout of real dBASE IV indexes | CC0 |

- lighthouses.ibd (MySQL 8.0), keepers.frm with keepers.MYD (MariaDB 10.11): tables made for the test with the real servers, CC0.
- lighthouse-orders.nsf (Lotus Notes 3): made for the test, after the layout of real databases, CC0.
