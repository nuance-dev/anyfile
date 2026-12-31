// Families: GEDCOM and its relatives, drawn as a tree. Children stand under their parents, partners beside each other.
import { Xml, Zip, ascii, decodeText } from '../../core/bytes.ts';
import type { Bytes, Cell, Opened, Page } from '../../core/types.ts';
import { Ink, flow, num } from '../diagrams/ink.ts';
import { gunzipped, slim, type Any } from './kit.ts';

interface Event { date?: string; place?: string }
interface Person { id: string; name: string; sex?: string; born?: Event; died?: Event; work?: string; as: string[]; of: string[] }
interface Family { id: string; who: string[]; kids: string[]; wed?: Event }
interface Kin { people: Map<string, Person>; families: Map<string, Family>; from?: string }
export { family, joined, type Kin, type Person, type Family };

const CARD = 158, TALL = 54, SIDE = 10, year = (d?: string) => { if (!d) return ''; const m = /(?:^|\D)(\d{3,4})(?!\d)(?!.*\bAND\b.*\d)/.exec(d) ?? /(?:^|\D)(\d{3,4})(?!\d)/.exec(d); return m ? `${/ABT|EST|CAL|about|circa|\bc\b/i.test(d) ? 'c. ' : ''}${m[1]}` : ''; };
const life = (p: Person) => { const b = year(p.born?.date), d = year(p.died?.date); return b && d ? `${b} – ${d}` : b ? p.died ? `${b} –` : `born ${b}` : d ? `died ${d}` : ''; };

/** One person and their partners, with the children of each pair underneath. a: along the row, d: down the generations. */
interface Unit { p: Person; mates: { p?: Person; f: Family; again: boolean }[]; kids: { u: Unit; f: number }[]; again: boolean; own: number; span: number; a: number; gen: number }

