// The furniture inside a home: OBJ models, grouped by material.
import type { Bitmap } from '../../core/types.ts';
import { decodeText, type Zip } from '../../core/bytes.ts';
import { hex, type V3 } from './build.ts';

export interface Stuff { color: V3; opacity: number; metal: number; rough: number; texture?: Bitmap }
export interface Piece { material: string; stuff: Stuff; pos: Float32Array; nor?: Float32Array; uv?: Float32Array }
export interface Shape { pieces: Piece[]; lo: V3; hi: V3; triangles: number }
// Materials the program knows by name when a model brings none.
const KNOWN: Record<string, string> = { white: 'f4f4f2', flwhite: 'f4f4f2', flwhite1: 'efefec', grey: '9a9a9a', gray: '9a9a9a', ltgrey: 'c4c4c4', flltgrey: 'c4c4c4', dkgrey: '5c5c5e', fldkgrey: '5c5c5e', black: '232323', flblack: '232323', silver: 'c2c5c9', metal: 'b0b3b8', chrome: 'd2d5d9', steel: 'a9adb3', brass: 'c9a54c', bronze: '9c6b3a', gold: 'd4ad45', copper: 'b87046', amber: 'd99a3a', wood: 'a97c50', tan: 'cbb089', brown: '7b5236', flbrown: '7b5236', redwood: '84422e', red: 'c23b34', flred: 'c23b34', redbrick: '9c4a3c', orange: 'e0812f', florange: 'e0812f', yellow: 'edd14a', flyellow: 'edd14a', yellowbrt: 'f5e04e', yelloworng: 'efb342', yellow_green: '9dbb4b', green: '4f8f4c', flgreen: '4f8f4c', dkgreen: '2f5f35', flltgreen: '9ac48e', ltgreen: '9ac48e', blue: '3b67ad', flblue: '3b67ad', ltblue: '90b9dc', flltblue: '90b9dc', dkblue: '26406f', navy_blue: '26406f', iris: '6d6bb5', violet: '8a5ea6', purple: '7a4b93', pink: 'e6a9b6', bone: 'e8dfca', bone2: 'e8dfca', bone1: 'e8dfca', charcoal: '3c3d40', cream: 'f1e7cf', beige: 'e0d2b4' };
const named = (n: string): Stuff => { const k = n.toLowerCase().replace(/[.\-]\d+$/, ''), glass = /glass|transp|clear|_trans/.test(k); return { color: glass ? hex('b9d3df') : hex(KNOWN[k] ?? KNOWN[k.replace(/\d+$/, '')] ?? 'cfcbc4'), opacity: glass ? .35 : 1, metal: /silver|metal|chrome|steel|brass|bronze|gold|copper/.test(k) ? .5 : 0, rough: glass ? .1 : .6 }; };

async function materials(z: Zip, dir: string, files: string[]) {
  const out = new Map<string, Stuff>(); for (const f of files) {
    const path = [dir + f, dir + f.split(/[\\/]/).pop()].find(p => z.has(p)); if (!path) continue; let m: Stuff | undefined;
    for (const line of (await z.text(path)).split(/\r?\n/)) { const [k, ...v] = line.trim().split(/\s+/), n = v.map(Number); if (k === 'newmtl') out.set(v.join(' '), m = { color: hex('cfcbc4'), opacity: 1, metal: 0, rough: .7 }); else if (!m) continue; else if (k === 'Kd' && n.length >= 3 && n.slice(0, 3).every(Number.isFinite)) m.color = n.slice(0, 3).map(x => Math.min(1, x)) as V3; else if (k === 'd' && Number.isFinite(n[n.length - 1])) m.opacity = Math.max(.12, Math.min(1, n[n.length - 1])); else if (k === 'Ns' && n[0] > 1) m.rough = Math.max(.25, .85 - Math.min(.6, n[0] / 220)); else if (k === 'map_Kd') { const p = [dir + v[v.length - 1], dir + v.join(' ')].find(p => z.has(p)); if (p) { m.texture = await picture(z, p); m.color = [1, 1, 1]; } } }
  } return out;
}
export const picture = async (z: Zip, p: string): Promise<Bitmap | undefined> => { try { const b = await z.read(p), s = String.fromCharCode(...b.subarray(0, 4)); return { w: 0, h: 0, blob: { type: b[0] === 0x89 ? 'image/png' : s === 'GIF8' ? 'image/gif' : s.startsWith('BM') ? 'image/bmp' : 'image/jpeg', data: b } }; } catch { return undefined; } };

export async function obj(z: Zip, path: string): Promise<Shape | null> {
  const bytes = await z.read(path), text = decodeText(bytes); if (!/^\s*v\s/m.test(text.slice(0, 200000))) return null; const libs: string[] = [], v: number[] = [], vt: number[] = [], vn: number[] = [], by = new Map<string, { p: number[]; n: number[]; t: number[] }>(); let g: { p: number[]; n: number[]; t: number[] } | undefined, name = 'default', triangles = 0;
  for (const line of text.replace(/\\\r?\n/g, ' ').split('\n')) {
    const w = line.trim().split(/\s+/), k = w[0]; if (k === 'v') v.push(+w[1], +w[2], +w[3]); else if (k === 'vt') vt.push(+w[1], +w[2] || 0); else if (k === 'vn') vn.push(+w[1], +w[2], +w[3]); else if (k === 'mtllib') libs.push(line.trim().slice(7).trim()); else if (k === 'usemtl') { name = w.slice(1).join(' '); g = undefined; }
    else if (k === 'f') {
      if (!g) { g = by.get(name); if (!g) by.set(name, g = { p: [], n: [], t: [] }); } const c = w.slice(1).map(s => { const [a, b, d] = s.split('/').map(Number); return [a < 0 ? v.length / 3 + a : a - 1, b ? b < 0 ? vt.length / 2 + b : b - 1 : -1, d ? d < 0 ? vn.length / 3 + d : d - 1 : -1]; }); if (c.some(q => !(q[0] >= 0 && q[0] * 3 < v.length))) continue;
      for (let i = 2; i < c.length; i++) for (const q of [c[0], c[i - 1], c[i]]) { g.p.push(v[q[0] * 3], v[q[0] * 3 + 1], v[q[0] * 3 + 2]); g.t.push(q[1] >= 0 ? vt[q[1] * 2] ?? 0 : 0, q[1] >= 0 ? 1 - (vt[q[1] * 2 + 1] ?? 0) : 0); g.n.push(...q[2] >= 0 && vn[q[2] * 3] !== undefined ? [vn[q[2] * 3], vn[q[2] * 3 + 1], vn[q[2] * 3 + 2]] : [NaN, 0, 0]); } if ((triangles += c.length - 2) > 1.5e6) return null;
    }
  }
  const mats = await materials(z, path.replace(/[^/]*$/, ''), libs), lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity], pieces: Piece[] = [];
  for (const [material, q] of by) { if (!q.p.length) continue; for (let i = 0; i < q.p.length; i++) { const k = i % 3; if (q.p[i] < lo[k]) lo[k] = q.p[i]; if (q.p[i] > hi[k]) hi[k] = q.p[i]; } const stuff = mats.get(material) ?? named(material); pieces.push({ material, stuff, pos: Float32Array.from(q.p), nor: q.n.some(Number.isNaN) ? undefined : Float32Array.from(q.n), uv: Float32Array.from(q.t) }); }
  return pieces.length ? { pieces, lo, hi, triangles } : null;
}
