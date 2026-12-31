import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import meta from '../src/formats/skylist/meta.ts';
import open from '../src/formats/skylist/open.ts';

const sample = readFileSync(new URL('../samples/skylist/winter.skylist', import.meta.url), 'utf8');
const header = 'SkySafariObservingListVersion=3.0\n';
const entry = fields => 'SkyObject=BeginObject\nObjectID=2,0,123\nCommonName=Delta\n' + fields + '\nEndObject=SkyObject\n';
const read = text => open('skylist', { bytes: Buffer.from(text) });
const sniff = text => meta[0].sniff(Buffer.from(text), 'unknown');

test('detect the v3 signature without a filename and accept all documented line endings', () => {
  for (const ending of ['\n', '\r\n', '\r']) {
    const text = '\ufeff' + sample.replaceAll('\n', ending);
    assert.ok(sniff(text));
    assert.equal(read(text).view.cards.length, 3);
  }
  for (const other of [header, entry(''), sample.replace('3.0', '3.01'), 'x=' + sample, header + 'SkyObject=BeginObjectExtra\n'])
    assert.equal(sniff(other), false);
});

test('preserve names, catalog aliases, note breaks and date precision in list order', () => {
  const { view, also, facts } = read(sample);
  assert.equal(view.kind, 'cards');
  assert.deepEqual(view.cards.map(c => c.title), ['Pleiades', 'Alpha UMi', 'Mars']);
  const notes = 'Six stars visible by eye.\nMagnification = 12×. A chain of faint pairs extends to the east.';
  assert.deepEqual(Object.fromEntries(view.cards[0].lines), {
    Type: 'Deep sky', Observed: '2025-01-01 03:00:00', Notes: notes,
    Catalog: 'M 45 · Mel 22', 'Other names': 'Seven Sisters', 'Julian date': '2460676.625000',
  });
  assert.equal(facts['With observation date'], 2);
  const { rows } = also[0].view.sheets[0];
  assert.equal(also[0].view.kind, 'table');
  assert.deepEqual(rows[1].slice(4), ['2460676.625000', notes, 'Seven Sisters', '4,-1,-1']);
  assert.deepEqual(rows[2].slice(0, 5), ['Alpha UMi', 'Star', 'Alpha UMi · HIP 11767', null, null]);
  assert.deepEqual(rows[3].slice(0, 4), ['Mars', 'Solar system', null, '2025-01-01 04:30:00']);
});

test('retain repeat visits, distinguish Julian noon and midnight, report unknown fields', () => {
  const { view, facts } = read(header + entry('DateObserved=2451545\nExtra=1') + entry('DateObserved=2451545.5\nComment=a=b'));
  const [first, second] = view.cards.map(card => Object.fromEntries(card.lines));
  assert.equal(first.Observed, '2000-01-01 12:00:00');
  assert.equal(second.Observed, '2000-01-02 00:00:00');
  assert.equal(second['Object ID'], '2,0,123');
  assert.equal(second.Notes, 'a=b');
  assert.equal(facts['Unrecognized fields omitted'], 1);
});

test('reject damaged objects, duplicate fields and invalid dates', () => {
  for (const text of [header, header + 'EndObject=SkyObject', sample.slice(0, -2), sample.replace('3.0', '3.00'),
    header + entry('').replace('CommonName=Delta', ''), header + entry('').replace('2,0,123', '2,0'),
    header + entry('SkyObject=BeginObject'), header + entry('ObjectID=4,1,2'), header + entry('Comment=bad\0'),
    header + entry('DateObserved=1\nDateObserved=2'), header + entry('DateObserved=Infinity'), header + entry('DateObserved=123x')])
    assert.throws(() => read(text), /SkySafari/);
});

test('enforce input, line, cumulative object and target limits', () => {
  assert.throws(() => read(' '.repeat(8 * 1024 * 1024 + 1)), /8 MiB/);
  assert.throws(() => read(header + entry('Comment=' + 'x'.repeat(16384))), /line limit/);
  assert.throws(() => read(header + entry('Comment=some notes\n'.repeat(1000))), /object is too large/);
  assert.throws(() => read(header + entry('').repeat(20001)), /Too many/);
});
