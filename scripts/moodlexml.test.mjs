import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/moodlexml/meta.ts';
import open from '../src/formats/moodlexml/open.ts';

const sample = readFileSync(new URL('../samples/moodlexml/light.xml', import.meta.url), 'utf8');
const sniff = s => meta[0].sniff(Buffer.from(s), 'export');
const read = s => open('moodlexml', { name: 'quiz.xml', ext: 'xml', bytes: Buffer.from(s) });
const essay = '<question type="essay"><name><text>Explain</text></name><questiontext format="html"><text>Why?</text></questiontext></question>';

test('uses Moodle structure even without a filename and leaves ordinary XML alone', () => {
  assert.ok(sniff(sample));
  assert.ok(sniff('<!-- export --><quiz>' + essay + '</quiz>'));
  assert.equal(sniff('<quiz><question>One</question></quiz>'), false);
  assert.equal(sniff('<doc><quiz>' + essay + '</quiz></doc>'), false);
  assert.equal(sniff('<quiz><!--' + essay + '--></quiz>'), false);
});

test('renders categories, instructions and six question types with separate answer keys', () => {
  const { view, facts, also } = read(sample);
  assert.equal(view.kind, 'doc');
  assert.equal(facts.Questions, 6);
  assert.equal(facts['Skipped entries'], undefined);
  assert.equal(also[0].view.text, sample);
  assert.equal(view.html.match(/<details>/g).length, 5);
  for (const part of ['Light and colour', 'Imagine three spotlights', '1. The yellow spot', 'Select all that apply · 2 points',
    'Which two lights', '50%</strong> · Red', '-50%</strong> · Blue', 'Red supplies one half', 'mix by addition',
    '100%</strong> · false', '50%</strong> · blue-green', 'Red + blue → Magenta', '16 ± 0.1', '6. Lights and pigments', 'Essay']) {
    assert.ok(view.html.includes(part), part);
  }
});

test('turns embedded HTML into inert text, escapes plain fields and skips unsupported entries', () => {
  const mixed = essay.replace('Why?', '<![CDATA[<p>A &amp; B</p><script>bad()</script><img src="x"><p>Why?</p>]]>')
    .replace('Explain', '&lt;b&gt;Title&lt;/b&gt;');
  const { view, facts } = read('<quiz>' + mixed + essay.replace('essay', 'unknown') + '</quiz>');
  assert.equal(facts['Skipped entries'], 1);
  assert.match(view.html, /&lt;b&gt;Title&lt;\/b&gt;/);
  assert.match(view.html, /A &amp; B<br>Why\?/);
  assert.doesNotMatch(view.html, /bad\(\)|<script|<img/);
});

test('rejects malformed, unsupported and oversized banks', () => {
  assert.throws(() => read(sample.slice(0, -9)), /complete/);
  assert.throws(() => read('<!DOCTYPE quiz><quiz>' + essay + '</quiz>'), /complete/);
  assert.throws(() => read('<quiz><question type="unknown"/></quiz>'), /No supported/);
  assert.throws(() => read('x'.repeat(2 ** 21 + 1)), /2 MiB/);
  assert.throws(() => read('<quiz>' + essay.repeat(2001) + '</quiz>'), /too many Moodle questions/i);
  assert.throws(() => read(sample.replace('Imagine', '<i>'.repeat(60) + 'Imagine')), /deeply nested/);
  assert.throws(() => read(sample.replace('<single>', '<answer/>'.repeat(129) + '<single>')), /Too many answers/);
});
