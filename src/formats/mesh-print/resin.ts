import { Reader, Zip, ascii, decodeText, inflate } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { solid, type Stack } from './stack.ts';

type Run = (at: number, len: number, light: number) => void;
const time = (s: number) => s > 0 && s < 1e7 ? s >= 3600 ? `${s / 3600 | 0} h ${Math.round(s % 3600 / 60)} min` : `${Math.max(1, Math.round(s / 60))} min` : undefined, ml = (v: number) => v > 0 && v < 1e5 ? `${+v.toFixed(1)} ml` : undefined, sec = (v: number) => v > 0 && v < 1e4 ? `${+v.toFixed(2)} s` : undefined;
const cut = (b: Bytes, at: number, n: number) => { if (at + n > b.length || at < 0) throw new Error('This print is cut short.'); return b.subarray(at, at + n); };
/** Some slicers scramble the pixels with a running key kept in the same file. */
const unlock = (b: Bytes, key: number, add: number) => { const o = new Uint8Array(b.length); let k = key >>> 0; for (let i = 0; i < b.length; i++) { o[i] = b[i] ^ k >>> 8 * (i & 3); if ((i & 3) === 3) k = k + add >>> 0; } return o; };

/* One bit of light and seven of length in each byte */
const bits1 = (b: Bytes, all: number, run: Run, light: number, from = 0) => { let at = 0, i = from; while (i < b.length && at < all) { const c = b[i++], n = c & 127; if (c & 128) run(at, n, light); at += n; } return i; };
const bits7 = (b: Bytes, all: number, run: Run) => { let at = 0, i = 0; while (i < b.length && at < all) { const c = b[i++], v = c & 127; let n = 1; if (c & 128) { const l = b[i++]; if (l < 128) n = l; else if (l < 192) n = (l & 63) << 8 | b[i++]; else if (l < 224) { n = (l & 31) << 16 | b[i] << 8 | b[i + 1]; i += 2; } else { n = (l & 15) << 24 | b[i] << 16 | b[i + 1] << 8 | b[i + 2]; i += 3; } } if (v) run(at, n, v << 1 | v >> 6); at += n; } };
const again = (b: Bytes, all: number, run: Run) => { let at = 0, v = 0; for (let i = 0; i < b.length && at < all; i++) { const c = b[i]; if (c & 128) { v = (c & 127) << 1 | c & 1; if (v >= 252) v = 255; if (v) run(at, 1, v); at++; } else { if (v) run(at, c, v); at += c; } } };
/** Returns how many pixels it found, which tells this packing from the other one. */
const bits4 = (b: Bytes, all: number, run: Run) => { let at = 0, i = 0; while (i < b.length && at < all) { const c = b[i++], v = c >> 4; let n = c & 15; if (v === 0 || v === 15) n = n << 8 | b[i++]; if (v) run(at, n, v * 17); at += n; } return at; };

