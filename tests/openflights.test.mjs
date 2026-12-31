import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import meta from '../src/formats/openflights/meta.ts';
import open from '../src/formats/openflights/open.ts';

const sample = readFileSync(new URL('../samples/openflights/island-hops.csv', import.meta.url));
const header = sample.toString().trim().split(/\r?\n/)[0];
const sniff = bytes => meta[0].sniff(bytes, 'untitled');
const read = bytes => open('openflights', { bytes });
const flights = body => read(Buffer.from(header + '\r\n' + body));
const fields = card => Object.fromEntries(card.lines);

test('recognize the field order without claiming generic CSV or relying on a filename', () => {
  assert.ok(sniff(sample));
  assert.ok(sniff(Buffer.from(header.split(',').map(x => '"' + x + '"').join(','))));
  assert.ok(!sniff(Buffer.from('Date,From,To,Flight_Number,Airline\n2031,HNL,OGG,1,Kite')));
  assert.ok(!sniff(Buffer.from(header.replace('From,To', 'To,From'))));
  assert.throws(() => read(Buffer.from('Date,From,To\n2031,HNL,OGG')), /columns/);
  assert.throws(() => flights(''), /No flights/);
});

test('render both legs, decode seat and cabin, and sum flight time with a carry', () => {
  const { view, also, facts } = read(sample);
  assert.equal(view.kind, 'cards');
  assert.deepEqual(view.cards.map(c => c.title), ['HNL → OGG', 'OGG → HNL']);
  const [out, back] = view.cards.map(fields);
  assert.equal(out.Departure, '2032-03-04 08:15');
  assert.equal(out.Journey, '44 min · 101 mi');
  assert.equal(out.Seat, '5A · Window · Economy');
  assert.equal(back.Seat, '3C · Aisle · Premium economy');
  assert.equal(back.Note, 'Return via the "reef" loop.');
  assert.equal(facts.Flights, 2);
  const [trips, records] = also[0].view.sheets;
  assert.deepEqual(trips.rows[1], ['21', 2, 202, '1h 32m']);
  assert.equal(records.rows[1][14], 'Morning hop, then the coastal trail.');
  assert.equal(records.rows[1].length, 19);
});

test('keep local clocks, year precision, quoted line breaks and airport IDs', () => {
  const body = '02/29/2032 22:04:03,HNL,OGG\r\n01.03.2032,OGG,HNL\r\n' +
    ['2033', '', '', '', '', '', '', '', '', '', '', '', '', '', '"Café, west\r\nwing"', '45', '67'].join(',');
  const { view, also } = read(Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(header + '\r\n' + body)]));
  assert.deepEqual(view.cards.map(c => fields(c).Departure), ['2032-02-29 22:04:03', '2032-03-01', '2033']);
  assert.equal(view.cards[2].title, 'Airport ID 45 → Airport ID 67');
  assert.equal(fields(view.cards[2]).Note, 'Café, west\r\nwing');
  assert.equal(also[0].view.sheets.length, 1);
});

test('separate trips and suppress incomplete totals while preserving the records', () => {
  const leg = (id, date, miles, time) => [date, 'HNL', 'OGG', '', '', miles, time, '', '', '', '', '', '', id].join(',');
  const { facts, also } = flights([
    leg('07', '2032', 10, '01:00'), leg('7', '2032', 50, '01:60'), leg('07', '2031-02-29', 20, '00:22'),
    leg('8', '2032', '', '00:27'), leg('8', '2033', 20, '01:00'),
  ].join('\n'));
  assert.equal(facts['Skipped records'], 1);
  assert.equal(facts['Flights with invalid distance or duration'], 1);
  const [trips, records] = also[0].view.sheets;
  assert.deepEqual(trips.rows.slice(1), [['07', 1, null, null], ['7', 1, 50, null], ['8', 2, null, '1h 27m']]);
  assert.equal(records.rows.length, 6);
});

test('reject damaged data, invalid clocks and excessive input', () => {
  for (const body of ['2032-01-01 24:01,HNL,OGG', '2032,HNL,', '2032-04-31,HNL,OGG']) assert.throws(() => flights(body), /No flights/);
  assert.throws(() => flights('2032,HNL,OGG,"truncated\n2033,HNL,OGG'), /record/);
  assert.throws(() => flights('2032,HNL,OGG,' + ','.repeat(20)), /record|columns/);
  assert.throws(() => flights('2032,HNL,OGG,' + 'x'.repeat(16385)), /too long/);
  assert.throws(() => flights('2032,HNL,OGG\n'.repeat(10001)), /10,000/);
  assert.throws(() => flights(' '.repeat(4 * 1024 * 1024)), /MiB/);
  assert.throws(() => read(Buffer.concat([sample, Buffer.from([255])])), TypeError);
});
