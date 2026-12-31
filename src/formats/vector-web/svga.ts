// SVGA, the gift and badge animations of live streaming apps. Rewritten as Lottie, so that one player draws both.
import { Reader, Zip, inflate } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { dataUrl } from './draw.ts';

type M = [number, number, number, number, number, number]; type J = Record<string, any>;
interface Shape { type: string; args: J; style: J; m: M }
interface Frame { alpha: number; w: number; h: number; m: M; clip: string; shapes: Shape[] }
interface Sprite { key: string; matte: string; frames: Frame[] }
interface Movie { w: number; h: number; fps: number; count: number; images: Map<string, Uint8Array>; sprites: Sprite[]; sound: boolean }
const ONE: M = [1, 0, 0, 1, 0, 0];

/* The second version: one compressed protobuf message. */
function each(b: Bytes, on: (id: number, v: Bytes, num: number) => void) { const r = new Reader(b); while (!r.end) { const k = r.varint(), t = k % 8, id = Math.floor(k / 8); if (t === 0) on(id, new Uint8Array(), r.varint()); else if (t === 5) on(id, new Uint8Array(), r.f32()); else if (t === 2) on(id, r.bytes(r.varint()), 0); else if (t === 1) on(id, new Uint8Array(), r.f64()); else throw new Error('damaged'); } }
const utf = new TextDecoder(), nums = (b: Bytes, c: number, d = 0) => { const o = Array<number>(c).fill(d); each(b, (i, _, v) => { if (i <= c) o[i - 1] = v; }); return o; };
function shapeOf(b: Bytes): Shape {
  const s: Shape = { type: 'shape', args: {}, style: {}, m: ONE }; each(b, (i, v, x) => {
    if (i === 1) s.type = ['shape', 'rect', 'ellipse', 'keep'][x] ?? 'shape'; else if (i === 2) each(v, (_, d) => { s.args = { d: utf.decode(d) }; }); else if (i === 3) { const [x, y, width, height, cornerRadius] = nums(v, 5); s.args = { x, y, width, height, cornerRadius }; } else if (i === 4) { const [x, y, radiusX, radiusY] = nums(v, 4); s.args = { x, y, radiusX, radiusY }; }
    else if (i === 10) { let dash = [0, 0, 0]; each(v, (k, c, n) => { if (k === 1) s.style.fill = nums(c, 4); else if (k === 2) s.style.stroke = nums(c, 4); else if (k === 3) s.style.strokeWidth = n; else if (k === 4) s.style.lineCap = n; else if (k === 5) s.style.lineJoin = n; else if (k === 6) s.style.miterLimit = n; else if (k <= 9) dash[k - 7] = n; }); s.style.lineDash = dash; } else if (i === 11) s.m = nums(v, 6) as M; }); return s;
}
function second(b: Bytes): Movie {
  const o: Movie = { w: 0, h: 0, fps: 20, count: 0, images: new Map(), sprites: [], sound: false }; each(b, (i, v) => {
    if (i === 2) [o.w, o.h, o.fps, o.count] = nums(v, 4); else if (i === 3) { let k = '', d: Bytes = new Uint8Array(); each(v, (q, x) => { if (q === 1) k = utf.decode(x); else d = x; }); o.images.set(k, d as Uint8Array); } else if (i === 5) o.sound = true;
    else if (i === 4) { const s: Sprite = { key: '', matte: '', frames: [] }; each(v, (q, x) => { if (q === 1) s.key = utf.decode(x); else if (q === 3) s.matte = utf.decode(x); else if (q === 2) { const f: Frame = { alpha: 0, w: 0, h: 0, m: ONE, clip: '', shapes: [] }; each(x, (z, y, a) => { if (z === 1) f.alpha = a; else if (z === 2) { const l = nums(y, 4); f.w = l[2]; f.h = l[3]; } else if (z === 3) f.m = nums(y, 6) as M; else if (z === 4) f.clip = utf.decode(y); else if (z === 5) f.shapes.push(shapeOf(y)); }); s.frames.push(f); } }); o.sprites.push(s); } }); return o;
}
/* The first version: a zip with a JSON list and pictures. */
async function first(b: Bytes): Promise<Movie> {
  const z = new Zip(b); if (z.has('movie.binary')) { const m = second(await z.read('movie.binary')); for (const [k, v] of m.images) { const f = `${utf.decode(v)}.png`; if (z.has(f)) m.images.set(k, await z.read(f)); } return m; }
  const j = JSON.parse(await z.text('movie.spec')) as J, m = (t?: J): M => t ? [t.a ?? 1, t.b ?? 0, t.c ?? 0, t.d ?? 1, t.tx ?? 0, t.ty ?? 0] : ONE, images = new Map<string, Uint8Array>(); for (const [k, v] of Object.entries(j.images ?? {})) for (const f of [`${v}.png`, `${k}.png`]) if (z.has(f)) { images.set(k, await z.read(f)); break; }
  const at = (s: string) => ({ butt: 0, round: 1, square: 2, miter: 0, bevel: 2 })[s] ?? 0;
  return { w: j.movie?.viewBox?.width ?? 0, h: j.movie?.viewBox?.height ?? 0, fps: j.movie?.fps ?? 20, count: j.movie?.frames ?? 0, images, sound: false, sprites: ((j.sprites ?? []) as J[]).map(s => ({ key: s.imageKey ?? '', matte: s.matteKey ?? '', frames: ((s.frames ?? []) as J[]).map(f => ({ alpha: f.alpha ?? 0, w: f.layout?.width ?? 0, h: f.layout?.height ?? 0, m: m(f.transform), clip: f.clipPath ?? '', shapes: ((f.shapes ?? []) as J[]).map(q => ({ type: q.type, args: q.args ?? {}, style: { ...q.styles, lineCap: at(q.styles?.lineCap), lineJoin: at(q.styles?.lineJoin) }, m: m(q.transform) })) })) })) };
}

