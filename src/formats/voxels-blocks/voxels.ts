import { decodeText, inflate, Reader, Zip } from '../../core/bytes.ts';
import type { Bytes, Input, Mesh, Opened } from '../../core/types.ts';
import { PLAIN, Space, voxels } from './space.ts';
import { png } from './png.ts';

const fits = (w: number, h: number, d: number, most = 1 << 28) => { if (!(w > 0 && h > 0 && d > 0 && w <= 4096 && h <= 4096 && d <= 4096 && w * h * d <= most)) throw new Error('The size of this model makes no sense.'); return w * h * d; };
const show = (meshes: Mesh[], up: 'y' | 'z', facts: Opened['facts'] = {}): Opened => { if (!meshes.length) throw new Error('There are no voxels in this file.'); return { view: { kind: 'mesh', up, meshes }, facts }; };
const one = (s: Space, up: 'y' | 'z', facts: Opened['facts'] = {}) => show(voxels(s), up, { Size: s.size.join(' × '), ...facts });
const rgb = (r: number, g: number, b: number) => PLAIN | r << 16 | g << 8 | b;
/** VGA palettes hold 6 bits a colour. */
const vga = (b: Bytes) => { const p = new Uint32Array(256), k = b.every(v => v < 64) ? 255 / 63 : 1; for (let i = 0; i < 256; i++) p[i] = rgb(Math.round(b[i * 3] * k), Math.round(b[i * 3 + 1] * k), Math.round(b[i * 3 + 2] * k)); return p; };
// Voxlap counts height downwards and depth away from the viewer.
const down = (s: Space, x: number, y: number, z: number, v: number) => s.set(x, -y, -z, v);

export function kv6(b: Bytes): Opened {
  const r = new Reader(b); if (r.str(4) !== 'Kvxl') throw new Error('not a KV6 model'); const w = r.u32(), h = r.u32(), d = r.u32(); r.skip(12); const n = r.u32(); fits(w, h, d); if (n * 8 > r.left) throw new Error('This model is cut short.');
  const at = r.pos, s = new Space(); r.skip(n * 8 + w * 4); let i = 0;
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) for (let c = r.u16(); c > 0 && i < n; c--, i++) { const q = at + i * 8, z = b[q + 4] | b[q + 5] << 8; if (z < d) down(s, x, y, z, rgb(b[q + 2], b[q + 1], b[q])); }
  return one(s, 'z', { Size: `${w} × ${h} × ${d}` });
}

export function kvx(b: Bytes): Opened {
  const r = new Reader(b), n = r.u32(), w = r.u32(), h = r.u32(), d = r.u32(); fits(w, h, d); if (n + 4 + 768 > b.length || w > 256 || h > 256 || d > 255) throw new Error('not a KVX model'); r.skip(12); const base = r.pos, off: number[] = []; for (let i = 0; i <= w; i++) off.push(r.u32());
  if (off[0] !== (w + 1) * 4 + w * (h + 1) * 2 || off[w] > n) throw new Error('not a KVX model'); const pal = vga(b.subarray(b.length - 768)), s = new Space();
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { r.seek(base + (w + 1) * 4 + (x * (h + 1) + y) * 2); const a = r.u16(), e = r.u16(); r.seek(base + off[x] + a); const end = base + off[x] + e; while (r.pos + 3 <= end) { const top = r.u8(), len = r.u8(); r.skip(1); for (let k = 0; k < len; k++) down(s, x, y, top + k, pal[r.u8()]); } }
  return one(s, 'z', { Size: `${w} × ${h} × ${d}` });
}

export function slab6(b: Bytes): Opened {
  const r = new Reader(b), w = r.u32(), h = r.u32(), d = r.u32(), n = fits(w, h, d); if (b.length !== 12 + n + 768) throw new Error('not a SLAB6 model'); const pal = vga(b.subarray(12 + n)), s = new Space();
  for (let x = 0, i = 12; x < w; x++) for (let y = 0; y < h; y++) for (let z = 0; z < d; z++, i++) if (b[i] !== 255) down(s, x, y, z, pal[b[i]]);
  return one(s, 'z');
}

