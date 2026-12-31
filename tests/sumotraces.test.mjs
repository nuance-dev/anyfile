import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import meta from '../src/formats/sumotraces/meta.ts';
import open from '../src/formats/sumotraces/open.ts';

const sample = file => readFileSync(new URL('../samples/sumotraces/' + file, import.meta.url));
const fcd = steps => open('sumo-fcd', { bytes: Buffer.from('<fcd-export>' + steps + '</fcd-export>') });
const step = (time, attrs) => `<timestep time="${time}"><vehicle id="01" ${attrs}/></timestep>`;

test('recognize output roots through comments without claiming arbitrary XML', () => {
  for (const [i, root] of ['fcd-export', 'tripinfos'].entries()) {
    const bytes = Buffer.from(`<?xml version="1.0"?><!-- <net> --><${root}>`);
    assert.ok(meta[i].sniff(bytes, 'unknown'));
    assert.ok(!meta[i].sniff(Buffer.from(`<doc><${root}></${root}></doc>`), 'other.xml'));
  }
});

test('preserve sampled coordinates, times, and distinct actors with the same ID', () => {
  const { view, also } = open('sumo-fcd', { bytes: sample('junction.fcd.xml') });
  assert.ok(view.projected);
  assert.deepEqual(view.features.map(f => f.name), ['vehicle 01', 'vehicle 02', 'person 01']);
  assert.deepEqual(view.features[0].coords[0], [[-40, -4], [-20, -4], [-4, -4], [4, -12], [4, -28]]);
  assert.deepEqual(view.features[2].props, { 'Start (s)': 0, 'End (s)': 8, Samples: 5 });
  const { rows } = also[0].view.sheets[0];
  assert.equal(rows.length, 16);
  assert.deepEqual(rows[7].slice(0, 6), [4, 'vehicle', '01', -4, -4, 6]);
});

test('keep stationary points and split traces across gaps', () => {
  const pos = 'x="0" y="1"';
  const { view, facts } = fcd(step(0, pos) + step(1, pos) + step(2, 'x="1e999" y="0"') + step(3, 'x="4" y="0"'));
  assert.deepEqual(view.features.map(f => f.type), ['point', 'point']);
  assert.equal(view.features[0].props.Samples, 2);
  assert.equal(facts['Without usable coordinates'], 1);
  assert.deepEqual(fcd(step(0, 'speed="3.5"')).view.sheets[0].rows[1], [0, 'vehicle', '01', 3.5]);
});

test('keep trip metrics, device output, and passenger stages associated with their trips', () => {
  const [trips, details] = open('sumo-tripinfo', { bytes: sample('loop.tripinfo.xml') }).view.sheets;
  assert.deepEqual(trips.rows[2].slice(0, 8), ['02', 'vehicle', 5.5, 65.5, 60, 320, 0, 8]);
  assert.equal(details.rows[1][details.rows[0].indexOf('CO2_abs')], 52100);
  assert.deepEqual(details.rows[2].slice(0, 3), ['03', 'person', 'walk']);
  assert.equal(details.rows[2][details.rows[0].indexOf('CO2_abs')], null);
});

test('reject wrong roots, out-of-order steps, and excessive input', () => {
  assert.throws(() => open('sumo-tripinfo', { bytes: sample('junction.fcd.xml') }), /root/);
  assert.throws(() => fcd(step(2, '') + step(1, '')), /timestep/);
  assert.throws(() => fcd('<timestep time="0">' + '<vehicle id="a"/>'.repeat(50001) + '</timestep>'), /observations/);
  assert.throws(() => fcd('<a/>'.repeat(160001)), /too large/);
  assert.throws(() => fcd(' '.repeat(12 * 1024 * 1024)), /MiB/);
});
