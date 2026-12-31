// node --test scripts/audio-common.test.mjs
// Original nonmusical PCM impulses and ramps (MIT). See samples/audio-common/SOURCES.md for the FLAC.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/audio-common/meta.ts';
import open from '../src/formats/audio-common/open.ts';
import { pcm } from '../src/formats/audio-common/simple.ts';
import { wav as playback } from '../src/views/audio-peaks.ts';

const family = meta.map(meta => ({ meta, family: 'audio-common' }));
async function read(bytes, id = 'wav') {
  const [hit] = detect(family, 'signal', bytes);
  assert.equal(hit.meta.id, id);
  const out = await open(hit.meta.id, { name: 'signal', ext: '', bytes });
  assert.equal(out.view.kind, 'audio');
  return out;
}

// Build RIFF independently of the code under test, including any odd-byte pad.
function wave(rate, ch, bits, data, tag = 1, block = ch * bits / 8) {
  const b = Buffer.alloc(44 + data.length + (data.length & 1));
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(tag, 20); b.writeUInt16LE(ch, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * block, 28);
  b.writeUInt16LE(block, 32); b.writeUInt16LE(bits, 34); b.write('data', 36);
  b.writeUInt32LE(data.length, 40); b.set(data, 44);
  return new Uint8Array(b);
}

test('24-bit stereo keeps interleaved extrema and discards an incomplete final frame', async () => {
  const frames = [0, 0, 128, 255, 255, 127, 1, 0, 0, 255, 255, 255];
  const { view, facts } = await read(wave(96000, 2, 24, [...frames, 9, 8, 7]));
  assert.equal(facts.Sound, 'Stereo, 96 kHz, 24 bit');
  assert.equal(view.blob.type, 'audio/wav');
  assert.deepEqual(view.blob.data, wave(96000, 2, 24, frames));
});

test('odd unsigned 8-bit mono data retains a RIFF pad outside the sample count', async () => {
  const b = wave(8000, 1, 8, [0, 128, 255]);
  assert.deepEqual((await read(b)).view.blob.data, b);
});

test('low-rate PCM interpolates each channel independently', async () => {
  const { view, facts } = await read(wave(4000, 2, 8, [0, 192, 128, 64]));
  assert.equal(facts.Sound, 'Stereo, 4 kHz, 8 bit');
  assert.equal(view.rate, 8000);
  assert.deepEqual(view.channels.map(c => [...c]), [[-1, -.5, 0, 0], [.5, 0, -.5, -.5]]);
});

test('high-rate averaging includes a partial last group, even for one frame', async () => {
  const { view } = await read(wave(384000, 1, 16, [0, 128, 0, 0, 0, 64]));
  assert.equal(view.rate, 192000);
  assert.deepEqual([...view.channels[0]], [-.5, .5]);
  const single = await read(wave(384000, 1, 16, [0, 64]));
  assert.deepEqual([...single.view.channels[0]], [.5]);
});

test('six channels keep their order across the PCM block boundary', async () => {
  const raw = new Uint8Array(65537 * 6).fill(128);
  raw.set([0, 32, 64, 96, 128, 160], 65536 * 6);
  const { view, facts } = await read(wave(4000, 6, 8, raw));
  assert.equal(facts.Sound, '5.1 surround, 4 kHz, 8 bit');
  assert.deepEqual(view.channels.map(c => c.at(-1)), [-1, -.75, -.5, -.25, 0, .25]);
  assert.deepEqual(view.channels.map(c => c.at(-3)), [-.5, -.375, -.25, -.125, 0, .125]);
});

test('64-bit float keeps headroom until 16-bit playback clips without wrapping', async () => {
  const raw = Buffer.alloc(32);
  [-1.5, 1.5, .5, -.5].forEach((x, i) => raw.writeDoubleLE(x, i * 8));
  const { view } = await read(wave(48000, 2, 64, raw, 3));
  assert.deepEqual(view.channels.map(c => [...c]), [[-1.5, .5], [1.5, -.5]]);
  const b = Buffer.from(playback(view.channels, view.rate));
  assert.deepEqual([44, 46, 48, 50].map(i => b.readInt16LE(i)), [-32767, 32767, 16383, -16383]);
});

test('PCM refuses impossible layouts before allocating or reading samples', async () => {
  const d = new Uint8Array(512);
  assert.throws(() => pcm(d, 48000, 257, 1), /not described/);
  for (const b of [wave(48000, 2, 16, d, 1, 2), wave(48000, 1, 24, d, 3),
    wave(48000, 1, 40, d), wave(0, 1, 8, d), wave(48000, 0, 8, d)]) {
    await assert.rejects(read(b), /not described/);
  }
  await assert.rejects(read(wave(1, 1, 8, new Uint8Array(12501))), /Damaged sound/);
});

const flac = new Uint8Array(readFileSync(new URL('../samples/audio-common/impulses.flac', import.meta.url)));
test('native FLAC passes the original encoded frame to the player unchanged', async () => {
  const { view, facts } = await read(flac.slice(), 'flac');
  assert.equal(facts.Sound, 'Stereo, 44.1 kHz, 16 bit');
  assert.equal(view.blob.type, 'audio/flac');
  assert.deepEqual(view.blob.data, flac);
});

test('FLAC rejects short STREAMINFO, missing audio and a false frame sync', async () => {
  const short = flac.slice(); short[4] = 128; short[7] = 14;
  await assert.rejects(read(short, 'flac'), /Damaged FLAC/);
  const frame = 42 + 4 + flac[45]; // STREAMINFO, then one short comment
  await assert.rejects(read(flac.slice(0, frame), 'flac'), /no sound/);
  await assert.rejects(read(flac.slice(0, frame + 6), 'flac'), /no sound/);
  const duplicate = new Uint8Array([...flac.slice(0, 42), ...flac.slice(4)]);
  await assert.rejects(read(duplicate, 'flac'), /Damaged FLAC/);
  const broken = flac.slice(); broken[frame] = 0;
  await assert.rejects(read(broken, 'flac'), /no sound/);
});
