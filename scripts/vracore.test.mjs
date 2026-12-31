// node --test scripts/vracore.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import meta from '../src/formats/vracore/meta.ts';
import open from '../src/formats/vracore/open.ts';

const sample = name => readFileSync(new URL('../samples/vracore/' + name, import.meta.url), 'utf8');
const read = xml => open('vracore', { bytes: Buffer.from(xml) });
const fields = card => Object.fromEntries(card.lines);
const ns = 'http://www.vraweb.org/vracore4.htm';
const wrap = body => `<vra xmlns="${ns}">${body}</vra>`;

test('nested records keep their own fields and preferred titles', () => {
  const { view, facts } = read(sample('ceramics.vra.xml'));
  assert.equal(view.kind, 'cards');
  assert.equal(facts.Records, 3);
  assert.deepEqual(view.cards.map(c => c.title), ['Glaze studies', 'Three-ring bowl', 'Rim detail']);
  const [collection, work, image] = view.cards.map(fields);
  assert.equal(collection.Measurements, undefined);
  assert.equal(work['Part of'], 'Glaze studies');
  assert.equal(work['Other titles'], 'former — Trial 07');
  assert.equal(work.Date, 'creation — c. 1980–1984');
  assert.equal(work.Measurements, 'height — 7.6 cm\ndiameter — 18 cm · rim');
  assert.equal(work.Material, 'Stoneware with blue glaze');
  assert.equal(image['Part of'], 'Three-ring bowl');
  assert.equal(image.Measurements, 'width — 1200 pixels');
  assert.equal(image.Relation, 'imageOf — Three-ring bowl · w1');
});

test('prefixed XML preserves display text, notes, entities and original source', () => {
  const xml = sample('print.xml');
  const { view, also } = read(xml);
  assert.equal(view.cards[0].title, 'Indigo & ochre');
  const print = fields(view.cards[0]);
  assert.equal(print.Date, 'creation — 1996');
  assert.equal(print.Measurements, '24 × 16 cm');
  assert.equal(print['Measurements notes'], 'Sheet size');
  assert.equal(print['State or edition'], 'impression — 3 of 12');
  assert.equal(also[0].view.text, xml);
});

test('detection requires the VRA namespace on the document element', () => {
  const sniff = s => meta[0].sniff(Buffer.from(s), 'unknown');
  assert.ok(sniff(sample('print.xml')));
  assert.ok(sniff(sample('ceramics.vra.xml')));
  assert.ok(sniff(`<!-- record --><work xmlns="${ns}" id="w"/>`));
  assert.ok(!sniff(`<vra xmlns:other="${ns}"/>`));
  assert.ok(!sniff(`<other>${wrap('<work/>')}</other>`));
  assert.throws(() => read(wrap('<work xmlns="urn:other"/>')), /namespace/);
  assert.throws(() => read(wrap('')), /No VRA Core records/);
});

test('the reader bounds input, nesting, records and display text', () => {
  assert.throws(() => read(' '.repeat((4 << 20) + 1)), /too large/);
  assert.throws(() => read(wrap('<work/>'.repeat(80001))), /tags/);
  assert.throws(() => read(wrap('<work>'.repeat(1000) + '</work>'.repeat(1000))), /deep/);
  assert.throws(() => read(wrap('<work/>'.repeat(5001))), /records/);
  const { view, facts } = read(wrap('<work><descriptionSet><description>' + 'x'.repeat(3000) + '</description></descriptionSet></work>'));
  assert.ok(facts['Shortened fields']);
  assert.equal(fields(view.cards[0]).Description.length, 2049);
});