function chitu(b: Bytes): Opened {
  const r = new Reader(b), kind = r.u32(); if (kind === 0x12fd0107) throw new Error('The slicer locked this print, so its layers cannot be read.');
  const u = (o: number) => r.seek(o).u32(), f = (o: number) => r.seek(o).f32(), phz = kind === 0x9fda83ae, fdg = kind === 0xbd3c7ac8, ctb = kind === 0x12fd0086 || kind === 0x12fd0106;
  const [W, H, table, n, high, seed, bx, by, mirror] = phz ? [u(0x18), u(0x1c), u(0x24), u(0x28), f(8), u(0x58), f(0x4c), f(0x50), u(0x34)] : fdg ? [u(0x18), u(0x1c), u(0x34), u(8), f(0x20), u(0x5c), f(0x50), f(0x54), u(0x10)] : [u(0x34), u(0x38), u(0x40), u(0x44), f(0x20), u(0x64), f(8), f(12), u(0x50)], sets = ctb || phz || fdg ? 1 : Math.min(16, Math.max(1, u(4) > 1 ? u(0x5c) : 1));
  if (!(n > 0) || table + n * sets * 36 > b.length) throw new Error('This print is cut short.'); const all = W * H, a = Math.imul(seed, 0x2d83cdac) + 0xd8a83423 >>> 0, m = seed % 0x4324, pa = Math.imul(m, 0x34a32231) >>> 0, fa = (seed - 0x1dcb76c3 ^ 0x257e2431) >>> 0;
  const s: Stack = { w: W, h: H, n, px: bx / W, py: by / H, high, flipX: mirror === 1, flipY: true, layer(i, run) {
    for (let q = 0; q < sets; q++) { const o = table + (i + q * n) * 36, d = cut(b, u(o + 12), u(o + 16)); if (ctb) bits7(seed ? unlock(d, Math.imul(Math.imul(i, 0x1e1530cd) + 0xec3d47cd, a), a) : d, all, run); else if (phz) again(seed ? unlock(d, Math.imul(i ^ 0x3fad2212, Math.imul(m, 0x4910913d)), pa) : d, all, run); else if (fdg) again(seed ? unlock(d, Math.imul(Math.imul(fa, 0x82391efd), i ^ 0x110bdacd), fa) : d, all, run); else bits1(d, all, run, 255 / sets); }
  } };
  const extra = phz || fdg ? 0 : u(0x54), more = phz || fdg ? 0 : u(0x68), at = phz ? u(0x90) : fdg ? u(0x74) : more && more + 36 < b.length ? u(more + 28) : 0, len = phz ? u(0x94) : fdg ? u(0x78) : at ? u(more + 32) : 0, name = at && len < 100 && at + len <= b.length ? ascii(b, at, len).replace(/\0.*/s, '').trim() : '';
  return solid(s, { Printer: /^[ -~]+$/.test(name) && name !== 'Default' ? name : undefined, 'Print time': time(u(phz ? 0x30 : fdg ? 0x38 : 0x4c)), Resin: ml(phz ? f(0x80) : fdg ? f(0x68) : extra && extra + 24 < b.length ? f(extra + 20) : 0), Exposure: sec(f(phz ? 12 : 0x24)) });
}

function workshop(b: Bytes): Opened {
  const r = new Reader(b), head = r.seek(0x14).u32(), table = r.seek(0x24).u32(); if (ascii(b, head, 6) !== 'HEADER' || ascii(b, table, 8) !== 'LAYERDEF') throw new Error('This print is damaged.'); const f = (i: number) => r.seek(head + 16 + i * 4).f32(), u = (i: number) => r.seek(head + 16 + i * 4).u32(), W = u(11), H = u(12), sets = Math.min(16, Math.max(1, u(10))), n = r.seek(table + 16).u32(), all = W * H; if (!(n > 0) || table + 20 + n * 32 > b.length || !(all > 0)) throw new Error('This print is cut short.');
  const data = (i: number) => cut(b, r.seek(table + 20 + i * 32).u32(), r.u32()), four = [0, n >> 1].every(i => bits4(data(i), all, () => {}) === all);
  return solid({ w: W, h: H, n, px: f(0) / 1000, py: f(0) / 1000, high: f(1), flipY: true, layer(i, run) { const d = data(i); if (four) bits4(d, all, run); else { let p = 0; for (let q = 0; q < sets; q++) p = bits1(d, all, run, 255 / sets, p); } } }, { Resin: ml(f(9)), Exposure: sec(f(2)), 'Print time': time(u(17)) });
}

