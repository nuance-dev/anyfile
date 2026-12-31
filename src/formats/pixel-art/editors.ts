import { Reader, Xml, Zip, decodeText, inflate } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { moving, tagged } from './ase.ts';
import { fromBase64, isPng, png } from './png.ts';
import { cut, lay, paint, pix, room, stretch, type Mode, type Pix, type Shot } from './raster.ts';

type J = Record<string, any>;
const dims = (w: number, h: number) => `${w} × ${h}`;
const many = (n: number, shown = n) => n > 1 ? shown < n ? `${shown} of ${n}` : n : undefined;

export async function piskel(b: Bytes): Promise<Opened> {
  const p = (JSON.parse(decodeText(b)) as J).piskel, W = +p.width, H = +p.height, layers = (p.layers as unknown[]).map(l => typeof l === 'string' ? JSON.parse(l) as J : l as J), total = Math.max(1, ...layers.map(l => +l.frameCount || 1)), hidden = new Set<number>((p.hiddenFrames ?? []).map(Number)), n = room(W, H, total);
  const frames = Array.from({ length: n }, () => pix(W, H));
  for (const l of layers) for (const c of l.chunks ?? [{ base64PNG: l.base64PNG }]) {
    const sheet = await png(fromBase64(c.base64PNG)), cols: number[][] = c.layout ?? Array.from({ length: total }, (_, i) => [i]);
    cols.forEach((col, x) => col.forEach((f, y) => { if (f < n) lay(frames[f], cut(sheet, x * W, y * H, W, H), 0, 0, l.opacity ?? 1); }));
  }
  const ms = 1000 / Math.max(.1, +p.fps || 12), seen = frames.filter((_, i) => !hidden.has(i)), shots: Shot[] = (seen.length ? seen : frames).map(f => ({ rgba: f.rgba, ms }));
  return { view: moving(W, H, shots), facts: { Name: p.name, About: p.description, Dimensions: dims(W, H), Frames: many(total, n), Layers: layers.length, Speed: total > 1 ? `${p.fps} frames a second` : undefined } };
}

export async function pixilart(b: Bytes): Promise<Opened> {
  const d = JSON.parse(decodeText(b)) as J, W = +d.width, H = +d.height, all = d.frames as J[], n = room(W, H, all.length), shots: Shot[] = []; let layers = 0;
  for (const f of all.slice(0, n)) {
    const out = pix(W, H), ls = Object.values(f.layers ?? {}) as J[]; layers = Math.max(layers, ls.length);
    for (const l of ls) { if (l.active === false || l.hidden === true || !l.src) continue; let p = await png(fromBase64(l.src)); if (p.w !== W || p.h !== H) { const k = p.w / W; if (Number.isInteger(k) && k > 1 && p.h === H * k) { const q = p; p = pix(W, H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = (y * k * q.w + x * k) * 4; p.rgba.set(q.rgba.subarray(s, s + 4), (y * W + x) * 4); } } } const o = Number(l.opacity ?? 1), m = l.options?.blend; lay(out, p, 0, 0, Number.isFinite(o) ? Math.min(1, o) : 1, CSS_MODES[m] ?? 'normal'); }
    shots.push({ rgba: out.rgba, ms: +f.speed || 100 });
  }
  return { view: moving(W, H, shots), facts: { Name: d.name, Dimensions: dims(W, H), Frames: many(all.length, n), Layers: layers } };
}
const CSS_MODES: Record<string, Mode> = { multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten', 'color-dodge': 'dodge', 'color-burn': 'burn', 'hard-light': 'hard', 'soft-light': 'soft', difference: 'difference', exclusion: 'exclusion', hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity', lighter: 'add', add: 'add', subtract: 'subtract' };

