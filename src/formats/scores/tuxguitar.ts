import { Reader, Xml, type Zip } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { drawTab, type TabBar, type TabBeat, type TabNote, type TabSong, type TabTrack } from './tab.ts';

const FEEL = ['', 'triplet8th', 'triplet16th'], HARM = [undefined, 'nh', 'ah', 'th', 'ph', 'sh'] as const, spread = (p: [number, number][], k: number): [number, number][] => p.map(([x, y]) => [Math.round(x * 60 / 12), y * k]);
const tup = (a: number, b: number): [number, number] | undefined => a > 0 && b > 0 && a !== b ? [a, b] : undefined;

/** Version 2 and later: XML in a ZIP. */
export async function tgx(z: Zip): Promise<Opened> {
  const root = Xml.parse(await z.text('content.xml')), s = root.find('TGSong'); if (!s) throw new Error('This is not a TuxGuitar song.'); const t = (x: Xml | undefined, k: string) => x?.one(k)?.text.trim() ?? '', num = (x: Xml | undefined, k: string) => +t(x, k) || 0, at = (x: Xml | undefined, k: string, d = 0) => { const v = Number(x?.attr[k]); return Number.isFinite(v) && x?.attr[k] !== undefined ? v : d; };
  const chan = new Map(s.of('TGChannel').map(c => [t(c, 'id'), { program: num(c, 'program'), drum: num(c, 'bank') === 128 }])), bars: TabBar[] = s.of('TGMeasureHeader').map(h => { const ts = h.one('timeSignature'), tp = h.one('tempo'), base = at(tp, 'base', 4); return { n: at(ts, 'numerator', 4), d: at(ts, 'denominator', 4), tempo: Math.round((+(tp?.text ?? 120) || 120) * 4 / base * (tp?.attr.dotted === 'true' ? 1.5 : 1)), open: !!h.one('repeatOpen'), close: h.one('repeatClose') ? num(h, 'repeatClose') + 1 : undefined, alt: h.one('repeatAlternative')?.of('alternative').map(a => +a.text), mark: t(h, 'marker') || undefined, feel: t(h, 'tripletFeel') === 'eighth' ? FEEL[1] : t(h, 'tripletFeel') === 'sixteenth' ? FEEL[2] : undefined }; });
  const pts = (x: Xml | undefined, k: number) => x ? spread(x.of('point').map(p => [at(p, 'position'), at(p, 'value')]), k) : undefined;
  const note = (n: Xml): TabNote => { const h = n.one('harmonic'), g = n.one('grace'), tr = n.one('trill'), ty = h?.attr.type ?? ''; return { s: at(n, 'string', 1), f: at(n, 'value'), tie: !!n.one('tiedNote') || n.attr.tiedNote === 'true', dead: !!n.one('deadNote'), ghost: !!n.one('ghostNote'), accent: n.one('heavyAccentuatedNote') ? 2 : n.one('accentuatedNote') ? 1 : undefined, vib: !!n.one('vibrato'), pm: !!n.one('palmMute'), ring: !!n.one('letRing'), hammer: !!n.one('hammer'), slide: !!n.one('slide'), stacc: !!n.one('staccato'), tap: !!n.one('tapping'), bend: pts(n.one('bend'), 1), harm: h ? HARM[+ty] ?? (/^a/i.test(ty) ? 'ah' : /^t/i.test(ty) ? 'th' : /^p/i.test(ty) ? 'ph' : /^s/i.test(ty) ? 'sh' : 'nh') : undefined, trill: tr ? [at(tr, 'fret'), at(tr, 'value', 16)] : undefined, grace: g ? { f: at(g, 'fret'), d: 16, dead: g.attr.dead === 'true' } : undefined }; };
  const tracks = s.of('TGTrack').map((k): TabTrack => {
    const c = chan.get(t(k, 'channelId')), voices: TabBeat[][][] = [[], []];
    k.of('TGMeasure').forEach((m, i) => {
      if (i < bars.length && k === s.one('TGTrack') && m.one('keySignature')) bars[i].key = sharps(num(m, 'keySignature')); voices[0][i] = []; voices[1][i] = [];
      for (const b of m.of('TGBeat')) b.of('voice').slice(0, 2).forEach((v, vi) => {
        if (v.attr.empty === 'true') return; const d = v.one('duration'), dt = d?.one('divisionType'), ch = b.one('chord'), st = b.one('stroke'), ns = v.of('note');
        voices[vi][i].push({ d: at(d, 'value', 4), dots: d?.one('dotted') || d?.attr.dotted === 'true' || d?.attr.dotted === 'dotted' ? 1 : d?.one('doubleDotted') || d?.attr.dotted === 'doubleDotted' ? 2 : 0, tup: tup(at(dt, 'enters', 1), at(dt, 'times', 1)), notes: ns.map(note), text: vi ? undefined : t(b, 'text') || undefined, chord: vi ? undefined : ch?.attr.name || undefined, stroke: st?.attr.direction === 'up' ? 'bu' : st?.attr.direction === 'down' ? 'bd' : undefined, slap: ns.some(n => n.one('slapping')), pop: ns.some(n => n.one('popping')), fade: ns.some(n => n.one('fadeIn')), pick: at(ns.find(n => n.one('tremoloPicking'))?.one('tremoloPicking'), 'value') || undefined, bar: pts(ns.find(n => n.one('tremoloBar'))?.one('tremoloBar'), 2) });
      });
    });
    return { name: t(k, 'name'), program: c?.program, drum: c?.drum, strings: k.of('TGString').map(x => +x.text), capo: num(k, 'offset') || undefined, voices };
  });
  return drawTab({ title: t(s, 'name'), artist: t(s, 'artist'), album: t(s, 'album'), words: t(s, 'author'), copyright: t(s, 'copyright'), bars, tracks });
}
const sharps = (k: number) => k > 7 ? 7 - k : k;

