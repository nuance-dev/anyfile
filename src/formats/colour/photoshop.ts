// Photoshop's shelves: brushes, patterns, layer styles and custom shapes. The pictures inside are decoded by the Photoshop family.
import { esc, Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, Page } from '../../core/types.ts';
import { swop, type Colors } from '../photoshop/color.ts';
import { compose } from '../photoshop/compose.ts';
import { desc, num, patterns, type Desc, type Tile } from '../photoshop/desc.ts';
import { mode } from '../photoshop/blend.ts';
import { rows, type Doc, type Layer } from '../photoshop/psd.ts';
import { base, board, fit, FONT } from './draw.ts';

type Board = Page & { x: number; y: number };
const uni = (r: Reader) => { const n = r.u32(); if (n * 2 > r.left) throw new Error('cut short'); return new TextDecoder('utf-16be').decode(r.bytes(n * 2)).replace(/\0+$/, ''); }, plain = (s: unknown) => String(s ?? '').replace(/^\$\$\$[^=]*=/, '').trim();
/** Cells in rows, each a sheet with its name above. */
function shelf(cells: { name: string; w: number; h: number; image: NonNullable<Page['image']> }[], facts: Opened['facts']): Opened {
  const cw = Math.max(...cells.map(c => c.w)), ch = Math.max(...cells.map(c => c.h)), n = cells.length; let cols = 1; while (cols < n && cols * (cw + 36) / (Math.ceil(n / cols) * (ch + 64)) < 1.35) cols++;
  const boards: Board[] = cells.map((c, i) => ({ x: i % cols * (cw + 36), y: Math.floor(i / cols) * (ch + 64), w: c.w, h: c.h, name: c.name || undefined, image: c.image })); return { view: { kind: 'boards', boards }, facts };
}

