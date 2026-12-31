import type { Json, Open, Opened, View } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { JsonReader, put, strict, wild, type Obj } from './json.ts';
import type { Words } from './words.ts';

const text = (t: string, lang?: string): View => ({ kind: 'text', text: t, lang }), tree = (root: Json): View => ({ kind: 'tree', root });
const how = (n: number | undefined, one: string, many = one + 's') => n === undefined ? undefined : `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const count = (v: Json) => Array.isArray(v) ? how(v.length, 'item') : v && typeof v === 'object' ? how(Object.keys(v).length, 'entry', 'entries') : undefined;
/** Written by hand: the file as it stands, comments and all, and its structure one press away. */
const hand = (s: string, lang: string | undefined, read?: () => Json, facts: Opened['facts'] = {}): Opened => { let v: Json | undefined; if (s.length < 2e7) try { v = read?.(); } catch { /* the text is still right */ } return { view: text(s, lang), facts, also: v && typeof v === 'object' && Object.keys(v).length ? [{ name: 'Structure', view: tree(v) }] : [] }; };
/** Written by programs: the structure first. */
const data = (s: string, lang: string, v: Json, facts: Opened['facts'] = {}): Opened => v && typeof v === 'object' ? { view: tree(v), facts: { Holds: count(v), ...facts }, also: [{ name: 'Source', view: text(s, lang) }] } : { view: text(s, lang), facts };
const words = (w: Words | boolean, s?: string, lang?: string): Opened => ({ view: typeof w === 'boolean' ? { kind: 'cards', cards: [{ title: w ? 'Yes' : 'No', lines: [['Question', 'Is there a match?'], ['Answer', w ? 'Yes' : 'No']] }] } : { kind: 'table', sheets: w.sheets }, facts: typeof w === 'boolean' ? {} : w.facts, also: s === undefined ? [] : [{ name: 'Source', view: text(s, lang) }] });
const TEXTS: Record<string, string | undefined> = { cue: 'cue', jsonnet: 'jsonnet', dhall: 'haskell', hocon: 'hjson', env: 'dotenv', toon: 'yaml', cson: 'coffee', sparql: 'sparql', shex: 'turtle', rnc: undefined, xsl: 'xsl' };

async function yaml(s: string): Promise<Json> {
  const Y = await import('js-yaml'), name = (t: string) => t.replace(/^tag:yaml\.org,2002:/, '!!'), wrap = (t: string, v: unknown) => ({ [name(t)]: v }), no = () => false;
  const whole = Y.defineScalarTag<number | string>('tag:yaml.org,2002:int', { implicit: true, identify: no, resolve: d => { if (!/^[-+]?(\d+|0x[\da-f]+|0o[0-7]+)$/i.test(d)) return Y.NOT_RESOLVED; const n = Number(d.replace(/^[-+]/, '')); return Number.isSafeInteger(n) ? d[0] === '-' ? -n : n : d; } });
  const own = ['!', 'tag:'].flatMap(p => [Y.defineScalarTag(p, { matchByTagPrefix: true, identify: no, resolve: (d, _, t) => `${name(t)} ${d}`.trim() }), Y.defineSequenceTag<{ t: string; a: unknown[] }, unknown>(p, { matchByTagPrefix: true, identify: no, create: t => ({ t, a: [] }), addItem: (c, x) => { c.a.push(x); }, finalize: c => wrap(c.t, c.a) }), Y.defineMappingTag<{ t: string; o: Obj }, unknown>(p, { matchByTagPrefix: true, identify: no, create: t => ({ t, o: {} }), addPair: (c, k, v) => { put(c.o, String(k), v as Json); return ''; }, has: (c, k) => Object.hasOwn(c.o, String(k)), keys: () => [], get: () => undefined, finalize: c => wrap(c.t, c.o) })]);
  const all = Y.loadAll(s, { schema: Y.CORE_SCHEMA.withTags(Y.mergeTag, whole, own), json: true, maxDepth: 1000 }), done = new Map<object, Json>(), open = new Set<object>();
  const plain = (v: unknown): Json => { if (v === undefined || v === null) return null; if (typeof v === 'number' && !Number.isFinite(v)) return String(v); if (typeof v !== 'object') return v as Json; const was = done.get(v); if (was !== undefined) return was; if (open.has(v)) return '(see above)'; open.add(v); let r: Json; if (Array.isArray(v)) r = v.map(plain); else { r = {}; for (const [k, x] of Object.entries(v)) put(r, k, plain(x)); } open.delete(v); done.set(v, r); return r; };
  const docs = all.filter(d => d !== null && d !== undefined).map(plain); return docs.length === 1 ? docs[0] : docs;
}
async function toml(s: string): Promise<Json> { const { parse } = await import('smol-toml'); const plain = (v: unknown): Json => typeof v === 'bigint' ? Number.isSafeInteger(Number(v)) ? Number(v) : String(v) : v instanceof Date ? (v as { toISOString(): string }).toISOString().replace('T', ' ') : typeof v === 'number' && !Number.isFinite(v) ? String(v) : Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.entries(v).reduce((o, [k, x]) => (put(o, k, plain(x)), o), {} as Obj) : v as Json; return plain(parse(s, { integersAsBigInt: true })); }

const open: Open = async (id, { name, bytes }) => {
  const file = name.split(/[\\/]/).pop()!;
  if (id === 'mo' || id === 'qt-qm' || id === 'net-resources') { const W = await import('./words.ts'); return words(id === 'mo' ? W.mo(bytes) : id === 'qt-qm' ? W.qm(bytes) : W.resources(bytes)); }
  if (id.startsWith('plist')) {
    const P = await import('./plist.ts'), { v, how: h } = P.read(bytes), un = P.unarchive(v), root = P.json(un ?? v), facts = { Holds: count(root), Written: h === 'binary' ? 'In binary' : h === 'xml' ? 'As XML' : 'In the old NeXT style', Archive: un ? 'Saved objects, put back together' : undefined };
    const src = h === 'binary' ? P.toXml(v) : decodeText(bytes), also = [{ name: h === 'binary' ? 'As XML' : 'Source', view: text(src, h === 'openstep' ? undefined : 'xml') }]; return root && typeof root === 'object' ? { view: tree(root), facts, also } : { view: text(String(root)), facts, also };
  }
  if (id === 'apple-strings' || id === 'stringsdict') { const W = await import('./words.ts'), bin = bytes[0] === 98 && bytes[1] === 112; return words(id === 'stringsdict' ? W.stringsdict(bytes) : W.strings(bytes), bin ? undefined : decodeText(bytes), id === 'stringsdict' ? 'xml' : undefined); }

  const s = decodeText(bytes); if (/[\0]/.test(s.slice(0, 4096))) throw new Error('This is not text'); if (!s.trim()) return { view: text(s) };
  switch (id) {
    case 'json': { const { v, how: h } = wild(s); return data(s, h === 'comments' ? 'jsonc' : 'json', v, { Note: h === 'many' ? 'Several values, one after another' : undefined }); }
    case 'json5': case 'jsonc': return hand(s, id, () => new JsonReader(s, true).whole());
    case 'hjson': return hand(s, id, () => new JsonReader(s, true, true).whole());
    case 'jsonld': return data(s, 'json', strict(s));
    case 'yaml': { let v: Json = null; if (s.length < 2e7) try { v = await yaml(s); } catch { /* the text is still right */ } return hand(s, 'yaml', () => v, { Documents: /^---/m.test(s) && Array.isArray(v) && v.length > 1 && !/^\s*-\s/.test(s) ? v.length : undefined }); }
    case 'toml': { let v: Json = null; try { v = await toml(s); } catch { /* the text is still right */ } return hand(s, 'toml', () => v); }
    case 'env': return hand(s, 'dotenv', undefined, { Variables: s.match(/^\s*(export\s+)?[A-Za-z_]\w*\s*=/gm)?.length });
    case 'reg': { const C = await import('./config.ts'), r = C.registry(s); return { view: tree(r.tree), facts: { Keys: r.keys, Values: r.values }, also: [{ name: 'Source', view: text(s, 'reg') }] }; }
    case 'ini': if (/^\s*<(\?xml|!DOCTYPE)/i.test(s)) throw new Error('This is XML'); // falls through
    case 'edn': case 'ron': case 'kdl': case 'hcl': { const C = await import('./config.ts'); return hand(s, id === 'edn' ? 'clojure' : id, () => C[id](s)); }
    case 'properties': { const C = await import('./config.ts'), r = C.properties(s); if (!r.length) return { view: text(s, 'properties') }; const n = r.some(x => x[2]); return { view: { kind: 'table', sheets: [{ name: 'Properties', header: true, rows: [['Name', 'Value', ...n ? ['Comment'] : []], ...r.map(x => n ? x : x.slice(0, 2))] }] }, facts: { Entries: r.length }, also: [{ name: 'Source', view: text(s, 'properties') }] }; }
    case 'dtd': { const X = await import('./xml.ts'), r = X.dtd(s, file); return { view: r.view, facts: { Elements: r.count }, also: [{ name: 'Source', view: text(s, 'xml') }] }; }
    case 'po': { const W = await import('./words.ts'); return words(W.po(s), s, 'po'); }
    case 'fluent': { const W = await import('./words.ts'); return words(W.fluent(s), s, 'fluent'); }
    case 'arb': case 'xcstrings': case 'srj': { const W = await import('./words.ts'), o = strict(s) as Obj; return words(id === 'arb' ? W.arb(o) : id === 'srj' ? W.srj(o) : W.catalog(o), s, 'json'); }
    case 'obo': { const R = await import('./rdf.ts'), r = R.obo(s); return { view: tree(r.tree), facts: { Ontology: r.name, Terms: r.terms }, also: [{ name: 'Source', view: text(s) }] }; }
  }
  if (id in TEXTS) return { view: text(s, TEXTS[id]) };

  if (['turtle', 'n3', 'ntriples', 'nquads', 'trig', 'trix', 'rdf', 'owl', 'shacl'].includes(id)) {
    const R = await import('./rdf.ts'), xml = /^\s*</.test(s) && /^\s*<(\?xml|!DOCTYPE|!--|rdf:|Ontology|[\w.-]+[\s>][^>]*xmlns)/i.test(s), src = xml ? text(s, 'xml') : text(s, 'turtle');
    if (id === 'owl' && !xml && /^\s*(Prefix(\(|:)|Ontology(\(|:))/m.test(s) && !/@prefix/i.test(s)) return { view: text(s) };
    let g; if (xml) { const X = await import('./xml.ts'), x = X.parse(s); g = x.is('Ontology') ? R.owx(x) : x.is('TriX') ? R.trix(x) : R.rdfxml(x); } else g = id === 'ntriples' || id === 'nquads' ? R.lines(s) : R.turtle(s, id === 'n3');
    g = R.name(g); if (!g.triples.length) throw new Error('Nothing is said in this graph'); const facts: Opened['facts'] = { Statements: g.triples.length, Things: R.things(g) || undefined }, all = { name: 'Statements', view: { kind: 'table', sheets: [{ name: 'Statements', header: true, rows: R.rows(g) }] } as View };
    if (id === 'shacl') { const t = R.shapes(g); if (t.length > 1) return { view: { kind: 'table', sheets: [{ name: 'Shapes', header: true, rows: t }] }, facts: { Shapes: new Set(t.slice(1).map(r => r[0])).size, Rules: t.length - 1 }, also: [{ name: 'Everything', view: tree(R.tree(g)) }, { name: 'Source', view: src }] }; }
    const o = R.ontology(g); if (o && (id === 'owl' || o.classes > 5 || o.title)) return { view: tree(o.tree), facts: { ...facts, Classes: o.classes }, also: [{ name: 'Everything', view: tree(R.tree(g)) }, all, { name: 'Source', view: src }] };
    return { view: tree(R.tree(g)), facts, also: [all, { name: 'Source', view: src }] };
  }

  if (id === 'xml' && !/\.xml$/i.test(name) && !/^\s*<(\?xml|!DOCTYPE|!--)/i.test(s) && !new RegExp(`</${/^\s*<([\w:.-]+)/.exec(s)?.[1] ?? '?'}\\s*>\\s*$`).test(s)) throw new Error('This is not XML');
  const X = await import('./xml.ts'), x = X.parse(s), src = { name: 'Source', view: text(X.pretty(s), 'xml') };
  if (id === 'xsd' || id === 'wsdl' || id === 'rng' || id === 'schematron') { const r = id === 'xsd' ? X.xsd(x, file) : id === 'wsdl' ? X.wsdl(x, file) : id === 'rng' ? X.rng(x, file) : X.schematron(x, file); return { view: r.view, facts: { [{ xsd: 'Definitions', wsdl: 'Operations', rng: 'Patterns', schematron: 'Rules' }[id]]: r.count }, also: [src] }; }
  if (id !== 'xml') { const W = await import('./words.ts'), f = { resx: W.resx, 'android-strings': W.android, xliff: W.xliff, xliff2: W.xliff, tmx: W.tmx, tbx: W.tbx, 'qt-ts': W.qt, wxl: W.wxl, srx: W.srx }[id]; if (!f) throw new Error('Unknown kind'); return words(f(x), s, 'xml'); }
  const all = X.tree(x), facts = { Root: x.tag, Elements: s.match(/<[\w]/g)?.length }; if (!all || typeof all !== 'object') return { view: src.view, facts };
  return X.mixed(x) ? { view: src.view, facts, also: [{ name: 'Structure', view: tree(all) }] } : { view: tree({ [x.tag]: all }), facts, also: [src] };
};
export default open;
