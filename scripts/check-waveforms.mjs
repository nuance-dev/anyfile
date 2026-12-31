// node --test scripts/check-waveforms.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/biosignals/meta.ts';
import open from '../src/formats/biosignals/open.ts';

const formats = meta.map(meta => ({ meta, family: 'biosignals' }));
const ecg = 'steps-360.ecg', edf = 'two-rates.edf';
async function read(name, change = () => {}) {
  const bytes = readFileSync(new URL('../samples/biosignals/' + name, import.meta.url));
  change(bytes);
  const id = name === ecg ? 'ishne' : 'edf';
  assert.equal(detect(formats, name, bytes)[0]?.meta.id, id);
  const { view, facts } = await open(id, { name, ext: name.split('.').pop(), bytes });
  assert.equal(view.kind, 'signal');
  return { channels: view.channels, facts };
}

test('ISHNE preserves all 13 frames at 360 Hz and each lead’s nV per count', async () => {
  const { channels, facts } = await read(ecg);
  assert.deepEqual(channels, [
    { name: 'I', unit: 'mV', rate: 360, data: Float32Array.of(0, .125, .25, .5, 1, .5, .25, 0, -.125, -.25, -.5, -1, .75) },
    { name: 'II', unit: 'mV', rate: 360, data: Float32Array.of(1, 0, -1, 0, .5, 0, -.5, 0, .25, 0, -.25, 0, -.75) },
  ]);
  assert.equal(facts.Shown, undefined);
});

test('ISHNE accepts only complete frames outside the header and comment', async () => {
  const { channels } = await read(ecg, b => b.writeInt32LE(14, 14));
  assert.deepEqual(channels.map(c => c.data.length), [13, 13]);
  for (const offset of [512, 522, 999999]) await assert.rejects(read(ecg, b => b.writeInt32LE(offset, 22)), /damaged/);
  await assert.rejects(read(ecg, b => b.writeInt16LE(0, 272)), /damaged/);
});

test('EDF uses per-channel timing, offset and negative gain across half-second records', async () => {
  const { channels, facts } = await read(edf);
  assert.deepEqual(channels, [
    { name: 'ECG I', unit: 'mV', rate: 8, data: Float32Array.of(-1, 0, 1, 3, 2, .5, -.5, 0) },
    { name: 'ECG II', unit: 'µV', rate: 4, data: Float32Array.of(500, 0, -500, 250) },
  ]);
  assert.equal(facts.Length, '1 s');
  const unknown = await read(edf, b => b.write('-1      ', 236));
  assert.deepEqual(unknown.channels, channels);
});

test('EDF rejects non-integral record layout and invalid sample timing', async () => {
  for (const [offset, value] of [[184, '768.5'], [236, '1.5'], [244, '0.5junk'], [244, '1e999'], [244, '1e-320'], [688, '1.5'], [688, '99999999']]) {
    await assert.rejects(read(edf, b => b.write(value.padEnd(8), offset)), /damaged/, value);
  }
});

test('Invalid calibration leaves raw counts on just the affected channel', async () => {
  for (const [name, change, first, otherUnit] of [
    [ecg, b => b.writeInt16LE(0, 206), [0, 25], 'mV'],
    [edf, b => b.write('-150    ', 512), [-150, -50], 'µV'],
    [edf, b => b.write('        ', 464), [-150, -50], 'µV'],
    [edf, b => b.write('1e90    ', 480), [-150, -50], 'µV'],
  ]) {
    const { channels: [a, b], facts } = await read(name, change);
    assert.equal(a.unit, 'counts');
    assert.deepEqual([...a.data.slice(0, 2)], first);
    assert.equal(b.unit, otherUnit);
    assert.match(facts.Note, /counts/);
  }
});

test('EDF+D keeps a one-sample gap between records on the 4 Hz clock', async () => {
  const { channels, facts } = await read(edf, b => {
    // Reuse each 12-byte record as two voltage samples and eight bytes of annotations.
    b.write('EDF+D', 192);
    b.write('EDF Annotations ', 272);
    b.write('        ', 456);
    b.write('-32768  ', 504);
    b.write('32767   ', 520);
    b.write('2       4       ', 688);
    b.write('+0\x14\x14\0\0\0\0', 772);
    b.write('+0.75\x14\x14\0', 784);
  });
  assert.deepEqual(channels, [{ name: 'ECG I', unit: 'mV', rate: 4, data: Float32Array.of(-1, 0, NaN, 2, .5) }]);
  assert.equal(facts.Length, '1.25 s');
});
