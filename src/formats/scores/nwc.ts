// NoteWorthy Composer. The packed file is turned into the program's own clip text, and that text into a score.
// The order of the packed fields follows music21 (c) 2006-2026 Michael Scott Asato Cuthbert, BSD licence.
import { ascii, decodeText, inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { accidentals, inKey, Q, show, ticks, type Bar, type Ev, type Lyric, type Note, type Part, type Score } from './score.ts';

export async function nwc(b: Bytes): Promise<Opened> {
  if (ascii(b, 0, 5) === '[NWZ]') b = await inflate(b.subarray(6), 'deflate', 1 << 26);
  const at = ascii(b, 0, 4096).indexOf('!NoteWorthyComposer'); return show(read(at >= 0 ? decodeText(b.subarray(at)) : unpack(b)));
}

const FLAT: Record<number, string> = { 2: 'Bb', 18: 'Bb,Eb', 19: 'Bb,Eb,Ab', 27: 'Bb,Eb,Ab,Db', 91: 'Bb,Eb,Ab,Db,Gb', 95: 'Bb,Eb,Ab,Db,Gb,Cb', 127: 'Bb,Eb,Ab,Db,Gb,Cb,Fb' }, SHARP: Record<number, string> = { 32: 'F#', 36: 'F#,C#', 100: 'F#,C#,G#', 108: 'F#,C#,G#,D#', 109: 'F#,C#,G#,D#,A#', 125: 'F#,C#,G#,D#,A#,E#', 127: 'F#,C#,G#,D#,A#,E#,B#' };
const DURS = ['Whole', 'Half', '4th', '8th', '16th', '32nd', '64th'], BARS = ['Single', 'Double', 'SectionOpen', 'SectionClose', 'LocalRepeatOpen', 'LocalRepeatClose', 'MasterRepeatOpen', 'MasterRepeatClose'], DYNS = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'];
const FLOW = ['Coda', 'Segno', 'Fine', 'ToCoda', 'DaCapo', 'DCalCoda', 'DCalFine', 'DalSegno', 'DSalCoda', 'DSalFine'];

function unpack(b: Bytes): string {
  const r = new Reader(b), s = () => { const z = b.indexOf(0, r.pos), e = z < 0 ? b.length : z, t = decodeText(b.subarray(r.pos, e)); r.seek(e + 1); return t; }, o: string[] = ['!NoteWorthyComposer(2.0)'], v = (t: string) => t.replace(/["|\r\n]+/g, ' ').trim();
  if (s() !== '[NoteWorthy ArtWare]') throw new Error('This is not a NoteWorthy score.'); const raw = r.seek(45).u16(), ver = raw === 0x146 ? 170 : raw === 0x14b ? 175 : raw >= 0x200 ? 200 : 0; if (!ver) throw new Error('This score is from a NoteWorthy older than 1.7.');
  r.skip(4); s(); s(); r.skip(10); const title = s(), author = s(), poet = ver >= 200 ? s() : '', right = s(); s(); s(); o.push(`|SongInfo|Title:"${v(title)}"|Author:"${v(author)}"|Lyricist:"${v(poet)}"|Copyright1:"${v(right)}"`);
  r.skip(2 + 5 + 1 + 1 + 2); s(); r.skip(3 + 32 + 1); if (ver >= 200) s(); r.skip(2); while (b[r.pos] === 0) r.pos++; r.skip(2); for (let i = ver > 170 ? 12 : 10; i > 0; i--) { s(); r.skip(4); } r.skip(4 + (ver >= 200 ? 1 : 0)); const staves = r.u8(); r.skip(1);
  for (let i = 0; i < staves; i++) {
    let name = s(), patch = 0, trans = 0, lyr = 0; if (ver >= 200) { const label = s(); s(); name = label || name; } s();
    if (ver >= 200) { r.skip(28); const layer = r.u16(); void layer; trans = r.i16(); r.skip(4 + 1 + 2); lyr = r.u16(); } else { r.skip(11); patch = Math.max(0, r.u8() - 1); r.skip(10); trans = r.i8(); r.skip(6 + 2); lyr = r.u16(); }
    o.push(`|AddStaff|Name:"${v(name)}"`, `|StaffInstrument|Patch:${patch}|Trans:${trans}`); if (lyr > 8) throw new Error('This score is damaged.'); if (lyr) r.skip(4);
    for (let k = 0; k < lyr; k++) { const size = r.u16(); if (!size) continue; r.skip(2); const from = r.pos; r.skip(2); const w: string[] = []; while (r.pos < from + size) { const t = s(); if (!t) break; w.push(t); } r.seek(from + size); o.push(`|Lyric${k + 1}|Text:"${v(w.join(''))}"`); }
    r.skip(lyr ? 4 : 2); let n = r.u16() - 2, acc = new Map<number, string>();
    const dur = (d: number, dots: number, grace: boolean, tri: number) => `${DURS[d] ?? '4th'}${dots & 1 ? ',DblDotted' : dots & 4 ? ',Dotted' : ''}${grace ? ',Grace' : ''}${tri ? `,Triplet${tri === 4 ? '=First' : tri === 12 ? '=End' : ''}` : ''}`;
    const note = () => { const d = r.u8(), a = r.bytes(3), c = r.bytes(2), pos = -r.i8(), f = r.u8(); if (ver <= 170) r.skip(2); if (ver >= 200 && f & 64) r.u8(); const k = ((pos % 7) + 7) % 7, sign = ['#', 'b', 'n', 'x', 'v', ''][f & 7] ?? ''; if (sign) acc.set(k, sign); return { d: dur(d, c[0], !!(c[1] & 32), a[1] & 12), p: `${sign}${pos}${c[0] & 16 ? '^' : ''}`, o: `${c[0] & 32 ? 'Staccato,' : ''}${c[1] & 1 ? 'Slur,' : ''}` }; };
    const rest = (d: number, x: Bytes) => dur(d, x[3], false, x[1] & 12);
    const item = (): void => {
      const type = r.u16(); if (type > 18) throw new Error('This score is damaged.'); r.u8();
      if (type === 0) { const c = r.u16(), oct = r.u16(); o.push(`|Clef|Type:${['Treble', 'Bass', 'Alto', 'Tenor', 'Percussion'][c] ?? 'Treble'}${oct ? `|OctaveShift:Octave ${oct === 1 ? 'Up' : 'Down'}` : ''}`); }
      else if (type === 1) { const f = r.u8(); r.u8(); const h = r.u8(); r.skip(7); o.push(`|Key|Signature:${FLAT[f] ?? SHARP[h] ?? 'C'}`); }
      else if (type === 2) { const st = r.u8() & 7, c = r.u8(); acc = new Map(); o.push(`|Bar|Style:${BARS[st]}|Repeat:${c}`); }
      else if (type === 3) { const e = r.u8(); r.u8(); o.push(`|Ending|Endings:${[1, 2, 3, 4, 5, 6, 7, 8].filter(k => e >> k - 1 & 1).join(',')}`); }
      else if (type === 4) r.skip(8); else if (type === 5) { const a = r.u16(), d = r.u16(); r.u16(); o.push(`|TimeSig|Signature:${a}/${1 << Math.min(d, 6)}`); }
      else if (type === 6) { r.skip(2); const t = r.u16(), base = r.u8(), w = s(); o.push(`|Tempo|Base:${['Eighth', 'Eighth Dotted', 'Quarter', 'Quarter Dotted', 'Half', 'Half Dotted'][base] ?? 'Quarter'}|Tempo:${t}${w ? `|Text:"${v(w)}"` : ''}`); }
      else if (type === 7) { r.skip(2); const st = r.u8(); r.skip(4); o.push(`|Dynamic|Style:${DYNS[st & 7]}`); }
      else if (type === 8) { const t = note(); o.push(`|Note|Dur:${t.d}|Pos:${t.p}|Opts:${t.o}`); }
      else if (type === 9) { const d = r.u8(), x = r.bytes(5); r.skip(2); o.push(`|Rest|Dur:${rest(d, x)}`); }
      else if (type === 10 || type === 18) {
        const x = r.bytes(ver <= 170 ? 12 : ver === 175 ? 10 : 8); if (ver >= 200 && x[7] & 64) r.u8(); const count = ver === 175 ? x[8] : ver <= 170 ? x[8] : 0, from = o.length; for (let k = 0; k < count; k++) item();
        const got = o.splice(from).map(l => /Dur:([^|]*)\|Pos:([^|]*)\|Opts:(.*)/.exec(l)).filter(m => !!m), by = new Map<string, string[]>(); for (const m of got) by.set(m[1], [...by.get(m[1]) ?? [], m[2]]); const e = [...by]; pending = [];
        if (type === 18) o.push(`|RestChord|Dur:${rest(x[0], x)}${e[0] ? `|Dur2:${e[0][0]}|Pos2:${e[0][1].join(',')}` : ''}`); else if (e.length) o.push(`|Chord|Dur:${e[0][0]}|Pos:${e[0][1].join(',')}${e[1] ? `|Dur2:${e[1][0]}|Pos2:${e[1][1].join(',')}` : ''}|Opts:${got[0][3]}`); else if (!count) throw new Error('This score is from a newer NoteWorthy.');
      } else if (type === 11) r.skip(3); else if (type === 12) { r.skip(2); const st = r.u16(); o.push(`|Flow|Style:${FLOW[st] ?? ''}`); } else if (type === 13) r.skip(ver === 175 ? 34 : 33); else if (type === 14) { r.skip(2); const st = r.u8(); r.u8(); if (!st) o.push('|TempoVariance|Style:Fermata'); } else if (type === 15 || type === 16) r.skip(3);
      else { const pos = r.i8(); r.skip(2); const t = s(); if (t) o.push(`|Text|Text:"${v(t)}"|Pos:${-pos}`); }
    };
    let pending: string[] = []; void pending; try { while (n-- > 0) item(); } catch (e) { if (i || !(e instanceof RangeError)) throw e; }
  }
  return o.join('\n');
}

const CLEFS: Record<string, [string, number, number]> = { Treble: ['G', 2, 34], Bass: ['F', 4, 22], Alto: ['C', 3, 28], Tenor: ['C', 4, 26], Percussion: ['percussion', 2, 34] }, TYPE: Record<string, number> = { Whole: 1, Half: 2, '4th': 4, '8th': 8, '16th': 16, '32nd': 32, '64th': 64 };
export function read(text: string): Score {
  const s: Score = { parts: [] }; type Rec = { tag: string; f: Record<string, string> };
  const recs: Rec[] = text.split(/\r?\n/).filter(l => l[0] === '|').map(l => { const c = l.slice(1).split('|'), f: Record<string, string> = {}; for (const x of c.slice(1)) { const i = x.indexOf(':'); if (i > 0) f[x.slice(0, i)] = x.slice(i + 1).replace(/^"|"$/g, '').replace(/\\r\\n|\\n/g, '\n').replace(/\\(.)/g, '$1'); } return { tag: c[0], f }; });
  let p: Part | null = null, bar!: Bar, at = 0, key = 0, len = Q * 4, mid = 34, held = new Map<number, number>(), tied = new Map<number, number>(), slur = false, cue: string[] = [], verses: Lyric[][] = [], fer = false, wedge = '', trans = 0, keyMap = new Map<number, number>(), layer = false;
  const fresh = () => { bar = { len: 0, evs: [], dirs: [], clefs: [] }; p!.bars.push(bar); at = 0; held = new Map(); };
  const pitches = (list: string): Note[] => list.split(',').map(x => { const m = /^([#bnxv]?)(-?\d+)(\w?)(\^?)/.exec(x.trim()); if (!m) return null; const n = mid + +m[2], step = ((n % 7) + 7) % 7, oct = Math.floor(n / 7), alter = m[1] ? { '#': 1, b: -1, n: 0, x: 2, v: -2 }[m[1]]! : held.get(n) ?? tied.get(n) ?? keyMap.get(step) ?? inKey(step, key); if (m[1]) held.set(n, alter); const o: Note = { step, alter, oct, to: tied.has(n) || undefined, from: !!m[4] || undefined, head: m[3] === 'x' ? 'x' : m[3] === 'X' ? 'x' : undefined }; if (m[4]) next.set(n, alter); return o; }).filter(n => !!n); let next = new Map<number, number>();
  const length = (d: string) => { const c = d.split(','), type = TYPE[c[0]] ?? 4, dots = c.includes('Dotted') ? 1 : c.includes('DblDotted') ? 2 : 0, t = c.find(x => x.startsWith('Triplet')), tup = t ? { a: 3, n: 2, on: t.endsWith('First') || undefined, off: t.endsWith('End') || undefined } : undefined; return { type, dots, tup, grace: c.includes('Grace') ? 'slash' as const : undefined, slur: c.includes('Slur'), arts: [c.includes('Staccato') && 'staccato', c.includes('Tenuto') && 'tenuto', c.includes('Accent') && 'accent'].filter(x => !!x) as string[] }; };
  const add = (dur: string, pos: string | undefined, opts: string, voice: number, main = true) => {
    const l = length(dur), notes = pos ? pitches(pos) : [], d = l.grace ? 0 : ticks(l.type, l.dots, l.tup), e: Ev = { at, dur: d, type: l.type, dots: l.dots, tup: l.tup, grace: l.grace, voice, notes, arts: l.arts.length || /Staccato/.test(opts) ? l.arts.length ? l.arts : ['staccato'] : undefined };
    if (!pos && l.type === 1 && !l.dots && at === 0) { e.whole = undefined; } if (/Stem=Up/.test(opts)) e.stem = 'up'; else if (/Stem=Down/.test(opts)) e.stem = 'down'; if (fer && main) { e.fermata = true; fer = false; }
    if (main) { const go = l.slur || (/(^|,)Slur/.test(opts) && !/Slur=/.test(opts)); if (go && !slur && notes.length) (e.slurs ??= []).push({ n: 0, on: true }); if (!go && slur && notes.length) (e.slurs ??= []).push({ n: 0, on: false }); if (notes.length) { if (!slur && !notes.some(n => n.to) && !l.grace && !/Lyric=Never/.test(opts)) { const ly = verses.map((v, i) => { const x = v.shift(); return x?.t ? { ...x, no: i + 1 } : null; }).filter(x => !!x); if (ly.length) e.lyrics = ly; } slur = go; }
      const w = /Crescendo/.test(opts) ? 'crescendo' : /Diminuendo/.test(opts) ? 'diminuendo' : ''; if (w !== wedge) { if (wedge) bar.dirs!.push({ at, wedge: 'stop' }); if (w) bar.dirs!.push({ at, wedge: w as 'crescendo' }); wedge = w; } }
    bar.evs.push(e); return d;
  };
  for (const { tag, f } of recs) {
    if (tag === 'SongInfo') { s.title = f.Title; s.composer = f.Author; s.lyricist = f.Lyricist; s.rights = f.Copyright1; continue; }
    if (tag === 'AddStaff') { p = { name: f.Label || f.Name, staves: 1, bars: [], program: 0 }; s.parts.push(p); key = 0; keyMap = new Map(); mid = 34; len = Q * 4; tied = new Map(); slur = false; wedge = ''; verses = []; trans = 0; layer = false; fresh(); continue; } if (!p) continue;
    switch (tag) {
      case 'StaffProperties': if (f.Layer === 'Y') layer = true; break;
      case 'StaffInstrument': if (f.Patch) p.program = +f.Patch || 0; trans = +(f.Trans ?? 0) || 0; if (trans) p.transpose = { d: Math.round(trans * 7 / 12), c: trans }; break;
      case 'Lyric1': case 'Lyric2': case 'Lyric3': case 'Lyric4': { const out: Lyric[] = []; let inside = false; for (const m of (f.Text ?? '').matchAll(/([^\s-]*)(-|\s+|$)/g)) { if (!m[1] && !m[2]) continue; const dash = m[2] === '-'; if (!m[1] && !dash) continue; out.push({ t: m[1] === '_' ? '' : m[1].replace(/_/g, ' '), syl: dash ? inside ? 'middle' : 'begin' : inside ? 'end' : 'single' }); inside = dash; } verses[+tag[5] - 1] = out; break; }
      case 'Clef': { const c = CLEFS[f.Type] ?? CLEFS.Treble, o = /Up/.test(f.OctaveShift ?? '') ? 1 : /Down/.test(f.OctaveShift ?? '') ? -1 : 0; mid = c[2] + o * 7; bar.clefs!.push({ at, sign: c[0], line: c[1], oct: o || undefined }); if (f.Type === 'Percussion') p.drum = true; break; }
      case 'Key': { const g = f.Signature ?? 'C', sh = (g.match(/#/g) ?? []).length, fl = (g.match(/[A-G]b/g) ?? []).length; key = sh - fl; keyMap = new Map(); if (!at) bar.key = key; else bar.key ??= key; break; }
      case 'TimeSig': { const t = f.Signature === 'Common' ? [4, 4] : f.Signature === 'AllaBreve' ? [2, 2] : (f.Signature ?? '4/4').split('/').map(Number); len = Q * 4 * (t[0] || 4) / (t[1] || 4); bar.time = { n: t[0] || 4, d: t[1] || 4, sym: f.Signature === 'Common' ? 'common' : f.Signature === 'AllaBreve' ? 'cut' : undefined }; break; }
      case 'Bar': { const st = (f.Style ?? '').replace(/\s/g, ''), clean = !bar.evs.length && p.bars.length === 1; bar.len = at; if (/RepeatClose/.test(st)) bar.right = 'repeat'; else if (/Double/.test(st)) bar.right = 'double'; else if (/SectionClose/.test(st)) bar.right = 'final'; if (!clean) fresh(); if (/RepeatOpen/.test(st)) bar.left = 'repeat'; if (cue.length) cue = []; break; }
      case 'Ending': bar.ending = { n: (f.Endings ?? '1').replace(/D/, '').replace(/,$/, '') || '1', on: true, off: 'discontinue' }; break;
      case 'Tempo': bar.dirs!.push({ at, above: true, words: f.Text, bold: true, tempo: { beat: /Half/.test(f.Base ?? '') ? 2 : /Eighth/.test(f.Base ?? '') ? 8 : 4, dots: /Dotted/.test(f.Base ?? '') ? 1 : 0, bpm: +f.Tempo || 120 } }); break;
      case 'Dynamic': bar.dirs!.push({ at, dyn: f.Style }); break; case 'TempoVariance': if (/Fermata/.test(f.Style ?? '')) fer = true; else if (f.Style) bar.dirs!.push({ at, words: f.Style, italic: true, above: true }); break; case 'PerformanceStyle': if (f.Style) bar.dirs!.push({ at, words: f.Style, italic: true, above: true }); break;
      case 'Text': if (f.Text) bar.dirs!.push({ at, words: f.Text, above: +(f.Pos ?? 0) >= 0 }); break; case 'Flow': { const st = (f.Style ?? '').replace(/\s/g, ''); if (st) bar.dirs!.push(st === 'Segno' ? { at, segno: true, above: true } : st === 'Coda' ? { at, coda: true, above: true } : { at, above: true, italic: true, words: ({ ToCoda: 'To Coda', DaCapo: 'D.C.', DCalCoda: 'D.C. al Coda', DCalFine: 'D.C. al Fine', DalSegno: 'D.S.', DSalCoda: 'D.S. al Coda', DSalFine: 'D.S. al Fine' } as Record<string, string>)[st] ?? st }); break; }
      case 'Note': case 'Rest': case 'Chord': case 'RestChord': {
        next = new Map(); if (tag === 'Rest' && /^Whole$/.test(f.Dur ?? '') && len < Q * 4 * 2 && at === 0 && len !== Q * 4) { bar.evs.push({ at, dur: len, type: 1, voice: 1, notes: [], whole: true }); at += len; break; }
        const o = f.Opts ?? '', d = add(f.Dur ?? '4th', tag === 'Rest' || tag === 'RestChord' ? undefined : f.Pos ?? '0', o, 1), d2 = f.Dur2 && f.Pos2 ? add(f.Dur2, f.Pos2, '', 2, false) : 0; if (d2 && d2 < d) { /* the second voice waits for the first */ } at += d2 ? Math.min(d, d2) : d; if (tag !== 'Rest' || next.size) tied = next; break;
      }
    }
  }
  void layer; for (const x of s.parts) { while (x.bars.length > 1 && !x.bars[x.bars.length - 1].evs.length) x.bars.pop(); const l = x.bars[x.bars.length - 1]; if (l) l.len = Math.max(l.len, ...l.evs.map(e => e.at + e.dur), 0); }
  const most = Math.max(0, ...s.parts.map(x => x.bars.length)); for (const x of s.parts) while (x.bars.length < most) x.bars.push({ len: 0, evs: [] }); for (let i = 0; i < most; i++) { const l = Math.max(...s.parts.map(x => x.bars[i].len), 0); for (const x of s.parts) { const b = x.bars[i]; if (!b.len) b.len = l; } }
  accidentals(s); return s;
}
