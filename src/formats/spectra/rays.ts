import type { Bytes, Cell, Opened } from '../../core/types.ts';
import { Reader, Xml, Zip, decodeText } from '../../core/bytes.ts';
import { cap, chart, f64, facts, heat, latin, need, nums, plots, span, type Line, type Plot } from './plot.ts';

const TT = '2θ (°)', KEV = 'Energy (keV)', lines = (b: Bytes) => decodeText(b).split(/\r\n|\r|\n/), theta = (s: string) => /^2\s*-?theta$|^twotheta$|^coupled|^2theta/i.test(s.trim()) ? TT : /^(omega|theta|th)$/i.test(s.trim()) ? 'ω (°)' : /^phi$/i.test(s.trim()) ? 'φ (°)' : /^(chi|psi)$/i.test(s.trim()) ? 'χ (°)' : s.trim();
interface Scan { x: Float64Array; y: Float64Array; axis: string; at?: number; name?: string }
/** One scan is a curve, a few share the axis, many side by side are a map. */
async function scans(all: Scan[], about: Record<string, string | number | undefined>, across = ''): Promise<Opened> {
  const s = all.filter(q => q.x.length > 1 && q.x.length === q.y.length); need(s.length); const a = s[0].axis, same = s.filter(q => q.axis === a), n = s[0].x.length, tidy = same.length > 7 && same.every(q => Math.abs(q.x.length - n) < 2 && Math.abs(q.x[0] - s[0].x[0]) < Math.abs(s[0].x[n - 1] - s[0].x[0]) * .5), k = Math.max(1, Math.ceil(same.length / 120)), curves = chart({ lines: same.filter((_, i) => i % k === 0).map(q => ({ name: same.length > 1 && same.length < 9 ? q.name : undefined, x: q.x, y: q.y })), x: a, y: 'Intensity' }), f = facts({ Scans: s.length > 1 ? s.length : undefined, ...about });
  if (!tidy) return { view: curves, facts: f };
  // Scans that start a little later each time keep their own place on the map.
  let lo = Infinity, hi = -Infinity; for (const q of same) { lo = Math.min(lo, q.x[0], q.x[q.x.length - 1]); hi = Math.max(hi, q.x[0], q.x[q.x.length - 1]); } const d = Math.abs(s[0].x[n - 1] - s[0].x[0]) / (n - 1), w = cap(Math.min(4000, Math.round((hi - lo) / d) + 1), 4000), rows = same.every(q => q.at !== undefined) ? [...same].sort((p, q) => p.at! - q.at!) : same, z = new Float64Array(w * rows.length); rows.forEach((q, r) => { for (let i = 0; i < q.x.length; i++) z[r * w + Math.min(w - 1, Math.round((q.x[i] - lo) / (hi - lo) * (w - 1)))] = q.y[i]; });
  const y0 = rows[0].at, y1 = rows[rows.length - 1].at; return { view: await heat({ z, w, h: rows.length, x: [lo, hi], y: y0 !== undefined && y1 !== undefined && y1 > y0 ? [y0, y1] : [1, rows.length], xl: a, yl: y0 !== undefined && y1! > y0 ? across : 'Scan' }, .35), facts: f, also: [{ name: 'Scans', view: curves }] };
}

