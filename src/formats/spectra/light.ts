import type { Bytes, Cell, Opened, View } from '../../core/types.ts';
import { Reader, Xml, Zip, decodeText } from '../../core/bytes.ts';
import { cap, chart, f64, facts, heat, latin, need, nums, paint, plots, range, span, type Line, type Nums, type Plot } from './plot.ts';

const WAVE = 'Wavenumber (cm⁻¹)', RAMAN = 'Raman shift (cm⁻¹)', NM = 'Wavelength (nm)';
const SX = ['', WAVE, 'Wavelength (µm)', NM, 'Time (s)', 'Time (min)', 'Frequency (Hz)', 'Frequency (kHz)', 'Frequency (MHz)', 'm/z', 'Chemical shift (ppm)', 'Time (days)', 'Time (years)', RAMAN, 'Energy (eV)', '', 'Diode', 'Channel', 'Angle (°)', 'Temperature (°F)', 'Temperature (°C)', 'Temperature (K)', 'Point', 'Time (ms)', 'Time (µs)', 'Time (ns)', 'Frequency (GHz)', 'Length (cm)', 'Length (m)', 'Length (mm)', 'Time (h)'];
const SY: Record<number, string> = { 0: 'Intensity', 1: 'Interferogram', 2: 'Absorbance', 3: 'Kubelka-Munk', 4: 'Counts', 5: 'Volts', 6: 'Degrees', 7: 'mA', 8: 'mm', 9: 'mV', 10: 'log(1/R)', 11: 'Percent', 12: 'Intensity', 13: 'Relative intensity', 14: 'Energy', 16: 'Decibel', 19: 'Temperature (°F)', 20: 'Temperature (°C)', 21: 'Temperature (K)', 22: 'Index of refraction', 23: 'Extinction', 24: 'Real', 25: 'Imaginary', 26: 'Complex', 128: 'Transmission', 129: 'Reflectance', 130: 'Single beam', 131: 'Emission' };
const flips = (x: string) => x === WAVE || x.startsWith('Chemical shift');
/** Many curves on one axis become a picture of the whole series too. */
async function series(lines: Line[], z: number[], p: { x: string; y: string; z: string }, about: Record<string, string | number | undefined>): Promise<Opened> {
  const flip = flips(p.x), n = lines.length, l0 = lines[0], base = { x: p.x, y: p.y, flip }; if (n === 1) return { view: chart({ lines, ...base }), facts: facts(about) }; const even = lines.every(l => l.x.length === l0.x.length), k = Math.max(1, Math.ceil(n / 120)), also: NonNullable<Opened['also']> = [];
  if (even && n > 5 && l0.x.length > 8 && l0.x.length * n < 4e7) { const w = l0.x.length, d = new Float32Array(w * n), first = l0.x[0], last = l0.x[w - 1], turn = flip ? first < last : first > last; lines.forEach((l, r) => { for (let i = 0; i < w; i++) d[r * w + (turn ? w - 1 - i : i)] = l.y[i]; }); const ok = z.length === n && z[n - 1] !== z[0]; also.push({ name: 'Map', view: await heat({ z: d, w, h: n, x: turn ? [last, first] : [first, last], y: ok ? [z[0], z[n - 1]] : [1, n], xl: p.x, yl: ok ? p.z : 'Spectrum' }, .8) }); }
  return { view: chart({ lines: lines.filter((_, i) => i % k === 0), ...base }), facts: facts({ Spectra: n, ...about }), also };
}

/* Thermo Galactic. Three generations of one header. */
export async function spc(b: Bytes): Promise<Opened> {
  const v = b[1], le = v !== 0x4c, r = new Reader(b, le), flag = b[0];
  if (v === 0x4d) {
    const e = r.seek(2).i16(), n = cap(r.f32(), 1e7), a = r.f32(), z = r.f32(), xt = r.u8() & 31, yt = r.u8(), memo = new Reader(b, le, 64).text(130, 'windows-1252'), out: Line[] = [], t: number[] = []; let p = 256; const x = span(n, a, z), W = flag & 1 ? 2 : 4;
    while (p + n * W <= b.length && out.length < 5000) { const h = p - 32, ex = out.length || flag & 4 ? b[h + 1] << 24 >> 24 : e, k = ex && flag & 4 ? ex : e; t.push(new Reader(b, le, h + 4).f32()); r.seek(p); const f = k === -128 ? 0 : 2 ** (k - (W === 2 ? 16 : 32)); out.push({ x, y: f64(n, () => { if (W === 2) return r.i16() * f; if (!f) return r.f32(); const hi = r.i16(), lo = r.u16(); return (hi * 65536 + lo) * f; }) }); p += n * W + 32; if (!(flag & 4)) break; }
    need(out.length); return series(out, t, { x: SX[xt] ?? '', y: SY[yt] ?? '', z: 'Time' }, { Note: memo });
  }
  const e = r.seek(3).i8(), n = r.i32(), a = r.f64(), z = r.f64(), subs = cap(Math.max(1, r.i32()), 1e6), xt = r.u8(), yt = r.u8(), zt = r.u8(); r.skip(1); const d = r.u32(), own = flag & 64, given = flag & 128, multi = flag & 4; const custom = flag & 32 ? r.seek(218).str(30).split('\0') : []; const memo = new Reader(b, le, 88).text(130, 'windows-1252'), src = new Reader(b, le, 45).text(9);
  let p = 512, x: Nums | null = null; if (!own) { cap(n, b.length); if (given) { r.seek(p); x = f64(n, () => r.f32()); p = r.pos; } else x = span(n, a, z); } const out: Line[] = [], t: number[] = [];
  for (let s = 0; s < subs && p + 32 <= b.length; s++) { const se = b[p + 1] << 24 >> 24; r.seek(p + 4); t.push(r.f32()); r.seek(p + 16); const sn = r.i32(), m = own ? sn : n; r.seek(p + 32); if (m < 0 || m * (own ? 6 : 2) > r.left) break; const ex = multi || own ? se : e, short = flag & 1, X = own ? f64(m, () => 0) : x!;
    if (own) for (let i = 0; i < m; i++) X[i] = r.f32(); const f = ex === -128 ? 0 : 2 ** (ex - (short ? 16 : 32)); if (m * (short && f ? 2 : 4) > r.left) break; out.push({ x: X, y: f64(m, () => !f ? r.f32() : (short ? r.i16() : r.i32()) * f) }); p = r.pos; }
  need(out.length); const y = d >>> 20, date = y > 1900 && y < 2100 ? `${y}-${String(d >>> 16 & 15).padStart(2, '0')}-${String(d >>> 11 & 31).padStart(2, '0')}` : undefined, xl = custom[0] || (SX[xt] ?? ''), yl = custom[1] || (SY[yt] ?? '');
  // Every mass spectrum has its own few masses: sticks, one after the other.
  if (xt === 9 && own) return plots(out.map((l, i) => ({ title: `Scan ${i + 1}`, lines: [l], bars: true, x: 'm/z', y: yl })), facts({ Note: memo, Date: date })); return series(out, t, { x: xl, y: yl, z: custom[2] || SX[zt] || 'Time' }, { Note: memo, Instrument: src, Date: date });
}

