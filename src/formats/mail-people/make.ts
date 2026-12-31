// Contacts and meetings taken out of a mailbox become the small files every other program reads.
import type { View } from '../../core/types.ts';
import { b64, bytesOf } from './text.ts';
const q = (s = '') => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1'), stamp = (d: Date, all?: boolean) => d.toISOString().replace(/[-:]|\.\d+/g, '').slice(0, all ? 8 : 16);
export function makeVcf(c: Extract<View, { kind: 'cards' }>['cards'][number]): Uint8Array {
  const o = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${q(c.title)}`, `N:${q(c.title)};;;;`]; for (const [k, v] of c.lines) { if (k === 'Company') o.push(`ORG:${q(v)}`); else if (k === 'Title') o.push(`TITLE:${q(v)}`); else if (k === 'Email') o.push(`EMAIL:${q(v)}`); else if (/address/i.test(k)) o.push(`ADR;TYPE=${/home/i.test(k) ? 'HOME' : 'WORK'}:;;${q(v)};;;;`); else if (k === 'Web') o.push(`URL:${v}`); else if (k === 'Birthday') o.push(`BDAY:${q(v)}`); else if (k === 'Note') o.push(`NOTE:${q(v)}`); else if (k !== 'Kind') o.push(`TEL;TYPE=${/mobile/i.test(k) ? 'CELL' : /home fax/i.test(k) ? 'HOME,FAX' : /fax/i.test(k) ? 'FAX' : /home/i.test(k) ? 'HOME' : /main/i.test(k) ? 'MAIN' : /pager/i.test(k) ? 'PAGER' : 'WORK'}:${q(v)}`); }
  if (c.image?.blob) o.push(`PHOTO;ENCODING=b;TYPE=JPEG:${b64(c.image.blob.data)}`); return bytesOf([...o, 'END:VCARD', ''].join('\r\n'));
}
export function makeIcs(e: { title: string; start?: Date; end?: Date; due?: Date; all?: boolean; place?: string; note?: string; task?: boolean }): Uint8Array {
  const d = (k: string, x?: Date) => x ? [e.all || e.task ? `${k};VALUE=DATE:${stamp(x, true)}` : `${k}:${stamp(x)}`] : [], t = e.task ? 'VTODO' : 'VEVENT'; return bytesOf(['BEGIN:VCALENDAR', 'VERSION:2.0', `BEGIN:${t}`, `SUMMARY:${q(e.title)}`, ...d('DTSTART', e.start), ...(e.task ? d('DUE', e.due) : d('DTEND', e.end)), ...(e.place ? [`LOCATION:${q(e.place)}`] : []), ...(e.note ? [`DESCRIPTION:${q(e.note)}`] : []), `END:${t}`, 'END:VCALENDAR', ''].join('\r\n'));
}
