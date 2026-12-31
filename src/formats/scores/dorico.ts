// Dorico keeps a score as a tree of named values, packed small: two lists of words, then the records that point at them.
// The layout follows the specification at https://github.com/kamilbaranskicom/dorico-file-format (CC BY 4.0).
import { decodeText, Xml, type Zip } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import type { Facts } from './engine.ts';
import { accidentals, lengthOf, Q, show, spell, ticks, type Bar, type Dir, type Ev, type Note, type Part, type Score } from './score.ts';

export interface Tree { k: string; v?: string; c: Tree[] }
export function unpack(b: Bytes): Tree {
  let p = 8; const u = () => { let v = 0, s = 1; for (;;) { const x = b[p++]; if (x === undefined) throw new Error('This score is cut short.'); v += (x & 127) * s; s *= 128; if (x < 128) return v; } }, d = new DataView(b.buffer, b.byteOffset, b.length), td = new TextDecoder();
  const words = () => { const n = d.getUint32(p, true); p += 4; const o: string[] = []; for (let i = 0; i < n; i++) { const e = b.indexOf(0, p); if (e < 0) throw new Error('This score is cut short.'); o.push(td.decode(b.subarray(p, e))); p = e + 1; } return o; };
  const keys = words(), values = words(), n = d.getUint32(p, true); p += 4; const T = b[p], all: Tree[] = [], kids: number[][] = [];
  for (let i = 0; i < n && p < b.length; i++) { const t = b[p++] - T & 255, r: Tree = { k: keys[u()], c: [] }, x = u(); all.push(r); if (t === 254) r.v = values[x]; else if (t === 0 || t === 1) { const m = u(), l: number[] = []; for (let j = 0; j < m; j++) l.push(u()); kids[i] = l; } else if (t !== 255) throw new Error('This score is from a version of Dorico that is not known here.'); }
  kids.forEach((l, i) => { all[i].c = l.filter(j => j > i).map(j => all[j]).filter(Boolean); }); return all[0];
}
export async function tree(z: Zip): Promise<Tree> {
  if (z.has('score.dtn')) return unpack(await z.read('score.dtn')); const like = (x: Xml): Tree => ({ k: x.tag, v: x.kids.some(k => typeof k !== 'string') ? undefined : x.text, c: x.kids.filter(k => typeof k !== 'string').map(like) }); return like(Xml.parse(decodeText(await z.read('score.xml'))));
}

const kid = (t: Tree | undefined, path: string) => { for (const k of path.split('/')) t = t?.c.find(x => x.k === k); return t; }, val = (t: Tree | undefined, path: string) => kid(t, path)?.v ?? '';
/** "7/2" quarters in ticks. */
const time = (s: string) => { const [a, b] = s.split('/').map(Number), n = a / (b || 1) * Q; return Number.isFinite(n) ? Math.round(n) : 0; };
const props = (e: Tree) => { const o: Record<string, string> = {}; for (const x of kid(e, 'propertyTable/entries')?.c ?? []) o[val(x, 'propertyType')] ??= val(x, 'value').replace(/^\w+: /, '').replace(/^"(.*)"$/, '$1'); return o; };
const ALTER: Record<string, number> = { kNatural: 0, kSharp: 1, kFlat: -1, kDoubleSharp: 2, kDoubleFlat: -2, natural: 0, sharp: 1, flat: -1, 'double-sharp': 2, 'double-flat': -2 }, FIFTH: Record<string, number> = { F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5 }, BASE = [0, 2, 4, 5, 7, 9, 11];
const ARTS: Record<string, string> = { kStaccato: 'staccato', kTenuto: 'tenuto', kStaccatissimo: 'staccatissimo', kStaccatoTenuto: 'detached-legato', kAccent: 'accent', kMarcato: 'strong-accent', kFallBend: 'falloff', kFallSmooth: 'falloff', kDoitBend: 'doit', kDoitSmooth: 'doit', kScoop: 'scoop', kLift: 'scoop', kPlopSmooth: 'plop' };
const CLEF: [RegExp, string, number][] = [[/bass/, 'F', 4], [/alto/, 'C', 3], [/tenor/, 'C', 4], [/soprano/, 'C', 1], [/baritone/, 'F', 3], [/percussion|unpitched/, 'percussion', 2], [/tab/, 'TAB', 5]];
const clefOf = (id: string) => { const c = CLEF.find(x => x[0].test(id)), oct = /15ma|15\.?up|two_?octaves_?up/.test(id) ? 2 : /8vb|8\.?ba|octave_?down|down\.8|\.8below/.test(id) ? -1 : /8va|octave_?up|up\.8|\.8above/.test(id) ? 1 : 0; return { sign: c?.[1] ?? 'G', line: c?.[2] ?? 2, oct: oct || undefined }; };
const KIND: Record<string, string> = { 'kMajor kNone': 'major', 'kMajor k6': 'major-sixth', 'kMajor k7': 'dominant', 'kMajor k9': 'dominant-ninth', 'kMajor k11': 'dominant-11th', 'kMajor k13': 'dominant-13th', 'kMajor kMaj7': 'major-seventh', 'kMajor kMaj9': 'major-ninth', 'kMajor kMaj11': 'major-11th', 'kMajor kMaj13': 'major-13th', 'kMinor kNone': 'minor', 'kMinor k6': 'minor-sixth', 'kMinor k7': 'minor-seventh', 'kMinor k9': 'minor-ninth', 'kMinor k11': 'minor-11th', 'kMinor k13': 'minor-13th', 'kMinor kMaj7': 'major-minor', 'kDiminished kNone': 'diminished', 'kDiminished k7': 'diminished-seventh', 'kAugmented kNone': 'augmented', 'kAugmented k7': 'augmented-seventh', 'kNoThird kNone': 'power', 'kRootOnly kNone': 'pedal', 'kPedalOnly kNone': 'pedal' };
const SHORT: Record<string, string> = { kMajor: '', kMinor: 'm', kDiminished: 'dim', kAugmented: 'aug', kNoThird: '' };

