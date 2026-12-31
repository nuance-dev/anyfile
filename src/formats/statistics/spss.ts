import { Reader, ascii, inflate } from '../../core/bytes.ts';
import type { Bytes, Cell, Opened } from '../../core/types.ts';
import { DAY_MS, clock, decoder, framed, guess, room, stamp, type Var } from './frame.ts';

const TYPES: Record<number, string> = { 1: 'A', 2: 'AHEX', 3: 'COMMA', 4: 'DOLLAR', 5: 'F', 6: 'IB', 7: 'PIBHEX', 8: 'P', 9: 'PIB', 10: 'PK', 11: 'RB', 12: 'RBHEX', 15: 'Z', 16: 'N', 17: 'E', 20: 'DATE', 21: 'TIME', 22: 'DATETIME', 23: 'ADATE', 24: 'JDATE', 25: 'DTIME', 26: 'WKDAY', 27: 'MONTH', 28: 'MOYR', 29: 'QYR', 30: 'WKYR', 31: 'PCT', 32: 'DOT', 33: 'CCA', 34: 'CCB', 35: 'CCC', 36: 'CCD', 37: 'CCE', 38: 'EDATE', 39: 'SDATE', 40: 'MTIME', 41: 'YMDHMS' };
const SAID: Record<string, string> = { F: 'Numeric', COMMA: 'Comma', DOT: 'Dot', E: 'Scientific', DOLLAR: 'Dollar', A: 'String', N: 'Restricted numeric', PCT: 'Percent' };
const E1582 = Date.UTC(1582, 9, 14);
const WEEK = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'], YEAR = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
/** Seconds since the first day of the Gregorian calendar, in the way the column asks for. */
function shown(t: string, w: number, d: number): ((v: number) => Cell) | null {
  const at = (p: string) => (v: number) => stamp(E1582 + v * 1000, p)?.toUpperCase() ?? v, y = w >= 10 ? 'yyyy' : 'yy';
  switch (t) {
    case 'DATE': return at(w >= 11 ? 'dd-MMM-yyyy' : 'dd-MMM-yy'); case 'ADATE': return at(`MM/dd/${y}`); case 'EDATE': return at(`dd.MM.${y}`); case 'SDATE': return at(`${y}/MM/dd`); case 'MOYR': return at(w >= 8 ? 'MMM yyyy' : 'MMM yy');
    case 'DATETIME': return at(`dd-MMM-yyyy HH:mm${w >= 20 ? ':ss' : ''}`); case 'YMDHMS': return at(`yyyy-MM-dd HH:mm${w >= 19 ? ':ss' : ''}`); case 'TIME': return v => clock(v, w >= 8, w >= 11 ? Math.min(d, 6) : 0); case 'MTIME': return v => `${v < 0 ? '-' : ''}${Math.floor(Math.abs(v) / 60)}:${String(Math.floor(Math.abs(v) % 60)).padStart(2, '0')}`;
    case 'DTIME': return v => `${Math.trunc(v / 86400)} ${clock(Math.abs(v) % 86400, w >= 11)}`; case 'WKDAY': return v => WEEK[v - 1]?.slice(0, Math.max(3, w)) ?? v; case 'MONTH': return v => YEAR[v - 1]?.slice(0, Math.max(3, w)) ?? v;
    case 'JDATE': return v => { const x = new Date(E1582 + v * 1000); return Number.isNaN(+x) ? v : `${x.getUTCFullYear()}${String(Math.floor((+x - Date.UTC(x.getUTCFullYear(), 0, 1)) / DAY_MS) + 1).padStart(3, '0')}`; };
    case 'QYR': case 'WKYR': return v => { const x = new Date(E1582 + v * 1000); return Number.isNaN(+x) ? v : `${t === 'QYR' ? Math.floor(x.getUTCMonth() / 3) + 1 : Math.floor((+x - Date.UTC(x.getUTCFullYear(), 0, 1)) / DAY_MS / 7) + 1} ${t === 'QYR' ? 'Q' : 'WK'} ${x.getUTCFullYear()}`; };
    case 'PCT': return v => `${+v.toFixed(d)}%`; case 'DOLLAR': return v => `${v < 0 ? '-' : ''}$${Math.abs(v).toFixed(d).replace(/\B(?=(\d{3})+(?!\d))/, m => m).replace(/^\d+/, s => s.replace(/\B(?=(\d{3})+$)/g, ','))}`;
  }
  return null;
}
const named = (t: number, w: number, d: number) => `${TYPES[t] ?? 'F'}${w}${d ? `.${d}` : ''}`;
const typed = (t: number, w: number) => { const n = TYPES[t] ?? 'F'; return n === 'A' ? `String ${w}` : SAID[n] ?? (t >= 20 && t < 42 ? 'Date' : 'Numeric'); };
const trim = (b: Bytes) => { let e = b.length; while (e && (b[e - 1] === 32 || b[e - 1] === 0)) e--; return b.subarray(0, e); };
const PAGES: Record<number, string> = { 1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255', 1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 874: 'windows-874', 65001: 'utf-8', 28591: 'windows-1252', 28592: 'iso-8859-2', 28595: 'iso-8859-5', 28605: 'iso-8859-15', 54936: 'gb18030', 10000: 'macintosh', 51932: 'euc-jp' };

interface Col { w: number; slot: number; slots: number; raw: Bytes; label: Bytes; f: [number, number, number]; miss: { range: boolean; v: (number | Bytes)[] }; codes?: [Bytes, Bytes][]; measure?: number }
const hex8 = (r: Reader) => { const b = r.bytes(8); return b; };

/** "31 Dec 26" and "03:48:54" with nothing between them. */
const saved = (s: string) => { const m = /^(\d\d?)[ -](\w{3})[ -](\d\d)\s*(\d\d:\d\d)?/.exec(s); if (!m) return undefined; const i = YEAR.findIndex(x => x.startsWith(m[2].toUpperCase())); return i < 0 ? undefined : `${+m[3] < 68 ? 20 : 19}${m[3]}-${String(i + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}${m[4] ? ` ${m[4]}` : ''}`; };
const maker = (s: string) => { const t = s.replace(/^@\(#\)\s*(SPSS DATA FILE)?[\s-]*/, '').trim(), v = /SPSS STATISTICS.*?(\d+)\./i.exec(t); return v ? `SPSS Statistics ${v[1]}` : t.replace(/^https?:\/\/\S*\//, '').replace(/ - \S*(linux|gnu|darwin|mingw|windows)\S*$/i, '') || undefined; };

export async function sav(b: Bytes): Promise<Opened> {
  const lay = new DataView(b.buffer, b.byteOffset).getUint32(64, true), le = lay === 2 || lay === 3, r = new Reader(b, le), product = ascii(b, 4, 60).trim(); r.seek(72); const packed = r.i32(); r.skip(4); let cases = r.i32(); const bias = r.f64(), made = ascii(b, r.pos, 17).trim(), title = b.subarray(r.pos + 17, r.pos + 81); r.seek(176);
  if (packed < 0 || packed > 2) throw new Error('This SPSS file is damaged.');
  const cols: Col[] = [], bySlot = new Map<number, Col>(); let slots = 0, enc = '', page = 0, longs: Bytes | null = null, very: Bytes | null = null, measures: Bytes | null = null, notes = 0; let pend: [Bytes, Bytes][] = []; const longCodes: Bytes[] = [];
  for (;;) {
    const t = r.i32(); if (t === 999) { r.skip(4); break; }
    if (t === 2) {
      const w = r.i32(), has = r.i32(), miss = r.i32(), pf = r.i32(); r.skip(4); const raw = r.bytes(8); let label: Bytes = new Uint8Array(); if (has) { const n = r.u32(); label = r.bytes(n); r.skip((4 - n % 4) % 4); }
      const mv: (number | Bytes)[] = []; if (Math.abs(miss) > 3) throw new Error('This SPSS file is damaged.'); for (let i = 0; i < Math.abs(miss); i++) mv.push(w > 0 ? hex8(r) : r.f64());
      if (w >= 0) { if (w > 255) throw new Error('This SPSS file is damaged.'); const c: Col = { w, slot: slots, slots: Math.max(1, Math.ceil(w / 8)), raw, label, f: [pf >> 16 & 255, pf >> 8 & 255, pf & 255], miss: { range: miss < 0, v: mv } }; cols.push(c); bySlot.set(slots, c); } slots++;
    } else if (t === 3) { const n = r.u32(); pend = []; for (let i = 0; i < n; i++) { const v = r.bytes(8), l = r.u8(), s = r.bytes(l); r.skip((8 - (l + 1) % 8) % 8); pend.push([v, s]); } }
    else if (t === 4) { const n = r.u32(); for (let i = 0; i < n; i++) { const c = bySlot.get(r.u32() - 1); if (c) c.codes = pend; } }
    else if (t === 6) { notes = r.u32(); r.skip(notes * 80); }
    else if (t === 7) { const sub = r.i32(), sz = r.u32(), n = r.u32(), p = r.pos, x = r.bytes(sz * n); if (sub === 3 && n >= 8) page = new Reader(x, le, 28).i32(); else if (sub === 13) longs = x; else if (sub === 14) very = x; else if (sub === 11) measures = x; else if (sub === 20) enc = ascii(x).toLowerCase(); else if (sub === 21) longCodes.push(x); else if (sub === 16 && n >= 2) cases = new Reader(x, le, 8).i64(); r.seek(p + sz * n); }
    else throw new Error('This SPSS file is damaged.');
  }
  if (!cols.length) throw new Error('This SPSS file has no columns.');
  const known = enc.replace(/^(iso)-?(8859)/, '$1-$2') || PAGES[page] || '', name = known || guess(cols.flatMap(c => [c.label, ...(c.codes ?? []).map(k => k[1])])), text = decoder(name === 'us-ascii' ? 'windows-1252' : name), t = (x: Bytes) => text(trim(x));
  const full = new Map<string, string>(); if (longs) for (const kv of text(longs).split('\t')) { const i = kv.indexOf('='); if (i > 0) full.set(kv.slice(0, i).toUpperCase(), kv.slice(i + 1).replace(/\0+$/, '')); }
  const wide = new Map<string, number>(); if (very) for (const kv of ascii(very).split(/\0\t?/)) { const i = kv.indexOf('='); if (i > 0) wide.set(kv.slice(0, i).toUpperCase(), parseInt(kv.slice(i + 1)) || 0); }
  const codesOf = new Map<string, Map<Cell, string>>(); for (const x of longCodes) try { const q = new Reader(x, le); while (q.left > 12) { const nm = text(q.bytes(q.u32())); q.skip(4); const n = q.u32(), m = new Map<Cell, string>(); for (let i = 0; i < n; i++) { const v = t(q.bytes(q.u32())); m.set(v, t(q.bytes(q.u32()))); } codesOf.set(nm.toUpperCase(), m); } } catch { /* a cut list keeps what it had */ }
  const ms = measures ? new Reader(measures, le) : null, each = measures ? Math.round(measures.length / 4 / cols.length) : 0; if (ms && each >= 2) for (const [i, c] of cols.entries()) if ((i + 1) * each * 4 <= measures!.length) c.measure = ms.seek(i * each * 4).i32();

  const f64 = (x: Bytes) => new DataView(x.buffer, x.byteOffset, 8).getFloat64(0, le), out: { v: Var; parts: Col[]; w: number }[] = [];
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i], short = t(c.raw), nm = full.get(short.toUpperCase()) ?? short, big = wide.get(short.toUpperCase()) ?? 0, parts = [c]; if (big > 255) { const k = Math.ceil(big / 252); for (let j = 1; j < k && cols[i + 1]; j++) parts.push(cols[++i]); }
    const w = big || c.w, val = (x: Bytes): Cell => c.w ? t(x) : f64(x), codes = codesOf.get(nm.toUpperCase()) ?? (c.codes ? new Map(c.codes.map(([k, l]) => [val(k), t(l)])) : undefined), mv = c.miss.v.map(x => typeof x === 'number' ? Math.abs(x) > 1.7e308 ? null : x : t(x));
    out.push({ parts, w, v: { name: nm, label: t(c.label), type: typed(c.f[0], w), format: c.w ? `A${w}` : named(...c.f), measure: ['', 'Nominal', 'Ordinal', 'Scale'][c.measure ?? 0], missing: c.miss.range ? `${mv[0] === null ? 'Lowest' : mv[0]} to ${mv[1] === null ? 'highest' : mv[1]}${mv.length > 2 ? `, ${mv[2]}` : ''}` : mv.join(', '), codes, values: [] } });
  }
  let data: Bytes = b.subarray(r.pos);
  if (packed === 2) {
    r.skip(8); const zt = r.i64(); r.skip(8); r.seek(zt + 16); r.skip(4); const k = r.u32(), parts: Uint8Array[] = []; if (k > 1e6) throw new Error('This SPSS file is damaged.'); let sum = 0; for (let i = 0; i < k; i++) { r.skip(8); const o = r.i64(), u = r.u32(), c = r.u32(), x = await inflate(b.subarray(o, o + c), 'deflate', u); parts.push(x); if ((sum += x.length) > 1.5e9) break; } data = new Uint8Array(sum); let o = 0; for (const x of parts) { (data as Uint8Array).set(x, o); o += x.length; }
  }
  const stride = slots * 8, guessN = cases >= 0 ? cases : packed ? 1e9 : Math.floor(data.length / stride), max = room(Math.min(guessN, packed ? data.length * 8 : Math.floor(data.length / stride)), out.length);
  const line = new Uint8Array(stride), dv = new DataView(line.buffer), lost = -Number.MAX_VALUE, low = new DataView(new ArrayBuffer(8)); let p = 0, n = 0, ops = 0, left = 0, over = false; low.setFloat64(0, lost, le); const gone = new Uint8Array(low.buffer);
  const says = out.map(o => o.parts[0].w ? null : shown(TYPES[o.parts[0].f[0]] ?? 'F', o.parts[0].f[1], o.parts[0].f[2]));
  while (n < max && !over) {
    if (!packed) { if (p + stride > data.length) break; line.set(data.subarray(p, p + stride)); p += stride; }
    else {
      let s = 0; while (s < slots) {
        if (!left) { if (p + 8 > data.length) { over = true; break; } ops = p; p += 8; left = 8; } const c = data[ops + 8 - left]; left--; if (!c) continue; if (c === 252) { over = true; break; }
        if (c === 253) { if (p + 8 > data.length) { over = true; break; } line.set(data.subarray(p, p + 8), s * 8); p += 8; } else if (c === 254) line.fill(32, s * 8, s * 8 + 8); else if (c === 255) line.set(gone, s * 8); else dv.setFloat64(s * 8, c - bias, le); s++;
      } if (s < slots) break;
    }
    for (let i = 0; i < out.length; i++) {
      const o = out[i], c = o.parts[0]; if (!c.w) { const v = dv.getFloat64(c.slot * 8, le); o.v.values.push(v === lost || v !== v ? null : says[i] ? says[i]!(v) : v); continue; }
      let x: Bytes; if (o.parts.length === 1) x = line.subarray(c.slot * 8, c.slot * 8 + c.w); else { x = new Uint8Array(o.w); let at = 0; for (const q of o.parts) { const k = Math.min(255, o.w - at); if (k <= 0) break; (x as Uint8Array).set(line.subarray(q.slot * 8, q.slot * 8 + k), at); at += k; } } const s = t(x); o.v.values.push(s === '' ? null : s);
    } n++;
  }
  const total = cases > n && n >= max ? cases : n;
  return framed([{ name: 'Data', vars: out.map(o => o.v), n: total, read: n }], { Title: t(title) || undefined, Saved: saved(made), 'Made with': maker(product), Note: cases > n && n < max ? 'The end of this file is missing' : undefined });
}

/* The portable form: text cards, numbers in base 30, and its own alphabet. */
const PORT = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz .<(+|&[]!$*);^-/|,%_>?`:#@\'="';
export function por(b: Bytes): Opened {
  const chars: number[] = []; { let col = 0; for (let i = 0; i < b.length; i++) { const c = b[i]; if (c === 13) continue; if (c === 10) { while (col > 0 && col < 80) { chars.push(32); col++; } col = 0; continue; } if (col === 80) col = 0; chars.push(c); col++; } }
  const s = Uint8Array.from(chars); if (s.length < 464) throw new Error('This SPSS file is damaged.'); const map = new Uint8Array(256); for (let i = 0; i < 256; i++) map[i] = i; for (let i = 0; i < PORT.length; i++) { const c = s[200 + 64 + i]; if (c && !(c === 0x30 && i)) map[c] = PORT.charCodeAt(i); }
  const asc = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) asc[i] = map[s[i]]; let p = 464; if (ascii(asc, 456, 8) !== 'SPSSPORT') throw new Error('This SPSS file is damaged.');
  const dec = decoder(guess([s.subarray(464)])), raw = (n: number) => { if (p + n > s.length || n < 0) throw new RangeError('past the end'); p += n; return dec(asc.subarray(p - n, p)); };
  const digit = (c: number) => c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 84 ? c - 55 : -1;
  const num = (): number | null => {
    while (asc[p] === 32) p++; if (asc[p] === 42) { p += 2; return null; } let neg = false; if (asc[p] === 45) { neg = true; p++; } let v = 0, scale = 0, frac = false, any = false;
    for (;; p++) { if (p >= asc.length) throw new RangeError('past the end'); const c = asc[p]; if (c === 46) { frac = true; continue; } const d = digit(c); if (d < 0) break; any = true; v = v * 30 + d; if (frac) scale--; }
    if (asc[p] === 43 || asc[p] === 45) { const s0 = asc[p++] === 45 ? -1 : 1; let e = 0; for (; digit(asc[p]) >= 0; p++) e = e * 30 + digit(asc[p]); scale += s0 * e; } if (asc[p] !== 47 || !any) throw new Error('This SPSS file is damaged.'); p++; const x = scale < 0 ? v / 30 ** -scale : v * 30 ** scale; return neg ? -x : x;
  };
  const int = () => { const n = num(); if (n === null || !Number.isInteger(n)) throw new Error('This SPSS file is damaged.'); return n; }, str = () => raw(int());
  p++; str(); str(); const cols: { v: Var; w: number; say: ReturnType<typeof shown> }[] = [], by = new Map<string, number>(), facts: Opened['facts'] = {}; const miss = (x: string) => { const c = cols[cols.length - 1]; if (c) c.v.missing = c.v.missing ? `${c.v.missing}, ${x}` : x; }, val = () => cols[cols.length - 1]?.w ? str() : num();
  for (;;) {
    const c = String.fromCharCode(asc[p++]); if (p > asc.length) throw new RangeError('past the end');
    if (c === 'F') break; if (c === '1') facts['Made with'] = str().trim(); else if (c === '2' || c === '3') str(); else if (c === '4' || c === '5') int(); else if (c === '6') str();
    else if (c === '7') { const w = int(), name = str(), f = [int(), int(), int()] as [number, number, number]; if (f[0] > 101 && f[0] < 124) f[0] -= 82; /* newer versions number the date formats from 102 */ int(); int(); int(); by.set(name, cols.length); cols.push({ w, say: w ? null : shown(TYPES[f[0]] ?? 'F', f[1], f[2]), v: { name, type: typed(f[0], w), format: named(...f), values: [] } }); }
    else if (c === '8') miss(String(val())); else if (c === '9') miss(`Lowest to ${val()}`); else if (c === 'A') miss(`${val()} to highest`); else if (c === 'B') miss(`${val()} to ${val()}`);
    else if (c === 'C') { const l = str(); if (cols.length) cols[cols.length - 1].v.label = l; }
    else if (c === 'D') { const names = Array.from({ length: Math.min(int(), 1e5) }, str), text = (cols[by.get(names[0]) ?? -1]?.w ?? 0) > 0, n = int(), m = new Map<Cell, string>(); for (let i = 0; i < n; i++) { const k = text ? str().trimEnd() : num(); m.set(k, str()); } for (const x of names) { const i = by.get(x); if (i !== undefined) cols[i].v.codes = m; } }
    else if (c === 'E') { const n = int(); for (let i = 0; i < n; i++) str(); } else throw new Error('This SPSS file is damaged.');
  }
  if (!cols.length) throw new Error('This SPSS file has no columns.'); let n = 0, short = false; const max = room(1e9, cols.length);
  try { while (n < max && p < asc.length && asc[p] !== 90) { const line = cols.map((c): Cell => { if (c.w) return str().trimEnd() || null; const v = num(); return v !== null && c.say ? c.say(v) : v; }); line.forEach((v, i) => cols[i].v.values.push(v)); n++; } } catch { short = true; }
  return framed([{ name: 'Data', vars: cols.map(c => c.v), n, read: n }], { ...facts, Note: short ? 'The end of this file is missing' : undefined });
}
