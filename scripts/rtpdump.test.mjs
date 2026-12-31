import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import open from '../src/formats/rtpdump/open.ts';

const sample = name => readFileSync(new URL('../samples/rtpdump/' + name, import.meta.url));
const reports = sample('reports.rtpdump'), partial = sample('partial.rtp');
const read = bytes => open('rtpdump', { bytes });
const start = reports.indexOf(10) + 17;

test('RTP sequence rollover and compound RTCP reception reports', () => {
  const { view, facts } = read(reports);
  const [packets, reception] = view.sheets;
  assert.equal(facts.Records, 6);
  assert.equal(facts.Packets, 8);
  assert.deepEqual(packets.rows[1], [0, 'RTP', '0x11223344', 65534, 0, 96, true, 16, 28, 28]);
  assert.deepEqual(packets.rows.slice(1, 5).map(r => r[3]), [65534, 65535, 0, 1]);
  assert.deepEqual(packets.rows.slice(5).map(r => r[1]), ['Sender report', 'Source description', 'Receiver report', 'Source description']);
  assert.deepEqual(reception.rows[1], [375, '0x55667788', '0x11223344', 0, 0, 65537, 3]);
  assert.doesNotMatch(JSON.stringify({ view, facts }), /192\.0\.2\.1|demo/);
  const changed = Buffer.from(reports);
  changed.writeUInt32BE(0x40fffffe, reports.length - 36);
  assert.deepEqual(read(changed).view.sheets[1].rows[1].slice(3, 5), [25, -2]);
});

test('CSRC, extension, padding and header-only packets', () => {
  const { view, facts } = read(partial);
  assert.equal(facts['Partial RTP packets'], 2);
  assert.deepEqual(view.sheets[0].rows.slice(1).map(r => r.slice(7)), [[8, 36, 36], [8, 12, 20], [null, 12, 24]]);
});

test('reject damaged framing, invalid padding and out-of-bounds reports', () => {
  assert.throws(() => read(reports.subarray(0, -1)), /record length/);
  for (const [offset, value, error] of [
    [start + 1, 0, /record length/], [start + 3, 1, /RTP packet/],
    [start + 8 + 18, 255, /RTP header/], [start + 43, 0, /padding/],
  ]) {
    const bytes = Buffer.from(partial);
    bytes[offset] = value;
    assert.throws(() => read(bytes), error);
  }
  const bytes = Buffer.from(reports);
  bytes[bytes.length - 48] = 0x9f;
  assert.throws(() => read(bytes), /RTCP report/);
});
