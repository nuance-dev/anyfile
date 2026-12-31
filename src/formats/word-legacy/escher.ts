// Office's shared drawing records: a store of pictures and the shapes that use them.
import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import type { Line, Pic } from './model.ts';
import { guess, type Album } from './pictures.ts';

interface Rec { v: number; inst: number; type: number; at: number; end: number }
function* recs(b: Bytes, at: number, end: number): Generator<Rec> { const r = new Reader(b); end = Math.min(end, b.length); while (at + 8 <= end) { const h = r.seek(at).u16(), type = r.u16(), n = r.u32(), z = Math.min(end, at + 8 + n); yield { v: h & 15, inst: h >> 4, type, at: at + 8, end: z }; at += 8 + n; } }
const KIND: Record<number, string> = { 0xf01a: 'emf', 0xf01b: 'wmf', 0xf01c: 'pict', 0xf01d: 'jpeg', 0xf02a: 'jpeg', 0xf01e: 'png', 0xf01f: 'dib', 0xf029: 'tiff' };
async function blip(b: Bytes, k: Rec, album: Album) {
  const kind = KIND[k.type]; if (!kind) return null; let p = k.at + 16 + (k.inst & 1 && k.type !== 0xf01f || k.inst === 0x7a9 ? 16 : 0); if (k.type > 0xf01c) return album.put(b.subarray(p + 1, k.end), kind);
  const r = new Reader(b); r.seek(p + 20); const w = r.i32() / 12700, h = r.i32() / 12700, n = r.u32(), pack = r.u8(); p += 34; let d = b.subarray(p, Math.min(k.end, p + n)); if (pack === 0) try { d = await inflate(d, 'deflate', 1e8); } catch { album.lost++; return null; }
  const g = await album.put(d, kind, w > 0 && h > 0 ? { w, h } : undefined); return g;
}
type Props = Map<number, number> & { data?: Map<number, Bytes> };
function props(b: Bytes, k: Rec, into: Props) { const r = new Reader(b); let x = k.at + k.inst * 6; for (let i = 0; i < k.inst && k.at + i * 6 + 6 <= k.end; i++) { const id = r.seek(k.at + i * 6).u16(), v = r.u32(); into.set(id & 0x3fff, v); if (id & 0x8000) { (into.data ??= new Map()).set(id & 0x3fff, b.subarray(x, Math.min(k.end, x + v))); x += v; } } }
interface Shape { id: number; type: number; flags: number; p: Props; kids?: Shape[]; box?: number[] }
function shapes(b: Bytes, at: number, end: number, out: Shape[], deep = 0) {
  for (const k of recs(b, at, end)) { if (k.type === 0xf002 || k.type === 0xf003) { if (deep < 12) shapes(b, k.at, k.end, out, deep + 1); } else if (k.type === 0xf004) { const s: Shape = { id: 0, type: 0, flags: 0, p: new Map() }; for (const q of recs(b, k.at, k.end)) if (q.type === 0xf00a) { const r = new Reader(b, true, q.at); s.type = q.inst; s.id = r.i32(); s.flags = r.u32(); } else if (q.type === 0xf00b || q.type === 0xf122) props(b, q, s.p); else if (q.type === 0xf00f || q.type === 0xf009) { const r = new Reader(b, true, q.at); (s as Shape).box = [r.i32(), r.i32(), r.i32(), r.i32()]; } out.push(s); } }
}
const colour = (v: number | undefined) => v === undefined || v >>> 24 ? undefined : '#' + [v & 255, v >> 8 & 255, v >> 16 & 255].map(c => c.toString(16).padStart(2, '0')).join('');
const crop = (p: Props): Pic['crop'] => { const f = (k: number) => ((p.get(k) ?? 0) | 0) / 65536, c = [f(0x100), f(0x103), f(0x101), f(0x102)] as [number, number, number, number]; return c.some(v => Math.abs(v) > .002) ? c : undefined; };
const alt = (p: Props) => { const d = p.data?.get(0x381); return d ? new TextDecoder('utf-16le').decode(d).replace(/\0+$/, '') : undefined; };

