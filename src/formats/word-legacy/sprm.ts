// Word's property changes. Word 97 gives each a two-byte code; earlier versions one byte, listed here with its length and its later name.
import { DOTS, ICO, shade, type Box, type Chp, type Line, type Pap, type Row, type Side, type Tab } from './model.ts';

export type Sprm = { op: number; at: number; n: number };
const V = -1, OLD: Record<number, [n: number, op: number]> = {
  2: [2, 0x4600], 3: [V, 0xc601], 4: [1, 0x2602], 5: [1, 0x2403], 6: [1, 0], 7: [1, 0], 8: [1, 0], 9: [1, 0x2407], 10: [1, 0], 11: [1, 0], 12: [V, 0xc63e], 13: [1, 0x263f], 14: [1, 0], 15: [V, 0xc60d], 16: [2, 0x840e], 17: [2, 0x840f], 18: [2, 0x4610], 19: [2, 0x8411], 20: [4, 0x6412], 21: [2, 0xa413], 22: [2, 0xa414], 23: [V, 0xc615], 24: [1, 0x2416], 25: [1, 0x2417], 26: [2, 0x8418], 27: [2, 0x8419], 28: [2, 0x841a], 29: [1, 0x261b],
  30: [2, 0], 31: [2, 0], 32: [2, 0], 33: [2, 0], 34: [2, 0], 35: [2, 0], 36: [2, 0], 37: [1, 0x2423], 38: [2, 0x16424], 39: [2, 0x16425], 40: [2, 0x16426], 41: [2, 0x16427], 42: [2, 0x16428], 43: [2, 0], 44: [1, 0], 45: [2, 0x442b], 46: [2, 0x442c], 47: [2, 0x442d], 48: [2, 0], 49: [2, 0], 50: [1, 0], 51: [1, 0], 52: [V, 0], 53: [1, 0], 54: [1, 0], 55: [1, 0], 56: [1, 0], 57: [1, 0], 58: [1, 0], 59: [2, 0], 60: [1, 0], 64: [V, 0],
  65: [1, 0x0800], 66: [1, 0x0801], 67: [1, 0x0802], 68: [V, 0x16a03], 69: [2, 0], 70: [4, 0], 71: [1, 0x0806], 72: [2, 0], 73: [3, 0], 74: [V, 0x16a09], 75: [1, 0x080a], 79: [V, 0], 80: [2, 0x4a30], 81: [V, 0], 82: [V, 0x2a32], 83: [0, 0x2a33], 85: [1, 0x0835], 86: [1, 0x0836], 87: [1, 0x0837], 88: [1, 0x0838], 89: [1, 0x0839], 90: [1, 0x083a], 91: [1, 0x083b], 92: [1, 0x083c], 93: [2, 0x4a4f], 94: [1, 0x2a3e], 95: [3, 0xea3f], 96: [2, 0x8840], 97: [2, 0], 98: [1, 0x2a42], 99: [2, 0x4a43], 100: [1, 0], 101: [2, 0x4845], 102: [1, 0], 103: [V, 0], 104: [1, 0x2a48], 105: [V, 0], 106: [V, 0], 107: [2, 0], 108: [V, 0], 109: [2, 0], 110: [2, 0], 111: [1, 0], 112: [1, 0], 113: [1, 0], 114: [1, 0], 115: [2, 0], 116: [2, 0], 117: [1, 0x0855], 118: [1, 0x0856], 119: [1, 0], 120: [12, 0], 121: [2, 0], 122: [2, 0], 123: [2, 0], 124: [2, 0],
  131: [1, 0], 132: [1, 0], 133: [V, 0], 136: [3, 0], 137: [3, 0], 138: [1, 0], 139: [1, 0], 140: [2, 0], 141: [2, 0], 142: [1, 0x3009], 143: [1, 0x300a], 144: [2, 0x500b], 145: [2, 0], 146: [1, 0], 147: [1, 0], 148: [2, 0], 149: [2, 0], 150: [1, 0], 151: [1, 0], 152: [1, 0], 153: [1, 0x13153], 154: [2, 0], 155: [2, 0], 156: [2, 0], 157: [2, 0], 158: [1, 0], 159: [1, 0], 160: [2, 0], 161: [2, 0], 162: [1, 0], 163: [1, 0], 164: [2, 0xb01f], 165: [2, 0xb020], 166: [2, 0xb021], 167: [2, 0xb022], 168: [2, 0], 169: [2, 0], 170: [2, 0], 171: [2, 0],
  182: [2, 0x5400], 183: [2, 0x9601], 184: [2, 0x9602], 185: [1, 0x3403], 186: [1, 0x3404], 187: [12, 0x1d605], 188: [-2, 0x1d606], 189: [2, 0x9407], 190: [-2, 0x1d608], 191: [V, 0xd609], 192: [4, 0], 193: [5, 0x1d620], 194: [4, 0x7621], 195: [2, 0x5622], 196: [4, 0x7623], 197: [2, 0x5624], 198: [2, 0x5625], 199: [5, 0], 200: [4, 0x7627],
};
/** Cuts a list of changes into its parts. Stops at the first one it does not know, as Word does. */
export function split(b: Uint8Array, from: number, to: number, old: boolean, w2 = false): Sprm[] {
  const out: Sprm[] = []; let p = from; to = Math.min(to, b.length); const u16 = (q: number) => q + 1 < to ? b[q] | b[q + 1] << 8 : 0;
  if (old) { while (p < to) { const c = b[p]; if (!c) { p++; continue; }
    // Word 2 numbers sections 25 lower and tables lower still; a table is known by its shape.
    if (w2 && c >= 149 && c <= 154) { const n = u16(p + 1), m = b[p + 3], q = p + 3; if (m > 0 && m < 33 && n >= 2 + (m + 1) * 2 && n <= 2 + (m + 1) * 2 + m * 10 && p + 2 + n <= to + 1) { out.push({ op: 0x1d608, at: q, n: n - 1 }); p = q + n - 1; continue; } }
    const o = OLD[w2 && c > 116 ? c < 146 ? c + 25 : c < 149 ? c + 36 : 255 : c]; if (!o) break; let [n, op] = o; p++; if (w2 && c === 20) n = 2; if (w2 && c === 101) n = 1; if (n === V) { n = b[p] ?? 0; p++; if (op === 0xc615 && n === 255) n = to - p; } else if (n === -2) { n = u16(p) - 1; p += 2; } if (n < 0 || p + n > to) break; if (op) out.push({ op, at: p, n }); p += n; } return out; }
  while (p + 2 <= to) {
    const op = u16(p); p += 2; if (!op) continue; let n = [1, 1, 2, 4, 2, 2, V, 3][op >> 13];
    if (n === V) { if (op === 0xd608 || op === 0xd606) { n = u16(p) - 1; p += 2; } else { n = b[p++] ?? 0; if (op === 0xc615 && n === 255) { const d = b[p] ?? 0, a = b[p + 1 + d * 4] ?? 0; n = 2 + d * 4 + a * 3; } } }
    if (n < 0 || p + n > to) break; out.push({ op, at: p, n }); p += n;
  }
  return out;
}

