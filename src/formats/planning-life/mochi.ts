// https://mochi.cards/docs/import-and-export/mochi-format-reference/
import { Zip, esc } from '../../core/bytes.ts';
import type { Bytes, Json, Opened } from '../../core/types.ts';
import { deck } from './decks.ts';

type Fields = { [k: string]: Json };
const map = (x: Json): x is Fields => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: Json) => typeof x === 'string' ? x : '';
const invalid = (): never => { throw new Error('Invalid Mochi deck data.'); };
const large = (): never => { throw new Error('This Mochi deck is too large to preview.'); };
const MAX_DATA = 4 << 20, MAX_VALUES = 150000, MAX_DEPTH = 48;

// Read only the EDN subset used for exports. Require scalar keys and bound
// tokens and depth before building containers, including discarded metadata.
function readEdn(s: string): Json {
  let i = 0, left = MAX_VALUES;
  const gap = /[\s,]+|;[^\r\n]*/y;
  function peek() {
    gap.lastIndex = i;
    while (gap.test(s)) i = gap.lastIndex;
    return s[i];
  }
  function value(depth: number): Json {
    if (depth > MAX_DEPTH || --left < 0) large();
    const c = peek();
    if (c === '{') {
      i++;
      const o: Fields = Object.create(null);
      while (peek() !== '}') {
        const key = value(depth + 1);
        if (typeof key !== 'string' || key.length > 256 || Object.hasOwn(o, key)) return invalid();
        o[key] = value(depth + 1);
      }
      i++;
      return o;
    }
    if (c === '[' || c === '(' || s.startsWith('#{', i)) {
      const end = c === '[' ? ']' : c === '(' ? ')' : '}';
      i += c === '#' ? 2 : 1;
      const a: Json[] = [];
      while (peek() !== end) a.push(value(depth + 1));
      i++;
      return a;
    }
    if (c === '"') {
      const start = i++;
      while (i < s.length && s[i] !== '"') i += s[i] === '\\' ? 2 : 1;
      if (i >= s.length) return invalid();
      return JSON.parse(s.slice(start, ++i).replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t'));
    }
    const token = /[^\s,;()[\]{}"]+/y;
    token.lastIndex = i;
    const word = token.exec(s)?.[0];
    if (!word) return invalid();
    i = token.lastIndex;
    if (word === '#inst' || word === '#uuid') return value(depth + 1);
    if (word.startsWith(':')) return word;
    if (word === 'nil') return null;
    if (word === 'true' || word === 'false') return word === 'true';
    if (/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(word)) return Number(word);
    return invalid();
  }
  const root = value(0);
  if (peek() !== undefined) invalid();
  return root;
}

// Transit JSON encodes maps as ["^ ", key, value, ...]. Walk in wire order
// even through reviews and tags, as their strings can advance the cache.
function readTransit(s: string): Json {
  let depth = 0, count = 0, quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted && c === '\\') i++;
    else if (c === '"') quoted = !quoted;
    else if (!quoted) {
      if (c === '[' || c === '{') { if (++depth > MAX_DEPTH) large(); count++; }
      if (c === ']' || c === '}') depth--;
      if (c === ',' || c === ':') count++;
      if (count > MAX_VALUES) large();
    }
  }
  const cache: string[] = [];
  let budget = MAX_DATA * 2;
  function decode(s: string, key = false): string {
    if (s.startsWith('^')) {
      if (!/^\^[0-\x5b]{1,2}$/.test(s)) return invalid();
      const index = (s.length === 3 ? (s.charCodeAt(1) - 48) * 44 : 0) + s.charCodeAt(s.length - 1) - 48;
      if (index >= cache.length) return invalid();
      s = cache[index];
    } else if (s.length > 3 && (key || /^~[:#$]/.test(s))) {
      if (cache.length === 44 * 44) cache.length = 0;
      cache.push(s);
    }
    if ((budget -= s.length) < 0) large();
    if (s.startsWith('~:') || s.startsWith('~~') || s.startsWith('~^') || s.startsWith('~\x60')) return s.slice(1);
    return s;
  }
  function visit(x: Json): Json {
    if (typeof x === 'string') return decode(x);
    if (!x || typeof x !== 'object') return x;
    const o: Fields = Object.create(null);
    function pair(k: Json, v: Json) {
      if (typeof k !== 'string') return invalid();
      const key = decode(k, true);
      if (key.length > 256 || Object.hasOwn(o, key)) invalid();
      o[key] = visit(v);
    }
    if (Array.isArray(x)) {
      if (x[0] !== '^ ') return x.map(visit);
      if (x.length % 2 !== 1) return invalid();
      for (let i = 1; i < x.length; i += 2) pair(x[i], x[i + 1]);
    } else for (const [k, v] of Object.entries(x)) pair(k, v);
    return o;
  }
  return visit(JSON.parse(s));
}

// Feeding the entire compressed member to a browser in one write can queue
// the whole expansion before a reader gets to enforce the declared size.
async function unpack(raw: Bytes, size: number) {
  let input = 0, output = 0;
  const out = new Uint8Array(size);
  const chunks = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      if (input >= raw.length) return controller.close();
      controller.enqueue(raw.slice(input, input + 4096));
      input += 4096;
    },
  });
  const reader = chunks.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out.subarray(0, output);
    if (output + value.length > size) { await reader.cancel(); return invalid(); }
    out.set(value, output);
    output += value.length;
  }
}

