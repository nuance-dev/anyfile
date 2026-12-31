// Renderers' own files: Radiance, Wavefront, Softimage, Maya, Utah.
import { gunzipSync } from 'fflate';
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened, View } from '../../core/types.ts';
import { develop, paint, primaries, roomFor, square, stretch, XYZ709, type Row } from './tone.ts';
type Pic = { w: number; h: number; rgba: Uint8ClampedArray };
const image = (p: Pic): View => ({ kind: 'image', w: p.w, h: p.h, rgba: p.rgba }), stops = (n?: number) => n ? `${n > 0 ? '+' : ''}${n} stops to fit the screen` : undefined;
const upside = (p: Pic): Pic => { const o = new Uint8ClampedArray(p.rgba.length), s = p.w * 4; for (let y = 0; y < p.h; y++) o.set(p.rgba.subarray(y * s, y * s + s), (p.h - 1 - y) * s); return { ...p, rgba: o }; };
/** Colour that was laid on black by its alpha, lifted back off it. */
const lift = (o: Uint8ClampedArray) => { for (let i = 0; i < o.length; i += 4) { const a = o[i + 3] / 255; if (a > 0 && a < 1) { o[i] /= a; o[i + 1] /= a; o[i + 2] /= a; } } };

export function openHdr(b: Bytes): Opened {
  let p = 0; const line = () => { const z = b.indexOf(10, p); if (z < 0 || z - p > 4096) throw new Error('no size line'); const s = new TextDecoder('latin1').decode(b.subarray(p, z)).trim(); p = z + 1; return s; }, head: string[] = []; for (let s = line(); s; s = line()) { head.push(s); if (head.length > 500) throw new Error('endless header'); }
  let m: RegExpExecArray | null = null; for (let i = 0; i < 4 && !m; i++) m = /^([+-])([XY])\s+(\d+)\s+([+-])([XY])\s+(\d+)/.exec(line()); if (!m) throw new Error('no size line'); const get = (k: string) => head.filter(l => l.toUpperCase().startsWith(k + '=')).at(-1)?.slice(k.length + 1).trim() ?? '';
  const rows = +m[3], cols = +m[6], side = m[2] === 'X', w = side ? rows : cols, h = side ? cols : rows; roomFor(w, h, b.length, 130); const d = new Uint8Array(rows * cols * 4);
  for (let y = 0; y < rows && p < b.length; y++) {
    const o = y * cols * 4; if (cols >= 8 && cols < 32768 && b[p] === 2 && b[p + 1] === 2 && (b[p + 2] << 8 | b[p + 3]) === cols) { p += 4; for (let k = 0; k < 4; k++) for (let x = 0; x < cols;) { let c = b[p++]; if (!c || p >= b.length) { if (y) break; throw new Error('bad run'); } if (c > 128) { c -= 128; const v = b[p++]; for (; c > 0 && x < cols; c--, x++) d[o + x * 4 + k] = v; } else for (; c > 0 && x < cols; c--, x++) d[o + x * 4 + k] = b[p++]; } }
    else for (let x = 0, sh = 0; x < cols && p + 4 <= b.length;) { if (b[p] === 1 && b[p + 1] === 1 && b[p + 2] === 1 && x) { let n = b[p + 3] * 2 ** sh; sh += 8; p += 4; for (; n > 0 && x < cols; n--, x++) d.copyWithin(o + x * 4, o + x * 4 - 4, o + x * 4); } else { d.set(b.subarray(p, p + 4), o + x * 4); p += 4; x++; sh = 0; } }
  }
  const E = Float32Array.from({ length: 256 }, (_, e) => e ? 2 ** (e - 136) : 0), xyz = /xyze/i.test(get('FORMAT')), prim = get('PRIMARIES').split(/\s+/).map(Number), fy = (side ? m[4] : m[1]) === '+', fx = (side ? m[1] : m[4]) === '-', half = xyz ? 0 : .5;
  const row: Row = (y, o) => { const Y = fy ? h - 1 - y : y; for (let x = 0; x < w; x++) { const X = fx ? w - 1 - x : x, i = (side ? X * cols + Y : Y * cols + X) * 4, e = E[d[i + 3]], q = x * 4, z = e ? half : 0; o[q] = (d[i] + z) * e; o[q + 1] = (d[i + 1] + z) * e; o[q + 2] = (d[i + 2] + z) * e; o[q + 3] = 1; } }, r = develop(w, h, paint(row, xyz ? XYZ709 : prim.length === 8 ? primaries(prim) : undefined)), s = square({ w, h, rgba: r.rgba }, 1 / (+get('PIXASPECT') || 1));
  return { view: image(s), facts: { Dimensions: `${w} × ${h}`, Exposure: stops(r.stops), With: get('SOFTWARE') || undefined, View: get('VIEW') || undefined, Kind: w === h * 2 ? 'Panorama' : undefined } };
}

