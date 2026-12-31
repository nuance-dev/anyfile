import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import test from 'node:test';
import { zipSync } from 'fflate';
import { detect } from '../src/core/detect.ts';
import { Xml, Zip } from '../src/core/bytes.ts';
import open from '../src/formats/intergeo/open.ts';

const sample = name => new Uint8Array(readFileSync(new URL('../samples/intergeo/' + name, import.meta.url)));
const diameter = sample('diameter.i2g'), standalone = sample('intergeo.xml');
const member = 'construction/intergeo.xml', xml = await new Zip(diameter).text(member);
const bytes = s => new TextEncoder().encode(s);
const read = data => open('intergeo', {
  name: 'figure.i2g', ext: 'i2g', bytes: typeof data === 'string' ? bytes(data) : data,
  sibling: () => assert.fail('Unexpected external read'),
});
function diagram({ view }) {
  assert.equal(view.kind, 'boards');
  const svg = view.boards[0].svg;
  assert.doesNotMatch(svg, /NaN|Infinity|<script|<image|href=/i);
  const root = Xml.parse(svg);
  const circles = root.all('circle').map(({ attr }) => [+attr.cx, +attr.cy, +attr.r]);
  return { circles, paths: root.all('path'), labels: root.all('text').map(t => t.text) };
}
const close = (a, b) => assert.ok(Math.abs(a - b) < .03, a + ' differs from ' + b);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test('real detector identifies the package without its name and leaves unrelated ZIPs alone', async () => {
  const all = [];
  for (const family of readdirSync(new URL('../src/formats/', import.meta.url))) {
    const file = new URL('../src/formats/' + family + '/meta.ts', import.meta.url);
    if (existsSync(file)) for (const meta of (await import(file)).default) all.push({ family, meta });
  }
  assert.equal(all.filter(a => a.meta.ext.includes('i2g')).length, 1);
  assert.equal(detect(all, 'unknown', diameter)[0].meta.id, 'intergeo');
  assert.equal(detect(all, 'intergeo.xml', standalone)[0].meta.id, 'intergeo');
  const other = zipSync({ 'notes.txt': bytes(member) }, { level: 0 });
  assert.ok(!detect(all, 'other.zip', other).some(a => a.family === 'intergeo'));
  await assert.rejects(read(other));
});

test('the diameter bisects the circle and homogeneous C lies on it', async () => {
  const result = await read(diameter);
  const { circles, paths, labels } = diagram(result);
  assert.equal(result.facts['Computed objects'], 6);
  assert.equal(paths.length, 4);
  assert.deepEqual(labels, ['A', 'B', 'C', 'M']);
  const [circle, a, b, c, m] = circles;
  close(distance(m, circle), 0);
  close(distance(a, b), circle[2] * 2);
  for (const p of [a, b, c]) close(distance(p, m), circle[2]);
  close(c[0], m[0] - .6 * circle[2]);
  close(c[1], m[1] - .8 * circle[2]);
  // Ignore a stale midpoint. The segment MC depends on M before its rule appears.
  const stale = xml.replace('<point id="M"><homogeneous_coordinates><double>0', '<point id="M"><homogeneous_coordinates><double>50');
  assert.notEqual(stale, xml);
  assert.deepEqual(diagram(await read(stale)), diagram(result));
});

test('circumcircle from three independent points agrees with the midpoint construction', async () => {
  const three = xml.replace(/<circle_by_center_and_point>[^]*?<\/circle_by_center_and_point>/,
    '<circle_by_three_points><circle out="true">omega</circle><point>A</point><point>B</point><point>C</point></circle_by_three_points>');
  assert.notEqual(three, xml);
  assert.deepEqual(diagram(await read(three)), diagram(await read(diameter)));
  const collinear = three.replace('<double>8</double>', '<double>0</double>');
  assert.equal((await read(collinear)).facts['Objects not drawn'], 1);
});

test('hidden guide still places the perpendicular foot on AB', async () => {
  const result = await read(standalone);
  assert.equal(result.facts.Hidden, 1);
  assert.equal(result.facts['Computed objects'], 4);
  const { circles: [a, b, p, h], paths } = diagram(result);
  assert.equal(paths.length, 2);
  const dx = b[0] - a[0], dy = b[1] - a[1];
  close((dx * (p[0] - h[0]) + dy * (p[1] - h[1])) / distance(a, b), 0);
  close(distance(a, h) + distance(h, b), distance(a, b));
});

test('initial geometry, safe style values and unsupported objects', async () => {
  const raw = xml.replace(/<constraints>[^]*?<\/constraints>/, '<constraints/>');
  assert.deepEqual(diagram(await read(raw)), diagram(await read(diameter)));
  const hostile = raw.replace('<label>A', '<label>&lt;script&gt;').replace('#148478', 'url(https://example.invalid/)')
    .replace('</elements>', '<locus id="other"/></elements>');
  const result = await read(hostile);
  assert.equal(result.facts['Objects not drawn'], 1);
  assert.equal(diagram(result).labels[0], '<script>');
  assert.doesNotMatch(result.view.boards[0].svg, /example\.invalid/);
});

test('cycles and dangling references omit dependent objects, preserving unrelated points', async () => {
  for (const id of ['M', 'unknown']) {
    const cycle = xml.replace(/<midpoint_of_line_segment>[^]*?<\/midpoint_of_line_segment>/,
      '<midpoint_of_two_points><point out="true">M</point><point>' + id + '</point><point>B</point></midpoint_of_two_points>');
    const result = await read(cycle);
    assert.equal(result.facts['Objects not drawn'], 3);
    assert.deepEqual(diagram(result).labels, ['A', 'B', 'C']);
  }
});

test('reject malformed packages, invalid coordinates and excessive inputs', async () => {
  const point = '<point id="A"><homogeneous_coordinates><double>1</double><double>2</double><double>0</double></homogeneous_coordinates></point>';
  const doc = s => '<construction><elements>' + s + '</elements><constraints/></construction>';
  for (const data of [diameter.slice(0, -15), doc(point), doc(point.replace('>0<', '>1e999<')),
    doc(point + point), doc('<point/>'.repeat(4097)), '<!DOCTYPE construction>' + xml,
    xml.slice(0, -20), zipSync({ [member]: new Uint8Array((2 << 20) + 1) })]) await assert.rejects(read(data));
  const forged = diameter.slice(), directory = forged.length - 22 - 46 - member.length;
  new DataView(forged.buffer).setUint32(directory + 24, 64, true);
  await assert.rejects(read(forged), { name: 'RangeError', message: 'too big to unpack here' });
});
