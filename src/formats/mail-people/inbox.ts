// A mailbox the way a mail program lists it: who, what about, the first words, when. Newest first, folder by folder.
import { esc } from '../../core/bytes.ts';
import type { Entry, Opened, View } from '../../core/types.ts';
import { clock, day, MONTHS } from './text.ts';

/** at: the wall clock of the sender, in the UTC fields. main: for things that are not letters, such as a person or an appointment. */
export interface Row { path: string; folder?: string; who?: string; about: string; at?: number; start?: string; unread?: boolean; plain?: boolean }
export const ROWS = 3000, PEEK = 200;
const CSS = `.doc{max-width:46em;font:15px/1.42 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,"Helvetica Neue",Arial,sans-serif;--s:#77787e;--u:#0a7aff}@media (prefers-color-scheme:dark){.doc{--s:#96979d;--u:#3d9bff}}
.doc h1{font-size:22px;letter-spacing:-.015em;margin:0 0 4px;color:inherit}.doc .sum{color:var(--s);margin:0 0 20px}.doc h2{font-size:17px;letter-spacing:-.01em;margin:44px 0 10px;color:inherit}.doc h2 span{font-weight:400;color:var(--s);margin-left:8px;font-variant-numeric:tabular-nums}
.doc section{content-visibility:auto;contain-intrinsic-size:auto 700px}
.doc a.m{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:1px 18px;padding:12px;margin:0 -12px;border-radius:10px;color:inherit;text-decoration:none;position:relative}.doc a.m::after{content:"";position:absolute;inset:auto 12px 0;height:1px;background:color-mix(in srgb,var(--s) 22%,transparent)}.doc a.m:hover{background:color-mix(in srgb,var(--s) 9%,transparent)}
.doc .m b{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.doc .m time{color:var(--s);font-size:13px;line-height:21px;font-variant-numeric:tabular-nums;white-space:nowrap}.doc .m span{grid-column:1/-1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.doc .m i{grid-column:1/-1;font-style:normal;color:var(--s);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
.doc .m.new b::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--u);margin-right:8px;vertical-align:1px}`;
const short = (t: number, year: number) => { const d = new Date(t), y = d.getUTCFullYear(); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}${y === year ? `, ${clock(t)}` : ` ${y}`}`; };
/** The first words of a letter, without the quoting and the rules people draw. */
export const peek = (l: { text?: string; html?: string }) => (l.text?.trim() ? l.text.slice(0, 6000) : (l.html ?? '').slice(0, 60000).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(style|script|title|head)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&'))
  .split('\n').filter(x => !/^\s*(>|[-_=*]{4,}\s*$)/.test(x)).join(' ').replace(/\bOn \S[^\n]{6,120} wrote:.*$/, '').replace(/[\s\u200b-\u200f\u034f\ufeff]+/g, ' ').trim().slice(0, 220);

export function inbox(title: string, rows: Row[], entries: Entry[], facts: Opened['facts'], read: Opened['read']): Opened {
  const files: View = { kind: 'files', entries }; if (rows.length > ROWS || !rows.length) return { view: files, facts, read };
  const ats = rows.map(r => r.at).filter((t): t is number => t !== undefined && Number.isFinite(t)), a = Math.min(...ats), z = Math.max(...ats), year = ats.length ? new Date(z).getUTCFullYear() : 0, groups = new Map<string, Row[]>(); for (const r of rows) { const g = groups.get(r.folder ?? ''); g ? g.push(r) : groups.set(r.folder ?? '', [r]); }
  const n = rows.length, out = [`<h1>${esc(title)}</h1><p class="sum">${n.toLocaleString('en')} ${rows.some(r => r.plain) ? n === 1 ? 'item' : 'items' : n === 1 ? 'message' : 'messages'}${ats.length ? `, ${day(a, false)}${day(a) === day(z) ? '' : ` to ${day(z, false)}`}` : ''}</p>`];
  for (const [name, list] of groups) {
    if (name) out.push(`<h2>${esc(name.split('/').join(' \u203a '))}<span>${list.length.toLocaleString('en')}</span></h2>`);
    if (list.some(r => !r.plain)) list.sort((x, y) => (y.at ?? -Infinity) - (x.at ?? -Infinity) || 0);
    for (let i = 0; i < list.length; i += 40) out.push(`<section>${list.slice(i, i + 40).map(r => `<a class="m${r.unread ? ' new' : ''}" href="${esc(r.path.split('/').map(encodeURIComponent).join('/'))}"><b>${esc(r.who || r.about)}</b><time>${r.at !== undefined && Number.isFinite(r.at) ? short(r.at, year) : ''}</time>${r.who ? `<span>${esc(r.about)}</span>` : ''}${r.start ? `<i>${esc(r.start)}</i>` : ''}</a>`).join('')}</section>`);
  }
  return { view: { kind: 'doc', html: out.join('\n'), css: CSS }, facts, read, also: [{ name: 'Files', view: files }] };
}
