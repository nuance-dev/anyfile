// Garmin FIT, from the public protocol: small typed messages, each described just before it is used.
import { Reader } from '../../core/bytes.ts';
import type { Cell, Input, Opened } from '../../core/types.ts';
import { chart, clean, COLORS, day, far, lasted, point, show, type Facts, type Pt, type Track } from './show.ts';

const SPORT: Record<number, string> = { 1: 'Running', 2: 'Cycling', 3: 'Transition', 4: 'Fitness', 5: 'Swimming', 6: 'Basketball', 7: 'Football', 8: 'Tennis', 10: 'Training', 11: 'Walking', 12: 'Cross country skiing', 13: 'Skiing', 14: 'Snowboarding', 15: 'Rowing', 16: 'Mountaineering', 17: 'Hiking', 18: 'Multisport', 19: 'Paddling', 20: 'Flying', 21: 'E-biking', 22: 'Motorcycling', 23: 'Boating', 24: 'Driving', 25: 'Golf', 26: 'Hang gliding', 27: 'Horse riding', 29: 'Fishing', 30: 'Inline skating', 31: 'Climbing', 32: 'Sailing', 33: 'Ice skating', 34: 'Sky diving', 35: 'Snowshoeing', 36: 'Snowmobiling', 37: 'Stand up paddling', 38: 'Surfing', 39: 'Wakeboarding', 41: 'Kayaking', 42: 'Rafting', 43: 'Windsurfing', 44: 'Kitesurfing', 53: 'Diving' };
const MAKER: Record<number, string> = { 1: 'Garmin', 9: 'SRM', 23: 'Suunto', 32: 'Wahoo', 38: 'Sigma', 40: 'Bryton', 41: 'Bkool', 69: 'Stages', 71: 'TomTom', 89: 'Tacx', 123: 'Polar', 258: 'Lezyne', 260: 'Zwift', 265: 'Strava', 267: 'Bryton', 289: 'Hammerhead', 294: 'Coros' };
const SIZE = [1, 1, 1, 2, 2, 4, 4, 1, 4, 8, 1, 2, 4, 1, 8, 8, 8], DEG = 180 / 2 ** 31, EPOCH = 631065600;
type V = number | string | undefined; type Msg = Map<number, V>;

function read(b: Uint8Array) {
  const by = new Map<number, Msg[]>(); let at = 0, whole = 0;
  while (at + 12 <= b.length) {   // Several recordings may follow one another in one file.
    const r = new Reader(b, true, at), head = r.u8(); if (head < 12) break; r.seek(at + 4); const long = r.u32(), tag = r.str(4); if (tag !== '.FIT') break; const end = Math.min(b.length, at + head + long); r.seek(at + head); const defs: ({ g: number; le: boolean; f: [number, number, number][]; skip: number } | undefined)[] = []; let clock = 0;
    try {
      while (r.pos < end) {
        const h = r.u8(); let k = h & 15, stamp: number | undefined; if (h & 128) { k = h >> 5 & 3; const o = h & 31; clock += (o - (clock & 31)) & 31; stamp = clock; }
        else if (h & 64) { r.skip(1); const le = r.u8() === 0, g = r.u16(le), f: [number, number, number][] = []; for (let n = r.u8(); n > 0; n--) f.push([r.u8(), r.u8(), r.u8()]); let skip = 0; if (h & 32) for (let n = r.u8(); n > 0; n--) { r.u8(); skip += r.u8(); r.u8(); } defs[k] = { g, le, f, skip }; continue; }
        const d = defs[k]; if (!d) throw new Error('undefined message'); const m: Msg = new Map(); if (stamp !== undefined) m.set(253, stamp);
        for (const [n, size, type] of d.f) { const to = r.pos + size, t = type & 31, w = SIZE[t] ?? 1; if (to > end) throw new Error('cut'); if (t === 7) m.set(n, r.text(size)); else if (size >= w && !m.has(n)) { const v = one(r, t, d.le); if (v !== undefined) m.set(n, v); } r.seek(to); }
        r.skip(d.skip); const s = m.get(253); if (typeof s === 'number') clock = s; let l = by.get(d.g); if (!l) by.set(d.g, l = []); l.push(m); whole++;
      }
    } catch (e) { if (!whole) throw e; break; }
    at = end + 2;
  }
  return by;
}
/** One value, or nothing when the file holds the type's "no value" mark. */
function one(r: Reader, t: number, le: boolean): number | undefined {
  let v: number, no: number; switch (t) { case 1: v = r.i8(); no = 0x7f; break; case 3: v = r.i16(le); no = 0x7fff; break; case 4: v = r.u16(le); no = 0xffff; break; case 5: v = r.i32(le); no = 0x7fffffff; break; case 6: v = r.u32(le); no = 0xffffffff; break; case 8: v = r.f32(le); no = NaN; break; case 9: v = r.f64(le); no = NaN; break; case 10: v = r.u8(); no = 0; break; case 11: v = r.u16(le); no = 0; break; case 12: v = r.u32(le); no = 0; break; case 14: v = r.i64(le); no = NaN; break; case 15: case 16: v = r.u64(le); no = NaN; break; default: v = r.u8(); no = 0xff; }
  return v === no || Number.isNaN(v) ? undefined : v;
}

