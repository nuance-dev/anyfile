import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/winamp-eq/meta.ts';
import open from '../src/formats/winamp-eq/open.ts';

const sample = name => readFileSync(new URL('../samples/winamp-eq/' + name, import.meta.url));
const read = bytes => open('eqf', { bytes, name: 'untitled' });
const rows = file => file.also[0].view.sheets[0].rows;

test('recognises an extensionless EQF and shows preamp first, then the classic bands', () => {
  const bytes = sample('evening.eqf');
  const registry = [{ meta: meta[0], family: 'winamp-eq' }];
  assert.equal(detect(registry, 'untitled', bytes)[0].meta.id, 'eqf');
  const file = read(bytes);
  assert.equal(file.view.kind, 'pages');
  assert.equal(file.view.count, 1);
  assert.equal(file.also[0].view.kind, 'table');
  assert.deepEqual(rows(file), [
    ['Preset', 'Preamp', '60 Hz', '170 Hz', '310 Hz', '600 Hz', '1000 Hz', '3000 Hz', '6000 Hz', '12000 Hz', '14000 Hz', '16000 Hz'],
    ['Evening', 22, 50, 46, 40, 36, 29, 25, 28, 34, 38, 41],
  ]);
  bytes[30] ^= 1;
  assert.deepEqual(detect(registry, 'untitled', bytes), []);
  assert.throws(() => read(bytes));
});

test('draws all eleven positions for each library entry, including both extremes', () => {
  const file = read(sample('contrasts.q1'));
  assert.equal(file.view.count, 2);
  assert.deepEqual(rows(file).slice(1), [
    ['Low & high', 1, 64, 56, 47, 39, 24, 14, 27, 42, 52, 60],
    ['Midrange', 38, 1, 10, 18, 31, 44, 52, 36, 25, 16, 5],
  ]);
  for (let i = 0; i < 2; i++) {
    const { name, svg } = file.page(i);
    assert.equal(name, rows(file)[i + 1][0]);
    const positions = [...svg.matchAll(/d="M0 270V(\d+)"/g)].map(m => Number(m[1]));
    assert.deepEqual(positions, rows(file)[i + 1].slice(1).map(step => 396 - 4 * (step - 1)));
  }
  assert.match(file.page(0).svg, /Low &amp; high/);
  for (const index of [-1, 0.5, 2, NaN]) assert.throws(() => file.page(index), RangeError);
});

test('treats names as text, stops at the first NUL and keeps full names in the table', () => {
  const bytes = sample('evening.eqf');
  bytes.write('<svg>&"\xe9\0ignored', 31, 'latin1');
  const file = read(bytes);
  assert.equal(rows(file)[1][0], '<svg>&"é');
  assert.match(file.page(0).svg, /&lt;svg&gt;&amp;&quot;é/);
  assert.doesNotMatch(file.page(0).svg, /ignored|<svg>/);
  bytes.fill(65, 31, 287);
  assert.equal(rows(read(bytes))[1][0].length, 256);
  bytes[31] = 0;
  assert.equal(read(bytes).page(0).name, 'Preset 1');
});

test('rejects truncated, oversized and corrupt records, including defects after the first entry', () => {
  const bytes = sample('contrasts.q1');
  for (let end = 0; end < bytes.length; end++) {
    if (end !== 299) assert.throws(() => read(bytes.subarray(0, end)));
  }
  assert.throws(() => read(Buffer.concat([bytes, Buffer.alloc(1)])));
  const large = Buffer.alloc(31 + 4097 * 268);
  bytes.copy(large);
  assert.throws(() => read(large), /oversized/);
  for (let i = bytes.length - 11; i < bytes.length; i++) {
    const bad = Buffer.from(bytes);
    bad[i] = 64;
    assert.throws(() => read(bad), /slider/);
  }
  bytes.fill(65, 299, 299 + 257);
  assert.throws(() => read(bytes), /name/);
});
