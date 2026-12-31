// Gaussian splats: a photographed place as a million soft, coloured, stretched blobs. Each reader hands them over one at a time; draw() turns them into points.
import { inflate, Reader, Zip } from '../../core/bytes.ts';
import type { Bytes, Input, Mesh, Opened } from '../../core/types.ts';
import { near } from './cloud.ts';
import { webp } from './webp.ts';

/** Fills o with x y z, three radii, a rotation (w x y z), r g b and opacity. */
interface Splats { n: number; get(i: number, o: Float64Array): void; up?: boolean }   // up: y already points up, otherwise down as cameras have it
const C0 = .28209479177387814, sig = (x: number) => 1 / (1 + Math.exp(-x)), lerp = (a: number, b: number, t: number) => a + (b - a) * t, mad = () => new Error('This file is damaged.');
/** The three smaller parts of a rotation are kept, the largest follows from them. */
const rest = (o: Float64Array, big: number, a: number, b: number, c: number) => { const m = Math.sqrt(Math.max(0, 1 - a * a - b * b - c * c)), q = [a, b, c]; for (let k = 0, j = 0; k < 4; k++) o[6 + k] = k === big ? m : q[j++]; };

const POINTS = 3.2e6;
// A blob is drawn as one dot when it is round and small, and as a handful strewn over it when it is large, long or faint.
function draw(s: Splats): Opened {
  const near = strew(s, true), all = near.cut ? strew(s, false) : null; return { ...near.o, also: all ? [{ name: 'With surroundings', view: all.o.view }] : undefined };
}
function strew(s: Splats, close: boolean): { o: Opened; cut: boolean } {
  if (!(s.n > 0)) throw new Error('This file holds no points.'); const step = Math.max(1, Math.ceil(s.n / 4e6)), o = new Float64Array(14), n = Math.ceil(s.n / step), taste: number[] = [], places: number[][] = [[], [], []];
  for (let i = 0; i < s.n; i += Math.max(1, Math.floor(s.n / 30000))) { s.get(i, o); if (o[13] < .1 || !Number.isFinite(o[0] + o[1] + o[2] + o[3] + o[4] + o[5])) continue; taste.push([o[3], o[4], o[5]].sort((a, b) => a - b)[1]); for (let k = 0; k < 3; k++) places[k].push(o[k]); } if (!taste.length) throw mad(); taste.sort((a, b) => a - b);
  const mid = places.map(p => [...p].sort((a, b) => a - b)[p.length >> 1]), away = places[0].map((_, i) => Math.hypot(...places.map((p, k) => p[i] - mid[k]))).sort((a, b) => a - b), part = (f: number) => away[Math.floor((away.length - 1) * f)];
  // A scene filmed outdoors ends in a sphere of sky that would hide everything, so what was in focus comes first.
  const cut = part(.985) > 14 * part(.25), reach = close && cut ? 5.5 * part(.25) : Infinity; places.forEach(p => p.sort((a, b) => a - b)); const wide = close && cut ? reach * 2 : Math.max(1e-9, ...places.map(p => p[p.length * .95 | 0] - p[p.length * .05 | 0])), typical = Math.max(taste[taste.length >> 1], wide * 2e-4), fine = typical * 1.5, unit = Math.min(1, .45 / (fine * 12)), K = 12, bins: { p: number[]; c: number[] }[] = Array.from({ length: K }, () => ({ p: [], c: [] }));
  const flip = s.up ? 1 : -1; let seed = 1, made = 0, thin = 1; const rnd = () => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x6d2b79f5 | 0; return ((seed ^ seed >>> 13) >>> 0) / 4294967296; };
  const count = (a: number, big: number, middle: number) => { const area = big * middle / (fine * fine), many = area > 1.6 ? Math.min(90, area * 1.5) : Math.min(8, big / Math.max(middle, fine * .35)); return Math.max(1, many * Math.min(1, a * 1.15)); };
  // Crumbs: what floats alone, far from anything the cameras agreed on.
  const G = 28, cells = new Uint32Array(G ** 3), cell = () => { let k = 0; for (let j = 0; j < 3; j++) { const q = Math.floor((o[j] - mid[j] + reach) / reach / 2 * G); if (q < 0 || q >= G) return -1; k = k * G + q; } return k; }; if (reach < Infinity) for (let i = 0; i < s.n; i += step) { s.get(i, o); if (o[13] > .3) { const k = cell(); if (k >= 0) cells[k]++; } } const crowd = Math.max(3, n * 7e-6);
  const inside = () => reach === Infinity || Math.hypot(o[0] - mid[0], o[1] - mid[1], o[2] - mid[2]) < reach && cells[cell()] >= crowd; let want = 0, looked = 0; for (let i = 0; i < s.n; i += Math.max(1, Math.floor(s.n / 30000))) { s.get(i, o); looked++; if (o[13] >= .08 && inside()) { const q = [o[3], o[4], o[5]].sort((a, b) => b - a); want += count(o[13], q[0], q[1]); } } want *= n / looked; if (want > POINTS) thin = POINTS / want;
  for (let i = 0; i < s.n; i += step) {
    s.get(i, o); const a = o[13]; if (a < .08 || !inside() || !Number.isFinite(o[0] + o[1] + o[2] + o[3] + o[4] + o[5])) continue; if (a < .5 && rnd() > a * 2) continue; const [w, x, y, z] = [o[6], o[7], o[8], o[9]], l = w * w + x * x + y * y + z * z; if (!(l > 0)) continue; const k = 2 / l;
    const ax = [[1 - k * (y * y + z * z), k * (x * y + w * z), k * (x * z - w * y)], [k * (x * y - w * z), 1 - k * (x * x + z * z), k * (y * z + w * x)], [k * (x * z + w * y), k * (y * z - w * x), 1 - k * (x * x + y * y)]], r = [o[3], o[4], o[5]], big = r[0] >= r[1] && r[0] >= r[2] ? 0 : r[1] >= r[2] ? 1 : 2, second = big === 0 ? r[1] >= r[2] ? 1 : 2 : big === 1 ? r[0] >= r[2] ? 0 : 2 : r[0] >= r[1] ? 0 : 1, R = r[big], S = r[second]; if (!(R < wide * (reach === Infinity ? 3 : .12))) continue;
    const m = count(a, R, S) * thin, dots = Math.floor(m) + (rnd() < m % 1 ? 1 : 0); if (!dots) continue; const each = Math.min(fine * 12, Math.max(fine * .3, dots === 1 ? 2.4 * Math.sqrt(R * S) : Math.min(2.7 * Math.sqrt(R * S / Math.min(dots, 6)), Math.max(2.6 * S, fine * .6)))) * Math.min(1.25, 1 / Math.sqrt(Math.max(thin, .5))), bin = bins[Math.min(K - 1, Math.max(0, Math.round(Math.log2(each / (fine * .3)) * (K - 1) / Math.log2(12 / .3))))], turn = rnd() * 6.2832;
    for (let j = 0; j < dots; j++) { const u = dots === 1 ? 0 : 1.25 * Math.sqrt((j + .5) / dots), t = turn + j * 2.399963, d = u * Math.cos(t) * R, e = u * Math.sin(t) * S; bin.p.push((o[0] + ax[big][0] * d + ax[second][0] * e - mid[0]) * unit, (o[1] + ax[big][1] * d + ax[second][1] * e - mid[1]) * unit * flip, (o[2] + ax[big][2] * d + ax[second][2] * e - mid[2]) * unit * flip); bin.c.push(o[10], o[11], o[12]); }
    if ((made += dots) > POINTS * 1.6) break;
  }
  const meshes = bins.map((b, i): Mesh => ({ mode: 'points', positions: Float32Array.from(b.p), colors: Float32Array.from(b.c, v => Math.min(1, Math.max(0, v))), size: Math.min(.95, fine * .3 * 2 ** (i / (K - 1) * Math.log2(12 / .3)) * unit) })).filter(m => m.positions.length); if (!meshes.length) throw mad();
  return { cut, o: { view: { kind: 'mesh', up: 'y', meshes }, facts: { Splats: s.n.toLocaleString('en-US'), Shown: step > 1 ? `1 in ${step}` : undefined } } };
}