/** Ace of Spades and Voxlap maps: every column is a list of runs, and only the coloured skin is stored. */
export function voxlap(b: Bytes): Opened {
  const r = new Reader(b); let w = 512, h = 512, start = 0; if (r.u32() === 0x09072000) { w = r.u32(); h = r.u32(); start = 12 + 24 * 4; } else r.seek(0); fits(w, h, 256); if (b.length < w * h * 8) throw new Error('not a Voxlap map');
  const s = new Space(); let p = start, deep = 0; const EARTH = rgb(103, 64, 40), floor = new Uint8Array(w * h), cols: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let z = 0; for (;;) {
      if (p + 4 > b.length) throw new Error('This map is cut short.'); const words = b[p], top = b[p + 1], end = b[p + 2]; if (top < z && z) throw new Error('not a Voxlap map'); let q = p + 4; const put = (k: number) => { down(s, x, y, k, rgb(b[q + 2], b[q + 1], b[q])); q += 4; };
      if (q + Math.max(0, end - top + 1) * 4 > b.length) throw new Error('This map is cut short.'); if (z === 0) floor[y * w + x] = top;
      for (let k = top; k <= end; k++) put(k); const len = Math.max(0, end - top + 1); if (end > deep) deep = end;
      if (!words) { cols.push(x, y, end + 1); p += 4 * (len + 1); break; }
      const under = words - 1 - len; p += words * 4; if (p + 4 > b.length) throw new Error('This map is cut short.'); const roof = b[p + 3]; for (let k = roof - under; k < roof; k++) if (k >= 0) put(k); cols.push(x, y, end + 1, -(roof - under)); z = roof || 1;
    }
  }
  if (p > b.length || b.length - p > 64 && p < b.length * .9) throw new Error('not a Voxlap map');
  // The unseen inside of the ground is filled, so that the cut sides are closed.
  for (let i = 0; i < cols.length;) { const x = cols[i++], y = cols[i++], a = cols[i++], e = cols[i] < 0 ? -cols[i++] : deep + 1; if (x > 0 && y > 0 && x < w - 1 && y < h - 1) continue; for (let z = a; z < e; z++) down(s, x, y, z, EARTH); }
  return one(s, 'z', { Size: `${w} × ${h} × ${deep + 1}` });
}

