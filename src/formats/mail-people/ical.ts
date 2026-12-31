// Calendars in all their spellings: iCalendar, the older vCalendar, the JSON and XML forms, and Outlook's list of holidays.
import { decodeText, Xml } from '../../core/bytes.ts';
import type { Bytes, Opened, View } from '../../core/types.ts';
import { month, PAGE, tile, type Shown } from './month.ts';
import { clock, cut, day, lines, plain, wall, type Line } from './text.ts';

interface Comp { name: string; props: Line[]; kids: Comp[] }
interface Ev { kind: string; title: string; start: number; end: number; all: boolean; place: string; note: string; who: string[]; by: string; url: string; state: string; tag: string; colour: string; rule?: Rule; ex: Set<number>; more: number[]; uid: string; rid: number; due: number; done: string; zone: string }
interface Rule { freq: string; weekStart: number; every: number; count: number; until: number; days: { n: number; d: number }[]; dates: number[]; months: number[]; pos: number[] }
const DAY = 864e5, WEEK = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function grow(ls: Line[]): Comp { const root: Comp = { name: '', props: [], kids: [] }, st = [root]; for (const l of ls) { const top = st[st.length - 1]; if (l.name === 'BEGIN') { const c: Comp = { name: l.v.trim().toUpperCase(), props: [], kids: [] }; top.kids.push(c); if (st.length < 20) st.push(c); } else if (l.name === 'END') { const n = l.v.trim().toUpperCase(); for (let i = st.length - 1; i > 0; i--) if (st[i].name === n) { st.length = i; break; } } else top.props.push(l); } return root; }
/** [["vcalendar", [["summary", {}, "text", "..."]], [children]]] */
function jcal(x: unknown): Comp { const a = x as [string, [string, Record<string, unknown>, string, ...unknown[]][], unknown[]]; if (!Array.isArray(a) || typeof a[0] !== 'string' || !Array.isArray(a[1])) throw new Error('not a calendar'); return { name: a[0].toUpperCase(), props: a[1].map(([n, p, t, ...v]) => prop(n, Object.fromEntries(Object.entries(p ?? {}).map(([k, y]) => [k.toUpperCase(), [y].flat().map(String)])), t, v)), kids: (a[2] ?? []).slice(0, 1e5).map(jcal) }; }
const prop = (n: string, p: Line['p'], t: string, v: unknown[]): Line => { if (t === 'date') p.VALUE = ['DATE']; const one = (x: unknown): string => x && typeof x === 'object' && !Array.isArray(x) ? Object.entries(x).map(([k, y]) => `${k.toUpperCase()}=${[y].flat().join(',').toUpperCase()}`).join(';') : Array.isArray(x) ? x.map(one).join(t === 'period' ? '/' : ';') : String(x); return { name: n.toUpperCase(), p, v: v.map(x => /^date|^period/.test(t) ? one(x).replace(/(\d)-(?=\d)/g, '$1').replace(/:/g, '') : t === 'recur' ? one(x).replace(/UNTIL=([\d\-T:Z]+)/, (_, u) => `UNTIL=${u.replace(/[-:]/g, '')}`) : t === 'text' ? one(x).replace(/([\\,;])/g, '\\$1').replace(/\n/g, '\\n') : one(x)).join(',') }; };
function xcal(e: Xml): Comp { const props = (e.one('properties')?.nodes ?? []).map(n => { const p: Line['p'] = {}; for (const q of n.one('parameters')?.nodes ?? []) p[q.tag.replace(/^.*:/, '').toUpperCase()] = q.nodes.map(k => k.text.trim()); const vs = n.nodes.filter(k => !k.is('parameters')), t = vs[0]?.tag.replace(/^.*:/, '') ?? 'text'; return prop(n.tag.replace(/^.*:/, ''), p, t, vs.map(k => t === 'recur' ? k.nodes.reduce<Record<string, string[]>>((o, x) => { (o[x.tag.replace(/^.*:/, '')] ??= []).push(x.text.trim()); return o; }, {}) : t === 'period' ? k.nodes.map(x => x.text.trim()) : k.text.trim())); }); return { name: e.tag.replace(/^.*:/, '').toUpperCase(), props, kids: (e.one('components')?.nodes ?? []).map(xcal) }; }