/* Brushes */
interface Tip { w: number; h: number; a: Uint8Array }
async function tip(r: Reader, end: number): Promise<Tip> {
  const y = r.i32(), x = r.i32(), h = r.i32() - y, w = r.i32() - x, depth = r.u16(), pack = r.u8(); if (!(w > 0 && h > 0 && w <= 10000 && h <= 10000 && w * h <= 4e7) || depth !== 8 && depth !== 16 || pack > 1 || end <= r.pos) throw new Error('damaged brush'); if (pack ? h * 2 > end - r.pos : w * h * depth / 8 > end - r.pos + 64) throw new Error('damaged brush');
  const d = new Uint8Array(end - r.pos + 2); d[1] = pack; d.set(r.bytes(end - r.pos), 2); const src = await rows(d, w, h, 1, depth, false), a = new Uint8Array(w * h), line = depth === 8 ? new Uint8Array(w) : new Float32Array(w); let top = 0; const f = depth === 8 ? null : new Float32Array(w * h);
  for (let q = 0; q < h; q++) { src.read(0, q, line); if (f) { f.set(line, q * w); for (const v of line) if (v > top) top = v; } else a.set(line, q * w); } if (f) { const k = top > 128 ? 1 : 2; for (let i = 0; i < a.length; i++) a[i] = Math.min(255, f[i] * k); } return { w, h, a };
}
/** A round brush is only numbers: size, hardness, roundness, angle. */
function round(size: number, hard: number, flat: number, angle: number): Tip { const R = Math.max(0.5, Math.min(size, 1200) / 2), n = Math.ceil(R * 2) + 2, a = new Uint8Array(n * n), c = Math.cos(angle * Math.PI / 180), s = Math.sin(angle * Math.PI / 180), soft = Math.max(1 / R, 1 - hard); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const dx = x + 0.5 - n / 2, dy = y + 0.5 - n / 2, u = (dx * c - dy * s) / R, v = (dx * s + dy * c) / (R * Math.max(0.02, flat)), d = Math.hypot(u, v), t = Math.max(0, Math.min(1, (1 + 0.5 / R - d) / soft)); a[y * n + x] = 255 * (hard > 0.98 ? t : t * t * (3 - 2 * t)); } return { w: n, h: n, a }; }
function cell(t: Tip): NonNullable<Page['image']> {
  const long = Math.max(t.w, t.h), k = Math.max(1, Math.ceil(long / 560)), w = Math.ceil(t.w / k), h = Math.ceil(t.h / k), n = Math.max(120, Math.ceil(Math.max(w, h) * 1.25)), rgba = new Uint8ClampedArray(n * n * 4).fill(255), ox = n - w >> 1, oy = n - h >> 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, m = 0; for (let j = y * k; j < Math.min(t.h, y * k + k); j++) for (let i = x * k; i < Math.min(t.w, x * k + k); i++) { s += t.a[j * t.w + i]; m++; } const v = 255 - s / (m || 1) * 0.89, o = ((y + oy) * n + x + ox) * 4; rgba[o] = rgba[o + 1] = rgba[o + 2] = v; } return { w: n, h: n, rgba };
}
async function brushes(b: Bytes): Promise<Opened> {
  const r = new Reader(b, false), ver = r.u16(), out: { name: string; t: Tip }[] = []; let lost = 0;
  let also: Opened['also'];
  if (ver === 1 || ver === 2) {
    const n = r.u16(); for (let i = 0; i < n && r.left >= 6; i++) { const type = r.u16(), end = r.u32() + r.pos; if (end > b.length) { lost += n - i; break; } try { r.skip(4); if (type === 1) { r.skip(2); const d = r.u16(), flat = r.u16() / 100, an = r.i16(), hd = r.u16() / 100; out.push({ name: `Round ${d}`, t: round(d, hd, flat, an) }); } else if (type === 2) { r.skip(2); const name = ver === 2 ? plain(uni(r)) : ''; r.skip(9); out.push({ name, t: await tip(r, end) }); } else lost++; } catch { lost++; } r.seek(end); }
  } else if (ver >= 6 && ver <= 10) {
    const sub = r.u16(), tips = new Map<string, Tip>(); let set: Desc[] = [], pat: Opened | null = null; if (sub !== 1 && sub !== 2) throw new Error('These brushes are of a kind we cannot read yet.');
    while (r.left >= 12) { if (r.str(4) !== '8BIM') break; const k = r.str(4), end = Math.min(b.length, r.u32() + r.pos); if (k === 'samp') while (r.pos + 4 < end) { const e = Math.min(end, r.u32() + r.pos), next = e + (4 - (e - r.pos) % 4) % 4; try { const id = r.str(r.u8()); r.skip(sub === 1 ? 10 : 264); tips.set(id, await tip(r, e)); } catch { lost++; } if (next <= r.pos - 1 && next === end) break; r.seek(next); } else if (k === 'desc') { try { r.skip(4); set = desc(r).Brsh ?? []; } catch { set = []; } } else if (k === 'patt' && end - r.pos > 40) { const p = (await tiles(b, r.pos, end, 300, true)).list; if (p.length) pat = shelf(p.map(q => ({ name: q.name, ...laid(q) })), {}); } r.seek(end); while (r.left >= 4 && r.pos < end + 4 && b[r.pos] !== 0x38) r.skip(1); }
    const used = new Set<string>(); for (const s of Array.isArray(set) ? set : []) { const q = s.Brsh, name = plain(s.Nm); if (!q) continue; if (q._ === 'computedBrush') out.push({ name, t: round(num(q.Dmtr, 10), num(q.Hrdn, 100) / 100, num(q.Rndn, 100) / 100, num(q.Angl)) }); else if (q._ === 'sampledBrush' && tips.has(q.sampledData)) { used.add(q.sampledData); out.push({ name, t: tips.get(q.sampledData)! }); } else lost++; } for (const [id, t] of tips) if (!used.has(id)) out.push({ name: '', t }); if (pat) also = [{ name: 'Patterns', view: pat.view }];
  } else throw new Error('These brushes are of a kind we cannot read yet.');
  if (!out.length) throw new Error('There are no brush tips to show in this file.'); return { also, ...shelf(out.slice(0, 400).map(o => ({ name: o.name, w: 240, h: 240, image: cell(o.t) })), { Brushes: out.length, 'Not shown': lost ? `${lost} of them` : undefined }) };
}

