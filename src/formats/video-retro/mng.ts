// MNG animations and JNG images: the moving and the JPEG relatives of PNG.
import { Reader, concat, inflate } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';

interface Pic { w: number; h: number; rgba: Uint8Array }
type Chunk = { type: string; d: Bytes };
interface Thing { pic: Pic; x: number; y: number; show: boolean; clip: number[] | null }
const ROOM = 400e6, sane = (w: number, h: number) => { if (!(w > 0 && h > 0 && w * h <= 64e6)) throw new Error('This image is damaged'); };

function* chunks(b: Bytes): Generator<Chunk> { const r = new Reader(b, false, 8); while (r.left >= 12) { const n = r.u32(), type = r.str(4); if (n > r.left) { yield { type, d: r.bytes(r.left) }; return; } yield { type, d: r.bytes(n) }; r.skip(4); } }

const PASS = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
/** PNG samples, unfiltered: calls put(x, y, samples at) for every pixel, 16 bits reduced to 8. */
async function samples(idat: Bytes, w: number, h: number, depth: number, n: number, laced: boolean) {
  sane(w, h); const raw = await inflate(idat, 'deflate', (w * n * depth / 8 + 2) * h * 1.2 + 4096), out = new Uint8Array(w * h * n), bpp = Math.max(1, n * depth >> 3); let p = 0;
  for (const [x0, y0, dx, dy] of laced ? PASS : [[0, 0, 1, 1]]) {
    const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy); if (pw < 1 || ph < 1) continue; const row = Math.ceil(pw * n * depth / 8); let prev = new Uint8Array(row);
    for (let y = 0; y < ph; y++) {
      if (p + 1 + row > raw.length) return out; const f = raw[p++], c = raw.slice(p, p + row); p += row;
      for (let i = 0; i < row; i++) { const a = i >= bpp ? c[i - bpp] : 0, u = prev[i], q = i >= bpp ? prev[i - bpp] : 0; if (f === 1) c[i] += a; else if (f === 2) c[i] += u; else if (f === 3) c[i] += a + u >> 1; else if (f === 4) { const e = a + u - q, pa = Math.abs(e - a), pb = Math.abs(e - u), pc = Math.abs(e - q); c[i] += pa <= pb && pa <= pc ? a : pb <= pc ? u : q; } }
      for (let x = 0; x < pw; x++) for (let k = 0; k < n; k++) { const s = x * n + k, v = depth === 8 ? c[s] : depth === 16 ? c[s * 2] : c[s * depth >> 3] >> 8 - depth - (s * depth & 7) & (1 << depth) - 1; out[((y0 + y * dy) * w + x0 + x * dx) * n + k] = v; }
      prev = c;
    }
  }
  return out;
}
async function png(list: Chunk[], plte?: Bytes, trns?: Bytes): Promise<Pic> {
  const r = new Reader(list[0].d, false), w = r.u32(), h = r.u32(), depth = r.u8(), type = r.u8(); r.skip(2); const laced = !!r.u8(), n = [1, 0, 3, 1, 2, 0, 4][type]; if (!n || ![1, 2, 4, 8, 16].includes(depth)) throw new Error('This image is damaged');
  const own = list.find(c => c.type === 'PLTE' && c.d.length); if (own) { plte = own.d; trns = undefined; } const t = list.find(c => c.type === 'tRNS'); if (t) trns = t.d;
  const s = await samples(concat(list.filter(c => c.type === 'IDAT').map(c => c.d)), w, h, depth, n, laced), o = new Uint8Array(w * h * 4), up = type === 0 && depth < 8 ? 255 / ((1 << depth) - 1) : 1, key = trns && type !== 3 && trns.length >= n * 2 ? Array.from({ length: n }, (_, k) => depth === 16 ? trns![k * 2] : trns![k * 2 + 1]) : null;
  for (let i = 0, q = 0, a = 0; i < w * h; i++, q += n, a += 4) {
    if (type === 3) { const c = s[q] * 3; o[a] = plte?.[c] ?? 0; o[a + 1] = plte?.[c + 1] ?? 0; o[a + 2] = plte?.[c + 2] ?? 0; o[a + 3] = trns?.[s[q]] ?? 255; }
    else if (n < 3) { o[a] = o[a + 1] = o[a + 2] = s[q] * up; o[a + 3] = n === 2 ? s[q + 1] : key && key[0] === s[q] ? 0 : 255; } else { o[a] = s[q]; o[a + 1] = s[q + 1]; o[a + 2] = s[q + 2]; o[a + 3] = n === 4 ? s[q + 3] : key && key[0] === s[q] && key[1] === s[q + 1] && key[2] === s[q + 2] ? 0 : 255; }
  }
  return { w, h, rgba: o };
}
async function jng(list: Chunk[]): Promise<Pic> {
  const r = new Reader(list[0].d, false), w = r.u32(), h = r.u32(); sane(w, h); const type = r.u8(); r.skip(3); const ad = r.u8(), ac = r.u8(); r.skip(1); const laced = !!r.u8(), J = (await import('jpeg-js')).default, unjpeg = (b: Uint8Array) => J.decode(b, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024, maxResolutionInMP: 80, tolerantDecoding: true });
  const main: Bytes[] = []; for (const c of list) { if (c.type === 'JSEP') break; if (c.type === 'JDAT') main.push(c.d); } const p = unjpeg(concat(main)); if (p.width !== w || p.height !== h) throw new Error('This image is damaged'); const rgba = new Uint8Array(p.data.buffer, p.data.byteOffset, w * h * 4).slice();
  if (type >= 12) { if (ac === 8) { const a = unjpeg(concat(list.filter(c => c.type === 'JDAA').map(c => c.d))); if (a.width === w && a.height === h) for (let i = 0; i < w * h; i++) rgba[i * 4 + 3] = a.data[i * 4]; } else { const a = await samples(concat(list.filter(c => c.type === 'IDAT').map(c => c.d)), w, h, ad, 1, laced), up = ad < 8 ? 255 / ((1 << ad) - 1) : 1; for (let i = 0; i < w * h; i++) rgba[i * 4 + 3] = a[i] * up; } }
  return { w, h, rgba };
}

