// Flight recorders: PX4, ArduPilot, MAVLink radios, DJI captions, GoPro sensors and u-blox receivers.
import { decodeText, Reader } from '../../core/bytes.ts';
import type { Input, Opened, View } from '../../core/types.ts';
import { clean, csv, metres, num, point, show, time, type Extra, type Facts, type Pt } from './show.ts';
import { lines, nmeaTrack } from './logs.ts';

const DEG = 180 / Math.PI;
/** Uneven samples laid on an even grid, each moment keeping the last value heard. */
export function signal(list: { name: string; unit?: string; t: number[]; v: number[] }[]): View | null {
  const used = list.filter(c => c.t.length > 5 && c.t.at(-1)! > c.t[0]); if (!used.length) return null; const a = Math.min(...used.map(c => c.t[0])), b = Math.max(...used.map(c => c.t.at(-1)!));
  return { kind: 'signal', channels: used.map(c => { const n = Math.max(2, Math.min(4e5, Math.ceil(c.t.length * (b - a) / (c.t.at(-1)! - c.t[0])))), rate = (n - 1) / (b - a), data = new Float32Array(n).fill(NaN); let j = 0; for (let i = 0; i < n; i++) { const t = a + i / rate; while (j < c.t.length - 1 && c.t[j + 1] <= t + 1e-9) j++; if (c.t[j] <= t + 1 / rate && t <= c.t.at(-1)! + 1 / rate) data[i] = c.v[j]; } return { name: c.name, unit: c.unit, rate, data }; }) };
}
const attitude = (t: number[], r: number[], p: number[], y: number[]): Extra[] => { const v = signal([{ name: 'Roll', unit: '°', t, v: r }, { name: 'Pitch', unit: '°', t, v: p }, { name: 'Heading', unit: '°', t, v: y }]); return v ? [{ name: 'Attitude', view: v }] : []; };
const flight = (o: Opened) => { delete o.facts!.Climb; return o; };

