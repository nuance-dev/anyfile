import type { Opened, View } from '../../core/types.ts';

type Track = Extract<View, { kind: 'notes' }>['tracks'][number];
const DRUM = /\b(kick|kik|snare|snr|bass ?drum|bd|sd|hi-?hats?|hats?|hh|ohh?|chh?|cymb\w*|crash|ride|claps?|toms?|perc\w*|drums?|dr|shaker|cowbell|clave|noise|rim\w*|conga|bongo|tamb\w*|drumloop|break ?beat|loop)\d*\b|kick|snare|hihat|cymbal|drum/i;

/** Collects notes while a song is played. One track per instrument, as people hear it, not per channel. */
export class Roll {
  private by = new Map<string, { track: Track; key: number }>(); private open: ({ note: Track['notes'][number]; } | null)[] = []; count = 0;
  on(ch: number, t: number, n: number, v: number, ins: number, name = '', drum = DRUM.test(name)) {
    this.off(ch, t); if (this.count > 200000 || !(n >= 0 && n <= 127)) return; const k = `${ins}|${name}`; let e = this.by.get(k); if (!e) this.by.set(k, e = { key: ins, track: { name: name.trim() || undefined, notes: [], drum } });
    const note = { t, d: 0, n, v: Math.max(.08, Math.min(1, v)) }; e.track.notes.push(note); this.open[ch] = { note }; this.count++;
  }
  /** The channel fell silent. */
  off(ch: number, t: number) { const o = this.open[ch]; if (o) { o.note.d = Math.max(.03, t - o.note.t); this.open[ch] = null; } }
  view(length: number): View | null {
    this.open.forEach((_, c) => this.off(c, length)); if (!this.count) return null;
    return { kind: 'notes', length, tracks: [...this.by.values()].sort((a, b) => a.key - b.key).map(x => x.track) };
  }
}

/** One row of one channel, already in plain terms. n is a MIDI note number; "off" lets go, "cut" is silence at once. */
export interface Cell { n?: number; end?: boolean; i?: number; v?: number; txt: string; speed?: number; tempo?: number; jump?: number; brk?: number; stop?: boolean }
export interface Song {
  title?: string; artist?: string; words?: string; chans: { name: string; drum?: boolean }[]; ins: (string | undefined)[]; orders: number; rows: (o: number) => number; cell: (o: number, c: number, r: number) => Cell | null;
  /** Seconds per row, from the current speed and tempo. */
  speed: number; tempo: number; row: (speed: number, tempo: number, r: number) => number; facts?: Opened['facts'];
}

const hex = (n: number, w = 2) => n.toString(16).toUpperCase().padStart(w, '0'), NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
export const noteName = (n: number, shift = 0) => { const k = Math.round(n); return NAMES[((k % 12) + 12) % 12] + Math.max(0, Math.min(9, Math.floor(k / 12) - 1 + shift)); };
export { hex };
const MAX = 500_000;

/** The patterns as the tracker's own screen shows them. */
export function sheet(orders: number, rows: (o: number) => number, chans: string[], text: (o: number, c: number, r: number) => string, head = (o: number) => `Position ${o + 1}`, blank = false): View | null {
  let out = '', w = chans.map(() => 0); const n = Math.min(orders, 512), seen: string[][] = []; let size = 0;
  for (let o = 0; o < n && size < MAX; o++) for (let r = 0, R = Math.min(rows(o), 1024); r < R; r++) { const l = chans.map((_, c) => text(o, c, r)); l.forEach((s, c) => { if (s.length > w[c]) w[c] = s.length; size += w[c] + 3; }); seen.push([String(o), String(r), ...l]); }
  if (!blank && !seen.some(l => l.slice(2).some(s => /[^.\s-]/.test(s)))) return null; let last = '';
  for (const [o, r, ...l] of seen) { if (o !== last) { out += `${last ? '\n' : ''}${head(+o)}\n${chans.some(c => c) ? `    ${chans.map((c, i) => c.slice(0, w[i]).padEnd(w[i])).join(' │ ').trimEnd()}\n` : ''}`; last = o; } out += `${hex(+r)}  ${l.map((s, i) => s.padEnd(w[i])).join(' │ ')}\n`; }
  return { kind: 'text', text: out + (size >= MAX || orders > n ? '\n…\n' : ''), wrap: false };
}

/** Plays a song on paper: walks its order list and turns rows into notes in seconds. */
export function walk(s: Song): Opened {
  const roll = new Roll(), C = s.chans.length, ins = new Array(C).fill(0), vol = new Array(C).fill(.8), seen = new Set<number>(); let t = 0, sp = s.speed, bpm = s.tempo, o = 0, r = 0, steps = 0;
  while (o < s.orders && t < 1200 && steps++ < 200000) {
    const R = s.rows(o), key = o * 4096 + r; if (r >= R) { o++; r = 0; continue; } if (seen.has(key)) break; seen.add(key); let jump = -1, brk = -1, stop = false;
    for (let c = 0; c < C; c++) {
      const x = s.cell(o, c, r); if (!x) continue; if (x.i !== undefined) ins[c] = x.i; if (x.v !== undefined) vol[c] = x.v; else if (x.n !== undefined && x.i !== undefined) vol[c] = .8;
      if (x.speed) sp = x.speed; if (x.tempo) bpm = x.tempo; if (x.jump !== undefined) jump = x.jump; if (x.brk !== undefined) brk = x.brk; if (x.stop) stop = true;
      if (x.end) roll.off(c, t); else if (x.n !== undefined && vol[c] > 0) { const name = s.ins[ins[c]] || s.chans[c].name; roll.on(c, t, x.n, vol[c], s.ins[ins[c]] ? ins[c] : 1000 + c, name, s.chans[c].drum || DRUM.test(name)); } else if (x.v === 0) roll.off(c, t);
    }
    t += Math.max(.0005, Math.min(20, s.row(sp, bpm, r) || .1)); if (stop) break; if (jump >= 0) { o = jump; r = Math.max(0, brk); } else if (brk >= 0) { o++; r = brk; } else r++;
  }
  const notes = roll.view(t), pat = sheet(s.orders, s.rows, s.chans.map(c => c.name), (a, b, c) => s.cell(a, b, c)?.txt ?? '', undefined, !notes);
  const view = notes ?? pat; if (!view) throw new Error('This song has no notes'); const also: Opened['also'] = []; if (pat && notes) also.push({ name: 'Patterns', view: pat }); if (s.words?.trim()) also.push({ name: 'Words', view: { kind: 'text', text: s.words.trim() + '\n', wrap: true } });
  return { view, also, facts: { Title: s.title?.trim() || undefined, By: s.artist?.trim() || undefined, ...s.facts, Sound: notes ? 'Notes only, on a plain instrument' : 'There are no notes in this song' } };
}
