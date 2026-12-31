// Brain surfaces: a skin of triangles, and the values or regions painted on it.
import { decodeText, inflate, Reader, Xml } from '../../core/bytes.ts';
import type { Bytes, Input, Mesh, Opened } from '../../core/types.ts';
import { nums, unzip, type Facts, type Kind, type Nums } from './kit.ts';

type RGB = [number, number, number];
interface Skin { p: Float32Array; t: Uint32Array; c?: Float32Array }
const HOT: RGB[] = [[.27, .16, .42], [.56, .17, .42], [.86, .32, .28], [.98, .62, .24], [.99, .92, .62]], ramp = (t: number): RGB => { const x = Math.max(0, Math.min(.9999, t)) * 4, i = Math.floor(x), k = x - i; return HOT[i].map((v, j) => v + (HOT[i + 1][j] - v) * k) as RGB; };
const spread = (v: ArrayLike<number>) => { const s = Float32Array.from({ length: Math.min(v.length, 50000) }, (_, i) => v[Math.floor(i * v.length / Math.min(v.length, 50000))]).filter(Number.isFinite).sort(); return s.length ? [s[Math.floor(s.length * .02)], s[Math.floor((s.length - 1) * .98)], s[0], s[s.length - 1]] : [0, 1, 0, 1]; };
/** Folds in two greys, as the brain mappers draw them: valleys dark, ridges light. */
const folds = (v: ArrayLike<number>) => { const c = new Float32Array(v.length * 3), [lo, hi] = spread(v), s = Math.max(Math.abs(lo), Math.abs(hi)) * .25 || 1; for (let i = 0; i < v.length; i++) { const k = .5 - .5 * Math.tanh(v[i] / s); c.fill(.4 + .4 * k, i * 3, i * 3 + 3); } return c; };
const heat = (v: ArrayLike<number>) => { const c = new Float32Array(v.length * 3), [lo, hi, , top] = spread(v), a = hi > lo ? lo : 0, b = hi > lo ? hi : top || 1; for (let i = 0; i < v.length; i++) c.set(v[i] === 0 || !Number.isFinite(v[i]) ? [.72, .72, .73] : ramp((v[i] - a) / (b - a)), i * 3); return c; };
/** Whole numbers with few different values are regions: each gets its own colour. */
const regions = (v: ArrayLike<number>) => { const seen = new Set<number>(); for (let i = 0; i < v.length; i++) { if (!Number.isInteger(v[i])) return null; seen.add(v[i]); if (seen.size > 400) return null; } if (seen.size < 3) return null; const all = [...seen].filter(x => x > 0).sort((a, b) => a - b), of = new Map(all.map((x, i): [number, RGB] => { const h = i * .618034 % 1 * 6, s = [.62, .45, .7][i % 3], l = [.8, .9, .66][(i >> 1) % 3], f = (k: number) => { const q = (k + h) % 6; return l - l * s * Math.max(0, Math.min(q, 4 - q, 1)); }; return [x, [f(5), f(3), f(1)]]; })), c = new Float32Array(v.length * 3); for (let i = 0; i < v.length; i++) c.set(of.get(v[i]) ?? [.72, .72, .73], i * 3); return c; };
const paint = (name: string, v: ArrayLike<number>) => regions(v) ?? (/curv|sulc/i.test(name) || !/thick|area|volume|func|myelin/i.test(name) && spread(v)[0] < 0 ? folds(v) : heat(v));

function mesh(s: Skin, facts: Facts = {}): Opened {
  const n = s.p.length / 3, T = s.t.length; if (!n || !T) throw new Error('no surface inside'); for (let i = 0; i < T; i++) if (s.t[i] >= n) throw new Error('its triangles point outside the file'); const p = s.p, N = new Float32Array(p.length);
  for (let i = 0; i < T; i += 3) { const a = s.t[i] * 3, b = s.t[i + 1] * 3, c = s.t[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const k of [a, b, c]) { N[k] += x; N[k + 1] += y; N[k + 2] += z; } }
  let inside = 0; for (let i = 0; i < T; i += 3) { const a = s.t[i] * 3, b = s.t[i + 1] * 3, c = s.t[i + 2] * 3, o = [p[0], p[1], p[2]], q = (k: number, j: number) => p[k + j] - o[j]; inside += q(a, 0) * (q(b, 1) * q(c, 2) - q(b, 2) * q(c, 1)) + q(a, 1) * (q(b, 2) * q(c, 0) - q(b, 0) * q(c, 2)) + q(a, 2) * (q(b, 0) * q(c, 1) - q(b, 1) * q(c, 0)); }
  if (inside < 0) { for (let i = 0; i < N.length; i++) N[i] = -N[i]; for (let i = 0; i < T; i += 3) { const k = s.t[i]; s.t[i] = s.t[i + 1]; s.t[i + 1] = k; } }   // some programs list corners the other way round
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  const m: Mesh = { positions: p, indices: s.t, normals: N, colors: s.c, rough: .75 }; if (!s.c) m.color = [.83, .76, .72]; return { view: { kind: 'mesh', meshes: [m], up: 'z' }, facts: { Points: n, Triangles: T / 3, ...facts } };
}
/** Right, front, up to left, back, up, so that the face looks at you. */
const turn = (p: Float32Array) => { for (let i = 0; i < p.length; i += 3) { p[i] = -p[i]; p[i + 1] = -p[i + 1]; } return p; };

