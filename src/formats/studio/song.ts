// An arrangement as every studio program draws it: tracks from top to bottom, time from left to right.
import { esc } from '../../core/bytes.ts';
import type { Opened, View } from '../../core/types.ts';

/** t and d in the song's unit. Clip notes start at the clip. */
export interface Note { t: number; d: number; n: number; v: number }
export interface Clip { t: number; d: number; name?: string; color?: string; notes?: Note[]; /** Low and high pairs, -1..1, over the whole clip. */ peaks?: ArrayLike<number>; off?: boolean }
export interface Track { name: string; color?: string; depth?: number; group?: boolean; drum?: boolean; program?: number; off?: boolean; clips: Clip[]; /** Automation: time and 0..1. */ line?: [number, number][] }
export interface Song { tracks: Track[]; unit: 'beats' | 'seconds'; /** Beats in a bar. */ bar?: number; tempo?: number; /** Later tempi, by beat. */ tempi?: [number, number][]; marks?: { t: number; name: string; color?: string }[]; length?: number }

const HUES = ['#5b8def', '#f08a5d', '#3db58b', '#e3b23c', '#b07ce8', '#e4679a', '#3fb4c9', '#93b23c'];
const rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
export const mix = (a: string, b: string, k: number) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
export const hex = (n: number) => '#' + (n & 0xffffff).toString(16).padStart(6, '0');
/** Any "#rgb" or "#rrggbb", or nothing. Near white would vanish on paper, so it goes grey. */
export const tint = (c?: string | null) => { const m = /^#?([\da-f]{6})/i.exec(c ?? ''); if (!m) return; const h = '#' + m[1].toLowerCase(), [r, g, b] = rgb(h); return Math.min(r, g, b) > 215 ? '#a9adb5' : h; };
const f = (n: number) => String(Math.round(n * 100) / 100);
export const finite = (v: unknown, or = 0) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '')); return Number.isFinite(n) ? n : or; };

/** Notes of a looped clip, laid out over its whole length. from: where in the content it starts. */
export function looped(notes: Note[], d: number, from = 0, loop?: [number, number]): Note[] {
  const out: Note[] = [], put = (n: Note, t: number, end: number) => { const a = Math.max(0, t), b = Math.min(d, end, t + n.d); if (n.t >= 0 && b > a && t > -1e-6 && out.length < 60000) out.push({ ...n, t: a, d: b - a }); };
  if (!loop || !(loop[1] - loop[0] > 1e-3)) { for (const n of notes) put(n, n.t - from, d); return out; }
  const len = loop[1] - loop[0], first = loop[1] - from; for (const n of notes) if (n.t < loop[1]) put(n, n.t - from, Math.max(0, first));
  for (let at = first, k = 0; at < d && k < 5000; at += len, k++) for (const n of notes) if (n.t >= loop[0] && n.t < loop[1]) put(n, at + n.t - loop[0], at + len);
  return out;
}

const clock = (s: number, fine: boolean) => { const m = Math.floor(s / 60), r = s - m * 60, h = Math.floor(m / 60); return `${h ? `${h}:${String(m % 60).padStart(2, '0')}` : m}:${fine ? r.toFixed(1).padStart(4, '0') : String(Math.round(r)).padStart(2, '0')}`; };
export const lengthOf = (s: Song) => { let e = 0; for (const t of s.tracks) for (const c of t.clips) e = Math.max(e, c.t + c.d); return Math.max(e, ...(s.marks ?? []).map(m => m.t), 0); };

