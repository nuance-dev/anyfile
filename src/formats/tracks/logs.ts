// Plain text from receivers, gliders, racing cars, ships and radios.
import { decodeText, Zip } from '../../core/bytes.ts';
import type { Input, Opened } from '../../core/types.ts';
import { clean, COLORS, csv, day, num, point, show, stops, time, type Pt, type Track } from './show.ts';

export const lines = (f: Input) => decodeText(f.bytes).split(/\r\n|\n|\r/);
/** 4916.45 with S is -49.2741: degrees and minutes run together. */
const dm = (v: string, side: string) => { const n = parseFloat(v); if (!Number.isFinite(n) || !v) return undefined; const d = Math.floor(n / 100); return (d + (n - d * 100) / 60) * (/[SW]/i.test(side) ? -1 : 1); };
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const sum = (s: string) => { const a = s.lastIndexOf('*'); if (a < 0) return true; let x = 0; for (let i = 1; i < a; i++) x ^= s.charCodeAt(i); return x === parseInt(s.slice(a + 1, a + 3), 16); };
/** A receiver says one moment in several sentences. Those with the same clock become one point. */
export function nmeaTrack(all: string[]): Pt[] {
  const out: Pt[] = []; let date: number | undefined, last = '', cur: Pt | null = null, clock = 0, days = 0;
  const at = (hms: string) => { const s = +hms.slice(0, 2) * 3600 + +hms.slice(2, 4) * 60 + parseFloat(hms.slice(4)); if (!Number.isFinite(s)) return undefined; if (s < clock - 43200) days++; clock = s; return s; }, moment = (hms: string, y: number | undefined, x: number | undefined) => { if (hms === last && cur) return cur; const s = at(hms); if (y === undefined || x === undefined) return null; last = hms; out.push(cur = { x, y, t: s === undefined ? undefined : (s + days * 86400) * 1000 }); return cur; };
  for (const raw of all) {
    const i = raw.indexOf('$'); if (i < 0) continue; const s = raw.slice(i).trim(), k = s.slice(3, 6); if (k !== 'GGA' && k !== 'RMC' && k !== 'GLL' || !sum(s)) continue; const f = s.replace(/\*.*$/, '').split(',');
    if (k === 'GGA') { if (f[6] === '0') continue; const p = moment(f[1], dm(f[2], f[3]), dm(f[4], f[5])); if (p) p.ele = num(f[9]); }
    else if (k === 'RMC') { if (f[2] === 'V') continue; const p = moment(f[1], dm(f[3], f[4]), dm(f[5], f[6])); if (p) { const kn = num(f[7]); if (kn !== undefined) p.spd = kn * .514444; if (date === undefined && /^\d{6}$/.test(f[9] ?? '')) { const y = +f[9].slice(4); date = Date.UTC(y + (y < 80 ? 2000 : 1900), +f[9].slice(2, 4) - 1, +f[9].slice(0, 2)) - days * 86400000; } } }
    else if (f[6] !== 'V') moment(f[5], dm(f[1], f[2]), dm(f[3], f[4]));
  }
  if (date !== undefined) for (const p of out) if (p.t !== undefined) p.t += date; return out;
}
const nmea = (f: Input) => { const p = nmeaTrack(lines(f)), o = show({ tracks: [{ segs: [p] }], high: 'Height' }); if ((p[0]?.t ?? 0) < 1e11) delete o.facts!.Date; return o; };

