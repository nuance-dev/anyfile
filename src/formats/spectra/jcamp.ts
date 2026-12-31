import type { Opened } from '../../core/types.ts';
import { cap, contours, f64, facts, need, nums, plots, span, type Plot } from './plot.ts';
import { run, type Scan } from './mass.ts';

type Block = Map<string, string>;
const key = (s: string) => s.toUpperCase().replace(/[\s\-/_]/g, ''), first = (b: Block, ...k: string[]) => { for (const n of k) { const v = b.get(n); if (v) return v.split('\n')[0].replace(/\s*\$\$.*/, '').replace(/^<|>$/g, '').trim(); } return ''; };
const UNIT: Record<string, string> = { '1/CM': 'Wavenumber (cm⁻¹)', 'CM-1': 'Wavenumber (cm⁻¹)', NANOMETERS: 'Wavelength (nm)', NM: 'Wavelength (nm)', MICROMETERS: 'Wavelength (µm)', SECONDS: 'Time (s)', MINUTES: 'Time (min)', HZ: 'Frequency (Hz)', PPM: 'Chemical shift (ppm)', 'M/Z': 'm/z', TRANSMITTANCE: 'Transmittance', ABSORBANCE: 'Absorbance', 'RELATIVE ABUNDANCE': 'Relative abundance', 'ARBITRARY UNITS': '', ARBITRARYUNITS: '', COUNTS: 'Counts' };
const unit = (u: string) => UNIT[u.toUpperCase()] ?? u.toLowerCase().replace(/^./, c => c.toUpperCase());

/** Packed, squeezed, difference and duplicate digits, one row at a time. Returns every ordinate. */
export function ordinates(body: string, limit: number) {
  const out: number[] = []; let y = 0, diff = false;
  for (const raw of body.split('\n')) {
    const line = raw.replace(/\s*\$\$.*/, '').trim(); if (!line) continue; const m = /^[+-]?\s*(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?/i.exec(line); let s = m ? line.slice(m[0].length) : line, check = diff, last = 0; diff = false;
    // "1E+3" is one number, but E is also a digit in squeezed form.
    if (m && /E\d/i.test(m[0]) && !/E[+-]/i.test(m[0])) s = line.slice(m[0].search(/E/i));
    for (const t of s.matchAll(/([@A-Ia-i])(\d*\.?\d*)|([%J-Rj-r])(\d*\.?\d*)|([S-Zs])(\d*)|([+-]?(?:\d+\.?\d*|\.\d+)(?:E[+-]\d+)?)|\?/g)) {
      if (out.length > limit) throw new Error('This file is damaged.');
      if (t[1]) { const c = t[1], d = c === '@' ? 0 : c < 'a' ? c.charCodeAt(0) - 64 : 96 - c.charCodeAt(0); y = +`${d}${t[2]}`; diff = false; if (!check) out.push(y); check = false; }
      else if (t[3]) { const c = t[3]; last = c === '%' ? +`0${t[4]}` : c < 'a' ? +`${c.charCodeAt(0) - 73}${t[4]}` : -`${c.charCodeAt(0) - 105}${t[4]}`; y += last; diff = true; out.push(y); check = false; }
      else if (t[5]) { const n = +`${t[5] === 's' ? 9 : t[5].charCodeAt(0) - 82}${t[6]}`; if (n > limit) throw new Error('This file is damaged.'); for (let i = 1; i < n; i++) { if (diff) y += last; out.push(y); } }
      else if (t[7]) { y = +t[7]; if (!check) out.push(y); check = false; diff = false; }
      else { out.push(NaN); }
    }
  }
  return out;
}

const pairs = (body: string) => { const x: number[] = [], y: number[] = []; for (const l of body.split('\n').slice(1).join('\n').replace(/\$\$.*/g, '').matchAll(/\(?\s*([+-]?[\d.]+(?:E[+-]?\d+)?)\s*[,\s]\s*([+-]?[\d.]+(?:E[+-]?\d+)?)[^;\n)]*?(?=[;\n)]|\s|$)/gi)) { x.push(+l[1]); y.push(+l[2]); } return { x: Float64Array.from(x), y: Float64Array.from(y) }; };

