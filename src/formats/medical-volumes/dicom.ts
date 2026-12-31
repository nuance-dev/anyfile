// What a hospital hands over: scans, films, ultrasound clips, reports, treatment plans. Each is shown as what it is.
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { pixels, type Frame, type Pixels } from './dicom-pixels.ts';
import { day, Dicom, Fields, person, tags } from './dicom-read.ts';
import { room, solid, spacingFact, type Facts, type Nums, type V3, type Vox } from './kit.ts';

type View = Opened['view'];
const KIND: Record<string, string> = { CT: 'CT scan', MR: 'MRI scan', US: 'Ultrasound', IVUS: 'Ultrasound', CR: 'X-ray', DX: 'X-ray', RG: 'X-ray', IO: 'Dental X-ray', PX: 'Dental X-ray', MG: 'Mammogram', PT: 'PET scan', NM: 'Nuclear medicine', XA: 'Angiogram', RF: 'X-ray film', ES: 'Endoscopy', XC: 'Photograph', GM: 'Microscope', SM: 'Microscope slide', OP: 'Eye photograph', OPT: 'Eye scan', RTDOSE: 'Radiation dose', RTIMAGE: 'Treatment X-ray', RTSTRUCT: 'Outlines for treatment', RTPLAN: 'Treatment plan', SEG: 'Marked regions', SR: 'Report', ECG: 'Heart trace', HD: 'Heart pressure trace', DOC: 'Document' };
export function about(s: Fields): Facts {
  const m = s.str(0x00080060), t = /^(\d\d)(\d\d)/.exec(s.str(0x00080030) ?? ''), d = day(s.str(0x00080022) ?? s.str(0x00080020) ?? s.str(0x00080023)), dev = [s.str(0x00080070), s.str(0x00081090)].filter(Boolean) as string[], part = s.str(0x00180015), age = /^0*([1-9]\d*)([DWMY])$/.exec(s.str(0x00101010) ?? '');
  return { Kind: m && KIND[m], Patient: /^(anon|dft|no.?name|x+$|test)/i.test(s.str(0x00100010) ?? '') ? undefined : person(s.str(0x00100010)), Age: age ? `${age[1]} ${{ D: 'days', W: 'weeks', M: 'months', Y: 'years' }[age[2]]}` : undefined, Taken: d && (t && !s.str(0x00080022) ? `${d} ${t[1]}:${t[2]}` : d), Study: s.str(0x00081030), Series: s.str(0x0008103e), 'Body part': part && part[0] + part.slice(1).toLowerCase(), Device: dev.length ? (dev[1]?.toLowerCase().startsWith(dev[0].toLowerCase().split(' ')[0]) ? dev[1] : dev.join(' ')) : undefined };
}
const max = (a: Nums) => { let m = -Infinity; for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; };

/** A lookup table: first value, then what each value becomes. */
function lut(s: Fields | undefined): { first: number; v: number[]; top: number } | null { const d = s?.nums(0x00283002); if (!s || !d || d.length < 3) return null; let v = s.nums(0x00283006); const n = d[0] || 65536; if (!v.length) { const b = s.raw(0x00283006); if (b) v = [...b]; } if (v.length * 2 === n) v = v.flatMap(x => [x & 255, x >> 8]); if (v.length < 2) return null; const first = d[1] > 32767 && s.f.top.num(0x00280103) === 1 ? d[1] - 65536 : d[1]; return { first, v, top: 2 ** (d[2] || 16) - 1 }; }
const through = (a: Nums, l: { first: number; v: number[] }): Uint16Array => { const o = new Uint16Array(a.length), e = l.v.length - 1; for (let i = 0; i < a.length; i++) { const k = Math.round(a[i] - l.first); o[i] = l.v[k < 0 ? 0 : k > e ? e : k]; } return o; };

