// Run with node scripts/jmeter-results.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import meta from '../src/formats/jmeter-results/meta.ts';
import open from '../src/formats/jmeter-results/open.ts';

const [jtl] = meta;
const read = source => open(jtl.id, { bytes: Buffer.from(source) });
const sample = name => {
  const bytes = readFileSync(new URL('../samples/jmeter-results/' + name, import.meta.url));
  assert(jtl.sniff(bytes, 'unknown'));
  return read(bytes);
};
const table = report => report.also[0].view.sheets[0].rows;

const xml = sample('catalog.jtl');
assert.deepEqual(xml.facts, { Records: 5, 'Top-level passed': 2, 'Top-level failed': 1 });
assert.match(xml.view.html, /147 ms/);
assert.deepEqual(table(xml)[4].slice(1, 6), ['Check stock', 'Fail', 67, '200', 'Availability — Expected "in stock" but found "sold out"']);
assert.equal(table(xml)[4][11], 2);
assert.equal(table(xml)[5][11], null);
const csv = sample('search.jtl');
assert.equal(csv.facts['Top-level passed'], 3);
assert.equal(table(csv)[2][1], 'Search, first page');
assert.deepEqual(table(csv)[3].slice(2, 6), ['Fail', 320, '503', 'Expected "200", received "503"']);

const header = 'elapsed;label;responseCode;success;failureMessage\r\n';
const quoted = read(header + '0;<img>;200;false;"line one\nline two"');
assert.equal(table(quoted)[1][5], 'line one\nline two');
assert.match(quoted.view.html, /&lt;img&gt;/);
assert.doesNotMatch(quoted.view.html, /<img>/);
assert(!jtl.sniff(Buffer.from('<testsuite name="unit"/>'), 'unit.xml'));
assert(!jtl.sniff(Buffer.from('label,success\na,true'), 'data.csv'));
assert.throws(() => read(header + '9;test;200;unknown;'));
assert.throws(() => read(header + '9;test;200;true;"broken'));
assert.throws(() => read(header + '9;test;200;true;\n'.repeat(50_001)), /Too many/);
assert.throws(() => read('<testResults>' + '<sample s="true" lb="x">'.repeat(40) + '</sample>'.repeat(40) + '</testResults>'), /deeply/);
assert.throws(() => read(Buffer.alloc(8 * 1024 * 1024 + 1)), /8 MiB/);
