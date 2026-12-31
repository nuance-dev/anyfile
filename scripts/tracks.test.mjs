// Run with node --test scripts/tracks.test.mjs
import { deepStrictEqual, equal } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Data } from '../src/views/map-data.ts';
import open from '../src/formats/tracks/open.ts';

const read = name => {
  const bytes = new Uint8Array(readFileSync(new URL('../samples/tracks/' + name, import.meta.url)));
  const ext = name.split('.').pop();
  return open(ext, { name, ext, bytes });
};
const profile = (opened, name) => {
  const chart = opened.also.find(a => a.name === name)?.view;
  equal(chart?.kind, 'chart');
  equal(chart.x, 'Distance, m');
  equal(chart.series.length, 1);
  return chart.series[0];
};

test('GPX keeps disconnected paths and ignores the final empty segment for distance', async () => {
  const { view, facts } = await read('broken-ascent.gpx');
  equal(view.kind, 'map');
  equal(view.features.length, 1);
  deepStrictEqual(view.features[0].coords, [
    [[2, 1], [2, 1.001], [2, 1.002], [2, 1.003], [2, 1.004]],
    [[3, 8], [3, 8.001]],
  ]);
  equal(facts.Distance, '556 m');
});

test('GPX counts only observed ascents within continuous readings', async () => {
  const { facts } = await read('broken-ascent.gpx');
  equal(facts.Highest, '520 m');
  equal(facts.Climb, '42 m'); // 10 + 12 + 20, excluding both gaps
});

test('GPX preserves sea level, missing elevations and a break between slopes', async () => {
  const { x, y } = profile(await read('broken-ascent.gpx'), 'Elevation');
  deepStrictEqual(Array.from(x, Math.round), [0, 111, 222, 334, 445, 445, 445, 556]);
  deepStrictEqual([...y], [-10, 0, NaN, 100, 112, NaN, 500, 520]);
});

test('GPX without elevations still maps both paths without inventing a profile', async () => {
  const { view, facts, also } = await read('level-unknown.gpx');
  equal(view.kind, 'map');
  equal(facts.Distance, '334 m');
  equal(facts.Climb, undefined);
  equal(facts.Highest, undefined);
  deepStrictEqual(also, []);
});

test('GPX preserves a one-point segment as a dot between disconnected lines', async () => {
  const { view } = await read('level-unknown.gpx');
  const map = new Data(view.features, false);
  deepStrictEqual([...map.pll], [4.5, 1.5]);
  deepStrictEqual([...map.ll], [4, 1, 4, 1.001, 5, 2, 5, 2.002]);
  deepStrictEqual(Array.from(map.along(0), Math.round), [0, 111, 111, 334]);
});

test('TCX uses the recorded distance and breaks both sensor traces across a pause', async () => {
  const ride = await read('paused-ride.tcx');
  equal(ride.facts.Distance, '200 m');
  equal(ride.view.features[0].coords.length, 2);
  const altitude = profile(ride, 'Elevation'), pulse = profile(ride, 'Heart rate');
  deepStrictEqual([...altitude.x], [0, 100, 100, 100, 200]);
  deepStrictEqual([...altitude.y], [12, 14, NaN, 80, NaN]);
  deepStrictEqual(pulse.x, altitude.x);
  deepStrictEqual([...pulse.y], [110, 115, NaN, 120, 121]);
  equal(ride.facts.Climb, undefined);
});
