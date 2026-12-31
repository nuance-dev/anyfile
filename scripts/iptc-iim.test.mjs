// node --test scripts/iptc-iim.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { detect } from '../src/core/detect.ts';
import atari from '../src/formats/image-amiga-atari/meta.ts';
import meta from '../src/formats/iptc-iim/meta.ts';
import open from '../src/formats/iptc-iim/open.ts';

const sample = name => readFileSync(new URL('../samples/iptc-iim/' + name, import.meta.url));
const headland = sample('headland.iptc'), lake = sample('moonlit-lake.iim');
const read = (...chunks) => open('iptc-iim', { bytes: Buffer.concat(chunks) });
const data = (tag, value, record = 2) => {
  const b = Buffer.from(value);
  return Buffer.concat([Buffer.from([28, record, tag, b.length >> 8, b.length & 255]), b]);
};
const version = data(0, [0, 4]);
const fields = card => Object.fromEntries(card.lines);
const pixel = ({ w, rgba }, x, y) => rgba.subarray((y * w + x) * 4, (y * w + x) * 4 + 3);

test('signatures distinguish IPTC and InShape, including renamed files', () => {
  const all = [...atari, ...meta].map(meta => ({ meta }));
  const first = (name, bytes) => detect(all, name, bytes)[0]?.meta.id;
  assert.equal(first('unknown', headland), 'iptc-iim');
  assert.equal(first('unknown', lake), 'iptc-iim');
  assert.equal(first('photo.iim', lake), 'iptc-iim');
  assert.equal(first('image.iim', Buffer.from('IS_IMAGE')), 'inshape');
  assert.equal(first('raw', Buffer.from([28, 2, 0, 0, 1, 0])), undefined);
});

test('the caption, keywords and visible lighthouse come from record 2', async () => {
  const { view, also } = await read(headland);
  assert.equal(view.kind, 'cards');
  const card = view.cards[0];
  assert.equal(card.title, 'Last light at the point');
  assert.match(fields(card).Caption, /^A striped tower stands/);
  assert.equal(fields(card).Keywords, 'coast · lighthouse · reflection');
  assert.equal(fields(card).Created, '2000-01-01');
  const { w, h, rgba } = card.image;
  assert.deepEqual([w, h, rgba.length], [352, 198, 352 * 198 * 4]);
  const [red, green] = pixel(card.image, 112, 74);
  assert.ok(red > 160 && green < 90);
  assert.ok(pixel(card.image, 112, 95).every(c => c > 165));
  assert.equal(also[0].view.kind, 'image');
  assert.equal(also[0].view.rgba, rgba);
});

test('UTF-8 and the extended length survive the detector window boundary', async () => {
  assert.ok(lake.length > 65536);
  const { view, facts } = await read(lake);
  const card = view.cards[0];
  assert.match(fields(card).Caption, /lève derrière les crêtes/);
  assert.equal(card.title, 'Lune sur le lac');
  assert.deepEqual([card.image.w, card.image.h], [544, 306]);
  assert.ok(pixel(card.image, 130, 92).every(c => c > 170));
  assert.ok(pixel(card.image, 40, 20)[0] < 80);
  assert.match(facts.Shown, /Photo record only/);
});

test('text-only data stays literal and distinguishes repeated credits and encodings', async () => {
  const result = await read(version, data(5, 'Sheet 1'), data(120, '<img src="x">'),
    data(80, [67, 97, 102, 233]), data(80, 'Desk'), data(60, '235900-0230'));
  const card = result.view.cards[0];
  assert.equal(card.title, 'Sheet 1');
  assert.equal(fields(card).Caption, '<img src="x">');
  assert.equal(fields(card).Byline, 'Café\nDesk');
  assert.equal(fields(card).Time, '23:59:00 -02:30');
  assert.match(result.facts.Encoding, /assumed/);
  assert.equal(result.also.length, 0);
  const bad = await read(data(90, '\x1b%G', 1), version, data(5, 'Valid'), data(120, [255]));
  assert.equal(fields(bad.view.cards[0]).Caption, undefined);
  assert.equal(bad.facts['Application fields omitted'], 1);
});

test('refuse empty, overlong, mixed and truncated records', async () => {
  for (const b of [version, headland.subarray(0, -1), lake.subarray(0, 65536),
    Buffer.concat([headland, version]), Buffer.concat([headland, data(90, 'x', 1)]),
    Buffer.from([28, 2, 120, 128, 0]), Buffer.from([28, 2, 120, 128, 5]),
    Buffer.from([28, 2, 120, 128, 4, 255, 255, 255, 255]),
    Buffer.concat(Array(4097).fill(data(25, 'tag')))]) await assert.rejects(read(b));
});

test('invalid, oversized or non-JPEG previews leave honest caption-only cards', async () => {
  const oversized = Buffer.from(headland);
  const sof = oversized.indexOf(Buffer.from([255, 192]));
  assert.ok(sof > 0);
  oversized.fill(255, sof + 5, sof + 9);
  const caption = data(120, 'Keep this');
  for (const result of [await read(oversized), await read(version, caption, data(200, [0, 11]), data(202, [255, 216, 255, 217])),
    await read(version, caption, data(200, [0, 13]), data(202, 'BM'))]) {
    assert.ok(fields(result.view.cards[0]).Caption);
    assert.equal(result.view.cards[0].image, undefined);
    assert.match(result.facts.Preview, /omitted|unsupported/);
  }
});

test('a JPEG frame without a scan cannot invent a grey preview', async () => {
  const start = headland.indexOf(Buffer.from([255, 216])), scan = headland.indexOf(Buffer.from([255, 218]));
  const header = Buffer.concat([headland.subarray(start, scan), Buffer.from([255, 217])]);
  const result = await read(version, data(120, 'Still here'), data(200, [0, 11]), data(202, header));
  assert.equal(result.view.cards[0].image, undefined);
  assert.match(result.facts.Preview, /omitted/);
});

test('read a bounded prefix, leaving any original object on disk', async () => {
  const header = Buffer.concat([version, data(120, 'Small caption'), Buffer.from([28, 8, 10, 128, 4, 64, 0, 0, 0])]);
  const far = { size: header.length + 2 ** 30, get(at, n) {
    assert.equal(at, 0);
    assert.ok(n <= 2 ** 20);
    const bytes = new Uint8Array(n);
    bytes.set(header);
    return bytes;
  } };
  const { view, facts } = await open('iptc-iim', { bytes: header, far });
  assert.equal(fields(view.cards[0]).Caption, 'Small caption');
  assert.match(facts.Shown, /Photo record only/);
});
