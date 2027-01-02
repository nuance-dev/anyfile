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

test('a MySQL 8 table opens by itself, with the values the server was given', async () => {
  const r = await load('databases', 'ibd', 'lighthouses.ibd'), [head, ...rows] = r.view.sheets[0].rows, at = k => head.indexOf(k);
  assert.equal(rows.length, 5);
  assert.deepEqual(['name', 'lit', 'height', 'kind', 'signals', 'checked', 'opened', 'extra'].map(k => rows[0][at(k)]), ['Cabo Polonio', 1881, 26, 'round', 'light, radio', '2026-11-03 09:15:20.125', '1881-05-01', '{"steps":132}']);
  assert.equal(rows[2][at('notes')], 'Wind and fog. '.repeat(900)); // kept in pages of its own
  assert.equal(rows[3][at('photo_time')], '-01:30:00');
});

test('a MyISAM table is read with the layout beside it', async () => {
  const { default: open } = await import('../src/formats/databases/open.ts'), get = n => new Uint8Array(readFileSync(new URL(`../samples/databases/${n}`, import.meta.url)));
  const r = await open('myd', { name: 'keepers.MYD', bytes: get('keepers.MYD'), sibling: async n => n === 'keepers.frm' ? get(n) : null });
  assert.deepEqual(r.view.sheets[0].rows.slice(1), [[1, 'Ana', '2019-03-01', 1250.5, 'Night watch', '2026-10-01 22:00:00'], [2, 'Bruno', '2021-07-15', 1180, null, null], [3, 'Inés', '2024-01-10', -3.25, 'Learning the horn', '2026-12-24 06:30:15']]);
});

test('Project 98 and old Pro Tools open', async () => {
  const plan = await load('planning-life', 'ms-project', 'paint the tower 98.mpp'), text = JSON.stringify(plan);
  for (const w of ['Scrape the old paint', 'Inés', '28 Dec 2026']) assert.ok(text.includes(w), w);
  const song = await load('studio', 'protools', 'foghorn.pts'); assert.equal(song.facts.Tracks, 4); assert.equal(song.facts.Length, '0:24');
});

test('Paint Shop Pro thumbnails, old and new', async () => {
  for (const n of ['pspbrwse.jbf', 'pspbrwse-8.jbf']) { const r = await load('system-traces', 'paint-shop-browser', n); assert.equal(r.facts.Pictures, 6); assert.match(r.view.boards[0].name, /^dawn/); }
});

test('a Publisher file cut short says so or shows what is left', async () => {
  const { default: open } = await import('../src/formats/publishing/open.ts');
  for (const name of ['lighthouse-weekend-1.pub', 'tides-97.pub']) {
    const bytes = new Uint8Array(readFileSync(new URL(`../samples/publishing/${name}`, import.meta.url)));
    for (let n = 40; n < bytes.length; n += 331) await open('pub', { name, bytes: bytes.slice(0, n) }).catch(e => assert.ok(!(e instanceof RangeError && /call stack|array length/i.test(e.message)) && !(e instanceof TypeError), `${n}: ${e.stack}`));
  }
});

test('Interleaf, Lotus Notes and a 64-bit Maya scene open', async () => {
  const tide = await load('publishing', 'interleaf', 'tide-tables.ildoc'), html = JSON.stringify(tide.view);
  for (const w of ['Reading the tide tables', 'checked every spring', 'Neap tide', 'img:']) assert.ok(html.includes(w), w);
  const log = await load('databases', 'notes-nsf', 'lighthouse-orders.nsf'), all = JSON.stringify([log.view, log.also]);
  assert.equal(log.facts.Documents, 5); for (const w of ['Keeping the lamp', 'le phare répond', 'Ring the bell by hand', 'Supply boats']) assert.ok(all.includes(w), w);
  const rig = await load('scenes-dcc', 'maya-binary', 'rig.anim.mb'); assert.equal(rig.view.kind, 'mesh');
});

test('Framework frames open as headings, text, tables and programs', async () => {
  const r = await load('word-legacy', 'framework', 'ferry-season.fw3'), all = JSON.stringify(r);
  for (const w of ['Ferry season', '<b>never later</b>', 'gate and counts', 'Señales cortas', '@sum(North:South)']) assert.ok(all.includes(w), w);
  assert.deepEqual(r.also.find(v => v.name === 'Tables').view.sheets[0].rows[3], ['March', 450, 423.5]);
});
