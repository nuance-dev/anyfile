import { Xml, type Zip } from '../../core/bytes.ts';
import type { Opened } from '../../core/types.ts';
import { fromTpc, Q, show, ticks, accidentals, type Bar, type Clef, type Dir, type Ev, type Lyric, type Note, type Part, type Score } from './score.ts';

export async function mscz(z: Zip): Promise<Opened> { const p = z.list().find(e => /^[^/]*\.mscx$/i.test(e.path)) ?? z.list().find(e => /\.mscx$/i.test(e.path)); if (!p) throw new Error('There is no score in this file.'); return mscx(await z.text(p.path)); }

const DUR: Record<string, number> = { long: .25, breve: .5, whole: 1, half: 2, quarter: 4, eighth: 8, '16th': 16, '32nd': 32, '64th': 64, '128th': 128, '256th': 256 };
const CLEF: Record<string, [string, number, number?]> = { G: ['G', 2], G8va: ['G', 2, 1], G15ma: ['G', 2, 2], G8vb: ['G', 2, -1], G8vbo: ['G', 2, -1], G8vbp: ['G', 2, -1], G8vbc: ['G', 2, -1], G1: ['G', 1], F: ['F', 4], F8vb: ['F', 4, -1], F8va: ['F', 4, 1], F15mb: ['F', 4, -2], F_8va: ['F', 4, 1], F3: ['F', 3], FB: ['F', 3], FC: ['F', 5], C1: ['C', 1], C2: ['C', 2], C3: ['C', 3], C4: ['C', 4], C5: ['C', 5], PERC: ['percussion', 2], PERC2: ['percussion', 2], TAB: ['G', 2, -1], TAB4: ['G', 2, -1], TAB2: ['G', 2, -1] };
const ART: [RegExp, string][] = [[/staccatissimo|wedge/i, 'staccatissimo'], [/tenutostaccato|portato/i, 'detached-legato'], [/marcatostaccato/i, 'strong-accent'], [/accentstaccato/i, 'accent'], [/staccato/i, 'staccato'], [/tenuto/i, 'tenuto'], [/marcato/i, 'strong-accent'], [/accent|sforzato/i, 'accent']];
const ORN: [RegExp, string][] = [[/trill/i, 'trill-mark'], [/turninverted|reverseturn/i, 'inverted-turn'], [/turn/i, 'turn'], [/prall|shorttrill/i, 'inverted-mordent'], [/mordent/i, 'mordent']];
const KIND: Record<string, string> = { '': 'major', m: 'minor', min: 'minor', '-': 'minor', 7: 'dominant', maj7: 'major-seventh', Maj7: 'major-seventh', M7: 'major-seventh', m7: 'minor-seventh', dim: 'diminished', o: 'diminished', dim7: 'diminished-seventh', aug: 'augmented', '+': 'augmented', m7b5: 'half-diminished', 6: 'major-sixth', m6: 'minor-sixth', 9: 'dominant-ninth', sus4: 'suspended-fourth', sus2: 'suspended-second' };
export const kindOf = (t: string) => KIND[t] ?? (/^(m|min|-)(?!aj)/.test(t) ? 'minor' : /^(o|dim)/.test(t) ? 'diminished' : 'other');
interface Tup { a: number; n: number; first: boolean; last?: Ev }
const frac = (s?: string) => { const m = /^(-?\d+)\/(\d+)$/.exec(s ?? ''); return m ? Q * 4 * +m[1] / +m[2] : 0; };
const words = (x?: Xml) => (x?.text ?? '').replace(/\s+/g, ' ').trim();

