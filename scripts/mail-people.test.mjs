// node --test scripts/mail-people.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { month } from '../src/formats/mail-people/month.ts';
import open from '../src/formats/mail-people/open.ts';

const sample = name => readFileSync(new URL('../samples/mail-people/' + name, import.meta.url), 'utf8');
const read = (name, text = sample(name)) => {
  const ext = name.split('.').pop();
  return open(ext, { name, ext, bytes: new TextEncoder().encode(text) });
};

// Compare with explicit, non-recurring dates using the same locale-dependent grid.
function checkMonths(result, title, dates) {
  const pages = result.also?.find(v => v.name === 'Month')?.view.pages;
  assert.equal(pages?.length, dates.length);
  dates.forEach((days, m) => {
    const entries = days.map(item => {
      const [day, label] = Array.isArray(item) ? item : [item, title];
      return { title: label, start: Date.UTC(2028, m, day), end: Date.UTC(2028, m, day + 1),
        all: true, tag: '', colour: '', off: false };
    });
    assert.ok(pages[m].svg === month(Date.UTC(2028, m, 1), entries, ['']),
      pages[m].name + ' expected ' + JSON.stringify(days));
  });
}

test('Sunday weeks, duplicate RDATE, EXDATE and a moved shift', async () => {
  const result = await read('print-shifts.ics');
  assert.equal(result.facts.Event, 1);
  checkMonths(result, 'Ink, foil & type', [[4, 16, 20, [31, 'Late shift']], [1, 13]]);
});

test('omitting WKST groups the same weekdays into Monday weeks', async () => {
  const name = 'print-shifts.ics';
  const result = await read(name, sample(name).replace('WKST=SU;', '').replace('20280130', '20280123'));
  checkMonths(result, 'Ink, foil & type', [[4, 9, 16, 20, [31, 'Late shift']], [1, 6]]);
});

test('BYSETPOS uses rule order and duplicate weekdays consume a single slot', async () => {
  const result = await read('press.ics', [
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20280102', 'SUMMARY:Press',
    'RRULE:FREQ=WEEKLY;WKST=su;BYDAY=TU,TU,SU;BYSETPOS=-2;COUNT=3', 'END:VEVENT', '',
  ].join('\r\n'));
  checkMonths(result, 'Press', [[2, 9, 16]]);
});

test('daily filters count backwards from each month end, including leap day', async () => {
  const result = await read('audit.ics', [
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20280131', 'SUMMARY:Audit',
    'RRULE:FREQ=DAILY;BYMONTHDAY=1,-1;COUNT=5', 'END:VEVENT', '',
  ].join('\r\n'));
  checkMonths(result, 'Audit', [[31], [1, 29], [1, 31]]);
});

test('ICS distinguishes parameter escapes from folded TEXT escapes', async () => {
  const { view } = await read('print-shifts.ics');
  const event = view.cards[0], lines = Object.fromEntries(event.lines);
  assert.equal(event.title, 'Ink, foil & type');
  assert.equal(lines.Where, 'Bay 2; East, Hall A');
  assert.equal(lines[''], 'Load tray\\new.\nPrint the blue proofs.');
  assert.equal(lines.Organizer, 'Press: ^north, "A"');
});

test('vCard keeps structured delimiters, literal carets and label line breaks', async () => {
  const { view } = await read('print-shop.vcf');
  assert.equal(view.cards.length, 1);
  assert.equal(view.cards[0].title, 'Quill, Zoë');
  assert.deepEqual(view.cards[0].lines, [
    ['Company', 'Press; Proofs, Ink, Foil'],
    ['Work address', 'Bay ^north: "A"\nHall 2, Wing B'],
    ['Home address', 'Lot 5; Gate 3\nPaper, Mill'],
    ['Group', 'Ink, foil, Press'],
    ['Note', 'Keep tray\\new.\nUse the blue proofs.'],
  ]);
});

test('literal carets before apostrophes and unknown escapes survive', async () => {
  const name = 'print-shop.vcf';
  const { view } = await read(name, sample(name).replace('^^north', "^^' ^z"));
  assert.equal(Object.fromEntries(view.cards[0].lines)['Work address'], "Bay ^' ^z: \"A\"\nHall 2, Wing B");
});
