// Run with node --test scripts/test-atif.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/atif/meta.ts';
import open from '../src/formats/atif/open.ts';

const types = meta.map(meta => ({ meta, family: 'atif' }));
const sample = name => readFileSync(new URL('../samples/atif/' + name, import.meta.url), 'utf8');
const trajectory = sample('inventory.atif.jsonl'), events = sample('labels.atif-e.jsonl');
const view = (id, raw) => open(id, { bytes: Buffer.from(raw) });

test('distinguish both headers without names and leave ordinary JSON lines alone', () => {
  const detectId = s => detect(types, 'log', Buffer.from(s))[0]?.meta.id;
  assert.equal(detectId(trajectory), 'atif');
  assert.equal(detectId(events), 'atif-events');
  assert.equal(detectId('{"note":"ATIF-v2.0"}\n{"type":"event"}'), undefined);
  assert.throws(() => view('atif', events));
  assert.throws(() => view('atif-events', trajectory));
});

test('inline actions follow content order, retaining each result once', () => {
  const rows = trajectory.trim().split('\n').map(line => JSON.parse(line));
  rows[3].step.actions.reverse();
  const { view: { html }, facts } = view('atif', rows.map(r => JSON.stringify(r)).join('\r\n'));
  assert.equal(facts.Steps, 3);
  assert.match(html, /check both bins.*clamp.*available.*8.*washer.*available.*10.*pack five kits/s);
  assert.equal(html.match(/available/g).length, 2);
});

test('event updates remain separate and markup stays inert', () => {
  const { view: { html } } = view('atif-events', events.replace('fits on one line', '<script>bad()</script>'));
  assert.match(html, /&lt;nuts &amp; bolts&gt;.*&lt;script&gt;.*measure.*e3.*78 mm\nPrintable width 80 mm.*2 mm to spare/s);
  assert.doesNotMatch(html, /<script|<nuts/);
});

test('reject incomplete and excessive input', () => {
  assert.throws(() => view('atif', trajectory.split('\n')[0]));
  assert.throws(() => view('atif', trajectory + '{"type":"step"'));
  assert.throws(() => view('atif', trajectory + '{"type":"extension","x":' + '['.repeat(65) + ']'.repeat(65) + '}'), /too large/);
  assert.throws(() => view('atif', trajectory + '{"type":"extension"}\n'.repeat(10_000)), /too large/);
});
