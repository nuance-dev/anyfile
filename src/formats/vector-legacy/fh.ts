// FreeHand 3 to MX. A dictionary of kinds, a list saying which kind each record is, and the records end to end without lengths, so every kind has to be known to get past it. Sizes as libfreehand documents them.
import type { Bytes, Page } from '../../core/types.ts';
import { Reader, inflate } from '../../core/bytes.ts';
import { at, cmyk, hex, ID, inv, mul, Pen } from './pen.ts';
import type { M, Path, Pix, Stop, Style } from './pen.ts';
import { decode } from './letters.ts';
import { flow, write } from './words.ts';
import type { Para, Run } from './words.ts';

type Val = number | string | null | number[] | number[][] | Bytes | M | Map<number, number>;
type Rec = { is: string } & Record<string, Val>;
/** A number skips bytes. i is a record, u, l and b are whole numbers, c is 16.16. A leading + means only after version 3. */
const PLAIN: Record<string, string> = {
  AttributeHolder: 'parent:i attr:i', BasicFill: 'color:i 4', BasicLine: 'color:i dash:i from:i to:i miter:c width:c 4', BendFilter: '10', BlendObject: 'a:i b:i 8 c:i 16', Brush: 'a:i b:i', BrushStroke: 'a:i b:i c:i', CalligraphicStroke: 'a:i 12 b:i', CharacterFill: '',
  ClipGroup: 'look:i up:i +4 4 list:i m:i', Group: 'look:i up:i +4 4 list:i m:i', Collector: '4', CompositePath: 'look:i up:i +4 4 list:i', ConeFill: 'c1:i c2:i x:c y:c 8 many:i 14', ContentFill: '', DateTime: '14', DuetFilter: '14', Element: '4', ElemList: '4', EPSImport: '38', ExpandFilter: '14', FHDocHeader: '4', Figure: '4',
  FilterAttributeHolder: 'parent:i filter:i look:i', FWBevelFilter: 'a:i 28', FWBlurFilter: '12', FWFeatherFilter: '8', FWGlowFilter: 'color:i 3 inner:b width:c 2 alpha:u soft:c far:c', FWShadowFilter: 'color:i 2 knock:b outer:b far:c 2 alpha:u soft:c 2 angle:u', FWSharpenFilter: '16', GradientMaskFilter: 'a:i', Halftone: 'a:i 8', ImageFill: '6', Import: '34',
  Layer: 'look:i +4 6 list:i up:i seen:u 2', LensFill: 'color:i 6 value:c 27 mode:b', LinearFill: 'c1:i c2:i angle:c 8 many:i 16', MasterPageDocMan: '4', MasterPageElement: '14', MasterPageLayerElement: '14', MasterPageSymbolClass: '12', MpObject: '4', NewBlend: 'look:i up:i 8 a:i b:i c:i 26', NewContourFill: 'c1:i c2:i x:c y:c 8 many:i 14', NewRadialFill: 'c1:i c2:i x:c y:c 8 many:i 23',
  OpacityFilter: 'color:i alpha:u', PantoneColor: 'name:i 2 rgb:r 28', PathText: 'list:i layer:i 2 size:u 4 text:i shape:i', PathTextLineInfo: '46', PerspectiveEnvelope: '177', Procedure: '4', PSFill: 'color:i code:i', PSLine: 'color:i code:i width:c', RadialFill: 'c1:i c2:i x:c y:c 4', RadialFillX: 'c1:i c2:i x:c y:c 8 many:i', RaggedFilter: '16', SketchFilter: '11', SpotColor: 'name:i 2 rgb:r 16',
  SymbolClass: 'name:i group:i date:i lib:i list:i', TaperedFill: 'c1:i c2:i angle:c 4', TaperedFillX: 'c1:i c2:i angle:c 8 many:i', TileFill: 'm:i group:i 8 sx:c sy:c x:c y:c angle:c', TransformFilter: '39',
};
export async function fh(b: Bytes): Promise<Page[]> {
  let s = -1, v = 0; for (let i = 0; i + 12 < b.length && i < 65536; i++) { if (b[i] === 0x41 && b[i + 1] === 0x47 && b[i + 2] === 0x44 && b[i + 3] >= 0x30 && b[i + 3] < 0x3a) { s = i; v = b[i + 3] - 0x30 + 5; break; } if (b[i] === 0x46 && b[i + 1] === 0x48 && b[i + 2] === 0x33) { s = i; v = 3; break; } }
  if (s < 0) throw new Error(/^(FHD|acf)/.test(String.fromCharCode(...b.subarray(0, 3))) ? 'FreeHand 1 and 2 are not read' : 'not a FreeHand drawing');
  const r = new Reader(b, false, s + 8), n = r.u32(); if (n < 12 || s + n > b.length) throw new Error('cut short'); const data = v >= 9 ? await inflate(b.subarray(s + 12, s + n), 'deflate', 3e8) : b.subarray(s + 12, s + n); r.seek(s + n);
  const names = new Map<number, string>(), str = () => { let t = ''; for (let c; (c = r.u8());) t += String.fromCharCode(c); return t; }; let k = r.u16(); r.skip(2); while (k--) { const id = r.u16(); if (v <= 8) r.skip(2); names.set(id, str()); if (v <= 8) { str(); str(); } }
  const count = Math.min(r.u32(), r.left >> 1), kinds: string[] = ['']; for (let i = 0; i < count; i++) kinds.push(names.get(r.u16()) ?? ''); return new Doc(new Reader(data, false), kinds, v).pages();
}

