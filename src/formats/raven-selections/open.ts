import { esc } from '../../core/bytes.ts';
import type { Cell, Open, View } from '../../core/types.ts';
import { places } from './meta.ts';

type Box = { id: number; channel: number; start: number; end: number; low: number; high: number; row: number };

function number(s: string) {
  if (s.length > 40 || !/^\+?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) || !Number.isFinite(+s))
    throw new Error('Invalid Raven measurement');
  if (+s === 0 && /[1-9]/.test(s.split(/e/i)[0])) throw new Error('Raven measurement underflow');
  return +s;
}

// The table keeps every digit. The overview rounds to a millisecond.
const short = (t: number) => +t.toFixed(3);

const open: Open = (_, { bytes }) => {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('Raven table too large');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.includes('\0')) throw new Error('Expected Raven selection fields');

  const lines = text.split(/\r\n?|\n/, 100003);
  if (!lines.at(-1)) lines.pop();
  if (lines.length < 2 || lines.length > 100001) throw new Error('Invalid Raven row count');
  if (lines.some(line => line.length > 65536)) throw new Error('Raven row too long');
  const fields = lines[0].split('\t', 129), at = places(lines[0]);
  if (!at) throw new Error('Expected Raven selection fields');
  if (fields.length > 128 || fields.some(s => !s.trim()) || fields.length * lines.length > 1_000_000)
    throw new Error('Invalid Raven table dimensions');

  const rows: Cell[][] = [fields], channels = new Set<number>(), ids = new Set<number>();
  const boxes = new Map<string, Box>();
  let first = Infinity, last = 0, top = 0;
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split('\t', fields.length + 1);
    if (cells.length !== fields.length || !cells[1].trim()) throw new Error('Invalid Raven selection row');
    const id = number(cells[0]), channel = number(cells[2]);
    const [start, end, low, high] = at.slice(3).map(k => number(cells[k]));
    if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(channel) || channel < 1 || end < start || high < low)
      throw new Error('Invalid Raven selection bounds');

    const row: Cell[] = [...cells];
    [id, cells[1], channel, start, end, low, high].forEach((v, k) => { row[at[k]] = v; });
    rows.push(row);
    ids.add(id); channels.add(channel);
    first = Math.min(first, start); last = Math.max(last, end); top = Math.max(top, high);
    // The same selection can be measured in several views. Keep every measurement.
    if (boxes.size <= 1500) {
      const key = [id, channel, start, end, low, high].join('/');
      if (!boxes.has(key)) boxes.set(key, { id, channel, start, end, low, high, row: i });
    }
  }

  const table: View = { kind: 'table', sheets: [{ name: 'Selections', rows, header: true }] };
  const facts = { Selections: ids.size, Channels: channels.size, Rows: rows.length - 1, 'First start (s)': first, 'Last end (s)': last };
  if (boxes.size > 1500 || channels.size > 12 || first === last || !top || text.length > 1_000_000)
    return { view: table, facts: { ...facts, Note: 'Selection bounds shown in the table only.' } };

  const label = fields.findIndex(s => /^(label|annotation|species|common name|call type)$/i.test(s));
  const list = [...boxes.values()].sort((a, b) => a.start - b.start || a.channel - b.channel);
  const pct = (value: number, range: number) => (value / range * 100).toFixed(5) + '%';
  let html = '<div dir="ltr">';
  for (const ch of [...channels].sort((a, b) => a - b)) {
    html += `<h2>Channel ${ch}</h2><div class="plot"><span class="high">${top} Hz</span><span class="low">0 Hz</span>`;
    for (const b of list) {
      if (b.channel !== ch) continue;
      const style = `left:${pct(b.start - first, last - first)};width:${pct(b.end - b.start, last - first)};bottom:${pct(b.low, top)};height:${pct(b.high - b.low, top)}`;
      const title = `Selection ${b.id} · ${b.start}–${b.end} s · ${b.low}–${b.high} Hz`;
      html += `<a href="#row${b.row}" title="${title}" style="${style}">${b.id}</a>`;
    }
    html += `</div><div class="axis"><span>${short(first)} s</span><span>${short(last)} s</span></div>`;
  }
  html += '<h2>Selection bounds</h2>';
  for (const b of list) {
    const name = label < 0 ? '' : esc(rows[b.row][label]);
    html += `<div class="entry" id="row${b.row}"><b>${b.id}</b><span>Ch ${b.channel}</span><span>${short(b.start)}–${short(b.end)} s</span><span>${b.low}–${b.high} Hz</span><span dir="auto">${name}</span></div>`;
  }
  return { view: { kind: 'doc', html: html + '</div>', css }, facts, also: [{ name: 'Measurements', view: table }] };
};
export default open;

const css = `
.doc { max-width: 50em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
h2 { margin: 1.1em 0 .65em; font-size: 1em; }
.plot, .axis { margin-left: 5.5em; font-size: .8em; }
.plot { position: relative; height: 12em; border: 1px solid var(--rule);
  background: linear-gradient(var(--rule) 1px, transparent 1px),linear-gradient(90deg,var(--rule) 1px, transparent 1px);
  background-size: 25% 25%; }
.high, .low { position: absolute; right: 102%; width: 5em; text-align: right; color: var(--soft); }
.low { bottom: 0; }
.plot a { position: absolute; box-sizing: border-box; min-width: 2px; min-height: 2px; border: 1px solid #22887b;
  display: grid; place-items: center; color: inherit; background: #36b7a733; overflow: hidden; text-decoration: none; text-align: center; }
.plot a:hover, .plot a:focus { background: #36b7a76b; }
.axis { display: flex; justify-content: space-between; color: var(--soft); }
.entry { display: grid; grid-template-columns: 8% 12% 26% 26% 28%; padding: .4em 0; border-top: 1px solid var(--rule); font-size: .88em; }
@media (max-width: 600px) { .entry { grid-template-columns: 15% 25% 60%; } .entry span:nth-child(4), .entry span:last-child { grid-column: 3; } }
@media (prefers-color-scheme: dark) { .plot a { border-color: #4cc7b8; } }`;
