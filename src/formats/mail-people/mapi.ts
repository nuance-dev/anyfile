// What Outlook writes in .msg, .oft, .pst, .ost and winmail.dat: the same numbered properties in five wrappings.
import type { Bytes, Opened, View } from '../../core/types.ts';
import { write, type File, type Letter } from './mime.ts';
import { rtf, unpack } from './rtf.ts';
import { clock, day, decode, page, safe, wall } from './text.ts';
import { makeIcs, makeVcf } from './make.ts';

export type Value = string | number | boolean | Bytes | Date | undefined;
/** Numbered properties; those with a name of their own sit at 0x10000 + their number, so 0x18208 is a meeting's place. */
export type Props = Map<number, Value>;
export interface Item { p: Props; people: Props[]; files: { p: Props; inner?: () => Item }[] }
const NAMED = new Set(['00062004-0000-0000-c000-000000000046', '00062002-0000-0000-c000-000000000046', '00062003-0000-0000-c000-000000000046', '00062008-0000-0000-c000-000000000046', '0006200e-0000-0000-c000-000000000046']);
export const lid = (set: string, id: number) => NAMED.has(set) ? 0x10000 + id : 0;
const str = (p: Props, ...ids: number[]) => { for (const i of ids) { const v = p.get(i); if (typeof v === 'string' && v.replace(/\0/g, '').trim()) return v.replace(/\0+$/, ''); } return ''; }, num = (p: Props, i: number) => { const v = p.get(i); return typeof v === 'number' ? v : undefined; }, date = (p: Props, ...ids: number[]) => { for (const i of ids) { const v = p.get(i); if (v instanceof Date && Number.isFinite(+v) && v.getUTCFullYear() < 4500 && v.getUTCFullYear() > 1601) return v; } };
const smtp = (s: string) => /^[^@\s]+@[^@\s]+$/.test(s) ? s : '', person = (name: string, at: string) => { name = name.replace(/^'(.*)'$/, '$1'); at = smtp(at); return !at || name === at ? name || at : name ? `${/[,;<>"@]/.test(name) ? `"${name.replace(/"/g, '')}"` : name} <${at}>` : at; };
export const subject = (s: string) => s.replace(/^\x01./s, '');
export const kindOf = (p: Props) => str(p, 0x1a).toLowerCase();
export const sender = (p: Props) => str(p, 0x42, 0xc1a) || smtp(str(p, 0x5d02, 0x5d01, 0x65, 0xc1f));