/** An SVG path as Lottie curves: points with handles relative to them. */
export function curves(d: string): J[] {
  const out: J[] = []; let c: J | null = null, x = 0, y = 0, sx = 0, sy = 0, hx = 0, hy = 0, was = ''; const t = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? []; let i = 0; const num = () => { const v = parseFloat(t[i++] ?? ''); return Number.isFinite(v) ? v : 0; };
  const begin = () => { if (!c) { c = { i: [[0, 0]], o: [[0, 0]], v: [[x, y]], c: false }; out.push(c); } return c; }, to = (x1: number, y1: number, x2: number, y2: number, ex: number, ey: number) => { const q = begin(); q.o[q.o.length - 1] = [x1 - x, y1 - y]; q.v.push([ex, ey]); q.i.push([x2 - ex, y2 - ey]); q.o.push([0, 0]); hx = x2; hy = y2; x = ex; y = ey; };
  let k = ''; while (i < t.length) {
    if (/[a-zA-Z]/.test(t[i])) k = t[i++]; else if (!k) { i++; continue; } const rel = k === k.toLowerCase(), u = k.toUpperCase(), X = rel ? x : 0, Y = rel ? y : 0;
    if (u === 'Z') { if (c) (c as J).c = true; c = null; x = sx; y = sy; was = u; k = ''; continue; }
    if (u === 'M') { c = null; x = sx = X + num(); y = sy = Y + num(); k = rel ? 'l' : 'L'; } else if (u === 'L') { const a = X + num(), b = Y + num(); to(x, y, a, b, a, b); } else if (u === 'H') { const a = X + num(); to(x, y, a, y, a, y); } else if (u === 'V') { const b = Y + num(); to(x, y, x, b, x, b); }
    else if (u === 'C') to(X + num(), Y + num(), X + num(), Y + num(), X + num(), Y + num()); else if (u === 'S') { const s = was === 'C' || was === 'S'; to(s ? 2 * x - hx : x, s ? 2 * y - hy : y, X + num(), Y + num(), X + num(), Y + num()); }
    else if (u === 'Q' || u === 'T' || u === 'R') { const s = was === 'Q' || was === 'T', qx = u === 'T' ? s ? 2 * x - hx : x : X + num(), qy = u === 'T' ? s ? 2 * y - hy : y : Y + num(), ex = X + num(), ey = Y + num(); to(x + (qx - x) * 2 / 3, y + (qy - y) * 2 / 3, ex + (qx - ex) * 2 / 3, ey + (qy - ey) * 2 / 3, ex, ey); hx = qx; hy = qy; }
    else if (u === 'A') { i += 5; const a = X + num(), b = Y + num(); to(x, y, a, b, a, b); } else { num(); } was = u;
  }
  return out.filter(q => q.v.length > 1);
}
const parts = ([a, b, c, d, x, y]: M) => { const sx = Math.hypot(a, b), r = sx ? Math.atan2(b, a) : 0, sy = sx ? (a * d - b * c) / sx : Math.hypot(c, d), sh = sx && sy ? (a * c + b * d) / sx / sy : 0, g = 180 / Math.PI; return { p: [x, y], s: [sx * 100, sy * 100], r: r * g, sk: -Math.atan(sh) * g }; };
const round = (v: number) => +v.toFixed(4);
/** A value that jumps from frame to frame, never glides. */
const hold = (v: number[][], from: number): J => { const k: J[] = []; let last = ''; v.forEach((q, i) => { const s = q.map(round), t = s.join(); if (t !== last) { k.push({ t: from + i, s, h: 1 }); last = t; } }); return k.length === 1 ? { a: 0, k: k[0].s.length === 1 ? k[0].s[0] : k[0].s } : { a: 1, k }; };
const rgb = (c: number[]) => { const m = Math.max(...c.slice(0, 3)) > 1.001 ? 255 : 1; return [c[0] / m, c[1] / m, c[2] / m, 1]; };