class Doc {
  r: Reader; v: number; all: (Rec | undefined)[] = [undefined]; sheets: [number, number, number, number][] = []; key: Record<string, number> = {}; layers = 0; tail: [number, number] = [0, 0]; err: unknown;
  constructor(r: Reader, kinds: string[], v: number) {
    this.r = r; this.v = v; for (let i = 1; i < kinds.length && r.left > 0; i++) { try { const q = kinds[i] ? this.one(kinds[i]) : undefined; if (q) { q.is ??= kinds[i]; if (kinds[i] === 'MName') this.key[q.text as string] ??= i; } this.all[i] = q; } catch (e) { this.err = e; break; } }
    try { const p = r.pos; this.id(); r.seek(p + 0x1a); this.tail = [this.co(), this.co()]; } catch { /* The page is then as big as what is on it. */ }
  }
  id() { const n = this.r.u16(); return n === 0xffff ? 0x1ff00 - this.r.u16() : n; }
  co() { return this.r.i32() / 65536; }
  rgb() { const r = this.r; return [r.u16(), r.u16(), r.u16()]; }
  words(n: number) { if (n * 2 > this.r.left) throw new Error('text length'); let t = ''; for (let i = 0; i < n; i++) t += String.fromCharCode(this.r.u16()); return t; }
  ids(n: number) { if (n * 2 > this.r.left) throw new Error('list length'); const o: number[] = []; for (let i = 0; i < n; i++) o.push(this.id()); return o; }
  props(n: number) { const m = new Map<number, number>(); if (n * 4 > this.r.left) throw new Error('list length'); for (let i = 0; i < n; i++) { const k = this.id(), v = this.id(); if (k && v) m.set(k, v); } return m; }
  /** Only the numbers that differ from doing nothing are there. */
  small(): M { const r = this.r, a = r.u8(), b = r.u8(), m: M = [1, 0, 0, 1, 0, 0]; if (a & 4) return m; if (!(a & 16)) m[0] = this.co(); if (b & 64) m[1] = this.co(); if (b & 32) m[2] = this.co(); if (!(a & 32)) m[3] = this.co(); if (a & 1) m[4] = this.co(); if (a & 2) m[5] = this.co(); return m; }
  points(n: number) { if (n * 27 > this.r.left) throw new Error('points'); const o: number[][] = []; for (let i = 0; i < n; i++) { this.r.skip(3); o.push([this.co(), this.co(), this.co(), this.co(), this.co(), this.co()]); } return o; }
  /** Keys with a kind: 2 in the upper half means a record. */
  keyed(n: number): Map<number, number> { const m = new Map<number, number>(), r = this.r; if (n * 6 > r.left) throw new Error('list length'); for (let i = 0; i < n; i++) { const kind = r.u16(), k = r.u16(); m.set(k, kind === 2 ? this.id() : r.i32()); } return m; }
  one(is: string): Rec {
    const r = this.r, v = this.v, plain = PLAIN[is], o: Rec = { is }; if (plain !== undefined) { for (const t of plain.split(' ')) { if (!t) continue; if (t[0] === '+') { if (v > 3) r.skip(+t.slice(1)); continue; } const c = t.indexOf(':'); if (c < 0) { r.skip(+t); continue; } const k = t.slice(0, c); switch (t[c + 1]) { case 'i': o[k] = this.id(); break; case 'u': o[k] = r.u16(); break; case 'b': o[k] = r.u8(); break; case 'c': o[k] = this.co(); break; default: o[k] = this.rgb(); } } return o; }
    switch (is) {
      case 'AGDFont': { r.skip(4); const n = r.u16(); r.skip(2); o.keys = this.keyed(n); break; }
      case 'AGDSelection': r.skip(4 + r.u16() * 4 + 2); break;
      case 'ArrowPath': { if (v > 8) r.skip(20); const n = r.u16(); if (v <= 8) r.skip(20); if (v > 3) r.skip(4); r.skip(4); o.p = this.points(n); break; }
      case 'Block': { const n = v === 10 ? 21 : v < 8 ? 11 : 12; if (v === 10) r.u16(); for (let i = 0; i < n; i++) { const q = this.id(); if (v === 10 ? i === 4 : i === 5) this.layers = q; } if (v === 10) { r.skip(1); this.ids(2); } else if (v === 8) r.skip(14); else if (v < 8) { r.skip(10); this.ids(3); } else { r.skip(14); this.ids(3); r.skip(1); this.ids(v < 10 ? 1 : 4); } break; }
      case 'BrushTip': this.id(); r.skip(v === 11 ? 64 : 60); break;
      case 'BrushList': case 'List': case 'MList': { const room = r.u16(), n = r.u16(); r.skip(6); o.type = r.u16(); o.list = this.ids(n); if (v < 9) r.skip(Math.max(0, 2 * (room - n))); break; }
      case 'Color6': { const k = r.u16(); this.id(); o.rgb = this.rgb(); r.skip(4); this.id(); r.skip((k === 4 ? 16 : k === 7 ? 28 : k === 9 ? 36 : 12) - (v < 10 ? 2 : 0)); break; }
      case 'ConnectorLine': r.skip(20); r.skip(46 + r.u16() * 27); break;
      case 'ContourFill': if (v > 9) { o.c1 = this.id(); o.c2 = this.id(); o.x = this.co(); o.y = this.co(); r.skip(8); o.many = this.id(); r.skip(2); } else { for (;;) { const n = r.u16(), s = r.u16(); r.skip(6 + s * 2); if (!n) break; } } break;
      case 'CustomProc': { const n = r.u16(); this.id(); r.skip(4); const c: number[] = [], w: number[] = []; for (let i = 0; i < n; i++) { const t = r.u8(); if (t === 0) { r.skip(7); c.push(this.id()); } else if (t > 1 && t < 5) { r.skip(3); const z = this.co(); if (t === 2) w.push(z); r.skip(2); } else r.skip(9); } o.color = c[0] ?? 0; o.width = w[0] ?? 0; break; }
      case 'DataList': { const n = r.u16(); r.skip(8); o.list = this.ids(n); break; }
      case 'Data': { const s = r.u16(), n = r.u32(); o.data = r.bytes(Math.min(n, r.left)); r.skip(Math.max(0, s * 4 - n)); break; }
      case 'DisplayText': this.old(o); break;
      case 'ElemPropLst': case 'StylePropLst': { if (v > 8) r.skip(2); const n = r.u16(); r.skip(v <= 8 ? 4 : 2); o.parent = this.id(); this.id(); o.keys = this.props(n); break; }
      case 'Envelope': { r.skip(2); this.ids(2); r.skip(14); const n = r.u16(); this.id(); r.skip(19); r.skip(4 * r.u16() + 27 * n); break; }
      case 'Extrusion': { const p = r.pos; r.skip(96); const a = r.u8(), c = r.u8(); r.seek(p); this.ids(2); r.skip(94 + extra(a, c)); break; }
      case 'FileDescriptor': this.ids(2); r.skip(5); r.skip(r.u16()); break;
      case 'GraphicStyle': { r.skip(2); const n = r.u16(); r.skip(2); o.parent = this.id(); o.attr = this.id(); o.keys = this.props(n); break; }
      case 'Guides': { const n = r.u16(); this.ids(2); if (v > 3) r.skip(4); r.skip(12 + n * 8); break; }
      case 'ImageImport': case 'SwfImport': { const swf = is === 'SwfImport'; o.look = this.id(); this.id(); r.skip(v > 3 ? 8 : 4); if (v > 8 || swf) this.id(); o.data = this.id(); this.id(); o.m = this.id(); o.box = [this.co(), this.co(), this.co(), this.co()]; if (swf) { r.skip(7); break; } r.skip(18); if (v > 8) while (r.u8()); if (v > 10) r.skip(2); break; }
      case 'LinePat': { const n = r.u16(); if (!n && v === 8) { r.skip(26); break; } r.skip(8); const d: number[] = []; for (let i = 0; i < n; i++) d.push(this.co()); o.dash = d; break; }
      case 'LineTable': { const a = r.u16(), c = r.u16(); for (let i = v < 10 ? a : c; i > 0; i--) { r.skip(48); this.id(); } break; }
      case 'MasterPageLayerInstance': case 'MasterPageSymbolInstance': r.skip(14); this.small(); r.skip(2); break;
      case 'MDict': { r.skip(2); const n = r.u16(); r.skip(2); this.ids(n * 2); break; }
      case 'MName': case 'MString': { const p = r.pos, s = r.u16(), n = r.u16(), d = r.bytes(Math.min(n, r.left)), z = d.indexOf(0); o.text = decode(z < 0 ? d : d.subarray(0, z), 77); r.seek(p + (s + 1) * 4); break; }
      case 'UString': { const p = r.pos, s = r.u16(), n = r.u16(); o.text = this.words(n).replace(/\0.*/s, ''); r.seek(p + (s + 1) * 4); break; }
      case 'MQuickDict': r.skip(3 + r.u16() * 4 + 2); break;
      case 'MultiBlend': { const n = r.u16(); this.id(); r.skip(8); this.ids(3); r.skip(32 + n * 6); break; }
      case 'MultiColorList': { const n = r.u16(); r.skip(2); const s: number[][] = []; for (let i = 0; i < n; i++) { const c = this.id(); s.push([c, this.co()]); r.skip(4); } o.stops = s; break; }
      case 'Oval': o.look = this.id(); this.id(); if (v > 3) r.skip(4); r.skip(8); o.m = this.id(); o.box = [this.co(), this.co(), this.co(), this.co()]; o.arc = v > 10 ? [this.co(), this.co(), r.u8()] : null; if (v > 10) r.skip(1); break;
      case 'Paragraph': { r.skip(2); const n = r.u16(); r.skip(2); o.style = this.id(); o.text = this.id(); const c: number[][] = []; for (let i = 0; i < n; i++) { const a = r.u16(); c.push([a, this.id()]); r.skip(20); } o.runs = c; break; }
      case 'Path': { const s = r.u16(); o.look = this.id(); this.id(); if (v > 3) r.skip(4); r.skip(9); o.flag = r.u8(); const n = r.u16(); o.p = this.points(n); if (v <= 8) r.skip(Math.max(0, s - n) * 27); break; }
      case 'PatternFill': o.color = this.id(); o.bits = [...r.bytes(8)]; break;
      case 'PatternLine': { o.color = this.id(); let n = 0; for (let i = 0; i < 8; i++) for (let c = r.u8(); c; c >>= 1) n += c & 1; o.tint = n / 64; r.skip(4); o.width = this.co(); r.skip(4); break; }
      case 'PerspectiveGrid': while (r.u8()); r.skip(58); break;
      case 'PolygonFigure': o.look = this.id(); this.id(); r.skip(12); o.m = this.id(); o.n = r.u16(); o.flag = r.u8() ? 2 : 0; o.box = [this.co(), this.co(), this.co(), this.co(), this.co(), this.co()]; r.skip(8); break;
      case 'ProcessColor': { this.id(); r.skip(2); const c = this.rgb(); r.skip(4); const k = [r.u16(), r.u16(), r.u16(), r.u16()].map(x => x / 65535); if (c.some(x => x)) o.rgb = c; else o.ink = k; break; }
      case 'PropLst': { const s = r.u16(), n = r.u16(); r.skip(4); o.keys = this.props(n); if (v < 9) r.skip(Math.max(0, s - n) * 4); break; }
      case 'Rectangle': { o.look = this.id(); this.id(); if (v > 3) r.skip(4); r.skip(8); o.m = this.id(); o.box = [this.co(), this.co(), this.co(), this.co()]; const c = [this.co(), this.co()]; if (v >= 11) { for (let i = 0; i < 6; i++) c.push(this.co()); r.skip(9); } o.round = c; break; }
      case 'SpotColor6': { const n = r.u16(); this.id(); o.rgb = this.rgb(); r.skip((v < 10 ? 16 : 18) + n * 4); break; }
      case 'SymbolInstance': o.look = this.id(); this.id(); r.skip(8); o.symbol = this.id(); o.at = this.small(); break;
      case 'SymbolLibrary': { r.skip(2); const n = r.u16() + 3; r.skip(8); this.ids(n); break; }
      case 'TabTable': { const s = r.u16(); r.skip(2 + 6 * s); break; }
      case 'TEffect': { r.skip(4); const n = r.u16(); r.skip(2); o.keys = this.keyed(n); break; }
      case 'TextBlok': { const s = r.u16(), n = r.u16(); o.text = this.words(n); r.skip(Math.max(0, s * 4 - n * 2)); break; }
      case 'TextEffs': { const n = r.u16(); this.id(); o.name = this.id(); r.skip(n ? 18 : 16); let k = 0; for (let i = 0; i < n; i++) { r.u16(); if (r.u16() === 7) { r.skip(6); const c = this.id(); if (r.u32()) r.skip(-4); if (!k++) o.color = c; } else r.skip(12); } break; }
      case 'TextObject': case 'TextColumn': case 'TextInPath': case 'TFOnPath': { r.skip(4); const n = r.u16(); r.skip(2); o.look = this.id(); this.id(); r.skip(8); o.m = this.id(); o.text = this.id(); this.id(); o.keys = this.keyed(n); o.is = 'TextObject'; break; }
      case 'TintColor': { this.id(); r.skip(2); const c = this.rgb(); r.skip(4); const base = this.id(), t = r.u16(); r.skip(2); if (c.some(x => x)) o.rgb = c; else { o.base = base; o.tint = t / 65536; } break; }
      case 'TintColor6': r.skip(2); this.id(); o.rgb = this.rgb(); r.skip(v < 10 ? 26 : 28); break;
      case 'TString': { const s = r.u16(), n = r.u16(); r.skip(16); o.list = this.ids(n); if (v < 9) r.skip(Math.max(0, s - n) * 2); break; }
      case 'VDict': { r.skip(4); const n = r.u16(); r.skip(2); this.keyed(n); break; }
      case 'VMpObj': { r.skip(4); const n = r.u16(); r.skip(2); const k = o.keys = this.keyed(n), g = (a: number, c = a) => (k.get(a) ?? k.get(c) ?? 0) / 65536, w = g(0x1c34), h = g(0x1c3c); if (w > 1 && h > 1 && w < 2e4 && h < 2e4) { const x = g(0x1c24, 0x1c7c), y = g(0x1c2c, 0x1c84); this.sheets.push([x, y, x + w, y + h]); } break; }
      case 'Xform': if (v < 9) { r.skip(2); o.at = [this.co(), this.co(), this.co(), this.co(), this.co(), this.co()]; r.skip(26); } else { o.at = this.small(); const a = r.u8(), c = r.u8(); r.skip(extra(a, c)); } break;
      default: throw new Error(`unknown kind ${is}`);
    }
    return o;
  }
  /** Version 3 keeps its letters, fonts and lines together in one record. */
  old(o: Rec) {
    const r = this.r; r.skip(2); o.look = this.id(); this.id(); r.skip(4); o.m = this.id(); r.skip(16); const R = this.co(), B = this.co(), L = this.co(), T = this.co(); o.box = [L, B, R, T]; r.skip(32); const n = r.u16(); o.align = r.u8(); r.skip(1); const marks: number[][] = []; let e = 0;
    let s = [0, 0, 12, 0, 0, 0, 0, 0, 1, 0]; do { e = r.u16(); const f = r.u16(), g = (b: number, i: number, k: () => number) => { if (f & b) { const v = k(); if (i >= 0) s[i] = v; } }, C = () => this.co(), I = () => this.id(); s = [...s]; g(1, -1, C); g(2, -1, C); g(4, 1, I); g(8, 2, C); g(16, 3, C); g(32, 4, () => r.u32()); g(64, 5, I); g(128, 6, I); g(256, 7, C); g(512, -1, C); g(1024, 8, C); g(2048, 9, C); s[0] = e; marks.push(s); } while (e < n && r.left > 4 && marks.length < 65536);
    do { e = r.u16(); r.skip(28); } while (e < n && r.left > 30); o.marks = marks; o.text = decode(r.bytes(Math.min(n + 1, r.left)), 77);
  }