function ulog(f: Input): Opened {
  const r = new Reader(f.bytes, true, 16), formats = new Map<string, string>(), subs = new Map<number, { name: string; multi: number }>(), info: Record<string, string> = {}; type Field = { at: number; type: string; n: number }; const plans = new Map<string, Map<string, Field> | null>(), SIZE: Record<string, number> = { int8_t: 1, uint8_t: 1, char: 1, bool: 1, int16_t: 2, uint16_t: 2, int32_t: 4, uint32_t: 4, float: 4, int64_t: 8, uint64_t: 8, double: 8 };
  const width = (type: string, d = 0): number => { if (SIZE[type]) return SIZE[type]; const q = formats.get(type); if (!q || d > 6) throw new Error('unknown type'); return q.split(';').filter(Boolean).reduce((a, s) => { const m = /^(\w+)(?:\[(\d+)\])?/.exec(s.trim()); return m ? a + width(m[1], d + 1) * +(m[2] ?? 1) : a; }, 0); };
  const plan = (name: string) => { let p = plans.get(name); if (p === undefined) { p = new Map(); let at = 0; for (const s of (formats.get(name) ?? '').split(';')) { const m = /^(\w+)(?:\[(\d+)\])? (\w+)/.exec(s.trim()); if (!m) continue; p.set(m[3], { at, type: m[1], n: +(m[2] ?? 1) }); at += width(m[1]) * +(m[2] ?? 1); } plans.set(name, p); } return p; };
  const get = (a: number, end: number, q: Field | undefined, i = 0): number | undefined => { if (!q) return undefined; const p = a + q.at + i * SIZE[q.type]; if (!SIZE[q.type] || p + SIZE[q.type] > end) return undefined; const v = r.v; switch (q.type) { case 'double': return v.getFloat64(p, true); case 'float': return v.getFloat32(p, true); case 'int32_t': return v.getInt32(p, true); case 'uint32_t': return v.getUint32(p, true); case 'int16_t': return v.getInt16(p, true); case 'uint16_t': return v.getUint16(p, true); case 'uint64_t': return Number(v.getBigUint64(p, true)); case 'int64_t': return Number(v.getBigInt64(p, true)); case 'int8_t': return v.getInt8(p); default: return r.b[p]; } };
  const fused: Pt[] = [], raw: Pt[] = [], local: Pt[] = [], A = { t: [] as number[], r: [] as number[], p: [] as number[], y: [] as number[] }, volts = { t: [] as number[], v: [] as number[] }; let utc = 0;
  while (r.left > 3) {
    const n = r.u16(), k = String.fromCharCode(r.u8()), a = r.pos, end = a + n; if (end > r.b.length) break;
    if (k === 'F') { const s = r.str(n), i = s.indexOf(':'); if (i > 0 && formats.size < 5000) formats.set(s.slice(0, i), s.slice(i + 1)); } else if (k === 'I') { const l = r.u8(), key = r.str(Math.min(l, n - 1)); if (key.startsWith('char[')) info[key.replace(/^\S+ /, '')] = r.str(Math.max(0, end - r.pos)); }
    else if (k === 'A') { const multi = r.u8(), id = r.u16(); subs.set(id, { name: r.str(Math.max(0, n - 3)).replace(/\0.*$/, ''), multi }); }
    else if (k === 'D' && n > 10) {
      const s = subs.get(r.u16()); if (s && s.multi === 0 && /^(vehicle_(global_position|gps_position|local_position|attitude)|battery_status)$/.test(s.name)) {
        const p = plan(s.name)!, at = r.pos, g = (key: string, i = 0) => get(at, end, p.get(key), i), us = g('timestamp') ?? 0, t = us / 1000;
        if (s.name === 'vehicle_global_position') fused.push({ y: g('lat'), x: g('lon'), ele: g('alt'), t, spd: g('vel_n') === undefined ? undefined : Math.hypot(g('vel_n')!, g('vel_e') ?? 0) });
        else if (s.name === 'vehicle_gps_position') { if ((g('fix_type') ?? 3) >= 3) { const old = g('lat'); raw.push({ y: old !== undefined ? old / 1e7 : g('latitude_deg'), x: old !== undefined ? g('lon')! / 1e7 : g('longitude_deg'), ele: old !== undefined ? (g('alt') ?? 0) / 1000 : g('altitude_msl_m'), t, spd: g('vel_m_s') }); const u = g('time_utc_usec'); if (!utc && u && u > 1e15) utc = u / 1000 - t; } }
        else if (s.name === 'vehicle_local_position') { if (g('xy_valid') !== 0) local.push({ y: g('x'), x: g('y'), ele: -(g('z') ?? 0), t, spd: Math.hypot(g('vx') ?? 0, g('vy') ?? 0) }); } else if (s.name === 'battery_status') { const v = g('voltage_v'); if (v) { volts.t.push(t / 1000); volts.v.push(v); } }
        else { const [w, x, y, z] = [0, 1, 2, 3].map(i => g('q', i) ?? NaN); if (Number.isFinite(w + x + y + z)) { A.t.push(t / 1000); A.r.push(Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)) * DEG); A.p.push(Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x)))) * DEG); A.y.push(Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * DEG); } }
      }
    }
    r.seek(end);
  }
  const facts: Facts = { Hardware: clean(info.ver_hw), Software: clean(info.sys_name) }, pts = fused.length > 1 ? fused : raw; for (const p of pts) if (utc && p.t !== undefined) p.t += utc; const also = attitude(A.t, A.r, A.p, A.y);
  if (pts.length > 1) { const o = flight(show({ tracks: [{ segs: [pts] }], high: 'Altitude', facts })); if (!utc) delete o.facts!.Date; o.also = [...o.also!.filter(a => a.name === 'Altitude' || a.name === 'Speed'), ...also].slice(0, 3); return o; }
  // Indoors there is no satellite: the way flown is known only in metres from the start.
  const way = local.filter(p => p.x !== undefined && p.y !== undefined); if (way.length > 5 && way.some(p => Math.hypot(p.x! - way[0].x!, p.y! - way[0].y!) > 1)) { const secs = way.map(p => (p.t! - way[0].t!) / 1000); return { view: { kind: 'map', projected: true, features: [{ type: 'line', coords: [way.map(p => [p.x!, p.y!])] }] }, also: [{ name: 'Height', view: { kind: 'chart', series: [{ x: Float64Array.from(secs), y: Float64Array.from(way, p => p.ele! - way[0].ele!) }], x: 'Time, s', y: 'Height, m' } }, ...also], facts }; }
  const v = signal([{ name: 'Roll', unit: '°', t: A.t, v: A.r }, { name: 'Pitch', unit: '°', t: A.t, v: A.p }, { name: 'Heading', unit: '°', t: A.t, v: A.y }, { name: 'Battery', unit: 'V', ...volts }]); if (!v) throw new Error('This log holds no flight.'); return { view: v, facts };
}

