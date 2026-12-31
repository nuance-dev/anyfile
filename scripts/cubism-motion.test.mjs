import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import open from '../src/formats/cubism-motion/open.ts';

const sample = readFileSync(new URL('../samples/cubism-motion/lantern.motion3.json', import.meta.url));
const read = (bytes = sample) => open('cubism-motion3', { bytes, sibling: () => assert.fail('Unexpected sibling read') });
const change = edit => {
  const file = JSON.parse(sample);
  edit(file, file.Curves[0].Segments);
  return read(Buffer.from(JSON.stringify(file)));
};

test('wins against generic JSON with or without the compound extension', async () => {
  const all = [];
  for (const family of readdirSync(new URL('../src/formats/', import.meta.url))) {
    for (const meta of (await import('../src/formats/' + family + '/meta.ts')).default) all.push({ family, meta });
  }
  for (const name of ['lantern.motion3.json', 'motion.json', 'unknown']) {
    assert.equal(detect(all, name, sample)[0].meta.id, 'cubism-motion3');
  }
  const other = Buffer.from('{"Version":3,"Meta":{},"Curves":[]}');
  assert.equal(detect(all, 'other.json', other)[0].meta.id, 'json');
  assert.throws(() => read(other));
});

test('draws cubic handles, linear ramps and both directions of step on a common time scale', () => {
  const { view, facts, also } = read();
  assert.equal(view.kind, 'doc');
  assert.equal(facts.Tracks, 3);
  assert.equal(facts.Keys, 15);
  assert.equal(facts.Segments, 12);
  assert.match(view.html, /M0 48C32 24 96 0 160 0C240 0 288 36 320 48/);
  assert.match(view.html, /M0 72L80 0L240 48L320 24L560 96L640 72/);
  assert.match(view.html, /M0 96H160V0L320 48V96H640/);
  assert.equal((view.html.match(/h0/g) ?? []).length, 15);
  const [keys, events] = also.map(v => v.view.sheets[0].rows);
  assert.equal(keys.length, 16);
  assert.deepEqual(keys[2], ['Parameter', 'LanternSwing', 1, 24, 'Bézier', 0.2, 12, 0.6, 24]);
  assert.deepEqual(keys.at(-1), ['PartOpacity', 'Sparks', 4, 0, 'Inverse stepped']);
  assert.deepEqual(events.slice(1), [[1, 'Light'], [2, 'Ember']]);
});

test('restricted handles use uniform time but retain source values in the table', () => {
  const { view, also } = change(f => { f.Meta.AreBeziersRestricted = true; });
  assert.match(view.html, /C53\.333 24 106\.667 0 160 0/);
  assert.equal(also[0].view.sheets[0].rows[2][5], 0.2);
});

test('plots a flat track only over the keyed interval and escapes labels', () => {
  const label = '<img src="x">&' + '['.repeat(20);
  const { view, also } = change(f => {
    f.Curves = [{ Target: 'Model', Id: label, Segments: [1, 0.7, 0, 3, 0.7] }];
    Object.assign(f.Meta, { TotalPointCount: 2, TotalSegmentCount: 1, CurveCount: 1, UserDataCount: 0 });
    delete f.UserData;
  });
  assert.match(view.html, /M160 48L480 48/);
  assert.match(view.html, /&lt;img src=&quot;x&quot;&gt;&amp;/);
  assert.doesNotMatch(view.html, /<img|NaN|Infinity/);
  assert.equal(also.length, 1);
  assert.equal(also[0].view.sheets[0].rows[1][1], label);
});

test('rejects missing, truncated, mistyped or contradictory motion data', () => {
  for (const edit of [
    f => f.Version = 4, f => f.Meta.Fps = '30', f => f.Meta.Duration = 0, f => f.Meta.Loop = 1,
    f => f.Meta.TotalPointCount--, f => f.Meta.TotalSegmentCount++, f => f.Meta.CurveCount++,
    f => f.Curves[0].Target = 'Unknown', f => f.Curves[0].Segments = [0, 1],
    (_, s) => s.pop(), (_, s) => s[2] = 4, (_, s) => s[3] = 2, (_, s) => s[1] = null,
    (_, s) => s[7] = 0, (_, s) => s[14] = 1, (_, s) => s[28] = 5,
    f => f.UserData[0].Time = -1, f => f.UserData[1].Value = {}, f => f.Meta.UserDataCount++,
  ]) assert.throws(() => change(edit), /Invalid or oversized/);
  assert.throws(() => read(sample.subarray(0, -5)));
  assert.throws(() => read(Buffer.from(sample.toString().replace('0.25', '1e999'))));
});

test('bounds bytes, nesting, tracks and total segment work', () => {
  assert.throws(() => read(Buffer.alloc(4 * 1024 * 1024 + 1)), /oversized/);
  assert.throws(() => change(f => f.extra = JSON.parse('['.repeat(17) + ']'.repeat(17))), /oversized/);
  assert.throws(() => change(f => {
    f.Curves = Array(513).fill(f.Curves[0]);
    Object.assign(f.Meta, { CurveCount: 513, TotalPointCount: 513 * 13, TotalSegmentCount: 513 * 4 });
  }), /oversized/);
  assert.throws(() => change(f => {
    const data = [0, 0];
    for (let i = 1; i <= 32769; i++) data.push(0, i, 1);
    f.Curves = [{ Target: 'Parameter', Id: 'Long', Segments: data }];
    Object.assign(f.Meta, { Duration: 32769, CurveCount: 1, TotalPointCount: 32770, TotalSegmentCount: 32769 });
  }), /oversized/);
});