  get(id: Val | undefined, ...is: string[]) { const q = typeof id === 'number' && id > 0 ? this.all[id] : undefined; return q && (!is.length || is.includes(q.is)) ? q : undefined; }
  list(id: Val | undefined): number[] { return (this.get(id)?.list as number[] | undefined) ?? []; }
  color(id: Val | undefined, tint = 1, deep = 0): string | null { const q = this.get(id); if (!q || deep > 8) return null; let c = q.rgb ? hex(...(q.rgb as number[]).map(x => x / 257) as [number, number, number]) : null; if (q.ink) { const k = q.ink as number[]; c = cmyk(k[1], k[2], k[3], k[0]); } if (q.base) { c = this.color(q.base, 1, deep + 1); tint *= q.tint as number; } if (!c || tint >= 1) return c; const n = parseInt(c.slice(1), 16), f = (v: number) => v * tint + 255 * (1 - tint); return hex(f(n >> 16), f(n >> 8 & 255), f(n & 255)); }
  text(id: Val | undefined) { return this.get(id, 'MName', 'MString', 'UString')?.text as string | undefined; }
  /** What a style, and the styles it comes from, says of filling and lines. */
  style(id: Val | undefined, o: { fill?: Rec; line?: Rec; inside?: number; filters: Rec[] } = { filters: [] }, deep = 0) {
    const q = this.get(id); if (!q || deep > 30) return o; if (q.parent) this.style(q.parent, o, deep + 1); const k = q.keys as Map<number, number> | undefined, put = (n: number | undefined) => { const t = this.get(n); if (!t) return; if (/Line$|^(Brush|Calligraphic)Stroke$/.test(t.is) && t.is !== 'LineTable') o.line = t; else if (/Fill/.test(t.is)) o.fill = t; };
    if (k) { const c = this.key.contents, f = this.get(k.get(this.key.fill)), l = this.get(k.get(this.key.stroke)); if (f) o.fill = f; if (l) o.line = l; if (c && k.has(c)) o.inside = k.get(c); }
    const value = (n: number, d = 0): number => { const a = this.get(n, 'AttributeHolder'); return !a || d > 30 ? 0 : (a.attr as number) || value(a.parent as number, d + 1); };
    if (q.attr) for (const n of this.list(q.attr)) { const h = this.get(n, 'FilterAttributeHolder'); if (h) { if (h.look) this.style(h.look, o, deep + 1); const f = this.get(h.filter); if (f) o.filters.push(f); continue; } const a = value(n), t = this.get(a); if (t?.is === 'CustomProc') o.fill = t; else put(a); } return o;
  }

