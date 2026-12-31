import type { Bytes, Input, Opened, Page, View } from '../../core/types.ts';
import { Reader, decodeText } from '../../core/bytes.ts';
import { cap, chart, f64, facts, figure, heat, latin, need, num, paint, range, type Facts, type Line, type Nums, type Plot } from './plot.ts';

export interface Scan { rt?: number; level: number; name?: string; tic?: number; pre?: number; charge?: number; profile?: boolean; peaks(): { mz: Nums; y: Nums } }
const title = (s: Scan, i: number) => [s.name || `Scan ${i + 1}`, s.level > 1 && s.pre ? `fragments of ${num(s.pre, 7)}${s.charge ? ` (${Math.abs(s.charge)}${s.charge < 0 ? '−' : '+'})` : ''}` : '', s.rt !== undefined ? `${(s.rt / 60).toFixed(2)} min` : ''].filter(Boolean).join(', ');
const sorted = (p: { mz: Nums; y: Nums }) => { const n = Math.min(p.mz.length, p.y.length); for (let i = 1; i < n; i++) if (p.mz[i] < p.mz[i - 1]) { const o = Array.from({ length: n }, (_, j) => j).sort((a, b) => p.mz[a] - p.mz[b]); return { mz: f64(n, j => p.mz[o[j]]), y: f64(n, j => p.y[o[j]]) }; } return p; };
const plot = (s: Scan, i: number): Plot => { const p = sorted(s.peaks()); return { title: title(s, i), lines: [{ x: p.mz, y: p.y }], bars: !s.profile, x: 'm/z', y: 'Intensity' }; };

/** Many spectra: over time as a chromatogram with a map behind it, or as sheets of paper. */
export async function run(scans: Scan[], about: Facts, unit = 1, traces: Plot[] = []): Promise<Opened> {
  if (unit !== 1) for (const s of scans) if (s.rt !== undefined) s.rt *= unit; const full = scans.map((s, i) => ({ s, i })).filter(q => q.s.peaks), page = (i: number): Page => figure(plot(full[i].s, full[i].i)), n = full.length, sheets: View = { kind: 'pages', count: n, size: [900, 400] };
  if (!n) { need(traces.length); return { view: chart(traces[0]), facts: about, also: traces.slice(1, 4).map(t => ({ name: (t.title ?? 'Chromatogram').slice(0, 24), view: chart(t) })) }; }
  const best = (l: { s: Scan; i: number }[]) => { let b = l[0], t = -1; for (const q of l) { const v = q.s.tic ?? 0; if (v > t) { t = v; b = q; } } return b; };
  if (n === 1) return { view: chart(plot(full[0].s, full[0].i)), facts: about, also: traces.slice(0, 3).map(t => ({ name: (t.title ?? 'Chromatogram').slice(0, 24), view: chart(t) })) };
  const low = Math.min(...new Set(full.map(q => q.s.level))), ms1 = full.filter(q => q.s.level === low && q.s.rt !== undefined); about = { Spectra: n, ...about };
  if (ms1.length < 8 || range(ms1.map(q => q.s.rt!)).reduce((a, b) => b - a) <= 0) return { view: sheets, page, facts: about, also: traces.slice(0, 3).map(t => ({ name: (t.title ?? 'Chromatogram').slice(0, 24), view: chart(t) })) };
  let sum = 0; const got = ms1.map(q => { const p = sum < 6e7 ? q.s.peaks() : null; if (p) { sum += p.mz.length; if (q.s.tic === undefined) { let t = 0; for (const v of p.y) t += v; q.s.tic = t; } } return p; });
  const tic: Plot = { title: 'Total signal', x: 'Time (min)', y: 'Total signal', lines: [{ x: f64(ms1.length, i => ms1[i].s.rt! / 60), y: f64(ms1.length, i => ms1[i].s.tic ?? 0) }] }, also: NonNullable<Opened['also']> = []; let a = Infinity, b = -Infinity; for (const p of got) if (p) for (const v of p.mz) { if (v < a) a = v; if (v > b) b = v; }
  if (b > a && got.every(Boolean)) { const w = Math.min(900, ms1.length), h = 480, z = new Float32Array(w * h), t0 = ms1[0].s.rt!, t1 = ms1[ms1.length - 1].s.rt!; got.forEach((p, k) => { const c = Math.min(w - 1, Math.floor((ms1[k].s.rt! - t0) / (t1 - t0 || 1) * w)); for (let i = 0; i < p!.mz.length; i++) { const r = Math.min(h - 1, Math.floor((p!.mz[i] - a) / (b - a) * h)), j = r * w + c; if (p!.y[i] > z[j]) z[j] = p!.y[i]; } }); also.push({ name: 'Map', view: await heat({ z, w, h, x: [t0 / 60, t1 / 60], y: [a, b], xl: 'Time (min)', yl: 'm/z' }, .28) }); }
  const top = best(ms1); also.push({ name: 'Strongest', view: chart(plot(top.s, top.i)) }, { name: 'All spectra', view: sheets }); return { view: chart(tic), facts: about, also, page };
}