/* Thermo OMNIC: a list of numbered parts. 2 is a header, 3 its numbers, 107 its name. */
const OX: Record<number, string> = { 1: WAVE, 2: 'Point', 3: NM, 4: 'Wavelength (µm)', 32: RAMAN }, OY: Record<number, string> = { 11: 'Reflectance (%)', 12: 'log(1/R)', 15: 'Single beam', 16: 'Transmittance (%)', 17: 'Absorbance', 20: 'Kubelka-Munk', 21: 'Reflectance', 22: 'Volts', 26: 'Photoacoustic', 31: 'Raman intensity' };
export function omnic(b: Bytes) {
  const r = new Reader(b), n = r.seek(294).u16(), heads: { n: number; x: number; y: number; a: number; z: number }[] = [], data: [number, number][] = [], names: string[] = [];
  for (let i = 0; i < n && 304 + i * 16 + 16 <= b.length; i++) { r.seek(304 + i * 16); const k = r.u8(); r.skip(1); const at = r.u32(), len = r.u32(); if (k === 2) { r.seek(at + 4); const m = r.u32(), x = r.u8(); r.skip(3); const y = r.u8(); r.skip(3); heads.push({ n: m, x, y, a: r.f32(), z: r.f32() }); } if (k === 3) data.push([at, len]); if (k === 107) names.push(new Reader(b, true, at).text(256, 'windows-1252')); }
  const out: Line[] = []; data.forEach(([at, len], i) => { const h = heads[i]; if (!h) return; const m = Math.min(h.n, len >> 2); r.seek(at); if (m < 2 || m * 4 > r.left) return; out.push({ name: names[i]?.trim(), x: span(m, h.a, h.z), y: f64(m, () => r.f32()) }); }); need(out.length);
  const h = heads[0], x = OX[h.x] ?? ''; return series(out, [], { x, y: OY[h.y] ?? 'Intensity', z: 'Spectrum' }, { Title: new Reader(b, true, 30).text(256, 'windows-1252'), Points: out[0].x.length });
}

/* Bruker OPUS: a directory of blocks whose type says real or imaginary, sample or reference, and what was calculated. */
const DX: Record<string, string> = { WN: WAVE, MI: 'Wavelength (µm)', NM, LGW: 'log wavenumber', MIN: 'Time (min)', PNT: 'Point' }, DT = ['', 'Single beam', 'Interferogram', 'Phase', 'Absorbance', 'Transmittance', 'Kubelka-Munk', 'Signal over time', '', '', 'Raman', 'Emission', 'Reflectance', '', 'Power', 'log reflectance', 'ATR'];
export function opus(b: Bytes): Opened {
  const r = new Reader(b), at = r.seek(12).u32(), n = r.seek(20).u32(), dir: { t: number; n: number; at: number }[] = []; r.seek(at); for (let i = 0; i < cap(n, 1000) && r.left >= 12; i++) { const t = r.u32(), len = r.u32() * 4, off = r.u32(); if (off && off < b.length) dir.push({ t, n: len, at: off }); }
  const params = (d: { at: number; n: number }) => { const o = new Map<string, string | number>(), q = new Reader(b, true, d.at), end = Math.min(b.length, d.at + d.n); while (q.pos + 8 <= end) { const k = q.text(4), t = q.u16(), l = q.u16() * 2; if (k === 'END' || !k || q.pos + l > end) break; const p = q.pos; o.set(k, t === 0 ? q.i32() : t === 1 ? q.f64() : q.text(l, 'windows-1252')); q.seek(p + l); } return o; };
  const plain = (t: number) => t >> 4 & 63, info = new Map<string, string | number>(); for (const d of dir) if ([2, 3, 10].includes(plain(d.t)) && !(d.t >> 10 & 127)) for (const [k, v] of params(d)) if (!info.has(k)) info.set(k, v);
  const found: (Plot & { rank: number })[] = []; for (const d of dir) { const what = d.t >> 10 & 127, part = d.t & 3, side = d.t >> 2 & 3; if (!what || plain(d.t) || part === 2) continue; const s = dir.find(q => plain(q.t) === 1 && (q.t & ~(63 << 4)) === d.t); if (!s) continue; const p = params(s), m = Math.min(+(p.get('NPT') ?? 0), d.n >> 2), k = +(p.get('CSF') ?? 1), a = +(p.get('FXV') ?? 0), z = +(p.get('LXV') ?? 0); if (!(m > 1) || d.at + m * 4 > b.length) continue;
    r.seek(d.at); const i32 = p.get('DPF') === 2, y = f64(m, () => (i32 ? r.i32() : r.f32()) * k), x = what === 2 ? 'Point' : DX[String(p.get('DXU') ?? 'WN')] ?? ''; found.push({ title: `${side === 1 ? 'Sample ' : side === 2 ? 'Reference ' : ''}${(DT[what] || 'Spectrum')[side === 1 || side === 2 ? 'toLowerCase' : 'toString']()}`, x, y: DT[what] || 'Intensity', flip: flips(x), lines: [{ x: span(m, a, z), y }], rank: !DT[what] ? 9 : side === 3 || what > 3 ? 0 : what === 1 ? side : what === 3 ? 4 : 3 }); }
  found.sort((p, q) => p.rank - q.rank); const known = found.filter(p => p.rank < 9); return plots((known.length ? known : found).slice(0, 4), facts({ Sample: String(info.get('SNM') ?? ''), Instrument: String(info.get('INS') ?? ''), Resolution: info.get('RES') ? `${info.get('RES')} cm⁻¹` : '', Scans: info.get('NSS') }));
}

