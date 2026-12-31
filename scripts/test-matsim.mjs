// node --test scripts/test-matsim.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import meta from '../src/formats/matsim/meta.ts';
import open from '../src/formats/matsim/open.ts';

const xml = readFileSync(new URL('../samples/matsim/transitSchedule.xml', import.meta.url), 'utf8');
const read = data => open(meta[0].id, { bytes: Buffer.from(data) });

test('links facilities, separates routes and adds offsets in service time order', async () => {
  const { view, facts, also } = await read(xml);
  assert.equal(facts.Departures, 5);
  const [local, express] = view.html.split('</table>');
  assert.match(local, /N401.*N402.*N403/);
  assert.match(local, /Arts &amp; Crafts.*23:54:30<br>23:55:00/);
  assert.match(local, /Glassworks.*On demand.*23:59:00<br>23:59:30/);
  assert.match(local, /Observatory.*24:04:00/);
  assert.doesNotMatch(express, /Glassworks/);
  assert.match(express, /24:09:00/);
  assert.deepEqual(also[0].view.sheets[0].rows[1], ['N4', 'Local', 'bus', 'N401', '23:30:00', 'bus1']);
});

test('detects a schedule root and named gzip without claiming unrelated XML', async () => {
  const sniff = meta[0].sniff, gz = gzipSync(xml);
  assert.ok(sniff(Buffer.from(xml), 'unknown'));
  assert.ok(sniff(gz, 'output_transitSchedule.xml.gz'));
  assert.ok(!sniff(gz, 'sitemap.xml.gz'));
  assert.ok(!sniff(Buffer.from('<other><!-- <transitSchedule> --></other>'), 'data.xml'));
  assert.deepEqual(await read(gz), await read(xml));
  await assert.rejects(read('<transitSchedule/>'));
  await assert.rejects(read(gzipSync(Buffer.alloc((16 << 20) + 1))), /too large/);
  await assert.rejects(read('<a/>'.repeat(180001)), /too complex/);
});

test('escapes labels and reports missing references and malformed times', async () => {
  const data = xml.replace('Glassworks', '&lt;img&gt;').replace('refId="B"', 'refId="unknown"')
    .replace('00:04:30', '00:69:00').replace('00:05:00', '300.5');
  const { view, facts } = await read(data);
  assert.equal(facts['Unresolved stops'], 1);
  assert.equal(facts['Invalid or missing times'], 1);
  assert.match(view.html, /unknown.*23:35:00\.5.*&lt;img&gt;/);
  assert.doesNotMatch(view.html, /<img>/);
});

test('bounds the preview while retaining every departure in the sheet', async () => {
  const trips = Array.from({ length: 500 }, (_, i) => '<departure id="T' + i + '" departureTime="08:00:00"/>');
  const { view, facts, also } = await read(xml.replace('<departures>', '<departures>' + trips.join('')));
  assert.ok(facts.Preview);
  assert.doesNotMatch(view.html, /T499/);
  assert.equal(also[0].view.sheets[0].rows.length, 506);
});
