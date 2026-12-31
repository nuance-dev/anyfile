import { Reader, decodeText, esc } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { moving } from './ase.ts';
import { png } from './png.ts';
import { bounds, cut, lay, paint, pix, remap, type Mode, type Pix } from './raster.ts';
import { rows } from './sheet.ts';

/* M.U.G.E.N and Ikemen fighters */
interface Fig { group: number; no: number; x: number; y: number; art: () => Promise<Pix> | Pix }
function pcx(b: Bytes): { w: number; h: number; idx: Uint8Array; pal: Uint8Array | null } {
  const r = new Reader(b); if (r.u8() !== 10) throw new Error('not a PCX'); r.skip(2); const bits = r.u8(), x0 = r.u16(), y0 = r.u16(), w = r.u16() - x0 + 1, h = r.u16() - y0 + 1; r.seek(65); const planes = r.u8(), line = r.u16(); if (bits !== 8 || planes !== 1) throw new Error('unusual PCX'); pix(w, h);
  const idx = new Uint8Array(w * h), tail = b.length > 896 && b[b.length - 769] === 12; const end = tail ? b.length - 769 : b.length; let p = 128;
  for (let y = 0; y < h; y++) for (let x = 0; x < line && p < end;) { let c = b[p++], n = 1; if (c >= 192) { n = c & 63; c = b[p++]; } while (n-- > 0 && x < line) { if (x < w) idx[y * w + x] = c; x++; } }
  let pal: Uint8Array | null = null; if (tail) { pal = new Uint8Array(1024).fill(255); for (let i = 0; i < 256; i++) pal.set(b.subarray(b.length - 768 + i * 3, b.length - 765 + i * 3), i * 4); } return { w, h, idx, pal };
}
function unpack(b: Bytes, kind: number, n: number): Uint8Array {
  const out = new Uint8Array(n); let j = 0, i = 0; const put = (c: number, k: number) => { while (k-- > 0 && j < n) out[j++] = c; };
  if (kind === 2) while (j < n && i < b.length) { const c = b[i++]; if ((c & 0xc0) === 0x40) put(b[i++], c & 0x3f); else put(c, 1); }
  else if (kind === 3) while (j < n && i < b.length) { const run = b[i++], c = b[i++]; let left = c & 127; put(c & 128 ? b[i++] : 0, run + 1); while (left-- > 0 && i < b.length) { const v = b[i++]; put(v & 31, (v >> 5) + 1); } }
  else if (kind === 4) { let bits = 0, spare = 0; while (j < n && i < b.length) { const ctl = b[i++]; for (let k = 0; k < 8 && j < n && i < b.length; k++) { const d = b[i++]; if (!(ctl >> k & 1)) { d >> 5 ? put(d & 31, d >> 5) : put(d, b[i++] + 8); continue; } let len: number, back: number; if (d & 63) { spare |= (d & 0xc0) >> bits; bits += 2; len = d & 63; if (bits < 8) back = b[i++] + 1; else { back = spare + 1; spare = bits = 0; } } else { back = (d << 2 | b[i++]) + 1; len = b[i++] + 2; } if (back > j) throw new Error('damaged'); for (let q = 0; q <= len && j < n; q++, j++) out[j] = out[j - back]; } } }
  else out.set(b.subarray(0, n)); return out;
}
function figures(b: Bytes): Fig[] {
  const r = new Reader(b); if (r.str(11) !== 'ElecbyteSpr') throw new Error('not a sprite file'); r.seek(15); const major = r.u8(), out: Fig[] = [];
  if (major === 1) {
    r.skip(4); const n = Math.min(r.u32(), 65536); let at = r.u32(), pal: Uint8Array | null = null; const raw: { b: Bytes; pal: () => Uint8Array | null }[] = [];
    for (let i = 0; i < n && at > 0 && at + 32 <= b.length; i++) {
      r.seek(at); const next = r.u32(), len = r.u32(), x = r.i16(), y = r.i16(), group = r.u16(), no = r.u16(), link = r.u16(), same = r.u8() !== 0, d = b.subarray(at + 32, next > at ? Math.min(next, b.length) : b.length);
      if (!len && raw[link]) raw.push(raw[link]); else { let own: Uint8Array | null = null; if (!same && d.length > 896 && d[d.length - 769] === 12) { own = new Uint8Array(1024).fill(255); for (let k = 0; k < 256; k++) own.set(d.subarray(d.length - 768 + k * 3, d.length - 765 + k * 3), k * 4); } if (own) pal = own; const use = own ?? pal; raw.push({ b: d, pal: () => use }); }
      const me = raw[i]; out.push({ group, no, x, y, art: () => { const p = pcx(me.b); return paint(p.idx, p.w, p.h, me.pal() ?? p.pal ?? new Uint8Array(1024), 0); } }); if (next <= at) break; at = next;
    }
  } else if (major === 2) {
    r.seek(36); const so = r.u32(), sn = Math.min(r.u32(), 65536), po = r.u32(), pn = Math.min(r.u32(), 65536), lo = r.u32(); r.skip(4); const to = r.u32(), pals: Uint8Array[] = [];
    for (let i = 0; i < pn && po + i * 16 + 16 <= b.length; i++) { r.seek(po + i * 16 + 6); const link = r.u16(), off = r.u32(), len = r.u32(); if (!len && pals[link]) { pals.push(pals[link]); continue; } const p = new Uint8Array(1024); p.set(b.subarray(lo + off, lo + off + Math.min(1024, len))); for (let k = 7; k < 1024; k += 4) p[k] = 255; pals.push(p); }
    const nodes: Fig[] = []; for (let i = 0; i < sn && so + i * 28 + 28 <= b.length; i++) {
      r.seek(so + i * 28); const group = r.u16(), no = r.u16(), w = r.u16(), h = r.u16(), x = r.i16(), y = r.i16(), link = r.u16(), fmt = r.u8(), depth = r.u8(), off = r.u32(), len = r.u32(), pi = r.u16(), flags = r.u16(); if (!len) { if (nodes[link]) nodes.push({ ...nodes[link], group, no, x, y }); else nodes.push({ group, no, x, y, art: () => { throw new Error('empty'); } }); continue; }
      const at = (flags & 1 ? to : lo) + off; nodes.push({ group, no, x, y, art: async () => { const d = b.subarray(at + (fmt ? 4 : 0), at + len); if (fmt >= 10) { const p = await png(d); if (fmt > 10) return p; return greyless(d, p, pals[pi]); } if (depth !== 8 && depth !== 5) throw new Error('unusual depth'); pix(w, h); return paint(unpack(d, fmt, w * h), w, h, pals[pi] ?? new Uint8Array(1024), 0); } });
    } return nodes;
  } else throw new Error('unknown version'); return out;
}
/** A PNG that carries a throwaway palette: its indexes point into the file's own. */
async function greyless(d: Bytes, was: Pix, pal?: Uint8Array): Promise<Pix> {
  if (!pal) return was; const c = d.slice(), v = new DataView(c.buffer); let p = 8; while (p + 12 <= c.length) { const n = v.getUint32(p), k = String.fromCharCode(...c.subarray(p + 4, p + 8)); if (k === 'PLTE') for (let i = 0; i < n / 3; i++) c.set([i, i, i], p + 8 + i * 3); if (k === 'tRNS') c[p + 4] = 120; p += n + 12; }
  const idx = await png(c), out = new Uint8Array(was.w * was.h); for (let i = 0; i < out.length; i++) out[i] = idx.rgba[i * 4]; return paint(out, was.w, was.h, pal, 0);
}
export async function sff(input: Input): Promise<Opened> {
  const all = figures(input.bytes), list: { name: string; w: number; h: number; image: Pix }[] = []; let area = 0, bad = 0; for (const f of [...all].sort((a, b) => a.group - b.group || a.no - b.no)) { if (list.length >= 3000 || area > 4e7) break; try { const p = await f.art(); area += p.w * p.h; if (p.w * p.h > 1) list.push({ name: `${f.group}, ${f.no}`, w: p.w, h: p.h, image: p }); } catch { bad++; } }
  if (!list.length) throw new Error('no sprites'); const air = await input.sibling(input.name.replace(/\.[^.]*$/, '.air')).catch(() => null), clips = air ? await actions(decodeText(air), all) : [];
  return { view: rows(list, 12), also: clips.length ? clips : undefined, facts: { Sprites: all.length, Groups: new Set(all.map(f => f.group)).size, Animations: clips.length || undefined, 'Not shown': all.length - list.length > bad && list.length >= 3000 || area > 4e7 ? all.length - list.length : bad || undefined } };
}
const NAMES: Record<number, string> = { 0: 'Standing', 5: 'Turning', 10: 'Crouching down', 11: 'Crouching', 12: 'Standing up', 20: 'Walking', 21: 'Walking back', 40: 'Jump start', 41: 'Jumping', 47: 'Landing', 100: 'Running', 105: 'Hopping back', 120: 'Guard', 195: 'Taunt', 5300: 'Dizzy', 5110: 'Lying down' };
async function actions(t: string, all: Fig[], max = 24) {
  const at = new Map(all.map(f => [`${f.group},${f.no}`, f])), out: { name: string; view: Opened['view']; no: number }[] = [], cache = new Map<Fig, Pix | null>(); let total = 0;
  const parts = [...t.replace(/;.*$/gm, '').matchAll(/^\s*\[\s*begin action\s+(-?\d+)\s*\]([^[]*(?:\[(?!\s*begin)[^[]*)*)/gim)].map(m => [+m[1], m[2]] as const), known = (n: number) => n in NAMES ? 0 : 1;
  for (const [no, body] of [...parts].sort((a, b) => known(a[0]) - known(b[0]) || a[0] - b[0])) {
    if (out.length >= max || total > 2.5e7) break; const cells: { f: Fig; p: Pix; x: number; y: number; ms: number; mode: Mode }[] = [];
    for (const l of body.split(/\r?\n/)) { const m = /^\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*(?:,\s*([hvHV]*))?\s*(?:,\s*(\w+))?/.exec(l); if (!m) continue; const f = at.get(`${+m[1]},${+m[2]}`); if (!f) continue; let p = cache.get(f); if (p === undefined) { try { p = await f.art(); } catch { p = null; } cache.set(f, p); } if (!p) continue; const fh = /h/i.test(m[6] ?? ''), fv = /v/i.test(m[6] ?? ''), q = p; cells.push({ f, p: fh || fv ? remap(q, q.w, q.h, (x, y) => [fh ? q.w - 1 - x : x, fv ? q.h - 1 - y : y]) : q, x: +m[3] - (fh ? q.w - f.x : f.x), y: +m[4] - (fv ? q.h - f.y : f.y), ms: +m[5] < 0 ? 1000 : Math.max(1, +m[5]) * 1000 / 60, mode: 'normal' }); }
    if (!cells.length || cells.length > 400) continue; const x0 = Math.min(...cells.map(c => c.x)), y0 = Math.min(...cells.map(c => c.y)), w = Math.max(...cells.map(c => c.x + c.p.w)) - x0, h = Math.max(...cells.map(c => c.y + c.p.h)) - y0; if (w > 4096 || h > 4096 || w * h * cells.length > 2e7) continue; total += w * h * cells.length;
    out.push({ no, name: NAMES[no] ?? String(no), view: moving(w, h, cells.map(c => { const p = pix(w, h); lay(p, c.p, c.x - x0, c.y - y0); return { rgba: p.rgba, ms: c.ms }; })) });
  }
  return out.sort((a, b) => a.no - b.no).map(({ name, view }) => ({ name, view }));
}
export async function air(input: Input): Promise<Opened> {
  const b = await input.sibling(input.name.replace(/\.[^.]*$/, '.sff')); if (!b) throw new Error('its sprite file is not next to it'); const clips = await actions(decodeText(input.bytes), figures(b)); if (!clips.length) throw new Error('nothing moves');
  return { view: clips[0].view, also: clips.length > 1 ? clips : undefined, facts: { Animations: (decodeText(input.bytes).match(/^\s*\[\s*begin action/gim) ?? []).length } };
}

/** Android pictures whose edges say which parts may stretch. */
export async function ninePatch(input: Input): Promise<Opened> {
  const p = await png(input.bytes), W = p.w - 2, H = p.h - 2; if (W < 1 || H < 1) throw new Error('too small'); const ink = (x: number, y: number) => { const i = (y * p.w + x) * 4, a = p.rgba[i + 3]; if (!a || p.rgba[i] > 250 && p.rgba[i + 1] > 250 && p.rgba[i + 2] > 250) return false; if (a === 255 && (p.rgba[i] < 5 || p.rgba[i] > 250) && p.rgba[i + 1] < 5 && p.rgba[i + 2] < 5) return p.rgba[i] < 5; throw new Error('no stretch marks'); };
  const runs = (n: number, at: (i: number) => boolean) => { const o: [number, number][] = []; for (let i = 0; i < n; i++) if (at(i)) { const l = o.at(-1); if (l && l[1] === i) l[1]++; else o.push([i, i + 1]); } return o; }, sx = runs(W, i => ink(i + 1, 0)), sy = runs(H, i => ink(0, i + 1)); if (!sx.length && !sy.length) throw new Error('no stretch marks');
  const art = cut(p, 1, 1, W, H), map = (n: number, to: number, s: [number, number][]) => { const grow = s.reduce((a, [x, y]) => a + y - x, 0), more = to - n, out: number[] = []; if (!grow) return Array.from({ length: n }, (_, i) => i); let at = 0, gave = 0, seen = 0; for (const [a, b] of s) { while (at < a) out.push(at++); seen += b - a; const total = Math.round(more * seen / grow), len = b - a + total - gave; gave = total; for (let i = 0; i < len; i++) out.push(a + (i + .5) * (b - a) / len | 0); at = b; } while (at < n) out.push(at++); return out; };
  const size = (tw: number, th: number, name: string) => { const mx = map(W, tw, sx), my = map(H, th, sy), q = remap(art, mx.length, my.length, (x, y) => [mx[x], my[y]]); return { name, w: q.w, h: q.h, image: q }; }, big = Math.max(W, H);
  const list = [{ name: 'Picture', w: W, h: H, image: art }, ...(sx.length ? [size(W + big * 2, H, 'Wider')] : []), ...(sy.length ? [size(W, H + big, 'Taller')] : []), ...(sx.length && sy.length ? [size(W + big * 2, H + big, 'Both')] : [])];
  return { view: { kind: 'boards', boards: place(list, Math.max(10, Math.round(big * .35))) }, facts: { Dimensions: `${W} × ${H}`, 'Stretches across': sx.map(([a, b]) => `${a} to ${b}`).join(', '), 'Stretches down': sy.map(([a, b]) => `${a} to ${b}`).join(', ') } };
}
const place = <T extends { w: number; h: number }>(l: T[], g: number) => { const [a, b, c, d] = l; if (l.length < 4) { let x = 0; return l.map(o => { const q = { ...o, x, y: 0 }; x += o.w + g; return q; }); } return [{ ...a, x: 0, y: 0 }, { ...b, x: a.w + g, y: 0 }, { ...c, x: 0, y: a.h + g }, { ...d, x: a.w + g, y: a.h + g }]; };

/** Colours as people pass them around: one to a line. */
export function colours(list: string[], name: string, facts: Opened['facts'] = {}): Opened {
  if (!list.length) throw new Error('no colours'); const n = Math.min(list.length, 4096), cols = n <= 8 ? n : n <= 64 ? 8 : 16, S = 100, H = 124, dark = n > 256, w = cols * S, h = Math.ceil(n / cols) * (dark ? S : H);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${list.slice(0, n).map((c, i) => { const x = i % cols * S, y = Math.floor(i / cols) * (dark ? S : H); return `<rect x="${x + 4}" y="${y + 4}" width="92" height="92" rx="14" fill="#${c}"${/^(f[4-9a-f]){3}$/i.test(c) ? ' stroke="#ddd"' : ''}/>${dark ? '' : `<text x="${x + 50}" y="${y + 113}" font-family="Inter,system-ui,sans-serif" font-size="12" fill="#777" text-anchor="middle">${esc(c.toUpperCase())}</text>`}`; }).join('')}</svg>`;
  return { view: { kind: 'boards', boards: [{ x: 0, y: 0, w, h, svg, name }] }, facts: { Colours: list.length, ...facts } };
}
export { bounds };