export async function pyxelEdit(b: Bytes): Promise<Opened> {
  const z = new Zip(b), d = JSON.parse(await z.text('docData.json')) as J, c = d.canvas, W = +c.width, H = +c.height, out = pix(W, H), n = Math.min(500, +c.numLayers || 0), tw = +c.tileWidth || W, th = +c.tileHeight || H; let hidden = 0;
  const solo = Object.values(c.layers as J).some((l: J) => l.soloed);
  for (let i = n - 1; i >= 0; i--) { const l = c.layers[i] as J | undefined; if (!l) continue; if (l.hidden || l.muted || solo && !l.soloed) { hidden++; continue; } if (z.has(`layer${i}.png`)) lay(out, await png(await z.read(`layer${i}.png`)), 0, 0, (l.alpha ?? 255) / 255, CSS_MODES[String(l.blendMode ?? '').toLowerCase().replace(/ /g, '-')] ?? 'normal'); }
  const across = Math.floor(W / tw), clips = (Object.values(d.animations ?? {}) as J[]).filter(a => +a.length > 0 && +a.length < 1000).map(a => ({ name: String(a.name), view: moving(tw, th, Array.from({ length: +a.length }, (_, i) => { const t = +a.baseTile + i; return { rgba: cut(out, t % across * tw, Math.floor(t / across) * th, tw, th).rgba, ms: (+a.frameDuration || 100) * ((a.frameDurationMultipliers?.[i] ?? 100) / 100) }; })) }));
  return { view: moving(W, H, [{ rgba: out.rgba, ms: 0 }]), also: clips.length ? clips : undefined, facts: { Name: d.name, Dimensions: dims(W, H), Layers: hidden ? `${n}, ${hidden} hidden` : n, Tiles: tw < W || th < H ? dims(tw, th) : undefined, Animations: clips.length ? clips.map(a => a.name).join(', ') : undefined } };
}

