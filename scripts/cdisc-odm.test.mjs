import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import formats from '../src/formats/cdisc-odm/meta.ts';
import open from '../src/formats/cdisc-odm/open.ts';

const sample = readFileSync(new URL('../samples/cdisc-odm/activity.odm.xml', import.meta.url), 'utf8');
const [meta] = formats;
const read = xml => open(meta.id, { bytes: Buffer.from(xml) });
const rows = xml => read(xml).view.sheets[0].rows;

test('identifies snapshots by content and declines transactions and unrelated XML', () => {
  assert.ok(meta.sniff(Buffer.from(sample), 'no-extension'));
  for (const xml of [sample.replace('Snapshot', 'Transactional'), sample.replace('/odm/', '/other/')]) {
    assert.equal(meta.sniff(Buffer.from(xml), 'test.odm.xml'), false);
    assert.throws(() => read(xml), /snapshot/);
  }
});

test('preserves repeat keys, decoded and raw responses, explicit units and nulls', () => {
  const data = rows(sample);
  assert.equal(data.length, 9);
  assert.deepEqual(data[1], ['TEST-01', 'Day #1', 'Diary', 'Activity #1', 'Which activity?',
    'Walking', '', 'W', 'ST.ACTIVITY', 'V1', 'I.KIND']);
  assert.deepEqual(data[4].slice(3, 7), ['Activity #2', 'How long?', '10', 'min']);
  assert.deepEqual(data[6].slice(1, 7), ['Day #2', 'Diary', 'Activity #1', 'How long?', '(null)', '']);
  assert.equal(data[8][0], 'TEST-02');
  assert.deepEqual(data[8].slice(5, 7), ['15', 'min']);
});

test('uses only matching study and version metadata, preserving unknown values literally', () => {
  const xml = sample.replace('>W</ItemDataString>', '>&lt;test&gt;</ItemDataString>');
  for (const key of ['StudyOID', 'MetaDataVersionOID']) {
    const data = rows(xml.replace(key + '="', key + '="other-'));
    assert.deepEqual(data[1].slice(4, 6), ['I.KIND', '<test>']);
    assert.equal(data[3][5], 'S');
  }
});

test('reports omitted binary values and limits expansion, nesting and input size', () => {
  const binary = sample.replaceAll('ItemDataInteger', 'ItemDataHexBinary');
  assert.equal(read(binary).facts['Omitted items'], 2);
  assert.equal(rows(binary).length, 7);
  assert.throws(() => read(sample.replace('</ODM>', '<x>'.repeat(50) + '</x>'.repeat(50) + '</ODM>')), /structure/);
  assert.throws(() => read(sample.replace('Walking', 'W'.repeat(4100000))), /table too large/);
  assert.throws(() => read(' '.repeat(8 * 1024 * 1024 + 1)), /snapshot too large/);
});
