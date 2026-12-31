import { ascii, Reader } from '../../core/bytes.ts';
import type { Bitmap, Bytes, Input, Mesh, Opened, View } from '../../core/types.ts';

export const bad = (why = 'This file is damaged.'): never => { throw new Error(why); };
/** A count from a file, refused when the rest of the file could not hold that many. */
export const count = (n: number, each: number, left: number) => n >= 0 && n * each <= left + 4 ? n : bad();

export type V3 = [number, number, number];
export type Mat = number[];   // column-major 4x4
export const ONE: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export const mul = (a: Mat, b: Mat): Mat => { const o = new Array<number>(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
export const at = (m: Mat, x: number, y: number, z: number): V3 => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
export const turn = (m: Mat, x: number, y: number, z: number): V3 => [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
/** Rotation (x y z w), place and size as one matrix. */
export function trs(t: ArrayLike<number>, q: ArrayLike<number>, s: ArrayLike<number> = [1, 1, 1]): Mat {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1, x = q[0] / l, y = q[1] / l, z = q[2] / l, w = q[3] / l;
  return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0, 2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0, 2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, t[0], t[1], t[2], 1];
}
/** Turns about x, then y, then z, in radians: how Half-Life and its family store a joint. */
export function euler(rx: number, ry: number, rz: number): [number, number, number, number] { const [sx, cx, sy, cy, sz, cz] = [rx, ry, rz].flatMap(a => [Math.sin(a / 2), Math.cos(a / 2)]); return [sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz]; }

/** Models that look along +x, turned to look at us. */
export const FACE_X: Mat = [0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** Half a turn about the upright z axis. */
export const BACK_Z: Mat = [-1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Collects corners, one list per material. */
export class Soup {
  parts = new Map<string, { p: number[]; n: number[]; t: number[]; c: number[] }>();
  of(k: string) { let g = this.parts.get(k); if (!g) this.parts.set(k, g = { p: [], n: [], t: [], c: [] }); return g; }
  meshes(more: (k: string) => Partial<Mesh> = () => ({})): Mesh[] {
    return [...this.parts].filter(([, g]) => g.p.length >= 9).map(([k, g]) => ({ positions: Float32Array.from(g.p), normals: g.n.length === g.p.length ? Float32Array.from(g.n) : undefined, uvs: g.t.length ? Float32Array.from(g.t) : undefined, colors: g.c.length === g.p.length ? Float32Array.from(g.c) : undefined, name: k || undefined, ...more(k) }));
  }
}

export const base = (p: string) => p.split(/[\\/]/).pop()!.trim();
export const stem = (p: string) => base(p).replace(/\.[^.]*$/, '');

/** A picture in any form games use. Bytes that are no picture give null. */
export async function picture(b: Bytes, name = '', solid = false): Promise<Bitmap | null> {
  try {
    const x = name.toLowerCase().split('.').pop(), head = ascii(b, 0, 4), shut = (p: { w: number; h: number; rgba?: Uint8Array | Uint8ClampedArray; blob?: Bitmap['blob'] }): Bitmap => { if (solid && p.rgba) for (let i = 3; i < p.rgba.length; i += 4) p.rgba[i] = 255; return { w: p.w, h: p.h, rgba: p.rgba, blob: p.blob }; };
    const of = (o: Opened): Bitmap | null => o.view.kind === 'image' ? shut(o.view) : o.view.kind === 'boards' ? o.view.boards[0]?.image ?? null : null;
    if (b[0] === 0x89 && head.slice(1) === 'PNG') { const r = new Reader(b, false, 16); return { w: r.u32(), h: r.u32(), blob: { type: 'image/png', data: b } }; }
    if (b[0] === 0xff && b[1] === 0xd8) return { ...jpgSize(b), blob: { type: 'image/jpeg', data: b } };
    if (head === 'DDS ') return of(await (await import('../texture/gpu.ts')).dds(b)); if (head.startsWith('VTF')) return of(await (await import('../texture/gpu.ts')).vtf(b)); if (/^BLP[12]$/.test(head)) return of(await (await import('../texture/game.ts')).blp(b, 'blp' + head[3]));
    if (head.startsWith('BM')) return shut((await import('../image-classic/bmp.ts')).bmp(b));
    const r = await import('../image-classic/raster.ts'); if (x === 'pcx' || b[0] === 10) return shut(r.pcx(b));
    if (x === 'wal') return of(await (await import('../texture/game.ts')).wal(b)); return shut(r.tga(b));
  } catch { return null; }
}
function jpgSize(b: Bytes) { const r = new Reader(b, false, 2); try { while (r.left > 9) { if (r.u8() !== 0xff) continue; const m = r.u8(); if (m === 0xff) { r.pos--; continue; } if (!m || m === 1 || m >= 0xd0 && m <= 0xd9) continue; const n = r.u16(); if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { r.skip(1); const h = r.u16(), w = r.u16(); return { w, h }; } r.skip(n - 2); } } catch { /* cut */ } return { w: 0, h: 0 }; }

const KINDS = ['png', 'jpg', 'tga', 'dds', 'pcx', 'bmp', 'jpeg'];
/** Looks for pictures lying next to the file, by the names the model uses and the endings people convert them to. */
export class Skins {
  private seen = new Map<string, Promise<Bitmap | null>>(); private asked = 0; found = 0; missing = new Set<string>(); readonly input: Input; readonly kinds: string[];
  constructor(input: Input, kinds: string[] = []) { this.input = input; this.kinds = [...kinds, ...KINDS.filter(k => !kinds.includes(k))]; }
  get(name: string, solid = false): Promise<Bitmap | null> { const k = name; let p = this.seen.get(k); if (!p) this.seen.set(k, p = this.find(name, solid)); return p; }
  async first(names: string[], solid = false): Promise<Bitmap | undefined> { for (const n of names) if (n && base(n)) { const b = await this.get(n, solid); if (b) return b; } if (names.some(n => n && base(n))) this.missing.add(base(names.find(n => n && base(n))!)); }
  private async find(name: string, solid: boolean) {
    const f = base(name), s = /\.\w{2,4}$/.test(f) ? stem(f) : f, x = f.slice(s.length + 1).toLowerCase(), tries = [...x ? [f] : [], ...this.kinds.filter(k => k !== x).map(k => `${s}.${k}`)]; if (!s) return null; const path = name.replace(/\\/g, '/').replace(/^(\.?\/)+/, ''); if (path !== f && x && !path.includes('..')) tries.unshift(path);
    for (const t of tries) { if (this.asked++ > 1500) return null; const b = await this.input.sibling(t).catch(() => null); if (b && b.length) { const p = await picture(b, t, solid); if (p) { this.found++; return p; } } } return null;
  }
  /** Said only when something is not there. */
  get note() { return this.missing.size ? [...this.missing].slice(0, 3).join(', ') + (this.missing.size > 3 ? ` and ${this.missing.size - 3} more` : '') : undefined; }
}

export const triangles = (m: Mesh[]) => m.reduce((n, x) => n + (x.mode && x.mode !== 'triangles' ? 0 : (x.indices ? x.indices.length : x.positions.length / 3) / 3 | 0), 0);
export function model(meshes: Mesh[], up: 'y' | 'z', facts: Opened['facts'] = {}, also?: { name: string; view: View }[]): Opened {
  const good = meshes.filter(m => m.positions.length && (!m.indices || m.indices.length)); if (!good.length) bad('There is no shape in this file.');
  const n = triangles(good); return { view: { kind: 'mesh', meshes: good, up }, facts: { Triangles: n ? n.toLocaleString('en') : undefined, ...facts }, also: also?.length ? also.slice(0, 3) : undefined };
}

/** Joints as lines, for files that hold movement or a skeleton and no skin. */
export function bones(places: V3[], parents: ArrayLike<number>, more: Partial<Mesh> = {}): Mesh[] {
  const l: number[] = []; places.forEach((p, i) => { const q = parents[i]; if (q >= 0 && q < places.length && q !== i && p && places[q]) l.push(...places[q], ...p); });
  return [{ positions: Float32Array.from(l), mode: 'lines' as const, size: 2.5, ...more }, { positions: Float32Array.from(places.flat()), mode: 'points' as const, size: 6, ...more }].filter(m => m.positions.length);
}
/** A few moments of a movement, side by side. */
export function strip(poses: V3[][], parents: ArrayLike<number>, side: 0 | 1): Mesh[] {
  const pick = poses.length <= 7 ? poses : Array.from({ length: 7 }, (_, i) => poses[Math.round(i * (poses.length - 1) / 6)]); let lo = Infinity, hi = -Infinity; for (const p of pick) for (const v of p) { if (v[side] < lo) lo = v[side]; if (v[side] > hi) hi = v[side]; }
  let tall = 0; for (const a of [0, 1, 2]) { let l = Infinity, h = -Infinity; for (const p of pick) for (const v of p) { if (v[a] < l) l = v[a]; if (v[a] > h) h = v[a]; } tall = Math.max(tall, h - l); } const step = Math.max((hi - lo) * 1.05, tall * .4) || 1; return pick.flatMap((p, i) => bones(p.map(v => { const o = [...v] as V3; o[side] += step * i; return o; }), parents));
}
/** World matrices from local ones; parents come first in most files, but not in all. */
export function chain(local: Mat[], parents: ArrayLike<number>): Mat[] {
  const out: (Mat | undefined)[] = new Array(local.length), go = (i: number, d: number): Mat => out[i] ??= parents[i] >= 0 && parents[i] < local.length && parents[i] !== i && d < 512 ? mul(go(parents[i], d + 1), local[i]) : local[i]; return local.map((_, i) => go(i, 0));
}
/** Names such as run1, run2, run3 are one movement: the middle frame of up to three others besides the first. */
export function poses(names: string[]): { name: string; frame: number }[] {
  const g = new Map<string, number[]>(); names.forEach((n, i) => { const k = n.replace(/[\d_ ]+$/, '').toLowerCase(); (g.get(k) ?? g.set(k, []).get(k)!).push(i); }); if (g.size < 2) return [];
  const all = [...g].slice(1).filter(([k]) => k), like = [/^(run|walk|fly|swim)/, /^(att|shoot|fire|swing|bite|claw|melee|jump)/, /^(death|die|dead|crdeath)/], out: { name: string; frame: number }[] = [];
  for (const r of like) { const x = all.find(([k]) => r.test(k)); if (x) out.push({ name: x[0][0].toUpperCase() + x[0].slice(1), frame: x[1][/^d/.test(x[0]) ? x[1].length - 1 : x[1].length >> 1] }); }
  return out;
}
/** Only the printable start of a fixed name field. */
export const tidy = (s: string) => s.replace(/\0.*$/s, '').replace(/[^\x20-\uffff]/g, '').trim();
/** Games of this age were made for bright screens and a turned up gamma. The light here is softer, so their pictures are lifted as much. */
export function lift(b: Bitmap | null | undefined): Bitmap | undefined { if (!b) return; if (!b.rgba) return b; const o = b.rgba.slice(); for (let i = 0; i < o.length; i += 4) { o[i] = LIFT[o[i]]; o[i + 1] = LIFT[o[i + 1]]; o[i + 2] = LIFT[o[i + 2]]; } return { ...b, rgba: o }; }
const LIFT = Uint8Array.from({ length: 256 }, (_, i) => Math.round(255 * (i / 255) ** .62));
