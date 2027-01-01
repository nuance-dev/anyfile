import { decodeText, esc } from '../../core/bytes.ts';
import type { Open, View } from '../../core/types.ts';
import { header } from './meta.ts';

type Entry = { start: number; end?: number; label: string };
type Tier = { name: string; points: boolean; entries: Entry[] };

function invalid(): never { throw new Error('Invalid or incomplete Praat TextGrid.'); }

// Full and short text have the same stream of free-standing values. Field
// names and bracketed indices are comments, as is everything after an
// unquoted ! on a line. Scan quoted strings once, including embedded newlines.
function* values(text: string, offset: number) {
  const words = /![^\r\n]*|"|[^\s!]+/g;
  words.lastIndex = offset;
  for (let m; (m = words.exec(text));) {
    const word = m[0];
    if (word === '"') {
      const start = words.lastIndex;
      let end = start;
      for (;;) {
        end = text.indexOf('"', end);
        if (end < 0 || end - start > 65536) invalid();
        if (text[end + 1] !== '"') break;
        end += 2;
      }
      if (end + 1 < text.length && !/[\s!]/.test(text[end + 1])) invalid();
      words.lastIndex = end + 1;
      yield text.slice(start, end).replaceAll('""', '"');
    } else if (word === '<exists>') {
      yield true;
    } else if (/^[+\-.\d<]/.test(word)) {
      if (word.length > 64 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(word)) invalid();
      const value = Number(word);
      if (!Number.isFinite(value)) invalid();
      yield value;
    }
  }
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('This TextGrid is too large.');
  const text = decodeText(bytes), match = header.exec(text);
  if (!match) throw new Error('Expected a Praat TextGrid saved as text.');
  const stream = values(text, match[0].length);
  const next = () => stream.next().value;
  const number = () => { const v = next(); return typeof v === 'number' ? v : invalid(); };
  const string = () => { const v = next(); return typeof v === 'string' ? v : invalid(); };
  const count = (max: number) => {
    const n = number();
    return Number.isInteger(n) && n >= 0 && n <= max ? n : invalid();
  };
  const from = number(), to = number();
  if (from >= to || !Number.isFinite(to - from) || next() !== true) invalid();
  const size = count(512), tiers: Tier[] = [];
  if (!size) invalid();
  let total = 0, trigraphs = false, uneven = 0;
  for (let i = 0; i < size; i++) {
    const kind = string(), name = string(), lo = number(), hi = number();
    const points = kind === 'TextTier';
    if ((!points && kind !== 'IntervalTier') || lo >= hi || name.length > 1024) invalid();
    const n = count(100000 - total), entries: Entry[] = [];
    if (!points && !n) invalid();
    total += n;
    trigraphs ||= name.includes('\\');
    for (let j = 0; j < n; j++) {
      const start = number(), end = points ? undefined : number(), label = string();
      const previous = entries[j - 1];
      // Aligners and hand edits leave gaps, overlaps and rounded times. Keep what was written.
      if ((end !== undefined && end <= start) || (previous && (points ? start <= previous.start : start !== previous.end))) uneven++;
      trigraphs ||= label.includes('\\');
      entries.push({ start, end, label });
    }
    tiers.push({ name: name || `Tier ${i + 1}`, points, entries });
  }
  if (!stream.next().done) invalid();

  const facts = { Tiers: size, 'Start (s)': from, 'End (s)': to, Annotations: total,
    ...(uneven ? { 'Gaps, overlaps or reversed times': uneven } : {}),
    ...(trigraphs ? { Note: 'Praat backslash codes are shown as written.' } : {}) };
  const table: View = { kind: 'table', sheets: tiers.map(({ name, points, entries }) => ({
    name, header: true,
    rows: points ? [['Time (s)', 'Mark'], ...entries.map(e => [e.start, e.label])] :
      [['Start (s)', 'End (s)', 'Text'], ...entries.map(e => [e.start, e.end!, e.label])],
  })) };
  // Large grids stay searchable without constructing thousands of DOM nodes.
  if (total > 3000 || text.length > 1000000) return { view: table, facts };
  return { view: transcript(tiers, from, to), facts, also: [{ name: 'Tiers', view: table }] };
};
export default open;

function transcript(tiers: Tier[], from: number, to: number): View {
  const percent = (t: number) => (t - from) / (to - from) * 100;
  let html = `<div dir="ltr"><div class="scale"><span>${from} s</span><span>${to} s</span></div>`;
  for (const { name, entries } of tiers) {
    let marks = '';
    for (const { start, end, label } of entries) {
      // Praat permits tiers extending beyond the grid. Clip only the overview.
      if (end === undefined) {
        if (start >= from && start <= to) marks += `<span class="pin" style="left:${percent(start)}%"></span>`;
      } else if (end > from && start < to) {
        const left = percent(Math.max(from, start)), width = percent(Math.min(to, end)) - left;
        marks += `<span class="segment" style="left:${left}%;width:${width}%" dir="auto">${esc(label)}</span>`;
      }
    }
    html += `<div class="track"><div dir="auto">${esc(name)}</div><div class="rail">${marks}</div></div>`;
  }
  for (const { name, entries, points } of tiers) {
    html += `<h2 dir="auto">${esc(name)} <small>${points ? 'Points' : 'Intervals'}</small></h2>`;
    for (const { start, end, label } of entries) {
      const time = end === undefined ? start : `${start} – ${end}`;
      html += `<div class="annotation"><span>${time} s</span><div dir="auto">${esc(label)}</div></div>`;
    }
  }
  return { kind: 'doc', html: html + '</div>', css };
}

const css = `
.doc { max-width: 48em; overflow-wrap: anywhere; }
.scale, .annotation span, small { color: var(--soft); font-size: .8em; font-variant-numeric: tabular-nums; }
.scale { margin-left: 23%; display: flex; justify-content: space-between; }
.track, .annotation { display: grid; grid-template-columns: 21% minmax(0, 1fr); gap: 2%; align-items: center; }
.track { margin: .35em 0; font-size: .9em; font-weight: 500; }
.rail { height: 2.4em; position: relative; background: #8090a015; border-radius: .25em; }
.segment { position: absolute; box-sizing: border-box; height: 100%; line-height: 2.4em; overflow: hidden; white-space: nowrap; text-align: center; text-overflow: ellipsis; border-left: 1px solid #449a96; }
.segment:not(:empty) { background: #35a69c32; }
.pin { position: absolute; width: 2px; height: 100%; margin-left: -1px; background: #d58b38; }
h2 { margin: 1.5em 0 .6em; font-size: 1.1em; }
small { font-weight: 400; margin-inline-start: .4em; }
.annotation { grid-template-columns: max(21%, 7em) minmax(0, 1fr); align-items: baseline; padding: .24em 0; border-top: 1px solid #8090a025; }
.annotation div { white-space: pre-wrap; }
@media (prefers-color-scheme: dark) { .segment:not(:empty) { background: #35a69c50; } }`;
