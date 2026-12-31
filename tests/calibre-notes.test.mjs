import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/calibre-notes/meta.ts';
import open from '../src/formats/calibre-notes/open.ts';

const files = ['tide-table.calibre_highlights', 'fieldwork.calibre_annotation_collection', 'observatory.calibre-bookmarks'];
const sample = i => readFileSync(new URL('../samples/calibre-notes/' + files[i], import.meta.url));
const render = (i, bytes = sample(i)) => open(meta[i].id, { bytes });
const highlights = entries => render(0, Buffer.from(JSON.stringify({ type: 'calibre_highlights', version: 1, highlights: entries })));

test('recognize each export without a filename and reject unrelated JSON', () => {
  const family = meta.map(meta => ({ meta, family: 'calibre-notes' }));
  files.forEach((_, i) => {
    assert.deepEqual(detect(family, 'untitled', sample(i)), [family[i]]);
    assert.throws(() => render((i + 1) % files.length, sample(i)));
  });
  for (const other of ['{}', '{"highlights":[]}', '{"type":"bookmarks","entries":[{"title":"Site","url":"#"}]}']) {
    assert.deepEqual(detect(family, 'untitled', Buffer.from(other)), []);
  }
});

test('show the selected words, chapter, note and original range in order', () => {
  const { view, facts } = render(0);
  assert.equal(view.kind, 'doc');
  assert.equal(facts.Highlights, 3);
  assert.equal(facts.Notes, 2);
  assert.match(view.html, /The missing hour › On the quay.*<mark class="yellow">At low tide.*<aside[^>]*>How long.*\nLook for the steps/);
  assert.match(view.html, /text\/ch1.xhtml · \/4\/2\/1:0 – \/4\/2\/1:102/);
  assert.match(view.html, /<mark class="blue">We measured.*<mark class="green">On the way back.*The tide won\./s);
});

test('group flat library records by book and format, keeping bookmarks among highlights', () => {
  const { view, facts } = render(1);
  assert.deepEqual([facts.Books, facts.Bookmarks, facts.Highlights, facts.Notes], [2, 1, 2, 2]);
  assert.match(view.html, /Book 12 · EPUB.*A silent minute.*Recorder checks.*Book 27 · AZW3.*an echo\./s);
  assert.equal(view.html.match(/<h2>/g).length, 2);
});

test('retain bookmark titles and literal EPUB positions', () => {
  const { view, facts } = render(2);
  assert.equal(facts.Bookmarks, 3);
  assert.match(view.html, /Logbook — the winter sky.*epubcfi\(\/6\/4\/2\/1:0\)/);
  assert.throws(() => render(2, Buffer.from('{"type":"bookmarks","entries":[{"title":"x","pos_type":"epubcfi","pos":"other"}]}')));
});

test('escape text and ignore supplied styling, tombstones and malformed entries', () => {
  const { view, facts } = highlights([null, {}, { removed: true, highlighted_text: 'secret' }, {
    highlighted_text: '<img src=x> & "' + '['.repeat(64), notes: '</aside><script>bad()</script>',
    toc_family_titles: ['<iframe>'], spine_name: '<svg>', timestamp: '<video>',
    style: { kind: 'color', which: 'blue" onclick="bad()' },
  }]);
  assert.equal(facts['Skipped entries'], 3);
  assert.match(view.html, /<mark class="plain">&lt;img src=x&gt; &amp; &quot;/);
  assert.match(view.html, /&lt;script&gt;/);
  assert.doesNotMatch(view.html, /secret|onclick|<(img|iframe|script|svg|video)\b/);
});

test('reject empty, corrupt, unsupported, oversized and deeply nested exports', () => {
  for (const bad of [Buffer.of(255), Buffer.from('{'), Buffer.from('{"type":"calibre_highlights","version":2,"highlights":[{"highlighted_text":"x"}]}')]) {
    assert.throws(() => render(0, bad));
  }
  assert.throws(() => highlights([]), /No readable/);
  assert.throws(() => highlights(Array(5001).fill(null)), /5,000/);
  assert.throws(() => render(0, Buffer.alloc(4 * 1024 * 1024 + 1)), /4 MiB/);
  assert.throws(() => render(0, Buffer.from('['.repeat(33) + ']'.repeat(33))), /too complex/);
});