/* FreeSurfer */
function fs(b: Bytes): Skin {
  const r = new Reader(b, false), m = r.u24(); if (m === 0xfffffe) { const z = b.indexOf(10, 3); r.seek(z + 1); if (b[r.pos] === 10) r.skip(1); const n = r.u32(), t = r.u32(); return { p: turn(Float32Array.from(nums(b, r.pos, 'f32', n * 3, false))), t: Uint32Array.from(nums(b, r.pos + n * 12, 'i32', t * 3, false)) }; }
  if (m !== 0xffffff && m !== 0xfffffd) throw new Error('not a brain surface'); const n = r.u24(), q = r.u24(), wide = m === 0xfffffd, at = r.pos, p = Float32Array.from(nums(b, at, wide ? 'f32' : 'i16', n * 3, false)); if (!wide) for (let i = 0; i < p.length; i++) p[i] /= 100; r.seek(at + n * (wide ? 12 : 6)); if (r.left < q * 12) throw new Error('the file is cut short'); const t = new Uint32Array(q * 6); for (let i = 0; i < q; i++) { const [a, c, d, e] = [r.u24(), r.u24(), r.u24(), r.u24()]; t.set([a, c, d, a, d, e], i * 6); } return { p: turn(p), t };
}
const morph = (b: Bytes): Float32Array => { const r = new Reader(b, false); if (r.u24() === 0xffffff) { const n = r.u32(); r.skip(4); const k = r.u32(); if (k !== 1) throw new Error('not one value per point'); return Float32Array.from(nums(b, r.pos, 'f32', n, false)); } r.seek(0); const n = r.u24(); r.skip(3); return Float32Array.from(nums(b, r.pos, 'i16', n, false), v => v / 100); };
interface Region { name: string; c: RGB; n: number }
function annot(b: Bytes): { at: Int32Array; regions: Map<number, Region> } {
  const r = new Reader(b, false), n = r.u32(), v = nums(b, 4, 'i32', n * 2, false), at = new Int32Array(n), regions = new Map<number, Region>(); for (let i = 0; i < n; i++) if (v[i * 2] >= 0 && v[i * 2] < n) at[v[i * 2]] = v[i * 2 + 1]; r.seek(4 + n * 8);
  if (r.left > 8 && r.i32() === 1) { let k = r.i32(); const v2 = k < 0; if (v2) r.i32(); r.skip(r.i32()); if (v2) k = r.i32(); for (let i = 0; i < k && i < 1e5; i++) { if (v2) r.i32(); const name = r.text(r.i32()), c = [r.i32(), r.i32(), r.i32()]; r.skip(4); regions.set(c[0] | c[1] << 8 | c[2] << 16, { name, c: c.map(x => x / 255) as RGB, n: 0 }); } } for (const l of at) { const g = regions.get(l); if (g) g.n++; } return { at, regions };
}
async function near(input: Input, n: number): Promise<Skin | null> {
  const side = /^(lh|rh)\b/i.exec(input.name)?.[1]; if (!side) return null; for (const k of ['inflated', 'pial', 'white', 'midthickness', 'smoothwm', 'orig', 'sphere']) { const b = await input.sibling(`${side}.${k}`); if (b) try { const s = fs(b); if (s.p.length === n * 3) return s; } catch { /* try the next */ } } return null;
}
/** Values without a surface of their own: drawn on the one beside them, or as how they spread. */
export async function overlay(input: Input, v: Float32Array): Promise<Opened> {
  const s = await near(input, v.length); if (s) return mesh({ ...s, c: paint(input.name, v) }); const [lo, hi, min, max] = spread(v), a = min < lo - (hi - lo) ? lo : min, b = max > hi + (hi - lo) ? hi : max; if (!(b > a)) throw new Error('every value in it is the same'); const N = 80, x = Float64Array.from({ length: N }, (_, i) => a + (i + .5) * (b - a) / N), y = new Float64Array(N); for (const q of v) { const i = Math.floor((q - a) / (b - a) * N); if (i >= 0 && i < N) y[i]++; }
  return { view: { kind: 'chart', series: [{ x, y }], bars: true, x: 'Value', y: 'Points' }, facts: { Points: v.length, Shown: 'how the values spread; the brain surface they belong to is in another file' } };
}
const table = (g: Region[], n: number): Opened => ({ view: { kind: 'table', sheets: [{ name: 'Regions', header: true, rows: [['Region', 'Points', 'Share'], ...g.filter(x => x.n).sort((a, b) => b.n - a.n).map(x => [x.name, x.n, `${(x.n / n * 100).toFixed(1)} %`])] }] }, facts: { Points: n, Shown: 'the regions; the brain surface they belong to is in another file' } });