export async function xrdml(b: Bytes): Promise<Opened> {
  const r = Xml.parse(decodeText(b)), out: Scan[] = []; let across = ''; for (const m of r.all('xrdMeasurement')) for (const s of m.all('scan')) {
    const d = s.find('dataPoints'), v = d?.one('counts') ?? d?.one('intensities'); if (!d || !v) continue; const y = Float64Array.from(nums(v.text)), pos = d.of('positions'), axis = s.attr.scanAxis ?? '', pick = pos.find(p => p.one('startPosition') || p.one('listPositions')) ?? pos[0], still = pos.filter(p => p !== pick); if (!pick || !y.length) continue;
    const att = d.one('beamAttenuationFactors'); if (att && d.one('counts')) { const f = nums(att.text); if (f.length === y.length) for (let i = 0; i < y.length; i++) y[i] *= f[i]; }
    const list = pick.one('listPositions'), a = +(pick.one('startPosition')?.text ?? 0), z = +(pick.one('endPosition')?.text ?? 0), stepped = m.attr.measurementAxis ?? '', other = still.find(p => stepped && p.attr.axis?.toLowerCase().includes(stepped.toLowerCase())) ?? still.find(p => p.attr.axis === 'Omega'), at = other ? +(other.one('commonPosition')?.text ?? other.one('startPosition')?.text ?? NaN) : NaN; if (other) across = theta(other.attr.axis ?? '');
    out.push({ x: list ? Float64Array.from(nums(list.text)) : span(y.length, a, z), y, axis: theta(pick.attr.axis ?? axis), at: Number.isNaN(at) ? undefined : at }); }
  const k = r.find('kAlpha1')?.text; return scans(out, { Sample: r.find('sample')?.one('name')?.text || r.find('sample')?.one('id')?.text, Anode: r.find('anodeMaterial')?.text, Wavelength: k && +k ? `${+(+k).toFixed(4)} Å` : undefined, Date: r.find('startTimeStamp')?.text.slice(0, 10) }, across);
}
export async function brml(b: Bytes): Promise<Opened> {
  const z = new Zip(b), f = z.list().filter(e => /RawData\d+\.xml$/.test(e.path)).sort((p, q) => p.path.localeCompare(q.path, 'en', { numeric: true })).slice(0, 2000), out: Scan[] = []; let when = '', across = '';
  for (const e of f) { const s = await z.text(e.path); when ||= /<TimeStampStarted>([^<T]*)/.exec(s)?.[1] ?? ''; for (const r of s.split('<DataRoute ').slice(1)) {
    const data = [...r.matchAll(/<Datum>([^<]*)<\/Datum>/g)].map(m => m[1].split(',').map(Number)); if (!data.length) continue; const ax = [...(/<ScanAxes>([\s\S]*?)<\/ScanAxes>/.exec(r)?.[1] ?? '').matchAll(/<ScanAxisInfo\b[^>]*AxisName="([^"]*)"[^>]*VisibleName="([^"]*)"[\s\S]*?<Reference>([^<]*)<\/Reference>\s*<Start>([^<]*)<\/Start>\s*<Stop>([^<]*)<\/Stop>\s*<Increment>([^<]*)</g)].map(m => ({ n: m[2] || m[1], r: +m[3], a: +m[4], z: +m[5], d: +m[6] })), one = ax.find(q => q.z !== q.a) ?? ax[0], n = data.length; if (!one) continue;
    // A still picture of a line detector: one row holds the whole scan.
    if (n === 1) { const m = Math.round((one.z - one.a) / one.d); if (m > 1 && data[0].length >= m) out.push({ x: f64(m, i => one.r + one.a + i * one.d), y: Float64Array.from(data[0].slice(-m)), axis: theta(one.n) }); continue; }
    // The columns are not named; the one that starts where the axis starts is the axis.
    const c = data[0].findIndex((v, i) => i > 0 && Math.abs(v - one.a) < 1e-3 && Math.abs(data[n - 1][i] - v) > 1e-9); const last = data[0].length - 1, y = f64(n, i => data[i][last]), w = ax.find(q => q !== one && /omega|theta/i.test(q.n)); if (w) across = theta(w.n); out.push({ x: c > 0 ? f64(n, i => data[i][c]) : span(n, one.a, one.z), y, axis: theta(one.n), at: w?.a }); } }
  return scans(out, { Date: when }, across);
}
export async function rasx(b: Bytes): Promise<Opened> {
  const z = new Zip(b), f = z.list().filter(e => /Data\d+\/Profile\d+\.txt$/.test(e.path)).sort((p, q) => p.path.localeCompare(q.path, 'en', { numeric: true })).slice(0, 2000), out: Scan[] = [], about: Record<string, string> = {}; let across = '';
  for (const [i, e] of f.entries()) { const v = (await z.text(e.path)).replace(/^\ufeff/, '').split(/\r?\n/).map(nums).filter(t => t.length > 1), c = await z.text(e.path.replace(/Profile(\d+)\.txt/, 'MesurementConditions$1.xml')).catch(() => ''), axis = /<AxisName>([^<]*)/.exec(c)?.[1] ?? 'TwoTheta', om = new RegExp(`Name="${/^2|two/i.test(axis) ? 'Omega' : 'TwoTheta'}"[^>]*?Position="([-\\d.]+)"`).exec(c.replace(/\s+/g, ' ')); if (!i) { about.Sample = /<SampleName>([^<]*)/.exec(c)?.[1] ?? ''; about.Instrument = /<SystemName>([^<]*)/.exec(c)?.[1] ?? ''; about.Anode = /<TargetName>([^<]*)/.exec(c)?.[1] ?? ''; } if (om) across = /^2|two/i.test(axis) ? 'ω (°)' : TT; out.push({ x: f64(v.length, k => v[k][0]), y: f64(v.length, k => v[k][1] * (v[k][2] || 1)), axis: /^(2theta|twotheta)/i.test(axis.replace('/', '')) ? TT : theta(axis), at: om ? +om[1] : undefined }); }
  return scans(out, about, across);
}
export function ras(b: Bytes): Promise<Opened> {
  const out: Scan[] = [], h: Record<string, string> = {}; let v: number[][] | null = null; for (const l of lines(b)) { const m = /^\*(\S+)\s+"(.*)"/.exec(l); if (m) h[m[1]] ??= m[2]; else if (l.startsWith('*RAS_INT_START')) v = []; else if (l.startsWith('*RAS_INT_END') && v) { const q = v; out.push({ x: f64(q.length, i => q[i][0]), y: f64(q.length, i => q[i][1] * (q[i][2] || 1)), axis: theta((h.MEAS_SCAN_AXIS_X ?? '').replace(/^2-?theta.*/i, '2theta').replace(/^twotheta.*/i, '2theta')) || TT }); v = null; } else if (v) { const q = nums(l); if (q.length > 1) v.push(q); } }
  return scans(out, { Sample: h.FILE_SAMPLE, Anode: h.HW_XG_TARGET_NAME, Date: h.MEAS_SCAN_START_TIME });
}
/** DIFFRAC, four generations under one ending. */
export async function brukerRaw(b: Bytes): Promise<Opened> {
  const r = new Reader(b), v = latin(b.subarray(0, 7)), out: Scan[] = []; let sample = '', date = '';
  if (v === 'RAW1.01') { const n = cap(r.seek(12).u32(), 1e5); date = r.text(10); sample = new Reader(b, true, 326).text(60, 'windows-1252'); let p = 712; for (let i = 0; i < n && p + 304 <= b.length; i++) { r.seek(p); const hl = r.u32(), m = r.u32(), th = r.f64(), tt = r.f64(), step = r.seek(p + 176).f64(), kind = r.seek(p + 0xc4).u32(), more = r.seek(p + 256).u32(), start = kind === 2 ? th : tt; r.seek(p + hl + more); if (m * 4 > r.left) break; out.push({ x: f64(m, k => start + k * step), y: f64(m, () => r.f32()), axis: kind === 2 ? 'ω (°)' : TT }); p = r.pos; } }
  else if (v === 'RAW4.00') { date = new Reader(b, true, 12).text(10); r.seek(61); let g = 0; while (r.left > 8 && g++ < 1e5) { const p = r.pos, t = r.u32(), l = r.u32(); if (t === 0 || t === 160) { if (p + 160 > b.length) break; const kind = new Reader(b, true, p + 32).text(24), start = r.seek(p + 72).f64(), step = r.f64(), m = r.u32(), size = r.seek(p + 136).u32(), more = r.u32(); if (size < 4 || size > 64) break; r.seek(p + 160 + more); if (m * size > r.left) break; const at = r.pos; out.push({ x: f64(m, k => start + k * step), y: f64(m, k => r.seek(at + k * size).f32()), axis: theta(kind.replace(/^(un)?locked coupled.*/i, '2theta').replace(/^2theta.*/i, '2theta')) || TT }); r.seek(at + m * size); } else { if (l < 8) break; if (t === 10 && new Reader(b, true, p + 12).text(24) === 'SAMPLEID') sample = new TextDecoder().decode(b.subarray(p + 36, p + l)); r.seek(p + l); } } }
  else if (v.startsWith('RAW2')) { const n = r.seek(4).u16(); date = new Reader(b, true, 168).text(10); let p = 256; for (let i = 0; i < n && p + 48 <= b.length; i++) { r.seek(p); const hl = r.u16(), m = r.u16(); r.skip(4); r.f32(); const step = r.f32(), a = r.f32(); r.seek(p + hl); if (!hl || m * 4 > r.left) break; out.push({ x: f64(m, k => a + k * step), y: f64(m, () => r.f32()), axis: TT }); p = r.pos; } }
  else { let p = 4; for (let i = 0; i < 1000 && p + 152 <= b.length; i++) { r.seek(p); const m = r.u32(); r.f32(); const step = r.f32(); r.skip(4); const a = r.f32(); const more = r.seek(p + 148).u32(); r.seek(p + 152); if (!m || m * 4 > r.left) break; out.push({ x: f64(m, k => a + k * step), y: f64(m, () => r.f32()), axis: TT }); p = r.pos; if (!more) break; } }
  return scans(out, { Sample: sample, Date: date });
}
/** The text twin of the raw file. */
export function uxd(b: Bytes): Promise<Opened> {
  const out: Scan[] = [], h: Record<string, string> = {}; let v: number[] = [], pair = false; const end = () => { if (v.length) { const a = +(h._START ?? h._2THETA ?? 0), d = +(h._STEPSIZE ?? 1), q = v, m = pair ? q.length >> 1 : q.length; out.push({ x: f64(m, i => pair ? q[i * 2] : a + i * d), y: f64(m, i => pair ? q[i * 2 + 1] : q[i]), axis: /THETA/i.test(h._DRIVE ?? '') && !/2THETA/i.test(h._DRIVE) ? 'ω (°)' : TT }); } v = []; };
  for (const l of lines(b)) { const t = l.trim(); if (!t || t[0] === ';') continue; if (t[0] === '_') { if (v.length) end(); const e = t.indexOf('='); if (e > 0) h[t.slice(0, e).trim()] = t.slice(e + 1).trim().replace(/^'|'$/g, ''); else pair = /^_2THETA(COUNTS|CPS|COUNTSTIME)/.test(t); } else for (const n of nums(t)) v.push(n); } end();
  return scans(out, { Sample: h._SAMPLE, Anode: h._ANODE, Date: h._DATEMEASURED });
}
export function udf(b: Bytes): Promise<Opened> {
  const s = decodeText(b), i = s.search(/^\s*RawScan\s*$/m), get = (k: string) => new RegExp(`^${k}\\s*,\\s*(.*?)\\s*,?\\s*/?\\s*$`, 'm').exec(s)?.[1] ?? '', [a, z] = nums(get('DataAngleRange')), d = nums(get('ScanStepSize'))[0], y = Float64Array.from(nums(s.slice(need(i > 0 && i + 1)).replace(/^.*\n/, '').replace('/', ''))); return scans([{ x: d ? f64(y.length, k => a + k * d) : span(y.length, a, z), y, axis: TT }], { Sample: get('SampleIdent'), Anode: get('Anode').replace(/,.*/, ''), Date: get('FileDateTime') });
}