/* PerkinElmer: blocks in blocks, each a number, a length and a value with its own small label. */
export function perkin(b: Bytes): Opened {
  if (latin(b.subarray(0, 6)) === 'PE UV ' || latin(b.subarray(0, 3)) === 'PE ') { const s = decodeText(b), l = s.split(/\r?\n/), d = l.findIndex(t => t.startsWith('#DATA')), g = l.findIndex(t => t.startsWith('#GR')), v = l.slice(d + 1).map(nums).filter(t => t.length > 1), xu = l[g + 1]?.trim().toUpperCase(), yu = l[g + 2]?.trim().toUpperCase(); need(d > 0 && v.length); const x = xu === 'NM' ? NM : /CM/.test(xu) ? WAVE : ''; return { view: chart({ lines: [{ x: f64(v.length, i => v[i][0]), y: f64(v.length, i => v[i][1]) }], x, y: yu === 'A' ? 'Absorbance' : yu === '%T' ? 'Transmittance (%)' : yu ?? '', flip: flips(x) }), facts: facts({ Date: l[3]?.trim(), Instrument: l.slice(0, 40).find(t => /UV\/VIS|LAMBDA/i.test(t)) }) }; }
  const r = new Reader(b), got = new Map<number, number[] | string>(); let y: Float64Array | null = null; const walk = (p: number, end: number, deep: number) => { while (p + 6 <= end) { r.seek(p); const id = r.i16(), n = r.i32(); if (n < 0 || p + 6 + n > end) return; const q = p + 6, e = q + n; if (id > 0) { if (deep < 8) walk(q, e, deep + 1); } else { r.skip(2); if (id === -29828) { const m = cap(r.i32(), 8e8) >> 3; y = f64(Math.min(m, r.left >> 3), () => r.f64()); } else if ((id === -29838 || id === -29837) && n >= 18) got.set(id, [r.f64(), r.f64()]); else if (id === -29836 && n >= 10) got.set(id, [r.f64()]); else if (id === -29833 || id === -29832 || id === -29827) { const m = r.u16(); if (r.pos + m <= e) got.set(id, r.text(m, 'windows-1252')); } } p = e; } };
  walk(44, b.length, 0); const v = need(y as Float64Array | null), a = need(got.get(-29838)) as number[], xl = String(got.get(-29833) ?? '').trim(), x = /cm-?1/i.test(xl) ? WAVE : /nm/i.test(xl) ? NM : xl, yl = String(got.get(-29832) ?? '').trim(); return { view: chart({ lines: [{ x: span(v.length, a[0], a[1]), y: v }], x, y: yl === 'A' ? 'Absorbance' : yl === '%T' ? 'Transmittance (%)' : yl === xl ? 'Intensity' : yl, flip: flips(x) }), facts: facts({ Name: String(got.get(-29827) ?? '').replace(/^.*[\\/]/, ''), Note: latin(b.subarray(4, 44)).replace(/\0.*/s, '').replace('2D constant interval DataSet file', '') }) };
}

