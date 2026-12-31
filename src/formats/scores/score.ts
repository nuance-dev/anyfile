// One plain idea of a score. Readers of old programs fill it, and it is written out as MusicXML for the engraver.
import { esc } from '../../core/bytes.ts';
import type { Opened } from '../../core/types.ts';
import { engrave, headLines, type Facts, type Head } from './engine.ts';

/** Ticks in a quarter note: whole for every length down to a 128th and for tuplets of 3, 5, 7 and 9. */
export const Q = 10080;
export interface Note { step: number; alter: number; oct: number; from?: boolean; to?: boolean; acc?: string; head?: string; string?: number; fret?: number }
export interface Lyric { t: string; no?: number; syl?: 'single' | 'begin' | 'middle' | 'end'; line?: boolean }
export interface Ev {
  at: number; dur: number; type: number; dots?: number; voice: number; staff?: number; notes: Note[]; grace?: 'slash' | 'plain'; tup?: { a: number; n: number; on?: boolean; off?: boolean };
  beam?: 'begin' | 'continue' | 'end' | 'none'; stem?: 'up' | 'down' | 'none'; lyrics?: Lyric[]; slurs?: { n: number; on: boolean }[]; arts?: string[]; orns?: string[]; fermata?: boolean; whole?: boolean; hide?: boolean; trem?: number; pair?: 'start' | 'stop'; arp?: boolean; small?: boolean; finger?: string;
}
export interface Dir { at: number; staff?: number; above?: boolean; words?: string; bold?: boolean; italic?: boolean; box?: boolean; dyn?: string; wedge?: 'crescendo' | 'diminuendo' | 'stop'; n?: number; tempo?: { beat: number; dots?: number; bpm: number }; octave?: { type: 'up' | 'down' | 'stop'; size: number }; pedal?: 'start' | 'stop'; coda?: boolean; segno?: boolean }
export interface Harmony { at: number; step: number; alter: number; kind: string; text?: string; bass?: [number, number] }
export interface Clef { at: number; staff?: number; sign: string; line: number; oct?: number }
export interface Bar { len: number; time?: { n: number | string; d: number; sym?: string; hide?: boolean }; key?: number; clefs?: Clef[]; evs: Ev[]; dirs?: Dir[]; chords?: Harmony[]; left?: 'repeat' | 'double' | 'heavy'; right?: 'repeat' | 'final' | 'double' | 'dashed' | 'none'; times?: number; ending?: { n: string; on?: boolean; off?: 'stop' | 'discontinue' }; pickup?: boolean; line?: boolean }
export interface Part { name?: string; abbr?: string; staves: number; bars: Bar[]; program?: number; drum?: boolean; transpose?: { d: number; c: number }; lines?: number; group?: number }
export interface Score { title?: string; subtitle?: string; composer?: string; lyricist?: string; rights?: string; parts: Part[]; groups?: { from: number; to: number; sign: 'bracket' | 'brace' }[] }

export const TYPES: Record<string, string> = { 0.25: 'long', 0.5: 'breve', 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: '16th', 32: '32nd', 64: '64th', 128: '128th', 256: '256th' };
export const ticks = (type: number, dots = 0, tup?: { a: number; n: number }) => { let t = Q * 4 / type, d = t; for (let i = 0; i < dots; i++) t += d /= 2; return Math.round(tup ? t * tup.n / tup.a : t); };
/** The written length closest to a number of ticks. */
export function lengthOf(t: number): { type: number; dots: number } { for (let type = .5; type <= 256; type *= 2) for (let dots = 0; dots < 3; dots++) if (ticks(type, dots) === t) return { type, dots }; let type = .5; while (type < 256 && ticks(type) > t) type *= 2; return { type, dots: 0 }; }
const FIFTHS = [0, 2, 4, -1, 1, 3, 5];
/** What the key does to a step: -1, 0 or 1. */
export const inKey = (step: number, key: number) => { const f = FIFTHS[step]; return key > 0 ? (f + 1) % 7 < key || f === -1 && key > 0 ? 1 : 0 : key < 0 ? 5 - f < -key ? -1 : 0 : 0; };
/** MIDI pitch to a written note, spelled for the key. */
export function spell(midi: number, key = 0): Note { const pc = ((midi % 12) + 12) % 12, sharp = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0]], flat = [[0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [4, -1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0]]; const [step, alter] = (key < 0 || (key === 0 && (pc === 10 || pc === 3)) ? flat : sharp)[pc]; return { step, alter, oct: Math.floor(midi / 12) - 1 }; }
/** Tonal pitch class (F flat flat = -1 or so, C = 14) with a MIDI pitch. */
export function fromTpc(tpc: number, midi: number): Note { const f = tpc - 14, step = ((f * 4) % 7 + 7) % 7, alter = Math.floor((f + 1) / 7), base = [0, 2, 4, 5, 7, 9, 11][step]; return { step, alter, oct: Math.round((midi - alter - base) / 12) - 1 }; }

