import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import meta from '../src/formats/htr/meta.ts';
import open from '../src/formats/htr/open.ts';

const gripper = readFileSync(new URL('../samples/htr/gripper.htr', import.meta.url), 'utf8');
const read = text => open('htr', { bytes: Buffer.from(text) });
const coords = (view, name) => [...view.meshes.find(m => m.name === name).positions].map(x => +x.toFixed(4));

test('recognize an HTR hierarchy without an extension and ignore GTR and generic headers', () => {
  const sniff = text => meta[0].sniff(Buffer.from(text), 'capture');
  assert.ok(sniff('# calibration\r\n' + gripper.replaceAll('\n', '\r\n')));
  assert.ok(!sniff(gripper.replace('FileType HTR', 'FileType GTR')));
  assert.ok(!sniff('[Header]\nNumSegments 2\n'));
  assert.throws(() => read('[Header]\nNumSegments 2\n'));
});

test('show both articulated jaws, motion paths and the independent base pose', () => {
  const { view, also, facts } = read(gripper);
  assert.equal(view.kind, 'mesh');
  assert.equal(facts['Frame shown'], 4);
  const bones = coords(view, 'Bones');
  assert.deepEqual(bones.slice(0, 12), [0, 0, 0, 0, 100, 0, 0, 100, 0, -65.5322, 145.8861, 0]);
  assert.deepEqual(bones.slice(21, 24), [-45.011, 202.2677, 0]);
  assert.deepEqual(bones.slice(-3), [45.011, 202.2677, 0]);
  const paths = coords(view, 'Tip paths');
  assert.equal(paths.length, 2 * 6 * 6);
  assert.deepEqual(paths.slice(27, 30), bones.slice(21, 24));
  assert.deepEqual(coords(also[0].view, 'Bones').slice(9, 12), [-69.282, 140, 0]);
  assert.deepEqual(also[1].view.sheets[0].rows[4], ['LeftTip', 'Left', 0, 80, 0, 0, 0, -65, 60]);
});

// Child precedes its parent. The parent's X rotation acts before Z, so the
// child's local Y offset becomes world Z. Length scaling must not move it.
const arm = `[Header]
DataType HTRS
FileVersion 1
NumSegments 2
NumFrames 1
DataFrameRate 30
EulerRotationOrder ZYX
RotationUnits Radians
BoneLengthAxis X
GlobalAxisofGravity Z
ScaleFactor 2
[SegmentNames&Hierarchy]
End Pivot
Pivot GLOBAL
[BasePosition]
Pivot 1 0 0 0 0 1.5707963267948966 2
End 0 3 0 0 0 0 1
[End]
0 0 0 0 0 0 0 1
[Pivot]
0 2 0 0 1.5707963267948966 0 0 3`;

test('apply base rotation after motion and scale length independently of offsets', () => {
  const { view } = read(arm);
  assert.equal(view.up, 'z');
  assert.deepEqual(coords(view, 'Bones'), [6, 0, 0, 6, 12, 0, 6, 0, 6, 6, 2, 6]);
  assert.deepEqual(coords(view, 'Hierarchy'), [6, 0, 0, 6, 0, 6]);
  assert.deepEqual(coords(read(arm.replace('0 0 1.5707963267948966 2', '0 0 0 2')
    .replace('0 0 3', '0 1.5707963267948966 3')).view, 'Bones').slice(6, 9), [6, 0, 6]);
});

test('reject bad topology, mismatched samples and unbounded counts before rendering', () => {
  for (const [from, to] of [
    ['Stand GLOBAL', 'Stand LeftTip'], ['Left Stand', 'Left Gone'], ['Left Stand', 'Right Stand'],
    ['[Left]', '[Stand]'], ['1 0 0 0', '2 0 0 0'], ['-25 1', 'NaN 1'], ['-25 1', '1e999 1'],
    ['NumFrames 7', 'NumFrames 999999999'], ['NumSegments 5', 'NumSegments 900'],
    ['FileVersion 1', 'FileVersion 2'], ['EulerRotationOrder ZYX', 'EulerRotationOrder YYX'],
  ]) assert.throws(() => read(gripper.replace(from, to)), /HTR/, from);
  assert.throws(() => read(gripper.slice(0, -40)));
  assert.throws(() => read(gripper + 'x'.repeat(4097)));
  assert.throws(() => open('htr', { bytes: new Uint8Array(32 * 1024 * 1024 + 1) }));
});

test('bound long paths while retaining their first and last samples', () => {
  const recording = arm.split('[End]')[0].replace('NumFrames 1', 'NumFrames 1201')
    + '[End]\n' + Array.from({ length: 1201 }, (_, i) => i + ' 0 0 0 0 0 0 1\n').join('')
    + '[Pivot]\n' + Array.from({ length: 1201 }, (_, i) => i + ' ' + i + ' 0 0 0 0 0 1\n').join('');
  const { view, facts } = read(recording);
  const path = coords(view, 'Tip paths');
  assert.equal(facts['Path samples'], 1000);
  assert.equal(path.length, 999 * 6);
  assert.deepEqual(path.slice(0, 3), [-4, 2, 0]);
  assert.deepEqual(path.slice(-3), [2396, 2, 0]);
});