const span = (s: string) => { const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(s.trim()); return m ? (m[1] === '-' ? -1 : 1) * ((+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * DAY + +(m[4] ?? 0) * 36e5 + +(m[5] ?? 0) * 6e4 + +(m[6] ?? 0) * 1e3) : 0; };
/** A time as the calendar's owner sees it. Times fixed to UTC move to the calendar's zone, or to yours. */
function time(s: string, tz?: string): { t: number; all: boolean } { const m = /^\s*(\d{4})-?(\d\d)-?(\d\d)(?:T(\d\d):?(\d\d)(?::?(\d\d))?(?:\.\d+)?(Z)?)?/i.exec(s); if (!m) return { t: NaN, all: false }; const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)); return { t: m[7] ? wall(t, tz) : t, all: m[4] === undefined }; }
function rule(s: string, tz?: string): Rule | undefined {
  const r: Rule = { freq: '', weekStart: 1, every: 1, count: 0, until: NaN, days: [], dates: [], months: [], pos: [] }, days = (v: string) => v.split(',').flatMap(x => { const m = /^([+-]?\d+)?\s*(SU|MO|TU|WE|TH|FR|SA)$/i.exec(x.trim()); return m ? [{ n: +(m[1] ?? 0), d: WEEK.indexOf(m[2].toUpperCase()) }] : []; }), nums = (v: string) => v.split(',').map(Number).filter(n => Number.isInteger(n) && n);
  const old = /^(D|W|MP|MD|YM|YD)(\d+)\s*(.*)$/i.exec(s.trim()); if (old) {   // vCalendar 1.0: "W2 MO WE #10"
    r.freq = ({ D: 'DAILY', W: 'WEEKLY', M: 'MONTHLY', Y: 'YEARLY' } as Record<string, string>)[old[1][0].toUpperCase()]; r.every = +old[2] || 1; r.count = 2; let nth: number[] = [];
    for (const t of old[3].split(/\s+/)) { if (/^#\d+$/.test(t)) r.count = +t.slice(1); else if (/^\d{8}T/.test(t)) { r.until = time(t, tz).t; r.count = 0; } else if (/^\d[+-]$/.test(t)) nth.push(t[1] === '-' ? -+t[0] : +t[0]); else if (/^(SU|MO|TU|WE|TH|FR|SA)$/i.test(t)) { const d = WEEK.indexOf(t.toUpperCase()); if (/mp/i.test(old[1]) && nth.length) for (const n of nth) r.days.push({ n, d }); else r.days.push({ n: 0, d }); } else if (/^\d+$/.test(t)) (/ym/i.test(old[1]) ? r.months : /md/i.test(old[1]) ? r.dates : []).push(+t); } nth = []; return r;
  }
  for (const x of s.split(';')) {
    const [k, v = ''] = x.split('=');
    switch (k.trim().toUpperCase()) {
      case 'FREQ': r.freq = v.toUpperCase(); break;
      case 'INTERVAL': r.every = Math.max(1, +v || 1); break;
      case 'COUNT': r.count = +v || 0; break;
      case 'UNTIL': { const u = time(v, tz); r.until = u.all ? u.t + DAY - 1 : u.t; break; }
      case 'WKST': { const d = WEEK.indexOf(v.trim().toUpperCase()); if (d >= 0) r.weekStart = d; break; }
      case 'BYDAY': r.days = days(v); break;
      case 'BYMONTHDAY': r.dates = nums(v); break;
      case 'BYMONTH': r.months = nums(v); break;
      case 'BYSETPOS': r.pos = nums(v);
    }
  }
  return /^(DAILY|WEEKLY|MONTHLY|YEARLY)$/.test(r.freq) ? r : undefined;
}
/** When a series happens, up to a last day. */
function* series(start: number, r: Rule, last: number): Generator<number> {
  const s = new Date(start), tod = start - Math.floor(start / DAY) * DAY, Y = s.getUTCFullYear(), M = s.getUTCMonth(), D = s.getUTCDate(), end = Math.min(last, Number.isNaN(r.until) ? Infinity : r.until); let n = 0;
  const monthLength = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const dates = new Set<number>();
  for (const date of r.dates) if (Math.abs(date) <= 31) dates.add(date);
  const matchesDate = (d: number, len: number) => dates.has(d) || dates.has(d - len - 1);
  // Anchor intervals and order BYDAY candidates relative to WKST before applying BYSETPOS.
  const offset = (day: number) => (day - r.weekStart + 7) % 7, firstWeek = start - offset(s.getUTCDay()) * DAY;
  const weekdays = new Set<number>();
  if (r.freq === 'WEEKLY') {
    for (const day of r.days) weekdays.add(offset(day.d));
    if (!weekdays.size) weekdays.add(offset(s.getUTCDay()));
  }
  const offsets = [...weekdays].sort((a, b) => a - b);
  const inMonth = (y: number, m: number): number[] => { const a = Date.UTC(y, m, 1), len = monthLength(y, m), out: number[] = []; for (let d = 1; d <= len; d++) { const w = (new Date(a).getUTCDay() + d - 1) % 7; if (r.dates.length && !matchesDate(d, len)) continue; if (r.days.length && !r.days.some(x => x.d === w && (!x.n || (x.n > 0 ? Math.ceil(d / 7) === x.n : Math.ceil((len - d + 1) / 7) === -x.n)))) continue; if (!r.days.length && !r.dates.length && d !== D) continue; out.push(a + (d - 1) * DAY + tod); } return out; };
  for (let i = 0; i < 40000; i++) {
    let set: number[] = [], from: number; const k = i * r.every;
    if (r.freq === 'DAILY') {
      from = start + k * DAY; const d = new Date(from);
      if ((!r.months.length || r.months.includes(d.getUTCMonth() + 1)) && (!r.days.length || r.days.some(x => x.d === d.getUTCDay())) && (!r.dates.length || matchesDate(d.getUTCDate(), monthLength(d.getUTCFullYear(), d.getUTCMonth())))) set = [from];
    }
    else if (r.freq === 'WEEKLY') { from = firstWeek + k * 7 * DAY; set = offsets.map(d => from + d * DAY).filter(t => !r.months.length || r.months.includes(new Date(t).getUTCMonth() + 1)); }
    else if (r.freq === 'MONTHLY') { from = Date.UTC(Y, M + k, 1); const m = new Date(from); if (!r.months.length || r.months.includes(m.getUTCMonth() + 1)) set = inMonth(m.getUTCFullYear(), m.getUTCMonth()); }
    else { from = Date.UTC(Y + k, 0, 1); set = (r.months.length ? [...r.months].sort((a, b) => a - b) : [M + 1]).flatMap(m => inMonth(Y + k, m - 1)); }
    if (r.pos.length) set = r.pos.map(p => set[p > 0 ? p - 1 : set.length + p]).filter(x => x !== undefined).sort((a, b) => a - b);
    if (from > end) return; for (const t of set) { if (t < start) continue; if (t > end || r.count && n >= r.count) return; n++; yield t; }
  }
}

const who = (l: Line) => (l.p.CN?.[0] || l.v.replace(/^mailto:/i, '')).trim();
function events(c: Comp, tz: string | undefined, cal: string, out: Ev[]) {
  for (const k of c.kids) {
    if (k.name === 'VCALENDAR') { const g = (n: string) => k.props.find(p => p.name === n)?.v; events(k, g('X-WR-TIMEZONE') || g('TIMEZONE-ID') || tz, plain(g('X-WR-CALNAME') ?? g('NAME') ?? '') || cal, out); continue; }
    const g = (n: string) => k.props.find(p => p.name === n), txt = (n: string) => plain(g(n)?.v ?? '');
    if (k.name === 'VFREEBUSY') { for (const p of k.props) if (p.name === 'FREEBUSY') for (const x of p.v.split(',')) { const [a, b] = x.split('/'), s = time(a, tz).t, e = /^[+-]?P/.test(b ?? '') ? s + span(b) : time(b ?? '', tz).t, t = p.p.FBTYPE?.[0] ?? 'BUSY'; if (Number.isFinite(s) && t !== 'FREE') out.push({ ...none(), kind: 'busy', title: t === 'BUSY-TENTATIVE' ? 'Maybe busy' : t === 'BUSY-UNAVAILABLE' ? 'Away' : 'Busy', start: s, end: Number.isFinite(e) ? e : s, by: g('ORGANIZER') ? who(g('ORGANIZER')!) : '', tag: t }); } continue; }
    if (!/^V(EVENT|TODO|JOURNAL)$/.test(k.name)) continue;
    const at = g('DTSTART'), a = at ? time(at.v, tz) : { t: NaN, all: false }, to = g('DTEND'), du = g('DURATION'), dueL = g('DUE'), due = dueL ? time(dueL.v, tz).t : NaN, rr = g('RRULE'), all = a.all && !!at, rid = g('RECURRENCE-ID'), start = a.t;
    let end = to ? time(to.v, tz).t : du ? start + span(du.v) : all ? start + DAY : start; if (!(end >= start)) end = start; if (all && end === start) end += DAY; if (!all && k.name === 'VEVENT' && at && !/T/i.test(at.v)) end = Math.max(end, start + DAY);
    const cats = g('CATEGORIES') ? cut(g('CATEGORIES')!.v, ',').map(plain) : [], o = g('ORGANIZER'), pct = +(g('PERCENT-COMPLETE')?.v ?? 0);
    out.push({ kind: k.name.slice(1).toLowerCase(), title: txt('SUMMARY') || (k.name === 'VJOURNAL' ? 'Journal' : 'Untitled'), start, end, all, place: txt('LOCATION'), note: txt('DESCRIPTION').replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '').replace(/&nbsp;/g, ' ').replace(/\n{3,}/g, '\n\n').trim(), who: k.props.filter(p => p.name === 'ATTENDEE').map(who), by: o ? who(o) : '', url: g('URL')?.v ?? '', state: txt('STATUS').toUpperCase(), tag: cats[0] || cal, colour: txt('COLOR') || txt('X-APPLE-CALENDAR-COLOR'), rule: rr ? rule(rr.v, tz) : undefined, ex: new Set(k.props.filter(p => p.name === 'EXDATE').flatMap(p => p.v.split(/[,;]/).map(x => time(x, tz).t))), more: k.props.filter(p => p.name === 'RDATE').flatMap(p => p.v.split(/[,;]/).map(x => time(x, tz).t)).filter(Number.isFinite), uid: txt('UID'), rid: rid ? time(rid.v, tz).t : NaN, due, done: txt('STATUS').toUpperCase() === 'COMPLETED' || g('COMPLETED') ? 'Done' : pct ? `${pct}% done` : '', zone: at?.p.TZID?.[0]?.replace(/^\/.*\/(?=\w+\/\w+$)/, '') ?? '' });
  }
}
const none = (): Ev => ({ kind: 'event', title: '', start: NaN, end: NaN, all: false, place: '', note: '', who: [], by: '', url: '', state: '', tag: '', colour: '', ex: new Set(), more: [], uid: '', rid: NaN, due: NaN, done: '', zone: '' });
const EACH: Record<string, string> = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }, LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], NTH: Record<string, string> = { '1': 'first', '2': 'second', '3': 'third', '4': 'fourth', '5': 'fifth', '-1': 'last', '-2': 'second to last' };
function often(r: Rule) { const w = r.days.length === 5 && r.days.every(d => d.d > 0 && d.d < 6 && !d.n) ? 'weekday' : r.days.map(d => `${d.n ? `${NTH[d.n] ?? `${d.n}.`} ` : ''}${LONG[d.d]}`).join(', '); return `Every ${r.every > 1 ? `${r.every} ${EACH[r.freq]}s` : EACH[r.freq]}${w && !(r.freq === 'DAILY') ? ` on ${r.days.some(d => d.n) ? 'the ' : w === 'weekday' ? 'every ' : ''}${w}` : ''}${r.count ? `, ${r.count} times` : Number.isFinite(r.until) ? `, until ${day(r.until, false)}` : ''}`; }
function when(e: Ev) { if (!Number.isFinite(e.start)) return ''; const last = e.all ? e.end - DAY : e.end, same = Math.floor(e.start / DAY) === Math.floor(last / DAY); return e.all ? same || last < e.start ? day(e.start) : `${day(e.start)} to ${day(last)}` : `${day(e.start)}, ${clock(e.start)}${last > e.start ? ` to ${same ? '' : `${day(last)}, `}${clock(last)}` : ''}`; }
const STATE: Record<string, string> = { TENTATIVE: 'Tentative', CANCELLED: 'Cancelled', 'NEEDS-ACTION': 'To do', 'IN-PROCESS': 'In progress', DRAFT: 'Draft' };
type Card = Extract<View, { kind: 'cards' }>['cards'][number];
const card = (e: Ev, pics = true): Card => { const L: [string, string][] = [], add = (k: string, v: string | false) => { if (v) L.push([k, v]); }; add('When', when(e)); add('Due', Number.isFinite(e.due) && day(e.due)); add('Repeats', !!e.rule && often(e.rule)); add('Where', e.place); add('Time zone', e.all ? '' : e.zone.replace(/_/g, ' ')); add('Status', e.done || STATE[e.state] || ''); add('Organizer', e.by); add('Guests', e.who.slice(0, 60).join(', ') + (e.who.length > 60 ? ` and ${e.who.length - 60} more` : '')); add('Link', /^https?:/i.test(e.url) && e.url); add('', e.note); const t = Number.isFinite(e.start) ? e.start : e.due; return { title: e.title, lines: L, image: pics && Number.isFinite(t) ? tile(t) : undefined }; };

