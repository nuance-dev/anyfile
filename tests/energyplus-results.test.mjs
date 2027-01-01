import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/energyplus-results/meta.ts';
import open from '../src/formats/energyplus-results/open.ts';

const sample = name => readFileSync(new URL('../samples/energyplus-results/' + name, import.meta.url), 'utf8');
const eso = sample('atrium.eso'), mtr = sample('lighting.mtr');
const read = text => open(meta[0].id, { bytes: Buffer.from(text) });
const header = eso.slice(0, eso.indexOf('18,2,'));
const run = '1,Test,0,0,0,0\n';
const file = (defs, body) => header + defs + '\nEnd of Data Dictionary\n' + run + body + '\nEnd of Data\n';
const first = '2,1,12,31,0,24,0,60,Tuesday\n';

test('one output format, recognized without a filename and distinct from other EnergyPlus text', () => {
  const all = meta.map(meta => ({ meta, family: 'energyplus-results' }));
  for (const text of [eso, mtr]) assert.equal(detect(all, 'unknown', Buffer.from(text))[0].meta.id, 'energyplus-results');
  for (const text of ['Version,25.2;', 'Program Version,EnergyPlus,25.2\nOutput:Variable,*,Zone Mean Air Temperature;', '1,2,3']) {
    assert.deepEqual(detect(all, 'unknown', Buffer.from(text)), []);
    assert.throws(() => read(text));
  }
});

test('zone readings share a temperature scale, with a separate daily mean and timed extremes', () => {
  const { view, also, facts } = read(eso.replaceAll('\n', '\r\n'));
  assert.equal(view.kind, 'chart');
  assert.match(view.y, /Zone Mean Air Temperature · Hourly · C/);
  assert.deepEqual(view.series.map(s => s.name), ['ATRIUM', 'STUDIO']);
  assert.deepEqual([...view.series[0].x], Array.from({ length: 24 }, (_, i) => i + 1));
  assert.equal(view.series[0].y[14], 27.6);
  assert.equal(view.series[1].y[14], 23.7);
  assert.equal(facts.Readings, 49);
  const [readings, runs, extrema] = also[0].view.sheets;
  assert.equal(runs.rows[1][1], 'Summer design day');
  assert.deepEqual(readings.rows[47].slice(5), [24,'h',7,12,24,0,60,0,'Monday',18]);
  assert.deepEqual(extrema.rows[1].slice(5), [19.8,null,null,5,60,27.6,null,null,15,60,86]);
  assert.equal(also[1].view.series[0].y[0], 23.2875);
});

test('subhourly end times, exponents and cumulative meter readings are preserved', () => {
  const { view, also } = read(mtr);
  assert.deepEqual([...view.series[0].x.slice(0,4)], [5.25,5.5,5.75,6]);
  assert.equal(view.series[1].y[6], 90000);
  assert.deepEqual([...also[1].view.series[0].x], [6,7,8,9]);
  assert.equal(also[1].view.series[0].y.at(-1), 2100000);
  assert.equal(also[0].view.sheets[0].rows.length, 37);
});

test('separate repeated environments and units, accept old variable 6, follow the clock over New Year', () => {
  const defs = '6,2,Roof,Temperature [C] !Hourly\n900,1,Electricity:Facility [J] !Hourly';
  const body = first + '6,-4\n900,3000\n2,2,1,1,0,1,0,60,Wednesday\n6,-3\n' + run + first + '6,0';
  const { view, also, facts } = read(file(defs, body).replace('6,1,Calendar Year of Simulation[]\n',''));
  assert.equal(facts.Runs, 2);
  assert.deepEqual([...view.series[0].x], [24,25]);
  assert.deepEqual([...view.series[0].y], [-4,-3]);
  assert.deepEqual(also.slice(1).map(x => x.view.series[0].y[0]), [3000,0]);
});

test('monthly, run period and annual summaries keep the appropriate date components', () => {
  const defs = '20,9,A,Load [W] !Monthly\n21,11,A,Load [W] !RunPeriod\n22,11,A,Load [W] !Annual';
  const summary = '100,0,1,1,1,60,250,7,12,16,30';
  const { view, also } = read(file(defs, '4,31,1\n20,85,0,1,1,60,210,24,14,30\n5,365\n21,' + summary + '\n6,2025\n22,' + summary));
  assert.equal(view.series[0].x[0],31);
  assert.deepEqual(also.slice(1).map(a => a.view.series[0].x[0]), [365,2025]);
  const stats = also[0].view.sheets[2].rows;
  assert.deepEqual(stats[1].slice(10), [210,null,24,14,30,20]);
  assert.deepEqual(stats[2].slice(10), [250,7,12,16,30,21]);
});

test('all readings remain available when the legend fills up', () => {
  const ids = Array.from({ length: 10 }, (_, i) => i + 10);
  const output = read(file(ids.map(i => i + ',2,Zone ' + i + ',Temperature [C] !Hourly').join('\n'), first + ids.map(i => i + ',21').join('\n')));
  assert.equal(output.view.series.length, 8);
  assert.equal(output.also[0].view.sheets[0].rows.length, 11);
  assert.equal(output.facts['Table only'], '2 series');
});

test('reject malformed values, report IDs, time context, truncation and invalid summaries', () => {
  for (const text of [
    eso.replace('18,21\n','18,1e999\n'), eso.replace('18,21\n','18,\n'), eso.replace('18,21\n','19,21\n'),
    eso.replace('71,2,STUDIO','18,2,STUDIO'), eso.replace('7,12,0,1,','2,31,0,1,'), eso.replace('60.00','61.00'),
    eso.replace('18,21\n',run + '18,21\n'), eso.replace('18,21\n','18,21\n18,23\n'), eso.replace('!Hourly','!Monthly'),
    eso.replace('27.6,15,60','27.6,15')
  ]) assert.throws(() => read(text));
  assert.equal(read(eso.split('\nEnd of Data\n')[0]).facts.Simulation, 'Stopped before the end');
  assert.equal(read(file('7,1,Gas [J] !Hourly', first)).facts.Reports, 1);
});

test('bound input bytes, individual records, dictionary size and expanded output', () => {
  assert.throws(() => open(meta[0].id, { bytes: new Uint8Array(32 * 1024 * 1024 + 1) }), /MiB/);
  assert.throws(() => read(eso.replace('ATRIUM', 'A'.repeat(2048))), /record limit/);
  const defs = Array.from({length: 10001}, (_, i) => (10 + i) + ',1,Gas [J] !Hourly').join('\n');
  assert.throws(() => read(file(defs, first)), /dictionary/);
  const body = Array.from({length: 50000}, (_, i) => '2,' + (i+1) + ',1,1,0,1,0,60,Monday\n10,1').join('\n');
  assert.throws(() => read(file('10,2,Room,' + 'x'.repeat(500) + ' [C] !Hourly',body)), /readings/);
});
