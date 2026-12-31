import { Reader, ascii } from '../../core/bytes.ts';
import type { Bytes, Cell, Opened } from '../../core/types.ts';
import { DAY_MS, clock, decoder, framed, guess, room, stamp, type Frame, type Var } from './frame.ts';

const ENC: Record<number, string> = { 20: 'utf-8', 28: 'windows-1252', 29: 'windows-1252', 30: 'iso-8859-2', 31: 'iso-8859-3', 32: 'iso-8859-4', 33: 'iso-8859-5', 34: 'iso-8859-6', 35: 'iso-8859-7', 36: 'iso-8859-8', 37: 'windows-1254', 39: 'windows-874', 40: 'iso-8859-15', 60: 'windows-1250', 61: 'windows-1251', 62: 'windows-1252', 63: 'windows-1253', 64: 'windows-1254', 65: 'windows-1255', 66: 'windows-1256', 67: 'windows-1257', 68: 'windows-1258', 118: 'big5', 119: 'big5', 123: 'big5', 125: 'gbk', 126: 'gbk', 134: 'euc-jp', 136: 'shift_jis', 137: 'shift_jis', 138: 'shift_jis', 140: 'euc-kr', 141: 'euc-kr', 142: 'euc-kr', 167: 'iso-2022-jp', 172: 'iso-2022-kr', 205: 'gb18030', 227: 'iso-8859-14', 242: 'iso-8859-13' };

/* Formats. SAS counts days or seconds from 1960. */
const E60 = -3653 * DAY_MS;
const DATES: Record<string, (w: number) => string> = {
  DATE: w => w >= 11 ? 'dd-MMM-yyyy' : w >= 9 ? 'ddMMMyyyy' : w >= 7 ? 'ddMMMyy' : 'ddMMM', MMDDYY: w => w && w < 10 ? w < 8 ? w < 6 ? 'MM' : 'MM/dd' : 'MM/dd/yy' : 'MM/dd/yyyy', DDMMYY: w => w && w < 10 ? w < 8 ? w < 6 ? 'dd' : 'dd/MM' : 'dd/MM/yy' : 'dd/MM/yyyy', YYMMDD: w => w && w < 10 ? w < 8 ? 'yyMMdd' : 'yy-MM-dd' : 'yyyy-MM-dd', YYMMDDN: () => 'yyyyMMdd', MMDDYYS: () => 'MM/dd/yyyy', DDMMYYP: () => 'dd.MM.yyyy', DDMMYYS: () => 'dd/MM/yyyy', DDMMYYD: () => 'dd-MM-yyyy', MMDDYYD: () => 'MM-dd-yyyy', YYMMDDS: () => 'yyyy/MM/dd', YYMMDDP: () => 'yyyy.MM.dd', YYMMDDD: () => 'yyyy-MM-dd',
  E8601DA: () => 'yyyy-MM-dd', B8601DA: () => 'yyyyMMdd', IS8601DA: () => 'yyyy-MM-dd', EURDFDD: () => 'dd.MM.yyyy', MONYY: w => w >= 7 ? 'MMMyyyy' : 'MMMyy', MONNAME: () => 'MMMM', MMYY: () => 'MM\u2009yyyy', YYMM: () => 'yyyy-MM', YYMON: () => 'yyyyMMM', YEAR: () => 'yyyy', MONTH: () => 'M', DAY: () => 'd', DOWNAME: () => 'EEEE', WEEKDATE: w => w && w < 29 ? 'EEE, MMM d, yyyy' : 'EEEE, MMMM d, yyyy', WEEKDATX: () => 'EEEE, d MMMM yyyy', WORDDATE: w => w && w < 18 ? 'MMM d, yyyy' : 'MMMM d, yyyy', WORDDATX: () => 'd MMMM yyyy', NLDATE: () => 'yyyy-MM-dd', MINGUO: () => 'yyyy-MM-dd',
};
const MOMENTS: Record<string, (w: number, d: number) => string> = { DATETIME: (w, d) => w && w < 16 ? w < 10 ? 'ddMMMyy' : 'ddMMMyy:HH' : `${w >= 18 ? 'ddMMMyyyy' : 'ddMMMyy'}:HH:mm:ss${d ? '.SSS' : ''}`, E8601DT: () => 'yyyy-MM-dd HH:mm:ss', B8601DT: () => 'yyyyMMdd HHmmss', IS8601DT: () => 'yyyy-MM-dd HH:mm:ss', DATEAMPM: () => 'ddMMMyyyy hh:mm:ss aa', DTDATE: () => 'ddMMMyyyy', DTMONYY: () => 'MMMyyyy', DTYEAR: () => 'yyyy', NLDATM: () => 'yyyy-MM-dd HH:mm:ss', MDYAMPM: () => 'MM/dd/yyyy hh:mm aa' };
/** Turns a number into what SAS would print, or leaves it a number. */
function shown(format: string, w: number, d: number): ((v: number) => Cell) | null {
  const f = format.toUpperCase().replace(/^\$/, ''), up = (s: string | null, v: number) => s === null ? v : s.toUpperCase();
  if (f in DATES) { const p = DATES[f](w), names = /^(WEEKDAT|WORDDAT|MONNAME|DOWNAME)/.test(f); return v => { const s = stamp(E60 + Math.floor(v) * DAY_MS, p); return names ? s ?? v : up(s, v); }; }
  if (f in MOMENTS) { const p = MOMENTS[f](w, d); return v => up(stamp(E60 + v * 1000, p), v); }
  if (/^(TIME|HHMM|TOD|E8601TM|IS8601TM|TIMEAMPM)$/.test(f)) return v => Math.abs(v) < 1e10 ? clock(v, f !== 'HHMM' && !(w && w < 8), Math.min(d, 6)) : v;
  if (f === 'YYQ') return v => { const t = new Date(E60 + v * DAY_MS); return Number.isNaN(+t) ? v : `${t.getUTCFullYear()}Q${Math.floor(t.getUTCMonth() / 3) + 1}`; };
  return null;
}
const spec = (f: string, w: number, d: number) => f || w ? `${f}${w || ''}.${d || ''}` : '';