/** A palette of one colour. Some are written as line segments. */
function shade(s: Fields, desc: number, data: number, seg: number): { first: number; v: Uint8Array } | null {
  const d = s.nums(desc), n = d[0] || 65536; if (d.length < 3) return null; let raw = s.raw(data), wide = d[2] > 8, vals: number[]; const le = s.f.le, w16 = (b: Bytes, i: number) => le ? b[i] | b[i + 1] << 8 : b[i] << 8 | b[i + 1];
  if (raw) vals = raw.length >= n * 2 ? Array.from({ length: n }, (_, i) => w16(raw!, i * 2)) : le ? [...raw.subarray(0, n)] : Array.from({ length: Math.min(n, raw.length) }, (_, i) => raw![i ^ 1]); else { raw = s.raw(seg); if (!raw) return null; const q = Array.from({ length: raw.length >> 1 }, (_, i) => w16(raw!, i * 2)); vals = []; const starts: number[] = []; const run = (i: number, once: boolean): number => { starts.push(i); const op = q[i], m = q[i + 1]; if (op === 0) { for (let k = 0; k < m; k++) vals.push(q[i + 2 + k]); return i + 2 + m; } if (op === 1) { const a = vals[vals.length - 1] ?? 0, z = q[i + 2]; for (let k = 1; k <= m; k++) vals.push(Math.round(a + (z - a) * k / m)); return i + 3; } if (op === 2 && !once) { let p = q[i + 2] / 2 + q[i + 3] * 32768; for (let k = 0; k < m && vals.length < n; k++) p = run(p, true); return i + 4; } return q.length; }; for (let i = 0; i < q.length && vals.length < n;) i = run(i, false); wide = true; }
  if (wide && Math.max(...vals.slice(0, 65536).filter((_, i) => i % 7 === 0 || vals.length < 5000)) < 256) wide = false; const o = new Uint8Array(vals.length); for (let i = 0; i < o.length; i++) o[i] = wide ? vals[i] >> 8 : vals[i]; const first = d[1] > 32767 && s.num(0x00280103) === 1 ? d[1] - 65536 : d[1]; return { first, v: o };
}

const ycc = (a: Nums, i: number, half: number, o: Uint8Array, q: number, k: number) => { const y = a[i], b = a[i + 1] - half, r = a[i + 2] - half; const c = (v: number) => v < 0 ? 0 : v * k > 255 ? 255 : v * k + .5; o[q] = c(y + 1.402 * r); o[q + 1] = c(y - .344136 * b - .714136 * r); o[q + 2] = c(y + 1.772 * b); };
function colour(f: Frame, p: Pixels, pal: ReturnType<typeof shade>[] | null, grey?: [number, number]): Uint8Array {
  const n = p.w * p.h, o = new Uint8Array(n * 4), a = f.a; if (pal) { const [r, g, b] = pal as { first: number; v: Uint8Array }[], e = r.v.length - 1; for (let i = 0, q = 0; i < n; i++, q += 4) { let k = a[i] - r.first; if (grey && k < 0) { o[q] = o[q + 1] = o[q + 2] = Math.max(0, Math.min(255, (a[i] - grey[0]) / grey[1] * 256)); o[q + 3] = 255; continue; } k = k < 0 ? 0 : k > e ? e : k; o[q] = r.v[k]; o[q + 1] = g.v[k]; o[q + 2] = b.v[k]; o[q + 3] = 255; } return o; }
  const top = 2 ** p.stored - 1, k = 255 / top, s = p.spp; for (let i = 0, q = 0, j = 0; i < n; i++, q += 4, j += s) { if (f.ycc) ycc(a, j, (top + 1) / 2, o, q, k); else { o[q] = a[j] * k; o[q + 1] = a[j + 1] * k; o[q + 2] = a[j + 2] * k; } o[q + 3] = 255; } return o;
}

