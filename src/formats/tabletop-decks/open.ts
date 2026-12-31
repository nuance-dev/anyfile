import type { Open } from '../../core/types.ts';
import { decodeText, esc, Xml } from '../../core/bytes.ts';

const guid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const count = (n: number) => `${n} card${n === 1 ? '' : 's'}`;

// Read only direct text. A nested element is never a card name or another copy.
const text = (x?: Xml) => x?.kids.filter(k => typeof k === 'string').join('').trim() ?? '';

const open: Open = (id, { bytes, name }) => {
  if (bytes.length > 1024 * 1024) throw new Error('Deck file is too large');
  const cod = id === 'cockatrice-deck', xml = decodeText(bytes);
  if (!(cod ? /<\/cockatrice_deck\s*>/ : /<\/deck\s*>/).test(xml)) throw new Error('Missing deck end tag');
  let tags = 0;
  for (const c of xml) if (c === '<' && ++tags > 16000) throw new Error('Too many deck elements');
  const roots = Xml.parse(xml).nodes, deck = roots[0];
  if (roots.length !== 1 || deck.tag !== (cod ? 'cockatrice_deck' : 'deck') ||
      (!cod && !guid.test(deck.attr.game))) throw new Error('Unrecognised deck');

  const title = (cod && text(deck.one('deckname'))) || name.replace(/\.(cod|o8d)$/i, '');
  const notes = text(deck.one(cod ? 'comments' : 'notes'));
  const sections: string[] = [];
  let total = 0, entries = 0, skipped = 0, unnamed = 0;
  const groups = deck.of(cod ? 'zone' : 'section');
  if (groups.length > 64) throw new Error('Too many deck sections');
  for (const group of groups) {
    if (!group.attr.name?.trim()) throw new Error('Missing section name');
    let subtotal = 0;
    const rows: string[] = [];
    for (const card of group.of('card')) {
      if (++entries > 4096) throw new Error('Too many deck entries');
      const a = card.attr, quantity = cod ? a.number : a.qty;
      const label = cod ? a.name?.trim() : text(card);
      const key = cod ? a.uuid : a.id;
      if (!/^\d{1,6}$/.test(quantity) || +quantity < 1 || (!label && (cod || !guid.test(key)))) {
        skipped++;
        continue;
      }
      if (!label) unnamed++;
      const printing = cod ? [a.setShortName, a.collectorNumber && '#' + a.collectorNumber].filter(Boolean).join(' ') : '';
      const detail = printing || (label && key);
      subtotal += +quantity;
      rows.push(`<li><b>${+quantity}×</b><span>${esc(label || key)}${detail ? `<small>${esc(detail)}</small>` : ''}</span></li>`);
    }
    const zone = group.attr.name;
    const heading = cod && zone === 'main' ? 'Main deck' : cod && zone === 'side' ? 'Sideboard' : zone;
    const shared = !cod && /^true$/i.test(group.attr.shared) ? ' · Shared' : '';
    sections.push(`<section><h2>${esc(heading)}${shared} <small>${count(subtotal)}</small></h2><ul>${rows.join('')}</ul></section>`);
    total += subtotal;
  }
  if (!total) throw new Error('No readable cards');
  const html = `<h1>${esc(title)}</h1>${notes ? `<p>${esc(notes)}</p>` : ''}<div class="deck">${sections.join('')}</div>`;
  return { view: { kind: 'doc', html, css: `
    .doc { max-width: 44em; overflow-wrap: anywhere; }
    p { white-space: pre-wrap; }
    .deck { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18em), 1fr)); gap: 2em; }
    h2 { display: flex; justify-content: space-between; align-items: baseline; gap: .5em; margin: 0; font-size: 1.24em; }
    small { display: block; color: var(--soft); font: 13px/1.5 var(--sans); letter-spacing: normal; }
    h2 small { white-space: nowrap; }
    ul { margin: .6em 0 0; padding: 0; border-top: 1px solid var(--rule); }
    li { display: flex; gap: .8em; margin: 0; padding: .5em 0; border-bottom: 1px solid var(--line); }
    b { color: var(--accent); font: 600 15px/1.9 var(--sans); font-variant-numeric: tabular-nums; }
  ` }, facts: { Cards: total, Sections: groups.length, Game: cod ? undefined : deck.attr.game,
    Format: cod ? text(deck.one('format')) || undefined : undefined,
    'Invalid entries skipped': skipped || undefined, 'Entries identified only by ID': unnamed || undefined,
    'Nested zones omitted': cod && groups.some(g => g.one('zone')) ? 'Yes' : undefined } };
};
export default open;