/* SAS data sets */
interface Head { le: boolean; u64: boolean; pad: number; enc: string; at: number; page: number; pages: number; name: string; made: string }
const SEAL = [0xc2, 0xea, 0x81, 0x60, 0xb3, 0x14, 0x11, 0xcf, 0xbd, 0x92, 8, 0, 9, 0xc7, 0x31, 0x8c, 0x18, 0x1f, 0x10, 0x11];
function head(b: Bytes): Head {
  if (SEAL.some((x, i) => b[12 + i] !== x && !(i === 3 && b[15] === 0x63))) throw new Error('not SAS'); const u64 = b[32] === 0x33, pad = b[35] === 0x33 ? 4 : 0, le = b[37] === 1, r = new Reader(b, le), a2 = u64 ? 4 : 0;
  const at = r.seek(196 + pad).u32(), page = r.u32(), pages = u64 ? r.u64() : r.u32(); if (at < 200 || at > b.length || page < 256 || page > 1 << 27) throw new Error('This SAS file is damaged.');
  return { le, u64, pad, enc: ENC[b[70]] ?? '', at, page, pages: Math.min(pages, Math.ceil((b.length - at) / page)), name: ascii(b, 92, 64).replace(/[\0 ]+$/, ''), made: ascii(b, 216 + pad + a2, 8).replace(/\0.*$/, '') };
}

function rle(src: Bytes, n: number): Uint8Array {
  const out = new Uint8Array(n); let i = 0, o = 0; const fill = (v: number, k: number) => { out.fill(v, o, o + k); o += k; }, copy = (k: number) => { out.set(src.subarray(i, Math.min(i + k, i + n - o)), o); i += k; o += k; };
  while (i < src.length && o < n) {
    const c = src[i] & 0xf0, e = src[i++] & 15;
    switch (c) {
      case 0x00: copy(src[i++] + 64 + e * 256); break; case 0x10: copy(src[i++] + 64 + e * 256 + 4096); break; case 0x40: { const k = src[i++] + 18 + e * 256; fill(src[i++], k); break; }
      case 0x50: fill(0x40, e * 256 + 17 + src[i++]); break; case 0x60: fill(0x20, e * 256 + 17 + src[i++]); break; case 0x70: fill(0, e * 256 + 17 + src[i++]); break;
      case 0x80: copy(e + 1); break; case 0x90: copy(e + 17); break; case 0xa0: copy(e + 33); break; case 0xb0: copy(e + 49); break;
      case 0xc0: fill(src[i++], e + 3); break; case 0xd0: fill(0x40, e + 2); break; case 0xe0: fill(0x20, e + 2); break; case 0xf0: fill(0, e + 2); break; default: throw new Error('This SAS file is damaged.');
    }
  }
  return out;
}
function rdc(src: Bytes, n: number): Uint8Array {
  const out = new Uint8Array(n); let i = 0, o = 0, bits = 0, mask = 0; const back = (d: number, k: number) => { if (d > o || d < 1) throw new Error('This SAS file is damaged.'); for (; k-- && o < n; o++) out[o] = out[o - d]; };
  while (i < src.length && o < n) {
    mask >>= 1; if (!mask) { bits = src[i] << 8 | src[i + 1]; i += 2; mask = 0x8000; if (i >= src.length) break; } if (!(bits & mask)) { out[o++] = src[i++]; continue; }
    const c = src[i] >> 4; let k = src[i++] & 15;
    if (c === 0) { k += 3; out.fill(src[i++], o, o += k); } else if (c === 1) { k += (src[i++] << 4) + 19; out.fill(src[i++], o, o += k); } else if (c === 2) { const d = k + 3 + (src[i++] << 4); back(d, src[i++] + 16); } else { const d = k + 3 + (src[i++] << 4); back(d, c); }
  }
  return out;
}