function chart(kin: Kin, root: Person, left: Set<string>, across: boolean): { page: Page; leaves: number } {
  const unitSize = across ? TALL : CARD, gap = across ? 10 : 22, between = across ? 6 : 26; let count = 0;
  const build = (p: Person, gen: number): Unit => {
    const again = !left.has(p.id); left.delete(p.id); count++; const u: Unit = { p, mates: [], kids: [], again, own: 0, span: 0, a: 0, gen };
    if (!again && gen < 80) for (const id of p.as) { const f = kin.families.get(id); if (!f) continue; const m = f.who.find(w => w !== p.id), mate = m ? kin.people.get(m) : undefined, i = u.mates.length, old = !!mate && !left.has(mate.id); if (mate && !mate.of.some(o => kin.families.has(o))) left.delete(mate.id); u.mates.push({ p: mate, f, again: old }); for (const c of f.kids) { const k = kin.people.get(c); if (k) u.kids.push({ u: build(k, gen + 1), f: i }); } }
    const shown = u.mates.filter(m => m.p).length; u.own = unitSize * (1 + shown) + between * shown; return u;
  };
  const span = (u: Unit): number => u.span = Math.max(u.own, u.kids.reduce((s, k) => s + span(k.u) + gap, -gap));
  const place = (u: Unit, a: number) => { u.a = a + (u.span - u.own) / 2; const wide = u.kids.reduce((s, k) => s + k.u.span + gap, -gap); let x = a + (u.span - wide) / 2; for (const k of u.kids) { place(k.u, x); x += k.u.span + gap; } };
  const r = build(root, 0); span(r); place(r, 0); const k = new Ink(), step = across ? CARD + 56 : TALL + 58, wires: string[] = [], cards: (() => void)[] = [];
  const at = (a: number, gen: number): [number, number] => across ? [gen * step, a] : [a, gen * step];
  const card = (p: Person, a: number, gen: number, again: boolean) => { const [x, y] = at(a, gen), s = p.sex?.[0]?.toUpperCase(), [fill, edge] = s === 'M' ? ['#e8f0fb', '#a9c3e6'] : s === 'F' ? ['#fbeaee', '#e6b3c0'] : ['#f1f2f4', '#c9ced5'], when = life(p); let name = flow(p.name || 'Unknown', { size: 12.5, b: true, lh: 1.15 }, CARD - 2 * SIDE); if (name.length > 2) { name = name.slice(0, 2); name[1].runs[name[1].runs.length - 1].t += '…'; }
    k.grow(x, y, CARD, TALL); k.add(`<g${again ? ' opacity=".55"' : ''}>`).shape('round', { x, y, w: CARD, h: TALL }, { fill, stroke: edge, width: 1, r: 9, dash: again ? '4 3' : undefined }); const h = name.reduce((q, l) => q + l.h, 0) + (when ? 15 : 0); k.text(name, { x, y: y + (TALL - h) / 2, w: CARD, h: h - (when ? 15 : 0) }, { size: 12.5, b: true, lh: 1.15 }); if (when) k.text(when, { x, y: y + (TALL + h) / 2 - 14, w: CARD, h: 14 }, { size: 11, color: '#6b737d' }); k.add('</g>'); };
  const walk = (u: Unit) => {
    cards.push(() => card(u.p, u.a, u.gen, u.again)); let a = u.a, prev = u.a; const heart: number[] = [];
    for (const m of u.mates) { if (!m.p) { heart.push(u.a + unitSize / 2); continue; } prev = a; a += unitSize + between; const q = a, mid = q - between / 2; heart.push(mid); void prev; cards.push(() => card(m.p!, q, u.gen, m.again)); const [x1, y1] = at(q - between, u.gen); wires.push(across ? `M${num(x1 + CARD / 2)} ${num(y1)}v${between}` : `M${num(x1)} ${num(y1 + TALL / 2)}h${between}`); }
    u.mates.forEach((m, i) => { const kids = u.kids.filter(c => c.f === i); if (!kids.length) return; const [hx, hy] = at(heart[i], u.gen), shelf = (u.gen * step) + (across ? CARD : TALL) + 20 + (u.mates.length > 1 ? Math.min(3, i) * 8 : 0); wires.push(across ? `M${num(m.p ? hx + CARD / 2 : hx + CARD)} ${num(hy)}H${num(shelf)}` : `M${num(hx)} ${num(m.p ? hy + TALL / 2 : hy + TALL)}V${num(shelf)}`); const ends = kids.map(c => c.u.a + unitSize / 2), lo = Math.min(heart[i], ...ends), hi = Math.max(heart[i], ...ends); wires.push(across ? `M${num(shelf)} ${num(lo)}V${num(hi)}` : `M${num(lo)} ${num(shelf)}H${num(hi)}`); for (const e of ends) wires.push(across ? `M${num(shelf)} ${num(e)}H${num((u.gen + 1) * step)}` : `M${num(e)} ${num(shelf)}V${num((u.gen + 1) * step)}`); });
    for (const c of u.kids) walk(c.u);
  }; walk(r);
  k.add(`<path d="${wires.join('')}" fill="none" stroke="#a7afb9" stroke-width="1.4"/>`); for (const c of cards) c(); const mate = r.mates.find(m => m.p)?.p; return { page: k.page({ pad: 30, name: `${root.name}${mate ? ` and ${mate.name}` : ''}` }), leaves: count };
}

