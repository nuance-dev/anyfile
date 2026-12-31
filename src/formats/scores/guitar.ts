// Guitar scores: alphaTab reads them and lays out staff and tablature. Its small mark at the first system stays, as its makers ask.
import { esc } from '../../core/bytes.ts';
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { bytesOf, once } from './wasm.ts';
import { readMidi, type Notes } from './midi.ts';

type Tab = typeof import('@coderline/alphatab');
export type Song = InstanceType<Tab['model']['Score']>;
export const tab = once(async () => await import(/* @vite-ignore */ new URL('../../../node_modules/@coderline/alphatab/dist/alphaTab.core.min.mjs', import.meta.url).href) as Tab);

interface Lib { parse(b: ArrayBuffer): { charToGlyph(c: string): { advanceWidth?: number; getPath(x: number, y: number, s: number): { toPathData(o: number): string } } } }
/** The music font as outlines, so that a page carries its own signs. */
const outlines = once(async () => {
  const [lib, b] = await Promise.all([import('opentype.js') as unknown as Promise<Lib & { default?: Lib }>, bytesOf(new URL('../../../node_modules/@coderline/alphatab/dist/font/Bravura.otf', import.meta.url))]);
  const f = (lib.default?.parse ? lib.default : lib).parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer), kept = new Map<number, { d: string; w: number }>();
  return (c: number) => { let g = kept.get(c); if (!g) { const x = f.charToGlyph(String.fromCodePoint(c)); kept.set(c, g = { d: x.getPath(0, 0, 100).toPathData(1), w: (x.advanceWidth ?? 0) / 10 }); } return g; };
});

const W = 900, H = 1273, EDGE = 40;
export async function readSong(bytes: Bytes): Promise<Song> {
  const A = await tab(), s = new A.Settings();
  try { return A.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(bytes), s); } catch { throw new Error('This score is damaged or of an unknown version.'); }
}

export async function drawSong(song: Song, more: Opened['also'] = []): Promise<Opened> {
  const A = await tab(), glyph = await outlines(), s = new A.Settings(); s.core.engine = 'svg'; s.core.enableLazyLoading = false; s.core.useWorkers = false; s.display.padding = [EDGE, EDGE];
  if (!song.tracks.length || !song.masterBars.length) throw new Error('There is no music in this file.');
  const size = s.display.resources.engravingSettings.musicFontSize, pages: Page[] = [], t0 = Date.now(), left: string[] = [], seen = song.tracks.filter(t => t.staves.some(f => f.bars.some(b => b.voices.some(v => v.beats.some(x => x.notes.length))))), tracks = seen.length ? seen : song.tracks.slice(0, 1);
  for (const [n, track] of tracks.entries()) {
    if (n && Date.now() - t0 > 2500) { left.push(track.name || `Track ${n + 1}`); continue; }
    const parts: { y: number; h: number; s: string; bar: number }[] = []; let bad: unknown; const r = new A.rendering.ScoreRenderer(s); r.width = W;
    r.partialRenderFinished.on(e => { if (typeof e.renderResult === 'string') parts.push({ y: e.y, h: e.height, s: e.renderResult, bar: e.firstMasterBarIndex }); }); r.error.on(e => { bad = e; }); r.renderScore(song, [track.index]); r.destroy();
    if (bad || !parts.length) { if (n) { left.push(track.name); continue; } throw new Error('This score could not be drawn.'); }
    let defs = new Map<number, string>(), body = '', y = 0;
    const flush = () => { if (body) pages.push({ w: W, h: H, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"><defs>${[...defs].map(([c, d]) => `<path id="g${c}" d="${d}"/>`).join('')}</defs>${body}</svg>` }); body = ''; defs = new Map(); };
    if (tracks.length > 1) { y = 34; body = `<text x="${EDGE}" y="42" style="font:italic 16px Georgia,serif" fill="#555">${esc(track.name || `Track ${n + 1}`)}</text>`; }
    for (const p of parts.sort((a, b) => a.y - b.y)) {
      if (y + p.h > H - EDGE && y > EDGE * 2) { flush(); y = EDGE; } if (!body || y < 30) y = Math.max(y, 34);
      const inner = p.s.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/(<g transform="translate\([^"]*)" class="at"\s*><text style="(?:font-size: ([\d.]+)%; )?stroke:none"([^>]*)>([^<]*)<\/text>/g, (_, g: string, pc: string, rest: string, text: string) => {
        const k = size / 100 * (pc ? +pc / 100 : 1), codes = [...text.matchAll(/&#(\d+);/g)].map(m => +m[1]); let w = 0; for (const c of codes) w += glyph(c).w; let x = rest.includes('middle') ? -w / 2 : rest.includes('end') ? -w : 0, out = ''; const fill = /fill="[^"]*"/.exec(rest)?.[0] ?? '';
        for (const c of codes) { const o = glyph(c); defs.set(c, o.d); out += `<use href="#g${c}"${x ? ` x="${+x.toFixed(2)}"` : ''}/>`; x += o.w; } return `${g} scale(${+k.toFixed(4)})" ${fill}>${out}`;
      });
      body += `<g transform="translate(0 ${Math.round(y)})">${inner}</g>`; y += p.h;
    }
    flush();
  }
  const also = [...more]; try { also.unshift({ name: 'Play', view: await hear(song) }); } catch { /* nothing to play */ }
  return { view: { kind: 'pages', pages }, also, facts: { Title: song.title || undefined, Artist: song.artist || undefined, Tracks: tracks.length > 1 ? tracks.map(t => t.name).filter(Boolean).slice(0, 12).join(', ') : undefined, Bars: song.masterBars.length, Tempo: song.tempo ? `${Math.round(song.tempo)} beats a minute` : undefined, 'Not drawn': left.join(', ') || undefined } };
}

async function hear(song: Song): Promise<Notes> {
  const A = await tab(), f = new A.midi.MidiFile(), add = f.addEvent.bind(f); let n = 0; f.addEvent = e => { if (++n > 3e5) throw new Error('too long'); add(e); }; const g = new A.midi.MidiFileGenerator(song, new A.Settings(), new A.midi.AlphaSynthMidiFileHandler(f, true)); g.generate(); const m = readMidi(f.toBinary()).notes; if (!m.tracks.length) throw new Error('silent');
  return m;
}