const s16 = (b: Uint8Array, p: number) => (b[p] | b[p + 1] << 8) << 16 >> 16, u16 = (b: Uint8Array, p: number) => b[p] | b[p + 1] << 8, u32 = (b: Uint8Array, p: number) => (b[p] | b[p + 1] << 8 | b[p + 2] << 16 | b[p + 3] << 24) >>> 0;
const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
const cv = (b: Uint8Array, p: number) => b[p + 3] === 0xff ? '' : hex(b[p], b[p + 1], b[p + 2]);
const KIND: Record<number, string> = { 1: 'single', 2: 'thick', 3: 'double', 5: 'single', 6: 'dot', 7: 'dash', 8: 'dash', 9: 'dash', 10: 'double', 20: 'single', 21: 'double', 22: 'dash', 23: 'dash', 24: 'emboss', 25: 'engrave', 26: 'outset', 27: 'inset' };
const kind = (n: number) => KIND[n] ?? (n >= 11 && n <= 19 ? 'double' : 'single');
const brc80 = (b: Uint8Array, p: number): Line | null => { if (u32(b, p) === 0xffffffff || !b[p + 1]) return null; const k = kind(b[p + 1]); return { w: Math.max(.25, b[p] / 8) * (k === 'double' ? 3 : k === 'thick' ? 1.5 : 1), style: k, color: ICO[b[p + 2]] || undefined, pad: b[p + 3] & 31 }; };
const brc97 = (b: Uint8Array, p: number): Line | null => { if (!b[p + 5] || b[p + 5] === 255) return null; const k = kind(b[p + 5]); return { w: Math.max(.25, b[p + 4] / 8) * (k === 'double' ? 3 : 1), style: k, color: cv(b, p) || undefined, pad: b[p + 6] & 31 }; };
const brc6 = (b: Uint8Array, p: number): Line | null => { const v = u16(b, p), w = v & 7, t = v >> 3 & 3; if (!t && w < 6) return null; const k = w === 6 ? 'dot' : w === 7 ? 'dash' : t === 3 ? 'double' : 'single'; return { w: w > 5 ? .75 : Math.max(.5, w * .75) * (t === 3 ? 3 : t === 2 ? 2 : 1), style: k, color: ICO[v >> 6 & 31] || undefined, pad: v >> 11 & 31 }; };
export const shd80 = (v: number): string | undefined => v === 0xffff ? undefined : shade(ICO[v & 31], ICO[v >> 5 & 31], DOTS[v >> 10] ?? 0);
const shd = (b: Uint8Array, p: number): string | undefined => { const f = cv(b, p), k = cv(b, p + 4), i = u16(b, p + 8); return i === 0xffff ? undefined : shade(f, k, DOTS[i] ?? 0); };