function shown(evs: Ev[], name: string): Opened {
  if (!evs.length) throw new Error('This calendar is empty.'); const dated = evs.filter(e => Number.isFinite(e.start) && (e.kind === 'event' || e.kind === 'busy')), facts: Opened['facts'] = { Calendar: name || undefined }, n = (k: string, one: string, many: string) => { const c = evs.filter(e => e.kind === k && !(e.rid === e.rid)).length; if (c) facts[c === 1 ? one : many] = c; }; n('event', 'Event', 'Events'); n('todo', 'To-do', 'To-dos'); n('journal', 'Journal entry', 'Journal entries');
  const order = [...evs].sort((a, b) => (Number.isFinite(a.start) ? a.start : a.due || 9e15) - (Number.isFinite(b.start) ? b.start : b.due || 9e15)), cards: View = { kind: 'cards', cards: order.slice(0, 20000).map(e => card(e, order.length <= 400)) }; if (!dated.length) return { view: cards, facts };
  const first = dated.reduce((a, e) => Math.min(a, e.start), Infinity), top = dated.reduce((a, e) => Math.max(a, e.start), -Infinity), last = top + 366 * DAY, moved = new Map<string, Set<number>>(); for (const e of dated) if (Number.isFinite(e.rid) && e.uid) (moved.get(e.uid) ?? moved.set(e.uid, new Set()).get(e.uid)!).add(e.rid);
  const by = new Map<number, Shown[]>(); let total = 0; const put = (e: Ev, t: number) => { if (total > 200000) return; total++; const s: Shown = { title: e.title, start: t, end: t + e.end - e.start, all: e.all, tag: e.tag, colour: e.colour, off: e.state === 'CANCELLED' }, z = Math.max(s.start, s.end - 1), d = new Date(t); for (let y = d.getUTCFullYear(), m = d.getUTCMonth(), i = 0; i < 24 && Date.UTC(y, m + i, 1) <= z; i++) { const k = Date.UTC(y, m + i, 1); (by.get(k) ?? by.set(k, []).get(k)!).push(s); } };
  for (const e of dated) { const skip = Number.isFinite(e.rid) ? undefined : moved.get(e.uid), seen = new Set<number>(), one = (t: number) => { if (!e.ex.has(t) && !e.ex.has(Math.floor(t / DAY) * DAY) && !skip?.has(t) && !seen.has(t)) { seen.add(t); put(e, t); } }; if (e.rule && !Number.isFinite(e.rid)) for (const t of series(e.start, e.rule, last)) one(t); else one(e.start); for (const t of e.more) one(t); }
  const months = [...by.keys()].sort((a, b) => a - b); if (!months.length) return { view: cards, facts }; if (Number.isFinite(first)) facts.From = day(first, false); const tags = [...new Set(dated.map(e => e.tag))], few = dated.length <= 3;
  const pages = (i: number) => ({ w: PAGE[0], h: PAGE[1], svg: month(months[i], by.get(months[i])!, tags), name: day(months[i], false).replace(/^\d+ /, '') });
  if (few) return { view: cards, facts, also: [{ name: 'Month', view: { kind: 'pages', pages: months.slice(0, 12).map((_, i) => pages(i)) } }] };
  return { view: { kind: 'pages', count: months.length, size: PAGE }, facts, page: pages, also: [{ name: 'List', view: cards }] };
}

