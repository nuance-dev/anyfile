import type { Cell, Opened, View } from '../../core/types.ts';

export interface Ch { name: string; unit?: string; rate: number; data: Float32Array }
export type Facts = Record<string, string | number | undefined>;
export interface Mark { t: number; what: string; more?: string; d?: number }
export const WRONG = 'This recording is damaged or cut short.';

/** Numbers kept in memory for one file, over all channels. A day of 60 channels does not fit in a window anyway. */
export const ROOM = 48e6;
export const bad = (m = WRONG): never => { throw new Error(m); };
export const room = (perSecond: number, seconds: number) => perSecond > 0 && perSecond * seconds > ROOM ? ROOM / perSecond : seconds;

export const span = (s: number) => { if (!(s > 0)) return undefined; if (s < 1) return `${+(s * 1000).toPrecision(3)} ms`; if (s < 90) return `${+s.toFixed(s < 10 ? 2 : 1)} s`; const m = Math.round(s / 60); return m < 90 ? `${Math.floor(s / 60)} min ${Math.round(s % 60) % 60} s` : `${Math.floor(m / 60)} h ${m % 60} min`; };
export const hz = (r: number) => r >= 1000 ? `${+(r / 1000).toFixed(3)} kHz` : `${+r.toFixed(2)} Hz`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Seconds since 1970, or undefined when the date is the usual filler for "not told". The clock is the one on the wall where it was recorded. */
export function when(y: number, mo: number, d: number, h = 0, mi = 0, s = 0): number | undefined { if (!(y >= 1950 && y < 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h >= 0 && h < 24 && mi >= 0 && mi < 60 && s >= 0 && s < 61)) return undefined; return Date.UTC(y, mo - 1, d, h, mi, 0) / 1000 + s; }
export const day = (t?: number) => { if (t === undefined) return undefined; const d = new Date(t * 1000); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
/** Dates before 1990 are how recorders say "removed" or "never set". */
export const real = (t?: number) => t !== undefined && t > 631152000 ? t : undefined;

export const marks = (m: Mark[], start?: number): { name: string; view: View }[] => {
  if (!m.length) return []; const long = m.some(x => x.d), more = m.some(x => x.more), rows: Cell[][] = [['Time', ...long ? ['Length'] : [], 'Event', ...more ? ['Note'] : []]];
  for (const x of m.slice(0, 200000)) rows.push([stamp(x.t), ...long ? [x.d ? span(x.d) ?? null : null] : [], x.what, ...more ? [x.more ?? null] : []]); void start;
  return [{ name: 'Events', view: { kind: 'table', sheets: [{ name: 'Events', rows, header: true, total: m.length + 1 }] } }];
};
export const stamp = (t: number) => { const a = Math.abs(t), h = Math.floor(a / 3600), m = Math.floor(a / 60) % 60, s = (Math.floor((a % 60) * 1000) / 1000).toFixed(3).padStart(6, '0'); return `${t < 0 ? '\u2212' : ''}${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${s}`; };

export function signal(channels: Ch[], o: { start?: number; at?: number; whole?: number; facts?: Facts; also?: { name: string; view: View }[]; note?: string } = {}): Opened {
  const c = channels.filter(x => x.data.length > 1 && x.rate > 0 && Number.isFinite(x.rate)); if (!c.length) bad();
  const long = Math.max(...c.map(x => x.data.length / x.rate)), top = Math.max(...c.map(x => x.rate)), start = real(o.start);
  return { view: { kind: 'signal', channels: c, ...start ? { start } : o.at ? { start: o.at } : {} }, facts: { Recorded: day(start), Length: span(o.whole ?? long), Channels: c.length, Rate: hz(top), ...o.whole && o.whole > long * 1.001 ? { Shown: `the first ${span(long)}` } : {}, ...o.note ? { Note: o.note } : {}, ...o.facts }, ...o.also?.length ? { also: o.also.slice(0, 3) } : {} };
}

/** Sweeps lie on top of each other, the way cell recordings are read. */
export const sweeps = (l: { name?: string; rate: number; data: Float32Array; at?: number }[], y?: string): View => {
  const ms = l.every(s => s.data.length / s.rate < 2), k = ms ? 1000 : 1, axes = new Map<string, Float64Array>();
  return { kind: 'chart', x: ms ? 'ms' : 's', y, series: l.map(s => { const key = `${s.data.length}|${s.rate}|${s.at ?? 0}`; let x = axes.get(key); if (!x) { x = new Float64Array(s.data.length); for (let i = 0; i < x.length; i++) x[i] = ((s.at ?? 0) + i / s.rate) * k; axes.set(key, x); } return { name: s.name, x, y: s.data }; }) };
};
/** Moments as a line that ticks. The bin is wide enough to be seen and narrow enough to stay true. */
export function ticks(name: string, times: ArrayLike<number>, long: number, among = 1): Ch { const rate = Math.min(1000, Math.min(4e6, 3e7 / among) / Math.max(1, long)), d = new Float32Array(Math.max(2, Math.ceil(long * rate) + 1)); for (let i = 0; i < times.length; i++) { const k = Math.floor(times[i] * rate); if (k >= 0 && k < d.length) d[k] = 1; } return { name, rate, data: d }; }

export const micro = (u: string) => u.replace(/^(?:\u00c2)?[\u00b5\u03bcu](?=[VASR])/, '\u00b5').replace(/^microvolts?$/i, '\u00b5V').replace(/^millivolts?$/i, 'mV').replace(/^volts?$/i, 'V').trim();
/** Interleaved whole numbers to channels. at(i) gives the raw number i. */
export function deal(count: number, n: number, at: (i: number) => number, scale: (c: number) => [number, number] = () => [1, 0]): Float32Array[] { const out = Array.from({ length: n }, () => new Float32Array(count)); for (let c = 0; c < n; c++) { const [k, o] = scale(c), d = out[c]; for (let i = 0, p = c; i < count; i++, p += n) d[i] = at(p) * k + o; } return out; }
