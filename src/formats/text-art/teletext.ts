import type { Bytes, Opened, Page } from '../../core/types.ts';
import { unpack } from './glyphs.ts';

const RAINBOW = [0x000000, 0xff0000, 0x00ff00, 0xffff00, 0x0000ff, 0xff00ff, 0x00ffff, 0xffffff], CW = 12, CH = 20, BIG = 2;
// National characters stand in for these: # $ @ [ \ ] ^ _ ` { | } ~
const SPOT = [0x23, 0x24, 0x40, 0x5b, 0x5c, 0x5d, 0x5e, 0x5f, 0x60, 0x7b, 0x7c, 0x7d, 0x7e], NATION = ['£$@←½→↑#─¼‖¾÷', '#$§ÄÖÜ^_°äöüß', '#¤ÉÄÖÅÜ_éäöåü', '£$é°ç→↑#ùàòèì', 'éïàëêùî#èâôûç', 'ç$¡áéíóú¿üñèà', '#ůčťžýířéáěúš', '#$@[\\]^_`{|}~'];
const national = (c: number, lang: number) => { const i = SPOT.indexOf(c); return i < 0 ? c === 127 ? 0x25a0 : c : NATION[lang]?.codePointAt(i) ?? c; };

type Dots = Uint8Array;   // 12 x 20, one byte a point
let font: Promise<Map<number, Dots>> | null = null;
/** Five by nine dots, doubled, with half dots put into the corners of diagonals: what the chip in the television did. */
export const letters = () => font ??= import('./data-teletext.ts').then(async m => {
  const b = await unpack(m.default), v = new DataView(b.buffer, b.byteOffset, b.length), n = v.getUint16(0, true), out = new Map<number, Dots>();
  for (let i = 0; i < n; i++) {
    const at = 2 + n * 2 + i * 9, on = (r: number, c: number) => r >= 0 && r < 9 && c >= 0 && c < 5 && !!(b[at + r] >> 4 - c & 1), d = new Uint8Array(CW * CH);
    for (let r = 0; r < 9; r++) for (let c = 0; c < 5; c++) for (let q = 0; q < 4; q++) { const dy = q >> 1 ? 1 : -1, dx = q & 1 ? 1 : -1; if (on(r, c) || on(r + dy, c) && on(r, c + dx) && !on(r + dy, c + dx)) d[((r + 1) * 2 + (q >> 1)) * CW + (c + 1) * 2 + (q & 1)] = 1; }
    out.set(v.getUint16(2 + i * 2, true), d);
  } return out;
});
const blocks = new Map<number, Dots>();
/** Six blocks, two by three; apart when separated. */
function mosaic(bits: number, apart: boolean): Dots { const k = bits | (apart ? 64 : 0); let d = blocks.get(k); if (d) return d; d = new Uint8Array(CW * CH); const Y = [0, 6, 14, 20]; for (let i = 0; i < 6; i++) if (bits >> i & 1) for (let y = Y[i >> 1] + 0; y < Y[(i >> 1) + 1] - (apart ? 2 : 0); y++) for (let x = (i & 1) * 6 + (apart ? 2 : 0); x < (i & 1) * 6 + 6; x++) d[y * CW + x] = 1; blocks.set(k, d); return d; }
const sextant = (c: number) => c & 31 | (c & 64) >> 1;

class Screen {
  px: Uint32Array; readonly rows: number;
  constructor(rows: number) { this.rows = rows; this.px = new Uint32Array(40 * CW * rows * CH).fill(0xff000000); }
  /** sx, sy: which half of a double character this is; 0 when it is not double. */
  cell(x: number, y: number, d: Dots | undefined, f: number, b: number, tall = 0, wide = 0, line = false) { const F = swap(RAINBOW[f]), B = swap(RAINBOW[b]), W = 40 * CW; for (let r = 0; r < CH; r++) { const q = tall ? (r >> 1) + (tall === 2 ? CH / 2 : 0) : r; let p = (y * CH + r) * W + x * CW; for (let c = 0; c < CW; c++) this.px[p++] = d && d[q * CW + (wide ? (c >> 1) + (wide === 2 ? CW / 2 : 0) : c)] || line && q >= CH - 2 ? F : B; } }
  image() { const W = 40 * CW, H = this.rows * CH, out = new Uint32Array(W * BIG * H * BIG); for (let y = 0; y < H * BIG; y++) for (let x = 0, p = y * W * BIG, s = (y / BIG | 0) * W; x < W; x++, s++) for (let k = 0; k < BIG; k++) out[p++] = this.px[s]; return { w: W * BIG, h: H * BIG, rgba: new Uint8Array(out.buffer) }; }
}
const swap = (c: number) => (0xff000000 | (c & 255) << 16 | c & 0xff00 | c >> 16) >>> 0;