/** Tiberian Sun and Red Alert 2: a unit in limbs, each with its own place. */
export async function westwood(b: Bytes, input: Input): Promise<Opened> {
  const r = new Reader(b); if (r.text(16) !== 'Voxel Animation') throw new Error('not a voxel unit'); r.skip(4); const n = r.u32(), tails = r.u32(), body = r.u32(); r.skip(2); if (!n || n > 512 || tails < n) throw new Error('not a voxel unit'); const pal = vga(r.bytes(768)), names: string[] = []; for (let i = 0; i < n; i++) { names.push(r.text(16)); r.skip(12); }
  const base = r.pos, meshes: Mesh[] = [], size: string[] = []; let sib: Bytes | null = null; if (/\.vxl$/i.test(input.name)) for (const e of ['hva', 'HVA']) sib ??= await input.sibling(input.name.replace(/vxl$/i, e)).catch(() => null);
  let pose: Map<string, number[]> | undefined; if (sib) try { const h = new Reader(sib, true, 16), f = h.u32(), c = h.u32(); if (f && c && c < 512) { const l: string[] = []; for (let i = 0; i < c; i++) l.push(h.text(16)); pose = new Map(l.map(k => [k, Array.from({ length: 12 }, () => h.f32())])); } } catch { /* stands without its pose */ }
  for (let i = 0; i < n; i++) {
    r.seek(base + body + i * 92); const starts = r.u32(); r.skip(4); const data = r.u32(), det = r.f32(), own = Array.from({ length: 12 }, () => r.f32()), lo = [r.f32(), r.f32(), r.f32()], hi = [r.f32(), r.f32(), r.f32()], w = r.u8(), h = r.u8(), d = r.u8(); if (!w || !h || !d) continue; const s = new Space();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { r.seek(base + starts + (y * w + x) * 4); const o = r.i32(); if (o < 0) continue; r.seek(base + data + o); for (let z = 0; z < d;) { z += r.u8(); const c = r.u8(); for (let k = 0; k < c; k++) { const v = r.u8(); r.skip(1); if (z < d) s.set(x, y, z, pal[v]); z++; } r.skip(1); if (!c && z >= d) break; } }
    const t = pose?.get(names[i]) ?? own, k = [0, 1, 2].map(a => (hi[a] - lo[a]) / [w, h, d][a] || 1), m = [0, 1, 2].flatMap(c => [t[c] * k[c], t[4 + c] * k[c], t[8 + c] * k[c], 0]), g = pose ? det || 1 : 1; for (let q = 0; q < 3; q++) m.push(t[q * 4] * lo[0] + t[q * 4 + 1] * lo[1] + t[q * 4 + 2] * lo[2] + t[q * 4 + 3] * g); m.push(1);
    meshes.push(...voxels(s, [{}], { matrix: m, name: names[i] })); size.push(s.size.join(' × '));
  }
  return show(meshes, 'z', { Parts: n > 1 ? n : undefined, Size: n === 1 ? size[0] : undefined });
}

export function qubicle(b: Bytes): Opened {
  const r = new Reader(b); r.skip(4); const bgra = r.u32(), right = r.u32(), rle = r.u32(); r.skip(4); const n = r.u32(); if (bgra > 1 || right > 1 || rle > 1 || !n || n > 65536) throw new Error('not a Qubicle file'); const s = new Space(); let parts = 0;
  const flip = (v: number) => (v >>> 24) === 0 ? 0 : bgra ? rgb(v >> 16 & 255, v >> 8 & 255, v & 255) : rgb(v & 255, v >> 8 & 255, v >> 16 & 255);
  for (let i = 0; i < n; i++) {
    r.skip(r.u8()); const w = r.u32(), h = r.u32(), d = r.u32(), X = r.i32(), Y = r.i32(), Z = r.i32(); if (!w || !h || !d) continue; const all = fits(w, h, d); parts++;
    const put = (x: number, y: number, z: number, v: number) => { const c = flip(v); if (c) s.set(X + x, Y + y, right ? -Z - z : Z + z, c); };
    if (!rle) { if (all * 4 > r.left) throw new Error('This model is cut short.'); for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(x, y, z, r.u32()); }
    else for (let z = 0; z < d; z++) for (let k = 0; ;) { let v = r.u32(), c = 1; if (v === 6) break; if (v === 2) { c = r.u32(); v = r.u32(); } if (k + c > w * h) throw new Error('This model is damaged.'); if (v >>> 24) for (let e = 0; e < c; e++) put((k + e) % w, (k + e) / w | 0, z, v); k += c; }
  }
  return one(s, 'y', { Parts: parts > 1 ? parts : undefined });
}

const column = (z: Bytes, w: number, h: number, d: number, put: (x: number, y: number, z: number, v: number) => void) => { let p = 0; for (let x = 0; x < w; x++) for (let k = 0; k < d; k++) for (let y = 0; y < h; y++, p += 4) { if (p + 4 > z.length) return; if (z[p + 3]) put(x, y, k, rgb(z[p], z[p + 1], z[p + 2])); } };