interface Place { pos?: V3; row?: V3; col?: V3; px?: number[]; thick?: number }
/** Where a frame lies in the body. Newer files say it per frame, older ones once. */
function place(s: Fields, i: number): Place & { look: Fields } {
  const one = s.items(0x52009230)[i], all = s.in(0x52009229), g = (t: number, inner: number, sq: number) => { for (const x of [one, all]) { const v = x?.in(sq)?.nums(t); if (v?.length) return v; } return s.nums(inner); }; const o = g(0x00200037, 0x00200037, 0x00209116), px = g(0x00280030, 0x00280030, 0x00289110), pos = g(0x00200032, 0x00200032, 0x00209113), th = g(0x00180050, 0x00180050, 0x00289110);
  const spacing = px.length ? px : s.nums(0x00181164);
  return { pos: pos.length === 3 ? pos as V3 : undefined, row: o.length === 6 ? o.slice(0, 3) as V3 : undefined, col: o.length === 6 ? o.slice(3) as V3 : undefined, px: spacing.length === 2 && spacing.every(x => x > 0 && Number.isFinite(x)) ? spacing : undefined, thick: th[0] > 0 ? th[0] : undefined, look: s };
}
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Stored numbers to what they measure: density, dose, uptake. */
function real(s: Fields, i: number, a: Nums): Nums {
  const f = s.items(0x52009230)[i]?.in(0x00289145) ?? s.in(0x52009229)?.in(0x00289145) ?? s, l = lut(s.in(0x00283000)); if (l) return through(a, l); let k = f.num(0x00281053) ?? 1, c = f.num(0x00281052) ?? 0; const dose = s.num(0x3004000e); if (dose && s.str(0x00080060) === 'RTDOSE') { k = dose; c = 0; } if (!k || k === 1 && c === 0) return a;
  if (Number.isInteger(k) && Number.isInteger(c)) { let lo = Infinity, hi = -Infinity; for (let j = 0; j < a.length; j++) { const v = a[j]; if (v < lo) lo = v; if (v > hi) hi = v; } const x = lo * k + c, y = hi * k + c; if (Math.min(x, y) >= -32768 && Math.max(x, y) < 32768) { const o = new Int16Array(a.length); for (let j = 0; j < a.length; j++) o[j] = a[j] * k + c; return o; } }
  const o = new Float32Array(a.length); for (let j = 0; j < a.length; j++) o[j] = a[j] * k + c; return o;
}
function window(s: Fields, i: number): [number, number] | undefined { const v = s.items(0x52009230)[i]?.in(0x00289132) ?? s.in(0x52009229)?.in(0x00289132) ?? s, c = v.num(0x00281050), w = v.num(0x00281051); return c !== undefined && w !== undefined && w >= 1 ? [c, w] : undefined; }
// DICOM PS3.3 C.11.2. A clip is already rendered to bytes, so apply VOI after rescale here.
function clipWindow(v: Fields): ((x: number) => number) | undefined {
  if ((v.raw(0x00281056)?.length ?? 0) > 16) return;
  const c = v.num(0x00281050), w = v.num(0x00281051), fn = v.str(0x00281056) ?? 'LINEAR';
  if (c === undefined || w === undefined || !Number.isFinite(c) || !Number.isFinite(w) || w <= 0) return;
  if (fn === 'SIGMOID') return x => Math.round(255 / (1 + Math.exp(-4 * (x - c) / w)));
  const exact = fn === 'LINEAR_EXACT';
  if (!exact && (fn !== 'LINEAR' || w < 1)) return;
  if (!exact && w === 1) return x => x <= c - .5 ? 0 : 255;
  const centre = exact ? c : c - .5, span = exact ? w : w - 1;
  return x => Math.round(255 * Math.max(0, Math.min(1, (x - centre) / span + .5)));
}

const vox = (n: number, all: Nums[]): Vox => { const f = all[0], same = all.every(a => a.constructor === f.constructor); if (same && f instanceof Uint8Array) return new Uint8Array(n); if (same && f instanceof Uint16Array) return new Uint16Array(n); if (same && (f instanceof Int16Array || f instanceof Int8Array)) return new Int16Array(n); if (all.every(a => a instanceof Uint8Array || a instanceof Int16Array || a instanceof Int8Array)) return new Int16Array(n); return new Float32Array(n); };

/** Text and marks that the scanner laid over the picture. */
function marks(s: Fields, p: Pixels, a: Nums, frame: number, bright: number) {
  let some = false; for (let g = 0x6000; g <= 0x601e; g += 2) { const T = g * 65536, h = s.num(T + 0x10), w = s.num(T + 0x11), d = s.raw(T + 0x3000); if (!h || !w || !d || (s.str(T + 0x40) ?? 'G') === 'R') continue; const [oy, ox] = s.nums(T + 0x50), n = s.num(T + 0x15) ?? 1, first = (s.num(T + 0x51) ?? 1) - 1, k = n > 1 ? frame - first : 0; if (k < 0 || k >= n || d.length * 8 < w * h * (k + 1)) continue; const words = s.m.get(T + 0x3000)!.vr === 'OW' && !s.f.le;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const b = k * w * h + y * w + x, q = b >> 3; if (!(d[words ? q ^ 1 : q] >> (b & 7) & 1)) continue; const X = x + (ox || 1) - 1, Y = y + (oy || 1) - 1; if (X >= 0 && Y >= 0 && X < p.w && Y < p.h) { a[Y * p.w + X] = bright; some = true; } } } return some;
}

const also = (s: Fields): NonNullable<Opened['also']> => [{ name: 'Details', view: { kind: 'tree', root: tags(s) } }];