/** Rows of 40 codes, as sent. The codes below 32 change how the rest of their row looks. */
async function draw(rows: (Uint8Array | null)[], lang: number) {
  const face = await letters(), s = new Screen(25); let under: Uint8Array | null = null, text = '';
  for (let y = 0; y < 25; y++) {
    const row = rows[y]; let line = ''; const below = under; under = null; if (!row && !below) { text += '\n'; continue; }
    if (below) { text += '\n'; continue; }   // drawn already, by the tall row above
    let f = 7, b = 0, g = false, apart = false, hold = false, tall = false, conceal = false, last = 0, lastApart = false; const twice = row!.some(c => (c & 127) === 13);
    for (let x = 0; x < 40; x++) {
      const c = row![x] & 127; if (c === 9 || c === 0x18) conceal = c === 0x18 ? true : conceal; else if (c === 0x19) apart = false; else if (c === 0x1a) apart = true; else if (c === 0x1c) b = 0; else if (c === 0x1d) b = f; else if (c === 0x1e) hold = true; else if (c === 0x0c) { if (tall) last = 0; tall = false; }
      let d: Dots | undefined, ch = ' ';
      if (c < 32) { if (hold && g && last) d = mosaic(sextant(last), lastApart); } else if (g && (c < 64 || c >= 96)) { d = mosaic(sextant(c), apart); last = c; lastApart = apart; ch = c === 32 ? ' ' : c === 127 ? '█' : String.fromCodePoint(0x1fb00 + Math.max(0, sextant(c) - 1 - (sextant(c) > 21 ? 1 : 0) - (sextant(c) > 42 ? 1 : 0))); } else { const u = national(c, lang); d = face.get(u) ?? face.get(c); ch = String.fromCodePoint(u); }
      if (conceal) { line += '?'; d = undefined; } else line += ch;
      s.cell(x, y, d, f, b, tall ? 1 : 0); if (twice && y < 24) s.cell(x, y + 1, tall ? d : undefined, f, b, tall ? 2 : 0);
      if (c < 8) { f = c || f; g = false; conceal = false; last = 0; } else if (c === 13) { if (!tall) last = 0; tall = true; } else if (c >= 0x10 && c < 0x18) { f = c & 7 || f; g = true; conceal = false; } else if (c === 0x1f) hold = false;
    }
    if (twice) under = row!; text += line.replace(/\?+/g, m => ' '.repeat(m.length)).trimEnd() + '\n';
  }
  return { ...s.image(), text };
}

interface Sheet { name: string; lang: number; rows: (Uint8Array | null)[] }
const blank = (): Sheet => ({ name: '', lang: 0, rows: Array.from({ length: 25 }, () => null) }), used = (s: Sheet) => s.rows.some((r, i) => i && r?.some(c => (c & 127) > 32));
const fill = (b: ArrayLike<number>) => { const r = new Uint8Array(40).fill(32); for (let i = 0; i < Math.min(40, b.length); i++) r[i] = b[i]; return r; };

async function result(list: Sheet[], facts: Opened['facts']): Promise<Opened> {
  const all = list.filter(used); if (!all.length) throw new Error('no pages'); const pic = await draw(all[0].rows, all[0].lang), W = 600, H = 500;
  if (all.length === 1) return { view: { kind: 'image', w: pic.w, h: pic.h, rgba: pic.rgba, aspect: 1.2 }, facts, also: [{ name: 'Text', view: { kind: 'text', text: pic.text, lang: 'text' } }] };
  return { view: { kind: 'pages', count: all.length, size: [W, H] }, facts: { ...facts, Pages: all.length }, page: async i => { const p = await draw(all[i].rows, all[i].lang); return { w: W, h: H, image: { w: p.w, h: p.h, rgba: p.rgba }, name: all[i].name } satisfies Page; } };
}