export interface Art { shape(cp: number): Promise<{ id: number; pic?: Pic; w: number; float: 'left' | 'right' | 'block'; bg?: string; line?: Line } | null>; texts: Map<number, number>; lost: number; /** Large pale words behind every page. */ behind?: { text: string; color?: string; alpha: number; w: number; h: number; turn: number } }
export function drawings(main: Bytes, dgg: Uint8Array, spa: Uint8Array, album: Album, headSpa: Uint8Array = new Uint8Array()): Art {
  const store: Rec[] = [], bse: { at: number; inside: number; end: number; delay: number }[] = [], list: Shape[] = [];
  for (const k of recs(dgg, 0, dgg.length)) { if (k.type !== 0xf000) break; for (const q of recs(dgg, k.at, k.end)) if (q.type === 0xf001) for (const e of recs(dgg, q.at, q.end)) if (e.type === 0xf007) { const r = new Reader(dgg); bse.push({ at: e.at, inside: e.at + 36 + (dgg[e.at + 33] ?? 0), end: e.end, delay: e.end - e.at >= 32 ? r.seek(e.at + 28).u32() : 0xffffffff }); } else bse.push({ at: e.at, inside: e.at - 8, end: e.end, delay: 0xffffffff }); let at = k.end; while (at + 9 < dgg.length) { const [d] = recs(dgg, at + 1, dgg.length); if (!d || d.type !== 0xf002) break; shapes(dgg, d.at, d.end, list); at = d.end; } break; }
  void store; const byId = new Map(list.map(s => [s.id, s])), n = Math.max(0, Math.floor((spa.length - 4) / 30)), q = new Reader(spa), at = new Map<number, number>(); for (let i = 0; i < n; i++) at.set(q.seek(i * 4).i32(), (n + 1) * 4 + i * 26); const got = new Map<number, Awaited<ReturnType<Album['put']>>>();
  const art: Art = { texts: new Map(), lost: 0, async shape(cp) {
    const o = at.get(cp); if (o === undefined) return null; const id = q.seek(o).i32(), x = q.i32(), y = q.i32(), X = q.i32(), Y = q.i32(), f = q.u16(), s = byId.get(id), w = Math.max(0, X - x) / 20, h = Math.max(0, Y - y) / 20, wr = f >> 5 & 15, side = wr === 1 || wr === 3 || w > 330 ? 'block' : x > 3600 || s?.p.get(0x38f) === 3 ? 'right' : 'left'; if (!s) return null;
    const base = { id, w, float: side as 'left' | 'right' | 'block' }, i = s.p.get(0x104);
    if (i && bse[i - 1]) { if (!got.has(i)) { const e = bse[i - 1]; let g = null; if (e.inside + 8 < e.end) { const [k] = recs(dgg, e.inside, e.end); if (k) g = await blip(dgg, k, album); } else if (e.delay < main.length) { const [k] = recs(main, e.delay, main.length); if (k) g = await blip(main, k, album); } got.set(i, g); } const g = got.get(i); return g ? { ...base, pic: { key: g.key, w: w || g.w, h: h || g.h, float: base.float, crop: crop(s.p), alt: alt(s.p) } } : null; }
    const line = s.p.get(0x1ff), fill = s.p.get(0x1bf); if (!s.p.has(0x80)) { const wa = s.p.data?.get(0xc0); if (!wa && s.type !== 0) art.lost++; }
    return { ...base, bg: fill !== undefined && fill & 0x100000 && !(fill & 0x10) || !s.p.has(0x181) ? undefined : colour(s.p.get(0x181)), line: line !== undefined && !(line & 8) && line & 0x80000 ? undefined : { w: (s.p.get(0x1cb) ?? 9525) / 12700, style: 'single', color: colour(s.p.get(0x1c0)) ?? '#000000' } };
  } };
  const utf = (d?: Bytes) => d ? new TextDecoder('utf-16le').decode(d).replace(/\0+$/, '') : '', mark = list.find(s => s.type === 136 && /watermark/i.test(utf(s.p.data?.get(0x380))) && utf(s.p.data?.get(0xc0)).trim());
  if (mark) { const m = Math.floor((headSpa.length - 4) / 30), r = new Reader(headSpa); for (let i = 0; i < m; i++) { r.seek((m + 1) * 4 + i * 26); if (r.i32() !== mark.id) continue; const x = r.i32(), y = r.i32(), w = (r.i32() - x) / 20, h = (r.i32() - y) / 20; if (w > 20 && h > 5 && w < 2000 && h < 2000) { const text = utf(mark.p.data!.get(0xc0)).trim().slice(0, 200); art.behind = { text, color: colour(mark.p.get(0x181)), alpha: Math.max(.1, Math.min(.5, (mark.p.get(0x182) ?? 65536) / 65536)), w, h: Math.min(h, w * 3.2 / text.length), turn: ((mark.p.get(4) ?? 0) | 0) / 65536 }; } break; } }
  return art;
}