export function openRla(b: Bytes): Opened {
  const r = new Reader(b, false), box = Array.from({ length: 8 }, () => r.i16()), [wl, wr, wb, wt, al, ar, ab, at] = box; r.skip(2); const ctype = r.i16(), nc = r.i16(), nm = r.i16(), na = r.i16(), rev = r.u16(); if (rev !== 0xfffe && rev !== 0xfffd || nc < 0 || nc > 8 || nm < 0 || nm > 8 || na < 0 || na > 32) throw new Error('not RLA');
  const gamma = parseFloat(r.text(16)); r.skip(96 + 4 + 128); const about = r.text(128).trim(), prog = r.text(64).trim(); r.skip(64); const date = r.text(20).trim(); r.skip(24); const ratio = parseFloat(r.text(8)); r.skip(32); const field = r.i16(); r.skip(44); const bits = r.i16() || 8, mtype = r.i16(), mbits = r.i16() || bits, atype = r.i16(), abits = r.i16() || 32;
  const w = ar - al + 1, h = at - ab + 1; roomFor(w, h, b.length, 130); r.seek(740); const lines = Array.from({ length: h }, () => r.u32()), ch = nc + nm + na, info = (c: number) => c < nc ? [ctype, bits] : c < nc + nm ? [mtype, mbits] : [atype, abits], data = Array.from({ length: Math.min(ch, 16) }, () => new Float32Array(w * h));
  // Floats were dumped as the machine held them. Whichever order gives sane numbers was the one.
  let le = true; if (ctype === 4 || atype === 4) { let score = 0; for (let y = 0; y < h; y += Math.max(1, h >> 5)) { let p = lines[y]; for (let c = 0; c < ch && p && p + 2 < b.length; c++) { const len = r.v.getUint16(p, false); if (info(c)[0] === 4) for (let q = p + 2; q + 4 <= Math.min(b.length, p + 2 + len); q += 4) for (const [o, s] of [[true, 1], [false, -1]] as const) { const v = Math.abs(r.v.getFloat32(q, o)); if (v > 1e-5 && v < 1e6) score += s; } p += 2 + len; } } le = score >= 0; }
  for (let y = 0; y < h; y++) {
    let p = lines[y]; if (!p || p >= b.length) continue; const Y = field ? y : h - 1 - y;
    for (let c = 0; c < data.length; c++) { const [t, n] = info(c), size = t === 4 || n > 16 ? 4 : n > 8 ? 2 : 1, len = b[p] << 8 | b[p + 1]; p += 2; const e = Math.min(b.length, p + len), D = data[c]; if (t === 4) { for (let x = 0; x < w && p + x * 4 + 4 <= e; x++) D[Y * w + x] = r.v.getFloat32(p + x * 4, le); p = e; continue; } const raw = new Uint8Array(w * size); let q = p; for (let z = 0; z < size; z++) for (let x = 0; x < w && q < e;) { const k = b[q++]; if (k < 128) { const v = b[q++]; for (let i = 0; i <= k && x < w; i++, x++) raw[z * w + x] = v; } else for (let i = 256 - k; i > 0; i--, q++) if (x < w) raw[z * w + x++] = b[q]; } const max = 2 ** Math.min(n || size * 8, 32) - 1; for (let x = 0; x < w; x++) { let v = 0; for (let z = 0; z < size; z++) v = v * 256 + raw[z * w + x]; D[Y * w + x] = v / max; } p = e; }
  }
  const float = ctype === 4, W = wr - wl + 1, H = wt - wb + 1, crop = W > 0 && H > 0 && W * H <= Math.max(1 << 24, w * h * 16) && al >= wl && ar <= wr && ab >= wb && at <= wt, ow = crop ? W : w, oh = crop ? H : h, dx = crop ? al - wl : 0, dy = crop ? wt - at : 0, a = nm ? data[nc] : undefined; let pic: Pic, up: number | undefined;
  const px = (c: number, x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h ? 0 : data[c][y * w + x], G = gamma > .1 && gamma < 5 ? gamma : 2.2;
  if (float) { const q = develop(ow, oh, (y, o) => { for (let x = 0; x < ow; x++) for (let k = 0; k < 4; k++) o[x * 4 + k] = k === 3 ? a ? px(nc, x - dx, y - dy) : 1 : px(nc >= 3 ? k : 0, x - dx, y - dy); }, { alpha: !!a }); pic = { w: ow, h: oh, rgba: q.rgba }; up = q.stops; }
  else { const o = new Uint8ClampedArray(ow * oh * 4), only = !nc && !!a, T = Math.abs(G - 1) < .05 ? (v: number) => 255 * v ** (1 / 2.2) : (v: number) => v * 255; let solid = true; if (a) for (const v of a) if (v > 0) { solid = false; break; } for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) { const i = (y * ow + x) * 4; for (let k = 0; k < 3; k++) o[i + k] = T(px(nc >= 3 ? k : 0, x - dx, y - dy)); o[i + 3] = !a || only || solid ? 255 : px(nc, x - dx, y - dy) * 255; } if (a && !only && !solid) lift(o); pic = { w: ow, h: oh, rgba: o }; }
  const also: Opened['also'] = []; if (na && data[nc + nm] && (atype === 4 || abits > 8)) { const z = data[nc + nm]; let any = false; for (const v of z) if (v && Number.isFinite(v)) { any = true; break; } if (any) also.push({ name: 'Depth', view: image({ w, h, rgba: stretch(w, h, i => z[i] || Infinity, true).rgba }) }); }
  const show = square(pic, !(ratio > 0) ? 1 : Math.abs(ratio - 1) < .12 ? ratio : ratio / (ow / oh)); return { view: image(show), also: also.length ? also : undefined, facts: { Dimensions: `${ow} × ${oh}`, Depth: float ? '32 bit float' : `${bits} bit`, Exposure: stops(up), Made: date || undefined, With: prog || undefined, Note: about || undefined } };
}

