// Lotus Word Pro: a small object store. Paragraphs, layouts and styles point at each other by id.
import type { Bytes, Opened } from '../../core/types.ts';
import { all, win } from './code.ts';
import { Flow, type CellOf, type Ink, type Para } from './flow.ts';

const table = (lens: string) => { const c: [number, number][] = [...lens].map((l, i) => [parseInt(l, 16), i]); return c; };
// How many bits each length and distance code takes in the packing Lotus licensed (PKWARE's "implode").
const LEN = table('2333444555566677'), DIST = table('2445555666666666666666777777777777777777777777778888888888888888');
const tree = (t: [number, number][]) => { const m = new Map<number, number>(); let code = 0, was = 0; for (const [l, i] of [...t].sort((a, b) => a[0] - b[0] || a[1] - b[1])) { code <<= l - was; was = l; m.set(l << 16 | code, i); code++; } return m; };
const LT = tree(LEN), DT = tree(DIST);
export function explode(b: Bytes, at = 0, max = 64e6): Bytes {
  const lit = b[at], bits = b[at + 1]; if (lit !== 0 || bits < 4 || bits > 6) throw new Error('not packed this way'); let p = at + 2, hold = 0, n = 0, len = 0, o = new Uint8Array(Math.min(max, (b.length - at) * 6 + 4096));
  const get = (k: number) => { while (n < k) { if (p >= b.length) throw new Error('cut short'); hold |= b[p++] << n; n += 8; } const v = hold & (1 << k) - 1; hold >>>= k; n -= k; return v; };
  const code = (m: Map<number, number>) => { let c = 0; for (let l = 1; l <= 8; l++) { c = c << 1 | get(1) ^ 1; const v = m.get(l << 16 | c); if (v !== undefined) return v; } throw new Error('broken'); };
  try { for (;;) {
    if (len + 600 > o.length) { if (len + 600 > max) throw new Error('too long'); const w = new Uint8Array(Math.min(max, o.length * 2 + 600)); w.set(o); o = w; }
    if (!get(1)) { o[len++] = get(8); continue; } const s = code(LT); let l: number; if (s < 8) l = [3, 2, 4, 5, 6, 7, 8, 9][s]; else { const k = s - 7; l = (1 << k) + 8 + get(k); } if (l === 519) break;
    const d = code(DT), k = l === 2 ? 2 : bits, back = (d << k) + get(k) + 1; if (back > len) throw new Error('broken'); for (let i = 0; i < l; i++, len++) o[len] = o[len - back];
  } } catch (e) { if (!len) throw e; }
  return o.subarray(0, len);
}

const zeros = (d: Bytes, max = 4e6) => { const o: number[] = []; for (let i = 0; i < d.length && o.length < max;) { const c = d[i++], k = c >> 6; let z = 0, n = 0; if (k === 0) z = (c & 63) + 1; else if (k === 1) { z = (c >> 3 & 7) + 1; n = (c & 7) + 1; } else if (k === 2) { z = 1; n = (c & 63) + 1; } else n = (c & 63) + 1; while (z--) o.push(0); while (n-- > 0 && i < d.length) o.push(d[i++]); } return Uint8Array.from(o); };
interface Thing { type: number; at: number; len: number; packed: boolean; d?: Bytes }