export default async function dicom(input: Input): Promise<Opened> {
  const f = await Dicom.read(input.bytes), s = f.top, facts = about(s), m = s.str(0x00080060), docs = async () => (await import('./dicom-docs.ts')).default(s, input, facts);
  if (s.has(0x00041220)) return (await import('./dicom-docs.ts')).folder(s, input);
  const p = (() => { try { return pixels(s); } catch (e) { if (s.has(0x7fe00010)) throw e; return null; } })(); if (!p) { const d = await docs(); if (d) return { ...d, also: [...d.also ?? [], ...also(s)] }; if (f.cut) throw new Error('the file is cut short'); return { view: also(s)[0].view, facts }; }
  if (p.film) return { view: { kind: 'video', blob: { type: 'video/mp4', data: p.film } }, facts, also: also(s) };
  const pal = p.photo === 'PALETTE COLOR' || s.str(0x00089205) === 'COLOR' && p.spp === 1 && s.has(0x00281101) ? [0, 1, 2].map(i => shade(s, 0x00281101 + i, 0x00281201 + i, 0x00281221 + i)) : null, paint = pal && pal.every(Boolean) ? pal : null, bad = f.cut ? { Missing: 'the end of the file' } : {}; const extra0 = paint && p.photo !== 'PALETTE COLOR' ? window(s, 0) : undefined, under: [number, number] | undefined = extra0 && (() => { const q = s.in(0x52009229)?.in(0x00289145) ?? s, k = q.num(0x00281053) || 1, c = q.num(0x00281052) ?? 0; return [(extra0[0] - extra0[1] / 2 - c) / k, extra0[1] / k]; })(); const W = s.num(0x00480006), H = s.num(0x00480007);
  if (p.spp >= 3 || paint) return { ...await film(s, p, async i => colour(await p.frame(i), p, paint, under), W && H ? [W, H] : null), facts: { ...facts, Size: W && H ? `${W} × ${H}` : `${p.w} × ${p.h}`, Pictures: p.n > 1 && !W ? p.n : undefined, ...bad }, also: also(s) };
  if (p.spp !== 1) throw new Error('its colours are stored in a way that cannot be read');

  const beat = s.num(0x00181063) || 1000 / (s.num(0x00180040) || s.num(0x00082144) || Infinity), invert = p.photo === 'MONOCHROME1';
  let win = window(s, 0);
  const displayLut = win ? null : lut(s.in(0x00283010));
  const size = p.w * p.h, most = Math.max(1, Math.min(p.n, Math.floor(1.4e9 / (size * (p.allocated > 16 || p.float ? 4 : 2))))), got: { a: Nums; at: Place; i: number }[] = []; let laid = false, fail = '';
  for (let i = 0; i < most; i++) { let a: Nums; try { a = real(s, i, (await p.frame(i)).a); } catch (e) { if (!got.length) throw e; fail = (e as Error).message; break; } if (displayLut) { a = through(a, displayLut); } if ([...Array(16).keys()].some(g => s.has((0x6000 + g * 2) * 65536 + 0x3000))) { a = a.slice() as Nums; const top = Math.max(max(a), win ? win[0] + win[1] / 2 : -Infinity); laid = marks(s, p, a, i, a instanceof Float32Array ? top : Math.min(top, a instanceof Uint8Array ? 255 : a instanceof Int16Array ? 32767 : 65535)) || laid; } got.push({ a, at: place(s, i), i }); }
  if (displayLut) win = [displayLut.top / 2, displayLut.top];
  if (p.n > 1 && Number.isFinite(beat) && beat > 0 && /^(US|IVUS|XA|RF|ES|XC|NM|CR|DX)$/.test(m ?? '')) {
    const shared = clipWindow(s.in(0x52009229)?.in(0x00289132) ?? s);
    // Only compute a common range if a frame lacks both local and shared windows.
    let auto: ((x: number) => number) | undefined;
    const fallback = () => {
      let lo = Infinity, hi = -Infinity;
      if (displayLut) { lo = 0; hi = displayLut.top; }
      else for (const { a } of got) for (let j = 0; j < a.length; j++) {
        if (a[j] < lo) lo = a[j];
        if (a[j] > hi) hi = a[j];
      }
      if (hi === lo) { lo -= .5; hi += .5; }
      const k = 256 / (hi - lo);
      return (x: number) => Math.max(0, Math.min(255, (x - lo) * k));
    };
    const frames = got.slice(0, Math.floor(7e8 / (size * 4)) || 1).map(({ a, i }) => {
      const local = s.items(0x52009230)[i]?.in(0x00289132), map = (local && clipWindow(local)) ?? shared ?? (auto ??= fallback());
      const rgba = new Uint8Array(size * 4);
      for (let j = 0; j < size; j++) {
        const v = map(a[j]), g = invert ? 255 - v : v;
        rgba[j * 4] = rgba[j * 4 + 1] = rgba[j * 4 + 2] = g;
        rgba[j * 4 + 3] = 255;
      }
      return { rgba, ms: beat };
    });
    return { view: { kind: 'image', w: p.w, h: p.h, frames }, facts: { ...facts, Size: `${p.w} × ${p.h}`, Pictures: p.n, ...bad }, also: also(s) };
  }

  // One slice of many: look for its neighbours, which scanners number one after the other
  let files = 1; if (p.n === 1 && m !== 'SEG' && got[0].at.pos && got[0].at.row) for (const x of await series(input, s, p)) { got.push(x); files++; }
  const row = got[0].at.row, col = got[0].at.col, px = got[0].at.px, n3 = row && col ? cross(row, col) : null, along = (g: { at: Place }) => n3 && g.at.pos ? dot(n3, g.at.pos) : NaN; let gap = Math.abs(s.num(0x00180088) ?? 0) || got[0].at.thick || 0, order = got, extra: typeof got[] = [];
  if (n3 && got.length > 1 && got.every(g => g.at.pos)) { const stops = [...new Set(got.map(g => Math.round(along(g) * 100)))].sort((a, b) => a - b); if (stops.length > 1) { gap = (stops[stops.length - 1] - stops[0]) / 100 / (stops.length - 1); const rank = new Map(stops.map((v, i) => [v, i])), sets: typeof got[] = [], used = new Uint32Array(stops.length); for (const g of got) { const z = rank.get(Math.round(along(g) * 100))!; (sets[used[z]++] ??= [])[z] = g; } if (m === 'SEG' && p.stored === 1) { order = stops.map((_, z) => { const o = new Uint8Array(size); for (const q of sets) if (q[z]) { const id = s.items(0x52009230)[q[z].i]?.in(0x0062000a)?.num(0x0062000b) ?? 1; for (let i = 0; i < size; i++) if (q[z].a[i]) o[i] = Math.min(255, id); } return { ...sets[0][z], a: o }; }); } else { const whole = sets.filter(q => Object.keys(q).length === stops.length); if (whole.length) { order = whole[0]; extra = whole.slice(1); } } } }
  const off = s.nums(0x3004000c); if (m === 'RTDOSE' && off.length > 1) { gap = Math.abs(off[1] - off[0]); if (off[1] < off[0]) order = [...order].reverse(); }
  const d = order.length; room([p.w, p.h, d], 1.2e9); const pack = (l: typeof got) => { const o = vox(size * l.length, l.map(g => g.a)); l.forEach((g, i) => o.set(g.a, i * size)); return o; }, data = pack(order), sp: V3 = [px?.[1] || 1, px?.[0] || 1, gap || px?.[0] || 1]; if (d > 1 && !px) sp[2] = 1; if (s.nums(0x00280034).length === 2 && !px) { const [v, h] = s.nums(0x00280034); if (v > 0 && h > 0) sp[1] = v / h; }
  if (m === 'SEG' && p.stored === 1) { const t = max(data); win = [t / 2, t || 1]; }
  // Keep subsequent passes and their labels in the same axes as the displayed stack.
  const axes = d >= 12 && gap > 0 && px && gap < 2.9 * px[0] && row && col && n3
    ? [row, col, n3].map((axis, i) => axis.map(x => x * sp[i]) as V3) : undefined;
  const volume = (a: Vox): Extract<View, { kind: 'volume' }> => {
    if (axes) {
      const { view } = solid({ a, dims: [p.w, p.h, d], m: axes, window: win, invert });
      if (view.kind === 'volume') return view;
    }
    return { kind: 'volume', w: p.w, h: p.h, d, data: a, spacing: sp, window: win, invert };
  };
  const view = volume(data), shown = view.spacing ?? sp;
  const more = extra.slice(0, 1).map(q => ({ name: 'Second volume', view: volume(pack(q)) }));
  // A raw count or a display LUT value is not a physical dose. Never infer Gy.
  const units = m === 'RTDOSE' && (s.num(0x3004000e) ?? 0) > 0 && !s.has(0x00283000) && !displayLut && !laid && !f.cut && !fail && d === p.n
    ? s.str(0x30040002) : undefined;
  const peak = units === 'GY' || units === 'RELATIVE' ? max(data) : NaN;
  const base = {
    ...facts, Size: `${view.w} × ${view.h}${view.d > 1 ? ` × ${view.d}` : ''}`,
    'Voxel size': px ? spacingFact(gap > 0 ? shown : shown.slice(0, 2)) : undefined,
    Slices: files > 1 ? `${files} files, from the same folder` : undefined, Volumes: extra.length ? extra.length + 1 : undefined,
    'Highest dose': Number.isFinite(peak) ? `${+peak.toPrecision(4)} ${units === 'GY' ? 'Gy' : 'relative'}` : undefined,
    Marks: laid ? 'drawn over the picture' : undefined, ...(fail ? { Missing: 'some slices are damaged' } : bad),
  };
  return { view, facts: base, also: [...more, ...also(s)] };
}

