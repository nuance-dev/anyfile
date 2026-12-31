// node scripts/check-dicom.mjs
// Original CC0 fixtures, generated in memory. Only counters and ramps, no patient fields.
// Minimal Explicit VR Little Endian files for display tests, not clinical IODs.
// DICOM PS3.3 C.7.6.2 (axes), 10.7 (spacing), C.11.2 (VOI), C.8.8.3 (dose units).
import { deepStrictEqual as same, equal, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/medical-volumes/meta.ts';
import open from '../src/formats/medical-volumes/open.ts';

const join = (...parts) => Buffer.concat(parts);
const word = (n, size = 2) => { const b = Buffer.alloc(size); b.writeUIntLE(n, 0, size); return b; };
const tag = n => join(word(n >>> 16), word(n & 65535));
function el(t, vr, value) {
  let b = Buffer.isBuffer(value) ? value : vr === 'US' ? word(value) : Buffer.from(String(value));
  if (b.length % 2) b = join(b, Buffer.of(vr === 'UI' ? 0 : 32));
  const length = ['SQ', 'OB', 'OW'].includes(vr) ? join(word(0), word(b.length, 4)) : word(b.length);
  return join(tag(t), Buffer.from(vr), length, b);
}
const sq = (t, ...items) => el(t, 'SQ', join(...items.map(b => join(tag(0xfffee000), word(b.length, 4), b))));
const ds = (t, v) => el(t, 'DS', v);
const candidates = meta.map(meta => ({ meta, family: 'medical-volumes' }));
async function read({ modality = 'MR', frames = 1, photo = 'MONOCHROME2', tags = [], values = [0, 1, 2, 3, 4, 5] }) {
  const sop = '1.2.840.10008.5.1.4.1.1.' + ({ MR: '4.1', XA: '12.1.1', RTDOSE: '481.2' })[modality];
  const uid = '2.25.127001', header = join(el(0x00020001, 'OB', Buffer.of(0, 1)), el(0x00020002, 'UI', sop),
    el(0x00020003, 'UI', uid), el(0x00020010, 'UI', '1.2.840.10008.1.2.1'), el(0x00020012, 'UI', '2.25.127002'));
  const fields = [
    el(0x00080016, 'UI', sop), el(0x00080018, 'UI', uid), el(0x00080060, 'CS', modality),
    el(0x00280002, 'US', 1), el(0x00280004, 'CS', photo), el(0x00280008, 'IS', frames),
    el(0x00280010, 'US', 2), el(0x00280011, 'US', 3), el(0x00280100, 'US', 16),
    el(0x00280101, 'US', 16), el(0x00280102, 'US', 15), el(0x00280103, 'US', 0), ...tags,
    el(0x7fe00010, 'OW', join(...values.map(v => word(v)))),
  ];
  const id = b => b.readUInt16LE() * 65536 + b.readUInt16LE(2);
  const bytes = new Uint8Array(join(Buffer.alloc(128), Buffer.from('DICM'), el(0x00020000, 'UL', word(header.length, 4)),
    header, ...fields.sort((a, b) => id(a) - id(b))));
  const name = 'ramp', found = detect(candidates, name, bytes);
  equal(found[0].meta.id, 'dicom');
  return open('dicom', { name, bytes, ext: '', sibling: async () => { throw new Error('unexpected sibling'); } });
}

test('both volumes follow the same axes, spacing and sorted planes', async () => {
  // Stored x points anterior, stored y points left. Two passes, each highest slice first.
  const planes = Array.from({ length: 24 }, (_, i) => 11 - i % 12);
  const shared = join(sq(0x00209116, ds(0x00200037, '0\\-1\\0\\1\\0\\0')), sq(0x00289110, ds(0x00280030, '1.5\\0.75')));
  const positions = planes.map(z => sq(0x00209113, ds(0x00200032, '0\\0\\' + z)));
  const values = planes.flatMap((z, i) => [0, 1, 2, 3, 4, 5].map(v => v + z * 10 + (i < 12 ? 0 : 200)));
  const { view, also, facts } = await read({ frames: 24, values, tags: [sq(0x52009229, shared), sq(0x52009230, ...positions)] });
  const second = also.find(a => a.name === 'Second volume').view;
  for (const [v, offset] of [[view, 0], [second, 200]]) {
    same([v.kind, v.w, v.h, v.d], ['volume', 2, 3, 12]);
    same(v.spacing, [1.5, 0.75, 1]);
    for (let z = 0; z < 12; z++) same([...v.data.slice(z * 6, z * 6 + 6)], [2, 5, 1, 4, 0, 3].map(n => n + offset + z * 10));
  }
  equal(facts.Size, '2 × 3 × 12');
  equal(facts['Voxel size'], '1.5 × 0.75 × 1 mm');
});

const voi = (c, w, fn = 'LINEAR') => sq(0x00289132, join(ds(0x00281050, c), ds(0x00281051, w), el(0x00281056, 'CS', fn)));
const rgba = greys => greys.flatMap(g => [g, g, g, 255]);
for (const photo of ['MONOCHROME2', 'MONOCHROME1']) test(photo + ' clip uses each rescaled frame’s VOI before inversion', async () => {
  const ramp = [0, 1, 2, 3, 4, 5]; // after rescale: -2, -1, 0, 1, 2, 3
  const { view } = await read({ modality: 'XA', frames: 3, photo, values: [...ramp, ...ramp, ...ramp], tags: [
    ds(0x00181063, 40), ds(0x00281052, -2), ds(0x00281053, 1),
    sq(0x52009230, voi(0, 4), voi(0, 1), voi(0, 4, 'LINEAR_EXACT')),
  ] });
  equal(view.kind, 'image');
  equal(view.frames.length, 3);
  const expected = [[0, 85, 170, 255, 255, 255], [0, 0, 255, 255, 255, 255], [0, 64, 128, 191, 255, 255]];
  view.frames.forEach(({ ms, rgba: pixels }, i) => {
    equal(ms, 40);
    same([...pixels], rgba(expected[i].map(g => photo === 'MONOCHROME1' ? 255 - g : g)));
  });
});

test('a volume preserves rescaled samples, the first window pair and row/column units', async () => {
  const { view, facts } = await read({ tags: [ds(0x00280030, '2\\0.5'), ds(0x00281050, '0\\10'), ds(0x00281051, '4\\20'),
    ds(0x00281052, -1), ds(0x00281053, 0.5)] });
  same([...view.data], [-1, -0.5, 0, 0.5, 1, 1.5]);
  same(view.window, [0, 4]);
  same(view.spacing.slice(0, 2), [0.5, 2]);
  equal(facts['Voxel size'], '0.5 × 2 mm');
});

test('invalid spacing cannot become physical dimensions', async () => {
  const { view, facts } = await read({ tags: [ds(0x00280030, '-2\\0.5')] });
  same(view.spacing, [1, 1, 1]);
  equal(facts['Voxel size'], undefined);
});

for (const [units, expected] of [['GY', '1.25 Gy'], ['RELATIVE', '1.25 relative'], [undefined, undefined]]) {
  test('dose scaling with ' + (units ?? 'missing units'), async () => {
    const tags = [ds(0x3004000e, 0.25)];
    if (units) tags.push(el(0x30040002, 'CS', units));
    const { view, facts } = await read({ modality: 'RTDOSE', tags });
    same([...view.data], [0, 0.25, 0.5, 0.75, 1, 1.25]);
    equal(facts['Highest dose'], expected);
  });
}
test('unscaled samples cannot be labeled Gy', async () => {
  const { facts } = await read({ modality: 'RTDOSE', tags: [el(0x30040002, 'CS', 'GY')] });
  equal(facts['Highest dose'], undefined);
});
test('reject an impossible frame count before decoding', async () => {
  await rejects(read({ frames: '999999999999' }), /damaged|large|big|fit/i);
});

test('shared sigmoid window applies to both frames', async () => {
  const ramp = [0, 1, 2, 3, 4, 5];
  const { view } = await read({ modality: 'XA', frames: 2, values: [...ramp, ...ramp], tags: [
    ds(0x00181063, 50), sq(0x52009229, voi(2, 4, 'SIGMOID')),
  ] });
  for (const frame of view.frames) same([...frame.rgba], rgba([30, 69, 128, 186, 225, 243]));
});

test('width one maps the exact threshold to black', async () => {
  const ramp = [0, 1, 2, 3, 4, 5];
  const { view } = await read({ modality: 'XA', frames: 2, values: [...ramp, ...ramp], tags: [
    ds(0x00181063, 50), ds(0x00281050, 1.5), ds(0x00281051, 1),
  ] });
  for (const frame of view.frames) same([...frame.rgba], rgba([0, 0, 255, 255, 255, 255]));
});

test('no invented slice distance for a stack with only in-plane spacing', async () => {
  const { facts } = await read({ frames: 2, values: Array(12).fill(0), tags: [ds(0x00280030, '1.5\\0.75')] });
  equal(facts['Voxel size'], '0.75 × 1.5 mm');
});

test('a display LUT must not become a dose measurement', async () => {
  const descriptor = el(0x00283002, 'US', join(word(6), word(0), word(8)));
  const data = el(0x00283006, 'OW', join(...[0, 50, 100, 150, 200, 250].map(v => word(v))));
  const { view, facts } = await read({ modality: 'RTDOSE', tags: [
    sq(0x00283010, join(descriptor, data)), el(0x30040002, 'CS', 'GY'), ds(0x3004000e, 1),
  ] });
  same([...view.data], [0, 50, 100, 150, 200, 250]);
  equal(facts['Highest dose'], undefined);
});

test('a missing window uses the clip range instead of a different frame’s threshold', async () => {
  const ramp = [0, 1, 2, 3, 4, 5];
  const { view } = await read({ modality: 'XA', frames: 2, values: [...ramp, ...ramp], tags: [
    ds(0x00181063, 50), sq(0x52009230, voi(2, 1), Buffer.alloc(0)),
  ] });
  same([...view.frames[0].rgba], rgba([0, 0, 255, 255, 255, 255]));
  same([...view.frames[1].rgba], rgba([0, 51, 102, 153, 204, 255]));
});
