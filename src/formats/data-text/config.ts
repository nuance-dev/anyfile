// Settings people write by hand, read far enough to fold and search them.
import type { Json } from '../../core/types.ts';
import { add, num, put, type Obj } from './json.ts';

const unq = (s: string) => /^"(.*)"$/s.test(s) || /^'(.*)'$/s.test(s) ? s.slice(1, -1) : s;
export function ini(s: string): Obj {
  const out: Obj = {}, many = new Map<Obj, Set<string>>(), seen = (o: Obj) => many.get(o) ?? (many.set(o, new Set()), many.get(o)!); let at = out, last = '';
  for (const raw of s.split(/\r\n?|\n/)) {
    const l = raw.trim(); if (!l || /^[;#]/.test(l) || l.startsWith('//')) continue; const h = /^\[(.*)\]\s*([;#].*)?$/.exec(l);
    if (h) { const k = h[1].trim(), was = Object.hasOwn(out, k) ? out[k] : undefined; if (was && typeof was === 'object' && !Array.isArray(was)) at = was; else { at = {}; put(out, k, at); } last = ''; continue; }
    if (/^\s/.test(raw) && last && !/^[\w.-]+\s*=/.test(l) && typeof at[last] === 'string') { put(at, last, (at[last] ? at[last] + '\n' : '') + l); continue; }
    const m = /^("[^"]*"|[^=:]+?)\s*[=:]\s*(.*)$/.exec(l); const k = m ? unq(m[1]) : l; let v: Json = m ? m[2].replace(/\s+[;#]\s.*$/, '') : true; if (typeof v === 'string') { const u = unq(v); v = u === v && /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) && String(Number(v)) === v ? Number(v) : u; } add(at, k, v, seen(at)); last = k;
  }
  return out;
}
/** name = value with the comment written above it. */
export function properties(s: string): [string, string, string][] {
  const out: [string, string, string][] = [], ls = s.split(/\r\n?|\n/); let note: string[] = [];
  const un = (t: string) => t.replace(/\\(?:u([\da-f]{4})|(.))/gi, (_, u, c) => u ? String.fromCharCode(parseInt(u, 16)) : ({ n: '\n', t: '\t', r: '\r', f: '\f' } as Record<string, string>)[c] ?? c);
  for (let i = 0; i < ls.length; i++) {
    let l = ls[i].trimStart(); if (!l) { note = []; continue; } if (l[0] === '#' || l[0] === '!') { note.push(l.slice(1).trim()); continue; }
    while (/(^|[^\\])(\\\\)*\\$/.test(l) && i + 1 < ls.length) l = l.slice(0, -1) + ls[++i].trimStart();
    const m = /^((?:\\.|[^\\\s=:])*)(?:\s*[=:]\s*|\s+|$)(.*)$/s.exec(l); if (m) out.push([un(m[1]), un(m[2]), note.join('\n')]); note = [];
  }
  return out;
}

/** Values of a Windows registry file in the words regedit uses. */
export function registry(s: string): { tree: Obj; keys: number; values: number } {
  const text = s.replace(/\\\r?\n\s*/g, ''), out: Obj = {}; let at: Obj | null = null, keys = 0, values = 0; if (!/^\ufeff?(Windows Registry Editor|REGEDIT4)/.test(text)) throw new Error('This is not a registry file');
  const wide = !/^\ufeff?REGEDIT4/.test(text), bytes = (h: string) => Uint8Array.from(h.split(',').filter(x => x.trim()), x => parseInt(x, 16)), str = (b: Uint8Array) => new TextDecoder(wide ? 'utf-16le' : 'windows-1252').decode(b);
  const val = (v: string): Json => {
    if (v[0] === '"') return v.slice(1, v.lastIndexOf('"')).replace(/\\(["\\])/g, '$1'); if (v === '-') return '(removed)'; let m = /^dword:([\da-f]{1,8})/i.exec(v); if (m) return parseInt(m[1], 16);
    m = /^hex(?:\(([\da-f]+)\))?:(.*)$/i.exec(v); if (!m) return v; const b = bytes(m[2]), t = m[1] ? parseInt(m[1], 16) : 3;
    if (t === 1 || t === 2) return str(b).replace(/\0+$/, ''); if (t === 7) return str(b).replace(/\0+$/, '').split('\0'); if (t === 4 && b.length === 4) return new DataView(b.buffer).getUint32(0, true); if (t === 11 && b.length === 8) return num(String(new DataView(b.buffer).getBigUint64(0, true)));
    return m[2].replace(/,/g, ' ').trim();
  };
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim(); if (!l || l[0] === ';') continue; const k = /^\[(-?)(.+)\]$/.exec(l);
    if (k) { keys++; let o = out; for (const p of k[2].split('\\').slice(0, 512)) { const n = Object.hasOwn(o, p) ? o[p] : undefined; if (n && typeof n === 'object') o = n as Obj; else { const x: Obj = {}; put(o, p, x); o = x; } } at = o; if (k[1]) { put(o, '(removed)', true); at = null; } continue; }
    const m = /^(@|"((?:\\.|[^"\\])*)")\s*=\s*(.*)$/.exec(l); if (m && at) { values++; put(at, m[1] === '@' ? '(Default)' : m[2].replace(/\\(.)/g, '$1'), val(m[3])); }
  }
  if (!keys) throw new Error('This registry file is empty'); return { tree: join(out), keys, values };
}
/** Folders that hold nothing but one folder are written as one path, or every branch would be a staircase. */
function join(o: Obj): Obj { const out: Obj = {}; for (let [k, v] of Object.entries(o)) { while (v && typeof v === 'object' && !Array.isArray(v)) { const e: [string, Json][] = Object.entries(v); if (e.length !== 1 || !e[0][1] || typeof e[0][1] !== 'object' || Array.isArray(e[0][1])) break; k += '\\' + e[0][0]; v = e[0][1]; } put(out, k, v && typeof v === 'object' && !Array.isArray(v) ? join(v) : v); } return out; }

/** A cursor over small languages. */
class Scan {
  i = 0; readonly s: string; constructor(s: string) { this.s = s.replace(/^\ufeff/, ''); }
  m(re: RegExp) { re.lastIndex = this.i; const m = re.exec(this.s); if (m) this.i += m[0].length; return m; }
  has(t: string) { if (!this.s.startsWith(t, this.i)) return false; this.i += t.length; return true; }
  get c() { return this.s[this.i]; } get end() { return this.i >= this.s.length; }
  bad(w = 'This part cannot be read'): never { throw new Error(`${w} on line ${this.s.slice(0, this.i).split('\n').length}`); }
}
const text = (t: string) => t.replace(/\\(?:u\{([\da-f]{1,6})\}|u([\da-f]{4})|\s*\n\s*|(.))/gi, (_, a, b, c) => a || b ? String.fromCodePoint(Math.min(0x10ffff, parseInt(a ?? b, 16))) : c === undefined ? '' : ({ n: '\n', t: '\t', r: '\r', s: ' ', b: '\b', f: '\f' } as Record<string, string>)[c] ?? c);
const raw = (r: Scan) => { const m = r.m(/r?(#+)"/y); if (!m) return null; const e = r.s.indexOf('"' + m[1], r.i); if (e < 0) r.bad('A text never ends'); const t = r.s.slice(r.i, e); r.i = e + 1 + m[1].length; return t; };
const say = (v: Json) => typeof v === 'string' ? v : JSON.stringify(v);

export function edn(s: string): Json {
  const r = new Scan(s), gap = () => { while (r.m(/[\s,]+|;[^\n]*|#!.*/y) || r.s.startsWith('#_', r.i) && (r.i += 2, value(0), true)); };
  const list = (e: string, d: number) => { const a: Json[] = []; for (;;) { gap(); if (r.end) r.bad('The file ends too early'); if (r.has(e)) return a; a.push(value(d + 1)); } };
  const value = (d: number): Json => {
    if (d > 1000) r.bad('Too many levels'); gap(); if (r.has('{')) { const a = list('}', d), o: Obj = {}; for (let i = 0; i + 1 < a.length; i += 2) put(o, say(a[i]), a[i + 1]); return o; }
    if (r.has('#{')) return list('}', d); if (r.has('[')) return list(']', d); if (r.has('(')) return list(')', d); let m = r.m(/"((?:[^"\\]|\\[^])*)"/y); if (m) return text(m[1]);
    if (m = r.m(/\\(newline|space|tab|return|u[\da-f]{4}|[^])/iy)) return m[1]; if (m = r.m(/#([\w./-]+)/y)) { const v = value(d + 1); return m[1] === 'inst' || m[1] === 'uuid' ? v : { ['#' + m[1]]: v }; } if (r.has('^')) { value(d + 1); return value(d + 1); }
    m = r.m(/[^\s,;()[\]{}"]+/y); if (!m) return r.bad(); const w = m[0]; return w === 'nil' ? null : w === 'true' ? true : w === 'false' ? false : /^[-+]?\d+(\.\d+)?(e[-+]?\d+)?[MN]?$/i.test(w) ? num(w.replace(/[MN]$/, '')) : w;
  };
  const all: Json[] = []; for (gap(); !r.end; gap()) all.push(value(0)); if (!all.length) r.bad('Nothing here'); return all.length === 1 ? all[0] : all;
}

export function ron(s: string): Json {
  const r = new Scan(s), gap = () => { while (r.m(/\s+|\/\/[^\n]*|\/\*[^]*?\*\/|#!\[[^\]]*\]/y)); };
  const list = (e: string, d: number, pair: boolean): Json => { const a: Json[] = [], o: Obj = {}; let named = pair; for (;;) { gap(); if (r.end) r.bad('The file ends too early'); if (r.has(e)) return named ? o : a; const v = value(d + 1); gap(); if (r.s[r.i] === ':' && r.s[r.i + 1] !== ':') { r.i++; named = true; put(o, say(v), value(d + 1)); } else a.push(v); gap(); if (!r.has(',') && r.c !== e) r.bad('A comma is missing'); } };
  const value = (d: number): Json => {
    if (d > 1000) r.bad('Too many levels'); gap(); if (r.has('{')) return list('}', d, true); if (r.has('[')) return list(']', d, false); if (r.has('(')) return list(')', d, false); const w = raw(r); if (w !== null) return w;
    let m = r.m(/b?"((?:[^"\\]|\\[^])*)"/y); if (m) return text(m[1]); if (m = r.m(/'(\\?[^]+?)'/y)) return text(m[1]); if (m = r.m(/[-+]?(0x[\da-f_]+|0b[01_]+|0o[0-7_]+|\d[\d_]*(\.[\d_]*)?(e[-+]?\d+)?|\.\d+)(?:[iuf]\d+)?/iy)) return num(m[0].replace(/[iuf]\d+$/, ''));
    m = r.m(/[\w:.]*\w/y); if (!m) return r.bad(); if (m[0] === 'true') return true; if (m[0] === 'false') return false; if (m[0] === 'None') return null; gap(); if (r.c !== '(') return m[0]; r.i++; const v = list(')', d, false), in1 = Array.isArray(v) && v.length === 1 ? v[0] : v; return m[0] === 'Some' ? in1 : { [m[0]]: in1 };
  };
  const v = value(0); gap(); if (!r.end) r.bad('Something follows the end'); return v;
}

export function kdl(s: string): Json {
  const r = new Scan(s), sp = () => { while (r.m(/[^\S\n\r]+|\/\*[^]*?\*\/|\\[^\S\n]*(?:\/\/[^\n]*)?\r?\n/y)); }, gap = () => { do sp(); while (r.m(/[\s;]+|\/\/[^\n]*/y)); };
  const value = (): Json => { r.m(/\([^)]*\)/y); const w = raw(r); if (w !== null) return w; let m = r.m(/"""([^]*?)"""/y); if (m) return m[1].trim(); if (m = r.m(/"((?:[^"\\]|\\[^])*)"/y)) return text(m[1]); m = r.m(/[^\s;{}()[\]/\\"=]+/y); if (!m) return r.bad(); const x = m[0]; return /^#?true$/.test(x) ? true : /^#?false$/.test(x) ? false : /^#?null$/.test(x) ? null : /^[-+]?(0x[\da-f_]+|0b[01_]+|0o[0-7_]+|\d[\d_]*(\.[\d_]+)?(e[-+]?\d+)?)$/i.test(x) ? num(x) : x; };
  const nodes = (d: number): Obj => {
    if (d > 500) r.bad('Too many levels'); const out: Obj = {}, many = new Set<string>();
    for (;;) {
      gap(); if (r.end) { if (d) r.bad('The file ends too early'); return out; } if (r.has('}')) { if (!d) r.bad(); return out; }
      const off = r.has('/-'); if (off) gap(); const name = say(value()), args: Json[] = [], props: Obj = {}; let kids: Obj | null = null;
      for (;;) { sp(); if (r.end || /[\n\r;}]/.test(r.c) || r.s.startsWith('//', r.i)) break; const skip = r.has('/-'); if (skip) sp(); if (r.has('{')) { const k = nodes(d + 1); if (!skip) kids = k; continue; } const v = value(); if (r.has('=')) { const x = value(); if (!skip) put(props, say(v), x); } else if (!skip) args.push(v); }
      if (off) continue; const a: Json = args.length === 1 ? args[0] : args, has = Object.keys(props).length || kids; let v: Json; if (!has) v = args.length ? a : true; else { const o: Obj = {}; if (args.length) put(o, 'value', a); Object.assign(o, props); for (const [k, x] of Object.entries(kids ?? {})) put(o, k, x); v = o; }
      add(out, name, v, many);
    }
  };
  return nodes(0);
}

/** Blocks and settings; an expression stays the way it is written. */
export function hcl(s: string): Json {
  const r = new Scan(s), gap = () => { while (r.m(/\s+|#[^\n]*|\/\/[^\n]*|\/\*[^]*?\*\//y)); };
  /** To the end of an expression: brackets, texts, templates and heredocs may hide a line break. */
  const expr = (stop: RegExp): string => {
    const at = r.i; let d = 0; for (;;) {
      if (r.end) break; const c = r.c; if (c === '"') { r.i++; let t = 0; for (;;) { if (r.end) r.bad('A text never ends'); if (r.c === '\\') r.i += 2; else if (r.has('${') || r.has('%{')) t++; else if (t && r.c === '}') { t--; r.i++; } else if (r.c === '"' && !t) { r.i++; break; } else r.i++; } continue; }
      const h = r.m(/<<[-~]?\s*(\w+)[^\n]*\n/y); if (h) { const e = new RegExp(`^[ \\t]*${h[1]}[ \\t]*\\r?$`, 'gm'); e.lastIndex = r.i; const m = e.exec(r.s); if (!m) r.bad('A text never ends'); r.i = m!.index + m![0].length; continue; }
      if (c === '#' || r.s.startsWith('//', r.i)) { if (!d) break; r.m(/[^\n]*/y); continue; } if (!d && stop.test(c)) break; if (/[([{]/.test(c)) d++; else if (/[)\]}]/.test(c)) { if (!d) break; d--; } r.i++;
    } return r.s.slice(at, r.i).trim();
  };
  const plain = (e: string, d: number): Json => {
    if (d < 40) {
      if (/^"(?:[^"\\$%]|\\.|[$%](?!\{))*"$/.test(e)) return text(e.slice(1, -1)); if (/^"(?:[^"\\]|\\.|\$\{[^{}]*\})*"$/.test(e)) return e.slice(1, -1); if (/^-?\d+(\.\d+)?$/.test(e)) return num(e); if (e === 'true') return true; if (e === 'false') return false; if (e === 'null') return null; const h = /^<<[-~]?\s*\w+[^\n]*\n([^]*)\n[ \t]*\w+$/.exec(e); if (h) return h[1];
      if (/^\[(?!\s*for\b)[^]*\]$/.test(e) || /^\{(?!\s*for\b)[^]*\}$/.test(e)) try { const q = new Scan(e.slice(1, -1)); return q && inner(e.slice(1, -1), e[0] === '{', d + 1); } catch { return e; }
    } return e;
  };
  const inner = (t: string, map: boolean, d: number): Json => { const keep = r.i, s0 = r.s; (r as { s: string }).s = t; r.i = 0; try { if (map) { const o: Obj = {}; for (gap(); !r.end; gap()) { const k = expr(/[=:]/); if (!r.m(/[=:]\s*/y)) r.bad(); put(o, say(plain(k, 99)).replace(/^"(.*)"$/, '$1'), plain(expr(/[,\n]/), d)); gap(); r.has(','); } return o; } const a: Json[] = []; for (gap(); !r.end; gap()) { const x = expr(/,/); if (!x) r.bad(); a.push(plain(x, d)); gap(); r.has(','); } return a; } finally { (r as { s: string }).s = s0; r.i = keep; } };
  const body = (d: number): Obj => {
    if (d > 200) r.bad('Too many levels'); const out: Obj = {}, many = new Set<string>();
    for (;;) {
      gap(); if (r.end) { if (d) r.bad('The file ends too early'); return out; } if (r.has('}')) { if (!d) r.bad(); return out; }
      const n = r.m(/"((?:[^"\\]|\\.)*)"|[\p{L}_][\p{L}\p{N}_.-]*/uy); if (!n) r.bad(); const name = n![1] ?? n![0], labels: string[] = []; r.m(/[^\S\n]+/y);
      if (r.c === '=' && r.s[r.i + 1] !== '=') { r.i++; gap(); add(out, name, plain(expr(/\n/), 0), many); continue; }
      for (let m; (m = r.m(/"((?:[^"\\]|\\.)*)"[^\S\n]*|([\p{L}_][\p{L}\p{N}_-]*)[^\S\n]*/uy));) labels.push(m[1] ?? m[2]); if (!r.has('{')) r.bad(); const b = body(d + 1);
      if (!labels.length) add(out, name, b, many); else { let o = out; for (const l of [name, ...labels.slice(0, -1)]) { if (!Object.hasOwn(o, l) || typeof o[l] !== 'object' || Array.isArray(o[l])) put(o, l, {}); o = o[l] as Obj; } add(o, labels[labels.length - 1], b, new Set()); }
    }
  };
  return body(0);
}