export function openSoftimage(b: Bytes): Opened {
  const r = new Reader(b, false, 8), note = r.text(80).trim(); r.seek(92); const w = r.u16(), h = r.u16(), ratio = r.f32(), fields = r.u16(); r.skip(2); roomFor(w, h, b.length, 200); const packs: { bits: number; type: number; ch: number[] }[] = [];
  for (let more = 1, n = 0; more && n < 8; n++) { more = r.u8(); const bits = r.u8(), type = r.u8() & 3, m = r.u8(); packs.push({ bits, type, ch: [0, 1, 2, 3].filter(i => m & 0x80 >> i) }); } if (packs.some(p => p.bits !== 8 && p.bits !== 16 && p.bits !== 32)) throw new Error('unusual depth');
  const o = new Uint8ClampedArray(w * h * 4), hasA = packs.some(p => p.ch.includes(3)); if (!hasA) for (let i = 3; i < o.length; i += 4) o[i] = 255; const step = fields === 1 || fields === 2 ? 2 : 1;
  try { for (let y = 0; y < h; y++) for (const p of packs) { const n = p.ch.length, at = y * w * 4, val = () => p.bits === 8 ? r.u8() : p.bits === 16 ? r.u16() / 257 : Math.max(0, Math.min(1, r.f32())) * 255, v = [0, 0, 0, 0]; let x = 0; const read = () => { for (let k = 0; k < n; k++) v[k] = val(); }, put = () => { if (x < w) for (let k = 0; k < n; k++) o[at + x * 4 + p.ch[k]] = v[k]; x++; }; if (p.type === 0) while (x < w) { read(); put(); } else while (x < w) { const c = r.u8(); if (p.type === 1) { read(); for (let i = 0; i < c; i++) put(); if (!c) throw new Error('bad run'); } else if (c >= 128) { let k = c === 128 ? r.u16() : c - 127; if (!k) throw new Error('bad run'); read(); for (; k > 0 && x < w; k--) put(); } else for (let i = 0; i <= c; i++) { read(); put(); } } } } catch (e) { if (r.pos < 200 && b.length > 400) throw e; }
  let pic: Pic = { w, h, rgba: o }; if (hasA) { let any = false; for (let i = 3; i < o.length; i += 4) if (o[i]) { any = true; break; } if (any) lift(o); else for (let i = 3; i < o.length; i += 4) o[i] = 255; } if (step === 2) pic = square({ w, h, rgba: o }, .5); else if (ratio > 0) pic = square(pic, ratio);
  return { view: image(pic), facts: { Dimensions: `${w} × ${h}`, Depth: `${packs[0].bits} bit`, Note: note || undefined } };
}

