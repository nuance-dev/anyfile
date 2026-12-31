// node --test scripts/sheets.mjs — cell contents and the parts that saving must leave alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Zip } from '../src/core/bytes.ts';
import { rezip } from '../src/core/rezip.ts';
import excel from '../src/formats/excel/open.ts';
import odf from '../src/formats/opendocument/open.ts';

const sample = ext => new Uint8Array(readFileSync(`samples/${ext === 'ods' ? 'opendocument' : 'excel'}/balance.${ext}`));
const open = (ext, bytes = sample(ext)) => (ext === 'ods' ? odf : excel)(ext, { name: 'balance.' + ext, ext, bytes, sibling: async () => null });
const change = (r, c, t) => ({ s: 0, r, c, t });
const rows = o => o.view.sheets[0].rows;
const formulas = o => rows(o.also.find(a => a.name === 'Formulas'));

for (const ext of ['xls', 'xlsx', 'ods']) test(`${ext} reads a merged title, leap day, amounts, formula result and elapsed time`, async () => {
  const o = await open(ext);
  assert.deepEqual(o.view.sheets.map(s => s.name), ['Counter']);
  assert.deepEqual(rows(o)[0].slice(0, 4), ['Opening balance', null, null, 'Net']);
  assert.deepEqual(rows(o)[1], ['2024-02-29', 2000000000, -12.25, ext === 'ods' ? 1999999987.75 : '1,999,999,987.75', '12.5%', '26:05:00']);
  if (ext !== 'ods') assert.equal(formulas(o)[1][3], ext === 'xls' ? '=B2+C2' : '=C4+D4');
  assert.equal(!!o.edit, ext === 'xlsx');
});

test('XLSX keeps single-unit edits and untouched parts, even after trimming and hiding rows', async () => {
  const bytes = sample('xlsx'), before = new Zip(bytes), o = await open('xlsx', bytes);
  assert.equal(o.facts['Hidden rows'], 1);
  assert.equal(o.facts['Hidden sheets'], 1);
  const changes = await o.edit.set([change(1, 1, '2000000001')]);
  assert.equal(changes.find(x => x.r === 1 && x.c === 1)?.v, 2000000001);
  const saved = await o.edit.save(), after = new Zip(saved), again = await open('xlsx', saved);
  assert.deepEqual(rows(again)[1].slice(1, 4), [2000000001, -12.25, '1,999,999,988.75']);
  assert.equal(formulas(again)[1][3], '=C4+D4');
  assert.deepEqual(after.list().map(e => e.path), before.list().map(e => e.path));
  const path = 'xl/worksheets/sheet1.xml';
  for (const { path: part } of before.list()) if (part !== path && part !== 'xl/workbook.xml') assert.deepEqual(after.packed(part), before.packed(part), part);
  assert.equal(await after.text('xl/workbook.xml'), await before.text('xl/workbook.xml'));
  assert.equal(await after.text(path), (await before.text(path))
    .replace('<v>2000000000</v>', '<v>2000000001</v>')
    .replace('<v>1999999987.75</v>', '<v>1999999988.75</v>')
    .replace('<f>C4+C5</f><v>2000000001</v>', '<f>C4+C5</f><v>2000000002</v>'));
  assert.deepEqual(bytes, sample('xlsx'));
});

test('XLSX updates a large cached total when only its small addend changes', async () => {
  const { edit } = await open('xlsx');
  const changes = await edit.set([change(2, 1, '2')]);
  assert.equal(changes.find(x => x.c === 3)?.v, 2000000002);
  const again = await open('xlsx', await edit.save());
  assert.equal(rows(again)[2][3], 2000000002);
  assert.equal(formulas(again)[2][3], '=C4+C5');
});

test('XLSX distinguishes locale tags from elapsed time under the 1904 calendar', async () => {
  const { edit } = await open('xlsx');
  assert.equal(await edit.raw(0, 1, 0), '2024-02-29');
  assert.equal(await edit.raw(0, 1, 5), '26:05:00');
  await edit.set([change(1, 0, '2024-03-01'), change(1, 5, '27:05:01')]);
  const saved = await edit.save(), again = await open('xlsx', saved);
  assert.equal(rows(again)[1][0], '2024-03-01');
  assert.equal(rows(again)[1][5], '27:05:01');
  const sheet = await new Zip(saved).text('xl/worksheets/sheet1.xml');
  assert.match(sheet, /<c r="B4"[^>]*><v>43890<\/v>/);
  assert.match(sheet, /<c r="G4"[^>]*><v>1\.12848/);
});

test('XLSX rejects writes under a merge atomically and undo restores original bytes', async () => {
  const { edit } = await open('xlsx'), bytes = sample('xlsx');
  await assert.rejects(edit.set([change(0, 0, 'Renamed'), change(0, 1, 'Covered')]), /part of a bigger one/);
  assert.equal(await edit.raw(0, 0, 0), 'Opening balance');
  assert.ok(Buffer.from(bytes).equals(await edit.save()), 'rejected edit changed the workbook');
  await edit.set([change(0, 0, 'Closing & balance'), change(1, 2, '-17.5')]);
  const saved = await edit.save();
  assert.equal(rows(await open('xlsx', saved))[0][0], 'Closing & balance');
  assert.match(await new Zip(saved).text('xl/worksheets/sheet1.xml'), /<mergeCell ref="B2:D2"/);
  await edit.undo();
  assert.ok(Buffer.from(bytes).equals(await edit.save()), 'undo changed the workbook');
  await edit.redo();
  assert.deepEqual(await edit.save(), saved);
});

test('ODS reads optional and fractional clock fields without display text', async () => {
  const b = sample('ods'), path = 'content.xml', xml = await new Zip(b).text(path);
  for (const [time, want] of [['PT5M', '00:05:00'], ['PT8H3.25S', '08:00:03.25'], ['PT', null]]) {
    const bytes = rezip(b, new Map([[path, new TextEncoder().encode(xml.replace('PT26H5M0S', time))]]));
    assert.equal(rows(await open('ods', bytes))[1][5] ?? null, want);
  }
});

test('ODS bounds repeated cells and does not pad sparse rows to the widest one', async () => {
  const b = sample('ods'), path = 'content.xml', xml = await new Zip(b).text(path);
  const read = async content => rows(await open('ods', rezip(b, new Map([[path, new TextEncoder().encode(content)]]))));
  const invalid = await read(xml.replace('table:number-columns-repeated="2"', 'table:number-columns-repeated="-2"'));
  assert.deepEqual(invalid[0].slice(0, 3), ['Opening balance', null, 'Net']);
  const wide = await read(xml.replace('table:number-columns-repeated="2"', 'table:number-columns-repeated="16382"'));
  assert.equal(wide[0][16383], 'Net');
  assert.equal(wide[1].length, 6);
  const repeated = xml.replace('table:number-columns-repeated="2"', 'table:number-columns-repeated="16382"')
    .replace('<table:table-row>', '<table:table-row table:number-rows-repeated="1000000">');
  const limited = await open('ods', rezip(b, new Map([[path, new TextEncoder().encode(repeated)]])));
  assert.ok(limited.facts['Left out']);
  assert.equal(rows(limited).length, Math.floor(4e6 / 16384));
});
