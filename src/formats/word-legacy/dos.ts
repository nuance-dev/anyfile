// Word for DOS and Windows Write. Two programs, one layout: text from byte 128, then formatting in pages of 128 bytes.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { flat, isPara, type Block, type Chp, type Doc, type Item, type Line, type Note, type Pap, type Tab } from './model.ts';
import { deviceBits, object } from './ole1.ts';
import { Album } from './pictures.ts';
import { render } from './render.ts';
import { dec, dos as letters, ofCharset } from './text.ts';

/** Runs of formatting: where each ends and the bytes that differ from the usual. */
export function runs(b: Bytes, first: number, last: number, from: number, to: number): { z: number; d: Bytes }[] {
  const out: { z: number; d: Bytes }[] = [], r = new Reader(b); let at = from;
  for (let p = first; p < last && (p + 1) * 128 <= b.length && at < to; p++) { const P = p * 128, n = b[P + 127]; if (n > 20) break; for (let i = 0; i < n; i++) { const z = r.seek(P + 4 + i * 6).u32(), o = r.u16(); if (z <= at) continue; let d: Bytes = b.subarray(0, 0); if (o < 123) { const q = P + 4 + o; d = b.subarray(q + 1, Math.min(P + 127, q + 1 + b[q])); } out.push({ z: Math.min(z, to), d }); at = z; } } if (at < to) out.push({ z: to, d: b.subarray(0, 0) }); return out;
}
const MSCOL = ['', '#c00000', '#00a000', '#0000c0', '#800080', '#b000b0', '#a08000', '#ffffff'];

