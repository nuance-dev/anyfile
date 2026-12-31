// Loom drafts: which shaft every warp end hangs on and what is lifted for every pick. The cloth they make is woven here, yarn over yarn.
import { Reader, Zip, decodeText } from '../../core/bytes.ts';
import type { Bytes, Opened, View } from '../../core/types.ts';
import { Cloth, toHex, type Rgb } from './cloth.ts';

interface Draft { title?: string; shafts: number; treadles: number; ends: number[][]; tieup: number[][]; picks: number[][]; lift: boolean; rising: boolean; warp: Rgb[]; weft: Rgb[]; by?: string; notes?: string }
const INK: Rgb = [58, 72, 104], PAPER: Rgb = [238, 230, 212], LIMIT = 20000;
const ints = (s: string) => (s.match(/\d+/g) ?? []).map(Number);

function wif(text: string): Draft {
  const sec = new Map<string, Map<string, string>>(); let cur: Map<string, string> | null = null; for (const l of text.split(/\r\n|\r|\n/)) { const h = /^\s*\[([^\]]+)\]/.exec(l); if (h) { const k = h[1].trim().toUpperCase(); sec.set(k, cur = sec.get(k) ?? new Map()); continue; } const e = l.indexOf('='); if (cur && e > 0 && !/^\s*;/.test(l)) cur.set(l.slice(0, e).trim().toUpperCase(), l.slice(e + 1).replace(/\s;.*$/, '').trim()); }
  if (!sec.has('WIF')) throw new Error('not a weaving file'); const get = (s: string, k: string) => sec.get(s)?.get(k), n = (s: string, k: string) => { const v = parseInt(get(s, k) ?? ''); return v >= 0 ? v : 0; }, yes = (v?: string) => /^(true|yes|on|1)$/i.test(v ?? '');
  const last = (s: string) => Math.max(0, ...[...sec.get(s)?.keys() ?? []].map(Number).filter(Number.isFinite)), list = (s: string, size: number) => Array.from({ length: Math.min(LIMIT, size) }, (_, i) => ints(get(s, String(i + 1)) ?? '').filter(v => v > 0)), lift = !!sec.get('LIFTPLAN')?.size && !(sec.get('TREADLING')?.size && sec.get('TIEUP')?.size);
  const range = ints(get('COLOR PALETTE', 'RANGE') ?? '0,255'), lo = range[0] ?? 0, hi = range[1] ?? 255, colour = (v?: string): Rgb | null => { const c = ints(v ?? ''); if (c.length >= 3) return c.slice(0, 3).map(x => (x - lo) / Math.max(1, hi - lo) * 255) as Rgb; const p = ints(get('COLOR TABLE', String(c[0])) ?? ''); return p.length >= 3 ? p.slice(0, 3).map(x => (x - lo) / Math.max(1, hi - lo) * 255) as Rgb : null; };
  const ends = list('THREADING', Math.max(n('WARP', 'THREADS'), last('THREADING'))), picks = list(lift ? 'LIFTPLAN' : 'TREADLING', Math.max(n('WEFT', 'THREADS'), last(lift ? 'LIFTPLAN' : 'TREADLING'))), base = (s: string, d: Rgb) => colour(get(s, 'COLOR')) ?? d, side = (s: string, len: number, d: Rgb) => { const b = base(s, d); return Array.from({ length: len }, (_, i) => { const v = get(s + ' COLORS', String(i + 1)); return v ? colour(v) ?? b : b; }); };
  const shafts = Math.max(n('WEAVING', 'SHAFTS'), ...ends.map(e => Math.max(0, ...e))), treadles = Math.max(n('WEAVING', 'TREADLES'), last('TIEUP')); return { title: get('TEXT', 'TITLE'), by: get('TEXT', 'AUTHOR'), shafts, treadles, ends, tieup: list('TIEUP', treadles), picks, lift, rising: get('WEAVING', 'RISING SHED') === undefined || yes(get('WEAVING', 'RISING SHED')), warp: side('WARP', ends.length, INK), weft: side('WEFT', picks.length, PAPER) };
}
function dtx(text: string): Draft {
  const sec = new Map<string, string[]>(); let cur: string[] = []; for (const l of text.split(/\r\n|\r|\n/)) { const h = /^@@\s*(.+?)\s*$/.exec(l); if (h) sec.set(h[1].toLowerCase(), cur = []); else if (l.trim()) cur.push(l.trim()); } if (!sec.has('startdtx')) throw new Error('not a weaving file');
  const S = (k: string) => (sec.get(k) ?? []).filter(l => !l.startsWith('%%')), info = (k: string) => +(new RegExp(`%%${k}\\s+(\\d+)`).exec((sec.get('info') ?? []).join('\n'))?.[1] ?? 0), row = (k: string) => S(k).join(' ').split(/\s+/).filter(Boolean).map(t => ints(t).filter(v => v > 0)).slice(0, LIMIT);
  const ends = row('threading'), tie = S('tieup'), lp = S('liftplan'), lift = !!lp.length, picks = lift ? lp.join(' ').split(/\s+/).map(l => [...l].flatMap((c, i) => c === '1' ? [i + 1] : [])).slice(0, LIMIT) : row('treadling'), pal = S('color palet').concat(S('color palette')).map(l => ints(l).slice(0, 3) as Rgb), side = (k: string, n: number, d: Rgb) => { const c = ints(S(k).join(' ')); return Array.from({ length: n }, (_, i) => pal[c[i]] ?? pal[c[i] - 1] ?? d); };
  const treadles = Math.max(info('treadles'), ...tie.map(l => l.length)), shafts = Math.max(info('shafts'), ...ends.map(e => Math.max(0, ...e))), rows = tie.length; const tieup = Array.from({ length: treadles }, (_, t) => tie.flatMap((l, r) => l[t] === '1' ? [rows - r] : []));
  return { title: (sec.get('description') ?? [])[0], shafts, treadles, ends, tieup, picks, lift, rising: !/%%(sinking|falling)/i.test(text), warp: side('warp colors', ends.length, INK), weft: side('weft colors', picks.length, PAPER) };
}
function wpo(b: Bytes): Draft {
  const r = new Reader(b, false); if (r.u8() !== 123) throw new Error('not a weaving file'); const version = r.u8(), type = r.u8(); if (type < 100 || type > 102) throw new Error('not a weaving file'); r.skip(1); const shafts = r.u8(), treadles = r.u8(); r.skip(1); const rising = r.u8() === 0; r.skip(16);
  const bytes = () => [...r.bytes(r.u16())], masks = (bits: number, n: number) => Array.from({ length: n }, () => { const m = r.bytes(Math.max(1, Math.ceil(bits / 8))), o: number[] = []; for (let i = 0; i < m.length * 8; i++) if (m[i >> 3] >> (i & 7) & 1) o.push(i + 1); return o; });
  const ends = bytes().map(v => v ? [v] : []), wc = bytes(), fc = bytes(); const tieup = type === 100 ? [] : masks(shafts, treadles), picks = type === 100 ? masks(shafts, r.u16()) : type === 102 ? masks(treadles, r.u16()) : bytes().map(v => v ? [v] : []);
  r.skip(66); const k = version >= 4 ? 1 : 255 / 63, pal = Array.from({ length: r.u8() }, () => [r.u8() * k, r.u8() * k, r.u8() * k] as Rgb); return { shafts, treadles, ends, tieup, picks, lift: type === 100, rising, warp: ends.map((_, i) => pal[wc[i]] ?? INK), weft: picks.map((_, i) => pal[fc[i]] ?? PAPER) };
}
export async function weaving(id: string, b: Bytes): Promise<Opened> {
  const d = id === 'weavepoint' ? wpo(b) : id === 'fiberworks' ? dtx(decodeText(b)) : id === 'tempoweave' ? await (async () => { const z = new Zip(b), f = z.list().find(e => /\.waf$/i.test(e.path)); if (!f) throw new Error('not a weaving file'); return wif(await z.text(f.path)); })() : wif(decodeText(b));
  const E = d.ends.length, P = d.picks.length; if (!E || !P) throw new Error('This draft has no threads.'); if (E * P > 2e7) throw new Error('This draft is too large.');
  // up[p * E + e]: the warp end lies over the weft.
  const up = new Uint8Array(E * P); for (let p = 0; p < P; p++) { const on = new Set(d.lift ? d.picks[p] : d.picks[p].flatMap(t => d.tieup[t - 1] ?? [])); for (let e = 0; e < E; e++) up[p * E + e] = +(d.ends[e].some(s => on.has(s)) === d.rising); }
  const s = Math.max(2, Math.min(40, Math.floor(2400 / Math.max(E, P)))), pad = Math.min(60, Math.ceil(s * 1.4)), c = new Cloth(E * s + 2 * pad, P * s + 2 * pad); for (let i = 0; i < c.px.length; i += 4) { c.px[i] = 246; c.px[i + 1] = 244; c.px[i + 2] = 240; c.px[i + 3] = 255; }
  const r = s * .47, o = { dive: s * .8, twist: .16, shine: .16, shadow: .5 };
  for (let e = 0; e < E; e++) c.stitch(pad + (e + .5) * s, pad * .15, pad + (e + .5) * s, c.h - pad * .15, r, d.warp[e].map(v => v * .86) as Rgb, o);
  for (let p = 0; p < P; p++) { const y = pad + (p + .5) * s; for (let e = 0; e < E;) { if (up[p * E + e]) { e++; continue; } const a = e; while (e < E && !up[p * E + e]) e++; c.stitch(a ? pad + (a - .1) * s : pad * .15, y, e < E ? pad + (e + .1) * s : c.w - pad * .15, y, r, d.weft[p], o); } if (up[p * E]) c.stitch(pad * .15, y, pad + s * .1, y, r, d.weft[p], o); if (up[p * E + E - 1]) c.stitch(c.w - pad - s * .1, y, c.w - pad * .15, y, r, d.weft[p], o); }
  for (let e = 0; e < E; e++) { const x = pad + (e + .5) * s; for (let p = 0; p < P;) { if (!up[p * E + e]) { p++; continue; } const a = p; while (p < P && up[p * E + e]) p++; c.stitch(x, a ? pad + (a - .06) * s : pad * .15, x, p < P ? pad + (p + .06) * s : c.h - pad * .15, r, d.warp[e], o); } }
  return { view: { kind: 'image', w: c.w, h: c.h, rgba: c.px }, also: E * P <= 250000 ? [{ name: 'Draft', view: plan(d, up) }] : [], facts: { Title: d.title || undefined, Weaver: d.by || undefined, Warp: `${E} ends`, Weft: `${P} picks`, Shafts: d.shafts, Treadles: d.lift ? undefined : d.treadles } };
}
/** The weaver's drawing: threading on top, tie-up in the corner, treadling down the side, the pattern in the middle. */
function plan(d: Draft, up: Uint8Array): View {
  const E = d.ends.length, P = d.picks.length, S = d.shafts, T = d.lift ? S : d.treadles, k = 10, gx = E * k + 20, gy = S * k + 30, box = (x: number, y: number) => `M${x + 1} ${y + 1}h8v8h-8z`; let th = '', ti = '', tr = '', warp = '', weft = '';
  d.ends.forEach((v, e) => v.forEach(s => { th += box(e * k, (S - s) * k); })); if (!d.lift) d.tieup.forEach((v, t) => v.forEach(s => { ti += box(gx + t * k, (S - s) * k); })); d.picks.forEach((v, p) => v.forEach(t => { if (t <= T) tr += box(gx + (t - 1) * k, gy + p * k); }));
  const grid = (x: number, y: number, w: number, h: number) => { let g = ''; for (let i = 0; i <= w; i++) g += `M${x + i * k} ${y}v${h * k}`; for (let i = 0; i <= h; i++) g += `M${x} ${y + i * k}h${w * k}`; return g; };
  const by = new Map<string, string>(); for (let p = 0; p < P; p++) for (let e = 0; e < E;) { const c = toHex(up[p * E + e] ? d.warp[e] : d.weft[p]), a = e; while (e < E && toHex(up[p * E + e] ? d.warp[e] : d.weft[p]) === c) e++; by.set(c, (by.get(c) ?? '') + `M${a * k} ${gy + p * k}h${(e - a) * k}v${k}h${(a - e) * k}z`); }
  d.warp.forEach((c, e) => { warp += `<rect x="${e * k}" y="${S * k + 8}" width="${k}" height="12" fill="${toHex(c)}"/>`; }); d.weft.forEach((c, p) => { weft += `<rect x="${gx - 13}" y="${gy + p * k}" width="7" height="${k}" fill="${toHex(c)}"/>`; });
  const w = gx + T * k, h = gy + P * k, svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 ${w + 20} ${h + 20}">${[...by].map(([c, p]) => `<path d="${p}" fill="${c}"/>`).join('')}<path d="${grid(0, 0, E, S)}${d.lift ? '' : grid(gx, 0, T, S)}${grid(gx, gy, T, P)}" stroke="#000" stroke-opacity=".16" stroke-width=".6"/><path d="${th}${ti}${tr}" fill="#1d2430"/>${warp}${weft}</svg>`;
  return { kind: 'boards', boards: [{ x: 0, y: 0, w: w + 20, h: h + 20, svg }] };
}