class Cur { p = 0; v: DataView; b: Bytes; times: number[]; constructor(b: Bytes, times: number[], p = 0) { this.b = b; this.times = times; this.p = p; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u8() { if (this.p >= this.b.length) throw new RangeError('end'); return this.b[this.p++]; } u16() { const x = this.v.getUint16(this.p, true); this.p += 2; return x; } u32() { const x = this.v.getUint32(this.p, true); this.p += 4; return x; }
  id() { const i = this.u8(), low = i ? this.times[i - 1] ?? 0 : this.u32(), hi = this.u16(); return low || hi ? `${low}:${hi}` : ''; }
  extra() { while (this.p + 1 < this.b.length && this.u16()); return this; }
  words(n: number) { const e = Math.min(this.b.length, this.p + n), d = this.b.subarray(this.p, e); this.p = e; if (d.indexOf(0) < 0) return all(d, win); let s = '', wide = false; const v = new DataView(d.buffer, d.byteOffset, d.byteLength); for (let i = 0; i < d.length;) { if (!wide) { const c = d[i++]; if (c) s += win(c); else wide = true; } else { if (i + 1 >= d.length) break; const c = v.getUint16(i, true); i += 2; if (c) s += String.fromCharCode(c); else wide = false; } } return s; }
  atom() { const disk = this.u16(), len = this.u16(); return len && disk > 2 ? this.words(disk - 2) : ''; }
}

export function wordpro(src: Bytes): Opened {
  if (all(src.subarray(0, 7), win) !== 'WordPro') throw new Error('not Word Pro'); let b = src; if (all(src.subarray(16, 20), win) !== 'LWP7') { const x = explode(src, 16); b = new Uint8Array(x.length + 16); b.set(src.subarray(0, 16)); b.set(x, 16); if (all(b.subarray(16, 20), win) !== 'LWP7') throw new Error('not Word Pro'); }
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), rev = v.getUint16(48, true); if (rev < 11) throw new Error('This file is from Word Pro 96, which cannot be read yet.');
  const things = new Map<string, Thing>(), times: number[] = [], root = v.getUint32(62, true) + 16;
  const head = (at: number): Thing & { tail: number } => {
    const type = v.getUint16(at, true), f = b[at + 2]; let p = at + 3; p += b[p] ? 3 : 7; p += [0, 1, 2, 4][f & 3]; const r = f & 12; p += r === 4 ? 1 : r === 8 ? 2 : 4; if (f & 64) p += 4; const s = f & 48, len = s === 16 ? b[p] : s === 32 ? v.getUint16(p, true) : v.getUint32(p, true); p += s === 16 ? 1 : s === 32 ? 2 : 4; return { type, at: p, len: Math.min(len, b.length - p), packed: !!(f & 128), tail: p + len };
  };
  const seen = new Set<number>(); const index = (at: number, depth: number) => {
    if (seen.has(at) || depth > 12 || at + 8 > b.length) return; seen.add(at); const h = head(at), d = h.packed ? zeros(b.subarray(h.at, h.at + h.len)) : b.subarray(h.at, h.at + h.len), c = new Cur(d, times), leaf = h.type === 0xfffb || h.type === 0xfffe; if (h.type < 0xfffb) return;
    const n = c.u16(), ids: string[] = []; let low = 0, hi = 0; for (let i = 0; i < n; i++) { const k = i ? c.u8() : 255; if (k === 255) { low = c.u32(); hi = c.u16(); } else hi += k + 1; ids.push(`${low}:${hi}`); }
    for (const id of ids) { const o = c.u32() + 16; if (o + 8 < b.length) try { things.set(id, head(o)); } catch { /* an entry past the end */ } }
    const kids: number[] = []; if (!leaf) for (let i = 0; i <= n; i++) kids.push(c.u32() + 16); if (h.type === 0xfffb || h.type === 0xfffc) { const t = c.u16(); for (let i = 0; i < t && c.p + 4 <= d.length; i++) times.push(c.u32()); } for (const k of kids) index(k, depth + 1);
  }; index(root, 0); if (!things.size) throw new Error('not Word Pro');
  const open = (id: string, ...types: number[]) => { const t = things.get(id); if (!t || types.length && !types.includes(t.type)) return; t.d ??= t.packed ? zeros(b.subarray(t.at, t.at + t.len)) : b.subarray(t.at, t.at + t.len); return new Cur(t.d, times); };
  const each = (type: number) => [...things].filter(([, t]) => t.type === type).map(([id]) => id);
  const list = (c: Cur) => { const next = c.id(); c.id(); const child = c.id(); if (child) c.id(); const parent = c.id(), name = c.atom(); if (c.u8()) c.id(), c.id(), c.extra(); c.extra(); return { next, child, parent, name }; };