/** Eighths and shorter are joined within a beat, the way it is taught. */
export function autobeam(b: Bar, n: number, d: number) {
  const eighthed = d >= 8 && n % 3 === 0 && n > 3, beat = eighthed ? ticks(d) * 3 : d >= 8 ? ticks(d) * n : ticks(d), by = new Map<string, Ev[]>(); for (const e of b.evs) if (!e.grace) { const k = `${e.voice}`; by.set(k, [...by.get(k) ?? [], e]); }
  for (const evs of by.values()) {
    evs.sort((x, y) => x.at - y.at); let run: Ev[] = []; const end = () => { if (run.length > 1) { run.forEach((e, i) => { e.beam = i === 0 ? 'begin' : i === run.length - 1 ? 'end' : 'continue'; }); } run = []; };
    const plain = d === 4 && n % 2 === 0 && evs.every(e => e.type <= 8 && !e.tup), span = plain ? beat * 2 : beat;
    for (const e of evs) { const cell = Math.floor(e.at / span), p = run[run.length - 1]; if (p && (Math.floor(p.at / span) !== cell || p.at + p.dur !== e.at)) end(); if (e.type >= 8 && e.notes.length) run.push(e); else end(); } end();
  }
}

/** Lines that hold the place for a heading; the engine sets the real words into them. */
export function credits(h: Head) {
  if (!h.title && !h.subtitle && !h.composer && !h.lyricist) return ''; const c = (y: number, how: string, v: string) => `<credit page="1"><credit-words default-x="${how === 'right' ? 1120 : how === 'left' ? 80 : 600}" default-y="${y}" font-size="11" justify="${how}" halign="${how}" valign="${v}">.</credit-words></credit>`;
  let o = '<defaults><scaling><millimeters>7</millimeters><tenths>40</tenths></scaling><page-layout><page-height>1700</page-height><page-width>1200</page-width><page-margins type="both"><left-margin>80</left-margin><right-margin>80</right-margin><top-margin>80</top-margin><bottom-margin>80</bottom-margin></page-margins></page-layout></defaults>'; for (let i = 0; i < headLines(h) - 1; i++) o += c(1620 - i * 20, 'center', 'top'); return o + c(1400, 'right', 'bottom');
}

const S = 'CDEFGAB', at = (n: number) => Math.max(0, Math.round(n));
export function toXml(s: Score): string {
  const o: string[] = ['<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0">'], id = (i: number) => `P${i + 1}`;
  o.push(`<work><work-title>${esc(s.title ?? '')}</work-title></work>`, s.subtitle ? `<movement-title>${esc(s.subtitle)}</movement-title>` : '', '<identification>', s.composer ? `<creator type="composer">${esc(s.composer)}</creator>` : '', s.lyricist ? `<creator type="lyricist">${esc(s.lyricist)}</creator>` : '', s.rights ? `<rights>${esc(s.rights)}</rights>` : '', '</identification>', credits(s), '<part-list>');
  s.parts.forEach((p, i) => {
    s.groups?.forEach((g, k) => { if (g.from === i) o.push(`<part-group type="start" number="${k + 1}"><group-symbol>${g.sign}</group-symbol><group-barline>yes</group-barline></part-group>`); });
    o.push(`<score-part id="${id(i)}"><part-name>${esc(p.name ?? '')}</part-name>${p.abbr ? `<part-abbreviation>${esc(p.abbr)}</part-abbreviation>` : ''}<score-instrument id="${id(i)}-I"><instrument-name>${esc(p.name ?? '')}</instrument-name></score-instrument><midi-instrument id="${id(i)}-I"><midi-channel>${p.drum ? 10 : i % 9 + 1}</midi-channel><midi-program>${(p.program ?? 0) + 1}</midi-program></midi-instrument></score-part>`);
    s.groups?.forEach((g, k) => { if (g.to === i) o.push(`<part-group type="stop" number="${k + 1}"/>`); });
  });
  o.push('</part-list>'); s.parts.forEach((p, i) => { o.push(`<part id="${id(i)}">`); let time = { n: 4, d: 4 }; p.bars.forEach((b, k) => { if (b.time) time = { n: String(b.time.n).split('+').reduce((a, x) => a + +x, 0) || 4, d: b.time.d }; bar(o, p, b, k, time, k === p.bars.length - 1); }); o.push('</part>'); });
  o.push('</score-partwise>'); return o.join('');
}