export function calendar(id: string, b: Bytes): Opened {
  const text = decodeText(b); if (id === 'hol') { const evs: Ev[] = []; let tag = ''; for (const l of text.split(/\r?\n/)) { const h = /^\[(.+)\]\s*\d*/.exec(l.trim()); if (h) { tag = h[1]; continue; } const m = /^(.*),\s*(\d{4})\/(\d{1,2})\/(\d{1,2})\s*$/.exec(l); if (m) { const t = Date.UTC(+m[2], +m[3] - 1, +m[4]); evs.push({ ...none(), title: m[1].replace(/^"|"$/g, '').trim(), start: t, end: t + DAY, all: true, tag }); } } return shown(evs, ''); }
  let root: Comp; if (id === 'jcal') { const j = JSON.parse(text); root = { name: '', props: [], kids: Array.isArray(j[0]) ? j.map(jcal) : [jcal(j)] }; } else if (id === 'xcal') { const x = Xml.parse(text); root = { name: '', props: [], kids: (x.find('icalendar')?.nodes ?? []).filter(n => n.is('vcalendar')).map(xcal) }; } else root = grow(lines(text));
  if (!root.kids.length) throw new Error('not a calendar'); if (!root.kids.some(k => k.name === 'VCALENDAR')) root = { name: '', props: [], kids: [{ name: 'VCALENDAR', props: [], kids: root.kids }] }; const evs: Ev[] = []; events(root, undefined, '', evs); const c = root.kids[0].props.find(p => p.name === 'X-WR-CALNAME' || p.name === 'NAME'); return shown(evs, c ? plain(c.v) : '');
}