  pics = new Map<Rec, Pix>();
  /** The parts of a picture, joined. TIFF, which FreeHand liked best, has to be turned into dots first. */
  async photos() {
    for (const q of this.all) if (q && q.is === 'ImageImport') {
      const parts = this.list(q.data).map(i => this.get(i, 'Data')?.data as Bytes | undefined).filter(x => !!x); let n = 0; for (const p of parts) n += p.length; if (!n || n > 3e8) continue; const d = new Uint8Array(n), [, , w, h] = q.box as number[]; n = 0; for (const p of parts) { d.set(p, n); n += p.length; }
      const t = d[0] === 0x89 && d[1] === 0x50 ? 'image/png' : d[0] === 255 && d[1] === 0xd8 ? 'image/jpeg' : d[0] === 0x47 && d[1] === 0x49 ? 'image/gif' : d[0] === 0x42 && d[1] === 0x4d ? 'image/bmp' : ''; if (t) this.pics.set(q, { w: Math.max(1, Math.round(Math.abs(w))), h: Math.max(1, Math.round(Math.abs(h))), blob: { type: t, data: d } });
      else if (d[0] === d[1] && (d[0] === 0x49 || d[0] === 0x4d)) try { const { readDirs, render } = await import('../image-film/tiff.ts'), f = readDirs(d, 1), s = render(f, f.dirs[0]); this.pics.set(q, { w: s.w, h: s.h, rgba: s.rgba }); } catch (e) { this.err ??= e; }
    }
  }
  async pages(): Promise<Page[]> {
    await this.photos();
    const pen = new Pen(), out: Page[] = [], draw = new Draw(this, pen, [1, 0, 0, -1, 0, 0]); for (const l of this.list(this.layers)) { const q = this.get(l, 'Layer'); if (q && q.seen === 3) draw.list(this.list(q.list)); }
    if (!pen.any) throw this.err ?? new Error('nothing drawn'); const seen = new Set<string>(), all = this.sheets.filter(s => !seen.has(s + '') && seen.add(s + '')).map(([a, b, c, d]): [number, number, number, number] => [a, -d, c, -b]); if (!all.length && this.tail[0] > 1 && this.tail[1] > 1 && this.tail[0] < 2e4 && this.tail[1] < 2e4) all.push([0, -this.tail[1], this.tail[0], 0]);
    const on = all.filter(s => pen.x1 > s[0] && pen.x0 < s[2] && pen.y1 > s[1] && pen.y0 < s[3]); if (on.length <= 1) { const s = on[0], w = pen.x1 - pen.x0, h = pen.y1 - pen.y0, in_ = s && (Math.min(pen.x1, s[2]) - Math.max(pen.x0, s[0])) * (Math.min(pen.y1, s[3]) - Math.max(pen.y0, s[1])) > .4 * w * h; return [await pen.page(in_ ? s : null, 'Page 1', 1, '#ffffff', true)]; }
    on.sort((a, b) => Math.abs(a[1] - b[1]) > 20 ? a[1] - b[1] : a[0] - b[0]); for (const s of on.slice(0, 40)) out.push(await pen.page(s, `Page ${out.length + 1}`, 1, '#ffffff')); return out;
  }
}
const extra = (a: number, b: number) => a & 4 ? 0 : 4 * (+!(a & 32) + +!(a & 16) + +!!(a & 2) + +!!(a & 1) + +!!(b & 64) + +!!(b & 32));

