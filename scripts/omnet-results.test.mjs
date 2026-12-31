import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/omnet-results/meta.ts';
import open from '../src/formats/omnet-results/open.ts';

const read = text => open(meta[0].id, { bytes: Buffer.from(text) });
const sample = name => readFileSync(new URL('../samples/' + name, import.meta.url));
const result = name => sample('omnet-results/' + name);
const run = 'version 3\nrun R\n';
const rows = (table, name) => table.sheets.find(s => s.name === name).rows.slice(1);

test('recognises results without names and leaves existing .vec and .sca samples to their readers', async () => {
  const all = [];
  for (const family of readdirSync(new URL('../src/formats/', import.meta.url))) {
    const path = new URL('../src/formats/' + family + '/meta.ts', import.meta.url);
    if (existsSync(path)) for (const meta of (await import(path)).default) all.push({ family, meta });
  }
  const first = (name, bytes) => detect(all, name, bytes.subarray(0, 65536))[0]?.meta.id;
  for (const name of ['buffer.sca', 'relay.vec']) {
    for (const file of ['untitled', name]) assert.equal(first(file, result(name)), 'omnet-results');
  }
  for (const [path, id] of [
    ['ai-models/alice-words.vec', 'word-vectors'], ['vector-web/dusk.vec', 'flutter-vec'],
    ['image-8bit/sunflowers.sca', 'msx-sc10'], ['roms/moonlit-bay.vec', 'vectrex'],
  ]) {
    const bytes = sample(path);
    assert.equal(first(path, bytes), id);
    assert.throws(() => read(bytes));
  }
  assert.equal(meta[0].sniff(Buffer.from(run + 'attr experiment test\n')), false);
});

test('links both runs to their scalars, ordered configuration and exclusive histogram upper bounds', () => {
  const { view, facts } = read(result('buffer.sca'));
  assert.equal(view.kind, 'table');
  assert.equal(facts.Runs, 2);
  assert.deepEqual(rows(view, 'Scalars').filter(r => r[1] === 'dropped packets').map(r => r.slice(2)),
    [[4, 'packets', 'small'], [1, 'packets', 'large']]);
  assert.deepEqual(rows(view, 'Experiment').slice(3, 6), [
    ['small', 'Run attribute', 'replication', '#0'], ['small', 'Iteration variable', 'slots', '4'], ['small', 'Configuration', 'sim-time-limit', '12 s'],
  ]);
  assert.deepEqual(rows(view, 'Statistics')[1], ['Relay.queue', 'waiting time', 'mean', 1.5, 'ms', 'small']);
  const bins = rows(view, 'Bins');
  assert.deepEqual(bins[0].slice(2), ['-INF', 0, 0, 'ms', 'small']);
  assert.deepEqual(bins[2].slice(2), [1, 2, 6, 'ms', 'small']);
  assert.deepEqual(bins[5].slice(2), [4, '+INF', 0, 'ms', 'small']);
  for (const [run, count] of [['small', 16], ['large', 19]])
    assert.equal(bins.filter(r => r[6] === run).reduce((sum, r) => sum + r[4], 0), count);
});

test('plots interleaved queues at their own timestamps and keeps only observed samples in Data', () => {
  const { view, also, facts } = read(result('relay.vec'));
  assert.equal(view.kind, 'chart');
  assert.equal(view.y, 'Queue length (packets)');
  const [inlet, outlet] = view.series;
  assert.deepEqual([inlet.name, outlet.name], ['Relay.inlet', 'Relay.outlet']);
  assert.deepEqual([...inlet.x.slice(0, 5)], [0, .5, .5, .75, .75]);
  assert.deepEqual([...inlet.y.slice(0, 5)], [0, 0, 1, 1, 3]);
  assert.deepEqual([...outlet.x.slice(0, 3)], [0, 1.5, 1.5]);
  const data = rows(also[0].view, 'Samples');
  assert.equal(data.length, 23);
  assert.equal(facts.Samples, data.length);
  assert.deepEqual(data[1], [0, 0, 'packets', null, 'Queue length', 'Relay.outlet', '2', 'burst']);
  assert.deepEqual(data[6], [2, 7, 'packets', '9', 'Queue length', 'Relay.inlet', '1', 'burst']);
});

test('resets IDs and event order per run, handles v2 escapes, default and reordered columns', () => {
  const text = '# test\nversion 2\nrun a\nparam **.rate 2 Hz\nvector 0 M "a \\"quote\\"" VET\n' +
    '0 -1.5e-3 9007199254740993 2\nrun b\nvector 0 M new\\ value\nattr interpolationmode backward-sample-hold\n0 0 3\n0 1 5';
  const { view, also } = read(text.replaceAll('\n', '\r\n'));
  assert.deepEqual([...view.series[1].y], [3, 5, 5]);
  assert.deepEqual(rows(also[0].view, 'Samples')[0], [2, -.0015, '', '9007199254740993', 'a "quote"', 'M', '0', 'a']);
  assert.equal(rows(also[0].view, 'Samples')[1][4], 'new value');
});

test('keeps unplottable values, unlike units and discrete observations in tables', () => {
  for (const tail of ['1 0 nan', 'attr interpolationmode none\n1 0 5', '1 0 1e250',
    'attr unit s\n1 0 2\nvector 2 m n\nattr unit kg\n2 1 5']) {
    const { view } = read(run + 'vector 1 m n\n' + tail);
    assert.equal(view.kind, 'table');
    assert.ok(rows(view, 'Samples').length);
  }
});

test('rejects malformed records, missing measurements, oversized lines and repeated-label expansion', () => {
  for (const tail of ['', 'scalar m "bad 1', 'scalar m n 0x10', 'scalar m n 1e900', 'scalar m n 1e-999',
    'field count 1', 'statistic m n\nbin 2 1\nbin 1 2', 'vector 1 m n', 'vector 0 m n TTV\n0 1 2 3',
    'vector 0 m n\n0 1 1\nvector 0 m a', 'vector 1 m n\n2 1 2', 'vector 1 m n\n1 1 3\n1 0 1',
    'vector 0 m n ETV\n0 2 0 1\n0 1 1 2', 'vector 1 m n ETV\n1 0 1', 'vector 1 m n\n1 0 2\nattr unit m'])
    assert.throws(() => read(run + tail), undefined, tail);
  assert.throws(() => read(run + 'scalar m n 2\n#' + 'x'.repeat(8192)), /limits/);
  assert.throws(() => read(run + '#\n'.repeat(200000)), /limits/);
  assert.throws(() => read(run + 'vector 1 m ' + 'x'.repeat(8000) + '\n' + '1 1 1\n'.repeat(2200)), /expand/);
  assert.throws(() => open(meta[0].id, { bytes: new Uint8Array(16 * 1024 * 1024 + 1) }), /too large/);
});