const TASK = ['Start', 'Turn', 'Finish'];
function igc(f: Input): Opened {
  const pts: Pt[] = [], task: { x?: number; y?: number; name?: string }[] = [], head: Record<string, string> = {}; let base = 0, prev = -1; const P = (y: string, ys: string, x: string, xs: string) => ({ y: (+y.slice(0, 2) + +y.slice(2) / 6e4) * (ys === 'S' ? -1 : 1), x: (+x.slice(0, 3) + +x.slice(3) / 6e4) * (xs === 'W' ? -1 : 1) });
  for (const l of lines(f)) {
    if (l[0] === 'B') { const m = /^B(\d\d)(\d\d)(\d\d)(\d{7})([NS])(\d{8})([EW])([AV])(-\d{4}|\d{5})(-\d{4}|\d{5})/.exec(l); if (!m) continue; const s = +m[1] * 3600 + +m[2] * 60 + +m[3]; if (s < prev - 43200) base += 86400000; prev = s; const p = P(m[4], m[5], m[6], m[7]); if (!p.x && !p.y) continue; pts.push({ ...p, t: base + s * 1000, ele: +m[10] || +m[9] || undefined }); }
    else if (l[0] === 'C') { const m = /^C(\d{7})([NS])(\d{8})([EW])(.*)/.exec(l); if (m && (+m[1] || +m[3])) task.push({ ...P(m[1], m[2], m[3], m[4]), name: clean(m[5]) }); }
    else if (l[0] === 'H') { const d = /^H[FOP]?DTE(?:DATE)?:?\s*(\d\d)(\d\d)(\d\d)/.exec(l); if (d) base = Date.UTC(2000 + +d[3] - (+d[3] > 80 ? 100 : 0), +d[2] - 1, +d[1]); else { const m = /^H[FOP](GTY|GID|FTY)[^:]*:\s*(.+)/.exec(l); if (m) head[m[1]] = m[2].trim(); } }
  }
  const o = show({ tracks: pts.length ? [{ segs: [pts] }] : [], routes: task.length > 1 ? [{ name: 'Task', segs: [task] }] : [], places: task.flatMap((p, i) => point(p.x, p.y, p.name ?? (i === 0 ? TASK[0] : i === task.length - 1 ? TASK[2] : TASK[1]))), high: 'Altitude', facts: { Glider: head.GTY, Registration: head.GID, Recorder: head.FTY } });
  delete o.facts!.Climb; if (base === 0) delete o.facts!.Date; return o;
}

/** Delphi counts days from the end of 1899. */
const tdate = (s?: string) => { const n = num(s); return n && n > 2 && n < 1e5 ? (n - 25569) * 86400000 : undefined; };
const bgr = (s?: string) => { const n = num(s); return n === undefined || n < 0 || n > 0xffffff ? undefined : `#${[n & 255, n >> 8 & 255, n >> 16].map(v => v.toString(16).padStart(2, '0')).join('')}`; };
const oziName = (s?: string) => clean(s?.replace(/\u00d1/g, ','));
const datum = (s?: string) => s && !/WGS ?84/i.test(s) ? s.trim() : undefined;
function oziTrack(f: Input): Opened {
  const l = lines(f), h = l[4]?.split(',') ?? [], segs: Pt[][] = []; for (const s of l.slice(6)) { const c = s.split(','); if (c.length < 3) continue; const y = num(c[0]), x = num(c[1]), a = num(c[3]); if (y === undefined || x === undefined) continue; if (+c[2] === 1 || !segs.length) segs.push([]); segs.at(-1)!.push({ x, y, t: tdate(c[4]), ele: a === undefined || a <= -777 ? undefined : a * .3048 }); }
  return show({ tracks: [{ name: oziName(h[3]), segs, color: bgr(h[2]) }], facts: { Datum: datum(l[1]) } });
}
function oziPoints(f: Input): Opened { const l = lines(f), places = l.slice(4).flatMap(s => { const c = s.split(','), a = num(c[14]); return c.length > 4 ? point(num(c[3]), num(c[2]), oziName(c[1]), { Description: oziName(c[10]) ?? null, Height: a !== undefined && a > -777 && a !== 0 ? `${Math.round(a * .3048)} m` : null }) : []; }); return show({ places, facts: { Places: places.length, Datum: datum(l[1]) } }); }
function oziRoutes(f: Input): Opened {
  const l = lines(f), r: { name?: string; color?: string; p: Pt[]; names: (string | undefined)[] }[] = []; for (const s of l.slice(4)) { const c = s.split(','), k = c[0].trim(); if (k === 'R') r.push({ name: oziName(c[2]), color: bgr(c[4]), p: [], names: [] }); else if (k === 'W' && r.length) { r.at(-1)!.p.push({ x: num(c[6]), y: num(c[5]) }); r.at(-1)!.names.push(oziName(c[4])); } }
  const used = r.filter(q => q.p.length); return show({ tracks: used.map(q => ({ name: q.name, color: q.color, segs: [q.p] })), places: used.flatMap(q => q.p.flatMap((p, i) => point(p.x, p.y, q.names[i]))), facts: { Routes: used.length > 1 ? used.length : undefined, Datum: datum(l[1]) } });
}

