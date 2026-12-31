import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/exmaralda/meta.ts';
import open from '../src/formats/exmaralda/open.ts';

const sample = name => readFileSync(new URL(`../samples/exmaralda/${name}.exb`, import.meta.url), 'utf8');
const lantern = sample('lantern'), tide = sample('tide');
const read = xml => open('exmaralda', { bytes: Buffer.from(xml), sibling: () => assert.fail('Unexpected file access') });
const sniff = xml => meta[0].sniff(Buffer.from(xml), 'untitled');

test('recognizes the EXB root without claiming other XML transcripts', () => {
  assert.ok(sniff(lantern));
  assert.ok(sniff(Buffer.from('\ufeff' + tide, 'utf16le')));
  assert.ok(sniff('<!-- lead -->\n<!DOCTYPE basic-transcription SYSTEM "basic-transcription.dtd">\n<basic-transcription>'));
  for (const xml of ['<segmented-transcription/>', '<basic-transcription-copy>', '<!-- <basic-transcription> -->', '<other>' + tide + '</other>']) {
    assert.equal(sniff(xml), false);
    assert.throws(() => read(xml));
  }
  assert.throws(() => read('<basic-transcription><basic-body><common-timeline/></basic-body></basic-transcription>'), /event text/);
});

test('aligns speakers, overlapping events and descriptions on the same boundaries', () => {
  const { view, facts, also } = read(lantern);
  assert.equal(view.kind, 'doc');
  assert.equal(facts.Events, 7);
  assert.equal(facts.Tiers, 3);
  assert.match(view.html, /rowspan="2"[^>]*>Tilt it toward the wall\./);
  assert.match(view.html, /1\.25 s.*rowspan="2"[^>]*>Like this\?.*rowspan="3"[^>]*>Turns the paper shade/);
  const rows = also[0].view.sheets[0].rows;
  assert.deepEqual(rows[2], ['T1', 'T3', 1.25, 2.8, 'Helper', 'TIE1', 'v', 't', 'Like this?']);
  assert.deepEqual(rows.map(r => r[2]).slice(1), [0, 1.25, 1.25, 2.8, 4.15, 5.6, 5.6]);
});

test('preserves nonsequential IDs, untimed boundaries and interpolated point types', () => {
  const { view, facts, also } = read(tide);
  assert.equal(facts['Timed points'], 2);
  assert.match(view.html, /Guía.*rowspan="2"[^>]*>At low tide the path appears\..*T11.*aparece el camino\./);
  const [events, timeline] = also[0].view.sheets;
  assert.deepEqual(events.rows[1], ['T9', 'T11', 12.125, null, 'Guía', 'TIE0', 'es', 't', 'Con la marea baja, ']);
  assert.deepEqual(timeline.rows.slice(1), [['T9', 12.125, ''], ['T11', null, ''], ['T10', 15.75, '']]);
  const interpolated = read(tide.replace('id="T11"', 'id="T11" time="14.2" type="intp"'));
  assert.match(interpolated.view.html, /≈14\.2 s/);
  assert.deepEqual(interpolated.also[0].view.sheets[1].rows[2], ['T11', 14.2, 'intp']);
});

test('escapes markup, omits metadata and never follows media or event links', () => {
  const xml = tide.replace('url=""', 'url="https://example.invalid/skip.wav"')
    .replace('Guía', '&lt;img&gt;').replace('At low tide the path appears.',
      '<ud-information attribute-name="note">private</ud-information><![CDATA[<b>tide</b>]]> &amp; sun')
    .replace('<event ', '<event url="file:///skip" ');
  const { view } = read(xml);
  assert.match(view.html, /&lt;img&gt;.*&lt;b&gt;tide&lt;\/b&gt; &amp; sun/);
  assert.doesNotMatch(view.html, /<img|<b>|private|skip|href=/);
  assert.throws(() => read('<!DOCTYPE basic-transcription [<!ENTITY x "x">]>' + xml));
  assert.equal(read(xml.replace('speaker="SPK0"', 'speaker="unknown"')).facts['Unresolved speaker IDs (tiers)'], 1);
});

test('preserves every event in a table for sparse or overlapping tiers', () => {
  const overlap = read(tide.replace('end="T11"', 'end="T10"'));
  assert.equal(overlap.view.kind, 'table');
  assert.equal(overlap.view.sheets[0].rows.length, 4);
  const points = Array.from({ length: 2100 }, (_, i) => `<tli id="Z${i}"/>`).join('');
  const sparse = read(tide.replace('</common-timeline>', points + '</common-timeline>'));
  assert.equal(sparse.view.kind, 'table');
  assert.equal(sparse.view.sheets[1].rows.length, 2104);
});

test('rejects duplicate IDs, invalid intervals, bad clocks and oversized input', () => {
  assert.throws(() => read(tide.replace('id="T11"', 'id="T9"')), /duplicate/);
  for (const end of ['missing', 'T9']) assert.throws(() => read(tide.replace('end="T11"', `end="${end}"`)), /interval/);
  for (const t of ['-1', '4', 'NaN', '1e900', '0x20', '7'.repeat(50000) + 'x'])
    assert.throws(() => read(tide.replace('15.75', t)), /time/);
  assert.throws(() => read(' '.repeat((8 << 20) + 1)), /8 MiB/);
  assert.throws(() => read('<x/>'.repeat(240001)), /elements/);
  assert.throws(() => read(tide.replace('Guía', 'x'.repeat(129))), /label/);
  assert.throws(() => read(tide.replace('</tier>', '<event start="T9" end="T11">x</event>'.repeat(50001) + '</tier>')), /Too many EXMARaLDA events/);
});