/** Many files say Western and hold UTF-8. Bytes that read as UTF-8 beyond ASCII are never Western by chance. */
const strict = new TextDecoder('utf-8', { fatal: true });
const reader = (enc: string) => { const d = decoder(enc); return enc !== 'windows-1252' ? d : (b: Uint8Array) => { for (let i = 0; i < b.length; i++) if (b[i] > 127) { try { return strict.decode(b); } catch { return d(b); } } return d(b); }; };
const cut = (b: Bytes, p: number, n: number) => { let e = Math.min(b.length, p + n); while (e > p && (b[e - 1] === 32 || b[e - 1] === 0)) e--; return b.subarray(p, e); };

export function sas7bdat(b: Bytes): Opened {
  const h = head(b), L = h.u64 ? 8 : 4, bit = h.u64 ? 32 : 16, ptr = h.u64 ? 24 : 12, r = new Reader(b, h.le), int = (p: number) => { r.seek(p); return h.u64 ? r.u64() : r.u32(); };
  const texts: Bytes[] = [], ref = (p: number): Bytes => { r.seek(p); const i = r.u16(), o = r.u16(), n = r.u16(); return texts[i]?.subarray(o, o + n) ?? new Uint8Array(); };
  const names: Bytes[] = [], cols: { at: number; w: number; text: boolean }[] = [], fmts: { f: Bytes; l: Bytes; w: number; d: number }[] = []; let rowLen = 0, total = -1, mix = 0, how = '', know = false; let n = 0, max = 0, vars: Var[] = [], reads: ((b: Bytes, v: DataView, at: number) => Cell)[] = [];
  const f64 = new DataView(new ArrayBuffer(8)); let text: (b: Bytes) => string = reader(h.enc || 'windows-1252');
  const ready = () => {
    if (know) return; know = true; if (total < 0 || !cols.length) throw new Error(total < 0 ? 'This SAS file is damaged.' : 'This SAS file has no columns.'); if (!h.enc) text = reader(guess([...names, ...fmts.map(f => f.l)])); max = room(total, cols.length);
    vars = cols.map((c, i) => { const f = fmts[i], fs = f ? text(cut(f.f, 0, 99)) : ''; return { name: text(cut(names[i] ?? new Uint8Array(), 0, 256)) || `Column ${i + 1}`, label: f ? text(cut(f.l, 0, 512)) : '', type: c.text ? `Text ${c.w}` : 'Number', format: f ? spec(fs, f.w, f.d) : '', values: [] }; });
    reads = cols.map((c, i) => {
      if (c.text) return (x, _, at) => { const s = cut(x, at + c.at, c.w); return s.length ? text(s) : null; };
      const f = fmts[i], say = f ? shown(text(cut(f.f, 0, 99)), f.w, f.d) : null, w = Math.min(8, c.w), full = w === 8;
      return (x, v, at) => { let d: number; if (full) d = v.getFloat64(at + c.at, h.le); else { f64.setFloat64(0, 0); for (let k = 0; k < w; k++) f64.setUint8(h.le ? 8 - w + k : k, x[at + c.at + k]); d = f64.getFloat64(0, h.le); } return d !== d ? null : say ? say(d) : d; };
    });
  };
  const row = (x: Bytes, v: DataView, at: number) => { if (n >= max) return; if (at + rowLen > x.length) throw new RangeError('short'); for (let c = 0; c < reads.length; c++) vars[c].values.push(reads[c](x, v, at)); n++; };

  let broken = false, cutOut = 0;
  try {
    for (let p = 0; p < h.pages; p++) {
      const base = h.at + p * h.page; if (base + bit + 8 > b.length) break; r.seek(base + bit); const raw = r.u16(), type = raw & 0x0f00, blocks = r.u16(), subs = r.u16(); if (raw & 0x8000 && raw & 0x1000) continue; if (know && (n >= max || n + cutOut >= total)) break;
      if (type !== 0x100) {
        for (let s = 0; s < subs; s++) {
          const q = base + bit + 8 + s * ptr; if (q + ptr > base + h.page) break; const off = int(q), len = int(q + L), comp = b[q + 2 * L], kind = b[q + 2 * L + 1]; if (!len || comp === 1) continue; if (off + len > h.page) throw new RangeError('short');
          const at = base + off; if (at + len > b.length) throw new RangeError('short'); let sig = r.seek(at).u32(); if (h.u64 && !h.le && sig !== 0xf7f7f7f7 && sig !== 0xf6f6f6f6) sig = r.u32();
          if (sig === 0xf7f7f7f7) { rowLen = int(at + 5 * L); total = int(at + 6 * L); mix = int(at + 15 * L); }
          else if (sig === 0xf6f6f6f6 || sig === 0xfffffc00 || sig === 0xfffffffe) { /* counts we do not need */ }
          else if (sig === 0xfffffffd) { if (!texts.length) { const s0 = ascii(b, at, Math.min(len, 200)); how = s0.includes('SASYZCRL') ? 'rle' : s0.includes('SASYZCR2') ? 'rdc' : ''; } texts.push(b.subarray(at + L, at + len)); }
          else if (sig === 0xffffffff) { for (let i = 0, k = Math.floor((len - 2 * L - 12) / 8); i < k; i++) names.push(ref(at + L + 8 + i * 8)); }
          else if (sig === 0xfffffffc) { for (let i = 0, k = Math.floor((len - 2 * L - 12) / (L + 8)); i < k; i++) { const e = at + L + 8 + i * (L + 8), o = int(e); r.seek(e + L); const w = r.u32(), t = b[e + L + 6]; if (o + w > rowLen) throw new Error('This SAS file is damaged.'); cols.push({ at: o, w, text: t === 2 }); } }
          else if (sig === 0xfffffbfe) { r.seek(at + 3 * L); const w = r.u16(), d = r.u16(); fmts.push({ f: ref(at + 3 * L + 22), l: ref(at + 3 * L + 28), w, d }); }
          else if (how && kind === 1 && (comp === 4 || comp === 0)) { ready(); const piece = b.subarray(at, at + len), x = comp === 4 && len < rowLen ? how === 'rle' ? rle(piece, rowLen) : rdc(piece, rowLen) : piece; row(x, new DataView(x.buffer, x.byteOffset, x.byteLength), 0); }
        }
      }
      if (type === 0x100 || type === 0x200) { ready(); let at = base + bit + 8 + (type === 0x200 ? subs * ptr : 0); at += (at - base) % 8; const k = type === 0x200 ? Math.min(total, mix) : blocks, dead = raw & 0x80 ? base + bit + 8 + r.seek(base + (h.u64 ? 24 : 12)).u32() + (at - base - bit - 8) % 8 + subs * ptr + (blocks - subs) * rowLen : 0;
        for (let i = 0; i < k && n < max && n + cutOut < total; i++) if (dead && b[dead + (i >> 3)] >> (7 - (i & 7)) & 1) cutOut++; else row(b, r.v, at + i * rowLen); }
    }
    ready();
  } catch (e) { if (!n) throw e; broken = true; }
  if (!total && !cols.length) throw new Error('This SAS file has no columns.');
  return framed([{ name: h.name || 'Data', vars, n: broken ? n : total - cutOut, read: n }], { 'Made with': h.made ? `SAS ${h.made.replace(/^(\d)\.0?(\d).*$/, '$1.$2')}` : undefined, Note: broken || n < Math.min(max, total - cutOut) ? 'The end of this file is missing' : undefined });
}