export function draw(song: Song): { w: number; h: number; svg: string } {
  let tracks = song.tracks; if (tracks.length > 60) tracks = tracks.filter(t => t.clips.length || t.group || t.line?.length); tracks = tracks.slice(0, 600);
  const n = tracks.length, HEAD = 196, TOP = 34, lane = n <= 5 ? 76 : n <= 12 ? 58 : n <= 30 ? 44 : 32, tall = (t: Track) => t.group && !t.clips.length ? 26 : lane, H = TOP + tracks.reduce((a, t) => a + tall(t), 0), bar = song.unit === 'beats' ? Math.max(.25, song.bar ?? 4) : 1;
  const end = Math.max(song.length ?? 0, lengthOf(song)) || bar * 8, bars = end / bar, full = song.unit === 'beats' ? Math.max(1, Math.ceil(bars - 1e-6)) * bar : end * 1.01;
  const body = Math.min(9000, Math.max(1.6 * H - HEAD, 1000, Math.min(6000, bars * (song.unit === 'beats' ? 14 : 3)))), W = HEAD + body, x = (t: number) => HEAD + t / full * body, o: string[] = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(W)} ${f(H)}" font-family="system-ui,-apple-system,Segoe UI,sans-serif"><rect width="${f(W)}" height="${f(H)}" fill="#fff"/>`);
  // Grid and ruler
  let step = 1; if (song.unit === 'beats') while (step * bar / full * body < 54) step *= 2; else { const S = [.1, .2, .5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200]; step = S.find(s => s / full * body >= 70) ?? 14400; }
  const unit = song.unit === 'beats' ? step * bar : step, count = Math.min(2000, Math.floor(full / unit + 1e-6)); let strong = '', weak = '';
  for (let i = 0; i <= count; i++) { const p = x(i * unit); strong += `M${f(p)} ${TOP - 12}V${f(H)}`; if (i < count || full - i * unit > unit * .5) { o.push(`<text x="${f(p + 5)}" y="${TOP - 11}" font-size="11" fill="#8a8f98">${song.unit === 'beats' ? i * step + 1 : clock(i * unit, step < 1)}</text>`); for (let k = 1; k < 4; k++) if (unit / 4 / full * body > 12 && (i + k / 4) * unit < full) weak += `M${f(x((i + k / 4) * unit))} ${TOP}V${f(H)}`; } }
  o.push(`<path d="${weak}" stroke="#f3f4f6"/><path d="${strong}" stroke="#e6e8eb"/>`);
  let y = TOP, hue = 0;
  for (const t of tracks) {
    const h = tall(t), c = tint(t.color) ?? HUES[hue++ % HUES.length], dep = Math.min(6, t.depth ?? 0) * 12, plain = t.group && !t.clips.length; let lo = 127, hi = 0; for (const k of t.clips) for (const m of k.notes ?? []) { lo = Math.min(lo, m.n); hi = Math.max(hi, m.n); }
    if (plain) o.push(`<rect y="${f(y)}" width="${f(W)}" height="${h}" fill="${mix(c, '#ffffff', .88)}"/>`);
    o.push(`<rect x="${f(dep)}" y="${f(y + 1)}" width="4" height="${h - 2}" rx="1.5" fill="${c}"/><svg x="${f(16 + dep)}" y="${f(y)}" width="${f(HEAD - 24 - dep)}" height="${h}"><text y="${f(h / 2 + 4.5)}" font-size="13" ${plain ? 'font-weight="600" ' : ''}fill="${t.off ? '#a3a8b0' : '#25282d'}">${esc(t.name)}</text></svg>`);
    if (t.line?.length && !t.clips.length) { const p = t.line.slice(0, 20000).map(([a, v]) => [x(Math.min(full, Math.max(0, a))), y + h - 5 - (h - 10) * Math.min(1, Math.max(0, v))]); o.push(`<path d="M${HEAD} ${f(p[0][1])}${p.map(q => `L${f(q[0])} ${f(q[1])}`).join('')}H${f(W)}" fill="none" stroke="${c}" stroke-width="1.5"/>`); }
    for (const k of t.clips) {
      const a = x(Math.max(0, k.t)), w = Math.max(1.5, x(Math.max(0, k.t) + Math.max(0, k.d)) - a - 1), kc = tint(k.color) ?? c, faded = k.off || t.off, bg = mix(kc, '#ffffff', faded ? .88 : .7), ink = mix(kc, '#000000', .62), dark = mix(kc, faded ? '#ffffff' : '#000000', faded ? .4 : .28), named = w > 22 && !!k.name && h >= 30, T = named ? 16 : 3, room = h - 4 - T - 4;
      o.push(`<svg x="${f(a)}" y="${f(y + 2)}" width="${f(w)}" height="${h - 4}"><rect width="${f(w)}" height="${h - 4}" rx="${Math.min(4, w / 3)}" fill="${bg}"/>`);
      if (named) o.push(`<text x="6" y="12.5" font-size="10.5" fill="${ink}" opacity="${faded ? .55 : .9}">${esc(k.name!.slice(0, 120))}</text>`);
      if (k.notes?.length && k.d > 0) { const span = Math.max(12, hi - lo + 1), mid = (hi + lo) / 2, nh = Math.min(7, room / span); let d = ''; for (const m of k.notes) d += `M${f(m.t / k.d * w)} ${f(T + room / 2 - (m.n - mid) * room / span)}h${f(Math.max(1.2, m.d / k.d * w - .6))}`; o.push(`<path d="${d}" stroke="${dark}" stroke-width="${f(Math.max(1, nh - .4))}"/>`); }
      if (k.peaks?.length) { const p = k.peaks, m = p.length >> 1, q = Math.min(m, Math.max(1, Math.ceil(w * 1.5))), up: string[] = [], down: string[] = []; for (let i = 0; i < q; i++) { let u = -1, l = 1; for (let j = Math.floor(i * m / q); j < Math.max(Math.floor(i * m / q) + 1, Math.floor((i + 1) * m / q)); j++) { l = Math.min(l, p[j * 2]); u = Math.max(u, p[j * 2 + 1]); } const px = f((i + .5) / q * w); up.push(`${px} ${f(T + room / 2 - Math.min(1, u) * room / 2 - .4)}`); down.push(`${px} ${f(T + room / 2 - Math.max(-1, l) * room / 2 + .4)}`); } o.push(`<path d="M${up.join('L')}L${down.reverse().join('L')}Z" fill="${dark}"/>`); }
      o.push('</svg>');
    }
    y += h; o.push(`<path d="M0 ${f(y)}H${f(W)}" stroke="#eceef1"/>`);
  }
  let busy = -1; for (const m of [...song.marks ?? []].sort((a, b) => a.t - b.t).slice(0, 500)) { const p = x(m.t), c = tint(m.color) ?? '#e5484d'; if (p > W || !(p >= HEAD)) continue; o.push(`<path d="M${f(p)} 0V${f(H)}" stroke="${c}" stroke-width="1" opacity=".55"/>`); if (p > busy) { const s = m.name.slice(0, 40), w = s.length * 6 + 10; if (s) o.push(`<rect x="${f(p)}" y="0" width="${f(w)}" height="15" rx="3" fill="${c}"/><text x="${f(p + 5)}" y="11" font-size="10.5" fill="#fff">${esc(s)}</text>`); busy = p + w + 3; } }
  o.push(`<path d="M${HEAD} 0V${f(H)}" stroke="#dfe2e6"/></svg>`); return { w: W, h: H, svg: o.join('') };
}