/* The training program's own PLY, and the packed one of PlayCanvas */
interface El { name: string; n: number; at: number; size: number; p: Map<string, [string, number]> }
const SIZE: Record<string, number> = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
function ply(b: Bytes) {
  const s = new TextDecoder('latin1').decode(b.subarray(0, 65536)), e = /end_header\r?\n/.exec(s); if (!s.startsWith('ply') || !e) throw mad(); const f = /format (\w+)/.exec(s)?.[1]; if (f !== 'binary_little_endian' && f !== 'binary_big_endian') throw new Error('Splats written as text cannot be opened yet.'); const le = f[7] === 'l', els: El[] = []; let at = e.index + e[0].length;
  for (const l of s.slice(0, e.index).split(/\r?\n/)) { const w = l.trim().split(/\s+/); if (w[0] === 'element') { const q = els[els.length - 1]; if (q) at += q.n * q.size; els.push({ name: w[1], n: +w[2], at, size: 0, p: new Map() }); } else if (w[0] === 'property') { const q = els[els.length - 1]; if (!q || !(w[1] in SIZE)) throw mad(); q.p.set(w[2], [w[1], q.size]); q.size += SIZE[w[1]]; } }
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), el = (n: string) => els.find(e => e.name === n), get = (e: El, n: string) => { const p = e.p.get(n); if (!p) return null; const [t, o] = p, w = SIZE[t], fl = t[0] === 'f' || t[0] === 'd', un = t[0] === 'u'; return (i: number) => { const q = e.at + i * e.size + o; return fl ? w === 4 ? v.getFloat32(q, le) : v.getFloat64(q, le) : w === 1 ? un ? b[q] : v.getInt8(q) : w === 2 ? un ? v.getUint16(q, le) : v.getInt16(q, le) : un ? v.getUint32(q, le) : v.getInt32(q, le); }; };
  return { el, get, fit: (e: El) => Math.max(0, Math.min(e.n, Math.floor((b.length - e.at) / e.size))) };
}
export function trained(b: Bytes): Opened {
  const { el, get, fit } = ply(b), e = el('vertex'); if (!e) throw mad(); const g = (n: string) => get(e, n), pos = ['x', 'y', 'z'].map(g), sc = [0, 1, 2].map(k => g(`scale_${k}`)), rot = [0, 1, 2, 3].map(k => g(`rot_${k}`)), dc = [0, 1, 2].map(k => g(`f_dc_${k}`)), rgb = ['red', 'green', 'blue'].map(g), op = g('opacity'), lin = g('opacity_linear'); if (pos.some(p => !p) || !sc[0] || !sc[1] || !dc[0] && !rgb[0]) throw new Error('not splats');
  return draw({ n: fit(e), get(i, o) { for (let k = 0; k < 3; k++) { o[k] = pos[k]!(i); o[3 + k] = sc[k] ? Math.exp(sc[k]!(i)) : 0; o[10 + k] = dc[k] ? .5 + C0 * dc[k]!(i) : rgb[k]!(i) / 255; } for (let k = 0; k < 4; k++) o[6 + k] = rot[k]?.(i) ?? (k ? 0 : 1); o[13] = lin ? lin(i) : op ? sig(op(i)) : 1; } });
}
export function packedPly(b: Bytes): Opened {
  const { el, get, fit } = ply(b), e = el('vertex'), q = el('chunk'); if (!e || !q || fit(q) < q.n) throw mad(); const u = (n: string) => { const f = get(e, `packed_${n}`); if (!f) throw mad(); return f; }, P = u('position'), R = u('rotation'), S = u('scale'), C = u('color'), names = ['x', 'y', 'z', 'scale_x', 'scale_y', 'scale_z', 'r', 'g', 'b'], lo = names.map(n => get(q, `min_${n}`)), hi = names.map(n => get(q, `max_${n}`)); if (!lo[0] || !lo[3]) throw mad();
  const three = (v: number, k: number) => k === 0 ? (v >>> 21) / 2047 : k === 1 ? (v >>> 11 & 1023) / 1023 : (v & 2047) / 2047, ten = (v: number) => ((v & 1023) / 1023 - .5) * Math.SQRT2;
  return draw({ n: Math.min(fit(e), q.n * 256), get(i, o) { const c = i >> 8, p = P(i), s = S(i), r = R(i), k = C(i); for (let j = 0; j < 3; j++) { o[j] = lerp(lo[j]!(c), hi[j]!(c), three(p, j)); o[3 + j] = Math.exp(lerp(lo[3 + j]!(c), hi[3 + j]!(c), three(s, j))); const t = (k >>> 24 - j * 8 & 255) / 255; o[10 + j] = lo[6 + j] ? lerp(lo[6 + j]!(c), hi[6 + j]!(c), t) : t; } rest(o, r >>> 30, ten(r >>> 20), ten(r >>> 10), ten(r)); o[13] = (k & 255) / 255; } });
}