const PXO: Mode[] = ['normal', 'erase', 'darken', 'multiply', 'burn', 'linearburn', 'lighten', 'screen', 'dodge', 'add', 'overlay', 'soft', 'hard', 'difference', 'exclusion', 'subtract', 'divide', 'hue', 'saturation', 'color', 'luminosity'];
const pair = (s: unknown): [number, number] | null => { const m = /(-?[\d.]+)\s*,\s*(-?[\d.]+)/.exec(String(s ?? '')); return m && [+m[1], +m[2]]; };
/** Godot's own wrapper around packed files. */
async function godotPacked(b: Bytes): Promise<Uint8Array> {
  const r = new Reader(b, true, 4), mode = r.u32(), block = r.u32(), total = r.u32(); if (total > 1 << 29 || !block) throw new Error('too big'); const n = Math.floor(total / block) + 1, sizes = Array.from({ length: Math.min(n, r.left >> 2) }, () => r.u32()), out = new Uint8Array(total); let p = 0;
  const { decompress } = mode === 2 ? await import('fzstd') : { decompress: null }; if (mode !== 2 && mode !== 1 && mode !== 3) throw new Error('unknown packing');
  for (const s of sizes) { if (p >= total || !s) break; const d = decompress ? decompress(r.bytes(s) as Uint8Array) : await inflate(r.bytes(s), mode === 1 ? 'deflate' : 'gzip'); out.set(d.subarray(0, total - p), p); p += d.length; }
  return out;
}
export async function pixelorama(b: Bytes): Promise<Opened> {
  let d: J, z: Zip | null = null, raw: Reader | null = null;
  if (b[0] === 0x50 && b[1] === 0x4b) { z = new Zip(b); d = JSON.parse(await z.text('data.json')); }
  else { const u = b[0] === 0x47 && b[1] === 0x43 ? await godotPacked(b) : b, e = u.indexOf(10); if (e < 0) throw new Error('not a project'); d = JSON.parse(decodeText(u.subarray(0, e))); raw = new Reader(u, true, e + 1); }
  const W = +d.size_x, H = +d.size_y, L = d.layers as J[], F = d.frames as J[], ver = +d.pxo_version || 1, n = room(W, H, F.length), shots: Shot[] = [], lost = new Set<string>(); if (!L || !F) throw new Error('no frames');
  const mode = (l: J): Mode => { let m = +(l.blend_mode ?? 0); if (z && ver < 4 && m >= 1) m++; return PXO[m] ?? 'normal'; }, on = (i: number): boolean => L[i].visible !== false && (!(L[i].parent >= 0) || L[i].parent === i || on(L[i].parent));
  const sets = await Promise.all(((d.tilesets ?? []) as J[]).map(async (t, i) => { const [w, h] = pair(t.tile_size) ?? [16, 16], tiles: Pix[] = []; for (let j = 0; j < Math.min(+t.tile_amount || 0, 20000); j++) { const p = pix(w, h), k = `tilesets/${i}/${j}`; if (z?.has(k)) p.rgba.set((await z.read(k)).subarray(0, p.rgba.length)); tiles.push(p); } return { w, h, tiles }; }));
  for (let f = 0; f < F.length; f++) {
    const cels = F[f].cels as J[], art: (Pix | null)[] = []; if (f >= n) break;
    for (let c = 0; c < cels.length; c++) {
      const l = L[c], type = +(l?.type ?? 0); let p: Pix | null = null;
      if (type === 0 || raw && type === 2) { const [w, h] = pair(cels[c].image_size) ?? [W, H]; p = pix(w, h); const k = `image_data/frames/${f + 1}/layer_${c + 1}`; if (raw) p.rgba.set(raw.bytes(Math.min(raw.left, p.rgba.length))); else if (z!.has(k)) p.rgba.set((await z!.read(k)).subarray(0, p.rgba.length)); }
      else if (type === 3 && sets[l.tileset_index] && !l.tile_shape) { const s = sets[l.tileset_index]; p = pix(W, H); for (const [at, v] of Object.entries(cels[c].cells ?? cels[c].cell_data ?? {}) as [string, J][]) { const q = pair(at), t = s.tiles[+v.index]; if (!q || !t || !+v.index) continue; const g = pix(s.w, s.h); for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { let a = v.flip_h ? s.w - 1 - x : x, e = v.flip_v ? s.h - 1 - y : y; if (v.transpose) [a, e] = [e, a]; const i = (e * s.w + a) * 4; g.rgba.set(t.rgba.subarray(i, i + 4), (y * s.w + x) * 4); } lay(p, g, q[0] * s.w, q[1] * s.h); } }
      else if (type === 2 || type === 3) lost.add(l.name);
      art.push(p);
    }
    const draw = (parent: number, dst: Pix) => {
      const list = L.map((_, i) => i).filter(i => (L[i].parent >= 0 && L[i].parent !== i ? +L[i].parent : -1) === parent && L[i].visible !== false).sort((a, c) => a + (+cels[a]?.z_index || 0) - c - (+cels[c]?.z_index || 0)); let base: Pix | null = null;
      for (const i of list) {
        const l = L[i], c = cels[i] ?? {}, o = (l.opacity ?? 1) * (c.opacity ?? 1); let p = art[i], [x, y] = pair(c.offset) ?? [0, 0];
        if (+(l.type ?? 0) === 1) { if (+l.blend_mode === -2 || z && ver < 4) { draw(i, dst); continue; } p = pix(W, H); draw(i, p); x = y = 0; } if (!p) continue;
        if (l.clipping_mask && base) { const q = pix(W, H); lay(q, p, x, y); for (let k = 3; k < q.rgba.length; k += 4) q.rgba[k] = q.rgba[k] * base.rgba[k] / 255; p = q; x = y = 0; } else if (list.some(k => L[k].clipping_mask)) { base = pix(W, H); lay(base, p, x, y); }
        lay(dst, p, x, y, o, mode(l));
      }
    };
    const out = pix(W, H); draw(-1, out); shots.push({ rgba: out.rgba, ms: 1000 / (+d.fps || 6) * (+(F[f].duration ?? d.frame_duration?.[f]) || 1) });
  }
  const tags = ((d.tags ?? []) as J[]).map(t => ({ name: String(t.name), from: +t.from - 1, to: +t.to - 1, dir: 0 })), hidden = L.filter((l, i) => !on(i) && +(l.type ?? 0) !== 1).length, pics = L.filter(l => +(l.type ?? 0) !== 1).length;
  return { view: moving(W, H, shots), also: tagged(W, H, shots, tags), facts: { Dimensions: dims(W, H), Frames: many(F.length, n), Layers: hidden ? `${pics}, ${hidden} hidden` : pics, Tags: tags.length ? tags.map(t => t.name).join(', ') : undefined, 'Not shown': lost.size ? [...lost].join(', ') : undefined } };
}

