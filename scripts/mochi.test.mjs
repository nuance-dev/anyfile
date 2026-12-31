import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/planning-life/meta.ts';
import open from '../src/formats/planning-life/open.ts';

const all = meta.map(m => ({ family: 'planning-life', meta: m }));
const sample = name => new Uint8Array(readFileSync(new URL('../samples/planning-life/' + name + '.mochi', import.meta.url)));
const bundle = (data, path = 'data.edn') => zipSync({ [path]: strToU8(data) });
const read = bytes => open('mochi', { name: 'example.mochi', ext: 'mochi', bytes, sibling: assert.fail });
const edn = s => bundle('{:version 2 :decks [{:name "Deck" :cards [' + s + ']}]}');

test('recognises both examples after renaming, leaves ordinary data.json archives alone', () => {
  for (const name of ['Night sky', 'Print shop']) {
    assert.equal(detect(all, 'renamed', sample(name))[0].meta.id, 'mochi');
  }
  const zip = zipSync({ 'data.json': strToU8('{"version":2,"items":[]}') }, { level: 0 });
  assert.ok(!detect(all, 'notes.zip', zip).some(c => c.meta.id === 'mochi'));
});

test('renders named decks and all sides from deflated EDN', async () => {
  const { view, facts } = await read(sample('Night sky'));
  assert.equal(view.kind, 'doc');
  assert.equal(facts.Cards, 4);
  assert.match(view.html, /Finding north.*<div class="q">.*pole\?.*<div class="a"><div>Polaris/);
  assert.match(view.html, /outer edge of the bowl\.<hr>Follow the line/);
  assert.match(view.html, /Measuring the sky.*90°.*same width\.<br>Both/);
});

test('resolves Transit cache codes and top-level cards by deck id', async () => {
  const { view, facts } = await read(sample('Print shop'));
  assert.equal(facts.Cards, 3);
  assert.equal(view.html.match(/<h2>/g).length, 1);
  assert.match(view.html, /At the print shop.*raised surface.*brayer.*rolls ink.*print reverses/);
});

test('keeps card markup inert, skips media and preserves escaped text', async () => {
  const bytes = zipSync({
    'data.edn': strToU8('{:version 2 ; note\n :decks [{:name "<test>" :cards [{:content "A & B\\r\\n---\\r\\n<img src=\\"https://example.invalid\\">\\n<script>throw 1</script>" :date #inst "2020-01-01"}]}]}'),
    'attachments/unused': new Uint8Array(512),
  });
  const { view } = await read(bytes);
  assert.deepEqual(view.images, {});
  assert.match(view.html, /&lt;test&gt;.*A &amp; B.*&lt;img.*&lt;script&gt;/);
  assert.doesNotMatch(view.html, /<img|<script|<a\b/);
});

test('handles verbose Transit JSON and escaped prefixes', async () => {
  const json = { '~:version': 2, '~:cards': [{ '~:deck-id': '~:Archive1', '~:content': '~^Hello\n---\nOK' }] };
  const { view } = await read(bundle(JSON.stringify(json), 'data.json'));
  assert.match(view.html, /\^Hello.*OK/);
});

test('rejects malformed or ambiguous data and unrelated archives', async () => {
  for (const bytes of [
    sample('Night sky').slice(0, -20), bundle('[]', 'other'), bundle('{:version 1 :decks []}'),
    bundle('{:version 2 :decks [}'), bundle('{:version 2 :decks [] :version 3}'),
    bundle('["^ ","~:version",2,"^9",[]]', 'data.json'), bundle('["^ ","~:version"]', 'data.json'),
    zipSync({ 'data.json': strToU8('{}'), 'data.edn': strToU8('{}') }),
  ]) await assert.rejects(read(bytes));
});

test('bounds both encodings, cache expansion, and forged ZIP sizes', async () => {
  const deep = '['.repeat(75) + ']'.repeat(75);
  for (const path of ['data.json', 'data.edn']) await assert.rejects(read(bundle(deep, path)), /too large/);
  const cache = ['~:' + 'x'.repeat(100000), ...Array(100).fill('^0')];
  await assert.rejects(read(bundle(JSON.stringify(cache), 'data.json')), /too large/);
  const bytes = bundle('x'.repeat(5 << 20));
  await assert.rejects(read(bytes), /too large/);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const central = dv.getUint32(bytes.length - 6, true);
  dv.setUint32(central + 24, 200, true);
  await assert.rejects(read(bytes), /Invalid Mochi/);
});

test('reports skipped cards instead of rendering empty or oversized content', async () => {
  const { view, facts } = await read(edn('{:content "Short"} {} {:content "' + 'x'.repeat(70000) + '"}'));
  assert.equal(facts.Cards, 1);
  assert.equal(facts['Cards omitted'], 2);
  assert.match(view.html, /Short/);
  assert.ok(view.html.length < 1000);
});

test('caps the number of cards and sides even in highly compressible input', async () => {
  const tooManySides = '{:content "' + 'a\\n---\\n'.repeat(16) + 'b"}';
  const { view, facts } = await read(edn(tooManySides + ' {:content "Short"}'.repeat(3001)));
  assert.equal(facts.Cards, 3000);
  assert.equal(facts['Cards omitted'], 2);
  assert.equal(view.html.match(/class="flash"/g).length, 3000);
});