/* XML runs: the numbers sit in base64, so only the small text around them is ever parsed. */
const attr = (t: string, k: string) => new RegExp(`\\s${k}\\s*=\\s*["']([^"']*)["']`).exec(t)?.[1];
const B64 = new Uint8Array(256).fill(255); for (let i = 0; i < 64; i++) B64['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.charCodeAt(i)] = i;
export function base64(s: string) { const o = new Uint8Array(Math.floor(s.length * 3 / 4) + 3); let n = 0, v = 0, k = 0; for (let i = 0; i < s.length; i++) { const c = B64[s.charCodeAt(i) & 255]; if (c === 255) continue; v = v << 6 | c; if (++k === 4) { o[n++] = v >> 16; o[n++] = v >> 8; o[n++] = v; v = k = 0; } } if (k === 3) { o[n++] = v >> 10; o[n++] = v >> 2; } else if (k === 2) o[n++] = v >> 4; return o.subarray(0, n); }
export function numbers(b: Bytes, bits: number, le = true, int = false): Float64Array { const v = new DataView(b.buffer, b.byteOffset, b.byteLength), k = bits / 8; return f64(Math.floor(b.length / k), i => int ? k === 8 ? Number(v.getBigInt64(i * 8, le)) : k === 2 ? v.getInt16(i * 2, le) : v.getInt32(i * 4, le) : k === 8 ? v.getFloat64(i * 8, le) : v.getFloat32(i * 4, le)); }

/** MS-Numpress, three short codings for the arrays of a run. */
function numpress(b: Bytes, kind: 'linear' | 'pic' | 'slof'): Float64Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out: number[] = [], fix = kind === 'pic' ? 1 : v.getFloat64(0, false); let half = 0, p = kind === 'pic' ? 0 : 8;
  if (kind === 'slof') { for (; p + 1 < b.length; p += 2) out.push(Math.exp(v.getUint16(p, true) / fix) - 1); return Float64Array.from(out); }
  const nib = () => { if (p >= b.length) throw new RangeError('end'); const r = half ? b[p++] & 15 : b[p] >> 4; half ^= 1; return r; }, int = () => { const h = nib(); let n = 0, r = 0; if (h <= 8) n = h; else { n = h - 8; r = -1 << (32 - 4 * n); } if (n === 8) return r; for (let i = n; i < 8; i++) r |= nib() << (i - n) * 4; return r; };
  if (kind === 'pic') { while (p < b.length) { if (p === b.length - 1 && half && (b[p] & 15) !== 8) break; out.push(int()); } return Float64Array.from(out); }
  if (b.length < 12) return Float64Array.from([]); let a = v.getInt32(8, true), c = 0; out.push(a / fix); if (b.length < 16) return Float64Array.from(out); c = v.getInt32(12, true); out.push(c / fix); p = 16;
  while (p < b.length) { if (p === b.length - 1 && half && (b[p] & 15) === 0) break; const y = c + (c - a) + int(); a = c; c = y; out.push(c / fix); } return Float64Array.from(out);
}

const each = (s: string, tag: string, f: (chunk: string) => void) => { let p = 0; const o = new RegExp(`<${tag}[\\s>]`, 'g'), e = `</${tag}>`; for (;;) { o.lastIndex = p; const m = o.exec(s); if (!m) break; const z = s.indexOf(e, m.index); if (z < 0) break; f(s.slice(m.index, z + e.length)); p = z + e.length; } };
const terms = (s: string) => { const o = new Map<string, { v: string; u: string }>(); for (const m of s.matchAll(/<cvParam\b[^>]*>/g)) { const a = attr(m[0], 'accession'); if (a) o.set(a, { v: attr(m[0], 'value') ?? '', u: `${attr(m[0], 'unitAccession') ?? ''} ${attr(m[0], 'unitName') ?? ''}` }); } return o; };

