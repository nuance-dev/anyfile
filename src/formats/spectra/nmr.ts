import type { Bytes, Input, Opened, View } from '../../core/types.ts';
import { Reader, Zip, decodeText } from '../../core/bytes.ts';
import { cap, chart, contours, f64, facts, need, span, type Facts, type Plot } from './plot.ts';

const PPM = 'Chemical shift (ppm)', TIME = 'Time (s)';
/** Spectrum of a signal over time, as magnitude: its phase is for the chemist to choose. Zero is in the middle. */
export function fourier(re: Float64Array, im: Float64Array) {
  let n = 1024; while (n < re.length && n < 1 << 21) n *= 2; const a = new Float64Array(n), b = new Float64Array(n), m = Math.min(re.length, n); for (let i = 0; i < m; i++) { const w = Math.exp(-3 * i / m); a[i] = re[i] * w; b[i] = (im[i] ?? 0) * w; }
  for (let i = 1, j = 0; i < n; i++) { let k = n >> 1; for (; j & k; k >>= 1) j ^= k; j ^= k; if (i < j) { let t = a[i]; a[i] = a[j]; a[j] = t; t = b[i]; b[i] = b[j]; b[j] = t; } }
  for (let l = 2; l <= n; l *= 2) { const w = -2 * Math.PI / l, c = Math.cos(w), s = Math.sin(w), h = l / 2; for (let i = 0; i < n; i += l) { let x = 1, y = 0; for (let k = i; k < i + h; k++) { const p = a[k + h] * x - b[k + h] * y, q = a[k + h] * y + b[k + h] * x; a[k + h] = a[k] - p; b[k + h] = b[k] - q; a[k] += p; b[k] += q; const t = x * c - y * s; y = x * s + y * c; x = t; } } }
  return f64(n, i => Math.hypot(a[i + n / 2 & n - 1], b[i + n / 2 & n - 1]));
}
/** A signal over time and what is in it. left and right are the ends of the spectrum in ppm (or Hz). up: low frequency comes out first. */
function decay(re: Float64Array, im: Float64Array, sw: number, ends: [number, number] | null, about: Facts, up: boolean): Opened {
  const x = f64(re.length, i => sw ? i / sw : i), also: NonNullable<Opened['also']> = []; if (re.length > 16 && sw) { const y = fourier(re, im); if (up) y.reverse(); const e = ends ?? [sw / 2, -sw / 2], n = y.length; also.push({ name: 'Spectrum', view: chart({ lines: [{ x: f64(n, i => e[0] + (e[1] - e[0]) * i / n), y }], x: ends ? PPM : 'Frequency (Hz)', y: 'Magnitude', flip: true }) }); }
  return { view: chart({ lines: [{ x, y: re }], x: sw ? TIME : 'Point', y: 'Signal' }), facts: about, also };
}

