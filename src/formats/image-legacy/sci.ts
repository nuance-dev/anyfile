import { ascii } from '../../core/bytes.ts';
import type { Bytes, Input } from '../../core/types.ts';
import { area, canvas, gray, need, u16, u32, unpack, type Img } from './px.ts';

export type Kind = 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'f32' | 'f64' | 'vax';
const SIZE: Record<Kind, number> = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, i32: 4, f32: 4, f64: 8, vax: 4 };
/** Any grid of numbers. at(x, y, band) says where a sample is. Bytes stay as they are; the rest is stretched between its darkest and brightest half percent. */
export function grid(b: Bytes, kind: Kind, le: boolean, w: number, h: number, bands: number, at: (x: number, y: number, k: number) => number, mask?: number): Img {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = area(w, h), size = SIZE[kind], use = bands >= 3 ? 3 : 1, last = b.length - size, i = canvas(w, h);
  const get = { u8: (p: number) => b[p], i8: (p: number) => v.getInt8(p), u16: (p: number) => v.getUint16(p, le), i16: (p: number) => v.getInt16(p, le), u32: (p: number) => v.getUint32(p, le), i32: (p: number) => v.getInt32(p, le), f32: (p: number) => v.getFloat32(p, le), f64: (p: number) => v.getFloat64(p, le), vax: (p: number) => { const hi = v.getUint16(p, true), e = hi >> 7 & 255; return e ? (hi >> 15 ? -1 : 1) * (.5 + ((hi & 127) * 65536 + v.getUint16(p + 2, true)) / 16777216) * 2 ** (e - 128) : 0; } }[kind];
  if (at(w - 1, h >> 1, 0) > last) throw new Error('the picture is cut off');
  for (let k = 0; k < use; k++) {
    let lo = 0, hi = 255; if (kind !== 'u8' || mask && mask < 255) { const s: number[] = [], step = Math.max(1, Math.floor(n / 40000)); for (let q = 0; q < n; q += step) { const p = at(q % w, Math.floor(q / w), k); if (p <= last) { const x = get(p); if (Number.isFinite(x) && Math.abs(x) < 1e30) s.push(x); } } s.sort((x, y) => x - y); lo = s[Math.floor(s.length * .005)] ?? 0; hi = s[Math.floor(s.length * .995)] ?? 1; if (hi <= lo) { lo = s[0]; hi = s[s.length - 1]; } if (hi <= lo) hi = lo + 1; }
    for (let y = 0, o = k; y < h; y++) for (let x = 0; x < w; x++, o += 4) { const p = at(x, y, k), g = p <= last ? kind === 'u8' && hi === 255 && !lo ? b[p] : Math.max(0, Math.min(255, (get(p) - lo) * 255 / (hi - lo))) || 0 : 0; i.rgba[o] = g; if (use === 1) i.rgba[o + 1] = i.rgba[o + 2] = g; }
  }
  for (let q = 3; q < n * 4; q += 4) i.rgba[q] = 255; return i;
}