/** Colour pictures: one, a clip, or the tiles of a slide put together. */
async function film(s: Fields, p: Pixels, get: (i: number) => Promise<Uint8Array>, slide: [number, number] | null): Promise<{ view: View }> {
  if (slide && (slide[0] > p.w || slide[1] > p.h)) { const [W, H] = slide; room([W, H], 1.6e8); const o = new Uint8Array(W * H * 4).fill(255), across = Math.ceil(W / p.w); for (let i = 0; i < p.n; i++) { const g = s.items(0x52009230)[i]?.in(0x0048021a), x0 = g?.num(0x0048021e) !== undefined ? g.num(0x0048021e)! - 1 : i % across * p.w, y0 = g?.num(0x0048021f) !== undefined ? g.num(0x0048021f)! - 1 : Math.floor(i / across) * p.h, t = await get(i), w = Math.min(p.w, W - x0); if (x0 < 0 || y0 < 0 || w <= 0) continue; for (let y = 0; y < p.h && y0 + y < H; y++) o.set(t.subarray(y * p.w * 4, (y * p.w + w) * 4), ((y0 + y) * W + x0) * 4); } return { view: { kind: 'image', w: W, h: H, rgba: o } }; }
  const ar = s.nums(0x00280034), aspect = ar.length === 2 && ar[0] > 0 && ar[1] > 0 && ar[0] !== ar[1] ? ar[1] / ar[0] : undefined; if (p.n === 1) return { view: { kind: 'image', w: p.w, h: p.h, rgba: await get(0), aspect } };
  const rate = s.num(0x00180040) || s.num(0x00082144), ms = s.num(0x00181063) || (rate ? 1000 / rate : 400), frames: { rgba: Uint8Array; ms: number }[] = [], most = Math.min(p.n, Math.max(1, Math.floor(7e8 / (p.w * p.h * 4)))); for (let i = 0; i < most; i++) frames.push({ rgba: await get(i), ms }); return { view: { kind: 'image', w: p.w, h: p.h, frames, aspect } };
}

