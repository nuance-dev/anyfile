import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import test from 'node:test';
import { Xml } from '../src/core/bytes.ts';
import { detect } from '../src/core/detect.ts';
import open from '../src/formats/dtxmania/open.ts';

const all = [];
for (const family of readdirSync('src/formats')) {
  if (!existsSync('src/formats/' + family + '/meta.ts')) continue;
  for (const meta of (await import('../src/formats/' + family + '/meta.ts')).default) all.push({ family, meta });
}
const sample = readFileSync('samples/dtxmania/alternating.dtx');
const read = bytes => open('dtxmania', { bytes: Buffer.from(bytes), sibling: () => assert.fail('Unexpected file access') });
const rows = result => result.also[0].view.sheets[0].rows.slice(1);
const top = (name, bytes) => detect(all, name, bytes.subarray(0, 65536))[0]?.meta.id;

test('the full registry distinguishes renamed DTXMania charts, BMS, LaTeX and Fiberworks', () => {
  for (const name of ['exercise.dtx', 'no-extension', 'unknown.bin']) assert.equal(top(name, sample), 'dtxmania');
  for (const [path, expected] of [
    ['tex/booktabs.dtx', 'dtx'], ['embroidery-craft/coverlet.dtx', 'fiberworks'], ['game-things/paper-lanterns.bme', 'bms'],
  ]) {
    const bytes = readFileSync('samples/' + path);
    assert.equal(top(path, bytes), expected);
    assert.throws(() => read(bytes));
  }
  const ambiguous = Buffer.from('#TITLE Chart\n#BPM 124\n#00111:0200');
  assert.notEqual(top('unnamed', ambiguous), 'dtxmania');
  assert.throws(() => read(ambiguous));
});

test('the exercise has 39 visible notes, simultaneous strikes and a four-hit tom fill', () => {
  const result = read(sample), sheet = Xml.parse(result.page(0).svg);
  assert.equal(result.view.kind, 'pages');
  assert.equal(result.view.count, 1);
  assert.equal(sheet.all('title').length, 39);
  assert.equal(sheet.all('circle').length, 19);
  assert.equal(result.facts.Hits, 39);
  assert.equal(result.facts['Drum lanes'], 5);
  assert.deepEqual(rows(result).slice(0, 2), [
    ['001', '0/8', 'Closed hi-hat', '11', '01'], ['001', '0/4', 'Kick', '13', '03'],
  ]);
  assert.deepEqual(rows(result).filter(row => row[2] === 'High tom').map(row => row[1]), ['4/8', '5/8', '6/8', '7/8']);
  assert.throws(() => result.page(1));
});

test('nonbinary subdivisions align across rows, retaining WAV keys and escaping text', () => {
  const result = read('\ufeff#title: <script>&\r\n#dlevel 4\r\n#00713 00000000az00 ; kick\r\n#00712: 00 01 02\r\n#00701: 01\r\n#00702: 0.75');
  const svg = result.page(0).svg;
  assert.match(svg, /&lt;script&gt;&amp;/);
  assert.doesNotMatch(svg, /<script|NaN|Infinity/);
  assert.match(result.facts.Timing, /Equal-width/);
  assert.ok(result.facts.Omitted);
  assert.deepEqual(rows(result), [
    ['007', '1/3', 'Snare', '12', '01'], ['007', '2/3', 'Snare', '12', '02'], ['007', '4/6', 'Kick', '13', 'AZ'],
  ]);
  const notes = Xml.parse(svg).all('g').filter(g => g.one('title'));
  assert.deepEqual(notes.map(g => g.attr.transform), ['translate(410 14)', 'translate(666 14)', 'translate(666 41)']);
});

test('XG lanes keep separate pedals, cymbals and drums, including after a silent bar', () => {
  const channels = [...'123456789ABC'].map(digit => '1' + digit);
  const chart = '; Created by DTXCreator\n' + channels.map(id => '#000' + id + ':01').join('\n') + '\n#0021C:05';
  const result = read(chart);
  assert.equal(result.facts['Drum lanes'], 12);
  assert.equal(result.view.count, 2);
  assert.match(result.page(0).svg, /Bar 001/);
  assert.match(result.page(1).svg, /Bar 002/);
  assert.deepEqual(rows(result).at(-1), ['002', '0/1', 'Left kick', '1C', '05']);
  assert.deepEqual(rows(result).slice(0, 12).map(row => row[2]), [
    'Left crash', 'Right crash', 'Ride', 'Open hi-hat', 'Closed hi-hat', 'Snare',
    'High tom', 'Low tom', 'Floor tom', 'Hi-hat pedal', 'Left kick', 'Kick',
  ]);
});

test('reject header-only, empty, damaged, conditional and over-budget inputs', () => {
  for (const body of ['', '#00111:0000', '#00111:00A', '#00112:00!1', '#00111:', '#00001:01', '#IF 1\n#00112:01',
    '#00112:01\0', '#00112:01\n#00013:1', '#00111:' + '00'.repeat(4096), '\n'.repeat(33000) + '#00112:01',
    ('#00111:' + '01'.repeat(4001) + '\n').repeat(10), ' '.repeat(2097152) + '#00112:01']) {
    assert.throws(() => read('#DLEVEL: 10\n' + body));
  }
});

test('Shift JIS titles survive decoding without resolving sample directives', () => {
  const chart = Buffer.concat([Buffer.from('#TITLE: '), Buffer.from([0x82, 0xa0]), Buffer.from('\r#DLEVEL: 1\r#WAVZZ: ignored.wav\r#00112:ZZ')]);
  assert.equal(read(chart).facts.Title, 'あ');
  assert.equal(rows(read(chart))[0][4], 'ZZ');
});