/** JPL's own format, from Voyager to today's rovers. */
export function vicar({ bytes: b }: Input): Img {
  const n = +(/LBLSIZE=\s*(\d+)/.exec(ascii(b, 0, 64))?.[1] ?? 0); if (!n) throw new Error('no label'); const l = ascii(b, 0, Math.min(n, b.length, 1e6)), key = (k: string, d = '') => { const m = new RegExp(`(?:^|\\s)${k}\\s*=\\s*(?:'([^']*)'|([^\\s']+))`).exec(l); return m ? (m[1] ?? m[2]).trim() : d; }, num = (k: string, d = 0) => +key(k, String(d)) || d;
  const w = num('NS'), h = num('NL'), bands = num('NB', 1), nbb = num('NBB'), rec = num('RECSIZE'), org = key('ORG', 'BSQ'), f = key('FORMAT', 'BYTE'), start = n + num('NLB') * rec; if (!/^(|NONE)$/.test(key('COMPRESS', 'NONE'))) throw new Error('packed in a way that is not known');
  const low = key('INTFMT', 'LOW') === 'LOW', rf = key('REALFMT', 'VAX'), kind = ({ BYTE: 'u8', HALF: 'i16', WORD: 'i16', FULL: 'i32', LONG: 'i32', REAL: rf === 'VAX' ? 'vax' : 'f32', DOUB: 'f64' } as Record<string, Kind>)[f]; if (!kind || kind === 'f64' && rf === 'VAX') throw new Error('unknown numbers'); const s = SIZE[kind];
  const at = org === 'BIL' ? (x: number, y: number, k: number) => start + (y * bands + k) * rec + nbb + x * s : org === 'BIP' ? (x: number, y: number, k: number) => start + (y * w + x) * rec + nbb + k * s : (x: number, y: number, k: number) => start + (k * h + y) * rec + nbb + x * s;
  const i = grid(b, kind, kind[0] === 'f' ? rf === 'RIEEE' : low, w, h, bands, at), t = (s: string) => s ? s[0] + s.slice(1).toLowerCase() : undefined; i.facts = { Target: t(key('TARGET_NAME') || key('TARGET')), Mission: t(key('MISSION_NAME')), Taken: key('START_TIME').slice(0, 19).replace('T', ' ') || undefined, Made: key('DAT_TIM') || undefined }; return i;
}

