// Microsoft Works. Versions 1 to 4 write one run of text with formatting in pages of 128 bytes; 5 to 9 write named chunks of tagged values.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { streams } from '../publishing/ole.ts';
import { count, flat, isPara, type Block, type Cell, type Chp, type Doc, type Item, type Line, type Note, type Pap, type Row, type Tab } from './model.ts';
import { deviceBits } from './ole1.ts';
import { Album, guess } from './pictures.ts';
import { render } from './render.ts';
import { dec, dos } from './text.ts';

type Files = Map<string, Uint8Array>;
const DOS = ['', '#ff0000', '#00ff00', '#0000ff', '#00ffff', '#ff00ff', '#ffff00'], INK = ['', '#000000', '#0000ff', '#00ffff', '#00ff00', '#ff00ff', '#ff0000', '#ffff00', '#808080', '#ffffff', '#000080', '#008080', '#008000', '#800080', '#800000', '#c0c0c0'];
/** The picture an embedded object leaves for programs that cannot open it. */
async function leftover(files: Files, dir: string, album: Album) {
  const names = [...files.keys()].filter(k => k.startsWith(dir + '/')); if (!names.length) return null;
  for (const n of names.filter(k => /\x02OlePres\d+$/.test(k)).sort()) { const b = files.get(n)!; try { const r = new Reader(b), mark = r.i32(); if (mark === -1 || mark === -2) r.skip(4); else if (mark > 0) r.skip(mark); else continue; const cf = r.seek(mark > 0 ? 4 + mark : 4).u32(), td = r.u32(); if (td > 4) r.skip(td - 4); r.skip(16); const w = r.i32(), h = Math.abs(r.i32()), size = r.u32(), d = r.bytes(Math.min(size, r.left)); if (d.length < 30) continue; const g = await album.put(d, cf === 8 ? 'dib' : cf === 14 ? 'emf' : 'wmf', { w: w / 2540 * 72, h: h / 2540 * 72 }); if (g) return { ...g, w: w ? w / 2540 * 72 : g.w, h: h ? h / 2540 * 72 : g.h }; album.lost--; } catch { /* the next copy */ } }
  for (const n of names) { const b = files.get(n)!, d = /Ole10Native$/.test(n) ? b.subarray(4) : b; if (/Ole10Native$|CONTENTS$|\/Contents$/i.test(n) && guess(d)) { const g = await album.put(d); if (g) return g; album.lost--; } } album.lost++; return null;
}

export async function works(bytes: Bytes): Promise<Opened> {
  if (bytes[0] === 0xd0) { const files = streams(bytes), c = files.get('CONTENTS'), m = files.get('MN0'); if (c && String.fromCharCode(...c.subarray(0, 4)) === 'CHNK') return chunks(c, files); if (m?.length && m[1] === 0xfe) return early(m, files); if (files.has('WordDocument')) return (await import('./word.ts')).word(bytes); throw new Error('There is no text document inside this file.'); }
  if (bytes[1] !== 0xfe) { const b = bytes; if (b[0] === 0x7b && b[1] === 0x5c) return (await import('./rtf.ts')).rtf(b); throw new Error('This is not a document Works made.'); } return early(bytes, new Map());
}