class Draw {
  d: Doc; pen: Pen; m: M; deep = 0; n = 0;
  constructor(d: Doc, pen: Pen, m: M) { this.d = d; this.pen = pen; this.m = m; }
  list(l: number[]) { for (const i of l) { if (this.deep > 60 || ++this.n > 5e5) return; try { this.one(i); } catch (e) { if (/too large/.test((e as Error).message)) throw e; this.d.err ??= e; } } }
  mat(id: Val | undefined): M { return (this.d.get(id, 'Xform')?.at as M | undefined) ?? ID; }
  inside(m: M, f: () => void) { const was = this.m; this.m = mul(was, m); this.deep++; try { f(); } finally { this.m = was; this.deep--; } }
  one(id: number) {
    const q = this.d.get(id); if (!q) return; switch (q.is) {
      case 'Group': this.inside(this.mat(q.m), () => this.list(this.d.list(q.list))); break;
      case 'ClipGroup': this.inside(this.mat(q.m), () => { const l = this.d.list(q.list), c = this.d.get(l[0]); if (!c) return; const p = c.is === 'CompositePath' ? null : this.path(c); if (p) this.list(l.slice(0, 1)); if (p) this.under(p, () => this.list(l.slice(1))); else this.list(l); }); break;
      case 'CompositePath': { const l = this.d.list(q.list).map(i => this.d.get(i)).filter(x => !!x), p = this.pen.path(this.m); for (const x of l) this.path(x, p); this.paint(p, (l[0]?.look as number) || q.look, true); break; }
      case 'Path': case 'Rectangle': case 'Oval': case 'PolygonFigure': { const p = this.path(q); if (p) this.paint(p, q.look, q.is !== 'Path' || !!((q.flag as number) & 2)); break; }
      case 'NewBlend': for (const k of ['a', 'b', 'c']) this.list(this.d.list(q[k])); break;
      case 'SymbolInstance': { const s = this.d.get(q.symbol, 'SymbolClass'); if (s) this.inside(q.at as M, () => this.list([s.group as number])); break; }
      case 'PathText': this.list([q.text as number]); break;
      case 'ImageImport': case 'SwfImport': this.image(q); break;
      case 'TextObject': this.text(q); break; case 'DisplayText': this.old(q); break;
    }
  }
  under(p: Path, f: () => void) { const pen = this.pen, was = pen.clip; pen.cut(p, 'evenodd', was); this.deep++; try { f(); } finally { pen.clip = was; this.deep--; } }
  path(q: Rec, into?: Path): Path | null {
    const p = into ?? this.pen.path(); p.m = q.m ? mul(this.m, this.mat(q.m)) : this.m; const b = q.box as number[]; switch (q.is) {
      case 'Path': case 'ArrowPath': { const v = q.p as number[][]; if (!v.length) return null; p.to(v[0][0], v[0][1]); const go = (a: number[], b: number[]) => { if (a[4] === a[0] && a[5] === a[1] && b[2] === b[0] && b[3] === b[1]) p.line(b[0], b[1]); else p.curve(a[4], a[5], b[2], b[3], b[0], b[1]); }; for (let i = 1; i < v.length; i++) go(v[i - 1], v[i]); if (q.is === 'ArrowPath' || (q.flag as number) & 1) { if (v.length > 1) go(v[v.length - 1], v[0]); p.close(); } break; }
      case 'Rectangle': { const c = q.round as number[], [x1, y1, x2, y2] = b, r = (i: number) => c[i * 2] ? [c[i * 2], c[i * 2 + 1]] : null; if (c.length < 8) { p.rect(x1, y1, x2 - x1, y2 - y1, c[0], c[1]); break; } const [tl, tr, br, bl] = [r(0), r(1), r(2), r(3)], K = .4477; if (tl) p.to(x1, y2 - tl[1]).curve(x1, y2 - tl[1] * K, x1 + tl[0] * K, y2, x1 + tl[0], y2); else p.to(x1, y2); if (tr) p.line(x2 - tr[0], y2).curve(x2 - tr[0] * K, y2, x2, y2 - tr[1] * K, x2, y2 - tr[1]); else p.line(x2, y2); if (br) p.line(x2, y1 + br[1]).curve(x2, y1 + br[1] * K, x2 - br[0] * K, y1, x2 - br[0], y1); else p.line(x2, y1); if (bl) p.line(x1 + bl[0], y1).curve(x1 + bl[0] * K, y1, x1, y1 + bl[1] * K, x1, y1 + bl[1]); else p.line(x1, y1); p.close(); break; }
      case 'Oval': { const a = q.arc as number[] | null, x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2, rx = Math.abs(b[2] - b[0]) / 2, ry = Math.abs(b[3] - b[1]) / 2; if (!a || a[0] === a[1]) { p.ellipse(x, y, rx, ry); break; } let s = (a[0] - a[1]) % 360; if (s <= 0) s += 360; p.arc(x, y, rx, ry, a[1] * Math.PI / 180, s * Math.PI / 180); if (a[2]) p.line(x, y).close(); break; }
      case 'PolygonFigure': { const n = Math.min(q.n as number, 999); if (n < 2) return null; const [x, y, r1, r2, a1, a2] = b, v: number[] = []; for (let i = 0; i < n; i++) for (const [r, a] of [[r1, a1], [r2, a2]]) { const t = a * Math.PI / 180 + i * 2 * Math.PI / n; v.push(x + r * Math.cos(t), y + r * Math.sin(t)); } p.poly(v, true); break; }
      default: return null;
    } return p;
  }
  paint(p: Path, look: Val | undefined, odd: boolean) {
    const s = this.d.style(look), pen = this.pen, st: Style = { rule: odd ? 'evenodd' : 'nonzero' }; let alpha = 1, up = 0; for (const f of s.filters) { if (f.is === 'OpacityFilter') alpha = Math.min(1, (f.alpha as number) / 100); else if (f.is === 'FWShadowFilter' && f.outer || f.is === 'FWGlowFilter' && !f.inner) { const a = -(f.angle as number ?? 0) * Math.PI / 180, far = f.is === 'FWGlowFilter' ? 0 : f.far as number, c = this.d.color(f.color) ?? '#000000', id = pen.def(id => `<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="${+(far * Math.cos(a)).toFixed(2)}" dy="${+(-far * Math.sin(a)).toFixed(2)}" stdDeviation="${+((f.soft as number) / 2 || .5).toFixed(2)}" flood-color="${c}" flood-opacity="${Math.min(1, (f.alpha as number) / 100)}"/></filter>`); pen.push(` filter="url(#${id})"`); up++; } }
    if (s.fill) this.fill(p, s.fill, { ...st, fo: alpha }); if (s.inside) { const q = s.inside; this.under(p, () => this.list(this.d.get(q)?.list && !/Group/.test(this.d.get(q)!.is) ? this.d.list(q) : [q])); }
    const l = s.line; if (l && l.color) { const c = this.d.color(l.color, l.tint as number | undefined) ?? '#000000', w = (l.width as number ?? 1) * scaleOf(this.m), d = this.d.get(l.dash, 'LinePat')?.dash as number[] | undefined; pen.draw(p, { stroke: c, w: w < .1 ? 0 : w, so: alpha, dash: d && d.length > 1 ? d : undefined, miter: Math.max(1, l.miter as number || 4) }); this.tips(p, l, c, w); } while (up--) pen.pop();
  }
  tips(p: Path, l: Rec, c: string, w: number) {
    const n = (p.d.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number), a = this.d.get(l.from, 'ArrowPath'), b = this.d.get(l.to, 'ArrowPath'); if (n.length < 4 || /Z/.test(p.d) || !a && !b) return; const one = (q: Rec | undefined, x: number, y: number, u: number[]) => { if (!q) return; let i = 0; while (i + 3 < u.length && Math.hypot(u[i] - x, u[i + 1] - y) < .01) i += 2; const d = Math.hypot(x - u[i], y - u[i + 1]) || 1, C = (x - u[i]) / d, S = (y - u[i + 1]) / d, k = Math.max(.3, w), was = this.m; this.m = [C * k, S * k, -S * k, C * k, x, y]; const t = this.path(q); this.m = was; if (t) this.pen.draw(t, { fill: c }); }; const back: number[] = []; for (let i = n.length - 2; i >= 0; i -= 2) back.push(n[i], n[i + 1]); one(a, n[0], n[1], n); one(b, back[0], back[1], back);
  }
  stops(f: Rec): Stop[] { const m = this.d.get(f.many, 'MultiColorList')?.stops as number[][] | undefined; if (m && m.length > 1) return m.map(([c, t]): Stop => [t > 1 ? t / 100 : t, this.d.color(c) ?? '#ffffff']).sort((a, b) => a[0] - b[0]); return [[0, this.d.color(f.c1) ?? '#ffffff'], [1, this.d.color(f.c2) ?? '#ffffff']]; }
  fill(p: Path, f: Rec, st: Style) {
    const pen = this.pen, w = p.x1 - p.x0, h = p.y1 - p.y0, cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2; switch (f.is) {
      case 'BasicFill': case 'PSFill': case 'CustomProc': pen.draw(p, { ...st, fill: this.d.color(f.color) ?? '#000000' }); break;
      case 'PatternFill': { const c = this.d.color(f.color) ?? '#000000', b = f.bits as number[]; let s = ''; b.forEach((v, y) => { for (let x = 0; x < 8; x++) if (v >> (7 - x) & 1) s += `M${x} ${y}h1v1h-1z`; }); pen.draw(p, { ...st, fill: '#ffffff' }); pen.draw(p, { ...st, fill: pen.pattern(8, 8, `<path d="${s || 'M0 0'}" fill="${c}"/>`) }); break; }
      case 'LinearFill': case 'TaperedFill': case 'TaperedFillX': { const a = (f.angle as number) * Math.PI / 180 * (f.is === 'TaperedFill' ? -1 : 1), C = Math.cos(a), S = Math.sin(a), l = (Math.abs(w * C) + Math.abs(h * S)) / 2; pen.draw(p, { ...st, fill: pen.linear(cx - C * l, cy - S * l, cx + C * l, cy + S * l, this.stops(f)) }); break; }
      case 'RadialFill': case 'RadialFillX': case 'NewRadialFill': case 'ContourFill': case 'NewContourFill': { if (!f.c1 && !f.many) return; const old = this.d.v === 3, x = p.x0 + w * (old ? .5 + (f.x as number) / 2 : f.x as number), y = old ? p.y0 + h * (.5 + (f.y as number) / 2) : p.y1 - h * (f.y as number), r = Math.max(...[[p.x0, p.y0], [p.x1, p.y0], [p.x0, p.y1], [p.x1, p.y1]].map(q => Math.hypot(q[0] - x, q[1] - y))), s = this.stops(f).map(([o, c]): Stop => [1 - o, c]).reverse(); pen.draw(p, { ...st, fill: pen.radial(x, y, r, s) }); break; }
      case 'ConeFill': { const s = this.stops(f), x = p.x0 + w * (f.x as number), y = p.y1 - h * (f.y as number); pen.raster(p, st, (X, Y) => { const t = Math.abs(Math.atan2(Y - y, X - x)) / Math.PI; let i = 1; while (i < s.length - 1 && s[i][0] < t) i++; const [a, c] = s[i - 1], [b, d] = s[i], u = Math.min(1, Math.max(0, (t - a) / (b - a || 1))), m = parseInt(c.slice(1), 16), n = parseInt(d.slice(1), 16), g = (k: number) => (m >> k & 255) * (1 - u) + (n >> k & 255) * u; return [g(16), g(8), g(0)]; }); break; }
      case 'LensFill': { const m = f.mode as number, v = Math.min(1, Math.max(0, (f.value as number) / 100)); if (m === 0) pen.draw(p, { ...st, fill: this.d.color(f.color) ?? '#ffffff', fo: v || 1 }); else if (m === 2 || m === 3) pen.draw(p, { ...st, fill: m === 2 ? '#ffffff' : '#000000', fo: v }); break; }
      case 'TileFill': { const g = f.group as number, probe = new Pen(), d = new Draw(this.d, probe, mul([1, 0, 0, -1, 0, 0], this.mat(f.m))); if (this.deep > 6 || !g) return; d.deep = this.deep + 1; d.one(g); if (!probe.any || !(probe.x1 > probe.x0 && probe.y1 > probe.y0)) return; const k = (f.angle as number) * -Math.PI / 180, sx = Math.abs(f.sx as number) || 1, sy = Math.abs(f.sy as number) || 1, m: M = [Math.cos(k) * sx, Math.sin(k) * sx, -Math.sin(k) * sy, Math.cos(k) * sy, probe.x0 * sx + (f.x as number), probe.y0 * sy - (f.y as number)], tile = probe.inner(pen); pen.draw(p, { ...st, fill: pen.pattern(probe.x1 - probe.x0, probe.y1 - probe.y0, `<g transform="translate(${-probe.x0} ${-probe.y0})">${tile}</g>`, m) }); break; }
    }
  }
  image(q: Rec) {
    const [x, y, w, h] = q.box as number[], m = mul(mul(this.m, this.mat(q.m)), [w, 0, 0, -h, x, y + h]), p = this.d.pics.get(q); if (p) this.pen.image(p, m); else if (this.d.list(q.data).length) this.pen.draw(this.pen.path(m).rect(0, 0, 1, 1), { fill: '#e8e8e8' });
  }
  /** Letters of one style: a property object, with its font in a record of its own up to version 7. */
  type(id: number): Omit<Run, 't'> & { wide?: number } {
    const k = this.d.get(id, 'VMpObj')?.keys as Map<number, number> | undefined, o: Omit<Run, 't'> & { wide?: number } = { size: 12, font: 'Arial' }; if (!k) return o; const f = this.d.get(k.get(0x16c1), 'AGDFont')?.keys as Map<number, number> | undefined, z = k.get(0x1734); if (z) o.size = z / 65536; const n = this.d.text(k.get(0x1739)); if (n) this.font(o, n);
    if (f) { const n = this.d.text(f.get(0x0e11)), st = f.get(0x0e1b) ?? 0, s = f.get(0x0e24); if (n) this.font(o, n); if (s) o.size = s / 65536; if (st & 1) o.bold = true; if (st & 2) o.italic = true; } const c = this.d.get(k.get(0x16b9)); if (c) { const v = this.d.color(c.color ?? c.c1); o.fill = v ?? '#000000'; } const u = k.get(0x169c), g = k.get(0x16ec); if (u) o.up = u / 65536; if (g) o.gap = g / 65536 * o.size; const x = k.get(0x16d4); if (x && x > 6553 && x < 655360) o.wide = x / 65536; return o;
  }
  font(o: Omit<Run, 't'>, n: string) { o.font = n.replace(/^\d+\s+/, '').replace(/[- ]?(bold|italic|oblique|regular|roman|black|heavy|semibold|medium|light|book)+$/gi, m => { if (/bold|black|heavy/i.test(m)) o.bold = true; if (/italic|oblique/i.test(m)) o.italic = true; return ''; }) || n; }
  text(q: Rec) {
    const k = q.keys as Map<number, number>, g = (a: number) => (k.get(a) ?? 0) / 65536, x = g(0x134c), y = g(0x13dc), w = g(0x140c), h = g(0x131c), from = k.get(0x1403) ?? 0, to = k.get(0x13fb) || Infinity, paras: Para[] = []; let at0 = 0, sc = 0;
    for (const id of new Set(this.d.list(q.text))) { const p = this.d.get(id, 'Paragraph'); if (!p) continue; const t = (this.d.get(p.text, 'TextBlok')?.text as string) ?? '', c = p.runs as number[][], runs: Run[] = []; c.forEach(([a, s], i) => { const e = i + 1 < c.length ? c[i + 1][0] : t.length, z = t.slice(Math.max(a, a + from - at0), Math.min(e, a + to - at0)).replace(/[\x00-\x08\x0b-\x1f]/g, ''); at0 += Math.max(0, e - a); const ty = this.type(s); if (z.trim()) sc ||= ty.wide ?? 1; runs.push({ ...ty, t: z }); }); at0++; if (at0 <= from || at0 - 1 > to + t.length) continue; const s = this.d.get(p.style, 'VMpObj')?.keys as Map<number, number> | undefined, v = (n: number) => (s?.get(n) ?? 0) / 65536, lead = v(0x16dc), kind = s?.get(0x16e3), al = s?.get(0x15e3) ?? 0; if (!runs.length) runs.push({ t: '', size: 12 }); paras.push({ runs, align: (['start', 'end', 'middle', 'justify'] as const)[al] ?? 'start', left: v(0x1614), right: v(0x1664), first: v(0x1604), before: v(0x168c), after: v(0x1684), lead: size => kind === 1 && lead > 0 ? lead : kind === 2 && lead > 0 ? size * (lead > 5 ? lead / 100 : lead) : size * 1.2 + (kind === 0 ? lead : 0) }); }
    if (!paras.length) return; sc ||= 1; const wide = w > 1 ? w / sc : Infinity, fl = flow(paras, wide), m = mul(mul(this.m, this.mat(q.m)), [sc, 0, 0, -1, x, y]); let lines = fl.lines; const cols = Math.min(20, Math.max(1, k.get(0x137b) ?? 1)), rows = Math.min(20, Math.max(1, k.get(0x1383) ?? 1)); if (w > 1 && h > 4) { let c = 0, top = 0; const out: typeof lines = []; for (const l of lines) { if (l.y - top > h * 1.03 + 2) { if (++c >= cols * rows) break; top = l.y - l.h * .82; } const a = k.get(0x132a) ? Math.floor(c / rows) : c % cols, b = k.get(0x132a) ? c % rows : Math.floor(c / cols); out.push({ ...l, x: l.x + a * (w + g(0x1344)) / sc, y: l.y - top + b * (h + g(0x13bc)) }); } lines = out; } const path = this.d.get(k.get(0x13d1)); if (w <= 0 && path) { const p = this.path(path); if (p) { const c = at(inv(m), p.x0, p.y0); lines = lines.map(l => ({ ...l, x: l.x + c[0], y: l.y + c[1] })); } } write(this.pen, m, lines);
  }
  old(q: Rec) {
    const t = q.text as string, [L, , R, T] = q.box as number[], paras: Para[] = [{ runs: [] }]; let i = 0; for (const s of q.marks as number[][]) { const e = Math.min(t.length, s[0] + 1), o: Run = { t: '', size: s[2] > 0 ? s[2] : 12, font: 'Arial', bold: !!(s[4] & 1), italic: !!(s[4] & 2), fill: this.d.color(s[5]) ?? '#000000', gap: s[7] || undefined, up: s[9] || undefined }, n = this.d.text(s[1]); if (n) this.font(o, n); t.slice(i, e).split(/[\r\n]/).forEach((z, j) => { if (j) paras.push({ runs: [] }); const p = paras[paras.length - 1]; if (s[3] > 0) p.lead ??= () => s[3]; p.runs.push({ ...o, t: z.replace(/[\x00-\x08\x0b-\x1f]/g, '') }); }); i = e; } const al = (['start', 'middle', 'end', 'justify'] as const)[q.align as number] ?? 'start'; for (const p of paras) p.align = al;
    const f = flow(paras.filter(p => p.runs.length), R > L ? (R - L) * 1.02 : Infinity); write(this.pen, mul(mul(this.m, this.mat(q.m)), [1, 0, 0, -1, L, T]), f.lines);
  }
}
const scaleOf = (m: M) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
