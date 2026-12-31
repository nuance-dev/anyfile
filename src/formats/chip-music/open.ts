import type { Bytes, Entry, Open, Opened } from '../../core/types.ts';
import { record, wav, type Player, type Song, type Tune } from './sound.ts';

type Make = (b: Bytes, name: string) => Tune | Promise<Tune>;
const ay = (k: 'ym' | 'vtx' | 'psg' | 'stc' | 'pt1' | 'pt2' | 'pt3' | 'stp'): Make => async b => (await import('./ay-files.ts'))[k](b), box = (k: 'ayemul' | 'kss' | 'sgc' | 'gbs' | 'sap' | 'hes'): Make => async b => (await import('./machines.ts'))[k](b), log = (k: 'vgm' | 'gym' | 's98'): Make => async b => (await import('./vgm.ts'))[k](b), card = (k: 'imf' | 'dro' | 'rdos' | 'cmf' | 'hsc' | 'rad'): Make => async (b, n) => (await import('./adlib.ts'))[k](b, n);
const MAKE: Record<string, Make> = {
  nsf: async b => (await import('./nes.ts')).nsf(b), nsfe: async b => (await import('./nes.ts')).nsf(b), sid: async b => (await import('./sid.ts')).sid(b), 'snes-spc': async b => (await import('./spc.ts')).spc(b), vgm: log('vgm'), gym: log('gym'), s98: log('s98'), gbs: box('gbs'), sgc: box('sgc'), 'zx-ay': box('ayemul'), kss: box('kss'), sap: box('sap'), hes: box('hes'),
  ym: ay('ym'), vtx: ay('vtx'), 'zx-psg': ay('psg'), 'zx-stc': ay('stc'), pt1: ay('pt1'), pt2: ay('pt2'), pt3: ay('pt3'), 'zx-stp': ay('stp'), sndh: async b => (await import('./st.ts')).sndh(b), sc68: async b => (await import('./st.ts')).sc68(b), 'adlib-imf': card('imf'), dro: card('dro'), rdos: card('rdos'), cmf: card('cmf'), hsc: card('hsc'), 'adlib-rad': card('rad'),
};

const open: Open = async (id, { bytes, name }) => {
  if (id === 'doom-mus') return doom(bytes); const make = MAKE[id]; if (!make) throw new Error('Unknown type'); let tune: Tune; try { tune = await make(bytes, name); } catch (e) { throw e instanceof RangeError || e instanceof TypeError ? new Error('This tune is damaged') : e; }
  const n = Math.max(1, Math.min(tune.songs ?? 1, 256)), start = Math.max(0, Math.min(tune.first ?? 0, n - 1)), hear = (s: number, budget?: number) => { let p: Player; try { p = tune.play(s); return record(p, { length: tune.length?.(s), fade: tune.fade, parts: tune.parts, budget }); } catch (e) { throw e instanceof RangeError || e instanceof TypeError ? new Error('This tune is damaged') : e; } };
  // Some files keep effects or silence in the slot they name first.
  let song: Song | undefined, at = start, why: unknown; const t0 = performance.now(); const tries = id === 'hes' ? 16 : Math.min(n, 24); for (let i = 0; i < tries && performance.now() - t0 < 9000; i++) { at = id === 'hes' ? i : (start + i) % n; try { song = hear(at, Math.max(1500, 9000 - (performance.now() - t0))); break; } catch (e) { why ??= e; } } if (!song) throw why ?? new Error('This tune makes no sound');
  const title = tune.names?.[at] || tune.title || undefined, also: NonNullable<Opened['also']> = [], w = String(n).length, entries: Entry[] = [], path = new Map<string, number>();
  if (song.notes.some(t => t.notes.length > 3 && !t.drum)) also.push({ name: 'Notes', view: { kind: 'notes', tracks: song.notes, length: song.seconds } });
  if (n > 1) { for (let i = 0; i < n; i++) { const p = [tune.names?.[i] ? '' : 'Song', String(i + 1).padStart(Math.max(2, w), '0'), (tune.names?.[i] ?? '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim()].filter(Boolean).join(' ') + '.wav'; path.set(p, i); entries.push({ path: p }); } also.push({ name: 'Songs', view: { kind: 'files', entries } }); }
  const facts: Record<string, string | number | undefined> = {}; if (title && tune.title && title !== tune.title) facts.Collection = tune.title; for (const [k, v] of Object.entries(tune.facts ?? {})) if (v !== undefined && v !== '') facts[k] = v; if (n > 1) facts.Songs = n;
  return { view: { kind: 'audio', rate: 44100, channels: song.channels, title, artist: tune.artist || undefined }, facts, also: also.length ? also : undefined, read: p => { const i = path.get(p); if (i === undefined) throw new Error('No such song'); return wav(i === at ? song!.channels : hear(i, 20000).channels); } };
};

/** Doom keeps notes, not sound; the instruments live in the game. */
function doom(b: Bytes): Opened {
  const u = (p: number) => b[p] | b[p + 1] << 8; if (b.length < 18) throw new Error('This tune is damaged'); let p = u(6), t = 0; const end = Math.min(b.length, p + u(4)), tr = Array.from({ length: 16 }, () => ({ notes: [] as { t: number; d: number; n: number; v: number }[], on: new Map<number, number>(), vol: 100, vols: 100, prog: 0 }));
  while (p < end) {
    const e = b[p++], c = tr[e & 15]; let stop = false; const off = (n: number) => { const i = c.on.get(n); if (i !== undefined) { c.notes[i].d = Math.max(.02, t / 140 - c.notes[i].t); c.on.delete(n); } };
    switch (e >> 4 & 7) { case 0: off(b[p++] & 127); break; case 1: { const x = b[p++], n = x & 127; if (x & 128) c.vol = b[p++] & 127; off(n); c.on.set(n, c.notes.length); c.notes.push({ t: t / 140, d: .1, n, v: Math.max(.05, c.vol * c.vols / 16129) }); break; } case 2: p++; break; case 3: if (b[p] < 13) for (const n of [...c.on.keys()]) off(n); p++; break; case 4: if (b[p] === 0) c.prog = b[p + 1] & 127; else if (b[p] === 3) c.vols = b[p + 1] & 127; p += 2; break; case 6: stop = true; break; }
    if (stop) break; if (e & 128) { let d = 0, x: number; do { x = b[p++] ?? 0; d = d * 128 + (x & 127); } while (x & 128 && p < end); t += d; if (t > 140 * 7200) throw new Error('This tune is damaged'); }
  }
  const tracks = tr.map((c, i) => { for (const k of c.on.values()) c.notes[k].d = Math.max(.02, Math.min(4, t / 140 - c.notes[k].t)); return { name: i === 15 ? 'Drums' : undefined, notes: c.notes, drum: i === 15 || undefined, program: c.prog }; }).filter(c => c.notes.length); if (!tracks.length) throw new Error('This tune is damaged');
  return { view: { kind: 'notes', tracks, length: Math.max(t / 140, 1) }, facts: { Game: 'Doom and its relatives', Parts: tracks.length } };
}
export default open;