/** The other slices of the same series, by counting the last number in the name up and down. */
async function series(input: Input, s: Fields, p: Pixels): Promise<{ a: Nums; at: Place; i: number }[]> {
  const m = /^(.*?)(\d{1,9})(\D*)$/.exec(input.name.replace(/(\.\w{1,5})$/, '\u0000$1')); if (!m) return []; const id = s.str(0x0020000e), uid = s.str(0x00080018), out: { a: Nums; at: Place; i: number }[] = [], k = +m[2], turned = s.nums(0x00200037).map(v => v.toFixed(2)).join(); if (!id) return []; let left = 1.2e9 - p.w * p.h * 2;
  for (const step of [1, -1]) for (let i = k + step, miss = 0; miss < 2 && i >= 0 && out.length < 3000 && left > 0; i += step) {
    const b = await input.sibling((m[1] + String(i).padStart(m[2].length, '0') + m[3]).replace('\u0000', '')); if (!b) { miss++; continue; } try { const g = (await Dicom.read(b)).top, q = pixels(g); if (g.str(0x0020000e) !== id || g.str(0x00080018) === uid || !q || q.w !== p.w || q.h !== p.h || q.n > 1 || q.spp !== 1 || g.nums(0x00200037).map(v => v.toFixed(2)).join() !== turned) { miss++; continue; } miss = 0; left -= p.w * p.h * 2; out.push({ a: real(g, 0, (await q.frame(0)).a), at: place(g, 0), i: 0 }); } catch { miss++; }
  } return out;
}
