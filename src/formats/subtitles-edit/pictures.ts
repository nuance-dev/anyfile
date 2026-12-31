import { ascii, Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { script, type Cue, type Picture } from './cues.ts';

const MOST = 1500, wide = (w: number, frame: number) => Math.max(24, Math.round(w * 760 / Math.max(320, frame)));
const cut = (n: number) => n >= MOST ? { Shown: `the first ${MOST}` } : {};
const byte = (v: number) => v < 0 ? 0 : v > 255 ? 255 : v;

/** Blu-ray: palettes, pictures and moments, one after another. */
export function pgs(b: Bytes): Promise<Opened> {
  const r = new Reader(b, false), cues: Cue[] = [], pictures = new Map<string, Picture>(), pals = new Map<number, Uint8Array>(); type Obj = { w: number; h: number; data: Uint8Array[] }; let objs = new Map<number, Obj>(), W = 1920, H = 1080, now: { t: number; pal: number; on: { id: number; x: number; y: number }[] } | null = null;
  while (r.left >= 13 && pictures.size < MOST) {
    if (r.u16() !== 0x5047) throw new Error('The file is damaged.'); const t = r.u32() / 90000; r.skip(4); const type = r.u8(), n = r.u16(); if (n > r.left) break; const s = new Reader(r.bytes(n), false);
    if (type === 0x16) { W = s.u16(); H = s.u16(); s.skip(3); const state = s.u8(); if (state & 0x80) { objs = new Map(); pals.clear(); } s.skip(1); const pal = s.u8(), k = s.u8(), on: { id: number; x: number; y: number }[] = []; for (let i = 0; i < k && s.left >= 8; i++) { const id = s.u16(); s.skip(1); const f = s.u8(); on.push({ id, x: s.u16(), y: s.u16() }); if (f & 0x80) s.skip(8); } now = { t, pal, on }; }
    else if (type === 0x14) { const id = s.u8(); s.skip(1); const p = pals.get(id) ?? new Uint8Array(1024), hd = H >= 720; while (s.left >= 5) { const i = s.u8(), y = (s.u8() - 16) * 1.164, cr = s.u8() - 128, cb = s.u8() - 128; p[i * 4] = byte(y + (hd ? 1.793 : 1.596) * cr); p[i * 4 + 1] = byte(y - (hd ? .533 : .813) * cr - (hd ? .213 : .391) * cb); p[i * 4 + 2] = byte(y + (hd ? 2.112 : 2.018) * cb); p[i * 4 + 3] = s.u8(); } pals.set(id, p); }
    else if (type === 0x15) { const id = s.u16(); s.skip(1); const f = s.u8(); if (f & 0x80) { s.skip(3); const w = s.u16(), h = s.u16(); objs.set(id, { w, h, data: [s.bytes(s.left) as Uint8Array] }); } else objs.get(id)?.data.push(s.bytes(s.left) as Uint8Array); }
    else if (type === 0x80 && now) {
      const last = cues[cues.length - 1]; if (last && last.e === undefined) last.e = now.t; const on = now.on.map(o => ({ ...o, o: objs.get(o.id)! })).filter(o => o.o && o.o.w > 0 && o.o.h > 0 && o.o.w <= 4096 && o.o.h <= 4096), pal = pals.get(now.pal) ?? pals.values().next().value;
      if (on.length && pal) { const x0 = Math.min(...on.map(o => o.x)), y0 = Math.min(...on.map(o => o.y)), w = Math.max(...on.map(o => o.x + o.o.w)) - x0, h = Math.max(...on.map(o => o.y + o.o.h)) - y0; if (w * h > 4096 * 2400) throw new Error('The file is damaged.'); const rgba = new Uint8Array(w * h * 4); for (const o of on) unroll(o.o, (x, y, c) => { const d = ((y + o.y - y0) * w + x + o.x - x0) * 4, s = c * 4; rgba[d] = pal[s]; rgba[d + 1] = pal[s + 1]; rgba[d + 2] = pal[s + 2]; rgba[d + 3] = pal[s + 3]; }); const key = `p${pictures.size}`; pictures.set(key, { w, h, rgba }); cues.push({ s: now.t, html: '', img: { key, w: wide(w, W) } }); } now = null;
    }
  }
  return script([{ cues }], { pictures, facts: { Frame: `${W} × ${H}`, ...cut(pictures.size) } });
}
function unroll(o: { w: number; h: number; data: Uint8Array[] }, put: (x: number, y: number, c: number) => void) {
  let x = 0, y = 0; const d = o.data.length === 1 ? o.data[0] : (() => { const a = new Uint8Array(o.data.reduce((n, p) => n + p.length, 0)); let n = 0; for (const p of o.data) { a.set(p, n); n += p.length; } return a; })();
  for (let i = 0; i < d.length && y < o.h;) { let c = d[i++], n = 1; if (!c) { const f = d[i++] ?? 0; if (!f) { x = 0; y++; continue; } n = f & 63; if (f & 64) n = n << 8 | (d[i++] ?? 0); c = f & 128 ? d[i++] ?? 0 : 0; } if (c) for (let k = 0; k < n && x + k < o.w; k++) put(x + k, y, c); x += n; }
}

/** DVD: an index as text beside a stream of small four-colour pictures. */
export async function vobsub({ bytes, name, ext, sibling }: Input): Promise<Opened> {
  const text = ascii(bytes, 0, Math.min(400, bytes.length)).includes('VobSub index'), stem = name.replace(/\.[^.]*$/, ''), up = ext !== name.split('.').pop(), other = async (e: string) => await sibling(`${stem}.${up ? e.toUpperCase() : e}`) ?? await sibling(`${stem}.${up ? e : e.toUpperCase()}`);
  const sub = text ? await other('sub') : bytes, ib = text ? bytes : await other('idx'), idx = ib ? new TextDecoder().decode(ib) : ''; if (!sub) throw new Error('The pictures of these subtitles are in the .sub file that belongs next to this one.'); if (sub[0] || sub[1] || sub[2] !== 1) throw new Error('These are not DVD subtitles.');
  const pal = /^palette:\s*(.+)$/m.exec(idx)?.[1].split(/[\s,]+/).map(c => parseInt(c, 16)), size = /^size:\s*(\d+)x(\d+)/m.exec(idx), W = +(size?.[1] ?? 720), names = new Map<number, string>(); let lang = 0; const when = new Map<number, number>(); let shift = 0;
  for (const l of idx.split(/\r?\n/)) { let m = /^id:\s*(\S+),\s*index:\s*(\d+)/.exec(l); if (m) { names.set(lang = +m[2], m[1]); shift = 0; } m = /^delay:\s*(-?)(\d+):(\d+):(\d+):(\d+)/.exec(l); if (m) shift += (m[1] ? -1 : 1) * (+m[2] * 3600 + +m[3] * 60 + +m[4] + +m[5] / 1000); m = /^timestamp:\s*(\d+):(\d+):(\d+):(\d+),\s*filepos:\s*([\da-f]+)/i.exec(l); if (m) when.set(parseInt(m[5], 16), +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000 + shift); }
  const open = new Map<number, { need: number; got: Uint8Array[]; n: number; t: number }>(), tracks = new Map<number, Cue[]>(), pictures = new Map<string, Picture>(); let pack = 0;
  for (let p = 0; p + 9 < sub.length && pictures.size < MOST;) {
    if (sub[p] || sub[p + 1] || sub[p + 2] !== 1) { p++; continue; } const id = sub[p + 3]; if (id === 0xba) { pack = p; p += (sub[p + 4] & 0xc0) === 0x40 ? 14 + (sub[p + 13] & 7) : 12; continue; } if (id === 0xb9) { p += 4; continue; } const len = sub[p + 4] << 8 | sub[p + 5], end = Math.min(sub.length, p + 6 + len); if (id !== 0xbd) { p = Math.max(p + 6, end); continue; }
    const q = p + 9 + sub[p + 8], st = sub[q], v = sub; if (st >= 0x20 && st < 0x40 && q + 1 < end) {
      const t = sub[p + 7] & 0x80 ? ((v[p + 9] >> 1 & 7) * 2 ** 30 + (v[p + 10] << 22 | (v[p + 11] >> 1) << 15 | v[p + 12] << 7 | v[p + 13] >> 1)) / 90000 : NaN, d = sub.subarray(q + 1, end) as Uint8Array; let o = open.get(st); if (!o && d.length > 4) { o = { need: d[0] << 8 | d[1], got: [], n: 0, t: when.get(pack) ?? t }; open.set(st, o); }
      if (o) { o.got.push(d); o.n += d.length; if (o.n >= o.need) { open.delete(st); const a = new Uint8Array(o.n); let k = 0; for (const g of o.got) { a.set(g, k); k += g.length; } const u = unit(a.subarray(0, o.need), pal); if (u && Number.isFinite(o.t)) { const key = `p${pictures.size}`; pictures.set(key, u.pic); const list = tracks.get(st & 31) ?? tracks.set(st & 31, []).get(st & 31)!; list.push({ s: o.t + u.from, e: u.to ? o.t + u.to : undefined, html: '', img: { key, w: wide(u.pic.w, W) } }); } } }
    } p = end;
  }
  return script([...tracks].sort((a, b) => a[0] - b[0]).map(([k, cues]) => ({ name: names.get(k) ?? `Track ${k + 1}`, cues })), { pictures, facts: { Language: tracks.size === 1 ? names.values().next().value : undefined, Colours: pal ? undefined : 'kept in the .idx file, which is not here', ...cut(pictures.size) } });
}
const GREY = [0, 0xffffff, 0, 0x808080];
function unit(d: Uint8Array, pal?: number[]): { pic: Picture; from: number; to: number } | null {
  if (d.length < 8) return null; let col = [0, 1, 2, 3], al = [0, 15, 15, 15], x0 = 0, x1 = 0, y0 = 0, y1 = 0, e0 = 4, e1 = 4, from = 0, to = 0, p = d[2] << 8 | d[3], known = false;
  for (let guard = 0; guard < 64 && p + 4 <= d.length; guard++) {
    const at = (d[p] << 8 | d[p + 1]) * 1024 / 90000, next = d[p + 2] << 8 | d[p + 3]; let q = p + 4;
    for (let c; q < d.length && (c = d[q++]) !== 0xff;) { if (c === 1 || c === 0) from = at; else if (c === 2) to = at; else if (c === 3) { if (!known) col = [d[q + 1] & 15, d[q + 1] >> 4, d[q] & 15, d[q] >> 4]; q += 2; } else if (c === 4) { const a = [d[q + 1] & 15, d[q + 1] >> 4, d[q] & 15, d[q] >> 4]; if (!known || a.some(v => v > 0) && !al.some(v => v > 0)) al = a; q += 2; } else if (c === 5) { x0 = d[q] << 4 | d[q + 1] >> 4; x1 = (d[q + 1] & 15) << 8 | d[q + 2]; y0 = d[q + 3] << 4 | d[q + 4] >> 4; y1 = (d[q + 4] & 15) << 8 | d[q + 5]; q += 6; } else if (c === 6) { e0 = d[q] << 8 | d[q + 1]; e1 = d[q + 2] << 8 | d[q + 3]; q += 4; } else if (c === 7) q += (d[q] << 8 | d[q + 1]); else break; }
    known = true; if (next <= p) break; p = next;
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1; if (w < 2 || h < 2 || w > 2048 || h > 2048) return null; const px = new Uint8Array(w * h);
  for (const f of [0, 1]) { let n = (f ? e1 : e0) * 2; const nib = () => { const b = d[n >> 1] ?? 0; return n++ & 1 ? b & 15 : b >> 4; }; for (let y = f; y < h; y += 2) { for (let x = 0; x < w;) { if (n >> 1 >= d.length) break; let v = nib(); if (v < 4) { v = v << 4 | nib(); if (v < 16) { v = v << 4 | nib(); if (v < 64) v = v << 4 | nib(); } } const k = v >> 2 ? Math.min(v >> 2, w - x) : w - x; px.fill(v & 3, y * w + x, y * w + x + k); x += k; } n += n & 1; } }
  let l = w, r = -1, t = h, b = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (al[px[y * w + x]]) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; } if (r < l) return null; const W = r - l + 1, H = b - t + 1, rgba = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = px[(y + t) * w + x + l], v = pal ? pal[col[c]] ?? 0 : GREY[c], o = (y * W + x) * 4; rgba[o] = v >> 16; rgba[o + 1] = v >> 8 & 255; rgba[o + 2] = v & 255; rgba[o + 3] = al[c] * 17; } return { pic: { w: W, h: H, rgba }, from, to };
}
