import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import formats from '../src/formats/gaeb/meta.ts';
import open from '../src/formats/gaeb/open.ts';

const sample = readFileSync(new URL('../samples/gaeb/courtyard.x83', import.meta.url), 'utf8');
const [meta] = formats;
const sniff = xml => meta.sniff(Buffer.from(xml), 'untitled');
const read = xml => open(meta.id, { bytes: Buffer.from(xml) });
const sheets = xml => read(xml).view.sheets;

test('recognises the DA83 namespace without a filename and checks the phase and version', () => {
  for (const [v, date] of [['3.2', '2013-10'], ['3.3', '2021-05'], ['3.4', '2026-09']]) {
    const xml = sample.replaceAll('3.3', v).replace('2021-05', date);
    assert.ok(sniff(xml));
    assert.equal(read(xml).facts['GAEB DA XML'], v);
  }
  const prefixed = sample.replace(/<(\/?)([A-Za-z])/g, '<$1g:$2').replace('xmlns=', 'xmlns:g=');
  assert.ok(sniff(prefixed));
  assert.deepEqual(sheets(prefixed), sheets(sample));
  const utf16 = Buffer.from('\ufeff' + sample.replace('UTF-8', 'UTF-16'), 'utf16le');
  assert.ok(sniff(utf16));
  assert.deepEqual(sheets(utf16), sheets(sample));
  for (const other of [sample.replace('/DA83/', '/DA84/'), '<outer>' + sample + '</outer>',
    sample.replace('xmlns=', 'xmlns:other='), '<GAEB/>']) {
    assert.equal(sniff(other), false);
    assert.throws(() => read(other));
  }
  assert.throws(() => read(sample.replace('>83<', '>84<')), /X83/);
  // Before 3.2 every kind of GAEB file shared one address with a date in it.
  const older = sample.replace('DA83/3.3', '200407').replace('>3.3<', '>3.1<');
  assert.ok(sniff(older));
  assert.equal(read(older).facts['GAEB DA XML'], '3.1');
  assert.throws(() => read(sample.replace('<Qty>', '<Qty xmlns="other">')), /namespace/);
});

test('keeps section paths, exact quantities, rich text and bidder-supplied amounts distinct', () => {
  const { facts, view } = read(sample);
  assert.equal(facts.Project, 'Innenhof & Lesegarten');
  assert.equal(facts.Bill, 'LV-07 · Außenanlagen');
  assert.equal(facts.Items, 4);
  assert.equal(view.kind, 'table');
  const [items, splits] = view.sheets;
  assert.deepEqual(items.rows[1], ['01.02.010', 'Pflaster verlegen', '42.750', 'm²', 'Innenhof › Wege',
    'Klinker im Läuferverband. Fugen mit Sand füllen.', '', 'paving']);
  assert.equal(items.rows[2][5], 'Granit, hellgrau Breite 100 mm.');
  assert.deepEqual(items.rows[3].slice(0, 5), ['01.03.010', 'Bäume pflanzen', '3', 'St', 'Innenhof › Pflanzung']);
  assert.equal(items.rows[4][2], 'TBD');
  assert.equal(items.rows[4][6], 'Without total');
  assert.deepEqual(splits.rows.slice(1), [
    ['01.02.010', '1', '30.250', 'm²', '', 'Zone / Nord'],
    ['01.02.010', '2', '12.500', 'm²', '', 'Zone / Süd'],
  ]);
});

test('separates percentage splits and subitems from the parent quantity', () => {
  const xml = sample.replace('<Qty>30.250</Qty>', '<QtyPcnt>60</QtyPcnt>')
    .replace('<Qty>12.500</Qty>', '<QtyPcnt>40</QtyPcnt>')
    .replace('</Item>', `<SumDescr>Yes</SumDescr><SubDescr><SubDNo>1</SubDNo>
      <Description><OutlineText><OutlTxt><TextOutlTxt><span>Sand</span></TextOutlTxt></OutlTxt></OutlineText></Description>
      <Qty>0</Qty><QU>t</QU></SubDescr></Item>`);
  const [items, splits, parts] = sheets(xml);
  assert.equal(items.rows[1][2], '42.750');
  assert.deepEqual(splits.rows[1], ['01.02.010', '1', '', '', '60', 'Zone / Nord']);
  assert.deepEqual(parts.rows[1], ['01.02.010', '1', 'Sand', '0', 't', '']);
});

test('leaves absent quantities blank, skips remarks and ignores embedded payloads', () => {
  const xml = sample.replace('<Qty>3</Qty>', '').replace('<Itemlist>', '<Itemlist><Remark/>')
    .replace('Feldahorn mit Ballen.', '<![CDATA[<tree>]]><Image>payload</Image>')
    .replace('<Item ID="tree"', '<Item RNoIndex="A" ID="tree"');
  const { facts, view } = read(xml);
  assert.equal(facts['Omitted entries'], 1);
  assert.deepEqual(view.sheets[0].rows[3].slice(0, 6), ['01.03.010.A', 'Bäume pflanzen', '', 'St', 'Innenhof › Pflanzung', '<tree>']);
});

test('rejects ambiguous quantities, truncated schedules, DTDs and empty bills', () => {
  for (const qty of ['1e309', '12,5', '<b>4</b>', '1</Qty><Qty>2', '2</Qty><QtyTBD>Yes</QtyTBD><Qty>3'])
    assert.throws(() => read(sample.replace('42.750', qty)), /quantity/);
  assert.throws(() => read(sample.replace('<Qty>30.250</Qty>', '<Qty>3</Qty><QtyPcnt>5</QtyPcnt>')), /split/);
  assert.throws(() => read(sample.replace('</Item>', '')), /Mismatched/);
  assert.throws(() => read(sample.split('</GAEB>')[0]), /Incomplete/);
  assert.throws(() => read('<!DOCTYPE GAEB>' + sample), /XML/);
  assert.throws(() => read(sample.replace(/<BoQBody>[\s\S]*<\/BoQBody>/, '<BoQBody/>')), /No readable/);
});

test('bounds input, tree depth, tag count and expansion of repeated section names', () => {
  assert.throws(() => read(Buffer.alloc(8 * 1024 * 1024 + 1)), /too large/);
  assert.throws(() => read('<x>'.repeat(49) + '</x>'.repeat(49)), /deeply/);
  assert.throws(() => read('<x/>'.repeat(200001)), /Oversized/);
  const xml = sample.replace('>Innenhof<', '>' + 'a'.repeat(1000) + '<')
    .replace('<Itemlist>', '<Itemlist>' + '<Item RNoPart="1"><Qty>2</Qty></Item>'.repeat(6100));
  assert.throws(() => read(xml), /table too large/);
});