export function openMaya(b: Bytes): Opened {
  const wide = b[3] === 0x38, r = new Reader(b, false), al = wide ? 8 : 4; let w = 0, h = 0, flags = 0, two = false, packed = false, o = new Uint8ClampedArray(), z: Float32Array | undefined, note = '', made = '', got = 0; const head = wide ? 16 : 8;
  const chunk = (at: number) => { r.seek(at); const id = r.str(4); if (wide) r.skip(4); const n = wide ? r.u64() : r.u32(); return { id, n, at: at + head }; };
  const walk = (from: number, to: number, deep: number) => {
    for (let p = from; p + head <= to;) {
      const c = chunk(p), end = Math.min(b.length, c.at + c.n);
      if (/^FOR[4M8]$/.test(c.id)) { if (deep < 6) walk(c.at + 4, end, deep + 1); }
      else if (c.id === 'TBHD') { r.seek(c.at); w = r.u32(); h = r.u32(); r.skip(4); flags = r.u32(); two = r.u16() === 1; r.skip(2); packed = r.u32() === 1; roomFor(w, h, b.length, 200); o = new Uint8ClampedArray(w * h * 4); if (!(flags & 2)) for (let i = 3; i < o.length; i += 4) o[i] = 255; }
      else if (c.id === 'AUTH') note = r.seek(c.at).text(c.n).trim(); else if (c.id === 'DATE') made = r.seek(c.at).text(c.n).trim();
      else if ((c.id === 'RGBA' || c.id === 'ZBUF') && w && c.n > 8) {
        r.seek(c.at); const x0 = r.u16(), y0 = r.u16(), x1 = r.u16(), y1 = r.u16(), tw = x1 - x0 + 1, th = y1 - y0 + 1; if (tw > 0 && th > 0 && x1 < w && y1 < h) {
          const isZ = c.id === 'ZBUF', nc = isZ ? 1 : (flags & 1 ? 3 : 0) + (flags & 2 ? 1 : 0), size = isZ ? 4 : two ? 2 : 1, px = nc * size, full = tw * th * px, s = b.subarray(c.at + 8, end); let d: Bytes = s;
          if (s.length < full && packed) { d = new Uint8Array(full); let i = 0; for (let k = px - 1; k >= 0; k--) for (let j = 0; j < tw * th && i < s.length;) { const n = s[i++], run = (n & 127) + 1; if (n & 128) { const v = s[i++]; for (let q = 0; q < run && j < tw * th; q++, j++) (d as Uint8Array)[j * px + k] = v; } else for (let q = 0; q < run && j < tw * th; q++, j++) (d as Uint8Array)[j * px + k] = s[i++]; } }
          if (d.length >= full) { got++; for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) { const q = (y * tw + x) * px, Y = h - 1 - y0 - y, e = Y * w + x0 + x; if (isZ) { z ??= new Float32Array(w * h).fill(Infinity); z[e] = new DataView(d.buffer, d.byteOffset + q, 4).getFloat32(0, d !== s); } else for (let k = 0; k < nc; k++) o[e * 4 + (nc === 1 ? 3 : k)] = tile(d, q, k, nc, size, d !== s); } }
        }
      }
      p = c.at + Math.ceil(c.n / al) * al;
    }
  };
  walk(0, b.length, 0); if (!w || !got) throw new Error('no pixels'); if (flags & 2 && flags & 1) lift(o); const also = z ? [{ name: 'Depth', view: image({ w, h, rgba: stretch(w, h, i => z![i] ? -1 / z![i] : Infinity, true).rgba }) }] : undefined;
  return { view: image({ w, h, rgba: o }), also, facts: { Dimensions: `${w} × ${h}`, Depth: two ? '16 bit' : '8 bit', Made: made || undefined, With: note || undefined } };
}
const tile = (d: Bytes, q: number, k: number, nc: number, size: number, packed: boolean) => packed ? d[q + (size - 1) * nc + k] : d[q + (nc - 1 - k) * size];

