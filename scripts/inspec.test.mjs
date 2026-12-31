import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/inspec/meta.ts';
import open from '../src/formats/inspec/open.ts';

const fixture = readFileSync('samples/inspec/print-room.json', 'utf8');
const sample = () => JSON.parse(fixture);
const encode = value => new TextEncoder().encode(JSON.stringify(value));
const read = data => open('inspec-results', { bytes: encode(data) });
const formats = meta.map(meta => ({ meta, family: 'inspec' }));
const identify = data => detect(formats, 'unknown', encode(data).subarray(0, 65536))[0]?.meta.id;

test('recognises nested InSpec results without claiming other JSON', () => {
  assert.equal(identify(sample()), 'inspec-results');
  for (const data of [{ profiles: [{ controls: [{ results: [{ status: 'passed' }] }] }] },
    { controls: [{ code_desc: 'a flat check', status: 'passed' }] }, { profiles: [], controls: [] }, []]) {
    assert.equal(identify(data), undefined);
  }
});

test('counts checks separately, preserves mixed outcomes and exposes the reason for each problem', () => {
  const data = sample();
  data.controls = data.profiles[0].controls.flatMap(c => c.results);
  const { facts, view } = read(data);
  assert.deepEqual(facts, { Profiles: 1, Controls: 3, Checks: 4, Failed: 1, Passed: 2, Skipped: 1 });
  assert.equal(view.kind, 'doc');
  assert.match(view.html, /Print room.*print-room/);
  const controls = view.html.split('</details>');
  assert.match(controls[0], /<details open>.*queue-01.*Accept print jobs[^]*1 failed[^]*1 passed[^]*Impact 0.7/);
  assert.match(controls[0], /should be installed[^]*should be running[^]*0.012 s[^]*expected: running\n     got: stopped/);
  assert.match(controls[1], /<details>.*paper-02[^]*equal A4/);
  assert.match(controls[2], /<details open>.*ink-03[^]*Impact 0[^]*Monochrome printer/);
});

test('keeps repeated IDs in separate profiles and never infers a pass from missing evidence', () => {
  const data = sample();
  data.profiles.push({ name: 'alternate', controls: [{ id: 'queue-01', title: null, results: [] }] });
  const { view, facts } = read(data);
  assert.match(view.html, /alternate[^]*queue-01[^]*No checks reported/);
  assert.equal(facts.Profiles, 2);
  assert.equal(facts.Controls, 4);
  assert.equal(facts.Passed, 2);
  assert.throws(() => read({ ...data, profiles: data.profiles.slice(1) }), /No InSpec checks/);
});

test('displays markup as text and ignores embedded source', () => {
  const data = sample(), profile = data.profiles[0], c = profile.controls[0];
  profile.title = c.id = c.title = c.results[0].code_desc = c.results[1].message = '<img src="x"> & "['.repeat(80);
  c.code = 'source must stay hidden';
  const { view } = read(data);
  assert.match(view.html, /&lt;img src=&quot;x&quot;&gt; &amp; &quot;/);
  assert.doesNotMatch(view.html, /<img|source must stay hidden/);
});

test('rejects malformed or oversized data before producing any tally', () => {
  for (const patch of [{ status: 'unknown' }, { run_time: -1 }, { code_desc: {} }, { message: 'a'.repeat(65537) }]) {
    const data = sample();
    Object.assign(data.profiles[0].controls[0].results[0], patch);
    assert.throws(() => read(data));
  }
  const data = sample();
  data.profiles[0].controls[1].results = Array(9999).fill({ status: 'passed', code_desc: 'x' });
  assert.throws(() => read(data), /list/);
  assert.throws(() => read({ ...sample(), unused: Array(300001).fill(0) }), /complex/);
  assert.throws(() => read({ ...sample(), unused: Array.from({ length: 65 }).reduce(x => [x], 0) }), /complex/);
  for (const bytes of [new Uint8Array(8 * 1024 * 1024 + 1), Uint8Array.of(255), encode(sample()).slice(0, -1)]) {
    assert.throws(() => open('inspec-results', { bytes }));
  }
});
