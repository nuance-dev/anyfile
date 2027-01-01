import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import open from '../src/formats/bedrock-texture-set/open.ts';
import { png } from '../src/formats/voxels-blocks/png.ts';
import { crc32 } from '../src/formats/archives/crc.ts';

const id = 'bedrock-texture-set', mer = 'metalness_emissive_roughness', mers = mer + '_subsurface';
const read = name => readFileSync('samples/' + id + '/' + name);
const bytes = set => Buffer.from(JSON.stringify({ format_version: '1.21.30', 'minecraft:texture_set': set }));
const run = (set, sibling = async () => null) => open(id, { bytes: bytes(set), sibling });
const picture = (o, k) => png(o.view.images[k].data);
const pixel = (image, x = 0, y = 0) => {
  const i = (image.w * y + x) * 4;
  return [...image.rgba.subarray(i, i + 4)];
};

test('real detector recognises a renamed set and leaves ordinary JSON alone', async () => {
  const all = [];
  for (const family of readdirSync('src/formats')) {
    if (!existsSync('src/formats/' + family + '/meta.ts')) continue;
    for (const meta of (await import('../src/formats/' + family + '/meta.ts')).default) all.push({ family, meta });
  }
  assert.equal(all.filter(x => x.meta.id === id).length, 1);
  assert.equal(detect(all, 'renamed', read('copper.texture_set.json'))[0].meta.id, id);
  for (const s of ['{"color":[0,0,0,255]}', '{"minecraft:texture_set":{}}', '{"nested":' + bytes({color:'a'}) + '}'])
    assert.ok(!detect(all, 'input.json', Buffer.from(s)).some(x => x.meta.id === id));
});

test('exact array, ARGB and MER values survive into the image swatches', async () => {
  const o = await open(id, { bytes: read('copper.texture_set.json') });
  assert.deepEqual(pixel(await picture(o, 'Color')), [216,121,77,255]);
  for (const [k,v] of Object.entries({ Metalness: 255, Emissive: 0, Roughness: 95 }))
    assert.deepEqual(pixel(await picture(o,k)), [v,v,v,255]);
  const h = await run({ color: '#80402010', heightmap: '#2f' });
  assert.deepEqual(pixel(await picture(h, 'Color')), [64,32,16,128]);
  assert.deepEqual(pixel(await picture(h, 'Height')), [47,47,47,255]);
  assert.ok(!h.view.images.Material);
});

test('each original PNG pixel and all four raw MERS channels round-trip', async () => {
  const o = await open(id, { bytes: read('lantern.texture_set.json'), sibling: async name => name.endsWith('.png') ? read(name) : null });
  assert.deepEqual(await picture(o,'Color'), await png(read('_glaze.png')));
  const src = await png(read('_inlay.png'));
  for (const [k,name] of ['Metalness','Emissive','Roughness','Subsurface'].entries()) {
    const map = await picture(o,name);
    for (let i = 0; i < 32*32; i++) {
      const v = src.rgba[i*4+k];
      assert.deepEqual(pixel(map,i%32,i>>5), [v,v,v,255]);
    }
  }
  const ball = await picture(o,'Material');
  assert.deepEqual(pixel(ball), [0,0,0,0]);
  assert.ok(pixel(ball,224,224)[1] > 200);
});

test('lighting responds independently to MER and respects subsurface ties', async () => {
  const render = async (m,e,r,s) => (await picture(await run({ color: [95,55,40,155], [mers]: [m,e,r,s] }), 'Material')).rgba;
  const base = await render(0,0,100,0);
  assert.equal(base[(224*448+224)*4+3],155);
  for (const values of [[245,0,100,0],[0,100,100,0],[0,0,210,0],[0,0,100,120]])
    assert.ok(!Buffer.from(base).equals(await render(...values)));
  assert.deepEqual(await render(100,0,100,100),await render(0,0,100,100));
  assert.deepEqual(await render(101,0,100,100),await render(101,0,100,0));
});