function bar(o: string[], p: Part, b: Bar, k: number, time: { n: number; d: number }, last: boolean) {
  const st = (n?: number) => p.staves > 1 ? ` number="${n ?? 1}"` : '', staff = (n?: number) => p.staves > 1 ? `<staff>${Math.min(p.staves, n ?? 1)}</staff>` : '';
  o.push(`<measure number="${k + 1}"${b.pickup ? ' implicit="yes"' : ''}>`); if (b.line && k) o.push('<print new-system="yes"/>');
  const clef = (c: Clef) => `<clef${st(c.staff)}><sign>${c.sign}</sign>${c.sign === 'percussion' ? '' : `<line>${c.line}</line>`}${c.oct ? `<clef-octave-change>${c.oct}</clef-octave-change>` : ''}</clef>`;
  const first = (b.clefs ?? []).filter(c => c.at <= 0), later = (b.clefs ?? []).filter(c => c.at > 0);
  if (!k || b.key !== undefined || b.time || first.length) o.push('<attributes>', k ? '' : `<divisions>${Q}</divisions>`, b.key !== undefined ? `<key><fifths>${b.key}</fifths></key>` : '', b.time ? `<time${b.time.hide ? ' print-object="no"' : b.time.sym ? ` symbol="${b.time.sym}"` : ''}><beats>${b.time.n}</beats><beat-type>${b.time.d}</beat-type></time>` : '', !k && p.staves > 1 ? `<staves>${p.staves}</staves>` : '', first.map(clef).join(''), !k && p.lines !== undefined ? `<staff-details><staff-lines>${p.lines}</staff-lines></staff-details>` : '', !k && p.transpose ? `<transpose><diatonic>${p.transpose.d}</diatonic><chromatic>${p.transpose.c}</chromatic></transpose>` : '', '</attributes>');
  if (b.left || b.ending?.on) o.push('<barline location="left">', b.left ? `<bar-style>${b.left === 'double' ? 'light-light' : 'heavy-light'}</bar-style>` : '', b.ending?.on ? `<ending number="${esc(b.ending.n)}" type="start">${esc(b.ending.n)}.</ending>` : '', b.left === 'repeat' ? '<repeat direction="forward"/>' : '', '</barline>');
  if (!b.evs.some(e => e.beam)) autobeam(b, time.n, time.d);
  let pos = 0; const go = (t: number) => { t = at(t); if (t > pos) o.push(`<forward><duration>${t - pos}</duration></forward>`); else if (t < pos) o.push(`<backup><duration>${pos - t}</duration></backup>`); pos = t; };
  const loose: { at: number; s: string }[] = [...(b.dirs ?? []).map(d => ({ at: d.at, s: dir(d, staff) })), ...(b.chords ?? []).map(h => ({ at: h.at, s: chord(h) })), ...later.map(c => ({ at: c.at, s: `<attributes>${clef(c)}</attributes>` }))].filter(x => x.s).sort((x, y) => x.at - y.at);
  const voices = [...new Set(b.evs.map(e => e.voice))].sort((x, y) => x - y); let first1 = true;
  const put = (upto: number) => { while (loose.length && loose[0].at <= upto) { const l = loose.shift()!; if (l.at !== pos) go(l.at); o.push(l.s); } };
  for (const v of voices) {
    const evs = b.evs.filter(e => e.voice === v).sort((x, y) => x.at - y.at || +!!y.grace - +!!x.grace);
    for (const e of evs) { if (first1) { const back = pos; put(e.at); if (pos !== back && pos !== e.at) go(e.at); } if (!e.grace || e.at !== pos) go(e.at); note(o, e, v, staff); if (!e.grace) pos += at(e.dur); }
    if (first1) { put(Infinity); first1 = false; }
  }
  if (!voices.length) { put(Infinity); if (b.len > 0) { go(0); for (let s = 1; s <= p.staves; s++) { go(0); o.push(`<note><rest measure="yes"/><duration>${at(b.len)}</duration><voice>${s * 4 - 3}</voice>${staff(s)}</note>`); pos = at(b.len); } } }
  go(Math.max(pos, b.len));
  const right = b.right ?? (last ? 'final' : undefined); if (right || b.ending?.off) o.push('<barline location="right">', right ? `<bar-style>${({ repeat: 'light-heavy', final: 'light-heavy', double: 'light-light', dashed: 'dashed', none: 'none' })[right]}</bar-style>` : '', b.ending?.off ? `<ending number="${esc(b.ending.n)}" type="${b.ending.off}"/>` : '', right === 'repeat' ? `<repeat direction="backward"${b.times && b.times > 2 ? ` times="${b.times}"` : ''}/>` : '', '</barline>');
  o.push('</measure>');
}

