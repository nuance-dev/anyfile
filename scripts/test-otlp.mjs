// node --test scripts/test-otlp.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import tables from '../src/formats/tables-text/meta.ts';
import meta from '../src/formats/otlp/meta.ts';
import open from '../src/formats/otlp/open.ts';

const sample = name => readFileSync(new URL('../samples/otlp/' + name, import.meta.url));
const catalog = sample('catalog.json'), logs = sample('cache.jsonl');
const span = JSON.parse(catalog).resourceSpans[0].scopeSpans[0].spans[0];
const trace = spans => open('otlptraces', { bytes: Buffer.from(JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans }] }] })) });

test('recognizes OTLP envelopes independently of the filename', () => {
  const detect = bytes => meta.filter(m => m.sniff(bytes, '')).map(m => m.id);
  assert.deepEqual(detect(catalog), ['otlptraces']);
  assert.deepEqual(detect(logs), ['otlplogs']);
  assert.deepEqual(detect(Buffer.from('{"spans":[],"logRecords":[]}')), []);
});

test('keeps ordinary JSON Lines on the incremental reader and recognizes OTLP by content', () => {
  const all = [...meta, ...tables].map(meta => ({ meta, family: 'test' }));
  const first = (name, bytes) => detect(all, name, bytes.subarray(0, 65536))[0].meta;
  for (const name of ['chat.jsonl', 'penguins.jsonl']) {
    const bytes = readFileSync(new URL('../samples/tables-text/' + name, import.meta.url));
    assert.equal(first(name, bytes).id, 'jsonl');
    assert.equal(first(name, bytes).far, 'lines');
  }
  for (const name of ['export.jsonl', 'export.json', 'export']) {
    assert.equal(first(name, logs).id, 'otlplogs');
    assert.equal(first(name, catalog).id, 'otlptraces');
  }
});

test('aligns services on a shared clock and sorts concurrent work by start', () => {
  const { view, facts } = open('otlptraces', { bytes: catalog });
  assert.equal(facts.Spans, 6);
  assert.match(view.html, /Trace · 120 ms/);
  assert.match(view.html, /gateway · Client · Error[\s\S]*?width:25%[\s\S]*?\+8 ms/);
  assert.match(view.html, /inventory · Server[\s\S]*Index ready[\s\S]*Read stock[\s\S]*Read prices/);
});

test('keeps nanoseconds, isolates traces, skips reversed spans and escapes labels', () => {
  const bad = { ...span, endTimeUnixNano: '1' };
  const tiny = { ...span, name: '<b>test</b>', parentSpanId: span.spanId, endTimeUnixNano: '1700000000000000002' };
  const { view, facts } = trace([bad, tiny, { ...span, traceId: 'a'.repeat(32) }]);
  assert.equal(facts.Traces, 2);
  assert.equal(facts['Skipped spans'], 1);
  assert.match(view.html, /Trace · 1 ns/);
  assert.match(view.html, /&lt;b&gt;test&lt;\/b&gt;/);
  assert.doesNotMatch(view.html, /<b>test<\/b>/);
  assert.throws(() => trace([bad]), /No timed spans/);
});

test('sorts log batches, reads structured bodies and distinguishes observed time', () => {
  const bytes = Buffer.from(logs.toString().trim().split('\n').reverse().join('\n'));
  const [, first, second, third] = open('otlplogs', { bytes }).view.sheets[0].rows;
  assert.equal(first[1], 'INFO');
  assert.equal(second[4], 'retry=false');
  assert.equal(second[6], span.traceId);
  assert.match(third[0], /\.110000001Z \(observed\)/);
  assert.equal(third[3], '{items=6, inStock=true}');
});

test('bounds input, record counts and nested values', () => {
  assert.throws(() => open('otlplogs', { bytes: Buffer.alloc(4194305) }), /4 MiB/);
  assert.throws(() => trace(Array(2001).fill({})), /Too many/);
  let body = { stringValue: 'nested' };
  for (let i = 0; i < 10; i++) body = { arrayValue: { values: [body] } };
  const bytes = Buffer.from(JSON.stringify({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ body }] }] }] }));
  assert.throws(() => open('otlplogs', { bytes }), /nesting/);
});
