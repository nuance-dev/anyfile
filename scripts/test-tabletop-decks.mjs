// node scripts/test-tabletop-decks.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detect } from '../src/core/detect.ts';
import decks from '../src/formats/tabletop-decks/meta.ts';
import planning from '../src/formats/planning-life/meta.ts';
import open from '../src/formats/tabletop-decks/open.ts';

const sample = path => readFileSync(new URL('../samples/' + path, import.meta.url));
const all = [...decks, ...planning].map(meta => ({ meta }));
const cod = sample('tabletop-decks/lanterns.cod'), octgn = sample('tabletop-decks/Pairs.o8d');
assert.equal(detect(all, 'untitled', cod)[0].meta.id, 'cockatrice-deck');
assert.equal(detect(all, 'untitled', octgn)[0].meta.id, 'octgn-deck');
assert.equal(detect(all, 'statement.cod', sample('planning-life/statement.cod'))[0].meta.id, 'coda');

const lanterns = open('cockatrice-deck', { name: 'lanterns.cod', bytes: cod });
assert.equal(lanterns.facts.Cards, 10);
assert.match(lanterns.view.html, /Main deck.*8 cards.*Wick &amp; Flint.*DUSK #03.*Sideboard.*2 cards/s);
const pairs = open('octgn-deck', { name: 'Pairs.o8d', bytes: octgn });
assert.equal(pairs.facts.Cards, 8);
assert.match(pairs.view.html, /matching pairs.*2×.*Three of Hearts.*Queen of Spades/s);

const read = xml => open('octgn-deck', { name: 'deck.o8d', bytes: Buffer.from(xml) });
const wrap = rows => `<deck game="${pairs.facts.Game}"><section name="Team" shared="True">${rows}</section></deck>`;
const key = 'bbbbbbbb-bbbb-4bbb-8bbb-aaaaaaaaaaaa';
const partial = read(wrap(`<card qty="3" id="${key}"/><card qty="1">&lt;img&gt;</card><card qty="1e9">Bad</card>`));
assert.equal(partial.facts.Cards, 4);
assert.equal(partial.facts['Invalid entries skipped'], 1);
assert.ok(partial.view.html.includes(key));
assert.match(partial.view.html, /Team · Shared.*&lt;img&gt;/s);
assert.doesNotMatch(partial.view.html, /<img>|Bad/);
assert.throws(() => read(wrap('<card qty="-1">Bad</card>')), /No readable cards/);
assert.throws(() => read(wrap('<card qty="1">A</card>'.repeat(4097))), /Too many deck entries/);
assert.throws(() => read(wrap('<x/>'.repeat(16000))), /Too many deck elements/);
assert.throws(() => read('x'.repeat(1048577)), /too large/);
assert.throws(() => read(wrap('').slice(0, -7)), /Missing deck end/);
assert.throws(() => read('<deck><section name="Main"><card qty="1">A</card></section></deck>'), /Unrecognised deck/);