export async function qbt(b: Bytes): Promise<Opened> {
  const r = new Reader(b); if (r.u32() !== 0x32204251) throw new Error('not a Qubicle file'); r.skip(2 + 12); if (r.str(8) !== 'COLORMAP') throw new Error('not a Qubicle file'); const colours = Array.from({ length: Math.min(r.u32(), 65536) }, () => { const c = rgb(r.u8(), r.u8(), r.u8()); r.skip(1); return c; }); if (r.str(8) !== 'DATATREE') throw new Error('not a Qubicle file');
  const s = new Space(); let parts = 0;
  const matrix = async () => { r.skip(r.u32()); const at = [r.i32(), r.i32(), r.i32()]; r.skip(24); const w = r.u32(), h = r.u32(), d = r.u32(), z = await inflate(r.bytes(r.u32()), 'deflate', fits(w, h, d) * 4); parts++; if (colours.length) for (let i = 0; i + 3 < z.length; i += 4) { const c = colours[z[i]] ?? 0; z[i] = c >> 16; z[i + 1] = c >> 8; z[i + 2] = c; } column(z, w, h, d, (x, y, k, v) => s.set(at[0] + x, at[1] + y, at[2] + k, v)); };
  const node = async (depth: number): Promise<void> => { if (depth > 100) throw new Error('This model is damaged.'); const t = r.u32(), end = r.u32() + r.pos; if (t === 0) await matrix(); else if (t === 1) for (let n = r.u32(); n > 0; n--) await node(depth + 1); else if (t === 2) { await matrix(); } r.seek(end); };
  await node(0); return one(s, 'y', { Parts: parts > 1 ? parts : undefined });
}

export async function qbcl(b: Bytes): Promise<Opened> {
  const r = new Reader(b); if (r.str(4) !== 'QBCL') throw new Error('not a Qubicle file'); r.skip(8); const tw = r.u32(), th = r.u32(); if (tw * th * 4 > r.left) throw new Error('This project is cut short.'); r.skip(tw * th * 4); const words = Array.from({ length: 7 }, () => decodeText(r.bytes(r.u32()))); r.skip(16); const s = new Space(); let parts = 0;
  const matrix = async (on: boolean) => {
    const w = r.u32(), h = r.u32(), d = r.u32(), X = r.i32(), Y = r.i32(), Z = r.i32(); r.skip(12); fits(w, h, d); const q = new Reader(await inflate(r.bytes(r.u32()), 'deflate', w * h * d * 4 + w * d * 2 + 64)); if (!on) return; parts++;
    for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) { let y = 0; for (let n = q.u16(); n > 0; n--) { let v = q.u32(), c = 1; if (v >>> 24 === 2) { c = v & 255; v = q.u32(); n--; } if (v >>> 24) for (let k = 0; k < c && y + k < h; k++) s.set(X + x, Y + y + k, Z + z, rgb(v & 255, v >> 8 & 255, v >> 16 & 255)); y += c; } }
  };
  const node = async (depth: number, on: boolean): Promise<void> => { if (depth > 100) throw new Error('This project is damaged.'); const t = r.u32(); r.skip(4); r.skip(r.u32()); on = !!r.u8() && on; r.skip(2); if (t === 0) return matrix(on); if (t === 1) r.skip(36); else if (t === 2) await matrix(on); else throw new Error('This project is damaged.'); for (let n = r.u32(); n > 0; n--) await node(depth + 1, on); };
  await node(0, true); return one(s, 'y', { Title: words[0].trim() || undefined, Author: words[3].trim() || undefined, Parts: parts > 1 ? parts : undefined });
}

export function qef(b: Bytes): Opened {
  const l = decodeText(b).split(/\r?\n/), nums = (i: number) => (l[i] ?? '').trim().split(/\s+/).map(Number); if (!/^Qubicle Exchange/.test(l[0])) throw new Error('not a Qubicle file'); const n = nums(4)[0], pal: number[] = [], s = new Space(); if (!(n > 0 && n <= l.length)) throw new Error('This model is damaged.');
  for (let i = 0; i < n; i++) { const c = nums(5 + i).map(v => Math.round(Math.min(1, Math.max(0, v || 0)) * 255)); pal.push(rgb(c[0], c[1], c[2])); } for (let i = 5 + n; i < l.length; i++) { const v = nums(i); if (v.length >= 4 && v.every(Number.isFinite)) s.set(v[0], v[1], v[2], pal[v[3]] ?? PLAIN); } return one(s, 'y');
}

