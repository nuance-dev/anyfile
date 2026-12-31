import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/brat/meta.ts';
import open from '../src/formats/brat/open.ts';

const sample = name => readFileSync(new URL('../samples/brat/' + name + '.ann', import.meta.url));
const delivery = sample('delivery');
const sentence = '🚲 Aster sends red and blue flags to Quay. Aster waits.';
const read = (data, source = null) => open('brat', {
  name: 'story.ANN', ext: 'ann', bytes: Buffer.from(data),
  sibling: async name => name === 'story.txt' && source !== null ? Buffer.from(source) : null,
});

test('recognizes a span signature without relying on an extension', () => {
  const sniff = data => meta[0].sniff(Buffer.from(data), 'unknown');
  assert.ok(sniff(delivery));
  assert.ok(sniff('\ufeffT12\tPlace 1 2;4 5\tx y\r\n'));
  for (const data of ['', 'T1\tWord 1 2', 'T1\t2\t3', 'Title\nT1\tWord 0 1\tx', 'R1\tRole From:T1 To:T2'])
    assert.equal(sniff(data), false);
});

test('shows standalone text, event roles, relations, groups, attributes, references and notes', async () => {
  const { view, facts } = await read(delivery);
  assert.equal(view.kind, 'doc');
  assert.equal(facts['Text annotations'], 6);
  assert.equal(facts['Other annotations'], 6);
  assert.equal(facts['Missing references'], undefined);
  assert.doesNotMatch(view.html, /<mark>/);
  assert.match(view.html, /red blue.*14–17, 22–26/);
  assert.match(view.html, /Trigger <a href="#ann-T2">sends .*Sender <a href="#ann-T1">Aster /);
  assert.match(view.html, /Shade <a href="#ann-T5">red blue /);
  assert.match(view.html, /Equiv.*#ann-T1.*#ann-T6/);
  assert.match(view.html, /Mode.*#ann-E1.*Cycle/);
  assert.match(view.html, /Stops:Q7 · Quay landing/);
  assert.match(view.html, /AnnotatorNotes.*Two colours, one parcel\./);
});

test('matches offsets by code point and never repeats overlapping text', async () => {
  const { view, facts } = await read(delivery, sentence);
  assert.equal(facts['Source text'], 'Matched');
  assert.equal(view.html.split('</p>')[0].replace(/<[^>]+>/g, ''), sentence);
  assert.match(view.html, /🚲 <mark>Aster<\/mark>/);
  const cross = await read('T1\tA 0 2;4 6\tab ef\nT2\tB 1 3\tbc', 'abcdef');
  assert.match(cross.view.html, /<mark>ab<\/mark><mark>c<\/mark>d<mark>ef<\/mark>/);
});

test('keeps labels when companion text is stale, invalid or oversized', async () => {
  for (const source of ['Aster', sentence.replace('blue', 'grey'), Buffer.from([255]), 'z'.repeat(262145)]) {
    const { view, facts } = await read(delivery, source);
    assert.notEqual(facts['Source text'], 'Matched');
    assert.doesNotMatch(view.html, /<mark>/);
    assert.match(view.html, /red and blue flags/);
  }
});

test('escapes content and emits only local references', async () => {
  const { view } = await read(sample('kiosk'), '<North> & Café');
  assert.match(view.html, /<mark>&lt;North&gt; &amp; Café<\/mark>/);
  assert.ok(view.html.indexOf('id="ann-T1"') < view.html.indexOf('id="ann-T2"'));
  assert.match(view.html, /Verified.*#ann-R1.*true/);
  const data = 'T1\t<i> 0 5\t<img>\n#1\tNote T1\t<script>text</script>\nN1\tReference T1 Url:https://example.invalid\tlabel';
  const x = await read(data, '<img>');
  assert.doesNotMatch(x.view.html, /<(img|i|script)>|href="(?!#ann-)/);
  assert.match(x.view.html, /&lt;script&gt;/);
  let asked = false;
  await open('brat', { name: '../other.ann', bytes: delivery, sibling: async () => { asked = true; } });
  assert.equal(asked, false);
});

test('resolves links one hop and flags absent targets', async () => {
  const { view, facts } = await read('T1\tRun 0 3\trun\nE1\tRun:T1 Cause:E1 Agent:T9');
  assert.equal(facts['Missing references'], 1);
  assert.match(view.html, /Cause <a href="#ann-E1">Run /);
  assert.match(view.html, /T9<\/code> \(missing\)/);
  assert.doesNotMatch(view.html, /href="#ann-T9"/);
});

test('rejects malformed records, unsafe offsets and excessive expansion', async () => {
  const span = 'T1\tWord 0 1\tx';
  for (const data of ['', 'x', Buffer.from([255]), 'T1\tWord 0 0\tx', 'T1\tWord 0 5;2 6\tx',
    'T1\tWord 1 9007199254740992\tx', span + '\n' + span, span + '\nR1\tNear Arg1:T1',
    span + '\nE1\tMove:E1', span + '\nA1\tFlag x', span + '\0', span + 'x'.repeat(8192),
    Buffer.alloc(2 * 1024 * 1024 + 1), Array.from({ length: 5001 }, (_, i) => 'T' + i + '\tWord 0 1\tx').join('\n'),
    span + ('\n*\tEquiv' + ' T1'.repeat(2000)).repeat(6)]) await assert.rejects(read(data));
});
