// Small consoles that never were, and small game makers: PICO-8, TIC-80, Bitsy, PuzzleScript.
import { decodeText, inflate, Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, View } from '../../core/types.ts';
import { colour, cut, lay, pix, plural, png, source, wall, type J, type Pix, type Shown } from './kit.ts';

const pal = (s: string) => s.split(' ').map(h => colour(h).slice(0, 3));
const PICO = pal('000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8 ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa 291814 111d35 422136 125359 742f29 49333b a28879 f3ef7d be1250 ff6c24 a8e72e 00b543 065ab5 754665 ff6e59 ff9d81');
/** Pixels by colour number; `clear` stays empty. */
export function dots(w: number, h: number, at: (i: number) => number, p: number[][], clear = -1): Pix { const o = pix(w, h); for (let i = 0; i < w * h; i++) { const c = at(i), q = p[c]; if (c === clear || !q) continue; o.rgba.set(q, i * 4); o.rgba[i * 4 + 3] = 255; } return o; }
const backed = (p: Pix, c: number[]): Pix => { const o = pix(p.w, p.h); for (let i = 0; i < o.rgba.length; i += 4) { o.rgba.set(c, i); o.rgba[i + 3] = 255; } lay(o, p); return o; };
/** A map of tiles, cut to the part that is used. Whole screens are kept whole. */
function plan(at: (x: number, y: number) => number, W: number, H: number, sheet: Pix, cols: number, sx: number, sy: number, back: number[]): Pix | null {
  let x1 = 0, y1 = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (at(x, y)) { x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); } if (!x1) return null; const w = Math.min(W, Math.ceil(x1 / sx) * sx), h = Math.min(H, Math.ceil(y1 / sy) * sy), o = pix(w * 8, h * 8), kept = new Map<number, Pix>();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = at(x, y); if (!t) continue; let p = kept.get(t); if (!p) kept.set(t, p = cut(sheet, t % cols * 8, Math.floor(t / cols) * 8, 8, 8)); lay(o, p, x * 8, y * 8); } return backed(o, back);
}