/* ASD field spectrometers. */
export function asd(b: Bytes): Opened {
  const r = new Reader(b), type = r.seek(186).u8(), a = r.seek(191).f32(), d = r.f32(), fmt = r.u8(), n = cap(r.seek(204).u16(), 65535), size = fmt === 2 ? 8 : 4, read = (p: number) => { r.seek(p); return f64(n, () => fmt === 2 ? r.f64() : fmt === 1 ? r.i32() : r.f32()); }, y = read(484), x = f64(n, i => a + i * d), note = new Reader(b, true, 3).text(157, 'windows-1252'), KIND = ['Raw', 'Reflectance', 'Radiance', 'No units', 'Irradiance', 'QI', 'Transmittance', '', 'Absolute reflectance'];
  let ref: Float64Array | null = null; const e = 484 + n * size; if (e + 20 < b.length && n) { r.seek(e); const has = r.i16(); r.skip(16); const l = r.u16(); if (has && l < 4096 && r.pos + l + n * size <= b.length) { ref = read(r.pos + l); if (!ref.some(v => v > 0)) ref = null; } }
  const about = facts({ Instrument: `ASD ${r.seek(400).u16() || ''}`, Range: `${Math.round(a)} to ${Math.round(a + (n - 1) * d)} nm`, Note: note }); need(n > 1 && d > 0); if (!ref) return { view: chart({ lines: [{ x, y }], x: NM, y: KIND[type] || 'Intensity' }), facts: about };
  const q = f64(n, i => ref![i] ? y[i] / ref![i] : NaN); return { view: chart({ lines: [{ x, y: q }], x: NM, y: 'Reflectance' }), facts: about, also: [{ name: 'As measured', view: chart({ lines: [{ name: 'Target', x, y }, { name: 'White reference', x, y: ref }], x: NM, y: 'Raw' }) }] };
}

