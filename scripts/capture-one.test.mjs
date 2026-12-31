import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/capture-one/meta.ts';
import open from '../src/formats/capture-one/open.ts';

const sample = name => readFileSync(new URL('../samples/capture-one/' + name, import.meta.url));
const read = bytes => open(meta[0].id, { bytes, name: 'untitled' });
const style = entries => read(Buffer.from('<SL Engine="1300">' + entries + '</SL>'));

test('detects a renamed style and plots recorded curve points', () => {
  const bytes = sample('soft-contrast.costyle');
  assert.ok(meta[0].sniff(bytes, 'untitled'));
  assert.ok(!meta[0].sniff(Buffer.from('<?xml version="1.0"?><SL/>'), 'other.xml'));
  const { view, facts } = read(bytes);
  assert.equal(facts.Adjustments, 8);
  assert.equal(view.html.match(/<circle /g).length, 16);
  assert.match(view.html, /cx="50" cy="162"/);
  assert.match(view.html, /<dt>0.25<\/dt><dd>0.19<\/dd>/);
  assert.match(view.html, /<dt>Saturation<\/dt><dd>-5<\/dd>/);
});

test('reads a single-tool preset without curves', () => {
  const { view, facts } = read(sample('fine-detail.copreset'));
  assert.equal(facts.Adjustments, 3);
  assert.match(view.html, /<dt>Sharpening Radius<\/dt><dd>0.65<\/dd>/);
  assert.doesNotMatch(view.html, /<svg/);
});

test('escapes content and skips malformed curves without losing valid edits', () => {
  const { view, facts } = style('<E K="Name" V="&lt;script&gt;"/><E K="FilmCurve" V="&lt;img&gt;"/>' +
    '<E K="GradationCurveY" V="0,1;1,0"/><E K="GradationCurve" V="0,0;1,NaN"/>' +
    '<E K="GradationCurveBlue" V="0,0;0.5,1;0.3,0.9"/>');
  assert.equal(facts['Entries omitted'], 2);
  assert.match(view.html, /Luma/);
  assert.match(view.html, /points="0,0 200,200"/);
  assert.doesNotMatch(view.html, /<script|<img|NaN/);
});

test('rejects oversized, empty and truncated styles', () => {
  assert.throws(() => read(Buffer.alloc(512 * 1024 + 1)), /too large/);
  assert.throws(() => style('<E K="Brightness" V="1"/>'.repeat(513)), /Too many/);
  assert.throws(() => style('<E K="Name" V="Only metadata"/>'), /No readable/);
  assert.throws(() => read(sample('fine-detail.copreset').subarray(0, -4)), /Invalid/);
});