/** Both forms of an ArduPilot log say the same rows: a name, then named values. */
function ardupilot(rows: (want: Set<string>, row: (name: string, g: (k: string) => number | undefined) => void) => string | undefined): Opened {
  const gps: Pt[] = [], pos: Pt[] = [], cmd: Pt[] = [], A = { t: [] as number[], r: [] as number[], p: [] as number[], y: [] as number[] }; let utc = 0;
  const craft = rows(new Set(['GPS', 'POS', 'ATT', 'CMD']), (n, g) => {
    const t = (g('TimeUS') ?? (g('TimeMS') ?? 0) * 1000) / 1000;
    if (n === 'GPS') { if ((g('I') ?? 0) !== 0 || (g('Status') ?? 3) < 3) return; const wk = g('GWk') ?? g('Week'), ms = g('GMS') ?? g('TimeMS'); if (!utc && wk && ms !== undefined && wk > 1000) utc = (315964800 + wk * 604800 - 18) * 1000 + ms - t; gps.push({ y: g('Lat'), x: g('Lng'), ele: g('Alt'), spd: g('Spd'), t }); }
    else if (n === 'POS') pos.push({ y: g('Lat'), x: g('Lng'), ele: g('Alt'), t }); else if (n === 'ATT') { const v = [g('Roll'), g('Pitch'), g('Yaw')]; if (v.every(q => q !== undefined)) { A.t.push(t / 1000); A.r.push(v[0]!); A.p.push(v[1]!); A.y.push(v[2]!); } } else if ((g('CId') === 16 || g('CId') === 22 || g('CId') === 21) && g('Lat')) cmd.push({ y: g('Lat'), x: g('Lng') });
  });
  const pts = pos.length > 1 ? pos : gps, also = attitude(A.t, A.r, A.p, A.y), facts: Facts = { Vehicle: craft }; if (pts.length < 2) { if (also.length) return { view: also[0].view, facts }; throw new Error('This log holds no flight.'); }
  if (pts === pos && gps.length > 1) { let j = 0; for (const p of pos) { while (j < gps.length - 1 && gps[j + 1].t! <= p.t!) j++; p.spd = gps[j].spd; } } for (const p of pts) if (utc && p.t !== undefined) p.t += utc;
  const key = (p: Pt) => `${p.x!.toFixed(6)},${p.y!.toFixed(6)}`, mission = cmd.filter((p, i) => cmd.findIndex(q => key(q) === key(p)) === i && metres(p, pts.find(q => q.x) ?? p) < 2e5).slice(0, 500);
  const o = flight(show({ tracks: [{ segs: [pts] }], routes: mission.length > 1 ? [{ name: 'Mission', segs: [mission] }] : [], high: 'Altitude', facts })); if (!utc) delete o.facts!.Date; o.also = [...o.also!.filter(a => a.name === 'Altitude' || a.name === 'Speed'), ...also].slice(0, 3); return o;
}
function dataflash(f: Input): Opened {
  const b = f.bytes, v = new DataView(b.buffer, b.byteOffset, b.byteLength), W: Record<string, number> = { b: 1, B: 1, M: 1, h: 2, H: 2, c: 2, C: 2, g: 2, i: 4, I: 4, f: 4, n: 4, e: 4, E: 4, L: 4, d: 8, q: 8, Q: 8, N: 16, Z: 64, a: 64 };
  return ardupilot((want, row) => {
    const F: ({ name: string; len: number; at: Map<string, [number, string]> } | undefined)[] = []; let p = 0, craft: string | undefined;
    while (p + 3 <= b.length) {
      if (b[p] !== 0xa3 || b[p + 1] !== 0x95) { p++; continue; } const t = b[p + 2];
      if (t === 128) { if (p + 89 > b.length) break; const r = new Reader(b, true, p + 3), type = r.u8(), len = r.u8(), name = r.text(4), kinds = r.text(16), cols = r.text(64).split(','), at = new Map<string, [number, string]>(); let o = 3; [...kinds].forEach((k, i) => { if (cols[i]) at.set(cols[i], [o, k]); o += W[k] ?? 0; }); if (len >= 3) F[type] = { name, len, at }; p += 89; continue; }
      const m = F[t]; if (!m) { p++; continue; } if (p + m.len > b.length) break;
      if (want.has(m.name)) { const a = p; row(m.name, k => { const q = m.at.get(k); if (!q || q[0] + W[q[1]] > m.len) return undefined; const i = a + q[0]; switch (q[1]) { case 'b': return v.getInt8(i); case 'B': case 'M': return b[i]; case 'h': return v.getInt16(i, true); case 'H': return v.getUint16(i, true); case 'c': return v.getInt16(i, true) / 100; case 'C': return v.getUint16(i, true) / 100; case 'i': return v.getInt32(i, true); case 'I': return v.getUint32(i, true); case 'e': return v.getInt32(i, true) / 100; case 'E': return v.getUint32(i, true) / 100; case 'L': return v.getInt32(i, true) / 1e7; case 'f': return v.getFloat32(i, true); case 'd': return v.getFloat64(i, true); case 'Q': return Number(v.getBigUint64(i, true)); case 'q': return Number(v.getBigInt64(i, true)); default: return undefined; } }); }
      else if (m.name === 'MSG' && !craft) craft = /Ardu\w+|Rover|Blimp/.exec(new TextDecoder().decode(b.subarray(p + 3, p + m.len)))?.[0]; p += m.len;
    }
    return craft;
  });
}
const dataflashText = (f: Input) => ardupilot((want, row) => { const F = new Map<string, string[]>(); let craft: string | undefined; for (const l of lines(f)) { const c = l.split(',').map(s => s.trim()); if (c[0] === 'FMT') { F.set(c[3], c.slice(5)); continue; } if (c[0] === 'MSG') craft ??= /Ardu\w+|Rover|Blimp/.exec(l)?.[0]; const k = F.get(c[0]); if (k && want.has(c[0])) row(c[0], q => { const i = k.indexOf(q); return i < 0 ? undefined : num(c[i + 1]); }); } return craft; });