const DYN = /^(p{1,6}|f{1,6}|m[pf]|sf|sfp|sfpp|fp|rf|rfz|sfz|sffz|fz|n|pf|sfzp)$/;
function dir(d: Dir, staff: (n?: number) => string): string {
  const t: string[] = [], say = (s: string) => t.push(`<direction-type>${s}</direction-type>`);
  if (d.segno) say('<segno/>'); if (d.coda) say('<coda/>');
  if (d.words) say(d.box ? `<rehearsal>${esc(d.words)}</rehearsal>` : `<words${d.bold ? ' font-weight="bold"' : ''}${d.italic ? ' font-style="italic"' : d.bold ? '' : ' font-style="normal"'}>${esc(d.words)}</words>`); if (d.tempo) say(`<metronome><beat-unit>${TYPES[d.tempo.beat] ?? 'quarter'}</beat-unit>${'<beat-unit-dot/>'.repeat(d.tempo.dots ?? 0)}<per-minute>${Math.round(d.tempo.bpm)}</per-minute></metronome>`);
  if (d.dyn) say(DYN.test(d.dyn) ? `<dynamics><${d.dyn}/></dynamics>` : `<dynamics><other-dynamics>${esc(d.dyn)}</other-dynamics></dynamics>`); if (d.wedge) say(`<wedge type="${d.wedge}" number="${d.n ?? 1}"/>`); if (d.octave) say(`<octave-shift type="${d.octave.type}" size="${d.octave.size}" number="${d.n ?? 1}"/>`); if (d.pedal) say(`<pedal type="${d.pedal}" line="no"/>`);
  if (!t.length) return ''; const bpm = d.tempo ? d.tempo.bpm * (4 / d.tempo.beat) * (d.tempo.dots ? 1.5 : 1) : 0;
  return `<direction placement="${d.above ? 'above' : 'below'}">${t.join('')}${staff(d.staff)}${bpm ? `<sound tempo="${bpm}"/>` : ''}</direction>`;
}
const chord = (h: Harmony) => `<harmony><root><root-step>${S[h.step]}</root-step>${h.alter ? `<root-alter>${h.alter}</root-alter>` : ''}</root><kind${h.text !== undefined ? ` text="${esc(h.text)}"` : ''}>${h.kind}</kind>${h.bass ? `<bass><bass-step>${S[h.bass[0]]}</bass-step>${h.bass[1] ? `<bass-alter>${h.bass[1]}</bass-alter>` : ''}</bass>` : ''}</harmony>`;

