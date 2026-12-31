import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import raven from '../src/formats/raven-selections/meta.ts';
import tables from '../src/formats/tables-text/meta.ts';
import open from '../src/formats/raven-selections/open.ts';

const sample = readFileSync(new URL('../samples/raven-selections/pulses.selections.txt', import.meta.url), 'utf8');
const [heading, line] = sample.split('\n');
const read = text => open('raven-selections', { bytes: Buffer.from(text) });
const formats = [...raven, ...tables].map(meta => ({ family: meta.id, meta }));
const top = (name, text) => detect(formats, name, Buffer.from(text))[0]?.meta.id;

test('recognize the column signature without a filename and leave ordinary TSV alone', () => {
  assert.equal(top('unknown', sample), 'raven-selections');
  assert.equal(top('example.txt', '\ufeff' + sample.replaceAll('\n', '\r\n')), 'raven-selections');
  assert.equal(top('notes.tsv', 'Selection\tView\n1\tA\n2\tB\n'), 'tsv');
  assert.equal(raven[0].sniff(Buffer.from(heading.replace('High Freq (Hz)', 'High Freq (Hz)2'))), false);
  assert.throws(() => read(sample.replace('Hz', 'kHz')));
});

test('time and frequency boxes use common scales and match two channels of synthetic bursts', () => {
  const { view, also, facts } = read(sample);
  assert.equal(view.kind, 'doc');
  assert.equal(also[0].view.kind, 'table');
  const [header, ...rows] = also[0].view.sheets[0].rows;
  assert.deepEqual(header, heading.split('\t'));
  assert.deepEqual(facts, { Selections: 5, Channels: 2, Rows: 5, 'First start (s)': .25, 'Last end (s)': 2.25 });
  assert.match(view.html, /left:0\.00000%;width:12\.50000%;bottom:25\.00000%;height:25\.00000%/);
  assert.match(view.html, /Channel 2.*href="#row2".*left:6\.25000%;width:18\.75000%;bottom:75\.00000%;height:25\.00000%/s);

  const rate = 16000;
  const channels = [new Float32Array(36000), new Float32Array(36000)];
  for (const [ch, start, end, hz] of [[1, 4000, 8000, 1500], [2, 6000, 12000, 3500],
    [1, 16000, 24000, 2500], [2, 24000, 28000, 1000], [1, 30000, 36000, 3500]]) {
    for (let i = start; i < end; i++) channels[ch - 1][i] = Math.sin(2 * Math.PI * hz * (i + .5) / rate);
  }
  for (const [, , ch, start, end, low, high, peak] of rows) {
    const signal = channels[ch - 1], a = start * rate, b = end * rate;
    assert.equal(signal[a - 1], 0);
    assert.equal(signal[b] ?? 0, 0);
    let halfCycles = 1;
    for (let i = a + 1; i < b; i++) if (signal[i] * signal[i - 1] < 0) halfCycles++;
    const frequency = halfCycles * rate / (2 * (b - a));
    assert.deepEqual([low, Number(peak), high], [frequency - 500, frequency, frequency + 500]);
  }
});

test('retain repeated views, Unicode, empty fields and inert markup without duplicating the box', () => {
  const tag = 'Δ <img src=x> & "test"';
  const second = line.replace('Spectrogram 1', 'Waveform 1').replace('1500\t', '\t');
  const { view, also, facts } = read('\ufeff' + [heading, line.replace('Low pulse', tag), second].join('\r'));
  assert.equal(facts.Selections, 1);
  assert.equal(facts.Rows, 2);
  assert.equal(view.html.match(/<a href=/g).length, 1);
  assert.match(view.html, /Δ &lt;img src=x&gt; &amp; &quot;test&quot;/);
  assert.doesNotMatch(view.html, /<img/);
  const rows = also[0].view.sheets[0].rows;
  assert.equal(rows[1].at(-1), tag);
  assert.equal(rows[2][1], 'Waveform 1');
  assert.equal(rows[2][7], '');
});

test('large selections and zero spans retain the complete table without a misleading plot', () => {
  const many = Array.from({ length: 1501 }, (_, i) => line.replace(/^1/, String(i + 1)));
  const { view, facts } = read([heading, ...many].join('\n'));
  assert.equal(view.kind, 'table');
  assert.equal(view.sheets[0].rows.length, 1502);
  assert.ok(facts.Note);
  assert.equal(read(heading + '\n' + line.replace('0.500', '0.250')).view.kind, 'table');
});

test('reject invalid dimensions, encodings, reversed ranges and non-finite measurements', () => {
  for (const [i, value] of [[0, '0'], [1, ''], [2, '1.5'], [2, '1e20'], [3, '-1'], [3, ''], [3, 'NaN'], [3, '1e-999'],
    [4, '0.1'], [4, 'Infinity'], [5, '2100'], [6, '1e999'], [6, '0xff']]) {
    const cells = line.split('\t'); cells[i] = value;
    assert.throws(() => read(heading + '\n' + cells.join('\t')));
  }
  for (const text of [heading, heading + '\n', sample + '\n', sample + line + '\t', sample + '\0',
    sample + line + 'x'.repeat(65536), sample + '\n'.repeat(110000), heading + '\textra'.repeat(150) + '\n' + line]) assert.throws(() => read(text));
  assert.throws(() => read(Buffer.concat([Buffer.from(sample), Buffer.of(255)])));
  assert.throws(() => open('raven-selections', { bytes: new Uint8Array(16 * 1024 * 1024 + 1) }), /too large/);
});