/* Catalogs hold the words behind the codes. */
export function sas7bcat(b: Bytes): Opened {
  const h = head(b), r = new Reader(b, h.le), blocks = new Map<string, [number, number]>(), size = 212 + h.pad + (h.u64 ? 72 : 0), flag = 50 + h.pad + (h.u64 ? 24 : 0), text = reader(h.enc || 'windows-1252');
  const index = (at: number, end: number) => { while (at + size <= end) { if (ascii(b, at, 4) !== 'XLSR') at += 8; if (ascii(b, at, 4) !== 'XLSR') break; if (b[at + flag] === 0x4f) { const pg = r.seek(at + (h.u64 ? 8 : 4)).u32(), pos = r.seek(at + (h.u64 ? 16 : 8)).u16(); blocks.set(`${pg}/${pos}`, [pg, pos]); } at += size; } };
  index(h.at + h.page + 856 + 2 * h.pad + (h.u64 ? 144 : 0), Math.min(b.length, h.at + 2 * h.page)); for (let p = 1; p < h.pages; p++) { const at = h.at + p * h.page + (h.u64 ? 32 : 16); if (ascii(b, at, 4) === 'XLSR') index(at, Math.min(b.length, h.at + (p + 1) * h.page)); }
  const lists: { name: string; rows: [Cell, string][] }[] = [], HL = h.u64 ? 32 : 16;
  for (const [pg, pos] of [...blocks.values()].sort((a, c) => a[0] - c[0] || a[1] - c[1])) {
    const parts: Bytes[] = []; let p = pg, q = pos, k = 0, len = 0; while (p > 0 && q > 0 && p <= h.pages && k++ < h.pages) { const at = h.at + (p - 1) * h.page + q; if (at + HL > b.length) break; p = r.seek(at).u32(); q = r.seek(at + (h.u64 ? 8 : 4)).u16(); const n = r.u16(); parts.push(b.subarray(at + HL, at + HL + n)); len += n; }
    const x = new Uint8Array(len); let o = 0; for (const s of parts) { x.set(s, o); o += s.length; } if (len < 140) continue;
    try {
      const v = new Reader(x, h.le), flags = v.seek(2).u16(); let pad = flags & 8 ? 4 : 0; const cap = h.u64 ? v.seek(42 + pad).u64() : v.seek(38 + pad).u32(), used = h.u64 ? v.seek(50 + pad).u64() : v.seek(42 + pad).u32(), def = h.u64 ? v.seek(74 + pad).u64() : v.seek(66 + pad).u32(), shift = h.u64 ? v.seek(124 + pad).u32() : v.seek(104 + pad).u16();
      let name = text(cut(x, 8, 8)); if (pad) pad += 16; const start = 106 + (h.u64 ? 32 : 0); if (flags & (h.u64 ? 0x20 : 0x80)) { name = text(cut(x, start + pad, 32)); pad += 32; } if (!used || name[0] === '@' || cap > x.length || used > cap) continue;
      const S = start + pad, at: number[] = []; let c = S; for (let i = 0; i < cap; i++) { const n = v.seek(c + 2).u16(); if (i < used) at[v.seek(c + 10 + h.pad).u32()] = c; c += 6 + n; }
      const rows: [Cell, string][] = [];
      for (let i = 0; i < used; i++) {
        const n = v.seek(c + 8).u16(), label = text(cut(x, c + 10, n)); c += 11 + n; let val: Cell = null; const e = at[i];
        if (def && i === def - 1) val = 'Other'; else if (e === undefined) continue; else if (name[0] === '$') { const m = 6 + v.seek(e + 2).u16(); val = text(cut(x, e + 22 + shift, m - 22 - shift)); }
        else { const w = x.subarray(e + 22, e + 30); if (w[0] === 0 && w[1] === 0 && w[3] === 255 && w[4] === 255) { const t = w[2]; val = t === 0 || t === 0x2e ? '.' : t === 0x5f ? '._' : `.${String.fromCharCode(t)}`; } else { const y = Uint8Array.from(w), pos = !(y[0] & 0x80); if (pos) for (let j = 0; j < 8; j++) y[j] = 255 - y[j]; const d = new DataView(y.buffer).getFloat64(0); val = pos ? d : -d; } }
        rows.push([val, label]);
      }
      if (rows.length) lists.push({ name, rows });
    } catch { /* one bad list does not spoil the others */ }
  }
  if (!lists.length) throw new Error('This SAS catalog holds no value labels.');
  return { view: { kind: 'table', sheets: lists.map(l => ({ name: l.name, header: true, rows: [['Value', 'Label'] as Cell[], ...l.rows] })) }, facts: { Lists: lists.length } };
}

