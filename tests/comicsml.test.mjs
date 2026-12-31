import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import meta from '../src/formats/comicsml/meta.ts';
import open from '../src/formats/comicsml/open.ts';

const sample = readFileSync(new URL('../samples/comicsml/timetable.xml', import.meta.url), 'utf8');
const sniff = s => meta[0].sniff(Buffer.from(s), 'untitled');
const read = s => open('comicsml', { bytes: Buffer.from(s) });
const comic = s => `<comic version="0.2"><title>Proof</title><strip id="one">${s}</strip></comic>`;
const panels = s => `<panels><panel><panel-desc>${s}</panel-desc></panel></panels>`;

test('detect ComicsML without a name, including an external DTD declaration', () => {
  assert.ok(sniff(sample));
  const declared = '<!-- draft --><!DOCTYPE comic SYSTEM "comics_ml.dtd">' + comic(panels('<action>Fog</action>'));
  assert.ok(sniff(declared));
  assert.match(read(declared).view.html, /Fog/);
  assert.ok(meta[0].sniff(Buffer.from('\ufeff' + declared, 'utf16le'), 'untitled'));
  assert.ok(!sniff('<article>' + declared + '</article>'));
  assert.ok(!sniff('<!-- ' + sample + ' --><metadata/>'));
  assert.ok(!sniff(sample.replace('version="0.2"', 'version="1.0"')));
  assert.ok(!sniff('<comic version="0.2"><title>Index</title></comic>'));
});

test('keep panels, speakers, vocal effects and translated descriptions in reading order', () => {
  const { view, facts } = read(sample);
  assert.equal(view.kind, 'doc');
  assert.equal(facts.Strips, 2);
  assert.equal(facts.Panels, 4);
  assert.deepEqual(view.html.match(/Panel \d/g), ['Panel 1', 'Panel 2', 'Panel 3', 'Panel 1']);
  let pos = -1;
  for (const phrase of ['Dock 4', 'A single rubber boot', 'Pip · whisper', '<b>East Spit</b>?',
    'Port &amp; Starboard → Pip', '<strong>now</strong>!', 'Pip · thought', '…', 'Six hours later.',
    'Pip · shout', 'East Spit?!', '<small>Next tide.</small>', 'Return ticket', 'Express service.',
    'lang="es"', 'Servicio exprés.']) {
    pos = view.html.indexOf(phrase, pos + 1);
    assert.ok(pos >= 0, phrase);
  }
});

test('separate preview panels from the strip and keep untrusted content inert', () => {
  const teaser = '<teaser>' + panels('<action>Preview</action>') + '</teaser>';
  const full = '<panels><panel><url>https://example.invalid/art</url><caption>&lt;img&gt;</caption>' +
    '<panel-desc><speech tone="&quot; onclick=&quot;"><character>A &amp; B</character>' +
    '<text><![CDATA[<script>]]></text></speech><thought/></panel-desc></panel></panels>';
  const { view, facts } = read(comic(teaser + full));
  assert.match(view.html, /<details>.*Preview.*<\/details>.*&lt;img&gt;.*A &amp; B.*&lt;script&gt;/);
  assert.doesNotMatch(view.html, /<img|<script|example\.invalid|onclick="/);
  assert.equal(facts['Linked pictures not loaded'], 1);
  assert.equal(facts['Unsupported or incomplete lines'], 1);
  assert.match(read(comic(teaser)).view.html, /<details open>/);
});

test('reject missing content, entities, excessive sizes and deep or amplified input', () => {
  assert.throws(() => read(comic('<panels><panel><url>picture.png</url></panel></panels>')), /No readable/);
  assert.throws(() => read(sample.slice(0, -10)), /incomplete/);
  assert.throws(() => read('<!DOCTYPE comic [<!ENTITY x "a">]>' + sample), /Unsupported/);
  assert.throws(() => read(' '.repeat(4194305)), /MiB/);
  assert.throws(() => read('<a/>'.repeat(80001)), /tags/);
  assert.throws(() => read(comic('<panels>' + '<panel/>'.repeat(3001) + '</panels>')), /Too many comic panels/);
  assert.throws(() => read(comic(panels('<a>'.repeat(10000) + '</a>'.repeat(10000)))), /nesting/);
  assert.throws(() => read(sample.replace('<panel>', '<panel xml:lang="' + 'x'.repeat(65) + '">')), /language/);
});
