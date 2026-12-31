import type { Open } from '../../core/types.ts';
import { esc } from '../../core/bytes.ts';

// Protect escaped separators until the fields have been split. Input cannot contain these controls.
const chars = '\\~=#{}:n';
const protect = (s: string) => s.replace(/\\([\\~=#{}:n])/g, (_, c) => String.fromCharCode(chars.indexOf(c) + 1));
const text = (s: string) => esc(s.replace(/[\x01-\x08]/g, c => c === '\x08' ? '\n' : chars[c.charCodeAt(0) - 1])).replaceAll('\n', '<br>');
const list = (items: string[]) => '<ul>' + items.map(s => '<li>' + s + '</li>').join('') + '</ul>';
const key = (s: string) => '<details><summary>Answer key</summary>' + s + '</details>';

function numeric(s: string) {
  const parts = s.split(/:|\.\./);
  if (parts.length > 2 || !parts.every(p => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(p.trim()))) return null;
  return parts.map(p => text(p.trim())).join(s.includes(':') ? ' ± ' : ' to ');
}

function answers(body: string) {
  const [raw, general, extra] = body.split('####', 3);
  if (extra !== undefined) return null;
  const a = raw.trim(), feedback = general?.trim() ? '<p>' + text(general.trim()) + '</p>' : '';
  if (!a) return { kind: 'Essay', html: feedback ? key(feedback) : '' };
  const tf = /^(true|false|t|f)\s*(?:#([^#]*)(?:#([^#]*))?)?$/i.exec(a);
  if (tf) {
    const answer = /^t/i.test(tf[1]) ? 'True' : 'False';
    const notes = [tf[2], tf[3]].map((s, i) => s?.trim() ? '<p>' + (i ? 'If correct' : 'If incorrect') + ' — ' + text(s.trim()) + '</p>' : '').join('');
    return { kind: 'True or false', html: key('<p><strong>' + answer + '</strong></p>' + notes + feedback) };
  }

  const number = a.startsWith('#'), fields = number ? a.slice(1).trim() : a;
  const choices = fields.includes('~'), matching = !choices && !number && fields.startsWith('=') && fields.includes('->');
  const parts = fields.split(/(?=[=~])/, 257);
  if (parts.length > 256 || (number && choices) || (parts.length > 1 && !/^[=~]/.test(fields))) return null;
  const options: string[] = [], matches: string[] = [], solutions: string[] = [];
  for (const part of parts) {
    const [value, note, extra] = part.replace(/^[=~]/, '').trim().split('#', 3);
    if (extra !== undefined) return null;
    const weight = /^%([+-]?\d+(?:\.\d+)?)%/.exec(value);
    const item = value.slice(weight?.[0].length ?? 0).trim();
    if (!item) return null;
    if (matching) {
      const pair = item.split('->');
      if (weight || note || pair.length !== 2 || !pair.every(s => s.trim())) return null;
      options.push(text(pair[0].trim()));
      matches.push(text(pair[1].trim()));
      solutions.push(pair.map(s => text(s.trim())).join(' → '));
      continue;
    }
    const label = number ? numeric(item) : text(item);
    if (!label) return null;
    if (choices) options.push(label);
    const score = weight ? weight[1] + '%' : choices ? (part.startsWith('=') ? 'Correct' : 'Incorrect') : '';
    const explanation = note?.trim() ? '<br><small>' + text(note.trim()) + '</small>' : '';
    solutions.push((score ? '<strong>' + score + '</strong> · ' : '') + label + explanation);
  }
  const kind = number ? 'Numerical' : matching ? 'Matching' : choices ? 'Multiple choice' : 'Short answer';
  const pool = matches.length ? '<p>' + matches.sort().join(' · ') + '</p>' : '';
  return { kind, html: (options.length ? list(options) : '') + pool + key(list(solutions) + feedback) };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('GIFT bank too large');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/[\x00-\x08]/.test(source)) throw new Error('Invalid GIFT text');
  const lines = source.split(/\r\n?|\n/, 100001);
  if (lines.length > 100000) throw new Error('Too many GIFT lines');
  const blocks: string[] = [], pending: string[] = [];
  lines.push('');
  for (const line of lines) {
    if (line.trimStart().startsWith('//')) continue;
    if (line.trim()) pending.push(line);
    else if (pending.length) {
      blocks.push(protect(pending.join('\n').trim()));
      pending.length = 0;
    }
  }

  const html: string[] = [];
  let questions = 0, skipped = 0, markup = false, size = 0;
  const add = (s: string) => { size += s.length; html.push(s); };
  for (let block of blocks) {
    if (block.length > 65536 || html.length >= 5000 || size > 8_000_000) { skipped++; continue; }
    if (block.startsWith('$CATEGORY:')) {
      add('<h2>' + text(block.slice(10).trim()) + '</h2>');
      continue;
    }
    let title = '';
    if (block.startsWith('::')) {
      const end = block.indexOf('::', 2);
      if (end < 0) { skipped++; continue; }
      title = text(block.slice(2, end).trim());
      block = block.slice(end + 2).trim();
    }
    if (/\[(html|markdown)\]/i.test(block)) markup = true;
    block = block.replace(/^\[(html|markdown|plain|moodle)\]/i, '').trim();
    if (!/[{}]/.test(block)) {
      add((title ? '<h3>' + title + '</h3>' : '') + '<p>' + text(block) + '</p>');
      continue;
    }
    const question = /^([^{}]*)\{([^{}]*)\}([^{}]*)$/.exec(block);
    const result = question && answers(question[2]);
    if (!question || !result || !(question[1] + question[3]).trim()) { skipped++; continue; }
    const prompt = question[3] ? question[1] + '_____' + question[3] : question[1].trim();
    const heading = ++questions + '. ' + (title || result.kind) + (title ? ' <small>· ' + result.kind + '</small>' : '');
    add('<section><h3>' + heading + '</h3><p>' + text(prompt) + '</p>' + result.html + '</section>');
  }
  if (!questions) throw new Error('No readable GIFT questions');
  return { view: { kind: 'doc', html: html.join('') }, facts: {
    Questions: questions, 'Skipped blocks': skipped || undefined, Formatting: markup ? 'HTML and Markdown shown as plain text' : undefined,
  } };
};
export default open;
