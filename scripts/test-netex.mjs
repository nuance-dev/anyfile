// node --test scripts/test-netex.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checked } from '../src/core/possible.ts';
import meta from '../src/formats/netex/meta.ts';
import open from '../src/formats/netex/open.ts';

const xml = readFileSync(new URL('../samples/netex/night-tram.xml', import.meta.url), 'utf8');
const sniff = s => meta[0].sniff(Buffer.from(s), 'unknown');
const read = s => checked(open('netex', { bytes: Buffer.from(s) }));
const rows = result => result.also.find(a => a.view.kind === 'table').view.sheets[0].rows;
const features = result => result.also.find(a => a.view.kind === 'map').view.features;

test('recognises the NeTEx namespace on the root with or without a prefix', () => {
  const prefixed = xml.replace('xmlns=', 'xmlns:n=').replace(/<(\/?)([A-Za-z])/g, '<$1n:$2');
  assert.ok(sniff(xml));
  assert.ok(sniff('<!-- feed -->' + prefixed));
  assert.deepEqual(read(prefixed), read(xml));
  assert.ok(!sniff('<other>' + xml + '</other>'));
  assert.ok(!sniff('<!--' + xml + '--><other/>'));
  assert.ok(!sniff(xml.replace('xmlns=', 'xmlns:other=')));
  assert.throws(() => read(xml.replace('netex.org.uk', 'example.org')), /Not a NeTEx/);
  assert.throws(() => read(xml.replaceAll('ServiceJourney ', 'TemplateServiceJourney ').replaceAll('</ServiceJourney>', '</TemplateServiceJourney>')), /No explicit/);
});

test('joins patterns to stops and groups trips by service day, preserving dwell and midnight offsets', () => {
  const result = read(xml);
  assert.equal(result.facts.Journeys, 3);
  assert.equal(result.facts.Calls, 15);
  assert.match(result.view.html, /N7 · Pier East → Cedar Hill.*Friday and Saturday nights.*N71.*N72.*N73/);
  assert.match(result.view.html, /Kiln &amp; Loom.*Arr<br>Dep.*00:05:00 \(\+1d\)<br>00:06:00 \(\+1d\)/);
  assert.match(result.view.html, /No alighting.*No boarding/);
  assert.deepEqual(rows(result).at(-1), ['N7', 'N73', 'Friday and Saturday nights', 5, 'Cedar Hill',
    'DEMO:ScheduledStopPoint:5', '00:16:00 (+1d)', null, 'No boarding']);
  const split = read(xml.replace('ref="DEMO:DayType:weekend"', 'ref="Holiday"'));
  assert.equal(split.view.html.split('<table>').length, 3);
  assert.match(split.view.html, /Holiday.*N71.*<\/table>.*N72/);
});

test('uses pattern order and route line references, including when calls arrive out of order', () => {
  const calls = xml.match(/<TimetabledPassingTime [^]*?<\/TimetabledPassingTime>/g);
  const shuffled = xml.replace(calls[0], '#').replace(calls[1], calls[0]).replace('#', calls[1]);
  const result = read(shuffled.replaceAll('StopPointInJourneyPatternRef', 'PointInJourneyPatternRef')
    .replaceAll('              <LineRef ref="DEMO:Line:N7"/>\n              <passingTimes>', '              <passingTimes>'));
  assert.deepEqual(rows(result), rows(read(xml)));
  const map = features(result);
  assert.equal(map.length, 6);
  assert.deepEqual(map.find(f => f.type === 'line').coords,
    [[[4.391, 51.895], [4.406, 51.902], [4.41, 51.915], [4.428, 51.918], [4.44, 51.926]]]);
  assert.equal(map.find(f => f.name === 'Kiln & Loom').props['Call 3'], 'N73 · Arr 00:05 (+1d) · Dep 00:06 (+1d)');
});

test('breaks links at unknown or invalid coordinates without losing timetable entries', () => {
  for (const broken of [xml.replace('51.915', ''), xml.replace('4.410', '181'), xml.replace('ref="DEMO:ScheduledStopPoint:3"', 'ref="External"')]) {
    const result = read(broken);
    assert.equal(result.facts['Mapped stops'], 4);
    assert.equal(result.facts['Calls without valid coordinates'] || result.facts['Unresolved stop references'], 3);
    assert.equal(rows(result).length, 16);
    assert.deepEqual(features(result).find(f => f.type === 'line').coords,
      [[[4.391, 51.895], [4.406, 51.902]], [[4.428, 51.918], [4.44, 51.926]]]);
  }
  assert.deepEqual(read(xml.replaceAll(/<Location>.*?<\/Location>/g, '')).also.map(a => a.name), ['All calls']);
});

test('escapes untrusted text and omits invalid clocks and day offsets', () => {
  const result = read(xml.replace('Pier East', '&lt;img src=x&gt;').replace('23:15:00', '23:65:00')
    .replace('<ArrivalDayOffset>1', '<ArrivalDayOffset>abc'));
  assert.equal(result.facts['Invalid or missing times'], 2);
  assert.match(result.view.html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(result.view.html, /<img|23:65:00|00:05:00/);
  assert.equal(rows(result)[1][7], null);
  assert.equal(rows(result)[13][6], null);
});

test('limits the preview separately from call data and rejects excessive or ambiguous input', () => {
  const trip = xml.match(/<ServiceJourney [^]*?<\/ServiceJourney>/)[0];
  const extra = Array.from({ length: 20 }, (_, i) => trip.replace('N71', 'Extra' + i).replace('Journey:1', 'Journey:' + (10 + i)));
  const result = read(xml.replace('</vehicleJourneys>', extra.join('') + '</vehicleJourneys>'));
  assert.ok(result.facts.Preview);
  assert.doesNotMatch(result.view.html, /Extra19/);
  assert.equal(rows(result).length, 116);
  assert.equal(features(result)[0].props['Total calls'], 23);
  assert.throws(() => read(xml.replace('id="DEMO:ScheduledStopPoint:2"', 'id="DEMO:ScheduledStopPoint:1"')), /ambiguous/);
  assert.throws(() => read(xml.replace('order="1"', 'order="1e3"')), /stop order/);
  assert.throws(() => read(xml.replace('Pier East', 'x'.repeat(257))), /too long/);
  assert.throws(() => read(xml.replace('Pier East', '<a>'.repeat(70) + '</a>'.repeat(70))), /too deep/);
  assert.throws(() => read('<x/>'.repeat(300001)), /too complex/);
  assert.throws(() => read(Buffer.alloc((24 << 20) + 1)), /too large/);
});
