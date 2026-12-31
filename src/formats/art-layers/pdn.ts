import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { compose, type Layer } from './blend.ts';
import { gunzip } from './png.ts';

type Val = string | number | boolean | null | Obj | Arr | Ref | Uint8Array; interface Obj { '': string; [k: string]: Val } type Arr = Val[]; class Ref { id: number; constructor(id: number) { this.id = id; } }
/** Reads the .NET object graph a Paint.NET document is saved as. Only data comes out; nothing is ever run. */
function graph(r: Reader) {
  const objs = new Map<number, Val>(), shapes = new Map<number, { name: string; names: string[]; kinds: number[]; extra: number[] }>(); let root = 0, budget = 4e6;
  const str = () => r.text(r.varint()), prim = (t: number): Val => { switch (t) { case 1: return r.u8() !== 0; case 2: return r.u8(); case 3: { const b = r.u8(); r.skip(b < 0x80 ? 0 : b < 0xe0 ? 1 : 2); return b; } case 5: return str(); case 6: return r.f64(); case 7: return r.i16(); case 8: return r.i32(); case 9: return r.i64(); case 10: return r.i8(); case 11: return r.f32(); case 12: case 13: return r.i64(); case 14: return r.u16(); case 15: return r.u32(); case 16: return r.u64(); case 17: return null; case 18: return str(); default: throw new Error('unknown value'); } };
  const shape = (typed: boolean, lib: boolean) => { const id = r.i32(), name = str(), n = r.u32(); if (n > 5000) throw new Error('damaged'); const names = Array.from({ length: n }, str), kinds: number[] = [], extra: number[] = []; if (typed) { for (let i = 0; i < n; i++) kinds.push(r.u8()); for (const k of kinds) { extra.push(k === 0 || k === 7 ? r.u8() : 0); if (k === 3) str(); if (k === 4) { str(); r.u32(); } } } if (lib) r.u32(); const s = { name, names, kinds, extra }; shapes.set(id, s); return { id, s }; };
  const fill = (id: number, s: { name: string; names: string[]; kinds: number[]; extra: number[] }, d: number) => { const o: Obj = { '': s.name }; objs.set(id, o); s.names.forEach((n, i) => { o[n] = s.kinds[i] === 0 ? prim(s.extra[i]) : value(d + 1); }); return o; };
  const many = (n: number, d: number) => { const a: Arr = []; while (a.length < n) { const t = r.u8(); if (t === 13 || t === 14) { const k = t === 13 ? r.u8() : r.u32(); if (k > n) throw new Error('damaged'); for (let i = 0; i < k; i++) a.push(null); } else a.push(record(t, d + 1)); if (--budget < 0) throw new Error('damaged'); } return a; };
  const raw = (t: number, n: number): Val => t === 2 ? r.bytes(n) as Uint8Array : (() => { if (n > r.left) throw new Error('damaged'); return Array.from({ length: n }, () => prim(t)); })();
  function value(d: number): Val { return record(r.u8(), d); }
  function record(t: number, d: number): Val {
    if (d > 400 || --budget < 0) throw new Error('damaged'); switch (t) {
      case 1: { const id = r.i32(), s = shapes.get(r.i32()); if (!s) throw new Error('damaged'); return fill(id, s, d); }
      case 2: case 3: case 4: case 5: { const { id, s } = shape(t > 3, t === 3 || t === 5); return fill(id, s, d); }
      case 6: { const id = r.i32(), s = str(); objs.set(id, s); return s; }
      case 7: { const id = r.i32(), k = r.u8(), rank = r.u32(); if (rank > 8) throw new Error('damaged'); let n = 1; for (let i = 0; i < rank; i++) n *= r.u32(); if (k > 2) r.skip(4 * rank); const ty = r.u8(), ex = ty === 0 || ty === 7 ? r.u8() : 0; if (ty === 3) str(); if (ty === 4) { str(); r.u32(); } const v = ty === 0 ? raw(ex, n) : many(n, d); objs.set(id, v); return v; }
      case 8: return prim(r.u8()); case 9: return new Ref(r.i32()); case 10: return null; case 12: r.i32(); str(); return value(d + 1);
      case 15: { const id = r.i32(), n = r.u32(), v = raw(r.u8(), n); objs.set(id, v); return v; }
      case 16: case 17: { const id = r.i32(), v = many(r.u32(), d); objs.set(id, v); return v; }
      default: throw new Error(`unknown record ${t}`);
    }
  }
  if (r.u8() !== 0) throw new Error('no document inside'); root = r.i32(); r.skip(12);
  for (let t; (t = r.u8()) !== 11;) t === 12 ? (r.i32(), str()) : record(t, 0);
  const see = (v: Val | undefined): Val => { for (let i = 0; v instanceof Ref && i < 20; i++) v = objs.get(v.id) ?? null; return v ?? null; };
  /** Follows names; "a+width" and "a+Layer+width" both answer to "width". */
  const get = (v: Val, ...path: string[]): Val => { for (const p of path) { const o = see(v) as Obj | null; if (!o || typeof o !== 'object') return null; const k = p in o ? p : Object.keys(o).find(k => k.endsWith('+' + p)); v = k === undefined ? null : o[k]; } return see(v); };
  return { root: see(new Ref(root)), get };
}

