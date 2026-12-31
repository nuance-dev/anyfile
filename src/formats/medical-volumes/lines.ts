// Fibre tracts: thousands of thin paths, coloured by the way they run: red across, green front to back, blue up and down.
import { ascii, Reader, Zip } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { nums, pairs, unzip, type Facts, type Nums } from './kit.ts';
import { mat4 } from './mat4.ts';

/** p: points in millimetres to the right, front and up. at: where each path begins, and one past the last. */
function draw(p: ArrayLike<number>, at: ArrayLike<number>, facts: Facts = {}): Opened {
  const n = at.length - 1; let segs = 0; for (let i = 0; i < n; i++) segs += Math.max(0, at[i + 1] - at[i] - 1); if (n < 1 || !segs) throw new Error('no fibres inside'); const every = Math.max(1, Math.ceil(segs / 1.4e6)); let room = 0; for (let i = 0; i < n; i += every) room += Math.max(0, at[i + 1] - at[i] - 1); const pos = new Float32Array(room * 6), col = new Float32Array(room * 6); let q = 0;
  for (let i = 0; i < n; i += every) for (let k = at[i]; k + 1 < at[i + 1]; k++) { const a = k * 3, b = a + 3; pos[q] = -p[a]; pos[q + 1] = -p[a + 1]; pos[q + 2] = p[a + 2]; pos[q + 3] = -p[b]; pos[q + 4] = -p[b + 1]; pos[q + 5] = p[b + 2]; const x0 = Math.max(k - 1, at[i]) * 3, x1 = Math.min(k + 2, at[i + 1] - 1) * 3, x = Math.abs(p[x1] - p[x0]), y = Math.abs(p[x1 + 1] - p[x0 + 1]), z = Math.abs(p[x1 + 2] - p[x0 + 2]), l = Math.hypot(x, y, z) || 1; for (const o of [0, 3]) { col[q + o] = .12 + .88 * x / l; col[q + o + 1] = .12 + .8 * y / l; col[q + o + 2] = .16 + .84 * z / l; } q += 6; }
  for (let i = 0; i < pos.length; i++) if (!Number.isFinite(pos[i])) throw new Error('its paths are damaged');
  return { view: { kind: 'mesh', up: 'z', meshes: [{ positions: pos, colors: col, mode: 'lines', size: n > 20000 ? .8 : n > 2000 ? 1 : 1.5 }] }, facts: { Fibres: n, Shown: every > 1 ? `one fibre in ${every}` : undefined, ...facts } };
}

function trk(b: Bytes): Opened {
  const r = new Reader(b), le = r.seek(996).i32() === 1000; r.le = le; if (!le && r.seek(996).i32() !== 1000) throw new Error('damaged'); const dim = (r.seek(6), [r.i16(), r.i16(), r.i16()]), vs = [r.f32(), r.f32(), r.f32()].map(v => Math.abs(v) || 1), ns = r.seek(36).i16(), np = r.seek(238).i16(), M = (r.seek(440), Array.from({ length: 16 }, () => r.f32())), order = (r.seek(948).text(4) || 'LPS').toUpperCase(), said = r.seek(988).i32(); if (ns < 0 || np < 0 || ns > 1000 || np > 1000) throw new Error('damaged'); const wide = 3 + ns, at: number[] = [0]; r.seek(1000); let total = 0; const starts: number[] = [];
  while (r.left >= 4) { const n = r.i32(); if (n < 0 || r.left < (n * wide + np) * 4) { if (!starts.length) throw new Error('the file is cut short'); break; } starts.push(r.pos); total += n; at.push(total); r.skip((n * wide + np) * 4); }
  const p = new Float32Array(total * 3); let q = 0; const known = M[15] !== 0 && M.slice(0, 11).some(Boolean), flip = [0, 1, 2].map(i => { const c = [M[i], M[4 + i], M[8 + i]], w = c.reduce((a, v, j) => Math.abs(v) > Math.abs(c[a]) ? j : a, 0), l = c[w] < 0 ? 'LPI'[w] : 'RAS'[w]; return known && order[i] !== l && 'LR|PA|IS'.split('|')[w].includes(order[i] ?? '?'); }), sgn = ['R', 'A', 'S'].map((g, i) => order[i] === g || !'LPI'.includes(order[i]) ? 1 : -1);
  for (let i = 0; i < starts.length; i++) { const n = at[i + 1] - at[i]; r.seek(starts[i]); for (let k = 0; k < n; k++) { let v = [r.f32(), r.f32(), r.f32()]; r.skip(ns * 4); if (known) { v = v.map((x, j) => { const u = x / vs[j] - .5; return flip[j] ? dim[j] - 1 - u : u; }); for (let j = 0; j < 3; j++) p[q++] = M[j * 4] * v[0] + M[j * 4 + 1] * v[1] + M[j * 4 + 2] * v[2] + M[j * 4 + 3]; } else for (let j = 0; j < 3; j++) p[q++] = v[j] * sgn[j]; } }
  return draw(p, at, said > starts.length ? { Missing: `${said - starts.length} fibres are cut off` } : {});
}