function blocks(s: string) {
  const out: Block[] = [], stack: Block[] = [];
  for (const m of s.matchAll(/^[ \t]*##([^=\n]*)=([\s\S]*?)(?=^[ \t]*##|$(?![\s\S]))/gm)) {
    const k = key(m[1]), v = m[2].trim(); if (k === 'TITLE') { const b: Block = new Map(); out.push(b); stack.push(b); } if (k === 'END') { if (stack.length > 1) stack.pop(); continue; }
    const b = stack[stack.length - 1]; if (!b) continue; if (k === 'PAGE') { b.set(`PAGE${b.size}`, v); continue; } if (k === 'DATATABLE' && b.has('NTUPLES')) { b.set(`TABLE${b.size}`, v); continue; } if (!b.has(k)) b.set(k, v);
  }
  return out;
}

const flips = (type: string, x: string) => /NMR/i.test(type) || (/1\/CM|CM-1|CM\^-1/i.test(x) && !/RAMAN/i.test(type));
function nmrShift(b: Block, firstHz: number, f: number) {
  const o = b.get('$OFFSET'); if (o) return +o - firstHz / f; const r = b.get('.SHIFTREFERENCE'); if (r) { const p = r.replace(/[()]/g, '').split(','), at = +p[2], v = +p[3], n = +(b.get('NPOINTS') ?? 0), last = +(b.get('LASTX') ?? 0); if (Number.isFinite(at + v) && n > 1 && at === 1) return v - firstHz / f; if (Number.isFinite(at + v) && n > 1 && last) return v - (firstHz + (at - 1) * (last - firstHz) / (n - 1)) / f; } return 0;
}

function one(b: Block): Plot | null {
  const type = first(b, 'DATATYPE'), title = first(b, 'TITLE'), xu = first(b, 'XUNITS') || (/MASS/i.test(type) ? 'm/z' : ''), yu = first(b, 'YUNITS'), xf = +(first(b, 'XFACTOR') || 1) || 1, yf = +(first(b, 'YFACTOR') || 1) || 1;
  const nmr = /NMR/i.test(type) && !/FID/i.test(type), f = parseFloat(first(b, '.OBSERVEFREQUENCY')) || 0, ppm = nmr && /HZ/i.test(xu) && f > 0, base = { title, y: unit(yu), flip: flips(type, xu) && !/FID/i.test(type) };
  const body = b.get('XYDATA'); if (body && /\+\+/.test(body.split('\n')[0])) {
    const n = +first(b, 'NPOINTS') || 0, ys = ordinates(body.slice(body.indexOf('\n') + 1), Math.max(4e6, n * 2)); if (!ys.length) return null; const x0 = +first(b, 'FIRSTX') || 0, x1 = b.has('LASTX') ? +first(b, 'LASTX') : x0 + (+first(b, 'DELTAX') || 1) * (ys.length - 1), N = ys.length;
    const shift = ppm ? nmrShift(b, x0, f) : 0, at = (i: number) => N < 2 ? x0 : x0 + (x1 - x0) * i / (Math.max(N, n) - 1); return { ...base, x: ppm ? 'Chemical shift (ppm)' : unit(xu), lines: [{ x: f64(N, i => ppm ? at(i) / f + shift : at(i)), y: f64(N, i => ys[i] * yf) }] };
  }
  const t = body ?? b.get('XYPOINTS') ?? b.get('PEAKTABLE') ?? b.get('PEAKASSIGNMENTS'); if (!t) return null; const p = pairs(t), sticks = !b.has('XYPOINTS') && !body || /MASS/i.test(type); if (!p.x.length) return null; for (let i = 0; i < p.x.length; i++) { p.x[i] *= xf; p.y[i] *= yf; }
  return { ...base, x: unit(xu), lines: [p], bars: sticks };
}

async function many(b: Block): Promise<Opened | null> {
  const list = (k: string) => (b.get(k) ?? '').split('\n').join(' ').split(',').map(s => s.trim()), sym = list('SYMBOL'), units = list('UNITS'), factor = list('FACTOR').map(Number), dim = list('VARDIM').map(Number), lo = list('FIRST').map(Number), hi = list('LAST').map(Number), name = list('VARNAME');
  const tables: { page: string; head: string; body: string }[] = []; let page = ''; for (const [k, v] of b) { if (/^PAGE\d/.test(k)) page = v; if (/^TABLE\d/.test(k)) { const e = v.indexOf('\n'); tables.push({ page, head: v.slice(0, e), body: v.slice(e + 1) }); } } if (!tables.length) return null;
  const type = first(b, 'DATATYPE', 'NTUPLES'), title = first(b, 'TITLE'), f = parseFloat(first(b, '.OBSERVEFREQUENCY')) || 0, about = facts({ Title: title, Kind: type, Nucleus: first(b, '.OBSERVENUCLEUS').replace('^', ''), Solvent: first(b, '.SOLVENTNAME', '$SOLVENT') });
  if (/XY\.\.XY/i.test(tables[0].head)) {
    const scans: Scan[] = tables.map(t => { const p = pairs(`\n${t.body}`); return { rt: parseFloat(t.page.split('=')[1]) || 0, level: 1, peaks: () => ({ mz: p.x, y: p.y }) }; }); if (scans.length > 1) return run(scans, about, /MIN/i.test(units[sym.findIndex(s => s === tables[0].page.split('=')[0].trim())] ?? '') ? 60 : 1);
    const p = pairs(`\n${tables[0].body}`); return plots([{ title, lines: [p], bars: true, x: 'm/z' }], about);
  }
  const xi = Math.max(0, sym.findIndex(s => tables[0].head.replace(/\s/g, '').startsWith(`(${s}++`))), yOf = (h: string) => { const s = /\((\w+)\.\./.exec(h.slice(h.indexOf('++')))?.[1] ?? ''; return sym.indexOf(s); }, ys = tables.map(t => { const i = yOf(t.head); return { i, v: ordinates(t.body, Math.max(4e6, (dim[xi] || 0) * 2)).map(v => v * (factor[i] || 1)) }; });
  const hz = /HZ/i.test(units[xi] ?? ''), n = Math.max(...ys.map(y => y.v.length)), fid = /FID/i.test(type);
  if (/2D|nD/i.test(type) && tables.length > 8 || tables.length > 32) {
    const F = nums(first(b, '.OBSERVEFREQUENCY')), f1 = sym.indexOf('F1'), fy = parseFloat((b.get('$SFO1') ?? '')) || F[0], w = cap(n, 20000), z = new Float32Array(w * tables.length); ys.forEach((y, r) => { for (let i = 0; i < Math.min(w, y.v.length); i++) z[r * w + i] = y.v[i]; });
    const row = (t: string) => parseFloat(t.split('=')[1]), ry: [number, number] = [row(tables[0].page), row(tables[tables.length - 1].page)], ppm = (u: string, v: [number, number], q: number): [number, number] => /HZ/i.test(u) && q ? [v[0] / q, v[1] / q] : v;
    return { view: contours({ z, w, h: tables.length, x: ppm(units[xi], [lo[xi], hi[xi]], f || fy), y: ppm(units[f1] ?? '', ry, F[1] ?? f), xl: 'ppm', yl: 'ppm', title }), facts: about };
  }
  const shift = hz && f ? nmrShift(b, lo[xi], f) : 0, x = hz && f && !fid ? span(n, lo[xi] / f + shift, hi[xi] / f + shift) : span(n, lo[xi] || 0, Number.isFinite(hi[xi]) ? hi[xi] : n - 1), show = /NMR/i.test(type) && ys.length === 2 ? ys.slice(0, 1) : ys;
  return plots([{ title, x: hz && f && !fid ? 'Chemical shift (ppm)' : unit(units[xi] ?? ''), flip: flips(type, units[xi] ?? '') && !fid, lines: show.slice(0, 32).map((y, k) => ({ name: show.length > 1 ? tables[k].page || name[y.i] : undefined, x: x.subarray(0, y.v.length), y: Float64Array.from(y.v) })) }], about);
}

export async function jcamp(s: string): Promise<Opened> {
  const all = blocks(s.replace(/\r\n?/g, '\n')), good: Plot[] = []; for (const b of all) if (b.has('NTUPLES')) { const o = await many(b); if (o) return o; }
  for (const b of all) { const p = one(b); if (p) good.push(p); } need(good.length);
  // The same peaks are often written twice, once with names.
  if (good.length > 1) for (const p of good) if (p.bars) p.title = 'Peaks'; const cut = good.findIndex(p => !p.bars), peaks = good.filter(p => p.bars); if (cut >= 0 && peaks.length > 1) for (const p of peaks.slice(0, -1)) good.splice(good.indexOf(p), 1);
  // A spectrum comes with its own peak list more often than not: the curve is what people want first.
  good.sort((a, b) => +!!a.bars - +!!b.bars); const b = all.find(q => q.has('XYDATA') || q.has('XYPOINTS') || q.has('PEAKTABLE')) ?? all[0];
  return plots(good, facts({ Title: first(b, 'TITLE'), Kind: first(b, 'DATATYPE'), Formula: first(b, 'MOLFORM'), Nucleus: first(b, '.OBSERVENUCLEUS').replace('^', ''), Frequency: b.has('.OBSERVEFREQUENCY') ? `${+(+first(b, '.OBSERVEFREQUENCY')).toFixed(2)} MHz` : '', Solvent: first(b, '.SOLVENTNAME', '$SOLVENT'), Instrument: first(b, 'SPECTROMETERDATASYSTEM') }));
}
