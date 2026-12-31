// node --test scripts/check-map-coordinates.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import open from '../src/formats/maps-vector/open.ts';
import { Data } from '../src/views/map-data.ts';
import { mercator } from '../src/views/map-shapes.ts';

async function map(id, name, text) {
  const bytes = text === undefined ? new Uint8Array(readFileSync('samples/maps-vector/' + name)) : new TextEncoder().encode(text);
  const { view, facts, also } = await open(id, { name, ext: name.split('.').at(-1), bytes, sibling: async () => null });
  assert.equal(view.kind, 'map');
  const data = new Data(view.features, !!view.projected);
  assert.ok(data.box.every(Number.isFinite));
  return { data, facts, also };
}
const geo = j => map('geojson', 'test.geojson', JSON.stringify(j));
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} vs ${b}`);
const named = name => ({ type: 'name', properties: { name } });

test('split route, heights, properties and station hits across the date line', async () => {
  const { data, also } = await map('geojson', 'dateline.geojson');
  assert.equal(data.plain, false);
  assert.deepEqual([...data.ll], [178, 12, 180, 13, 180, 13, 183, 15]);
  assert.deepEqual([...data.pll], [178, 12, 183, 15]);
  close(data.box[2] - data.box[0], 5 / 360);
  assert.equal(data.features[0].color, '#ca482d');
  assert.equal(data.features[1].coords[0][1][2], 7);
  assert.equal(data.pick(...mercator(183, 15), 1e-6, 4)?.f, 1);
  assert.equal(also[0].view.sheets[0].rows[1][0], 'Crossing');
});

test('invalid positions cannot turn a geographic map into a local grid or stretch its bounds', async () => {
  const { data, facts } = await map('geojson', 'mixed.geojson', `{
    "type":"MultiPoint","bbox":[-180,-90,180,90],
    "coordinates":[[179,1],[0,91],[-179,1],[-181,0],[1e400,0],[null,0],[0,"1"],[0,0,{}]]
  }`);
  assert.equal(data.plain, false);
  assert.deepEqual([...data.pll], [179, 1, 181, 1]);
  close(data.box[2] - data.box[0], 2 / 360);
  assert.ok(facts.Damage);
});

test('keep sound parts without joining across a bad vertex or promoting a hole', async () => {
  const hole = [[1,1],[1,2],[2,2],[1,1]], valid = [[3,3],[5,3],[5,5],[3,3]];
  const { data, facts } = await geo({ type: 'GeometryCollection', geometries: [
    { type: 'MultiLineString', coordinates: [[[1,1],null,[4,4]], [[5,6],[7,8]], [[9,10]]] },
    { type: 'MultiPolygon', coordinates: [[[[0,0],[6,0],[6,99],[0,0]],hole], [valid]] },
    { type: 'Polygon', coordinates: [[[1,1],[2,1],[2,2],[1,2]]] }
  ] });
  assert.deepEqual(data.features.map(f => f.coords), [[[[5,6],[7,8]]], [valid]]);
  assert.ok(facts.Damage);
});

test('sequences skip invalid latitudes and preserve both poles', async () => {
  const text = [-90, -91, 90].map(y => JSON.stringify({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [0, y] } })).join('\n');
  const { data, facts } = await map('geojsonseq', 'controls.geojsonl', text);
  assert.deepEqual([...data.pll], [0,-90,0,90]);
  assert.equal(facts.Shown, 2);
  assert.ok(facts.Damage);
});

test('a world band has nonzero area and the central hole stays empty', async () => {
  const { data } = await map('wkt', 'world-band.wkt');
  close(data.box[2] - data.box[0], 1);
  assert.equal(data.pick(...mercator(90, 0), 1e-6, 3)?.f, 0);
  assert.equal(data.pick(...mercator(0, 0), 1e-6, 3), null);
});

test('ordinary routes with two seam vertices still cross locally', async () => {
  const { data } = await geo({ type: 'LineString', coordinates: [[179,0],[180,0],[-180,0],[-179,0]] });
  close(data.box[2] - data.box[0], 2 / 360);
});

test('a custom MapInfo datum translates the equator point east', async () => {
  const { data } = await map('mapinfo-mif', 'datum-shift.mif');
  close(data.pll[0], Math.atan2(100, 6378137) * 180 / Math.PI);
  close(data.pll[1], 0);
});

test('geographic WKT with an offset prime meridian', async () => {
  const crs = named('GEOGCS["Offset",DATUM["Example",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Local",2.33],UNIT["degree",0.0174532925199433]]');
  const { data } = await geo({ type: 'Point', coordinates: [1,0], crs });
  close(data.pll[0], 3.33);
});

test('declared grids use their own units, unknown ones stay on plain paper', async () => {
  const point = { type: 'Point', coordinates: [500000, 0] };
  const { data } = await geo({ ...point, crs: named('EPSG:32631') });
  close(data.pll[0], 3);
  close(data.pll[1], 0);
  const local = await geo({ ...point, crs: named('EPSG:999999') });
  assert.equal(local.data.plain, true);
  assert.deepEqual([...local.data.pll], point.coordinates);
});

test('a failed conversion cannot corrupt a valid UTM point or rewrite its source', async () => {
  const { data, facts, also } = await geo({ type: 'MultiPoint', crs: named('EPSG:32631'), coordinates: [[500000,0], [1e30,0]] });
  assert.equal(data.plain, false);
  assert.equal(data.pll.length, 2);
  close(data.pll[0], 3);
  assert.ok(facts.Damage);
  assert.match(also.find(a => a.name === 'Source').view.text, /500000/);
});

test('declared WGS 84 uses the same checks as implicit WGS 84', async () => {
  const { data, facts } = await geo({ type: 'MultiPoint', crs: named('urn:ogc:def:crs:OGC::CRS84'), coordinates: [[30,40],[0,91]] });
  assert.deepEqual([...data.pll], [30,40]);
  assert.ok(facts.Damage);
});

test('null geometries stay empty without reporting damage', async () => {
  const { data, facts } = await geo({ type: 'Feature', properties: {}, geometry: null });
  assert.equal(data.features.length, 0);
  assert.equal(facts.Damage, undefined);
});

test('deep collections cannot obscure their valid siblings', async () => {
  const point = { type: 'Point', coordinates: [12,34] };
  let nested = point;
  for (let i = 0; i < 10; i++) nested = { type: 'GeometryCollection', geometries: [nested] };
  const { data, facts } = await geo({ type: 'GeometryCollection', geometries: [nested, point] });
  assert.deepEqual([...data.pll], [12,34]);
  assert.ok(facts.Damage);
});

test('a collection cannot bypass the geometry budget by nesting empty objects', async () => {
  const { MANY } = await import('../src/formats/maps-vector/kit.ts');
  const text = '{"type":"GeometryCollection","geometries":[' + '{},'.repeat(MANY) + '{}]}';
  await assert.rejects(map('geojson', 'large.geojson', text), /too many geometries/);
});
