import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { detect } from '../src/core/detect.ts';
import open from '../src/formats/dwcsimple/open.ts';
import meta, { schema } from '../src/formats/dwcsimple/meta.ts';

const sample = readFileSync(new URL('../samples/dwcsimple/wetlands.xml', import.meta.url), 'utf8');
const read = xml => open('dwcsimple', { bytes: Buffer.from(xml) });
const wrap = body => `<SimpleDarwinRecordSet xmlns="${schema}" xmlns:t="http://rs.tdwg.org/dwc/terms/">
  <SimpleDarwinRecord>${body}</SimpleDarwinRecord></SimpleDarwinRecordSet>`;
const sniff = s => meta[0].sniff(Buffer.from(s), 'unknown');

test('the real detector picks the namespaced root, including without a filename', async () => {
  const all = [];
  for (const family of readdirSync(new URL('../src/formats/', import.meta.url))) {
    const metas = await import(`../src/formats/${family}/meta.ts`);
    for (const meta of metas.default) all.push({ family, meta });
  }
  for (const name of ['wetlands.xml', 'unknown']) assert.equal(detect(all, name, Buffer.from(sample))[0].meta.id, 'dwcsimple');
  assert.equal(detect(all, 'other.xml', Buffer.from('<?xml version="1.0"?><other/>'))[0].meta.id, 'xml');
  assert.ok(sniff('<!-- notes -->' + wrap('<t:country>NL</t:country>')));
  assert.ok(sniff(Buffer.from('\ufeff' + sample, 'utf16le')));
  assert.ok(!sniff(`<other>${sample}</other>`));
  assert.ok(!sniff(`<x:SimpleDarwinRecordSet xmlns:dwr="${schema}" xmlns:x="urn:other"/>`));
  assert.throws(() => read(sample.replace(schema, 'urn:other')), /record set/);
});

test('rows retain zero, nil, Dublin Core, literal entities and late fields', () => {
  const { view, facts, also } = read(sample);
  assert.equal(view.kind, 'table');
  const [records, summary] = view.sheets;
  const [keys, ...rows] = records.rows;
  assert.equal(rows.length, 4);
  assert.equal(rows[0][keys.indexOf('dc:language')], 'en');
  assert.equal(rows[0][keys.indexOf('locality')], 'Reeds & flats');
  assert.equal(rows[1][keys.indexOf('individualCount')], '0');
  assert.equal(rows[3][keys.indexOf('locality')], null);
  assert.equal(rows[3][keys.indexOf('informationWithheld')], 'Location withheld');
  assert.deepEqual(summary.rows.slice(1), [['Ardea cinerea', 2, 1, 1, 0], ['Fulica atra', 1, 1, 0, 0], ['Alcedo atthis', 1, 1, 0, 0]]);
  assert.equal(facts['Mapped records'], 3);
  assert.equal(also[0].view.kind, 'map');
  assert.deepEqual(also[0].view.features.map(f => f.coords), [[[[5.21, 52.35]]], [[[5.38, 52.44]]], [[[5.32, 52.26]]]]);
  assert.equal(also[0].view.features[1].props.occurrenceStatus, 'absent');
  assert.equal(also[0].view.features[1].name, 'Ardea cinerea · absent');
  assert.notEqual(also[0].view.features[1].color, also[0].view.features[0].color);
  assert.equal(also[0].view.features[0].props.coordinateUncertaintyInMeters, '250');
  assert.equal(also.at(-1).view.text, sample);
});

test('no inferred presence or datum, no coordinates fabricated from bad values', () => {
  const point = (lat, lon, datum) => read(wrap(`<t:scientificName>Fulica atra</t:scientificName>
    <t:decimalLatitude>${lat}</t:decimalLatitude><t:decimalLongitude>${lon}</t:decimalLongitude>
    <t:geodeticDatum>${datum}</t:geodeticDatum>`));
  const zero = point('0', '-1.20', 'WGS84');
  assert.deepEqual(zero.also[0].view.features[0].coords, [[[-1.2, 0]]]);
  assert.deepEqual(zero.view.sheets[1].rows[1], ['Fulica atra', 1, 0, 0, 1]);
  for (const [lat, lon, datum] of [['', '5'], ['91', '5'], ['1', '-181'], ['0x10', '5'], ['2', '5', 'EPSG:4267'], ['2', '5', '']]) {
    const o = point(lat, lon, datum ?? 'WGS84');
    assert.equal(o.also.length, 1);
    assert.equal(o.also[0].view.kind, 'text');
    assert.equal(o.view.sheets[0].rows[1][2], lon);
  }
});

test('local namespaces, nested markup and foreign terms cannot spoof flat fields', () => {
  const o = read(wrap(`<t:occurrenceID>001</t:occurrenceID>
    <t:scientificName xmlns:t="urn:other">wrong</t:scientificName>
    <t:locality><t:scientificName>nested</t:scientificName></t:locality>
    <scientificName xmlns="http://rs.tdwg.org/dwc/terms/">right</scientificName>
    <t:occurrenceRemarks><![CDATA[<img src="example">]]></t:occurrenceRemarks>`));
  assert.deepEqual(o.view.sheets[0].rows[1], ['right', '001', '<img src="example">']);
  assert.equal(o.facts['Foreign or structured fields omitted'], 2);
  assert.throws(() => read(wrap('<t:country>NL</t:country><t:country>BE</t:country>')), /repeated/);
  assert.throws(() => read(wrap('')), /No readable/);
});

test('bounds apply before tree expansion and sparse table allocation', () => {
  assert.throws(() => read('<!DOCTYPE x SYSTEM "urn:test">' + sample), /DTD/);
  assert.throws(() => read(' '.repeat((8 << 20) + 1)), /too large/);
  assert.throws(() => read(wrap('<a/>'.repeat(200001))), /tags/);
  assert.throws(() => read(wrap('<a>'.repeat(1000))), /deeply/);
  assert.throws(() => read(sample.slice(0, -40)), /Incomplete|Malformed/);
  assert.throws(() => read(sample.replace('</dwc:locality>', '</dwc:eventDate>')), /Mismatched/);
  assert.throws(() => read('<' + 'x'.repeat(100000)), /Malformed/);
  assert.throws(() => read(wrap(Array.from({ length: 385 }, (_, i) => `<t:k${i}/>`).join(''))), /wide/);
  const set = n => `<SimpleDarwinRecordSet xmlns="${schema}" xmlns:t="http://rs.tdwg.org/dwc/terms/">` +
    Array.from({ length: n }, (_, i) => `<SimpleDarwinRecord><t:k${i % 250}>1</t:k${i % 250}></SimpleDarwinRecord>`).join('') + '</SimpleDarwinRecordSet>';
  assert.throws(() => read(set(10001)), /Too many Darwin Core records/);
  assert.throws(() => read(set(5000)), /wide/);
});