function tck(b: Bytes): Opened {
  const t = ascii(b, 0, Math.min(b.length, 1 << 20)), e = /(^|\n)END\s*\n/.exec(t); if (!e) throw new Error('its header has no end'); const f = pairs(t.slice(0, e.index), /:/), type = (f.get('datatype') ?? 'Float32LE').toLowerCase(), wide = type.startsWith('float64') ? 8 : 4, off = +(f.get('file') ?? '').split(/\s+/)[1] || e.index + e[0].length, all = nums(b, off, wide === 8 ? 'f64' : 'f32', Math.floor((b.length - off) / wide / 3) * 3, !type.endsWith('be')), p = new Float32Array(all.length), at = [0]; let q = 0;
  for (let i = 0; i < all.length; i += 3) { const x = all[i]; if (Number.isNaN(x)) { if (q / 3 > at[at.length - 1]) at.push(q / 3); continue; } if (!Number.isFinite(x)) break; p[q++] = x; p[q++] = all[i + 1]; p[q++] = all[i + 2]; } if (q / 3 > at[at.length - 1]) at.push(q / 3); return draw(p, at);
}

const half = (v: Uint16Array) => { const o = new Float32Array(v.length); for (let i = 0; i < v.length; i++) { const h = v[i], e = h >> 10 & 31, f = h & 1023; o[i] = (h >> 15 ? -1 : 1) * (e === 0 ? f * 2 ** -24 : e === 31 ? NaN : (1 + f / 1024) * 2 ** (e - 15)); } return o; };
async function trx(b: Bytes): Promise<Opened> {
  const z = new Zip(b), f = (n: string) => z.list().find(e => new RegExp(`(^|/)${n}`).test(e.path) && !/\/(dp[gsv]|groups)\//.test(`/${e.path}`))?.path, ps = f('positions\\.3\\.'), os = f('offsets\\.'); if (!ps || !os) throw new Error('no fibres inside'); const pt = ps.split('.').pop()!, raw = await z.read(ps), p: Nums = pt === 'float16' ? half(nums(raw, 0, 'u16', raw.length >> 1) as Uint16Array) : nums(raw, 0, pt === 'float64' ? 'f64' : 'f32', Math.floor(raw.length / (pt === 'float64' ? 8 : 4))), ob = await z.read(os), w = os.endsWith('64') ? 8 : 4, off = [...nums(ob, 0, w === 8 ? 'u64' : 'u32', Math.floor(ob.length / w))], total = Math.floor(p.length / 3);
  if (off[off.length - 1] !== total) off.push(total); for (let i = 1; i < off.length; i++) if (off[i] < off[i - 1] || off[i] > total) throw new Error('its paths are damaged'); const g = z.list().filter(e => /(^|\/)groups\/./.test(e.path) && !e.dir).map(e => e.path.split('/').pop()!.split('.')[0]); return draw(p, off, { Bundles: g.length ? g.slice(0, 12).join(', ') + (g.length > 12 ? '…' : '') : undefined });
}

function tt(b: Bytes): Opened {
  const m = mat4(b), t = m.get('track'), M = m.get('trans_to_mni'), vs = m.get('voxel_size') ?? [1, 1, 1]; if (!t) throw new Error('no fibres inside'); const raw = new Uint8Array(t.buffer, t.byteOffset, t.byteLength), r = new Reader(raw), at = [0], starts: number[] = []; let total = 0; while (r.left >= 16) { const n = r.u32(); if (n < 3 || n % 3 || r.left < n + 9) break; starts.push(r.pos); total += n / 3; at.push(total); r.skip(n + 9); }
  const p = new Float32Array(total * 3); let q = 0; for (let i = 0; i < starts.length; i++) { r.seek(starts[i]); const v = [r.i32(), r.i32(), r.i32()]; for (let k = at[i]; k < at[i + 1]; k++) { if (k > at[i]) for (let j = 0; j < 3; j++) v[j] += r.i8(); const [x, y, z] = v.map(c => c / 32); for (let j = 0; j < 3; j++) p[q++] = M && M.length >= 12 ? M[j * 4] * x + M[j * 4 + 1] * y + M[j * 4 + 2] * z + M[j * 4 + 3] : [-x, -y, z][j] * vs[j]; } } return draw(p, at);
}

export default async function lines(id: string, input: Input): Promise<Opened> { const b = await unzip(input.bytes); if (id === 'trk') return trk(b); if (id === 'tck') return tck(b); if (id === 'trx') return trx(b); if (id === 'tt') return tt(b); throw new Error('unknown kind'); }
