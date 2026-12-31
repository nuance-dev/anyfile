import { Xml, esc } from '../../core/bytes.ts';
import type { Bytes, Open } from '../../core/types.ts';

function cookbook(bytes: Bytes) {
  if (bytes.length > (8 << 20)) throw new Error('Gourmet file exceeds 8 MiB.');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!ENTITY|<!DOCTYPE(?!\s+gourmetDoc\s*>)/i.test(source) || !/<\/gourmetDoc\s*>\s*$/.test(source))
    throw new Error('Invalid or incomplete Gourmet XML.');
  // Limit tree allocation before parsing, then check depth before using Xml.text.
  let markup = 0;
  for (let i = 0; i < source.length; i++)
    if ((source[i] === '<' || source[i] === '=') && ++markup > 100000) throw new Error('Too much Gourmet markup.');
  const doc = Xml.parse(source), [root, extra] = doc.nodes;
  if (root?.tag !== 'gourmetDoc' || extra) throw new Error('Not a Gourmet cookbook.');
  let text = 0;
  function check(node: Xml, depth: number) {
    if (depth > 24) throw new Error('Gourmet XML is too deeply nested.');
    for (const value of Object.values(node.attr)) text += value.length;
    for (const child of node.kids) {
      if (typeof child !== 'string') check(child, depth + 1);
      else if (depth !== 2 || node.tag !== 'image') text += child.length;
    }
    if (text > (2 << 20)) throw new Error('Too much Gourmet text.');
  }
  check(root, 0);
  const recipes = root.of('recipe');
  if (recipes.length > 500) throw new Error('More than 500 Gourmet recipes.');
  return recipes;
}

interface Ingredient { item: string; qty?: string; ref?: string }
interface Group { name: string; items: Ingredient[] }

const field = (node: Xml, tag: string) => node.one(tag)?.text.trim() ?? '';
const css = `
.doc { max-width: 46em; overflow-wrap: anywhere }
article + article { margin-top: 3em; padding-top: 2.5em; border-top: 1px solid var(--rule) }
h1 { margin: 0 0 .25em }
.meta, h2 { font: 500 .85em/1.5 var(--sans); color: var(--soft) }
.meta { margin-bottom: 1.7em }
h2 { margin: 0 0 .8em; text-transform: uppercase; letter-spacing: .08em; font-size: .72em }
h3 { margin: 1.25em 0 .25em; font-size: 1em }
h2 + h3 { margin-top: 0 }
.parts { display: grid; grid-template-columns: minmax(0,2fr) minmax(0,3fr); gap: 2.5em }
.narrow .parts { display: block }
ul { list-style: none; padding: 0; margin: 0 0 1.4em }
li { border-bottom: 1px solid var(--line); padding: .3em 0; margin: 0 }
@media (prefers-color-scheme: dark) { li { border-color: var(--rule) } }
.method, .notes { white-space: pre-line }
.notes { padding-left: 1em; border-left: 2px solid var(--rule); font-style: italic }
`;

const open: Open = (_, { bytes }) => {
  const recipes = cookbook(bytes);
  let skipped = 0, missing = 0, photos = 0, ingredients = 0, headingChars = 0;
  const cards = recipes.map(r => {
    const title = field(r, 'title'), method = field(r, 'instructions'), groups: Group[] = [];
    function collect(list: Xml) {
      const name = field(list, 'groupname');
      let items: Ingredient[] = [];
      for (const n of list.nodes) {
        if (n.tag === 'inggroup') {
          collect(n);
          items = [];
          continue;
        }
        if (n.tag !== 'ingredient' && n.tag !== 'ingref') continue;
        const ref = n.tag === 'ingref', item = ref ? n.text.trim() : field(n, 'item');
        if (!item) { skipped++; continue; }
        if (!items.length) {
          // A nested group can cause the parent heading to be repeated.
          headingChars += name.length;
          if (headingChars > 100000) throw new Error('Too many Gourmet group headings.');
          groups.push({ name, items });
        }
        if (ref) items.push({ item, qty: n.attr.amount, ref: n.attr.refid ?? '' });
        else items.push({ item, qty: [field(n, 'amount'), field(n, 'unit')].filter(Boolean).join(' ') });
      }
    }
    for (const list of r.of('ingredient-list')) collect(list);
    if (!method && !groups.length) return null;
    return { r, title, method, groups };
  }).filter(c => c !== null);
  if (!cards.length) throw new Error('No recipe content in Gourmet file.');

  // Resolve forward references to generated anchors only. Never expand a subrecipe.
  const ids = new Set<string>(), duplicates = new Set<string>();
  for (const { attr: { id } } of recipes) {
    if (ids.has(id)) duplicates.add(id);
    ids.add(id);
  }
  const targets = new Map<string, number>();
  cards.forEach(({ r }, i) => {
    const id = r.attr.id;
    if (id && !duplicates.has(id)) targets.set(id, i);
  });
  function ingredient({ item, qty, ref }: Ingredient) {
    let label = esc(item);
    if (ref !== undefined) {
      const target = targets.get(ref);
      if (target == null) missing++;
      else label = `<a href="#dish-${target}">${label}</a>`;
    }
    ingredients++;
    return `<li>${qty ? '<b>' + esc(qty) + '</b> ' : ''}${label}</li>`;
  }
  const index = cards.length > 3 ? `<details><summary>${cards.length} recipes</summary><ul>` +
    cards.map(({ title }, i) => `<li><a href="#dish-${i}">${esc(title || 'Recipe ' + (i + 1))}</a></li>`).join('') +
    '</ul></details>' : '';
  const html = index + cards.map(({ r, title, method, groups }, i) => {
    const info = [field(r, 'category'), field(r, 'cuisine'), field(r, 'rating')];
    for (const [key, label] of [['servings', 'Serves'], ['yields', 'Yield'], ['preptime', 'Prep'], ['cooktime', 'Cook']]) {
      const value = field(r, key);
      if (value) info.push(label + ' ' + value);
    }
    const list = groups.map(({ name, items }) =>
      (name ? '<h3>' + esc(name) + '</h3>' : '') + '<ul>' + items.map(ingredient).join('') + '</ul>'
    ).join('');
    const notes = field(r, 'modifications'), source = field(r, 'source');
    photos += r.of('image').length;
    return `<article id="dish-${i}"><h1>${esc(title || 'Recipe ' + (i + 1))}</h1>
      <p class="meta">${info.filter(Boolean).map(esc).join(' · ')}</p>
      <div${list && method ? ' class="parts"' : ''}>
        ${list ? '<div><h2>Ingredients</h2>' + list + '</div>' : ''}
        ${method ? '<div><h2>Method</h2><p class="method">' + esc(method) + '</p></div>' : ''}
      </div>
      ${notes ? '<p class="notes">' + esc(notes) + '</p>' : ''}
      ${source ? '<p class="meta">' + esc(source) + '</p>' : ''}</article>`;
  }).join('');
  return { view: { kind: 'doc', html, css }, facts: {
    Recipes: cards.length, Ingredients: ingredients, 'Skipped recipes': recipes.length - cards.length || undefined,
    'Skipped ingredients': skipped || undefined, 'Unresolved references': missing || undefined, 'Images omitted': photos || undefined,
  } };
};
export default open;
