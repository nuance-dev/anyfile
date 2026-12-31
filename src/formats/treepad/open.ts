import type { Open } from '../../core/types.ts';
import { decodeText, esc } from '../../core/bytes.ts';

interface Note { depth: number; title: string; body: string | null }

const css = [
  'summary { font-size: 1.16em; margin-bottom: .45em }',
  '.doc > details > summary { font-size: 1.5em; line-height: 1.25 }',
  'details > summary::marker { font-size: .8em }',
  'details { border-inline-start: 1px solid var(--rule); padding-inline-start: .7em }',
  'details details details { padding-inline-start: .3em; margin-inline-start: 0 }',
  'details > :not(summary) { margin-inline-start: 0 }',
  'h3 { font: 600 1em/1.4 var(--sans); margin: 1.2em 0 .25em }',
  'p { white-space: pre-wrap; overflow-wrap: anywhere }',
].join('\n');

// A node's body ends only at the complete marker on its own line. Tags inside it are prose.
const open: Open = (_, { bytes }) => {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('TreePad file exceeds 8 MiB');
  const source = decodeText(bytes);
  if (source.includes('\0')) throw new Error('Binary TreePad data');
  // Ask for one extra row so excess lines cannot be silently truncated.
  const rows = source.split(/\r\n?|\n/, 250002);
  if (rows.length > 250001) throw new Error('Too many TreePad lines');
  const header = /^<(?:hj-)?Treepad version (\d{1,3}(?:\.\d{1,3}){1,3})>$/i.exec(rows[0]);
  if (!header) throw new Error('Invalid TreePad header');

  const notes: Note[] = [];
  let i = 1, base = 0, levels = 0, skipped = 0;
  while (i < rows.length) {
    if (!rows[i]) { i++; continue; }
    if (notes.length >= 8192) throw new Error('Too many TreePad nodes');
    const type = /^dt=(\w{1,32})$/i.exec(rows[i]);
    if (type) i++;
    if (!/^<node>$/i.test(rows[i++]) || i + 1 >= rows.length) throw new Error('Invalid TreePad node');
    const title = rows[i++], level = rows[i++];
    if (title.length > 4096 || !/^\d{1,3}$/.test(level)) throw new Error('Invalid TreePad title or level');
    // Some exports number the top level from one. Deeper nodes must have a parent.
    if (!notes.length && level === '1') base = 1;
    const depth = Number(level) - base;
    if (depth < 0 || depth > 32 || depth > (notes.at(-1)?.depth ?? -1) + 1) throw new Error('Invalid TreePad nesting');
    levels = Math.max(levels, depth + 1);
    const start = i;
    while (i < rows.length && rows[i] !== '<end node> 5P9i0s8y19Z') i++;
    if (i === rows.length) throw new Error('Unterminated TreePad article');
    const body = !type || /^text$/i.test(type[1]) ? rows.slice(start, i).join('\n') : null;
    if (body === null) skipped++;
    else if (body.length > 1024 * 1024) throw new Error('TreePad article too long');
    notes.push({ depth, title, body });
    i++;
  }
  if (notes.length === skipped) throw new Error('No plain text TreePad nodes');

  // Records are in preorder. Close only the branches left behind when the level falls.
  let html = '', branches = 0;
  for (const [index, note] of notes.entries()) {
    while (branches > note.depth) { html += '</details>'; branches--; }
    const title = esc(note.title) || '<em>Untitled</em>';
    if (notes[index + 1]?.depth > note.depth) {
      html += '<details' + (notes.length <= 100 || !note.depth ? ' open' : '') + '><summary>' + title + '</summary>';
      branches++;
    } else html += '<h3>' + title + '</h3>';
    if (note.body === null) html += '<p><em>Non-text article omitted</em></p>';
    else if (note.body) html += '<p dir="auto">' + esc(note.body) + '</p>';
    if (html.length > 12 * 1024 * 1024) throw new Error('TreePad document too large');
  }
  html += '</details>'.repeat(branches);
  return {
    view: { kind: 'doc', html, css },
    facts: { Version: header[1], Nodes: notes.length, Levels: levels, 'Non-text articles omitted': skipped || undefined },
    also: [{ name: 'Source', view: { kind: 'text', text: source, wrap: true } }],
  };
};
export default open;
