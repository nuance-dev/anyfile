import { Reader } from '../../core/bytes.ts';
import type { Bytes, Mesh, Opened } from '../../core/types.ts';
import { PLAIN, Space, voxels, type Matter } from './space.ts';

type Dict = Record<string, string>; type M = number[];   // rotation as three rows, then a shift
const mul = (a: M, b: M): M => { const o: M = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]); for (let r = 0; r < 3; r++) o.push(a[r * 3] * b[9] + a[r * 3 + 1] * b[10] + a[r * 3 + 2] * b[11] + a[9 + r]); return o; };
const ONE: M = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

/** The palette a file means when it brings none: steps of 51 from white down, then four ramps. */
function usual() { const p = new Uint32Array(256); let n = 1; for (let r = 5; r >= 0; r--) for (let g = 5; g >= 0; g--) for (let b = 5; b >= 0; b--) if (n < 216) p[n++] = r * 51 << 16 | g * 51 << 8 | b * 51; for (const s of [65536, 256, 1, 65793]) for (const v of [238, 221, 187, 170, 136, 119, 85, 68, 34, 17]) p[n++] = v * s; return p; }

export function magica(bytes: Bytes): Opened {
  const r = new Reader(bytes); if (r.str(4) !== 'VOX ') throw new Error('not a MagicaVoxel file'); r.skip(4); let pal = usual();
  const models: { size: number[]; cells: Bytes }[] = [], nodes = new Map<number, { t: 'T' | 'G' | 'S'; a: Dict; kids: number[]; layer?: number; f?: Dict }>(), mats = new Map<number, Dict>(), hidden = new Set<number>(); let size: number[] | null = null;
  const text = () => r.str(r.u32()), dict = () => { const d: Dict = {}; for (let n = r.u32(); n > 0; n--) { const k = text(); d[k] = text(); } return d; };
  while (r.left >= 12) {
    const id = r.str(4), n = r.u32(); r.skip(4); const end = r.pos + n; if (id === 'MAIN') continue; if (end > bytes.length && id !== 'XYZI') break;
    if (id === 'SIZE') size = [r.u32(), r.u32(), r.u32()];
    else if (id === 'XYZI') { const c = Math.min(r.u32(), r.left >> 2); models.push({ size: size ?? [256, 256, 256], cells: r.bytes(c * 4) }); size = null; }
    else if (id === 'RGBA') { pal = new Uint32Array(256); for (let i = 1; i < 256; i++) { pal[i] = r.u8() << 16 | r.u8() << 8 | r.u8(); r.skip(1); } }
    else if (id === 'nTRN') { const i = r.u32(), a = dict(), k = r.u32(); r.skip(4); const layer = r.i32(), f = r.u32(); nodes.set(i, { t: 'T', a, kids: [k], layer, f: f ? dict() : {} }); }
    else if (id === 'nGRP') { const i = r.u32(), a = dict(), c = r.u32(), k: number[] = []; for (let j = 0; j < c && r.pos < end; j++) k.push(r.u32()); nodes.set(i, { t: 'G', a, kids: k }); }
    else if (id === 'nSHP') { const i = r.u32(), a = dict(); r.skip(4); nodes.set(i, { t: 'S', a, kids: [r.u32()] }); }
    else if (id === 'MATL') { const i = r.u32(); mats.set(i & 255, dict()); }
    else if (id === 'LAYR') { const i = r.u32(); if (dict()._hidden === '1') hidden.add(i); }
    r.seek(end);
  }
  if (!models.length) throw new Error('There are no voxels in this file.');
  // Colours share a handful of materials; the last bits of roughness do not matter.
  const matter: Matter[] = [{}], keys = new Map([['', 0]]), value = new Uint32Array(256);
  for (let c = 1; c < 256; c++) {
    const m = mats.get(c), num = (k: string) => { const v = parseFloat(m?.[k] ?? ''); return Number.isFinite(v) ? v : undefined; }; let k = 0;
    if (m?._type === '_glass' || m?._type === '_blend' || m?._type === '_media') { const see = num('_alpha') ?? num('_trans') ?? num('_weight') ?? .5; if (see > .02) k = kind({ opacity: Math.round(Math.max(.15, 1 - see * .9) * 10) / 10, rough: .15 }); }
    else if (m?._type === '_metal') k = kind({ metal: Math.round((num('_metal') ?? num('_weight') ?? 1) * 4) / 4, rough: Math.round(Math.max(.1, num('_rough') ?? .1) * 5) / 5 });
    value[c] = PLAIN * (k + 1) + pal[c];
  }
  function kind(m: Matter) { const s = JSON.stringify(m); let k = keys.get(s); if (k === undefined) { k = matter.length; keys.set(s, k); matter.push(m); } return k; }
  // Every placed copy goes into one space, so touching objects hide each other's walls.
  const all = new Space(); let count = 0, placed = 0;
  const put = (m: number, t: M) => { const { size: z, cells } = models[m] ?? {}; if (!z || !cells) return; if ((placed += cells.length / 4) > 3e7) throw new Error('This scene is too large to draw.'); const c = z.map(v => Math.floor(v / 2)); for (let i = 0; i < cells.length; i += 4) { const x = cells[i] - c[0] + .5, y = cells[i + 1] - c[1] + .5, h = cells[i + 2] - c[2] + .5; all.set(Math.floor(t[0] * x + t[1] * y + t[2] * h + t[9]), Math.floor(t[3] * x + t[4] * y + t[5] * h + t[10]), Math.floor(t[6] * x + t[7] * y + t[8] * h + t[11]), value[cells[i + 3]] || PLAIN); count++; } };
  const walk = (i: number, t: M, d: number) => {
    const n = nodes.get(i); if (!n || d > 64 || n.a._hidden === '1' || n.layer !== undefined && hidden.has(n.layer)) return;
    if (n.t === 'S') return put(n.kids[0], t); let u = t;
    if (n.t === 'T') { const m = ONE.slice(), q = n.f?._r !== undefined ? +n.f._r : NaN; if (Number.isFinite(q)) { m.fill(0); const a = q & 3, b = q >> 2 & 3, c = 3 - a - b; m[a] = q & 16 ? -1 : 1; m[3 + b] = q & 32 ? -1 : 1; if (c >= 0) m[6 + c] = q & 64 ? -1 : 1; } const s = (n.f?._t ?? '').split(' ').map(Number); for (let k = 0; k < 3; k++) m[9 + k] = s[k] || 0; u = mul(t, m); }
    for (const k of n.kids) walk(k, u, d + 1);
  };
  if (nodes.size) walk(0, ONE, 0); if (!count) { if (models.length > 1 && nodes.size) throw new Error('Everything in this scene is hidden.'); put(0, ONE); }
  const meshes: Mesh[] = voxels(all, matter); if (!meshes.length) throw new Error('There are no voxels in this file.');
  return { view: { kind: 'mesh', up: 'z', meshes }, facts: { Size: all.size.join(' × '), Voxels: count, Objects: models.length > 1 ? models.length : undefined } };
}
