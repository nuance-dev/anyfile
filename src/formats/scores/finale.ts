// Finale 2014 and later (.musx). The music is one XML file, packed with gzip and then scrambled with a fixed row of numbers.
// How the scrambling works was found out by Chris Roode and Robert Patterson, whose denigma and musxdom projects (MIT) also explain most of the names in it. No code of theirs is used here.
import { decodeText, inflate, Xml, type Zip } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import type { Facts } from './engine.ts';
import { kindOf } from './musescore.ts';
import { accidentals, inKey, Q, show, type Bar, type Dir, type Ev, type Harmony, type Note, type Part, type Score } from './score.ts';

export function unscramble(b: Bytes): Bytes {
  const o = new Uint8Array(b.length); let s = 0;
  for (let i = 0; i < b.length; i++) { if (i % 0x20000 === 0) s = 0x28006d45; s = Math.imul(s, 0x41c64e6d) + 0x3039 >>> 0; const u = s >>> 16; o[i] = b[i] ^ (u + Math.floor(u / 255) & 255); }
  return o;
}
export async function finale(z: Zip): Promise<Opened> { const { score, facts } = read(decodeText(await inflate(unscramble(await z.read('score.dat')), 'gzip'))); return show(score, facts); }

const at = (x: Xml | undefined, path: string) => { for (const k of path.split('/')) x = x?.kids.find((y): y is Xml => typeof y !== 'string' && y.tag === k); return x; };
const str = (x: Xml | undefined, path: string) => at(x, path)?.text ?? '', num = (x: Xml | undefined, path: string) => +str(x, path) || 0, all = (x: Xml | undefined, tag: string) => (x?.kids ?? []).filter((y): y is Xml => typeof y !== 'string' && y.tag === tag);
const T = Q / 1024, SEMI = [0, 2, 4, 5, 7, 9, 11];
/** Where middle C sits below the top line says which clef it is. */
const CLEFS: Record<number, [string, number, number?]> = { [-10]: ['G', 2], [-4]: ['C', 3], [-2]: ['C', 4], 2: ['F', 4], [-3]: ['G', 2, -1], 9: ['F', 4, -1], 0: ['F', 3], [-12]: ['G', 1], [-6]: ['C', 2], [-8]: ['C', 1], [-17]: ['G', 2, 1], [-5]: ['F', 4, 1] };
const ARTS: Record<string, string> = { e4a0: 'accent', e4a1: 'accent', e4a2: 'staccato', e4a3: 'staccato', e4a4: 'tenuto', e4a5: 'tenuto', e4a6: 'staccatissimo', e4a7: 'staccatissimo', e4a8: 'staccatissimo', e4a9: 'staccatissimo', e4ac: 'strong-accent', e4ad: 'strong-accent', e4b2: 'detached-legato', e4b3: 'detached-legato', e4ce: 'breath-mark', e4d1: 'caesura', '3e': 'accent', '2e': 'staccato', '2d': 'tenuto', '5e': 'strong-accent', '76': 'strong-accent', '2c': 'breath-mark' };
const ORNS: Record<string, string> = { e566: 'trill-mark', e567: 'turn', e568: 'inverted-turn', e56c: 'inverted-mordent', e56d: 'mordent', d9: 'trill-mark', '54': 'turn', '4d': 'inverted-mordent', '6d': 'mordent' };
const DYN: Record<string, string> = { '\ue520': 'p', '\ue521': 'm', '\ue522': 'f', '\ue523': 'r', '\ue524': 's', '\ue525': 'z', '\ue526': 'n', '\ue527': 'pppppp', '\ue528': 'ppppp', '\ue529': 'pppp', '\ue52a': 'ppp', '\ue52b': 'pp', '\ue52c': 'mp', '\ue52d': 'mf', '\ue52e': 'pf', '\ue52f': 'ff', '\ue530': 'fff', '\ue531': 'ffff', '\ue532': 'fffff', '\ue533': 'ffffff', '\ue534': 'fp', '\ue535': 'fz', '\ue536': 'sf', '\ue537': 'sfp', '\ue538': 'sfpp', '\ue539': 'sfz', '\ue53a': 'sfpp', '\ue53b': 'sffz', '\ue53c': 'rf', '\ue53d': 'rfz' };
const NAMED: [RegExp, string][] = [[/^fortississ?issimo/, 'ffff'], [/^fortississimo/, 'fff'], [/^fortissimo/, 'ff'], [/^mezzo ?forte/, 'mf'], [/^forte ?piano/, 'fp'], [/^forzando/, 'fz'], [/^sforzando/, 'sf'], [/^sforzato/, 'sfz'], [/^forte/, 'f'], [/^mezzo ?piano/, 'mp'], [/^pianississ?issimo/, 'pppp'], [/^pianississimo/, 'ppp'], [/^pianissimo/, 'pp'], [/^piano/, 'p']];
const BEATS: Record<string, [number, number]> = { '\ue1d2': [1, 0], '\ue1d3': [2, 0], '\ue1d5': [4, 0], '\ue1d7': [8, 0], '\ueca2': [1, 0], '\ueca3': [2, 0], '\ueca5': [4, 0], '\ueca7': [8, 0], '\ueca9': [16, 0] };

