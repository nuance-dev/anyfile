import type { Json, View } from '../../core/types.ts';
import { esc, Xml } from '../../core/bytes.ts';
import { num, put, type Obj } from './json.ts';

/** Names declared in the file itself, filled in once each and never in a chain long enough to hurt. */
export function entities(s: string): string {
  const head = /<!DOCTYPE[^>[]*\[([\s\S]*?)\]\s*>/i.exec(s.slice(0, 200000)); if (!head) return s; const e = new Map<string, string>(); for (const m of head[1].matchAll(/<!ENTITY\s+([\w.:-]+)\s+(?:"([^"]*)"|'([^']*)')\s*>/g)) if ((m[2] ?? m[3]).length < 4000) e.set(m[1], m[2] ?? m[3]); if (!e.size) return s;
  let left = 2e7; const at = head.index + head[0].length; return s.slice(0, at) + s.slice(at).replace(/&([\w.:-]+);/g, (m, n) => { const v = e.get(n); return v === undefined || (left -= v.length) < 0 ? m : v; });
}
export function parse(s: string): Xml { s = s.replace(/^\ufeff/, ''); const r = Xml.parse(entities(s)), n = r.nodes[0]; if (!n || !/^\s*</.test(s)) throw new Error('This is not XML'); if (/^html$/i.test(n.tag)) throw new Error('This is a web page'); return n; }

const tidy = (t: string) => t.replace(/\s+/g, ' ').trim(), own = (n: Xml) => n.kids.filter((k): k is string => typeof k === 'string').join('');
const val = (t: string): Json => /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(t) && String(Number(t)) === t ? num(t) : t;
/** Elements and attributes as one structure: what repeats becomes a list, what holds only text becomes that text. */
export function tree(n: Xml, d = 0): Json {
  const o: Obj = {}, t = own(n), kids = n.nodes; if (d > 1500) return '…'; for (const [k, v] of Object.entries(n.attr)) if (!/^xmlns(:|$)|^xsi:schemaLocation$/.test(k)) put(o, k, val(v)); const bare = !Object.keys(o).length;
  if (!kids.length && bare) return val(/\n/.test(t) ? t.replace(/^\s*\n|\s+$/g, '') : t.trim()); const by = new Map<string, Xml[]>(); for (const k of kids) { const l = by.get(k.tag); if (l) l.push(k); else by.set(k.tag, [k]); }
  for (const [k, l] of by) put(o, Object.hasOwn(o, k) ? `<${k}>` : k, l.length === 1 ? tree(l[0], d + 1) : l.map(x => tree(x, d + 1))); if (t.trim()) put(o, Object.hasOwn(o, 'text') ? '(text)' : 'text', val(kids.length ? tidy(t) : t.trim())); return o;
}
/** Is this prose with tags in it, rather than records? Then only the source shows the order of things. */
export function mixed(n: Xml): boolean { let all = 0, mix = 0; const st = [n]; for (let x; (x = st.pop()) && all < 20000;) { const k = x.nodes; if (k.length) { all++; if (own(x).trim()) mix++; st.push(...k.slice(0, 5000)); } } return mix > 0 && mix / all > .12; }
/** Everything on one line is unreadable, so such files are broken at their tags. */
export function pretty(s: string): string {
  if (s.length > 8e6 || s.length < 200 || s.slice(0, 20000).split('\n').length > Math.max(2, Math.min(s.length, 20000) / 1500)) return s; const out: string[] = []; let d = 0, was: 'open' | 'text' | 'tag' = 'tag', leaf = false; const line = () => { if (out.length) out.push('\n' + '  '.repeat(Math.min(d, 60))); };
  for (const m of s.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/[^>]*>|<[^>]*>|[^<]+/g)) { const t = m[0]; if (t[0] !== '<' || t.startsWith('<![CDATA')) { if (t.trim()) { out.push(t); was = 'text'; } continue; } if (t[1] === '/') { d = Math.max(0, d - 1); if (!leaf && was === 'tag') line(); out.push(t); was = 'tag'; leaf = false; continue; } if (was !== 'text') line(); out.push(t); leaf = !/^<[!?]|\/>$/.test(t); was = leaf ? 'open' : 'tag'; if (leaf) d++; }
  return out.join('').trim();
}

/* Schemas, set as a reference page */
type Row = { d: number; name: string; attr?: boolean; type?: string; many?: string; note?: string };
interface Part { kind: string; name: string; id?: string; note?: string; base?: string; rows: Row[]; list?: [string, string][] }
const CSS = `h2{margin-top:2.4em;margin-bottom:.3em}h2 small{font-weight:400;font-size:.62em;opacity:.55;margin-left:.7em}table{width:100%;border-collapse:collapse;font-size:.86em;margin:.9em 0 1.4em}td{text-align:left;vertical-align:top;padding:.5em 1.4em .5em 0;border-bottom:1px solid var(--line,rgba(128,128,128,.2))}td:first-child{white-space:nowrap;font-family:var(--mono,ui-monospace,monospace);font-size:.94em}td:nth-child(2){font-family:var(--mono,ui-monospace,monospace);font-size:.94em;min-width:11em;overflow-wrap:anywhere}td:nth-child(3):not(.o),td:nth-child(4){min-width:14em}.o{opacity:.6;white-space:nowrap}.b{opacity:.7}code{font-family:var(--mono,ui-monospace,monospace);font-size:.92em}.lead{opacity:.7;overflow-wrap:anywhere}`;
const para = (t = '') => esc(tidy(t)).replace(/https?:\/\/[^\s&<>]*[^\s&<>.,)]/g, u => `<a href="${u}">${u}</a>`);
function page(title: string, lead: string, parts: Part[]): View {
  const ids = new Map<string, string>(); for (const p of parts) if (p.id && !ids.has(p.id)) ids.set(p.id, 's' + ids.size); const link = (t = '') => t.split(/([\w:.-]+)/).map(w => { const i = ids.get(w) ?? ids.get(w.slice(w.indexOf(':') + 1)); return i && w ? `<a href="#${i}">${esc(w)}</a>` : esc(w); }).join(''), seen = new Set<string>();
  const html = parts.map(p => { let id = p.id ? ids.get(p.id)! : ''; if (seen.has(id)) id = ''; seen.add(id); const cols = [p.rows.some(r => r.type), p.rows.some(r => r.many), p.rows.some(r => r.note)]; return `<h2${id ? ` id="${id}"` : ''}>${esc(p.name)} <small>${esc(p.kind)}</small></h2>${p.note?.trim() ? `<p>${para(p.note)}</p>` : ''}${p.base ? `<p class="b">${link(p.base)}</p>` : ''}${p.rows.length ? `<table>${p.rows.map(r => `<tr><td style="padding-left:${Math.min(r.d, 12) * 1.3}em">${r.attr ? '<span class="o">@</span>' : ''}${link(r.name)}</td>${cols[0] ? `<td>${link(r.type)}</td>` : ''}${cols[1] ? `<td class="o">${esc(r.many)}</td>` : ''}${cols[2] ? `<td>${para(r.note)}</td>` : ''}</tr>`).join('')}</table>` : ''}${p.list?.length ? `<table>${p.list.map(([a, b]) => `<tr><td>${esc(a)}</td><td style="font-family:inherit">${para(b)}</td></tr>`).join('')}</table>` : ''}`; }).join('');
  return { kind: 'doc', html: `<h1>${esc(title)}</h1>${lead ? `<p class="lead">${esc(lead)}</p>` : ''}${html}`, css: CSS };
}
const times = (lo: string | undefined, hi: string | undefined) => { const a = lo ?? '1', b = hi ?? '1'; return a === '1' && b === '1' ? '' : a === '0' && b === '1' ? 'optional' : a === '0' && b === 'unbounded' ? 'any number' : b === 'unbounded' ? a === '1' ? 'one or more' : `${a} or more` : a === b ? `${a} times` : `${a} to ${b}`; };

