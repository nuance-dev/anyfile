import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/mitsubishi-mit/meta.ts';
import open from '../src/formats/mitsubishi-mit/open.ts';

const sample = readFileSync(new URL('../samples/mitsubishi-mit/luna.mit', import.meta.url));
const registry = [{ family: 'mitsubishi-mit', meta: meta[0] }];
const read = bytes => open('mitsubishi-mit', { bytes });
const paths = result => result.also.find(v => v.name === 'Needle path').view.boards[0].svg;
assert.equal(detect(registry, 'LUNA.MIT', sample)[0].meta.id, 'mitsubishi-mit');
assert.deepEqual(detect(registry, 'unknown.bin', sample), []);
const moth = read(sample);
assert.equal(moth.view.kind, 'image');
assert.equal(moth.facts.Size, '58 × 37 mm');
assert.equal(moth.facts.Stitches, '2,888');
assert.equal(moth.facts.Jumps, '348');
assert.equal(moth.facts.Colours, '3, shades not in the file');
assert.equal(paths(moth).match(/<path /g).length, 4);

// Positions in tenths of a millimetre. A long horizontal jump is followed
// by a stitch in the same direction, then a thread change and reverse feed.
const line = Buffer.from([
  0x20, 0, 0x25, 0, 0x7f, 0, 0x21, 0, 0x23, 0x62, 0x40, 0,
  0xa1, 0x81, 0xbf, 0x3f, 0, 0,
]);
const drawing = paths(read(line));
assert.match(drawing, /d="M10 64L72 64" [^>]*stroke-dasharray/);
assert.match(drawing, /d="M0 64L10 64M74 64L80 60"/);
assert.match(drawing, /d="M78 62L16 0"/);
assert.equal(paths(read(Buffer.concat([line, Buffer.alloc(6)]))), drawing);

for (let i = 0; i < line.length; i++) assert.throws(() => read(line.subarray(0, i)));
for (const bytes of [
  [0x61, 1, 0x61, 1, 0, 0], // travel alone
  [0x20, 0, 0x61, 0, 0x21, 0, 0, 0], // isolated punctures
  [0x20, 0, 0x21, 0, 0x40, 0, 0, 0], // unpaired change
  [0x20, 0, 0x21, 0, 0x60, 0x60, 0, 0], // unknown command
  [0x20, 0, 0x21, 0, 0, 0, 0x22, 0], // nonzero trailer
]) assert.throws(() => read(Buffer.from(bytes)));
assert.throws(() => read(Buffer.alloc(300_002)), /length/);
assert.throws(() => read(Buffer.alloc(40_002, Buffer.from([0x61, 0]))), /jumps/);
assert.throws(() => read(Buffer.alloc(4_100, Buffer.from([0x21, 0x60, 0x40, 0]))), /thread changes/);
