import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/eagle-assembly/meta.ts';
import open from '../src/formats/eagle-assembly/open.ts';

const fixture = name => readFileSync(new URL('../samples/eagle-assembly/' + name, import.meta.url), 'utf8');
function read(name, text = fixture(name)) {
  const bytes = Buffer.from(text), ext = name.split('.').pop().toLowerCase();
  const [found] = detect(meta.map(meta => ({ meta, family: 'eagle-assembly' })), name, bytes.subarray(0, 65536));
  assert.ok(found);
  return open(found.meta.id, { bytes, ext, name, sibling: () => assert.fail('unexpected sibling read') });
}

test('fixed widths preserve blank fields, multiword values and custom attributes', () => {
  const { view, facts } = read('untitled', '\ufeff' + fixture('parts.bom').replaceAll('\n', '\r\n'));
  assert.equal(view.kind, 'table');
  const [{ rows, header }] = view.sheets;
  assert.equal(header, true);
  assert.deepEqual(rows[2], ['D1', 'GREEN LED', 'LED', 'LED0805', 'Status light', 'LED-8']);
  assert.deepEqual(rows[5], ['U1', null, 'REG', 'SOT23-5', 'Regulator', 'REG-5']);
  assert.equal(facts.Components, 5);
  assert.equal(JSON.stringify(view).includes('beacon.sch'), false);
  assert.equal(meta[0].sniff(Buffer.from('Partlist exported from somewhere\nunrelated content')), false);
});

test('grouped quantities match all component names and line items', () => {
  const { view, facts } = read('values.bom');
  assert.deepEqual(view.sheets[0].rows[3], [2, '4k7', 'R-EU', 'R0603', 'R1, R2', 'Bias resistor']);
  assert.deepEqual(facts, { Components: 5, 'Line items': 4 });
  const input = fixture('values.bom');
  assert.throws(() => read('bad.bom', input.replace('2   4k7', '3   4k7')), /quantity/);
  assert.throws(() => read('bad.bom', input.replace('R1, R2', 'R1, R1')), /duplicate/);
  assert.throws(() => read('bad.bom', input.replace('GREEN LED', 'GREEN LED XX')), /Misaligned/);
  assert.throws(() => read('bad.bom', input.split('\n').slice(0, 3).join('\n')), /Empty/);
});

test('SMD records retain signed coordinates, rotation, side and package', () => {
  const { view, facts } = read('beacon.mnt');
  assert.deepEqual(facts, { Components: 3, Units: 'mm', Side: 'Top' });
  assert.deepEqual(view.sheets[0].rows[1], ['R1', '4k7', 8.25, -1.5, 90, 'R0603']);
  assert.deepEqual(view.sheets[0].rows[3], ['D1', 'GREEN LED', 10.5, 4, 0, 'LED0805']);
  assert.deepEqual(view.sheets[1].rows[1], [2, '4k7', 'R0603', 'R1, R2']);
  const bottom = read('BOARD.MNB', fixture('beacon.mnb').trimEnd());
  assert.equal(bottom.facts.Side, 'Bottom');
  assert.deepEqual(bottom.view.sheets[0].rows[2], ['U1', null, 10.5, 8.75, 45, 'SOT23-5']);
  const other = read('parts.mnt', fixture('beacon.mnt').replace('R0603', 'R0805'));
  assert.equal(other.view.sheets[1].rows.length, 4);
});

test('semicolon mount files use mils with no inferred side or package', () => {
  const { view, facts } = read('connector.mnt');
  assert.equal(facts.Units, 'mil');
  assert.equal(facts.Side, undefined);
  assert.deepEqual(view.sheets[0].rows[1], ['J1', 'POWER IN', 500, 350, 90]);
  assert.deepEqual(view.sheets[1].rows[2], [1, '100n', 'C1']);
  assert.throws(() => read('bad.mnb', fixture('connector.mnt')));
});

test('values remain plain text and neither links nor formulas are evaluated', () => {
  const value = '=HYPERLINK("https://example.invalid")';
  const { view } = read('inline.mnt', 'Q1 1 2 0 ' + value + ' SOT23');
  assert.equal(view.kind, 'table');
  assert.equal(view.sheets[0].rows[1][1], value);
});

test('rejects mixed layouts, truncation, control bytes and impossible numbers', () => {
  for (const text of ['', 'x y z', 'R1 1 2 90 4k7', 'R1 1 2 0 x y\n4k7;1;2;3;R2',
    'R1 NaN 2 90 x y', 'R1 1 2 361 x y', 'R1 1 2 90 \0 y', 'x;1;1e250;0;C1',
    'x;1;2;0;C1\nx;2;3;0;C1']) assert.throws(() => read('bad.mnt', text), /EAGLE/);
});

test('input, line, row and column limits fail closed', () => {
  assert.throws(() => read('big.mnt', Buffer.alloc(8388609)), /too large/);
  assert.throws(() => read('big.bom', 'X'.repeat(16385)), /overlong/);
  assert.throws(() => read('big.mnt', '\n'.repeat(50001)), /Too many/);
  const extra = Array.from({ length: 30 }, (_, i) => 'A' + i).join(' ');
  assert.throws(() => read('big.bom', 'Part Value Device Package Description ' + extra), /columns/);
});
