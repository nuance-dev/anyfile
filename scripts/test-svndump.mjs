// node --test scripts/test-svndump.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import open from '../src/formats/svndump/open.ts';

const dump = readFileSync(new URL('../samples/svndump/menu.svndump', import.meta.url), 'utf8');
const read = text => open('svndump', { bytes: Buffer.from(text) });

test('history, copies, UTF-8 file bodies and properties', () => {
  const { view, facts } = read(dump);
  assert.equal(facts.Revisions, 4);
  assert.equal(facts['Path changes'], 7);
  assert.match(view.html, /tags\/summer\/.*trunk@r2/);
  assert.match(view.html, /crème brûlée &amp; retire the draft/);
  assert.match(view.html, /Crème brûlée  2 scoops/);
  assert.match(view.html, /status<\/code> = draft/);
});

test('embedded markup and record markers stay inside the file body', () => {
  const input = dump.replace('Cloudberry   2 scoops', '<b>\nNode-path: x</b>!');
  const { view, facts } = read(input);
  assert.equal(facts['Path changes'], 7);
  assert.match(view.html, /&lt;b&gt;\nNode-path: x&lt;\/b&gt;/);
  const binary = read(dump.replace('Cloudberry', '\0loudberry'));
  assert.equal(binary.facts['Binary values omitted'], 1);
  assert.match(binary.view.html, /tags\/summer\//);
});

test('invalid sizes and truncated records fail closed', () => {
  for (const bad of [
    dump.replace('V 38', 'V 37'),
    dump.replace('Content-length: 74', 'Content-length: 73'),
    dump.replace('V 22', 'V 999999999999999'),
    dump.slice(0, dump.indexOf('Crème brûlée')),
    dump.replace('Node-action: delete', 'Node-action: unknown'),
  ]) assert.throws(() => read(bad));
});