async function mng(b: Bytes): Promise<Opened> {
  const all = [...chunks(b)], first = all[0]; if (first?.type !== 'MHDR') throw new Error('This animation is damaged'); const m = new Reader(first.d, false), W = m.u32(), H = m.u32(), ticks = m.u32(); sane(W, H);
  const canvas = new Uint8Array(W * H * 4), frames: { rgba: Uint8Array; ms: number }[] = [], things = new Map<number, Thing>(), loops: { at: number; left: number; level: number }[] = [], unit = ticks ? 1000 / ticks : 0;
  let back = [0, 0, 0, 0], mode = 1, delay = 1, wait = 1, defi = { id: 0, show: true, x: 0, y: 0, clip: null as number[] | null }, plte: Bytes | undefined, trns: Bytes | undefined, dirty = false, missing = 0, steps = 0, fclip: number[] | null = null, cut = false;
  const wipe = () => { for (let i = 0; i < canvas.length; i += 4) { canvas[i] = back[0]; canvas[i + 1] = back[1]; canvas[i + 2] = back[2]; canvas[i + 3] = back[3]; } };
  const emit = () => { if (!dirty) return; const ms = wait * unit; if (ms > 0 || !unit) { if (frames.length * canvas.length > ROOM) { cut = true; return; } frames.push({ rgba: canvas.slice(), ms: ms || 1000 }); dirty = false; } };
  const paint = (t: Thing) => {
    if (mode === 3) wipe(); const { pic, clip } = t, c = [Math.max(0, clip?.[0] ?? 0, fclip?.[0] ?? 0), Math.min(W, clip?.[1] ?? W, fclip?.[1] ?? W), Math.max(0, clip?.[2] ?? 0, fclip?.[2] ?? 0), Math.min(H, clip?.[3] ?? H, fclip?.[3] ?? H)];
    for (let y = Math.max(t.y, c[2]); y < Math.min(t.y + pic.h, c[3]); y++) for (let x = Math.max(t.x, c[0]); x < Math.min(t.x + pic.w, c[1]); x++) { const s = ((y - t.y) * pic.w + x - t.x) * 4, d = (y * W + x) * 4, a = pic.rgba[s + 3]; if (a === 255) { canvas[d] = pic.rgba[s]; canvas[d + 1] = pic.rgba[s + 1]; canvas[d + 2] = pic.rgba[s + 2]; canvas[d + 3] = 255; } else if (a) { const da = canvas[d + 3] * (255 - a) / 255, oa = a + da; for (let k = 0; k < 3; k++) canvas[d + k] = (pic.rgba[s + k] * a + canvas[d + k] * da) / oa; canvas[d + 3] = oa; } }
    dirty = true; if (mode === 1 || mode === 3) emit();
  };
  const box = (r: Reader) => [r.i32(), r.i32(), r.i32(), r.i32()];
  for (let i = 1; i < all.length && !cut; i++) {
    if (++steps > 200000) break; const { type, d } = all[i], r = new Reader(d, false);
    try {
      if (type === 'MEND') break;
      if (type === 'BACK') { back = [r.u16() >> 8, r.u16() >> 8, r.u16() >> 8, 255]; if (!frames.length && !dirty) wipe(); } else if (type === 'PLTE') plte = d; else if (type === 'tRNS') trns = d;
      else if (type === 'DEFI') { const id = r.u16(), show = r.left ? !r.u8() : true; if (r.left) r.skip(1); defi = { id, show, x: r.left >= 8 ? r.i32() : 0, y: r.left >= 4 ? r.i32() : 0, clip: r.left >= 16 ? box(r) : null }; }
      else if (type === 'FRAM') {
        if (mode === 2 || mode === 4) emit(); wait = delay; if (r.left) { const f = r.u8(); if (f) mode = f; } if (r.left) { while (r.left && r.u8()); if (r.left >= 4) { const cd = r.u8(), ct = r.u8(), cc = r.u8(); r.skip(1); if (cd) { wait = r.u32(); if (cd === 2) delay = wait; } if (ct) r.skip(4); if (cc) { const rel = r.u8(), v = box(r); fclip = rel && fclip ? fclip.map((q, k) => q + v[k]) : v; } } } if (mode === 4) wipe();
      }
      else if (type === 'LOOP') { const level = r.u8(), n = d.length >= 5 ? (d.length === 5 ? r.u32() : r.u32()) : 1; if (!n) { while (++i < all.length && !(all[i].type === 'ENDL' && all[i].d[0] === level)); } else loops.push({ at: i, left: Math.min(n, 2000) - 1, level }); }
      else if (type === 'ENDL') { const level = r.u8(); while (loops.length && loops[loops.length - 1].level !== level) loops.pop(); const l = loops[loops.length - 1]; if (l) { if (l.left-- > 0) i = l.at; else loops.pop(); } }
      else if (type === 'MOVE' || type === 'CLIP') { const a = r.u16(), z = r.u16(), rel = r.u8(); if (type === 'MOVE') { const x = r.i32(), y = r.i32(); for (const [k, t] of things) if (k >= a && k <= z) { t.x = rel ? t.x + x : x; t.y = rel ? t.y + y : y; } } else { const v = box(r); for (const [k, t] of things) if (k >= a && k <= z) t.clip = rel && t.clip ? t.clip.map((q, j) => q + v[j]) : v; } }
      else if (type === 'SHOW') { const a = d.length ? r.u16() : 1, z = r.left >= 2 ? r.u16() : d.length ? a : 65535, how = r.left ? r.u8() : 0; const ids = [...things.keys()].filter(k => k >= Math.min(a, z) && k <= Math.max(a, z)).sort((p, q) => a <= z ? p - q : q - p); if (how > 5) missing++; for (const k of ids) { const t = things.get(k)!; if (how === 0 || how === 4) t.show = true; else if (how === 1 || how === 5) t.show = false; else if (how === 3) t.show = !t.show; if (t.show && how !== 4) paint(t); } }
      else if (type === 'CLON') { const s = things.get(r.u16()), id = r.u16(); if (r.left) r.skip(1); const show = r.left ? !r.u8() : s?.show ?? true; if (r.left) r.skip(1); if (s) { const c = { ...s, show }; if (r.left >= 9) { const rel = r.u8(), x = r.i32(), y = r.i32(); c.x = rel ? s.x + x : x; c.y = rel ? s.y + y : y; } things.set(id, c); if (show) paint(c); } }
      else if (type === 'DISC') { if (!d.length) things.clear(); while (r.left >= 2) things.delete(r.u16()); }
      else if (type === 'IHDR' || type === 'JHDR') { let e = i; while (e < all.length && all[e].type !== 'IEND') e++; const part = all.slice(i, e); i = e; const pic = type === 'IHDR' ? await png(part, plte, trns) : await jng(part), t = { pic, x: defi.x, y: defi.y, show: defi.show, clip: defi.clip }; if (defi.id) things.set(defi.id, t); if (t.show) paint(t); if (things.size > 5000) things.clear(); }
      else if (type === 'DHDR' || type === 'BASI') { while (++i < all.length && all[i].type !== 'IEND'); missing++; } else if (type === 'PAST' || type === 'MAGN') missing++;
    } catch (e) { if (e instanceof RangeError) continue; if (!frames.length && !dirty) throw e; missing++; }
  }
  if (dirty) { wait = Math.max(wait, 1); emit(); if (dirty) frames.push({ rgba: canvas.slice(), ms: 1000 }); } if (!frames.length) throw new Error('This animation holds no picture that can be read');
  const total = frames.reduce((a, f) => a + f.ms, 0) / 1000;
  return { view: { kind: 'image', w: W, h: H, ...(frames.length > 1 ? { frames } : { rgba: frames[0].rgba }) }, facts: { Dimensions: `${W} × ${H}`, Pictures: frames.length > 1 ? frames.length : undefined, Length: frames.length > 1 ? `${+total.toFixed(1)} s` : undefined, 'Left out': missing ? 'some rarely used steps' : cut ? 'the end, it is very long' : undefined } };
}
export default async (id: string, b: Bytes): Promise<Opened> => { if (id === 'mng') return mng(b); const p = await jng([...chunks(b)]); return { view: { kind: 'image', w: p.w, h: p.h, rgba: p.rgba }, facts: { Dimensions: `${p.w} × ${p.h}` } }; };