export const mscx = (text: string): Promise<Opened> => { const s = readMscx(text); return show(s.score, { 'Made with': `MuseScore ${s.by}` }); };
export function readMscx(text: string): { score: Score; by: string } {
  const root = Xml.parse(text).one('museScore'), sc = root?.one('Score') ?? root; if (!root || !sc) throw new Error('This is not a MuseScore file.');
  const v = parseFloat(root.attr.version ?? '3'), out: Score = { parts: [], groups: [] }, tag = (n: string) => words(sc.of('metaTag').find(m => m.attr.name === n)), staves = sc.of('Staff'), where = new Map<string, { p: Part; s: number }>(), starts = new Map<Part, Clef[]>();
  for (const p of sc.of('Part')) {
    const inst = p.one('Instrument'), name = words(inst?.one('longName') ?? inst?.one('name')) || words(inst?.one('trackName') ?? p.one('trackName')), ch = inst?.one('Channel'), chr = +(words(inst?.one('transposeChromatic')) || 0), dia = +(words(inst?.one('transposeDiatonic')) || 0), group = p.one('Staff')?.one('StaffType')?.attr.group, ss = p.of('Staff');
    const part: Part = { name, abbr: words(inst?.one('shortName')) || undefined, staves: Math.max(1, ss.length), bars: [], program: +(ch?.one('program')?.attr.value ?? 0) || 0, drum: words(inst?.one('useDrumset')) === '1' || group === 'percussion' }; if (chr) part.transpose = { d: dia, c: chr }; const lines = +(words(p.one('Staff')?.one('StaffType')?.one('lines')) || 0); if (lines && lines < 6 && lines !== 5) part.lines = lines;
    ss.forEach((s, i) => { const dc = CLEF[words(s.one('defaultClef') ?? s.one('defaultConcertClef') ?? inst?.of('clef').find(c => +(c.attr.staff ?? 1) === i + 1) ?? inst?.of('concertClef').find(c => +(c.attr.staff ?? 1) === i + 1))] ?? CLEF[part.drum ? 'PERC' : 'G']; (starts.get(part) ?? starts.set(part, []).get(part)!).push({ at: 0, staff: i + 1, sign: dc[0], line: dc[1], oct: dc[2] }); where.set(s.attr.id ?? String(where.size + 1), { p: part, s: i + 1 }); const b = s.one('bracket'); if (b && +(b.attr.span ?? 0) > ss.length && b.attr.type !== '-1') { let n = +b.attr.span, k = out.parts.length, all = sc.of('Part'); while (n > 0 && k < all.length) n -= all[k++].of('Staff').length; out.groups!.push({ from: out.parts.length, to: k - 1, sign: b.attr.type === '1' ? 'brace' : 'bracket' }); } });
    if (!ss.length) where.set(String(where.size + 1), { p: part, s: 1 }); out.parts.push(part);
  }
  for (const [i, st] of staves.entries()) {
    const w = where.get(st.attr.id) ?? where.get(String(i + 1)); if (!w) continue;
    if (!i) for (const t of st.of('VBox').flatMap(b => b.of('Text'))) { const k = words(t.one('style') ?? t.one('subtype')).toLowerCase(), s = (t.one('text')?.text ?? '').trim(); if (/^(title|work title)$/.test(k)) k === 'title' || !out.title ? out.title = s : out.subtitle ??= s; else if (/subtitle|movement title/.test(k)) out.subtitle ??= s; else if (k === 'composer') out.composer ??= s.replace(/\s*\n\s*/g, ', '); else if (k === 'lyricist' || k === 'poet') out.lyricist ??= s.replace(/\s*\n\s*/g, ', '); }
    staff(st, w.p, w.s, v);
  }
  for (const [p, cs] of starts) if (p.bars[0]) for (const c of cs) if (!p.bars[0].clefs!.some(x => x.at <= 0 && x.staff === c.staff)) p.bars[0].clefs!.push(c);
  out.title ||= tag('workTitle'); out.composer ||= tag('composer'); out.lyricist ||= tag('lyricist'); if (out.subtitle === out.title) out.subtitle = undefined; accidentals(out);
  return { score: out, by: words(root.one('programVersion')) || String(v) };
}

