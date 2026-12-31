import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detect } from '../src/core/detect.ts';
import { Xml } from '../src/core/bytes.ts';
import xpf from '../src/formats/xpf-crossword/meta.ts';
import studio from '../src/formats/studio/meta.ts';
import open from '../src/formats/xpf-crossword/open.ts';

const file = readFileSync('samples/xpf-crossword/spring.xpf', 'utf8');
const read = text => open('xpf-crossword', { bytes: Buffer.from(text) });

test('XPF is detected without a filename and does not claim LMMS presets', () => {
  const all = [...xpf, ...studio].map(meta => ({ meta, family: meta.id }));
  assert.equal(detect(all, 'unknown', Buffer.from(file))[0].meta.id, 'xpf-crossword');
  const preset = readFileSync('samples/studio/soft-bell.xpf');
  assert.equal(detect(all, 'soft-bell.xpf', preset)[0].meta.id, 'lmms-preset');
  assert.throws(() => read(preset));
});

test('clues lead to their answers, with shared starts numbered only once', () => {
  const { view, facts } = read(file);
  assert.equal(view.kind, 'doc');
  assert.equal(facts.Clues, 6);
  const [board, solution] = view.html.split('<details>');
  assert.match(board, /Across.*Flower named for a star.*Down.*Relating to sight/s);
  const text = html => Xml.parse(html).find('svg').all('text').map(t => t.text).join('');
  assert.equal(text(board), '12345');
  assert.equal(text(solution), '1ST2ON3EHPA4ASTERRIN5PACES');
  const xml = Xml.parse(file), rows = xml.all('Row').map(row => row.text);
  for (const { attr: { Row, Col, Dir, Ans } } of xml.all('Clue')) {
    const line = Dir === 'Across' ? rows[Row - 1].slice(Col - 1) : rows.slice(Row - 1).map(r => r[Col - 1]).join('');
    assert.equal(line.split('.')[0], Ans);
  }
});

test('collections keep separate solutions and do not interpret supplied markup', () => {
  const puzzle = file.match(/<Puzzle>.*<\/Puzzle>/s)[0];
  const { view, facts } = read(file.replace(puzzle, puzzle.repeat(2)).replace('Spring in Five', '&lt;script&gt;'));
  assert.equal(facts.Puzzles, 2);
  assert.equal(view.html.match(/<details>/g).length, 2);
  assert.match(view.html, /&lt;script&gt;/);
  assert.doesNotMatch(view.html, /<script>/);
});

test('rejects corrupt or oversized input before rendering', () => {
  for (const bad of [file.slice(0, -8), file.replace('STONE', 'ST'), file.replace('Col="1"', 'Col="0"'),
    file.replace('<Rows>5', '<Rows>65535'), file.replace('Spring', '<b>'.repeat(60) + '</b>'.repeat(60)),
    file.replace('Row="1" Col="1"', 'Row="2" Col="2"'), ' '.repeat(1_048_577)]) assert.throws(() => read(bad));
});
