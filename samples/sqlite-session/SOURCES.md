# SQLite session samples

`market.changeset` and `market.patchset` are original synthetic data released under the MIT licence.
Both were written by the [SQLite session extension](https://www.sqlite.org/sessionintro.html)
through Node.js 24.22.3 (SQLite 3.54.1). Run this module in the sample directory to reproduce them.

The same session records five inventory changes and three bin changes. For A15 the changeset
records 16 units becoming 12, while the patchset stores only the new count. The bins table
exercises a composite primary key, an integer above the safe JavaScript range and binary labels.

```js
import { DatabaseSync } from 'node:sqlite'
import { writeFileSync } from 'node:fs'
const db = new DatabaseSync(':memory:')
db.exec(`
  CREATE TABLE inventory (sku TEXT PRIMARY KEY, name TEXT, units INTEGER, price REAL, note TEXT);
  CREATE TABLE bins (aisle TEXT, rack INTEGER, label BLOB, PRIMARY KEY (rack, aisle)) WITHOUT ROWID;
  INSERT INTO inventory VALUES ('A15','Coffee',16,8.50,NULL), ('B22','Mint',6,3.75,'seasonal'), ('C04','Cocoa',10,5.20,'new');
  INSERT INTO bins VALUES ('north',1,X'00ff'), ('west',2,X'abcd');
`)
const session = db.createSession()
db.exec(`
  UPDATE inventory SET units=12, note='reorder' WHERE sku='A15';
  UPDATE inventory SET price=4.95, note=NULL WHERE sku='C04';
  DELETE FROM inventory WHERE sku='B22';
  INSERT INTO inventory VALUES ('D30','Thé vert',24,4.25,NULL), ('E01','Baker''s blend',8,6,'gift');
  UPDATE bins SET label=X'CAFE' WHERE rack=1;
  DELETE FROM bins WHERE rack=2;
  INSERT INTO bins VALUES ('east',9007199254740993,X'');
`)
for (const type of ['changeset','patchset']) writeFileSync('market.'+type, session[type]())
```
