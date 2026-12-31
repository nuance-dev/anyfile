// HEIF: pictures, grids, overlays, bursts and short films, whatever codec they use.
import { inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { body, boxes, get, items, kids, read, tracks, type Box, type Item } from './boxes.ts';
import { coded, icc, show, type Space } from './colour.ts';
import { config, Hevc, rgba, units, type Planes } from './hevc.ts';
import { cap, dims, exif, film, room, type Pic } from './kit.ts';

type File = NonNullable<ReturnType<typeof items>>;
interface Shade { full?: boolean; mat?: number; space?: Space | null }
/** What the file says about colour; what it leaves out comes from the picture itself. */
function shade(props: Box[]): Shade {
  const s: Shade = {}; for (const x of props) if (x.type === 'colr') { const r = read(x), t = r.str(4); if (t === 'nclx') { const p = r.u16(), c = r.u16(); s.mat = r.u16(); s.full = r.u8() > 127; s.space ??= coded(p, c); } else if (t === 'prof' || t === 'rICC') s.space = icc(r.bytes(r.left)); } return s;
}
const paint = (p: Planes, s: Shade): Pic & { space?: Space | null } => { const sp = s.space !== undefined ? s.space : coded(p.prim, p.trc); return { w: p.w, h: p.h, rgba: show(rgba(p, s.full ?? p.full, s.mat ?? p.mat), 2 ** p.bits - 1, sp), space: sp }; };

/** Some pictures only hold what changed since another one, which then goes first. */
async function hevc(it: File, i: Item): Promise<Planes> {
  const c = get(i.props, 'hvcC'); if (!c) throw new Error('no picture settings'); const { sets, len } = config(body(c)), h = await Hevc.open();
  const before = it.refs.filter(r => r.type === 'pred' && r.from === i.id).flatMap(r => r.to).map(id => it.all.get(id)).filter((x): x is Item => !!x && x !== i).slice(0, 16);
  try { for (const s of sets) h.push(s); for (const x of [...before, i]) for (const u of units(it.data(x), len)) h.push(u); const p = before.length ? h.take(true).pop() : h.take(true, 1)[0]; if (!p) throw new Error('the picture is damaged'); return p; } finally { h.close(); }
}
const KNOWN = ['hvc1', 'hev1', 'grid', 'iden', 'iovl', 'unci', 'j2k1', 'jpeg', 'av01', 'avc1', 'vvc1'];

/** One item to pixels, with crop, turn and mirror done. raw leaves colours alone (depth and gain maps). */
async function picture(it: File, i: Item, note: { bits?: number; space?: Space | null }, raw = false, depth = 0, s?: Shade): Promise<Pic> {
  if (depth > 4) throw new Error('pictures inside pictures without end'); s = { ...shade(i.props), ...(s ?? {}) }; if (raw) s.space = null; const from = it.refs.find(r => r.type === 'dimg' && r.from === i.id)?.to.map(id => it.all.get(id)!).filter(Boolean) ?? []; let p: Pic;
  if (i.type === 'hvc1' || i.type === 'hev1') { const q = await hevc(it, i), c = paint(q, s); note.bits = q.bits; note.space ??= c.space; p = c; }
  else if (i.type === 'iden') { if (!from[0]) throw new Error('nothing inside'); p = await picture(it, from[0], note, raw, depth + 1, s); }
  else if (i.type === 'grid') {
    const g = new Reader(it.data(i), false, 1), big = g.u8() & 1, rows = g.u8() + 1, cols = g.u8() + 1, w = big ? g.u32() : g.u16(), h = big ? g.u32() : g.u16(), o = new Uint8Array((room(w, h), w * h * 4)); if (from.length < rows * cols) throw new Error('tiles are missing');
    for (let k = 0; k < rows * cols; k++) { const t = await picture(it, from[k], note, raw, depth + 1, s), x0 = k % cols * t.w, y0 = (k / cols | 0) * t.h; if (x0 < w) for (let y = 0; y < t.h && y0 + y < h; y++) o.set(t.rgba.subarray(y * t.w * 4, (y * t.w + Math.min(t.w, w - x0)) * 4), ((y0 + y) * w + x0) * 4); } p = { w, h, rgba: o };
  } else if (i.type === 'iovl') {
    const g = new Reader(it.data(i), false, 1), big = g.u8() & 1, back = [g.u16(), g.u16(), g.u16(), g.u16()].map(v => v >> 8), N = () => big ? g.u32() : g.u16(), Z = () => big ? g.i32() : g.i16(), w = N(), h = N(), o = new Uint8Array((room(w, h), w * h * 4)); for (let k = 0; k < o.length; k++) o[k] = back[k & 3];
    for (const f of from) { const X = Z(), Y = Z(), t = await picture(it, f, note, raw, depth + 1), a = await alpha(it, f, t); for (let y = Math.max(0, -Y); y < t.h && y + Y < h; y++) for (let x = Math.max(0, -X); x < t.w && x + X < w; x++) { const q = (y * t.w + x) * 4, d = ((y + Y) * w + x + X) * 4, k = a.rgba[q + 3] / 255, u = o[d + 3] / 255 * (1 - k), A = k + u; for (let c = 0; c < 3; c++) o[d + c] = A ? (a.rgba[q + c] * k + o[d + c] * u) / A : 0; o[d + 3] = A * 255; } } p = { w, h, rgba: o };
  } else if (i.type === 'unci') p = await unci(it.data(i), i, it.size(i)); else if (i.type === 'j2k1') p = await (await import('./j2k.ts')).pixels(it.data(i));
  else if (i.type === 'jpeg') { const c = get(i.props, 'jpgC'), d = it.data(i); p = await (await import('./jpeg.ts')).pixels(c ? new Uint8Array([...body(c), ...d]) : d); }
  else throw new Error(i.type === 'avc1' ? 'H.264 pictures are not read yet' : i.type === 'vvc1' ? 'H.266 pictures are not read yet' : `cannot read "${i.type}" pictures`);
  return turned(p, i);
}
const urn = (i: Item) => { const c = get(i.props, 'auxC'); return c ? read(c).skip(4).cstr() : ''; }, aux = (it: File, i: Item, re: RegExp) => it.refs.filter(r => r.type === 'auxl' && r.to.includes(i.id)).map(r => it.all.get(r.from)!).find(a => a && re.test(urn(a)));
async function alpha(it: File, i: Item, p: Pic): Promise<Pic> { const a = aux(it, i, /alpha|auxid:1$/); if (!a) return p; try { const m = await picture(it, a, {}, true); if (m.w && m.h) for (let y = 0; y < p.h; y++) { const r = Math.floor(y * m.h / p.h) * m.w; for (let x = 0; x < p.w; x++) p.rgba[(y * p.w + x) * 4 + 3] = m.rgba[(r + Math.floor(x * m.w / p.w)) * 4]; } } catch { /* opaque then */ } return p; }

export async function heif(b: Bytes): Promise<Opened> {
  const it = items(b), main = it?.all.get(it.primary) ?? (it && [...it.all.values()].find(i => KNOWN.includes(i.type))); if (!it || !main) { if (tracks(b).length) return sequence(b); throw new Error('no picture inside'); }
  if (main.type === 'av01' || (main.type === 'grid' && it.all.get(it.refs.find(r => r.type === 'dimg' && r.from === main.id)?.to[0] ?? -1)?.type === 'av01')) { const [w, h] = it.size(main); return { view: { kind: 'image', w: 0, h: 0, blob: { type: 'image/avif', data: b } }, facts: { Dimensions: w ? dims(w, h) : undefined, ...exif(it.exif()) } }; }
  const note: { bits?: number; space?: Space | null } = {}, p = await alpha(it, main, await picture(it, main, note)), also: NonNullable<Opened['also']> = []; let left = 40e6 - p.w * p.h;
  const inner = new Set(it.refs.flatMap(r => r.type === 'dimg' ? r.to : r.type === 'thmb' || r.type === 'auxl' ? [r.from] : [])), more = [...it.all.values()].filter(i => i !== main && !i.hidden && KNOWN.includes(i.type) && !inner.has(i.id)), pair = more.length === 1 && !!get(boxes(b), 'meta') && kids(get(boxes(b), 'meta')!, 4).some(g => g.type === 'grpl' && kids(g).some(x => x.type === 'ster'));
  const extra = async (name: string, i: Item | undefined, raw = false) => { if (!i || also.length > 7) return; const [w, h] = it.size(i); if (w * h > left) return; left -= w * h; try { const q = await picture(it, i, {}, raw); also.push({ name, view: { kind: 'image', ...(raw ? q : await alpha(it, i, q)) } }); } catch { /* the main picture is what matters */ } };
  for (const [k, i] of more.entries()) await extra(pair ? 'Other eye' : `Picture ${k + 2}`, i); await extra('Depth', aux(it, main, /auxid:2$|depth/), true); await extra('Light', aux(it, main, /gainmap/i), true);
  return { view: { kind: 'image', w: p.w, h: p.h, rgba: p.rgba }, also: also.length ? also : undefined, facts: { Dimensions: dims(p.w, p.h), ...exif(it.exif()), Colour: note.space?.name, ...((note.bits ?? 8) > 8 ? { 'Colour depth': `${note.bits} bit` } : {}), ...(more.length ? { Pictures: more.length + 1 } : {}) } };
}

export async function sequence(b: Bytes): Promise<Opened> {
  const all = tracks(b).filter(t => /^(hvc1|hev1)$/.test(t.codec) && t.frames.length), t = all.find(t => !t.aux); if (!t) { if (items(b)) return heif(b); throw new Error('no pictures inside'); }
  const it = items(b), props = kids(t.entry, 78), s = shade(props), frames: { rgba: Pic['rgba']; ms: number }[] = []; let w = 0, h = 0;
  const run = async (t: typeof all[number], each: (p: Planes) => boolean) => { const c = get(kids(t.entry, 78), 'hvcC'); if (!c) throw new Error('no picture settings'); const { sets, len } = config(body(c)), d = await Hevc.open(); try { for (const x of sets) d.push(x); for (const f of t.frames) { for (const u of units(f.data, len)) d.push(u); for (const p of d.take()) if (!each(p)) return; } for (const p of d.take(true)) if (!each(p)) return; } finally { d.close(); } };
  await run(t, p => { const c = paint(p, s); if (!w) { w = c.w; h = c.h; } if (c.w !== w || c.h !== h || frames.length >= cap(w, h)) return false; frames.push({ rgba: c.rgba, ms: t.frames[frames.length]?.ms ?? 100 }); return true; });
  const a = all.find(x => x.aux && x.frames.length === t.frames.length); if (a) { let k = 0; await run(a, p => { const f = frames[k++]; if (!f || p.w !== w || p.h !== h) return false; const g = rgba(p, true, 1), d = p.bits - 8; for (let i = 0; i < w * h; i++) f.rgba[i * 4 + 3] = g[i * 4] >> d; return true; }).catch(() => {}); }
  return film(w, h, frames, exif(it?.exif()));
}
/** Crop, turn and mirror, in the order they are listed. */
function turned(p: Pic, i: Item): Pic {
  for (const x of i.props) {
    if (x.type === 'clap') { const r = read(x), q = () => { const n = r.i32(), d = r.i32(); return d ? n / d : 0; }, W = Math.round(q()), H = Math.round(q()), cx = q(), cy = q(), x0 = Math.round((p.w - W) / 2 + cx), y0 = Math.round((p.h - H) / 2 + cy); if (W > 0 && H > 0 && x0 >= 0 && y0 >= 0 && x0 + W <= p.w && y0 + H <= p.h && W * H < p.w * p.h) { const o = new Uint8Array(W * H * 4); for (let y = 0; y < H; y++) o.set(p.rgba.subarray(((y0 + y) * p.w + x0) * 4, ((y0 + y) * p.w + x0 + W) * 4), y * W * 4); p = { w: W, h: H, rgba: o }; } continue; }
    const v = x.b[x.at]; if (x.type !== 'irot' && x.type !== 'imir') continue; const { w, h } = p, src = new Uint32Array(p.rgba.slice().buffer), q = x.type === 'irot' ? v & 3 : 0, W = q & 1 ? h : w, H = q & 1 ? w : h, out = new Uint32Array(w * h);
    for (let y = 0; y < H; y++) for (let X = 0; X < W; X++) { const [sx, sy] = x.type === 'imir' ? v & 1 ? [w - 1 - X, y] : [X, h - 1 - y] : q === 1 ? [w - 1 - y, X] : q === 2 ? [w - 1 - X, h - 1 - y] : q === 3 ? [y, h - 1 - X] : [X, y]; out[y * W + X] = src[sy * w + sx]; }
    p = { w: W, h: H, rgba: new Uint8Array(out.buffer) };
  }
  return p;
}

/** ISO 23001-17: samples as they came, in tiles, packed in one of five ways. */
async function unci(d: Bytes, it: Item, [w, h]: [number, number]): Promise<Pic> {
  room(w, h); const C = get(it.props, 'uncC'), D = get(it.props, 'cmpd'); if (!C) throw new Error('no layout'); const r = read(C), ver = r.u32() >>> 24, prof = r.str(4); let comps: { type: number; bits: number; fmt: number; align: number }[] = [], samp = 0, inter = 1, block = 0, le = false, padLsb = false, blockLe = false, rev = false, pix = 0, rowA = 0, tileA = 0, tc = 1, tr = 1;
  if (ver === 1) comps = [...({ rgb3: 'RGB', rgba: 'RGBA', abgr: 'ABGR' } as Record<string, string>)[prof] ?? ''].map(c => ({ type: ({ R: 4, G: 5, B: 6, A: 7 } as Record<string, number>)[c], bits: 8, fmt: 0, align: 0 }));
  else {
    const types: number[] = []; if (D) { const q = read(D); let n = Math.min(q.u32(), 64); while (n--) { const t = q.u16(); if (t & 0x8000) q.cstr(); types.push(t); } }
    let n = Math.min(r.u32(), 64); while (n--) { const t = types[r.u16()]; comps.push({ type: t, bits: r.u8() + 1, fmt: r.u8(), align: r.u8() }); } samp = r.u8(); inter = r.u8(); block = r.u8(); const f = r.u8(); le = !!(f & 128); padLsb = !!(f & 64); blockLe = !!(f & 32); rev = !!(f & 16); pix = r.u32(); rowA = r.u32(); tileA = r.u32(); tc = r.u32() + 1; tr = r.u32() + 1;
  }
  if (!comps.length || samp || inter > 4 || inter === 2 || tc * tr > 65536 || comps.some(c => c.fmt)) throw new Error('this uncompressed layout is not read yet');
  const cc = get(it.props, 'cmpC'), ic = get(it.props, 'icef');
  if (cc) {
    const q = read(cc).skip(4), how = q.str(4), way = how === 'zlib' ? 'deflate' : how === 'defl' ? 'deflate-raw' : null; if (!way) throw new Error('packed in a way that is not read yet'); const max = w * h * comps.length * 4 + 1e6, units: Bytes[] = [];
    if (ic) { const z = read(ic).skip(4), c = z.u8(), ob = [0, 2, 3, 4, 8][c >> 5], sb = [1, 2, 3, 4, 8][c >> 2 & 7]; let n = z.u32(), at = 0; const num = (k: number) => { let v = 0; while (k--) v = v * 256 + z.u8(); return v; }; if (n > 1e6) throw new Error('damaged'); while (n--) { const o = ob ? num(ob) : at, l = num(sb); units.push(await inflate(d.subarray(o, o + l), way, max)); at = o + l; } } else units.push(await inflate(d, way, max));
    const o = new Uint8Array(units.reduce((a, u) => a + u.length, 0)); let at = 0; for (const u of units) { o.set(u, at); at += u.length; } d = o;
  }
  const tw = Math.floor(w / tc), th = Math.floor(h / tr), out = new Uint8Array(w * h * 4); for (let i = 3; i < out.length; i += 4) out[i] = 255; let pos = 0;   // pos counts bits
  const align = (n: number, from: number) => { if (n) { const u = n * 8; pos = from + Math.ceil((pos - from) / u) * u; } }, bit = (n: number) => { let v = 0; for (let i = 0; i < n; i++, pos++) v = v * 2 + (d[pos >> 3] >> (7 - (pos & 7)) & 1); return v; };
  const put = (x: number, y: number, c: { type: number; bits: number }, v: number) => { const o = (y * w + x) * 4, k = Math.round(v * 255 / (2 ** c.bits - 1)); if (c.type === 0) out[o] = out[o + 1] = out[o + 2] = k; else if (c.type >= 4 && c.type <= 7) out[o + c.type - 4] = k; };
  const one = (c: { bits: number; align: number }) => { if (c.align) { align(c.align, 0); const n = c.align, p = pos >> 3; let v = 0; for (let i = 0; i < n; i++) v = v * 256 + (d[le ? p + n - 1 - i : p + i] ?? 0); pos += n * 8; return v % 2 ** c.bits; } if (le && c.bits === 16) { const p = pos >> 3; pos += 16; return d[p] | d[p + 1] << 8; } return bit(c.bits); };
  // Blocks hold a whole number of samples; what is left over is padding.
  const run = (list: { x: number; c: typeof comps[number] }[], y: number, y0: number, x0: number) => {
    if (!block) { for (const s of list) put(x0 + s.x, y0 + y, s.c, one(s.c)); return; }
    for (let i = 0; i < list.length;) { let n = 0, used = 0; while (i + n < list.length && used + list[i + n].c.bits <= block * 8) used += list[i + n++].c.bits; if (!n) throw new Error('damaged'); const p = pos >> 3; let v = 0n; for (let k = 0; k < block; k++) v = v << 8n | BigInt(d[blockLe ? p + block - 1 - k : p + k] ?? 0); let at = padLsb ? block * 8 : used; for (let k = 0; k < n; k++) { const s = list[i + (rev ? n - 1 - k : k)]; at -= s.c.bits; put(x0 + s.x, y0 + y, s.c, Number(v >> BigInt(at) & (1n << BigInt(s.c.bits)) - 1n)); } i += n; pos += block * 8; }
  };
  const tile = (x0: number, y0: number, cs: typeof comps) => {
    const from = pos;
    if (inter === 0 || inter === 4) for (const c of cs) for (let y = 0; y < th; y++) { const s = pos; run(Array.from({ length: tw }, (_, x) => ({ x, c })), y, y0, x0); align(1, s); align(rowA, s); }
    else if (inter === 3) for (let y = 0; y < th; y++) for (const c of cs) { const s = pos; run(Array.from({ length: tw }, (_, x) => ({ x, c })), y, y0, x0); align(1, s); align(rowA, s); }
    else for (let y = 0; y < th; y++) { const s = pos; for (let x = 0; x < tw; x++) { const q = pos; run(cs.map(c => ({ x, c })), y, y0, x0); if (pix) { align(1, q); pos = Math.max(pos, q + pix * 8); } } align(1, s); align(rowA, s); }
    align(tileA, from);
  };
  if (inter === 4) for (const c of comps) for (let i = 0; i < tc * tr; i++) tile(i % tc * tw, (i / tc | 0) * th, [c]); else for (let i = 0; i < tc * tr; i++) tile(i % tc * tw, (i / tc | 0) * th, comps);
  if (pos > d.length * 8 + 64) throw new Error('short file'); return { w, h, rgba: out };
}
