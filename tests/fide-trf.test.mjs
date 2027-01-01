import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import meta from '../src/formats/fide-trf/meta.ts';
import open from '../src/formats/fide-trf/open.ts';

const sample = name => readFileSync(new URL('../samples/fide-trf/' + name + '.trf', import.meta.url), 'utf8');
const tidal = sample('tidal'), lantern = sample('lantern');
const read = text => open('fide-trf', { bytes: Buffer.from(text) });
const candidates = meta.map(m => ({ meta: m, family: 'fide-trf' }));
const identify = text => detect(candidates, 'unnamed', Buffer.from(text))[0]?.meta.id;

test('recognizes player records without relying on a filename or generic numeric tags', () => {
  for (const s of [tidal, lantern]) assert.equal(identify(s), 'fide-trf');
  assert.equal(identify('012 Event\n001 A player\n'), undefined);
  assert.equal(identify(tidal.split('001 ')[0]), undefined);
  assert.throws(() => read('012 Event\n062 9999'), /No paired/);
});

test('renders each game once, in round order and from White’s perspective', () => {
  const { view, facts } = read(tidal);
  assert.equal(view.kind, 'table');
  assert.equal(facts.Tournament, 'Tidal Cup');
  assert.deepEqual([facts.Players, facts.Rounds, facts.Pairings, facts.Byes], [4, 3, 6, 0]);
  assert.deepEqual(view.sheets.map(s => s.name), ['Standings', 'Pairings']);
  const [standings, games] = view.sheets.map(s => s.rows.slice(1));
  assert.deepEqual(standings.map(r => r[3]), [3, 4, 1, 2]);
  assert.deepEqual(standings[0], [1, 'Cedar, Cloud', 2.5, 3, 1750, 'FID', 'Draw vs #2', 'Win vs #1', 'Win vs #4']);
  assert.deepEqual(games.map(r => [r[0], r[5], r[2], r[6]]), [
    [1, 1, '0–1', 4], [1, 2, '½–½', 3], [2, 3, '1–0', 1], [2, 4, '½–½', 2], [3, 1, '+ / −', 2], [3, 4, '0–1', 3],
  ]);
  assert.deepEqual(games[4], [3, 'Alder, Ash', '+ / −', 'Briar, Blue', 'Forfeit', 1, 2, '26/07/03']);
  for (const sep of ['\r', '\n']) assert.deepEqual(read(tidal.replaceAll('\r\n', sep)).view, view);
});

test('keeps tied ranks, unrated games, byes and custom totals distinct', () => {
  const [ranks, games, byes] = read(lantern).view.sheets.map(s => s.rows.slice(1));
  assert.deepEqual(ranks.map(r => r[0]), [1, 2, 2, 4, 5]);
  assert.deepEqual(games.map(r => [r[2], r[4]]), [['½–½', 'Unrated'], ['1–0', 'Unrated'], ['− / +', 'Forfeit']]);
  assert.deepEqual(byes.map(r => r[2]), ['Half-point bye', 'Pairing-allocated bye', 'Zero-point bye', 'Full-point bye']);
  const custom = read(tidal.replace(' 2.5    1', ' 7.0    1'));
  assert.equal(custom.view.sheets[0].rows[1][2], 7);
  assert.deepEqual(read(lantern.replace('0000 - Z', '        ')).view, read(lantern).view);
  assert.match(read(tidal + '013 Team').facts.Scope, /omitted/);
});

test('rejects damaged, contradictory and unpaired records', () => {
  assert.throws(() => read(tidal + tidal), /Duplicate/);
  assert.throws(() => read(tidal.replace('4 w 0', '1 w 0')), /opponent/);
  assert.throws(() => read(tidal.replace('4 w 0', '9 w 0')), /pairing/);
  assert.throws(() => read(tidal.replace('4 w 0', '4 b 0')), /pairing/);
  assert.throws(() => read(tidal.replace('4 w 0', '4 w 1')), /result/);
  assert.throws(() => read(tidal.replace('4 w 0', '4 w ?')), /round/);
  assert.throws(() => read(tidal.replace(' 2.5    1', ' NaN    1')), /standings/);
  assert.throws(() => read(tidal.slice(0, -3)), /round|result/);
});

test('bounds input, record count, line length, rounds and total result slots', () => {
  assert.throws(() => read(' '.repeat(4 * 1024 * 1024 + 1)), /MiB/);
  assert.throws(() => read('\n'.repeat(25000)), /records/);
  assert.throws(() => read(' '.repeat(2049)), /line/);
  const row = tidal.split('\r\n').find(s => s.startsWith('001')).slice(0, 89);
  assert.throws(() => read(row + '  0000 - Z'.repeat(101)), /rounds/);
  const many = Array.from({ length: 2001 }, (_, i) => '001 ' + String(i + 1).padStart(4) + row.slice(8) + '  0000 - Z'.repeat(100));
  assert.throws(() => read(many.join('\n')), /results/);
});