function utah(b: Bytes, from: number) {
  const r = new Reader(b, true, from + 2); r.skip(4); const w = r.u16(), h = r.u16(), f = r.u8(), nc = r.u8(), bits = r.u8(), nm = r.u8(), ml = r.u8(); if (bits !== 8 || !nc && !(f & 4) || nc > 4 || nm > 4 || ml > 12) throw new Error('unusual layout'); roomFor(w, h, Infinity); const bg = f & 2 ? null : r.bytes(nc); if (f & 2) r.skip(1); else if (!(nc & 1)) r.skip(1);
  const len = 1 << ml, map = nm ? Uint8Array.from({ length: nm * len }, () => r.u16() >> 8) : null; let note = ''; if (f & 8) { const n = r.u16(); note = r.text(n); if (n & 1) r.skip(1); }
  const alpha = !!(f & 4), n = nc + (alpha ? 1 : 0), D = Array.from({ length: n }, (_, k) => new Uint8Array(w * h).fill(bg && k < nc ? bg[k] : 0)); let y = h - 1, x = 0, c = 0;
  try { for (;;) { const op = r.u8(), a = r.u8(), long = op & 0x40, k = op & 0x3f, v = long ? r.i16() : a; if (k === 1) { y -= v; x = 0; } else if (k === 2) { c = a === 255 ? nc : a; x = 0; } else if (k === 3) x += v; else if (k === 5) { const s = r.bytes(v + 1), d = D[c]; if (d && y >= 0) for (let i = 0; i <= v; i++) if (x + i < w) d[y * w + x + i] = s[i]; x += v + 1; if (!(v & 1)) r.skip(1); } else if (k === 6) { const q = r.u16() & 255, d = D[c]; if (d && y >= 0) d.fill(q, y * w + Math.min(x, w), y * w + Math.min(w, x + v + 1)); x += v + 1; } else if (k === 7) break; else if (k) throw new Error('bad code'); if (y < 0) break; } } catch (e) { if (y === h - 1) throw e; }
  const o = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { for (let k = 0; k < 3; k++) { const s = D[nc >= 3 ? k : 0]?.[i] ?? 0; o[i * 4 + k] = map ? map[(nm >= 3 ? k : 0) * len + Math.min(s, len - 1)] : s; } o[i * 4 + 3] = alpha ? D[nc][i] : 255; } if (alpha) lift(o);
  return { w, h, rgba: o, note, end: r.pos };
}
/** Several pictures in a row are a film. */
export function openUtah(b: Bytes): Opened {
  const one = utah(b, 0), { w, h } = one, all = [one]; let p = one.end; while (p + 15 < b.length && all.length < 2000 && w * h * all.length < 1e8) { if (b[p] !== 0x52 || b[p + 1] !== 0xcc) { if (b[p]) break; p++; continue; } try { const f = utah(b, p); if (f.w !== w || f.h !== h) break; all.push(f); p = f.end; } catch { break; } }
  return { view: all.length > 1 ? { kind: 'image', w, h, frames: all.map(f => ({ rgba: f.rgba, ms: 100 })) } : image(one), facts: { Dimensions: `${w} × ${h}`, Depth: '8 bit', Frames: all.length > 1 ? all.length : undefined, Note: /^title=(.*)/i.exec(one.note)?.[1] } };
}