/* PICO-8 */
const OLD = '\n 0123456789abcdefghijklmnopqrstuvwxyz!#%(){}[]<>+=/*:;.,~_', HIGH = '▮■□⁙⁘‖◀▶「」¥•、。゛゜';
const p8scii = (b: Bytes) => { let s = ''; const from127 = '○█▒🐱⬇️░✽●♥☉웃⌂⬅️😐♪🅾️◆…➡️★⧗⬆️ˇ∧❎▤▥あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんっゃゅょアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲンッャュョ◜◝', high = [...from127.replace(/\ufe0f/g, '')]; for (const c of b) s += c === 9 || c === 10 || c > 31 && c < 127 ? String.fromCharCode(c) : c > 126 ? high[c - 127] ?? '' : c >= 16 ? HIGH[c - 16] : ''; return s; };
export function p8code(b: Bytes): string {
  const r = new Reader(b, false); if (r.v.getUint32(0) === 0x00707861) {
    r.seek(4); const n = r.u16(); r.skip(2); const out = new Uint8Array(n), mtf = Array.from({ length: 256 }, (_, i) => i); let bit = 64, o = 0; const one = () => { const p = bit >> 3; if (p >= b.length) throw new Error('cut short'); return b[p] >> (bit++ & 7) & 1; }, bits = (k: number) => { let v = 0; for (let i = 0; i < k; i++) v |= one() << i; return v; };
    try { while (o < n) if (one()) { let k = 4; while (one()) if (++k > 8) throw new Error('bad code'); const i = bits(k) + (1 << k) - 16, c = mtf[i]; if (c === undefined) throw new Error('bad code'); mtf.splice(i, 1); mtf.unshift(c); out[o++] = c; } else { const k = one() ? one() ? 5 : 10 : 15, d = bits(k) + 1; if (k === 10 && d === 1) { for (let c = bits(8); c && o < n; c = bits(8)) out[o++] = c; } else { let l = 3, q; do { q = bits(3); l += q; } while (q === 7); while (l-- > 0 && o < n) { out[o] = out[o - d]; o++; } } } } catch { /* keep what came out */ } return p8scii(out.subarray(0, o));
  }
  if (r.v.getUint32(0) === 0x3a633a00) { r.seek(4); const n = r.u16(), out: number[] = []; r.skip(2); while (out.length < n && r.left > 0) { const c = r.u8(); if (!c) out.push(r.left ? r.u8() : 0); else if (c < 0x3c) out.push(OLD.charCodeAt(c - 1)); else { if (!r.left) break; const e = r.u8(), d = (c - 0x3c) * 16 + (e & 15), l = (e >> 4) + 2; for (let i = 0; i < l; i++) out.push(out[out.length - d] ?? 32); } } return p8scii(Uint8Array.from(out)); }
  const z = b.indexOf(0); return p8scii(z < 0 ? b : b.subarray(0, z));
}
/** The console's own music, as notes: four voices that follow the order of the patterns. */
function p8music(m: Uint8Array): View | null {
  const tracks = Array.from({ length: 4 }, (_, i) => ({ name: `Voice ${i + 1}`, notes: [] as { t: number; d: number; n: number; v: number }[], program: 80 })), TICK = 183 / 22050; let t = 0, any = false;
  for (let p = 0; p < 64 && t < 600; p++) {
    const ch = [0, 1, 2, 3].map(c => m[0x3100 + p * 4 + c]), on = ch.map(c => !(c & 64)); if (!on.some(Boolean)) { if (any) break; continue; } any = true; let len = 0;
    ch.forEach((c, k) => { if (!on[k]) return; const s = 0x3200 + (c & 63) * 68, sp = Math.max(1, m[s + 65]) * TICK, a = m[s + 66], b = m[s + 67], n = a && !b ? Math.min(32, a) : 32; if (!len) len = n * sp; for (let i = 0; i < n; i++) { const w = m[s + i * 2] | m[s + i * 2 + 1] << 8, v = w >> 9 & 7, f = w >> 12 & 7; if (v) { const last = tracks[k].notes.at(-1), pitch = (w & 63) + 36, noise = (w >> 6 & 7) === 6; if (noise) continue; if (last && last.n === pitch && Math.abs(last.t + last.d - t - i * sp) < 1e-6 && f !== 5) last.d += sp; else tracks[k].notes.push({ t: t + i * sp, d: sp, n: pitch, v: v / 7 }); } } }); t += len; if (ch[1] & 128 || ch[2] & 128) break;
  }
  const full = tracks.filter(k => k.notes.length); return full.length ? { kind: 'notes', tracks: full, length: t } : null;
}
function p8show(m: Uint8Array, code: string, face: Pix | null, shown: string): Opened {
  const px = (i: number) => m[i >> 1] >> (i & 1 ? 4 : 0) & 15, sheet = dots(128, 128, px, PICO), clear = dots(128, 128, px, PICO, 0), used = m.subarray(0, 0x2000).some(v => v), top = m.subarray(0x2000, 0x3000), low = m.subarray(0x1000, 0x2000), both = low.some(v => v) && top.subarray(0xe00).some(v => v) && !top.some(v => v > 127);
  const world = plan((x, y) => y < 32 ? top[y * 128 + x] : low[(y - 32) * 128 + x], 128, both ? 64 : 32, clear, 16, 16, 16, PICO[0]), list: Shown[] = []; if (face) list.push({ p: face, name: shown, scale: face.w === 128 ? 2 : 1.6 }); if (used) list.push({ p: sheet, name: 'Sprites', scale: 2 }); if (world) list.push({ p: world, name: 'Map', scale: 2 });
  const words = code.split('\n').slice(0, 2).filter(l => /^--/.test(l)).map(l => l.replace(/^--\[*\s*/, '').trim()).filter(Boolean), facts = { Title: words[0], By: words[1]?.replace(/^by\s+/i, ''), Lines: code ? code.trimEnd().split('\n').length : undefined }, lua: View = { kind: 'text', text: code, lang: 'lua' }, music = p8music(m);
  if (!list.length) { if (!code.trim()) throw new Error('This cartridge is empty.'); return { view: lua, facts }; } const also = [...code.trim() ? [{ name: 'Code', view: lua }] : [], ...music ? [{ name: 'Music', view: music }] : []];
  return wall(list, { facts, also }, 1e4);
}
export function p8(b: Bytes): Opened {
  const t = decodeText(b).replace(/\r\n?/g, '\n'), part = new Map<string, string[]>(); if (!/^pico-8 cartridge/.test(t)) throw new Error('not a PICO-8 cartridge'); let k = '';
  for (const l of t.split('\n')) { const s = /^__(\w+)__$/.exec(l); if (s) part.set(k = s[1], []); else part.get(k)?.push(l); }
  const m = new Uint8Array(0x4300), hex = (c: string) => { const v = parseInt(c, 32); return v >= 0 ? v : 0; };
  (part.get('gfx') ?? []).slice(0, 128).forEach((l, y) => { for (let x = 0; x < 128 && x < l.length; x++) m[y * 64 + (x >> 1)] |= (hex(l[x]) & 15) << (x & 1 ? 4 : 0); });
  const raw = (n: string, at: number, w: number, h: number) => (part.get(n) ?? []).slice(0, h).forEach((l, y) => { for (let x = 0; x < w && x * 2 + 1 < l.length; x++) m[at + y * w + x] = parseInt(l.slice(x * 2, x * 2 + 2), 16) || 0; }); raw('map', 0x2000, 128, 32); raw('gff', 0x3000, 128, 2);
  (part.get('sfx') ?? []).slice(0, 64).forEach((l, i) => { const o = 0x3200 + i * 68; for (let n = 0; n < 32; n++) { const q = l.slice(8 + n * 5, 13 + n * 5); if (q.length < 5) break; const wave = parseInt(q[2], 16), w = (parseInt(q.slice(0, 2), 16) & 63) | (wave & 7) << 6 | (parseInt(q[3], 16) & 7) << 9 | (parseInt(q[4], 16) & 7) << 12 | (wave > 7 ? 0x8000 : 0); m[o + n * 2] = w & 255; m[o + n * 2 + 1] = w >> 8; } for (let q = 0; q < 4; q++) m[o + 64 + q] = parseInt(l.slice(q * 2, q * 2 + 2), 16) || 0; });
  m.fill(0x40, 0x3100, 0x3200); (part.get('music') ?? []).filter(Boolean).slice(0, 64).forEach((l, i) => { const f = parseInt(l.slice(0, 2), 16) || 0; for (let c = 0; c < 4; c++) { const v = parseInt(l.slice(3 + c * 2, 5 + c * 2), 16); m[0x3100 + i * 4 + c] = (Number.isNaN(v) ? 0x40 : v & 127) | (f >> c & 1) << 7; } });
  const L = part.get('label')?.slice(0, 128).join('') ?? '', face = L.length === 16384 ? dots(128, 128, i => hex(L[i]), PICO) : null; return p8show(m, (part.get('lua') ?? []).join('\n').replace(/\n+$/, '\n'), face, 'Cover');
}
export async function p8png(b: Bytes): Promise<Opened> {
  const p = await png(b); if (p.w !== 160 || p.h !== 205) throw new Error('not a cartridge'); const m = new Uint8Array(0x8020); for (let i = 0; i < m.length; i++) { const q = i * 4, d = p.rgba; m[i] = (d[q + 3] & 3) << 6 | (d[q] & 3) << 4 | (d[q + 1] & 3) << 2 | d[q + 2] & 3; }
  if (!m[0x8000] && !m.subarray(0x4300, 0x4310).some(v => v)) throw new Error('an ordinary picture'); return p8rom(m, p);
}
export function p8rom(m: Bytes, face: Pix | null = null): Opened { if (m.length < 0x8000) throw new Error('not a cartridge'); const code = p8code(m.subarray(0x4300, 0x8000)); if (/[^\t\n\x20-\uffff\ud800-\udfff]/.test(code)) throw new Error('not a cartridge'); return p8show(Uint8Array.from(m.subarray(0, 0x4300)), code, face, 'Cartridge'); }

/* TIC-80 */
const SWEETIE = '1a1c2c 5d275d b13e53 ef7d57 ffcd75 a7f070 38b764 257179 29366f 3b5dc9 41a6f6 73eff7 f4f4f4 94b0c2 566c86 333c57', DB16 = '140c1c 442434 30346d 4e4a4e 854c30 346524 d04648 757161 597dce d27d2c 8595a1 6daa2c d2aa99 6dc2ca dad45e deeed6';
interface Bank { tiles?: Bytes; sprites?: Bytes; map?: Bytes; pal?: Bytes; screen?: Bytes }
function ticShow(banks: Bank[], code: string, lang: string, old: boolean, cover: Bytes | null): Opened {
  const list: Shown[] = [], first = banks.find(Boolean)?.pal, many = banks.filter(b => b && (b.tiles || b.sprites || b.map)).length > 1; let also: { name: string; view: View }[] = [];
  banks.forEach((b, n) => {
    const q = b.pal ?? first, P = q && q.length >= 48 && q.some(v => v) ? Array.from({ length: 16 }, (_, i) => [...q.subarray(i * 3, i * 3 + 3)]) : pal(old ? DB16 : SWEETIE), tag = many ? ` ${n + 1}` : '', nib = (d: Bytes, i: number) => (d[i >> 1] ?? 0) >> (i & 1 ? 4 : 0) & 15, sheet = (d: Bytes) => dots(128, 128, i => { const x = i & 127, y = i >> 7; return nib(d, ((y >> 3) * 16 + (x >> 3)) * 64 + (y & 7) * 8 + (x & 7)); }, P);
    if (b.screen?.some(v => v)) list.push({ p: dots(240, 136, i => nib(b.screen!, i), P), name: many ? `Screen${tag}` : 'Cover', scale: 2 }); if (b.tiles?.some(v => v)) list.push({ p: sheet(b.tiles), name: `Tiles${tag}`, scale: 2 }); if (b.sprites?.some(v => v)) list.push({ p: sheet(b.sprites), name: `Sprites${tag}`, scale: 2 });
    if (b.map && b.tiles) { const w = plan((x, y) => b.map![y * 240 + x] ?? 0, 240, 136, sheet(b.tiles), 16, 30, 17, P[0]); if (w) list.push({ p: w, name: `Map${tag}`, scale: 2 }); }
  });
  const say = (k: string) => new RegExp(`^\\W+${k}:\\s*(.+)$`, 'm').exec(code.slice(0, 3000))?.[1].trim(), facts = { Title: say('title'), By: say('author'), About: say('desc'), Lines: code ? code.trimEnd().split('\n').length : undefined }, text: View = { kind: 'text', text: code, lang }; if (code.trim()) also = [{ name: 'Code', view: text }];
  if (cover) also.push({ name: 'Cover', view: { kind: 'image', w: 240, h: 136, blob: { type: 'image/gif', data: cover } } }); if (list.length) return wall(list, { facts, also }, 1e4); if (!code.trim()) throw new Error('This cartridge is empty.'); return { view: text, facts };
}
const LANG: Record<string, string> = { js: 'javascript', moon: 'moonscript', fennel: 'fennel', wren: 'wren', squirrel: 'squirrel', ruby: 'ruby', python: 'python', scheme: 'scheme', janet: 'janet', lua: 'lua' };
const langOf = (c: string) => LANG[/^\W+script:\s*(\w+)/m.exec(c.slice(0, 3000))?.[1] ?? 'lua'] ?? 'lua';
export async function tic(b: Bytes): Promise<Opened> {
  const r = new Reader(b), banks: Bank[] = Array.from({ length: 8 }, () => ({})), code: Bytes[] = []; let old = true, zip = '', cover: Bytes | null = null, good = 0;
  while (r.left >= 4) { const h = r.u8(), k = h & 31, n = h >> 5; let size = r.u16(); r.skip(1); if (!size && (k === 5 || k === 19)) size = 65536; if (size > r.left || k > 20 || !k) { if (good && r.left < 4) break; if (!good || size > r.left && k !== 5) throw new Error('not a TIC-80 cartridge'); size = Math.min(size, r.left); } const d = r.bytes(size), B = banks[n]; good++;
    if (k === 1) B.tiles = d; else if (k === 2) B.sprites = d; else if (k === 3 && d[0] === 0x47) cover = d; else if (k === 4) B.map = d; else if (k === 5) code[n] = d; else if (k === 12) B.pal = d; else if (k === 16) zip = decodeText(await inflate(d, 'deflate', 1 << 20)); else if (k === 17) old = false; else if (k === 18) B.screen = d; }
  if (!good) throw new Error('not a TIC-80 cartridge'); const text = zip || [...code].reverse().filter(Boolean).map(d => decodeText(d.subarray(0, d.indexOf(0) < 0 ? d.length : d.indexOf(0)))).join(''); return ticShow(banks, text, langOf(text), old, cover);
}
export async function ticPng(b: Bytes): Promise<Opened> { const r = new Reader(b, false, 8); while (r.left >= 12) { const n = r.u32(), k = r.str(4), d = r.bytes(n); r.skip(4); if (k === 'caRt') return tic(await inflate(d, 'deflate', 1 << 24)); } throw new Error('no cartridge in this picture'); }
export function ticText(b: Bytes): Opened {
  const t = decodeText(b).replace(/\r\n?/g, '\n'), banks: Bank[] = Array.from({ length: 8 }, () => ({})), LEN: J = { TILES: ['tiles', 32, 256, 1], SPRITES: ['sprites', 32, 256, 1], MAP: ['map', 240, 136, 1], PALETTE: ['pal', 48, 1, 0], SCREEN: ['screen', 120, 136, 1] }; let any = false, end = t.length;
  for (const m of t.matchAll(/^(?:--|\/\/|;;|#) <([A-Z]+)(\d?)>\n([^<]*)/gm)) { const f = LEN[m[1]]; end = Math.min(end, m.index); if (!f) continue; const [key, w, h, flip] = f, d = new Uint8Array(w * h); for (const l of m[3].matchAll(/^\S+ (\d+):([\da-f]+)/gm)) { const at = +l[1] * w; for (let i = 0; i < w && i * 2 + 1 < l[2].length && at + i < d.length; i++) { const v = parseInt(l[2].slice(i * 2, i * 2 + 2), 16); d[at + i] = flip ? v >> 4 | (v & 15) << 4 : v; } } (banks[+(m[2] || 0)] as J)[key] = d; any = true; }
  if (!any) throw new Error('only code'); const code = t.slice(0, end).trimEnd() + '\n'; return ticShow(banks, code, langOf(code), false, null);
}

/* Bitsy */
export function bitsy(b: Bytes): Opened {
  const t = decodeText(b).replace(/\r\n?/g, '\n'); if (!/^# BITSY VERSION/m.test(t)) throw new Error('not a Bitsy game'); const pals = new Map<string, number[][]>(), art = new Map<string, { rows: string[]; col: number }>(), rooms: { id: string; name?: string; rows: string[][]; pal: string; items: [string, number, number][] }[] = [], who: [string, string, number, number][] = [];
  for (const block of t.split(/\n\n+/)) {
    const l = block.trim().split('\n'), [k, id] = l[0].split(' '); if (!id) continue; const name = l.find(x => x.startsWith('NAME '))?.slice(5);
    if (k === 'PAL') pals.set(id, l.slice(1).filter(x => /^\d+,\d+,\d+/.test(x)).map(x => x.split(',').map(Number).slice(0, 3)));
    if (k === 'TIL' || k === 'SPR' || k === 'ITM') { const rows = l.slice(1, 17).filter(x => /^[01]{8,16}$/.test(x)); art.set(k + id, { rows: rows.slice(0, rows[0]?.length ?? 8), col: +(l.find(x => /^COL \d+$/.test(x))?.slice(4) ?? (k === 'TIL' ? 1 : 2)) }); const p = /^POS (\S+) (\d+),(\d+)/m.exec(block); if (k === 'SPR' && p) who.push([id, p[1], +p[2], +p[3]]); }
    if (k === 'ROOM' || k === 'SET') { const rows = l.slice(1, 17).map(x => x.includes(',') ? x.split(',') : [...x]); rooms.push({ id, name, rows, pal: l.find(x => /^PAL /.test(x))?.slice(4) ?? '0', items: [...block.matchAll(/^ITM (\S+) (\d+),(\d+)/gm)].map(m => [m[1], +m[2], +m[3]]) }); }
  }
  const list = rooms.slice(0, 600).map(r => { const P = pals.get(r.pal) ?? [...pals.values()][0] ?? [[0, 82, 204], [128, 159, 255], [255, 255, 255]], o = pix(128, 128); for (let i = 0; i < o.rgba.length; i += 4) { o.rgba.set(P[0] ?? [0, 0, 0], i); o.rgba[i + 3] = 255; }
    const put = (key: string, x: number, y: number) => { const a = art.get(key); if (!a) return; const n = a.rows.length || 8, c = P[a.col] ?? P[1] ?? [255, 255, 255], bg = P[0] ?? [0, 0, 0]; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const q = ((y * 8 + j) * 128 + x * 8 + i) * 4; if (x > 15 || y > 15) return; o.rgba.set(a.rows[j * n >> 3]?.[i * n >> 3] === '1' ? c : bg, q); } };
    r.rows.forEach((l, y) => l.forEach((c, x) => { if (c !== '0') put('TIL' + c, x, y); })); for (const [id, x, y] of r.items) put('ITM' + id, x, y); for (const [id, at, x, y] of who) if (at === r.id) put('SPR' + id, x, y); return { p: o, name: r.name ?? `Room ${r.id}` }; });
  if (!list.length) throw new Error('This game has no rooms.'); return wall(list, { facts: { Title: t.split('\n')[0].replace(/^"""|"""$/g, '').trim() || undefined, Rooms: rooms.length, Sprites: who.length }, also: [source(t)] });
}

/* PuzzleScript */
const NAMES: Record<string, string> = { black: '000000', white: 'ffffff', grey: '9d9d9d', gray: '9d9d9d', darkgrey: '697175', darkgray: '697175', lightgrey: 'cccccc', lightgray: 'cccccc', red: 'be2633', darkred: '732930', lightred: 'e06f8b', brown: 'a46422', darkbrown: '493c2b', lightbrown: 'eeb62f', orange: 'eb8931', yellow: 'f7e26b', green: '44891a', darkgreen: '2f484e', lightgreen: 'a3ce27', blue: '1d57f7', lightblue: 'b2dcef', darkblue: '1b2632', purple: '342a97', pink: 'de65e2' };
export function puzzle(b: Bytes): Opened {
  const all = decodeText(b).replace(/\r\n?/g, '\n'); let flat = ''; { let deep = 0; for (const c of all) { if (c === '(') deep++; if (!deep || c === '\n') flat += c; if (c === ')' && deep) deep--; } }
  const part = new Map<string, string[]>(); let k = 'head'; part.set(k, []); for (const l of flat.split('\n')) { const s = l.trim().toLowerCase(); if (/^(objects|legend|sounds|collisionlayers|rules|winconditions|levels)$/.test(s)) part.set(k = s, []); else if (!/^=+$/.test(s)) part.get(k)!.push(l.trimEnd()); }
  const objs = part.get('objects'), levels = part.get('levels'); if (!objs || !levels || !part.has('legend') || !part.has('collisionlayers')) throw new Error('not a PuzzleScript game'); const art = new Map<string, Pix>(), means = new Map<string, string[]>(), hue = (c: string) => /^#/.test(c) ? colour(c).slice(0, 3) : NAMES[c] ? colour(NAMES[c]).slice(0, 3) : null, own = /^color_palette\s+(\S+)/im.exec(part.get('head')!.join('\n'))?.[1];
  for (let i = 0; i < objs.length; i++) { if (!objs[i].trim()) continue; const names = objs[i].trim().toLowerCase().split(/\s+/), cols = (objs[++i] ?? '').trim().toLowerCase().split(/\s+/).map(hue), rows: string[] = []; while (rows.length < 5 && /^[\d.]{5}\s*$/.test(objs[i + 1]?.trim() ?? '')) rows.push(objs[++i].trim()); const p = pix(5, 5); for (let q = 0; q < 25; q++) { const c = rows.length ? rows[q / 5 | 0]?.[q % 5] : '0', v = c && c !== '.' ? cols[+c] : null; if (v) { p.rgba.set(v, q * 4); p.rgba[q * 4 + 3] = 255; } } art.set(names[0], p); for (const n of names) means.set(n, [names[0]]); }
  for (const l of part.get('legend')!) { const m = /^\s*(\S+)\s*=\s*(.+)$/.exec(l.toLowerCase()); if (m && !/\sor\s/.test(m[2])) means.set(m[1], m[2].trim().split(/\s+and\s+/).flatMap(n => means.get(n) ?? [])); else if (m) means.set(m[1], [...new Set(m[2].trim().split(/\s+or\s+/).flatMap(n => means.get(n) ?? []))]); }
  const order = part.get('collisionlayers')!.flatMap(l => l.toLowerCase().split(/[\s,]+/)).filter(Boolean).flatMap(n => means.get(n) ?? []), back = means.get('background') ?? [], list: Shown[] = [], notes: string[] = []; let rows: string[] = [];
  const done = () => { if (!rows.length) return; const w = Math.max(...rows.map(r => r.length)), h = rows.length; if (w * h > 1e5) return; const o = pix(w * 5, h * 5); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const here = means.get(rows[y][x] ?? '.') ?? [], see = new Set(here.some(n => back.includes(n)) ? here : [...back.slice(0, 1), ...here]); for (const n of order) if (see.delete(n)) { const p = art.get(n); if (p) lay(o, p, x * 5, y * 5); } } list.push({ p: o, name: notes.join(' ').slice(0, 80) || undefined, scale: 6 }); rows = []; notes.length = 0; };
  for (const l of levels) { const s = l.trim().toLowerCase(); if (/^message\b/.test(s)) { done(); notes.push(l.trim().slice(8)); } else if (!s) done(); else rows.push(s); } done(); if (!list.length) throw new Error('This game has no levels.');
  const say = (n: string) => new RegExp(`^${n}\\s+(.+)$`, 'im').exec(part.get('head')!.join('\n'))?.[1]; return wall(list, { facts: { Title: say('title'), By: say('author'), Levels: list.length, Colours: own && !/^(1|arnecolors|arne)$/i.test(own) ? 'the game asks for its own set, drawn here in the usual one' : undefined }, also: [source(all)] });
}