const CRAFT: Record<number, string> = { 1: 'Plane', 2: 'Quadcopter', 3: 'Helicopter', 4: 'Helicopter', 10: 'Rover', 11: 'Boat', 12: 'Submarine', 13: 'Hexacopter', 14: 'Octocopter', 15: 'Tricopter' };
function tlog(f: Input): Opened {
  const b = f.bytes, v = new DataView(b.buffer, b.byteOffset, b.byteLength), crafts = new Map<number, { p: Pt[]; gps: Pt[]; type?: number; A: { t: number[]; r: number[]; p: number[]; y: number[] } }>(); let p = 0, bad = 0;
  while (p + 16 <= b.length) {
    const m = b[p + 8]; if (m !== 0xfe && m !== 0xfd || b[p] !== 0) { p++; if (++bad > 1e6) break; continue; } const v2 = m === 0xfd, n = b[p + 9], head = v2 ? 10 : 6, total = 8 + head + n + 2 + (v2 && b[p + 10] & 1 ? 13 : 0); if (p + total > b.length) break;
    const t = Number(v.getBigUint64(p)) / 1000, sys = v2 ? b[p + 13] : b[p + 11], id = v2 ? b[p + 15] | b[p + 16] << 8 | b[p + 17] << 16 : b[p + 13];
    if (id === 0 || id === 24 || id === 30 || id === 33) {
      // Version 2 leaves out the zeros at the end of a message.
      const d = new Uint8Array(64); d.set(b.subarray(p + 8 + head, p + 8 + head + Math.min(n, 64))); const q = new DataView(d.buffer); let c = crafts.get(sys); if (!c) crafts.set(sys, c = { p: [], gps: [], A: { t: [], r: [], p: [], y: [] } });
      if (id === 0) { if (d[4] !== 6 && d[4] !== 18) c.type = d[4]; } else if (id === 33) c.p.push({ t, y: q.getInt32(4, true) / 1e7, x: q.getInt32(8, true) / 1e7, ele: q.getInt32(12, true) / 1000, spd: Math.hypot(q.getInt16(20, true), q.getInt16(22, true)) / 100 }); else if (id === 24) { if (d[28] >= 3) c.gps.push({ t, y: q.getInt32(8, true) / 1e7, x: q.getInt32(12, true) / 1e7, ele: q.getInt32(16, true) / 1000 }); }
      else { c.A.t.push(t / 1000); c.A.r.push(q.getFloat32(4, true) * DEG); c.A.p.push(q.getFloat32(8, true) * DEG); c.A.y.push(q.getFloat32(12, true) * DEG); }
    }
    p += total;
  }
  const all = [...crafts].map(([id, c]) => ({ id, c, pts: (c.p.some(q => q.x) ? c.p : c.gps).filter(q => q.x || q.y) })).filter(a => a.pts.length > 1), first = all[0]; if (!first) { const o = [...crafts.values()].flatMap(c => attitude(c.A.t, c.A.r, c.A.p, c.A.y))[0]; if (o) return { view: o.view, facts: {} }; throw new Error('This log holds no flight.'); }
  const o = flight(show({ high: 'Altitude', tracks: all.map(a => ({ name: all.length > 1 ? `${CRAFT[a.c.type ?? -1] ?? 'Craft'} ${a.id}` : undefined, segs: [a.pts] })), facts: { Vehicle: CRAFT[first.c.type ?? -1] } })); o.also = [...o.also!.filter(a => a.name === 'Altitude' || a.name === 'Speed'), ...attitude(first.c.A.t, first.c.A.r, first.c.A.p, first.c.A.y)].slice(0, 3); return o;
}