test('TGA takes priority, uses BGR, flips bottom-up and ignores normal alpha', async () => {
  const b = Buffer.alloc(26);
  b.set([2],2); b.set([1,0,2,0,32,8],12); b.set([1,2,3,4,5,6,7,8],18);
  const o = await run({ color:'test', normal:'test' },async name => { assert.equal(name,'test.tga'); return b; });
  assert.deepEqual(pixel(await picture(o,'Color')), [7,6,5,8]);
  assert.deepEqual(pixel(await picture(o,'Normal'),0,1), [3,2,1,255]);
});

test('missing layers are disclosed and never guessed', async () => {
  const o = await run({ color:'absent', [mer]:[20,45,80] });
  assert.match(o.facts.Preview,/absent/);
  assert.ok(!o.view.images.Material && !o.view.images.Color && o.view.images.Emissive);
  const alone = await run({ color:'absent', [mer]:'gone' });
  assert.deepEqual(alone.view.sheets[0].rows.slice(1), [['Color', 'absent'], ['Metalness, emissive, roughness', 'gone']]);
});

test('bad schema, lengths, paths and invalid texture headers fail closed', async () => {
  let calls = 0;
  for (const color of ['../up','a/b','https://bad','\\path','%2e','NUL','a'.repeat(129),'<img>', '#123456', [0,0,1], [1,1,1,256], [1.5,0,0,0], null])
    await assert.rejects(run({ color }, async () => { calls++; return null; }));
  assert.equal(calls,0);
  for (const props of [{[mer]:[0,0,0,0]}, {[mers]:[0,0,0]}, {[mer]:null,[mers]:null}, {normal:'x',heightmap:5}, {normal:[1,1,1]}])
    await assert.rejects(run({ color:'#FF123456', ...props }));
  await assert.rejects(open(id, {bytes: Buffer.alloc(65537)}), /large/);
  const b = read('_glaze.png');
  const set = data => run({color:'test'},async name => name.endsWith('.png') ? data : null);
  await assert.rejects(set(b.subarray(0, 42)));
  b.writeUInt32BE(0xffffffff,16);
  await assert.rejects(set(b), /Damaged/);
  b.writeUInt32BE(crc32(b.subarray(12,29)) >>> 0,29);
  await assert.rejects(set(b), /dimensions/);
  await assert.rejects(set(Buffer.alloc(5*1024*1024+1)), /large/);
  await assert.rejects(run({color:'test'}, async () => Buffer.alloc(3)));
});

test('a valid CRC cannot hide excess decompressed pixels or duplicate headers', async () => {
  const b = read('_glaze.png');
  const load = data => run({color:'test'}, async name => name.endsWith('.png') ? data : null);
  await assert.rejects(load(Buffer.concat([b.subarray(0,33), b.subarray(8)])), /chunk/);
  b.writeUInt32BE(1,16);
  b.writeUInt32BE(crc32(b.subarray(12,29)) >>> 0,29);
  await assert.rejects(load(b), /Excess/);
});

test('all PNG row predictors preserve RGB samples and reject unknown filters', async () => {
  const b = read('_glaze.png'), head = b.subarray(0,33);
  head.writeUInt32BE(2,16); head.writeUInt32BE(2,20); head[25] = 2;
  head.writeUInt32BE(crc32(head.subarray(12,29)) >>> 0,29);
  const load = (filter, delta) => {
    const z = deflateSync(Uint8Array.of(0,10,20,30,40,50,60,filter,...delta));
    const chunk = Buffer.alloc(z.length+12);
    chunk.writeUInt32BE(z.length); chunk.write('IDAT',4); z.copy(chunk,8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4,-4)) >>> 0,chunk.length-4);
    return run({ color:'tile' }, async name => name.endsWith('.png') ? Buffer.concat([head,chunk,b.subarray(-12)]) : null);
  };
  const deltas = [[20,30,40,50,60,70],[20,30,40,30,30,30],[10,10,10,10,10,10],[15,20,25,20,20,20],[10,10,10,10,10,10]];
  for (const [i,d] of deltas.entries()) {
    const map = await picture(await load(i,d),'Color');
    assert.deepEqual(pixel(map,0,1), [20,30,40,255]);
    assert.deepEqual(pixel(map,1,1), [50,60,70,255]);
  }
  await assert.rejects(load(5,deltas[0]), /filter/);
});
