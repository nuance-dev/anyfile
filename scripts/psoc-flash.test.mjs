import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/psoc-flash/meta.ts';
import open from '../src/formats/psoc-flash/open.ts';

const family = meta.map(meta => ({ meta, family: 'psoc-flash' }));
const sample = name => readFileSync(new URL('../samples/psoc-flash/' + name, import.meta.url), 'utf8');
const read = (id, text) => open(id, { bytes: Buffer.from(text) });
const ramps = sample('ramps.cyacd'), levels = sample('levels.cyacd2');
const header = levels.split('\r')[0] + '\n';

test('signatures work without names and leave Intel HEX alone', () => {
  const find = text => detect(family, '', Buffer.from(text))[0]?.meta.id;
  assert.equal(find(ramps), 'cyacd');
  assert.equal(find(levels), 'cyacd2');
  assert.equal(find(':00000001FF\n'), undefined);
});

test('CYACD keeps arrays and big-endian rows separate and checks each record', () => {
  const { facts, view } = read('cyacd', ramps);
  assert.equal(facts['Silicon ID'], '0x1234ABCD');
  assert.equal(facts.Bytes, 256);
  assert.match(view.text, /Array 0.*Row 258.*\n\+0000 .*RAMP \/ UP/);
  assert.match(view.text, /Array 1.*Row 9.*\n\+0000 .*RAMP \/ DOWN/);
  assert.throws(() => read('cyacd', ramps.replace('5241', '5242')), /checksum/);
  assert.throws(() => read('cyacd', ramps.replace('008052', '008152')), /length/);
});

test('CYACD2 reads little-endian fields and preserves sparse address ranges', () => {
  const { facts, view, also } = read('cyacd2', levels);
  assert.equal(facts['Silicon ID'], '0x89ABCDEF');
  assert.equal(facts['Product ID'], '0x10203040');
  assert.equal(facts.Bytes, 112);
  assert.equal(facts['Verification start, length'], '0x08001000,0x120');
  assert.match(view.text, /^08001000 .*LEVELS \/ LOW/m);
  assert.match(view.text, /^08001110   F0 F1 F2 .* FE FF/m);
  assert.doesNotMatch(view.text, /^08001050/m);
  assert.equal(also[0].view.text, levels);
  assert.match(read('cyacd2', header + ':ffffffff41').view.text, /^FFFFFFFF   41 +A$/m);
});

test('rejects invalid rows, address wrap and excessive input', () => {
  for (const bad of ['', ':00000000', ':000000001', ':00000000zz', ':ffffffff4142', '@EIV:1\n:0000000041'])
    assert.throws(() => read('cyacd2', header + bad));
  assert.throws(() => read('cyacd2', header + ':0000000041\n'.repeat(65537)), /Too many/);
  assert.throws(() => read('cyacd2', header + ':' + '00'.repeat(65542)), /hex record/);
  assert.throws(() => open('cyacd2', { bytes: new Uint8Array(16 * 1024 * 1024 + 1) }), /too large/);
});