/** Beats to seconds, with every change of tempo on the way. */
export function seconds(song: Song): (t: number) => number {
  if (song.unit === 'seconds') return t => t; const ch = [[0, song.tempo && song.tempo > 0 ? song.tempo : 120], ...(song.tempi ?? []).filter(x => x[0] >= 0 && x[1] > 0).sort((a, b) => a[0] - b[0])], at: number[] = [0];
  for (let i = 1; i < ch.length; i++) at.push(at[i - 1] + (ch[i][0] - ch[i - 1][0]) * 60 / ch[i - 1][1]); return t => { let i = ch.length - 1; while (i > 0 && ch[i][0] > t) i--; return at[i] + (t - ch[i][0]) * 60 / ch[i][1]; };
}
export function listen(song: Song): View | null {
  const s = seconds(song), tracks: Extract<View, { kind: 'notes' }>['tracks'] = []; let length = 0;
  for (const t of song.tracks) { if (t.off) continue; const notes: Note[] = []; for (const c of t.clips) if (!c.off) for (const m of c.notes ?? []) { const a = s(c.t + m.t), b = s(c.t + m.t + m.d); notes.push({ t: a, d: b - a, n: m.n, v: m.v }); length = Math.max(length, b); } if (notes.length) tracks.push({ name: t.name, notes, drum: t.drum, program: t.program }); }
  return tracks.length ? { kind: 'notes', tracks, length } : null;
}
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const bpm = (n?: number) => n && n > 0 ? `${Math.round(n * 100) / 100} BPM` : undefined;

/** The arrangement, with its notes to listen to when it has any. */
export function arrange(song: Song, facts: Opened['facts'] = {}, also: Opened['also'] = []): Opened {
  if (!song.tracks.length) throw new Error('This project has no tracks.');
  const d = draw(song), l = listen(song), len = seconds(song)(lengthOf(song));
  return { view: { kind: 'boards', boards: [{ x: 0, y: 0, ...d }], background: '#fff' }, facts: { Tempo: bpm(song.tempo), Tracks: song.tracks.filter(t => !t.group).length, Length: len > 0 ? clock(len, false) : undefined, ...facts }, also: [...(l ? [{ name: 'Listen', view: l }] : []), ...also].slice(0, 3) };
}