/* GIFTI */
const GT: Record<string, Kind> = { NIFTI_TYPE_UINT8: 'u8', NIFTI_TYPE_INT32: 'i32', NIFTI_TYPE_FLOAT32: 'f32', NIFTI_TYPE_INT16: 'i16', NIFTI_TYPE_UINT16: 'u16', NIFTI_TYPE_UINT32: 'u32', NIFTI_TYPE_INT8: 'i8', NIFTI_TYPE_FLOAT64: 'f64' };
const un64 = (s: string) => { let t = ''; try { t = atob(s.replace(/\s+/g, '')); } catch { throw new Error('its numbers are damaged'); } const o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; };
async function gifti(input: Input): Promise<Opened> {
  // The numbers are lifted out first: megabytes of them would only slow the reading of the tags
  const data: string[] = [], text = decodeText(await unzip(input.bytes)), bits: string[] = []; for (let p = 0; ;) { const a = text.indexOf('<Data>', p), e = a < 0 ? -1 : text.indexOf('</Data>', a); if (e < 0) { bits.push(text.slice(p, a < 0 ? undefined : a)); break; } bits.push(text.slice(p, a + 6), String(data.push(text.slice(a + 6, e)) - 1)); p = e; } const x = Xml.parse(bits.join('')).find('GIFTI'); if (!x) throw new Error('not a brain surface'); const arr: { intent: string; a: Nums; d: number[] }[] = [];
  for (const e of x.of('DataArray')) {
    const A = e.attr, d = Array.from({ length: Math.min(6, +A.Dimensionality || 1) }, (_, i) => +A[`Dim${i}`]), kind = GT[A.DataType], n = d.reduce((p, q) => p * q, 1), le = !/big/i.test(A.Endian ?? ''), t = data[+(e.one('Data')?.text || NaN)] ?? ''; if (!kind || !(n >= 0) || n > 3e8) throw new Error('damaged'); let a: Nums;
    if (A.Encoding === 'ASCII') { a = Float64Array.from(t.trim().split(/\s+/).slice(0, n), Number); if (a.length < n) throw new Error('the file is cut short'); } else if (/^External/.test(A.Encoding)) { const f = await input.sibling(A.ExternalFileName ?? ''); if (!f) throw new Error(`${A.ExternalFileName} is not here`); a = nums(f, +A.ExternalFileOffset || 0, kind, n, le); } else { let b: Bytes = un64(t); if (/GZ/i.test(A.Encoding)) b = await inflate(b, b[0] === 0x1f ? 'gzip' : 'deflate', n * 8 + 1024); a = nums(b, 0, kind, n, le); }
    if (d.length === 2 && A.ArrayIndexingOrder === 'ColumnMajorOrder' && d[1] > 1) { const o = new Float64Array(n); for (let i = 0; i < d[0]; i++) for (let j = 0; j < d[1]; j++) o[i * d[1] + j] = a[j * d[0] + i]; a = o; } arr.push({ intent: A.Intent ?? '', a, d });
  }
  const labels = new Map<number, Region>(); for (const l of x.one('LabelTable')?.of('Label') ?? []) labels.set(+(l.attr.Key ?? l.attr.Index), { name: l.text.trim(), c: [+l.attr.Red, +l.attr.Green, +l.attr.Blue].map(v => Number.isFinite(v) ? v : .7) as RGB, n: 0 });
  const get = (k: string) => arr.find(a => a.intent.endsWith(k)), P = get('_POINTSET'), T = get('_TRIANGLE'), lab = arr.find(a => /_LABEL$/.test(a.intent)), val = arr.find(a => a !== P && a !== T && a !== lab && !/_(TRIANGLE|POINTSET|LABEL|VECTOR|NODE_INDEX)$/.test(a.intent)), meta = new Map(x.all('MD').map(m => [m.one('Name')?.text.trim(), m.one('Value')?.text.trim()])), about = [meta.get('AnatomicalStructurePrimary'), meta.get('GeometricType')].filter(Boolean).join(', ').replace(/([a-z])([A-Z])/g, '$1 $2'); 
  if (lab) for (const v of lab.a) { const g = labels.get(v); if (g) g.n++; } if (P && T) { const n = P.a.length / 3; let c: Float32Array | undefined; if (lab?.a.length === n) { c = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.set(labels.get(lab.a[i])?.c ?? [.7, .7, .7], i * 3); } else if (val && val.a.length >= n) c = paint(input.name, val.a.subarray(0, n)); return mesh({ p: turn(Float32Array.from(P.a)), t: Uint32Array.from(T.a), c }, { Shows: about || undefined }); }
  if (lab && labels.size) { const s = await near(input, lab.a.length); if (s) { const c = new Float32Array(s.p.length); for (let i = 0; i < lab.a.length; i++) c.set(labels.get(lab.a[i])?.c ?? [.7, .7, .7], i * 3); return mesh({ ...s, c }); } return table([...labels.values()], lab.a.length); } const v = val ?? lab; if (!v) throw new Error('no surface inside'); return overlay(input, Float32Array.from(v.a.subarray(0, v.d[0])));
}