/** GraphicsGale, old (Gale106) and new (GaleX200). */
export async function gale(b: Bytes): Promise<Opened> {
  const r = new Reader(b); interface GL { on: boolean; x: number; y: number; clear: number; alpha: number; name: string; soft: boolean; data?: Bytes; mask?: Bytes } interface GF { w: number; h: number; bpp: number; ms: number; clear: number; pal: Uint8Array; layers: GL[] }
  const frames: GF[] = [], x = r.str(8) === 'GaleX200'; let W = 0, H = 0;
  const block = () => { const n = r.u32(); return n ? inflate(r.bytes(n), 'deflate', 1 << 28) : Promise.resolve(undefined); };
  if (x) {
    const root = Xml.parse(decodeText(await inflate(r.bytes(r.u32())))).find('Frames'); if (!root) throw new Error('no frames'); const num = (n: Xml, k: string, or: number) => { const v = +n.attr[k]; return n.attr[k] !== undefined && Number.isFinite(v) ? v : or; }; W = num(root, 'Width', 0); H = num(root, 'Height', 0);
    for (const f of root.of('Frame')) {
      const s = f.one('Layers'); if (!s) continue; const bpp = num(s, 'Bpp', num(root, 'Bpp', 24)), hex = s.one('RGB')?.text.trim() ?? '', pal = new Uint8Array(1024).fill(255); for (let i = 0; i < Math.min(256, hex.length / 6 | 0); i++) { const c = parseInt(hex.substr(i * 6, 6), 16); pal[i * 4] = c; pal[i * 4 + 1] = c >> 8; pal[i * 4 + 2] = c >> 16; }   // written blue first
      const layers = s.of('Layer').map(l => ({ on: num(l, 'Visible', 1) === 1, x: num(l, 'Left', 0), y: num(l, 'Top', 0), clear: num(l, 'TransColor', -1), alpha: num(l, 'Alpha', 255), soft: num(l, 'AlphaOn', 0) === 1, name: l.attr.Name ?? '' }) as GL);
      frames.push({ w: num(s, 'Width', W), h: num(s, 'Height', H), bpp, ms: num(f, 'Delay', 100), clear: num(f, 'TransColor', -1), pal, layers });
    }
    for (const f of frames) for (const l of f.layers) { if (r.left < 4) break; l.data = await block(); if (r.left >= 4) l.mask = await block(); }
  } else {
    r.seek(0); if (r.str(7) !== 'Gale106') throw new Error('an older kind'); r.skip(8); W = r.u32(); H = r.u32(); r.u32(); const n = r.u32(); r.skip(20);
    for (let i = 0; i < n && r.left > 40; i++) {
      r.skip(r.u32()); const c = r.u8(), solid = r.u24(), ms = r.u32(); r.skip(5); const w = r.u32(), h = r.u32(), bpp = r.u32(), pal = new Uint8Array(1024).fill(255); if (bpp <= 8) for (let k = 0; k < 1 << bpp; k++) { const q = r.bytes(4); pal[k * 4] = q[2]; pal[k * 4 + 1] = q[1]; pal[k * 4 + 2] = q[0]; } r.skip(4); const m = r.u32(), layers: GL[] = [];
      for (let k = 0; k < m && r.left > 20; k++) { const on = r.u8() !== 0, lc = r.u8(), ls = r.u24(), alpha = r.u8(); r.skip(4); const name = decodeText(r.bytes(r.u32())), data = await block(); r.skip(12); layers.push({ on, x: 0, y: 0, clear: ls ? -1 : lc, alpha, soft: false, name, data }); }
      frames.push({ w, h, bpp, ms, clear: solid ? -1 : c, pal, layers });
    }
  }
  if (!frames.length) throw new Error('no frames'); const n = room(W, H, frames.length), shots: Shot[] = [];
  for (const f of frames.slice(0, n)) {
    const out = pix(W, H);
    for (const l of f.layers) {
      if (!l.on || !l.data) continue; const p = pix(f.w, f.h), D = l.data, bare = Math.ceil(f.w * f.bpp / 8), padded = Math.ceil(bare / 4) * 4, row = D.length >= padded * f.h ? padded : bare, mrow = l.mask && l.mask.length >= Math.ceil(f.w / 4) * 4 * f.h ? Math.ceil(f.w / 4) * 4 : f.w, clear = l.clear >= 0 ? l.clear : f.clear;
      for (let y = 0, d = 0; y < f.h; y++) for (let x = 0; x < f.w; x++, d += 4) {
        const at = y * row; let v = 0;
        if (f.bpp <= 8) { v = D[at + (x * f.bpp >> 3)] >> 8 - f.bpp - (x * f.bpp & 7) & (1 << f.bpp) - 1; p.rgba.set(f.pal.subarray(v * 4, v * 4 + 4), d); }
        else if (f.bpp <= 16) { v = D[at + x * 2] | D[at + x * 2 + 1] << 8; const five = f.bpp === 15; p.rgba[d] = (five ? v >> 10 & 31 : v >> 11) * 255 / 31; p.rgba[d + 1] = five ? (v >> 5 & 31) * 255 / 31 : (v >> 5 & 63) * 255 / 63; p.rgba[d + 2] = (v & 31) * 255 / 31; }
        else { const q = at + x * (f.bpp >> 3); p.rgba[d] = D[q + 2]; p.rgba[d + 1] = D[q + 1]; p.rgba[d + 2] = D[q]; v = D[q] | D[q + 1] << 8 | D[q + 2] << 16; }
        p.rgba[d + 3] = clear >= 0 && v === clear ? 0 : l.soft && l.mask ? l.mask[y * mrow + x] : 255;
      }
      lay(out, p, l.x, l.y, l.alpha / 255);
    }
    shots.push({ rgba: out.rgba, ms: f.ms || 100 });
  }
  return { view: moving(W, H, shots), facts: { Dimensions: dims(W, H), Frames: many(frames.length, n), Layers: Math.max(...frames.map(f => f.layers.length)), Colours: frames[0].bpp <= 8 ? 1 << frames[0].bpp : 'Full colour' } };
}