interface Obj { name: string; keys: Record<string, string>; kids: Obj[] }
function pvl(s: string): Obj {
  const root: Obj = { name: '', keys: {}, kids: [] }, st = [root]; s = s.replace(/\/\*[^\n]*?(\*\/|\r|\n|$)/g, '\n'); const re = /^[ \t]*([\^\w:]+)[ \t]*=[ \t\r\n]*("[^"]*"|\([^)]*\)|\{[^}]*\}|[^\r\n]*)|^[ \t]*(END_OBJECT|END_GROUP|END)\b/gm; let m: RegExpExecArray | null;
  while ((m = re.exec(s))) { const k = m[1] ?? m[3], v = (m[2] ?? '').trim(); if (k === 'END') break; if (k === 'OBJECT' || k === 'GROUP') { const o = { name: v, keys: {}, kids: [] }; st[st.length - 1].kids.push(o); st.push(o); } else if (k.startsWith('END_')) { if (st.length > 1) st.pop(); } else st[st.length - 1].keys[k] ??= v; } return root;
}
/** NASA's archive of every planetary mission: a readable label, then the camera's numbers. */
export async function pds({ bytes: b, sibling }: Input): Promise<Img> {
  let label = '', recs: [number, number][] | null = null;
  if (b[0] && !b[1] && b[2] > 64) { recs = []; for (let p = 0; p + 2 <= b.length;) { const n = u16(b, p); if (p + 2 + n > b.length) break; recs.push([p + 2, n]); p += 2 + n + (n & 1); } for (const [p, n] of recs) { const t = ascii(b, p, n); label += t + '\n'; if (/^\s*END\s*$/.test(t)) break; } } else label = ascii(b, 0, Math.min(b.length, 400000));
  const root = pvl(label), all: Obj[] = []; const walk = (o: Obj) => { all.push(o); o.kids.forEach(walk); }; walk(root); const im = all.find(o => o.name === 'IMAGE') ?? all.find(o => /IMAGE$/.test(o.name) && o.keys.LINES) ?? root, get = (k: string) => im.keys[k] ?? root.keys[k], num = (k: string, d = 0) => parseFloat(get(k)) || d;
  const h = num('LINES') || num('IMAGE_LINES'), w = num('LINE_SAMPLES'), bpp = num('SAMPLE_BITS', 8), bands = num('BANDS', 1), rec = num('RECORD_BYTES'), pre = num('LINE_PREFIX_BYTES'), suf = num('LINE_SUFFIX_BYTES'), enc = get('ENCODING_TYPE') ?? 'NONE', ptr = root.keys['^' + im.name] ?? root.keys['^IMAGE'] ?? '', type = (get('SAMPLE_TYPE') ?? 'UNSIGNED_INTEGER').replace(/"/g, ''); area(w, h);
  let data: Bytes = b, start = 0; const file = /"([^"]+)"/.exec(ptr)?.[1], where = ptr.replace(/"[^"]*"/, ''), at0 = /(\d+)\s*<\s*BYTES/i.exec(where), r0 = /(\d+)/.exec(where);
  if (file) { const d = await sibling(file) ?? await sibling(file.toLowerCase()) ?? await sibling(file.toUpperCase()); if (!d) throw new Error(`the picture itself is in ${file}, which is not here`); data = d; }
  if (at0) start = +at0[1] - 1; else if (r0) start = (+r0[1] - 1) * rec; else if (!file) start = num('LABEL_RECORDS', 1) * rec;
  const clean = (s?: string) => { s = s?.replace(/["']/g, '').replace(/[({].*?([^,(){}]+).*/, '$1').replace(/_/g, ' ').trim(); return s && s !== 'NULL' && s !== 'N/A' && s !== 'UNK' ? s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/\b(Ii|Iii|Iv)\b/g, c => c.toUpperCase()) : undefined; }, first = (...k: string[]) => k.map(x => root.keys[x]).find(Boolean);
  const facts = { Target: clean(first('TARGET_NAME', 'TARGET_BODY')), Spacecraft: clean(first('SPACECRAFT_NAME', 'INSTRUMENT_HOST_NAME', 'MISSION_NAME')), Camera: clean(first('INSTRUMENT_NAME')), Filter: clean(first('FILTER_NAME', 'INSTRUMENT_FILTER_NAME')), Taken: first('START_TIME', 'IMAGE_TIME', 'SPACECRAFT_EVENT_TIME')?.replace(/["Z]|<.*/g, '').replace(/[T]|(?<=\/\d\d)-/, ' ').slice(0, 19).trim() };
  let out: Img;
  if (/HUFFMAN/.test(enc)) { if (!recs) throw new Error('records missing'); out = huffman(b, recs, parseInt(root.keys['^ENCODING_HISTOGRAM']), parseInt(root.keys['^IMAGE']), w, h); }
  else if (!/NONE|N\/A/.test(enc)) throw new Error('packed in a way that is not known');
  else if (bpp < 8) { const s = Math.ceil(w * bpp / 8) + pre + suf; need(data, start, s * h); const m = (1 << bpp) - 1; out = gray(w, h, unpack(data, start + pre, s, bpp, w, h).map(v => v * 255 / m)); }
  else {
    const le = /^(PC|LSB|VAX)/.test(type), sg = bpp / 8, kind = /REAL/.test(type) ? /VAX/.test(type) ? 'vax' : bpp === 64 ? 'f64' : 'f32' : `${/UNSIGNED/.test(type) || bpp === 8 && !/MSB_INT|LSB_INT|^SIGNED/.test(type) ? 'u' : 'i'}${bpp}` as Kind; if (!(kind in SIZE)) throw new Error('unknown numbers');
    const row = w * sg + pre + suf, org = get('BAND_STORAGE_TYPE') ?? ''; const at = /SAMPLE_INTERLEAVED/.test(org) ? (x: number, y: number, k: number) => start + y * (w * sg * bands + pre + suf) + pre + (x * bands + k) * sg : /LINE_INTERLEAVED/.test(org) ? (x: number, y: number, k: number) => start + (y * bands + k) * row + pre + x * sg : (x: number, y: number, k: number) => start + (k * h + y) * row + pre + x * sg;
    const mask = parseInt(/2#([01]+)#/.exec(get('SAMPLE_BIT_MASK') ?? '')?.[1] ?? '', 2) || undefined; out = grid(data, kind, le, w, h, bands, at, mask && bpp === 16 ? mask : undefined);
  }
  out.facts = facts; return out;
}
/** Voyager's CD-ROMs: each line holds its first pixel, then Huffman codes for the differences. */
function huffman(b: Bytes, recs: [number, number][], hist: number, first: number, w: number, h: number): Img {
  const f: number[] = []; for (let r = hist - 1; f.length < 511 && recs[r]; r++) for (let p = recs[r][0], e = p + recs[r][1]; p + 4 <= e && f.length < 511; p += 4) f.push(u32(b, p));
  type N = { n: number; v: number; a?: N; b?: N }; const l: N[] = f.map((n, v) => ({ n, v })).filter(x => x.n).sort((x, y) => x.n - y.n); if (l.length < 2) throw new Error('no code table');
  while (l.length > 1) { const x = l.shift()!, y = l.shift()!, z: N = { n: x.n + y.n, v: -1, a: y, b: x }; let i = 0; while (i < l.length && l[i].n < z.n) i++; l.splice(i, 0, z); }
  const out = new Uint8Array(w * h), root = l[0]; for (let y = 0; y < h; y++) { const r = recs[first - 1 + y]; if (!r) { if (y < h / 3) throw new Error('cut off'); break; } let [p] = r; const e = p + r[1]; let v = b[p++], x = 0, c = root; out[y * w + x++] = v; for (; p < e && x < w; p++) for (let k = 7; k >= 0 && x < w; k--) { c = b[p] >> k & 1 ? c.a! : c.b!; if (c.v >= 0) { v = v - (c.v - 255) & 255; out[y * w + x++] = v; c = root; } } }
  return gray(w, h, out);
}

/** Scitex Continuous Tone, from the prepress houses. */
export function scitex({ bytes: b }: Input): Img {
  const s = b[1025], h = +ascii(b, 1056, 12), w = +ascii(b, 1068, 12), row = w + (w & 1), i = canvas(w, h); if (![1, 3, 4].includes(s)) throw new Error('unknown inks'); need(b, 2048, row * s * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = 2048 + y * row * s + x, o = (y * w + x) * 4; if (s === 1) i.rgba[o] = i.rgba[o + 1] = i.rgba[o + 2] = 255 - b[p]; else if (s === 3) { i.rgba[o] = b[p]; i.rgba[o + 1] = b[p + row]; i.rgba[o + 2] = b[p + row * 2]; } else ink(i.rgba, o, b[p], b[p + row], b[p + row * 2], b[p + row * 3]); i.rgba[o + 3] = 255; }
  i.facts = { Colours: s === 4 ? 'CMYK, shown as a printed sheet' : s === 1 ? 'One ink' : 'RGB', Size: size(+ascii(b, 1028, 14), +ascii(b, 1042, 14), b[1024]) }; return i;
}
const size = (h: number, w: number, unit: number) => h > 0 && w > 0 ? unit ? `${w.toFixed(1)} × ${h.toFixed(1)} in` : `${Math.round(w)} × ${Math.round(h)} mm` : undefined;
/** Coated paper, roughly: a smooth fit of common press inks, not plain subtraction. Amounts 0..255. */
export function ink(o: Uint8Array, p: number, C: number, M: number, Y: number, K: number) {
  const c = C / 255, m = M / 255, y = Y / 255, k = K / 255, W = [[255, 255, 255], [0, 162, 224], [229, 0, 126], [255, 238, 0], [46, 48, 137], [0, 150, 64], [227, 30, 36], [57, 54, 53]], f = [(1 - c) * (1 - m) * (1 - y), c * (1 - m) * (1 - y), (1 - c) * m * (1 - y), (1 - c) * (1 - m) * y, c * m * (1 - y), c * (1 - m) * y, (1 - c) * m * y, c * m * y];
  for (let j = 0; j < 3; j++) { let v = 0; for (let q = 0; q < 8; q++) v += f[q] * W[q][j]; o[p + j] = v * (1 - k) + (35 - j * 2) * k * v / 255 + .5; }
}

