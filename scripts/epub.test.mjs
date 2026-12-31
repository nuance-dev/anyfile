// node --test scripts/epub.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Zip } from '../src/core/bytes.ts';
import open from '../src/formats/ebooks/open.ts';

const name = 'tide-watch.epub';
const bytes = new Uint8Array(readFileSync(new URL('../samples/ebooks/' + name, import.meta.url)));
const archive = new Zip(bytes);
const { view, facts } = await open('epub', { bytes, name, ext: 'epub' });
assert.equal(view.kind, 'doc');

test('spine wins over both manifest and ZIP order', () => {
  assert.equal(facts.Title, 'Tide Watch');
  assert.equal(facts.Chapters, 2);
  assert.match(view.html, /id="c0-watch".*First light[\s\S]*At dawn[\s\S]*id="c1-watch".*Moonrise[\s\S]*Under the moon/);
});

test('chapter links resolve paths and fragments separately from the query', () => {
  assert.match(view.html, /href="#c1-watch">Take the night watch/);
  assert.match(view.html, /href="#c0-chart">Check the chart/);
  assert.match(view.html, /id="c0-chart" src="img:Book\/art\/reef map\.png"/);
});

async function asset(path, type) {
  assert.equal(view.images[path]?.type, type, path);
  assert.deepEqual(view.images[path].data, await archive.read(path));
}

test('linked CSS font and inline chart retain the archived bytes', async () => {
  assert.match(view.css, /@font-face\s*\{[^}]*url\("img:Book\/type\/Tide Marks\.ttf"\)/);
  await asset('Book/type/Tide Marks.ttf', 'font/ttf');
  await asset('Book/art/reef map.png', 'image/png');
});

test('identical inline styles resolve each sky relative to its chapter', async () => {
  const rules = [...view.css.matchAll(/\.([\w-]+)\s+\.horizon\s*\{[^}]*url\("img:([^"]+)"\)/g)];
  const sections = [...view.html.matchAll(/<section [^>]*class="([^"]*)"/g)];
  for (const [index, dir] of ['jetty', 'bay'].entries()) {
    const path = 'Book/' + dir + '/sky.png';
    await asset(path, 'image/png');
    const classes = sections[index][1].split(/\s+/);
    assert.deepEqual(rules.filter(m => classes.includes(m[1])).map(m => m[2]), [path]);
  }
});