export interface Ctx { font(n: number): string; charStyle(c: Chp, istd: number): void; paraChp?: Chp }
/** What a run is besides letters: a picture's place, a sign from another typeface, an object. */
export interface Extra { special?: boolean; pic?: number; data?: boolean; ole?: boolean; sym?: { font: string; c: number; wide: boolean }; obj?: boolean; tiny?: boolean }
export function charProps(c: Chp, x: Extra, b: Uint8Array, l: Sprm[], k: Ctx, base: Chp) {
  const on = (v: number, was: unknown) => v === 128 ? !!was : v === 129 ? !was : !!v;
  for (const { op, at, n } of l) {
    const v = n ? b[at] : 0;
    switch (op) {
      case 0x0800: c.del = !!v; break; case 0x0801: c.ins = !!v; break; case 0x0802: c.hide = !!v || undefined; break; case 0x6a03: x.pic = u32(b, at); x.special = true; break; case 0x16a03: x.pic = u32(b, at); x.special = true; break; case 0x0806: x.data = !!v; break; case 0x080a: x.ole = !!v; break;
      case 0x6a09: x.sym = { font: k.font(u16(b, at)), c: u16(b, at + 2), wide: true }; x.special = true; break; case 0x16a09: if (n >= 3) { x.sym = { font: k.font(u16(b, at)), c: b[at + 2], wide: false }; x.special = true; } break;
      case 0x2a0c: c.bg = v ? ICO[v & 31] || undefined : undefined; break; case 0x0855: x.special = !!v; break; case 0x0856: x.obj = !!v; break;
      case 0x4a30: k.charStyle(c, u16(b, at)); break; case 0x2a32: case 0x2a33: Object.assign(c, { b: undefined, i: undefined, u: undefined, strike: undefined, twice: undefined, caps: undefined, small: undefined, hide: undefined, outline: undefined, shadow: undefined, script: undefined, rise: undefined, gap: undefined, color: undefined, bg: undefined }, base); break;
      case 0x0835: c.b = on(v, base.b); break; case 0x0836: c.i = on(v, base.i); break; case 0x0837: c.strike = on(v, base.strike); break; case 0x0838: c.outline = on(v, base.outline); break; case 0x0839: c.shadow = on(v, base.shadow); break; case 0x083a: c.small = on(v, base.small); break; case 0x083b: c.caps = on(v, base.caps); break; case 0x083c: c.hide = on(v, base.hide); break; case 0x2a53: c.twice = !!v; break;
      case 0x2a3e: c.u = [undefined, 'single', 'words', 'double', 'dot', undefined, 'thick', 'dash', undefined, 'dash', 'dash', 'wave'][v] ?? (v > 11 ? v === 27 || v === 43 ? 'wave' : v === 20 ? 'dot' : 'dash' : undefined); break;
      case 0xea3f: { if (v) c.size = v / 2; const p = b[at + 2]; if (p !== 128) c.rise = (p << 24 >> 24) / 2 || undefined; break; }
      case 0x8840: c.gap = s16(b, at) / 20 || undefined; break; case 0x2a42: c.color = ICO[v & 31] || undefined; break; case 0x6870: c.color = cv(b, at) || undefined; break; case 0x4a43: { const h = u16(b, at) / 2; if (h >= 1 && h < 1640) c.size = h; break; } case 0x4845: c.rise = (n > 1 ? s16(b, at) : v << 24 >> 24) / 2 || undefined; break;
      case 0x2a48: c.script = v === 1 ? 1 : v === 2 ? 2 : undefined; break; case 0x4a4f: c.font = k.font(u16(b, at)) || c.font; break; case 0x4a51: if (!c.font) c.font = k.font(u16(b, at)); break;
      case 0x4866: c.bg = shd80(u16(b, at)); break; case 0xca71: if (n >= 10) c.bg = shd(b, at); break;
    }
  }
}

