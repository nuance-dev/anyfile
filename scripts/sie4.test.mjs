import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import sie from '../src/formats/sie4/meta.ts';
import open from '../src/formats/sie4/open.ts';
import vector from '../src/formats/vector-web/meta.ts';
import image from '../src/formats/image-film/meta.ts';

const sample = name => readFileSync(new URL('../samples/' + name, import.meta.url));
const studio = sample('sie4/studio.se').toString('ascii');
const correction = sample('sie4/correction.si').toString('ascii');
const read = text => open('sie4', { bytes: Buffer.from(text, 'latin1') });

test('SIE 4 survives renaming without claiming unrelated SI graphics or older SIE versions', () => {
  const candidates = [...sie, ...vector, ...image].map(meta => ({ meta }));
  const first = (bytes, name) => detect(candidates, name, bytes)[0]?.meta.id;
  assert.equal(first(Buffer.from(studio), 'export'), 'sie4');
  assert.equal(first(Buffer.from(correction), 'journal.si'), 'sie4');
  assert.equal(first(sample('vector-web/rainbow.si'), 'rainbow.si'), 'jovial-si');
  assert.equal(first(Buffer.from('5380f634', 'hex'), 'image.si'), 'softimage-pic');
  assert.equal(sie[0].sniff(Buffer.from(studio.replace('#SIETYP 4', '#SIETYP 3'))), false);
});

test('SIE export connects split postings to voucher dates, accounts, objects and stated balances', () => {
  const { view, facts } = read(studio.replaceAll('\n', '\r\n'));
  assert.equal(view.kind, 'table');
  const [journal, vouchers, balances] = view.sheets.map(s => s.rows);
  assert.equal(facts.Postings, 5);
  assert.equal(facts.Vouchers, 2);
  assert.equal(facts['Unbalanced vouchers'], undefined);
  assert.deepEqual(journal[1], ['A 1', '2025-02-05', '1930', 'Studio bank', '180.75', null, 'Deposit', '', '']);
  assert.deepEqual(journal[2], ['A 1', '2025-02-04', '3041', 'Print sales', null, '180.75', 'Three prints',
    '1 = 10 (Press room) · 6 = 04 (Spring exhibition)', '-3']);
  assert.deepEqual(vouchers[1], ['A 1', '2025-02-04', 'Edition "Dawn"', '180.75', '180.75', '0.00', 2, '2025-02-05']);
  assert.deepEqual(vouchers[2].slice(3, 7), ['46.20', '46.20', '0.00', 3]);
  assert.deepEqual(balances[3], ['0', '1930', 'Studio bank', 'Closing', '1134.55']);
});

test('SIE corrections exclude removed items and count each supplement only once', () => {
  const { view, facts } = read(correction);
  assert.equal(facts['Removed postings excluded'], 1);
  assert.equal(facts['Supplement markers excluded'], 1);
  assert.equal(facts.Currency, 'SEK');
  assert.deepEqual(view.sheets[0].rows.slice(1).map(r => r.slice(2)),
    [['1930', null, '18.75', 'Courier'], ['6250', '18.75', null, 'Shipping']]);
  assert.deepEqual(view.sheets[1].rows[1].slice(3), ['18.75', '18.75', '0.00', 2]);
});

test('SIE decodes PC8 and shows one-cent differences beyond floating-point precision', () => {
  const { view, facts } = read(studio.replace('Studio bank', 'F\x94retag').replace('SEK', 'EUR')
    .replace('180.75 2025', '9007199254740993.04 2025').replace('-180.75 ""', '-9007199254740993.05 ""'));
  assert.equal(view.sheets[0].rows[1][3], 'Företag');
  assert.equal(view.sheets[0].rows[0][4], 'Debit (EUR)');
  assert.equal(facts['Unbalanced vouchers'], 1);
  assert.deepEqual(view.sheets[1].rows[1].slice(3, 6), ['9007199254740993.04', '9007199254740993.05', '-0.01']);
});

test('SIE rejects partial, ambiguous, malformed and oversized records', () => {
  for (const bad of [studio.slice(0, studio.indexOf('#VER')), studio.trim().slice(0, -1), studio + '#TRANS 1234 {} 1',
    studio.replace('PC8', 'UTF8'), studio.replace('20250204', '20250229'), studio.replace('#SIETYP 4', '#SIETYP 1'),
    studio.replace('32.1', '1.234'), studio.replace('32.1', '1e8'), studio.replace('32.1', '0'.repeat(33)),
    studio.replace('Paper"', 'Paper'), studio.replace('Paper"', 'P\0aper"'), studio.replace('{1 10}', '{1}'),
    studio.replace('{1 10}', '{1 10'), studio.replace('{1 10}', '{"1" "10"}x'), studio.replace('{}', '""'),
    studio.replace('{}', '{' + '1 10 '.repeat(65) + '}'), studio.replace('Ink', 'x'.repeat(8192)),
    studio + '\n'.repeat(100000)]) assert.throws(() => read(bad), /SIE/);
  assert.throws(() => open('sie4', { bytes: new Uint8Array(16 * 1024 * 1024 + 1) }), /16 MiB/);
});
