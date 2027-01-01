import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/swim-sdif/meta.ts';
import open from '../src/formats/swim-sdif/open.ts';

const file = readFileSync(new URL('../samples/swim-sdif/trial.sd3', import.meta.url));
const records = file.toString('ascii').split('\r\n').slice(0, -1);
const read = (lines = records) => open('sdif-results', { bytes: Buffer.from(lines.join('\r\n') + '\r\n') });
const put = (s, col, value) => s.slice(0, col - 1) + value + s.slice(col - 1 + value.length);

test('SDIF code 02, cumulative and interval splits', () => {
  assert.ok(meta[0].sniff(file, 'unknown'));
  const out = read(), [results, splits] = out.also[0].view.sheets;
  assert.equal(out.view.kind, 'doc');
  assert.match(out.view.html, /31\.16/);
  assert.deepEqual(results.rows[1], ['#1 200 Freestyle', 'LCM', 'Finals', 'Example, Alpha', 'Demo Swim Club', '1', '4', '1', '2:02.12']);
  assert.deepEqual(splits.rows[2].slice(-3), [100, '31.16', '59.50']);
  assert.deepEqual(splits.rows[8].slice(-3), [200, '30.85', '2:04.39']);
});

test('round-specific splits, relay results and disqualification', () => {
  const lines = records.slice();
  lines[5] = put(lines[5], 98, ' 2:03.56X');
  let relay = put('E01'.padEnd(160), 12, 'APCDEMO 4X 4006   2UNOV');
  relay = put(relay, 73, ' 4:05.602');
  lines.splice(-1, 0, relay);
  const [results, splits] = read(lines).also[0].view.sheets;
  assert.equal(results.rows[1][8], 'DQ');
  assert.equal(splits.rows[1][2], 'Finals');
  assert.deepEqual(results.rows[4].slice(0, 4), ['#2 400 Freestyle relay', 'SCY', 'Finals', 'PCDEMO A']);
});

test('multiple split records are ordered by sequence, with ten values per record', () => {
  const lines = records.slice();
  lines[5] = put(put(lines[5], 68, ' 600'), 116, ' 6:00.00');
  const first = put(lines[7], 56, '112  50I' + '   30.00'.repeat(10));
  const last = put(first, 56, '212  50I' + '   30.00'.repeat(2).padEnd(80));
  lines.splice(7, 1, last, first);
  assert.deepEqual(read(lines).also[0].view.sheets[1].rows[12].slice(-3), [600, '30.00', '6:00.00']);
});

test('damaged, ambiguous and unrelated records do not supply lap times', () => {
  for (const [offset, value] of [[44, 'BAD'], [57, '99'], [72, '   10.00'], [144, 'P']]) {
    const lines = records.slice();
    lines[7] = put(lines[7], offset, value);
    const { facts } = read(lines);
    assert.equal(facts['Split records omitted'], 1);
    assert.equal(facts.Splits, 4);
  }
  const lines = records.slice();
  lines[1] = put(lines[1], 12, '<script>');
  assert.match(read(lines).view.html, /&lt;script&gt;/);
  lines[0] = put(lines[0], 12, '07');
  assert.equal(meta[0].sniff(Buffer.from(lines.join('\r\n')), 'standards.sd3'), false);
  // Before the meet is swum the same records hold seed times only.
  const entries = records.filter(s => !/^G0/.test(s)).map(s => /^D0/.test(s) ? put(put(s, 89, '   30.12Y'), 98, ' '.repeat(45)) : /^E0/.test(s) ? put(s, 55, ' '.repeat(45)) : s);
  entries[0] = put(entries[0], 12, '01');
  assert.equal(meta[0].sniff(Buffer.from(entries.join('\r\n')), 'entries.sd3'), true);
  const list = read(entries);
  assert.equal(list.facts.Results, 'None yet');
  assert.deepEqual(list.view.sheets[0].rows[1].slice(3), ['30.12Y'.slice(0, 5), 'SCY']);
  assert.throws(() => read(records.slice(0, -1)));
  assert.throws(() => open('', { bytes: Buffer.alloc(162 * 30000 + 1) }));
});
