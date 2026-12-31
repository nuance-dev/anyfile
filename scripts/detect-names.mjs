// node --test scripts/detect-names.mjs
// Original, hand-authored fixtures under the project's MIT licence. No external files or tools.
import assert from 'node:assert/strict';
import { readdirSync, existsSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { detect, exts } from '../src/core/detect.ts';

const all = [];
for (const family of readdirSync('src/formats')) {
  if (!existsSync(`src/formats/${family}/meta.ts`)) continue;
  for (const meta of (await import(`../src/formats/${family}/meta.ts`)).default) all.push({ family, meta });
}
const encode = text => new TextEncoder().encode(text);
async function view(id, name, bytes) {
  const [first] = detect(all, name, bytes.subarray(0, 65536));
  assert.equal(first?.meta.id, id, name);
  const open = (await import(`../src/formats/${first.family}/open.ts`)).default;
  return (await open(id, { name, bytes, ext: name.toLowerCase().split('.').pop(), sibling: async () => null })).view;
}

test('suffixes belong to the last path component and run longest first', () => {
  assert.deepEqual(exts('v1.2/archive.PkG.TaR.Gz'), ['pkg.tar.gz', 'tar.gz', 'gz']);
  assert.deepEqual(exts('v1.2\\README'), []);
  assert.deepEqual(exts('notes.CSV.bak'), ['csv.bak', 'bak']);
});

test('exact names and named variants work inside directories', async () => {
  const text = 'FROM scratch\nLABEL purpose="fixture"\n', bytes = encode(text);
  for (const name of ['Dockerfile', 'v1.2/CONTAINERFILE', 'dir\\Dockerfile.dev', 'v1.2/Containerfile.test']) {
    const v = await view('dockerfile', name, bytes);
    assert.equal(v.lang, 'dockerfile');
    assert.equal(v.text, text);
  }
  for (const name of ['MyDockerfile', 'Dockerfile.dev.bak', 'Dockerfile/README'])
    assert.ok(!detect(all, name, bytes).some(f => f.meta.id === 'dockerfile'), name);
});

test('mixed-case registered extensions work even without a sniff match', async () => {
  // A leading comment puts the YAML directive past the start-of-file sniff.
  const asset = (id, type, fields) => encode(`# Sample\n%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n--- !u!${id} &1\n${type}:\n  m_Name: Sample\n${fields}\n`);
  const material = asset(134, 'PhysicMaterial', '  dynamicFriction: 0.4\n  bounciness: 0.2');
  for (const name of ['Clay.physicMaterial', 'Clay.PHYSICMATERIAL', 'Clay.v2.physicmaterial']) {
    const v = await view('unity-asset', name, material);
    assert.equal(v.kind, 'tree');
    assert.equal(v.root.bounciness, 0.2);
  }
  const texture = asset(84, 'RenderTexture', '  m_Width: 32\n  m_Height: 16');
  assert.equal((await view('unity-asset', 'Surface.renderTexture', texture)).root.Width, 32);
  const controller = asset(221, 'AnimatorOverrideController', '  m_Controller: {fileID: 0}\n  m_Clips: []');
  assert.deepEqual((await view('unity-asset', 'Walk.OVERRIDECONTROLLER', controller)).root.Clips, []);
  for (const name of ['ClayphysicMaterial', 'Clay.physicMaterial.bak', 'Clay.physicMaterial2'])
    assert.ok(!detect(all, name, material).some(f => f.meta.id === 'unity-asset'), name);
});

test('aliases, compressed suffixes and a missing or unknown extension give the same records', async () => {
  const bytes = encode('{"town":"Hill","km":17}\n{"town":"Cove","km":31}\n'), gz = new Uint8Array(gzipSync(bytes));
  for (const name of ['route.JsOnL', 'route.NDJSON', 'route.v2.JsOnL.Gz', 'route.ndjson.gz', 'route', 'route.part', 'route.unknownsuffixlongerthananyregisteredextension']) {
    const v = await view('jsonl', name, /\.gz$/i.test(name) ? gz : bytes);
    assert.deepEqual(v.sheets[0].rows, [['town', 'km'], ['Hill', 17], ['Cove', 31]]);
  }
});

test('a signature survives a missing or misleading extension', async () => {
  // One RGB pixel encoded with QOI_OP_RGB, followed by the eight-byte end marker.
  const bytes = Uint8Array.of(113, 111, 105, 102, 0, 0, 0, 1, 0, 0, 0, 1, 3, 0, 254, 12, 34, 56, 0, 0, 0, 0, 0, 0, 0, 1);
  for (const name of ['pixel', 'pixel.QoI', 'pixel.qoi.CSV']) {
    const v = await view('qoi', name, bytes);
    assert.deepEqual([v.w, v.h, ...v.rgba], [1, 1, 12, 34, 56, 255]);
  }
});