async function early(b: Bytes, files: Files): Promise<Opened> {
  const r = new Reader(b), win = b[0] >= 4, album = new Album(), end = Math.min(r.seek(0x26).u32(), b.length); if (end < 0x100 || b.length < 0x100) throw new Error('This document is damaged.'); const zone = (p: number): Uint8Array => { const at = r.seek(p).u32(), n = r.u16(); return at + n <= b.length ? b.subarray(at, at + n) as Uint8Array : new Uint8Array(); };
  const fonts = new Map<number, string>(); { const f = zone(0x5e); let p = 0; while (win && p + 3 < f.length) { const n = f[p + 2]; if (!n) break; fonts.set(f[p], dec('windows-1252').decode(f.subarray(p + 3, p + 3 + n))); p += 3 + n; } }
  const face = (n: number) => fonts.get(n) ?? (win ? 'Times New Roman' : n < 4 || n === 6 || n === 7 ? 'Courier New' : n < 16 ? 'Helvetica' : 'Times New Roman');
  const T = { L: r.seek(0x68).u16(), R: r.u16(), H: r.u16(), W: r.u16() }, width = T.W > 3000 && T.L + T.R < T.W ? (T.W - T.L - T.R) / 20 : 432;
  // Pages of formatting: letters first, paragraphs when the places start again from the beginning.
  type Run = { z: number; d: Uint8Array }; const chars: Run[] = [], paras: Run[] = []; let to = chars, last = 0x100;
  for (let P = Math.ceil(end / 128) * 128; P + 128 <= b.length; P += 128) { const n = b[P + 127]; if (!n || n > 24) break; const a = r.seek(P).u32(); if (a === 0x100 && last > 0x100 && to === chars) { to = paras; last = 0x100; } if (a !== last) break; for (let i = 0; i < n; i++) { const z = r.seek(P + 4 + i * 4).u32(), o = b[P + 4 * (n + 1) + i]; if (z < last || z > end) break; to.push({ z, d: o && o < 127 ? b.subarray(P + o + 1, Math.min(P + 127, P + o + 1 + b[P + o])) as Uint8Array : new Uint8Array() }); last = z; } if (last >= end && to === paras) break; }
  if (!paras.length) paras.push({ z: end, d: new Uint8Array() });
  const base: Chp = { font: win ? face(fonts.keys().next().value ?? 0) : face(0), size: win ? (b[0] === 4 ? 10 : 12) : 12 }; if (win) base.size = 12;
  const chp = (d: Uint8Array): { c: Chp; kind: number } => { const m = d[1] ?? 0, g = d[0] ?? 0, c: Chp = { ...base }; if (g & 1) c.b = true; if (g & 2) c.i = true; if (g & 4) c.strike = true; if (m & 8 && d.length > 2) c.font = face(d[2]); if (m & 16 && d[4]) c.size = d[4] / 2; if (m & 32 && d[3]) c.u = 'single'; if (m & 64 && d[5]) c.script = d[5] < 128 ? 1 : 2; if (m & 128 && d[7]) c.color = (win ? INK : DOS)[d[7] & 31] || undefined; return { c, kind: m & 2 ? 1 : 0 }; };
  const ONE = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 24, 26, 27]), pap = (d: Uint8Array) => {
    const p: Pap = flat(); let q = 3, bullet = false, on = 0, how = 0, col = 0; const w = (i: number) => ((d[i] ?? 0) | (d[i + 1] ?? 0) << 8) << 16 >> 16;
    while (q < d.length) { const op = d[q++]; if (op === 15) { const n = d[q++] ?? 0, e = q + n; if (d[q] === 0) { const m = d[q + 1] ?? 0; const tabs: Tab[] = []; for (let i = 0; i < m && q + 2 + m * 2 + i < e; i++) { const k = d[q + 2 + m * 2 + i]; tabs.push({ at: w(q + 2 + i * 2) / 20, kind: (['l', 'c', 'r', 'd'] as const)[k & 7] ?? 'l', lead: ['', '.', '-', '_', '-'][k >> 3 & 7] || undefined }); } p.tabs = tabs; } q = e; continue; }
      if (ONE.has(op)) { const v = d[q++] ?? 0; if (op === 5) p.align = (['left', 'center', 'right', 'justify'] as const)[v] ?? 'left'; else if (op === 9) how = v; else if (op === 10 && v) on |= 1; else if (op === 11 && v) on |= 2; else if (op === 12 && v) on |= 4; else if (op === 13 && v) on |= 8; else if (op === 14) bullet = !!v; else if (op === 26) col = v; continue; }
      const v = w(q); q += 2; if (op === 17) p.right = v / 20; else if (op === 18 || op === 19) p.left = v / 20; else if (op === 20) p.first = v / 20; else if (op === 21) { if (v > 240) p.line = v / 240; else if (v < 0) p.line = { pt: -v / 20, exact: true }; } else if (op === 22) p.before = Math.max(0, v) / 20; else if (op === 23) p.after = Math.max(0, v) / 20; else if (op > 27) break; }
    if (on) { const k = how & 7, l: Line = { w: k === 1 ? 1.5 : k === 2 ? 2.25 : .75, style: k === 2 ? 'double' : k > 2 ? 'dot' : 'single', color: (win ? INK : DOS)[col & 31] || undefined, pad: 2 }; p.box = { t: on & 1 ? l : null, b: on & 2 ? l : null, l: on & 4 ? l : null, r: on & 8 ? l : null }; } return { p, bullet };
  };
  const plc = (z: Uint8Array, each: number) => { const n = Math.floor((z.length - 4) / (4 + each)), q = new Reader(z); return { n: Math.max(0, n), cp: (i: number) => q.seek(i * 4).u32() + 0x100, at: (i: number) => (n + 1) * 4 + i * each, q }; };
  const notes: Note[] = [], refs = new Map<number, number>(), spans: [number, number][] = []; let bodyEnd = end; { const R = plc(zone(0x4c), 12), X = plc(zone(0x52), 0); let k = 0; for (let i = 0; i < R.n && i < X.n; i++) { const a = X.cp(i), z = X.cp(i + 1), own = R.q.seek(R.at(i) + 4).u8(); if (z > end || a < 0x100) break; if (!i) bodyEnd = Math.min(end, a); refs.set(R.cp(i), i); spans.push([a, z]); notes.push({ kind: 'foot', label: own > 32 ? dos(new Uint8Array([own])) : String(++k), blocks: [] }); } }
  const arts = new Map<number, { w: number; h: number; obj: number; at: number; n: number }>(); if (win && b.length > 0x90) { const z = zone(0x80), O = plc(z, 36); for (let i = 0; i < O.n; i++) { const q = O.q.seek(O.at(i)); q.skip(6); q.skip(4); const w = q.u16() / 20, h = q.u16() / 20, n = q.u32(), at = q.u32(); arts.set(O.cp(i), { w, h, n, at, obj: at + 4 <= b.length && b[at] === 0x4d && b[at + 1] === 0x4f ? b[at + 2] | b[at + 3] << 8 : -1 }); } }
  const text = (a: number, z: number) => win ? dec('windows-1252').decode(b.subarray(a, z)) : dos(b.subarray(a, z));
  const story = async (from: number, to: number): Promise<Block[]> => {
    const out: Block[] = []; let ci = 0, at = from, broke = false; while (ci < chars.length && chars[ci].z <= from) ci++;
    for (const { z, d } of paras) {
      if (z <= from) continue; if (at >= to) break; const stop = Math.min(z, to), { p, bullet } = pap(d);
      // One record may cover many lines that look the same.
      while (at < stop) {
        let e = at; while (e < stop && b[e] !== 13 && b[e] !== 12) e++; e = Math.min(stop, b[e] === 12 && b[e + 1] !== 13 ? e + 1 : b[e] === 12 ? e + 3 : e + 2); const items: Item[] = []; let edge: Chp | undefined, page = false; const q: Pap = { ...p }; if (bullet) { if (q.first >= 0 && q.left >= 18) q.first = -18; }
        while (at < e) {
          while (ci < chars.length && chars[ci].z <= at) ci++; const run = chars[ci] ?? { z: end, d: new Uint8Array() }, zz = Math.min(e, Math.max(run.z, at + 1)), { c, kind } = chp(run.d); edge = c; const s = text(at, zz); let t = ''; const put = () => { if (t) items.push({ t, c }); t = ''; };
          for (let i = 0; i < s.length; i++) { const h = b[at + i]; if (h === 13 || h === 10 || h === 0) continue; if (h === 12) { page = true; continue; } if (h === 11) t += '\n'; else if (h === 31) t += '\u00ad'; else if (h === 30) t += '\u2011'; else if (h === 14) continue; else if (h < 32 && h !== 9) { const n = refs.get(at + i), o = arts.get(at + i); if (n !== undefined) { put(); items.push({ note: n }); } else if (o) { put(); const g = await art(o); if (g) items.push({ pic: g }); } else if (h === 2 && kind) t += '1'; } else t += s[i]; } put(); at = zz;
        }
        if (bullet && items.length) items.unshift({ t: '•\t', c: { ...(items.find(i => 't' in i) as { c: Chp } | undefined)?.c ?? base, u: undefined } }); if (broke) { q.newPage = true; broke = false; } if (page) broke = true; if (page && !items.length) continue; out.push({ p: q, items, end: edge });
      }
    } return out;
  };
  const art = async (o: { w: number; h: number; obj: number; at: number; n: number }) => {
    let g: { key: string; w?: number; h?: number } | null = null; if (o.obj >= 0) { g = await leftover(files, `MatOST/MatadorObject${o.obj}`, album); if (!g && !files.size) album.lost++; }
    else if (o.n > 30 && o.at + o.n <= b.length) { const d = b.subarray(o.at, o.at + o.n); let p = 0; while (p < 64 && !(d[p] === 1 && d[p + 1] === 0 && d[p + 2] === 9 && d[p + 3] === 0)) p++; if (p < 64) g = await album.put(d.subarray(p), 'wmf', { w: o.w, h: o.h }); else { try { const q = new Reader(d), w = q.seek(2).u16(), h = q.u16(), row = q.u16(); g = await album.put(deviceBits(d.subarray(14), w, h, row, q.u8() * q.u8()), 'dib'); } catch { album.lost++; } } }
    return g && { key: g.key, w: o.w || g.w, h: o.h || g.h };
  };
  let head: Block[] | undefined, foot: Block[] | undefined, start = 0x100; const line = (z: Uint8Array): Block[] | undefined => { if (!z.length) return; const t = dos(z).replace(/&([lcrpfdnt&])/gi, (_, k: string) => k === '&' ? '&' : /[lcr]/i.test(k) ? '' : '').trim(); return t ? [{ p: { ...flat(), align: 'center' }, items: [{ t, c: base }] }] : undefined; };
  /* The first paragraph is the head of the page, the next one its foot. */
  { const a = r.seek(0x1a).u32(), m = r.u32(), body = r.u32(); if (a === 0x100 && m > a && m < end) { start = m; while (start < end && b[start] !== 13) start++; start = body > m && body < end ? body : Math.min(end, start + 2); head = await story(a, m); foot = await story(m, start); } else if (!win) { head = line(zone(0x3a)); foot = line(zone(0x40)); } }
  const blocks = await story(start, bodyEnd); for (let i = 0; i < spans.length; i++) notes[i].blocks = tidy(await story(...spans[i]));
  const doc: Doc = { blocks, notes, head, foot, width, tab: 36, base, lost: album.gaps }; return render(doc, album.images);
}
const tidy = (l: Block[]) => { const f = l[0]; if (f && isPara(f)) { if (f.items[0] && 'note' in f.items[0]) f.items.shift(); const t = f.items.find(i => 't' in i) as { t: string } | undefined; if (t) t.t = t.t.replace(/^[#\s]+/, ''); f.p.first = 0; } return l; };

type Tags = Map<number, number | boolean | Tags | Bytes>;
/** Works 5 and later: a code, a type that gives the length, a value. */
function tags(b: Bytes, at: number, end: number, deep = 0): Tags {
  const m: Tags = new Map(), r = new Reader(b); end = Math.min(end, b.length); while (at + 2 <= end) { const id = b[at], t = b[at + 1], k = t >> 4; at += 2; if (k === 0) m.set(id, !!(t & 8)); else if (k === 1) { if (at + 2 > end) break; m.set(id, r.seek(at).u16()); at += 2; } else if (k === 2) { if (at + 4 > end) break; m.set(id, r.seek(at).i32()); at += 4; } else if (k === 8) { if (at + 2 > end) break; const n = r.seek(at).u16(); if (n < 2) break; m.set(id, deep < 4 ? tags(b, at + 2, Math.min(end, at + n), deep + 1) : new Map()); at += n; } else break; } return m;
}
async function chunks(b: Bytes, files: Files): Promise<Opened> {
  const r = new Reader(b), album = new Album(), dir: { id: string; k: number; at: number; n: number }[] = []; { let p = 0x18; const seen = new Set<number>(); while (p && p + 8 < b.length && !seen.has(p)) { seen.add(p); r.seek(p); r.u16(); const n = r.u16(), nx = r.u32(); let q = p + 8; for (let i = 0; i < n && q + 24 <= b.length; i++) { const z = r.seek(q).u16(), id = r.str(4), k = r.u16(); r.skip(4 + 4); const at = r.u32(), l = r.u32(); if (z < 24) break; if (at + l <= b.length) dir.push({ id: id.trim(), k, at, n: l }); q += z; } p = nx === 0xffffffff ? 0 : nx; } }
  const T = dir.find(d => d.id === 'TEXT'); if (!T) throw new Error('This document is damaged.'); const all = dec('utf-16le').decode(b.subarray(T.at, T.at + (T.n & ~1))), get = (id: string, k?: number) => dir.find(d => d.id === id && (k === undefined || d.k === k));
  const fonts: string[] = []; { const f = get('FONT'); if (f) { const n = r.seek(f.at + 4).u32(); for (let i = 0; i < n && i < 2000; i++) { const o = f.at + 20 + r.seek(f.at + 20 + i * 4).u32(); if (o + 2 > b.length) break; const l = r.seek(o).u16(); if (o + 2 + l * 2 > b.length) break; fonts.push(dec('utf-16le').decode(b.subarray(o + 2, o + 2 + l * 2))); } } }
  let size = 10; { const s = get('STSH', 1) ?? get('STSH'); if (s) for (let i = s.at + 8; i + 6 < s.at + s.n; i++) if (b[i] === 0x0c && b[i + 1] === 0x22) { const v = r.seek(i + 2).i32() / 12700; if (v >= 4 && v < 200) size = v; break; } }
  const pages = (id: string) => { const o: { a: number; z: number; t: Tags }[] = []; for (const d of dir.filter(d => d.id === id)) { const n = r.seek(d.at).u16(); if (n > 100 || 4 + (n + 1) * 4 + n * 2 > d.n) continue; for (let i = 0; i < n; i++) { const a = r.seek(d.at + 4 + i * 4).u32(), z = r.u32(), f = r.seek(d.at + 4 + (n + 1) * 4 + i * 2).u16(); if (z <= a) continue; o.push({ a: (a - T.at) / 2, z: (z - T.at) / 2, t: f && f + 2 <= d.n ? tags(b, d.at + f + 2, d.at + Math.min(d.n, f + r.seek(d.at + f).u16())) : new Map() }); } } return o.sort((x, y) => x.a - y.a); };
  const C = pages('FDPC'), P = pages('FDPP'), num = (t: Tags, k: number) => { const v = t.get(k); return typeof v === 'number' ? v : undefined; }, emu = (t: Tags, k: number) => (num(t, k) ?? 0) / 12700, find = (l: typeof C, at: number) => { let a = 0, z = l.length; while (a < z) { const m = a + z >> 1; l[m].z <= at ? a = m + 1 : z = m; } return l[a] && l[a].a <= at ? l[a] : undefined; };
  const hue = (v?: number) => v === undefined || v === -1 || v >>> 24 ? undefined : '#' + [v & 255, v >> 8 & 255, v >> 16 & 255].map(c => c.toString(16).padStart(2, '0')).join('');
  const base: Chp = { font: fonts[0] ?? 'Times New Roman', size };
  const chp = (t: Tags): Chp => { const f = t.get(0x24), c: Chp = { ...base }; if (f instanceof Map) { const i = num(f as Tags, 0); if (i !== undefined && fonts[i & 0xffff]) c.font = fonts[i & 0xffff]; } if (t.get(2)) c.b = true; if (t.get(3)) c.i = true; if (t.get(4)) c.outline = true; if (t.get(5)) c.shadow = true; if (t.get(0x10)) c.strike = true; if (t.get(0x13)) c.small = true; if (t.get(0x14)) c.caps = true; const s = num(t, 0x0c); if (s && s > 12700) c.size = s / 12700; const v = num(t, 0x0f); if (v === 1 || v === 2) c.script = v; const u = num(t, 0x1e); if (u !== undefined && u & 255) c.u = ({ 3: 'double', 4: 'dot', 6: 'thick', 7: 'dash', 11: 'wave' } as Record<number, string>)[u & 255] ?? 'single'; c.color = hue(num(t, 0x2e)); if (t.get(0x16) || t.get(0x17)) { c.shadow = true; if (c.color === '#ffffff') c.color = '#808080'; } return c; };
  const pap = (t: Tags): Pap => {
    const p: Pap = { ...flat(), align: (['left', 'right', 'center', 'justify'] as const)[(num(t, 4) ?? 0) & 3], first: emu(t, 0x0c), left: emu(t, 0x0d), right: emu(t, 0x0e), before: emu(t, 0x12), after: emu(t, 0x13) }, l = num(t, 0x34); if (l && l > 0) { const m = (l & ~15) / 1219200; if (m > .3 && m < 10 && Math.abs(m - 1) > .02) p.line = m; }
    const e = num(t, 0x1e); if (e) { const k = (num(t, 0x20) ?? 1) & 255, w = emu(t, 0x21) || .75, x: Line = { w: k === 2 ? Math.max(2.25, w * 3) : w, style: k === 2 ? 'double' : k === 3 || k === 5 ? 'dash' : k === 4 ? 'dot' : 'single', color: hue(num(t, 0x23)), pad: Math.max(2, emu(t, 0x22)) }; p.box = { t: e & 1 ? x : null, b: e & 2 ? x : null, l: e & 4 ? x : null, r: e & 8 ? x : null }; }
    const bt = t.get(0x32); if (bt instanceof Map) { const m = bt.get(0x28); if (m instanceof Map) for (let i = 0; i < Math.min(31, num(bt as Tags, 0x27) ?? 0); i++) { const at = num(m as Tags, i * 8), k = (num(m as Tags, i * 8 + 1) ?? 0) & 255, ld = num(m as Tags, i * 8 + 2); if (at !== undefined) p.tabs.push({ at: at / 12700, kind: k === 1 ? 'r' : k === 2 ? 'c' : k === 3 ? 'd' : 'l', lead: ld ? String.fromCharCode(ld & 255) : undefined }); } } return p;
  };
  const list = (d: { at: number; n: number } | undefined) => { if (!d || d.n < 16) return null; const n = r.seek(d.at).u32(); if (n > 1e5 || 12 + (n + 1) * 4 > d.n) return null; const cps: number[] = []; r.seek(d.at + 12); for (let i = 0; i <= n; i++) cps.push(r.u32()); const v: Tags[] = []; let q = d.at + 12 + (n + 1) * 4; for (let i = 0; i < n && q + 4 <= d.at + d.n; i++) { const l = r.seek(q).u32(); if (l < 4 || q + l > d.at + d.n) break; v.push(tags(b, q + 4, q + l)); q += l; } return { cps, v }; };
  /* Stories lie one after another in the text; their lengths are listed. */
  const S = list(get('STRS')), zones: { kind: number; a: number; z: number; i: number }[] = []; if (S) { let a = 0; for (let i = 0; i < S.cps.length - 1; i++) { zones.push({ kind: num(S.v[i] ?? new Map(), 0) ?? 0, a, z: Math.min(all.length, a + S.cps[i]), i }); a += S.cps[i]; } } if (!zones.length) zones.push({ kind: 1, a: 0, z: all.length, i: 0 }); const main = zones.find(z => z.kind === 1) ?? zones[0];
  const objs = new Map<number, { kind: number; w: number; h: number; id: number }>(), O = list(get('EOBJ')); if (O) O.v.forEach((t, i) => objs.set(O.cps[i], { kind: num(t, 0) ?? 3, w: emu(t, 1), h: emu(t, 2), id: num(t, 3) ?? -1 }));
  const grids: { id: number; cells: Tags[] }[] = []; for (const d of dir.filter(d => d.id === 'MCLD')) { try { r.seek(d.at).u32(); const n = r.u32(), ids: number[] = []; if (n > 500) continue; for (let i = 0; i < n; i++) ids.push(r.u32()); let q = r.pos; for (let i = 0; i < n; i++) { const l = r.seek(q).u32(); q += l; const m = r.seek(q).u32(); q += 4; if (m > 5000 || l < 4) break; const cells: Tags[] = []; for (let k = 0; k < m; k++) { const w = r.seek(q).u32(); if (w < 4 || q + w > d.at + d.n) throw new Error('short'); cells.push(tags(b, q + 4, q + w)); q += w; } grids.push({ id: ids[i], cells }); } } catch { /* another version */ } }
  const cellZones = zones.filter(z => z !== main && get('TCD', z.i)), notes: Note[] = [], refs = new Map<number, number>(), spans: [number, number][] = [];
  const noteSet = (id: 'FTN' | 'EDN', kind: number) => { const z = zones.find(z => z.kind === kind); if (!z) return; const D = dir.filter(d => d.id === id), at = D.find(d => d.k === main.i), to = D.find(d => d.k === z.i); if (!at || !to) return; const read = (d: { at: number; n: number }) => { const n = r.seek(d.at + 4).u32(), o: number[] = []; if (n > 5000) return o; r.seek(d.at + 16); for (let i = 0; i <= n && r.left >= 4; i++) o.push(r.u32()); return o; }, A = read(at), Z = read(to); let k = 0; for (let i = 0; i + 1 < A.length && i + 1 < Z.length; i++) { const e = i + 2 < Z.length ? Z[i + 1] : z.z - z.a; if (Z[i] >= e) break; refs.set(main.a + A[i], notes.length); spans.push([z.a + Z[i], z.a + e]); k++; notes.push({ kind: id === 'FTN' ? 'foot' : 'end', label: id === 'FTN' ? String(k) : count(k, 2), blocks: [] }); } };
  noteSet('FTN', 2); noteSet('EDN', 3);
  const story = async (from: number, to: number, deep = 0): Promise<Block[]> => {
    const out: Block[] = []; let at = from, broke = false;
    while (at < to) {
      let e = at; while (e < to && all[e] !== '\r' && all[e] !== '\f') e++; const pr = find(P, Math.min(e, to - 1)), t = pr?.t ?? new Map() as Tags, p = pap(t), items: Item[] = [], tables: Block[] = []; let edge: Chp | undefined, page = false;
      const bul = num(t, 0x14), stop = Math.min(to, e + 1);
      while (at < stop) {
        const f = find(C, at), z = Math.min(stop, f?.z ?? stop, C.find(c => !f && c.a > at)?.a ?? stop), c = chp(f?.t ?? new Map()), kind = num(f?.t ?? new Map(), 0) ?? 0; edge = c; let s = ''; const put = () => { if (s) items.push({ t: s, c }); s = ''; };
        for (let i = at; i < z; i++) {
          const h = all.charCodeAt(i), n = refs.get(i), o = objs.get(i - main.a); if (n !== undefined && deep === 0) { put(); items.push({ note: n }); continue; }
          if (h === 0xfffc) { put(); if (o && deep === 0) { if (o.kind === 3) { const g = await grid(o.id); if (g) tables.push(g); } else { const g = await leftover(files, `Object ${o.id}`, album); if (g) items.push({ pic: { key: g.key, w: o.w || g.w, h: o.h || g.h } }); } } continue; }
          if (h === 0x23 && kind === 5) { s += '1'; continue; } if (h === 0x23 && (kind === 3 || kind === 4)) continue;
          if (h === 13 || h === 0x200b || h === 0xfeff) continue; if (h === 12) { page = true; continue; } if (h === 11 || h === 10) s += '\n'; else if (h >= 32 || h === 9) s += all[i];
        } put(); at = Math.max(z, at + 1);
      }
      if (bul && items.length) { const c: Chp = { ...(items.find(i => 't' in i) as { c: Chp } | undefined)?.c ?? base, u: undefined }; const kindOf = bul & 0xffff; items.unshift({ t: kindOf < 32 && kindOf > 1 ? `${number(kindOf)}\t` : '•\t', c }); }
      else if (!bul) counter = 0; if (broke) { p.newPage = true; broke = false; } if (page) broke = true; if (items.length || !tables.length && !page) out.push({ p, items, end: edge }); out.push(...tables);
    } return out;
  };
  let counter = 0; const number = (k: number) => { counter++; return `${count(counter, k === 2 ? 0 : k === 3 ? 4 : k === 4 ? 3 : k === 5 ? 2 : k === 6 ? 1 : 0)}.`; };
  const grid = async (id: number): Promise<Block | null> => {
    const used = [...objs.values()].filter(o => o.kind === 3).map(o => o.id).indexOf(id), z = cellZones[used], size = z ? r.seek(get('TCD', z.i)!.at).u32() + 1 : 0, g = grids.find(g => g.id === id && g.cells.length === size) ?? grids.find(g => g.cells.length === size); if (!g || !z) return null; const d = get('TCD', z.i)!, n = r.seek(d.at).u32(), cps: number[] = []; if (n > 5000 || d.n < 12 + n * 4) return null; r.seek(d.at + 12); for (let i = 0; i <= n && r.left >= 4; i++) cps.push(r.u32());
    const cells = g.cells.map((t, i) => ({ t: num(t, 0) ?? 0, l: num(t, 1) ?? 0, b: num(t, 2) ?? 0, r: num(t, 3) ?? 0, i })), tops = [...new Set(cells.map(c => c.t))].sort((a, b) => a - b), rows: Row[] = [], min = Math.min(...cells.map(c => c.l)), ends = [0, ...cps.filter((c, i) => c > 0 || i > 0)]; if (!cells.length || cells.length > ends.length) return null;
    for (const t of tops) { const l = cells.filter(c => c.t === t).sort((a, b) => a.l - b.l), row: Cell[] = []; for (const c of l) row.push({ w: (c.r - c.l + 1) * .75, blocks: await story(z.a + ends[c.i] + (c.i ? 1 : 0), Math.min(z.z, z.a + (ends[c.i + 1] ?? z.z - z.a)), 1) }); rows.push({ left: (l[0].l - min) * .75, h: (l[0].b - t) * .75, cells: row, pad: 4 }); } return { rows };
  };
  const blocks = await story(main.a, main.z); for (let i = 0; i < spans.length; i++) notes[i].blocks = tidy(await story(spans[i][0], spans[i][1], 1)); const hz = zones.find(z => z.kind === 6), fz = zones.find(z => z.kind === 7);
  const D = get('DOP'); let width = 432; if (D) { const t = tags(b, D.at + 4, D.at + D.n), m = (k: number, d: number) => (num(t, k) ?? d) / 12700; const W = m(1, 7772400), L = m(4, 1143000), R = m(5, 1143000); if (W - L - R > 100) width = W - L - R; }
  const doc: Doc = { blocks, notes, head: hz && await story(hz.a, hz.z, 1), foot: fz && await story(fz.a, fz.z, 1), width, tab: 36, base, lost: album.gaps }; return render(doc, album.images);
}