/* Patterns */
interface Named extends Tile { name: string; id: string }
/** `sized`: inside other files each pattern is led by its length. */
async function tiles(b: Bytes, at: number, end: number, count: number, sized: boolean): Promise<{ list: Named[]; lost: number; raw: Bytes }> {
  const r = new Reader(b, false, at), list: Named[] = [], parts: Bytes[] = []; let lost = 0;
  for (let i = 0; i < count && r.pos + 24 < end; i++) {
    let stop = 0; if (sized) { const n = r.u32(); stop = r.pos + n; if (n < 20 || stop > end) break; } const from = r.pos; if (r.u32() !== 1) break; const kind = r.u32(); r.skip(4); const name = plain(uni(r)), id = r.str(r.u8()); if (kind === 2) r.skip(772); r.skip(4); const n = r.u32(), e = r.pos + n; if (!stop) stop = e; if (stop > b.length || stop <= from) { lost++; break; }
    const body = b.subarray(from, stop), w = new Uint8Array(4 + (body.length + 3 & ~3)); new DataView(w.buffer).setUint32(0, body.length); w.set(body, 4); parts.push(w); const got = await patterns({ blocks: new Map([['Patt', w]]) } as unknown as Doc, swop), t = got.get(id) ?? [...got.values()][0]; if (t) list.push({ ...t, name, id }); else lost++; r.seek(sized ? from + (stop - from + 3 & ~3) : stop);
  }
  const raw = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let p = 0; for (const q of parts) { raw.set(q, p); p += q.length; } return { list, lost, raw };
}
/** Small tiles are laid side by side, the way they fill a wall. */
function laid(t: Tile): { w: number; h: number; image: NonNullable<Page['image']> } { const cap = 1400; if (Math.max(t.w, t.h) >= 260) { const k = Math.max(1, Math.ceil(Math.max(t.w, t.h) / cap)); if (k === 1) { const s = 300 / Math.max(t.w, t.h); return { w: t.w * s, h: t.h * s, image: { w: t.w, h: t.h, rgba: t.px } }; } } const n = Math.min(1200, Math.max(300, Math.max(t.w, t.h) >= 260 ? 1200 : 300)), px = new Uint8ClampedArray(n * n * 4), k = n === 1200 ? Math.max(t.w, t.h) / n : 1; for (let y = 0, o = 0; y < n; y++) for (let x = 0; x < n; x++, o += 4) { const p = ((y * k | 0) % t.h * t.w + (x * k | 0) % t.w) * 4; for (let c = 0; c < 4; c++) px[o + c] = t.px[p + c]; } return { w: 300, h: 300, image: { w: n, h: n, rgba: px } }; }

/* Styles */
const SIDE = 280, RGB3: Colors = { planes: 3, cmyk: swop, convert: (r, n, o, at) => { for (let x = 0; x < n; x++, at += 4) for (let c = 0; c < 3; c++) o[at + c] = r[c][x]; } };
function plate(): { id: number; data: Bytes }[] { const S = 176, a = new Uint8Array(S * S + 2), R = 22; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const dx = Math.max(0, R - x - .5, x + .5 - S + R), dy = Math.max(0, R - y - .5, y + .5 - S + R); a[2 + y * S + x] = 255 * Math.max(0, Math.min(1, R + .5 - Math.hypot(dx, dy))); } const g = new Uint8Array(S * S + 2).fill(198, 2); return [{ id: -1, data: a }, { id: 0, data: g }, { id: 1, data: g }, { id: 2, data: g }]; }
async function styles(b: Bytes): Promise<Opened> {
  const r = new Reader(b, false, 2); if (r.str(4) !== '8BSL') throw new Error('This style file is damaged.'); r.skip(2); const pn = r.u32(), pe = r.pos + pn; if (pe > b.length) throw new Error('This style file is damaged.'); const pats = pn ? (await tiles(b, r.pos, pe, 5000, true)).raw : new Uint8Array(); r.seek(pe); const n = r.u32(), cells: Parameters<typeof shelf>[0] = [], missing = new Set<string>();
  for (let i = 0; i < n && r.left > 12 && cells.length < 300; i++) {
    const size = r.u32(), end = Math.min(b.length, r.pos + size); try {
      const from = r.pos; r.skip(4); const head = desc(r); let at = -1; for (let p = from; p + 8 < end; p++) if (b[p] === 0x4c && b[p + 1] === 0x65 && b[p + 2] === 0x66 && b[p + 3] === 0x78 && b[p + 4] === 0x4f && b[p + 5] === 0x62) { at = p + 8; break; } let opt: Desc = {}; try { r.skip(4); opt = desc(r).blendOptions ?? {}; } catch { /* only the effects matter */ }
      const blocks = new Map<string, Bytes>(); if (at > 0) { const fx = new Uint8Array(end - at + 8); fx.set(b.subarray(at, end), 8); blocks.set('lfx2', fx); } const o = SIDE - 176 >> 1, layer = { name: '', top: o, left: o, bottom: o + 176, right: o + 176, chans: plate(), blend: opt.Md ? mode(opt.Md) : 'norm', opacity: opt.Opct !== undefined ? num(opt.Opct, 100) / 100 : 1, fill: opt.fillOpacity !== undefined ? num(opt.fillOpacity, 100) / 100 : 1, clip: false, hidden: false, blocks, ranges: new Uint8Array() } as Layer;
      const doc = { psb: false, w: SIDE, h: SIDE, channels: 3, depth: 8, mode: 3, palette: new Uint8Array(), res: new Map(), layers: [layer], count: 1, blocks: new Map(pats.length ? [['Patt', pats]] : []), mergedAlpha: false, merged: 0, bytes: b, names: [] } as unknown as Doc, p = await compose(doc, RGB3, missing), px = p.rgba; for (let q = 0; q < px.length; q += 4) { const a = px[q + 3] / 255; for (let c = 0; c < 3; c++) px[q + c] = 255 + (px[q + c] - 255) * a; px[q + 3] = 255; } cells.push({ name: plain(head.Nm), w: SIDE, h: SIDE, image: { w: SIDE, h: SIDE, rgba: px } });
    } catch { missing.add('damaged styles'); } r.seek(end + (4 - size % 4) % 4);
  }
  if (!cells.length) throw new Error('There are no styles to show in this file.'); return shelf(cells, { Styles: n, 'Not drawn': missing.size ? [...missing].join(', ') : undefined });
}

