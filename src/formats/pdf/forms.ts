// What was typed into a PDF form, saved apart from the form: FDF (PDF syntax) and XFDF (XML). Shown as fields and comments.
import { decodeText, Xml } from '../../core/bytes.ts';
import type { Bytes, Cell, Opened } from '../../core/types.ts';

type Val = null | boolean | number | string | Name | Ref | Val[] | Dict; class Name { s: string; constructor(s: string) { this.s = s; } } class Ref { n: number; constructor(n: number) { this.n = n; } } class Dict { m = new Map<string, Val>(); }
const latin = new TextDecoder('latin1'), KIND: Record<string, string> = { freetext: 'Text', text: 'Note', highlight: 'Highlight', underline: 'Underline', strikeout: 'Strikethrough', squiggly: 'Squiggle', ink: 'Drawing', line: 'Line', square: 'Box', circle: 'Circle', polygon: 'Polygon', polyline: 'Polyline', stamp: 'Stamp', caret: 'Insertion', fileattachment: 'File', link: 'Link', redact: 'Redaction', sound: 'Sound' };

class Parser {
  private p = 0; private readonly t: string; readonly objects = new Map<number, Val>(); constructor(t: string) { this.t = t; }
  all() { const re = /(\d+)\s+\d+\s+obj\b/g; let m; while ((m = re.exec(this.t)) && this.objects.size < 1e5) { this.p = re.lastIndex; try { this.objects.set(+m[1], this.value()); } catch { /* the next object may be fine */ } re.lastIndex = Math.max(re.lastIndex, this.p); } return this; }
  private skip() { for (;;) { while (/[\s\0]/.test(this.t[this.p] ?? '')) this.p++; if (this.t[this.p] !== '%') return; while (this.p < this.t.length && !/[\r\n]/.test(this.t[this.p])) this.p++; } }
  private value(depth = 0): Val {
    if (depth > 200) throw new Error('too deep'); this.skip(); const { t } = this, c = t[this.p]; if (c === undefined) throw new Error('cut short');
    if (c === '<' && t[this.p + 1] === '<') { this.p += 2; const d = new Dict(); for (;;) { this.skip(); if (this.p >= t.length) return d; if (t.startsWith('>>', this.p)) { this.p += 2; return d; } const k = this.value(depth + 1); if (!(k instanceof Name)) continue; d.m.set(k.s, this.value(depth + 1)); } }
    if (c === '[') { this.p++; const a: Val[] = []; for (;;) { this.skip(); if (this.p >= t.length) return a; if (t[this.p] === ']') { this.p++; return a; } a.push(this.value(depth + 1)); } }
    if (c === '/') { const m = /[^\s\0()<>[\]{}/%]*/y; m.lastIndex = this.p + 1; const s = m.exec(t)![0]; this.p += 1 + s.length; return new Name(s.replace(/#([\da-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))); }
    if (c === '<') { const e = t.indexOf('>', this.p), h = t.slice(this.p + 1, e < 0 ? t.length : e).replace(/[^\da-f]/gi, ''); this.p = e < 0 ? t.length : e + 1; return said((h.length & 1 ? h + '0' : h).replace(/../g, x => String.fromCharCode(parseInt(x, 16)))); }
    if (c === '(') return said(this.string());
    const r = /(\d+)\s+\d+\s+R\b/y; r.lastIndex = this.p; const m = r.exec(t); if (m) { this.p = r.lastIndex; return new Ref(+m[1]); }
    const w = /[^\s\0()<>[\]{}/%]+/y; w.lastIndex = this.p; const s = w.exec(t)?.[0]; if (!s) { this.p++; return null; } this.p += s.length; return s === 'true' ? true : s === 'false' ? false : Number.isFinite(+s) ? +s : null;
  }
  private string() {
    const { t } = this, out: string[] = []; let deep = 1; this.p++;
    while (this.p < t.length) { let c = t[this.p++]; if (c === '\\') { c = t[this.p++] ?? ''; const o = /[0-7]{1,3}/y; o.lastIndex = this.p - 1; const m = o.exec(t); if (m) { this.p = o.lastIndex; out.push(String.fromCharCode(parseInt(m[0], 8) & 255)); } else if (c === '\r') { if (t[this.p] === '\n') this.p++; } else if (c !== '\n') out.push({ n: '\n', r: '\n', t: '\t', b: '', f: '' }[c] ?? c); continue; } if (c === '(') deep++; if (c === ')' && !--deep) break; out.push(c); }
    return out.join('');
  }
}
const said = (s: string) => { const b = Uint8Array.from(s, c => c.charCodeAt(0)); return b[0] === 0xfe && b[1] === 0xff ? new TextDecoder('utf-16be').decode(b) : b[0] === 0xff && b[1] === 0xfe ? new TextDecoder('utf-16le').decode(b) : b[0] === 0xef && b[1] === 0xbb ? new TextDecoder().decode(b) : new TextDecoder('windows-1252').decode(b); };

export function openForm(id: string, b: Bytes): Opened {
  const fields: Cell[][] = [], notes: Cell[][] = []; let form = ''; const plain = (s: string) => s.replace(/<[^>]+>/g, '').trim();
  if (id === 'fdf') {
    const p = new Parser(latin.decode(b)).all(), at = (v: Val | undefined): Val => { for (let i = 0; v instanceof Ref && i < 20; i++) v = p.objects.get(v.n) ?? null; return v ?? null; }, get = (d: Val, k: string) => d instanceof Dict ? at(d.m.get(k)) : null;
    const show = (v: Val): string => { v = at(v); return v instanceof Name ? said(v.s) : Array.isArray(v) ? v.map(show).join(', ') : v === null || v instanceof Dict ? '' : String(v); }; let top: Val = null; for (const o of p.objects.values()) if (get(o, 'FDF') instanceof Dict) top = get(o, 'FDF'); if (!top) throw new Error('no form data');
    const seen = new Set<Val>(), walk = (l: Val, up: string) => { if (!Array.isArray(l) || seen.has(l) || fields.length > 1e5) return; seen.add(l); for (const x of l) { const d = at(x), own = show(get(d, 'T')), name = [up, own].filter(Boolean).join('.'), kids = get(d, 'Kids'); if (d instanceof Dict && (d.m.has('V') || !Array.isArray(kids))) fields.push([name, show(get(d, 'V'))]); walk(kids, name); } }; walk(get(top, 'Fields'), '');
    const an = get(top, 'Annots'); if (Array.isArray(an)) for (const x of an) { const d = at(x), kind = show(get(d, 'Subtype')).toLowerCase(); if (kind === 'popup') continue; notes.push([+show(get(d, 'Page')) + 1 || 1, KIND[kind] ?? kind, show(get(d, 'Contents')) || plain(show(get(d, 'RC')))]); }
    form = show(get(top, 'UF')) || show(get(top, 'F')) || show(get(get(top, 'F'), 'UF')) || show(get(get(top, 'F'), 'F'));
  } else {
    const x = Xml.parse(decodeText(b)).find('xfdf'); if (!x) throw new Error('no form data'); form = x.one('f')?.attr.href ?? '';
    const walk = (e: Xml, up: string) => { for (const d of e.of('field')) { const name = [up, d.attr.name].filter(Boolean).join('.'), v = d.of('value'), rich = d.one('value-richtext'); if (v.length || rich || !d.of('field').length) fields.push([name, v.length ? v.map(k => k.text).join(', ') : rich?.text.trim() ?? '']); walk(d, name); } }; const f = x.one('fields'); if (f) walk(f, '');
    for (const a of x.one('annots')?.nodes ?? []) { const kind = a.tag.replace(/^.*:/, '').toLowerCase(); if (kind === 'popup') continue; notes.push([(parseInt(a.attr.page) || 0) + 1, KIND[kind] ?? kind, (a.one('contents')?.text ?? a.one('contents-richtext')?.text ?? a.find('URI')?.attr.Name ?? a.attr.target ?? '').replace(/\s+/g, ' ').trim()]); }
  }
  const sheets = []; if (fields.length || !notes.length) sheets.push({ name: 'Fields', header: true, rows: [['Field', 'Value'], ...fields] as Cell[][] }); if (notes.length) sheets.push({ name: 'Comments', header: true, rows: [['Page', 'Kind', 'Text'], ...notes] as Cell[][] });
  return { view: { kind: 'table', sheets }, facts: { Form: form.split(/[\\/]/).pop(), Fields: fields.length || undefined, Comments: notes.length || undefined } };
}