/** GrafX2. */
export function pkm(b: Bytes): Opened {
  const r = new Reader(b, true, 4), one = r.u8(), two = r.u8(), w = r.u16(), h = r.u16(), pal = new Uint8Array(1024).fill(255); for (let i = 0; i < 256; i++) for (let k = 0; k < 3; k++) { const v = r.u8() & 63; pal[i * 4 + k] = v << 2 | v >> 4; }
  let clear = -1, note = ''; const stop = r.u16() + r.pos; while (r.pos + 2 <= stop) { const k = r.u8(), n = r.u8(), e = r.pos + n; if (k === 0) note = decodeText(r.bytes(n)).replace(/\0+$/, ''); else if (k === 2 && n) clear = r.u8(); r.seek(e); } r.seek(stop);
  pix(w, h); const idx = new Uint8Array(w * h); let p = 0; while (p < idx.length && !r.end) { const c = r.u8(); if (c === one) { const v = r.u8(), n = r.u8(); idx.fill(v, p, p += n); } else if (c === two) { const v = r.u8(), n = r.u16(false); idx.fill(v, p, p += n); } else idx[p++] = c; } if (!p) throw new Error('no picture');
  return { view: moving(w, h, [{ rgba: paint(idx, w, h, pal, clear).rgba, ms: 0 }]), facts: { Dimensions: dims(w, h), Comment: note || undefined } };
}

