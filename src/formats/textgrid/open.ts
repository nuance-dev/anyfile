import { decodeText, esc } from '../../core/bytes.ts';
import type { Open, View } from '../../core/types.ts';

type Entry = { start: number; end: number; label: string };
type Tier = { name: string; points: boolean; entries: Entry[] };

// Full and short TextGrids store the same sequence of free-standing values.
// Field names and bracketed indices are comments. A ! outside quotes ends the line.
function reader(source: string) {
  const word = /\S+/g;
  function next() {
    while (word.lastIndex < source.length) {
      const match = word.exec(source);
      if (!match) { word.lastIndex = source.length; break; }
      const token = match[0];
      if (token.startsWith('!')) {
        while (word.lastIndex < source.length && !/[\r\n]/.test(source[word.lastIndex])) word.lastIndex++;
      } else if (token.startsWith('"')) {
        let i = match.index + 1;
        for (;;) {
          i = source.indexOf('"', i);
          if (i < 0) throw new Error('Unterminated TextGrid label');
          if (i - match.index > 65536) throw new Error('TextGrid label too long');
          if (source[i + 1] !== '"') break;
          i += 2;
        }
        if (i + 1 < source.length && !/\s/.test(source[i + 1])) throw new Error('Invalid TextGrid string');
        word.lastIndex = i + 1;
        return source.slice(match.index, i + 1);
      } else if (/^[+\-.\d<]/.test(token)) return token;
    }
    return '';
  }
  function string() {
    const token = next();
    if (!token.startsWith('"')) throw new Error('Expected a TextGrid string');
    return token.slice(1, -1).replaceAll('""', '"');
  }
  function number() {
    const token = next();
    if (token.length > 64 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(token) || !Number.isFinite(+token))
      throw new Error('Invalid TextGrid number');
    return +token;
  }
  function count(max: number) {
    const n = number();
    if (!Number.isInteger(n) || n < 0 || n > max) throw new Error('Invalid or excessive TextGrid count');
    return n;
  }
  return { next, string, number, count };
}

function parse(source: string) {
  const r = reader(source);
  if (!/^ooTextFile(?: short)?$/.test(r.string()) || r.string() !== 'TextGrid') throw new Error('Expected a Praat TextGrid text file');
  const start = r.number(), end = r.number();
  if (!(end > start) || !Number.isFinite(end - start) || r.next() !== '<exists>') throw new Error('Invalid or empty TextGrid');
  const tiers: Tier[] = [], size = r.count(256);
  let total = 0;
  for (let i = 0; i < size; i++) {
    const kind = r.string(), points = kind === 'TextTier';
    if (!points && kind !== 'IntervalTier') throw new Error('Unknown TextGrid tier type');
    const name = r.string(), min = r.number(), max = r.number(), n = r.count(100_000 - total);
    if (min >= max || (!points && !n)) throw new Error('Invalid TextGrid tier');
    const entries: Entry[] = [];
    for (let j = 0; j < n; j++) {
      const a = r.number(), b = points ? a : r.number(), prev = entries[j - 1];
      if ((!points && b <= a) || (prev && (points ? a <= prev.start : a !== prev.end)))
        throw new Error('Invalid TextGrid annotation order');
      entries.push({ start: a, end: b, label: r.string() });
    }
    total += n;
    tiers.push({ name, points, entries });
  }
  if (!size || r.next()) throw new Error('Unexpected TextGrid data');
  return { start, end, tiers, total };
}

function timeline({ start, end, tiers }: ReturnType<typeof parse>): View {
  const x = (t: number) => (t - start) / (end - start) * 100;
  const axis = `<div class="axis"><span>${start} s</span><span>${end} s</span></div>`;
  let html = '<div class="grid" dir="ltr">' + axis;
  for (const { name, entries, points } of tiers) {
    html += `<div class="axis"><b dir="auto">${esc(name)}</b><span>${points ? 'Points' : 'Intervals'} · ${entries.length}</span></div><div class="track">`;
    for (const [i, e] of entries.entries()) {
      const a = x(e.start), b = x(e.end);
      const time = points ? e.start : `${e.start} – ${e.end}`;
      const title = esc(`${time} s · ${e.label}`);
      if (points) {
        // Centre labels at their marks, shifting inwards near the track edges.
        const prev = i ? x(entries[i - 1].start) : -100;
        const next = i + 1 < entries.length ? x(entries[i + 1].start) : 200;
        const radius = Math.min((a - prev) / 2, (next - a) / 2, 10);
        const left = Math.max(0, a - radius), right = Math.min(100, a + radius);
        html += `<span class="point" style="left:${left}%;width:${right - left}%" title="${title}"><bdi>${esc(e.label)}</bdi></span>`;
        html += `<span class="tick" style="left:${a}%"></span>`;
      } else {
        html += `<span class="interval" style="left:${a}%;width:${b - a}%" title="${title}"><bdi>${esc(e.label)}</bdi></span>`;
      }
    }
    html += '</div>';
  }
  html += axis + '</div>';
  return { kind: 'doc', html, css: `
    .grid { font: 16px/1.5 system-ui, sans-serif; font-variant-numeric: tabular-nums }
    .axis { display: flex; justify-content: space-between; gap: 1em; font-size: 13px; margin: 18px 0 5px }
    .axis b { overflow-wrap: anywhere }
    .axis span { opacity: .72; white-space: nowrap }
    .track { position: relative; overflow: hidden; height: 44px; background: #f0f5fb; border: 1px solid #afc6dd; border-radius: 5px }
    .track span { position: absolute; box-sizing: border-box; overflow: hidden; text-align: center; white-space: pre; text-overflow: ellipsis }
    .interval { height: 100%; line-height: 44px; border-left: 1px solid #799dc2 }
    .interval:first-child { border-left: none }
    .interval:nth-child(even) { background: #dfecfc }
    .point { line-height: 30px; font-size: 14px; font-weight: 600 }
    .tick { bottom: 0; width: 2px; height: 14px; margin-left: -1px; background: #087965 }
  ` };
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('TextGrid exceeds 8 MiB');
  const grid = parse(decodeText(bytes));
  const { start, end, tiers, total } = grid;
  const facts = { Tiers: tiers.length, Annotations: total, 'Start (s)': start, 'End (s)': end };
  const table: View = { kind: 'table', sheets: tiers.map(({ name, points, entries }, i) => ({
    name: name || `Tier ${i + 1}`, header: true,
    rows: points ? [['Time (s)', 'Mark'], ...entries.map(e => [e.start, e.label])]
                 : [['Start (s)', 'End (s)', 'Text'], ...entries.map(e => [e.start, e.end, e.label])],
  })) };
  // Avoid building a huge DOM or misplacing annotations beyond the grid's domain.
  if (total > 2000 || bytes.length > 1024 * 1024 || tiers.some(t => t.entries.some(e => e.start < start || e.end > end)))
    return { view: table, facts: { ...facts, Display: 'Showing annotations without a timeline' } };
  return { view: timeline(grid), facts, also: [{ name: 'Annotations', view: table }] };
};
export default open;