function goo(b: Bytes): Opened {
  const r = new Reader(b, false).seek(195310), n = r.u32(), W = r.u16(), H = r.u16(), mx = r.u8(), my = r.u8(), bx = r.f32(), by = r.f32(); r.f32(); const high = r.f32(), exposure = r.f32(), start: number[] = []; let p = 0;
  const o = r.seek(195310 + 160).u32(); p = o >= 195400 && o < b.length ? o : 195310 + 167;
  // Each layer: 66 bytes of settings, a line end, the length, 0x55, the runs, a checksum, a line end.
  for (let i = 0; i < n; i++) { if (p + 72 > b.length) { if (i < n / 2) throw new Error('This print is cut short.'); break; } start.push(p); p += 66 + 4 + r.seek(p + 66).u32() + 2; }
  const all = W * H, time_ = r.seek(195310 + 136).u32(), resin = r.f32(), name = r.seek(4 + 8 + 32 + 24 + 24).text(32);
  return solid({ w: W, h: H, n: start.length, px: bx / W, py: by / H, high, flipX: !!mx, flipY: !my, layer(i, run) {
    const at = start[i] + 66, size = r.seek(at).u32(), d = cut(b, at + 5, Math.max(0, size - 2)); let q = 0, k = 0, v = 0;
    while (k < d.length && q < all) { const c = d[k++], t = c >> 6; let len = c & 15; if (t === 2) { v += c & 32 ? -len : len; len = c & 16 ? d[k++] : 1; } else { if (t === 1) v = d[k++]; else v = t ? 255 : 0; const e = c >> 4 & 3; if (e === 1) len |= d[k++] << 4; else if (e === 2) { len |= d[k + 1] << 4 | d[k] << 12; k += 2; } else if (e === 3) { len |= d[k + 2] << 4 | d[k + 1] << 12 | d[k] << 20; k += 3; } } v &= 255; if (v) run(q, len, v); q += len; }
  } }, { Printer: name || undefined, 'Print time': time(time_), Resin: ml(resin / 1000), Exposure: sec(exposure) });
}

function longer(b: Bytes): Opened {
  const r = new Reader(b), f = (o: number) => r.seek(o).f32(), H = Math.round(f(0x24)), W = Math.round(f(0x28)), start: number[] = [], n = r.seek(0xa4).u32(); let p = 0xb4 + r.seek(0xac).u32() * r.seek(0xb0).u32() * 2; while (p + 4 <= b.length && start.length < n) { start.push(p); p += 4 + r.seek(p).u32(); }
  return solid({ w: W, h: H, n: start.length, px: 1 / f(0x20), py: 1 / f(0x1c), high: f(0x2c), flipY: true, layer(i, run) { const d = cut(b, start[i] + 4, r.seek(start[i]).u32()); let at = 0, v = -1, len = 0; for (const c of d) { if (c >> 4 === v) len = len * 16 + (c & 15); else { if (v > 0) run(at, len, v * 17); at += Math.max(0, len); v = c >> 4; len = c & 15; } } if (v > 0) run(at, len, v * 17); } }, { Exposure: sec(f(0x30) / 1000) });
}

