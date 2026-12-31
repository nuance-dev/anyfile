import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/itf2/meta.ts';
import open from '../src/formats/itf2/open.ts';

const sample = readFileSync(new URL('../samples/itf2/nursery.itf', import.meta.url), 'utf8');
const read = text => open('itf2', { bytes: Buffer.from(text) });
const wrap = fields => 'startfile version "ITF2", {insid "DEMO", accid 0007,' + fields + '}endfile';

test('detects a renamed transfer against every registered family', async () => {
  const all = [];
  const root = new URL('../src/formats/', import.meta.url);
  for (const family of readdirSync(root)) {
    const url = new URL(family + '/meta.ts', root);
    if (existsSync(url)) for (const item of (await import(url)).default) all.push({ family, meta: item });
  }
  const bytes = Buffer.from('\ufeff' + sample.replaceAll('\n', '\r\n'));
  assert.equal(detect(all, 'renamed', bytes)[0].meta.id, 'itf2');
  assert.equal(open('itf2', { bytes }).view.cards.length, 2);
  for (const text of ['startfile version "ITF2",', 'startfile version "ITF1",{}', 'version "ITF2",{}'])
    assert.equal(meta[0].sniff(Buffer.from(text), 'renamed'), false);
});

test('distinguishes living specimens and stored seed and preserves date precision', () => {
  const { view, facts, also } = read(sample);
  assert.equal(view.kind, 'cards');
  assert.equal(facts.Accessions, 2);
  assert.equal(facts.Date, '2025-03-12');
  assert.deepEqual(view.cards.map(c => c.title), ['Iris sibirica', 'Lathyrus odoratus ‘Paper Kite’']);
  const [a, b] = view.cards.map(c => Object.fromEntries(c.lines));
  assert.equal(a.Accession, 'DEMO · 25-001');
  assert.equal(a['Minimum specimens'], '3');
  assert.equal(a.Origin, 'Teaching garden, pond bed');
  assert.equal(a.Collected, '2024-09');
  assert.equal(b.Collected, '2025-02-04');
  assert.equal(b.Status, 'Stored dormant');
  assert.equal(b.Material, 'Seed or spore');
  assert.equal(b['Minimum specimens'], undefined);
  const rows = also[0].view.sheets[0].rows;
  assert.deepEqual(rows.filter(r => r[1] === 'acct'), [[1, 'acct', 'P'], [2, 'acct', 'S']]);
});

test('keeps numeric IDs, mixed material, quoted delimiters and extension fields intact', () => {
  const note = 'row 1,\n{endfile} <script>untrusted</script>';
  const { view, also } = read(wrap(`gen"Mentha",sphyb"x",sp"piperita",acct"PS",cdat 1995,localnote"${note}",`));
  const a = Object.fromEntries(view.cards[0].lines);
  assert.equal(view.cards[0].title, 'Mentha × piperita');
  assert.equal(a.Accession, 'DEMO · 0007');
  assert.equal(a.Material, 'Whole plant, Seed or spore');
  assert.equal(a.Collected, '1995');
  assert.deepEqual(also[0].view.sheets[0].rows.at(-1), [1, 'localnote', note]);
});

test('rejects malformed or truncated transfers, ambiguous identities and invalid counts', () => {
  for (const text of [
    '', 'startfile version "ITF2",endfile', sample.replace('ITF2', 'ITF1'),
    sample.replace('numrec 2', 'numrec 9999999999999999999'), sample.slice(0, -4),
    sample.replace('insid "DEMO",', ''), sample.replace('25-001', ' '), sample + 'junk',
    wrap('accid "second",'), wrap('accspe -3,'), wrap('sp "open,'), wrap('gen "Iris"'),
    wrap('{gen "Iris",}'), wrap('misc "\x00",'),
  ]) assert.throws(() => read(text), /ITF2/);
});

test('bounds input, individual values, field counts and accession counts', () => {
  assert.throws(() => read(' '.repeat(8 * 1024 * 1024 + 1)), /8 MiB/);
  assert.throws(() => read(wrap('misc "' + 'a'.repeat(65537) + '",')), /field limit/);
  assert.throws(() => read(wrap('accspe ' + '1 '.repeat(50000) + ',')), /field limit/);
  assert.throws(() => read(wrap(Array.from({ length: 127 }, (_, i) => `x${i}"a",`).join(''))), /field limit/);
  const many = 'startfile version "ITF2",' + '{insid "DEMO",accid 7,}'.repeat(10001) + 'endfile';
  assert.throws(() => read(many), /Too many/);
});