/** 32 bytes a blob and no header at all, so the rotations are checked to be rotations. */
export function splat(b: Bytes): Opened {
  const n = Math.floor(b.length / 32), v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (n < 1) throw mad(); let good = 0, seen = 0; for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 2000))) { const p = i * 32; seen++; const q = Math.hypot(...[28, 29, 30, 31].map(k => (b[p + k] - 128) / 128)); if (Math.abs(q - 1) < .04 && [12, 16, 20].every(k => { const s = v.getFloat32(p + k, true); return s >= 0 && s < 1e4; }) && [0, 4, 8].every(k => Math.abs(v.getFloat32(p + k, true)) < 1e6)) good++; } if (good < seen * .9) throw new Error('not splats');
  return draw({ n, get(i, o) { const p = i * 32; for (let k = 0; k < 3; k++) { o[k] = v.getFloat32(p + k * 4, true); o[3 + k] = v.getFloat32(p + 12 + k * 4, true); o[10 + k] = b[p + 24 + k] / 255; } for (let k = 0; k < 4; k++) o[6 + k] = (b[p + 28 + k] - 128) / 128; o[13] = b[p + 27] / 255; } });
}

export function ksplat(b: Bytes): Opened {
  const r = new Reader(b), v = r.v; if (b[0] !== 0 || b[1] < 1) throw mad(); const sections = r.seek(4).u32(), level = r.seek(20).u16(); if (level > 2 || sections < 1 || 4096 + sections * 1024 > b.length) throw mad(); const W = level ? 2 : 4, base = level ? 24 : 44, sh = [0, 9, 24], half = new Reader(b), f16 = (p: number) => half.seek(p).f16(), num = level ? f16 : (p: number) => v.getFloat32(p, true);
  const parts: { from: number; n: number; at: number; size: number; boxes: number; per: number; full: number; ends: number[]; by: number; range: number }[] = []; let at = 4096 + sections * 1024, from = 0;
  for (let i = 0; i < sections; i++) {
    const h = 4096 + i * 1024, u = (k: number) => v.getUint32(h + k * 4, true), have = u(0), most = u(1), per = u(2), count = u(3), block = v.getFloat32(h + 16, true), store = v.getUint16(h + 20, true), range = u(6) || (level ? 32767 : 1), full = u(8), partly = u(9), size = base + (sh[v.getUint16(h + 40, true)] ?? 0) * (level === 2 ? 1 : W), boxes = at + partly * 4, data = boxes + store * count; if (partly > most || data > b.length) throw mad();
    const ends: number[] = []; let e = full * per; for (let k = 0; k < partly; k++) ends.push(e += v.getUint32(at + k * 4, true)); const n = Math.min(have || most, Math.floor((b.length - data) / size)); parts.push({ from, n, at: data, size, boxes, per, full, ends, by: block / 2 / range, range }); from += n; at = data + size * most;
  }
  return draw({ n: from, get(i, o) {
    const s = parts.length === 1 ? parts[0] : parts.find(p => i < p.from + p.n)!, j = i - s.from, p = s.at + j * s.size; if (level) { let q = Math.floor(j / s.per); if (q >= s.full) { let a = 0, z = s.ends.length - 1; while (a < z) { const m = a + z >> 1; if (j < s.ends[m]) z = m; else a = m + 1; } q = s.full + a; } for (let k = 0; k < 3; k++) o[k] = (v.getUint16(p + k * 2, true) - s.range) * s.by + v.getFloat32(s.boxes + q * 12 + k * 4, true); } else for (let k = 0; k < 3; k++) o[k] = num(p + k * 4);
    for (let k = 0; k < 3; k++) o[3 + k] = num(p + (3 + k) * W); for (let k = 0; k < 4; k++) o[6 + k] = num(p + (6 + k) * W); const c = p + 10 * W; for (let k = 0; k < 3; k++) o[10 + k] = b[c + k] / 255; o[13] = b[c + 3] / 255;
  } });
}

