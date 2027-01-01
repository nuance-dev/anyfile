import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import { checked } from '../src/core/possible.ts';
import meta from '../src/formats/gdml/meta.ts';
import open from '../src/formats/gdml/open.ts';

const sample = readFileSync(new URL('../samples/gdml/tracker.gdml', import.meta.url), 'utf8');
const read = (s = sample) => checked(open('gdml', { bytes: Buffer.from(s), sibling: () => assert.fail('external read') }));
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-5, x + ' vs ' + y);
const single = solid => '<gdml><solids>' + solid + '</solids><structure><volume name="W"><solidref ref="s"/></volume></structure><setup name="Default"><world ref="W"/></setup></gdml>';

test('detects GDML without its extension, not embedded XML or similar names', () => {
  const found = s => detect([{ family: 'gdml', meta: meta[0] }], 'unknown', Buffer.from(s))[0]?.meta.id;
  assert.equal(found(sample), 'gdml');
  assert.equal(found(sample.replace('<gdml>', '<!-- model --><gdml>')), 'gdml');
  assert.equal(found('<!-- <gdml> --> <other/>'), undefined);
  assert.equal(found('<gdmlx><structure/></gdmlx>'), undefined);
  assert.equal(found('<html><gdml></gdml></html>'), undefined);
  assert.throws(() => read('<gdml/>'), /world/);
  assert.throws(() => read(single('')), /Empty/);
});

test('reuses the Station definition while preserving two physical copies and their local frames', () => {
  const { view, also, facts } = read();
  assert.equal(view.kind, 'mesh');
  assert.equal(view.up, 'z');
  assert.equal(view.meshes.length, 8);
  assert.equal(facts.Omitted, undefined);
  const [left, right, frame, strip, topLeft, topRight] = view.meshes;
  assert.equal(left.positions, topLeft.positions);
  assert.deepEqual(left.color, right.color);
  assert.notDeepEqual(left.color, frame.color);
  assert.equal(Math.max(...left.positions), 28);
  assert.deepEqual(left.matrix.slice(12, 15), [-26, 0, -18]);
  near(topLeft.matrix[12], 0);
  near(topLeft.matrix[13], 26);
  near(topRight.matrix[13], -26);
  near(topRight.matrix[14], 18);
  near(topRight.matrix[1], -1);
  assert.equal(strip.matrix[14], -12);
  assert.equal(also[0].view.kind, 'tree');
  const root = also[0].view.root, station = root['2 · upperStation'];
  assert.equal(root.Volume, 'World');
  assert.equal(station.Assembly, 'Station');
  assert.equal(station.Copy, '2');
  assert.equal(station['1 · left'].Material, 'Silicon');
  assert.equal(station['2 · right'].Solid, 'tile');
  assert.equal(station['4 · strip']['Centre (mm)'][2], 24);
});

test('compounds an inline two-axis rotation with a translated nested assembly', () => {
  const nested = '<assembly name="Pair"><physvol><volumeref ref="Station"/><position y="10"/></physvol></assembly>';
  const s = sample.replace('<volumeref ref="Station"/>', '<volumeref ref="Pair"/>')
    .replace('<volume name="World">', nested + '<volume name="World">')
    .replace('<position name="lower" z="-18"/>', '<position z="-18"/><rotation x="90" y="90" unit="deg"/>');
  const { view, facts } = read(s);
  assert.equal(facts['Assembly instances'], 3);
  const origin = view.meshes[0].matrix.slice(12, 15);
  near(origin[0], 0);
  near(origin[1], -26);
  near(origin[2], -28);
});

test('hollow tubes, azimuthal cuts, tapered solids and length units', () => {
  const { meshes } = read().view;
  for (const m of meshes) {
    assert.ok(m.positions.every(Number.isFinite));
    assert.ok(m.indices.every(i => i < m.positions.length / 3));
  }
  const frame = meshes[2], contact = meshes[3];
  for (let i = 0; i < frame.positions.length; i += 3) {
    const radius = Math.hypot(frame.positions[i], frame.positions[i + 1]);
    near(radius, [52, 56, 56, 52][(i / 3) % 4]);
  }
  assert.equal(frame.indices.length / 3, 64 * 8);
  assert.equal(contact.indices.length / 3, 20 * 8 + 4);
  near(contact.positions[1], 40 * Math.sin(35 * Math.PI / 180));
  near(contact.positions.at(-3), 40 * Math.cos(145 * Math.PI / 180));
  const cone = read(single('<cone name="s" rmax1="4" rmax2="2" z="3" lunit="cm" deltaphi="6.283185307179586"/>')).view.meshes[0];
  assert.deepEqual([...cone.positions.slice(3, 9)], [40, 0, -15, 20, 0, 15]);
  const orb = read(single('<orb name="s" r="20" lunit="um"/>')).view.meshes[0];
  near(Math.max(...orb.positions), .02);
});