const weigh = (get: () => Bytes) => { try { return get().length; } catch { return 0; } };
export function letter(it: Item): Letter {
  const { p, people, files } = it, cp = page(num(p, 0x3fde)) || page(num(p, 0x3ffd)), h = p.get(0x1013); let html = typeof h === 'string' ? h : h instanceof Uint8Array ? decode(h, cp || /charset=["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(h.subarray(0, 2000)))?.[1]) : undefined, text = str(p, 0x1000) || undefined;
  const r = p.get(0x1009); if (!html && r instanceof Uint8Array) try { const x = rtf(unpack(r)); if (x.html && (!text || /<(a|b|i|img|table|ul|ol|span|font)\b/i.test(x.html))) html = x.html; text ||= x.text; } catch { /* the plain text stays */ }
  const list = (t: number) => people.filter(x => (num(x, 0xc15) ?? 1) === t).map(x => person(str(x, 0x3001, 0x5ff6, 0x3a20), str(x, 0x39fe, 0x5d09, 0x3003))).filter(Boolean).join(', '), when = date(p, 0x39, 0xe06, 0x3007);
  const from = person(str(p, 0x42, 0xc1a), str(p, 0x5d02, 0x5d01, 0x65, 0xc1f)), out: File[] = [];
  for (const f of files) {
    const q = f.p, d = q.get(0x3701), n = str(q, 0x3707, 0x3704, 0x3001), cid = str(q, 0x3712) || undefined; if (f.inner && !(d instanceof Uint8Array)) { let made: Bytes | null = null; const get = () => { if (!made) made = saved(f.inner!()).bytes; return made; }; let name = 'Message.eml'; try { name = file(f.inner().p, false); } catch { continue; } out.push({ path: name, size: num(q, 0xe20) || weigh(get), data: get }); continue; }
    if (d instanceof Uint8Array) out.push({ path: n || `File${str(q, 0x3703)}`, size: d.length, data: () => d, cid, type: str(q, 0x370e) || undefined });
  }
  return { from: from || undefined, to: list(1) || str(p, 0xe04) || undefined, cc: list(2) || str(p, 0xe03) || undefined, subject: subject(str(p, 0x37, 0xe1d, 0x70)) || undefined, date: when?.toUTCString().replace('GMT', '+0000'), html, text, files: out };
}
const phones: [number, string][] = [[0x3a1c, 'Mobile'], [0x3a08, 'Work'], [0x3a1b, 'Work 2'], [0x3a09, 'Home'], [0x3a1a, 'Main'], [0x3a24, 'Fax'], [0x3a25, 'Home fax'], [0x3a21, 'Pager'], [0x3a1f, 'Other phone']];
function body(it: Item) { const l = letter({ ...it, files: [] }); return (l.text ?? (l.html ?? '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<(br|\/p|\/div)[^>]*>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')).replace(/\r\n?/g, '\n').trim(); }
/** Contacts, meetings, tasks and notes are kept as letters too, but are no letters. */
export function card(it: Item): Extract<View, { kind: 'cards' }>['cards'][number] | null {
  const { p } = it, k = kindOf(p), L: [string, string][] = [], add = (n: string, v?: string | false) => { if (v && v.trim()) L.push([n, v.trim()]); }, span = (a?: Date, b?: Date, all?: boolean) => { if (!a) return ''; const x = wall(+a), y = b ? wall(+b) : NaN; return all ? day(x) : `${day(x)}, ${clock(x)}${Number.isFinite(y) && y > x ? ` to ${day(y) === day(x) ? '' : `${day(y)}, `}${clock(y)}` : ''}`; };
  if (k.startsWith('ipm.contact')) {
    add('Company', str(p, 0x3a16)); add('Title', str(p, 0x3a17)); for (const [i, n] of phones) add(n, str(p, i)); for (const i of [0x18083, 0x18093, 0x180a3]) add('Email', smtp(str(p, i))); if (!L.some(l => l[0] === 'Email')) add('Email', smtp(str(p, 0x3003)));
    add('Home address', str(p, 0x1801a)); add('Work address', str(p, 0x1801b)); if (!L.some(l => / address/.test(l[0]))) add('Address', [str(p, 0x3a29), [str(p, 0x3a27), str(p, 0x3a28), str(p, 0x3a2a)].filter(Boolean).join(' '), str(p, 0x3a26)].filter(Boolean).join('\n')); add('Web', str(p, 0x1802b, 0x3a51)); const b = date(p, 0x3a42); add('Birthday', b && day(+b, false)); add('Note', body(it));
    const pic = it.files.find(f => /^ContactPicture/i.test(str(f.p, 0x3707, 0x3704)))?.p.get(0x3701); return { title: str(p, 0x3001) || [str(p, 0x3a06), str(p, 0x3a11)].filter(Boolean).join(' ') || subject(str(p, 0x37)) || str(p, 0x3a16), lines: L, image: pic instanceof Uint8Array ? { w: 0, h: 0, blob: { type: 'image/jpeg', data: pic } } : undefined };
  }
  if (/^ipm\.(appointment|schedule\.meeting)/.test(k) && date(p, 0x1820d, 0x60)) { add('When', span(date(p, 0x1820d, 0x60), date(p, 0x1820e, 0x61), p.get(0x18215) === true)); add('Where', str(p, 0x18208)); add('From', k.includes('schedule') && letter({ ...it, files: [] }).from || ''); const l = it.people.map(x => str(x, 0x3001)).filter(Boolean); add('People', l.join(', ')); add('Note', body(it)); return { title: subject(str(p, 0x37)) || 'Meeting', lines: L }; }
  if (k.startsWith('ipm.task') && !k.includes('request')) { const s = num(p, 0x18101), a = date(p, 0x18104), d = date(p, 0x18105); add('Start', a && day(+a)); add('Due', d && day(+d)); add('Status', s === undefined ? '' : ['Not started', 'In progress', 'Done', 'Waiting', 'Put off'][s]); const c = num(p, 0x18102); add('Complete', c && c < 1 ? `${Math.round(c * 100)}%` : ''); add('Note', body(it)); return { title: subject(str(p, 0x37)) || 'Task', lines: L }; }
  if (k.startsWith('ipm.stickynote')) return { title: subject(str(p, 0x37)) || 'Note', lines: [['', body(it)]] };
  if (k.startsWith('ipm.distlist')) { return { title: str(p, 0x3001) || subject(str(p, 0x37)) || 'Group', lines: body(it) ? [['Note', body(it)]] : [['Kind', 'Group of contacts']] }; }
  return null;
}
/** What to call an item in a list. */
export function file(p: Props, withSender = true) { const k = kindOf(p), s = safe(subject(str(p, 0x37, 0xe1d, 0x70))), n = k.startsWith('ipm.contact') || k.startsWith('ipm.distlist') ? safe(str(p, 0x3001)) || s : s, who = safe(sender(p)); return `${withSender && who && isMail(k) ? `${who} \u00b7 ` : ''}${n || 'No subject'}.${endOf(k)}`; }
const isMail = (k: string) => !/^ipm\.(contact|distlist|appointment|task|stickynote|activity)/.test(k);
export const endOf = (k: string) => /^ipm\.(contact|distlist)/.test(k) ? 'vcf' : /^ipm\.(appointment|task(?!request)|activity)/.test(k) ? 'ics' : k.startsWith('ipm.stickynote') ? 'txt' : 'eml';
export function saved(it: Item): { bytes: Uint8Array } { const k = kindOf(it.p), c = card(it), e = endOf(k); if (c && e === 'vcf') return { bytes: makeVcf(c) }; if (c && e === 'txt') return { bytes: new TextEncoder().encode(body(it)) }; if (c && e === 'ics') return { bytes: makeIcs({ title: c.title!, start: date(it.p, 0x1820d, 0x60, 0x18104, 0x18105), end: date(it.p, 0x1820e, 0x61), due: date(it.p, 0x18105), all: it.p.get(0x18215) === true, place: str(it.p, 0x18208), note: body(it), task: k.startsWith('ipm.task') }) }; return { bytes: write(letter(it)) }; }
export type Shown = Opened;