export function xsd(x: Xml, name: string): { view: View; count: number } {
  if (!x.is('schema')) throw new Error('This is not an XML Schema'); const doc = (n: Xml) => n.of('annotation').flatMap(a => a.of('documentation')).map(d => d.text).join(' ');
  const facets = (n: Xml): string => { const r = n.is('restriction') ? n : n.one('simpleType')?.one('restriction') ?? n.one('restriction'); if (!r) return ''; const e = r.of('enumeration').map(v => v.attr.value), f = r.nodes.filter(k => !k.is('enumeration') && k.attr.value !== undefined).map(k => `${k.tag.replace(/^.*:/, '').replace(/([A-Z])/g, ' $1').toLowerCase()} ${k.attr.value}`); return [e.length ? 'One of: ' + e.join(', ') : '', f.join(', ')].filter(Boolean).join('. '); };
  const plain = (t: string) => t.replace(/(^|[\s])xsd?:/g, '$1'), type = (n: Xml): string => plain(kind(n)), kind = (n: Xml): string => { if (n.attr.type) return n.attr.type; const s = n.one('simpleType'); if (s) return s.one('restriction')?.attr.base ?? (s.one('list') ? `list of ${s.one('list')!.attr.itemType ?? ''}` : s.one('union')?.attr.memberTypes?.split(/\s+/).join(' or ') ?? ''); return ''; };
  const rows = (n: Xml, d: number, out: Row[]): Row[] => {
    if (d > 30 || out.length > 5000) return out;
    for (const k of n.nodes) {
      const m = times(k.attr.minOccurs, k.attr.maxOccurs), join = (a: string, b: string) => [a.trim(), b].filter(Boolean).join(' ');
      if (k.is('element')) { out.push({ d, name: k.attr.name ?? k.attr.ref ?? '', type: type(k), many: m, note: join(doc(k), facets(k)) }); const c = k.one('complexType'); if (c) rows(c, d + 1, out); }
      else if (k.is('attribute')) out.push({ d, attr: true, name: k.attr.name ?? k.attr.ref ?? '', type: type(k), many: k.attr.use === 'required' ? 'required' : k.attr.use === 'prohibited' ? 'not allowed' : 'optional', note: join(join(doc(k), facets(k)), k.attr.default ? `Default: ${k.attr.default}` : k.attr.fixed ? `Always: ${k.attr.fixed}` : '') });
      else if (k.is('group') || k.is('attributeGroup')) out.push({ d, name: k.attr.ref ?? '', type: 'group', many: m, note: doc(k) }); else if (k.is('any') || k.is('anyAttribute')) out.push({ d, attr: k.is('anyAttribute'), name: 'anything', many: m, note: doc(k) });
      else if (k.is('choice')) { const at = out.length; rows(k, d + 1, out); if (out.length > at) out.splice(at, 0, { d, name: 'one of', many: m, note: doc(k) }); } else if (k.is('sequence') || k.is('all')) { const at = out.length; rows(k, m ? d + 1 : d, out); if (m && out.length > at) out.splice(at, 0, { d, name: 'these together', many: m }); } else if (!k.is('annotation') && !k.is('simpleType')) rows(k, d, out);
    } return out;
  };
  const KIND: Record<string, string> = { element: 'element', complexType: 'type', simpleType: 'value', group: 'group', attributeGroup: 'attributes', attribute: 'attribute' }, parts: Part[] = [];
  for (const k of x.nodes) { const t = k.tag.slice(k.tag.indexOf(':') + 1); if (!KIND[t] || !k.attr.name) continue; const ext = k.find('extension'), b = k.is('element') ? type(k) : k.is('simpleType') ? type(Object.assign(new Xml('x'), { kids: [k] })) : plain(ext?.attr.base ?? ''), r = k.is('simpleType') ? k.one('restriction') : null, en = r?.of('enumeration') ?? []; parts.push({ kind: KIND[t], name: k.attr.name, id: k.attr.name, note: doc(k) + (r && !en.length ? ' ' + facets(r) : ''), base: b && (k.is('complexType') ? `Everything in ${b}, and` : b), rows: k.is('simpleType') ? [] : rows(k, 0, []), list: en.map(e => [e.attr.value, doc(e)]) }); }
  if (!parts.length && !x.nodes.length) throw new Error('This schema is empty'); if (!parts.length) for (const k of x.nodes) if (k.attr.schemaLocation) parts.push({ kind: k.tag.replace(/^.*:/, ''), name: k.attr.schemaLocation, rows: [] });
  return { view: page(name.replace(/\.[^.]+$/, ''), x.attr.targetNamespace ?? tidy(doc(x)).slice(0, 400), parts), count: parts.length };
}