/** A picture that stands in the line like a letter. */
export async function inlinePicture(d: Uint8Array, at: number, album: Album, v8: boolean): Promise<Pic | null> {
  if (at + 48 > d.length) return null; const r = new Reader(d), n = r.seek(at).i32(), head = r.u16(), mm = r.i16(), X = r.i16(), Y = r.i16(); if (n < head || head < 44 || at + head > d.length) return null; const end = Math.min(d.length, at + n);
  const gw = r.seek(at + 28).i16() / 20, gh = r.i16() / 20, mx = r.u16() / 1000, my = r.u16() / 1000, cl = r.i16() / 20, ct = r.i16() / 20, cr = r.i16() / 20, cb = r.i16() / 20, w = gw * (mx || 1), h = gh * (my || 1); let p = at + head;
  const size = (g: { w?: number; h?: number }, c?: Pic['crop']) => { const bad = !(w > 0 && h > 0); let a = bad ? g.w : (gw - cl - cr) * (mx || 1), b = bad ? g.h : (gh - ct - cb) * (my || 1); if (!bad && c) { a = w * (1 - c[1] - c[3]); b = h * (1 - c[0] - c[2]); } return { w: a, h: b }; };
  if (mm === 0x64 || mm === 0x66) {
    if (mm === 0x66) p += 1 + d[p]; const list: Shape[] = []; let g: Awaited<ReturnType<Album['put']>> = null, seen = false;
    for (const k of recs(d, p, end)) { if (k.type === 0xf004) shapes(d, k.at - 8, k.end, list); else if (k.type === 0xf007) { const [q] = recs(d, k.at + 36 + (d[k.at + 33] ?? 0), k.end); if (q) { seen = true; g = await blip(d, q, album); } } else if (KIND[k.type]) { seen = true; g = await blip(d, k, album); } if (g) break; }
    if (!g) return null; const s = list[0], c = s && crop(s.p); void seen; return { key: g.key, ...size(g, c), crop: c, alt: s && alt(s.p) };
  }
  let kind = mm === 99 ? 'tiff' : mm === 98 ? '' : 'wmf'; if (mm === 94 || mm === 98 || mm === 99) { const l = d[p]; const at2 = p + 1 + l; if (mm !== 98 && at2 < end) p = at2; } const b = d.subarray(p, end); if (!v8 && guess(b)) kind = guess(b); if (!b.length) return null;
  const g = await album.put(b, kind, { w: X > 0 && mm === 8 ? X / 2540 * 72 : gw, h: Y > 0 && mm === 8 ? Y / 2540 * 72 : gh }); if (!g) return null; const c: Pic['crop'] = gw > 0 && gh > 0 && (cl || cr || ct || cb) ? [ct / gh, cr / gw, cb / gh, cl / gw] : undefined; return { key: g.key, ...size(g, c), crop: c };
}