const GPS = /(\d+(?:\.\d+)?)[^\d.NSns]{0,3}([NS])\s+(\d+(?:\.\d+)?)[^\d.EWew]{0,3}([EW])(.*)/;
function compe(f: Input): Opened {
  const segs: Pt[][] = [[]], places = [], route: Pt[] = []; let name: string | undefined, isRoute = false;
  for (const l of lines(f)) {
    const k = l[0]; if (l[1] !== ' ' && l.length > 1) continue; if (k === 'R') { isRoute = true; name = clean(l.slice(1).replace(/^\s*\d+\s*,?/, '')); continue; } if (k === 'U' && /^U\s+0/.test(l)) throw new Error('This file uses a flat grid, not degrees.'); if (k !== 'T' && k !== 'W') continue;
    const m = GPS.exec(l); if (!m) continue; const y = +m[1] * (m[2] === 'S' ? -1 : 1), x = +m[3] * (m[4] === 'W' ? -1 : 1), d = /(\d\d?)-([a-z]{3})-(\d\d(?:\d\d)?)\s+(\d\d):(\d\d):(\d\d)(?:\.\d+)?\s+(?:[sN]\s+)?(-?\d+(?:\.\d+)?)?(.*)/i.exec(m[5]), mon = d ? MON.indexOf(d[2].toLowerCase()) : -1, yy = d ? +d[3] + (d[3].length > 2 ? 0 : +d[3] < 70 ? 2000 : 1900) : 0;
    if (k === 'T') { if (/\sN\s/.test(m[5].slice(20, 40)) && segs.at(-1)!.length) segs.push([]); segs.at(-1)!.push({ x, y, ele: num(d?.[7]), t: d && mon >= 0 ? Date.UTC(yy, mon, +d[1], +d[4], +d[5], +d[6]) : undefined }); }
    else { const h = num(d?.[7]); places.push(...point(x, y, l.slice(1, l.indexOf(m[1])).trim().split(/\s+/)[0], { Description: clean(d?.[8]) ?? null, Height: h ? `${Math.round(h)} m` : null })); route.push({ x, y }); }
  }
  return show({ tracks: isRoute ? [{ name, segs: [route] }] : [{ segs }], places, facts: { Places: places.length || undefined } });
}
function geo(f: Input): Opened { const places = lines(f).flatMap(l => { const m = /^(\S.*?)\s+([NS])\s+(\d+)\s+(\d+)\s+([\d.]+)\s+([EW])\s+(\d+)\s+(\d+)\s+([\d.]+)\s*(-?\d+)?\s*(.*)$/.exec(l); return m ? point((+m[7] + +m[8] / 60 + +m[9] / 3600) * (m[6] === 'W' ? -1 : 1), (+m[3] + +m[4] / 60 + +m[5] / 3600) * (m[2] === 'S' ? -1 : 1), clean(m[11]) ?? m[1], { Code: m[1], Height: m[10] ? `${+m[10]} m` : null }) : []; }); return show({ places, facts: { Places: places.length } }); }

const itn = (f: Input) => stops(lines(f).flatMap(l => { const c = l.split('|'); return c.length > 3 ? [{ x: num(c[0])! / 1e5, y: num(c[1])! / 1e5, name: clean(c[2]) }] : []; }));

