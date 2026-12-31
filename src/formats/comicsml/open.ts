import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';

// ComicsML 0.2 describes a reading sequence, not coordinates. Reflow the script
// without placing balloons over imaginary artwork. All image references stay offline.
const css = `
.doc { max-width: 46em; overflow-wrap: anywhere }
h1 { margin-bottom: .2em }
h2 { margin: 1.25em 0 .15em }
.credit, .label { font: 600 .72em/1.5 system-ui; letter-spacing: .04em }
.credit { font-weight: 400; margin-bottom: 1.1em }
.label { text-transform: uppercase }
.strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14em), 1fr)); gap: .7em }
.panel { border: 1.5px solid currentColor; padding: .8em 1em; min-width: 0; break-inside: avoid }
.panel p { margin: .5em 0 0; line-height: 1.35 }
.panel .caption { font: 600 .85em/1.4 system-ui }
.balloon { border: 1px solid currentColor; border-radius: 1.15em; padding: .45em .85em; width: fit-content; max-width: 100% }
.thought { border: 2px dotted; font-style: italic }
.whisper { border-style: dashed }
.shout { border: 3px double; font-weight: bold }
.translation { margin-top: .8em; border-top: 1px dotted; padding-top: .6em }
strong { font-size: 1.12em; font-weight: 850 }
`;

function inline(node: Xml): string {
  return node.kids.map(k => {
    if (typeof k === 'string') return esc(k);
    switch (k.tag) {
      case 'emphasis': return `<b>${inline(k)}</b>`;
      case 'strong': return `<strong>${inline(k)}</strong>`;
      case 'soft': return `<small>${inline(k)}</small>`;
      case 'interro': return '?';
      case 'bang': return '!';
      case 'interrobang': return '?!';
      case 'silence': return '…';
      default: return esc(k.text);
    }
  }).join('');
}

const field = (n: Xml, tag: string) => esc(n.one(tag)?.text.trim());
const credits = (n: Xml) => n.of('person').map(p => {
  const name = [field(p, 'firstname'), field(p, 'surname')].filter(Boolean).join(' ') || field(p, 'name');
  return [name, field(p, 'job')].filter(Boolean).join(' · ');
}).filter(Boolean).join(' / ');

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('ComicsML exceeds 4 MiB');
  const source = decodeText(bytes);
  let tags = 0;
  for (const c of source) if (c === '<' && ++tags > 80000) throw new Error('Too many ComicsML tags');
  if (/<!ENTITY\s/.test(source) || !/<\/comic\s*>/.test(source)) throw new Error('Unsupported or incomplete ComicsML');
  const doc = Xml.parse(source), comic = doc.nodes[0];
  if (doc.nodes.length !== 1 || comic.tag !== 'comic' || comic.attr.version !== '0.2') throw new Error('Expected ComicsML 0.2');
  // Bound recursion before using Xml.text or processing nested inline emphasis.
  function check(n: Xml, depth: number) {
    if (depth > 32) throw new Error('ComicsML nesting too deep');
    if (n.attr['xml:lang']?.length > 64) throw new Error('Invalid ComicsML language');
    for (const k of n.nodes) check(k, depth + 1);
  }
  check(comic, 0);

  let panels = 0, linked = 0, readable = 0, omitted = 0;
  function line(n: Xml) {
    if (n.tag === 'action') return `<p><i>${inline(n)}</i></p>`;
    if (n.tag === 'narration') return `<p class="caption">${inline(n)}</p>`;
    if (n.tag !== 'speech' && n.tag !== 'thought') { omitted++; return ''; }
    const words = n.one('text'), who = n.of('character').map(k => esc(k.text.trim())).join(' &amp; ');
    const spoken = words && inline(words).trim();
    if (!words || !who || !spoken) { omitted++; return ''; }
    const tone = n.tag === 'thought' ? 'thought' : n.attr.tone || 'normal';
    const style = ['thought', 'whisper', 'shout'].includes(tone) ? ' ' + tone : '';
    const speaker = n.attr.target ? who + ' → ' + esc(n.attr.target) : who;
    const label = [speaker, tone !== 'normal' && esc(tone), esc(words.attr['xml:lang'])].filter(Boolean);
    return `<p class="balloon${style}"><span class="label">${label.join(' · ')}</span><br>${spoken}</p>`;
  }

  function sequence(group: Xml, language: string) {
    const frames = group.of('panel').map((panel, i) => {
      if (++panels > 3000) throw new Error('Too many comic panels');
      const caption = field(panel, 'caption'), descriptions = panel.of('panel-desc');
      if (panel.one('url')) linked++;
      let body = caption ? `<p class="caption">${caption}</p>` : '';
      for (const [j, desc] of descriptions.entries()) {
        const lines = desc.nodes.map(line).join('');
        if (!lines.replace(/<[^>]*>/g, '').trim()) continue;
        const lang = desc.attr['xml:lang'] || panel.attr['xml:lang'] || language;
        const label = descriptions.length > 1 || lang !== language ? esc(lang) : '';
        body += `<div${j ? ' class="translation"' : ''} dir="auto"${lang ? ` lang="${esc(lang)}"` : ''}>${label ? `<div class="label">${label}</div>` : ''}${lines}</div>`;
      }
      if (body) readable++;
      return `<div class="panel"><div class="label">Panel ${i + 1}</div>${body || '<p><i>No panel text</i></p>'}</div>`;
    });
    return `<div class="strip">${frames.join('')}</div>`;
  }

  const title = field(comic, 'title'), description = field(comic, 'description');
  let html = `<h1>${title}</h1><div class="credit">${credits(comic)}</div>`;
  if (description) html += `<p>${description}</p>`;
  const strips = comic.of('strip');
  for (const strip of strips) {
    const language = strip.attr['xml:lang'] || comic.attr['xml:lang'] || '';
    const info = [field(strip, 'date'), credits(strip)].filter(Boolean).join(' · ');
    html += `<h2>${field(strip, 'title') || esc(strip.attr.id)}</h2><div class="credit">${info}</div>`;
    const teaser = strip.one('teaser'), preview = teaser?.one('panels'), full = strip.one('panels');
    if (teaser) {
      const summary = field(teaser, 'description');
      if (summary) html += `<p>${summary}</p>`;
      if (preview) html += `<details${full ? '' : ' open'}><summary>Teaser</summary>${sequence(preview, language)}</details>`;
    }
    if (full) html += sequence(full, language);
  }
  if (!title || !readable) throw new Error('No readable ComicsML strip');
  return { view: { kind: 'doc', html, css }, facts: {
    Strips: strips.length, Panels: panels, 'Linked pictures not loaded': linked || undefined,
    'Unsupported or incomplete lines': omitted || undefined,
  } };
};
export default open;