export async function mochi(b: Bytes): Promise<Opened> {
  if (b.length > (64 << 20)) large();
  // Use the windowed reader to bound the directory as well as the data member.
  const z = new Zip({ size: b.length, get(at, n) {
    if (at < 0 || n < 0 || at + n > b.length) return invalid();
    if (n > MAX_DATA + 65536) large();
    return b.subarray(at, at + n);
  } });
  const json = z.has('data.json'), path = json ? 'data.json' : 'data.edn';
  const file = z.entries.get(path);
  if (!file || (json && z.has('data.edn'))) return invalid();
  if (file.size > MAX_DATA || file.packed > MAX_DATA + 65536) large();
  if (file.encrypted || (file.method !== 0 && file.method !== 8)) return invalid();
  const raw = z.packed(path);
  const data = file.method === 8 ? await unpack(raw, file.size) : raw;
  if (data.length !== file.size) return invalid();
  const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  const root = json ? readTransit(text) : readEdn(text);
  if (!map(root) || root[':version'] !== 2) return invalid();

  const names = new Map<string, string>(), cards: { front: string; back: string; deck: string }[] = [];
  let omitted = 0, remaining = 1 << 20, lines = 20000;
  function add(items: Json, name?: string) {
    if (items === undefined) return;
    if (!Array.isArray(items)) return invalid();
    for (const item of items) {
      if (!map(item)) { omitted++; continue; }
      const id = str(item[':deck-id']), title = name ?? names.get(id) ?? id;
      const content = str(item[':content']);
      if (!title || title.length > 256 || content.length > 65536 || !content.trim() ||
          cards.length >= 3000 || content.length + title.length > remaining) { omitted++; continue; }
      const sides = content.replace(/\r\n?/g, '\n').split(/^[ \t]*---[ \t]*$/m, 17);
      const breaks = content.match(/\r\n?|\n/g)?.length ?? 0;
      if (sides.length > 16 || breaks > lines || !sides.some(s => s.trim())) { omitted++; continue; }
      remaining -= content.length + title.length;
      lines -= breaks;
      const [front, ...answers] = sides.map(s => esc(s.trim()).replace(/\n/g, '<br>'));
      cards.push({ deck: title, front, back: answers.join('<hr>') });
    }
  }
  const decks = root[':decks'] ?? [];
  if (!Array.isArray(decks)) return invalid();
  for (const d of decks) {
    if (!map(d) || !str(d[':name']).trim()) return invalid();
    const id = str(d[':id']), name = str(d[':name']);
    if (id) names.set(id, name);
    add(d[':cards'], name);
  }
  add(root[':cards']);
  return deck(cards, {}, {
    Encoding: json ? 'Transit JSON' : 'EDN', 'Cards omitted': omitted || undefined,
    Preview: 'Card text only. Markdown, templates and attachments are not rendered.',
  });
}