export interface PState { ilvl: number; ilfo: number; istd: number; inTable: boolean; ttp: boolean; itap: number; innerCell: boolean; innerTtp: boolean; anld?: Uint8Array; lvlAnm?: number; pos?: { x: number; y: number; w: number; wrap: number; pc: number }; snug?: boolean; nest?: number }
const SIDES: Record<number, Side> = { 0: 't', 1: 'l', 2: 'b', 3: 'r' };
export function paraProps(p: Pap, s: PState, b: Uint8Array, l: Sprm[], list: (p: Pap, s: PState) => void) {
  const jc = (v: number) => (['left', 'center', 'right', 'justify', 'justify', 'justify'] as const)[v] ?? 'left', edge = (k: Side, v: Line | null) => { p.box = { ...p.box, [k]: v }; };
  for (const { op, at, n } of l) {
    const v = n ? b[at] : 0;
    switch (op) {
      case 0x2403: p.align = jc(v); if (p.rtl) p.align = p.align === 'left' ? 'right' : p.align === 'right' ? 'left' : p.align; break; case 0x2461: p.align = jc(v); if (p.rtl && v !== 1 && v < 3) p.align = v === 0 ? 'right' : 'left'; break; case 0x2407: p.newPage = !!v; break;
      case 0x840e: case 0x845d: p.right = s16(b, at) / 20; break; case 0x840f: case 0x845e: p.left = s16(b, at) / 20; break; case 0x4610: p.left = Math.max(0, p.left + s16(b, at) / 20); break; case 0x8411: case 0x8460: p.first = s16(b, at) / 20; break;
      case 0x6412: { const d = s16(b, at), m = n > 2 ? s16(b, at + 2) : 1; p.line = !d ? undefined : m ? d / 240 : { pt: Math.abs(d) / 20, exact: d < 0 }; break; }
      case 0xa413: p.before = u16(b, at) / 20; break; case 0xa414: p.after = u16(b, at) / 20; break; case 0x245b: if (v) p.before = 14; break; case 0x245c: if (v) p.after = 14; break; case 0x246d: s.snug = !!v; break;
      case 0xc60d: case 0xc615: { let q = at; const end = at + n, del = b[q++], gone: [number, number][] = []; for (let i = 0; i < del && q + 2 <= end; i++, q += 2) gone.push([s16(b, q), 0]); if (op === 0xc615) for (let i = 0; i < del && q + 2 <= end; i++, q += 2) gone[i][1] = s16(b, q); const add = b[q++]; if (!(add <= 64) || q + add * 3 > end) break; const o: Tab[] = p.tabs.filter(t => !gone.some(([g, c]) => Math.abs(t.at * 20 - g) <= Math.max(c, 1))); for (let i = 0; i < add; i++) { const x = s16(b, q + i * 2) / 20, d = b[q + add * 2 + i], k = d & 7; if (k === 4) continue; const j = o.findIndex(t => Math.abs(t.at - x) < .06); if (j >= 0) o.splice(j, 1); o.push({ at: x, kind: (['l', 'c', 'r', 'd'] as const)[k] ?? 'l', lead: ['', '.', '-', '_', '_', '.'][d >> 3 & 7] || undefined }); } p.tabs = o; break; }
      case 0x2416: s.inTable = !!v; break; case 0x2417: s.ttp = !!v; break; case 0x6649: s.itap = Math.min(16, u32(b, at)); break; case 0x244b: s.innerCell = !!v; break; case 0x244c: s.innerTtp = !!v; break;
      case 0x260a: s.ilvl = v; if (s.ilfo) list(p, s); break; case 0x460b: s.ilfo = u16(b, at); if (s.ilfo) list(p, s); break; case 0xc63e: s.anld = b.subarray(at, at + n); break; case 0x263f: s.lvlAnm = v; break;
      case 0x2640: p.level = v < 9 ? v + 1 : undefined; break; case 0x442d: p.bg = shd80(u16(b, at)); break; case 0xc64d: if (n >= 10) p.bg = shd(b, at); break; case 0x2441: p.rtl = !!v || undefined; break;
      case 0x6424: case 0x6425: case 0x6426: case 0x6427: edge(SIDES[op - 0x6424], brc80(b, at)); break; case 0x16424: case 0x16425: case 0x16426: case 0x16427: edge(SIDES[op - 0x16424], brc6(b, at)); break; case 0xc64e: case 0xc64f: case 0xc650: case 0xc651: if (n >= 8) edge(SIDES[op - 0xc64e], brc97(b, at)); break;
      case 0x442c: { const k = v & 7, z = v >> 3; if (k === 1 || k === 2) p.drop = z || undefined; else p.drop = undefined; break; }
      case 0x8418: (s.pos ??= { x: 0, y: 0, w: 0, wrap: 2, pc: 0 }).x = s16(b, at); break; case 0x841a: (s.pos ??= { x: 0, y: 0, w: 0, wrap: 2, pc: 0 }).w = s16(b, at); break; case 0x2423: (s.pos ??= { x: 0, y: 0, w: 0, wrap: 2, pc: 0 }).wrap = v; break; case 0x261b: (s.pos ??= { x: 0, y: 0, w: 0, wrap: 2, pc: 0 }).pc = v; break;
    }
  }
}