/** Racelogic writes minutes, and counts west as positive. */
function vbo(f: Input): Opened {
  const l = lines(f), at = (k: string) => l.findIndex(s => s.trim().toLowerCase() === k), names = l[at('[column names]') + 1]?.trim().split(/\s+/).map(s => s.toLowerCase()) ?? [], d = at('[data]'); if (d < 0) throw new Error('There is no lap data inside.');
  const ix = (...k: string[]) => names.findIndex(n => k.some(q => n === q || n.startsWith(q))), T = ix('time'), Y = ix('lat'), X = ix('long'), V = ix('velocity'), H = ix('height'), pts: Pt[] = []; const made = /created on\s+(\d\d)[/.](\d\d)[/.](\d{4})/i.exec(l.slice(0, 3).join(' ')), base = made ? Date.UTC(+made[3], +made[2] - 1, +made[1]) : 0;
  for (const s of l.slice(d + 1)) { const c = s.trim().split(/\s+/); if (c.length < 4) continue; const y = num(c[Y]), x = num(c[X]), t = c[T] ?? '', v = num(c[V]); if (y === undefined || x === undefined) continue; pts.push({ x: -x / 60, y: y / 60, t: base + (+t.slice(0, 2) * 3600 + +t.slice(2, 4) * 60 + parseFloat(t.slice(4))) * 1000, spd: v === undefined ? undefined : v / 3.6, ele: num(c[H]) }); }
  let top = 0; for (const p of pts) top = Math.max(top, p.spd ?? 0); const o = show({ tracks: [{ segs: [pts] }], facts: { 'Top speed': top ? `${Math.round(top * 3.6)} km/h` : undefined } }); if (!made) delete o.facts!.Date; delete o.facts!.Climb; o.also!.sort((a, b) => +(b.name === 'Speed') - +(a.name === 'Speed')); return o;
}
function g1000(f: Input): Opened {
  const r = csv(decodeText(f.bytes)), h = r.findIndex(c => c.some(s => s.trim() === 'Latitude')); if (h < 0) throw new Error('There are no positions in this log.'); const n = r[h].map(s => s.trim()), ix = (k: string) => n.indexOf(k), I = { x: ix('Longitude'), y: ix('Latitude'), h: ix('AltGPS') >= 0 ? ix('AltGPS') : ix('AltMSL'), v: ix('GndSpd'), d: ix('Lcl Date'), t: ix('Lcl Time'), o: ix('UTCOfst') }, info = Object.fromEntries(r[0].flatMap(c => { const m = /^\s*(\w+)="?([^"]*)"?/.exec(c); return m ? [[m[1], m[2]]] : []; }));
  const pts = r.slice(h + 1).flatMap((c): Pt[] => { const a = num(c[I.h]), v = num(c[I.v]), z = c[I.o]?.trim(); return num(c[I.y]) === undefined ? [] : [{ x: num(c[I.x]), y: num(c[I.y]), ele: a === undefined ? undefined : a * .3048, spd: v === undefined ? undefined : v * .514444, t: time(`${c[I.d]?.trim()}T${c[I.t]?.trim()}${/^[+-]\d\d:\d\d$/.test(z ?? '') ? z : 'Z'}`) }]; });
  const o = show({ tracks: [{ segs: [pts] }], high: 'Altitude', facts: { Aircraft: clean(info.airframe_name) } }); delete o.facts!.Climb; return o;
}

async function acmi(f: Input): Promise<Opened> {
  let s: string; if (f.bytes[0] === 0x50 && f.bytes[1] === 0x4b) { const z = new Zip(f.bytes), e = z.list().find(e => e.path.toLowerCase().endsWith('.acmi')); if (!e || e.size > 6e8) throw new Error('There is no flight inside.'); s = await z.text(e.path); } else s = decodeText(f.bytes);
  const HUE: Record<string, string> = { red: '#e5383b', blue: '#257de0', green: '#0a8f4a', orange: '#f47230', yellow: '#d79200', cyan: '#0f9bb8', violet: '#6a4ce2' }, obj = new Map<string, { segs: Pt[]; p: Record<string, string>; v: number[] }>(), info: Record<string, string> = {}; let now = 0, x0 = 0, y0 = 0, ref = 0;
  for (let line of s.replace(/\\\r?\n/g, ' ').split('\n')) {
    line = line.trimEnd(); if (!line || line.startsWith('//') || line[0] === '-') continue; if (line[0] === '#') { now = parseFloat(line.slice(1)) || 0; continue; } const c = line.indexOf(','); if (c < 0) continue; const id = line.slice(0, c); if (!/^[\da-f]+$/i.test(id)) continue;
    const kv = line.slice(c + 1).split(/(?<!\\),/).map(q => { const e = q.indexOf('='); return [q.slice(0, e), q.slice(e + 1).replace(/\\,/g, ',')]; });
    if (id === '0') { for (const [k, v] of kv) { if (k === 'ReferenceLongitude') x0 = +v || 0; else if (k === 'ReferenceLatitude') y0 = +v || 0; else if (k === 'ReferenceTime') ref = time(v) ?? 0; else if (k !== 'Event') info[k] = v; } continue; }
    let o = obj.get(id); if (!o) { if (obj.size > 2e4) continue; obj.set(id, o = { segs: [], p: {}, v: [NaN, NaN, NaN] }); } for (const [k, v] of kv) { if (k !== 'T') { o.p[k] = v; continue; } const t = v.split('|'); for (let i = 0; i < 3; i++) if (t[i]) o.v[i] = +t[i]; if (Number.isFinite(o.v[0]) && Number.isFinite(o.v[1])) o.segs.push({ x: o.v[0] + x0, y: o.v[1] + y0, ele: Number.isFinite(o.v[2]) ? o.v[2] : undefined, t: ref + now * 1000 }); }
  }
  const all = [...obj.values()].filter(o => o.segs.length), moving = all.filter(o => o.segs.length > 1 && !/Projectile|Shell|Bullet|Flare|Chaff|Shrapnel/.test(o.p.Type ?? '')), still = all.filter(o => o.segs.length === 1), title = (p: Record<string, string>) => clean(p.Pilot ?? p.CallSign ?? p.Name), props = (p: Record<string, string>) => ({ Craft: p.Name ?? null, Type: p.Type?.replace(/\+/g, ', ') ?? null, Side: p.Coalition ?? null });
  moving.sort((a, b) => +/Weapon/.test(a.p.Type ?? '') - +/Weapon/.test(b.p.Type ?? '')); const o = show({ high: 'Altitude', tracks: moving.map(o => ({ name: title(o.p), props: props(o.p), color: HUE[o.p.Color?.toLowerCase()] ?? undefined, segs: [o.segs] })), places: still.flatMap(o => point(o.segs[0].x, o.segs[0].y, title(o.p), props(o.p), HUE[o.p.Color?.toLowerCase()])), quiet: true, facts: { Title: clean(info.Title), Date: ref ? day(ref) : undefined, 'Recorded by': clean(info.DataRecorder), Things: all.length } }); return o;
}

function basestation(f: Input): Opened {
  const planes = new Map<string, { name?: string; p: Pt[] }>(); for (const l of lines(f)) { const c = l.split(','); if (c[0] !== 'MSG' || !c[4]) continue; let a = planes.get(c[4]); if (!a) planes.set(c[4], a = { p: [] }); if (c[10]?.trim()) a.name = c[10].trim(); if (c[1] === '3' && c[14] && c[15]) { const h = num(c[11]); a.p.push({ x: num(c[15]), y: num(c[14]), ele: h === undefined ? undefined : h * .3048, t: time(`${c[6].replace(/\//g, '-')}T${c[7]}Z`) }); } }
  const all = [...planes].filter(q => q[1].p.length); return show({ high: 'Altitude', quiet: true, tracks: all.map(([hex, a]) => ({ name: a.name ?? hex, segs: [a.p] })), facts: { Aircraft: all.length, Date: day(all[0]?.[1].p[0].t) } });
}
const owntracks = (f: Input) => show({ tracks: [{ segs: [lines(f).flatMap((l): Pt[] => { const i = l.indexOf('{'); if (i < 0) return []; try { const j = JSON.parse(l.slice(i)); return j._type === 'location' ? [{ x: num(j.lon), y: num(j.lat), ele: num(j.alt), spd: j.vel === undefined ? undefined : num(j.vel)! / 3.6, t: (num(j.tst) ?? 0) * 1000 }] : []; } catch { return []; } })] }] });

/* Ships: six bits a letter, packed across one or more sentences. */
const KIND = (n: number) => n === 30 ? 'Fishing' : n === 36 ? 'Sailing' : n === 37 ? 'Pleasure craft' : n === 52 ? 'Tug' : n === 50 ? 'Pilot' : n >= 40 && n < 50 ? 'High speed craft' : n >= 60 && n < 70 ? 'Passenger' : n >= 70 && n < 80 ? 'Cargo' : n >= 80 && n < 90 ? 'Tanker' : null;
function ais(f: Input): Opened {
  const all = lines(f), part = new Map<string, string[]>(), ships = new Map<number, { p: Pt[]; name?: string; kind?: string | null; to?: string; sort: number }>(); let heard = 0;
  for (const raw of all) {
    const i = raw.indexOf('!'); if (i < 0) continue; const s = raw.slice(i).trim(); if (!/^![A-Z]{2}VD[MO],/.test(s) || !sum(s)) continue; const c = s.split(','), n = +c[1], k = +c[2]; let body = c[5]; if (n > 1) { const id = `${c[3]}/${c[4]}`, q = k === 1 ? [] : part.get(id) ?? []; q[k - 1] = body; part.set(id, q); if (k < n) continue; part.delete(id); body = q.join(''); if (q.length !== n || q.includes(undefined as never)) continue; } if (!body) continue;
    const six = Uint8Array.from(body, ch => { const v = ch.charCodeAt(0) - 48; return v > 40 ? v - 8 : v; }), bits = six.length * 6, u = (a: number, len: number) => { let v = 0; for (let b = a; b < a + len; b++) v = v * 2 + (b < bits ? six[b / 6 | 0] >> 5 - b % 6 & 1 : 0); return v; }, sg = (a: number, len: number) => { const v = u(a, len); return v >= 2 ** (len - 1) ? v - 2 ** len : v; }, str = (a: number, len: number) => { let t = ''; for (let b = a; b + 6 <= Math.min(a + len, bits); b += 6) { const v = u(b, 6); if (!v) break; t += String.fromCharCode(v < 32 ? v + 64 : v); } return clean(t); };
    if (bits < 38) continue; const type = u(0, 6), id = u(8, 30), at = { 1: 61, 2: 61, 3: 61, 18: 57, 19: 57, 4: 79, 9: 61, 21: 164 }[type]; let ship = ships.get(id); if (!ship) { if (ships.size > 1e5) break; ships.set(id, ship = { p: [], sort: 0 }); } heard++;
    if (at !== undefined && bits >= at + 55) { const x = sg(at, 28) / 6e5, y = sg(at + 28, 27) / 6e5, v = type < 4 ? u(50, 10) : type === 18 || type === 19 ? u(46, 10) : 1023; if (Math.abs(x) <= 180 && Math.abs(y) <= 90) ship.p.push({ x, y, spd: v < 1023 ? v * .0514444 : undefined }); if (type === 4 || type === 21) ship.sort = type; }
    if (type === 5) { ship.name = str(112, 120) ?? ship.name; ship.kind = KIND(u(232, 8)); ship.to = str(302, 120); } else if (type === 24 && u(38, 2) === 0) ship.name = str(40, 120) ?? ship.name; else if (type === 24) ship.kind = KIND(u(40, 8)); else if (type === 19) { ship.name = str(143, 120) ?? ship.name; ship.kind = KIND(u(263, 8)); } else if (type === 21) ship.name = str(43, 120);
  }
  // Radio garbles a position now and then: a ship that is suddenly in another sea was not there. With only two places to go by, neither is believed.
  const mid = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1]; for (const s of ships.values()) if (s.p.length > 2) { const x = mid(s.p.map(q => q.x!)), y = mid(s.p.map(q => q.y!)); s.p = s.p.filter(q => Math.abs(q.x! - x) < 5 && Math.abs(q.y! - y) < 5); } else if (s.p.length === 2 && Math.abs(s.p[0].x! - s.p[1].x!) + Math.abs(s.p[0].y! - s.p[1].y!) > 5) s.p = [];
  const seen = [...ships].filter(s => s[1].p.length), COL = (s: { sort: number; kind?: string | null }) => s.sort ? '#7a8290' : s.kind === 'Tanker' ? COLORS[7] : s.kind === 'Cargo' ? COLORS[2] : s.kind === 'Passenger' ? COLORS[0] : s.kind === 'Sailing' || s.kind === 'Pleasure craft' ? COLORS[4] : s.kind === 'Fishing' ? COLORS[1] : COLORS[0], own = nmeaTrack(all);
  const tracks: Track[] = seen.filter(s => !s[1].sort && s[1].p.length > 1 && s[1].p.some(q => Math.abs(q.x! - s[1].p[0].x!) + Math.abs(q.y! - s[1].p[0].y!) > .0005)).map(([, s]) => ({ segs: s.p.reduce<Pt[][]>((a, q) => { const l = a.at(-1)?.at(-1); if (!l || Math.abs(q.x! - l.x!) + Math.abs(q.y! - l.y!) > .15) a.push([]); a.at(-1)!.push(q); return a; }, []).filter(g => g.length > 1), color: COL(s) })).filter(t => t.segs.length), paths = own.length > 1 ? [{ name: 'This ship', segs: [own] }, ...tracks] : tracks;
  const o = show({ quiet: true, tracks: paths, places: seen.flatMap(([id, s]) => { const p = s.p.at(-1)!; return point(p.x, p.y, s.name ?? (seen.length < 40 ? String(id) : undefined), { Number: String(id), Kind: s.sort === 4 ? 'Shore station' : s.sort === 21 ? 'Buoy or beacon' : s.kind ?? null, Speed: p.spd ? `${(p.spd * 1.94384).toFixed(1)} knots` : null, 'Bound for': s.to ?? null }, COL(s)); }), facts: { Ships: seen.length, Messages: heard } }); o.also = []; return o;
}
/** The old trainer's workout: minutes against watts or percent. */
function erg(f: Input, id: string): Opened {
  const l = lines(f), a = l.findIndex(s => /\[COURSE DATA\]/i.test(s)), x: number[] = [], y: number[] = [], head = (k: string) => clean(l.map(s => new RegExp(`^\\s*${k}\\s*=\\s*(.*)`, 'i').exec(s)?.[1]).find(Boolean)); if (a < 0) throw new Error('There are no steps in this workout.');
  for (const s of l.slice(a + 1)) { if (/^\s*\[/.test(s)) break; const c = s.trim().split(/[\s,;]+/).map(Number); if (c.length > 1 && Number.isFinite(c[0]) && Number.isFinite(c[1])) { x.push(c[0]); y.push(c[1]); } } if (x.length < 2) throw new Error('There are no steps in this workout.');
  const m = x.at(-1)!; return { view: { kind: 'chart', series: [{ x: Float64Array.from(x), y: Float64Array.from(y) }], x: 'Time, min', y: id === 'erg' ? 'Power, W' : 'Effort, % of threshold power' }, facts: { About: head('DESCRIPTION'), Time: m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.round(m)} min`, 'Threshold power': head('FTP') ? `${head('FTP')} W` : undefined } };
}

export default (id: string, f: Input): Opened | Promise<Opened> => id === 'erg' || id === 'trainer-mrc' ? erg(f, id) : ({ nmea, igc, 'ozi-plt': oziTrack, 'ozi-wpt': oziPoints, 'ozi-rte': oziRoutes, 'compegps-trk': compe, 'compegps-wpt': compe, 'compegps-rte': compe, 'geo-wpt': geo, itn, vbo, g1000, acmi, basestation, owntracks, ais } as Record<string, (f: Input) => Opened | Promise<Opened>>)[id](f);