export async function tti(b: Bytes): Promise<Opened> {
  const list: Sheet[] = []; let cur = blank(), seen = 0, title = '', number = ''; const flush = () => { if (used(cur)) list.push(cur); };
  const latin = (a: number, z: number) => { let s = ''; for (let i = a; i < z; i++) s += String.fromCharCode(b[i]); return s; };
  for (let i = 0; i < b.length;) {
    let e = i; while (e < b.length && b[e] !== 10 && !(b[e] === 13 && (b[e + 1] === 10 || b[e + 1] === undefined))) e++; const k = latin(i, i + 3); let next = e; while (b[next] === 13) next++; if (b[next] === 10) next++; const rest = () => latin(i + 3, e).trim();
    if (k === 'PN,') { const n = rest(); if (cur.rows.some(Boolean)) { flush(); cur = { ...blank(), lang: cur.lang }; } cur.name = n.length > 3 ? `${n.slice(0, 3)}/${+n.slice(3) || 1}` : n; number ||= n.slice(0, 3); seen++; } else if (k === 'DE,') title ||= rest(); else if (k === 'PS,') cur.lang = (parseInt(rest(), 16) || 0) >> 7 & 7;
    else if (k === 'OL,') { let p = i + 3, y = 0; while (b[p] >= 48 && b[p] < 58) y = y * 10 + b[p++] - 48; p++; const r: number[] = []; for (; p < e && r.length < 40; p++) { const c = b[p]; if (c === 27 && p + 1 < e) r.push(b[++p] & 31); else if (c === 0xc2 && b[p + 1] >= 0x80 && b[p + 1] < 0xa0) r.push(b[++p] & 31); else r.push(c >= 0x80 ? c & 127 : c); } if (y < 25) { cur.rows[y] = fill(r); seen++; } }
    i = Math.max(next, i + 1);
  }
  flush(); if (!seen) throw new Error('no teletext pages'); for (const s of list) { const h = s.rows[0] ?? fill([]); if (!h.slice(8).some(c => c > 32)) { const t = `   P${s.name.slice(0, 3)}  `; for (let i = 0; i < 8; i++) h[i] = t.charCodeAt(i); s.rows[0] = h; } }
  return result(list, { Page: number || undefined, Title: title || undefined });
}

const HAM = [0x15, 0x02, 0x49, 0x5e, 0x64, 0x73, 0x38, 0x2f, 0xd0, 0xc7, 0x8c, 0x9b, 0xa1, 0xb6, 0xfd, 0xea], unham = (() => { const t = new Int8Array(256).fill(-1); for (let v = 0; v < 16; v++) { t[HAM[v]] = v; for (let k = 0; k < 8; k++) t[HAM[v] ^ 1 << k] = v; } return t; })();
export const isPackets = (b: Bytes) => { const n = Math.min(24, Math.floor(b.length / 42)); if (n < 2) return false; let ok = 0; for (let i = 0; i < n; i++) if (unham[b[i * 42]] >= 0 && unham[b[i * 42 + 1]] >= 0 && HAM.includes(b[i * 42])) ok++; return ok >= n * .9; };
export async function packets(b: Bytes): Promise<Opened> {
  if (!isPackets(b)) throw new Error('not teletext packets'); const open = new Map<number, Sheet>(), all = new Map<string, Sheet>(), n = Math.floor(b.length / 42);
  for (let i = 0; i < n; i++) {
    const p = i * 42, a = unham[b[p]], c = unham[b[p + 1]]; if (a < 0 || c < 0) continue; const mag = a & 7 || 8, y = a >> 3 | c << 1, d = b.subarray(p + 2, p + 42);
    if (y === 0) { const h = Array.from(d.subarray(0, 8), v => unham[v]); if (h.some(v => v < 0)) continue; const page = h[1] * 16 + h[0]; if (page === 255) { open.delete(mag); continue; } const sub = h[2] | (h[3] & 7) << 4 | h[4] << 8 | (h[5] & 3) << 12, key = `${mag}${page.toString(16).padStart(2, '0')}/${sub.toString(16)}`, bits = h[7] >> 1; let s = all.get(key); if (!s) { if (all.size > 4000) break; all.set(key, s = { ...blank(), name: key.replace(/\/0$/, ''), lang: (bits & 1) << 2 | bits & 2 | bits >> 2 & 1 }); } const r = fill(Array.from(d, v => v & 127)); const t = `   P${mag}${page.toString(16).padStart(2, '0')} `; for (let k = 0; k < 8; k++) r[k] = t.charCodeAt(k); s.rows[0] = r; open.set(mag, s); }
    else if (y < 25) { const s = open.get(mag); if (s) s.rows[y] = fill(Array.from(d, v => v & 127)); }
  }
  return result([...all.entries()].sort(([a], [b]) => a < b ? -1 : 1).map(([, s]) => s), {});
}
const table = (b: Bytes, lang = 0): Sheet => ({ name: '', lang, rows: Array.from({ length: 25 }, (_, y) => y * 40 < b.length ? fill(Array.from(b.subarray(y * 40, y * 40 + 40), c => c & 127)) : null) });
export async function ep1(b: Bytes): Promise<Opened> { if (b[0] !== 0xfe || b.length < 1008 || b.length > 6000) throw new Error('not an EP1 page'); return result([table(b.subarray(b.length - 1002, b.length - 2), b[2] === 13 && b[3] === 0xc2 ? 1 : 0)], {}); }
/** A screen of the BBC Micro as it lies in memory: 25 rows of 40. */
export async function mode7(b: Bytes): Promise<Opened> { if (b.length < 960 || b.length > 1024) throw new Error('not a teletext screen'); let odd = 0; for (const c of b.subarray(0, 1000)) if (c === 0 || c === 255) odd++; if (odd > 300) throw new Error('not a teletext screen'); return result([table(b.subarray(0, 1000))], {}); }

