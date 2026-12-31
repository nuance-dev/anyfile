import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { Zip } from '../src/core/bytes.ts';
import meta from '../src/formats/appinventor/meta.ts';
import open from '../src/formats/appinventor/open.ts';

const sample = readFileSync(new URL('../samples/appinventor/TrailNote.aia', import.meta.url));
const dir = 'src/appinventor/ai_demo/TrailNote/', manifest = 'youngandroidproject/project.properties';
const scm = dir + 'Screen1.scm', bky = dir + 'Screen1.bky';
const zip = new Zip(sample), files = {};
for (const path of zip.entries.keys()) files[path] = await zip.text(path);
const make = (changes, level = 6) => zipSync(Object.fromEntries(Object.entries({ ...files, ...changes })
  .filter(([, value]) => value !== null).map(([key, value]) => [key, strToU8(value)])), { level });
const sniff = bytes => meta[0].sniff(bytes, 'untitled');
const read = bytes => open('aia', { bytes, name: 'untitled', ext: '', sibling() { assert.fail('external read'); } });

test('sniffs actual local ZIP names and ignores payload text and plain ZIPs', () => {
  assert.ok(sniff(sample.subarray(0, 80)));
  assert.ok(sniff(make({ [manifest]: null })));
  assert.equal(sniff(sample.subarray(0, 31)), false);
  assert.equal(sniff(zipSync({ 'notes.txt': strToU8(manifest) }, { level: 0 })), false);
  assert.equal(sniff(strToU8(files[scm])), false);
});

test('opens the main form first and follows nested components, values and next statements', async () => {
  const { view, facts, also } = await read(sample);
  assert.equal(view.kind, 'doc');
  assert.deepEqual([facts.Project, facts['Main screen'], facts.Screens, facts.Components, facts.Blocks],
    ['TrailNote', 'Screen1', 2, 4, 5]);
  assert.match(view.html, /Screen1 · Trail check-in.*TrailPanel.*<section>.*Status.*Ready for a walk\?.*Start walk/);
  assert.match(view.html, /when Start.Click.*set Status.Text.*Follow the blue markers.*<\/section><div>.*set Start.Enabled.*false/);
  assert.match(view.html, /Guide · Trail guide.*Pack water &amp; a map\..*No blocks/);
  assert.equal(also[0].view.kind, 'text');
  assert.ok([scm, bky, dir + 'Guide.scm', dir + 'Guide.bky'].every(p => also[0].view.text.includes(files[p])));
});

test('escapes design and block text, skips assets and never exposes an executable view', async () => {
  const { view, facts, also, read: extract } = await read(make({
    [scm]: files[scm].replace('Ready for a walk?', '<img src=x onerror=alert(1)>'),
    [bky]: files[bky].replace('Follow the blue markers', '&lt;script&gt;').replace('Start" event_name', '&lt;button&gt;" event_name'),
    'assets/external_comps/example/ignored.txt': 'ignored'.repeat(170000),
  }, 0));
  assert.equal(facts.Assets, 1);
  assert.equal(extract, undefined);
  assert.match(view.html, /&lt;img.*when &lt;button&gt;.Click.*&lt;script&gt;/);
  assert.doesNotMatch(view.html, /<img|<script|<button|ignored/);
  assert.equal(also[0].view.lang, 'plaintext');
  assert.doesNotMatch(also[0].view.text, /ignored/);
});

test('accepts namespaced mutations and shows unknown blocks and disabled states', async () => {
  const { view } = await read(make({ [bky]: files[bky].replaceAll('<mutation ', '<html:mutation xmlns:html="urn:test" ')
    .replace('type="logic_boolean"', 'type="custom" disabled="true"') }));
  assert.match(view.html, /when Start.Click.*set Start.Enabled.*\[disabled\] custom · FALSE/);
});

test('rejects unpaired screens, malformed sources, traversal and forged ZIP metadata', async () => {
  await assert.rejects(read(sample.subarray(0, -5)), /directory/);
  await assert.rejects(read(make({ [manifest]: null })), /Missing/);
  await assert.rejects(read(make({ [manifest]: 'main=../bad\nname=demo' })), /properties/);
  await assert.rejects(read(make({ [scm]: files[dir + 'Guide.scm'] })), /Mismatched/);
  await assert.rejects(read(make({ [bky]: null })), /Missing/);
  await assert.rejects(read(make({ [bky]: '<!DOCTYPE xml><xml/>' })), /XML/);
  await assert.rejects(read(make({ [bky]: '<xml><block>' })), /XML/);
  await assert.rejects(read(make({ 'src/../bad': 'x' })), /path/);
  const forged = Buffer.from(sample), start = forged.readUInt32LE(forged.length - 6);
  forged[start + 16] ^= 1;
  await assert.rejects(read(forged), /Damaged/);
  forged.writeUInt32LE(0xffffffff, start + 24);
  await assert.rejects(read(forged), /too large/);
});

test('bounds sizes before reading, limits components and handles long block chains iteratively', async () => {
  for (const level of [0, 6]) await assert.rejects(read(make({ [bky]: ' '.repeat(1048577) }, level)), /too large/);
  const root = JSON.parse(files[scm].split('\n')[2]);
  root.Properties.$Components = Array(2001).fill({ $Type: 'Label', $Name: 'A' });
  await assert.rejects(read(make({ [scm]: '#|\n$JSON\n' + JSON.stringify(root) + '\n|#' })), /Too many components/);
  const chain = (tag, n) => '<xml>' + ('<block type="x"><' + tag + '>').repeat(n) + ('</' + tag + '></block>').repeat(n) + '</xml>';
  await assert.rejects(read(make({ [bky]: chain('value', 40) })), /deeply/);
  assert.equal((await read(make({ [bky]: chain('next', 1200) }))).facts.Blocks, 1200);
  await assert.rejects(read(make({ [bky]: chain('next', 5001) })), /Too many blocks/);
});