/** A stretch of a bar in lengths that can be written, tied where one is not enough. Dorico works this out itself, so the file does not say. */
export function pieces(from: number, len: number, bar: number, beat: number): { at: number; dur: number; type: number; dots: number }[] {
  const o: ReturnType<typeof pieces> = []; let at = from, left = len, guard = 0;
  while (left > 0 && guard++ < 64) {
    let best: { type: number; dots: number; t: number } | null = null; const off = at % bar;
    for (let type = .5; type <= 256 && !best; type *= 2) for (const dots of [2, 1, 0]) {
      const t = ticks(type, dots), base = ticks(type); if (t > left || (dots === 2 && t !== left)) continue;
      // a length starts where its own grid has a line, or half way for the common syncopation inside a half bar
      const grid = off % base === 0 || (dots === 0 && off % (base / 2) === 0 && base <= beat && t === left && Math.floor(off / (beat * 2)) === Math.floor((off + t - 1) / (beat * 2))); const whole = off === 0 && t === left; if (grid || whole) { best = { type, dots, t }; break; }
    }
    best ??= { ...lengthOf(left), t: left }; o.push({ at, dur: best.t, type: best.type, dots: best.dots }); at += best.t; left -= best.t;
  }
  return o;
}

interface Tup { at: number; end: number; a: number; n: number }
interface Sound { at: number; end: number; notes: Note[]; staff: number; arts: string[]; grace?: 'slash' | 'plain'; type?: number; dots?: number; orns?: string[] }
export async function dorico(z: Zip): Promise<Opened> { const { score, facts } = read(await tree(z)); return show(score, facts); }
export function read(t: Tree): { score: Score; facts: Facts } {
  const info = kid(t, 'info'), s: Score = { title: val(info, 'title'), subtitle: val(info, 'subtitle') || undefined, composer: val(info, 'composer') || undefined, lyricist: val(info, 'lyricist') || undefined, rights: val(info, 'copyright') || undefined, parts: [], groups: [] };
  if (/^Untitled Project/.test(s.title!)) s.title = '';
  const flows = kid(t, 'flows/array')?.c ?? [], tools = new Map<string, { t: Tree; player: string }>(); for (const p of kid(t, 'scorePlayers/array')?.c ?? []) for (const i of kid(p, 'instruments')?.c ?? []) tools.set(val(i, 'instrumentID'), { t: i, player: val(p, 'playerID') });
  // the order on the page: the players of the plain list, with each group put in at its place
  const groups = kid(t, 'scorePlayerGroups/array')?.c ?? [], ids = (g: Tree) => val(g, 'playerIDs').split(',').filter(Boolean), order = ids(groups.find(g => val(g, 'groupID') === '-1') ?? { k: '', c: [] });
  for (const g of groups.filter(g => val(g, 'groupID') !== '-1').sort((a, b) => +val(b, 'insertionIndex') - +val(a, 'insertionIndex'))) order.splice(Math.max(0, +val(g, 'insertionIndex') || 0), 0, ...ids(g));
  const place = (p: string) => { const i = order.indexOf(p); return i < 0 ? 1e6 : i; }, sorted = [...tools].sort((a, b) => place(a[1].player) - place(b[1].player)), parts = new Map<string, Part>();
  for (const [id, i] of sorted) { const staves = Math.max(1, +val(i.t, 'numStaves') || 1), p: Part = { name: val(i.t, 'nameData/singularFullName') || val(i.t, 'nameData/uiName'), abbr: val(i.t, 'nameData/singularShortName') || undefined, staves, bars: [], drum: /drum|percussion\.unpitched|cymbal/.test(val(i.t, 'entityID')) }; parts.set(id, p); s.parts.push(p); }
  let made = 0;
  for (const flow of flows) {
    const table = (n: string) => new Map((kid(flow, `elementTables/array/${n}ElementTableDefinition/array`)?.c ?? []).map(e => [val(e, 'elementID'), e])), bars = table('BarDivision'), keys = table('TonalityDivision'), lyrics = table('Lyric'), dyns = table('DynamicGroup');
    const block = new Map((kid(flow, 'blocks/array')?.c ?? []).map(b => [val(b, 'blockID'), b])), events = new Map<string, { at: number; end: number; e: Tree }[]>();
    for (const i of kid(flow, 'blockInstances/array')?.c ?? []) { const from = time(val(i, 'position')), to = events.get(val(i, 'streamID')) ?? []; for (const e of kid(block.get(val(i, 'blockID')), 'events')?.c ?? []) { const at = from + time(val(e, 'position')); to.push({ at, end: at + time(val(e, 'duration')), e }); } events.set(val(i, 'streamID'), to); }
    const globe = (kid(flow, 'eventStreams/array')?.c ?? []).filter(x => val(x, 'eventStreamType') === 'kGlobalTimebaseStream').flatMap(x => events.get(val(x, 'streamID')) ?? []).sort((a, b) => a.at - b.at);
    let end = 0; for (const l of events.values()) for (const e of l) end = Math.max(end, e.end);
    // bars
    const all: { at: number; end: number; n: number; d: number; b: Bar }[] = []; const marks = globe.filter(x => x.e.k === 'BarDivisionEventDefinition').map(x => { const d = kid(bars.get(val(x.e, 'barDivisionElementID')), 'barDivisionData'), sig = kid(d, 'timeSignature/timeSignaturesAndDivisions')?.c.map(y => kid(y, 'timeSignature')).filter(Boolean) ?? []; return { at: x.at, n: sig.map(y => +val(y, 'numerator') || 0).reduce((a, b) => a + b, 0), d: +val(sig[0], 'denominator') || 4, common: val(d, 'timeSignatureCommon') === 'true', line: val(d, 'barlineChangeIfAny/type'), hide: props(x.e).kTimeSignatureHide === 'true' }; });
    let n = 4, d = 4, at = 0, mi = 0; const lines: Record<string, Partial<Bar>> = { kDouble: { right: 'double' }, kFinal: { right: 'final' }, kThick: { right: 'final' }, kEndRepeat: { right: 'repeat' }, kDashed: { right: 'dashed' }, kEndAndStartRepeat: { right: 'repeat' } };
    while ((at < end || !all.length) && all.length < 4000) {
      const b: Bar = { len: 0, evs: [], dirs: [], clefs: [], chords: [] }; if (!all.length) b.line = made > 0;
      while (mi < marks.length && marks[mi].at <= at) { const m = marks[mi++], last = all[all.length - 1]?.b; if (m.n && m.d && (m.n !== n || m.d !== d || !all.length)) { n = m.n; d = m.d; b.time = { n, d, sym: m.common ? n === 4 ? 'common' : 'cut' : undefined, hide: m.hide || undefined }; } if (last && lines[m.line]) Object.assign(last, lines[m.line]); if (/StartRepeat/.test(m.line)) b.left = 'repeat'; }
      if (!all.length) b.time ??= { n, d, hide: !marks.length || undefined }; const full = Q * 4 * n / d, next = marks[mi]?.at ?? Infinity; b.len = Math.min(full, next - at); all.push({ at, end: at + b.len, n, d, b }); at += b.len; if (!(b.len > 0)) break;
    }
    const last = marks[marks.length - 1], tail = all[all.length - 1]?.b; if (tail && last && last.at >= end && lines[last.line]) Object.assign(tail, lines[last.line]);
    const find = (t: number) => { let lo = 0, hi = all.length - 1; while (lo < hi) { const m = lo + hi + 1 >> 1; if (all[m].at <= t) lo = m; else hi = m - 1; } return lo; };
    const key = (e: Tree) => { const r = kid(keys.get(val(e, 'tonalityDivisionElementID')), 'tonalityDivisionData/keySignature/root'), k = FIFTH[val(r, 'root/noteName')]; return k === undefined ? 0 : k + 7 * (ALTER[val(r, 'root/accidentalID').split('.').pop()!] ?? 0) - (val(r, 'tonalityType') === 'kKeySigMinor' ? 3 : 0); };
    const keyed = globe.filter(x => x.e.k === 'TonalityDivisionEventDefinition').map(x => ({ at: x.at, k: Math.max(-7, Math.min(7, key(x.e))) })), keyAt = (t: number) => { let k = 0; for (const x of keyed) if (x.at <= t) k = x.k; return k; };

    const top = new Map<Part, Bar[]>(); for (const p of s.parts) top.set(p, all.map(a => ({ ...a.b, evs: [], dirs: [], clefs: [], chords: [] }))); for (const b of top.values()) for (const k of keyed) { const i = find(k.at); if (all[i].at === k.at) b[i].key = k.k; } for (const b of top.values()) b[0].key ??= 0;
    const lead = s.parts[0] && top.get(s.parts[0])!, put = (b: Bar[] | undefined, t: number, d: Omit<Dir, 'at'>) => { if (!b?.length) return; let i = find(t); if (t >= all[i].end && i + 1 < b.length) i++; b[i].dirs!.push({ at: Math.min(t - all[i].at, all[i].b.len), ...d }); };
    let letter = 0;
    for (const x of globe) {
      const e = x.e; if (e.k === 'RehearsalMarkEventDefinition') { put(lead, x.at, { words: String.fromCharCode(65 + letter % 26).repeat(1 + Math.floor(letter / 26)) + val(e, 'data/customSuffix'), box: true, above: true }); letter++; }
      else if (e.k === 'ImmediateTempoChangeEventDefinition') { const v = +val(e, 'data/tempoValue'), words = val(e, 'data/text'); if (words || v) put(lead, x.at, { above: true, bold: true, words: words || undefined, tempo: v > 1e5 && v < 4e6 && val(e, 'data/type') === 'kAbsolute' ? { beat: 4, bpm: Math.round(6e7 / v) } : undefined }); }
      else if (e.k === 'GradualTempoChangeEventDefinition') { const words = val(e, 'data/text'); if (words) put(lead, x.at, { above: true, italic: true, words }); }
      else if (e.k === 'RepeatMarkerEventDefinition') { const k = val(e, 'sectionType'), j = val(e, 'jumpTypeAndQualification/jumpType'), q = val(e, 'jumpTypeAndQualification/jumpQualification'); put(lead, x.at, k === 'kSegno' ? { segno: true, above: true } : k === 'kCoda' ? { coda: true, above: true } : { above: true, italic: true, words: k === 'kFine' ? 'Fine' : j === 'kToCoda' ? 'To Coda' : `${j === 'kDaCapo' ? 'D.C.' : 'D.S.'}${q === 'kAlCoda' ? ' al Coda' : q === 'kAlFine' ? ' al Fine' : ''}` }); }
      else if (e.k === 'RepeatEndingLineEventDefinition' && lead) { const a = find(x.at), z = find(Math.max(x.at, x.end - 1)), k = (lead[a - 1]?.ending ? +(lead[a - 1].ending!.n) || 0 : 0) + 1; lead[a].ending = { n: String(k), on: true, off: a === z ? 'stop' : undefined }; if (z !== a) lead[z].ending = { n: String(k), off: 'stop' }; }
      else if (e.k === 'ChordSymbolEventDefinition' && lead) { const c = kid(e, 'chordSymbolData/primaryChord'), q = val(c, 'definition/quality'), iv = val(c, 'definition/interval'), step = 'CDEFGAB'.indexOf(val(c, 'root/noteName')); if (step < 0) continue; const alts = (kid(c, 'definition/alterations')?.c ?? []).map(a => { const g = val(a, 'degreeAndAdjustment/degree'), j = val(a, 'degreeAndAdjustment/adjustment'), k = val(a, 'type'); return k === 'kSuspended' ? `sus${g}` : `${k === 'kAdd' ? 'add' : k === 'kOmit' ? 'no' : ''}${j === 'kSharp' ? '♯' : j === 'kFlat' ? '♭' : ''}${g}`; }).join(''), bs = 'CDEFGAB'.indexOf(val(c, 'alteredBass/noteName') || '-'); const i = find(x.at); lead[i].chords!.push({ at: x.at - all[i].at, step, alter: ALTER[val(c, 'root/accidentalType')] ?? 0, kind: KIND[`${q} ${iv}`] ?? 'other', text: `${SHORT[q] ?? ''}${iv === 'kNone' ? '' : iv.replace(/^kMaj/, 'maj').replace(/^k/, '')}${alts}`, bass: bs < 0 ? undefined : [bs, ALTER[val(c, 'alteredBass/accidentalType')] ?? 0] }); }
    }
    const pauses = globe.filter(x => x.e.k === 'PauseEventDefinition' && val(x.e, 'pauseData/pauseType') === 'kFermata').map(x => x.at);

    for (const pl of kid(flow, 'flowPlayers/array')?.c ?? []) for (const fi of kid(pl, 'flowPlayerInstruments')?.c ?? []) {
      const id = val(fi, 'instrumentID'), p = parts.get(id); if (!p) continue; const mine = top.get(p)!, staves = kid(fi, 'staveStreamInfos')?.c ?? [], no = new Map(staves.map((x, i) => [val(x, 'staveID'), i + 1])); if (staves.length > p.staves) p.staves = staves.length;
      const defs = kid(tools.get(id)!.t, 'clefs')?.c ?? []; staves.forEach((_, i) => { if (defs[i] || defs[0]) mine[0].clefs!.push({ at: 0, staff: i + 1, ...clefOf(val(defs[i] ?? defs[0], 'idForTransposingLayouts')) }); });
      const local = [...pauses];
      const dynamics = (x: { at: number; e: Tree }, staff: number) => { for (const y of kid(dyns.get(val(x.e, 'dynamicGroupID')), 'subElements')?.c ?? []) { const t = x.at + time(val(y, 'position')); if (y.k === 'ImmediateChangeDynamicDefinition') { const m = [...val(y, 'intensity').matchAll(/\{(?:(int|bool): ([^}]*))?\}/g)].map(q => q[2]), l = m[0] === '1' ? 'p' : 'f'; put(mine, t, { staff, dyn: m[2] === 'true' ? `m${l}` : l.repeat(Math.max(1, Math.min(6, +m[3] || 1))) }); } else if (y.k === 'ForceDynamicDefinition') put(mine, t, { staff, dyn: { kForceDynamicSfz: 'sfz', kForceDynamicFz: 'fz', kForceDynamicRfz: 'rfz' }[val(y, 'type')] ?? 'sfz' }); else if (y.k === 'CombinedDynamicDefinition') { const a = +val(y, 'startIntensity') || 1, b = +val(y, 'endIntensity') || 1; put(mine, t, { staff, dyn: val(y, 'direction') === 'kDown' ? 'f'.repeat(a) + 'p'.repeat(b) : 'p'.repeat(a) + 'f'.repeat(b) }); } else if (y.k === 'GradualChangeDynamicDefinition') { const up = val(y, 'direction') !== 'kGradualDynamicDown', z = t + time(val(y, 'duration')); if (z > t) { put(mine, t, { staff, wedge: up ? 'crescendo' : 'diminuendo', n: staff }); put(mine, z, { staff, wedge: 'stop', n: staff }); } } } };
      for (const x of staves) { const staff = no.get(val(x, 'staveID'))!; for (const y of events.get(val(x, 'staveStreamID')) ?? []) { const e = y.e; if (e.k === 'ClefEventDefinition') { const i = find(y.at), c = { at: y.at - all[i].at, staff, ...clefOf(val(e, 'entityIDs/idForTransposingLayouts')) }; if (!i && !c.at) mine[0].clefs = mine[0].clefs!.filter(q => q.staff !== staff); mine[i].clefs!.push(c); } else if (e.k === 'DynamicGroupEventDefinition') dynamics(y, staff); else if (e.k === 'OttavaLineEventDefinition') { const m = /(up|down)\.(8|15)/.exec(val(e, 'entityID')); if (m) { put(mine, y.at, { staff, above: m[1] === 'up', octave: { type: m[1] === 'up' ? 'down' : 'up', size: +m[2] } }); put(mine, y.end, { staff, octave: { type: 'stop', size: +m[2] } }); } } else if (e.k === 'PedalLineEventDefinition') { put(mine, y.at, { staff, pedal: 'start' }); put(mine, y.end, { staff, pedal: 'stop' }); } else if (e.k === 'PauseEventDefinition' && val(e, 'pauseData/pauseType') === 'kFermata') local.push(y.at); } }
      const count = new Map<number, number>();
      for (const v of kid(fi, 'voiceStreamInfos')?.c ?? []) {
        const home = no.get(val(v, 'defaultLogicalStaveID')) ?? 1, evs = (events.get(val(v, 'voiceStreamID')) ?? []).sort((a, b) => a.at - b.at), sounds: Sound[] = [], tups: Tup[] = [], graces: Sound[] = [];
        for (const x of evs) {
          const e = x.e; if (e.k === 'DynamicGroupEventDefinition') dynamics(x, home); if (e.k === 'TupletEventDefinition') { const m = [...val(e, 'tupletDefinition').matchAll(/int: (\d+)/g)].map(q => +q[1]); if (m[0] > 1 && m[1] > 0) tups.push({ at: x.at, end: x.end, a: m[0], n: m[1] }); }
          if (e.k !== 'NoteEventDefinition' && e.k !== 'GraceNoteEventDefinition') continue; const pr = props(e), [pa, pb] = val(e, 'pitch').split('/').map(Number), midi = Math.round(pa / (pb || 1)); if (!Number.isFinite(midi)) continue;
          let note = spell(midi, keyAt(x.at)); const step = 'CDEFGAB'.indexOf(pr.kNoteSpelling || '-'); if (step >= 0) { const oct = Math.round((midi - BASE[step]) / 12) - 1, alter = midi - (oct + 1) * 12 - BASE[step]; if (Math.abs(alter) < 3) note = { step, alter, oct }; }
          const over = val(e, 'logicalStaveIDOverride'), staff = no.get(over) ?? home, arts = [pr.kArticulationDuration, pr.kArticulationForce, pr.kNoteOutwardJazzArticulationType, pr.kNoteInwardJazzArticulationType].map(q => ARTS[q ?? '']).filter(Boolean);
          const grace = e.k[0] === 'G', l = grace ? lengthOf(time(val(e, 'notatedDuration')) || Q / 2) : null, to = grace ? graces : sounds, was = to.find(q => q.at === x.at && q.end === x.end && q.staff === staff && !grace); if (was) { was.notes.push(note); was.arts.push(...arts.filter(a => !was.arts.includes(a))); } else to.push({ at: x.at, end: x.end, notes: [note], staff, arts, ...(l ? { grace: val(e, 'slashed') === 'false' ? 'plain' as const : 'slash' as const, type: l.type, dots: l.dots } : {}) });
        }
        if (!sounds.length && !graces.length) continue; const k = count.get(home) ?? 0; count.set(home, k + 1); const base = (home - 1) * 4 + 1 + k;
        // one voice says one thing at a time: what overlaps goes to a further voice
        const rows: Sound[][] = []; for (const x of sounds) { const r = rows.find(r => r[r.length - 1].end <= x.at) ?? (rows.push([]), rows[rows.length - 1]); r.push(x); }
        if (!rows.length) rows.push([]);
        rows.forEach((row, ri) => {
          const voice = ri ? 100 + base * 8 + ri : base, up = val(v, 'voiceDirection'), stem = /Force/.test(up) ? /Up/.test(up) ? 'up' as const : 'down' as const : undefined, first = new Map<number, Ev>(), lastOf = new Map<number, Ev>();
          const lay = (from: number, to: number, x: Sound | null) => {
            let t = from, begun = false, open: Ev | null = null; while (t < to) {
              const i = find(t), b = all[i]; let z = Math.min(to, b.end); if (z <= t) break; const tup = tups.find(q => q.at <= t && t < q.end), nx = tups.find(q => q.at > t && q.at < z); if (tup) z = Math.min(z, tup.end); else if (nx) z = nx.at;
              if (!x && !tup && t === b.at && z === b.end) { if (ri === 0) mine[i].evs.push({ at: 0, dur: b.b.len, type: 1, voice, staff: home, notes: [], whole: true, hide: k > 0 || undefined }); t = z; continue; }
              const k1 = tup ? tup.a / tup.n : 1, org = tup ? tup.at : b.at, beat = b.d >= 8 && b.n % 3 === 0 && b.n > 3 ? ticks(b.d) * 3 : ticks(b.d);
              for (const q of pieces(Math.round((t - org) * k1), Math.round((z - t) * k1), tup ? 1e12 : b.b.len, beat)) {
                const a = org + q.at / k1, dur = q.dur / k1, ev: Ev = { at: a - b.at, dur, type: q.type, dots: q.dots || undefined, voice, staff: x?.staff ?? home, notes: x ? x.notes.map(m => ({ ...m, to: begun || undefined })) : [], stem, hide: !x && (k > 0 || ri > 0) || undefined };
                if (tup) ev.tup = { a: tup.a, n: tup.n, on: Math.abs(a - tup.at) < 2 || undefined, off: Math.abs(a + dur - tup.end) < 2 || undefined }; if (x && !begun) { if (x.arts.length) ev.arts = x.arts; if (local.includes(x.at)) ev.fermata = true; first.set(x.at, ev); } if (open) for (const m of open.notes) m.from = true; if (x) { open = ev; begun = true; lastOf.set(x.at, ev); } mine[i].evs.push(ev);
              }
              t = z;
            }
          };
          let t = 0; for (const x of row) { if (x.at > t) lay(t, x.at, null); lay(x.at, x.end, x); t = Math.max(t, x.end); } const stop = all[all.length - 1].end; if (t < stop) lay(t, stop, null);
          if (ri) return; for (const g of graces) { const i = find(g.at); mine[i].evs.push({ at: g.at - all[i].at, dur: 0, type: g.type!, dots: g.dots, voice, staff: g.staff, notes: g.notes, grace: g.grace }); }
          for (const x of evs) {
            if (x.e.k === 'LyricEventDefinition') { const y = lyrics.get(val(x.e, 'lyricElementID')), ev = first.get(x.at) ?? [...first].reverse().find(q => q[0] <= x.at)?.[1], syl = ({ kWholeWord: 'single', kStart: 'begin', kMiddle: 'middle', kEnd: 'end' } as const)[val(y, 'syllableType') as 'kStart']; if (ev && y) (ev.lyrics ??= []).push({ t: val(y, 'text').replace(/_/g, '‿'), syl: syl ?? 'single', no: (+val(y, 'lineNumber') || 0) + 1, line: x.end > x.at && (syl === undefined || /WholeWord|End/.test(val(y, 'syllableType'))) || undefined }); }
            else if (x.e.k === 'SlurEventDefinition') { const a = first.get(x.at), zt = [...first.keys()].filter(q => q <= x.end && q > x.at).pop(), z = zt === undefined ? null : lastOf.get(zt); if (a && z && a !== z) { const no = made++ % 6; (a.slurs ??= []).push({ n: no, on: true }); (z.slurs ??= []).push({ n: no, on: false }); } }
          }
        });
      }
    }
    for (const p of s.parts) p.bars.push(...top.get(p)!); made++;
  }
  // a staff that nothing is written on rests
  for (const p of s.parts) for (const b of p.bars) for (let n = 1; n <= p.staves; n++) if (!b.evs.some(e => e.staff === n)) b.evs.push({ at: 0, dur: b.len, type: 1, voice: n * 4 - 3, staff: n, notes: [], whole: true });
  accidentals(s);
  return { score: s, facts: { Flows: flows.length > 1 ? flows.length : undefined, Pitch: 'As it sounds', 'Made with': val(info, 'lastSavedVersion') ? `Dorico ${val(info, 'lastSavedVersion')}` : undefined } };
}