export default ({ bytes }: Input): Opened => {
  const by = read(bytes), get = (g: number) => by.get(g) ?? [], N = (m: Msg | undefined, k: number, scale = 1, off = 0) => { const v = m?.get(k); return typeof v === 'number' ? v / scale - off : undefined; }, S = (m: Msg | undefined, k: number) => { const v = m?.get(k); return typeof v === 'string' ? clean(v) : undefined; }, when = (m: Msg | undefined, k = 253) => { const v = N(m, k); return v === undefined || v < 0x10000000 ? undefined : (v + EPOCH) * 1000; }, deg = (m: Msg | undefined, k: number) => { const v = N(m, k); return v === undefined ? undefined : v * DEG; };
  const rec = get(20), ses = get(18), id = get(0)[0], maker = MAKER[N(id, 1) ?? -1], facts: Facts = { Date: day(when(id, 4)), Device: maker };
  const pts = rec.map((m): Pt & { d?: number } => ({ x: deg(m, 1), y: deg(m, 0), t: when(m), ele: N(m, 78, 5, 500) ?? N(m, 2, 5, 500), hr: N(m, 3), cad: N(m, 4), dist: N(m, 5, 100), spd: N(m, 73, 1000) ?? N(m, 6, 1000), pow: N(m, 7), temp: N(m, 13), d: N(m, 92, 1000) }));
  // A triathlon keeps one long recording and says when each sport began.
  const legs = ses.map(s => ({ s, a: when(s, 2) ?? 0, sport: SPORT[N(s, 5) ?? -1] })).filter(l => l.a).sort((p, q) => p.a - q.a), multi = legs.length > 1 && pts.length > 0;
  const tracks: Track[] = !pts.length ? [] : multi ? legs.flatMap((l, i) => { const p = pts.filter(q => (q.t ?? 0) >= l.a && (i === legs.length - 1 || q.t! < legs[i + 1].a)); return p.length > 1 ? [{ name: l.sport ?? `Part ${i + 1}`, color: COLORS[i % COLORS.length], segs: [p.map(q => ({ ...q, dist: undefined }))] }] : []; }) : [{ name: S(get(31)[0], 5), segs: [pts] }];
  if (ses.length) { const sum = (k: number, scale = 1) => ses.reduce((a, s) => a + (N(s, k, scale) ?? 0), 0), s = ses[0]; facts.Sport = multi ? [...new Set(legs.map(l => l.sport).filter(x => x && x !== 'Transition'))].join(', ') : SPORT[N(s, 5) ?? -1]; facts.Date = day(when(s, 2)) ?? facts.Date; if (sum(9)) facts.Distance = far(sum(9, 100)); if (sum(8)) facts.Time = lasted(sum(8, 1000)); if (sum(22) >= 10) facts.Climb = `${sum(22)} m`; if (sum(11)) facts.Calories = sum(11); if (!multi && N(s, 16)) facts['Heart rate'] = `${N(s, 16)} on average`; }
  const places = [...get(32).flatMap(m => point(deg(m, 3), deg(m, 2), S(m, 6))), ...get(29).flatMap(m => point(deg(m, 2), deg(m, 1), S(m, 0), { Height: N(m, 4) !== undefined ? `${Math.round(N(m, 4, 5, 500)!)} m` : null }))];
  const under = pts.filter(p => p.d !== undefined && p.t !== undefined); if (under.length > 5 && under.some(p => p.d! > 1.5)) { const t0 = under[0].t!, start = pts.find(p => p.x !== undefined); let top = 0; for (const p of under) top = Math.max(top, p.d!); return { view: chart([{ x: under.map(p => (p.t! - t0) / 60000), y: under.map(p => -p.d!) }], 'Time, min', 'Depth, m'), also: start ? [{ name: 'Map', view: show({ places: point(start.x, start.y, 'Dive') }).view }] : [], facts: { ...facts, Deepest: `${top.toFixed(1)} m` } }; }
  if (tracks.length || places.length) try { return show({ tracks, places, facts }); } catch { /* an indoor session with nothing sampled */ }
  const steps = get(27); if (steps.length) { const NAME = ['Work', 'Rest', 'Warm up', 'Cool down', 'Recovery', 'Interval']; const rows = steps.map((m, i): Cell[] => { const k = N(m, 1), v = N(m, 2); return [i + 1, S(m, 0) ?? NAME[N(m, 7) ?? -1] ?? null, k === 0 && v ? lasted(v / 1000) : k === 1 && v ? far(v / 100) : k === 6 ? `Repeat from step ${(v ?? 0) + 1}, ${N(m, 4) ?? '?'} times` : k === 5 ? 'Until you press lap' : null, S(m, 8) ?? null]; }); return { view: { kind: 'table', sheets: [{ name: S(get(26)[0], 8) ?? 'Workout', header: true, rows: [['Step', 'What', 'How long', 'Notes'], ...rows] }] }, facts: { Workout: S(get(26)[0], 8), ...facts } }; }
  const day0 = get(55), x: number[] = [], y: number[] = []; let clock = 0, first = 0; for (const m of day0) { const t = N(m, 253), t16 = N(m, 26), hr = N(m, 27); if (t !== undefined) clock = t; else if (t16 !== undefined) clock += (t16 - (clock & 0xffff)) & 0xffff; first ||= clock; if (hr) { x.push((clock - first) / 3600); y.push(hr); } } if (x.length > 5) return { view: chart([{ x, y }], 'Time, h', 'Heart rate, beats a minute'), facts };
  const line = ses.length ? ses : get(19); if (line.length) return { view: { kind: 'cards', cards: line.map(s => ({ title: SPORT[N(s, 5) ?? -1] ?? 'Activity', lines: ([['Date', day(when(s, 2))], ['Time', N(s, 8) ? lasted(N(s, 8, 1000)!) : undefined], ['Distance', N(s, 9) ? far(N(s, 9, 100)!) : undefined], ['Calories', N(s, 11)], ['Average heart rate', N(s, 16)], ['Highest heart rate', N(s, 17)]] as [string, V][]).filter(l => l[1] !== undefined).map(l => [l[0], String(l[1])] as [string, string]) })) }, facts };
  throw new Error('This FIT file holds settings, not an activity.');
};