type Par = Map<string, string>;
const params = (b: Bytes | null): Par => { const o: Par = new Map(); if (b) for (const m of decodeText(b).matchAll(/^##\$?([^=\n]+)=[ \t]*([\s\S]*?)(?=^\$\$|^##|$(?![\s\S]))/gm)) o.set(m[1].trim(), m[2].trim().replace(/^<([\s\S]*)>$/, '$1')); return o; }, val = (p: Par, k: string, d = 0) => { const v = parseFloat(p.get(k) ?? ''); return Number.isFinite(v) ? v : d; };
const words = (b: Bytes, big: boolean, dbl: boolean) => { const r = new Reader(b, !big), n = b.length >> (dbl ? 3 : 2); return f64(n, () => dbl ? r.f64() : r.i32()); };
const describe = (a: Par, title = '') => facts({ Title: title.split('\n').find(l => l.trim()), Nucleus: a.get('NUC1'), Field: val(a, 'BF1') ? `${val(a, 'BF1').toFixed(1)} MHz` : '', Solvent: a.get('SOLVENT'), Experiment: a.get('PULPROG'), Scans: val(a, 'NS') || undefined, Date: val(a, 'DATE') > 1e8 ? new Date(val(a, 'DATE') * 1000).toISOString().slice(0, 10) : '' });
const edges = (p: Par): [number, number] => { const o = val(p, 'OFFSET'), w = val(p, 'SW_p') / (val(p, 'SF') || 1); return [o, o - w]; };

function processed1(b: Bytes, p: Par, a: Par): Plot { const y = words(b, val(p, 'BYTORDP') === 1, val(p, 'DTYPP') === 2), k = 2 ** val(p, 'NC_proc'), [l, r] = edges(p), n = y.length, ok = p.has('SF'); return { x: ok ? PPM : 'Point', y: 'Intensity', flip: ok, lines: [{ x: f64(n, i => ok ? l + (r - l) * i / n : i), y: y.map(v => v * k) }], title: a.get('PULPROG') }; }
function processed2(b: Bytes, p: Par, q: Par): View {
  const w = cap(val(p, 'SI'), 65536), h = cap(val(q, 'SI'), 65536), tw = val(p, 'XDIM') || w, th = val(q, 'XDIM') || h, v = words(b, val(p, 'BYTORDP') === 1, val(p, 'DTYPP') === 2); need(w && h && v.length >= w * h, 'This plane is incomplete.'); const z = new Float32Array(w * h); let i = 0;
  for (let Y = 0; Y < h; Y += th) for (let X = 0; X < w; X += tw) for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++, i++) if (X + x < w && Y + y < h) z[(Y + y) * w + X + x] = v[i];
 
  const [xl, xr] = edges(p), [yl, yr] = edges(q); return contours({ z, w, h, x: [xl, xr], y: [yl, yr], xl: `${p.get('AXNUC') ?? ''} ${PPM}`.trim(), yl: `${q.get('AXNUC') ?? ''} ${PPM}`.trim() });
}
function brukerFid(b: Bytes, a: Par, about: Facts): Opened {
  const v = words(b, val(a, 'BYTORDA') === 1, val(a, 'DTYPA') === 2), td = val(a, 'TD') || v.length, m = Math.min(v.length, td) >> 1, sw = val(a, 'SW_h'), sf = val(a, 'BF1'), mid = val(a, 'O1'), re = f64(m, i => v[i * 2]), im = f64(m, i => v[i * 2 + 1]); return decay(re, im, sw, sf && sw ? [(mid + sw / 2) / sf, (mid - sw / 2) / sf] : null, about, true);
}

/** A zipped dataset: folders with acqus in them, spectra in pdata. */
export async function brukerZip(b: Bytes): Promise<Opened> {
  const z = new Zip(b), at = z.list().filter(f => /(^|\/)acqus$/.test(f.path) && !f.path.includes('__MACOSX') && !/(^|\/)\._/.test(f.path)).map(f => f.path.slice(0, -5)).sort((p, q) => p.localeCompare(q, 'en', { numeric: true })), all: { name: string; o: Opened }[] = [], get = async (p: string) => z.has(p) ? z.read(p) : null; need(at.length);
  for (const d of at.slice(0, 24)) {
    const a = params(await get(`${d}acqus`)), name = `${a.get('NUC1') ?? ''} ${a.get('PULPROG') ?? ''}`.trim() || d, sets = z.list().filter(f => f.path.startsWith(`${d}pdata/`) && /\/(1r|2rr)$/.test(f.path)).map(f => f.path).sort(), title = await get(`${d}pdata/1/title`), about = describe(a, title ? decodeText(title) : '');
    try { const s = sets.find(p => p.endsWith('2rr')) ?? sets[0]; if (s) { const dir = s.replace(/[^/]*$/, ''), p = params(await get(`${dir}procs`)), v = await z.read(s); all.push({ name, o: { view: s.endsWith('2rr') ? processed2(v, p, params(await get(`${dir}proc2s`))) : chart(processed1(v, p, a)), facts: about } }); const raw = await get(`${d}fid`); if (raw && at.length === 1) all.push({ name: 'Signal', o: brukerFid(raw, a, about) }); }
      else { const f = z.has(`${d}fid`) ? `${d}fid` : `${d}ser`; if (z.has(f)) all.push({ name, o: brukerFid(await z.read(f), a, about) }); } } catch (e) { if (at.length === 1) throw e; }
  }
  const top = need(all[0]).o; return { ...top, facts: { ...top.facts, Experiments: at.length > 1 ? at.length : undefined }, also: [...(top.also ?? []), ...all.slice(1).map(q => ({ name: q.name.slice(0, 24), view: q.o.view }))].slice(0, 3) };
}
/** One file out of such a folder. Its numbers mean little without the text file beside it. */
export async function brukerFile(input: Input): Promise<Opened> {
  const n = input.name.toLowerCase(), data: Record<string, string[]> = { acqus: ['fid', 'ser'], acqu2s: ['ser'], procs: ['1r', '2rr'], proc2s: ['2rr'] };
  if (data[n]) { for (const name of data[n]) { const bytes = await input.sibling(name); if (bytes) return brukerFile({ ...input, name, bytes }); } return { view: { kind: 'text', text: decodeText(input.bytes) } }; }
  if (n === 'fid' || n === 'ser') { const side = await input.sibling('acqus'); if (!side && await input.sibling('procpar')) return varian(input); const a = params(need(side, 'This is a raw NMR signal. It can only be read next to its acqus file.')); return brukerFid(input.bytes, a, describe(a)); }
  const p = params(need(await input.sibling('procs'), 'This is an NMR spectrum. It can only be read next to its procs file.')); if (n === '2rr') return { view: processed2(input.bytes, p, params(need(await input.sibling('proc2s'), 'This is an NMR plane. It can only be read next to its proc2s file.'))) }; return { view: chart(processed1(input.bytes, p, new Map())), facts: facts({ Nucleus: p.get('AXNUC') }) };
}

/** Varian and Agilent: a header, then blocks of real and imaginary pairs, big end first. procpar beside it knows the rest. */
export async function varian(input: Input): Promise<Opened> {
  if (input.name.toLowerCase() === 'procpar') { const bytes = await input.sibling('fid'); return bytes ? varian({ ...input, name: 'fid', bytes }) : { view: { kind: 'text', text: decodeText(input.bytes) } }; }
  const r = new Reader(input.bytes, false), blocks = r.i32(), traces = r.i32(), np = cap(r.i32(), 1e8), size = r.i32(), tb = r.i32(), bb = r.i32(); r.skip(2); const status = r.u16(), heads = r.i32(); need(blocks > 0 && traces > 0 && np > 0 && tb === np * size && bb >= tb * traces, 'This file is damaged.'); const f = status & 8, one = (block: number) => { r.seek(32 + block * bb + Math.max(1, heads) * 28); const v = f64(np, () => f ? r.f32() : size === 2 ? r.i16() : r.i32()); return { re: f64(np >> 1, i => v[i * 2]), im: f64(np >> 1, i => v[i * 2 + 1]) }; };
  const side = await input.sibling('procpar'), p = new Map<string, string>(); if (side) { const l = decodeText(side).split('\n'); for (let i = 0; i + 1 < l.length; i++) { const m = /^([A-Za-z_]\w*) \d+ \d+ /.exec(l[i]); if (m) p.set(m[1], l[++i].replace(/^\d+ /, '').replace(/^"([^"]*)".*/, '$1').trim()); } } const g = (k: string) => parseFloat(p.get(k) ?? '') || 0;
  const sw = g('sw'), ref = g('reffrq') || g('sfrq'), low = g('rfp') - g('rfl'), a = one(0), n = blocks * traces; return decay(a.re, a.im, sw, sw && ref ? [(low + sw) / ref, low / ref] : null, facts({ Nucleus: p.get('tn'), Field: g('sfrq') ? `${g('sfrq').toFixed(1)} MHz` : '', Solvent: p.get('solvent'), Experiment: p.get('seqfil'), Scans: g('nt') || undefined, Traces: n > 1 ? n : undefined }), false);
}

/** NMRPipe: 512 numbers of header in fixed places. */
export function nmrpipe(b: Bytes): Opened {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = Math.abs(v.getFloat32(8, true) - 2.345) < .01, h = (i: number) => v.getFloat32(i * 4, le), name = (i: number) => new Reader(b, true, i * 4).text(8).trim(), n = cap(h(99), 1e7), dims = h(9), rows = dims < 2 ? 1 : cap(h(219), 1e6), cplx = h(56) === 0 && h(106) !== 1 || h(56) === 0, w = n, step = cplx ? n * 2 : n, turned = h(221) === 1; need(n > 1 && 2048 + n * 4 <= b.length, 'This file is damaged.');
  const X = turned ? { sw: h(229), obs: h(218), org: h(249), ft: h(222), l: name(18) } : { sw: h(100), obs: h(119), org: h(101), ft: h(220), l: name(16) }, Y = turned ? { sw: h(100), obs: h(119), org: h(101), ft: h(220), l: name(16) } : { sw: h(229), obs: h(218), org: h(249), ft: h(222), l: name(18) }, ends = (a: typeof X, m: number): [number, number] => a.obs ? [(a.org + a.sw * (1 - 1 / m)) / a.obs, a.org / a.obs] : [1, m];
  const at = (r: number, i: number) => v.getFloat32(2048 + (r * step + i) * 4, le), about = facts({ Nucleus: X.l, Field: X.obs ? `${X.obs.toFixed(1)} MHz` : '', Size: rows > 1 ? `${n} × ${rows}` : undefined });
  if (rows > 1 && X.ft === 1 && 2048 + step * rows * 4 <= b.length) { const every = Y.ft === 1 ? 1 : 2, m = Math.floor(rows / every); if (Y.ft === 1) { const z = new Float32Array(w * m); for (let y = 0; y < m; y++) for (let x = 0; x < w; x++) z[y * w + x] = at(y, x); return { view: contours({ z, w, h: m, x: ends(X, w), y: ends(Y, m), xl: `${X.l} (ppm)`, yl: `${Y.l} (ppm)` }), facts: about }; } }
  const re = f64(n, i => at(0, i)); if (X.ft === 1) { const [l, r] = ends(X, n); return { view: chart({ lines: [{ x: span(n, l, r), y: re }], x: PPM, y: 'Intensity', flip: true }), facts: about }; } const im = cplx && 2048 + n * 8 <= b.length ? f64(n, i => at(0, n + i)) : new Float64Array(n); return decay(re, im, X.sw, X.obs ? [(X.org + X.sw) / X.obs, X.org / X.obs] : null, about, true);
}

/** JEOL Delta. The header is always big end first; the numbers say for themselves. */
export function jeol(b: Bytes): Opened {
  const r = new Reader(b, false), le = r.seek(8).u8() === 1, nd = r.seek(12).u8(), tf = r.seek(14).u8(), small = tf >> 6 === 1, fmt = tf & 63, axis = [...r.seek(24).bytes(8)], unit = Array.from({ length: 8 }, (_, i) => r.seek(32 + i * 2).u16()), title = new Reader(b, true, 48).text(124), pts = Array.from({ length: 8 }, (_, i) => r.seek(176 + i * 4).u32()), lo = Array.from({ length: 8 }, (_, i) => r.seek(208 + i * 4).u32()), hi = Array.from({ length: 8 }, (_, i) => r.seek(240 + i * 4).u32()), a0 = Array.from({ length: 8 }, (_, i) => r.seek(272 + i * 8).f64()), a1 = Array.from({ length: 8 }, (_, i) => r.seek(336 + i * 8).f64()), start = r.seek(1284).u32(), S = small ? 4 : 8, ppm = (i: number) => (unit[i] & 255) === 26, d = new DataView(b.buffer, b.byteOffset, b.byteLength), get = (i: number) => small ? d.getFloat32(start + i * 4, le) : d.getFloat64(start + i * 8, le);
  const par = new Map<string, string | number>(), ps = r.seek(1212).u32(), pl = r.u32(); if (ps && ps + 16 < b.length) { const q = new Reader(b, le, ps); q.skip(4); q.skip(4); const hiN = q.u32(); q.seek(ps + 16); for (let i = 0; i <= Math.min(hiN, 4000) && q.pos + 64 <= Math.min(b.length, ps + pl); i++) { const p = q.pos, t = q.seek(p + 32).i32(), k = new Reader(b, true, p + 36).text(28).trim().toLowerCase(); q.seek(p + 16); if (!par.has(k)) par.set(k, t === 0 ? new Reader(b, true, p + 16).text(16).trim() : t === 1 ? q.i32() : t === 2 ? q.f64() : t === 3 ? q.f64() : ''); q.seek(p + 64); } }
  const about = facts({ Title: title, Nucleus: String(par.get('x_domain') ?? '').replace('Proton', '1H').replace('Carbon13', '13C'), Solvent: String(par.get('solvent') ?? ''), Experiment: String(par.get('experiment') ?? '').replace(/\.jxp$/, ''), Scans: +(par.get('scans_loop') ?? par.get('total_scans') ?? NaN) }), n = cap(pts[0], 1e8); need(n > 1 && start + n * S <= b.length, 'This file is damaged.');
  if (nd < 2 || fmt === 1) { const y = f64(n, get), m = Math.min(hi[0], n - 1) - lo[0] + 1; if (ppm(0)) return { view: chart({ lines: [{ x: span(m, a0[0], a1[0]), y: y.subarray(lo[0], lo[0] + m) }], x: PPM, y: 'Intensity', flip: true }), facts: about }; const im = axis[0] === 3 && start + n * 2 * S <= b.length ? f64(n, i => get(n + i)) : new Float64Array(n), sw = (m - 1) / (a1[0] - a0[0] || 1), f = r.seek(1064).f64(), mid = +(par.get('x_offset') ?? NaN); return decay(y, im, sw, f > 1 && f < 2000 && Number.isFinite(mid) && Math.abs(mid) < 500 ? [mid + sw / f / 2, mid - sw / f / 2] : null, about, false); }
  if (nd > 2) throw new Error('Only the first two dimensions of an NMR spectrum can be drawn.');
  const w = n, h = cap(pts[1], 65536), T = fmt === 12 ? 4 : 32; need(start + w * h * S <= b.length, 'This plane is incomplete.'); const z = new Float32Array(w * h); let i = 0; for (let Y = 0; Y < h; Y += T) for (let X = 0; X < w; X += T) for (let y = 0; y < T; y++) for (let x = 0; x < T; x++, i++) if (X + x < w && Y + y < h) z[(Y + y) * w + X + x] = get(i);
  if (!ppm(0) || !ppm(1)) return { view: chart({ lines: [{ x: span(w, a0[0], a1[0]), y: f64(w, x => z[x]) }], x: ppm(0) ? PPM : TIME, y: 'Signal', flip: ppm(0) }), facts: about };
  const cw = Math.min(hi[0], w - 1) - lo[0] + 1, ch = Math.min(hi[1], h - 1) - lo[1] + 1, cut = new Float32Array(cw * ch); for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) cut[y * cw + x] = z[(y + lo[1]) * w + x + lo[0]]; return { view: contours({ z: cut, w: cw, h: ch, x: [a0[0], a1[0]], y: [a0[1], a1[1]], xl: PPM, yl: PPM }), facts: about };
}

/** Sparky: a plane cut into tiles. */
export function ucsf(b: Bytes): Opened {
  const r = new Reader(b, false), nd = b[10], ax = Array.from({ length: Math.min(nd, 4) }, (_, i) => { const p = 180 + i * 128, l = new Reader(b, true, p).text(6); r.seek(p + 8); const n = cap(r.i32(), 65536); r.skip(4); const t = r.i32(), f = r.f32(), sw = r.f32(), c = r.f32(); return { l, n, t, a: c + sw / f / 2, z: c - sw / f / 2 }; }); if (nd !== 2) throw new Error('Only flat spectra can be drawn from this file.');
  const [Y, X] = ax, w = X.n, h = Y.n; need(w && h && X.t > 0 && Y.t > 0 && 180 + 256 + w * h * 4 <= b.length, 'This file is damaged.'); const z = new Float32Array(w * h); r.seek(180 + 256); for (let y0 = 0; y0 < h; y0 += Y.t) for (let x0 = 0; x0 < w; x0 += X.t) for (let y = 0; y < Y.t; y++) for (let x = 0; x < X.t; x++) { if (r.left < 4) break; const v = r.f32(); if (x0 + x < w && y0 + y < h) z[(y0 + y) * w + x0 + x] = v; }
  return { view: contours({ z, w, h, x: [X.a, X.z], y: [Y.a, Y.z], xl: `${X.l} (ppm)`, yl: `${Y.l} (ppm)` }), facts: facts({ Nuclei: `${X.l}, ${Y.l}`, Size: `${w} × ${h}` }) };
}

