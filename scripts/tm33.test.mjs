import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/tm33/meta.ts';
import open from '../src/formats/tm33/open.ts';

const fixture = name => readFileSync(new URL(`../samples/tm33/${name}.xml`, import.meta.url), 'utf8');
const arc = fixture('arc'), slot = fixture('slot');
const read = xml => open('tm33', { bytes: Buffer.from(xml) });
const svg = xml => read(xml).view.boards[0].svg;
const rows = xml => read(xml).also[0].view.sheets[0].rows;

test('recognizes luminous intensity XML without an extension, leaves unrelated documents alone', () => {
  const formats = meta.map(meta => ({ family: 'tm33', meta }));
  const id = s => detect(formats, 'untitled', Buffer.from(s))[0]?.meta.id;
  assert.equal(id(arc), 'tm33');
  assert.equal(id('<!-- fixture -->' + slot), 'tm33');
  assert.equal(id('<doc>' + arc + '</doc>'), undefined);
  assert.equal(id('<IESTM33><!--' + slot + '--></IESTM33>'), undefined);
  assert.equal(id(arc.replaceAll('LuminousIntensity', 'RadiantIntensity')), undefined);
});

test('polar geometry keeps the uplight and unequal opposite sides at 30 degrees', () => {
  const result = read(arc), chart = svg(arc);
  assert.equal(result.view.kind, 'boards');
  assert.equal(result.facts['Intensity readings'], 52);
  assert.deepEqual(rows(arc)[3], [30, 785, 372, 201, 372]);
  assert.match(chart, /785 cd/);
  // Radius 250 at 800 cd. The left side is 201 cd, the right side 785 cd.
  assert.match(chart, /L-31\.41 54\.4L/);
  assert.match(chart, /L122\.66 212\.45L/);
  assert.match(chart, /L0 -50'/); // 160 cd at the zenith
  const reversed = arc.match(/<IntData .*?<\/IntData>/g).reverse();
  const shuffled = arc.replace(/<IntData .*?<\/IntData>/g, () => reversed.shift());
  assert.deepEqual(read(shuffled), result);
});

test('scales each value once and draws a third section for the off-axis peak', () => {
  const chart = svg(slot);
  assert.match(chart, /945 cd/);
  assert.match(chart, /H 45° +V 30°/);
  assert.match(chart, /225° +\/ +45°/);
  assert.match(chart, /L-118\.12 204\.6L/);
  assert.match(chart, /L118\.12 204\.6L/);
  assert.deepEqual(rows(slot)[3], [30, 670, 945, 380]);
  const unmirrored = svg(slot.replace('Symm_Quad', 'Symm_None'));
  assert.doesNotMatch(unmirrored, /L-118\.12 204\.6L/);
  assert.match(unmirrored, /— +\/ +45°/);
  assert.deepEqual(rows(slot.replace('>1890<', '>1.89E3<')), rows(slot));
});

test('separates emitters and escapes labels in SVG', () => {
  const emitter = slot.match(/<Emitter>[\s\S]*?<\/Emitter>/)[0];
  const xml = slot.replace('Slot downlight', '&lt;script&gt;')
    .replace('</Emitter>', '</Emitter>' + emitter.replace('>0.5<', '>1<'));
  const { view, also } = read(xml);
  assert.equal(view.boards.length, 2);
  assert.equal(also[0].view.sheets[1].rows[3][2], 1890);
  assert.doesNotMatch(view.boards[0].svg, /<script>/i);
  assert.match(view.boards[0].svg, /&lt;script&gt;/);
});

test('rejects malformed grids, unsupported coordinates, declarations and oversized inputs', () => {
  for (const xml of [slot.slice(0, -5), '<!DOCTYPE x>' + slot, slot.replace('IES_C', 'IES_B'),
    slot.replace('>21<', '>99999999<'), slot.replace('>7<', '>7.5<'), slot.replace('>0.5<', '>0<'),
    slot.replace('v="15"', 'v="0"'), slot.replace('v="15"', 'v="30.5"'), slot.replace('h="0"', 'h="361"'),
    slot.replace('>1890<', '>-1<'), slot.replace('>1890<', '>NaN<'), slot.replace('>1890<', '>1e500<'),
    slot.replace('>1890<', '><x>1890</x><'), slot.replace('>1890<', '><'), '<x/>'.repeat(200001)]) {
    assert.throws(() => read(xml));
  }
  assert.throws(() => open('tm33', { bytes: new Uint8Array(8 * 1024 * 1024 + 1) }), /too large/);
});

test('bilateral symmetry reflects only across the specified plane', () => {
  const aroundZero = svg(slot.replace('Symm_Quad', 'Symm_Bi_0'));
  assert.match(aroundZero, /— +\/ +0°/);
  assert.match(aroundZero, /270° +\/ +90°/);
  const aroundNinety = svg(slot.replace('Symm_Quad', 'Symm_Bi_90'));
  assert.match(aroundNinety, /180° +\/ +0°/);
  assert.match(aroundNinety, /— +\/ +90°/);
});