function family(kin: Kin, facts: Opened['facts'] = {}): Opened {
  if (!kin.people.size) throw new Error('There are no people in this file.'); const all = [...kin.people.values()], below = new Map<string, number>();
  const under = (id: string, path: Set<string>): number => { const done = below.get(id); if (done !== undefined) return done; if (path.has(id) || path.size > 200) return 0; path.add(id); let n = 1; for (const f of kin.people.get(id)?.as ?? []) for (const c of kin.families.get(f)?.kids ?? []) if (kin.people.has(c)) n += under(c, path); path.delete(id); below.set(id, n); return n; };
  const left = new Set(kin.people.keys()), boards: (Page & { x: number; y: number })[] = [], free = (p: Person) => !p.of.some(f => kin.families.has(f)); for (const p of all) under(p.id, new Set());
  const heads = all.filter(free).sort((a, b) => below.get(b.id)! - below.get(a.id)! || (a.sex === 'F' ? 1 : 0) - (b.sex === 'F' ? 1 : 0)), across = below.get(heads[0]?.id)! > 60; let shown = 0, alone = 0; const lone: Person[] = [];
  for (const p of [...heads, ...all]) { if (!left.has(p.id)) continue; if (!p.as.some(f => kin.families.has(f)) && !p.of.length) { left.delete(p.id); lone.push(p); continue; } if (boards.length >= 400 || shown > 12000) break; const had = left.size, { page, leaves } = chart(kin, p, left, across); shown += leaves; void had; boards.push({ ...page, x: 0, y: 0 }); }
  if (lone.length) { const k = new Ink(); lone.slice(0, 600).forEach((p, i) => { const x = i % 6 * (CARD + 12), y = Math.floor(i / 6) * (TALL + 12); k.shape('round', { x, y, w: CARD, h: TALL }, { fill: '#f1f2f4', stroke: '#c9ced5', r: 9 }); k.text(flow(p.name || 'Unknown', { size: 12.5, b: true }, CARD - 20).slice(0, 2), { x, y: y + 4, w: CARD, h: 32 }, { size: 12.5, b: true }); k.text(life(p), { x, y: y + 36, w: CARD, h: 14 }, { size: 11, color: '#6b737d' }); }); boards.push({ ...k.page({ pad: 30, name: 'Not linked to anyone' }), x: 0, y: 0 }); alone = lone.length; }
  // The largest tree first, the others in rows below it by height, at the width that comes nearest a landscape screen.
  if (boards.length > 12) boards.splice(1, Infinity, ...boards.slice(1).sort((a, b) => b.h - a.h));
  const pack = (wide: number) => { let x = 0, y = 0, row = 0, w = 1; for (const b of boards) { if (x && x + b.w > wide) { x = 0; y += row + 60; row = 0; } b.x = x; b.y = y; x += b.w + 40; w = Math.max(w, x); row = Math.max(row, b.h); } return w / (y + row || 1); };
  const least = Math.max(1200, ...boards.map(b => b.w)), off = (wide: number) => Math.abs(Math.log(pack(wide) / 1.6));
  pack(boards.length > 12 ? [1, 1.25, 1.6, 2, 2.5, 3.2, 4, 5, 6.5, 8].map(n => least * n).reduce((a, b) => off(b) < off(a) ? b : a) : least);
  const nm = (id?: string) => (id && kin.people.get(id)?.name) || '', rows: Cell[][] = slim([['Name', 'Born', 'Where', 'Died', 'Where', 'Parents', 'Partner', 'Married', 'Work'], ...all.map((p): Cell[] => { const up = p.of.map(f => kin.families.get(f)).find(Boolean), as = p.as.map(f => kin.families.get(f)).filter((f): f is Family => !!f); return [p.name, tidy(p.born?.date), p.born?.place ?? null, tidy(p.died?.date), p.died?.place ?? null, up?.who.map(nm).filter(Boolean).join(' and ') || null, as.map(f => nm(f.who.find(w => w !== p.id))).filter(Boolean).join(', ') || null, as.map(f => tidy(f.wed?.date)).filter(Boolean).join(', ') || null, p.work ?? null]; })]);
  const table = { kind: 'table' as const, sheets: [{ name: 'People', rows, header: true }] }, ys = all.flatMap(p => [year(p.born?.date), year(p.died?.date)]).map(s => +s.replace('c. ', '')).filter(n => n > 0); if (boards.length === 1) boards[0].name = undefined;
  return { view: { kind: 'boards', boards, background: '#ffffff' }, facts: { People: kin.people.size, Families: kin.families.size || undefined, Years: ys.length ? `${ys.reduce((a, b) => Math.min(a, b))} to ${ys.reduce((a, b) => Math.max(a, b))}` : undefined, 'Made with': kin.from, 'Not linked': alone || undefined, 'Not drawn': left.size ? `${left.size} people, all in the list` : undefined, ...facts }, also: [{ name: 'People', view: table }] };
}
const MONTHS: Record<string, string> = { JAN: 'Jan', FEB: 'Feb', MAR: 'Mar', APR: 'Apr', MAY: 'May', JUN: 'Jun', JUL: 'Jul', AUG: 'Aug', SEP: 'Sep', OCT: 'Oct', NOV: 'Nov', DEC: 'Dec' };
const tidy = (d?: string) => d ? d.replace(/@#D\w+( \w)?@\s*/g, '').replace(/\b(ABT|EST|CAL)\b\s*/g, 'c. ').replace(/\bBEF\b/g, 'before').replace(/\bAFT\b/g, 'after').replace(/\bBET\b/g, 'between').replace(/\bAND\b/g, 'and').replace(/\bFROM\b/g, 'from').replace(/\bTO\b/g, 'to').replace(/\bINT\b\s*/g, '').replace(/\b[A-Z]{3}\b/g, m => MONTHS[m] ?? m) : null;

/* ANSEL, the library alphabet older programs wrote: accents come before their letter. */
const MARKS: Record<number, number> = { 0xe0: 0x309, 0xe1: 0x300, 0xe2: 0x301, 0xe3: 0x302, 0xe4: 0x303, 0xe5: 0x304, 0xe6: 0x306, 0xe7: 0x307, 0xe8: 0x308, 0xe9: 0x30c, 0xea: 0x30a, 0xed: 0x315, 0xee: 0x30b, 0xef: 0x310, 0xf0: 0x327, 0xf1: 0x328, 0xf2: 0x323, 0xf3: 0x324, 0xf4: 0x325, 0xf5: 0x333, 0xf6: 0x332, 0xf7: 0x326, 0xf8: 0x31c, 0xf9: 0x32e, 0xfe: 0x313 };
const SIGNS: Record<number, string> = { 0xa1: 'Ł', 0xa2: 'Ø', 0xa3: 'Đ', 0xa4: 'Þ', 0xa5: 'Æ', 0xa6: 'Œ', 0xa7: 'ʹ', 0xa8: '·', 0xa9: '♭', 0xaa: '®', 0xab: '±', 0xac: 'Ơ', 0xad: 'Ư', 0xae: 'ʼ', 0xb0: 'ʻ', 0xb1: 'ł', 0xb2: 'ø', 0xb3: 'đ', 0xb4: 'þ', 0xb5: 'æ', 0xb6: 'œ', 0xb7: 'ʺ', 0xb8: 'ı', 0xb9: '£', 0xba: 'ð', 0xbc: 'ơ', 0xbd: 'ư', 0xc0: '°', 0xc1: 'ℓ', 0xc2: '℗', 0xc3: '©', 0xc4: '♯', 0xc5: '¿', 0xc6: '¡', 0xc7: 'ß', 0xcf: 'ß' };
function ansel(b: Bytes): string { const out: string[] = []; let held = ''; for (let i = 0; i < b.length; i++) { const c = b[i]; if (MARKS[c]) { held += String.fromCharCode(MARKS[c]); continue; } out.push(c < 128 ? String.fromCharCode(c) : SIGNS[c] ?? '', held); held = ''; } return out.join('').normalize('NFC'); }

export async function gedcom(b: Bytes): Promise<Opened> {
  if (b[0] === 0x50 && b[1] === 0x4b) { const z = new Zip(b), e = z.list().find(f => /(^|\/)gedcom\.ged$/i.test(f.path)) ?? z.list().find(f => /\.ged$/i.test(f.path)); if (!e) throw new Error('no family file in this package'); const pics = z.list().filter(f => !f.dir && f !== e).length, o = lines(await z.read(e.path)); return family(o, { 'Pictures and papers': pics || undefined }); }
  return family(lines(b));
}
function lines(b: Bytes): Kin {
  const head = ascii(b, 0, Math.min(b.length, 4000)), s = /\n\s*1 CHAR ANSEL/.test(head) ? ansel(b) : /\n\s*1 CHAR (ANSI|IBM WINDOWS)/.test(head) ? new TextDecoder('windows-1252').decode(b) : decodeText(b); if (!/^\ufeff?\s*0\s+HEAD\b/.test(s)) throw new Error('not a GEDCOM file');
  const kin: Kin = { people: new Map(), families: new Map() }; interface L { tag: string; v: string; kids: L[]; id?: string } const tops: L[] = [], stack: L[] = [];
  for (const raw of s.split(/\r\n?|\n/)) { const m = /^\s*(\d{1,2})\s+(?:@([^@]+)@\s+)?(\w+)(?: (.*))?$/.exec(raw); if (!m) { const t = stack[stack.length - 1]; if (t && raw.trim()) t.v += ` ${raw.trim()}`; continue; } const d = +m[1], l: L = { tag: m[3], v: m[4] ?? '', kids: [], id: m[2] }, up = stack[d - 1]; if (d && up && (l.tag === 'CONT' || l.tag === 'CONC')) { up.v += (l.tag === 'CONT' ? '\n' : '') + l.v; continue; } stack.length = Math.min(d, stack.length); if (d && up) up.kids.push(l); else if (!d) tops.push(l); stack[d] = l; }
  const one = (l: L | undefined, t: string) => l?.kids.find(k => k.tag === t), ref = (v: string) => v.replace(/@/g, '').trim(), event = (l: L, ...t: string[]): Event | undefined => { for (const x of t) { const e = one(l, x); if (e) return { date: one(e, 'DATE')?.v || undefined, place: one(e, 'PLAC')?.v.replace(/(,\s*)+/g, ', ').replace(/^, |, $/g, '') || undefined }; } };
  for (const t of tops) {
    if (t.tag === 'HEAD') { const src = one(t, 'SOUR'); kin.from = one(src, 'NAME')?.v || undefined; }
    if (t.tag === 'INDI' && t.id) { const n = one(t, 'NAME'), written = n?.v.replace(/\//g, ' ').replace(/\s+/g, ' ').trim(); kin.people.set(t.id, { id: t.id, name: written || [one(n, 'GIVN')?.v, one(n, 'SURN')?.v].filter(Boolean).join(' '), sex: one(t, 'SEX')?.v, born: event(t, 'BIRT', 'CHR', 'BAPM'), died: event(t, 'DEAT', 'BURI'), work: one(t, 'OCCU')?.v || undefined, as: [], of: [] }); }
    if (t.tag === 'FAM' && t.id) kin.families.set(t.id, { id: t.id, who: t.kids.filter(k => k.tag === 'HUSB' || k.tag === 'WIFE').map(k => ref(k.v)), kids: t.kids.filter(k => k.tag === 'CHIL').map(k => ref(k.v)).filter(k => k !== 'VOID'), wed: event(t, 'MARR') });
  }
  return joined(kin);
}
function joined(kin: Kin): Kin { for (const f of kin.families.values()) { f.kids = [...new Set(f.kids)].filter(k => !f.who.includes(k)); f.who = [...new Set(f.who)]; for (const w of f.who) kin.people.get(w)?.as.push(f.id); for (const c of f.kids) kin.people.get(c)?.of.push(f.id); } const key = (f?: Family) => +(/(\d{4})/.exec(f?.wed?.date ?? '')?.[1] ?? 9999); for (const p of kin.people.values()) if (p.as.length > 1) p.as.sort((a, b) => key(kin.families.get(a)) - key(kin.families.get(b))); return kin; }

export async function gramps(b: Bytes): Promise<Opened> {
  const db = Xml.parse(await gunzipped(b)).one('database'); if (!db) throw new Error('not a Gramps family tree'); const kin: Kin = { people: new Map(), families: new Map(), from: 'Gramps' }, places = new Map<string, string>(), events = new Map<string, Event & { type: string }>();
  for (const p of db.one('places')?.nodes ?? []) places.set(p.attr.handle, p.one('ptitle')?.text || p.one('pname')?.attr.value || p.attr.name || ''); const date = (e: Xml) => { const v = e.one('dateval'), r = e.one('daterange') ?? e.one('datespan'); return v ? `${v.attr.type === 'about' ? 'ABT ' : v.attr.type === 'before' ? 'BEF ' : v.attr.type === 'after' ? 'AFT ' : ''}${v.attr.val}` : r ? `${r.attr.start} to ${r.attr.stop}` : e.one('datestr')?.attr.val; };
  for (const e of db.one('events')?.of('event') ?? []) events.set(e.attr.handle, { type: e.one('type')?.text ?? '', date: date(e), place: places.get(e.one('place')?.attr.hlink ?? '') });
  for (const p of db.one('people')?.of('person') ?? []) { const n = p.of('name').find(x => x.attr.alt !== '1') ?? p.one('name'), ev = p.of('eventref').map(r => events.get(r.attr.hlink)).filter(e => !!e), sur = n?.of('surname').map(s => [s.attr.prefix, s.text].filter(Boolean).join(' ')).join(' ') ?? n?.one('last')?.text; kin.people.set(p.attr.handle, { id: p.attr.handle, name: [n?.one('title')?.text, n?.one('first')?.text, sur, n?.one('suffix')?.text].filter(Boolean).join(' '), sex: p.one('gender')?.text, born: ev.find(e => e!.type === 'Birth') ?? ev.find(e => e!.type === 'Baptism'), died: ev.find(e => e!.type === 'Death') ?? ev.find(e => e!.type === 'Burial'), as: [], of: [] }); }
  for (const f of db.one('families')?.of('family') ?? []) kin.families.set(f.attr.handle, { id: f.attr.handle, who: [f.one('father')?.attr.hlink, f.one('mother')?.attr.hlink].filter((x): x is string => !!x), kids: f.of('childref').map(c => c.attr.hlink), wed: f.of('eventref').map(r => events.get(r.attr.hlink)).find(e => e?.type === 'Marriage') }); return family(joined(kin));
}

/** GEDCOM X: people and the pairs between them, as JSON or as XML in a package. */
export async function gedcomx(b: Bytes): Promise<Opened> {
  const kin: Kin = { people: new Map(), families: new Map() }, pairs: { type: string; a: string; b: string; date?: string }[] = [], bare = (s: unknown) => String(s ?? '').replace(/^.*[#/]/, '');
  const add = (id: string, name: string, sex: string, facts: { type: string; date?: string; place?: string }[]) => kin.people.set(id, { id, name, sex, born: facts.find(f => f.type === 'Birth'), died: facts.find(f => f.type === 'Death'), work: undefined, as: [], of: [] });
  if (b[0] === 0x50) { const z = new Zip(b); for (const e of z.list()) { if (!/\.xml$/i.test(e.path) && !/tree/i.test(e.path) || e.size > 6e7) continue; const g = Xml.parse(await z.text(e.path)).nodes[0]; if (!g?.is('gedcomx')) continue; const facts = (x: Xml) => x.of('fact').map(f => ({ type: bare(f.attr.type), date: f.one('date')?.one('original')?.text, place: f.one('place')?.one('original')?.text })); for (const p of g.of('person')) add(p.attr.id, p.one('name')?.one('nameForm')?.one('fullText')?.text ?? '', bare(p.one('gender')?.attr.type), facts(p)); for (const r of g.of('relationship')) pairs.push({ type: bare(r.attr.type), a: bare(r.one('person1')?.attr.resource), b: bare(r.one('person2')?.attr.resource), date: facts(r).find(f => f.type === 'Marriage')?.date }); } }
  else { const j = JSON.parse(decodeText(b)) as Any, facts = (x: Any) => (x.facts ?? []).map((f: Any) => ({ type: bare(f.type), date: f.date?.original, place: f.place?.original })); if (!Array.isArray(j.persons)) throw new Error('not a GEDCOM X file'); for (const p of j.persons as Any[]) add(String(p.id), p.names?.[0]?.nameForms?.[0]?.fullText ?? p.display?.name ?? '', bare(p.gender?.type), facts(p)); for (const r of j.relationships ?? []) pairs.push({ type: bare(r.type), a: bare(r.person1?.resource ?? r.person1?.resourceId), b: bare(r.person2?.resource ?? r.person2?.resourceId), date: facts(r).find((f: Any) => f.type === 'Marriage')?.date }); }
  const up = new Map<string, string[]>(); for (const r of pairs) if (r.type === 'ParentChild') up.set(r.b, [...up.get(r.b) ?? [], r.a]); const key = (w: string[]) => [...w].sort().join('+'), fam = (w: string[]) => { const k = key(w); let f = kin.families.get(k); if (!f) kin.families.set(k, f = { id: k, who: w, kids: [] }); return f; };
  for (const r of pairs) if (r.type === 'Couple') fam([r.a, r.b]).wed = { date: r.date }; for (const [c, w] of up) fam(w.slice(0, 2)).kids.push(c); return family(joined(kin));
}
