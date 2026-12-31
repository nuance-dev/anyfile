// Every format here ends as the same thing: tracks, places and areas. This turns them into a map with quiet charts beside it.
import type { Cell, Opened, View } from '../../core/types.ts';

/** x is longitude, y latitude, t milliseconds since 1970, ele metres, spd metres a second, dist metres from the start. */
export interface Pt { x?: number; y?: number; t?: number; ele?: number; dist?: number; spd?: number; hr?: number; cad?: number; pow?: number; temp?: number }
export interface Track { name?: string; segs: Pt[][]; color?: string; props?: Record<string, Cell> }
type Feature = Extract<View, { kind: 'map' }>['features'][number];
export type Extra = { name: string; view: View };
export type Facts = Record<string, string | number | undefined>;
export interface Scene { tracks?: Track[]; routes?: Track[]; places?: Feature[]; areas?: Feature[]; facts?: Facts; also?: Extra[]; quiet?: boolean; high?: string }

export const COLORS = ['#257de0', '#f47230', '#00a886', '#d79200', '#e0619a', '#008a17', '#6a4ce2', '#ec4647', '#0f9bb8', '#8a6d3b', '#7a8290', '#b14ad0'];
export const num = (s: unknown) => { if (s === undefined || s === null || s === '') return undefined; const n = typeof s === 'number' ? s : parseFloat(String(s)); return Number.isFinite(n) ? n : undefined; };
export const time = (s: unknown) => { if (!s) return undefined; const n = Date.parse(String(s).trim()); return Number.isFinite(n) ? n : undefined; };
export const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim() || undefined;
export const placed = <T extends Pt>(p: T): p is T & { x: number; y: number } => p.x !== undefined && p.y !== undefined && Math.abs(p.y) <= 90 && Math.abs(p.x) <= 360 && (p.x !== 0 || p.y !== 0);
export const point = (x: number | undefined, y: number | undefined, name?: string, props?: Record<string, Cell>, color?: string): Feature[] => placed({ x, y }) ? [{ type: 'point', coords: [[[x!, y!]]], name: clean(name), props, color }] : [];
export const metres = (a: Pt, b: Pt) => { const r = Math.PI / 180, p = Math.sin((b.y! - a.y!) * r / 2), q = Math.sin((b.x! - a.x!) * r / 2); return 12742017.6 * Math.asin(Math.min(1, Math.sqrt(p * p + Math.cos(a.y! * r) * Math.cos(b.y! * r) * q * q))); };
/** Where you are after walking m metres from a point, bearing in degrees. */
export const walk = (x: number, y: number, bearing: number, m: number) => { const r = Math.PI / 180, d = m / 6371008.8, b = bearing * r, p = y * r, q = Math.asin(Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(b)); return [x + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p), Math.cos(d) - Math.sin(p) * Math.sin(q)) / r, q / r]; };
export const circle = (x: number, y: number, m: number) => Array.from({ length: 73 }, (_, i) => walk(x, y, i * 5, m));
export const far = (m: number) => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 1e5 ? 1 : 0)} km`;
export const lasted = (s: number) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h >= 48 ? `${Math.round(h / 24)} days` : h ? `${h} h ${m} min` : m ? s < 600 && s % 60 ? `${m} min ${s % 60} s` : `${m} min` : `${s} s`; };
export const day = (t: number | undefined) => t === undefined || t < 3e11 || t > 5e12 ? undefined : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const chart = (series: { name?: string; x: number[]; y: number[] }[], x: string, y: string): View => ({ kind: 'chart', series: series.map(s => ({ name: s.name, x: Float64Array.from(s.x), y: Float64Array.from(s.y) })), x, y });

/** Distance walked at each point: what the device counted, or else measured along the line. */
function walked(segs: Pt[][]) {
  const own = segs.flat(), told = own.filter(p => p.dist !== undefined).length > own.length * .5; let sum = 0, last = 0;
  return segs.map(s => { let prev: Pt | undefined; return s.map(p => { if (told) return last = p.dist ?? last; if (placed(p)) { if (prev) sum += metres(prev, p); prev = p; } return sum; }); });
}
function speeds(s: Pt[], d: number[]) {
  if (s.some(p => p.spd !== undefined)) return s.map(p => p.spd ?? NaN); if (s.filter(p => p.t !== undefined).length < s.length * .9 || s.length < 3) return null;
  let a = 0, b = 0; return s.map((p, i) => { if (p.t === undefined) return NaN; while (a < i && p.t - (s[a].t ?? p.t) > 8000) a++; while (b < s.length - 1 && (s[b].t ?? p.t) - p.t < 8000) b++; const i0 = Math.max(0, Math.min(a, i - 1)), i1 = Math.max(b, Math.min(i + 1, s.length - 1)), dt = ((s[i1].t ?? p.t) - (s[i0].t ?? p.t)) / 1000; return dt > 0 && dt < 300 ? (d[i1] - d[i0]) / dt : NaN; });
}
const lastSample = <T>(segs: T[][]) => segs.findLast(s => s.length)?.at(-1);

/** Count rises over five metres to suppress noise. A gap leaves no known starting height. */
function elevation(segs: Pt[][]) {
  let top = -Infinity, up = 0, count = 0;
  for (const s of segs) {
    let low = Infinity;
    for (const { ele } of s) {
      if (ele === undefined || !Number.isFinite(ele)) { low = Infinity; continue; }
      count++; top = Math.max(top, ele);
      if (ele < low) low = ele;
      else if (ele - low > 5) { up += ele - low; low = ele; }
    }
  }
  return { top, up, count };
}

export function charts(tracks: Track[], high = 'Elevation'): Extra[] {
  tracks = tracks.filter(t => t.segs.some(s => s.length > 1)).slice(0, 12); if (!tracks.length) return []; const out: Extra[] = [], dist = tracks.map(t => walked(t.segs)), long = Math.max(0, ...dist.map(d => lastSample(d) ?? 0));
  const byWay = long > 50, start = tracks.map(t => { for (const s of t.segs) for (const p of s) if (p.t !== undefined) return p.t; return undefined; }), span = Math.max(...tracks.map((t, i) => (lastSample(t.segs)?.t ?? 0) - (start[i] ?? 0))) / 1000, unit = byWay ? long < 3000 ? 1 : 1000 : span < 600 ? 1 : 60, xname = byWay ? unit === 1 ? 'Distance, m' : 'Distance, km' : unit === 1 ? 'Time, s' : 'Time, min';
  const put = (name: string, label: string, get: (t: Track, i: number) => (number | undefined)[][]) => {
    const series = tracks.map((t, i) => {
      const v = get(t, i), x: number[] = [], y: number[] = []; let some = 0;
      t.segs.forEach((s, k) => {
        let gap = true;
        s.forEach((p, j) => {
          const q = byWay ? dist[i][k][j] : p.t !== undefined && start[i] !== undefined ? (p.t - start[i]!) / 1000 : NaN, w = v[k]?.[j];
          if (!Number.isFinite(q)) { gap = true; return; }
          // Lift the pen between segments without changing the distance or time scale.
          if (gap && Number.isFinite(y.at(-1)) && Number.isFinite(w)) { x.push(x.at(-1)!); y.push(NaN); }
          x.push(q / unit); y.push(w ?? NaN); if (Number.isFinite(w)) some++;
          gap = false;
        });
      });
      return { name: t.name ?? `Track ${i + 1}`, x, y, some };
    }).filter(s => s.some > 1 && s.y.some(q => Number.isFinite(q) && q !== 0));
    if (series.length) out.push({ name, view: chart(series.map(s => ({ name: series.length > 1 ? s.name : undefined, x: s.x, y: s.y })), xname, label) });
  };
  put(high, `${high}, m`, t => t.segs.map(s => s.map(p => p.ele))); put('Heart rate', 'Heart rate, beats a minute', t => t.segs.map(s => s.map(p => p.hr || undefined))); put('Power', 'Power, W', t => t.segs.map(s => s.map(p => p.pow)));
  if (out.length < 3) put('Speed', 'Speed, km/h', (t, i) => t.segs.map((s, k) => speeds(s, dist[i][k])?.map(v => v * 3.6) ?? [])); if (out.length < 3) put('Cadence', 'Cadence, a minute', t => t.segs.map(s => s.map(p => p.cad))); if (out.length < 3) put('Temperature', 'Temperature, °C', t => t.segs.map(s => s.map(p => p.temp)));
  return out;
}

/** Thins a very long line evenly, always keeping its ends. */
const thin = (s: number[][], k: number) => k <= 1 ? s : s.filter((_, i) => i % k === 0 || i === s.length - 1);
export function show(o: Scene): Opened {
  const tracks = o.tracks ?? [], routes = o.routes ?? [], features: Feature[] = [...o.areas ?? []]; let all = 0; for (const t of tracks) for (const s of t.segs) all += s.length; const k = Math.ceil(all / 6e5), many = tracks.length > 1;
  const draw = (t: Track, i: number, route: boolean) => {
    const coords = t.segs.map(s => thin(s.filter(placed).map(p => [p.x, p.y]), k)).filter(s => s.length);
    if (!coords.length) return;
    // The map draws one-point parts as dots, even alongside longer line parts.
    const type = coords.some(s => s.length > 1) ? 'line' : 'point';
    features.push({ type, coords, name: t.name, props: t.props, color: t.color ?? (route ? '#8a919c' : many ? COLORS[i % COLORS.length] : undefined) });
  };
  routes.forEach((t, i) => draw(t, i, tracks.length > 0)); tracks.forEach((t, i) => draw(t, i, false)); features.push(...o.places ?? []);
  const facts: Facts = { ...o.facts }; const extra = charts(tracks, o.high);
  if (!o.quiet && tracks.length) {
    const d = tracks.map(t => walked(t.segs)), sum = d.reduce((a, q) => a + (lastSample(q) ?? 0), 0), first = tracks.flatMap(t => t.segs.flat()).find(p => p.t !== undefined)?.t; facts.Date ??= day(first); if (sum >= 1) facts.Distance ??= far(sum);
    if (tracks.length === 1) {
      const segs = tracks[0].segs, b = segs.flat().findLast(q => q.t !== undefined)?.t;
      if (first !== undefined && b !== undefined && b - first >= 1000) facts.Time ??= lasted((b - first) / 1000);
      const { top, up, count } = elevation(segs);
      if (count > 2) {
        if (up >= 10) facts.Climb ??= `${Math.round(up)} m`;
        if (top > 0) facts.Highest ??= `${Math.round(top)} m`;
      }
    }
  }
  const also = [...o.also ?? [], ...extra].slice(0, 3);
  if (!features.length) { if (also.length > 1 && also[0].name === (o.high ?? 'Elevation')) also.shift(); if (!also.length) throw new Error('Nothing was recorded here.'); return { view: also[0].view, also: also.slice(1), facts }; }
  return { view: { kind: 'map', features }, also, facts };
}
/** A line through named stops, as flight plans, missions and routes are drawn. */
export const stops = (list: { x?: number; y?: number; name?: string; props?: Record<string, Cell> }[], name?: string, facts?: Facts, areas?: Feature[]): Opened => { const ok = list.filter(placed), d = ok.reduce((a, p, i) => i ? a + metres(ok[i - 1], p) : 0, 0); if (!ok.length) throw new Error('There are no places in this route.'); return show({ areas, routes: ok.length > 1 ? [{ name, segs: [ok] }] : [], places: ok.flatMap(p => point(p.x, p.y, p.name, p.props)), facts: { Stops: ok.length, Distance: d ? far(d) : undefined, ...facts } }); };

export function csv(s: string, sep = ',', max = Infinity): string[][] {
  const out: string[][] = []; let row: string[] = [], i = s.charCodeAt(0) === 0xfeff ? 1 : 0; const n = s.length;
  while (i < n && out.length < max) {
    let v: string; if (s[i] === '"') { v = ''; for (i++; i < n;) { const e = s.indexOf('"', i); if (e < 0) { v += s.slice(i); i = n; break; } v += s.slice(i, e); if (s[e + 1] === '"') { v += '"'; i = e + 2; } else { i = e + 1; break; } } while (i < n && s[i] !== sep && s[i] !== '\n') i++; } else { const e = i; while (i < n && s[i] !== sep && s[i] !== '\n') i++; v = s.slice(e, i); if (v.endsWith('\r')) v = v.slice(0, -1); }
    row.push(v); if (i >= n || s[i] === '\n') { out.push(row); row = []; } else if (i === n - 1) row.push(''); i++;
  }
  if (row.length) out.push(row); return out;
}
/** Google's packed line, five decimals. */
export function polyline(s: string): Pt[] { const out: Pt[] = []; let i = 0, x = 0, y = 0; const next = () => { let r = 0, k = 0, c; do { c = s.charCodeAt(i++) - 63; if (!(c >= 0) || k > 30) throw new Error('bad line'); r |= (c & 31) << k; k += 5; } while (c & 32); return r & 1 ? ~(r >> 1) : r >> 1; }; while (i < s.length) { y += next(); x += next(); out.push({ x: x / 1e5, y: y / 1e5 }); } return out; }
