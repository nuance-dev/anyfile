// Run with node --test scripts/subtitles.test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import open from '../src/formats/subtitles-edit/open.ts';

const hold = '<i>Hold &amp; wait.</i><br>Display: &lt;open&gt;.';
const voice = name => `<span class="who">${name}</span>`;
const gate = 'Gate 3 &lt; 5 &amp; rising.';
const cases = {
  srt: [
    ['00:59:59.875 to 01:00:12.750', hold],
    ['01:00:00.005 to 01:00:00.500', 'North: <b>Ready.</b>'],
    ['01:00:00.005 to 01:00:01.025', 'South: Ready.'],
    ['01:00:06.015 to 01:00:07.004', gate],
  ],
  vtt: [
    ['00:59:59.875 to 01:00:12.750', voice('Lock &amp; Tow &lt;A&gt;') + hold],
    ['01:00:00.005 to 01:00:00.500', voice('North') + '<b>Ready.</b>'],
    ['01:00:00.005 to 01:00:01.025', voice('South') + 'Ready.'],
    ['01:00:06.015 to 01:00:07.004', gate],
  ],
  ass: [
    ['00:59:59.870 to 01:00:12.750', voice('Lock &amp; Tow') + hold],
    ['01:00:00.050 to 01:00:00.500', voice('North') + 'Ready.'],
    ['01:00:00.050 to 01:00:01.020', voice('South') + 'Ready.'],
    ['01:00:06.010 to 01:00:07.040', 'Gate 3 &lt; 5, rising.'],
  ],
};

for (const [ext, expected] of Object.entries(cases)) test(`${ext} preserves overlapping cues, order and escaped text`, async () => {
  const name = `lock-gates.${ext}`;
  const bytes = new Uint8Array(await readFile(new URL(`../samples/subtitles-edit/${name}`, import.meta.url)));
  const { view, facts, also } = await open(ext, { name, ext, bytes });
  assert.equal(view.kind, 'doc');
  const rows = [...view.html.matchAll(/<span title="([^"]+)">[^<]*<\/span><div dir="auto">(.*?)<\/div>/g)];
  assert.deepEqual(rows.map(([, range, text]) => [range, text]), expected);
  assert.equal(facts.Lines, 4);
  assert.equal(facts.Length, '1:00:12');
  // The first cue is still active even after both short replies end.
  assert.doesNotMatch(view.html, /class="cue[^"]* gap"/);
  if (ext === 'ass') {
    const screen = also.find(a => a.name === 'On screen').view;
    assert.match(screen.pages[0].svg, /Display: &lt;open&gt;\./);
    assert.doesNotMatch(screen.pages[0].svg, /<open>/);
  }
});

test('ass combines layered copies for one speaker and leaves a later repeat separate', async () => {
  const bytes = new TextEncoder().encode(`[Script Info]
ScriptType: v4.00+
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:02.00,Default,North,0,0,0,,Ready.
Dialogue: 1,0:00:01.50,0:00:03.00,Default,North,0,0,0,,Ready.
Dialogue: 1,0:00:04.00,0:00:05.00,Default,North,0,0,0,,Ready.`);
  const { view, facts } = await open('ass', { name: 'layers.ass', ext: 'ass', bytes });
  assert.equal(facts.Lines, 2);
  assert.match(view.html, /title="00:00:01\.000 to 00:00:03\.000"/);
  assert.match(view.html, /title="00:00:04\.000 to 00:00:05\.000"/);
});