interface Spot { c: number; set: number; f: number; b: number; inv: boolean; line: boolean; hide: boolean; tall: number; wide: number; mark: boolean; acc: number }
/** Minitel pages: a stream that moves a cursor over 40 by 25. */
export async function videotex(b: Bytes): Promise<Opened> {
  const face = await letters(), g: (Spot | null)[] = Array(1000).fill(null); let x = 0, y = 1, set = 0, f = 7, bg = 0, inv = false, line = false, hide = false, tall = false, wide = false, said = false, last: [number, number] = [32, 0], marks = 0, odd = 0;
  const calm = () => { set = 0; f = 7; bg = 0; inv = line = hide = tall = wide = said = false; }, G2: Record<number, string> = { 0x23: '£', 0x24: '$', 0x26: '#', 0x27: '§', 0x2c: '←', 0x2d: '↑', 0x2e: '→', 0x2f: '↓', 0x30: '°', 0x31: '±', 0x38: '÷', 0x3c: '¼', 0x3d: '½', 0x3e: '¾', 0x6a: 'Œ', 0x7a: 'œ', 0x7b: 'ß' }, ACC: Record<number, string> = { 0x41: '\u0300', 0x42: '\u0301', 0x43: '\u0302', 0x48: '\u0308', 0x4b: '\u0327' };
  const put = (c: number, k: number) => {
    const w = wide && k === 0 && x < 39 ? 2 : 1, h = tall && k === 0 && y > 1 ? 2 : 1, mark = k === 0 && c === 32 && said; for (let q = 0; q < h; q++) for (let p = 0; p < w; p++) g[(y - q) * 40 + x + p] = { c, set: k, f, b: bg, inv, line, hide, tall: h === 2 ? 2 - q : 0, wide: w === 2 ? p + 1 : 0, mark, acc: 0 };
    last = [c, k]; x += w; if (x > 39) { x = 0; if (y) y = y >= 24 ? 1 : y + 1; }
  };
  for (let i = 0; i < b.length; i++) {
    const c = b[i] & 127;
    if (c >= 32) { put(set === 1 ? c : c, set); continue; }
    if (c === 8) { if (--x < 0) { x = 39; y = y > 1 ? y - 1 : 24; } } else if (c === 9) { if (++x > 39) { x = 0; y = y < 24 ? y + 1 : 1; } } else if (c === 10) y = y ? y < 24 ? y + 1 : 1 : 1; else if (c === 11) y = y > 1 ? y - 1 : 24; else if (c === 12) { g.fill(null, 40); x = 0; y = 1; calm(); marks++; } else if (c === 13) x = 0; else if (c === 14) { set = 1; line = tall = wide = false; } else if (c === 15) set = 0; else if (c === 18) { const n = (b[++i] & 127) - 64; for (let k = 0; k < Math.min(63, n); k++) put(last[0], last[1]); } else if (c === 24) { const X = x, Y = y; for (let k = x; k < 40; k++) g[y * 40 + k] = { c: 32, set: 0, f, b: bg, inv, line, hide, tall: 0, wide: 0, mark: true, acc: 0 }; x = X; y = Y; } else if (c === 30) { x = 0; y = 1; calm(); marks++; }
    else if (c === 31) { const r = b[++i] & 127; if (r === 0x23) { while (i + 1 < b.length && b[i + 1] !== 31) i++; continue; } const q = b[++i] & 127; if (r >= 64 && q >= 65) { y = Math.min(24, r - 64); x = Math.min(39, q - 65); } else if (r >= 48 && r < 52 && q >= 48 && q < 58) { y = Math.min(24, (r - 48) * 10 + q - 48); x = 0; } calm(); marks++; }
    else if (c === 25) { const a = b[++i] & 127; if (ACC[a]) { const base = b[++i] & 127, one = (String.fromCharCode(base) + ACC[a]).normalize('NFC'); put(one.length === 1 ? one.charCodeAt(0) : base, 0); } else if (G2[a]) put(G2[a].charCodeAt(0), 0); }
    else if (c === 27) {
      const k = b[++i] & 127; if (k === 0x5b) { let s = ''; while (i + 1 < b.length && s.length < 16) { const v = b[++i] & 127; s += String.fromCharCode(v); if (v >= 64) break; } const m = /^(\d*)(?:;(\d*))?([A-Z])$/i.exec(s), n = Math.max(1, +(m?.[1] || 1)); if (m) { const o = m[3]; if (o === 'H') { y = Math.min(24, n); x = Math.min(39, Math.max(0, +(m[2] || 1) - 1)); } else if (o === 'A') y = Math.max(1, y - n); else if (o === 'B') y = Math.min(24, y + n); else if (o === 'C') x = Math.min(39, x + n); else if (o === 'D') x = Math.max(0, x - n); else if (o === 'J' && m[1] === '2') g.fill(null, 40); else if (o === 'K') g.fill(null, y * 40 + x, y * 40 + 40); } }
      else if (k >= 0x40 && k < 0x48) { f = k & 7; marks++; } else if (k >= 0x50 && k < 0x58) { bg = k & 7; said = true; marks++; } else if (k === 0x4c) tall = wide = false; else if (k === 0x4d) { tall = true; wide = false; } else if (k === 0x4e) { wide = true; tall = false; } else if (k === 0x4f) tall = wide = true; else if (k === 0x58) hide = said = true; else if (k === 0x5f) { hide = false; said = true; } else if (k === 0x59) { line = false; said = true; } else if (k === 0x5a) line = said = true; else if (k === 0x5c) inv = false; else if (k === 0x5d) inv = true; else if (k >= 0x39 && k <= 0x3b) i += k - 0x38; else if (k === 0x23) i += 2; else if (k < 0x30 && k >= 0x20) i++;
    } else if (![0, 5, 7, 17, 20, 4, 19, 22].includes(c)) odd++; else if (c === 19) i++;
  }
  if (marks < 2 || odd > b.length * .02 || !g.some(Boolean)) throw new Error('not a Minitel page'); const s = new Screen(25), words: string[] = [];
  for (let r = 0; r < 25; r++) { let zone = 0, under = false, veil = false, t = ''; for (let q = 0; q < 40; q++) {
    const e = g[r * 40 + q]; if (!e) { zone = 0; under = veil = false; t += ' '; continue; } if (e.set === 1) { zone = e.b; under = false; veil = e.hide; } else if (e.mark) { zone = e.b; under = e.line; veil = e.hide; }
    const F = e.inv && e.set === 0 ? zone : e.f, B = e.inv && e.set === 0 ? e.f : zone, u = e.c === 0x5e ? 0x2191 : e.c === 0x60 ? 0x2500 : e.c === 0x7b || e.c === 0x7c || e.c === 0x7d ? 0x7c : e.c === 0x7e ? 0xaf : e.c; const d = veil && e.hide ? undefined : e.set === 1 ? mosaic(e.c === 0x5f ? 63 : sextant(e.c), e.line) : e.c === 127 ? mosaic(63, false) : face.get(u) ?? face.get(u < 128 ? u : 63);
    s.cell(q, r, d, F, B, e.tall, e.wide, under && e.set === 0); t += e.set === 1 ? sextant(e.c) ? '▒' : ' ' : e.wide === 2 || e.tall === 1 ? ' ' : String.fromCodePoint(e.c); } words.push(t.trimEnd()); }
  const p = s.image(), GREY = [0, 128, 179, 230, 102, 153, 204, 255], soft = new Map(RAINBOW.map((c, i) => [swap(c), swap(GREY[i] * 0x10101)])), grey = Uint32Array.from(new Uint32Array(p.rgba.buffer), c => soft.get(c)!); return { view: { kind: 'image', ...p, aspect: 1.2 }, facts: {}, also: [{ name: 'As on the Minitel', view: { kind: 'image', w: p.w, h: p.h, rgba: new Uint8Array(grey.buffer), aspect: 1.2 } }, { name: 'Text', view: { kind: 'text', text: words.join('\n').trim() + '\n', lang: 'text' } }] };
}
