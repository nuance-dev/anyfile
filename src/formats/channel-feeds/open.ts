import type { Open, Opened } from '../../core/types.ts';
import { decodeText, esc, Xml } from '../../core/bytes.ts';

const css = `
article { border-top: 1px solid var(--rule); margin-top: 1.4em; padding-top: 1.1em }
article h3 { margin: 0 0 .35em }
section { border-left: 2px solid var(--rule); padding-left: 1em; margin-top: 1.6em }
section h2 { margin: 0 0 .45em }
.detail { color: var(--soft); font: 14px/1.45 var(--sans); margin-bottom: .55em }
.post { white-space: pre-wrap }
`;

function channel(text: string): Opened {
  let tags = 0;
  for (const c of text) if (c === '<' && ++tags > 50000) throw new Error('Too many XML tags');
  if (!/^\s*</.test(text) || !/<channel[\s>]/i.test(text)) throw new Error('Not a CDF channel');
  const roots = Xml.parse(text).nodes;
  if (roots.length !== 1 || roots[0].tag.toLowerCase() !== 'channel') throw new Error('Not a CDF channel');

  let items = 0, skipped = 0;
  function render(x: Xml, depth: number): string {
    if (depth > 16) throw new Error('Channel nesting too deep');
    const item = x.tag.toLowerCase() === 'item', href = x.attr.HREF || x.attr.href;
    if (item && !href) { skipped++; return ''; }
    const kids = x.nodes;
    // Early CDF used VALUE attributes. Later feeds put the value inside the element.
    const values = (key: string) => kids.filter(k => k.tag.toLowerCase() === key)
      .map(k => (k.attr.VALUE ?? k.attr.value ?? k.kids.filter(t => typeof t === 'string').join('')).trim()).filter(Boolean);
    const title = values('title')[0], abstract = values('abstract')[0];
    const by = [...values('author'), values('publicationdate')[0]].filter(Boolean).join(' · ');
    const heading = item ? 'h3' : depth ? 'h2' : 'h1';
    let html = title ? `<${heading}>${esc(title)}</${heading}>` : '';
    if (by) html += `<p class="detail">${esc(by)}</p>`;
    if (abstract) html += `<p>${esc(abstract)}</p>`;
    if (href) html += `<p class="detail">${esc(href)}</p>`;
    if (item) {
      if (++items > 2000) throw new Error('Too many channel items');
      return `<article>${html}</article>`;
    }
    for (const child of kids) if (/^(item|channel)$/i.test(child.tag)) html += render(child, depth + 1);
    return depth && html ? `<section>${html}</section>` : html;
  }
  const html = render(roots[0], 0);
  if (!items) throw new Error('No CDF items');
  return { view: { kind: 'doc', html, css }, facts: { Items: items, 'Items without HREF skipped': skipped || undefined } };
}

function twtxt(text: string): Opened {
  let nick = '', description = '', skipped = 0;
  const posts: string[] = [];
  const lines = text.split(/\r?\n/, 100001);
  if (lines.length > 100000) throw new Error('Too many feed lines');
  let mentions = 0;
  for (const line of lines) {
    if (!line) continue;
    if (line.startsWith('#')) {
      const eq = line.indexOf('=');
      if (eq < 0) continue;
      const key = line.slice(1, eq).trim().toLowerCase();
      if (key === 'nick') nick ||= line.slice(eq + 1).trim();
      if (key === 'description') description ||= line.slice(eq + 1).trim();
      continue;
    }
    const tab = line.indexOf('\t'), date = line.slice(0, tab), body = line.slice(tab + 1);
    if (tab < 0 || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)?$/i.test(date)
      || !Number.isFinite(Date.parse(date)) || !body.trim() || /[\x00-\x1f\x7f]/.test(body)) { skipped++; continue; }
    if (posts.length >= 2000 || body.length > 65536) throw new Error('Too much post text');
    // Mentions are labels only. Keep the original address available without navigating to it.
    let html = '', pos = 0;
    for (const m of body.matchAll(/@<(?:([^<>\s]+) )?([a-z][\w+.-]*:\/\/[^<>\s]+)>/gi)) {
      if (++mentions > 10000) throw new Error('Too many mentions');
      html += esc(body.slice(pos, m.index)) + `<strong title="${esc(m[2])}">@${esc(m[1] || m[2])}</strong>`;
      pos = m.index + m[0].length;
    }
    html += esc(body.slice(pos));
    posts.push(`<article><p class="detail">${esc(date)}</p><p class="post">${html.replaceAll('\u2028', '\n')}</p></article>`);
  }
  if (!posts.length) throw new Error('No twtxt posts');
  const about = description ? `<p class="post">${esc(description).replaceAll('\u2028', '\n')}</p>` : '';
  return { view: { kind: 'doc', html: `<h1>${esc(nick || 'twtxt')}</h1>${about}${posts.join('')}`, css },
    facts: { Posts: posts.length, 'Invalid lines skipped': skipped || undefined } };
}

const open: Open = (id, { bytes }) => {
  if (bytes.length > 2 * 1024 * 1024) throw new Error('Feed too large');
  const micro = id === 'twtxt', text = micro ? new TextDecoder('utf-8', { fatal: true }).decode(bytes) : decodeText(bytes);
  const result = micro ? twtxt(text) : channel(text);
  result.also = [{ name: 'Source', view: { kind: 'text', text, lang: micro ? undefined : 'xml' } }];
  return result;
};
export default open;