/* Transport files: IBM numbers in 80 character cards. */
function ibm(b: Bytes, at: number, n: number): number | null {
  if (!b[at + 1] && (b[at] === 0x2e || b[at] === 0x5f || (b[at] >= 0x41 && b[at] <= 0x5a))) { let z = true; for (let i = 1; i < n; i++) if (b[at + i]) z = false; if (z) return null; }
  let m = 0; for (let i = 1; i < 8; i++) m = m * 256 + (i < n ? b[at + i] : 0); if (!m) return 0; const v = m * 2 ** (((b[at] & 127) - 64) * 4 - 56); return b[at] & 128 ? -v : v;
}
export function xpt(b: Bytes): Opened {
  if (ascii(b, 0, 14) === '**COMPRESSED**') throw new Error('This is a SAS CPORT file. Only SAS can unpack those.'); const card = (p: number) => ascii(b, p, Math.min(80, b.length - p)), r = new Reader(b, false), frames: Frame[] = []; let at = 0;
  const starts: number[] = []; for (at = 0; at + 80 <= b.length; at += 80) if (b[at] === 0x48 && /^HEADER RECORD\*{7}MEMB(ER |V8 )/.test(card(at))) starts.push(at); if (!starts.length) throw new Error('This SAS transport file is empty.');
  for (let s = 0; s < starts.length && s < 200; s++) {
    at = starts[s]; const end = starts[s + 1] ?? b.length, size = +card(at).slice(74, 78) || 140, name = ascii(b, at + 160 + 8, 32); at += 320; const nh = card(at); if (!/NAM(ES|ST)/.test(nh)) throw new Error('This SAS transport file is damaged.'); const v8 = nh.includes('NAMSTV8'), k = parseInt(nh.slice(48, 58)) || 0; at += 80; const defs = at; if (k * size > end - at) throw new Error('This SAS transport file is damaged.');
    at = defs + Math.ceil(k * size / 80) * 80; const long = new Map<number, [Bytes, Bytes]>();
    if (/^HEADER RECORD\*{7}LABELV[89]/.test(card(at))) { const nine = card(at)[26] === '9', m = parseInt(card(at).slice(48, 58)) || 0; r.seek(at + 80); for (let i = 0; i < m && r.left > 6; i++) { const id = r.u16(), a = r.u16(); let fl = 0, il = 0; const l = r.u16(); if (nine) { fl = r.u16(); il = r.u16(); } const nm = r.bytes(a), lb = r.bytes(l); r.skip(fl + il); long.set(id, [nm, lb]); } at = Math.ceil(r.pos / 80) * 80; }
    if (!/^HEADER RECORD\*{7}OBS/.test(card(at))) throw new Error('This SAS transport file is damaged.'); at += 80;
    const raw = Array.from({ length: k }, (_, i) => { const p = defs + i * size, w = r.seek(p + 4).u16(), id = r.u16(), l = long.get(id); return { text: r.seek(p).u16() === 2, w, name: l ? cut(l[0], 0, 99) : v8 && size >= 120 ? cut(b, p + 88, 32) : cut(b, p + 8, 8), label: l ? cut(l[1], 0, 512) : cut(b, p + 16, 40), f: ascii(cut(b, p + 56, 8)), fw: r.seek(p + 64).u16(), fd: r.u16(), pos: r.seek(p + 84).u32() }; });
    const text = decoder(guess([...raw.map(c => c.label), b.subarray(at, Math.min(end, at + 2e6))])), len = raw.reduce((m, c) => Math.max(m, c.pos + c.w), 0); if (!len) continue; let n = Math.floor((end - at) / len);
    while (n > 0 && (() => { for (let i = at + (n - 1) * len; i < at + n * len; i++) if (b[i] !== 32) return false; return true; })()) n--;
    const read = room(n, k), vars = raw.map((c): Var => { const say = c.text ? null : shown(c.f, c.fw, c.fd), values: Cell[] = []; for (let i = 0; i < read; i++) { const p = at + i * len + c.pos; if (c.text) { const t = cut(b, p, c.w); values.push(t.length ? text(t) : null); } else { const v = ibm(b, p, c.w); values.push(v !== null && say ? say(v) : v); } } return { name: text(c.name), label: text(c.label), type: c.text ? `Text ${c.w}` : 'Number', format: spec(c.f, c.fw, c.fd), values }; });
    frames.push({ name: name.slice(0, v8 ? 32 : 8).trim() || `Data ${s + 1}`, vars, n, read });
  }
  if (!frames.length) throw new Error('This SAS transport file is empty.'); return framed(frames);
}
