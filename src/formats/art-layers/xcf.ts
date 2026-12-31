import { unzlibSync, gunzipSync } from 'fflate';
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { compose, toCurve, type Band, type Layer } from './blend.ts';
import { toSrgb } from './icc.ts';

// 0 to 22 are the modes from before 2.10: they mix as stored and never grow past what is below.
const OLD = ['normal', 'dissolve', 'behind', 'multiply', 'screen', 'softgimp', 'difference', 'add', 'subtract', 'darken', 'lighten', 'hsvhue', 'hsvsaturation', 'hslcolor', 'hsvvalue', 'divide', 'dodge', 'burn', 'hardlight', 'softgimp', 'grainextract', 'grainmerge', ''];
const NEW = ['overlay', 'lchhue', 'lchchroma', 'lchcolor', 'lchlightness', 'normal', 'behind', 'multiply', 'screen', 'difference', 'add', 'subtract', 'darken', 'lighten', 'hsvhue', 'hsvsaturation', 'hslcolor', 'hsvvalue', 'divide', 'dodge', 'burn', 'hardlight', 'softlight', 'grainextract', 'grainmerge', 'vividlight', 'pinlight', 'linearlight', 'hardmix', 'exclusion', 'linearburn', 'darkercolor', 'lightercolor', 'luminance', '', 'erase', 'merge', 'split', 'through'];
const KEEP = ['both', 'both', 'below', 'layer', 'meet'] as const;
type Kind = { size: number; float: boolean; linear: boolean };
function kindOf(version: number, p: number): Kind {
  if (version < 4) return { size: 1, float: false, linear: false }; if (version === 4) return [{ size: 1, float: false, linear: false }, { size: 2, float: false, linear: false }, { size: 4, float: false, linear: true }, { size: 2, float: true, linear: true }, { size: 4, float: true, linear: true }][p] ?? { size: 1, float: false, linear: false };
  if (version < 7 && p >= 400) p += 100; const h = Math.floor(p / 100); return { size: h === 1 ? 1 : h === 2 || h === 5 ? 2 : h === 7 ? 8 : 4, float: h >= 5, linear: p % 100 === 0 };
}