export async function dos(b: Bytes): Promise<Opened> {
  const r = new Reader(b), album = new Album(), write = r.seek(0x60).u16() !== 0, end = Math.min(r.seek(14).u32(), b.length), pn = Array.from({ length: 6 }, () => r.u16()); if (end < 128) throw new Error('This document is damaged.');
  const chars = runs(b, Math.ceil(end / 128), pn[0], 128, end), paras = runs(b, pn[0], pn[1], 128, end), fonts: { name: string; cs: number }[] = [];
  if (write && pn[4] < pn[5] + 99 && pn[4]) { try { r.seek(pn[4] * 128); let left = r.u16(), page = pn[4]; while (left-- > 0) { let n = r.u16(); if (n === 0xffff) { r.seek(++page * 128); n = r.u16(); } if (!n || n > 120) break; const q = r.pos; r.u8(); fonts.push({ name: r.text(n - 1, 'windows-1252'), cs: 0 }); r.seek(q + n); } } catch { /* the usual face */ } }
  if (write) for (const f of fonts) f.cs = / CE$/.test(f.name) ? 238 : / Cyr$/.test(f.name) ? 204 : / Greek$/.test(f.name) ? 161 : / Tur$/.test(f.name) ? 162 : / Baltic$/.test(f.name) ? 186 : 0;
  const sep = pn[2] * 128; let width = 432; if (sep + 20 < b.length && pn[2] !== pn[3]) { const W = r.seek(sep + 5).u16(), L = r.seek(sep + 13).u16(); let T = r.u16(); if (!write) T = W - 2 * L; if (W > 3000 && W < 40000) width = (T > 2000 && T < W ? T : W - 2880) / 20; }
  const face = (n: number) => write ? fonts[n]?.name || 'Arial' : n < 8 ? 'Courier New' : n < 16 ? 'Helvetica' : n < 32 ? 'Times New Roman' : 'Courier New', usual: Chp = { font: face(0), size: 12 };
  const chp = (d: Bytes): { c: Chp; special: boolean } => {
    const g = (i: number, no = 0) => i < d.length ? d[i] : no, f = g(1), c: Chp = { font: face(f >> 2 | (write ? (g(4) & 7) << 6 : 0)), size: Math.max(4, g(2, 24) / 2) }, k = g(3), up = g(5) << 24 >> 24, st = g(0) & 1 ? g(0) >> 1 & 63 : 0;
    if (f & 1) c.b = true; if (f & 2) c.i = true; if (k & 1) c.u = 'single'; if (!write) { if (k & 2) c.strike = true; if (k & 4) c.u = 'double'; if ((k & 0x30) === 0x10) c.caps = true; if ((k & 0x30) === 0x30) c.small = true; if (k & 0x80) c.hide = true; if (g(6) & 7) c.color = MSCOL[g(6) & 7]; } if (up) c.script = up > 0 ? 1 : 2; else if (!write && st === 13) c.script = 1; return { c, special: !!(k & 0x40) };
  };
  const pap = (d: Bytes) => {
    const g = (i: number, no = 0) => i < d.length ? d[i] : no, w = (i: number, no = 0) => i + 1 < d.length ? (d[i] | d[i + 1] << 8) << 16 >> 16 : no, p: Pap = { ...flat(), align: (['left', 'center', 'right', 'justify'] as const)[g(1) & 3], right: w(4) / 20, left: w(6) / 20, first: w(8) / 20, before: w(12) / 20, after: w(14) / 20 }, ln = w(10, 240); if (ln > 240) p.line = ln / 240; const tabs: Tab[] = [];
    for (let i = 22; i + 3 < d.length; i += 4) { const x = w(i) / 20, k = d[i + 2]; if (x > 0) tabs.push({ at: x, kind: write ? k & 3 ? 'd' : 'l' : (['l', 'c', 'r', 'd'] as const)[k & 7] ?? 'l', lead: write ? undefined : ['', '.', '-', '_'][k >> 3 & 7] || undefined }); } p.tabs = tabs;
    const f = g(16); if (!write && f >> 4) { const kind = f >> 6, side = (f >> 4 & 3) === 1 ? 15 : g(17) & 15, l: Line = { w: [.75, 1.5, 2.25, 3][kind], style: kind === 2 ? 'double' : 'single', pad: 3 }; if (side) p.box = { l: side & 1 ? l : null, r: side & 2 ? l : null, t: side & 4 ? l : null, b: side & 8 ? l : null }; if (g(18) && g(18) <= 100) { const v = Math.round(255 - g(18) * 1.5).toString(16).padStart(2, '0'); p.bg = '#' + v + v + v; } }
    return { p, rhc: f & 15, art: write && !!(f & 16) };
  };
  const notes: Note[] = [], refs = new Map<number, number>(), spans: [number, number][] = []; let textEnd = end;
  if (!write && pn[1] < pn[2]) { const q = r.seek(pn[1] * 128), n = Math.min(q.u16(), 2000); q.u16(); const l: [number, number][] = []; for (let i = 0; i < n && q.left > 8; i++) l.push([q.u32() + 128, q.u32() + 128]); let k = 0; for (let i = 0; i + 1 < l.length; i++) { if (l[i][1] >= end || l[i + 1][1] < l[i][1]) break; if (!i) textEnd = l[0][1]; const note = b[l[i][0]] === 4 ? 'comment' : 'foot', from = l[i][0], stop = chars.find(c => c.z > from)?.z ?? from, own = b[from] > 31 ? letters(b.subarray(from, Math.min(stop, from + 12))) : ''; refs.set(from, notes.length); spans.push([l[i][1], l[i + 1][1]]); notes.push({ kind: note, label: own || String(++k), blocks: [] }); } }
  let head: Block[] | undefined, foot: Block[] | undefined; const wide = b.subarray(128, end).some(c => c === 0xb7 || c === 0xb5 || c === 0xb6 || c === 0xc7 || c === 0xc6);
  const story = async (from: number, to: number, main: boolean): Promise<Block[]> => {
    const out: Block[] = []; let ci = 0, at = from, broke = false;
    for (const { z, d } of paras) {
      if (z <= from) continue; if (at >= to) break; const stop = Math.min(z, to), { p, rhc, art } = pap(d); const items: Item[] = []; let edge: Chp | undefined, page = false;
      if (art) { const g = await drawing(b.subarray(at, stop)); if (g) { const x = p.align === 'left' ? g.x : 0; out.push({ p: { ...p, left: Math.max(p.left, x), first: 0 }, items: [{ pic: { key: g.key, w: g.w, h: g.h } }] }); } at = stop; continue; }
      while (at < stop) {
        while (ci && chars[ci - 1].z > at) ci--; while (ci < chars.length && chars[ci].z <= at) ci++; const run = chars[ci] ?? { z: end, d: b.subarray(0, 0) }, zz = Math.min(run.z, stop), { c, special } = chp(run.d); edge = c; const raw = b.subarray(at, zz);
        const n = main && refs.has(at) ? refs.get(at)! : -1; if (n >= 0) { if (special || c.script) items.push({ note: n }); else items.push({ note: n }); at = zz; continue; }
        if (special) { const s = [...raw].map(k => k === 1 ? '1' : k === 9 ? '2' : k === 4 || k === 5 ? '' : k < 32 ? '' : letters(new Uint8Array([k]))).join(''); if (s) items.push({ t: s, c }); at = zz; continue; }
        let s = write ? raw.some(k => k > 127) ? dec(ofCharset(fonts.find(f => f.name === c.font)?.cs ?? 0)).decode(raw) : String.fromCharCode(...raw.subarray(0, 60000)) : letters(raw, wide); if (/[\f]/.test(s) || !write && raw.includes(12)) { page = true; s = s.replace(/[\f♀]/g, ''); }
        s = s.replace(/\r\n?|\n/g, '').replace(/♂|\u000b/g, '\n').replace(write ? /\u001f/g : /▼/g, '\u00ad'); if (!write) s = s.replace(/\0/g, ''); if (s) items.push({ t: s, c }); at = zz;
      }
      const block = { p, items, end: edge }; if (broke) { p.newPage = true; broke = false; } if (page) broke = true;
      if (rhc && main) { const isFoot = write ? b[z - 1] !== undefined && (d[16] & 1) : rhc & 1; if (write ? d[16] & 6 : true) { if (isFoot) (foot ??= []).push(block); else (head ??= []).push(block); continue; } }
      if (page && !items.length) continue; out.push(block);
    }
    return out;
  };
  const drawing = async (d: Bytes): Promise<{ key: string; w: number; h: number; x: number } | null> => {
    if (d.length < 40) return null; const q = new Reader(d), mm = q.u16(), X = q.u16(), Y = q.u16(), x = q.seek(8).u16() / 20, dw = q.u16() / 20, dh = q.u16() / 20, bm = { w: q.seek(18).u16(), h: q.u16(), row: q.u16(), n: d[24] * d[25] }, head = q.seek(30).u16() || 40, mx = q.seek(36).u16() / 1000 || 1, my = q.u16() / 1000 || 1, body = d.subarray(head); let g: { key: string; w?: number; h?: number } | null = null;
    try { if (mm === 0xe4) g = await object(body, album); else if (mm === 0xe3) g = await album.put(deviceBits(body, bm.w, bm.h, bm.row, bm.n), 'dib'); else g = await album.put(body, 'wmf', { w: X / 2540 * 72, h: Y / 2540 * 72 }); } catch { album.lost++; } if (!g) return null; return { key: g.key, x, w: (dw || g.w || 100) * (mm === 0xe3 ? 1 : mx), h: (dh || g.h || 100) * (mm === 0xe3 ? 1 : my) };
  };
  const blocks = await story(128, textEnd, true); for (let i = 0; i < spans.length; i++) { const l = await story(spans[i][0], spans[i][1], false), f = l[0]; if (f && isPara(f)) { const a = f.items[0]; if (a && 't' in a && (a.t.trim() === notes[i].label)) f.items.shift(); const t = f.items[0]; if (t && 't' in t) t.t = t.t.replace(/^[ ,]+/, ''); } notes[i].blocks = l; }
  const doc: Doc = { blocks, notes, head, foot, width, tab: 36, base: usual, lost: album.gaps }; return render(doc, album.images);
}
