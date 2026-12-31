import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/gdyn/meta.ts';
import open from '../src/formats/gdyn/open.ts';

const sample = readFileSync(new URL('../samples/gdyn/tapered-ink.gdyn', import.meta.url));
const read = data => open('gdyn', { bytes: Buffer.from(data), name: 'untitled' });
const preset = text => '(name "Ink") (opacity-output (use-pressure yes) (pressure-curve ' + text + '))';

test('recognizes the dynamics signature without an extension', () => {
  const all = [{ family: 'gdyn', meta: meta[0] }];
  assert.equal(detect(all, 'untitled', sample)[0]?.meta.id, 'gdyn');
  assert.deepEqual(detect(all, 'untitled', Buffer.from('# GIMP tool preset file')), []);
});

test('shows the matrix and all four enabled response tables, sample for sample', () => {
  const { view, facts, also } = read(sample);
  assert.equal(view.kind, 'doc');
  assert.equal(facts.Enabled, 4);
  assert.equal(view.html.match(/<polyline /g).length, 4);
  assert.equal(view.html.match(/<strong>On/g).length, 4);
  assert.equal(view.html.match(/<td>·/g).length, 73);
  assert.equal(also[0].view.kind, 'chart');
  const curves = also[0].view.series;
  assert.deepEqual(curves.map(s => s.name), ['Pressure → Opacity', 'Pressure → Size', 'Fade → Size', 'Direction → Angle']);
  for (const [j, fn] of [x => x*x, Math.sqrt, x => 1-x, x => x].entries()) {
    assert.equal(curves[j].y.length, 256);
    for (let i = 0; i < 256; i++) {
      assert.equal(curves[j].x[i], i / 255);
      assert.equal(curves[j].y[i], +fn(i / 255).toFixed(6));
    }
  }
});

test('uses saved samples even for smooth curves and ignores disabled mappings', () => {
  const { view, also } = read(preset('(curve-type smooth) (points 4 0 0 1 1) (n-samples 3) (samples 3 1 0.25 0)') +
    ' (angle-output (use-wheel no) (wheel-curve (samples 2 1 0)))');
  assert.match(view.html, /points="0.00,0.00 120.00,90.00 240.00,120.00"/);
  assert.equal(also[0].view.series.length, 1);
});

test('escapes names, distinguishes missing switches and never invents a response', () => {
  const { view, facts, also } = read('(name "A (#) <img>") # (use-fade yes)\n(size-output (use-pressure yes) (use-tilt no))');
  assert.match(view.html, /A \(#\) &lt;img&gt;/);
  assert.equal(view.html.match(/<td>–/g).length, 5);
  assert.equal(facts['Enabled without samples'], 1);
  assert.doesNotMatch(view.html, /<svg|<img/);
  assert.equal(also, undefined);
  assert.equal(read('(name "Off")(flow-output (use-pressure no))').facts.Enabled, 0);
});

test('rejects truncated, ambiguous, oversized or nonnumeric data', () => {
  for (const broken of [
    '# GIMP dynamics file', '(name "x") (bogus-output (use-pressure yes))',
    '(name "x") (opacity-output (use-pressure yes) (use-pressure no))',
    '(name "x") (opacity-output (use-pressure maybe))',
    sample.toString().slice(0, -80), '(group '.repeat(1000), '(name "broken)',
    preset('(samples 4294967295 1 0)'), preset('(samples 2 NaN 1)'), preset('(samples 2 0 -1)'),
    preset('(samples 2 0 1.1)'), preset('(n-samples 4) (samples 2 0 1)'),
    preset('(samples 4097' + ' 0'.repeat(4097) + ')'), Buffer.alloc(2097153),
  ]) assert.throws(() => read(broken), /Invalid GIMP/);
});
