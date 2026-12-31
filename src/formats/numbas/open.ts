import { esc, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
import { maths } from '../markup/util.ts';

type Item = Record<string, unknown>;
const object = (x: unknown): x is Item => !!x && typeof x === 'object' && !Array.isArray(x);
const label = (x: unknown) => typeof x === 'string' ? esc(x.trim()) : '';
function list(value: unknown, limit: number): unknown[] {
  if (!Array.isArray(value) || value.length > limit) throw new Error('Invalid or oversized Numbas list.');
  return value;
}

// Only literal mathematics. Never interpret JME substitutions, user macros or resource commands.
const commands = new Set('frac dfrac tfrac sqrt times div cdot pm mp le leq ge geq ne neq approx equiv in notin pi theta alpha beta gamma delta Delta infty sum prod int sin cos tan log ln exp lim to rightarrow left right mathrm mathbf mathbb text widehat bar vec quad qquad circ degree'.split(' '));
const ends = new Map([['$', '$'], ['$$', '$$'], ['\\(', '\\)'], ['\\[', '\\]']]);

const open: Open = async (_, { bytes }) => {
  if (bytes.length > 2 * 1024 * 1024) throw new Error('Numbas preview is limited to 2 MiB.');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const header = /^\/\/ Numbas version: ([\w.-]{1,100})\r?\n/.exec(source);
  if (!header) throw new Error('Expected a versioned Numbas exam.');
  let containers = 0;
  for (const c of source) if ((c === '[' || c === '{') && ++containers > 50000) throw new Error('Too many Numbas elements.');
  const exam: unknown = JSON.parse(source.slice(header[0].length));
  if (!object(exam) || (exam.type !== undefined && exam.type !== 'exam')) throw new Error('Expected a Numbas exam.');
  // Older versioned exports placed questions at the top level.
  const groups = list(exam.question_groups ?? [{ questions: exam.questions }], 128);
  let count = 0, parts = 0, skipped = 0, formulas = 0, literal = 0, tags = 0, length = 0;
  function visible(node: Xml, depth = 0): string {
    if (depth > 32) throw new Error('Numbas content is too deeply nested.');
    if (/^(script|style|template|iframe|object|video|audio|img|svg|canvas)$/i.test(node.tag)) { skipped++; return ''; }
    const content = node.kids.map(k => typeof k === 'string' ? k : visible(k, depth + 1)).join('');
    if (/^(sup|sub)$/i.test(node.tag)) return (node.tag.toLowerCase() === 'sup' ? '^' : '_') + '(' + content + ')';
    return /^(p|div|li|br|tr|td|h[1-6])$/i.test(node.tag) ? content + '\n' : content;
  }

  async function field(value: unknown) {
    if (typeof value !== 'string' || !value) return '';
    if (value.length > 65536) throw new Error('Numbas text field is too long.');
    for (const c of value) if (c === '<' && ++tags > 30000) throw new Error('Too many Numbas tags.');
    // The XML reader would otherwise treat the text after an HTML void tag as its children.
    const xml = value.replace(/<(img|br|hr|wbr|input|source|area|link|meta|embed|track|col)\b[^<>]*>/gi,
      (_, tag: string) => '<' + tag.toLowerCase() + '/>');
    const text = visible(Xml.parse(xml)).trim();
    const plain = (s: string) => esc(s).replace(/\r?\n+/g, '<br>');
    let out = '', last = 0, start = 0, end = '';
    for (const match of text.matchAll(/\\[()[\]$\\]|\$\$?/g)) {
      const token = match[0], i = match.index;
      if (!end) {
        end = ends.get(token) ?? '';
        if (end) { out += plain(text.slice(last, i)); last = i; start = i + token.length; }
      } else if (token === end) {
        const tex = text.slice(start, i).trim();
        if (++formulas > 1500) throw new Error('Too many Numbas expressions.');
        const safe = tex && tex.length <= 512 && !/[%#~]/.test(tex)
          && [...tex.matchAll(/\\([A-Za-z]+|.)/gs)].every(([, c]) => commands.has(c) || /^[,;:! {}|]$/.test(c));
        const result = safe ? await maths(tex, end === '$$' || end === '\\]') : '';
        if (result.startsWith('<math')) out += result;
        else { literal++; out += '<code>' + esc(text.slice(last, i + token.length)) + '</code>'; }
        last = i + token.length;
        end = '';
      }
    }
    if (end) literal++;
    out += plain(text.slice(last));
    if ((length += out.length) > 3 * 1024 * 1024) throw new Error('Numbas preview is too large.');
    return out;
  }

  const html = ['<h1>' + (label(exam.name) || 'Numbas exam') + '</h1>'];
  for (const group of groups) {
    if (!object(group)) throw new Error('Invalid Numbas question group.');
    const questions = list(group.questions, 500), title = label(group.name);
    if (exam.showQuestionGroupNames && title) html.push('<h2>' + title + '</h2>');
    for (const q of questions) {
      if (!object(q) || !Array.isArray(q.parts)) { skipped++; continue; }
      const statement = await field(q.statement), items: string[] = [];
      for (const p of list(q.parts, 64)) {
        if (++parts > 2000) throw new Error('Too many Numbas parts.');
        if (!object(p) || typeof p.type !== 'string') { skipped++; continue; }
        const prompt = await field(p.prompt);
        let options = '';
        if (p.type === '1_n_2' || p.type === 'm_n_2') {
          const choices: string[] = [];
          if (Array.isArray(p.choices)) for (const c of list(p.choices, 128)) choices.push(await field(c));
          if (choices.length && choices.every(Boolean)) {
            options = '<small>' + (p.type === '1_n_2' ? 'Choose one' : 'Choose one or more')
              + '</small><ol type="A"><li>' + choices.join('</li><li>') + '</li></ol>';
          } else skipped++;
        } else if (!['numberentry', 'jme', 'patternmatch', 'information'].includes(p.type)) skipped++;
        if (!prompt && !options) continue;
        const marks = typeof p.marks === 'number' && Number.isFinite(p.marks) && p.marks > 0
          ? ' <small>· ' + p.marks + (p.marks === 1 ? ' mark' : ' marks') + '</small>' : '';
        items.push((prompt ? '<p>' + prompt + marks + '</p>' : '') + options);
      }
      if (!statement && !items.length) { skipped++; continue; }
      if (++count > 500) throw new Error('Too many Numbas questions.');
      const name = label(q.name), advice = await field(q.advice);
      html.push('<section><h3>' + (name ? count + '. ' + name : 'Question ' + count) + '</h3>',
        statement ? '<p>' + statement + '</p>' : '',
        items.length > 1 ? '<ol type="a"><li>' + items.join('</li><li>') + '</li></ol>' : items.join(''),
        advice ? '<details><summary>Advice</summary><p>' + advice + '</p></details>' : '', '</section>');
    }
  }
  if (!count) throw new Error('No readable Numbas questions.');
  return {
    view: { kind: 'doc', html: html.join(''), css: 'ol[type="A"] math { math-style: normal } ol[type="A"] li { margin-block: .65em }' },
    facts: { Questions: count, 'Expressions shown as source': literal || undefined, 'Omitted items': skipped || undefined,
      Preview: 'Source order, text and literal maths only. No scripts, variable substitution or grading.' },
    also: [{ name: 'Source', view: { kind: 'text', text: source, lang: 'json' } }],
  };
};
export default open;