/** Field spectrometers that write text: Spectral Evolution and Spectra Vista. */
export function field(b: Bytes, id: string): Opened {
  const l = decodeText(b).split(/\r?\n/), i = l.findIndex(t => /^\s*data\s*[:=]/i.test(t)), h = new Map(l.slice(0, i).map(t => { const m = /^([^:=]+?)\s*[:=]\s*(.*)$/.exec(t); return [m?.[1].toLowerCase() ?? '', m?.[2] ?? '']; })), rows = l.slice(i + 1).map(nums).filter(t => t.length > 1); need(i > 0 && rows.length > 1); const col = (k: number) => f64(rows.length, j => rows[j][k] ?? NaN), x = col(0);
  if (id === 'svc-sig') return { view: chart({ lines: [{ x, y: col(3) }], x: NM, y: 'Reflectance (%)' }), facts: facts({ Instrument: h.get('instrument')?.replace(/^HI:\s*/, ''), Date: h.get('time')?.split(',')[0], Note: h.get('comm') }), also: [{ name: h.get('units')?.split(',')[0] || 'As measured', view: chart({ lines: [{ name: 'Reference', x, y: col(1) }, { name: 'Target', x, y: col(2) }], x: NM, y: h.get('units')?.split(',')[0] }) }] };
  const names = (l[i + 1] ?? '').split(/\t|\s{2,}/).map(t => t.trim()), k = names.findIndex(t => /reflect/i.test(t)), about = facts({ Instrument: h.get('instrument'), Date: h.get('date')?.split(',')[0], Note: h.get('comment') }), rest = names.map((name, c) => ({ name: /\(ref/i.test(name) ? 'Reference' : /\(target/i.test(name) ? 'Target' : name, x, y: rows[0][c] === undefined || c === 0 || c === k ? new Float64Array() : col(c) })).filter(q => q.y.length);
  return k > 0 ? { view: chart({ lines: [{ x, y: col(k) }], x: NM, y: names[k].includes('%') ? 'Reflectance (%)' : 'Reflectance' }), facts: about, also: rest.length ? [{ name: 'As measured', view: chart({ lines: rest, x: NM, y: names.some(t => /\bDN\b/.test(t)) ? 'Counts' : undefined }) }] : [] } : { view: chart({ lines: rest, x: NM }), facts: about };
}

/* Ocean Optics. */
export async function procspec(b: Bytes): Promise<Opened> {
  const z = new Zip(b), f = need(z.list().find(e => /ps_\d+\.xml$/i.test(e.path))), s = await z.text(f.path), part = (tag: string) => { const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(s); return m && /<double>/.test(m[1]) ? Float64Array.from([...m[1].matchAll(/<double>([^<]*)<\/double>/g)], q => +q[1]) : null; };
  const x = need(part('channelWavelengths')), p = part('processedPixels'), all = [...s.matchAll(/<pixelValues>([\s\S]*?)<\/pixelValues>/g)].map(m => Float64Array.from([...m[1].matchAll(/<double>([^<]*)<\/double>/g)], q => +q[1])).filter(v => v.length === x.length);
  const raw = all.map((y, i) => ({ name: all.length > 1 ? `Measurement ${i + 1}` : undefined, x, y })), about = facts({ Spectrometer: /<spectrometerSerialNumber>([^<]*)/.exec(s)?.[1], Exposure: +(/<integrationTime>([^<]*)/.exec(s)?.[1] ?? NaN) > 0 ? `${+(/<integrationTime>([^<]*)/.exec(s)![1]) / 1000} ms` : undefined }); if (p?.length === x.length) {
    // Dividing by a dark reference blows up at the ends of the range: when a few points flatten the rest, the measurement comes first.
    const done = { name: 'Processed', view: chart({ lines: [{ x, y: p }], x: NM, y: 'Processed' }) }, seen = { name: 'As measured', view: chart({ lines: raw, x: NM, y: 'Counts' }) }, o = f64(p.length, i => p[i]).sort(), at = (q: number) => o[Math.floor(q * (o.length - 1))], wild = at(.99) - at(.01) < (at(1) - at(0)) * .1;
    return raw.length ? wild ? { view: seen.view, facts: about, also: [done] } : { view: done.view, facts: about, also: [seen] } : { view: done.view, facts: about };
  } return { view: chart({ lines: raw, x: NM, y: 'Counts' }), facts: about };
}
export function jaz(b: Bytes): Opened {
  const s = decodeText(b), i = s.indexOf('>>>>>Begin'), l = s.slice(i).split(/\r?\n/).slice(1), head = l[0].split(/\s+/), rows: number[][] = []; for (const t of l.slice(1)) { if (t.startsWith('>>>')) break; const v = nums(t); if (v.length > 1) rows.push(v); } need(i > 0 && rows.length); const x = f64(rows.length, j => rows[j][0]), col = (k: string) => { const c = head.indexOf(k); return c > 0 ? f64(rows.length, j => rows[j][c]) : null; }, get = (k: string) => new RegExp(`^${k}: *(.*)$`, 'm').exec(s)?.[1].trim();
  const p = col('P'), raw = ([['Sample', col('S')], ['Reference', col('R')], ['Dark', col('D')]] as const).filter(q => q[1]).map(([name, y]) => ({ name, x, y: y! })), about = facts({ Date: get('Date'), Spectrometer: get('Spectrometers') }); if (!p) return { view: chart({ lines: raw, x: NM, y: 'Counts' }), facts: about };
  // Outside the lamp's range the ratio is only noise divided by noise.
  const [lo, hi] = [-20, 140], y = p.map(v => v < lo || v > hi ? NaN : v); return { view: chart({ lines: [{ x, y }], x: NM, y: 'Processed (%)' }), facts: about, also: raw.length ? [{ name: 'As measured', view: chart({ lines: raw, x: NM, y: 'Counts' }) }] : [] };
}

/* Renishaw: four letters, a number, a length. */
export async function wdf(b: Bytes): Promise<Opened> {
  const r = new Reader(b), at = new Map<string, [number, number]>(); for (let p = 0; p + 16 <= b.length;) { r.seek(p); const k = r.str(4); r.skip(4); const n = r.u64(); if (n < 16) break; if (!at.has(k)) at.set(k, [p + 16, Math.min(n - 16, b.length - p - 16)]); p += n; }
  const n = cap(r.seek(60).u32(), 1e6), all = r.seek(64).u64(), got = r.u64(), laser = r.seek(156).f32(), title = r.seek(240).text(160), xl = need(at.get('XLST')), d = need(at.get('DATA')); r.seek(xl[0] + 4); const unit = r.u32(), xAll = f64(n, () => r.f32()), m = Math.min(got || all, Math.floor(d[1] / 4 / n)); need(n > 1 && m > 0);
  const row = (i: number) => { r.seek(d[0] + i * n * 4); return f64(n, () => r.f32()); }, x = unit === 1 ? laser > 0 ? RAMAN : WAVE : unit === 2 ? NM : unit === 3 ? NM : unit === 4 ? 'Energy (eV)' : '', about = facts({ Title: title === 'Simple mapping measurement 1' ? '' : title, Laser: laser > 0 ? `${Math.round(1e7 / laser)} nm` : '', Spectra: m > 1 ? m : undefined }), also: NonNullable<Opened['also']> = [];
  const photo = at.get('WHTL'); if (photo && b[photo[0]] === 0xff && b[photo[0] + 1] === 0xd8) also.push({ name: 'Microscope', view: { kind: 'image', w: 0, h: 0, blob: { type: 'image/jpeg', data: b.slice(photo[0], photo[0] + photo[1]) } } }); if (m === 1) return { view: chart({ lines: [{ x: xAll, y: row(0) }], x, y: 'Intensity' }), facts: about, also };
  const map = at.get('WMAP'); let w = 0, h = 0, down = false; if (map) { r.seek(map[0]); const kind = r.u32(); r.skip(4 + 24); w = r.u32(); h = r.u32(); down = !!(kind & 2); }
  const mean = new Float64Array(n), sum = new Float64Array(m); for (let i = 0; i < m; i++) { r.seek(d[0] + i * n * 4); let lo = Infinity, t = 0; for (let k = 0; k < n; k++) { const v = r.f32(); mean[k] += v / m; t += v; if (v < lo) lo = v; } sum[i] = t - lo * n; }
  const k = Math.max(1, Math.ceil(m / 60)), few: Line[] = []; for (let i = 0; i < m; i += k) few.push({ x: xAll, y: row(i) }); const curves = chart({ lines: few, x, y: 'Intensity' });
  if (w > 1 && h > 1 && w * h >= m && w * h < 4e7 && w * h < m * 2) { const q = new Float64Array(w * h).fill(NaN); for (let i = 0; i < m; i++) q[down ? i % h * w + Math.floor(i / h) : i] = sum[i]; const s = Array.from(sum).sort((p, o) => p - o); return { view: { kind: 'image', w, h, rgba: paint(q, s[Math.floor(m * .01)], s[Math.floor(m * .99)], .9), pixelated: Math.max(w, h) < 300 }, facts: { ...about, Map: `${w} × ${h}` }, also: [{ name: 'Mean spectrum', view: chart({ lines: [{ x: xAll, y: mean }], x, y: 'Intensity' }) }, { name: 'Spectra', view: curves }, ...also] }; }
  return { view: curves, facts: about, also: [{ name: 'Mean', view: chart({ lines: [{ x: xAll, y: mean }], x, y: 'Intensity' }) }, ...also] };
}

const camera = (z: Nums, w: number, h: number, sx: number, sy: number): View => { const s: number[] = [], k = Math.max(1, Math.floor(z.length / 50000)); for (let i = 0; i < z.length; i += k) s.push(z[i]); s.sort((p, q) => p - q); const lo = s[Math.floor(s.length * .01)], hi = s[Math.floor(s.length * .998)], rgba = new Uint8ClampedArray(z.length * 4); for (let i = 0; i < z.length; i++) { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = Math.max(0, Math.min(1, (z[i] - lo) / (hi - lo || 1))) ** .7 * 255; rgba[i * 4 + 3] = 255; } return { kind: 'image', w, h, rgba, aspect: sx / sy || 1 }; };
const binned = (z: Nums, w: number, h: number) => { const o = new Float64Array(w); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[x] += z[y * w + x]; return o; };

/* Andor cameras: lines of text, then numbers. */
export function sif(b: Bytes): Opened {
  const head = latin(b.subarray(0, Math.min(b.length, 65536))), i = head.search(/Pixel number655\d\d /); need(i > 0, 'This file is damaged.'); let p = i + 12; const line = () => { const e = b.indexOf(10, p); if (e < 0) throw new Error('This file is damaged.'); const s = latin(b.subarray(p, e)); p = e + 1; return s; };
  const a = nums(line()), frames = cap(a[5], 1e6), subs = cap(a[4] || 1, 1000), size = cap(a[7] ?? 0, 3e8), boxes: number[][] = []; for (let k = 0; k < Math.max(1, subs); k++) boxes.push(nums(line()));
  for (let k = 0; k < frames; k++) line(); if (b[p] === 48 && b[p + 1] === 10) p += 2; else if (b[p] === 49 && b[p + 1] === 10) { p += 2; for (let k = 0; k < frames; k++) line(); }
  const [, x0, y1, x1, y0, by, bx] = boxes[0], w = Math.floor((x1 - x0 + 1) / (bx || 1)), h = Math.floor((y1 - y0 + 1) / (by || 1)); need(w > 0 && h > 0 && w * h <= size + 1, 'This file is damaged.'); if (p + w * h * 4 > b.length) throw new RangeError('past the end');
  const r = new Reader(b, true, p), n = w * h, first = f64(n, () => r.f32()), cal = [...head.slice(0, i).matchAll(/\n65540 [\s\S]*?\n([^\n]+)\n/g)].map(m => nums(m[1])).find(v => v.length === 4 && (v[1] !== 1 || v[0] !== 0)), laser = +(/\n0 1 0 0\n0 1 0 0\n([\d.]+)\n/.exec(head)?.[1] ?? 0), at = f64(w, k => { const q = x0 + k * (bx || 1); return cal ? cal[0] + cal[1] * q + cal[2] * q * q + cal[3] * q * q * q : q; });
  const raman = /\d\nRaman shift/i.test(head) && cal && laser > 0, x = raman ? at.map(v => 1e7 / laser - 1e7 / v) : at, xl = raman ? RAMAN : cal ? NM : 'Pixel', cam = head.split('\n')[3]?.trim(), when = nums(head.split('\n')[2] ?? '')[4], about = facts({ Camera: cam, Size: h > 1 ? `${w} × ${h}` : undefined, Frames: frames > 1 ? frames : undefined, Date: when > 1e8 && when < 5e9 ? new Date(when * 1000).toISOString().slice(0, 10) : undefined });
  if (h === 1) { const out: Line[] = [{ x, y: first }]; for (let k = 1; k < Math.min(frames, 200) && r.left >= n * 4; k++) out.push({ x, y: f64(n, () => r.f32()) }); return { view: chart({ lines: out, x: xl, y: 'Counts' }), facts: about }; }
  // The first row is the bottom one.
  const turn = new Float64Array(n); for (let y = 0; y < h; y++) turn.set(first.subarray((h - 1 - y) * w, (h - y) * w), y * w); return { view: camera(turn, w, h, bx || 1, by || 1), facts: about, also: [{ name: 'Summed', view: chart({ lines: [{ x, y: binned(first, w, h) }], x: xl, y: 'Counts' }) }] };
}

/* Princeton Instruments, WinSpec and LightField. */
export function spe(b: Bytes): Opened {
  const r = new Reader(b), w = r.seek(42).u16(), h = r.seek(656).u16(), t = r.seek(108).i16(), n = Math.max(1, cap(r.seek(1446).i32(), 1e7)), ver = r.seek(1992).f32(), size = [4, 4, 2, 2, 0, 8, 1, 0, 4][t]; need(size && w && h, 'This file is damaged.'); const read = () => { switch (t) { case 0: return r.f32(); case 1: return r.i32(); case 2: return r.i16(); case 3: return r.u16(); case 5: return r.f64(); case 6: return r.u8(); default: return r.u32(); } };
  let x: Float64Array | null = null, xl = 'Pixel', regions: { w: number; h: number }[] = [{ w, h }], gap = 0, date = new Reader(b, true, 20).text(10).trim(); if (ver >= 3) { const at = r.seek(678).u64(), s = at && at < b.length ? decodeText(b.subarray(at)) : ''; const wl = /<Wavelength\b[^>]*>([^<]*)<\/Wavelength>/.exec(s); if (wl) { x = Float64Array.from(nums(wl[1])); xl = NM; } date = /created="([^"T]*)/.exec(s)?.[1] ?? ''; const list = [...s.matchAll(/<DataBlock\b[^>]*type="Region"[^>]*>/g)].map(m => ({ w: +(/ width="(\d+)"/.exec(m[0])?.[1] ?? 0), h: +(/ height="(\d+)"/.exec(m[0])?.[1] ?? 0) })).filter(q => q.w && q.h); if (list.length) regions = list; const f = /<DataBlock\b[^>]*type="Frame"[^>]*>/.exec(s)?.[0] ?? '', q = +(/ stride="(\d+)"/.exec(f)?.[1] ?? 0), z = +(/ size="(\d+)"/.exec(f)?.[1] ?? 0); gap = Math.max(0, q - z); }
  else if (b[3098] === 1) { const order = b[3101], c = [0, 1, 2, 3, 4, 5].map(i => r.seek(3263 + i * 8).f64()); if (order && c[1]) { x = f64(w, i => c.slice(0, order + 1).reduce((a, k, j) => a + k * (i + 1) ** j, 0)); xl = NM; } }
  if (x && x.some(v => v < 0)) { x = null; xl = 'Pixel'; }
  r.seek(4100); const parts: { z: Float64Array; w: number; h: number }[] = [], lines: Line[] = []; for (let f = 0; f < Math.min(n, 200); f++) { for (const q of regions) { if (r.left < q.w * q.h * size) { if (!parts.length) throw new RangeError('past the end'); f = n; break; } const z = f64(cap(q.w * q.h, 2e8), read); if (!f) parts.push({ z, ...q }); if (q.h === 1) lines.push({ x: x?.length === q.w ? x : span(q.w, 1, q.w), y: z }); } r.skip(gap); }
  const about = facts({ Size: parts[0].h > 1 ? `${parts[0].w} × ${parts[0].h}` : undefined, Frames: n > 1 ? n : undefined, Regions: regions.length > 1 ? regions.length : undefined, Date: date }); if (lines.length && parts[0].h === 1) return { view: chart({ lines, x: xl, y: 'Counts' }), facts: about };
  const P = parts[0], sum = (q: typeof P) => ({ x: x?.length === q.w ? x : span(q.w, 1, q.w), y: binned(q.z, q.w, q.h) }); return { view: camera(P.z, P.w, P.h, 1, 1), facts: about, also: [...parts.slice(1, 3).map((q, i) => ({ name: `Region ${i + 2}`, view: camera(q.z, q.w, q.h, 1, 1) })), { name: 'Summed', view: chart({ lines: [sum(P)], x: xl, y: 'Counts' }) }] };
}