/** Text comes with its look and with fields written into it, each after a ^. */
export function plain(s: string, field: (name: string) => string = () => ''): string {
  let o = ''; for (let i = 0; i < s.length; i++) {
    if (s[i] !== '^') { o += s[i]; continue; } if (s[i + 1] === '^') { o += '^'; i++; continue; }
    const m = /^\^([a-zA-Z]+)\(/.exec(s.slice(i, i + 40)); if (!m) continue; let d = 0, j = i + m[0].length - 1; for (; j < s.length; j++) if (s[j] === '(') d++; else if (s[j] === ')' && !--d) break;
    o += m[1] === 'flat' ? '♭' : m[1] === 'sharp' ? '♯' : m[1] === 'natural' ? '♮' : field(m[1]); i = j;
  } return o;
}
const num2 = (s: string | undefined) => +(s ?? 0) || 0;
/** Chord signs that have a letter of their own in the music fonts. */
const GLYPH: Record<string, string> = { e870: '°', e871: 'ø', e872: '+', e873: 'maj', e874: 'm', ed60: '♭', ed61: '♮', ed62: '♯', e260: '♭', e261: '♮', e262: '♯' };
const SOUNDLESS = /[\ue000-\uf8ff]/g;

export function read(xml: string): { score: Score; facts: Facts } {
  const top = all(Xml.parse(xml), 'finale')[0] ?? Xml.parse(xml), box = new Map<string, Map<string, Xml[]>>();
  // everything is looked up by kind and number; what belongs to a printed part repeats the score, so only the score is kept
  for (const sec of ['options', 'others', 'details', 'entries', 'texts']) for (const x of all(top, sec)[0]?.kids ?? []) {
    if (typeof x === 'string' || x.attr.part && x.attr.part !== '0') continue; const a = x.attr, id = a.entnum ?? (a.cmper1 !== undefined ? `${a.cmper1},${a.cmper2}` : a.cmper ?? a.number ?? a.type ?? ''); let m = box.get(x.tag); if (!m) box.set(x.tag, m = new Map()); const l = m.get(id); if (l) l.push(x); else m.set(id, [x]);
  }
  const get = (kind: string, id: string | number) => box.get(kind)?.get(String(id)) ?? [], one = (kind: string, id: string | number): Xml | undefined => get(kind, id)[0], ids = (kind: string) => [...box.get(kind)?.keys() ?? []], info = (t: string) => plain(one('fileInfo', t)?.text ?? '').trim();
  const block = (id: number) => { const b = one('textBlock', id), kind = str(b, 'textTag') === 'expression' ? 'expression' : 'blockText'; return plain(one(kind, num(b, 'textID'))?.text ?? '', info).replace(SOUNDLESS, '').replace(/\s+/g, ' ').trim(); };
  const s: Score = { title: info('title'), subtitle: info('subtitle') || undefined, composer: info('composer') || undefined, lyricist: info('lyricist') || undefined, rights: info('copyright').length > 1 ? info('copyright') : undefined, parts: [], groups: [] };

  /* Staves, in the order of the page; two or three under one brace are one instrument. */
  const used = get('instUsed', 0).map(x => num(x, 'inst')).filter(n => n > 0 && n < 32767 && one('staffSpec', n)), order = used.length ? [...new Set(used)] : ids('staffSpec').map(Number).filter(n => n > 0 && n < 32767).sort((a, b) => a - b), where = new Map<number, { p: Part; n: number }>();
  const groups = ids('staffGroup').filter(k => k.startsWith('0,')).map(k => one('staffGroup', k)!).map(g => ({ from: order.indexOf(num(g, 'startInst')), to: order.indexOf(num(g, 'endInst')), sign: num(g, 'bracket/id'), name: block(num(g, 'fullID')), abbr: block(num(g, 'abbrvID')) })).filter(g => g.from >= 0 && g.to >= g.from);
  const tones = (st: Xml | undefined) => { const k = at(st, 'transposition/keysig'), c = at(st, 'transposition/chromatic'), step = num(k ?? c, 'interval'), key = num(k, 'adjust'), alt = num(c, 'alternate'); return { step, key, alt, on: !!(step || key || alt) }; };
  /** A style laid over some bars can say that the player takes another instrument. */
  const worn = (inst: number, m: number) => get('staffStyleAssign', inst).filter(a => num(a, 'startMeas') <= m && num(a, 'endMeas') >= m && !(num(a, 'startMeas') === m && num(a, 'startEdu') > 0)).map(a => one('staffStyle', num(a, 'style'))).filter(x => at(x, 'mask/transposition')).pop();
  const nameOf = (n: number) => { const st = one('staffSpec', n); return [block(num(st, 'fullName')), block(num(st, 'abbrvName'))]; };
  for (let i = 0; i < order.length; i++) {
    const g = groups.find(g => g.sign === 3 && g.from === i && g.to > i && g.to - i < 4), n = g ? g.to - i + 1 : 1, st = one('staffSpec', order[i]), t = tones(st), own = order.slice(i, i + n).map(nameOf).find(x => x[0]) ?? ['', ''];
    // steps up and the change of key together say how many half tones: seven for every fifth, twelve for every seven steps
    let semis = t.alt ? SEMI[(t.step % 7 + 7) % 7] + 12 * Math.floor(t.step / 7) + t.alt : 0; if (!t.alt && t.on) { const want = t.step * 12 / 7, pc = (t.key * 7 % 12 + 12) % 12; semis = pc + 12 * Math.round((want - pc) / 12); }
    const lines = at(st, 'staffLines') ? num(st, 'staffLines') : all(at(st, 'customStaff'), 'staffLine').length || 5;
    const p: Part = { name: own[0] || g?.name || undefined, abbr: own[1] || g?.abbr || undefined, staves: n, bars: [], drum: str(st, 'notationStyle') === 'percussion', transpose: t.on && semis ? { d: -t.step, c: -semis } : undefined, lines: lines === 5 ? undefined : lines };
    for (let k = 0; k < n; k++) where.set(order[i + k], { p, n: k + 1 }); s.parts.push(p); i += n - 1;
  }
  for (const g of groups) if (g.sign > 0 && g.sign !== 3 && g.to > g.from) { const a = s.parts.indexOf(where.get(order[g.from])!.p), b = s.parts.indexOf(where.get(order[g.to])!.p); if (b > a && !s.groups!.some(x => x.from <= b && x.to >= a)) s.groups!.push({ from: a, to: b, sign: 'bracket' }); }

  const measures = ids('measSpec').map(Number).sort((a, b) => a - b), clefDefs = all(one('clefOptions', ''), 'clefDef'), clefOf = (i: number) => { const d = clefDefs[i], a = num(d, 'adjust'), c = CLEFS[a]; return i === 4 || i === 12 ? { sign: 'percussion', line: 2 } : i === 16 || i === 17 ? { sign: 'TAB', line: 5 } : { sign: c?.[0] ?? 'G', line: c?.[1] ?? 2, oct: c?.[2] }; };
  const keyOf = (x: Xml | undefined) => { const k = num(x, 'keySig/key'), acc = k & 128 ? (k & 255) - 256 : k & 255; return at(x, 'keyless') || Math.abs(acc) > 7 ? { acc: 0, minor: false } : { acc, minor: (k >> 8 & 1) === 1 }; };
  const home = (k: { acc: number; minor: boolean }) => (((k.acc + (k.minor ? 3 : 0)) * 4) % 7 + 7) % 7;
  const syllables = new Map<string, { t: string; syl: 'single' | 'begin' | 'middle' | 'end' }[]>(), sung = (kind: string, n: number) => {
    const id = kind + n; let l = syllables.get(id); if (!l) { l = []; let open = false; for (const m of plain(one(kind, n)?.text ?? '').replace(SOUNDLESS, '').matchAll(/([^\s-]+)(-*)/g)) { const more = !!m[2]; l.push({ t: m[1], syl: open ? more ? 'middle' : 'end' : more ? 'begin' : 'single' }); open = more; } syllables.set(id, l); } return l;
  };
  const events = new Map<string, Ev>(), spots = new Map<string, number>(), cells = new Map<number, Bar[]>(), stretched = new Set<string>(); let time = '', letters = 0; const lastClef = new Map<number, number>();
  for (const id of ids('smartShape')) { const x = one('smartShape', id); if (str(x, 'shapeType') === 'wordExt') { const a = str(x, 'startTermSeg/endPt/entryNum'), b = str(x, 'endTermSeg/endPt/entryNum'); if (a !== b) stretched.add(`${a},${num(x, 'startLyricNum')}`); } }

  measures.forEach((m, mi) => {
    const spec = one('measSpec', m), beats = num(spec, 'beats') || 4, unit = num(spec, 'divbeat') || 1024, len = beats * unit, [sn, sd] = at(spec, 'useDisplayTimesig') ? [num(spec, 'dispBeats') || beats, num(spec, 'dispDivbeat') || unit] : [beats, unit];
    // a beat may be three eighths long: 2 beats of 1536 are 6/8
    let n = sn, d = 4096 / sd; if (!Number.isInteger(d)) { const base = sd / 3; n = sn * 3; d = 4096 / base; } if (!Number.isInteger(d) || !(d > 0)) { n = Math.round(len / 1024); d = 4; }
    const sig = `${n}/${d}`, line = str(spec, 'barline');
    const bars = new Map<Part, Bar>(); for (const p of s.parts) { const b: Bar = { len: len * T, evs: [], dirs: [], clefs: [], chords: [] }; if (sig !== time) b.time = { n, d, sym: at(spec, 'abbrvTime') ? sig === '4/4' ? 'common' : sig === '2/2' ? 'cut' : undefined : undefined }; if (at(spec, 'forRepBar')) b.left = 'repeat'; if (at(spec, 'bacRepBar')) b.right = 'repeat'; else if (line === 'double') b.right = 'double'; else if (line === 'final') b.right = 'final'; else if (line === 'dash') b.right = 'dashed'; else if (line === 'none') b.right = 'none'; bars.set(p, b); p.bars.push(b); }
    time = sig; const lead = s.parts[0]?.bars[mi]; cells.set(m, s.parts.map(p => p.bars[mi]));
    for (const inst of order) {
      const { p, n: staff } = where.get(inst)!, b = bars.get(p)!, st = one('staffSpec', inst), move = tones(worn(inst, m) ?? st), key = keyOf(one('floats', `${inst},${m}`) && at(one('floats', `${inst},${m}`), 'keySig') ? one('floats', `${inst},${m}`) : spec), kit = p.drum, shown = Math.max(-7, Math.min(7, key.acc + move.key));
      const was = p.bars.slice(0, mi).reduce<number | undefined>((a, x) => x.key ?? a, undefined); if (staff === 1 && shown !== was && !at(st, 'hideKeySigs')) b.key = shown;
      const hold = one('gfhold', `${inst},${m}`), list = num(hold, 'clefListID'), clefs = list ? get('clefEnum', list).map(c => ({ at: num(c, 'xEduPos') * T, i: num(c, 'clef') })) : [{ at: 0, i: hold && at(hold, 'clefID') ? num(hold, 'clefID') : num(st, 'defaultClef') }];
      const prev = lastClef.get(inst); let now = prev; for (const c of clefs) { if (c.i !== now && (hold || prev === undefined)) b.clefs!.push({ at: c.at, staff, ...clefOf(c.i) }); if (hold || prev === undefined) now = c.i; } lastClef.set(inst, now ?? 0);
      let wrote = false; const base = (staff - 1) * 10 + 1;
      for (let layer = 1; layer <= 4; layer++) {
        const fr = num(hold, `frame${layer}`); if (!fr) continue; const spec2 = get('frameSpec', fr), f = spec2.find(x => num(x, 'startEntry')) ?? spec2[0]; let pos = num(spec2.find(x => at(x, 'startTime')), 'startTime'), e = one('entry', num(f, 'startEntry')), guard = 0, pos2 = 0; const last = num(f, 'endEntry'); if (!e) continue;
        const tups: { a: number; n: number; left: number; r: number; fresh: boolean }[] = [];
        for (; e && guard++ < 2000; e = one('entry', num2(e.attr.next))) {
          const id = e.attr.entnum, dura = num(e, 'dura') || 1024, second = !!at(e, 'v2'), grace = !!at(e, 'graceNote'), tone = !!at(e, 'isNote'); let pow = 1; while (pow * 2 <= dura) pow *= 2; let dots = 0, rest = dura - pow; for (let h = pow / 2; h >= 1 && rest >= h; h /= 2) { dots++; rest -= h; }
          if (!grace) for (const q of get('tupletDef', id)) { const a = num(q, 'symbolicNum'), whole = a * num(q, 'symbolicDur'), real = num(q, 'refNum') * num(q, 'refDur'); if (a > 0 && whole > 0 && real > 0) { tups.push({ a, n: num(q, 'refNum') * num(q, 'refDur') / num(q, 'symbolicDur'), left: whole, r: real / whole, fresh: true }); } }
          const ratio = second ? 1 : tups.reduce((x, y) => x * y.r, 1), real = grace ? 0 : dura * ratio, start = second ? pos2 : pos; if (at(e, 'controller')) pos2 = pos;
          const ev: Ev = { at: start * T, dur: real * T, type: 4096 / pow, dots: dots || undefined, voice: base + (layer - 1) * 2 + (second ? 1 : 0), staff, notes: [], stem: at(e, 'freezeStem') ? at(e, 'upStem') ? 'up' : 'down' : undefined };
          if (grace) ev.grace = at(e, 'slashGrace') ? 'slash' : 'plain'; else if (tups.length && !second) { const t = tups[0], a = tups.reduce((x, y) => x * y.a, 1), nn = tups.reduce((x, y) => x * y.n, 1); ev.tup = Number.isInteger(nn) ? { a, n: nn, on: t.fresh || undefined } : { a: Math.round(a * 4), n: Math.round(nn * 4), on: t.fresh || undefined }; for (const x of tups) x.fresh = false; }
          if (tone) for (const nt of all(e, 'note')) {
            const lev = num(nt, 'harmLev'), alt = num(nt, 'harmAlt'), code = kit ? get('percussionNoteCode', id).find(c => num(c, 'noteID') === num2(nt.attr.id)) : undefined;
            const cross = at(nt, 'crossStaff') ? num(get('crossStaff', id).find(c => num(c, 'noteID') === num2(nt.attr.id)), 'instrument') : 0; if (cross && where.get(cross)?.p === p) ev.staff = where.get(cross)!.n;
            let dia = home(key) + lev + move.step; if (kit) { const pn = code && get('percussionNoteInfo', num(one('drumStaff', inst), 'whichDrumLib')).find(x => num(x, 'percNoteType') === num(code, 'noteCode')); if (pn) dia = num(pn, 'harmLev'); }
            let step = (dia % 7 + 7) % 7, alter = kit ? 0 : inKey(step, shown) + alt + move.alt;
            if (at(get('noteAlter', id).find(c => num(c, 'noteID') === num2(nt.attr.id)), 'enharmonic')) { const by = alter > 0 ? 1 : -1, was = SEMI[step] + alter + 12 * Math.floor(dia / 7); dia += by; step = (dia % 7 + 7) % 7; alter = was - SEMI[step] - 12 * Math.floor(dia / 7); }
            const note: Note = { step, oct: 4 + Math.floor(dia / 7), alter }; if (at(nt, 'tieStart')) note.from = true; if (at(nt, 'tieEnd')) note.to = true; ev.notes.push(note);
          } else if (dura === 4096 && !grace && len !== 4096 && !pos) { ev.whole = true; ev.dur = len * T; }
          const arts = get('articAssign', id).map(a => one('articDef', num(a, 'articDef'))).filter(Boolean).map(a => num(a, 'charMain').toString(16)); if (arts.length && ev.notes.length) { const l = arts.map(a => ARTS[a]).filter(Boolean), o = arts.map(a => ORNS[a]).filter(Boolean); if (l.length) ev.arts = [...new Set(l)]; if (o.length) ev.orns = [...new Set(o)]; if (arts.some(a => /^e4c[0-9a-f]$|^55$|^75$/.test(a) && a !== 'e4ce')) ev.fermata = true; const tr = arts.map(a => /^e22([0-4])$/.exec(a)?.[1]).find(x => x !== undefined); if (tr) ev.trem = +tr + 1; if (arts.some(a => a === 'e63c')) ev.arp = true; }
          let li = 0; for (const [kind, tag] of [['verse', 'lyrDataVerse'], ['chorus', 'lyrDataChorus'], ['section', 'lyrDataSection']]) for (const l of get(tag, id)) { const no = num(l, 'lyricNumber'), y = sung(kind, no)[num(l, 'syll') - 1]; if (y) (ev.lyrics ??= []).push({ ...y, no: kind === 'verse' ? no : 90 + ++li, line: stretched.has(`${id},${no}`) || undefined }); } ev.lyrics?.sort((x, y) => x.no! - y.no!);
          b.evs.push(ev); wrote = true; events.set(id, ev); spots.set(id, start * T);
          if (!grace) { if (second) pos2 += real; else { pos += real; if (tups.length) { let used = dura; for (let k = tups.length - 1; k >= 0; k--) { tups[k].left -= used; used *= tups[k].r; } while (tups.length && tups[tups.length - 1].left < 1) { tups.pop(); if (!tups.length && ev.tup) ev.tup.off = true; } } } }
          if (num2(id) === last) break;
        }
      }
      if (!wrote) b.evs.push({ at: 0, dur: len * T, type: 1, voice: base, staff, notes: [], whole: true });
      for (const c of get('chordAssign', `${inst},${m}`)) {
        const note = (deg: number, alter: number): [number, number] => { const st = (home(key) + deg + move.step) % 7; return [(st + 7) % 7, inKey((st + 7) % 7, shown) + alter]; }, [step, alter] = note(num(c, 'rootScaleNum'), num(c, 'rootAlter')), suf = at(c, 'showSuffix') ? get('chordSuffix', num(c, 'suffix')) : [];
        const text = suf.map(x => `${at(x, 'prefix') ? ({ plus: '+', minus: '-', sharp: '♯', flat: '♭' } as Record<string, string>)[str(x, 'prefix')] ?? '' : ''}${at(x, 'isNumber') ? num(x, 'suffix') : GLYPH[num(x, 'suffix').toString(16)] ?? (num(x, 'suffix') < 0xe000 && num(x, 'suffix') > 31 ? String.fromCodePoint(num(x, 'suffix')) : '')}`).join(''), h: Harmony = { at: num(c, 'horzEdu') * T, step, alter, kind: kindOf(text), text };
        if (at(c, 'showAltBass')) h.bass = note(num(c, 'bassScaleNum'), num(c, 'bassAlter')); if (at(c, 'showRoot')) b.chords!.push(h);
      }
    }
    /* Words and signs over the bar */
    const seen = new Set<string>();
    for (const x of get('measExprAssign', m)) {
      const to = num(x, 'staffAssign'), exp = num(x, 'textExprID'), def = one('textExprDef', exp); if (!def) continue; const off = num(x, 'horzEduOff'), spot = Math.max(0, Math.min(off, len)) * T, k = `${exp},${off}`, w = to > 0 ? where.get(to) : where.get(to === -2 ? order[order.length - 1] : order[0]); if (!w) continue; if (to <= 0) { if (seen.has(k)) continue; seen.add(k); }
      const raw = plain(one('expression', num(one('textBlock', num(def, 'textIDKey')), 'textID'))?.text ?? '', f => f === 'rehearsal' ? '\u0001' : f === 'value' ? str(def, 'value') : ''), kind = str(one('markingsCategory', num(def, 'categoryID')), 'categoryType'), said = str(def, 'descStr'), d: Dir = { at: spot, staff: w.n }, bar = bars.get(w.p)!;
      if (raw.includes('\u0001')) { const i = letters++; d.words = String.fromCharCode(65 + i % 26).repeat(1 + Math.floor(i / 26)); d.box = d.above = true; }
      else if (kind === 'dynamics') { const g = [...raw.trim()].map(c => DYN[c] ?? '').join(''), a = raw.replace(SOUNDLESS, '').trim(); d.dyn = g || (/^[pfmszrn]{1,6}$/.test(a) ? a : NAMED.find(q => q[0].test(said))?.[1]); if (!d.dyn) { if (!a) continue; d.words = a; d.italic = true; } }
      else { const words = raw.replace(SOUNDLESS, '').replace(/\s+/g, ' ').trim(), t = /=\s*(?:c\.?\s*)?(\d{2,3})/.exec(raw), beat = [...raw].map(c => BEATS[c]).find(Boolean); d.above = true; if (t && (beat || kind === 'tempoMarks')) { d.tempo = { beat: beat?.[0] ?? 4, dots: raw.includes('\ue1e7') || raw.includes('\uecb7') ? 1 : undefined, bpm: +t[1] }; const rest = words.replace(/(^|[\s(])\S?\s*=.*$/, '').replace(/[\s(]+$/, '').trim(); if (rest) d.words = rest; } else d.words = words; if (!d.words && !d.tempo) continue; d.bold = kind === 'tempoMarks'; d.italic = !d.bold && kind !== 'techniqueText'; if (kind === 'expressiveText') d.above = undefined; }
      bar.dirs!.push(d);
    }
    if (lead) for (const x of get('textRepeatAssign', m)) { const words = plain(one('textRepeatText', num(x, 'repnum'))?.text ?? str(one('textRepeatText', num(x, 'repnum')), 'rptText')).replace(SOUNDLESS, '').trim() || plain(str(one('textRepeatText', num(x, 'repnum')), 'rptText')).trim(), raw = str(one('textRepeatText', num(x, 'repnum')), 'rptText'); if (raw.includes('\ue047') || /^segno$/i.test(words)) lead.dirs!.push({ at: 0, above: true, segno: true }); else if (raw.includes('\ue048') || /^coda$/i.test(words)) lead.dirs!.push({ at: 0, above: true, coda: true }); else if (words) lead.dirs!.push({ at: /^(d\.|to |fine|al )/i.test(words) ? len * T : 0, above: true, italic: true, words }); }
  });

  /* First and second endings */
  const lead = s.parts[0]; if (lead) { const starts = ids('repeatEndingStart').map(Number).sort((a, b) => a - b); starts.forEach((m, i) => { const a = measures.indexOf(m); if (a < 0) return; const until = i + 1 < starts.length ? measures.indexOf(starts[i + 1]) - 1 : lead.bars.length - 1; let z = a; while (z < until && lead.bars[z].right !== 'repeat') z++; if (lead.bars[z].right !== 'repeat') z = a; const acts = all(one('repeatPassList', m), 'act').map(x => x.text).filter(x => +x > 0), n = acts.join(', ') || String(i + 1), off = lead.bars[z].right === 'repeat' ? 'stop' as const : 'discontinue' as const; lead.bars[a].ending = { n, on: true, off: a === z ? off : undefined }; if (z !== a) lead.bars[z].ending = { n, off }; }); }

  /* Slurs, hairpins and octave signs run from one place to another */
  let made = 0; const put = (inst: number, m: number, edu: number, d: Omit<Dir, 'at' | 'staff'>) => { const w = where.get(inst), i = measures.indexOf(m), b = i < 0 ? undefined : w?.p.bars[i]; if (b && w) b.dirs!.push({ at: Math.min(Math.round(edu * T), b.len), staff: w.n, ...d }); };
  /** The file has the notes as they are drawn; what the engraver wants is how they sound. */
  const lift = (inst: number, a: number, from: number, z: number, to: number, by: number) => { const w = where.get(inst); if (w) for (let i = Math.max(0, a); i <= z; i++) for (const e of w.p.bars[i]?.evs ?? []) if (e.staff === w.n && (i > a || e.at >= from - 1) && (i < z || e.at <= to + 1)) for (const n of e.notes) n.oct += by; };
  for (const id of ids('smartShape')) {
    const x = one('smartShape', id)!, kind = str(x, 'shapeType'), a = at(x, 'startTermSeg/endPt'), z = at(x, 'endTermSeg/endPt'); if (!a || !z || at(x, 'hidden')) continue; const ea = events.get(str(a, 'entryNum')), ez = events.get(str(z, 'entryNum')), pa = ea ? (spots.get(str(a, 'entryNum')) ?? 0) / T : num(a, 'edu'), pz = ez ? (spots.get(str(z, 'entryNum'))! + ez.dur) / T : num(z, 'edu');
    if (/slur/i.test(kind)) { if (ea && ez && ea !== ez) { const n = made++ % 6; (ea.slurs ??= []).push({ n, on: true }); (ez.slurs ??= []).push({ n, on: false }); } }
    else if (kind === 'cresc' || kind === 'decresc') { const n = 1 + made++ % 6; put(num(a, 'inst'), num(a, 'meas'), pa, { wedge: kind === 'cresc' ? 'crescendo' : 'diminuendo', n }); put(num(z, 'inst'), num(z, 'meas'), pz, { wedge: 'stop', n }); }
    else if (/^(two)?octave(up|down)$/i.test(kind)) { const up = /up$/i.test(kind), over = where.get(num(z, 'inst')), held = Math.max(0, ...(over?.p.bars[measures.indexOf(num(z, 'meas'))]?.evs ?? []).filter(e => e.staff === over!.n && Math.abs(e.at - (ez ? ez.at : pz * T)) < 2).map(e => e.dur)) / T, stop = ez ? pz : pz + held, size = /^two/.test(kind) ? 15 : 8; put(num(a, 'inst'), num(a, 'meas'), pa, { above: up, octave: { type: up ? 'down' : 'up', size } }); lift(num(a, 'inst'), measures.indexOf(num(a, 'meas')), pa * T, measures.indexOf(num(z, 'meas')), ez ? ez.at : pz * T, (up ? 1 : -1) * (size === 15 ? 2 : 1)); put(num(z, 'inst'), num(z, 'meas'), stop, { octave: { type: 'stop', size } }); }
  }
  if (!s.title) { const first = get('pageTextAssign', 0).concat(get('pageTextAssign', 1)).filter(x => (num(x, 'startPage') || 1) === 1).map(x => block(num(x, 'block'))).find(t => t.length > 1 && !/^(score|page)?\s*\d*$|##/i.test(t)); if (first && first.length < 90) s.title = first; }
  accidentals(s); const v = at(top, 'header/headerData/created/appVersion') ?? at(top, 'header/headerData/modified/appVersion'); return { score: s, facts: { 'Made with': v ? `Finale ${num(v, 'major') > 24 ? num(v, 'major') : num(v, 'major') + 2000 > 2013 ? num(v, 'major') + 2000 : num(v, 'major')}` : 'Finale' } };
}