export function binvox(b: Bytes): Opened {
  let p = 0, w = 0, h = 0, d = 0; const line = () => { const e = b.indexOf(10, p); if (e < 0 || e - p > 1000) throw new Error('This model is cut short.'); const t = decodeText(b.subarray(p, e)).trim(); p = e + 1; return t; }; if (!line().startsWith('#binvox')) throw new Error('not a binvox model');
  for (let i = 0; i < 200; i++) { const t = line(); if (t.startsWith('dim')) [d, h, w] = t.split(/\s+/).slice(1).map(Number); if (t === 'data') break; } const n = fits(w, h, d), s = new Space(), clay = rgb(196, 198, 204); let filled = 0;
  for (let i = 0; i < n && p + 1 < b.length;) { const v = b[p], c = b[p + 1]; p += 2; if (v) for (let k = i; k < Math.min(n, i + c); k++) { s.set(k / (w * h) | 0, k % h, (k / h | 0) % w, clay); filled++; } i += c; }
  return one(s, 'y', { Size: `${d} × ${h} × ${w}`, Voxels: filled });
}

export function cub(b: Bytes): Opened { const r = new Reader(b), w = r.u32(), h = r.u32(), d = r.u32(), n = fits(w, h, d); if (b.length !== 12 + n * 3) throw new Error('not a Cube World model'); const s = new Space(); for (let z = 0, p = 12; z < d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++, p += 3) if (b[p] || b[p + 1] || b[p + 2]) s.set(x, -y, z, rgb(b[p], b[p + 1], b[p + 2])); return one(s, 'z'); }

