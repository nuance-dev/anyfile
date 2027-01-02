// Office files of the 80s and 90s: Publisher, Works, FileMaker, dBASE indexes, Lotus charts. The samples are made up, after real files.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const load = async (dir, id, name) => {
  const { default: open } = await import(`../src/formats/${dir}/open.ts`);
  const { default: metas } = await import(`../src/formats/${dir}/meta.ts`);
  const bytes = new Uint8Array(readFileSync(new URL(`../samples/${dir}/${name}`, import.meta.url)));
  return { ...await open(id, { name, bytes }), bytes, others: metas.filter(m => m.sniff?.(bytes.subarray(0, 65536))).map(m => m.id) };
};

for (const [name, words] of [['lighthouse-weekend-1.pub', ['Lighthouse Weekend', 'Lamp lit at dusk', 'Sunday']], ['tides-97.pub', ['Tides', 'High', '03:12', '13:01']]])
  test(`${name} opens with its words`, async () => {
    const r = await load('publishing', 'pub', name);
    assert.deepEqual(r.others, ['pub']);
    assert.equal(r.view.pages.length, 1);
    const page = JSON.stringify(r.view.pages).replace(/<[^>]+>/g, '');
    for (const w of words) assert.ok(page.includes(w), w);
    assert.equal(r.facts['Shapes left out'], undefined);
  });

for (const name of ['lighthouses-3.wdb', 'lighthouses-4.wdb'])
  test(`${name} opens as a table`, async () => {
    const r = await load('excel', 'works-db', name);
    assert.deepEqual(r.others, ['works-db']);
    const { rows } = r.view.sheets[0];
    assert.ok(rows.length > 3);
    assert.ok(rows.some(row => row.some(c => typeof c === 'number' || typeof c?.v === 'number')));
  });

test('an old FileMaker database keeps its records, long notes and codes', async () => {
  const r = await load('databases', 'fp3', 'lighthouses.fp5'), rows = r.view.sheets[0].rows;
  assert.deepEqual(rows[0].slice(0, 4), ['Lighthouse', 'Country', 'First lit', 'Height (m)']);
  assert.equal(rows.length, 9);
  assert.ok(rows.some(x => x[0] === 'K\u00f5pu' && x[2] === 1531));
  assert.ok(rows.find(x => x[0] === 'Hook Head')[5].length > 300);
  // The same blocks with their links gone are read as they lie.
  const { filemakerOld } = await import('../src/formats/databases/filemaker-old.ts'), cut = r.bytes.slice(); cut.fill(0xff, 3 * 1024 + 6, 3 * 1024 + 10);
  assert.equal(filemakerOld({ name: 'a.fp5', ext: 'fp5', bytes: cut }).view.sheets[0].rows.length, 9);
});

test('a dBASE index lists its orders with text, numbers and dates', async () => {
  const r = await load('databases', 'dbase-index', 'lights.mdx'), by = Object.fromEntries(r.view.sheets.map(s => [s.name, s.rows]));
  assert.deepEqual(r.others, ['dbase-index']);
  assert.equal(r.facts.Keys, '90');
  assert.deepEqual(by.NAME[1], ['Bell Rock 1', 5]);
  assert.deepEqual(by.LIT[1], [110, 1]);
  assert.deepEqual(by.VISIT[1], ['2026-05-03', 4]);
  for (const k of ['NAME', 'LIT', 'VISIT']) assert.equal(new Set(by[k].slice(1).map(x => x[1])).size, 30);
});

test('a Lotus chart is drawn with its words', async () => {
  const r = await load('vector-legacy', 'lotus-pic', 'fog.pic'), page = JSON.stringify(r.view.pages);
  for (const w of ['Fog at Cabo Polonio, 2026', 'Visitors', 'Dec']) assert.ok(page.includes(w), w);
});

test('Harvard Graphics charts are drawn with their words and numbers', async () => {
  const slide = JSON.stringify((await load('vector-legacy', 'harvard-3', 'tides.ch3')).view.pages), plan = JSON.stringify((await load('vector-legacy', 'harvard-2', 'keepers-house.cht')).view.pages);
  for (const w of ['Tides at Cabo Polonio', 'Fri', 'Height of the evening tide']) assert.ok(slide.includes(w), w);
  for (const w of ['Kitchen', 'Radio room', 'Spare lamps']) assert.ok(plan.includes(w), w);
  const r = await load('vector-legacy', 'harvard-2', 'fog-days.cht'), [fog, visitors] = r.view.series;
  assert.deepEqual([fog.name, fog.x[1], fog.y[1], fog.x.length], ['Days of fog', 2007, 58, 21]);
  assert.equal(visitors.x.length, 20); // one year was left blank
  assert.deepEqual(r.also[0].view.sheets[0].rows[15], [2020, 63, null]);
});

test('a Publisher file cut short says so or shows what is left', async () => {
  const { default: open } = await import('../src/formats/publishing/open.ts');
  for (const name of ['lighthouse-weekend-1.pub', 'tides-97.pub']) {
    const bytes = new Uint8Array(readFileSync(new URL(`../samples/publishing/${name}`, import.meta.url)));
    for (let n = 40; n < bytes.length; n += 331) await open('pub', { name, bytes: bytes.slice(0, n) }).catch(e => assert.ok(!(e instanceof RangeError && /call stack|array length/i.test(e.message)) && !(e instanceof TypeError), `${n}: ${e.stack}`));
  }
});
