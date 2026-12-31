import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import meta from '../src/formats/gcov/meta.ts';
import open from '../src/formats/gcov/open.ts';

const sample = readFileSync(new URL('../samples/gcov/fare.c.gcov', import.meta.url), 'utf8');
const header = '-:0:Source:entry.c\n';
const read = text => open('gcov', { bytes: Buffer.from(text), sibling: () => assert.fail('Read a sibling') });
const sniff = text => meta[0].sniff(Buffer.from(text), 'unlabelled');

test('matches GCC totals without counting block records as lines', () => {
  assert.equal(sniff(sample), true);
  assert.equal(sniff(header), false);
  assert.equal(sniff('SF:entry.c\nDA:1,12\nend_of_record'), false);
  const { view, facts, also } = read(sample.replaceAll('\n', '\r\n'));
  assert.equal(view.kind, 'doc');
  assert.equal(facts['Lines run'], '11 of 12');
  assert.equal(facts['Branches taken'], '10 of 12');
  assert.equal(facts['Partial lines'], 1);
  assert.equal(facts.Note, undefined);
  assert.match(view.html, /91\.67%/);
  assert.match(view.html, /83\.33%/);
  assert.match(view.html, /First coverage gap · line 3/);
  assert.match(view.html, /class="miss"[^>]*><td[^>]*>4<\/td><td>0<\/td><td> +return 0;/);
  assert.match(view.html, /4 of 4 branches taken/);
  assert.match(view.html, /call +0 returned 6/);
  assert.match(view.html, /1\*<\/td><td> +if \(total != 24\) return 1;/);
  assert.equal(also[0].view.text.replaceAll('\r\n', '\n'), sample);
});

test('recognises percentage and never-executed branches, exceptional misses and suppressed code', () => {
  const report = '\ufeff-:0:Runs:2\n' + header + [
    '-:1:// comment', '#:2:suppressed', '=====:3:catch (...) {}', 'branch 0 never executed',
    '10:4:x = a ? b : c;', 'branch 0 taken 100% (fallthrough)', 'branch 1 taken 0%'
  ].join('\n');
  assert.equal(sniff(report), true);
  const { view, facts } = read(report);
  assert.equal(facts.Runs, '2');
  assert.equal(facts['Lines run'], '1 of 2');
  assert.equal(facts['Branches taken'], '1 of 3');
  assert.match(view.html, /x = a \? b : c;/);
});

test('keeps paths, source, function names and annotations inert and preserves large counts', () => {
  const hostile = '<img src="x" onerror="alert(1)">';
  const { view } = read(`-:0:Source:C:\\${hostile}.c\nfunction ${hostile} called 1\n18446744073709551615:1:${hostile}\nbranch 0 taken 1 (${hostile})`);
  assert.doesNotMatch(view.html, /<img/);
  assert.equal(view.html.match(/&lt;img/g).length, 4);
  assert.match(view.html, /18446744073709551615/);
});

test('rejects malformed, empty and over-budget reports', () => {
  for (const body of ['', '-:1:', '0*:1:x', header + '1:1:y', '3:1:x\n4:1:y', '1:3:x\n1:2:y', '1:4294967296:x',
    '1:1:x\n1:2-block 4', '1:1:x\nbranch 0 taken 101%', '1:1:\0', '1:1:' + ' '.repeat(32769),
    '1:1:x\n' + '\n'.repeat(100000)]) assert.throws(() => read(header + body));
  assert.throws(() => read('1:1:without header'));
  assert.throws(() => open('gcov', { bytes: Buffer.alloc(8 * 1024 * 1024 + 1) }), /too large/);
});

test('reports the complete totals when only the first 5000 rows fit', () => {
  const report = header + Array.from({ length: 5000 }, (_, i) => `1:${i + 1}:x`).join('\n') + '\n#####:5001:tail';
  const { view, facts, also } = read(report);
  assert.equal(facts['Lines run'], '5000 of 5001');
  assert.match(facts.Note, /original report/);
  assert.doesNotMatch(view.html, /:tail|>tail</);
  assert.equal(also[0].view.text, report);
});

test('keeps separately reported template instantiations and flags unknown details', () => {
  const { view, facts } = read(header + '2:2:T bump(T x) {\n------------------\n' +
    'function bump<int> called 2\n2:2:T bump(T x) {\nextra detail\n');
  assert.equal(facts['Lines run'], '2 of 2');
  assert.match(facts.Note, /original report/);
  assert.match(view.html, /bump&lt;int&gt;/);
});
