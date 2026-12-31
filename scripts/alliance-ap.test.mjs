import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/alliance-ap/meta.ts';
import open from '../src/formats/alliance-ap/open.ts';

const sample = name => readFileSync(new URL(`../samples/alliance-ap/${name}.ap`, import.meta.url), 'utf8');
const bridge = sample('bridge'), turn = sample('turn');
const read = text => open('alliance-ap', { bytes: Buffer.from(text), sibling: () => assert.fail('Unexpected file lookup') });
const registry = meta.map(meta => ({ family: 'alliance-ap', meta }));

test('recognises both physical versions without an extension and ignores logical views', () => {
  const id = text => detect(registry, 'drawing', Buffer.from(text))[0]?.meta.id;
  for (const file of [bridge, turn]) {
    assert.equal(id(file.replaceAll('\n', '\r\n')), 'alliance-ap');
    assert.equal(id(file.replace(',P,', ',L,')), undefined);
    assert.throws(() => read(file.replace(',P,', ',L,')));
  }
  assert.equal(id('V ALLIANCE : 6\n'), undefined);
  assert.equal(id('magic\ntech example\n'), undefined);
});

test('AP 6 preserves file coordinates, turns y up and keeps coincident contacts', () => {
  const { view, facts, also } = read(bridge);
  assert.equal(view.kind, 'boards');
  assert.equal(facts.Layers, 7);
  assert.equal(facts.Segments, 17);
  const svg = view.boards[0].svg;
  assert.equal(svg.match(/<line /g).length, 17);
  assert.equal(svg.match(/<circle /g).length, 14);
  assert.match(svg, /<line x1="40" y1="700" x2="1240" y2="700" [^>]*stroke-width="60"/);
  assert.match(svg, /<line x1="40" y1="100" x2="1240" y2="100"/);
  assert.match(svg, /<circle cx="340" cy="400"/);
  const [runs, points] = also[0].view.sheets;
  assert.deepEqual(runs.rows[8], ['POLY', 'mid', 6000, 800, 6000, 4000, 200]);
  assert.deepEqual(points.rows.filter(r => r[3] === 2000).map(r => r[1]), ['CONT_POLY', 'CONT_VIA']);
});

test('setup 2 expands horizontal and vertical lengths and locates connectors', () => {
  const result = read(turn);
  const [runs, points] = result.also[0].view.sheets;
  assert.deepEqual(runs.rows[1], ['ALU1', 'signal', 2, 8, 36, 8, 4]);
  assert.deepEqual(runs.rows[2], ['ALU2', 'signal', 36, 8, 36, 30, 2]);
  assert.deepEqual(points.rows[1], ['Connector', 'ALU1', 'signal', 2, 8]);
  assert.deepEqual(points.rows[3], ['Pattern', 'CONT_VIA', '*', 36, 8]);
  assert.match(result.view.boards[0].svg, />signal<\/text>/);
});

test('escapes untrusted labels, reports skipped instances and never loads models', () => {
  const result = read(bridge.replace(',vss,', ',<x>&,').replace('EOF', 'I 0,0,test,missing,NOSYM\nEOF'));
  assert.equal(result.facts['Record types omitted'], 'I');
  assert.match(result.view.boards[0].svg, /&lt;x&gt;&amp;/);
  assert.doesNotMatch(result.view.boards[0].svg, /<x>|missing/);
});

test('rejects incomplete, malformed and excessive inputs', () => {
  for (const file of [
    bridge.split('\n').slice(0, 3).join('\n') + '\nEOF', bridge.replace('EOF', ''), bridge + 'EOF',
    bridge.replace('A 0,0,8000', 'A 0,0,0'), bridge.replace(',400,vss', ',0,vss'),
    bridge.replace('8000,400,400', '8000,401,400'), bridge.replace('RIGHT', 'UP'),
    bridge.replace('8000', '1000000001'), bridge.replace('V 1000', 'V nan'),
    turn.replace('34,4,H', '-1,4,H'), turn.replace('H,ALU1', 'Z,ALU1'),
    bridge.replace('vss', 'x'.repeat(1025)), bridge + '\n'.repeat(50000),
    bridge.replace('EOF', Array.from({ length: 65 }, (_, i) => `S 0,0,1,0,1,*,RIGHT,L${i}`).join('\n') + '\nEOF'),
  ]) assert.throws(() => read(file), /Invalid or incomplete/);
  assert.throws(() => open('alliance-ap', { bytes: Buffer.alloc(8 * 1024 * 1024 + 1) }), /too large/);
});