export async function goxel(b: Bytes): Promise<Opened> {
  const r = new Reader(b); if (r.str(4) !== 'GOX ') throw new Error('not a Goxel file'); r.skip(4); const blocks: { w: number; h: number; rgba: Uint8Array }[] = [], s = new Space(), mats: { opacity?: number; metal?: number; rough?: number }[] = [{}]; let layers = 0, odd = 0;
  const dict = (end: number) => { const o: Record<string, Bytes> = {}; while (r.pos + 4 <= end) { const n = r.u32(); if (!n || r.pos + n > end) break; const k = r.str(n); o[k] = r.bytes(r.u32()); } return o; }, f32 = (x: Bytes | undefined, i = 0) => x && x.length >= i * 4 + 4 ? new Reader(x, true, i * 4).f32() : undefined;
  while (r.left >= 12) {
    const id = r.str(4), n = r.u32(), end = r.pos + n; if (end > b.length) break;
    if (id === 'BL16') blocks.push(await png(r.bytes(n)));
    else if (id === 'MATE') { const o = dict(end), see = f32(o.color, 3); mats.push({ metal: f32(o.metallic) || undefined, rough: f32(o.roughness), opacity: see !== undefined && see < .99 ? Math.max(.1, see) : undefined }); }
    else if (id === 'LAYR') {
      const at: number[][] = []; for (let k = r.u32(); k > 0; k--) { at.push([r.u32(), r.i32(), r.i32(), r.i32()]); r.skip(4); } const o = dict(end), shown = !o.visible || o.visible[0] !== 0, m = o.material ? new Reader(o.material).i32() : -1; layers++; if (!shown) { r.seek(end + 4); continue; } const plus = PLAIN * Math.max(0, mats.length > 1 && m >= 0 && m + 1 < mats.length ? m + 1 : 0);
      const form = o.shape && decodeText(o.shape), t = o.mat && Array.from({ length: 16 }, (_, k) => f32(o.mat, k) ?? 0);
      if (form && t && !at.length) {
        // A shape is kept as a formula: every cube whose middle falls inside it is filled. Only shapes that are moved and stretched, not turned.
        const c = o.color ?? [255, 255, 255], v = rgb(c[0], c[1], c[2]) + plus, k = [t[0], t[5], t[10]].map(Math.abs), turned = [1, 2, 4, 6, 8, 9].some(q => Math.abs(t[q]) > 1e-3), m = [t[12], t[13], t[14]]; if (turned || k.some(q => !(q > 0 && q < 256))) { odd++; r.seek(end + 4); continue; }
        for (let z = Math.floor(m[2] - k[2]); z <= m[2] + k[2]; z++) for (let y = Math.floor(m[1] - k[1]); y <= m[1] + k[1]; y++) for (let x = Math.floor(m[0] - k[0]); x <= m[0] + k[0]; x++) { const a = (x + .5 - m[0]) / k[0], e = (y + .5 - m[1]) / k[1], u = (z + .5 - m[2]) / k[2]; if (form === 'cube' ? Math.max(Math.abs(a), Math.abs(e), Math.abs(u)) <= 1 : form === 'cylinder' ? a * a + e * e <= 1 && Math.abs(u) <= 1 : form === 'sphere' && a * a + e * e + u * u <= 1) s.set(x, y, z, v); }
      }
      for (const [i, X, Y, Z] of at) { const q = blocks[i]?.rgba; if (!q || q.length < 16384) continue; for (let k = 0; k < 4096; k++) if (q[k * 4 + 3] > 127) s.set(X + (k & 15), Y + (k >> 4 & 15), Z + (k >> 8), rgb(q[k * 4], q[k * 4 + 1], q[k * 4 + 2]) + plus); }
    }
    r.seek(end + 4);
  }
  return show(voxels(s, mats), 'z', { Size: s.empty ? undefined : s.size.join(' × '), Layers: layers > 1 ? layers : undefined, 'Not shown': odd ? `${odd} turned shapes` : undefined });
}

export function sproxel(b: Bytes): Opened {
  const t = decodeText(b), e = t.indexOf('\n'), [w, h, d] = t.slice(0, e).split(',').map(Number); fits(w, h, d); const s = new Space(); let i = 0; const re = /#([\dA-Fa-f]{6})([\dA-Fa-f]{2})/g; re.lastIndex = e; for (let m; (m = re.exec(t)) && i < w * h * d; i++) if (m[2] !== '00') s.set(i % w, h - 1 - (i / (w * d) | 0), (i / w | 0) % d, PLAIN | parseInt(m[1], 16)); if (!i) throw new Error('not a Sproxel model'); return one(s, 'y');
}

export function chronovox(b: Bytes): Opened {
  const r = new Reader(b), nvm = r.str(4) === '.NVM', ver = r.u32(); r.skip(4); const n = r.u32(), wide = nvm || ver >= 4; if (!n || n > 10000 || ver > 9) throw new Error('not a Chronovox model'); const word = () => r.text(wide ? r.u32() : r.u8()), meshes: Mesh[] = [];
  for (let i = 0; i < n; i++) { const name = word(); if (ver > 1) word(); const k = ver >= 4 ? 10 : 2, at = [r.i16() / k, r.i16() / k, r.i16() / k], w = r.u16(), h = r.u16(), d = r.u16(), all = fits(w, h, d), s = new Space(); for (let p = 0; p < all;) { const c = r.u8(), v = rgb(r.u8(), r.u8(), r.u8()), a = r.u8(); if (!c) throw new Error('This model is damaged.'); if (a) for (let e = p; e < Math.min(all, p + c); e++) s.set(e / (h * d) | 0, (e / d | 0) % h, e % d, v); p += c; } meshes.push(...voxels(s, [{}], { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...at, 1], name })); }
  return show(meshes, 'y', { Parts: n > 1 ? n : undefined });
}
export { Zip };