export async function svga(b: Bytes): Promise<{ json: string; w: number; h: number; fps: number; count: number; sound: boolean }> {
  const m = b[0] === 0x50 ? await first(b) : second(await inflate(b, 'deflate', 1 << 28)); if (!(m.w > 0 && m.h > 0) || !m.sprites.length) throw new Error('nothing to play'); m.count = Math.min(m.count || m.sprites[0].frames.length, 20000); m.fps = m.fps > 0 ? m.fps : 20;
  const assets: J[] = [], made = new Map<string, string>(); let ind = 0;
  const picture = (key: string, w: number, h: number) => { const d = m.images.get(key) ?? m.images.get(key.replace(/\.(matte|vector)$/, '')); if (!d?.length) return; const id = `${key}-${w}-${h}`; if (!made.has(id)) { made.set(id, `p${made.size}`); assets.push({ id: made.get(id), w, h, u: '', p: dataUrl(d), e: 1 }); } return made.get(id); };
  const shape = (s: Shape): J | null => {
    const it: J[] = [], a = s.args, st = s.style; if (s.type === 'rect') it.push({ ty: 'rc', d: 1, p: { a: 0, k: [a.x + a.width / 2, a.y + a.height / 2] }, s: { a: 0, k: [a.width, a.height] }, r: { a: 0, k: a.cornerRadius ?? 0 } }); else if (s.type === 'ellipse') it.push({ ty: 'el', d: 1, p: { a: 0, k: [a.x, a.y] }, s: { a: 0, k: [a.radiusX * 2, a.radiusY * 2] } }); else for (const k of curves(a.d ?? '')) it.push({ ty: 'sh', ks: { a: 0, k } }); if (!it.length) return null;
    if (st.stroke && st.strokeWidth > 0) { const [on, gap, off] = st.lineDash ?? [0, 0, 0]; it.push({ ty: 'st', c: { a: 0, k: rgb(st.stroke) }, o: { a: 0, k: (st.stroke[3] ?? 1) * 100 }, w: { a: 0, k: st.strokeWidth }, lc: (st.lineCap ?? 0) + 1, lj: (st.lineJoin ?? 0) + 1, ml: st.miterLimit || 4, ...on > 0 ? { d: [{ n: 'd', v: { a: 0, k: on } }, { n: 'g', v: { a: 0, k: Math.max(gap, .01) } }, { n: 'o', v: { a: 0, k: off } }] } : {} }); } if (st.fill) it.push({ ty: 'fl', c: { a: 0, k: rgb(st.fill) }, o: { a: 0, k: (st.fill[3] ?? 1) * 100 }, r: 1 });
    const t = parts(s.m); it.push({ ty: 'tr', p: { a: 0, k: t.p }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: t.s }, r: { a: 0, k: t.r }, o: { a: 0, k: 100 }, sk: { a: 0, k: t.sk }, sa: { a: 0, k: 0 } }); return { ty: 'gr', it };
  };
  const layers = (s: Sprite): J[] => {
    const out: J[] = []; let prev: Shape[] = []; for (const f of s.frames) { if (f.shapes[0]?.type === 'keep') f.shapes = prev; prev = f.shapes; }
    const total = Math.min(m.count, s.frames.length), same = (a: Frame, c: Frame) => a.clip === c.clip && a.w === c.w && a.h === c.h && (a.shapes === c.shapes || JSON.stringify(a.shapes) === JSON.stringify(c.shapes));
    for (let i = 0; i < total;) {
      if (s.frames[i].alpha <= 0) { i++; continue; } let j = i + 1; while (j < total && s.frames[j].alpha > 0 && same(s.frames[i], s.frames[j])) j++; const run = s.frames.slice(i, j), f = run[0], ps = run.map(q => parts(q.m)); let turn = 0; ps.forEach((q, k) => { if (k) { while (q.r + turn - ps[k - 1].r > 180) turn -= 360; while (ps[k - 1].r - q.r - turn > 180) turn += 360; q.r += turn; } });
      const clip = f.clip ? curves(f.clip) : [], base: J = { ind: ++ind, ip: i, op: j, st: 0, sr: 1, bm: 0, ks: { o: hold(run.map(q => [q.alpha * 100]), i), r: hold(ps.map(q => [q.r]), i), p: hold(ps.map(q => [...q.p, 0]), i), a: { a: 0, k: [0, 0, 0] }, s: hold(ps.map(q => [...q.s, 100]), i), sk: hold(ps.map(q => [q.sk]), i), sa: { a: 0, k: 0 } }, ...clip.length ? { hasMask: true, masksProperties: clip.map(k => ({ inv: false, mode: 'a', pt: { a: 0, k: { ...k, c: true } }, o: { a: 0, k: 100 }, x: { a: 0, k: 0 } })) } : {} };
      const pic = f.w > 0 && f.h > 0 ? picture(s.key, f.w, f.h) : undefined; if (pic) out.push({ ...base, ty: 2, refId: pic }); if (f.shapes.length) { const sh = f.shapes.map(shape).filter(Boolean).reverse(); if (sh.length) out.push({ ...base, ind: ++ind, ty: 4, shapes: sh }); } i = j; if (out.length > 20000) throw new Error('too much');
    } return out;
  };
  const top: J[] = [], mattes = new Map<string, J[]>(); for (const s of m.sprites) if (s.key.endsWith('.matte')) mattes.set(s.key, layers(s));
  mattes.forEach((l, k) => assets.push({ id: `m-${k}`, layers: l }));
  for (const s of m.sprites) { if (s.key.endsWith('.matte')) continue; for (const l of layers(s)) { if (s.matte && mattes.has(s.matte)) { l.tt = 1; top.push(l, { ty: 0, ind: ++ind, td: 1, refId: `m-${s.matte}`, w: m.w, h: m.h, ip: l.ip, op: l.op, st: 0, sr: 1, bm: 0, ks: { o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, p: { a: 0, k: [0, 0, 0] }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] } } }); } else top.push(l); } }
  if (!top.length) throw new Error('nothing to play'); return { json: JSON.stringify({ v: '5.7.0', fr: m.fps, ip: 0, op: m.count, w: m.w, h: m.h, assets, layers: top.reverse() }), w: m.w, h: m.h, fps: m.fps, count: m.count, sound: m.sound };
}
