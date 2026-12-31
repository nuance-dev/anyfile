// node --test scripts/test-lsif.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/lsif/meta.ts';
import open from '../src/formats/lsif/open.ts';

const sample = readFileSync(new URL('../samples/lsif/shapes.lsif', import.meta.url), 'utf8');
const parse = text => open('lsif', { bytes: Buffer.from(text) });

test('recognizes the metadata vertex without claiming generic JSON lines', () => {
  assert.equal(meta[0].sniff(Buffer.from(sample)), true);
  assert.equal(meta[0].sniff(Buffer.from('{"label":"metaData"}\n{"id":1}\n')), false);
});

test('resolves definitions across documents, including an untagged reference', () => {
  const { view, facts } = parse(sample);
  const rows = view.sheets[0].rows;
  assert.equal(facts.Documents, 2);
  assert.equal(rows.length, 8);
  assert.deepEqual(rows[1].slice(0, 6), ['square', 'definition', 'Function', 'file:///shapes.ts', '1:10', '1:16']);
  assert.equal(rows[3][6], 'file:///shapes.ts:1:17');
  assert.equal(rows[6][6], 'file:///shapes.ts:1:10');
  assert.deepEqual(rows[7], ['', 'reference', '', 'file:///area.ts', '1:26', '1:32', 'file:///shapes.ts:1:10', 'shapes:square']);
});

test('accepts string IDs and follows chained result sets', () => {
  const graph = sample.replace('{"id":21,', '{"id":"bridge","type":"vertex","label":"resultSet"}\n{"id":21,')
    .replace('"outV":16,"inV":18', '"outV":16,"inV":"bridge"') +
    '{"id":41,"type":"edge","label":"next","outV":"bridge","inV":18}';
  assert.deepEqual(parse(graph).view, parse(sample).view);
});

test('rejects missing endpoints, duplicate IDs, invalid positions, cycles and oversized records', () => {
  assert.throws(() => parse(sample.replace('"inVs":[9]', '"inVs":[99]')), /Invalid LSIF/);
  assert.throws(() => parse(sample + sample), /Invalid LSIF/);
  assert.throws(() => parse(sample.replace('"character":9', '"character":-1')), /Invalid LSIF/);
  assert.throws(() => parse(sample + '{"id":41,"type":"edge","label":"next","outV":18,"inV":18}'), /Invalid LSIF/);
  assert.throws(() => parse(' '.repeat(1024 * 1024 + 1)), /too large/);
});
