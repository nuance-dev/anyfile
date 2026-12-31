// node --test scripts/layers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import photoshop from '../src/formats/photoshop/open.ts';
import art from '../src/formats/art-layers/open.ts';
import { png } from '../src/formats/art-layers/png.ts';

const psd = readFileSync('samples/photoshop/sailboat.psd');
const ora = new Uint8Array(readFileSync('samples/art-layers/sailboat.ora'));
const palette = { b: '205090ff', w: 'ffffffff', s: 'ffc020ff', r: 'e03030ff' };
const scene = ['bbbwwbbb', 'bbbswbbb', 'bbsswbbb', 'bssswbbb', 'bssswbbb', 'brrrrrrb', 'bwbrrbwb', 'bbbwbbbw'];
const pixel = (v, x, y) => Buffer.from(v.rgba.buffer, v.rgba.byteOffset + 4 * (y * v.w + x), 4).toString('hex');
function boat({ view, facts }, count = 6) {
  assert.deepEqual([view.kind, view.w, view.h, facts.Layers], ['image', 8, 8, count]);
  const v = view.blob ? png(view.blob.data) : view;
  scene.forEach((line, y) => [...line].forEach((c, x) => assert.equal(pixel(v, x, y), palette[c], `pixel (${x}, ${y})`)));
}

// Strip the final raw RGB composite (compression word and three 8 × 8 planes).
const layers = psd.subarray(0, -(2 + 3 * 8 * 8));
test('PSD hidden children and closed folders, cropped sail and waves', async () => {
  boat(await photoshop('psd', { bytes: new Uint8Array(psd) }));
  const o = await photoshop('psd', { bytes: new Uint8Array(layers) });
  assert.equal(o.facts.Shown, 'Built from layers');
  boat(o);
  // Hidden paint still belongs in the individual layer pages.
  assert.equal(o.also[0].view.count, 6);
  const flag = await o.page(1);
  assert.equal(flag.name, 'Flag');
  assert.equal(pixel(flag.image, 0, 0), '00ff00ff');
});

test('PSD alternate folder markers do not count as artwork', async () => {
  const bytes = Buffer.from(layers.toString('latin1').replaceAll('8BIMlsct', '8BIMlsdk'), 'latin1');
  boat(await photoshop('psd', { bytes: new Uint8Array(bytes) }));
});

function rebuild(change = xml => xml) {
  const files = unzipSync(ora);
  delete files['mergedimage.png'];
  files['stack.xml'] = strToU8(change(strFromU8(files['stack.xml']), files));
  return art('openraster', { bytes: zipSync(files, { level: 0 }) });
}
const noOffsets = xml => xml.replace(' x="3" y="-2"', '');
test('ORA legacy stack coordinates never displace painted children', async () => {
  boat(await art('openraster', { bytes: ora }));
  const o = await rebuild();
  assert.ok(o.view.rgba);
  boat(o);
});
test('ORA default isolation keeps the multiply hull off the sky backdrop', async () => {
  boat(await rebuild(noOffsets));
});
test('ORA auto stacks pass opacity to each child and ignore group mode', async () => {
  const o = await rebuild(() => `<image w="8" h="8"><stack>
    <stack isolation="auto" opacity="0.5" composite-op="svg:multiply">
      <layer src="data/Flag.png" opacity="0.5"/>
      <layer src="data/Flag.png"/>
    </stack>
    <layer src="data/Sky.png"/>
  </stack></image>`);
  // Combined green coverage is 1 - (1 - .25) * (1 - .5) = .625.
  assert.equal(pixel(o.view, 0, 0), '0cbd36ff');
  assert.equal(pixel(o.view, 2, 0), palette.b);
});
test('ORA skips invisible branches before reading their sources', async () => {
  const o = await rebuild((xml, files) => {
    delete files['data/Flag.png'];
    delete files['data/Draft.png'];
    return xml.replace('<stack>', '<stack><stack opacity="0"><layer src="missing.png"/></stack>');
  });
  assert.equal(o.facts['Not shown'], undefined);
  boat(o, 7);
});
test('ORA rejects fractional dimensions and omits invalid offsets', async () => {
  await assert.rejects(rebuild(xml => xml.replace('w="8"', 'w="8.5"')), /dimensions/);
  const o = await rebuild(xml => xml.replace('x="-1"', 'x="1.25"'));
  assert.equal(o.facts['Not shown'], 'some layers');
  assert.equal(pixel(o.view, 1, 6), palette.b);
});

test('ORA offset child across compositor bands on a wide canvas', async () => {
  const o = await rebuild(() => `<image w="8192" h="34"><stack>
    <stack><layer x="8190" y="31" src="data/Flag.png"/></stack>
  </stack></image>`);
  assert.equal(pixel(o.view, 8191, 31), '00ff00ff');
  assert.equal(pixel(o.view, 8191, 32), '00ff00ff');
  assert.equal(pixel(o.view, 8191, 33), '00000000');
});

test('ORA bounds fallback canvas, group work and nesting', async () => {
  const o = await rebuild(() => `<image w="8" h="8"><stack>
    ${'<stack>'.repeat(30)}<layer src="data/Flag.png"/>${'</stack>'.repeat(30)}
    <layer src="data/Sky.png"/>
  </stack></image>`);
  assert.equal(o.facts['Not shown'], 'some layers');
  assert.equal(pixel(o.view, 0, 0), palette.b);
  await assert.rejects(rebuild(() => '<image w="100000" h="100000"><stack/></image>'), /too big/);
  await assert.rejects(rebuild(() => `<image w="8000" h="8000"><stack>${'<stack/>'.repeat(5)}</stack></image>`), /isolated groups/);
});
