import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import ini from '../src/formats/data-text/meta.ts';
import meta from '../src/formats/picasa/meta.ts';
import open from '../src/formats/picasa/open.ts';

const sample = name => readFileSync(new URL('../samples/picasa/' + name, import.meta.url));
const formats = [...ini, ...meta].map(meta => ({ meta, family: meta.id }));
const first = (name, bytes) => detect(formats, name, bytes)[0]?.meta.id;
const read = src => open('picasa', { bytes: Buffer.from(src), sibling: () => assert.fail('Unexpected sibling read') });

test('sniffs renamed and UTF-16 sidecars without taking ordinary INI', () => {
  assert.equal(first('untitled', sample('album.ini')), 'picasa');
  assert.equal(first('.picasa.ini', Buffer.from('\ufeff[Éclat.JPG]\r\nfilters=bw=1;', 'utf16le')), 'picasa');
  for (const src of ['[Picasa]\nname=Album', '[app]\nfilters=bw=1;', '[x.jpg]\n[app]\nfilters=sat=1,0.7;', '[x.jpg]\nfilters=jpeg;']) {
    assert.equal(first('.picasa.ini', Buffer.from(src)), 'ini');
    assert.throws(() => read(src), /No readable/);
  }
});

test('decodes the crop, area and adjustment amounts in order for each photo', () => {
  const { view, facts } = read(sample('Picasa.ini'));
  assert.equal(facts.Photos, 3);
  assert.equal(facts.Adjustments, 10);
  assert.equal(facts.Crops, 2);
  assert.match(view.html, /x="12.5" y="25" width="75" height="50"/);
  assert.match(view.html, /37.5% retained.*Auto contrast.*Saturation.*width:62.5%.*Unsharp mask.*Canopy.jpg/s);
  assert.match(view.html, /background:#dc8f58/);
});

test('restores leading zeros and avoids double counting the same stored crop', () => {
  const { view, facts } = read(sample('album.ini'));
  assert.equal(facts.Crops, 2);
  assert.equal(facts.Adjustments, 5);
  assert.equal(view.html.match(/<svg /g).length, 2);
  assert.match(view.html, /x="0" y="12.5" width="62.5" height="75"/);
  assert.match(view.html, /0.25 \/ 0 \/ 0.5 \/ fff5ede4 \/ 0.125/);
  assert.match(view.html, /Unsharp mask<span class="value">3</);
});

test('escapes image names, excludes contacts, rejects unsafe or degenerate settings', () => {
  const { view, facts } = read('[Contacts2]\n123=hidden\n[<img onerror=alert(1)>.jpg]\nfaces=rect64(1234),hidden\n' +
    'filters=crop64=1,ffff80001000c000;crop64=1,0000;sat=1,Infinity;ansel=1,ff123456">;unknown=1;sepia=1;');
  assert.equal(facts['Entries omitted'], 5);
  assert.equal(facts.Adjustments, 1);
  assert.match(view.html, /&lt;img.*Sepia/s);
  assert.doesNotMatch(view.html, /hidden|<img|<svg|Infinity|123456/);
});

test('limits input, single records and output expansion', () => {
  assert.throws(() => read(Buffer.alloc(2 * 1024 * 1024 + 1)), /too large/);
  assert.throws(() => read('[a.jpg]\nfilters=' + ';'.repeat(16384)), /too long/);
  assert.throws(() => read('[a.jpg]\nfilters=' + 'bw=1;'.repeat(2049)), /Too many/);
  assert.throws(() => read('[a.jpg]\nfilters=bw=1;\0'), /Invalid/);
  assert.throws(() => read('[a.jpg]\nfilters=crop64=1,abc;'), /No readable/);
});