  // The tables of fonts sit somewhere inside the document object: the place is where they read cleanly.
  const names: Ink[] = [], marks: Ink[] = []; const hex = (c: Cur) => { const r = c.u16() >> 8, g = c.u16() >> 8, bl = c.u16() >> 8, x = c.u16(); return x ? undefined : `#${[r, g, bl].map(y => y.toString(16).padStart(2, '0')).join('')}`; };
  const fonts = (d: Bytes, at: number) => {
    const c = new Cur(d, times, at), n = c.u16(); if (!n || n > 2000) return; const a: (Ink & { face?: number })[] = []; for (let i = 0; i < n; i++) { const o = c.u8(); if (o > 127) return; c.u8(); const size = c.u32() / 65536; if (o & 1 && (size < 1 || size > 999)) return; c.p += 4; const color = hex(c), back = hex(c); if (c.u16()) return; const face = c.u16(); c.u16(); if (c.u16()) return; a.push({ ...o & 1 ? { size } : {}, ...o & 2 && color ? { color } : {}, ...o & 32 && back && back !== '#ffffff' ? { back } : {}, face: o & 16 ? face : 0 }); }
    const t = c.u16(), face: string[] = []; if (!t || t > 999) return; for (let i = 0; i < t; i++) { const s = c.atom(); if (/[\0-\x1f]/.test(s)) return; face.push(s); c.p += 10; if (c.u16()) return; } if (!face.some(f => /[a-z]{4}/i.test(f)) || c.u16() || c.u16()) return;
    const m = c.u16(); if (m > 4000) return; const k: Ink[] = []; for (let i = 0; i < m; i++) { const bit = c.u16(), over = c.u16(); c.u16(); const o2 = c.u8(); c.u8(); const cs = c.u8(), un = c.u8(); if (c.u16()) return; const on = (x: number) => over & x ? { v: !!(bit & x) } : undefined, ink: Ink = {}, set = (key: 'b' | 'i' | 's', x: number) => { const y = on(x); if (y) ink[key] = y.v; }; set('b', 1); set('i', 2); set('s', 4); if (bit & over & 0x100) ink.pos = 'super'; else if (bit & over & 0x200) ink.pos = 'sub'; if (o2 & 2) ink.u = un === 3 || un === 5 ? 'double' : un === 2 || un === 4 || un === 7; if (o2 & 1 && cs === 2) ink.caps = true; k.push(ink); }
    for (const { face: f, ...ink } of a) names.push({ ...ink, ...f && face[f - 1] ? { font: face[f - 1] } : {} }); marks.push(...k); return true;
  };
  for (const id of each(5)) { const d = open(id)!.b; for (let i = 0; i + 40 < d.length && !names.length; i++) { const n = d[i] | d[i + 1] << 8; if (n && n <= 2000) try { fonts(d, i); } catch { /* not here */ } } if (names.length) break; }
  const ink = (font: number): Ink => ({ ...names[(font >>> 16) - 1], ...marks[(font & 0xffff) - 1] });

  const aligned = (id: string): Para => { const c = open(id, 196); if (!c) return {}; try { c.id(); c.id(); if (!c.u16()) return {}; c.p += 6; c.extra(); return { align: (['left', 'right', 'center', 'justify'] as const)[c.u8()] }; } catch { return {}; } };
  const looks = new Map<string, { ink: Ink; para: Para }>(); const style = (id: string) => { let s = looks.get(id); if (!s) { looks.set(id, s = { ink: {}, para: {} }); const c = open(id, 23, 106); if (c) try { const { name } = list(c); const own = c.u32(), all = c.u32(); s.ink = { ...ink(own), ...ink(all) }; const h = /^(?:heading|überschrift|titre)\s*(\d)/i.exec(name), t = /^(?:title|titel)/i.test(name); if (h) s.para.h = Math.min(6, +h[1] + 1); else if (t) s.para.h = 1; for (let i = c.p; i + 3 <= c.b.length; i++) { c.p = i; let k = ''; try { k = c.id(); } catch { break; } if (things.get(k)?.type === 196) { s.para = { ...s.para, ...aligned(k) }; break; } } } catch { /* a plain look */ } } return s; };

