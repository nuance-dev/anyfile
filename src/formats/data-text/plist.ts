import type { Json } from '../../core/types.ts';
import { decodeText, Reader, Xml, esc, type Reader as R } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { num, put, type Obj } from './json.ts';

/** Property lists keep dates, bytes and references apart from text until they are shown. */
export type P = string | number | boolean | null | Date | Uint8Array | { uid: number } | P[] | Map<string, P>;

export function binary(b: Bytes): P {
  const r: R = new Reader(b, false); if (r.str(6) !== 'bplist' || b.length < 40) throw new Error('This is not a binary property list');
  r.seek(b.length - 26); const os = r.u8(), rs = r.u8(), n = r.u64(), top = r.u64(), at = r.u64(); if (!os || os > 8 || !rs || rs > 8 || n > b.length || at + n * os > b.length) throw new Error('The end of this property list is missing');
  const int = (l: number) => { let v = 0; while (l--) v = v * 256 + r.u8(); return v; }, off = (i: number) => { if (i >= n) throw new Error('A part of this property list is missing'); r.seek(at + i * os); return int(os); };
  const done = new Map<number, P>(), open = new Set<number>(); let cost = 0;
  const read = (i: number, d: number): P => {
    if (done.has(i)) return done.get(i)!; if (d > 600 || open.has(i)) throw new Error('This property list goes in circles'); if (++cost > 5e6) throw new Error('This property list is too large'); open.add(i); r.seek(off(i)); const t = r.u8(), k = t >> 4; let l = t & 15, v: P = null; const len = () => { if (l === 15) l = int(1 << (r.u8() & 15)); if (l > b.length) throw new Error('This property list is damaged'); return l; };
    if (t === 8) v = false; else if (t === 9) v = true;
    else if (k === 1) { const m = 1 << l; if (m === 8) v = r.v.getBigInt64(r.pos) as unknown as P; else if (m === 16) { r.skip(8); v = r.v.getBigUint64(r.pos) as unknown as P; } else v = int(m); if (typeof v === 'bigint') v = num(String(v)) as string | number; }
    else if (k === 2) v = l === 2 ? Math.fround(r.f32()) : r.f64(); else if (k === 3) { const s = r.f64(); v = Number.isFinite(s) ? new Date((s + 978307200) * 1000) : null; } else if (k === 4) v = r.bytes(len()); else if (k === 5) v = r.str(len()); else if (k === 6) v = new TextDecoder('utf-16be').decode(r.bytes(len() * 2)); else if (k === 8) v = { uid: int(l + 1) };
    else if (k >= 10 && k <= 13) { const c = len(), m = k === 13 ? 2 * c : c; if (r.pos + m * rs > b.length) throw new Error('This property list is damaged'); const refs = Array.from({ length: m }, () => int(rs)); if (k === 13) { const o = new Map<string, P>(); for (let j = 0; j < c; j++) o.set(String(read(refs[j], d + 1)), read(refs[j + c], d + 1)); v = o; } else v = refs.map(x => read(x, d + 1)); }
    open.delete(i); done.set(i, v); return v;
  };
  return read(top, 0);
}
export const b64 = (s: string) => { try { const t = atob(s.replace(/[^A-Za-z0-9+/]/g, '')), o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; } catch { return new Uint8Array(); } };
export function fromXml(s: string): P {
  const x = Xml.parse(s).find('plist'); if (!x) throw new Error('This is not a property list');
  const read = (n: Xml): P => { switch (n.tag) { case 'dict': { const o = new Map<string, P>(), k = n.nodes; for (let i = 0; i < k.length; i++) if (k[i].tag === 'key') { const v = k[i + 1]; if (v && v.tag !== 'key') { o.set(k[i].text, read(v)); i++; } } if (o.size === 1 && typeof o.get('CF$UID') === 'number') return { uid: o.get('CF$UID') as number }; return o; } case 'array': return n.nodes.map(read); case 'true': return true; case 'false': return false; case 'integer': case 'real': return num(n.text.trim()) as string | number; case 'date': { const d = new Date(n.text.trim()); return isNaN(+d) ? n.text : d; } case 'data': return b64(n.text); default: return n.text; } };
  const f = x.nodes[0]; if (!f) throw new Error('This property list is empty'); return read(f);
}
/** The braces and semicolons of NeXT, still used for .strings. Comments are kept for the entry after them. */
export function openstep(s: string, notes?: Map<string, string>): P {
  let i = s.charCodeAt(0) === 0xfeff ? 1 : 0, note = ''; const bad = (w: string): never => { throw new Error(`${w} on line ${s.slice(0, i).split('\n').length}`); };
  const gap = () => { for (;;) { while (/\s/.test(s[i] ?? '')) i++; if (s.startsWith('//', i)) { const e = s.indexOf('\n', i); note = s.slice(i + 2, e < 0 ? s.length : e).trim(); i = e < 0 ? s.length : e; } else if (s.startsWith('/*', i)) { const e = s.indexOf('*/', i); if (e < 0) bad('A comment never ends'); note = s.slice(i + 2, e).trim(); i = e + 2; } else return; } };
  const str = (): string => { const q = s[i]; if (q === '"' || q === "'") { let o = ''; for (i++; ; i++) { const c = s[i]; if (c === undefined) bad('A text never ends'); if (c === q) { i++; return o; } if (c === '\\') { const e = s[++i], u = /^[uU]([\da-f]{4})/i.exec(s.substr(i, 5)), oc = /^[0-7]{3}/.exec(s.substr(i, 3)); if (u) { o += String.fromCharCode(parseInt(u[1], 16)); i += 4; } else if (oc) { o += String.fromCharCode(parseInt(oc[0], 8)); i += 2; } else o += ({ n: '\n', t: '\t', r: '\r' } as Record<string, string>)[e] ?? e ?? ''; } else o += c; } } const re = /[^\s;,=(){}<>"']+/y; re.lastIndex = i; const m = re.exec(s); if (!m) return bad('Something is missing'); i += m[0].length; return m[0]; };
  const dict = (end: string, d: number) => { const o = new Map<string, P>(); for (;;) { gap(); if (end ? s[i] === end : i >= s.length) { i++; return o; } if (i >= s.length) bad('The file ends too early'); const n = note; note = ''; const k = str(); if (n && !d) notes?.set(k, n); gap(); let v: P = k; if (s[i] === '=') { i++; v = value(d + 1); gap(); } o.set(k, v); if (s[i] === ';') i++; else if (s[i] !== end) bad('A semicolon is missing'); } };
  const value = (d: number): P => { if (d > 600) bad('Too many levels'); gap(); const c = s[i]; if (c === '{') { i++; return dict('}', d); } if (c === '(') { i++; const a: P[] = []; for (;;) { gap(); if (s[i] === ')') { i++; return a; } if (i >= s.length) bad('The file ends too early'); a.push(value(d + 1)); gap(); if (s[i] === ',') i++; else if (s[i] !== ')') bad('A comma is missing'); } } if (c === '<') { const e = s.indexOf('>', i), t = s.slice(i + 1, e); if (e < 0) bad('The file ends too early'); i = e + 1; const m = /^\*([IRBD])(.*)$/s.exec(t); if (m) { const x = m[2].replace(/^"|"$/g, ''); return m[1] === 'B' ? x === 'Y' : m[1] === 'D' ? new Date(x) : num(x) as string | number; } return Uint8Array.from(t.replace(/\s/g, '').match(/../g) ?? [], h => parseInt(h, 16)); } return str(); };
  gap(); if (s[i] !== '{' && s[i] !== '(' && s[i] !== '<') return dict('', 0); const v = value(0); gap(); if (i < s.length) bad('Something follows the end'); return v;
}
export function read(b: Bytes, notes?: Map<string, string>): { v: P; how: 'binary' | 'xml' | 'openstep' } {
  if (b[0] === 98 && b[1] === 112 && b[2] === 108) return { v: binary(b), how: 'binary' }; const s = decodeText(b); if (/^\s*</.test(s.replace(/^\ufeff/, '')) && /<plist[\s>]/.test(s)) return { v: fromXml(s), how: 'xml' }; return { v: openstep(s, notes), how: 'openstep' };
}

/** What NSKeyedArchiver flattened, put back into shape. */
export function unarchive(v: P): P | null {
  if (!(v instanceof Map)) return null; const objs = v.get('$objects'), top = v.get('$top'); if (!Array.isArray(objs) || !(top instanceof Map) || !v.has('$archiver')) return null;
  const open = new Set<number>(), done = new Map<number, P>(); let cost = 0; const cls = (m: Map<string, P>) => { const c = m.get('$class'), o = c && typeof c === 'object' && 'uid' in c ? objs[c.uid] : null, n = o instanceof Map ? o.get('$classname') : null; return typeof n === 'string' ? n : ''; };
  const get = (x: P | undefined, d: number): P => {
    if (x === undefined) return null; if (++cost > 1e6 || d > 400) return '…'; if (Array.isArray(x)) return x.map(y => get(y, d + 1)); if (x && typeof x === 'object' && 'uid' in x) { if (done.has(x.uid)) return done.get(x.uid)!; if (open.has(x.uid)) return '(see above)'; open.add(x.uid); const o = get(objs[x.uid], d + 1); open.delete(x.uid); done.set(x.uid, o); return o; }
    if (!(x instanceof Map)) return x === '$null' ? null : x; const c = cls(x), k = x.get('NS.keys'), o = x.get('NS.objects');
    if (Array.isArray(k) && Array.isArray(o)) return new Map(k.map((y, i) => [String(get(y, d + 1)), get(o[i], d + 1)])); if (Array.isArray(o)) return o.map(y => get(y, d + 1)); if (x.has('NS.time')) return new Date((Number(x.get('NS.time')) + 978307200) * 1000); if (x.has('NS.string')) return get(x.get('NS.string'), d + 1); if (x.has('NS.data')) return get(x.get('NS.data'), d + 1); if (x.has('NS.relative')) return (y => (z => typeof z === 'string' ? z + y : y)(get(x.get('NS.base'), d + 1)))(String(get(x.get('NS.relative'), d + 1))); if (x.get('NS.uuidbytes') instanceof Uint8Array) return hex(x.get('NS.uuidbytes') as Uint8Array).replace(/ /g, '').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5').toUpperCase();
    const out = new Map<string, P>(); if (c) out.set('class', c); for (const [n, y] of x) if (n !== '$class') out.set(n.replace(/^\$\d+$/, m => 'item ' + m.slice(1)), get(y, d + 1)); return out;
  };
  const all = [...top].map(([k, x]) => [k, get(x, 0)] as [string, P]); return all.length === 1 ? all[0][1] : new Map(all);
}
const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join(' ');
export const when = (d: Date) => isNaN(+d) ? 'unknown date' : d.toISOString().replace('T', ' ').replace(/(\.0+)?Z$/, '');
const pic = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : '';
export function json(v: P, done = new Map<object, Json>()): Json {
  if (v && typeof v === 'object') { const was = done.get(v); if (was !== undefined) return was; const r = plain(v, done); done.set(v, r); return r; } return v;
}
function plain(v: P, done: Map<object, Json>): Json {
  if (v instanceof Date) return when(v); if (v instanceof Uint8Array) { const t = pic(v); if (t && v.length < 400000) { let s = ''; for (let i = 0; i < v.length; i += 8192) s += String.fromCharCode(...v.subarray(i, i + 8192)); return `data:${t};base64,${btoa(s)}`; } return v.length > 64 ? `${hex(v.subarray(0, 48))} … (${v.length} bytes)` : hex(v) || '(no bytes)'; }
  if (Array.isArray(v)) return v.map(x => json(x, done)); if (v instanceof Map) { const o: Obj = {}; for (const [k, x] of v) put(o, k, json(x, done)); return o; } if (v && typeof v === 'object') return `item ${v.uid}`; return v;
}
/** The same list written out, for a binary file that has no text of its own. */
export function toXml(v: P): string {
  let left = 4e6; const w = (x: P, t: string): string => { if ((left -= 40) < 0) return t + '<!-- … -->\n'; if (x instanceof Map) return x.size ? `${t}<dict>\n${[...x].map(([k, y]) => `${t}\t<key>${esc(k)}</key>\n${w(y, t + '\t')}`).join('')}${t}</dict>\n` : `${t}<dict/>\n`; if (Array.isArray(x)) return x.length ? `${t}<array>\n${x.map(y => w(y, t + '\t')).join('')}${t}</array>\n` : `${t}<array/>\n`; if (x instanceof Date) return `${t}<date>${isNaN(+x) ? '' : x.toISOString().replace(/\.\d+Z/, 'Z')}</date>\n`; if (x instanceof Uint8Array) { let s = ''; for (const c of x.subarray(0, 30000)) s += String.fromCharCode(c); left -= s.length; return `${t}<data>${btoa(s)}${x.length > 30000 ? '…' : ''}</data>\n`; } if (typeof x === 'boolean') return `${t}<${x}/>\n`; if (typeof x === 'number') return Number.isInteger(x) ? `${t}<integer>${x}</integer>\n` : `${t}<real>${x}</real>\n`; if (x && typeof x === 'object') return `${t}<dict>\n${t}\t<key>CF$UID</key>\n${t}\t<integer>${x.uid}</integer>\n${t}</dict>\n`; left -= (x ?? '').length; return `${t}<string>${esc(x ?? '').replace(/&#39;|&quot;/g, m => m === '&quot;' ? '"' : "'")}</string>\n`; };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${w(v, '')}</plist>\n`;
}
