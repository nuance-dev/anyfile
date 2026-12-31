import type { Cell, Opened, View } from '../../core/types.ts';
import { crs, type Crs } from './crs.ts';

export type Pt = number[];
/** One simple geometry. A polygon may hold the rings of several areas: holes come out by the even-odd rule. */
export interface Geom { type: 'point' | 'line' | 'polygon'; coords: Pt[][] }
export type Props = Record<string, Cell>;
export type Feat = Geom & { name?: string; props?: Props; color?: string };
export interface Layer { name: string; feats: Feat[]; total?: number; crs?: Crs | null; color?: string; rows?: { props: Props }[] }
export type Facts = NonNullable<Opened['facts']>;
export const MOST = 4e6, MANY = 4e5;

/** Things whose name says what they are get the colour people expect. */
const WORDS: [RegExp, string][] = [[/(^|[^a-z])(water|lakes?|rivers?|streams?|seas?|ocean|hydro|canals?|bay|creeks?|reservoirs?|waterways?|agua|eau|gewaesser|wasser)([^a-z]|$)|wa?terbod|hydrograph|bathym|depare/i, '#3b9fe0'], [/(^|[^a-z])(parks?|forests?|woods?|grass|trees?|vegetation|gardens?|wald|bois)([^a-z]|$)|woodland|vegetat/i, '#4c9f50'], [/(^|[^a-z])(roads?|streets?|highways?|motorways?|str(a|ass)en?|routes?)([^a-z]|$)/i, '#d98a2b'], [/(^|[^a-z])(rail(way|road)?s?|tram|metro)([^a-z]|$)/i, '#6b7280'], [/(^|[^a-z])(buildings?|houses?|gebaeude|batiments?)([^a-z]|$)/i, '#a08572'], [/(^|[^a-z])(country|countries|states?|provinces?|regions?|land|admin\w*|district\w*|boundar\w+|borders?|count(y|ies))([^a-z]|$)/i, '#c2a66e']];
const hues = (l: Layer[]): (string | undefined)[] => { if (l.length < 2) return [undefined]; const got = l.map(x => WORDS.find(w => w[0].test(x.name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ')))?.[1]), used = new Set<string | undefined>(got), free = PALETTE.filter(c => !used.has(c) && (c !== PALETTE[0] || !used.has('#3b9fe0'))); let i = 0; const same = used.size === 1 && !used.has(undefined); return got.map(c => c && !same ? c : free[i++ % free.length]); };

const TITLE = /^(name|title|label|naam|nom|nombre|nome|navn|namn|nimi|nazwa|nazev|bezeichnung|libelle|full_?name|name_?en|name_?long|placename|gn_name|geographicname|objnam)$/i, NEAR = /^(name|.*[_ ]?name\d?|.*_nm|nm_.*|.*nam)$/i;
/** Which property says what a thing is called: the same answer for the whole layer. */
export function naming(keys: string[]): string | undefined { return keys.find(k => /^name$/i.test(k)) ?? keys.find(k => TITLE.test(k)) ?? keys.find(k => NEAR.test(k) && !/file|user|class|type|layer|field|code/i.test(k)); }
export function named(feats: Feat[]) { const keys = new Set<string>(); for (const f of feats.slice(0, 200)) for (const k in f.props) if (typeof f.props[k] === 'string') keys.add(k); const k = naming([...keys]); if (k) for (const f of feats) if (f.name === undefined) { const v = f.props?.[k]; if (v !== null && v !== undefined && v !== '') f.name = String(v); } }

export const PALETTE = ['#2f7de1', '#e0683c', '#2a9d6f', '#a25ad1', '#d4a017', '#d6457f', '#1fa3b5', '#7a8b3c', '#8a6a4f', '#5b6ee0'];
export const cell = (v: unknown): Cell => v === null || v === undefined ? null : typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string' ? v : typeof v === 'bigint' ? (Number.isSafeInteger(Number(v)) ? Number(v) : String(v)) : JSON.stringify(v).slice(0, 2000);

export interface More { facts?: Facts; also?: Opened['also']; source?: string; lang?: string; table?: boolean; keep?: boolean; empty?: string }
/** Layers in, one map out: everything moved to degrees when the file says how, colours given to layers that have none. */
export async function atlas(layers: Layer[], more: More = {}): Promise<Opened> {
  const some = layers.filter(l => l.feats.length), feats: Feat[] = []; if (!some.length && !more.keep) throw new Error(more.empty ?? 'There is nothing to draw in this map.');
  const plain = some.some(l => l.crs ? !l.crs.to : !degrees(l.feats)); let points = 0, cut = false; const all = some.reduce((n, l) => n + (l.total ?? l.feats.length), 0);
  const tint = hues(some); some.forEach((l, i) => {
    const to = plain ? null : l.crs?.to, own = l.color ?? tint[i]; if (!more.keep) named(l.feats);
    for (const f of l.feats) {
      if (points > MOST || feats.length >= MANY) { cut = true; break; } let n = 0; const coords = f.coords.map(p => { n += p.length; return to ? p.map(q => to(q[0], q[1])) : p; }); points += n;
      feats.push({ type: f.type, coords, name: f.name, props: f.props, color: f.color ?? own });
    }
  });
  const shown = feats.length, names = [...new Set(some.map(l => l.crs?.name).filter(Boolean))], map: View = { kind: 'map', features: feats, projected: plain || undefined }, also = [...more.also ?? []];
  if (more.table !== false && some.some(l => (l.rows ?? l.feats).some(f => f.props && Object.keys(f.props).length))) also.unshift({ name: 'Table', view: table(some) });
  if (more.source && more.source.length < 3e6) also.push({ name: 'Source', view: { kind: 'text', text: more.source, lang: more.lang } });
  const layersSaid = some.length > 1 ? some.length <= 4 ? some.map(l => l.name).join(', ') : some.length : undefined;
  return { view: map, facts: { Features: all, Layers: layersSaid, Projection: names.length === 1 ? names[0] : undefined, ...more.facts, Shown: cut ? `The first ${shown.toLocaleString('en')}` : shown < all ? shown : more.facts?.Shown }, also: also.slice(0, 3) };
}
/** Without a word about the system, small numbers are degrees. */
export function degrees(feats: Feat[]) { let n = 0, odd = 0; for (const f of feats) { for (const p of f.coords) for (let i = 0; i < p.length; i += Math.max(1, p.length >> 3)) { n++; if (Math.abs(p[i][0]) > 361 || Math.abs(p[i][1]) > 90.01) odd++; } if (n > 20000) break; } return odd <= n * .02; }
function table(layers: Layer[]): View {
  let cells = 1.5e6; return { kind: 'table', sheets: layers.slice(0, 60).map(l => {
    const keys = new Map<string, number>(), rows: { props?: Props }[] = l.rows ?? l.feats; for (const f of rows.slice(0, 2000)) for (const k in f.props) if (!keys.has(k) && keys.size < 300) keys.set(k, keys.size); const ks = [...keys.keys()], cap = Math.max(20, Math.min(50000, Math.floor(cells / Math.max(1, ks.length)))), out = rows.slice(0, cap).map(f => ks.map(k => f.props?.[k] ?? null)); cells = Math.max(0, cells - out.length * ks.length);
    return { name: l.name || 'Table', header: true, rows: [ks, ...out], total: rows.length + 1 };
  }) };
}

/** Points along a circular arc through a, b and c. */
export function arc(a: Pt, b: Pt, c: Pt): Pt[] {
  if (a[0] === c[0] && a[1] === c[1]) { const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, r = Math.hypot(a[0] - cx, a[1] - cy), s = Math.atan2(a[1] - cy, a[0] - cx); return sweep(cx, cy, r, r, s, s + Math.PI * 2); }
  const bx = b[0] - a[0], by = b[1] - a[1], dx = c[0] - a[0], dy = c[1] - a[1], d = 2 * (bx * dy - by * dx); if (Math.abs(d) < 1e-12 * (Math.abs(bx) + Math.abs(dx)) ** 2 || !d) return [a, b, c];
  const B = bx * bx + by * by, D = dx * dx + dy * dy, ux = (dy * B - by * D) / d, uy = (bx * D - dx * B) / d, cx = a[0] + ux, cy = a[1] + uy, r = Math.hypot(ux, uy), s = Math.atan2(a[1] - cy, a[0] - cx); let m = Math.atan2(b[1] - cy, b[0] - cx) - s, e = Math.atan2(c[1] - cy, c[0] - cx) - s; const T = Math.PI * 2; m = (m % T + T) % T; e = (e % T + T) % T; if (m > e) e -= T;
  const p = sweep(cx, cy, r, r, s, s + e); p[0] = a; p[p.length - 1] = c; return p;
}
export function sweep(cx: number, cy: number, rx: number, ry: number, from: number, to: number): Pt[] { const n = Math.max(2, Math.min(180, Math.ceil(Math.abs(to - from) / (Math.PI / 36)))), o: Pt[] = []; for (let i = 0; i <= n; i++) { const t = from + (to - from) * i / n; o.push([cx + Math.cos(t) * rx, cy + Math.sin(t) * ry]); } return o; }
/** Curve control points taken three at a time. */
export function bent(p: Pt[]): Pt[] { if (p.length < 3) return p; const o: Pt[] = [p[0]]; for (let i = 0; i + 2 < p.length; i += 2) o.push(...arc(p[i], p[i + 1], p[i + 2]).slice(1)); return o; }
export const rgba = (r: number, g: number, b: number, a = 1) => `rgb(${r & 255} ${g & 255} ${b & 255} / ${Math.round(a * 1000) / 1000})`;
export const solid = (n: number, a?: number) => rgba(n >> 16, n >> 8, n, a);
/** The file next to this one with another ending, however it is spelled. */
export async function beside(i: { name: string; sibling(n: string): Promise<Uint8Array | null> }, ext: string): Promise<Uint8Array | null> { const stem = i.name.replace(/\.[^.]*$/, ''); for (const n of [`${stem}.${ext}`, `${stem}.${ext.toUpperCase()}`, `${i.name}.${ext}`]) { const b = await i.sibling(n).catch(() => null); if (b) return b; } return null; }
export const stem = (n: string) => n.split(/[\\/]/).pop()!.replace(/\.[^.]*$/, '');
