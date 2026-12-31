import { ascii, decodeText } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

const utf8 = new TextEncoder(), NAMES: Record<string, string> = { 'ansi_x3.4-1968': 'windows-1252', cp850: 'windows-1252', 'cp-850': 'windows-1252', utf8: 'utf-8', 'unicode-1-1-utf-8': 'utf-8', cp932: 'shift_jis', cp936: 'gbk', cp949: 'euc-kr', cp950: 'big5', 'x-gbk': 'gbk', 'iso-8859-8-i': 'iso-8859-8', unicode: 'utf-16le', ansi: 'windows-1252' };
export const bytesOf = (s: string) => utf8.encode(s);
/** One byte per character, for text that was read as Latin-1. */
export const raw = (s: string) => { const o = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i); return o; };
export function decode(b: Bytes, charset = ''): string {
  const c = charset.trim().toLowerCase().replace(/^["']|["']$/g, ''); if (c === 'utf-7') return utf7(ascii(b)); if (!c || c === 'us-ascii' || c === 'unknown-8bit' || c === 'x-unknown') return decodeText(b);
  const n = NAMES[c] ?? c.replace(/^cp-?(125\d|866|874)$/, 'windows-$1').replace('windows-866', 'ibm866'); try { return new TextDecoder(n).decode(b); } catch { return decodeText(b); }
}
const utf7 = (s: string) => s.replace(/\+([A-Za-z0-9+/]*)-?/g, (_, x: string) => { if (!x) return '+'; const b = unb64(x); let o = ''; for (let i = 0; i + 1 < b.length; i += 2) o += String.fromCharCode(b[i] << 8 | b[i + 1]); return o; });
/** Windows code page numbers, as Outlook stores them. */
export const page = (n?: number) => !n || n === 20127 ? '' : n === 65001 ? 'utf-8' : n === 65000 ? 'utf-7' : n === 1200 ? 'utf-16le' : n === 932 ? 'shift_jis' : n === 936 ? 'gbk' : n === 949 ? 'euc-kr' : n === 950 ? 'big5' : n === 20866 ? 'koi8-r' : n === 21866 ? 'koi8-u' : n === 50220 || n === 50221 || n === 50222 ? 'iso-2022-jp' : n === 51932 ? 'euc-jp' : n === 54936 ? 'gb18030' : n >= 28591 && n <= 28606 ? `iso-8859-${n - 28590}` : `windows-${n}`;

const B64 = new Int8Array(256).fill(-1); [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((c, i) => { B64[c.charCodeAt(0)] = i; }); B64[45] = 62; B64[95] = 63;
/** Count or emit complete bytes as digits arrive. MIME line breaks can even precede padding. */
function scan64(s: string, out?: Uint8Array): number {
  let n = 0, a = 0, bits = 0;
  for (let i = 0; i < s.length; i++) {
    const v = B64[s.charCodeAt(i)];
    if (v === undefined || v < 0) { if (s[i] === '=') bits = a = 0; continue; }
    a = a << 6 | v; bits += 6;
    if (bits >= 8) { bits -= 8; if (out) out[n] = a >> bits & 255; n++; }
  }
  return n;
}
export const base64Size = (s: string) => scan64(s);
export function unb64(s: string): Uint8Array {
  const out = new Uint8Array(base64Size(s));
  scan64(s, out);
  return out;
}
export function b64(b: Bytes): string { let s = ''; for (let i = 0; i < b.length; i += 24573) s += btoa(String.fromCharCode(...b.subarray(i, i + 24573))); return s; }
export function unqp(s: string, head = false): Uint8Array { return raw((head ? s.replace(/_/g, ' ') : s.replace(/[ \t]+(?=\r?\n|$)/g, '').replace(/=\r?\n/g, '')).replace(/=([\da-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))); }

/** Header words: =?utf-8?B?...?=. Neighbours in one charset are joined first, since a letter may be cut between them. */
export function words(s: string): string {
  if (/[\x80-\xff]/.test(s) && !/[^\x00-\xff]/.test(s)) s = decodeText(raw(s)); if (!s.includes('=?')) return s;
  return s.replace(/(=\?[^?\s]+\?[bq]\?[^?]*\?=)\s+(?==\?[^?\s]+\?[bq]\?)/gi, '$1').replace(/(?:=\?[^?\s]+\?[bq]\?[^?]*\?=)+/gi, run => { const out: { c: string; b: number[] }[] = []; for (const m of run.matchAll(/=\?([^?\s]+)\?([bq])\?([^?]*)\?=/gi)) { const c = m[1].split('*')[0].toLowerCase(), b = /b/i.test(m[2]) ? unb64(m[3]) : unqp(m[3], true), l = out.at(-1); if (l?.c === c && !/2022/.test(c)) for (const x of b) l.b.push(x); else out.push({ c, b: [...b] }); } return out.map(x => decode(Uint8Array.from(x.b), x.c)).join(''); });
}

/** A line of a card or a calendar: NAME;PARAM=a,b:value. Works for versions 1 to 4. */
export interface Line { name: string; group?: string; p: Record<string, string[]>; v: string }
export function lines(text: string): Line[] {
  const src = text.replace(/^\ufeff/, '').split(/\r*\n|\r/), out: Line[] = [];
  for (let i = 0; i < src.length; i++) {
    let l = src[i]; if (!l.trim()) continue; const colon = split(l); const soft = colon > 0 && /;(ENCODING=)?QUOTED-PRINTABLE/i.test(l.slice(0, colon)); const parts = [l];
    if (soft) while (parts.at(-1)!.endsWith('=') && i + 1 < src.length) { parts[parts.length - 1] = parts.at(-1)!.slice(0, -1); parts.push(src[++i]); }
    while (i + 1 < src.length && (src[i + 1][0] === ' ' || src[i + 1][0] === '\t')) parts.push(src[++i].slice(1)); l = parts.join('');
    const c = split(l); if (c < 0) continue; const [h, ...ps] = cut(l.slice(0, c), ';'), dot = h.lastIndexOf('.'), p: Line['p'] = {};
    for (const x of ps) {
      const e = x.indexOf('='), k = e < 0 ? (/^(quoted-printable|base64|b|8bit)$/i.test(x) ? 'ENCODING' : 'TYPE') : x.slice(0, e).trim().toUpperCase();
      const values = p[k] ??= [];
      // RFC 6868 escapes consume two characters once. In ^^n the n is literal.
      for (const v of cut(e < 0 ? x : x.slice(e + 1), ',')) values.push(v.replace(/^"|"$/g, '').replace(/\^([\^n'])/g, (_, c) => c === 'n' ? '\n' : c === "'" ? '"' : '^'));
    }
    let v = l.slice(c + 1); if (/quoted-printable/i.test(p.ENCODING?.[0] ?? '')) v = decode(/[^\x00-\xff]/.test(v) ? bytesOf(v.replace(/=([\da-f]{2})/gi, (_, x) => String.fromCharCode(parseInt(x, 16)))) : unqp(v), p.CHARSET?.[0] ?? 'utf-8').replace(/\r\n?/g, '\n');
    out.push({ name: h.slice(dot + 1).trim().toUpperCase(), group: dot > 0 ? h.slice(0, dot) : undefined, p, v });
  }
  return out;
}
const split = (l: string) => { let q = false; for (let i = 0; i < l.length; i++) { if (l[i] === '"') q = !q; else if (l[i] === ':' && !q) return i; } return l.indexOf(':'); };
export function cut(s: string, by: string): string[] { const o: string[] = []; let q = false, a = 0; for (let i = 0; i < s.length; i++) { if (s[i] === '\\') i++; else if (s[i] === '"') q = !q; else if (s[i] === by && !q) { o.push(s.slice(a, i)); a = i + 1; } } o.push(s.slice(a)); return o; }
/** Cut a value with structure, where a quote is only a quote. */
export const fields = (s: string, by = ';') => { const o: string[] = []; let a = 0; for (let i = 0; i < s.length; i++) { if (s[i] === '\\') i++; else if (s[i] === by) { o.push(s.slice(a, i)); a = i + 1; } } o.push(s.slice(a)); return o.map(plain); };
export const plain = (s: string) => s.replace(/\\([\\;,:nN"])/g, (_, c: string) => c === 'n' || c === 'N' ? '\n' : c).trim();

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Moments are kept as the wall clock showed them, in the UTC fields of a Date. */
export const wall = (ms: number, tz?: string): number => { if (!Number.isFinite(ms) || Math.abs(ms) > 8e15) return NaN; if (tz) try { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(ms).map(x => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second); } catch { /* a zone nobody knows */ } return ms - new Date(ms).getTimezoneOffset() * 60000; };
export const clock = (t: number) => { const d = new Date(t); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
export const day = (t: number, week = true) => { const d = new Date(t); return `${week ? `${DAYS[d.getUTCDay()]}, ` : ''}${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
/** FILETIME: tenths of microseconds since 1601. */
export const filetime = (lo: number, hi: number) => (hi * 4294967296 + lo) / 1e4 - 11644473600000;
export const safe = (s: string) => s.replace(/[\x00-\x1f\x7f/\\]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
/** Names in one folder must differ, or the second cannot be opened. */
export class Names { private seen = new Map<string, number>(); of(path: string, ext: string) { const k = path.toLowerCase() + ext, n = (this.seen.get(k) ?? 0) + 1; this.seen.set(k, n); return n > 1 ? `${path} (${n}).${ext}` : `${path}.${ext}`; } }
