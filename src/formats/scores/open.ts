import { decodeText, Zip } from '../../core/bytes.ts';
import type { Input, Open, Opened } from '../../core/types.ts';

const guitar = async ({ bytes }: Input) => { const g = await import('./guitar.ts'); return g.drawSong(await g.readSong(bytes)); };
const midi = async (i: Input): Promise<Opened> => {
  const m = await import('./midi.ts'), s = m.readMidi(await m.unwrap(i.bytes)), words = m.sungText(s.words);
  return { view: s.notes.tracks.length ? s.notes : { kind: 'text', text: words, wrap: true }, also: words.length > 40 && s.notes.tracks.length ? [{ name: 'Words', view: { kind: 'text', text: words, wrap: true } }] : [], facts: { Title: s.title || undefined, Tempo: `${s.bpm} beats a minute`, Time: s.time || undefined, Key: s.key || undefined, Tracks: s.notes.tracks.length, Copyright: s.copyright || undefined } };
};
const sheet = (from: 'xml' | 'mei' | 'abc') => async (i: Input) => (await import('./engine.ts')).engrave({ data: decodeText(i.bytes).replace(/^\ufeff/, ''), from });

const sung = async (i: Input, id: string) => { const v = await import('./vocal.ts'); return v.draw(await v.read(id, i.bytes)); };

const HOW: Record<string, (i: Input, id: string) => Promise<Opened> | Opened> = {
  midi, kar: midi, rmi: midi, xmf: midi,
  musicxml: async i => (await import('./musicxml.ts')).musicxml(decodeText(i.bytes)),
  mxl: async i => (await import('./musicxml.ts')).mxl(new Zip(i.bytes)),
  mscz: async i => (await import('./musescore.ts')).mscz(new Zip(i.bytes)),
  mscx: async i => (await import('./musescore.ts')).mscx(decodeText(i.bytes)),
  tuxguitar: async i => { const t = await import('./tuxguitar.ts'); return i.bytes[0] === 0x50 ? t.tgx(new Zip(i.bytes)) : t.tgb(i.bytes); },
  dorico: async i => (await import('./dorico.ts')).dorico(new Zip(i.bytes)),
  finale: async i => (await import('./finale.ts')).finale(new Zip(i.bytes)),
  noteworthy: async i => (await import('./nwc.ts')).nwc(i.bytes), 'noteworthy-text': async i => (await import('./nwc.ts')).nwc(i.bytes),
  humdrum: async i => (await import('./krn.ts')).krn(decodeText(i.bytes)),
  utau: sung, openutau: sung, 'vocaloid-2': sung, 'vocaloid-3': sung, synthv: sung, 'synthv-1': sung, cevio: sung, 'vocaloid-5': async (i, id) => { const v = await import('./vocal.ts'); return v.draw(await v.read(id, i.bytes, new Zip(i.bytes))); },
  chordpro: async i => (await import('./chords.ts')).chordpro(decodeText(i.bytes)), opensong: async i => (await import('./chords.ts')).opensong(decodeText(i.bytes)), 'typed-tab': async i => (await import('./chords.ts')).typed(decodeText(i.bytes)),
  mei: sheet('mei'), 'abc-tune': sheet('abc'),
  'guitar-pro-3': guitar, 'guitar-pro-4': guitar, 'guitar-pro-5': guitar, 'guitar-pro-6': guitar, 'guitar-pro-7': guitar, tabledit: guitar, 'capella-xml': guitar, alphatex: async i => { const [t, g] = await Promise.all([import('./tab.ts'), import('./guitar.ts')]); return g.drawSong(await t.fromTex(decodeText(i.bytes)), [{ name: 'Source', view: { kind: 'text', text: decodeText(i.bytes) } }]); },
};
/** What the readers say in their own words is not for people. */
const said = (e: unknown) => { const m = e instanceof Error ? e.message : ''; return /^[A-Z][^\n{}<>]{8,110}\.$/.test(m) ? m : 'This file is damaged or of an unknown version.'; };
const open: Open = async (id, input) => { const f = HOW[id]; if (!f) throw new Error('not a score'); try { return await f(input, id); } catch (e) { throw new Error(said(e)); } };
export default open;
