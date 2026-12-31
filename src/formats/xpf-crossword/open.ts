import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
import { grid } from '../game-things/puzzles.ts';

const css = `
.xpf-board { width: 100%; margin: 1.2em auto }
.xpf-clues { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16em), 1fr)); gap: 1.5em }
.xpf-clues h2 { margin: 0 0 .6em; font-size: 1.1em; border-bottom: 1px solid var(--rule); padding-bottom: .35em }
.xpf-clues p { display: flex; gap: .7em; margin: 0 0 .55em; font-size: .95em; line-height: 1.4; overflow-wrap: anywhere }
.xpf-clues b { flex: 0 0 2em; text-align: right; font-variant-numeric: tabular-nums }
.xpf details { margin-top: 1em }
.xpf h1 { margin: 0 0 .25em }
.xpf:last-child { padding-bottom: 3em }
`;

function positive(value: string | undefined, max: number) {
  if (!value || !/^\d{1,4}$/.test(value) || +value < 1 || +value > max) throw new Error('Invalid XPF size or clue position');
  return +value;
}

export default ((_id, { bytes }) => {
  if (bytes.length > 1_048_576) throw new Error('XPF file too large');
  const source = decodeText(bytes);
  // Limit XML work before parsing. Do not follow external declarations or recurse through arbitrary markup.
  let tags = 0;
  for (const ch of source) if (ch === '<' && ++tags > 24000) throw new Error('Too many XPF tags');
  const xml = Xml.parse(source);
  // Xml.text walks descendants recursively. Reject deep trees before reading any text.
  let level = xml.nodes;
  for (let depth = 0; level.length; depth++) {
    if (depth >= 24) throw new Error('XPF markup nested too deeply');
    level = level.flatMap(node => node.nodes);
  }
  const puzzles = xml.one('Puzzles')?.of('Puzzle');
  if (!puzzles?.length || puzzles.length > 32 || !/<\/Puzzles\s*>\s*$/.test(source)) throw new Error('Invalid XPF collection');

  let squares = 0, count = 0;
  let omitted = false;
  const html = puzzles.map(p => {
    const size = p.one('Size'), rows = p.one('Grid')?.of('Row'), clues = p.one('Clues')?.of('Clue');
    const w = positive(size?.one('Cols')?.text.trim(), 64), h = positive(size?.one('Rows')?.text.trim(), 64);
    squares += w * h;
    if (squares > 8192 || rows?.length !== h || !clues?.length || clues.length > 2 * w * h) throw new Error('Invalid XPF grid or clues');
    const cells = rows.flatMap(row => {
      const line = row.text.trim();
      if (line.length > 2 * w) throw new Error('Invalid XPF row');
      const letters = [...line];
      if (letters.length !== w || letters.some(c => !/^[\p{L}\p{N}.]$/u.test(c))) throw new Error('Invalid XPF row');
      return letters.map(c => ({ black: c === '.', sol: c, num: '' }));
    });

    const lists: Record<'Across' | 'Down', string[]> = { Across: [], Down: [] };
    const starts = new Set<string>();
    for (const clue of clues) {
      const { Row, Col, Dir, Num } = clue.attr;
      const i = (positive(Row, h) - 1) * w + positive(Col, w) - 1, cell = cells[i];
      const n = String(positive(Num, w * h)), key = Dir + i;
      if ((Dir !== 'Across' && Dir !== 'Down') || cell.black || starts.has(key) || (cell.num && cell.num !== n))
        throw new Error('Invalid XPF clue');
      starts.add(key);
      cell.num = n;
      lists[Dir].push(`<p><b>${n}</b>${esc(clue.text.trim())}</p>`);
    }
    count += clues.length;
    for (const node of p.nodes) if (!['Title', 'Author', 'Date', 'Publisher', 'Size', 'Grid', 'Clues'].includes(node.tag)) omitted = true;
    const title = esc(p.one('Title')?.text.trim() || 'Crossword');
    const by = ['Author', 'Publisher', 'Date'].map(tag => p.one(tag)?.text.trim()).filter(Boolean).join(' · ');
    const board = (answers: boolean) => `<div class="xpf-board" style="max-width:${w * 52}px">${grid({ w, h, cells }, answers)}</div>`;
    const groups = Object.entries(lists).map(([name, lines]) => lines.length ? `<section><h2>${name}</h2>${lines.join('')}</section>` : '').join('');
    return `<article class="xpf"><h1>${title}</h1>${by ? `<small>${esc(by)}</small>` : ''}
      ${board(false)}<div class="xpf-clues">${groups}</div>
      <details><summary>Solution</summary>${board(true)}</details></article>`;
  }).join('<hr>');
  return { view: { kind: 'doc', html, css }, facts: { Puzzles: puzzles.length, Clues: count, Omitted: omitted ? 'Extra XPF sections (see XML)' : undefined },
    also: [{ name: 'XML', view: { kind: 'text', text: source, lang: 'xml' } }] };
}) satisfies Open;