/* Surf Ice and BrainVoyager */
async function mz3(b0: Bytes): Promise<Opened> {
  const b = await unzip(b0), r = new Reader(b); if (r.u16() !== 0x5a4d) throw new Error('not a brain surface'); const f = r.u16(), nf = r.u32(), nv = r.u32(); r.seek(16 + r.u32()); if (f > 127 || !nv) throw new Error('not a brain surface'); const t = f & 1 ? Uint32Array.from(nums(b, r.pos, 'u32', nf * 3)) : null; if (t) r.skip(nf * 12); const p = f & 2 ? turn(Float32Array.from(nums(b, r.pos, 'f32', nv * 3))) : null; if (p) r.skip(nv * 12);
  let c: Float32Array | undefined; if (f & 4) { const q = b.subarray(r.pos, r.pos + nv * 4); if (q.length < nv * 4) throw new Error('the file is cut short'); c = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) c[i * 3 + k] = q[i * 4 + k] / 255; r.skip(nv * 4); } const v = f & 8 ? nums(b, r.pos, 'f32', nv) : f & 16 ? nums(b, r.pos, 'f64', nv) : null; if (t && p) return mesh({ p, t, c: c ?? (v ? paint('', v) : undefined) }); if (v) return overlay({ name: '', ext: '', bytes: b, sibling: async () => null }, Float32Array.from(v)); throw new Error('no surface inside');
}
function srf(b: Bytes): Opened {
  const r = new Reader(b, true, 8), n = r.u32(), nt = r.u32(); r.skip(12); const at = r.pos, X = nums(b, at, 'f32', n), Y = nums(b, at + n * 4, 'f32', n), Z = nums(b, at + n * 8, 'f32', n), p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { p[i * 3] = Z[i]; p[i * 3 + 1] = X[i]; p[i * 3 + 2] = -Y[i]; }
  r.seek(at + n * 24); const out = [r.f32(), r.f32(), r.f32()]; r.skip(4); const deep = [r.f32(), r.f32(), r.f32()]; r.skip(4); const c = new Float32Array(n * 3), ci = nums(b, r.pos, 'u32', n); for (let i = 0; i < n; i++) { const k = ci[i]; c.set(k > 0x3f000000 ? [(k >> 16 & 255) / 255, (k >> 8 & 255) / 255, (k & 255) / 255] : k === 1 ? deep : out, i * 3); } r.skip(n * 4); for (let i = 0; i < n; i++) { const k = r.u32(); if (k > 1000) throw new Error('damaged'); r.skip(k * 4); } const t = Uint32Array.from(nums(b, r.pos, 'i32', nt * 3)); return mesh({ p, t, c });
}

export default async function surface(id: string, input: Input): Promise<Opened> {
  const b = input.bytes; switch (id) {
    case 'gifti': return gifti(input); case 'mz3': return mz3(b); case 'brainvoyager-srf': return srf(await unzip(b)); case 'freesurfer-surface': return mesh(fs(b)); case 'freesurfer-values': return overlay(input, morph(b));
    case 'freesurfer-annot': { const { at, regions } = annot(b), s = await near(input, at.length); if (!s) return table([...regions.values()], at.length); const c = new Float32Array(at.length * 3); for (let i = 0; i < at.length; i++) c.set(regions.get(at[i])?.c ?? [.6, .6, .6], i * 3); const g = [...regions.values()].filter(x => x.n); return { ...mesh({ ...s, c }, { Regions: g.length }), also: [{ name: 'Regions', view: table(g, at.length).view }] }; }
  } throw new Error('unknown kind');
}
