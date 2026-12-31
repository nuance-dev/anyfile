import type { Json } from '../../core/types.ts';

export type Obj = { [k: string]: Json };
/** Plain assignment, except for the one name that would change the object instead of filling it. */
export const put = (o: Obj, k: string, v: Json) => { if (k === '__proto__') Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true }); else o[k] = v; };
/** The same name twice becomes a list. */
export const add = (o: Obj, k: string, v: Json, many: Set<string>) => { if (!Object.hasOwn(o, k)) put(o, k, v); else if (many.has(k)) (o[k] as Json[]).push(v); else { many.add(k); put(o, k, [o[k], v]); } };
/** A number when nothing is lost by it, otherwise the digits as written. */
export const num = (s: string): Json => { const t = s.replace(/_/g, ''), n = Number(t); return !Number.isFinite(n) ? s : /^[-+]?\d+$/.test(t) && !Number.isSafeInteger(n) ? s : n; };
const ESC: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0', a: '\x07', e: '\x1b' };
const DEEP = 2000;

/** JSON and its looser relatives. loose: comments, trailing commas, single quotes, bare names. plain: Hjson, where a value may be a bare line of words. */
export class JsonReader {
  i = 0; comments = 0; readonly s: string; readonly loose: boolean; readonly plain: boolean;
  constructor(s: string, loose = false, plain = false) { this.s = s; this.loose = loose; this.plain = plain; if (s.charCodeAt(0) === 0xfeff) this.i = 1; }
  bad(what: string): never { const l = this.s.slice(0, this.i).split('\n').length; throw new Error(`${what} on line ${l}`); }
  gap() {
    const s = this.s; for (;;) {
      const c = s.charCodeAt(this.i); if (c === 32 || c === 10 || c === 13 || c === 9) { this.i++; continue; } if (!this.loose) return;
      if (c === 47 && s[this.i + 1] === '/' || c === 35 && this.plain) { this.comments++; const e = s.indexOf('\n', this.i); this.i = e < 0 ? s.length : e; continue; }
      if (c === 47 && s[this.i + 1] === '*') { this.comments++; const e = s.indexOf('*/', this.i + 2); if (e < 0) this.bad('A comment never ends'); this.i = e + 2; continue; }
      if (c === 0xfeff || c === 0xa0 || c === 11 || c === 12 || c === 0x2028 || c === 0x2029) { this.i++; continue; } return;
    }
  }
  string(): string {
    const s = this.s, q = s[this.i++]; let out = '', from = this.i;
    if (this.plain && q === "'" && s.startsWith("''", this.i)) { const at = this.i - 1, col = at - s.lastIndexOf('\n', at) - 1, e = s.indexOf("'''", at + 3); if (e < 0) this.bad('A text never ends'); this.i = e + 3; return s.slice(at + 3, e).replace(/^[ \t]*\r?\n/, '').replace(/\r?\n[ \t]*$/, '').split('\n').map(l => { let n = 0; while (n < col && (l[n] === ' ' || l[n] === '\t')) n++; return l.slice(n); }).join('\n'); }
    for (;;) {
      const c = s[this.i]; if (c === undefined || c === '\n' && !this.loose) this.bad('A text never ends'); if (c === q) { out += s.slice(from, this.i++); return out; }
      if (c === '\\') { out += s.slice(from, this.i); const e = s[++this.i]; this.i++; if (e === 'u') { const m = /^[\da-f]{4}/i.exec(s.substr(this.i, 4)); if (!m) this.bad('A broken character code'); out += String.fromCharCode(parseInt(m![0], 16)); this.i += 4; } else if (e === 'x' && this.loose) { out += String.fromCharCode(parseInt(s.substr(this.i, 2), 16)); this.i += 2; } else if (e === '\r') { if (s[this.i] === '\n') this.i++; } else if (e !== '\n') out += ESC[e] ?? e; from = this.i; continue; }
      this.i++;
    }
  }
  word(): Json {
    const s = this.s;
    if (this.plain) { let e = s.indexOf('\n', this.i); if (e < 0) e = s.length; const line = s.slice(this.i, e), m = /^(true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[-+]?\d+)?)[ \t]*(?=[,\]}#\r]|\/\/|\/\*|$)/i.exec(line); if (m) { this.i += m[1].length; return m[1] === 'true' ? true : m[1] === 'false' ? false : m[1] === 'null' ? null : num(m[1]); } if (/^[\]}:,]/.test(line) || !line) this.bad('Something is missing'); this.i = e; return line.trim(); }
    const re = /[^\s,\]}:/]+/y; re.lastIndex = this.i; const w = re.exec(s)?.[0] ?? ''; this.i += w.length; if (w === 'true') return true; if (w === 'false') return false; if (w === 'null') return null;
    if (/^-?(0|[1-9]\d*)(\.\d+)?(e[-+]?\d+)?$/i.test(w)) return num(w);
    if (this.loose) { if (/^[-+]?(0x[\da-f]+|\d+\.?\d*(e[-+]?\d+)?|\.\d+(e[-+]?\d+)?)$/i.test(w)) { const n = num(w.replace(/^[-+]/, '')); return typeof n === 'number' ? w[0] === '-' ? -n : n : w; } if (/^[-+]?(Infinity|NaN)$/.test(w)) return w; }
    this.i -= w.length; return this.bad('This is not JSON');
  }
  key(): string { const s = this.s, c = s[this.i]; if (c === '"' || c === "'" && this.loose) return this.string(); if (this.loose) { const re = this.plain ? /[^\s,:[\]{}]+/y : /[\p{L}$_][\p{L}\p{N}\p{M}$_\u200c\u200d]*/uy; re.lastIndex = this.i; const m = re.exec(s); if (m) { this.i += m[0].length; return m[0]; } } return this.bad('A name is missing'); }
  members(o: Obj, end: string, d: number) { for (;;) { this.gap(); if (this.s[this.i] === end) { this.i++; return o; } if (!end && this.i >= this.s.length) return o; const k = this.key(); this.gap(); if (this.s[this.i++] !== ':') { this.i--; this.bad('A colon is missing'); } put(o, k, this.value(d + 1)); this.gap(); const c = this.s[this.i]; if (c === ',') { this.i++; if (!this.loose) { this.gap(); if (this.s[this.i] === end) this.bad('A comma too many'); } } else if (c !== end && !this.plain) this.bad('A comma is missing'); } }
  value(d = 0): Json {
    if (d > DEEP) this.bad('Too many levels'); this.gap(); const c = this.s[this.i];
    if (c === '{') { this.i++; return this.members({}, '}', d); }
    if (c === '[') { this.i++; const a: Json[] = []; for (;;) { this.gap(); if (this.s[this.i] === ']') { this.i++; return a; } a.push(this.value(d + 1)); this.gap(); const x = this.s[this.i]; if (x === ',') { this.i++; if (!this.loose) { this.gap(); if (this.s[this.i] === ']') this.bad('A comma too many'); } } else if (x !== ']' && !this.plain) this.bad('A comma is missing'); } }
    if (c === '"' || c === "'" && this.loose) return this.string(); if (c === undefined) this.bad('The file ends too early'); return this.word();
  }
  whole(): Json { this.gap(); if (this.plain && this.s[this.i] !== '{' && this.s[this.i] !== '[') { const at = this.i; try { return this.members({}, '', 0); } catch { this.i = at; } } const v = this.value(); this.gap(); if (this.i < this.s.length) this.bad('Something follows the end'); return v; }
}

export function strict(s: string): Json { s = s.replace(/^\ufeff/, ''); if (!/\d{16}/.test(s) && !s.includes('"__proto__"')) try { return JSON.parse(s) as Json; } catch { /* the reader says where */ } return new JsonReader(s).whole(); }
/** .json as found in the wild: strict, with comments, or several values one after another. */
export function wild(s: string): { v: Json; how?: 'comments' | 'many' } {
  let first: unknown; try { return { v: strict(s) }; } catch (e) { first = e; }
  try { const r = new JsonReader(s, true), v = r.whole(); return { v, how: r.comments ? 'comments' : undefined }; } catch { /* next */ }
  try { const r = new JsonReader(s), out: Json[] = []; for (;;) { r.gap(); if (r.i >= s.length) break; if (!/[[{]/.test(s[r.i])) throw first; out.push(r.value()); } if (out.length > 1) return { v: out, how: 'many' }; } catch { /* the first reason is the better one */ }
  throw first;
}