/** The brightness of a PNG, row after row. */
export async function png(b: Bytes) {
  const r = new Reader(b, false).seek(8), parts: Bytes[] = []; let w = 0, h = 0, depth = 8, type = 0, pal: Bytes | null = null; while (r.left >= 12) { const n = r.u32(), t = r.str(4); if (n > r.left) break; const d = r.bytes(n); r.skip(4); if (t === 'IHDR') { const q = new Reader(d, false); w = q.u32(); h = q.u32(); depth = q.u8(); type = q.u8(); if (d[12]) throw new Error('This print holds pictures of an unusual kind.'); } else if (t === 'PLTE') pal = d; else if (t === 'IDAT') parts.push(d); else if (t === 'IEND') break; }
  const ch = [1, 0, 3, 1, 2, 0, 4][type], bpp = Math.max(1, ch * depth >> 3), row = Math.ceil(w * ch * depth / 8); if (!ch || !w || !h || w * h > 1 << 28) throw new Error('This print is damaged.'); let z = 0; for (const p of parts) z += p.length; const joined = new Uint8Array(z); z = 0; for (const p of parts) { joined.set(p, z); z += p.length; }
  const a = await inflate(joined, 'deflate', (row + 1) * h + 64), o = new Uint8Array(w * h); let up = new Uint8Array(row), cur = new Uint8Array(row);
  for (let y = 0; y < h && (y + 1) * (row + 1) <= a.length; y++) {
    const s = y * (row + 1), k = a[s]; for (let x = 0; x < row; x++) { const l = x >= bpp ? cur[x - bpp] : 0, u = up[x], c = x >= bpp ? up[x - bpp] : 0, v = a[s + 1 + x]; let q = 0; if (k === 1) q = l; else if (k === 2) q = u; else if (k === 3) q = l + u >> 1; else if (k === 4) { const e = l + u - c, A = Math.abs(e - l), B = Math.abs(e - u), C = Math.abs(e - c); q = A <= B && A <= C ? l : B <= C ? u : c; } cur[x] = v + q; }
    const O = y * w, max = (1 << depth) - 1; if (depth < 8) for (let x = 0; x < w; x++) { const v = cur[x * depth >> 3] >> 8 - depth - (x * depth & 7) & max; o[O + x] = pal ? pal[v * 3] : v * 255 / max; } else { const B = depth >> 3; if (type === 2 || type === 6) for (let x = 0; x < w; x++) { const i = x * bpp; o[O + x] = Math.max(cur[i], cur[i + B], cur[i + 2 * B]); } else for (let x = 0; x < w; x++) o[O + x] = pal ? pal[cur[x] * 3] : cur[x * bpp]; }
    [up, cur] = [cur, up];
  }
  return { w, h, data: o };
}
async function pictures(b: Bytes, id: string): Promise<Opened> {
  const z = new Zip(b), l = z.list().filter(e => !e.dir && /\.png$/i.test(e.path) && !/thumb|preview|icon|logo/i.test(e.path)); const stem = new Map<string, typeof l>(); for (const e of l) { const k = e.path.replace(/\d+\.png$/i, ''); if (k !== e.path) stem.set(k, [...stem.get(k) ?? [], e]); }
  const set = [...stem.values()].sort((a, c) => c.length - a.length)[0]; if (!set?.length) throw new Error('This print has no layers in it.'); set.sort((a, c) => a.path.localeCompare(c.path, 'en', { numeric: true }));
  const ini = new Map<string, string>(); let j: Record<string, unknown> = {}; for (const e of z.list()) if (e.size < 4e6 && /\.(ini|conf|slicing|gcode|json|xml)$|ResinMetadata$|UserSettingsData$/i.test(e.path)) { const t = await z.text(e.path); if (/^\s*\{/.test(t)) { try { j = { ...j, ...JSON.parse(t) }; } catch { /* other files may still tell */ } } else for (const m of t.slice(0, 200000).matchAll(/^[;(# ]*([\w /]+?) *[=:] *([^\r\n)]+)/gm)) if (!ini.has(m[1].toLowerCase())) ini.set(m[1].toLowerCase(), m[2].trim()); }
  const g = (...k: string[]) => { for (const x of k) { const v = parseFloat(ini.get(x) ?? ''); if (v > 0) return v; } return 0; }, runs: Uint32Array[] = []; let w = 0, h = 0, total = 0;
  for (const e of set) {
    const p = await png(await z.read(e.path)); if (!w) { w = p.w; h = p.h; } if (p.w !== w || p.h !== h) throw new Error('The layers of this print differ in size.'); const o: number[] = [], d = p.data; for (let i = 0; i < d.length;) { const v = d[i]; if (!v) { i++; continue; } let k = i + 1; while (k < d.length && d[k] === v) k++; o.push(i, k - i, v); i = k; } runs.push(Uint32Array.from(o)); if ((total += o.length) > 2e8) throw new Error('This print is too large to show.');
  }
  const size = (j.Properties as { Size?: { Millimeter?: { X: number; Y: number }; LayerHeight?: number } } | undefined)?.Size, side = [g('display_width'), g('display_height')].sort((a, c) => w > h ? c - a : a - c), px = size?.Millimeter ? size.Millimeter.X / w : side[0] ? side[0] / w : g('pix per mm x') ? 1 / g('pix per mm x') : .05, py = size?.Millimeter ? size.Millimeter.Y / h : side[1] ? side[1] / h : g('pix per mm y') ? 1 / g('pix per mm y') : px, high = size?.LayerHeight || g('layerheight', 'layer_height', 'layer thickness', 'layerthickness') || Number(j.LayerThickness) || .05;
  return solid({ w, h, n: set.length, px, py, high, flipY: true, flipX: id === 'sl1' && ini.get('display_mirror_x') === '1', layer(i, run) { const a = runs[i]; for (let k = 0; k < a.length; k += 3) run(a[k], a[k + 1], a[k + 2]); } }, { Printer: ini.get('printermodel') ?? ini.get('printer_model'), Material: ini.get('materialname') ?? (typeof j.Material === 'string' ? j.Material : undefined), Resin: ml(g('usedmaterial') || Number(j.TotalMaterialVolumeUsed)), 'Print time': time(g('printtime') || Number(j.PrintTime)), Exposure: sec(g('exptime', 'layer time') > 100 ? g('exptime', 'layer time') / 1000 : g('exptime', 'layer time')) });
}

/* Outlines of layers: CLI and SLC */
interface Sheet { z: number; loops: Float32Array[] }
function outlines(sheets: Sheet[], facts: Record<string, string | number | undefined>): Opened {
  let l = sheets.filter(s => s.loops.length).sort((a, b) => a.z - b.z); if (!l.length) throw new Error('This file has no layers in it.'); const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]; for (const s of l) for (const p of s.loops) for (let i = 0; i < p.length; i++) { const v = p[i]; if (v < lo[i & 1]) lo[i & 1] = v; if (v > hi[i & 1]) hi[i & 1] = v; } const big = Math.max(hi[0] - lo[0], hi[1] - lo[1]); if (!(big > 0 && big < 1e6)) throw new Error('This file is damaged.');
  // Files give the height of each layer, not always evenly: repeat the last outline until the next one starts.
  const gaps = l.slice(1).map((s, i) => s.z - l[i].z).filter(g => g > 1e-6).sort((a, b) => a - b), high = gaps[gaps.length >> 1] ?? big / 100, n = Math.min(20000, Math.max(1, Math.round((l[l.length - 1].z - l[0].z) / high) + 1)), step = Math.max(big / 900, 1e-6), w = Math.ceil((hi[0] - lo[0]) / step) + 2, h = Math.ceil((hi[1] - lo[1]) / step) + 2, pick: Sheet[][] = Array.from({ length: n }, () => []); for (const s of l) pick[Math.min(n - 1, Math.round((s.z - l[0].z) / high))].push(s); for (let i = 1; i < n; i++) if (!pick[i].length) pick[i] = pick[i - 1]; l = [];
  const o = solid({ w, h, n, px: step, py: step, high, layer(i, run) {
    const edges: number[][] = Array.from({ length: h }, () => []); for (const s of pick[i]) for (const p of s.loops) { const m = p.length / 2; for (let a = 0; a < m; a++) { const b = (a + 1) % m, x0 = (p[a * 2] - lo[0]) / step + .5, y0 = (p[a * 2 + 1] - lo[1]) / step + .5, x1 = (p[b * 2] - lo[0]) / step + .5, y1 = (p[b * 2 + 1] - lo[1]) / step + .5; if (y0 === y1) continue; for (let y = Math.max(0, Math.ceil(Math.min(y0, y1) - .5)); y + .5 < Math.max(y0, y1) && y < h; y++) edges[y].push(x0 + (y + .5 - y0) * (x1 - x0) / (y1 - y0)); } }
    for (let y = 0; y < h; y++) { const e = edges[y].sort((a, b) => a - b); for (let k = 0; k + 1 < e.length; k += 2) { const a = Math.max(0, Math.round(e[k])), b = Math.min(w, Math.round(e[k + 1])); if (b > a) run(y * w + a, b - a, 255); } }
  } }, facts); return o;
}
function cli(b: Bytes): Opened {
  const at = ascii(b, 0, Math.min(b.length, 65536)).indexOf('$$HEADEREND'); if (at < 0) throw new Error('This file is cut short.'); const head = ascii(b, 0, at), unit = parseFloat(/\$\$UNITS\/\s*([\d.eE+-]+)/.exec(head)?.[1] ?? '1') || 1, l: Sheet[] = []; let now: Sheet | null = null; const loop = (dir: number, p: Float32Array) => { if (now && dir !== 2 && p.length > 5) now.loops.push(p); };
  if (/\$\$BINARY/.test(head)) {
    const r = new Reader(b, true, at + 11), bad = () => new Error('This file is damaged.'); while (r.left >= 4) { const c = r.u16(); if (c === 127 || c === 128) l.push(now = { z: (c === 127 ? r.f32() : r.u16()) * unit, loops: [] }); else if (c === 129 || c === 130) { const long = c === 130; long ? r.i32() : r.u16(); const dir = long ? r.i32() : r.u16(), n = long ? r.i32() : r.u16(); if (n < 0 || n * (long ? 8 : 4) > r.left) throw bad(); const p = new Float32Array(n * 2); for (let i = 0; i < p.length; i++) p[i] = (long ? r.f32() : r.u16()) * unit; loop(dir, p); } else if (c === 131 || c === 132) { const long = c === 132; long ? r.i32() : r.u16(); const n = long ? r.i32() : r.u16(); if (n < 0) throw bad(); r.skip(n * (long ? 16 : 8)); } else break; }
  } else for (const m of decodeText(b.subarray(at)).matchAll(/\$\$(LAYER|POLYLINE)\/([^$]*)/g)) { const v = m[2].replace(/\/\/[^\n]*/g, '').split(/[,\s]+/).filter(Boolean).map(Number); if (m[1] === 'LAYER') l.push(now = { z: v[0] * unit, loops: [] }); else loop(v[1], Float32Array.from(v.slice(3, 3 + v[2] * 2), x => x * unit)); }
  return outlines(l, {});
}
function slc(b: Bytes): Opened {
  const s = ascii(b, 0, Math.min(b.length, 2048)), end = s.indexOf('\x1a'); if (end < 0) throw new Error('This file is damaged.'); const inch = /-UNIT\s+INCH/i.test(s) ? 25.4 : 1, r = new Reader(b, true, end + 1 + 256); r.skip(r.u8() * 16); const l: Sheet[] = [];
  while (r.left >= 8) { const z = r.f32() * inch, n = r.u32(); if (n === 0xffffffff) break; if (n > r.left / 8) throw new Error('This file is damaged.'); const loops: Float32Array[] = []; for (let i = 0; i < n; i++) { const k = r.u32(); r.u32(); if (k * 8 > r.left) throw new Error('This file is cut short.'); const p = new Float32Array(k * 2); for (let j = 0; j < p.length; j++) p[j] = r.f32() * inch; loops.push(p); } l.push({ z, loops }); }
  return outlines(l, { Program: /-PACKAGE\s+(.+?)\s+-/.exec(s)?.[1] });
}

export const resin = (id: string, b: Bytes): Opened | Promise<Opened> => id === 'photon-workshop' ? workshop(b) : id === 'goo' ? goo(b) : id === 'longer-resin' ? longer(b) : id === 'cli-layers' ? cli(b) : id === 'slc' ? slc(b) : /^(sl1|cws|zcodex|uvj)$/.test(id) ? pictures(b, id) : chitu(b);