/** Two or more columns of numbers, as every diffractometer and spectrometer can export. */
export function columns(b: Bytes, ext: string): Opened {
  const all = lines(b), blocks: { note: string[]; v: number[][] }[] = []; let cur = { note: [] as string[], v: [] as number[][] }; for (const l of all) { const t = l.trim(); if (!t) continue; const v = /^[-+.\d]/.test(t) ? nums(t) : []; if (v.length > 1 && /^[-+\d.eE\s,;]+$/.test(t)) cur.v.push(v); else { if (cur.v.length > 2) { blocks.push(cur); cur = { note: [], v: [] }; } cur.note.push(t.replace(/^[#;!%*'"/\s]+/, '')); } } if (cur.v.length > 2) blocks.push(cur); need(blocks.length);
  const deg = ['xy', 'xye', 'xyd', 'chi'].includes(ext), out: Plot[] = blocks.map(q => { const note = q.note.join('\n'), region = /^Region:\s*(.+)$/m.exec(note)?.[1].trim(), xps = !!region || /binding energy|kinetic energy/i.test(note), be = /binding energy/i.test(note) && !/values in kinetic/i.test(note), lo = q.v[0][0], hi = q.v[q.v.length - 1][0], line: Line = { x: f64(q.v.length, i => q.v[i][0]), y: f64(q.v.length, i => q.v[i][1] ?? NaN) }; return { title: region ?? q.note.find(Boolean), lines: [line], x: xps ? be ? 'Binding energy (eV)' : 'Kinetic energy (eV)' : ext === 'dpt' ? 'Wavenumber (cm⁻¹)' : deg && Math.min(lo, hi) >= 0 && Math.max(lo, hi) <= 180 ? TT : '', y: 'Intensity', flip: (xps && be) || ext === 'dpt' }; });
  const n = blocks[0].note.join('\n'), about = facts({ Method: /^Analysis Method:\s*(.+)$/m.exec(n)?.[1], Date: /^Acquisition Date:\s*(.+)$/m.exec(n)?.[1], Points: out.length === 1 ? blocks[0].v.length : undefined }), names = new Set(out.map(p => p.title)); if (names.size > 1 && names.size < out.length) { const by = new Map<string, Plot>(); for (const p of out) { const q = by.get(p.title ?? ''); if (q) q.lines.push(...p.lines); else by.set(p.title ?? '', p); } return plots([...by.values()], about); } return plots(out, about);
}

/** ISO 14976, a list of lines whose meaning depends on the lines before it. */
export function vamas(b: Bytes): Opened {
  const l = lines(b); let p = l.findIndex(t => t.startsWith('VAMAS Surface Chemical Analysis Standard Data Transfer Format')) + 1; need(p > 0); const next = () => { if (p >= l.length) throw new RangeError('past the end'); return l[p++].trim(); }, int = () => { const v = +next(); if (!Number.isFinite(v)) throw new Error('This file is damaged.'); return v; }, skip = (n: number) => { p += cap(n, l.length); };
  const inst = next(), model = next(); skip(1); const exp = next(); skip(int()); const mode = next(), scan = next(); if (['MAP', 'MAPDP', 'NORM', 'SDP'].includes(mode)) skip(1); if (['MAP', 'MAPDP'].includes(mode)) skip(3); const nv = cap(int(), 100), vars = Array.from({ length: nv }, () => { const a = next(); skip(1); return a; }), ni = int(); skip(Math.abs(ni)); skip(int()); const fe = int(), fb = int(); skip(fe); const n = cap(int(), 1e5), out: (Plot & { key: string })[] = []; let hv = 0, tech = '';
  for (let i = 0; i < n; i++) {
    const id = next(); skip(1 + 7); skip(int()); tech = next(); if (['MAP', 'MAPDP'].includes(mode)) skip(2); const at = Array.from({ length: nv }, int); skip(1); const sputter = ['MAPDP', 'MAPSVDP', 'SDP', 'SDPSV'].includes(mode); if (sputter || /^(FABMS|SIMS|SNMS|ISS)/.test(tech)) skip(3); hv = int(); skip(3); if (['MAP', 'MAPDP', 'MAPSV', 'MAPSVDP', 'SEM'].includes(mode)) skip(2); if (['SEM', 'MAPSV', 'MAPSVDP'].includes(mode)) skip(6); skip(2 + 2); if (tech === 'AES diff') skip(1); skip(3 + 2 + 2); const species = next(), trans = next(); skip(1);
    if (scan !== 'REGULAR') throw new Error('Only evenly spaced scans can be read from this file.'); const xl = next(), xu = next(), a = int(), d = int(), nc = cap(int(), 50); skip(nc * 2); skip(4); if (sputter && /^(AES|EDX|ELS|UPS|XPS|XRF)/.test(tech)) skip(7); skip(3); skip(3 * int()); skip(fb); const count = cap(int(), 5e7); skip(nc * 2); const m = nc ? Math.floor(count / nc) : 0, y = new Float64Array(m); if (p + count > l.length) throw new RangeError('past the end'); for (let k = 0; k < m; k++) y[k] = +l[p + k * nc]; p += count;
    const title = [species, /^none$/i.test(trans) || trans === species ? '' : trans].filter(Boolean).join(' ') || id, be = /binding/i.test(xl); out.push({ key: `${title}|${a}|${m}`, title, x: `${xl.replace(/^./, c => c.toUpperCase()).replace(/ E/, ' e')}${xu && !/^n$/i.test(xu) ? ` (${xu})` : ''}`, y: 'Counts', flip: be, lines: [{ name: nv ? `${vars[0]} ${at[0]}` : undefined, x: f64(m, k => a + k * d), y }] });
  }
  const by = new Map<string, Plot>(); for (const q of out) { const o = by.get(q.key); if (o) o.lines.push(...q.lines); else by.set(q.key, q); } return plots([...by.values()], facts({ Method: tech, Instrument: [inst, model].find(t => t && !/not specified|unknown/i.test(t)), Experiment: /not specified/i.test(exp) ? '' : exp, Source: hv > 1 && hv < 1e6 ? `${hv} eV` : '' }));
}

/** Unlike a free list of numbers, a missing beamline reading still occupies its column. */
function scanRow(t: string): number[] {
  const row = t.trim(), fields = row.split(/[,;]/.test(row) ? /[,;]/ : /\s+/, 65537);
  cap(fields.length, 65536);
  return fields.map(q => q.trim() && Number.isFinite(+q) ? +q : NaN);
}

/** X-ray absorption: columns named in the header. */
export function xdi(b: Bytes): Opened {
  const h = new Map<string, string>(), v: (number | null)[][] = []; let labels: string[] = [], w = 0, cells = 0;
  for (const line of lines(b)) {
    const t = line.trim();
    if (t[0] === '#' || t[0] === ';') {
      const m = /^[#;]\s*([\w.]+)\s*:\s*(.*)$/.exec(t);
      if (m) h.set(m[1].toLowerCase(), m[2].trim()); else labels = t.slice(1).trim().split(/\s+/);
    } else if (t) {
      const q = scanRow(t); if (!q.some(Number.isFinite)) continue;
      cap(cells += q.length, 1e7); cap(v.length + 1, 1e6); w = Math.max(w, q.length);
      v.push(q.map(value => Number.isFinite(value) ? value : null));
    }
  }
  need(v.length > 1 && w > 1);
  const name = Array.from({ length: w }, (_, i) => h.get(`column.${i + 1}`) ?? labels[i] ?? `Column ${i + 1}`);
  const col = (i: number) => f64(v.length, k => v[k][i] ?? NaN), e = Math.max(0, name.findIndex(t => /^energy/i.test(t)));
  const find = (r: RegExp) => name.findIndex((t, i) => i !== e && r.test(t));
  const mu = find(/^(norm|mu|xmu)/i), i0 = find(/^i0/i), it = find(/^(itrans|i1)/i), fl = find(/^(ifluor|if\b)/i), x = col(e);
  const unit = name[e].split(/\s+/)[1] ?? 'eV', energy = /^energy/i.test(name[e]);
  let y: Float64Array, label = 'Absorption';
  if (mu >= 0) y = col(mu);
  else if (i0 >= 0 && it >= 0) y = f64(v.length, k => {
    const ratio = (v[k][i0] ?? NaN) / (v[k][it] ?? NaN); return ratio > 0 && Number.isFinite(ratio) ? Math.log(ratio) : NaN;
  });
  else if (i0 >= 0 && fl >= 0) {
    y = f64(v.length, k => { const ratio = (v[k][fl] ?? NaN) / (v[k][i0] ?? NaN); return Number.isFinite(ratio) ? ratio : NaN; }); label = 'Fluorescence';
  } else { const i = e === 0 ? 1 : 0; y = col(i); label = name[i]; }
  const rows: Cell[][] = [name, ...v];
  return { view: chart({ lines: [{ x, y }], x: energy ? `Energy (${unit})` : name[e], y: label }), facts: facts({ Sample: h.get('sample.name'), Element: [h.get('element.symbol'), h.get('element.edge')].filter(Boolean).join(' '), Facility: h.get('facility.name') ?? h.get('beamline.name'), Date: h.get('scan.start_time')?.slice(0, 10) }), also: [{ name: 'Numbers', view: { kind: 'table', sheets: [{ name: 'Data', rows, header: true }] } }] };
}
/** EMSA/MAS, one spectrum from an electron microscope. */
export function emsa(b: Bytes): Opened {
  const h: Record<string, string> = {}, y: number[] = [], x: number[] = []; let on = false; for (const l of lines(b)) { const m = /^#\s*([^:]+?)\s*:\s?(.*)$/.exec(l); if (m) { const k = m[1].toUpperCase().replace(/\s*-.*$/, ''); if (k === 'SPECTRUM') on = true; else if (k === 'ENDOFDATA') break; else h[k] ??= m[2].trim(); } else if (on) { const v = nums(l); if (/XY/i.test(h.DATATYPE ?? '')) { for (let i = 0; i + 1 < v.length; i += 2) { x.push(v[i]); y.push(v[i + 1]); } } else for (const q of v) y.push(q); } }
  need(y.length > 1); const a = +(h.OFFSET ?? 0), d = +(h.XPERCHAN ?? 1), u = h.XUNITS || 'eV', kind: Record<string, string> = { EDS: 'X-ray', EELS: 'Energy loss', ELS: 'Energy loss', CLS: 'Cathodoluminescence', XRF: 'X-ray fluorescence' }; return { view: chart({ lines: [{ x: x.length ? Float64Array.from(x) : f64(y.length, i => a + i * d), y: Float64Array.from(y) }], x: `${/EE?LS/i.test(h.SIGNALTYPE ?? '') ? 'Energy loss' : 'Energy'} (${u})`, y: h.YUNITS || 'Counts' }), facts: facts({ Title: h.TITLE, Kind: kind[(h.SIGNALTYPE ?? '').toUpperCase()], Beam: h.BEAMKV ? `${+h.BEAMKV} kV` : '', Date: h.DATE }) };
}
/** Beamline scans: many in one file, each with named columns. */
export function spec(b: Bytes): Opened {
  const all: { cmd: string; n: string; l: string[]; v: number[][]; width?: number }[] = []; let date = '', cells = 0;
  for (const t of lines(b)) {
    const s = all[all.length - 1];
    if (t.startsWith('#S ')) { cap(all.length + 1, 1e5); const m = /^#S\s+(\d+)\s*(.*)$/.exec(t); all.push({ n: m?.[1] ?? '', cmd: m?.[2] ?? '', l: [], v: [] }); }
    else if (t.startsWith('#L ') && s) s.l = t.slice(3).trim().split(/\s{2,}|\t/);
    else if (t.startsWith('#N ') && s) { const n = parseInt(t.slice(3), 10); if (n > 0) s.width = cap(n, 65536); }
    else if (t.startsWith('#D ')) date ||= t.slice(3).trim();
    else if (s && /^\s*(?:[-+\d.]|nan\b)/i.test(t)) { const row = scanRow(t); cap(cells += row.length, 1e7); cap(s.v.length + 1, 1e6); s.v.push(row); }
  }
  const p: Plot[] = all.filter(s => s.v.length > 1).map(s => {
    const last = (s.width ?? s.v[0].length) - 1;
    return { title: `${s.n}  ${s.cmd}`, x: s.l[0] ?? 'Column 1', y: s.l[last] ?? `Column ${last + 1}`,
      lines: [{ x: f64(s.v.length, i => s.v[i][0]), y: f64(s.v.length, i => s.v[i][last] ?? NaN) }] };
  });
  return plots(p, facts({ Date: date }));
}

/* Radiation. */
const energy = (n: number, c: number[]) => { const ok = c.length > 1 && c.slice(1).some(v => v); return { x: f64(n, i => ok ? c.reduce((a, k, j) => a + k * i ** j, 0) : i), l: ok ? KEV : 'Channel' }; };
const gamma = (y: Float64Array, c: number[], about: Record<string, string | number | undefined>): Opened => { need(y.length > 1); const e = energy(y.length, c); let t = 0; for (const v of y) t += v; return { view: chart({ lines: [{ x: e.x, y }], x: e.l, y: 'Counts' }), facts: facts({ ...about, Counts: Math.round(t) }) }; }, secs = (v?: number) => v && v > 0 ? v > 7200 ? `${+(v / 3600).toFixed(1)} h` : `${+v.toFixed(v < 100 ? 1 : 0)} s` : undefined;
export function gammaText(b: Bytes): Opened {
  const l = lines(b), h = new Map<string, string[]>(); let k = ''; for (const t of l) { if (t[0] === '$') { k = t.replace(/:.*$/, '').trim(); if (!h.has(k)) h.set(k, []); } else if (k) h.get(k)!.push(t); } const d = need(h.get('$DATA')), [a, z] = nums(d[0]), y = Float64Array.from(d.slice(1, 1 + cap(z - a + 1, d.length)).flatMap(nums)), cal = h.get('$MCA_CAL'), fit = h.get('$ENER_FIT'), c = cal ? nums(cal[1] ?? '') : fit ? nums(fit[0] ?? '') : [], t = nums(h.get('$MEAS_TIM')?.[0] ?? '');
  // A calibration of 0 1 only repeats the channel numbers.
  return gamma(y, c[0] === 0 && c[1] === 1 && !c[2] ? [] : c, { Note: h.get('$SPEC_ID')?.[0]?.replace(/^No sample description.*/, ''), Time: secs(t[0]), Date: h.get('$DATE_MEA')?.[0]?.split(' ')[0] });
}
export function iec(b: Bytes): Opened { const l = lines(b).map(t => t.slice(4)), t = nums(l[1].slice(0, 28)), n = cap(nums(l[1])[2] ?? 0, 1e6), c = l[3].match(/[-+ ]?\d\.\d+E[-+]\d+/gi)?.map(Number) ?? [], y = new Float64Array(n); for (const q of l.slice(58)) { const v = nums(q); if (v.length < 2) continue; for (let i = 1; i < v.length; i++) if (v[0] + i - 1 < n) y[v[0] + i - 1] = v[i]; } return gamma(y, c, { Time: secs(t[0]), Date: l[2].slice(0, 8).replace(/^(\d\d)\/(\d\d)\/(\d\d)$/, '$2/$1/$3'), Note: l[5].trim() }); }
export function amptek(b: Bytes): Opened {
  const l = lines(b), i = l.findIndex(t => /^<<DATA>>/.test(t)), get = (k: string) => new RegExp(`^${k}\\s*-\\s*(.*)$`, 'm').exec(l.slice(0, i).join('\n'))?.[1]; const y: number[] = []; for (const t of l.slice(need(i > 0 && i) + 1)) { if (t.startsWith('<<')) break; const v = nums(t); if (v.length) y.push(v[0]); } const a = l.findIndex(t => /^<<CALIBRATION>>/.test(t)), p: number[][] = []; if (a > 0) for (const t of l.slice(a + 1, i)) { if (t.startsWith('<<')) break; const v = nums(t); if (v.length === 2 && !/^LABEL/.test(t)) p.push(v); }
  let c: number[] = []; if (p.length > 1) { const n = p.length, sx = p.reduce((q, v) => q + v[0], 0), sy = p.reduce((q, v) => q + v[1], 0), xx = p.reduce((q, v) => q + v[0] ** 2, 0), xy = p.reduce((q, v) => q + v[0] * v[1], 0), k = (n * xy - sx * sy) / (n * xx - sx * sx); c = [(sy - k * sx) / n, k]; } return gamma(Float64Array.from(y), c, { Note: get('DESCRIPTION'), Time: secs(+(get('LIVE_TIME') ?? NaN)), Date: get('START_TIME')?.split(' ')[0] });
}
const pdp = (r: Reader, at: number) => { const a = r.seek(at).u16(true), c = r.u16(true), v = new DataView(new ArrayBuffer(4)); v.setUint32(0, (a << 16 | c) >>> 0); return v.getFloat32(0) / 4; };
export function cnf(b: Bytes): Opened {
  const r = new Reader(b), at = new Map<number, number>(); for (let i = 0; i < 64; i++) { const p = 112 + i * 48; if (p + 48 > b.length) break; const id = r.seek(p).u32(), o = r.seek(p + 10).u32(); if (!id) break; if (o < b.length && !at.has(id)) at.set(id, o); }
  const p = need(at.get(0x12000)), d = need(at.get(0x12005)), n = cap(b[p + 0xba] * 256, 65536), cal = p + 0x30 + r.seek(p + 0x22).u16(), tm = p + 0x30 + r.seek(p + 0x24).u16(), title = at.get(0x12001); need(n && d + 512 + n * 4 <= b.length, 'This file is damaged.'); r.seek(d + 512); const y = f64(n, () => r.u32()), c = [0, 1, 2, 3].map(i => pdp(r, cal + 0x44 + i * 4)), live = -Number(r.v.getBigInt64(tm + 0x11, true)) / 1e7, when = Number(r.v.getBigInt64(tm + 1, true)) / 1e4 - 3506716800000;
  // The first two channels hold the clock, not counts.
  y[0] = y[1] = 0; return gamma(y, c.every(Number.isFinite) && Math.abs(c[1]) < 1e4 ? c : [], { Sample: title ? new Reader(b, true, title + 0x30).text(64, 'windows-1252') : '', Time: secs(live), Date: when > 0 && when < 4e12 ? new Date(when).toISOString().slice(0, 10) : undefined });
}
export function accuspec(b: Bytes): Opened { const r = new Reader(b), n = 2048; r.seek(b.length - n * 4); const y = f64(n, () => r.i32()); return gamma(y, [108, 112, 116].map(p => pdp(r, p)), {}); }
export function ortec(b: Bytes): Opened { const r = new Reader(b), real = r.seek(2).i16() === 5, cal = r.seek(34).i16(), at = r.seek(60).u16(), n = cap(r.seek(64).u16(), 65535), live = r.seek(94).f32(); need(at && n && (at - 1) * 128 + n * 4 <= b.length, 'This file is damaged.'); r.seek((at - 1) * 128); const y = f64(n, () => real ? r.f32() : r.i32()); let c: number[] = []; if (cal > 0) { r.seek((cal - 1) * 128 + 20); c = [r.f32(), r.f32(), r.f32()]; if (!(c[1] > 0 && c[1] < 100)) c = []; } return gamma(y, c, { Time: secs(live) }); }
export function n42(b: Bytes): Opened {
  const r = Xml.parse(decodeText(b)), cal = new Map(r.all('EnergyCalibration').map(e => [e.attr.id ?? '', nums(e.find('CoefficientValues')?.text ?? '')])), out: { name: string; y: Float64Array; c: number[]; t: number }[] = []; const secondsOf = (s = '') => { const m = /PT(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?/.exec(s); return m ? +(m[1] ?? 0) * 3600 + +(m[2] ?? 0) * 60 + +(m[3] ?? 0) : 0; };
  const seen = (s: Xml, name: string) => { const e = s.find('ChannelData'); if (!e) return; const v = nums(e.text), zip = /CountedZeroes/i.test(e.attr.compressionCode ?? e.attr.Compression ?? ''), y: number[] = []; for (let i = 0; i < v.length; i++) { if (zip && v[i] === 0) { const n = cap(v[++i] ?? 0, 1 << 20); for (let k = 0; k < n; k++) y.push(0); } else y.push(v[i]); } if (y.length > 1) out.push({ name, y: Float64Array.from(y), c: cal.get(s.attr.energyCalibrationReference ?? '') ?? nums(s.find('Coefficients')?.text ?? ''), t: secondsOf(s.find('LiveTimeDuration')?.text ?? s.find('LiveTime')?.text) }); };
  const m = r.all('RadMeasurement'); if (m.length) for (const q of m) for (const s of q.of('Spectrum')) seen(s, q.one('MeasurementClassCode')?.text ?? ''); else for (const s of r.all('Spectrum')) seen(s, s.attr.Type ?? s.find('SourceType')?.text ?? ''); need(out.length); const maker = [r.find('RadInstrumentManufacturerName')?.text ?? r.find('Manufacturer')?.text, r.find('RadInstrumentModelName')?.text ?? r.find('InstrumentModel')?.text].filter(Boolean).join(' '); out.sort((p, q) => +/background|calib|intrinsic/i.test(p.name) - +/background|calib|intrinsic/i.test(q.name));
  return plots(out.map(q => { const e = energy(q.y.length, q.c); return { title: q.name, x: e.l, y: 'Counts', lines: [{ x: e.x, y: q.y }] }; }), facts({ Instrument: maker, Time: secs(out[0].t) }));
}

/* Agilent ChemStation. */
const pascal = (b: Bytes, at: number, wide: boolean) => new TextDecoder(wide ? 'utf-16le' : 'windows-1252').decode(b.subarray(at + 1, at + 1 + b[at] * (wide ? 2 : 1))).trim();
export function agilentCh(b: Bytes): Opened {
  const r = new Reader(b, false), v = +pascal(b, 0, false), wide = v > 99, start = (r.seek(264).i32() - 1) * 512; let t0 = r.seek(282).i32() / 6e4, t1 = r.i32() / 6e4, y: number[] = []; const max = 2e7;
  if (v === 179) { t0 = r.seek(282).f32() / 6e4; t1 = r.f32() / 6e4; r.seek(6144); const n = r.left >> 3; y = Array.from({ length: n }, () => r.f64(true)); }
  else if (v === 8 || v === 81 || v === 181) { t0 = r.seek(282).f32() / 6e4; t1 = r.f32() / 6e4; if (v === 8) { t0 = r.seek(282).i32() / 6e4; t1 = r.i32() / 6e4; } r.seek(start); let a = 0, d = 0; while (r.left > 1 && y.length < max) { const q = r.i16(); if (q === 32767) { if (r.left < 6) break; const hi = r.i16(), lo = r.u32(); a = hi * 4294967296 + lo; d = 0; y.push(a); } else { d += q; a += d; y.push(a); } } }
  else { r.seek(start); let a = 0; while (r.left > 1 && y.length < max) { if (r.u8() !== 0x10) break; const n = r.u8(); if (!n) break; for (let i = 0; i < n && r.left > 1; i++) { const q = r.i16(); if (q === -32768) { if (r.left < 4) break; a = r.i32(); } else a += q; y.push(a); } } }
  need(y.length > 1); const S = wide ? 4732 : 644, k = r.seek(S).f64(), scale = Number.isFinite(k) && k !== 0 && Math.abs(k) < 1e6 && Math.abs(k) > 1e-12 ? k : 1, unit = pascal(b, wide ? 4172 : 580, wide), signal = pascal(b, wide ? 4213 : 596, wide); if (!(t1 > t0)) throw new Error('This file is damaged.');
  return { view: chart({ lines: [{ x: span(y.length, t0, t1), y: Float64Array.from(y, q => q * scale) }], x: 'Time (min)', y: unit || 'Signal' }), facts: facts({ Sample: pascal(b, wide ? 858 : 24, wide), Signal: signal, Date: pascal(b, wide ? 2391 : 178, wide), Method: pascal(b, wide ? 2574 : 228, wide) }) };
}
/** Diode array: a whole spectrum at every moment. */
export async function agilentUv(b: Bytes): Promise<Opened> {
  const v = pascal(b, 0, false), wide = v === '131', r = new Reader(b), n = cap(new Reader(b, false, 278).u32(), 1e6), t: number[] = [], rows: Float64Array[] = []; let p = wide ? 4096 : 512, a = 0, z = 0, d = 0; const k = new Reader(b, false, wide ? 3085 : 318).f64(), scale = k > 0 && k < 1e6 ? k : 1;
  for (let i = 0; i < n && p + 22 <= b.length; i++) { r.seek(p); r.skip(2); const len = r.u16(), at = r.u32(); a = r.u16() / 20; z = r.u16() / 20; d = r.u16() / 20; if (!(d > 0) || z <= a || len < 22) break; r.seek(p + 22); const m = Math.floor((z - a) / d + 1.5); if (r.left < m * 2) break; let q = 0; rows.push(f64(m, () => { const s = r.i16(); q = s === -32768 ? r.i32() : q + s; return q * scale; })); t.push(at / 6e4); p += len; }
  need(rows.length > 1); const w = rows.length, h = rows[0].length, plane = new Float32Array(w * h); let best = 0, top = -Infinity; const total = f64(w, i => { let m = -Infinity; for (let j = 0; j < h; j++) { const q = rows[i][j] ?? 0; plane[j * w + i] = q; if (q > m) m = q; } if (m > top) { top = m; best = i; } return m; });
  return { view: await heat({ z: plane, w, h, x: [t[0], t[w - 1]], y: [a, z], xl: 'Time (min)', yl: 'Wavelength (nm)' }, .5), facts: facts({ Sample: pascal(b, wide ? 858 : 24, wide), Spectra: w }), also: [{ name: 'Over time', view: chart({ lines: [{ x: Float64Array.from(t), y: total }], x: 'Time (min)', y: 'Highest absorbance (mAU)' }) }, { name: 'Strongest', view: chart({ lines: [{ x: f64(h, i => a + i * d), y: rows[best] }], x: 'Wavelength (nm)', y: 'Absorbance (mAU)' }) }] };
}
export async function agilentMs(b: Bytes): Promise<Opened> {
  const { run } = await import('./mass.ts'), r = new Reader(b, false), n = cap(r.seek(278).u32(), 1e6); let p = r.seek(264).i32() * 2 - 2; if (!(p > 256 && p < b.length)) p = r.seek(266).i32() * 2 - 2; const list: { rt: number; at: number; n: number }[] = []; for (let i = 0; i < n && p + 18 <= b.length; i++) { r.seek(p); const len = r.u16() * 2, rt = r.i32() / 1000, m = r.seek(p + 12).u16(); if (len < 18) break; if (p + 18 + m * 4 <= b.length) list.push({ rt, at: p + 18, n: m }); p += len; } need(list.length);
  return run(list.map(q => ({ rt: q.rt, level: 1, peaks: () => { const e = Array.from({ length: q.n }, (_, i) => { r.seek(q.at + i * 4); const mz = r.u16() / 20, v = r.u16(); return [mz, (v & 0x3fff) * 8 ** (v >> 14)]; }).sort((x, y) => x[0] - y[0]); return { mz: f64(e.length, i => e[i][0]), y: f64(e.length, i => e[i][1]) }; } })), facts({ Sample: pascal(b, 24, false), Date: pascal(b, 178, false), Method: pascal(b, 228, false) }));
}