const PYXEL = '000000 2b335f 7e2072 19959c 8b4852 395c98 a9c1ff eeeeee d4186c d38441 e9c35b 70c6a9 7696de a3a3a3 ff9798 edc7b0';
export const swatches = (list: string[]) => { const p = new Uint8Array(1024); list.slice(0, 256).forEach((h, i) => { const c = parseInt(h, 16); p.set([c >> 16, c >> 8, c, 255], i * 4); }); return p; };
/** Pyxel, the retro game engine: picture banks and tile maps. */
export async function pyxres(b: Bytes, palette: Bytes | null): Promise<Opened> {
  const z = new Zip(b), own = palette && decodeText(palette).match(/^[\da-f]{6}/gim), pal = swatches(own?.length ? own : PYXEL.split(' ')), banks: Pix[] = [], maps: { bank: number; w: number; h: number; at(x: number, y: number): [number, number] }[] = []; let sounds = 0, songs = 0;
  const grid = (rows: number[][], w: number, h: number) => { const out = new Uint8Array(w * h); let last: number[] = []; for (let y = 0; y < h; y++) { const row = rows[y] ?? last; last = row; for (let x = 0; x < w; x++) out[y * w + x] = row[x] ?? row[row.length - 1] ?? 0; } return out; };
  if (z.has('pyxel_resource.toml')) {
    const t = await z.text('pyxel_resource.toml');
    for (const part of t.split(/^\[\[/m).slice(1)) {
      const kind = part.slice(0, part.indexOf(']]')), get = (k: string) => { const m = new RegExp(`^${k} = (.*)$`, 'm').exec(part); return m ? JSON.parse(m[1]) : undefined; };
      if (kind === 'sounds' && get('notes')?.length) sounds++; if (kind === 'musics' && get('seqs')?.some((s: number[]) => s.length)) songs++; if (kind !== 'images' && kind !== 'tilemaps') continue;
      const w = Math.min(4096, +get('width') || 256), h = Math.min(4096, +get('height') || 256), rows = get('data') as number[][]; pix(w, h);
      if (kind === 'images') banks.push(paint(grid(rows, w, h), w, h, pal)); else { let last: number[] = [0, 0]; const full = Array.from({ length: h }, (_, y) => last = rows[y] ?? last); maps.push({ bank: +get('imgsrc') || 0, w, h, at: (x, y) => { const r = full[y], i = Math.min(x * 2, (r.length & ~1) - 2); return i < 0 ? [0, 0] : [r[i], r[i + 1]]; } }); }
    }
  } else {
    const names = z.list().map(e => e.path), ver = names.find(n => n.endsWith('version')), old = ver ? parseInt((await z.text(ver)).replace(/^1\./, '1')) : 0;
    for (const n of names.filter(n => /image\d+$/.test(n)).sort()) { const rows = (await z.text(n)).trim().split('\n').map(r => [...r.trim()].map(c => parseInt(c, 16))); banks.push(paint(grid(rows, 256, 256), 256, 256, pal)); }
    for (const n of names.filter(n => /tilemap\d+$/.test(n)).sort()) { const lines = (await z.text(n)).trim().split('\n').map(s => s.trim()), wide = (lines[0]?.length ?? 0) >= 1024 || old >= 15, k = wide ? 4 : 3, bank = lines.length > 256 ? +lines[256] || 0 : 0; maps.push({ bank, w: 256, h: 256, at: (x, y) => { const v = lines[y]?.substr(x * k, k) ?? ''; if (wide) return [parseInt(v.slice(0, 2), 16) || 0, parseInt(v.slice(2), 16) || 0]; const i = parseInt(v, 16) || 0; return [i % 32, i >> 5]; } }); }
  }
  const boards: { name: string; p: Pix }[] = []; banks.forEach((p, i) => { const S = new Uint32Array(p.rgba.buffer); if (!S.some(v => v !== S[0])) return; let mx = 8, my = 8; const ground = S[S.length - 1]; for (let k = 0; k < S.length; k++) if (S[k] !== ground) { mx = Math.max(mx, k % p.w + 1); my = Math.max(my, (k / p.w | 0) + 1); } boards.push({ name: `Bank ${i}`, p: cut(p, 0, 0, Math.min(p.w, Math.ceil(mx / 8) * 8), Math.min(p.h, Math.ceil(my / 8) * 8)) }); });
  maps.forEach((m, i) => {
    const bank = banks[m.bank]; if (!bank) return; let mx = 0, my = 0; const base = m.at(m.w - 1, m.h - 1).join(); for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.at(x, y).join() !== base) { mx = Math.max(mx, x + 1); my = Math.max(my, y + 1); } if (!mx) return;
    const p = pix(mx * 8, my * 8), S = new Uint32Array(bank.rgba.buffer), D = new Uint32Array(p.rgba.buffer); for (let y = 0; y < my; y++) for (let x = 0; x < mx; x++) { const [u, v] = m.at(x, y); if (u * 8 + 8 > bank.w || v * 8 + 8 > bank.h) continue; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) D[(y * 8 + j) * p.w + x * 8 + i] = S[(v * 8 + j) * bank.w + u * 8 + i]; } boards.push({ name: `Map ${i}`, p });
  });
  if (!boards.length) throw new Error('nothing drawn in it'); let x = 0;
  return { view: { kind: 'boards', boards: boards.map(({ name, p }) => { const o = { name, x, y: 0, w: p.w, h: p.h, image: { w: p.w, h: p.h, rgba: p.rgba } }; x += p.w + 32; return o; }) }, facts: { Pictures: boards.filter(o => o.name[0] === 'B').length, Maps: boards.filter(o => o.name[0] === 'M').length || undefined, Sounds: sounds || undefined, Songs: songs || undefined } };
}
/** EDGE, the Japanese pixel editor, versions 1 and 2. The first layer is the top one. */
export async function edge(b: Bytes): Promise<Opened> {
  const r = new Reader(b, true, 4), v = r.u8(); interface Page { w: number; h: number; ms: number; bank: number; layers: { on: boolean; d: Bytes }[] } const pages: Page[] = [], banks: Uint8Array[] = []; let clear = -1;
  if (v === 0) {
    r.skip(5); const w = r.u32(), h = r.u32(), n = r.u16(); clear = r.u8(); const c = r.bytes(768), pal = new Uint8Array(1024).fill(255); for (let i = 0; i < 256; i++) pal.set(c.subarray(i * 3, i * 3 + 3), i * 4); banks.push(pal); pix(w, h); const layers: Page['layers'] = [];
    for (let i = 0; i < n && r.left > 88; i++) {
      r.skip(80); const on = r.u8() === 1, m = r.u32(); if (m * 9 > r.left) throw new Error('damaged'); const runs = Array.from({ length: m }, () => [r.u32(), r.u32(), r.u8()]), raw = r.bytes(Math.min(r.u32(), r.left)), d = new Uint8Array(w * h); let p = 0, k = 0;
      for (let q = 0; q <= raw.length && p < d.length; q++) { while (k < m && runs[k][0] === q) { d.fill(runs[k][2], p, p + runs[k][1]); p += runs[k++][1]; } if (q < raw.length) d[p++] = raw[q]; } layers.push({ on, d });
    }
    pages.push({ w, h, ms: 0, bank: 0, layers });
  } else if (v === 50) {
    r.skip(7); const u = new Reader(await inflate(b.subarray(r.pos), 'deflate', 1 << 28)), each = (end: number, f: (id: number, n: number) => void) => { while (u.pos + 6 <= end) { const id = u.u16(), n = u.u32(), next = u.pos + n; if (next > end) break; f(id, n); u.seek(next); } };
    each(u.b.length, (id, n) => {
      const end = u.pos + n;
      if (id === 3003) each(end, (k, n) => { if (k !== 1005) return; const pal = new Uint8Array(1024).fill(255); for (let i = 0; i < Math.min(256, n / 3 | 0); i++) { const c = u.bytes(3); pal[i * 4] = c[2]; pal[i * 4 + 1] = c[1]; pal[i * 4 + 2] = c[0]; } banks.push(pal); });
      else if (id === 3008) each(end, k => { if (k === 1000) clear = u.u8(); });
      else if (id === 2003) { const p: Page = { w: 0, h: 0, ms: 100, bank: 0, layers: [] }; each(end, (k, n) => { if (k === 1005) p.w = u.u16(); else if (k === 1006) p.h = u.u16(); else if (k === 1007) p.bank = u.u32(); else if (k === 3000) p.ms = u.u32(); else if (k === 2003) { const l = { on: true, d: new Uint8Array() as Bytes }; each(u.pos + n, (q, m) => { if (q === 1005) l.on = u.u8() !== 0; else if (q === 1006) l.d = u.bytes(m); }); p.layers.push(l); } }); pages.push(p); }
    });
  } else throw new Error('unknown version');
  if (!pages.length || !banks.length) throw new Error('no picture'); const W = Math.max(...pages.map(p => p.w)), H = Math.max(...pages.map(p => p.h)), n = room(W, H, pages.length);
  const shots = pages.slice(0, n).map(p => { const out = pix(W, H), on = p.layers.filter(l => l.on); on.reverse().forEach((l, i) => lay(out, paint(l.d, p.w, p.h, banks[p.bank] ?? banks[0], i ? clear : -1))); return { rgba: out.rgba, ms: p.ms || 100 }; });
  return { view: moving(W, H, shots), facts: { Dimensions: dims(W, H), Frames: many(pages.length, n), Layers: Math.max(...pages.map(p => p.layers.length)) } };
}

