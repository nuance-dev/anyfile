// node --test scripts/geotiff.test.mjs
// Original CC0 pixel ramps and coordinate examples, encoded in memory as classic TIFFs.
// GeoTIFF 1.1 §7.3 and Annex B, with point samples centred in their display pixels.
import assert from 'node:assert/strict';
import test from 'node:test';
import { writeArrayBuffer } from 'geotiff';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/sky-earth/meta.ts';
import film from '../src/formats/image-film/meta.ts';
import open from '../src/formats/sky-earth/open.ts';

const formats = [...meta.map(meta => ({ meta, family: 'sky-earth' })), ...film.map(meta => ({ meta, family: 'image-film' }))];
const rgb = Uint8Array.from({ length: 36 }, (_, i) => 7 * i);
const dem = Uint16Array.from({ length: 12 }, (_, i) => 100 + i * 10);
const geographic = { GTModelTypeGeoKey: 2, GeographicTypeGeoKey: 4326, ModelPixelScale: [.5, .25, 0], ModelTiepoint: [2, 1, 0, -120, 35, 0] };
const projected = { GTModelTypeGeoKey: 1, ProjectedCSTypeGeoKey: 32632, ProjLinearUnitsGeoKey: 9001 };

async function read(data, tags, edit) {
  const bytes = new Uint8Array(writeArrayBuffer(data.slice(), { width: 4, height: 3, ...tags }));
  edit?.(new DataView(bytes.buffer));
  const name = 'grid.tif', [first] = detect(formats, name, bytes);
  assert.equal(first.meta.id, 'geotiff');
  const result = await open(first.meta.id, { bytes, name, ext: 'tif', sibling: async () => null });
  assert.equal(result.view.kind, 'image');
  if (data === rgb) {
    assert.deepEqual([result.view.w, result.view.h], [4, 3]);
    assert.deepEqual([...result.view.rgba], [...rgb].flatMap((v, i) => i % 3 === 2 ? [v, 255] : [v]));
  }
  return result;
}

test('geographic area, including the default, uses the raster coordinates of the tiepoint', async () => {
  for (const tags of [geographic, { ...geographic, GTRasterTypeGeoKey: 1 }]) {
    const { facts } = await read(rgb, tags);
    assert.equal(facts.Place, '34.875°N 120°W');
  }
});

test('point samples span (0,0) to (3,2), with centre (1.5,1)', async () => {
  const { facts } = await read(rgb, { ...geographic, GTRasterTypeGeoKey: 2 });
  assert.equal(facts.Place, '35°N 120.250°W');
});

test('rotated point grid uses both affine axes for the half-cell offset and terrain spacing', async () => {
  // X = 500000 + 20 J, Y = 5200000 + 10 I. Outer edges begin at I = J = -0.5.
  const { facts, view, also } = await read(dem, { ...projected, GTRasterTypeGeoKey: 2,
    ModelTransformation: [0, 20, 0, 500000, 10, 0, 0, 5200000, 0, 0, 0, 0, 0, 0, 0, 1] });
  assert.equal(facts.Corner, '499990, 5199995');
  assert.equal(facts['One cell'], '10 m');
  assert.equal(facts.Heights, '100 to 210 m');
  assert.equal(view.aspect, .5);
  const mesh = also[0].view.meshes[0];
  assert.ok(mesh.indices.length && mesh.positions.every(Number.isFinite));
  assert.ok(mesh.positions.at(-1) > mesh.positions[2]);
});

test('invalid georeferencing leaves pixels visible without inventing a position', async () => {
  for (const scale of [[0, 1, 0], [Infinity, 1, 0], [1, NaN, 0], [1, 1e308, 0]]) {
    const { facts } = await read(rgb, { ...geographic, ModelPixelScale: scale });
    assert.equal(facts.Place, undefined);
    assert.ok(facts.Georeferencing);
  }
});

test('oblique area grid bounds include all four corners', async () => {
  // In raster order, the corners relative to the origin are (0,0), (12,16), (12,-9), (24,7).
  const { facts } = await read(rgb, { ...projected, GTRasterTypeGeoKey: 1,
    ModelTransformation: [3, 4, 0, 500000, 4, -3, 0, 5200000, 0, 0, 0, 0, 0, 0, 0, 1] });
  assert.equal(facts.Bounds, '500000, 5199991 to 500024, 5200016');
  assert.equal(facts.Corner, undefined);
});

test('geographic grey raster includes its centre across the antimeridian', async () => {
  const grey = Uint8Array.from({ length: 12 }, (_, i) => i * 20);
  const { facts, view } = await read(grey, { ...geographic, ModelTiepoint: [0, 0, 0, 179.5, -10, 0] });
  assert.equal(facts.Place, '10.375°S 179.500°W');
  assert.ok(view.rgba[0] < view.rgba.at(-4));
});

test('a damaged unused overview does not hide a complete first image', async () => {
  const { facts } = await read(rgb, geographic, v => {
    const le = v.getUint8(0) === 73, ifd = v.getUint32(4, le);
    v.setUint32(ifd + 2 + 12 * v.getUint16(ifd, le), v.byteLength + 1, le);
  });
  assert.equal(facts.Place, '34.875°N 120°W');
});