export function xcf(b: Bytes): Opened {
  if (b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b as Uint8Array<ArrayBuffer>);
  const r = new Reader(b, false); if (r.str(9) !== 'gimp xcf ') throw new Error('not a GIMP image'); const tag = r.text(5), version = tag === 'file' ? 0 : parseInt(tag.slice(1)); if (!(version >= 0 && version < 100)) throw new Error('a CinePaint file');
  const W = r.u32(), H = r.u32(), base = r.u32(), kind = kindOf(version, version >= 4 ? r.u32() : 0), ptr = () => version >= 11 ? r.u64() : r.u32(); if (!W || !H || W * H > 2.2e8 || base > 2) throw new Error('bad size');
  let pack = 0, map: Bytes = new Uint8Array(), icc: Bytes | undefined, missing = false; const str = () => { const n = r.u32(); return n ? r.text(n) : ''; };
  const props = (on: (id: number, n: number) => void) => { for (let k = 0; k < 4096; k++) { const id = r.u32(), n = r.u32(); if (!id) return; let at = r.pos + n; if (id === 1) { map = r.seek(r.pos + 4).bytes(Math.min(256 * 3, r.v.getUint32(r.pos - 4) * 3)); at = r.pos; } else on(id, n); r.seek(at); } };
  props((id, n) => { if (id === 17) pack = r.u8(); if (id === 21) { const e = r.pos + n; while (r.pos + 12 <= e) { const name = str(); r.u32(); const d = r.bytes(r.u32()); if (name === 'icc-profile') icc = d; } } });
  const at: number[] = []; for (let p; (p = ptr()) && at.length < 20000;) at.push(p);
  if (!at.length) throw new Error('no layers');

  /** Pixels of a layer or mask, one row of 64 pixel tiles at a time. */
  const pixels = (p: number, w: number, h: number, colour: number, alpha: boolean): Band => {
    r.seek(p); if (r.u32() !== w || r.u32() !== h) throw new Error('sizes disagree'); const bpp = r.u32(); r.seek(ptr() + 8);
    const n = (colour === 0 ? 3 : 1) + +alpha, S = colour === 2 ? 1 : kind.size, cols = Math.ceil(w / 64), out = colour < 0 ? 1 : 4, tiles = r.pos, ps = version >= 11 ? 8 : 4; if (bpp !== n * S) throw new Error('pixel size disagrees');
    const swap = version < 12 && S > 1, gamma = kind.linear && colour >= 0;
    const read = (d: Uint8Array, v: DataView, i: number, a: boolean) => { let x: number; if (S === 1) { x = d[i]; if (!gamma || a) return x; x /= 255; } else x = kind.float ? (S === 2 ? new Reader(d, swap, i).f16() : S === 4 ? v.getFloat32(i, swap) : v.getFloat64(i, swap)) : S === 2 ? v.getUint16(i, swap) / 65535 : v.getUint32(i, swap) / 4294967295; if (gamma && !a) x = toCurve(Math.max(0, x)); return x > 0 ? x < 1 ? Math.round(x * 255) : 255 : 0; };
    return { rows: 64, band(i) {
      const th = Math.min(64, h - i * 64), px = new Uint8Array(w * 64 * out);
      for (let c = 0; c < cols; c++) {
        const tw = Math.min(64, w - c * 64), N = tw * th, len = N * bpp; let t: Uint8Array = new Uint8Array(len);
        try {
          const q = r.seek(tiles + (i * cols + c) * ps) && ptr(); if (!q || q >= b.length) { missing ||= q > 0; continue; }
          if (pack === 0) t = r.seek(q).bytes(len) as Uint8Array; else if (pack === 1) for (let k = 0, s = q; k < bpp; k++) { let o = k; const e = N * bpp; while (o < e) { let m = b[s++]; if (m === undefined) throw 0; if (m < 128) { m = m === 127 ? b[s++] << 8 | b[s++] : m + 1; const x = b[s++]; for (; m > 0 && o < e; m--, o += bpp) t[o] = x; } else { m = m === 128 ? b[s++] << 8 | b[s++] : 256 - m; for (; m > 0 && o < e; m--, o += bpp) t[o] = b[s++]; } } }
          else t = unzlibSync(b.subarray(q, q + len * 2 + 1024) as Uint8Array<ArrayBuffer>, { out: new Uint8Array(len) });
        } catch { missing = true; }
        const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
        if (S === 1 && !gamma && colour === 0) { for (let y = 0, s = 0; y < th; y++) for (let x = 0, o = (y * w + c * 64) * 4; x < tw; x++, s += bpp, o += 4) { px[o] = t[s]; px[o + 1] = t[s + 1]; px[o + 2] = t[s + 2]; px[o + 3] = alpha ? t[s + 3] : 255; } continue; }
        for (let y = 0, s = 0; y < th; y++) for (let x = 0, o = (y * w + c * 64) * out; x < tw; x++, s += bpp, o += out) {
          if (colour < 0) { px[o] = read(t, v, s, true); continue; }
          if (colour === 2) { const k = t[s] * 3; px[o] = map[k] ?? 0; px[o + 1] = map[k + 1] ?? 0; px[o + 2] = map[k + 2] ?? 0; } else if (colour === 1) px[o] = px[o + 1] = px[o + 2] = read(t, v, s, false); else { px[o] = read(t, v, s, false); px[o + 1] = read(t, v, s + S, false); px[o + 2] = read(t, v, s + 2 * S, false); }
          px[o + 3] = !alpha ? 255 : colour === 2 ? (t[s + 1] > 127 ? 255 : 0) : read(t, v, s + (n - 1) * S, true);
        }
      }
      return px;
    } };
  };

  type Node = Layer & { shown: boolean; group: boolean }; const root: Node[] = [], groups: Node[][] = [root]; let effects = 0, odd = 0, lost = 0;
  for (const p of at) try {
    r.seek(p); const w = r.u32(), h = r.u32(), type = r.u32(); str(); let shown = true, opacity = 1, mode = 0, keep = 0, blend = 0, mix = 0, x = 0, y = 0, useMask = true, group = false, depth = 1;
    props((id, n) => { if (id === 6) opacity = r.u32() / 255; else if (id === 33) opacity = r.f32(); else if (id === 7) mode = r.u32(); else if (id === 8) shown = r.u32() !== 0; else if (id === 11) useMask = r.u32() !== 0; else if (id === 15) { x = r.i32(); y = r.i32(); } else if (id === 29) group = true; else if (id === 30) depth = Math.min(64, Math.max(1, n / 4 | 0)); else if (id === 35) keep = Math.abs(r.i32()); else if (id === 36) mix = Math.abs(r.i32()); else if (id === 37) blend = Math.abs(r.i32()); });
    const hp = ptr(), mp = ptr(); if (version >= 20 && shown) for (let e; (e = ptr()) && effects < 999;) effects++;
    const old = mode < 23, name = (old ? OLD[mode] : NEW[mode - 23]) ?? 'normal', plain = name === 'normal' || name === 'dissolve' || name === 'behind' || name === 'merge' || name === 'split'; if (!name) { if (shown) odd++; }
    const l: Node = { x, y, w, h, opacity: Math.min(1, Math.max(0, opacity)), mode: name, shown: shown && !!name, group, through: name === 'through', keep: old ? (plain ? 'both' : 'old') : keep ? KEEP[keep] ?? 'both' : plain ? 'both' : 'below', linearMix: !old && mix === 1 || mode === 28 && !mix, linearBlend: !old && blend === 1 };
    if (l.shown) { if (group) l.kids = []; else if (w && h && w * h < 4e9) Object.assign(l, pixels(hp, w, h, type >> 1, (type & 1) === 1)); if (mp && useMask) { r.seek(mp + 8); str(); props(() => {}); l.masks = [{ x, y, w, h, ...pixels(ptr(), w, h, -1, false) }]; } }
    const home = groups[Math.min(depth, groups.length) - 1]; home.push(l); groups.length = Math.min(depth, groups.length); if (group) groups.push((l.kids ??= []) as Node[]);
  } catch { missing = true; lost++; }
  if (lost && lost === at.length) throw new Error('damaged');
  const tidy = (ls: Node[], own: boolean): Layer[] => { const v = ls.filter(l => l.shown).reverse(); if (own && v[0] && v[0].mode !== 'dissolve' && v[0].mode !== 'through') { v[0].mode = 'normal'; v[0].keep = 'both'; } for (const l of v) if (l.group) l.kids = tidy(l.kids as Node[], !l.through); return v; };
  const rgba = compose(W, H, tidy(root, true)); toSrgb(rgba, icc, kind.linear);
  return { view: { kind: 'image', w: W, h: H, rgba }, facts: { Dimensions: `${W} × ${H}`, Layers: at.length, Colour: base === 2 ? 'Indexed' : base === 1 ? 'Greyscale' : undefined, Depth: kind.size > 1 ? `${kind.size * 8} bit${kind.float ? ' float' : ''}` : undefined, 'Not shown': [effects && 'live filters', odd && 'a colour erase layer', missing && 'damaged parts'].filter(Boolean).join(', ') || undefined } };
}