const MODES = ['normal', 'multiply', 'add', 'colorburnpdn', 'colordodgepdn', 'reflect', 'glow', 'overlay', 'difference', 'negation', 'lighten', 'darken', 'screen', 'xor'], OPS: Record<string, string> = { Normal: 'normal', Multiply: 'multiply', Additive: 'add', ColorBurn: 'colorburnpdn', ColorDodge: 'colordodgepdn', Reflect: 'reflect', Glow: 'glow', Overlay: 'overlay', Difference: 'difference', Negation: 'negation', Lighten: 'lighten', Darken: 'darken', Screen: 'screen', Xor: 'xor' };

export function pdn(b: Bytes): Opened {
  let r = new Reader(b); if (r.str(4) !== 'PDN3') throw new Error('not a Paint.NET image'); const head = r.text(r.u24()), saved = /savedWithVersion="([\d.]+)"/.exec(head)?.[1]; if (b[r.pos] === 0 && b[r.pos + 1] === 1) r.skip(2); else if (b[r.pos] === 0x1f) r = new Reader(gunzip(b.subarray(r.pos))); else throw new Error('damaged');
  const { root, get } = graph(r), W = get(root, 'width') as number, H = get(root, 'height') as number, list = get(root, 'layers'), items = get(list, '_items') as Arr, n = Math.min(get(list, '_size') as number, items?.length ?? 0, 5000); if (!(W > 0 && H > 0) || !n) throw new Error('no layers');
  const src = r.b, layers: Layer[] = []; let short = false;
  for (let i = 0; i < n; i++) {
    const l = items[i], p = get(l, 'Layer+properties'), mem = get(l, 'surface', 'scan0'), stride = get(l, 'surface', 'stride') as number, w = get(l, 'surface', 'width') as number ?? W, h = get(l, 'surface', 'height') as number ?? H, len = (get(mem, 'length64') ?? get(mem, 'length')) as number, bpp = Math.floor(stride / w); if (!(len >= stride * h) || (bpp !== 4 && bpp !== 3)) throw new Error('a pixel kind not read here');
    const inline = get(mem, 'pointerData'), parts: ({ at: number; n: number } | undefined)[] = []; let size = len, zip = false; if (!(inline instanceof Uint8Array)) { try { zip = r.u8() === 0; size = r.u32(false); if (!size) throw new Error('damaged'); const count = Math.ceil(len / size); if (count > r.left / 8) throw new Error('damaged'); for (let c = 0; c < count; c++) { const k = r.u32(false), m = r.u32(false); parts[k] = { at: r.pos, n: m }; if (m > r.left) { short = true; r.seek(src.length); break; } r.skip(m); } } catch (e) { if (!i) throw e; short = true; } }
    const kept = new Map<number, Uint8Array>(), chunk = (k: number) => { let d = kept.get(k); if (!d) { const q = parts[k]; try { d = inline instanceof Uint8Array ? inline : !q ? new Uint8Array() : zip ? gunzip(src.subarray(q.at, q.at + q.n)) : src.subarray(q.at, q.at + q.n) as Uint8Array; } catch { short = true; d = new Uint8Array(); } if (kept.size > 3) kept.delete(kept.keys().next().value!); kept.set(k, d); } return d; };
    const op = get(l, 'BitmapLayer+properties', 'blendOp') as Obj | null, bm = get(p, 'blendMode', 'value__'), mode = typeof bm === 'number' ? MODES[bm] : OPS[/(\w+)BlendOp$/.exec(op?.[''] ?? '')?.[1] ?? ''];
    if (get(p, 'visible') === false) continue;
    layers.push({ x: 0, y: 0, w, h, opacity: (get(p, 'opacity') as number ?? 255) / 255, mode: mode ?? 'normal', rows: 64, band(y) {
      const px = new Uint8Array(w * 64 * 4), rows = Math.min(64, h - y * 64); let at = y * 64 * stride; const end = at + rows * stride, raw = new Uint8Array(rows * stride); for (let o = 0; at < end;) { const k = Math.floor(at / size), d = chunk(k), from = at - k * size, m = Math.min(size - from, end - at); raw.set(d.subarray(from, from + m), o); o += m; at += m; }
      for (let yy = 0; yy < rows; yy++) for (let x = 0, s = yy * stride, o = yy * w * 4; x < w; x++, s += bpp, o += 4) { px[o] = raw[s + 2]; px[o + 1] = raw[s + 1]; px[o + 2] = raw[s]; px[o + 3] = bpp === 4 ? raw[s + 3] : 255; } return px;
    } });
  }
  const rgba = compose(W, H, layers);
  return { view: { kind: 'image', w: W, h: H, rgba }, facts: { Dimensions: `${W} × ${H}`, Layers: n, 'Saved with': saved && `Paint.NET ${saved}`, 'Not shown': short ? 'damaged parts' : undefined } };
}
