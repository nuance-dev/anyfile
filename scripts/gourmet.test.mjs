import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/gourmet/meta.ts';
import open from '../src/formats/gourmet/open.ts';

const sample = readFileSync(new URL('../samples/gourmet/summer.grmt', import.meta.url), 'utf8');
const read = xml => open('gourmet', { name: 'test.grmt', ext: 'grmt', bytes: Buffer.from(xml) });
const wrap = content => '<gourmetDoc><recipe>' + content + '</recipe></gourmetDoc>';

test('wins by XML structure with the full registry, without claiming unrelated XML', async () => {
  const registry = [], root = new URL('../src/formats/', import.meta.url);
  for (const family of readdirSync(root)) {
    const path = new URL(family + '/meta.ts', root);
    if (existsSync(path)) for (const meta of (await import(path.href)).default) registry.push({ family, meta });
  }
  for (const name of ['cookbook', 'data.xml', 'SUMMER.GRMT'])
    assert.equal(detect(registry, name, Buffer.from(sample))[0].meta.id, 'gourmet');
  for (const xml of ['<recipeml><recipe/></recipeml>', '<book>' + sample + '</book>', '<!--' + sample + '-->', '<gourmetDoc/>'])
    assert.equal(meta[0].sniff(Buffer.from(xml), 'data.xml'), false);
});

test('keeps groups, ranges, steps and notes in order and links the named dressing', () => {
  const { view, facts } = read(sample);
  assert.equal(view.kind, 'doc');
  assert.equal(facts.Recipes, 2);
  assert.equal(facts.Ingredients, 8);
  const parts = ['Peach &amp; fennel salad', 'Serves 4', 'Prep 15 minutes', '<h3>Salad</h3>',
    '<b>1/2 bulb</b> fennel', '<h3>To finish</h3>', '<a href="#dish-1">Mint &amp; lime dressing</a>',
    '<b>1–2 tbsp</b> toasted pumpkin seeds', 'Cut the peaches', 'Spoon over', 'try firm pears',
    'id="dish-1"', 'Yield 1 batch', '<b>6</b> mint leaves', 'Whisk the lime juice'];
  let at = -1;
  for (const part of parts) {
    at = view.html.indexOf(part, at + 1);
    assert.notEqual(at, -1, part);
  }
});

test('never turns file markup, image data or source fields into active content', () => {
  const { view, facts } = read(wrap(`<title>&lt;script&gt;bad()&lt;/script&gt;</title>
    <instructions><![CDATA[<img src=x onerror=bad()> & stir]]></instructions>
    <source>https://example.invalid/</source><image>ignored</image>`));
  assert.doesNotMatch(view.html, /<(?:script|img|a\s)|ignored/);
  assert.match(view.html, /&lt;img src=x onerror=bad\(\)&gt; &amp; stir/);
  assert.equal(facts['Images omitted'], 1);
});

test('does not guess duplicate or external references, expand cycles or hide omissions', () => {
  const duplicate = read(sample.replace('id="12"', 'id="7"'));
  assert.equal(duplicate.facts['Unresolved references'], 1);
  assert.doesNotMatch(duplicate.view.html, /href=/);
  const missing = read(sample.replace('refid="7"', 'refid="https://example.invalid/"')
    .replace('<ingredient>', '<ingredient><amount>2</amount></ingredient><ingredient>')
    .replace('</gourmetDoc>', '<recipe><title>Empty</title></recipe></gourmetDoc>'));
  assert.equal(missing.facts['Skipped ingredients'], 1);
  assert.equal(missing.facts['Skipped recipes'], 1);
  assert.doesNotMatch(missing.view.html, /href=|example.invalid|Empty/);
  const cycle = read(sample.replace('refid="7"', 'refid="12"'));
  assert.equal(cycle.facts.Ingredients, 8);
  assert.match(cycle.view.html, /href="#dish-0"/);
});

test('rejects empty, truncated, deeply nested or oversized cookbooks and external DTDs', () => {
  assert.throws(() => read(wrap('<title>Only a title</title>')), /No recipe content/);
  assert.throws(() => read(sample.slice(0, -12)), /incomplete/);
  assert.throws(() => read(sample.replace('gourmetDoc>', 'gourmetDoc SYSTEM "https://example.invalid/">')), /Invalid/);
  assert.throws(() => read(wrap('<b>'.repeat(40) + '</b>'.repeat(40))), /nested/);
  assert.throws(() => read(wrap('<x/>'.repeat(100001))), /markup/);
  assert.throws(() => read('<gourmetDoc>' + '<recipe/>'.repeat(501) + '</gourmetDoc>'), /500/);
  assert.throws(() => read(Buffer.alloc((8 << 20) + 1)), /8 MiB/);
});

test('indexes larger collections with generated anchors and limits repeated group headings', () => {
  const book = '<gourmetDoc>' + '<recipe><title>A &amp; B</title><instructions>Mix.</instructions></recipe>'.repeat(4) + '</gourmetDoc>';
  const { view } = read(book);
  assert.match(view.html, /<summary>4 recipes<\/summary>/);
  assert.match(view.html, /<a href="#dish-3">A &amp; B<\/a>/);
  assert.doesNotMatch(read(sample).view.html, /<summary>/);
  const rows = '<ingredient><item>mint</item></ingredient><inggroup/>'.repeat(101);
  const groups = '<inggroup><groupname>' + 'x'.repeat(1000) + '</groupname>' + rows + '</inggroup>';
  assert.throws(() => read(wrap('<ingredient-list>' + groups + '</ingredient-list>')), /headings/);
  assert.throws(() => read(wrap('<instructions>' + 'x'.repeat((2 << 20) + 1) + '</instructions>')), /text/);
});