interface TCell { w: number; f: number; box: Box; bg?: string; v?: 'top' | 'middle' | 'bottom'; pad?: number }
export interface Tap { left: number; gap: number; h: number; head: boolean; align?: Row['align']; cells: TCell[]; all: (Line | null | undefined)[]; pad?: number; bg?: string }
export const tapOf = (): Tap => ({ left: -5.4, gap: 5.4, h: 0, head: false, cells: [], all: [] });
/** Rows describe themselves in the mark that ends them. */
export function rowProps(t: Tap, b: Uint8Array, l: Sprm[]) {
  const range = (a: number, z: number) => t.cells.slice(Math.min(a, 64), Math.min(z, 64)); let left: number | null = null;
  for (const { op, at, n } of l) {
    const v = n ? b[at] : 0;
    switch (op) {
      case 0x5400: case 0x548a: t.align = (['left', 'center', 'right'] as const)[v] ?? 'left'; break; case 0x9601: left = s16(b, at) / 20; break; case 0x9602: t.gap = s16(b, at) / 20; break; case 0x3404: t.head = !!v; break; case 0x9407: t.h = s16(b, at) / 20; break;
      case 0xd608: case 0x1d608: case 0x1d606: { const w = op === 0xd608 ? 20 : 10, m = v; if (m > 64 || at + 1 + (m + 1) * 2 > b.length) break; const x: number[] = []; for (let i = 0; i <= m; i++) x.push(s16(b, at + 1 + i * 2) / 20); t.left = x[0]; left = null; const q = at + 1 + (m + 1) * 2, was = t.cells; t.cells = []; for (let i = 0; i < m; i++) { const c = q + i * w, has = c + w <= at + n, f = has ? u16(b, c) : 0, box: Box = {}; if (has) ([...'tlbr'] as Side[]).forEach((k, j) => { const r = op === 0xd608 ? brc80(b, c + 4 + j * 4) : brc6(b, c + 2 + j * 2); if (r) box[k] = r; }); t.cells.push({ w: x[i + 1] - x[i], f, box, v: op === 0xd608 ? (['top', 'middle', 'bottom'] as const)[f >> 7 & 3] : 'top', bg: was[i]?.bg }); } break; }
      case 0xd609: for (let i = 0; i * 2 + 1 < n && i < t.cells.length; i++) t.cells[i].bg = shd80(u16(b, at + i * 2)); break;
      case 0xd612: case 0xd616: case 0xd60c: { const o = op === 0xd612 ? 0 : op === 0xd616 ? 22 : 44; for (let i = 0; (i + 1) * 10 <= n && o + i < t.cells.length; i++) t.cells[o + i].bg = shd(b, at + i * 10); break; }
      case 0xd605: for (let i = 0; i < 6 && (i + 1) * 4 <= n; i++) t.all[i] = brc80(b, at + i * 4); break; case 0x1d605: for (let i = 0; i < 6; i++) t.all[i] = brc6(b, at + i * 2); break; case 0xd613: for (let i = 0; i < 6 && (i + 1) * 8 <= n; i++) t.all[i] = brc97(b, at + i * 8); break;
      case 0xd620: case 0x1d620: { const g = b[at + 2], r = op === 0xd620 ? brc80(b, at + 3) : brc6(b, at + 3); for (const c of range(v, b[at + 1])) ([...'tlbr'] as Side[]).forEach((k, j) => { if (g >> j & 1) c.box[k] = r; }); break; }
      case 0xd62f: { if (n < 11) break; const g = b[at + 2], r = brc97(b, at + 3); for (const c of range(v, b[at + 1])) ([...'tlbr'] as Side[]).forEach((k, j) => { if (g >> j & 1) c.box[k] = r; }); break; }
      case 0xd61a: case 0xd61b: case 0xd61c: case 0xd61d: { const k = SIDES[op - 0xd61a]; for (let i = 0; (i + 1) * 4 <= n && i < t.cells.length; i++) { const r = t.cells[i].box[k]; if (r) r.color = cv(b, at + i * 4) || r.color; } break; }
      case 0x7623: for (const c of range(v, b[at + 1])) c.w = u16(b, at + 2) / 20; break; case 0x5624: { const r = range(v, b[at + 1]); r.forEach((c, i) => { c.f = c.f & ~3 | (i ? 2 : 1); }); break; } case 0x5625: for (const c of range(v, b[at + 1])) c.f &= ~3; break;
      case 0x7621: { const w = u16(b, at + 2) / 20; for (let i = 0; i < b[at + 1] && t.cells.length < 64; i++) t.cells.splice(v, 0, { w, f: 0, box: {} }); break; } case 0x5622: t.cells.splice(v, Math.max(0, b[at + 1] - v)); break;
      case 0xd62b: { const c = t.cells[v]; if (c) c.f = c.f & ~0x60 | (b[at + 1] === 3 ? 0x60 : b[at + 1] === 1 ? 0x20 : 0); break; } case 0xd62c: for (const c of range(v, b[at + 1])) c.v = (['top', 'middle', 'bottom'] as const)[b[at + 2]]; break;
      case 0x7627: { const g = shd80(u16(b, at + 2)); for (const c of range(v, b[at + 1])) c.bg = g; break; } case 0xd62d: if (n >= 12) for (const c of range(v, b[at + 1])) c.bg = shd(b, at + 2); break;
      case 0xd634: case 0xd632: if (n >= 6 && b[at + 3] === 3 && b[at + 2] & 10) { const w = u16(b, at + 4) / 20; if (op === 0xd634) t.pad = w; else for (const c of range(v, b[at + 1])) c.pad = w; } break; case 0xd660: if (n >= 10) t.bg = shd(b, at); break;
    }
  }
  if (left !== null) t.left = left - t.gap;
}