const ACC: Record<string, string> = { '-2': 'flat-flat', '-1': 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp' }; export const accName = (a: number) => ACC[a];
function note(o: string[], e: Ev, v: number, staff: (n?: number) => string) {
  const dur = e.grace ? '' : `<duration>${at(e.dur)}</duration>`, tail = `<voice>${v}</voice>${e.whole ? '' : `<type>${TYPES[e.type] ?? 'quarter'}</type>`}${'<dot/>'.repeat(e.whole ? 0 : e.dots ?? 0)}`, mod = e.pair ? '<time-modification><actual-notes>2</actual-notes><normal-notes>1</normal-notes></time-modification>' : e.tup ? `<time-modification><actual-notes>${e.tup.a}</actual-notes><normal-notes>${e.tup.n}</normal-notes></time-modification>` : '', hid = e.hide ? ' print-object="no"' : '', g = e.grace ? `<grace${e.grace === 'slash' ? ' slash="yes"' : ''}/>` : '';
  const beam = e.beam && e.beam !== 'none' ? `<beam number="1">${e.beam}</beam>` : '';
  const marks = (n: Note | null, first: boolean) => {
    const t: string[] = []; if (n?.to) t.push('<tied type="stop"/>'); if (n?.from) t.push('<tied type="start"/>');
    if (first) { for (const s of e.slurs ?? []) t.push(`<slur number="${s.n % 6 + 1}" type="${s.on ? 'start' : 'stop'}"/>`); if (e.tup?.on) t.push('<tuplet type="start" bracket="' + (e.beam && e.beam !== 'none' ? 'no' : 'yes') + '"/>'); if (e.tup?.off) t.push('<tuplet type="stop"/>'); const orn = [...(e.orns ?? []).map(x => `<${x}/>`), e.trem ? `<tremolo type="${e.pair ?? 'single'}">${e.trem}</tremolo>` : ''].join(''); if (orn) t.push(`<ornaments>${orn}</ornaments>`); if (e.finger) t.push(`<technical><fingering>${esc(e.finger)}</fingering></technical>`); if (e.arts?.length) t.push(`<articulations>${e.arts.map(a => `<${a}/>`).join('')}</articulations>`); if (e.fermata) t.push('<fermata type="upright"/>'); }
    if (e.arp) t.push('<arpeggiate/>'); return t.length ? `<notations>${t.join('')}</notations>` : '';
  };
  if (!e.notes.length) { o.push(`<note${hid}>${g}<rest${e.whole ? ' measure="yes"' : ''}/>${dur}${tail}${mod}${staff(e.staff)}${beam}${marks(null, true)}</note>`); return; }
  e.notes.sort((x, y) => x.oct * 7 + x.step - y.oct * 7 - y.step).forEach((n, i) => o.push(`<note${hid}>${g}${i ? '<chord/>' : ''}<pitch><step>${S[n.step]}</step>${n.alter ? `<alter>${n.alter}</alter>` : ''}<octave>${n.oct}</octave></pitch>${dur}${n.to ? '<tie type="stop"/>' : ''}${n.from ? '<tie type="start"/>' : ''}${tail}${n.acc ? `<accidental>${n.acc}</accidental>` : ''}${mod}${e.stem ? `<stem>${e.stem}</stem>` : ''}${n.head ? `<notehead>${n.head}</notehead>` : ''}${staff(e.staff)}${i ? '' : beam}${marks(n, !i)}${i ? '' : (e.lyrics ?? []).map(l => `<lyric number="${l.no ?? 1}"><syllabic>${l.syl ?? 'single'}</syllabic><text>${esc(l.t)}</text>${l.line ? '<extend/>' : ''}</lyric>`).join('')}</note>`));
}

/** Programs keep pitches, not the signs in front of them. This writes the signs a reader needs. */
export function accidentals(s: Score) {
  for (const p of s.parts) { let key = 0; const carried = new Map<string, number>(); for (const b of p.bars) { if (b.key !== undefined) key = b.key; const now = new Map<string, number>(); for (const e of [...b.evs].sort((x, y) => x.at - y.at || +!!y.grace - +!!x.grace)) for (const n of e.notes) { const id = `${e.staff ?? 1}:${n.oct}:${n.step}`, was = now.get(id) ?? inKey(n.step, key); if (n.to && carried.get(id) === n.alter && !now.has(id)) continue; if (n.alter !== was) n.acc ??= accName(n.alter); now.set(id, n.alter); if (n.from) carried.set(id, n.alter); } } }
}

export async function show(s: Score, facts: Facts = {}): Promise<Opened> {
  if (!s.parts.length || !s.parts.some(p => p.bars.length)) throw new Error('There is no music in this file.');
  return engrave({ data: toXml(s), from: 'xml', head: s, staves: s.parts.reduce((a, p) => a + p.staves, 0), facts: { Title: s.title || undefined, Composer: s.composer || undefined, Parts: s.parts.length > 1 ? s.parts.length : undefined, ...facts } });
}
