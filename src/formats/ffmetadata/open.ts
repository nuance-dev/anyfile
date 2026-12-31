import type { Cell, Open, View } from '../../core/types.ts';
import { draw, type Lane } from '../subtitles-edit/timeline.ts';

interface Chapter {
  index: number;
  title: string;
  fields: Map<string, string>;
  invalid: boolean;
}

function interval({ index, title, fields, invalid }: Chapter) {
  const base = fields.get('TIMEBASE') ?? '1/1000000000';
  const parts = /^(\d{1,10})\/(\d{1,10})$/.exec(base);
  const start = fields.get('START') ?? '', end = fields.get('END') ?? '';
  if (invalid || !parts || !/^\d{1,16}$/.test(start) || !/^\d{1,16}$/.test(end)) return;
  const n = +parts[1], d = +parts[2];
  if (!n || !d || Math.max(n, d) > 2147483647 || !Number.isSafeInteger(+end) || +start >= +end) return;
  const from = +start * n / d, to = +end * n / d;
  if (to <= from || to > Number.MAX_SAFE_INTEGER) return;
  return { index, title, base, start, end, from, to };
}

// Split on the first unescaped equals sign. Spaces in both fields are significant.
function tag(line: string) {
  let key = '', part = '';
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') {
      if (++i === line.length) return;
      part += line[i];
    } else if (line[i] === '=' && !key) {
      if (!part) return;
      key = part;
      part = '';
    } else part += line[i];
  }
  if (key) return [key, part];
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 2 * 1024 * 1024) throw new Error('FFmetadata exceeds 2 MiB.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/.test(text)) throw new Error('Invalid FFmetadata text.');
  const lines = text.replace(/\r\n?/g, '\n').split('\n', 40001);
  if (lines[0] !== ';FFMETADATA1') throw new Error('Expected FFmetadata version 1.');
  if (lines.length > 40000) throw new Error('Too many FFmetadata lines.');

  const chapters: Chapter[] = [], tags: Cell[][] = [['Section', 'Key', 'Value']];
  let chapter: Chapter | undefined, scope = 'Global', streams = 0, skipped = 0, title = '';
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i] || lines[i][0] === ';' || lines[i][0] === '#') continue;
    // An odd number of trailing backslashes quotes the following newline.
    const first = i;
    let size = 0;
    for (;;) {
      const part = lines[i];
      size += part.length + (i === first ? 0 : 1);
      if (size > 16384) throw new Error('FFmetadata field too long.');
      let j = part.length;
      while (part[j - 1] === '\\') j--;
      if ((part.length - j) % 2 === 0 || i + 1 === lines.length) break;
      i++;
    }
    const line = first === i ? lines[i] : lines.slice(first, i + 1).join('\n');
    if (line.startsWith('[') && line.endsWith(']') && !line.includes('=')) {
      chapter = undefined;
      if (line === '[CHAPTER]') {
        if (chapters.length >= 6000) throw new Error('Too many chapters.');
        chapter = { index: chapters.length + 1, title: '', fields: new Map(), invalid: false };
        chapters.push(chapter);
        scope = 'Chapter ' + chapter.index;
      } else if (line === '[STREAM]') scope = 'Stream ' + ++streams;
      else { scope = ''; skipped++; }
      continue;
    }
    if (!scope) continue;
    const pair = tag(line);
    if (!pair) {
      if (chapter && /^(TIMEBASE|START|END)\b/.test(line)) chapter.invalid = true;
      skipped++;
      continue;
    }
    const [key, value] = pair;
    if (chapter && (key === 'TIMEBASE' || key === 'START' || key === 'END')) {
      if (chapter.fields.has(key)) chapter.invalid = true;
      chapter.fields.set(key, value);
      continue;
    }
    if (key.toLowerCase() === 'title') {
      if (chapter) chapter.title = value;
      else if (scope === 'Global') title = value;
    }
    tags.push([scope, key, value]);
  }

  const spans = chapters.map(interval).filter(c => c !== undefined).sort((a, b) => a.from - b.from);
  const facts = {
    Chapters: spans.length, Streams: streams || undefined,
    'Skipped chapters': chapters.length - spans.length || undefined,
    'Skipped fields or sections': skipped || undefined,
  };
  const sheets = tags.length > 1 ? [{ name: 'Tags', header: true, rows: tags }] : [];
  if (!spans.length) {
    if (!sheets.length) throw new Error('No readable FFmpeg chapters or tags.');
    return { view: { kind: 'table', sheets }, facts };
  }

  const lanes: Lane[] = [], ends: number[] = [];
  const rows: Cell[][] = [['Chapter', 'Title', 'Start (s)', 'End (s)', 'Time base', 'Start ticks', 'End ticks']];
  for (const c of spans) {
    let i = ends.findIndex(t => t <= c.from);
    if (i < 0) {
      if (lanes.length >= 128) throw new Error('Too many overlapping chapters.');
      i = lanes.length;
      lanes.push({ kind: 'text', clips: [] });
    }
    ends[i] = c.to;
    const name = c.title.trim() || 'Chapter ' + c.index;
    lanes[i].clips.push({ name, s: c.from, d: c.to - c.from, color: c.index % 2 ? '#3274b2' : '#237f7c' });
    rows.push([c.index, c.title, c.from, c.to, c.base, c.start, c.end]);
  }
  const name = title.trim().slice(0, 120) || 'Chapters';
  const board = { name, x: 0, y: 0, ...draw({ name, lanes }) };
  sheets.unshift({ name: 'Chapters', header: true, rows });
  const table: View = { kind: 'table', sheets };
  return { view: { kind: 'boards', boards: [board], background: '#1c1d20' }, facts, also: [{ name: 'Details', view: table }] };
};

export default open;
