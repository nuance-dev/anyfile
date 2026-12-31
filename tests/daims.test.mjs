import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/daims/meta.ts';
import open from '../src/formats/daims/open.ts';
import tables from '../src/formats/tables-text/meta.ts';

const sample = readFileSync(new URL('../samples/daims/appropriations.csv', import.meta.url), 'utf8');
const [heading, first] = sample.trimEnd().split(/\r?\n/);
const read = text => open('daims-a', { bytes: Buffer.from(text) });
const formats = [...meta, ...tables].map(meta => ({ meta, family: 'test' }));
const identify = (text, name) => detect(formats, name, Buffer.from(text))[0]?.meta.id;

test('recognize a renamed File A while leaving generic CSV alone', () => {
  assert.equal(identify(sample, 'untitled'), 'daims-a');
  assert.equal(identify('AgencyIdentifier,Amount,Year\n004,13,2025\n002,14,2026\n', 'amounts.csv'), 'csv');
  assert.equal(meta[0].sniff(Buffer.from(sample.replace('GrossOutlayAmountByTAS_CPE', 'Description'))), false);
});

test('keep account components, all reported amounts and category totals distinct', () => {
  const { view, facts } = read(sample);
  assert.equal(view.kind, 'table');
  assert.equal(facts['A3 and A4 differences'], 0);
  assert.equal(view.sheets.length, 3);
  const [balances, funding, categories] = view.sheets.map(s => s.rows.slice(1));
  assert.deepEqual(balances.map(r => r[0]), ['999 2025 0142.000', '999 2024/2026 0142.002', '998-999 X 0710.001']);
  assert.deepEqual(balances[1].slice(1), ['122,630.00', '78,200.00', '44,430.00', '122,630.00', '63,500.40', '120.75']);
  assert.deepEqual(funding[1].slice(1), ['90,000.00', '25,000.50', '-120.75', '7,750.25', '6,000.00', '1,500.00', '250.25']);
  assert.equal(categories.length, 13);
  assert.deepEqual(categories[0], ['Budget', 'Total resources', '311,630.25', 3]);
  assert.deepEqual(categories.at(-1).slice(2), ['1,750.50', 2]);
});

test('handle quoted, reordered UTF-8 fields and retain leading zeroes', () => {
  const quoted = sample.trimEnd().split(/\r?\n/).map(line => (line === heading ? line.toLowerCase() : line).split(',').reverse().map(v => '"' + v + '"').join(',')).join('\r\n');
  assert.equal(identify('\uFEFF' + quoted, 'data.csv'), 'daims-a');
  assert.deepEqual(read('\uFEFF' + quoted), read(sample));
  assert.deepEqual(read(sample.replace('0142,000', '142,0')), read(sample));
});

test('accept the Broker short headings without changing the category mapping', () => {
  const short = [
    'allocation_transfer_agency', 'agency_identifier', 'beginning_period_of_availa',
    'ending_period_of_availabil', 'availability_type_code', 'main_account_code',
    'sub_account_code', 'budget_authority_unobligat_fyb', 'budget_authority_appropria_cpe',
    'adjustments_to_unobligated_cpe', 'borrowing_authority_amount_cpe', 'contract_authority_amount_cpe',
    'spending_authority_from_of_cpe', 'other_budgetary_resources_cpe', 'total_budgetary_resources_cpe',
    'gross_outlay_amount_by_tas_cpe', 'obligations_incurred_total_cpe', 'deobligations_recoveries_r_cpe',
    'unobligated_balance_cpe', 'status_of_budgetary_resour_cpe',
  ].join(',');
  const text = sample.replace(heading, short);
  assert.equal(identify(text, 'a.csv'), 'daims-a');
  assert.deepEqual(read(text), read(sample));
});

test('surface exact signed A3 and A4 differences without changing the source values', () => {
  const changed = first.replace('1500.25,1500.25', '1500.25,1500.24').replace(/126500.25$/, '126500.27');
  const { view, facts } = read(heading + '\n' + changed);
  assert.equal(facts['A3 and A4 differences'], 2);
  assert.deepEqual(view.sheets[3].rows.slice(1).map(r => r.slice(1)), [
    ['A3 · Other resources', '1,500.24', '1,500.25', '-0.01'],
    ['A4 · Status total', '126,500.27', '126,500.25', '0.02'],
  ]);
  const large = read(sample.replace('74000.00', '999999999999999999.99'));
  assert.equal(large.view.sheets[2].rows[5][2], '1,000,000,000,000,105,500.54');
});

test('reject incomplete schemas, ambiguous accounts and malformed or executable cell text', () => {
  for (const text of [heading, heading.replace('MainAccountCode', 'SubAccountCode') + '\n' + first,
    sample + first, sample.replace('2024,2026', '2026,2024'), sample.replace(',,,X', ',2025,,X'),
    sample.replace('999', '-9'), sample.replace('0142,000', '0142'), sample.replace('0142', '01420')])
    assert.throws(() => read(text));
  for (const invalid of ['', 'NaN', '1e10', '123.001', '=1+2', '"123', '1'.repeat(22), '-0.4x'])
    assert.throws(() => read(sample.replace('74000.00', invalid)), /amount/);
});

test('bound byte, row and field work before constructing tables', () => {
  assert.throws(() => read(' '.repeat(8 * 1024 * 1024 + 1)), /MiB/);
  assert.throws(() => read(heading + '\n'.repeat(20002)), /Too many/);
  assert.throws(() => read(heading + '\n' + ','.repeat(2049)), /too long/);
});