  interface Par { next: string; prev: string; story: string; c: Cur; look: { ink: Ink; para: Para } } const pars = new Map<string, Par>(), first = new Map<string, string>();
  for (const id of each(0)) try { const c = open(id)!, next = c.id(), prev = c.id(), f = c.u8(); if (!(f & 1)) { c.u32(); if (f & 2) { const q = c.p; for (let i = q; i < q + 200; i++) { c.p = i + 2; if (things.get(c.id())?.type !== 23) continue; c.p += 8; if (things.get(c.id())?.type === 13) { c.p = i; break; } } } } c.u16(); const st = c.id(); if (!(f & 1)) c.p += 8; const story = c.id(); if (!(f & 1)) c.u16(); pars.set(id, { next, prev, story, c, look: style(st) }); if (!prev || !first.has(story)) first.set(story, id); } catch { /* a damaged paragraph */ }
  // A bullet is a paragraph of its own in a story apart: a sign, or a number with what stands around it.
  const bullets = new Map<string, { text: string; style: number }>(), counts = new Map<string, number>(); const SIGN: Record<string, string> = { '\u0178': '\u2022', '\u009f': '\u2022', '\u00b7': '\u2022', l: '\u25cf', n: '\u25a0', q: '\u2751', u: '\u25c6', v: '\u2756', w: '\u25c6', '\u00a7': '\u25aa', '\u00fc': '\u2713', '\u00d8': '\u27a2', '\u00a8': '\u25fb', o: '\u25a1' };
  const bullet = (id: string) => { let r = bullets.get(id); if (!r) { bullets.set(id, r = { text: '', style: -1 }); try { const c = open(id, 127)!; c.id(); c.id(); if (c.id()) c.id(); c.id(); c.atom(); c.u16(); const p = pars.get(first.get(c.id()) ?? ''); if (p) { const d = p.c, was = d.p; try { for (let i = 0; i < 50; i++) { const tag = d.u8(), k = tag & 63; if (!tag || k === 1) break; d.u8(); if (tag & 128) for (;;) { if (!d.u8()) break; const l = d.u8(); d.p += l; } const n = d.u16(), e = d.p + n; if (k === 2 || k >= 13 && k <= 15) r.text += d.words(n); else if (k === 12) { if (r.style >= 0) break; const st = d.u16(), ch = d.u16(); r.style = st; if (st) r.text += st === 6 ? String.fromCharCode(ch) : '\0'; } d.p = e; } } finally { d.p = was; } } } catch { /* no sign */ } } return r; };
  const numeral = (n: number, st: number) => { if (st === 2 || st === 3) { let t = ''; for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) t = String.fromCharCode(65 + (i - 1) % 26) + t; return st === 2 ? t : t.toLowerCase(); } if (st === 4 || st === 5) { let t = '', r = n; for (const [v, k] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const) while (r >= v) { t += k; r -= v; } return st === 4 ? t : t.toLowerCase(); } return st === 11 && n < 10 ? `0${n}` : `${n}`; };
  const main = new Flow(), busy = new Set<string>(), shown = new Set<string>(); let left = 200000;
  const layout = (id: string) => { const c = open(id); if (!c) return; try { const l = list(c); c.p += 20; c.id(); c.id(); c.extra(); c.atom(); c.extra(); return { ...l, type: things.get(id)!.type, c }; } catch { return; } };
  const kids = (id: string) => { const out: string[] = [], met = new Set<string>(); while (id && !met.has(id) && met.size < 20000) { met.add(id); out.push(id); const c = open(id); if (!c) break; try { id = c.id(); } catch { break; } } return out; };
  const story = (id: string, into: Flow) => {
    if (busy.has(id) || !first.has(id)) return; busy.add(id); shown.add(id); let at = first.get(id)!; const met = new Set<string>();
    while (at && !met.has(at) && left-- > 0) { met.add(at); const p = pars.get(at); if (!p) break; draw(p, into); at = p.next; } busy.delete(id);
  };
  const cells = (id: string, into: Flow) => {
    const l = layout(id); if (!l) return; if (l.type !== 31) { for (const k of kids(l.child)) if ([31, 206].includes(things.get(k)?.type ?? -1)) cells(k, into); return; }
    const rows = new Map<number, Map<number, CellOf>>(), order = (a: [number, unknown], z: [number, unknown]) => a[0] - z[0]; const put = (k: string, base: number, row: Map<number, CellOf>) => { const m = layout(k); if (!m || m.type !== 18 && m.type !== 28) return; const e = m.c.b.length - (m.type === 28 ? 6 : 0); let col = row.size, span = 1, down = 1; for (const w of [14, 10, 6]) { const q = e - 2 - w - 8; if (q > 0) { const r = m.c.v.getUint16(q, true), cc = m.c.v.getUint16(q + 2, true); if (r === base && cc < 256 && !m.c.v.getUint16(q + 6, true)) { col = cc; break; } } } if (m.type === 28) { down = m.c.v.getUint16(e, true); span = m.c.v.getUint16(e + 2, true); if (span > 256 || down > 5000) span = down = 1; } const f = new Flow(into); try { const s = m.c.id(); if (s) story(s, f); f.close(); } catch { /* an empty cell */ } row.set(col, { flow: f, span, down }); };
    let n = 0; for (const k of kids(l.child)) { const r = layout(k); if (!r || r.type !== 32) continue; let base = n; try { base = r.c.u16(); } catch { /* in order */ } n = base + 1; const row = new Map<number, CellOf>(); for (const q of kids(r.child)) put(q, base, row); rows.set(base, row); }
    const grid = [...things.values()].filter(t => t.type === 17); for (const t of grid) { t.d ??= t.packed ? zeros(b.subarray(t.at, t.at + t.len)) : b.subarray(t.at, t.at + t.len); const c = new Cur(t.d, times); let size: [number, number] | undefined; for (let i = 24; i + 3 < t.d.length; i++) { c.p = i; try { if (c.id() !== id) continue; } catch { break; } const down = c.v.getUint16(i - 18, true), wide = c.v.getUint16(i - 16, true); if (down && wide && down < 5000 && wide < 256) size = [down, wide]; } if (!size) continue; const taken = new Set<string>(); for (let r = 0; r < size[0]; r++) { const row = rows.get(r) ?? new Map<number, CellOf>(); for (let x = 0; x < size[1]; x++) { const cell = row.get(x); if (cell) for (let y = 0; y < (cell.down ?? 1); y++) for (let z = 0; z < (cell.span ?? 1); z++) taken.add(`${r + y},${x + z}`); else if (!taken.has(`${r},${x}`)) row.set(x, { flow: new Flow(into) }); } rows.set(r, row); } break; }
    into.table([...rows].sort(order).map(([, r]) => [...r].sort(order).map(([, c]) => c)));
  };
  const draw = (p: Par, f: Flow) => {
    const { c, look } = p; f.ink = look.ink; let skip = false; const start = c.p; let font = -1, cs = '';
    try { for (let guard = 0; guard < 1e5; guard++) {
      const tag = c.u8(); if (!tag) break; const kind = tag & 63; c.u8(); font = -1; cs = ''; if (tag & 128) for (;;) { const m = c.u8(); if (!m) break; const n = c.u8(), e = c.p + n; if (m === 1) font = c.u32(); else if (m === 3) cs = c.id(); c.p = e; } const n = c.u16(), e = c.p + n;
      f.ink = { ...look.ink, ...cs ? style(cs).ink : {}, ...font >= 0 ? ink(font) : {} };
      if (kind === 2 || kind >= 13 && kind <= 15) { if (n) f.text(c.words(n)); } else if (kind === 4 || kind === 19) f.text('\t'); else if (kind === 9) f.text('\n'); else if (kind === 10) f.text('\u00a0'); else if (kind === 11) f.text('\u00ad'); else if (kind === 5) f.rule('page');
      else if (kind === 3 || kind === 6) { const id = c.id(), l = layout(id); if (l) { if (kind === 3 || [31, 109].includes(l.type)) { cells(id, f); skip = true; } else { const s = l.c.id(); if (s) { const box = new Flow(f); story(s, box); if (box.close().plain.trim()) f.table([[{ flow: box }]]); } } } }
      else if (kind === 7) { const q = open(c.id(), 53); if (q) { q.id(); q.id(); const m = new Flow(f); for (const s of first.keys()) if (s && !shown.has(s) && noted.has(s)) { story(s, m); break; } if (m.close().plain.trim()) f.note(m); } }
      c.p = e;
    } } catch (x) { if (!(x instanceof RangeError)) throw x; }
    let para = look.para; try { for (let i = 0; i < 40; i++) { const tag = c.u32(); if (!tag || c.p + 2 > c.b.length) break; const n = c.u16(), e = c.p + n; if (n >= 3) { const at = c.p, k = c.id(); if (things.get(k)?.type === 196) para = { ...para, ...aligned(k) }; else if (n === 15 || n === 19) { c.p = at + 10; const w = c.id(); if (things.get(w)?.type === 127) { const g = bullet(w); if (g.text) { let mark = g.text.trim(); if (g.text.includes('\0')) { const v = (counts.get(w) ?? 0) + 1; counts.set(w, v); mark = mark.replace('\0', numeral(v, g.style)); } else mark = [...mark].length === 1 ? SIGN[mark] ?? mark : mark; para = { ...para, mark, left: 24, h: undefined }; } } } } c.p = e; } } catch { /* no more */ }
    c.p = start; if (f.open || !skip) f.end(para); f.ink = {};
  };
  const noted = new Set<string>(), roles = new Map<string, number>(); for (const type of [18, 28, 29, 139, 140, 141, 143, 65, 61, 217, 159, 166]) for (const id of each(type)) { const l = layout(id); try { const s = l?.c.id(); if (s) { if (!roles.has(s) || type === 143) roles.set(s, type); if (type === 61) noted.add(s); } } catch { /* no text in it */ } }
  const size = (id: string) => { let n = 0, at = first.get(id) ?? '', g = 0; while (at && g++ < 50000) { const p = pars.get(at); if (!p) break; n += p.c.b.length; at = p.next; } return n; };
  const free = [...first.keys()].filter(s => roles.get(s) === 143); if (!free.length) free.push(...[...first.keys()].sort((a, z) => size(z) - size(a)).slice(0, 1));
  const edges: [Flow, 'top' | 'end'][] = []; for (const [s, r] of roles) if ((r === 139 || r === 140) && edges.length < 2 && !edges.some(e => e[1] === (r === 139 ? 'top' : 'end'))) { const h = new Flow(main); story(s, h); if (h.close().plain.trim()) edges.push([h, r === 139 ? 'top' : 'end']); }
  for (const s of free) { story(s, main); main.close(); } for (const [s, r] of roles) if (r === 141 && !shown.has(s)) story(s, main); for (const [h, w] of edges) main.aside(h, w);
  return main.view({ width: 468 });
}
