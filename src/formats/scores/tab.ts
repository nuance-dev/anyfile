// Tablature from other programs, written out as text the guitar engine reads.
import type { Bytes, Opened } from '../../core/types.ts';
import { drawSong, tab } from './guitar.ts';

export interface TabNote { s: number; f: number; tie?: boolean; dead?: boolean; ghost?: boolean; accent?: 1 | 2; vib?: boolean; pm?: boolean; ring?: boolean; hammer?: boolean; slide?: boolean; stacc?: boolean; bend?: [number, number][]; harm?: 'nh' | 'ah' | 'ph' | 'th' | 'sh'; tap?: boolean; trill?: [number, number]; grace?: { f: number; d: number; dead?: boolean } }
export interface TabBeat { d: number; dots?: number; tup?: [number, number]; notes: TabNote[]; text?: string; chord?: string; stroke?: 'bd' | 'bu'; slap?: boolean; pop?: boolean; fade?: boolean; pick?: number; bar?: [number, number][]; lyric?: string }
export interface TabBar { n: number; d: number; tempo?: number; open?: boolean; close?: number; alt?: number[]; mark?: string; key?: number; feel?: string; double?: boolean }
export interface TabTrack { name: string; program?: number; drum?: boolean; strings: number[]; capo?: number; bass?: boolean; voices: TabBeat[][][] }   // voices[voice][bar][beat]
export interface TabSong { title?: string; subtitle?: string; artist?: string; album?: string; words?: string; music?: string; copyright?: string; notes?: string; bars: TabBar[]; tracks: TabTrack[] }

const q = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ').trim()}"`, NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'], pitch = (m: number) => `${NAMES[m % 12]}${Math.floor(m / 12) - 1}`, KEYS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];

function noteText(n: TabNote, drum: boolean): string {
  const e: string[] = []; if (n.ghost) e.push('g'); if (n.accent) e.push(n.accent === 2 ? 'hac' : 'ac'); if (n.vib) e.push('v'); if (n.pm) e.push('pm'); if (n.ring) e.push('lr'); if (n.hammer) e.push('h'); if (n.slide) e.push('sl'); if (n.stacc) e.push('st'); if (n.bend && n.bend.length > 1) e.push(`be (${n.bend.map(p => `${p[0]} ${p[1]}`).join(' ')})`); if (n.harm) e.push(n.harm === 'nh' ? 'nh' : `${n.harm} 12`); if (n.trill) e.push(`tr ${n.trill[0]} ${n.trill[1]}`);
  return `${drum ? n.f : `${n.tie ? '-' : n.dead ? 'x' : n.f}.${n.s}`}${e.length ? `{${e.join(' ')}}` : ''}`;
}
export function toTex(s: TabSong): string {
  const o: string[] = []; for (const [k, v] of [['title', s.title], ['subtitle', s.subtitle], ['artist', s.artist], ['album', s.album], ['words', s.words], ['music', s.music], ['copyright', s.copyright]] as const) if (v?.trim()) o.push(`\\${k} ${q(v)}`);
  if (s.bars[0]?.tempo) o.push(`\\tempo ${s.bars[0].tempo}`); o.push('.');
  s.tracks.forEach((t, ti) => {
    o.push(`\\track ${q(t.name || `Track ${ti + 1}`)}`, t.drum ? '\\staff {score}' : '\\staff {score tabs}', t.drum ? '\\instrument percussion' : `\\instrument ${t.program ?? 25}`); if (!t.drum) { o.push(`\\tuning (${t.strings.map(pitch).join(' ')})`, t.bass ?? Math.max(...t.strings) < 50 ? '\\clef F4' : '\\clef G2'); if (t.capo) o.push(`\\capo ${t.capo}`); }
    t.voices.forEach((bars, vi) => {
      if (vi && !bars.some(b => b.some(x => x.notes.length))) return; if (t.voices.length > 1) o.push('\\voice'); let time = '', key: number | undefined;
      s.bars.forEach((b, i) => {
        if (!vi) { const m = `\\ts (${b.n} ${b.d})`; if (m !== time) o.push(time = m); if (b.key !== undefined && b.key !== key) o.push(`\\ks ${KEYS[(key = b.key) + 7]}`); if (!ti) { if (i && b.tempo && b.tempo !== s.bars[i - 1].tempo) o.push(`\\tempo ${b.tempo}`); if (b.open) o.push('\\ro'); if (b.close) o.push(`\\rc ${b.close}`); if (b.alt?.length) o.push(`\\ae (${b.alt.join(' ')})`); if (b.mark) o.push(`\\section ${q(b.mark)}`); if (b.feel) o.push(`\\tf ${b.feel}`); if (b.double) o.push('\\db'); } }
        for (const x of bars[i] ?? []) {
          for (const n of x.notes) if (n.grace) o.push(`${n.grace.dead ? 'x' : n.grace.f}.${n.s}.${n.grace.d}{gr}`);
          const e: string[] = []; if (x.dots) e.push(x.dots > 1 ? 'dd' : 'd'); if (x.tup) e.push(`tu (${x.tup[0]} ${x.tup[1]})`); if (x.text) e.push(`txt ${q(x.text)}`); if (x.chord) e.push(`ch ${q(x.chord)}`); if (x.stroke) e.push(x.stroke); if (x.slap) e.push('s'); if (x.pop) e.push('p'); if (x.fade) e.push('f'); if (x.notes.some(n => n.tap)) e.push('tt'); if (x.pick) e.push(`tp ${x.pick}`); if (x.bar && x.bar.length > 1) e.push(`tbe (${x.bar.map(p => `${p[0]} ${p[1]}`).join(' ')})`); if (x.lyric) e.push(`lyrics ${q(x.lyric)}`);
          const ns = [...new Map(x.notes.map(n => [t.drum ? n.f : n.s, n])).values()]; o.push(`${!ns.length ? 'r' : ns.length === 1 && !t.drum ? noteText(ns[0], false) : `(${ns.map(n => noteText(n, !!t.drum)).join(' ')})`}.${x.d}${e.length ? `{${e.join(' ')}}` : ''}`);
        }
        o.push('|');
      });
    });
  });
  return o.join('\n');
}
export async function drawTab(s: TabSong, more?: Opened['also']): Promise<Opened> {
  if (!s.tracks.length || !s.bars.length) throw new Error('There is no music in this file.'); return drawSong(await fromTex(toTex(s)), more);
}
export async function fromTex(text: string) {
  const A = await tab(), imp = new A.importer.AlphaTexImporter(); imp.initFromString(text, new A.Settings());
  try { return imp.readScore(); } catch (e) { const d = (e as { cause?: Error }).cause ?? e as Error; if (typeof process !== 'undefined' && process.env?.TEXLOG) { console.log(d, [...((imp as unknown as { parserDiagnostics?: Iterable<unknown> }).parserDiagnostics ?? []), ...((imp as unknown as { semanticDiagnostics?: Iterable<unknown> }).semanticDiagnostics ?? [])].slice(0, 5)); } throw new Error('This tab could not be read.'); }
}
export type { Bytes };
