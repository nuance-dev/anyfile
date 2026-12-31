// node --test scripts/check-score-exercise.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/scores/meta.ts';
import open from '../src/formats/scores/open.ts';

const scores = meta.map(meta => ({ family: 'scores', meta }));
const fixture = ext => readFileSync(new URL(`../samples/scores/dyad-rest.${ext}`, import.meta.url));
async function exercise(ext, bytes = fixture(ext)) {
  const name = `dyad-rest.${ext}`, id = ext === 'mid' ? 'midi' : 'musicxml';
  assert.equal(detect(scores, 'untitled', bytes)[0]?.meta.id, id);
  return open(id, { name, ext, bytes, sibling: async () => null });
}

// Quarter-note dyad, quarter rest, half note. Allow a release tick at the end of engraved notes.
function checkNotes(view) {
  assert.equal(view.kind, 'notes');
  assert.equal(view.tracks.length, 1);
  const notes = view.tracks[0].notes;
  assert.deepEqual(notes.map(n => [n.n, n.t]), [[62, 0], [66, 0], [69, 1]]);
  for (const [i, d] of [0.5, 0.5, 1].entries()) assert.ok(Math.abs(notes[i].d - d) < 0.01);
}

test('MusicXML engraves the dyad, accidental and rest and offers matching playback', async () => {
  const { view, also, facts } = await exercise('musicxml');
  assert.equal(view.kind, 'pages');
  const svg = view.pages[0].svg;
  for (const [name, count] of Object.entries({ note: 3, chord: 1, rest: 1, accid: 1 })) {
    assert.equal(svg.match(new RegExp(`class="${name}"`, 'g'))?.length, count, name);
  }
  checkNotes(also.find(a => a.name === 'Play').view);
  assert.equal(facts.Title, 'Dyad & Rest');
  assert.match(svg, />Dyad &amp; Rest<\/text>/);
  assert.equal(facts.Composer, 'A & B');
  assert.match(svg, />A &amp; B<\/text>/);
});

test('MIDI keeps the sequence title separate from the sole instrument track', async () => {
  const { view, facts } = await exercise('mid');
  checkNotes(view);
  assert.equal(view.length, 2);
  assert.equal(view.tracks[0].name, 'Piano');
  assert.equal(facts.Time, '4/4');
  assert.equal(facts.Tempo, '120 beats a minute');
  assert.equal(facts.Title, 'Dyad & Rest');
});

test('an incomplete MIDI note must not borrow a velocity from the next track header', async () => {
  const bytes = fixture('mid');
  const next = bytes.indexOf('MTrk', bytes.indexOf('MTrk') + 4);
  bytes.set([0x81, 0, 0x90, 61], next - 4); // replace end-of-track with a truncated note-on
  checkNotes((await exercise('mid', bytes)).view);
});

test('MusicXML ignores commented credits and escapes names in the page heading', async () => {
  const xml = fixture('musicxml').toString().replace("<creator type = 'composer'>A &amp; B</creator>",
    '<!-- <creator type="composer">Ignored</creator> --><creator type="composer">&lt;Duo&gt;</creator>');
  const { view, facts } = await exercise('musicxml', Buffer.from(xml));
  assert.equal(facts.Composer, '<Duo>');
  assert.match(view.pages[0].svg, />&lt;Duo&gt;<\/text>/);
});

test('a single MIDI instrument stays a track name even with an oversized chunk length', async () => {
  const bytes = fixture('mid');
  const single = Buffer.concat([bytes.subarray(0, 14), bytes.subarray(bytes.lastIndexOf('MTrk'))]);
  single.writeUInt16BE(0, 8); // format 0
  single.writeUInt16BE(1, 10);
  single.writeUInt32BE(0xffffffff, 18);
  const { view, facts } = await exercise('mid', single);
  checkNotes(view);
  assert.equal(view.tracks[0].name, 'Piano');
  assert.equal(facts.Title, undefined);
});
