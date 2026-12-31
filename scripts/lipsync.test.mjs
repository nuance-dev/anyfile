import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/lipsync/meta.ts';
import open from '../src/formats/lipsync/open.ts';

const sample = name => readFileSync(new URL('../samples/lipsync/' + name, import.meta.url), 'utf8');
const launch = sample('launch.pgo'), blink = sample('blink.dat');
const read = (id, text) => open(id, { bytes: Buffer.from(text), sibling: () => assert.fail('External file requested') });

test('signatures survive renaming and CRLF line endings', () => {
  const family = meta.map(meta => ({ meta, family: 'lipsync' }));
  for (const [id, text] of [['papagayo', launch], ['moho-switch', blink]]) {
    const data = text.replaceAll('\n', '\r\n');
    assert.equal(detect(family, 'unknown', Buffer.from(data))[0].meta.id, id);
    assert.deepEqual(read(id, data), read(id, text));
  }
});

test('Papagayo keeps voices, gaps and inclusive word ends', () => {
  const { view, facts } = read('papagayo', launch);
  assert.equal(facts.Voices, 2);
  assert.equal(facts.Phrases, 3);
  assert.equal(facts.Phonemes, 13);
  assert.match(view.html, /Pilot.*Move up!.*11–13.*FV.*up!.*16–19.*Go!.*Tower.*All clear\..*42–44/s);
  assert.doesNotMatch(view.html, /launch\.wav/);
});

test('Moho uses the next switch to end a hold and leaves the final key open', () => {
  const { view, facts } = read('moho-switch', blink);
  assert.equal(facts.Keys, 9);
  assert.equal(facts.Layers, 3);
  assert.match(view.html, /1–8.*Open.*9–10.*Half.*11–13.*Closed.*34 →.*Open/s);
  assert.match(view.html, /width:23\.529/); // 8 of 34 displayed frames
});

test('treats all labels as text and ignores the project audio path', () => {
  const html = read('papagayo', launch.replace('launch.wav', '../external.wav').replace('Pilot', '<b>&')).view.html;
  assert.match(html, /&lt;b&gt;&amp;/);
  assert.doesNotMatch(html, /external/);
  assert.match(read('moho-switch', 'MohoSwitch1\n1 <img src=x>').view.html, /&lt;img src=x&gt;/);
});

test('rejects malformed records, unbounded counts and unrelated DAT text', () => {
  for (const bad of [launch.slice(0, -9), launch.replace('Move 3 13 3', 'Move 3 13 999999999'),
    launch.replace('11 FV', '14 FV'), launch.replace('11 FV', '5 FV'), launch + 'extra']) {
    assert.throws(() => read('papagayo', bad));
  }
  for (const bad of ['1 Open', 'MohoSwitch1', 'MohoSwitch1\n2 A\n2 B', 'MohoSwitch1\n1 A\n0 B',
    'MohoSwitch1\n9999999999 A', 'MohoSwitch1\n1 ' + 'A'.repeat(1048576)]) {
    assert.throws(() => read('moho-switch', bad));
  }
});