/** Comments and declarations in order. A ">" inside quotes does not end one. */
function* declared(s: string): Generator<[string, string | undefined, string, string]> {
  for (let i = 0; (i = s.indexOf('<!', i)) >= 0;) {
    if (s.startsWith('<!--', i)) { const e = s.indexOf('-->', i + 4); if (e < 0) return; yield ['', s.slice(i + 4, e), '', '']; i = e + 3; continue; } const k = /^(ELEMENT|ATTLIST|ENTITY|NOTATION)\s/.exec(s.slice(i + 2, i + 12)); if (!k) { i += 2; continue; }
    let e = i + 10; for (; e < s.length && s[e] !== '>'; e++) if (s[e] === '"' || s[e] === "'") { const q = s.indexOf(s[e], e + 1); if (q < 0) break; e = q; } yield ['', undefined, k[1], s.slice(i + 3 + k[1].length, e)]; i = e;
  }
}
export function dtd(s: string, name: string): { view: View; count: number } {
  const parts = new Map<string, Part>(), extra: Part = { kind: 'shorthands', name: 'Entities', rows: [] }; let note = '', count = 0; const ents = new Map<string, string>();
  const fill = (t: string) => { for (let i = 0; i < 6 && t.includes('%') && t.length < 50000; i++) t = t.replace(/%([\w.:-]+);/g, (m, n) => ents.get(n) ?? m); return t; }, get = (n: string) => { let p = parts.get(n); if (!p) parts.set(n, p = { kind: 'element', name: n, id: n, rows: [] }); return p; };
  for (const m of declared(s)) {
    if (m[1] !== undefined) { note = /^[\s=*-]*$/.test(m[1]) ? '' : m[1].replace(/^[\s=*-]+|[\s=*-]+$/g, ''); continue; } count++; const b = m[3].trim(), n0 = note; note = '';
    if (m[2] === 'ENTITY') { const e = /^(%\s+)?([\w.:-]+)\s+(?:(?:PUBLIC\s+(?:"[^"]*"|'[^']*')|SYSTEM)\s*)?("[^"]*"|'[^']*')?/.exec(b); if (e) { const v = (e[3] ?? '').slice(1, -1); if (e[1] && !ents.has(e[2]) && !/SYSTEM|PUBLIC/.test(b)) ents.set(e[2], v); extra.rows.push({ d: 0, name: (e[1] ? '%' : '&') + e[2] + ';', type: tidy(v).slice(0, 300), note: n0.length < 400 ? n0 : '' }); } continue; }
    const f = fill(b), e = /^(\([^)]*\)|[^\s(]+)\s*([\s\S]*)$/.exec(f); if (!e) continue; const names = e[1].replace(/[()\s]/g, '').split('|');
    for (const n of names.slice(0, 200)) { const p = get(n); if (m[2] === 'ELEMENT') { p.base = tidy(e[2]).replace(/#PCDATA/g, 'text').replace(/^EMPTY$/, 'empty').replace(/^ANY$/, 'anything').replace(/\s*([|,])\s*/g, (_, c) => c === ',' ? ', ' : ' | '); if (n0) p.note = n0; } else if (m[2] === 'ATTLIST') for (const a of e[2].matchAll(/([\w.:-]+)\s+(\([^)]*\)|NOTATION\s*\([^)]*\)|[A-Z]+)\s+(#REQUIRED|#IMPLIED|(?:#FIXED\s+)?(?:"[^"]*"|'[^']*'))/g)) p.rows.push({ d: 0, attr: true, name: a[1], type: a[2][0] === '(' ? tidy(a[2].slice(1, -1)).replace(/\s*\|\s*/g, ' | ') : a[2] === 'CDATA' ? 'text' : a[2].toLowerCase(), many: a[3] === '#REQUIRED' ? 'required' : 'optional', note: a[3][0] === '#' && !a[3].startsWith('#FIXED') ? '' : a[3].startsWith('#FIXED') ? 'Always: ' + a[3].slice(7).trim().slice(1, -1) : 'Default: ' + a[3].slice(1, -1) }); }
  }
  if (!count) throw new Error('This is not a document type definition'); const l = [...parts.values()]; if (extra.rows.length) l.push(extra); return { view: page(name.replace(/\.[^.]+$/, ''), '', l), count: parts.size };
}

export function rng(x: Xml, name: string): { view: View; count: number } {
  if (!/relaxng/.test(JSON.stringify(x.attr)) && !x.is('grammar') && !x.is('element')) throw new Error('This is not a RELAX NG schema'); const parts: Part[] = [], doc = (n: Xml) => n.of('documentation').map(d => d.text).join(' '), nm = (n: Xml) => n.attr.name ?? n.one('name')?.text.trim() ?? (n.find('anyName') || n.find('nsName') ? 'anything' : n.one('choice')?.all('name').map(k => k.text.trim()).join(' or ') ?? '');
  const rows = (n: Xml, d: number, many: string, out: Row[]): Row[] => { if (d > 30 || out.length > 5000) return out; for (const k of n.nodes) {
    if (k.is('element')) { out.push({ d, name: nm(k), many, note: doc(k) }); rows(k, d + 1, '', out); } else if (k.is('attribute')) { const v = k.all('value').map(e => e.text.trim()); out.push({ d, attr: true, name: nm(k), type: v.length ? v.join(' | ') : k.find('data')?.attr.type ?? k.find('ref')?.attr.name ?? 'text', many: many || 'required', note: doc(k) }); } else if (k.is('ref') || k.is('parentRef')) out.push({ d, name: k.attr.name ?? '', many, note: doc(k) });
    else if (k.is('data') || k.is('value') || k.is('text')) out.push({ d, name: k.is('text') ? 'text' : k.is('value') ? `"${k.text.trim()}"` : k.attr.type ?? 'data', many }); else if (k.is('choice')) { const at = out.length; rows(k, d + 1, '', out); if (out.length > at) out.splice(at, 0, { d, name: 'one of', many }); } else if (!k.is('name') && !k.is('anyName') && !k.is('documentation')) rows(k, d, k.is('optional') ? 'optional' : k.is('zeroOrMore') ? 'any number' : k.is('oneOrMore') ? 'one or more' : many, out);
  } return out; };
  const walk = (g: Xml) => { for (const k of g.nodes) if (k.is('define')) parts.push({ kind: k.attr.combine ? `pattern, ${k.attr.combine}` : 'pattern', name: k.attr.name ?? '', id: k.attr.name, note: doc(k), rows: rows(k, 0, '', []) }); else if (k.is('start')) parts.unshift({ kind: 'begins with', name: 'Start', rows: rows(k, 0, '', []) }); else if (k.is('div') || k.is('include')) walk(k); };
  if (x.is('grammar')) walk(x); else parts.push({ kind: 'element', name: nm(x), rows: rows(x, 0, '', []) }); if (!parts.length) throw new Error('This schema is empty'); return { view: page(name.replace(/\.[^.]+$/, ''), x.attr.ns ?? '', parts), count: parts.length };
}

export function schematron(x: Xml, name: string): { view: View; count: number } {
  if (!x.is('schema')) throw new Error('These are not Schematron rules'); const say = (n: Xml): string => n.kids.map(k => typeof k === 'string' ? k : k.is('value-of') ? `{${k.attr.select ?? ''}}` : k.is('name') ? '{name}' : say(k)).join(''); let count = 0, html = '';
  for (const p of x.all('pattern')) { html += `<h2>${esc(p.one('title')?.text.trim() || p.attr.name || p.attr.id || 'Rules')}</h2>`; for (const q of p.of('p')) html += `<p>${para(say(q))}</p>`; for (const r of p.of('rule')) { html += `<p class="b">For each <code>${esc(r.attr.context ?? r.attr.id ?? '')}</code></p><table>`; for (const a of r.nodes) if (a.is('assert') || a.is('report')) { count++; html += `<tr><td style="font-family:inherit;white-space:normal;width:55%">${para(say(a))}</td><td>${a.is('report') ? '<span class="o">when </span>' : '<span class="o">unless </span>'}${esc(a.attr.test)}</td></tr>`; } html += '</table>'; } }
  if (!count) throw new Error('There are no rules here'); return { view: { kind: 'doc', css: CSS, html: `<h1>${esc(x.one('title')?.text.trim() || name.replace(/\.[^.]+$/, ''))}</h1>${html}` }, count };
}

export function wsdl(x: Xml, name: string): { view: View; count: number } {
  const local = (s = '') => s.slice(s.indexOf(':') + 1), parts: Part[] = [], doc = (n: Xml) => n.one('documentation')?.text ?? '', els = new Map<string, Xml>(), types = new Map<string, Xml>(); let count = 0;
  for (const c of x.one('types')?.of('schema') ?? []) for (const k of c.nodes) if (k.attr.name) (k.is('element') ? els : types).set(k.attr.name, k);
  // A message that is one element says nothing by its name: what the element holds is what goes over the line.
  const holds = (e: string): string | undefined => { const el = els.get(e), t = el && (el.one('complexType') ?? types.get(local(el.attr.type))); if (!el) return; if (!t) return el.attr.type ? local(el.attr.type) : undefined; const f = t.all('element').slice(0, 30).map(k => `${k.attr.name ?? local(k.attr.ref)}: ${k.attr.type ? local(k.attr.type) : 'group'}${k.attr.maxOccurs && k.attr.maxOccurs !== '1' ? ', any number' : ''}`); return f.length ? f.join(', ') : t.nodes.length && !t.one('sequence') ? undefined : 'nothing'; };
  const msgs = new Map(x.of('message').map(m => [m.attr.name, m.of('part').map(p => p.attr.element ? holds(local(p.attr.element)) ?? local(p.attr.element) : `${p.attr.name}: ${local(p.attr.type)}`).join(', ')]));
  if (!x.is('definitions') && !x.is('description')) throw new Error('This is not a web service description');
  for (const t of x.nodes.filter(k => k.is('portType') || k.is('interface'))) for (const o of t.of('operation')) { count++; const say = (k: Xml | undefined, n: string): Row[] => k ? [{ d: 0, name: n, type: msgs.get(local(k.attr.message)) || local(k.attr.message ?? k.attr.element ?? k.attr.ref), note: doc(k) }] : []; parts.push({ kind: t.attr.name ?? 'operation', name: o.attr.name ?? '', note: doc(o), rows: [...say(o.one('input'), 'takes'), ...say(o.one('output'), 'gives'), ...o.nodes.filter(k => k.is('fault') || k.is('outfault')).flatMap(f => say(f, 'can fail with'))] }); }
  for (const s of x.of('service')) parts.push({ kind: 'service', name: s.attr.name ?? '', note: doc(s), rows: s.nodes.filter(k => k.is('port') || k.is('endpoint')).map(p => ({ d: 0, name: p.attr.name ?? '', type: p.attr.address ?? p.one('address')?.attr.location ?? '', note: doc(p) })) });
  if (!parts.length) throw new Error('No service is described here'); return { view: page(x.attr.name ?? name.replace(/\.[^.]+$/, ''), tidy(doc(x)) || (x.attr.targetNamespace ?? ''), parts), count };
}