export async function mzml(b: Bytes): Promise<Opened> {
  const s = latin(b), { unzlibSync } = await import('fflate'), groups = new Map<string, string>(); each(s, 'referenceableParamGroup', c => { groups.set(attr(c, 'id') ?? '', c.slice(c.indexOf('>') + 1)); });
  let big = false; const sane = (v: number) => v > 1e-3 && v < 1e6, fill = (c: string) => c.replace(/<referenceableParamGroupRef\b[^>]*>/g, m => groups.get(attr(m, 'ref') ?? '') ?? '');
  const arrays = (c: string) => { const o: { x?: () => Float64Array; y?: () => Float64Array } = {}; each(c, 'binaryDataArray', q => {
    const i = q.search(/<binary[\s>/]/), t = terms(fill(i < 0 ? q : q.slice(0, i))), raw = i < 0 ? '' : q.slice(q.indexOf('>', i) + 1, q.lastIndexOf('</binary>')), has = (n: number) => t.has(`MS:${n}`), x = has(1000514) || has(1000595);
    const read = () => { let d: Bytes = base64(raw); if (has(1000574) || has(1002746) || has(1002747) || has(1002748)) d = d.length ? unzlibSync(d) : d; if (has(1002312) || has(1002746)) return numpress(d, 'linear'); if (has(1002313) || has(1002747)) return numpress(d, 'pic'); if (has(1002314) || has(1002748)) return numpress(d, 'slof'); const bits = has(1000521) || has(1000519) ? 32 : 64, int = has(1000519) || has(1000522);
      // Files from before the format was final can have the other byte order.
      if (has(1000514) && !int && !big) { const o = numbers(d, bits); if (o.length && !sane(o[0]) && sane(numbers(d, bits, false)[0])) big = true; else return o; } return numbers(d, bits, !big, int); };
    const min = [...t.values()].some(v => /UO:0000031|minute/.test(v.u)); if (x) o.x = has(1000595) && !min ? () => read().map(v => v / 60) : read; else if (has(1000515)) o.y = read;
  }); return o; };
  const scans: Scan[] = [];
  each(s, 'spectrum', c => { const i = c.indexOf('<binaryDataArrayList'), t = terms(fill(i < 0 ? c : c.slice(0, i))), a = arrays(c), v = (n: number) => { const q = t.get(`MS:${n}`)?.v; return q ? +q : undefined; }, rt = t.get('MS:1000016'); if (!a.x || !a.y) return;
    scans.push({ rt: rt?.v ? +rt.v * (/minute|0000031/.test(rt.u) ? 60 : 1) : undefined, level: v(1000511) ?? 1, tic: v(1000285), pre: v(1000744), charge: t.has('MS:1000129') && v(1000041) ? -v(1000041)! : v(1000041), profile: t.has('MS:1000128'), name: /scan=(\d+)/.exec(attr(c.slice(0, c.indexOf('>')), 'id') ?? '')?.[0].replace('=', ' ').replace('s', 'S'), peaks: () => ({ mz: a.x!(), y: a.y!() }) }); });
  const traces: Plot[] = []; if (traces.length < 40) each(s, 'chromatogram', c => { if (traces.length > 39) return; const a = arrays(c), id = attr(c.slice(0, c.indexOf('>') + 1), 'id') ?? ''; if (!a.x || !a.y) return; const l: Line = { x: a.x(), y: a.y() }; if (l.x.length) traces.push({ title: /^tic$/i.test(id) ? 'Total signal' : /^(sic|xic|eic)$/i.test(id) ? 'One ion' : /^bpc$/i.test(id) ? 'Strongest ion' : id, x: 'Time (min)', y: 'Intensity', lines: [l] }); });
  const inst = /<instrumentConfiguration[\s\S]*?<cvParam[^>]*name="([^"]*)"/.exec(s)?.[1], ref = /<instrumentConfiguration[^>]*>\s*<referenceableParamGroupRef[^>]*ref="([^"]*)"/.exec(s)?.[1];
  return run(scans, facts({ Instrument: ref ? /name="([^"]*)"/.exec(groups.get(ref) ?? '')?.[1] : inst, Recorded: /startTimeStamp="([^"T]*)/.exec(s)?.[1] }), 1, traces);
}

export async function mzxml(b: Bytes): Promise<Opened> {
  const s = latin(b), { unzlibSync } = await import('fflate'), scans: Scan[] = [], cuts = [...s.matchAll(/<scan\s[^>]*>/g)];
  cuts.forEach((m, i) => { const h = m[0], body = s.slice(m.index + h.length, cuts[i + 1]?.index ?? s.length), p = /<peaks\b([^>]*)>([^<]*)</.exec(body); if (!p) return; const a = ` ${p[1]}`, t = /PT(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?/.exec(attr(h, 'retentionTime') ?? ''), pre = /<precursorMz\b([^>]*)>([^<]*)</.exec(body);
    scans.push({ rt: t ? (+(t[1] ?? 0)) * 3600 + (+(t[2] ?? 0)) * 60 + +(t[3] ?? 0) : undefined, level: +(attr(h, 'msLevel') ?? 1), tic: attr(h, 'totIonCurrent') ? +attr(h, 'totIonCurrent')! : undefined, name: `Scan ${attr(h, 'num')}`, profile: attr(h, 'centroided') === '0', pre: pre ? +pre[2] : undefined, charge: pre && attr(` ${pre[1]}`, 'precursorCharge') ? +attr(` ${pre[1]}`, 'precursorCharge')! : undefined,
      peaks: () => { let d: Bytes = base64(p[2]); if (attr(a, 'compressionType') === 'zlib') d = unzlibSync(d); const v = numbers(d, +(attr(a, 'precision') ?? 32), false), n = v.length >> 1; return { mz: f64(n, k => v[k * 2]), y: f64(n, k => v[k * 2 + 1]) }; } }); });
  need(scans.length); return run(scans, facts({ Instrument: /<msModel[^>]*value="([^"]*)"/.exec(s)?.[1] }));
}

export async function mzdata(b: Bytes): Promise<Opened> {
  const s = latin(b), scans: Scan[] = []; const get = (c: string, tag: string) => { let o: Float64Array = new Float64Array(); each(c, tag, q => { const d = /<data\b([^>]*)>([^<]*)</.exec(q); if (d) o = numbers(base64(d[2]), +(attr(` ${d[1]}`, 'precision') ?? 32), attr(` ${d[1]}`, 'endian') !== 'big'); }); return o; };
  const par = (c: string, n: string) => { const m = new RegExp(`<(?:cvParam|userParam)\\b[^>]*name="${n}"[^>]*>`).exec(c); return m ? attr(m[0], 'value') : undefined; };
  each(s, 'spectrum', c => { const min = par(c, 'TimeInMinutes'), sec = par(c, 'TimeInSeconds'), inst = /<spectrumInstrument\b[^>]*>/.exec(c)?.[0] ?? '', pre = par(c, 'MassToChargeRatio') ?? par(c, 'mz'); scans.push({ rt: min ? +min * 60 : sec ? +sec : undefined, level: +(attr(inst, 'msLevel') ?? 1), profile: /spectrumType="continuous"/.test(c), pre: pre ? +pre : undefined, name: `Scan ${attr(c, 'id')}`, peaks: () => ({ mz: get(c, 'mzArrayBinary'), y: get(c, 'intenArrayBinary') }) }); });
  need(scans.length); return run(scans, facts({ Instrument: /<instrumentName>([^<]*)/.exec(s)?.[1], Sample: /<sampleName>([^<]*)/.exec(s)?.[1] }));
}

const two = (l: string[]) => { const x: number[] = [], y: number[] = []; for (const t of l) { const p = t.trim().split(/[\s,;]+/), a = +p[0], b = p.length > 1 ? +p[1] : 1; if (p[0] && Number.isFinite(a) && Number.isFinite(b)) { x.push(a); y.push(b); } } return { mz: Float64Array.from(x), y: Float64Array.from(y) }; };
const lines = (b: Bytes) => decodeText(b).split(/\r\n|\r|\n/);
export function mgf(b: Bytes) {
  const scans: Scan[] = []; let head: Record<string, string> | null = null, body: string[] = []; for (const l of lines(b)) { if (/^BEGIN IONS/i.test(l)) { head = {}; body = []; } else if (/^END IONS/i.test(l) && head) { const h = head, k = body, c = /(\d+)\s*([+-]?)/.exec(h.CHARGE ?? ''); scans.push({ level: 2, name: h.COMPOUND_NAME || h.NAME || h.TITLE, pre: parseFloat(h.PEPMASS) || undefined, charge: c ? +c[1] * (c[2] === '-' ? -1 : 1) : undefined, rt: parseFloat(h.RTINSECONDS) || undefined, peaks: () => two(k) }); head = null; } else if (head) { const e = /^([A-Za-z][\w ]*)=(.*)$/.exec(l); if (e) head[e[1].toUpperCase()] = e[2].trim(); else if (l.trim()) body.push(l); } }
  need(scans.length); return run(scans, {});
}
export function ms2(b: Bytes) {
  const scans: Scan[] = [], all = lines(b); let s: (Scan & { k: string[] }) | null = null, inst = ''; const level = all.some(l => l.startsWith('Z\t')) ? 2 : 1;
  for (const l of all) { const p = l.split(/\s+/); if (p[0] === 'H') { if (/instrument/i.test(p[1])) inst = p.slice(2).join(' '); } else if (p[0] === 'S') { const k: string[] = []; s = { level, k, name: +p[1] ? `Scan ${+p[1]}` : `Scan ${scans.length + 1}`, pre: +p[3] || undefined, peaks: () => two(k) }; scans.push(s); } else if (p[0] === 'I' && s) { if (/^RTime/i.test(p[1])) s.rt = +p[2] * 60; if (/^(TIC|TotalIonCurrent)$/i.test(p[1])) s.tic = +p[2]; } else if (p[0] === 'Z' && s) s.charge ??= +p[1]; else if (s && /^[\d.]/.test(l)) s.k.push(l); }
  need(scans.length); return run(scans, facts({ Instrument: inst }));
}
/** NIST libraries: a name, some lines about it, then as many peaks as "Num Peaks" says. */
export function msp(b: Bytes) {
  const scans: Scan[] = []; let h: Record<string, string> = {}, body: string[] = [], inside = false; const end = () => { if (body.length) { const k = body, name = [h.NAME, h.FORMULA].filter(Boolean).join(', '), pre = parseFloat(h.PRECURSORMZ ?? h.PRECURSOR_MZ ?? '') || undefined; scans.push({ level: pre ? 2 : 1, name, pre, peaks: () => two(k) }); } h = {}; body = []; inside = false; };
  for (const l of lines(b)) { if (!l.trim()) { if (inside) end(); continue; } const m = /^\s*([A-Za-z][\w /#.$-]*?)\s*:\s*(.*)$/.exec(l); if (m && !/^\s*[\d(]/.test(l)) { const k = m[1].toUpperCase(); if (k === 'NAME' && inside) end(); if (/^NUM ?PEAKS$/.test(k)) inside = true; else h[k] ??= m[2].trim(); continue; } if (inside) for (const p of l.replace(/"[^"]*"/g, '').matchAll(/([\d.]+(?:e[+-]?\d+)?)[\s,:]+([\d.]+(?:e[+-]?\d+)?)/gi)) body.push(`${p[1]} ${p[2]}`); }
  end(); need(scans.length); return run(scans, {});
}

/** Imaging: one spectrum per spot of a tissue. Shown as the picture of its strongest ion. */
export async function imzml(b: Bytes, input: Input): Promise<Opened> {
  const stem = input.name.replace(/\.[^.]*$/, ''); if (input.ext === 'ibd') { const other = await input.sibling(`${stem}.imzML`) ?? await input.sibling(`${stem}.imzml`); if (!other) throw new Error('These are the numbers of a picture. Keep the .imzML file with the same name beside them.'); return imzml(other, { ...input, ext: 'imzml' }); }
  const s = latin(b); let d = await input.sibling(`${stem}.ibd`); d ??= await input.sibling(`${stem}.IBD`); if (!d) throw new Error('The picture itself is in the .ibd file with the same name. Keep both files together.');
  const groups = new Map<string, string>(); each(s, 'referenceableParamGroup', c => { groups.set(attr(c, 'id') ?? '', c); }); const spots: { x: number; y: number; mz: () => Float64Array; v: () => Float64Array; at: number }[] = [], { unzlibSync } = await import('fflate');
  each(s, 'spectrum', c => { const t = terms(c.slice(0, c.indexOf('<binaryDataArrayList'))), o = { x: +(t.get('IMS:1000050')?.v ?? 0), y: +(t.get('IMS:1000051')?.v ?? 0), at: -1 } as (typeof spots)[0]; each(c, 'binaryDataArray', q => {
    const u = terms(q.replace(/<referenceableParamGroupRef\b[^>]*>/g, m => groups.get(attr(m, 'ref') ?? '') ?? '')), at = +(u.get('IMS:1000102')?.v ?? 0), n = +(u.get('IMS:1000103')?.v ?? 0), len = +(u.get('IMS:1000104')?.v ?? 0), small = u.has('MS:1000521') || u.has('MS:1000519'), int = u.has('MS:1000519') || u.has('MS:1000522');
    const read = () => { let r: Bytes = d!.subarray(at, at + (len || n * (small ? 4 : 8))); if (u.has('MS:1000574')) r = unzlibSync(r); return numbers(r, small ? 32 : 64, true, int); }; if (u.has('MS:1000514')) { o.mz = read; o.at = at; } else o.v = read; }); if (o.at >= 0 && o.x > 0 && o.y > 0) spots.push(o); });
  need(spots.length); const w = cap(Math.max(...spots.map(p => p.x)), 8000), h = cap(Math.max(...spots.map(p => p.y)), 8000), total = new Float64Array(w * h), bins = new Map<number, number>(), W = 200; let last = -1, axis: Float64Array = new Float64Array(), a = Infinity, z = -Infinity;
  const mzOf = (p: (typeof spots)[0]) => { if (p.at !== last) { axis = p.mz(); last = p.at; } return axis; };
  for (const p of spots) { const m = mzOf(p), v = p.v(); let t = 0; for (let i = 0; i < Math.min(v.length, m.length); i++) if (v[i] > 0) { t += v[i]; const k = Math.round(m[i] * W); bins.set(k, (bins.get(k) ?? 0) + v[i]); if (m[i] < a) a = m[i]; if (m[i] > z) z = m[i]; } total[(p.y - 1) * w + p.x - 1] = t; }
  // The three strongest ions that stand apart from each other.
  const order = [...bins].sort((p, q) => q[1] - p[1]).slice(0, 4000), ions: number[] = []; for (const [k] of order) { if (ions.length > 2) break; if (ions.every(j => Math.abs(j - k) > W * 1.2)) ions.push(k); } const maps = ions.map(() => new Float64Array(w * h));
  for (const p of spots) { const m = mzOf(p), v = p.v(), i0 = (p.y - 1) * w + p.x - 1; ions.forEach((k, j) => { const lo = k / W - .05, hi = k / W + .05; let l = 0, r = m.length; while (l < r) { const c = l + r >> 1; if (m[c] < lo) l = c + 1; else r = c; } for (; l < m.length && m[l] <= hi; l++) maps[j][i0] += v[l] || 0; }); }
  const pic = (q: Float64Array): View => { const o = [...q].sort((x, y) => x - y); return { kind: 'image', w, h, rgba: paint(q, 0, o[Math.floor(o.length * .995)] || 1, .8), pixelated: Math.max(w, h) < 400 }; }, keys = [...bins.keys()].sort((x, y) => x - y);
  return { view: pic(maps[0] ?? total), facts: { Ion: `m/z ${(ions[0] / W).toFixed(2)}`, Spots: `${w} × ${h}`, Range: `m/z ${Math.round(a)} to ${Math.round(z)}` }, also: [...maps.slice(1).map((m, i) => ({ name: `m/z ${(ions[i + 1] / W).toFixed(2)}`, view: pic(m) })), { name: 'Spectrum', view: chart({ lines: [{ x: f64(keys.length, i => keys[i] / W), y: f64(keys.length, i => bins.get(keys[i])! / spots.length) }], bars: true, x: 'm/z', y: 'Mean intensity' }) }] };
}

/* Classic netCDF, as far as chromatographs use it. */
export function netcdf(b: Bytes) {
  const r = new Reader(b, false); if (r.str(3) !== 'CDF') throw new Error('not netcdf'); const v = r.u8(); if (v !== 1 && v !== 2) throw new Error('not classic netcdf'); const recs = r.u32(), str = () => { const s = r.text(cap(r.u32(), 1e5)); r.align(4); return s; }, SIZE = [0, 1, 1, 2, 4, 4, 8];
  const val = (t: number, n: number): string | Float64Array => { if (t < 1 || t > 6) throw new Error('This file is damaged.'); if (n * SIZE[t] > r.left) throw new RangeError('past the end'); if (t === 2) return r.text(n); return f64(n, () => t === 1 ? r.i8() : t === 3 ? r.i16() : t === 4 ? r.i32() : t === 5 ? r.f32() : r.f64()); };
  const list = <T>(f: () => T): T[] => { r.u32(); const n = cap(r.u32(), 1e4), o: T[] = []; for (let i = 0; i < n; i++) o.push(f()); return o; }, atts = () => new Map(list(() => { const k = str(), t = r.u32(), x = val(t, r.u32()); r.align(4); return [k, x] as const; }));
  const dims = list(() => ({ name: str(), n: r.u32() })), global = atts(), vars = new Map(list(() => { const name = str(), n = cap(r.u32(), 16), d = Array.from({ length: n }, () => r.u32()), at = atts(), type = r.u32(), size = r.u32(), off = v === 2 ? r.u64() : r.u32(); return [name, { d, at, type, size, off }] as const; }));
  const rec = [...vars.values()].filter(q => dims[q.d[0]]?.n === 0), stride = rec.length === 1 ? 0 : rec.reduce((a, q) => a + q.size, 0);
  return { global, vars, get(name: string): Float64Array | null { const q = vars.get(name); if (!q || q.type === 2) return null; const isRec = dims[q.d[0]]?.n === 0, inner = q.d.slice(isRec ? 1 : 0).reduce((a, i) => a * (dims[i]?.n ?? 0), 1), n = cap(isRec ? inner * recs : inner, 2e8); let o: Float64Array; if (n * SIZE[q.type] > b.length) throw new RangeError('past the end'); if (isRec && stride) { o = new Float64Array(n); for (let i = 0; i < recs; i++) { r.seek(q.off + i * stride); o.set(val(q.type, inner) as Float64Array, i * inner); } } else { r.seek(q.off); o = val(q.type, n) as Float64Array; } const k = q.at.get('scale_factor'), c = q.at.get('add_offset'), sk = typeof k === 'object' ? k[0] : 1, sc = typeof c === 'object' ? c[0] : 0; return sk !== 1 || sc !== 0 ? o.map(x => x * sk + sc) : o; } };
}
export async function andi(b: Bytes): Promise<Opened> {
  const c = netcdf(b), g = (k: string) => { const v = c.global.get(k); return typeof v === 'string' ? v : ''; }, about = facts({ Sample: g('sample_name') || g('experiment_title'), Detector: g('detector_name') || g('detection_method_name') || g('test_ionization_mode').replace(/ Impact$/, ' impact'), Date: g('injection_date_time_stamp').replace(/^(\d{4})(\d\d)(\d\d).*/, '$1-$2-$3') || g('experiment_date_time_stamp').replace(/^(\d{4})(\d\d)(\d\d).*/, '$1-$2-$3') });
  const y = c.get('ordinate_values'); if (y) { const dt = c.get('actual_sampling_interval')?.[0] ?? 1, t0 = c.get('actual_delay_time')?.[0] ?? 0, u = g('retention_unit'), k = /min/i.test(u) ? 1 : 1 / 60; return { view: chart({ lines: [{ x: f64(y.length, i => (t0 + i * dt) * k), y }], x: 'Time (min)', y: `Signal${g('detector_unit') ? ` (${g('detector_unit')})` : ''}` }), facts: about }; }
  const t = need(c.get('scan_acquisition_time')), tic = c.get('total_intensity'), at = need(c.get('scan_index')), n = c.get('point_count'), mz = need(c.get('mass_values')), v = need(c.get('intensity_values'));
  return run(Array.from(t, (rt, i) => { const a = at[i], e = n ? a + n[i] : at[i + 1] ?? mz.length; return { rt, level: 1, tic: tic?.[i], peaks: () => ({ mz: mz.subarray(a, e), y: v.subarray(a, e) }) }; }), about);
}
