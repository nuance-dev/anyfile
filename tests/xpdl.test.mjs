import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import meta from '../src/formats/xpdl/meta.ts';
import open from '../src/formats/xpdl/open.ts';

const sample = file => readFileSync(new URL('../samples/xpdl/' + file + '.xpdl', import.meta.url), 'utf8');
const read = s => open('xpdl', { bytes: Buffer.from(s) });
const proof = sample('proof'), dispatch = sample('dispatch');
const sniff = s => meta[0].sniff(Buffer.from(s), 'unknown');
const ns = 'http://www.wfmc.org/2008/XPDL2.1';

test('bind the Package namespace, ignoring prologue comments and unrelated manifests', () => {
  assert.ok(sniff(proof));
  assert.ok(sniff(dispatch));
  assert.ok(sniff('<!-- <other/> -->' + dispatch.replace(/^<\?xml.*\?>/, '')));
  assert.ok(meta[0].sniff(Buffer.from('\ufeff' + proof, 'utf16le'), 'unknown'));
  assert.ok(!sniff('<Package xmlns="urn:manifest" xmlns:unused="' + ns + '"/>'));
  assert.ok(!sniff('<x:Package xmlns="' + ns + '" xmlns:x="urn:other"/>'));
  assert.ok(!sniff('<outer>' + proof + '</outer>'));
  assert.ok(!sniff('<!--' + proof));
});

test('draw decision, both outcomes and feedback loop, preserving direction and guard', async () => {
  const { view, facts, also } = await read(proof);
  assert.equal(view.kind, 'boards');
  assert.equal(facts.Activities, 5);
  assert.equal(facts.Transitions, 5);
  const [{ svg }] = view.boards;
  for (const label of ['Order', 'Print proof', 'Ink coverage', '×', 'Approved', 'Press operator', 'Reprint', '[otherwise]', '[coverage &lt; 280]'])
    assert.ok(svg.includes(label), label);
  assert.equal(svg.match(/<g><path /g)?.length, 5);
  const [activities, links] = also[0].view.sheets;
  assert.deepEqual(activities.rows.slice(1).map(row => row[3]), ['Start event', 'Activity', 'Exclusive', 'Activity', 'End event']);
  assert.deepEqual(links.rows[3], ['Proof approval', 't3', 'review', 'done', 'Pass', 'CONDITION', 'coverage < 280']);
  assert.deepEqual(links.rows[5].slice(2, 5), ['edit', 'proof', 'Reprint']);
});

test('keep parallel links and block internals on their own boards', async () => {
  const { view, facts, also } = await read(dispatch);
  assert.deepEqual(view.boards.map(b => b.name), ['Dispatch', 'Dispatch / Packing']);
  assert.equal(facts.Transitions, 6);
  assert.match(view.boards[0].svg, /Label &amp; send/);
  assert.doesNotMatch(view.boards[0].svg, /Wrap books/);
  assert.match(view.boards[1].svg, /Wrap books/);
  assert.match(view.boards[1].svg, /Wrapped/);
  assert.equal(also[0].view.sheets[0].rows.find(row => row[1] === 'box')[5], 'pack');
  const broken = await read(dispatch.replace('To="join"', 'To="seal"'));
  assert.equal(broken.facts['Unresolved transitions'], 1);
  assert.equal(broken.facts.Transitions, 5);
});

test('treat names and expressions as inert text and preserve full values in Details', async () => {
  const label = '<script>danger()</script>' + 'a'.repeat(256);
  const source = proof.replace('Print proof', label.replaceAll('<', '&lt;').replaceAll('>', '&gt;'))
    .replace('<Expression>coverage &lt; 280</Expression>', '<![CDATA[<img src="x"/>]]>');
  const { view, also } = await read(source);
  assert.doesNotMatch(view.boards[0].svg, /<script|<img|a{100}/);
  assert.match(view.boards[0].svg, /&lt;img/);
  assert.equal(also[0].view.sheets[0].rows[2][2], label);
  assert.equal(also[0].view.sheets[1].rows[3][6], '<img src="x"/>');
});

test('reject unrelated, truncated, ambiguous and oversized inputs before layout', async () => {
  await assert.rejects(read(proof.replace(ns, 'urn:other')), /Not an XPDL/);
  await assert.rejects(read(proof.split('</Package>')[0]), /Truncated/);
  await assert.rejects(read('<!DOCTYPE Package [<!ENTITY a "b">]>' + proof), /document types/);
  await assert.rejects(read(proof.replace('Id="edit"', 'Id="proof"')), /duplicate/);
  await assert.rejects(read(proof.replace('<Activities>', '<Activities>' + '<Activity/>'.repeat(201))), /too large/);
  await assert.rejects(read(proof.replace('<Transitions>', '<Transitions>' + '<Transition/>'.repeat(321))), /too large/);
  await assert.rejects(read('<a/>'.repeat(80001)), /Too many/);
  await assert.rejects(read(Buffer.alloc(8 * 1024 * 1024 + 1)), /too large/);
});
