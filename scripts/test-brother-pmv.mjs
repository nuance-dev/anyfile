// Run with node scripts/test-brother-pmv.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/brother-pmv/meta.ts';
import open from '../src/formats/brother-pmv/open.ts';

const vine = readFileSync(new URL('../samples/brother-pmv/vine.pmv', import.meta.url));
const read = bytes => open('brother-pmv', { bytes });
const [hit] = detect([{ family: 'brother-pmv', meta: meta[0] }], 'unnamed', vine);
assert.equal(hit.meta.id, 'brother-pmv');
const sample = read(vine);
assert.equal(sample.view.kind, 'image');
assert.equal(sample.facts.Size, '32 × 6 mm');
assert.equal(sample.facts.Stitches, '73');

// The second block reverses the feed by one step and crosses the centre line.
const blocks = Buffer.from([2, 0, 4, 0, 0, 0, 4, 2, 1, 0, 2, 0, 63, 29, 0, 0, 0, 1]);
const file = Buffer.concat([vine.subarray(0, 100), blocks]);
const path = read(file).also.find(a => a.name === 'Needle path').view;
assert.match(path.boards[0].svg, /M0 5L10 0L7\.5 12\.5"/);

for (let end = 0; end < file.length; end++) assert.throws(() => read(file.subarray(0, end)));
for (const [index, value] of [[0, 0], [100, 255], [102, 3], [104, 64], [105, 32], [117, 0]]) {
  const bad = Buffer.from(file);
  bad[index] = value;
  assert.throws(() => read(bad));
}
assert.throws(() => read(Buffer.concat([file.subarray(0, 100), ...Array(2049).fill(blocks.subarray(0, 8)), blocks.subarray(-4)])));
