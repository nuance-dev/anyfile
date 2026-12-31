// Run with node --test scripts/check-sqlite.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { far } from '../src/core/far.ts';
import open from '../src/formats/databases/open.ts';

const original = new Uint8Array(readFileSync(new URL('../samples/databases/quoted.sqlite', import.meta.url)));
for (const inPieces of [false, true]) {
  test(`SQLite preserves quoted identifiers and stored values (${inPieces ? 'paged' : 'whole'})`, async () => {
    const bytes = original.slice(), siblings = [];
    const { view, facts, also } = await open('sqlite', {
      name: 'quoted.sqlite', ext: 'sqlite', bytes: inPieces ? bytes.subarray(0, 100) : bytes,
      far: inPieces ? far(bytes.length, (at, n) => bytes.slice(at, at + n)) : undefined,
      sibling: async name => { siblings.push(name); return null; },
    });
    assert.deepEqual(bytes, original);
    assert.deepEqual(siblings, ['quoted.sqlite-wal']);
    assert.equal(view.kind, 'table');
    assert.equal(facts.Damage, undefined);
    assert.equal(facts.Views, 1);
    assert.equal(facts.Rows, '6');
    assert.match(also.find(tab => tab.name === 'Schema').view.text, /CREATE VIEW reports/);
    assert.deepEqual(view.sheets.map(s => [s.name, ...s.rows]), [
      ['log(2025',
        ['', 'select', 'comma,here', 'a"b', 'tick`name'],
        [17, null, "X''", '', null],
        [42, 'NULL', '00ff0180', 'café', 0],
        [50, '', null, null, 1]],
      ['packets',
        ['bytes', 'key)part', '雪,山', 'note'],
        ['000000000000000000000000… 1.0 KB', 5, 'A', 'first'],
        ['1234', 9, 'B', null]],
      ['status', ['primary key', 'as (', 'check'], [null, 'present', 'f0']],
    ]);
  });
}

for (const [problem, next] of [['truncated', 0], ['cyclic', 4]]) {
  test(`A ${problem} overflow chain omits only the affected row`, async () => {
    const bytes = original.slice(), page = new DataView(bytes.buffer, 3 * 512);
    // Page four is the first overflow page of the 1024-byte blob.
    assert.equal(page.getUint32(0), 5);
    page.setUint32(0, next);
    const { view, facts } = await open('sqlite', {
      name: 'damaged.db', ext: 'db', bytes, sibling: async () => null,
    });
    assert.equal(facts.Damage, 'Some rows could not be read');
    assert.deepEqual(view.sheets.find(s => s.name === 'packets').rows.slice(1), [['1234', 9, 'B', null]]);
  });
}
