import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/vivado-ila/meta.ts';
import open from '../src/formats/vivado-ila/open.ts';
import tables from '../src/formats/tables-text/meta.ts';

const fixture = readFileSync(new URL('../samples/vivado-ila/handshake.csv', import.meta.url), 'utf8');
const encode = text => new TextEncoder().encode(text);
const read = text => open('vivado-ila', { bytes: encode(text) });
const header = 'Sample in Buffer,Sample in Window,TRIGGER,req\n Radix - UNSIGNED,UNSIGNED,UNSIGNED,HEX\n';

test('distinguishes ILA exports from generic CSV by both header rows', () => {
  const all = [...tables.map(meta => ({ family: 'tables-text', meta })), { family: 'vivado-ila', meta: meta[0] }];
  const top = (name, text) => detect(all, name, encode(text))[0].meta.id;
  assert.equal(top('capture', fixture), 'vivado-ila');
  assert.equal(top('capture.csv', '\ufeff' + fixture.replaceAll('\n', '\r\n')), 'vivado-ila');
  const noRadix = 'Sample in Buffer,Sample in Window,TRIGGER,req\n0,0,1,1\n';
  assert.equal(meta[0].sniff(encode(noRadix)), false);
  assert.throws(() => read(noRadix), /radices/);
  assert.equal(top('other.csv', 'city,hours,visits\na,4,0\nb,5,1\n'), 'csv');
});

test('draws both transfers at their recorded samples and marks the trigger', () => {
  const { facts, view, page, also } = read(fixture);
  assert.equal(view.count, 2);
  assert.equal(facts.Triggers, 2);
  const a = page(0).svg, b = page(1).svg;
  assert.match(a, /M0 26H128H128V0H832H832V26H1024/); // valid during [2, 13)
  assert.match(b, /M0 26H128H128V0H896H896V26H1024/); // extra stall
  assert.match(a, /x="288"[^>]*>0A<\/text>/); // [3, 6)
  assert.match(b, /x="480"[^>]*>0A<\/text>/); // [7, 8)
  assert.match(b, /Buffer 16–31.*Trigger at sample 4/);
  assert.match(b, /<rect x="256" y="-6" width="64"/);
  const rows = also[0].view.sheets[0].rows;
  assert.equal(rows.length, 33);
  for (const start of [1, 17]) {
    const words = rows.slice(start, start + 16).filter(r => r[3] === '1' && r[4] === '1').map(r => r[5]);
    assert.deepEqual(words, ['02', '0A', '14', '20', '88', 'EF']);
  }
});

test('keeps sample and trigger offsets across pages and preserves wide words', () => {
  const rows = Array.from({ length: 35 }, (_, i) => [i, i, +(i === 33), 'FEDCBA9876543210'].join()).join('\n');
  const capture = read(header.replace('req', 'data[63:0]') + rows);
  assert.equal(capture.facts['First trigger page'], 2);
  assert.match(capture.page(1).svg, /Samples 32–34/);
  assert.match(capture.page(1).svg, /Trigger at sample 33/);
  assert.match(capture.page(1).svg, />FEDCBA9876543210</);
  assert.throws(() => capture.page(2));
  assert.throws(() => read(header + rows.replace('0,0,0,', '0,0,1,')), /Duplicate/);
});

test('escapes labels, hatches missing samples and preserves signed data', () => {
  const text = header.replace('req', 'GAP,<probe>&,n[3:0]').trimEnd() + ',SIGNED\n0,0,0,0,1,-3\n1,1,1,1,X,X';
  const capture = read(text);
  assert.equal(capture.facts['Gap samples'], 1);
  assert.match(capture.page(0).svg, /&lt;probe&gt;&amp;/);
  assert.match(capture.page(0).svg, /fill="url\(#x\)"/);
  assert.match(capture.page(0).svg, />-3</);
  assert.throws(() => read(text.replace('1,X,X', '1,X,1')));
});

test('rejects bad headers, flags, samples, indices and excess data', () => {
  for (const row of ['', '0,0,0', '0,0,1,Q', '0,0,2,1', '2,3,0,1', '0,0,0,1,0',
    '0,0,0,0\n2,1,0,1', '0,0,0,0\n1,3,0,0', '4294967296,0,1,1',
    '0,0,1,' + '0'.repeat(1025), ','.repeat(32769)])
    assert.throws(() => read(header + row));
  assert.throws(() => read(header.replace('HEX', 'BINARY') + '0,0,1,2'));
  assert.throws(() => read(header.replace('HEX', 'OTHER') + '0,0,1,0'));
  assert.throws(() => read('a,b,c,d\n0,0,0,0'));
  assert.throws(() => read(header + Array.from({ length: 4097 }, (_, i) => i + ',0,0,1').join('\n')), /windows/);
});
