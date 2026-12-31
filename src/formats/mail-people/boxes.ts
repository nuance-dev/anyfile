// Mailboxes: many letters in one file, each program with its own idea of where one ends.
import { ascii, decodeText, Reader } from '../../core/bytes.ts';
import { near } from '../../core/far.ts';
import type { Bytes, Entry, Far, Opened } from '../../core/types.ts';
import { bplist } from '../sketch-xd/plist.ts';
import { heads, parse, show } from './mime.ts';
import { inbox, peek, PEEK, ROWS, type Row } from './inbox.ts';
import { filetime, Names, safe, wall, words } from './text.ts';

interface Mail { size: number; get(): Bytes; readonly head?: string }
const name = (s = '') => { s = words(s); const m = /^\s*"?([^"<]*?)"?\s*<([^>]*)>/.exec(s) ?? /^\s*\S+@\S+\s+\((.+)\)/.exec(s); return safe(m ? m[1] || m[2] : s); };
export function box(list: Mail[], title = 'Mail', facts: Opened['facts'] = {}): Opened {
  if (!list.length) throw new Error('This mailbox is empty.'); if (list.length === 1) return show(parse(list[0].get()), facts);
  const at = new Map<string, Mail>(), names = new Names(), entries: Entry[] = [], rows: Row[] = [];
  for (const m of list) {
    const h = heads(m.head ?? ascii(m.get(), 0, 16384).split(/\r?\n\r?\n/)[0]), who = name(h.get('from')), about = safe(words(h.get('subject') ?? '')) || 'No subject', t = Date.parse((h.get('date') ?? '').replace(/\s*\(.*$/, '')), path = names.of(`${who ? `${who} \u00b7 ` : ''}${about}`, 'eml'), ok = Number.isFinite(t), s = h.get('status'), z = parseInt(h.get('x-mozilla-status') ?? '', 16);
    at.set(path, m); entries.push({ path, size: m.size, date: ok ? t : undefined }); if (list.length <= ROWS) rows.push({ path, who: who || 'Unknown sender', about, at: ok ? wall(t) : undefined, unread: s !== undefined ? !/r/i.test(s) : Number.isFinite(z) ? !(z & 1) : false });
  }
  const order = rows.map((r, i) => [r, list[i]] as const).sort((x, y) => (y[0].at ?? -Infinity) - (x[0].at ?? -Infinity) || 0); for (const [r, m] of order.slice(0, PEEK)) if (m.size < 3e6) try { r.start = peek(parse(m.get())); } catch { /* the line stays shorter */ }
  return inbox(title, rows, entries, { Messages: list.length, ...facts }, p => { const m = at.get(p); if (!m) throw new Error('That message is not in the mailbox.'); return m.get().slice(); });
}
const start = (b: Bytes, i: number, s: string) => { for (let k = 0; k < s.length; k++) if (b[i + k] !== s.charCodeAt(k)) return false; return true; }, skip = (b: Bytes) => { let i = b[0] === 0xef ? 3 : 0; while (b[i] === 10 || b[i] === 13 || b[i] === 32) i++; return i; };
const FROM = /^From (\S+ .*\d{4}|\?\?\?@\?\?\?|\S+\s+\w{3} \w{3}|-|\S*\s*$)/;
/** Lines that begin with "From " part the letters. The same words inside a letter carry a ">", which is taken away again. */
export function mbox(all: Bytes | Far, title?: string): Opened {
  const f = 'get' in all ? all : near(all), cuts: { at: number; from: number; head: string }[] = [], STEP = 2 ** 24, dec = new TextDecoder('latin1'), nl = String.fromCharCode(10);
  /** Is there a letter here? If so its headers are read at once, while they are at hand. */
  const mark = (at: number, b: Bytes) => { const e = b.indexOf(10), l = ascii(b, 0, Math.min(e < 0 ? b.length : e, 200)).trim(); if (!FROM.test(l) || !/^[\w-]+:|^>?From |^\s*$/.test(e < 0 ? '' : ascii(b, e + 1, Math.min(80, b.length - e - 1)))) return; let q = e < 0 ? b.length : e + 1; const from = q; for (let n; q < b.length && (n = b.indexOf(10, q)) >= 0; q = n + 1) if (n - q < 2 && (n === q || b[q] === 13)) break; cuts.push({ at, from: at + from, head: ascii(b, from, q - from) }); };
  const top = skip(f.get(0, 4096)); if (start(f.get(top, 5), 0, 'From ')) mark(top, f.get(top, 16384));
  for (let p = 0; p < f.size; p += STEP) { const low = Math.max(0, p - 7), b = f.get(low, p + STEP - low), s = dec.decode(b); for (let i = s.indexOf(nl + 'From '); i >= 0; i = s.indexOf(nl + 'From ', i + 1)) { const at = low + i + 1; if (at > top && (b[i - 1] === 10 || b[i - 1] === 13 && b[i - 2] === 10) && at > (cuts.at(-1)?.at ?? -1)) mark(at, i + 16385 < b.length ? b.subarray(i + 1, i + 16385) : f.get(at, 16384)); } }   // a line before it is empty
  if (!cuts.length) throw new Error('not a mailbox');
  return box(cuts.map(({ from, head }, k) => { const z = cuts[k + 1]?.at ?? f.size, a = Math.min(from, z); return { size: z - a, get: () => unquote(f.get(a, z - a)), head }; }), title);
}
function unquote(b: Bytes): Bytes { if (!/^>+From /m.test(ascii(b))) return b; const o = new Uint8Array(b.length); let n = 0, line = true; for (let i = 0; i < b.length; i++) { if (line && b[i] === 62) { let j = i; while (b[j] === 62) j++; if (start(b, j, 'From ')) { line = false; continue; } } o[n++] = b[i]; line = b[i] === 10; } return o.subarray(0, n); }
export function mmdf(b: Bytes, title?: string): Opened { const s = ascii(b), list: Mail[] = []; let at = 0; for (const x of s.split(/^\x01\x01\x01\x01\r?\n/m)) { const a = at; at += x.length; while (s.startsWith('\x01', at)) { at = s.indexOf('\n', at) + 1; if (!at) at = s.length; break; } if (x.trim()) { const from = a; list.push({ size: x.length, get: () => b.subarray(from, from + x.length) }); } } return box(list, title); }
/** Emacs. Each letter has a line of labels, sometimes a short copy of its headers, then a mark, then itself. */
export function babyl(b: Bytes, title?: string): Opened {
  const s = ascii(b), list: Mail[] = []; for (const x of s.split('\x1f').slice(1)) { const t = x.replace(/^\x0c?\r?\n/, ''), nl = t.indexOf('\n'); if (nl < 0 || !/^\d/.test(t)) continue; const rest = t.slice(nl + 1), eo = rest.indexOf('*** EOOH ***'); if (eo < 0) continue; const first = rest.slice(0, eo).trim(), after = rest.slice(rest.indexOf('\n', eo) + 1), gap = after.search(/\r?\n\r?\n/), whole = first && t[0] === '1' ? `${first}\n${after.slice(gap < 0 ? 0 : gap)}` : after; const d = new Uint8Array(whole.length); for (let i = 0; i < d.length; i++) d[i] = whole.charCodeAt(i); list.push({ size: d.length, get: () => d }); } return box(list, title);
}
/** The mail server's own box: a page of settings, then letters that say how long they are. */
export function mbx(b: Bytes, title?: string): Opened { const list: Mail[] = []; let i = 2048; while (i < b.length && list.length < 1e6) { const n = b.indexOf(10, i); if (n < 0) break; const m = /^\s*\d{1,2}-\w{3}-\d{4} [\d:]+ [+-]\d{4},(\d+);/.exec(ascii(b, i, Math.min(n - i, 100))); if (!m) break; const a = n + 1, size = +m[1]; if (a + size > b.length) break; list.push({ size, get: () => b.subarray(a, a + size) }); i = a + size; } return box(list, title); }

export function emlx(b: Bytes): Opened {
  const nl = b.indexOf(10), n = parseInt(ascii(b, 0, Math.min(nl, 20))); if (!(n > 0)) throw new Error('not a Mail message'); const d = b.subarray(nl + 1, nl + 1 + n), rest = b.subarray(nl + 1 + n), facts: Opened['facts'] = {};
  try { let flags: number | undefined; if (ascii(rest, 0, 6) === 'bplist') flags = bplist(rest).flags; else { const m = /<key>flags<\/key>\s*<integer>(\d+)/.exec(decodeText(rest)); if (m) flags = +m[1]; } if (flags !== undefined) { const f = [flags & 1 ? '' : 'Unread', flags & 4 ? 'Answered' : '', flags & 16 ? 'Flagged' : '', flags & 64 ? 'Draft' : ''].filter(Boolean).join(', '); if (f) facts.Status = f; } } catch { /* the letter matters more */ }
  return show(parse(d), facts);
}

/** Outlook Express: letters in 512 byte pieces chained together, found through a tree. */
export function dbx(b: Bytes, title?: string): Opened {
  const r = new Reader(b), u32 = (p: number) => r.seek(p).u32(); if (u32(0) !== 0xfe12adcf) throw new Error('not an Outlook Express mailbox'); if (u32(4) !== 0x6f74fdc5) throw new Error('This is the list of folders. The letters are in the files beside it.');
  const list: Mail[] = [], seen = new Set<number>(), todo = [u32(0xe4)];
  const body = (p: number) => { const parts: Bytes[] = [], met = new Set<number>(); let n = 0; while (p && !met.has(p) && p + 16 <= b.length) { met.add(p); const len = r.seek(p + 8).u16(), next = u32(p + 12); parts.push(b.subarray(p + 16, p + 16 + len)); n += len; p = next; } const o = new Uint8Array(n); n = 0; for (const x of parts) { o.set(x, n); n += x.length; } return o; };
  while (todo.length) { const p = todo.pop()!; if (!p || seen.has(p) || p + 24 > b.length || u32(p) !== p) continue; seen.add(p); todo.push(u32(p + 8)); const n = b[p + 17]; for (let i = 0; i < n && p + 36 + i * 12 <= b.length; i++) { const info = u32(p + 24 + i * 12); todo.push(u32(p + 28 + i * 12)); try { one(info); } catch { /* one letter less */ } } }
  function one(p: number) {
    if (u32(p) !== p) return; const n = b[p + 10], data = p + 12 + n * 4, v = new Map<number, number>(), far = new Map<number, number>(); for (let i = 0; i < n; i++) { const e = u32(p + 12 + i * 4), k = e & 127, x = e >>> 8; if (e & 128) v.set(k, x); else far.set(k, data + x); }
    const at = v.get(4) ?? (far.has(4) ? u32(far.get(4)!) : 0); if (!at) return; const text = (k: number) => { const q = far.get(k); return q === undefined ? '' : ascii(b, q, Math.min(500, Math.max(0, b.indexOf(0, q) - q))); }, t = far.get(0x12) ?? far.get(2), ms = t === undefined ? NaN : filetime(u32(t), u32(t + 4)); let size = 0; for (let q = at, k = 0; q && q + 16 <= b.length && k < 1e5; k++) { size += r.seek(q + 8).u16(); q = u32(q + 12); }
    list.push({ size, get: () => body(at), head: `From: ${text(0x0d) || text(0x0e)}\nSubject: ${text(8) || text(5)}\nDate: ${Number.isFinite(ms) ? new Date(ms).toUTCString() : ''}` });
  }
  return box(list, title);
}
