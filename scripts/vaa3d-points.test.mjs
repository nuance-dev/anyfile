import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import tables from '../src/formats/tables-text/meta.ts';
import { checked } from '../src/core/possible.ts';
import meta from '../src/formats/vaa3d-points/meta.ts';
import open from '../src/formats/vaa3d-points/open.ts';

const [apo, marker] = meta;
const sample = name => readFileSync(new URL('../samples/vaa3d-points/' + name, import.meta.url));
const read = (type, text) => checked(open(type.id, { bytes: typeof text === 'string' ? Buffer.from(text) : text }));

test('recognises both headers without a suffix and ignores ordinary CSV', () => {
  for (const [type, file] of [[apo, 'targets.apo'], [marker, 'registration.marker']]) {
    const data = sample(file);
    const candidates = [...tables, ...meta].map(meta => ({ meta, family: meta.id }));
    for (const bytes of [data, Buffer.from('\uFEFF' + data)])
      assert.equal(detect(candidates, 'untitled', bytes)[0].meta.id, type.id);
    assert.deepEqual(meta.filter(m => m.sniff(data, '')), [type]);
    assert.ok(type.sniff(Buffer.from('\uFEFF' + data.toString().replaceAll('\n', '\r\n')), ''));
    assert.ok(!type.sniff(Buffer.from('x,y,z,radius,name\n1,2,3,4,sample'), ''));
    assert.throws(() => read(type, data.toString().split('\n')[0]), /No Vaa3D points/);
  }
  assert.ok(apo.sniff(Buffer.from('##n,ordine,nome,comment,z,x,y,pixmax,intensity,sdev,volsize,mass'), ''));
});

test('APO projects ZXY into labelled XY points, retaining depth, groups and measurements', () => {
  const { view, also, facts } = structuredClone(read(apo, sample('targets.apo')));
  assert.equal(view.kind, 'map');
  assert.equal(view.projected, true);
  assert.equal(view.features.length, 11);
  assert.equal(facts.Named, 11);
  const west = view.features[0];
  assert.equal(west.name, 'West');
  assert.equal(west.color, '#109183');
  assert.deepEqual(west.coords, [[[12.25, 50]]]);
  assert.equal(west.props.Z, 4.5);
  const mesh = also[0].view.meshes[0];
  assert.equal(mesh.mode, 'points');
  assert.equal(mesh.positions.length, 33);
  assert.deepEqual([...mesh.positions.slice(-3)], [59.75, 0, 31.5]);
  assert.deepEqual([...mesh.colors.slice(0, 3)], [16, 145, 131].map(v => Math.fround(v / 255)));
  assert.deepEqual(also[1].view.sheets[0].rows[1],
    ['West', 12.25, 50, 4.5, 'Outer ring', 11, 'A', 211, 138.5, 4.2, 20, 2770, '#109183']);
});

test('markers retain native XYZ coordinates, radius, shape, colour and comment', () => {
  const { view, also } = read(marker, sample('registration.marker'));
  assert.equal(view.features.length, 6);
  assert.deepEqual(view.features[3].props, { X: 31.5, Y: 28, Z: 21, Radius: 2, Shape: 1, Comment: 'Upper plane' });
  assert.deepEqual(also[1].view.sheets[0].rows[4], ['Check A', 31.5, 28, 21, 'Upper plane', 2, 1, '#cc4063']);
  assert.deepEqual([...also[0].view.meshes[0].positions.slice(9, 12)], [17.5, 12, 20]);
});

test('sparse rows preserve zeros, missing colours, literal text and subpixel offsets', () => {
  const a = read(apo, ' # a comment\r\n7,,,,3,2,1,,0\r');
  assert.equal(a.view.features[0].name, '#7');
  assert.equal(a.view.features[0].props.Intensity, 0);
  assert.equal(a.view.features[0].props.Peak, null);
  assert.equal(a.view.features[0].color, undefined);
  const m = read(marker, '1e9,2,3,1,0,<A & B>,check,0,0,0\n1000000000.25,2,3');
  assert.equal(m.view.features[0].color, '#000000');
  assert.equal(m.view.features[0].name, '<A & B>');
  assert.equal(m.also[0].view.meshes[0].positions[3], .25);
});

test('caps canvas colours without losing RGB values in 3D or the table', () => {
  const text = Array.from({ length: 1025 }, (_, i) => i + ',0,0,1,1,,,0,' + (i >> 8) + ',' + (i & 255)).join('\n');
  const { view, also, facts } = read(marker, text);
  assert.equal(view.features.at(-1).color, undefined);
  assert.match(facts.Colour, /3D/);
  assert.equal(also[1].view.sheets[0].rows.at(-1).at(-1), '#000400');
  assert.equal(also[0].view.meshes[0].colors.at(-2), Math.fround(4 / 255));
});

test('rejects damaged rows, invalid colours, unsafe numbers and excessive input', () => {
  for (const row of ['1,,,2,3,4', '2,,,,,2,3', '1.5,,,,1,2,3', '2,,,,1,2,3,NaN', '1,,,,1,2,3,,,,,,bad'])
    assert.throws(() => read(apo, row), /Vaa3D/);
  for (const row of ['1,2', '1,2,3\n0,,1', '1,2,Infinity', '1e999,1,0', '1e13,1,0', '0x1,2,3', '1,2,3\0',
    '1,2,3,1,2,,,1,2', '1,2,3,1,2,,,256,0,0', '1,2,3,,,,,-1,0,0', '1,2,3,,,,,0,,0', '1,2,3,,,,,0,0,0,extra',
    '#'.repeat(10001), '1,2,3\n'.repeat(60001), Buffer.alloc(16 * 1024 * 1024 + 1)])
    assert.throws(() => read(marker, row), /Vaa3D/);
  assert.throws(() => read(marker, Buffer.from([0xff])), TypeError);
});
