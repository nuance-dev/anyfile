import { Xml, esc } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

const kinds = new Map([
  ['multichoice', 'Multiple choice'], ['truefalse', 'True or false'], ['shortanswer', 'Short answer'],
  ['numerical', 'Numerical'], ['matching', 'Matching'], ['essay', 'Essay'], ['description', 'Description'],
]);

// Walk only bounded trees. In HTML fields keep visible text and breaks, never attributes or active content.
function content(node: Xml, depth = 0): string {
  if (depth > 48) throw new Error('Moodle text is too deeply nested.');
  if (/^(script|style|template)$/i.test(node.tag)) return '';
  const value = node.kids.map(k => typeof k === 'string' ? k : content(k, depth + 1)).join('');
  return /^(p|li|div|tr|br)$/i.test(node.tag) ? value + '\n' : value;
}

function field(node?: Xml, html = false) {
  const text = node?.one('text');
  if (!text) return '';
  let value = content(text);
  if (node?.attr.format === 'html' || (!node?.attr.format && html)) {
    value = content(Xml.parse(value.replace(/<br\s*\/?>/gi, '<br/>')));
  }
  return esc(value.trim()).replace(/\r\n?|\n/g, '<br>');
}

const scalar = (q: Xml, tag: string) => {
  const child = q.one(tag);
  return child ? content(child).trim() : '';
};

function render(q: Xml, index: number) {
  const type = q.attr.type;
  if (type === 'category') {
    const path = field(q.one('category')).replace(/^\$course\$\//, '');
    return path ? { html: '<h2>' + path + '</h2>', question: false } : undefined;
  }
  let kind = kinds.get(type);
  const title = field(q.one('name')), prompt = field(q.one('questiontext'), true);
  if (!kind || !title || !prompt) return;
  if (type === 'description') return { html: '<h3>' + title + '</h3><p>' + prompt + '</p>', question: false };

  const single = scalar(q, 'single');
  if (type === 'multichoice' && single) {
    if (/^(0|false)$/i.test(single)) kind = 'Select all that apply';
    if (/^(1|true)$/i.test(single)) kind = 'Select one';
  }
  if (type === 'shortanswer' && scalar(q, 'usecase') === '1') kind += ' · Case sensitive';

  const choices: string[] = [], key: string[] = [];
  const matching = type === 'matching';
  const answers = type === 'essay' ? [] : q.of(matching ? 'subquestion' : 'answer');
  if (answers.length > 128) throw new Error('Too many answers in a Moodle question.');
  if (type !== 'essay' && !answers.length) return;
  for (const a of answers) {
    const label = field(a);
    if (matching) {
      const value = field(a.one('answer'));
      if (!value) return;
      if (label) choices.push(label);
      key.push((label || '<em>Extra choice</em>') + ' → ' + value);
      continue;
    }
    if (!label) return;
    if (type === 'multichoice' || type === 'truefalse') choices.push(label);
    const fraction = a.attr.fraction;
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(fraction) || Math.abs(Number(fraction)) > 100) return;
    const tolerance = type === 'numerical' ? scalar(a, 'tolerance') : '';
    const feedback = field(a.one('feedback'), true);
    key.push('<strong>' + Number(fraction) + '%</strong> · ' + label
      + (tolerance ? ' ± ' + esc(tolerance) : '') + (feedback ? '<br><small>' + feedback + '</small>' : ''));
  }

  const grade = scalar(q, 'defaultgrade'), general = field(q.one('generalfeedback'), true);
  const points = grade && /^\d+(\.\d+)?$/.test(grade) && Number.isFinite(+grade)
    ? ' · ' + Number(grade) + (+grade === 1 ? ' point' : ' points') : '';
  const options = choices.length ? '<ol type="A"><li>' + choices.join('</li><li>') + '</li></ol>' : '';
  const notes = (key.length ? '<ul><li>' + key.join('</li><li>') + '</li></ul>' : '')
    + (general ? '<blockquote>' + general + '</blockquote>' : '');
  const reveal = notes ? '<details><summary>' + (key.length ? 'Answer key' : 'Feedback') + '</summary>' + notes + '</details>' : '';
  return {
    html: '<section><h3>' + index + '. ' + title + '</h3><small>' + kind + points + '</small><p>' + prompt + '</p>' + options + reveal + '</section>',
    question: true,
  };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 2 * 1024 * 1024) throw new Error('Moodle XML preview is limited to 2 MiB.');
  // A document type that only names a file says nothing more about the quiz.
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/<!DOCTYPE\s[^[\]>]{0,500}>/i, '');
  if (source.includes('\0') || /<!DOCTYPE|<!ENTITY/i.test(source) || !/<\/quiz\s*>\s*$/.test(source))
    throw new Error('Expected a complete Moodle XML quiz.');
  let tags = 0, lines = 0;
  for (const c of source) {
    if (c === '<' && ++tags > 50000) throw new Error('Too many Moodle XML tags.');
    if ((c === '\n' || c === '\r') && ++lines > 50000) throw new Error('Too many Moodle XML lines.');
  }
  const roots = Xml.parse(source).nodes;
  if (roots.length !== 1 || roots[0].tag !== 'quiz') throw new Error('Expected a Moodle quiz root.');
  const entries = roots[0].of('question');
  if (entries.length > 2000) throw new Error('Too many Moodle questions.');
  const html: string[] = [];
  let count = 0, skipped = 0, size = 0, elements = 0;
  for (const q of entries) {
    const item = render(q, count + 1);
    if (!item) { skipped++; continue; }
    if ((size += item.html.length) > 4 * 1024 * 1024) throw new Error('Moodle preview is too large.');
    for (const c of item.html) {
      if (c === '<' && ++elements > 100000) throw new Error('Too many Moodle preview elements.');
    }
    html.push(item.html);
    if (item.question) count++;
  }
  if (!count) throw new Error('No supported Moodle questions found.');
  return {
    view: { kind: 'doc', html: html.join('') },
    facts: { Questions: count, 'Skipped entries': skipped || undefined, Preview: 'Text only, without embedded media or formatting' },
    also: [{ name: 'Source', view: { kind: 'text', text: source, lang: 'xml' } }],
  };
};
export default open;