function captions(f: Input): Opened {
  const s = decodeText(f.bytes), pts: Pt[] = [], cue = /\n?\d+\r?\n(\d\d):(\d\d):(\d\d)[,.](\d+) --> [^\n]*\n([\s\S]*?)(?=\n\s*\n|$)/g; let home: Pt | undefined, last = -1, clock: number | undefined;
  for (let m = cue.exec(s); m; m = cue.exec(s)) {
    const at = +m[1] * 3600 + +m[2] * 60 + +m[3] + +`0.${m[4]}`; if (at - last < .19 && last >= 0) continue; const b = m[5]; let x: number | undefined, y: number | undefined, h: number | undefined; const a = /latitude ?: ?(-?[\d.]+)\]?[\s\S]*?longt?itude ?: ?(-?[\d.]+)/.exec(b);
    if (a) { y = +a[1]; x = +a[2]; h = num(/rel_alt ?: ?(-?[\d.]+)/.exec(b)?.[1] ?? /altitude ?: ?(-?[\d.]+)/.exec(b)?.[1]); } else { const g = /GPS ?\((-?[\d.]+), ?(-?[\d.]+)(?:, ?(-?[\d.]+)(M?))?/.exec(b); if (!g) continue; const flip = g[4] === 'M' && Math.abs(+g[1]) <= 90; x = +g[flip ? 2 : 1]; y = +g[flip ? 1 : 2]; h = num(/BAROMETER ?:(-?[\d.]+)/.exec(b)?.[1] ?? /Hb ?:(-?[\d.]+)/.exec(b)?.[1] ?? /\bH (-?[\d.]+)m/.exec(b)?.[1]); const q = /HOME ?\((-?[\d.]+), ?(-?[\d.]+)/.exec(b); if (q && !home) home = { x: +q[flip ? 2 : 1], y: +q[flip ? 1 : 2] }; }
    last = at; if (clock === undefined) { const d = /(\d{4})[-.](\d{1,2})[-.](\d{1,2}) (\d\d?):(\d\d):(\d\d)/.exec(b); clock = d ? Date.UTC(+d[1], +d[2] - 1, +d[3], +d[4], +d[5], +d[6]) - at * 1000 : 0; } pts.push({ x, y, ele: h, t: clock + at * 1000 });
  }
  if (!pts.some(p => p.x || p.y)) throw new Error('These captions hold no positions.'); const o = flight(show({ tracks: [{ segs: [pts] }], high: 'Height', places: home ? point(home.x, home.y, 'Home', undefined, '#0a8f4a') : [] })); if (!clock) delete o.facts!.Date; return o;
}
function airdata(f: Input): Opened {
  const r = csv(decodeText(f.bytes)), h = r[0].map(s => s.trim().toLowerCase()), ix = (k: string) => h.findIndex(s => s.startsWith(k)), Y = ix('latitude'), X = ix('longitude'), A = ix('height_above_takeoff'), V = ix('speed'), T = ix('time(millisecond)'), D = ix('datetime(utc)'), aFt = h[A]?.includes('feet'), mph = h[V]?.includes('mph'); if (X < 0 || Y < 0) throw new Error('There are no positions in this file.'); const t0 = time(`${r[1]?.[D]?.trim().replace(' ', 'T')}Z`) ?? 0, base = num(r[1]?.[T]) ?? 0;
  const pts = r.slice(1).flatMap((c): Pt[] => { const a = num(c[A]), v = num(c[V]); return num(c[Y]) ? [{ x: num(c[X]), y: num(c[Y]), ele: a === undefined ? undefined : a * (aFt ? .3048 : 1), spd: v === undefined ? undefined : v * (mph ? .44704 : h[V].includes('km/h') ? 1 / 3.6 : 1), t: t0 + (num(c[T]) ?? 0) - base }] : []; }); return flight(show({ tracks: [{ segs: [pts] }], high: 'Height' }));
}

/** GoPro nests its sensors: a four letter key, a type, a size and a count, over and over. */
function gpmf(f: Input): Opened {
  const b = f.bytes, r = new Reader(b, false), pts: Pt[] = [], sensors = new Map<string, { unit?: string; label?: string; rows: number[][] }>(); let device: string | undefined, blocks = 0, clock: number | undefined;
  const values = (at: number, type: string, size: number, n: number) => { const w = { b: 1, B: 1, s: 2, S: 2, l: 4, L: 4, f: 4, d: 8, j: 8, J: 8 }[type] ?? 0, out: number[][] = []; if (!w) return out; for (let i = 0; i < n; i++) { const row: number[] = []; for (let o = 0; o + w <= size; o += w) row.push(read(at + i * size + o, type)); out.push(row); } return out; }, read = (p: number, t: string) => { const v = r.v; switch (t) { case 'b': return v.getInt8(p); case 'B': return b[p]; case 's': return v.getInt16(p); case 'S': return v.getUint16(p); case 'l': return v.getInt32(p); case 'L': return v.getUint32(p); case 'f': return v.getFloat32(p); case 'd': return v.getFloat64(p); case 'j': return Number(v.getBigInt64(p)); default: return Number(v.getBigUint64(p)); } };
  const walk = (a: number, end: number, depth: number) => {
    let scale = [1], fix = 3, name = '', unit = ''; while (a + 8 <= end) {
      const key = new TextDecoder('latin1').decode(b.subarray(a, a + 4)), type = String.fromCharCode(b[a + 4]), size = b[a + 5], n = b[a + 6] << 8 | b[a + 7], len = size * n, at = a + 8; if (!/^[\w ]{4}$/.test(key)) { if (b[a] === 0 && b[a + 1] === 0) { a += 4; continue; } break; } if (at + len > end) break; const text = () => new TextDecoder('latin1').decode(b.subarray(at, at + len)).replace(/\0+$/, '');
      if (b[a + 4] === 0) { if (key === 'DEVC') blocks++; if (depth < 6) walk(at, at + len, depth + 1); }
      else if (key === 'SCAL') scale = values(at, type, size, n).flat(); else if (key === 'STNM') name = text(); else if (key === 'DVNM') device ??= text(); else if (key === 'SIUN' || key === 'UNIT') unit = text().slice(0, size); else if (key === 'GPSF') fix = read(at, 'L'); else if (key === 'GPSU') { const m = /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d\.?\d*)/.exec(text()); if (m) clock = Date.UTC(2000 + +m[1], +m[2] - 1, +m[3], +m[4], +m[5]) + parseFloat(m[6]) * 1000; }
      else if (key === 'GPS5' && fix >= 2) values(at, 'l', 20, Math.floor(len / 20)).forEach((q, i, all) => pts.push({ y: q[0] / (scale[0] || 1), x: q[1] / (scale[1] || 1), ele: q[2] / (scale[2] || 1), spd: q[3] / (scale[3] || 1), t: clock === undefined ? undefined : clock + i / all.length * 1000 }));
      else if (key === 'GPS9') for (let i = 0; i < n; i++) { const p = at + i * size, l = (k: number) => read(p + k * 4, 'l') / (scale[k] || 1); if (size < 32 || read(p + 30, 'S') < 2) continue; pts.push({ y: l(0), x: l(1), ele: l(2), spd: l(3), t: Date.UTC(2000, 0, 1) + l(5) * 864e5 + l(6) * 1000 }); }
      else if ((key === 'ACCL' || key === 'GYRO') && blocks < 5000) { let s = sensors.get(key); if (!s) sensors.set(key, s = { unit, label: name, rows: [] }); for (const q of values(at, type, size, n)) s.rows.push(q.map((v, i) => v / (scale[i] || scale[0] || 1))); }
      a = at + Math.ceil(len / 4) * 4;
    }
  };
  walk(0, b.length, 0); const motion = signal([...sensors].flatMap(([k, s]) => { const secs = Math.max(1, blocks), rate = s.rows.length / secs; return ['up', 'right', 'forward'].map((w, i) => ({ name: k === 'ACCL' ? `Push ${w}` : `Turn ${i + 1}`, unit: k === 'ACCL' ? 'm/s²' : 'rad/s', t: s.rows.map((_, j) => j / rate), v: s.rows.map(q => q[i] ?? NaN) })); })), facts: Facts = { Camera: device === 'Camera' ? undefined : clean(device), Length: `${blocks} s` };
  if (pts.length > 1) { const o = flight(show({ tracks: [{ segs: [pts] }], high: 'Altitude', facts })); o.also = [...o.also!.slice(0, 2), ...(motion ? [{ name: 'Motion', view: motion }] : [])]; return o; }
  if (!motion) throw new Error('There are no measurements in this file.'); return { view: motion, facts };
}
function ubx(f: Input): Opened {
  const b = f.bytes, v = new DataView(b.buffer, b.byteOffset, b.byteLength), pvt: Pt[] = [], llh: Pt[] = []; let sats = 0, seen = 0;
  for (let p = 0; p + 8 <= b.length;) {
    if (b[p] !== 0xb5 || b[p + 1] !== 0x62) { p++; continue; } const n = v.getUint16(p + 4, true), a = p + 6; if (a + n + 2 > b.length) { p++; continue; } let x = 0, y = 0; for (let i = p + 2; i < a + n; i++) { x = x + b[i] & 255; y = y + x & 255; } if (x !== b[a + n] || y !== b[a + n + 1]) { p++; continue; }
    if (b[p + 2] === 1 && b[p + 3] === 7 && n >= 84) { if (b[a + 20] >= 2 && b[a + 20] <= 4) { pvt.push({ x: v.getInt32(a + 24, true) / 1e7, y: v.getInt32(a + 28, true) / 1e7, ele: v.getInt32(a + 36, true) / 1000, spd: v.getInt32(a + 60, true) / 1000, t: Date.UTC(v.getUint16(a + 4, true), b[a + 6] - 1, b[a + 7], b[a + 8], b[a + 9], b[a + 10]) + v.getInt32(a + 16, true) / 1e6 }); sats += b[a + 23]; seen++; } }
    else if (b[p + 2] === 1 && b[p + 3] === 2 && n >= 28) llh.push({ x: v.getInt32(a + 4, true) / 1e7, y: v.getInt32(a + 8, true) / 1e7, ele: v.getInt32(a + 16, true) / 1000, t: v.getUint32(a, true) }); p = a + n + 2;
  }
  const pts = pvt.length > 1 ? pvt : llh.length > 1 ? llh : nmeaTrack(lines(f)); const o = show({ tracks: [{ segs: [pts] }], facts: { Satellites: seen ? `${Math.round(sats / seen)} on average` : undefined } }); if (pts === llh) delete o.facts!.Date; return o;
}
export default (id: string, f: Input): Opened => ({ ulog, dataflash, 'dataflash-text': dataflashText, tlog, 'dji-srt': captions, airdata, gpmf, ubx } as Record<string, (f: Input) => Opened>)[id](f);
