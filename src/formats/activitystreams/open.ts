import type { Bytes, Open } from '../../core/types.ts';
import { esc, Xml } from '../../core/bytes.ts';

type Item = Record<string, unknown>;
const item = (v: unknown): v is Item => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : v == null ? [] : [v];
const context = 'https://www.w3.org/ns/activitystreams';
const isPublic = (post: Item) => [post.to, post.cc].some(field =>
  list(field).some(v => v === context + '#Public' || v === 'Public' || v === 'as:Public'));

// Bound the object graph before JSON.parse, including arrays of tiny or deeply nested values.
function collection(bytes: Bytes): unknown[] {
  if (bytes.length > 8 * 1024 * 1024) throw new Error('Outbox exceeds 8 MiB');
  const s = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  let quoted = false, depth = 0, count = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted && c === '\\') { i++; continue; }
    if (c === '"') quoted = !quoted;
    if (quoted) continue;
    if (c === '{' || c === '[') { depth++; count++; }
    if (c === '}' || c === ']') depth--;
    if (c === ',') count++;
    if (depth > 64 || count > 250000) throw new Error('Outbox is too complex');
  }
  let root: unknown = JSON.parse(s);
  // Pleroma and others put the first page inside the collection.
  if (item(root) && !root.orderedItems && item(root.first)) root = { ...root.first, '@context': root['@context'] };
  if (!item(root) || !list(root['@context']).includes(context) ||
      (root.type !== 'OrderedCollection' && root.type !== 'OrderedCollectionPage') ||
      !Array.isArray(root.orderedItems)) throw new Error('Not an Activity Streams outbox');
  return root.orderedItems;
}

// Keep only text and paragraph breaks. Discard source markup and all attributes.
function prose(s: string): string {
  const stack = [...Xml.parse(s).kids].reverse(), out: string[] = [];
  while (stack.length) {
    const node = stack.pop()!;
    if (typeof node === 'string') { out.push(node); continue; }
    if (/^(script|style|iframe|object|template|svg)$/i.test(node.tag)) continue;
    if (/^(br|p|div|li|blockquote)$/i.test(node.tag)) out.push('\n');
    for (let i = node.kids.length - 1; i >= 0; i--) stack.push(node.kids[i]);
  }
  return esc(out.join('').trim());
}

const css = `article{border-top:1px solid var(--rule);padding:1.2em 0 .4em}
.by{font:14px/1.4 var(--sans);color:var(--soft);margin-bottom:.5em}
article h2{margin:.25em 0 .4em}.post{white-space:pre-line}
@media(prefers-color-scheme:dark){h1{color:var(--ink)}}`;

const open: Open = (_, { bytes }) => {
  const records = collection(bytes), posts: string[] = [];
  let size = 0, clipped = 0, creates = 0;
  const text = (value: unknown, max = 512) => {
    if (typeof value !== 'string') return '';
    if (value.length <= max) return value;
    clipped++;
    return value.slice(0, max) + '…';
  };

  for (const activity of records) {
    if (posts.length >= 500) break;
    if (!item(activity) || activity.type !== 'Create' || !item(activity.object)) continue;
    const post = activity.object;
    if (post.type !== 'Note' && post.type !== 'Article' && post.type !== 'Question') continue;
    creates++;
    // A public envelope must not override a restricted or unaddressed object.
    const addressed = ['to', 'cc', 'bto', 'bcc', 'audience'].some(key => key in activity);
    if (!isPublic(post) || (addressed && !isPublic(activity))) continue;

    const title = esc(text(post.name)), raw = text(post.content, 16384);
    const isHtml = post.mediaType === undefined || (typeof post.mediaType === 'string' && /^text\/html(?:;|$)/i.test(post.mediaType));
    const body = isHtml ? prose(raw) : esc(raw.trim());
    let content = (title ? `<h2>${title}</h2>` : '') + (body ? `<p class="post">${body}</p>` : '');
    if (post.type === 'Question') {
      const options = list(post.oneOf ?? post.anyOf);
      if (options.length > 32) clipped++;
      const choices = options.slice(0, 32).map(o => item(o) ? text(o.name) : '').filter(Boolean);
      if (choices.length) content += `<ul>${choices.map(c => `<li>${esc(c)}</li>`).join('')}</ul>`;
    }
    if (!content) continue;
    const summary = prose(text(post.summary));
    if (summary || post.sensitive === true) content = `<details><summary>${summary || 'Sensitive content'}</summary>${content}</details>`;
    const stamp = text(post.published, 64) || text(activity.published, 64);
    const choice = post.type === 'Question' && (post.oneOf ? 'Single choice' : post.anyOf ? 'Multiple choice' : '');
    const date = esc(stamp).replace(/^(\d{4}-\d\d-\d\d)T(\d\d:\d\d):00Z$/, '$1 $2 UTC');
    const by = [post.type, choice, post.inReplyTo && 'Reply', date].filter(Boolean).join(' · ');
    const article = `<article><p class="by">${by}</p>${content}</article>`;
    if (size + article.length > 1000000) break;
    size += article.length;
    posts.push(article);
  }
  if (!creates) throw new Error('No supported outbox activities');
  const html = '<h1>Public posts</h1>' + (posts.join('') || '<p>No public posts to display.</p>');
  return { view: { kind: 'doc', html, css }, facts: {
    Activities: records.length, 'Public posts shown': posts.length, 'Activities omitted': records.length - posts.length,
    'Truncated fields': clipped || undefined, Preview: 'Public text only, without media or profiles',
  } };
};
export default open;