export async function spz(b: Bytes): Promise<Opened> {
  let n: number, frac: number, version: number, part: Bytes[];
  if (b[0] === 0x1f) { const d = await inflate(b, 'gzip', 1.5e9), r = new Reader(d); if (r.u32() !== 0x5053474e) throw new Error('not splats'); version = r.u32(); n = r.u32(); const deg = r.u8(); frac = r.u8(); r.skip(2); const rot = version >= 3 ? 4 : 3, wide = version === 1 ? 6 : 9; if (version < 1 || version > 3 || deg > 4 || n * (wide + 7 + rot) > r.left) throw new Error('This file is cut short.'); part = [r.bytes(n * wide), r.bytes(n), r.bytes(n * 3), r.bytes(n * 3), r.bytes(n * rot)]; }
  else { const r = new Reader(b, true, 4); version = r.u32(); n = r.u32(); r.skip(1); frac = r.u8(); r.skip(1); const streams = r.u8(), toc = r.u32(); if (version !== 4 || streams < 5) throw new Error('This file is newer than this app knows.'); const { decompress } = await import('fzstd'), need = [9, 1, 3, 3, 4]; let at = toc + streams * 16; part = need.map((w, i) => { r.seek(toc + i * 16); const z = r.u64(), full = r.u64(); if (full !== n * w || z > b.length || full > b.length * 1000) throw mad(); const d = decompress(new Reader(b, true, at).bytes(z) as Uint8Array<ArrayBuffer>, new Uint8Array(full)); at += z; return d; }); }
  const [P, A, C, S, R] = part, unit = 2 ** -frac, h = new Reader(P); return draw({ n, up: true, get(i, o) {
    for (let k = 0; k < 3; k++) { if (version === 1) o[k] = h.seek(i * 6 + k * 2).f16(); else { const p = i * 9 + k * 3; o[k] = ((P[p] | P[p + 1] << 8 | P[p + 2] << 16) << 8 >> 8) * unit; } o[3 + k] = Math.exp(S[i * 3 + k] / 16 - 10); o[10 + k] = .5 + C0 * (C[i * 3 + k] / 255 - .5) / .15; } o[13] = A[i] / 255;
    if (version < 3) { let s = 0; for (let k = 0; k < 3; k++) { const q = R[i * 3 + k] / 127.5 - 1; o[7 + k] = q; s += q * q; } o[6] = Math.sqrt(Math.max(0, 1 - s)); }
    else { let c = (R[i * 4] | R[i * 4 + 1] << 8 | R[i * 4 + 2] << 16 | R[i * 4 + 3] << 24) >>> 0, s = 0; const big = c >>> 30, q = [0, 0, 0, 0]; for (let k = 3; k >= 0; k--) if (k !== big) { const m = (c & 511) / 511 * Math.SQRT1_2; q[k] = c >>> 9 & 1 ? -m : m; c >>>= 10; s += m * m; } q[big] = Math.sqrt(Math.max(0, 1 - s)); o[6] = q[3]; o[7] = q[0]; o[8] = q[1]; o[9] = q[2]; }
  } });
}

