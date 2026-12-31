// Statements: something, a relation, something else. Turtle, N3, TriG, N-Triples, N-Quads, RDF/XML and TriX all end up here.
import type { Cell, Json } from '../../core/types.ts';
import { Xml } from '../../core/bytes.ts';
import { num, put, type Obj } from './json.ts';

/** i: address, b: nameless, l: text, f: a whole graph used as one term. */
export interface Term { t: 'i' | 'b' | 'l' | 'f'; v: string; lang?: string; dt?: string }
export interface Graph { triples: { s: Term; p: Term; o: Term; g?: Term }[]; prefix: Map<string, string> }
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#', XSD = 'http://www.w3.org/2001/XMLSchema#', MAX = 3e6;
const KNOWN: Record<string, string> = { [RDF]: 'rdf', [XSD]: 'xsd', 'http://www.w3.org/2000/01/rdf-schema#': 'rdfs', 'http://www.w3.org/2002/07/owl#': 'owl', 'http://www.w3.org/2004/02/skos/core#': 'skos', 'http://purl.org/dc/elements/1.1/': 'dc', 'http://purl.org/dc/terms/': 'dcterms', 'http://xmlns.com/foaf/0.1/': 'foaf', 'http://schema.org/': 'schema', 'https://schema.org/': 'schema', 'http://www.w3.org/ns/shacl#': 'sh', 'http://www.w3.org/ns/prov#': 'prov' };
const iri = (v: string): Term => ({ t: 'i', v }), abs = (u: string, base: string) => { if (/^[a-z][\w+.-]*:/i.test(u) || !base) return u; try { return new URL(u, base).href; } catch { return base + u; } };
const uni = (s: string) => s.includes('\\') ? s.replace(/\\(?:u([\da-f]{4})|U([\da-f]{8})|([^]))/gi, (_, a, b, c) => a || b ? String.fromCodePoint(Math.min(0x10ffff, parseInt(a ?? b, 16))) : ({ n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' } as Record<string, string>)[c] ?? c) : s;

export function turtle(s: string, n3 = false, base = ''): Graph {
  const prefix = new Map<string, string>(), triples: Graph['triples'] = []; let i = s.charCodeAt(0) === 0xfeff ? 1 : 0, blank = 0, g: Term | undefined; const names = new Map<string, string>();
  const bad = (w: string): never => { throw new Error(`${w} on line ${s.slice(0, i).split('\n').length}`); }, WS = /(?:\s+|#[^\n]*)*/y, gap = () => { WS.lastIndex = i; WS.exec(s); i = WS.lastIndex; }, take = (re: RegExp) => { re.lastIndex = i; const m = re.exec(s); if (m) i = re.lastIndex; return m; }, has = (t: string) => { gap(); if (!s.startsWith(t, i)) return false; i += t.length; return true; };
  const IRI = /<([^<>"{}|^`\s]*)>/y, PN = /((?:[\p{L}_][\p{L}\p{N}_.\-\u00b7]*)?):((?:[\p{L}\p{N}_:%\-\u00b7]|\\[^]|\.(?=[\p{L}\p{N}_:%.\-\\]))*)/uy, BN = /_:([\p{L}\p{N}_](?:[\p{L}\p{N}_.\-\u00b7]*[\p{L}\p{N}_\-\u00b7])?)/uy, LONG = /"""((?:[^"\\]|\\[^]|"(?!""))*)"""|'''((?:[^'\\]|\\[^]|'(?!''))*)'''/y, STR = /"((?:[^"\\\n]|\\[^])*)"|'((?:[^'\\\n]|\\[^])*)'/y, NUM = /[-+]?(?:\d+\.\d*e[-+]?\d+|\.?\d+e[-+]?\d+|\d*\.\d+|\d+)/iy;
  const fresh = (): Term => ({ t: 'b', v: `_:${++blank}` }), emit = (a: Term, p: Term, o: Term, flip = false) => { if (triples.length > MAX) throw new Error('This graph is too large'); triples.push(flip ? { s: o, p, o: a, g } : { s: a, p, o, g }); };
  const term = (d: number, pred = false): Term => {
    if (d > 500) bad('Too many levels'); let t = one(d, pred); for (;;) { const c = s[i]; if (c !== '!' && c !== '^' || s[i + 1] === '^') return t; i++; const p = one(d, true), n = fresh(); if (c === '!') emit(t, p, n); else emit(n, p, t); t = n; }
  };
  const one = (d: number, pred: boolean): Term => {
    gap(); let m; if (s.startsWith('<<', i)) { i += 2; const inner = has('('); const a = term(d + 1), p = term(d + 1, true), o = term(d + 1); if (has('~')) term(d + 1); if (inner && !has(')') || !has('>>')) bad('A quoted statement never ends'); return { t: 'f', v: `« ${show(a, prefix)} ${show(p, prefix)} ${show(o, prefix)} »` }; }
    if (m = take(IRI)) return iri(abs(uni(m[1]), base)); if (m = take(BN)) { let n = names.get(m[1]); if (!n) names.set(m[1], n = `_:${m[1]}`); return { t: 'b', v: n }; }
    if (pred) { if (take(/a(?=[\s<["'(_:])/y)) return iri(RDF + 'type'); if (take(/=>/y)) return iri('http://www.w3.org/2000/10/swap/log#implies'); if (take(/=/y)) return iri('http://www.w3.org/2002/07/owl#sameAs'); }
    if (m = take(/\?[\w-]+/y)) return { t: 'b', v: m[0] };
    if (m = take(LONG) ?? take(STR)) { const v = uni(m[1] ?? m[2] ?? ''); let l; if (l = take(/@([a-z]+(?:-[a-z\d]+)*)(?:--\w+)?/iy)) return { t: 'l', v, lang: l[1] }; if (take(/\^\^/y)) return { t: 'l', v, dt: one(d, false).v }; return { t: 'l', v }; }
    if (m = take(/(true|false)(?![\w:-])/y)) return { t: 'l', v: m[1], dt: XSD + 'boolean' };
    if (m = take(PN)) { const u = prefix.get(m[1]); if (u === undefined) { if (m[1] === '') return iri(base + '#' + m[2]); bad(`The prefix "${m[1]}" is not explained`); } return iri(u + m[2].replace(/\\([^])/g, '$1')); }
    if (m = take(NUM)) return { t: 'l', v: m[0], dt: XSD + (/e/i.test(m[0]) ? 'double' : m[0].includes('.') ? 'decimal' : 'integer') };
    if (s[i] === '[') { i++; const n = fresh(); if (!has(']')) { list(n, d + 1); if (!has(']')) bad('A bracket is missing'); } return n; }
    if (s[i] === '(') { i++; const items: Term[] = []; while (!has(')')) { if (i >= s.length) bad('The file ends too early'); items.push(term(d + 1)); } if (!items.length) return iri(RDF + 'nil'); const ns = items.map(fresh); items.forEach((x, k) => { emit(ns[k], iri(RDF + 'first'), x); emit(ns[k], iri(RDF + 'rest'), ns[k + 1] ?? iri(RDF + 'nil')); }); return ns[0]; }
    if (s[i] === '{') { i++; const at = triples.length, was = g; g = undefined; block(d + 1); g = was; const inner = triples.splice(at); return { t: 'f', v: `{ ${inner.map(x => `${show(x.s, prefix)} ${show(x.p, prefix)} ${show(x.o, prefix)}`).join(' . ')} }` }; }
    return bad('This part cannot be read');
  };
  const list = (a: Term, d: number) => { for (;;) { gap(); while (s[i] === ';') { i++; gap(); } if (i >= s.length || s[i] === '.' || s[i] === ']' || s[i] === '}' || s.startsWith('|}', i)) return; let flip = false; if (take(/<=(?!\S*>)/y)) { do emit(a, iri('http://www.w3.org/2000/10/swap/log#implies'), term(d), true); while (has(',')); continue; } if (take(/is(?=\s)/y)) flip = true; else take(/has(?=\s)/y); const p = term(d, true); if (flip) { gap(); take(/of(?=\s)/y); } do { const o = term(d); emit(a, p, o, flip); if (has('~')) one(d, false); while (has('{|')) { const n = fresh(); emit(n, iri(RDF + 'reifies'), { t: 'f', v: `« ${show(a, prefix)} ${show(p, prefix)} ${show(o, prefix)} »` }); list(n, d + 1); if (!has('|}')) bad('A bracket is missing'); } } while (has(',')); } };
  const block = (d: number) => { for (;;) { gap(); if (i >= s.length) bad('The file ends too early'); if (s[i] === '}') { i++; return; } if (directive()) continue; list(term(d), d); if (!has('.')) { gap(); if (s[i] !== '}') bad('A full stop is missing'); } } };
  const directive = () => { let m = take(/@?prefix(?=\s)/iy); if (m) { gap(); const n = take(/([^\s:<]*):/y); gap(); const u = take(IRI); if (!n || !u) bad('A prefix is not explained'); prefix.set(n![1], abs(uni(u![1]), base)); has('.'); return true; } m = take(/@?base(?=\s)/iy); if (m) { gap(); const u = take(IRI); if (!u) bad('An address is missing'); base = abs(uni(u![1]), base); has('.'); return true; } if (take(/@(forAll|forSome|keywords)[^.\n]*\./y)) return true; return !!take(/@?version\s+["'][\d.\w-]+["']\s*\.?/iy); };
  for (;;) {
    gap(); if (i >= s.length) break; if (directive()) continue; if (!n3 && s[i] === '{') { i++; block(0); has('.'); continue; }
    take(/graph(?=[\s<])/iy); const a = term(0); gap(); if (!n3 && s[i] === '{') { i++; g = a; block(0); g = undefined; has('.'); continue; }
    list(a, 0); gap(); if (s[i] !== '.') bad('A full stop is missing'); i++;
  }
  return { triples, prefix };
}
/** One statement per line; the fourth term, when there is one, is the graph. */
export function lines(s: string): Graph {
  const triples: Graph['triples'] = [], T = /\s*(?:<([^<>\s]*)>|_:([^\s<>"]+)|"((?:[^"\\]|\\[^])*)"(?:@([a-zA-Z\d-]+)|\^\^<([^<>\s]*)>)?|(<<[^]*?>>))/y; let n = 0;
  for (const l of s.replace(/^\ufeff/, '').split(/\r?\n/)) { n++; if (!l.trim() || /^\s*#/.test(l) || /^\s*version\s/i.test(l)) continue; const t: Term[] = []; T.lastIndex = 0; for (let m; t.length < 4 && (m = T.exec(l));) t.push(m[1] !== undefined ? iri(uni(m[1])) : m[2] !== undefined ? { t: 'b', v: '_:' + m[2].replace(/\.$/, '') } : m[3] !== undefined ? { t: 'l', v: uni(m[3]), lang: m[4], dt: m[5] } : { t: 'f', v: m[6] }); if (t.length < 3) throw new Error(`Line ${n} is not a statement`); if (triples.length > MAX) throw new Error('This graph is too large'); triples.push({ s: t[0], p: t[1], o: t[2], g: t[3] }); }
  return { triples, prefix: new Map() };
}
export function rdfxml(root: Xml): Graph {
  const prefix = new Map<string, string>(), triples: Graph['triples'] = []; let blank = 0;
  const scan = (n: Xml, d = 0) => { for (const [k, v] of Object.entries(n.attr)) if (k.startsWith('xmlns:') && !prefix.has(k.slice(6))) prefix.set(k.slice(6), v); else if (k === 'xmlns' && !prefix.has('')) prefix.set('', v); if (d < 400) for (const k of n.nodes) scan(k, d + 1); }; scan(root);
  const name = (t: string, attr = false) => { const c = t.indexOf(':'); if (c < 0) return attr ? '' : (prefix.get('') ?? '') + t; return (prefix.get(t.slice(0, c)) ?? t.slice(0, c) + ':') + t.slice(c + 1); }, emit = (s: Term, p: string, o: Term) => { triples.push({ s, p: iri(p), o }); };
  const a = (n: Xml, k: string) => n.attr['rdf:' + k], fresh = (v?: string): Term => ({ t: 'b', v: '_:' + (v ?? ++blank) });
  const node = (n: Xml, base: string, lang: string, d: number): Term => {
    if (d > 400) throw new Error('Too many levels'); base = n.attr['xml:base'] ?? base; lang = n.attr['xml:lang'] ?? lang; const id = a(n, 'ID'), s = a(n, 'about') !== undefined ? iri(abs(a(n, 'about'), base) || base) : id ? iri(abs('#' + id, base)) : fresh(a(n, 'nodeID'));
    if (!n.is('Description')) emit(s, RDF + 'type', iri(name(n.tag))); for (const [k, v] of Object.entries(n.attr)) if (!/^(rdf:(about|ID|nodeID|datatype|resource)|xml(ns)?(:.*)?)$/.test(k)) { const p = name(k, true); if (p) emit(s, p, k === 'rdf:type' ? iri(abs(v, base)) : { t: 'l', v, lang: lang || undefined }); }
    let li = 0; for (const k of n.nodes) prop(s, k, base, lang, d + 1, () => ++li); return s;
  };
  const prop = (s: Term, k: Xml, base: string, lang: string, d: number, li: () => number) => {
    if (triples.length > MAX) throw new Error('This graph is too large'); base = k.attr['xml:base'] ?? base; lang = k.attr['xml:lang'] ?? lang; const p = k.tag === 'rdf:li' ? `${RDF}_${li()}` : name(k.tag), how = a(k, 'parseType'), res = a(k, 'resource');
    if (how === 'Resource') { const o = fresh(); emit(s, p, o); let m = 0; for (const x of k.nodes) prop(o, x, base, lang, d + 1, () => ++m); return; }
    if (how === 'Collection') { const ns = k.nodes.map(() => fresh()); emit(s, p, ns[0] ?? iri(RDF + 'nil')); k.nodes.forEach((x, i) => { emit(ns[i], RDF + 'first', node(x, base, lang, d + 1)); emit(ns[i], RDF + 'rest', ns[i + 1] ?? iri(RDF + 'nil')); }); return; }
    if (res !== undefined) return emit(s, p, iri(abs(res, base) || base)); if (a(k, 'nodeID')) return emit(s, p, fresh(a(k, 'nodeID'))); if (how === 'Literal') return emit(s, p, { t: 'l', v: k.text.trim() });
    const kid = k.nodes[0]; if (kid) return emit(s, p, node(kid, base, lang, d + 1)); const more = Object.entries(k.attr).filter(([n]) => !/^(rdf:|xml)/.test(n)); if (more.length) { const o = fresh(); emit(s, p, o); for (const [n, v] of more) emit(o, name(n, true), { t: 'l', v }); return; } emit(s, p, { t: 'l', v: k.text, lang: a(k, 'datatype') ? undefined : lang || undefined, dt: a(k, 'datatype') });
  };
  const base = root.attr['xml:base'] ?? ''; if (root.is('RDF')) for (const k of root.nodes) node(k, base, root.attr['xml:lang'] ?? '', 0); else node(root, base, '', 0); return { triples, prefix };
}
export function trix(root: Xml): Graph {
  const triples: Graph['triples'] = [], term = (n: Xml): Term => n.is('uri') ? iri(n.text.trim()) : n.is('id') ? { t: 'b', v: '_:' + n.text.trim() } : { t: 'l', v: n.text, lang: n.attr['xml:lang'], dt: n.attr.datatype };
  for (const g of root.of('graph')) { const u = g.one('uri') ?? g.one('id'), gt = u && term(u); for (const t of g.of('triple')) { const k = t.nodes.map(term); if (k.length === 3) triples.push({ s: k[0], p: k[1], o: k[2], g: gt }); } } return { triples, prefix: new Map() };
}

/* Showing it */
/** Files that spell every address in full get short names for the places they keep coming back to. */
export function name(g: Graph): Graph {
  const n = new Map<string, number>(), known = [...g.prefix.values()].filter(Boolean), used = new Set([...g.prefix.keys(), ...Object.values(KNOWN)]); for (const t of g.triples) for (const x of [t.s, t.p, t.o, t.g]) if (x?.t === 'i') { const c = Math.max(x.v.lastIndexOf('#'), x.v.lastIndexOf('/')) + 1, u = x.v.slice(0, c); if (c > 8 && c < x.v.length && !KNOWN[u]) n.set(u, (n.get(u) ?? 0) + 1); }
  for (const [u, c] of [...n].sort((a, b) => b[1] - a[1]).slice(0, 40)) { if (c < 3 || known.some(k => u.startsWith(k))) continue; const base = u.replace(/^\w+:\/\/(www\.)?/, '').replace(/[/#]+$/, '').split('/').pop()!.replace(/\.\w+$/, '').replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/^[\d-]+|-+$/g, '').slice(0, 24) || 'ns'; let k = base; for (let i = 2; used.has(k); i++) k = base + i; used.add(k); g.prefix.set(k, u); }
  return g;
}
export function short(u: string, prefix: Map<string, string>): string {
  if (u === RDF + 'type') return 'type'; let best = '', name: string | undefined; for (const [n, p] of prefix) if (p && u.startsWith(p) && p.length > best.length) { best = p; name = n; } const c = Math.max(u.lastIndexOf('#'), u.lastIndexOf('/')) + 1; if (name === undefined) { const k = KNOWN[u.slice(0, c)]; if (k) { best = u.slice(0, c); name = k; } }
  const rest = u.slice(best.length); return name === undefined || /\/./.test(rest) || !rest ? u : name ? `${name}:${rest}` : rest;
}
export const show = (t: Term, prefix: Map<string, string>): string => t.t === 'i' ? short(t.v, prefix) : t.t === 'l' ? t.lang ? `${t.v} (${t.lang})` : t.v : t.v;
const lit = (t: Term): Json => t.dt?.startsWith(XSD) ? /^(integer|int|long|short|byte|decimal|double|float|(non)?(Negative|Positive)Integer|unsigned\w+)$/i.test(t.dt.slice(XSD.length)) ? num(t.v.replace(/^\+/, '')) : t.dt.endsWith('#boolean') ? t.v === 'true' || t.v === '1' : t.v : t.v;

/** Everything said about one thing, together. Nameless things are written where they are used. */
export function tree(g: Graph): Json {
  const by = new Map<string, Map<string, Map<string, Term[]>>>(), uses = new Map<string, number>(), key = (t: Term) => t.t + t.v, kinds = new Map<string, Term>();
  for (const { s, p, o, g: c } of g.triples) { const gk = c ? show(c, g.prefix) : ''; let m = by.get(gk); if (!m) by.set(gk, m = new Map()); const k = key(s); kinds.set(k, s); let q = m.get(k); if (!q) m.set(k, q = new Map()); const pk = short(p.v, g.prefix), l = q.get(pk); if (!l) q.set(pk, [o]); else if (l.length > 64 || !l.some(x => x.t === o.t && x.v === o.v && x.lang === o.lang)) l.push(o); else continue; if (o.t === 'b') uses.set(o.v, (uses.get(o.v) ?? 0) + 1); }
  const FIRST = short(RDF + 'first', g.prefix), REST = short(RDF + 'rest', g.prefix), out: Obj = {};
  for (const [gk, m] of by) {
    const done = new Set<string>(); let deep = 0;
    const value = (t: Term): Json => { if (t.t === 'l') return lit(t); if (t.t !== 'b') return show(t, g.prefix); const q = m.get('b' + t.v); if (!q || uses.get(t.v)! > 1 || deep > 200 || done.has('b' + t.v)) return t.v; if (q.has(FIRST)) { const a: Json[] = []; let n: string | undefined = t.v; while (n && a.length < 1e5) { const l = m.get('b' + n); if (!l?.has(FIRST) || done.has('b' + n)) break; done.add('b' + n); deep++; a.push(value(l.get(FIRST)![0])); deep--; const r: Term | undefined = l.get(REST)?.[0]; n = r?.t === 'b' ? r.v : undefined; } return a; } deep++; const r = about('b' + t.v, q); deep--; return r; };
    const about = (k: string, q: Map<string, Term[]>): Obj => { done.add(k); const o: Obj = {}; for (const [p, l] of [...q].sort((a, b) => +(b[0] === 'type') - +(a[0] === 'type'))) { const langs = new Set(l.map(t => t.lang)); if (l.length > 1 && !langs.has(undefined) && langs.size === l.length) { const x: Obj = {}; for (const t of l) put(x, t.lang!, t.v); put(o, p, x); } else put(o, p, l.length === 1 ? value(l[0]) : l.map(value)); } return o; };
    const top: Obj = {}, all = [...m].sort((a, b) => +(kinds.get(a[0])!.t === 'b') - +(kinds.get(b[0])!.t === 'b')); for (const [k, q] of all) if (kinds.get(k)!.t !== 'b' || uses.get(kinds.get(k)!.v) !== 1) { if (!done.has(k)) put(top, show(kinds.get(k)!, g.prefix), about(k, q)); } for (const [k, q] of all) if (!done.has(k)) put(top, show(kinds.get(k)!, g.prefix), about(k, q));
    if (by.size === 1 && !gk) return top; put(out, gk || 'Default graph', top);
  }
  return out;
}
export const rows = (g: Graph): Cell[][] => { const q = g.triples.some(t => t.g), s = (t: Term) => show(t, g.prefix); return [['Subject', 'Relation', 'Object', ...q ? ['Graph'] : []], ...g.triples.slice(0, 1e6).map(t => [s(t.s), s(t.p), s(t.o), ...q ? [t.g ? s(t.g) : ''] : []])]; };
export const things = (g: Graph) => new Set(g.triples.filter(t => t.s.t === 'i').map(t => t.s.v)).size;

const BLANK = '\u00a0';   // nothing to say, rather than the word empty on every line
/** Classes under their parents, the way an ontology is browsed. */
export function ontology(g: Graph): { tree: Json; classes: number; title: string } | null {
  const OWL = 'http://www.w3.org/2002/07/owl#', RS = 'http://www.w3.org/2000/01/rdf-schema#', kind = new Map<string, Set<string>>(), label = new Map<string, string>(), other = new Map<string, string>(), note = new Map<string, string>(), up = new Map<string, string[]>(), rel = new Map<string, Obj>(); let title = '';
  const S = (u: string) => short(u, g.prefix), push = (m: Map<string, string[]>, k: string, v: string) => { const l = m.get(k); if (l) { if (!l.includes(v)) l.push(v); } else m.set(k, [v]); }, best = (m: Map<string, string>, t: { s: Term; o: Term }) => { if (!m.has(t.s.v) || t.o.lang === 'en') m.set(t.s.v, t.o.v.replace(/\s+/g, ' ').trim()); };
  for (const t of g.triples) { const p = t.p.v; if (p === RDF + 'type' && t.o.t === 'i') { let k = kind.get(t.s.v); if (!k) kind.set(t.s.v, k = new Set()); k.add(t.o.v); } else if (p === RS + 'label' || p.endsWith('core#prefLabel')) best(!t.o.lang || /^en/i.test(t.o.lang) ? label : other, t); else if (p === RS + 'comment' || p.endsWith('core#definition') || p.endsWith('IAO_0000115')) best(note, t); else if ((p === RS + 'subClassOf' || p === RS + 'subPropertyOf' || p.endsWith('core#broader')) && t.o.t === 'i') push(up, t.s.v, t.o.v); }
  const is = (u: string, ...k: string[]) => k.some(x => kind.get(u)?.has(x)), all = [...new Set([...kind.keys(), ...up.keys(), ...[...up.values()].flat()])].filter(u => !u.startsWith('_:') && !u.startsWith(OWL) && !u.startsWith(XSD)), classes = all.filter(u => is(u, OWL + 'Class', RS + 'Class') || up.has(u) && !is(u, OWL + 'ObjectProperty', OWL + 'DatatypeProperty', OWL + 'AnnotationProperty', RDF + 'Property')), concepts = all.filter(u => is(u, 'http://www.w3.org/2004/02/skos/core#Concept'));
  if (classes.length + concepts.length < 2) return null; const nm = (u: string) => { const s = S(u), tail = s.replace(/^.*[:#/]/, ''), l = label.get(u) ?? (/\d{3}/.test(tail) ? other.get(u) : undefined); return l && l.replace(/[\s_-]/g, '').toLowerCase() !== tail.replace(/[\s_-]/g, '').toLowerCase() ? l : tail || s; };
  const nest = (set: string[], leaf = (u: string): Json => note.get(u) || BLANK): Obj => { const kids = new Map<string, string[]>(), has = new Set(set), tops: string[] = []; for (const u of set) { const ps = (up.get(u) ?? []).filter(p => has.has(p) && p !== u); if (!ps.length) tops.push(u); for (const p of ps) push(kids, p, u); } let cost = 0; const go = (l: string[], path: Set<string>): Obj => { const o: Obj = {}; for (const u of l.sort((a, b) => nm(a).localeCompare(nm(b)))) { if (path.has(u) || ++cost > 2e5) continue; const k = kids.get(u); let n = nm(u); if (Object.hasOwn(o, n)) n = S(u); path.add(u); put(o, n, k ? go(k, path) : leaf(u)); path.delete(u); } return o; }; const seen = go(tops, new Set()); return Object.keys(seen).length || !set.length ? seen : go(set.slice(), new Set(set.slice(0, 0))); };
  for (const t of g.triples) { const k = ({ [RS + 'domain']: 'from', [RS + 'range']: 'to', [OWL + 'inverseOf']: 'opposite' } as Record<string, string>)[t.p.v]; if (k && t.o.t === 'i') { let o = rel.get(t.s.v); if (!o) rel.set(t.s.v, o = {}); o[k] = nm(t.o.v); } if (t.p.v === RDF + 'type' && t.o.v === OWL + 'Ontology') title = t.s.v; }
  const props = (...k: string[]) => all.filter(u => is(u, ...k)).sort((a, b) => nm(a).localeCompare(nm(b))), table = (l: string[]): Json => { const o: Obj = {}; for (const u of l) put(o, Object.hasOwn(o, nm(u)) ? S(u) : nm(u), Object.keys(rel.get(u) ?? {}).length ? { ...rel.get(u), ...note.get(u) ? { note: note.get(u)! } : {} } : note.get(u) || BLANK); return o; };
  const out: Obj = {}, set = (k: string, v: Json) => { if (v && Object.keys(v).length) out[k] = v; }; set('Concepts', nest(concepts)); set('Classes', nest(classes)); set('Relations', table(props(OWL + 'ObjectProperty', RDF + 'Property').filter(u => !is(u, OWL + 'DatatypeProperty')))); set('Values', table(props(OWL + 'DatatypeProperty')));
  const cs = new Set(classes), ind: Obj = {}; for (const u of all) { const k = [...kind.get(u) ?? []].filter(x => cs.has(x)); if (k.length && !cs.has(u)) put(ind, nm(u), k.map(nm).join(', ')); } set('Individuals', ind);
  return { tree: out, classes: classes.length + concepts.length, title };
}

/** SHACL: for every shape, what each property has to be. */
export function shapes(g: Graph): Cell[][] {
  const SH = 'http://www.w3.org/ns/shacl#', by = new Map<string, Graph['triples']>(); for (const t of g.triples) { const l = by.get(t.s.v); if (l) l.push(t); else by.set(t.s.v, [t]); }
  const get = (s: string, p: string) => (by.get(s) ?? []).filter(t => t.p.v === SH + p).map(t => t.o), S = (t: Term) => show(t, g.prefix), list = (t: Term): string[] => { const o: string[] = []; let n: string | undefined = t.v; for (let i = 0; n && i < 5000; i++) { const l: Graph['triples'] = by.get(n) ?? [], f = l.find(x => x.p.v === RDF + 'first'); if (!f) break; o.push(f.o.t === 'b' ? is(f.o.v) : S(f.o)); const r = l.find(x => x.p.v === RDF + 'rest'); n = r?.o.t === 'b' ? r.o.v : undefined; } return o; };
  const is = (s: string, d = 0): string => { const o: string[] = []; if (d > 8) return ''; for (const k of ['class', 'datatype', 'node', 'hasValue']) for (const t of get(s, k)) o.push(k === 'node' && t.t === 'b' ? is(t.v, d + 1) : S(t).replace(/^xsd:/, '')); for (const t of get(s, 'nodeKind')) o.push(({ IRI: 'address', Literal: 'text', BlankNode: 'nameless', BlankNodeOrIRI: 'thing', IRIOrLiteral: 'address or text', BlankNodeOrLiteral: 'nameless or text' } as Record<string, string>)[t.v.slice(SH.length)] ?? S(t)); for (const t of get(s, 'in')) o.push('one of ' + list(t).join(', ')); for (const t of get(s, 'or')) o.push(list(t).filter(Boolean).join(' or ')); return [...new Set(o.filter(Boolean))].join(', '); };
  const rule = (s: string) => { const o: string[] = []; for (const [k, w] of [['pattern', 'matches'], ['minLength', 'at least this long:'], ['maxLength', 'at most this long:'], ['minInclusive', 'from'], ['maxInclusive', 'up to'], ['minExclusive', 'more than'], ['maxExclusive', 'less than']]) for (const t of get(s, k)) o.push(`${w} ${t.v}`); if (get(s, 'uniqueLang').some(t => t.v === 'true')) o.push('once per language'); return o.join(', '); };
  const path = (t: Term): string => { if (t.t !== 'b') return S(t); const l = list(t); if (l.length) return l.join(' / '); const v = get(t.v, 'inversePath')[0]; return v ? '^' + path(v) : get(t.v, 'alternativePath').flatMap(list).join(' | '); }, out: Cell[][] = [['Shape', 'About', 'Property', 'Kind', 'How many', 'Rule', 'Message']], used = new Set<string>();
  const tail = (t: Term) => t.t === 'i' && /\/./.test(S(t)) ? S(t).replace(/^.*[#/](?=.)/, '') : S(t).replace(/^[\w-]+:(?=[\w-]+:)/, ''), row = (name: string, about: string, p: string) => { used.add(p); const a = get(p, 'minCount')[0]?.v ?? '0', b = get(p, 'maxCount')[0]?.v, msg = get(p, 'message')[0]?.v ?? get(p, 'description')[0]?.v ?? get(p, 'name')[0]?.v ?? ''; out.push([name, about, get(p, 'path').map(path).join(', '), is(p), a === '0' ? b ? b === '1' ? 'optional' : `up to ${b}` : 'any number' : a === b ? a === '1' ? 'exactly 1' : `exactly ${a}` : b ? `${a} to ${b}` : `at least ${a}`, rule(p), msg.replace(/\s+/g, ' ')]); };
  const cls = 'http://www.w3.org/2000/01/rdf-schema#Class'; for (const [s, l] of by) { const ps = get(s, 'property'), node = l.some(t => t.p.v === RDF + 'type' && t.o.v === SH + 'NodeShape'); if (!ps.length && !node) continue; const about = [...['targetClass', 'targetNode', 'targetSubjectsOf', 'targetObjectsOf'].flatMap(k => get(s, k)).map(S), ...l.some(t => t.p.v === RDF + 'type' && t.o.v === cls) ? [S(l[0].s)] : []].join(', '), n = tail(l[0].s); if (!ps.length) out.push([n, about, '', is(s), '', rule(s), get(s, 'message')[0]?.v ?? '']); for (const p of ps) row(n, about, p.v); }
  return [out[0], ...out.slice(1).filter(r => r[2]), ...out.slice(1).filter(r => !r[2])];
}

/** OBO: stanzas of tags, with terms under the terms they are a kind of. */
export function obo(s: string): { tree: Json; terms: number; name: string } {
  if (!/^\s*format-version:/m.test(s.slice(0, 4000)) && !/^\[Term\]/m.test(s)) throw new Error('This is not an OBO ontology'); type T = { id: string; name: string; def: string; up: string[]; old: boolean; kind: string }; const all = new Map<string, T>(); let t: T | null = null, name = '', kind = '';
  for (const l of s.split(/\r?\n/)) { const h = /^\[(\w+)\]/.exec(l); if (h) { kind = h[1]; t = null; continue; } const m = /^([\w-]+):\s*(.*)$/.exec(l); if (!m) continue; const v = m[2]; if (!kind) { if (m[1] === 'ontology') name = v; continue; } if (m[1] === 'id') { const id = v.replace(/\s.*$/, ''); all.set(id, t = { id, name: id, def: '', up: [], old: false, kind }); } else if (t) { if (m[1] === 'name') t.name = v.replace(/\s*(?<!\\)\{.*$/, ''); else if (m[1] === 'def') t.def = /^"((?:[^"\\]|\\.)*)"/.exec(v)?.[1].replace(/\\(.)/g, '$1') ?? v; else if (m[1] === 'is_a') t.up.push(v.split(/[\s!{]/)[0]); else if (m[1] === 'is_obsolete') t.old = v.startsWith('true'); } }
  const live = [...all.values()].filter(x => !x.old), make = (k: string): Obj => { const set = live.filter(x => x.kind === k), kids = new Map<string, T[]>(), tops: T[] = []; for (const x of set) { const ps = x.up.filter(p => all.has(p) && p !== x.id); if (!ps.length) tops.push(x); for (const p of ps) { const l = kids.get(p); if (l) l.push(x); else kids.set(p, [x]); } } let cost = 0; const go = (l: T[], path: Set<string>): Obj => { const o: Obj = {}; for (const x of l.sort((a, b) => a.name.localeCompare(b.name))) { if (path.has(x.id) || ++cost > 3e5) continue; path.add(x.id); const c = kids.get(x.id); put(o, Object.hasOwn(o, x.name) ? `${x.name} (${x.id})` : x.name, c ? go(c, path) : x.def || x.id); path.delete(x.id); } return o; }; return go(tops, new Set()); };
  const terms = make('Term'), rel = make('Typedef'), out: Obj = Object.keys(rel).length ? { Terms: terms, Relations: rel } : terms; if (!live.length) throw new Error('There are no terms here'); return { tree: out, terms: live.filter(x => x.kind === 'Term').length, name };
}
/** The XML spelling of OWL, turned into the few statements the class tree needs. */
export function owx(root: Xml): Graph {
  const prefix = new Map<string, string>(), triples: Graph['triples'] = [], base = root.attr['xml:base'] ?? root.attr.ontologyIRI ?? '', OWL = 'http://www.w3.org/2002/07/owl#', RS = 'http://www.w3.org/2000/01/rdf-schema#'; for (const p of root.of('Prefix')) prefix.set(p.attr.name ?? '', p.attr.IRI ?? '');
  const ref = (n?: Xml): Term | null => { if (!n) return null; const u = n.attr.IRI ?? (n.tag === 'IRI' ? n.text.trim() : undefined); if (u !== undefined) return iri(u[0] === '#' ? base + u : abs(u, base)); const q = n.attr.abbreviatedIRI; if (q) { const c = q.indexOf(':'); return iri((prefix.get(q.slice(0, c)) ?? q.slice(0, c + 1)) + q.slice(c + 1)); } return n.is('Literal') ? { t: 'l', v: n.text, lang: n.attr['xml:lang'] } : null; }, emit = (s: Term | null, p: string, o: Term | null) => { if (s && o) triples.push({ s, p: iri(p), o }); };
  const TYPE: Record<string, string> = { Class: 'Class', ObjectProperty: 'ObjectProperty', DataProperty: 'DatatypeProperty', NamedIndividual: 'NamedIndividual', AnnotationProperty: 'AnnotationProperty' }, REL: Record<string, string> = { SubClassOf: RS + 'subClassOf', SubObjectPropertyOf: RS + 'subPropertyOf', SubDataPropertyOf: RS + 'subPropertyOf', ObjectPropertyDomain: RS + 'domain', DataPropertyDomain: RS + 'domain', ObjectPropertyRange: RS + 'range', DataPropertyRange: RS + 'range', InverseObjectProperties: OWL + 'inverseOf' };
  for (const n of root.nodes) { const k = n.nodes; if (n.is('Declaration')) { if (k[0] && TYPE[k[0].tag]) emit(ref(k[0]), RDF + 'type', iri(OWL + TYPE[k[0].tag])); } else if (n.is('ClassAssertion')) emit(ref(k[1]), RDF + 'type', ref(k[0])); else if (n.is('AnnotationAssertion')) emit(ref(k[1]), ref(k[0])?.v ?? RS + 'comment', ref(k[2])); else if (REL[n.tag]) emit(ref(k[0]), REL[n.tag], ref(k[1])); }
  return { triples, prefix };
}