function staff(st: Xml, p: Part, s: number, version: number) {
  let time = { n: 4, d: 4 }, abs = 0; const slurs = new Set<number>(), free = () => { let i = 0; while (slurs.has(i)) i++; return i; }, spans = new Map<string, { kind: string; x: Xml }>();
  let mark = false; const vol: { now: { n: string; left: number } | null } = { now: null };
  const slurAt: { n: number; track: number }[] = [];
  const unit = version < 3 ? Q / 480 : 1;
  st.of('Measure').forEach((m, k) => {
    const b: Bar = p.bars[k] ??= { len: 0, evs: [], dirs: [], chords: [], clefs: [] }, len0 = frac(m.attr.len), vs = m.of('voice'), dirs = b.dirs!;
    let bar = len0 || time.n * Q * 4 / time.d;
    const flat = vs.length ? null : m.nodes, lanes: { track: number; nodes: Xml[] }[] = flat ? [{ track: 0, nodes: flat }] : vs.map((x, t) => ({ track: t, nodes: x.nodes }));
    for (const lane of lanes) {
      let at = 0, track = lane.track; let half = 0, graces: Ev[] = [], tup = null as Tup | null; const tups = new Map<string, Tup>();
      const heads = (x: Xml) => { const a = +(words(x.one('actualNotes')) || 3), n = +(words(x.one('normalNotes')) || 2); return { a, n, first: true }; };
      const span = (x: Xml, here: number, ev?: Ev, chord = false) => {   // version 3: a start carries what it is, an end only says "prev"
        const t = x.attr.type, go = !!x.one('next'), stop = !!x.one('prev'), body = x.nodes.find(n => n.tag === t);
        if (t === 'Slur' && ev && chord) { if (go) { const n = free(); slurs.add(n); (ev.slurs ??= []).push({ n, on: true }); slurAt.push({ n, track }); } if (stop) { const i = slurAt.findIndex(q => q.track === track), q = i < 0 ? slurAt.shift() : slurAt.splice(i, 1)[0]; if (q) { slurs.delete(q.n); (ev.slurs ??= []).unshift({ n: q.n, on: false }); } } return; }
        if (go && body) begin(t, body, here); else if (stop) finish(t, here);
      };
      const begin = (t: string, x: Xml, here: number) => {
        const sub = words(x.one('subtype')); if (words(x.one('visible')) === '0') return; spans.set(t, { kind: sub, x });
        if (t === 'HairPin') dirs.push(sub === '2' || sub === '3' ? { at: here, staff: s, words: words(x.one('beginText')) || (sub === '2' ? 'cresc.' : 'dim.'), italic: true } : { at: here, staff: s, wedge: sub === '1' ? 'diminuendo' : 'crescendo' });
        else if (t === 'Ottava') { const up = !/b/.test(sub) && sub !== '1' && sub !== '3', size = /15/.test(sub) || sub === '2' || sub === '3' ? 15 : 8; dirs.push({ at: here, staff: s, above: up, octave: { type: up ? 'down' : 'up', size } }); }
        else if (t === 'Pedal') dirs.push({ at: here, staff: s, pedal: 'start' });
        else if (t === 'Volta' && s === 1) vol.now = { n: words(x.one('endings')).replace(/\s*,\s*/g, ', ') || words(x.one('beginText') ?? x.one('text')).replace(/\D+$/, '') || '1', left: 0 };
        else if (t === 'TextLine') { const w = words(x.one('beginText')); if (w) dirs.push({ at: here, staff: s, words: w, italic: true, above: true }); }
      };
      const finish = (t: string, here: number) => { const o = spans.get(t); if (!o) return; spans.delete(t); if (t === 'HairPin' && o.kind !== '2' && o.kind !== '3') dirs.push({ at: here, staff: s, wedge: 'stop' }); else if (t === 'Ottava') dirs.push({ at: here, staff: s, octave: { type: 'stop', size: /15/.test(o.kind) ? 15 : 8 } }); else if (t === 'Pedal') dirs.push({ at: here, staff: s, pedal: 'stop' }); };
      for (const x of lane.nodes) {
        const own = x.one('track'); if (flat && /^(Chord|Rest|Tuplet)$/.test(x.tag)) track = own ? +words(own) % 4 : 0;
        const voice = (s - 1) * 4 + track + 1, say = (d: Omit<Dir, 'at'>) => { if (words(x.one('visible')) !== '0') dirs.push({ at, staff: s, ...d }); };
        switch (x.tag) {
          case 'tick': at = Math.max(0, +words(x) * unit - abs); break;
          case 'location': { const f = frac(words(x.one('fractions'))); at = Math.max(0, at + f); break; }
          case 'KeySig': if (s === 1 && !words(x.one('custom'))) { const a = x.one('concertKey') ?? x.one('accidental') ?? x.one('subtype'); if (a) b.key = Math.max(-7, Math.min(7, +words(a) || 0)); } break;
          case 'TimeSig': { const n = +words(x.one('sigN')) || 4, d = +words(x.one('sigD')) || 4, sub = words(x.one('subtype')); time = { n, d }; if (!len0) bar = n * Q * 4 / d; b.time ??= { n, d, sym: sub === '1' ? 'common' : sub === '2' ? 'cut' : undefined }; break; }
          case 'Clef': { const c = CLEF[words(x.one('concertClefType') ?? x.one('subtype'))]; if (c) { b.clefs!.push({ at, staff: s, sign: c[0], line: c[1], oct: c[2] }); if (c[0] === 'percussion') p.drum = true; } break; }
          case 'Tuplet': { const t = heads(x); if (x.attr.id) tups.set(x.attr.id, t); else tup = t; break; }
          case 'endTuplet': if (tup?.last?.tup) tup.last.tup.off = true; tup = null; break;
          case 'Dynamic': say({ dyn: words(x.one('subtype')) === 'other-dynamics' ? words(x.one('text')) : words(x.one('subtype')) || words(x.one('text')) }); break;
          case 'Tempo': { const bps = +words(x.one('tempo')) || 2, raw = x.one('text'), has = raw?.find('sym'), t = words(raw).replace(/^.*?=\s*[\d.,]+\s*/, '').trim(), dot = /Dot|\.\s*=/.test(raw?.text ?? '') && !!has; const plain = raw?.kids.map(c => typeof c === 'string' ? c : c.tag === 'sym' ? '' : c.text).join('').replace(/=.*$/, '').replace(/[().\s]+$/, '').trim(); if (words(x.one('visible')) !== '0') { if (plain) dirs.push({ at, staff: s, above: true, bold: true, words: plain }); if (has) { const u = has.text, beat = /Half/i.test(u) ? 2 : /8th/i.test(u) ? 8 : 4; dirs.push({ at, staff: s, above: true, tempo: { beat, dots: dot ? 1 : 0, bpm: bps * 60 * beat / 4 / (dot ? 1.5 : 1) } }); } else if (!plain && t) dirs.push({ at, staff: s, above: true, bold: true, words: t }); } break; }
          case 'StaffText': case 'SystemText': case 'Expression': case 'PlayTechAnnotation': { const t = words(x.one('text')); if (t) { const tempo = /tempo/i.test(words(x.one('style'))); say({ words: t, bold: tempo, italic: !tempo && x.tag === 'Expression', above: words(x.one('placement')) !== 'below' && x.tag !== 'Expression' }); } break; }
          case 'RehearsalMark': say({ words: words(x.one('text')), box: true, above: true }); break;
          case 'Marker': { const l = words(x.one('label')); say(/segno/i.test(l) ? { segno: true, above: true } : /coda/i.test(l) && !/to/i.test(l) ? { coda: true, above: true } : { words: words(x.one('text')) || l, italic: true, above: true }); break; }
          case 'Jump': dirs.push({ at: bar, staff: s, words: words(x.one('text')), italic: true, above: true }); break;
          case 'Harmony': { const inf = x.one('harmonyInfo') ?? x, r = inf.one('root'), n = words(inf.one('name')); if (r) { const q = fromTpc(+words(r), 60), bs = inf.one('base') ?? inf.one('bass'), bq = bs && +words(bs) > -2 ? fromTpc(+words(bs), 60) : null; b.chords!.push({ at, step: q.step, alter: q.alter, kind: kindOf(n), text: n, bass: bq ? [bq.step, bq.alter] : undefined }); } else if (n) say({ words: n, above: true }); break; }
          case 'Fermata': mark = true; break;
          case 'BarLine': { const t = words(x.one('subtype')); if (t === 'double') b.right = 'double'; else if (t === 'end') b.right ??= 'final'; else if (t === 'dashed' || t === 'dotted') b.right = 'dashed'; break; }
          case 'startRepeat': b.left = 'repeat'; break;
          case 'endRepeat': b.right = 'repeat'; b.times = +words(x) || 2; break;
          case 'LayoutBreak': break;
          case 'Spanner': span(x, at); break;
          case 'HairPin': case 'Ottava': case 'Pedal': case 'Volta': case 'TextLine': if (x.attr.id) { const t = x.tag; begin(t, x, at); spans.set(`#${x.attr.id}`, { kind: t, x }); } break;
          case 'endSpanner': { const o = spans.get(`#${x.attr.id}`); if (o) { spans.delete(`#${x.attr.id}`); finish(o.kind, at); if (o.kind === 'Volta' && vol.now) vol.now.left = -1; } break; }
          case 'Rest': case 'Chord': {
            const dt = words(x.one('durationType')), whole = dt === 'measure', type = whole ? 1 : DUR[dt] ?? 4, dots = +(words(x.one('dots')) || 0), tid = x.one('Tuplet'), t = tid ? tups.get(words(tid)) ?? null : tup, dur = whole ? frac(words(x.one('duration'))) || (x.one('duration')?.attr.z ? Q * 4 * +x.one('duration')!.attr.z / +x.one('duration')!.attr.n : bar) : ticks(type, dots, t ?? undefined);
            const g = x.nodes.find(n => /^(acciaccatura|appoggiatura|grace\d+(after|before)?)$/.test(n.tag)), move = +(words(x.one('staffMove') ?? x.one('move')) || 0), e: Ev = { at, dur: g ? 0 : dur, type, dots, voice, staff: Math.max(1, Math.min(p.staves, s + (x.one('staffMove') ? move : 0))), notes: [], whole: whole && x.tag === 'Rest', hide: words(x.one('visible')) === '0' || undefined };
            if (g) e.grace = g.tag === 'acciaccatura' ? 'slash' : 'plain';
            const bm = words(x.one('BeamMode')); if (bm === 'no') e.beam = 'none'; else if (bm === 'begin') (e as Ev & { cut?: boolean }).cut = true; else if (bm === 'mid') (e as Ev & { join?: boolean }).join = true;
            for (const n of x.of('Note')) {
              const midi = +words(n.one('pitch')), q = fromTpc(+(words(n.one('tpc')) || 14), midi); if (p.transpose && n.one('tpc2')) Object.assign(q, fromTpc(+words(n.one('tpc2')), midi - p.transpose.c));
              const hd = words(n.one('head') ?? n.one('headGroup')); if (hd === 'cross' || hd === '1') q.head = 'x'; else if (/slash/.test(hd)) q.head = 'slash'; else if (/diamond/.test(hd)) q.head = 'diamond';
              const tie = n.of('Spanner').filter(y => y.attr.type === 'Tie'); if (tie.some(y => y.one('next')) || n.one('Tie')) q.from = true; if (tie.some(y => y.one('prev'))) q.to = true; if (n.one('endSpanner')) q.to = true; if (n.one('Accidental')) { const a = words(n.one('Accidental')!.one('subtype')); q.acc = /bracket|paren/i.test(a) ? undefined : ({ accidentalFlat: 'flat', flat: 'flat', accidentalSharp: 'sharp', sharp: 'sharp', accidentalNatural: 'natural', natural: 'natural', accidentalDoubleSharp: 'double-sharp', 'sharp2': 'double-sharp', accidentalDoubleFlat: 'flat-flat', flat2: 'flat-flat' } as Record<string, string>)[a]; }
              const f = n.one('Fingering'); if (f) e.finger ??= words(f.one('text')); e.notes.push(q);
            }
            const ly: Lyric[] = x.of('Lyrics').map(l => ({ t: (l.one('text')?.text ?? '').trim(), no: +(words(l.one('no')) || 0) + 1, syl: (words(l.one('syllabic')) || 'single') as Lyric['syl'], line: !!l.one('ticks') || !!l.one('ticks_f') })).filter(l => l.t); if (ly.length) e.lyrics = ly;
            for (const a of x.of('Articulation')) { const n = words(a.one('subtype')); if (/fermata/i.test(n)) e.fermata = true; const ar = ART.find(r => r[0].test(n)), or = ORN.find(r => r[0].test(n)); if (or) (e.orns ??= []).push(or[1]); else if (ar) (e.arts ??= []).push(ar[1]); } for (const a of x.of('Ornament')) { const or = ORN.find(r => r[0].test(words(a.one('subtype')))); if (or) (e.orns ??= []).push(or[1]); }
            const tr = /^r(\d+)$/.exec(words(x.one('Tremolo')?.one('subtype') ?? x.one('TremoloSingleChord')?.one('subtype'))); if (tr) e.trem = Math.max(1, Math.log2(+tr[1]) - 2); const two = /^c(\d+)$/.exec(words(x.one('Tremolo')?.one('subtype') ?? x.one('TremoloTwoChord')?.one('subtype'))); if (two && !g && !half) { half = Math.max(1, Math.log2(+two[1]) - 2); e.pair = 'start'; } else if (half && !g && e.notes.length) { e.pair = 'stop'; } if (e.pair) { e.trem = half; e.dur /= 2; e.beam = 'none'; if (e.pair === 'stop') half = 0; } if (x.one('Arpeggio')) e.arp = true; if (mark) { e.fermata = true; mark = false; }
            const sd = words(x.one('StemDirection')); if (sd === 'up' || sd === 'down') e.stem = sd;
            for (const y of x.of('Spanner')) span(y, at, e, true); for (const y of x.of('Slur')) { const n = +(y.attr.number ?? y.attr.id ?? 0); (e.slurs ??= []).push({ n, on: y.attr.type === 'start' }); }
            if (g) { if (/after/.test(g.tag)) { b.evs.push(e); break; } graces.push(e); break; }
            if (t) { e.tup = { a: t.a, n: t.n, on: t.first || undefined }; t.first = false; t.last = e; if (tid) { const rest = lane.nodes.slice(lane.nodes.indexOf(x) + 1).some(y => words(y.one('Tuplet')) === words(tid)); if (!rest) e.tup.off = true; } }
            if (x.tag === 'Rest' && !e.hide && version < 3 && track && whole) e.hide = true; b.evs.push(...graces, e); graces = []; at += e.dur; break;
          }
        }
      }
    }
    b.len = Math.max(b.len, bar); if (words(m.one('irregular')) === '1' && !k) b.pickup = true; if (words(m.one('startRepeat')) || m.one('startRepeat')) b.left = 'repeat';
    const v0 = vol.now; if (v0 && s === 1) { const last = v0.left === -1 || !!m.one('endRepeat') || !!spans.get('Volta') === false; b.ending = { n: v0.n, on: v0.left === 0 || (v0.left === -1 && !p.bars[k - 1]?.ending), off: last ? b.right === 'repeat' ? 'stop' : 'discontinue' : undefined }; v0.left = v0.left || 1; if (last) vol.now = null; }
    beams(b, time, s); abs += bar;
  });
}

