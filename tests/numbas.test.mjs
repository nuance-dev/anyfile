import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import meta from '../src/formats/numbas/meta.ts';
import open from '../src/formats/numbas/open.ts';

const sample = readFileSync(new URL('../samples/numbas/short-practice.exam', import.meta.url));
const header = '// Numbas version: finer_feedback_settings\n';
const read = bytes => open('numbas', { bytes: Buffer.from(bytes), sibling: () => assert.fail('Unexpected resource access') });
const exam = body => read(header + JSON.stringify(body));
const one = (statement, parts = []) => exam({ questions: [{ statement, parts }] });

test('recognise versioned sources without claiming generic JSON or script files', () => {
  const sniff = bytes => meta[0].sniff(Buffer.from(bytes), 'unknown');
  assert.ok(sniff(sample));
  assert.ok(sniff('\ufeff' + header.trimEnd() + '\r\n{}'));
  assert.ok(!sniff('{"question_groups":[]}'));
  assert.ok(!sniff(header + 'alert(1)'));
});

test('preserve group order, choices, multi-part prompts and authored explanations', async () => {
  const { view, facts, also } = await read(sample);
  assert.equal(view.kind, 'doc');
  assert.equal(facts.Questions, 3);
  assert.equal(facts['Omitted items'], undefined);
  assert.equal(also[0].view.text, sample.toString());
  assert.match(view.html, /Fractions.*Mixing paint.*How many litres remain.*Equal shares.*Geometry.*A square garden/s);
  assert.match(view.html, /<ol type="A">.*<mn>1<\/mn><mn>4.*<mn>3<\/mn><mn>4.*<mn>4<\/mn><mn>3/s);
  assert.match(view.html, /<ol type="a">.*side length.*perimeter/s);
  assert.equal(view.html.split('<details><summary>Advice</summary>').length - 1, 3);
  assert.match(view.html, /<math display="block".*<mo>×<\/mo>.*<mo>=<\/mo>/s);
  assert.match(view.html, /<msqrt><mn>49<\/mn><\/msqrt>.*<mn>28<\/mn>/s);
  assert.match(view.html, /<msup>/);
  assert.equal(facts['Expressions shown as source'], undefined);
});

test('show unsupported expressions literally and never import active markup or scripts', async () => {
  const { view, facts } = await one(
    '<p onclick="bad()">x<sup>2</sup> &lt; 3</p><script>bad()</script><img src="https://example.invalid/image">' +
    '\\(a+b\\) $$2^3$$ $\\var{x}$ $\\href{bad}{x}$ $\\def\\a{1}\\a$',
    [{ type: 'm_n_2', prompt: 'Choose', choices: ['&lt;svg&gt;', 'Second'], scripts: { mark: 'bad()' } }]);
  assert.doesNotMatch(view.html, /<script|<img|onclick|<svg|bad\(\)|href=|example\.invalid/);
  assert.match(view.html, /x\^\(2\) &lt; 3/);
  assert.match(view.html, /<mi>a<\/mi>.*<mi>b<\/mi>.*<msup>/s);
  assert.match(view.html, /<code>\$\\var\{x\}\$<\/code>/);
  assert.match(view.html, /Choose one or more.*&lt;svg&gt;/s);
  assert.equal(facts['Expressions shown as source'], 3);
  assert.equal(facts['Omitted items'], 2);
});

test('omit incomplete choice sets without inventing options or evaluating JME', async () => {
  const { view, facts } = await one('Question', [
    { type: '1_n_2', prompt: 'First', choices: ['wrong fragment', null] },
    { type: 'm_n_2', prompt: 'Second', choices: 'generate()' },
  ]);
  assert.match(view.html, /First.*Second/s);
  assert.doesNotMatch(view.html, /wrong fragment|generate/);
  assert.equal(facts['Omitted items'], 2);
});

test('reject incomplete, unrelated and empty inputs', async () => {
  await assert.rejects(read('{}'), /versioned/);
  await assert.rejects(read(header + '{'), SyntaxError);
  await assert.rejects(read(Buffer.from([255])), TypeError);
  await assert.rejects(exam({ type: 'question', questions: [] }), /Expected/);
  await assert.rejects(exam({ question_groups: 'not a list' }), /list/);
  await assert.rejects(one('<script>hidden()</script>'), /No readable/);
});

test('enforce input, field, list, nesting and equation budgets', async () => {
  await assert.rejects(read(Buffer.alloc(2 * 1024 * 1024 + 1)), /MiB/);
  await assert.rejects(one('x'.repeat(65537)), /field/);
  await assert.rejects(one('Question', Array(65).fill({})), /list/);
  await assert.rejects(one('<div>'.repeat(33) + 'x'), /deeply nested/);
  await assert.rejects(one('$\\var{x}$ '.repeat(1501)), /expressions/);
  await assert.rejects(read(header + '['.repeat(50001)), /elements/);
});