export function openZfile(b: Bytes): Opened {
  if (b[0] === 0x1f) b = gunzipSync(b as Uint8Array<ArrayBuffer>); const r = new Reader(b, b[0] !== 0x2f, 4), w = r.u16(), h = r.u16(); roomFor(w, h, b.length, 1); r.skip(128); const z = Float32Array.from({ length: w * h }, () => r.f32()), s = stretch(w, h, i => z[i], true);
  return { view: image({ w, h, rgba: s.rgba }), facts: { Dimensions: `${w} × ${h}`, Nearest: Number(s.lo.toPrecision(4)), Farthest: Number(s.hi.toPrecision(4)) } };
}

/** pfstools: named planes of 32 bit floats, colour as CIE XYZ. */
export function openPfs(b: Bytes): Opened {
  let p = 5; const line = () => { const z = b.indexOf(10, p); if (z < 0 || z - p > 1e5) throw new Error('bad header'); const s = new TextDecoder().decode(b.subarray(p, z)); p = z + 1; return s; }, tags = () => { const t: string[] = []; for (let n = Math.min(1000, +line()); n > 0; n--) t.push(line()); return t; };
  const [w, h] = line().split(' ').map(Number), n = +line(); roomFor(w, h, b.length, 1); if (!(n > 0 && n < 256)) throw new Error('bad header'); const all = tags(), names: string[] = []; for (let i = 0; i < n; i++) { names.push(line()); tags(); } p += 4; const v = new DataView(b.buffer, b.byteOffset, b.byteLength), at = (c: string) => { const i = names.indexOf(c); return i < 0 ? -1 : p + i * w * h * 4; }, X = at('X'), Y = at('Y'), Z = at('Z'), k = Y >= 0 ? Y : p, get = (o: number, i: number) => o + i * 4 + 4 <= b.length ? v.getFloat32(o + i * 4, true) : 0;
  const colour = X >= 0 && Y >= 0 && Z >= 0, row: Row = (y, o) => { for (let x = 0; x < w; x++) { const i = y * w + x, q = x * 4; if (colour) { o[q] = get(X, i); o[q + 1] = get(Y, i); o[q + 2] = get(Z, i); } else o[q] = o[q + 1] = o[q + 2] = get(k, i); o[q + 3] = 1; } }, r = develop(w, h, colour ? paint(row, XYZ709) : row); return { view: image({ w, h, rgba: r.rgba }), facts: { Dimensions: `${w} × ${h}`, Exposure: stops(r.stops), Channels: names.join(', '), File: all.find(t => t.startsWith('FILE_NAME='))?.slice(10) } };
}
