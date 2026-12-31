import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/plinktranspose/meta.ts';
import open from '../src/formats/plinktranspose/open.ts';

const load = (ext, text, tfam) => open('plink-' + ext, {
  name: 'panel.' + ext, ext, bytes: Buffer.from(text),
  sibling: async name => name === 'panel.tfam' && tfam ? Buffer.from(tfam) : null,
});
const sample = ext => readFileSync(new URL('../samples/plinktranspose/panel.' + ext, import.meta.url));

test('TPED pairs stay in sample order, including indels and missing calls', async () => {
  const { view } = await load('tped', sample('tped'));
  const [calls, stats] = view.sheets;
  assert.deepEqual(calls.rows[5].slice(4), ['A/AT', 'AT/AT', '—', 'A/A', 'AT/A']);
  assert.deepEqual(stats.rows[5].slice(4), [4, 1, 2, 2]);
  assert.deepEqual(stats.rows[6].slice(4), [0, 5, 0, 0]);
});

test('only use TFAM names for a matching number of samples', async () => {
  const calls = '01 mark 0 100 G A 0 0\r\n', first = 'G1 S1 0 0 0 -9\r\n';
  const paired = await load('tped', calls, first + 'G2 S1 0 0 0 -9\r\n');
  assert.deepEqual(paired.view.sheets[0].rows[0].slice(4), ['G1 / S1', 'G2 / S1']);
  const short = await load('tped', calls, first);
  assert.deepEqual(short.view.sheets[0].rows[0].slice(4), ['Sample 1', 'Sample 2']);
});

test('TRAW keeps fractional dosages and excludes missing samples from the mean', async () => {
  const bytes = sample('traw');
  assert.equal(meta.find(m => m.id === 'plink-traw').sniff(bytes, ''), true);
  const { view } = await load('traw', bytes);
  const [calls, stats] = view.sheets;
  assert.deepEqual(calls.rows[3].slice(4), ['G', 'A', 1.75, '—', 2, 1, 0.875]);
  assert.deepEqual(stats.rows[3].slice(6), [4, 1, 1.40625]);
  assert.deepEqual(stats.rows[5].slice(6), [0, 5, null]);
  assert.deepEqual(calls.rows[6].slice(4, 6), ['C', 'A,G']);
});

test('reject incomplete, oversized and non-numeric records', async () => {
  const h = 'CHR SNP (C)M POS COUNTED ALT G_S1 G_S2\n';
  for (const row of ['', '1 v 0 1 A', '1 v 0 1 A 0', '1 v 0 1 A C\n1 w 0 2 C C T T',
    '1 v 0 2.5 A T', '1 v 0 1 A\0 A', '1 v 0 1' + ' A G'.repeat(4097), 'X'.repeat(262145)]) {
    await assert.rejects(load('tped', row));
  }
  for (const row of ['', '1 v 0 1 A G 1', '1 v 0 1 A G 0x1 NA', '1 v 0 1 A G -1 0', '1 v 0 1 A G 0 2.1']) {
    await assert.rejects(load('traw', h + row));
  }
});