/** Groups by the beat, then as the writer changed them. */
function beams(b: Bar, time: { n: number; d: number }, s: number) {
  type E = Ev & { cut?: boolean; join?: boolean }; const mine = b.evs.filter(e => Math.floor((e.voice - 1) / 4) === s - 1 && !e.grace) as E[], compound = time.d >= 8 && time.n % 3 === 0 && time.n > 3, beat = compound ? ticks(time.d) * 3 : time.d >= 8 ? ticks(time.d) * time.n : ticks(time.d);
  for (const v of new Set(mine.map(e => e.voice))) {
    const evs = mine.filter(e => e.voice === v).sort((x, y) => x.at - y.at), half = time.d === 4 && time.n % 2 === 0 && evs.every(e => e.type <= 8 && !e.tup) ? beat * 2 : beat; let run: E[] = [];
    const end = () => { if (run.length > 1) run.forEach((e, i) => { e.beam = i ? i === run.length - 1 ? 'end' : 'continue' : 'begin'; }); else if (run[0]?.beam !== 'none' && run[0]) run[0].beam = undefined; run = []; };
    for (const e of evs) { const p = run[run.length - 1]; if (p && (e.cut || e.at !== p.at + p.dur || (!e.join && Math.floor(p.at / half) !== Math.floor(e.at / half)))) end(); if (e.type >= 8 && e.notes.length && e.beam !== 'none') run.push(e); else end(); } end();
  }
  if (!mine.some(e => e.beam && e.beam !== 'none') && mine.length) mine[0].beam ??= 'none';
}
