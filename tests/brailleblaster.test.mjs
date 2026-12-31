import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/brailleblaster/meta.ts';
import open from '../src/formats/brailleblaster/open.ts';
import binary from '../src/formats/data-binary/meta.ts';

const sample = file => readFileSync(new URL('../samples/brailleblaster/' + file, import.meta.url));
const book = sample('jetty.bbx'), project = sample('ferry.bbz');
const bbx = text => open('bbx', { bytes: Buffer.from(text) });
const bbz = files => open('bbz', { bytes: zipSync(files) });
const xml = body => '<bbdoc xmlns="http://brailleblaster.org/ns/bb" xmlns:bb="http://brailleblaster.org/ns/bb" xmlns:utd="http://brailleblaster.org/ns/utd">' + body + '</bbdoc>';
const section = content => xml('<SECTION bb:type="ROOT">' + content + '</SECTION>');

test('recognize both anonymous documents and leave Blackbox flight logs alone', () => {
  const types = [...meta, ...binary].map(meta => ({ meta, family: '' }));
  const first = (bytes, name = 'unknown') => detect(types, name, bytes)[0]?.meta.id;
  assert.equal(first(book), 'bbx');
  assert.equal(first(project), 'bbz');
  assert.equal(first(Buffer.from('H Product:Blackbox flight data recorder\n'), 'flight.bbx'), 'blackbox');
  assert.equal(first(Buffer.from('<other>' + xml('') + '</other>')), undefined);
  assert.equal(first(Buffer.from('<bbdoc xmlns="urn:elsewhere"/>')), undefined);
  assert.equal(first(zipSync({ 'notes.txt': strToU8('bbx_location') })), undefined);
});

test('preserve the print reading order, emphasis, entities, headings and list', async () => {
  const { view, facts } = await bbx(book);
  assert.equal(view.kind, 'doc');
  assert.equal(facts['Print blocks'], 7);
  assert.match(view.html, /^<h1>Under the jetty<\/h1>.*my <em>sixth<\/em> step/);
  assert.match(view.html, /<strong>Reed &amp; Sons<\/strong>.*<h2>What the tide brings back<\/h2>/);
  assert.ok(view.html.endsWith('<ul><li>A cork with a tooth mark.</li><li>One yellow glove, palm up.</li><li>The missing step.</li></ul>'));
});

test('the project offers two distinct saved braille pages alongside the print poem', async () => {
  const { view, also } = await open('bbz', { bytes: project });
  assert.match(view.html, /^<h1>night ferry<\/h1>.*my ticket is still warm.*one is on the pier<\/p>$/);
  const { pages } = also[0].view;
  assert.equal(pages.length, 2);
  assert.notEqual(pages[0].svg, pages[1].svg);
  // First letter n (dots 1, 3, 4, 5) starts ten cells into the first line.
  assert.match(pages[0].svg, /M281 51h0M281 69h0M290 51h0M290 60h0/);
});

test('read legacy blocks once, keeping metadata, cached translation and active content out of print', async () => {
  const { view, facts } = await bbx(xml('<head>hidden</head><blocklist><block><tme>one <utd:brl>cache</utd:brl></tme>' +
    '<tme emphasis="BOLD">two</tme><utd:newLine/><tme>&lt;img&gt;</tme><script>bad</script></block></blocklist>'));
  assert.equal(view.html, '<p>one <strong>two</strong><br>&lt;img&gt;</p>');
  assert.ok(facts.Content);
  assert.ok(facts.Braille);
});

test('preserve word boundaries across separate inline runs and disclose flattened tables', async () => {
  const { view, facts } = await bbx(section('<CONTAINER bb:type="TABLE"><BLOCK bb:type="TABLE_CELL">red<INLINE> </INLINE>sky</BLOCK></CONTAINER>'));
  assert.equal(view.html, '<p>red sky</p>');
  assert.ok(facts.Tables);
});

test('follow the locator and allow exactly one fallback manuscript without it', async () => {
  const files = { 'old.bbx': strToU8('<unrelated/>'), 'chapter/new.bbx': book };
  const picked = await bbz({ ...files, bbx_location: strToU8('/chapter/new.bbx\r\n') });
  assert.deepEqual(picked.view, (await bbz({ 'book.bbx': book })).view);
  await assert.rejects(bbz(files));
  await assert.rejects(bbz({ ...files, bbx_location: strToU8('/missing.bbx') }));
  await assert.rejects(bbz({ '../book.bbx': book, bbx_location: strToU8('../book.bbx') }));
});

test('reject malformed or excessive input, while a bad optional BRF leaves print readable', async () => {
  await assert.rejects(bbx(book.subarray(0, -20)));
  await assert.rejects(bbx('<!DOCTYPE bbdoc>' + book));
  await assert.rejects(bbx(section('<BLOCK><utd:brl>cache</utd:brl></BLOCK>')));
  await assert.rejects(bbx(section('<SECTION>'.repeat(70) + '<BLOCK>deep</BLOCK>' + '</SECTION>'.repeat(70))));
  await assert.rejects(open('bbz', { bytes: project.subarray(0, -10) }));
  await assert.rejects(bbz({ 'a.bbx': book, bbx_location: new Uint8Array(4097) }));
  const inflated = Buffer.from(project);
  inflated.writeUInt32LE(0xffffffff, inflated.indexOf('PK\x01\x02') + 24);
  await assert.rejects(open('bbz', { bytes: inflated }));
  const bad = await bbz({ 'document.bbx': book, 'document.brf': new Uint8Array(131073) });
  assert.ok(bad.facts.Braille);
  assert.equal(bad.also, undefined);
  assert.match(bad.view.html, /Under the jetty/);
});