/** Version 1.5 and its elder brothers: one run of bytes, every part led by its flags. */
export function tgb(b: Bytes): Promise<Opened> {
  const r = new Reader(b, false), wide = (n: number) => new TextDecoder('utf-16be').decode(r.bytes(n * 2)), str = () => wide(r.u8()), long = () => wide(r.u32()), many = (n: number, max: number) => { if (n < 0 || n > max) throw new Error('This file is damaged.'); return n; }, v = str(), ver = +(/(\d+)\.(\d+)/.exec(v) ?? []).slice(1).join('.');
  if (!/TuxGuitar/.test(v)) throw new Error('This is not a TuxGuitar song.'); if (ver !== 1.5 && ver !== 1.3 && ver !== 1.4) throw new Error('This file is from a very old TuxGuitar.');
  const s: TabSong = { bars: [], tracks: [] }; s.title = str(); s.artist = str(); s.album = str(); s.words = str(); str(); s.copyright = str(); str(); str(); long();
  const chan = new Map<number, { program: number; drum: boolean }>(); for (let i = many(r.u8(), 127); i > 0; i--) { const id = r.u16(), bank = r.u8(), program = r.u8(); r.skip(6); str(); for (let k = many(r.u16(), 9999); k > 0; k--) { str(); long(); } chan.set(id, { program, drum: bank === 128 }); }
  const dur = () => { const h = r.u8(), d = r.u8(); return { d, dots: h & 1 ? 1 : h & 2 ? 2 : 0, tup: h & 4 ? tup(r.u8(), r.u8()) : undefined }; }; let last: TabBar = { n: 4, d: 4, tempo: 120 };
  for (let i = many(r.u16(), 20000); i > 0; i--) { const h = r.u8(), m: TabBar = { n: last.n, d: last.d, tempo: last.tempo, feel: last.feel }; if (h & 1) { m.n = r.u8(); m.d = dur().d; } if (h & 2) m.tempo = r.u16(); m.open = !!(h & 4); if (h & 8) m.close = r.u16() + 1; if (h & 16) { const a = r.u8(); m.alt = []; for (let k = 0; k < 8; k++) if (a >> k & 1) m.alt.push(k + 1); } if (h & 32) { m.mark = str(); r.skip(3); } if (h & 64) m.feel = FEEL[r.u8()] || undefined; s.bars.push(m); last = m; }
  const curve = (off: number, k: number) => { const p: [number, number][] = []; for (let n = r.u8(); n > 0; n--) p.push([r.u8(), r.i8() - off]); return spread(p, k); };
  for (let n = many(r.u8(), 127), ti = 0; ti < n; ti++) {
    const h = r.u8(), name = str(), c = chan.get(r.u16()), voices: TabBeat[][][] = [[], []]; let key = 0;
    s.bars.forEach((bar, i) => {
      const mh = r.u8(), now = [{ flags: 0, dur: { d: 4 } as ReturnType<typeof dur> }, { flags: 0, dur: { d: 4 } as ReturnType<typeof dur> }]; voices[0][i] = []; voices[1][i] = []; let bh = 1, guard = 0;
      while (bh & 1) {
        if (++guard > 4096) throw new Error('This file is damaged.'); bh = r.u8(); const made: TabBeat[] = [];
        for (let vi = 0; vi < 2; vi++) if (bh & 16 << vi * 2) {
          const w = now[vi]; if (bh & 32 << vi * 2) w.flags = r.u8(); if (w.flags & 2) w.dur = dur(); const x: TabBeat = { ...w.dur, notes: [] };
          if (w.flags & 1) { let nh = 1; while (nh & 1) { nh = r.u8(); const t: TabNote = { f: r.u8(), s: r.u8(), tie: !!(nh & 2) }; if (nh & 8) r.u8(); if (nh & 4) { const e = r.u24(); if (e & 1) t.bend = curve(0, 1); if (e & 2) x.bar = curve(12, 2); if (e & 4) { const k = r.u8(); t.harm = HARM[k]; if (k !== 1) r.u8(); } if (e & 8) { const g = r.u8(); t.grace = { f: r.u8(), d: 16, dead: !!(g & 1) }; r.skip(3); } if (e & 16) t.trill = [r.u8(), r.u8()]; if (e & 32) x.pick = r.u8(); t.vib = !!(e & 64); t.dead = !!(e & 128); t.slide = !!(e & 256); t.hammer = !!(e & 512); t.ghost = !!(e & 1024); t.accent = e & 4096 ? 2 : e & 2048 ? 1 : undefined; t.pm = !!(e & 8192); t.stacc = !!(e & 16384); t.tap = !!(e & 32768); x.slap ||= !!(e & 65536); x.pop ||= !!(e & 131072); x.fade ||= !!(e & 262144); t.ring = !!(e & 524288); } x.notes.push(t); if (x.notes.length > 64) throw new Error('This file is damaged.'); } }
          voices[vi][i].push(x); made.push(x);
        }
        if (bh & 2) { const d = r.u8(); r.u8(); if (made[0]) made[0].stroke = d === 1 ? 'bu' : d === 2 ? 'bd' : undefined; } if (bh & 4) { const k = r.u8(), nm = str(); r.skip(1 + k); if (made[0] && nm) made[0].chord = nm; } if (bh & 8) { const t = str(); if (made[0]) made[0].text = t; }
      }
      if (mh & 1) r.u8(); if (mh & 2) key = r.u8(); if (!ti) bar.key = sharps(key);
    });
    const strings: number[] = []; for (let k = many(r.u8(), 32); k > 0; k--) strings.push(r.u8()); const offset = r.i8() - 24; r.skip(3); if (h & 4) { r.u16(); long(); } s.tracks.push({ name, program: c?.program, drum: c?.drum, strings, capo: offset > 0 ? offset : undefined, voices });
  }
  return drawTab(s);
}