test('reports omitted placements and preserves the tree when geometry is unavailable', () => {
  for (const change of ['<rotationref ref="absent"/>', '<scale x="2"/>', '<position unit="bad"/>', '<position x="1e999"/>']) {
    const result = read(sample.replace('<positionref ref="west"/>', change));
    assert.match(result.facts.Omitted, /placements/);
    assert.equal(result.view.meshes.length, 6);
  }
  const external = read(sample.replace('<volumeref ref="Sensor"/>', '<file name="missing.gdml"/>'));
  assert.equal(external.view.meshes.length, 6);
  assert.match(external.facts.Omitted, /external/);
  for (const s of ['<box name="s" x="1+width" y="3" z="4"/>', '<tube name="s" rmax="5" rmin="9" deltaphi="3" z="1"/>', '<union name="s"/>']) {
    const result = read(single(s));
    assert.equal(result.view.kind, 'tree');
    assert.equal(result.view.root.Solid, 's');
    assert.match(result.facts.Omitted, /solids/);
  }
});

test('rejects declarations, duplicate definitions, cycles and exponential expansion', () => {
  assert.deepEqual(read('<!DOCTYPE gdml [<!ENTITY materials SYSTEM "m.xml">]>' + sample).facts, read(sample).facts);
  assert.throws(() => read(sample.replace('name="Support"', 'name="Sensor"')), /Ambiguous/);
  assert.throws(() => read(sample.replace('ref="Sensor"', 'ref="World"')), /hierarchy/);
  const graph = Array.from({ length: 16 }, (_, i) => '<assembly name="A' + i + '">' +
    ('<physvol><volumeref ref="A' + (i + 1) + '"/></physvol>').repeat(2) + '</assembly>').join('');
  const deep = read(sample.replace('<structure>', '<structure>' + graph).replace('ref="Station"', 'ref="A0"'));
  assert.match(deep.facts.Omitted, /the inside of/);
  assert.ok(deep.facts['Assembly instances'] <= 12000);
  assert.throws(() => read('<gdml>' + '<a/>'.repeat(4000001) + '</gdml>'), /markup/);
  assert.throws(() => read(' '.repeat((32 << 20) + 1)), /too large/);
  assert.throws(() => read(sample.replace('name="Station"', 'name="' + 'A'.repeat(513) + '"')), /field too long/);
  const many = '<physvol><volumeref ref="Support"/></physvol>'.repeat(2000);
  assert.ok(read(sample.replace('<assembly name="Station">', '<assembly name="Station">' + many)).facts['Parts drawn'] > 4000);
});

test('draws the solids of real detectors, with sizes worked out from named constants', () => {
  const box = s => { const m = read(single(s)).view.meshes[0].positions, at = k => m.filter((_, i) => i % 3 === k); return [0, 1, 2].map(k => +(Math.max(...at(k)) - Math.min(...at(k))).toFixed(3)); };
  assert.deepEqual(box('<box name="s" x="2*(1+3)" y="sqrt(9)" z="2^3 - cm/mm/2"/>'), [8, 3, 3]);
  assert.deepEqual(box('<polycone name="s" deltaphi="360" aunit="deg"><zplane z="-5" rmin="1" rmax="4"/><zplane z="0" rmax="4"/><zplane z="0" rmax="8"/><zplane z="7" rmax="8"/></polycone>'), [16, 16, 12]);
  assert.deepEqual(box('<polyhedra name="s" deltaphi="360" aunit="deg" numsides="4"><zplane z="0" rmax="5"/><zplane z="2" rmax="5"/></polyhedra>'), [14.142, 14.142, 2]);
  assert.deepEqual(box('<trd name="s" x1="2" x2="6" y1="4" y2="1" z="10"/>'), [6, 4, 10]);
  assert.deepEqual(box('<trap name="s" z="4" theta="45" phi="0" aunit="deg" y1="2" x1="2" x2="2" alpha1="0" y2="2" x3="2" x4="2" alpha2="0"/>'), [6, 2, 4]);
  assert.deepEqual(box('<torus name="s" rmax="1" rtor="5" deltaphi="360" aunit="deg"/>'), [12, 12, 2]);
  assert.deepEqual(box('<sphere name="s" rmin="2" rmax="3" deltaphi="360" deltatheta="180" aunit="deg"/>'), [6, 6, 6]);
  assert.deepEqual(box('<eltube name="s" dx="3" dy="2" dz="1"/>'), [6, 4, 2]);
  assert.deepEqual(box('<ellipsoid name="s" ax="3" by="2" cz="1"/>'), [6, 4, 2]);
  assert.deepEqual(box('<xtru name="s"><twoDimVertex x="0" y="0"/><twoDimVertex x="0" y="4"/><twoDimVertex x="3" y="0"/><section zOrder="1" zPosition="-1"/><section zOrder="2" zPosition="5" scalingFactor="2"/></xtru>'), [6, 8, 6]);
  assert.deepEqual(box('<union name="s"><first ref="a"/><second ref="a"/><position x="10"/></union><box name="a" x="2" y="2" z="2"/>'), [12, 2, 2]);
});
