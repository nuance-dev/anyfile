import { decodeText, esc, Xml } from '../../core/bytes.ts';
import type { Open } from '../../core/types.ts';
import * as S from '../notebooks-maths/set.ts';

// OpenMath 2, sections 3.1 and 4.3. Interpret operators by dictionary AND symbol.
// For other applications keep the supplied function and arguments in order.
const relations = new Map(Object.entries({ eq: '=', neq: '≠', lt: '<', gt: '>', leq: '≤', geq: '≥' }));
const binders = new Map([['quant1.forall', '∀'], ['quant1.exists', '∃'], ['fns1.lambda', 'λ']]);
const symbol = (x: Xml) => x.is('OMS') ? x.attr.cd + '.' + x.attr.name : '';
const variable = (v: Xml) => S.atom(`<mi>${esc(v.attr.name)}</mi>`);
const plain = (x?: Xml) => x?.kids.filter(k => typeof k === 'string').join('').trim() ?? '';

function expression(x: Xml, depth = 0): S.M | undefined {
  if (depth > 48 || (x.attr.cdbase && x.attr.cdbase !== 'http://www.openmath.org/cd')) return;
  const k = x.nodes;
  if (!k.length) {
    if (x.is('OMV') && x.attr.name) return variable(x);
    if (x.is('OMS') && x.attr.name && x.attr.cd)
      return S.atom(`<mi mathvariant="normal" title="${esc(x.attr.cd)}">${esc(x.attr.name)}</mi>`);
    if (x.is('OMI')) {
      const n = plain(x).replace(/\s/g, '');
      if (/^-?\d+$/.test(n)) return S.num(n);
      if (/^-?x[0-9A-F]+$/.test(n)) return S.num(n.replace('x', '0x'));
    }
    if (x.is('OMF') && x.attr.dec && Number.isFinite(Number(x.attr.dec))) return S.num(x.attr.dec);
    if (x.is('OMSTR')) return S.says('“' + x.text + '”');
    return;
  }
  if (x.is('OMOBJ') && k.length === 1) return expression(k[0], depth + 1);
  if (x.is('OMBIND') && k.length === 3 && k[1].is('OMBVAR')) {
    const op = binders.get(symbol(k[0])), vars = k[1].nodes, body = expression(k[2], depth + 1);
    if (!op || !body || !expression(k[0], depth + 1) || !vars.length || vars.length > 512) return;
    if (!vars.every(v => v.is('OMV') && v.attr.name && !v.nodes.length)) return;
    return { m: S.row(S.mo(op), S.commas(vars.map(variable)), S.mo('.'), body.m), p: 0 };
  }
  if (!x.is('OMA') || k.length > 512) return;
  const parts: S.M[] = [];
  for (const child of k) {
    const part = expression(child, depth + 1);
    if (!part) return; // Omitting just one operand would change the meaning.
    parts.push(part);
  }
  const [fn, ...args] = parts, [a, b] = args, op = symbol(k[0]);
  if (args.length === 2) {
    const rel = k[0].is('OMS') && k[0].attr.cd === 'relation1' && relations.get(k[0].attr.name);
    if (rel) return S.rel(a, rel, b);
    if (op === 'arith1.divide') return S.div(a, b);
    if (op === 'arith1.power') return S.pow(a, b);
    if (op === 'arith1.root') return S.root(a, b);
    if (op === 'arith1.minus') return S.sum([{ x: a }, { x: b, minus: true }]);
  }
  if (args.length === 1 && op === 'arith1.unary_minus') return S.neg(a);
  if (args.length === 1 && op === 'arith1.abs') return S.abs(a);
  if (args.length && op === 'arith1.plus') return S.sum(args.map(x => ({ x })));
  if (args.length && op === 'arith1.times') return S.mul(args, '⋅');
  return S.call(S.atom(S.at(fn, 8)), args);
}

const open: Open = (_, { bytes }) => {
  if (bytes.length > 4 * 1024 * 1024) throw new Error('This dictionary is too large.');
  const src = decodeText(bytes);
  let tags = 0;
  for (const ch of src) if (ch === '<' && ++tags > 60000) throw new Error('Too many dictionary elements.');
  const root = Xml.parse(src).nodes[0];
  if (!root?.is('CD') || !plain(root.one('CDName')) ||
      root.attr[root.tag.includes(':') ? 'xmlns:' + root.tag.split(':')[0] : 'xmlns'] !== 'http://www.openmath.org/OpenMathCD') throw new Error('Not an OpenMath dictionary.');
  const name = plain(root.one('CDName')), defs = root.of('CDDefinition');
  let omitted = 0, count = 0;
  const html = [`<h1>${esc(name)}</h1><p>${esc(plain(root.one('Description')))}</p>`];
  for (const def of defs) {
    const id = plain(def.one('Name')), description = plain(def.one('Description')), role = plain(def.one('Role'));
    if (!id || !description) { omitted++; continue; }
    count++;
    html.push(`<h2>${esc(id)} <small>${esc(role)}</small></h2><p>${esc(description)}</p>`);
    for (const item of def.nodes) {
      if (item.is('CMP')) html.push(`<p>${esc(plain(item))}</p>`);
      if (!item.is('Example') && !item.is('FMP')) continue;
      if (item.is('FMP') && item.nodes.length !== 1) { omitted++; continue; }
      const content: string[] = [];
      for (const child of item.kids) {
        if (typeof child === 'string') { content.push(esc(child)); continue; }
        const math = child.is('OMOBJ') && expression(child);
        if (!math) { omitted++; content.length = 0; break; }
        content.push(S.formula(math, item.is('FMP')));
      }
      if (content.length) html.push(item.is('FMP') ? `<div class="property">${content.join('')}</div>`
        : `<p><strong>Example</strong> ${content.join('')}</p>`);
    }
  }
  if (!count) throw new Error('No readable symbol definitions.');
  return {
    view: { kind: 'doc', html: html.join(''), css: 'h2 small{font-size:.6em;font-weight:400;opacity:.75}math{font-size:1.15em}.property{overflow-x:auto;padding:.5em}' },
    facts: { Symbols: count, 'Skipped definitions or formulas': omitted || undefined },
    also: [{ name: 'Source', view: { kind: 'text', lang: 'xml', text: src } }],
  };
};
export default open;