/* Compound files, just enough to reach a stream by name. */
export function ole(b: Bytes) {
  const r = new Reader(b); if (r.seek(0).u32() !== 0xe011cfd0) throw new Error('not a compound file'); const S = 1 << r.seek(30).u16(), M = 1 << r.u16(); if (S < 128 || S > 65536 || M > S) throw new Error('This file is damaged.'); const dirAt = r.seek(48).u32(), min = r.seek(56).u32(), miniFat = r.u32(); r.skip(4); const more = r.u32(), sec = (i: number) => b.subarray((i + 1) * S, (i + 2) * S), list: number[] = []; r.seek(76); for (let i = 0; i < 109; i++) { const v = r.u32(); if (v < 0xfffffffa) list.push(v); }
  for (let d = more, g = 0; d < 0xfffffffa && g < 1e4; g++) { const q = new Reader(sec(d)); for (let i = 0; i < S / 4 - 1; i++) { const v = q.u32(); if (v < 0xfffffffa) list.push(v); } d = q.u32(); } const fat: number[] = []; for (const f of list) { const q = new Reader(sec(f)); while (!q.end) fat.push(q.u32()); }
  const chain = (at: number, t: number[], get: (i: number) => Bytes, unit: number) => { const o: Bytes[] = []; for (let i = at, g = 0; i < 0xfffffffa && g <= t.length; g++) { const s = get(i); if (!s.length) break; o.push(s); i = t[i] ?? 0xffffffff; } const out = new Uint8Array(o.length * unit); o.forEach((s, k) => out.set(s, k * unit)); return out; };
  const dir = chain(dirAt, fat, sec, S), mf: number[] = []; { const q = new Reader(chain(miniFat, fat, sec, S)); while (q.left > 3) mf.push(q.u32()); } const files = new Map<string, { at: number; n: number }>(); let root = { at: 0xfffffffe, n: 0 }; for (let p = 0; p + 128 <= dir.length; p += 128) { const q = new Reader(dir, true, p), n = new Reader(dir, true, p + 64).u16(); if (!n || n > 64) continue; const name = new TextDecoder('utf-16le').decode(q.bytes(n - 2)), e = { at: new Reader(dir, true, p + 116).u32(), n: new Reader(dir, true, p + 120).u32() }; if (dir[p + 66] === 5) root = e; else if (dir[p + 66] === 2) files.set(name, e); }
  const mini = chain(root.at, fat, sec, S); return (name: string) => { const e = files.get(name); return e ? (e.n < min ? chain(e.at, mf, i => mini.subarray(i * M, (i + 1) * M), M) : chain(e.at, fat, sec, S)).subarray(0, e.n) : null; };
}
/** JASCO keeps one stream of numbers and one that says how to cut it. */
const JY: Record<number, string> = { 3: 'Absorbance', 14: 'Fluorescence', 4097: 'Circular dichroism (mdeg)', 8193: 'Detector voltage (V)' };
export function jws(b: Bytes): Opened {
  const get = ole(b), info = new Reader(need(get('DataInfo'))), data = new Reader(need(get('Y-Data'))); info.seek(12); const ch = cap(info.u32(), 16); info.skip(4); const n = cap(info.u32(), 1e7), a = info.f64(), z = info.f64(), d = info.f64(); const xu = info.u32(); const yu = Array.from({ length: ch }, () => info.u32()); need(ch && n > 1 && n * 4 <= data.b.length); const x = Math.abs(d) * (n - 1) > Math.abs(z - a) * 1.01 ? span(n, a, z) : f64(n, i => a + i * Math.sign(z - a || 1) * Math.abs(d));
  const wide = (xu & 0xffff) === 0x100, xl = wide ? WAVE : NM, p: Plot[] = []; for (let c = 0; c < ch && data.left >= n * 4; c++) p.push({ title: (JY[yu[c]] ?? 'Signal').replace(/ \(.*/, ''), x: xl, y: JY[yu[c]] ?? 'Signal', flip: wide, lines: [{ x, y: f64(n, () => data.f32()) }] }); return plots(p, facts({ Range: `${Math.round(Math.min(a, z))} to ${Math.round(Math.max(a, z))} ${wide ? 'cm⁻¹' : 'nm'}` }));
}

/** The Raman Open Database writes its spectra as CIF. */
export function rod(b: Bytes): Opened {
  const s = decodeText(b), i = s.search(/loop_\s+_raman_spectrum\./i), l = s.slice(need(i >= 0 && i + 1) - 1).split(/\r?\n/).slice(1), names: string[] = [], rows: number[][] = []; for (const t of l) { const u = t.trim(); if (/^_/.test(u) && !rows.length) names.push(u.toLowerCase()); else if (/^[-\d.]/.test(u)) rows.push(nums(u)); else if (rows.length) break; }
  const x = Math.max(0, names.findIndex(t => /raman_shift/.test(t))), y = Math.max(1, names.findIndex(t => /intensity/.test(t))), get = (k: string) => new RegExp(`^${k}\\s+(.+)$`, 'm').exec(s)?.[1].replace(/^'|'$/g, '').trim(); need(rows.length > 1); return { view: chart({ lines: [{ x: f64(rows.length, k => rows[k][x]), y: f64(rows.length, k => rows[k][y]) }], x: RAMAN, y: 'Intensity' }), facts: facts({ Sample: get('_chemical_name_mineral') ?? get('_chemical_name_common') ?? get('_chemical_name_systematic'), Formula: get('_chemical_formula_sum'), Laser: get('_raman_measurement_device.excitation_laser_wavelength') ? `${get('_raman_measurement_device.excitation_laser_wavelength')} nm` : '' }) };
}

/** AnIML: series, some of which are the axis of the others. */
export async function animl(b: Bytes): Promise<Opened> {
  const { base64, numbers } = await import('./mass.ts'), root = Xml.parse(decodeText(b)), out: Plot[] = [];
  const unit = (s: Xml) => `${s.attr.name ?? ''}${s.one('Unit')?.attr.label ? ` (${s.one('Unit')!.attr.label})` : ''}`;
  let generated = 0;
  for (const set of root.all('SeriesSet')) {
    const read = (s: Xml): Nums => {
      const t = s.attr.seriesType ?? '', e = s.one('EncodedValueSet'), v = s.one('IndividualValueSet'), a = s.one('AutoIncrementedValueSet');
      if (e) return numbers(base64(e.text), /64|Long/.test(t) ? 64 : 32, true, /Int|Long/.test(t));
      if (v) return Float64Array.from(v.nodes, q => { const value = q.text.trim(); return value && Number.isFinite(+value) ? +value : NaN; });
      if (a) {
        const n = Number(set.attr.length);
        need(Number.isInteger(n) && n > 0, 'This file is damaged.');
        cap(n, 1e7); cap(generated += n, 2e7);
        const q = +(a.one('StartValue')?.text ?? 0), d = +(a.one('Increment')?.text ?? 1);
        return f64(n, i => q + i * d);
      }
      return new Float64Array();
    };
    const list = set.of('Series'), ax = list.find(s => s.attr.dependency === 'independent');
    const ys = list.filter(s => s.attr.dependency !== 'independent' && !/String|Boolean|DateTime|PNG|SVG|EmbeddedXML/.test(s.attr.seriesType ?? ''));
    if (!ax || !ys.length) continue;
    const units = ys.map(s => s.one('Unit')?.attr.label ?? ''), shared = units.every(u => u === units[0]);
    const x = read(ax), lines = ys.map(s => ({ name: ys.length === 1 ? undefined : shared ? s.attr.name : unit(s), x, y: read(s) }));
    const u = unit(ax), y = ys.length === 1 ? unit(ys[0]) : shared ? units[0] : '';
    out.push({ title: set.attr.name, lines, x: u, y, bars: /peaktable/i.test(ax.attr.plotScale ?? '') || /peak/i.test(set.attr.name ?? '') || /mass.*charge|m\/z/i.test(u), flip: /wavenumber|cm-1|1\/cm|ppm|chemical shift/i.test(u) });
  }
  if (!out.length) { const rows: Cell[][] = [['Step', 'Name', 'Value', 'Unit']]; for (const e of root.all('ExperimentStep')) for (const p of e.all('Parameter')) { const v = p.nodes.find(q => q.tag !== 'Unit' && !q.is('Unit'))?.text.trim() ?? ''; rows.push([e.attr.name ?? '', p.attr.name ?? '', v !== '' && Number.isFinite(+v) ? +v : v, p.one('Unit')?.attr.label ?? '']); } need(rows.length > 1); return { view: { kind: 'table', sheets: [{ name: 'Results', rows, header: true }] }, facts: facts({ Sample: root.find('Sample')?.attr.name }) }; }
  return plots(out, facts({ Sample: root.find('Sample')?.attr.name, Method: root.find('Method')?.attr.name, Points: range(out.map(p => p.lines[0].x.length))[1] }));
}