interface Img { files: string[]; codebook?: number[]; mins?: number[]; maxs?: number[]; shape?: number[] }
export async function sog(input: Input): Promise<Opened> {
  const zip = input.bytes[0] === 0x50 ? new Zip(input.bytes) : null, dir = zip ? [...zip.entries.keys()].find(k => /(^|\/)meta\.json$/.test(k))?.replace(/meta\.json$/, '') : '', m = JSON.parse(zip ? await zip.text(`${dir}meta.json`) : new TextDecoder().decode(input.bytes)) as { version?: number; count?: number; means: Img; scales: Img; quats: Img; sh0: Img };
  const pic = async (f: string) => { const b = zip ? await zip.read(dir + f) : await near(input, f); if (!b) throw new Error('The other parts of this scene are not next to it.'); return webp(b); }, [lo, hi, sc, qu, dc] = await Promise.all([m.means.files[0], m.means.files[1], m.scales.files[0], m.quats.files[0], m.sh0.files[0]].map(pic)), L = lo.rgba, H = hi.rgba, S = sc.rgba, Q = qu.rgba, D = dc.rgba, a = m.means.mins!, z = m.means.maxs!, version = m.version ?? 1; if (version > 3) throw new Error('This file is newer than this app knows.');
  const n = Math.min(m.count ?? m.means.shape?.[0] ?? 0, ...[lo, hi, sc, qu, dc].map(p => p.w * p.h)), book = (g: Img, k: number, v: number) => g.codebook ? g.codebook[v] : lerp(g.mins![k], g.maxs![k], v / 255);
  return draw({ n, get(i, o) {
    const p = i * 4; for (let k = 0; k < 3; k++) { const t = lerp(a[k], z[k], (H[p + k] << 8 | L[p + k]) / 65535); o[k] = Math.sign(t) * (Math.exp(Math.abs(t)) - 1); o[3 + k] = Math.exp(book(m.scales, k, S[p + k])); o[10 + k] = .5 + C0 * book(m.sh0, k, D[p + k]); } o[13] = version >= 3 ? (D[p + 3] / 204) ** 2 : m.sh0.codebook ? D[p + 3] / 255 : sig(lerp(m.sh0.mins![3], m.sh0.maxs![3], D[p + 3] / 255));
    if (version >= 3) { const x = (Q[p] - 128) / 127, y = (Q[p + 1] - 128) / 127, w = (Q[p + 2] - 128) / 127, r = Math.hypot(x, y, w), t = Math.PI / 2 * r, k = r > 0 ? Math.sin(t) / r : 0; o[6] = Math.cos(t); o[7] = x * k; o[8] = y * k; o[9] = w * k; } else { const c = (v: number) => (v / 255 - .5) * Math.SQRT2; rest(o, Q[p + 3] - 252 & 3, c(Q[p]), c(Q[p + 1]), c(Q[p + 2])); }
  } });
}