/* Shapes */
function shapes(b: Bytes, name: string): Opened {
  const r = new Reader(b, false, 4); if (r.u32() !== 2) throw new Error('These shapes are of a kind we cannot read yet.'); const n = r.u32(), list: { name: string; d: string; w: number; h: number }[] = []; let lost = 0;
  for (let i = 0; i < n && r.left > 24; i++) {
    const nm = plain(uni(r)); r.align(4); r.skip(4); const size = r.u32(), end = r.pos + size; if (end > b.length) { lost += n - i; break; } r.str(r.u8()); const y0 = r.i32(), x0 = r.i32(), h = r.i32() - y0, w = r.i32() - x0; if (!(w > 0 && h > 0)) { lost++; r.seek(end); continue; }
    const subs: { open: boolean; k: number[][] }[] = []; while (r.pos + 26 <= end) { const e = r.pos + 26, t = r.u16(); if (t === 0 || t === 3) subs.push({ open: t === 3, k: [] }); else if ((t === 1 || t === 2 || t === 4 || t === 5) && subs.length) { const p = Array.from({ length: 6 }, () => r.i32() / 16777216); subs[subs.length - 1].k.push([p[1] * w, p[0] * h, p[3] * w, p[2] * h, p[5] * w, p[4] * h]); } r.seek(e); }
    const f = (v: number) => +v.toFixed(2), d = subs.filter(s => s.k.length).map(s => { let q = `M${f(s.k[0][2])} ${f(s.k[0][3])}`; for (let j = 1; j <= s.k.length; j++) { if (j === s.k.length && s.open) break; const a = s.k[j - 1], c = s.k[j % s.k.length]; q += `C${f(a[4])} ${f(a[5])} ${f(c[0])} ${f(c[1])} ${f(c[2])} ${f(c[3])}`; } return q + (s.open ? '' : 'Z'); }).join(''); if (d) list.push({ name: nm, d, w, h }); else lost++; r.seek(end);
  }
  if (!list.length) throw new Error('There are no shapes to show in this file.'); const m = list.length, C = 190; let cols = 1; while (cols < m && cols * C / (Math.ceil(m / cols) * (C + 14)) < 1.35) cols++; let s = ''; list.forEach((q, i) => { const x = 24 + i % cols * C, y = 24 + Math.floor(i / cols) * (C + 14), k = 132 / Math.max(q.w, q.h); s += `<path transform="translate(${(x + (C - q.w * k) / 2).toFixed(2)} ${(y + (C - 24 - q.h * k) / 2).toFixed(2)}) scale(${k.toFixed(5)})" d="${q.d}" fill="#1c1c1e" fill-rule="evenodd"/><text x="${x + C / 2}" y="${y + C - 6}" ${FONT} font-size="12.5" fill="#6e6e73" text-anchor="middle">${esc(fit(q.name, 24))}</text>`; });
  return { view: board(cols * C + 48, Math.ceil(m / cols) * (C + 14) + 40, s, '', base(name)), facts: { Shapes: m, 'Not shown': lost || undefined } };
}

export async function open(id: string, i: Input): Promise<Opened | undefined> {
  if (id === 'photoshop-brushes') return brushes(i.bytes); if (id === 'photoshop-styles') return styles(i.bytes); if (id === 'photoshop-shapes') return shapes(i.bytes, i.name);
  if (id === 'photoshop-patterns') { const n = new Reader(i.bytes, false, 6).u32(), t = await tiles(i.bytes, 10, i.bytes.length, Math.min(n, 5000), false); if (!t.list.length) throw new Error('There are no patterns to show in this file.'); return shelf(t.list.slice(0, 300).map(p => ({ name: p.name, ...laid(p) })), { Patterns: n, Size: n === 1 ? `${t.list[0].w} \u00d7 ${t.list[0].h}` : undefined, 'Not shown': n > t.list.length ? `${n - t.list.length} of them` : undefined }); }
}