/* Commodore 64 sprites: 24 by 21 dots, three shared colours and one of their own. */
export const C64 = swatches('000000 ffffff 68372b 70a4b2 6f3d86 588d43 352879 b8c76f 6f4f25 433900 9a6759 444444 6c6c6c 9ad284 6c5eb5 959595'.split(' '));
interface Sprite { colour: number; multi: boolean; over: boolean; wide: boolean; tall: boolean; dots: number[][] }
function sprites(all: Sprite[], back: number, m1: number, m2: number): Opened {
  if (!all.length) throw new Error('no sprites'); const cells: Pix[] = [], C = (i: number) => C64.subarray((i & 15) * 4, (i & 15) * 4 + 4);
  const one = (s: Sprite) => { const p = pix(24, 21); for (let y = 0; y < 21; y++) for (let x = 0; x < 24; x++) { const v = s.dots[y]?.[s.multi ? x & ~1 : x] ?? 0; if (v) p.rgba.set(C(v === 1 ? s.colour : !s.multi ? s.colour : v === 2 ? m1 : m2), (y * 24 + x) * 4); } return stretch(p, s.wide ? 2 : 1, s.tall ? 2 : 1); };
  // A sprite marked as an overlay lies on the one after it.
  for (let i = 0; i < Math.min(all.length, 4096); i++) { const a = one(all[i]); if (all[i].over && all[i + 1]) { const u = one(all[i + 1]), p = pix(Math.max(a.w, u.w), Math.max(a.h, u.h)); lay(p, u); lay(p, a); cells.push(p); i++; } else cells.push(a); }
  const cw = Math.max(...cells.map(c => c.w)) + 8, ch = Math.max(...cells.map(c => c.h)) + 8, cols = Math.min(cells.length, Math.max(1, Math.round(Math.sqrt(cells.length * 1.5 * ch / cw)))), out = pix(cols * cw, Math.ceil(cells.length / cols) * ch), D = new Uint32Array(out.rgba.buffer); D.fill(new Uint32Array(C(back).slice().buffer)[0]);
  cells.forEach((c, i) => lay(out, c, i % cols * cw + (cw - c.w >> 1), Math.floor(i / cols) * ch + (ch - c.h >> 1)));
  return { view: { kind: 'image', w: out.w, h: out.h, rgba: out.rgba, pixelated: true }, facts: { Sprites: all.length } };
}
export function spritemate(b: Bytes): Opened {
  const KEY: J = { t: 0, i: 1, m1: 2, m2: 3 }, d = JSON.parse(decodeText(b)) as J, c = d.colors as J, k = (n: number, old: string) => +(c[n] ?? c[old] ?? 0);
  return sprites((d.sprites as J[]).map(s => ({ colour: +(s.color ?? 1), multi: !!s.multicolor, over: !!s.overlay, wide: !!s.double_x, tall: !!s.double_y, dots: (s.pixels as (number | string)[][]).map(r => r.map(v => typeof v === 'string' ? KEY[v] ?? 0 : v)) })), k(0, 't'), k(2, 'm1'), k(3, 'm2'));
}
export function spritepad(b: Bytes): Opened {
  const named = b[0] === 0x53 && b[1] === 0x50 && b[2] === 0x44, at = named ? 6 : 0; if (named && b[3] > 3) throw new Error('a newer kind'); if (!named && (b.length - 3) % 64) throw new Error('not sprites'); const n = named ? b[4] + 1 : (b.length - 3) / 64, list: Sprite[] = [];
  for (let i = 0; i < n; i++) { const p = at + 3 + i * 64; if (p + 64 > b.length) break; const f = b[p + 63], multi = !!(f & 128); list.push({ colour: f & 15, multi, over: !!(f & 16), wide: false, tall: false, dots: Array.from({ length: 21 }, (_, y) => Array.from({ length: 24 }, (_, x) => { const v = b[p + y * 3 + (x >> 3)]; if (!multi) return v >> 7 - (x & 7) & 1; const q = v >> 6 - (x & 6) & 3; return q === 2 ? 1 : q === 1 ? 2 : q; })) }); }
  return sprites(list, b[at], b[at + 1], b[at + 2]);
}
