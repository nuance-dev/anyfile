import { Reader } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened } from '../../core/types.ts';
import { big, CAP, guess, tables, when, type Sheet } from './kit.ts';
import { lzf } from './unpack.ts';

type Val = string | number;
const num = (s: string): Cell => /^-?(0|[1-9]\d{0,14})(\.\d{1,14})?$/.test(s) ? +s : s, join = (l: Cell[]) => { let s = '', n = 0; for (const x of l) { if (s.length > 2000) return `${s}, … ${l.length - n} more`; s += (n++ ? ', ' : '') + String(x); } return s; };
/** Small collections are packed into one string in one of several ways. */
function ziplist(b: Bytes): Cell[] {
  const r = new Reader(b, true, 10), out: Cell[] = [];
  while (r.left > 0) { if (r.b[r.pos] === 255) break; if (r.u8() === 254) r.skip(4); const c = r.u8(), t = c >> 6; if (t < 3) { const n = t === 0 ? c & 63 : t === 1 ? (c & 63) << 8 | r.u8() : r.u32(false); out.push(guess(r.bytes(n))); } else if (c === 0xc0) out.push(r.i16()); else if (c === 0xd0) out.push(r.i32()); else if (c === 0xe0) out.push(whole(r)); else if (c === 0xf0) out.push(r.u24() << 8 >> 8); else if (c === 0xfe) out.push(r.i8()); else out.push((c & 15) - 1); } return out;
}
const whole = (r: Reader): Cell => { const v = big(r.v.getBigInt64(r.pos, true)); r.skip(8); return v; };
function listpack(b: Bytes): Cell[] {
  const r = new Reader(b, true, 6), out: Cell[] = [];
  while (r.left > 0) {
    const from = r.pos, c = r.u8(); if (c === 255) break;
    if (c < 128) out.push(c); else if (c < 192) out.push(guess(r.bytes(c & 63))); else if (c < 224) out.push(((c & 31) << 8 | r.u8()) << 19 >> 19); else if (c < 240) out.push(guess(r.bytes((c & 15) << 8 | r.u8())));
    else if (c === 0xf0) out.push(guess(r.bytes(r.u32()))); else if (c === 0xf1) out.push(r.i16()); else if (c === 0xf2) out.push(r.u24() << 8 >> 8); else if (c === 0xf3) out.push(r.i32()); else if (c === 0xf4) out.push(whole(r)); else throw new Error('damaged');
    const n = r.pos - from; r.skip(n < 128 ? 1 : n < 16383 ? 2 : n < 2097151 ? 3 : n < 268435455 ? 4 : 5);
  } return out;
}
const intset = (b: Bytes): Cell[] => { const r = new Reader(b), w = r.u32(), n = r.u32(), out: Cell[] = []; for (let i = 0; i < n && r.left >= w; i++) out.push(w === 2 ? r.i16() : w === 4 ? r.i32() : whole(r)); return out; };
function zipmap(b: Bytes): Cell[] { const r = new Reader(b, true, 1), out: Cell[] = []; for (let k = 0; r.left > 0; k ^= 1) { let n = r.u8(); if (n === 255) break; if (n === 254) n = r.u32(); const free = k ? r.u8() : 0; out.push(guess(r.bytes(n))); r.skip(free); } return out; }

interface Store { strings: Cell[][]; hashes: Cell[][]; lists: Cell[][]; sets: Cell[][]; sorted: Cell[][]; streams: Cell[][]; other: Cell[][] }
const HEAD: Record<keyof Store, [string, string[]]> = { strings: ['Strings', ['Key', 'Value']], hashes: ['Hashes', ['Key', 'Field', 'Value']], lists: ['Lists', ['Key', 'Position', 'Value']], sets: ['Sets', ['Key', 'Members', 'Member']], sorted: ['Sorted sets', ['Key', 'Member', 'Score']], streams: ['Streams', ['Key', 'Id', 'Fields']], other: ['Other', ['Key', 'Kind']] };
class Keys {
  dbs = new Map<number, Store>(); keys = 0; expiring = new Map<string, number>(); db = 0; total = new Map<Cell[][], number>();
  get s(): Store { let s = this.dbs.get(this.db); if (!s) this.dbs.set(this.db, s = { strings: [], hashes: [], lists: [], sets: [], sorted: [], streams: [], other: [] }); return s; }
  put(kind: keyof Store, row: Cell[]) { const l = this.s[kind]; this.total.set(l, (this.total.get(l) ?? 0) + 1); if (l.length < CAP) l.push(row); }
  out(facts: Opened['facts']): Opened {
    const sheets: Sheet[] = [], many = [...this.dbs.values()].filter(s => Object.values(s).some(l => l.length)).length > 1;
    for (const [n, s] of [...this.dbs].sort((a, b) => a[0] - b[0])) for (const k of Object.keys(HEAD) as (keyof Store)[]) { const l = s[k]; if (!l.length) continue; const ttl = l.some(r => this.expiring.has(`${n} ${r[0]}`)), keep = k === 'sets' ? [0, 2] : HEAD[k][1].map((_, i) => i); sheets.push({ name: many && n ? `${HEAD[k][0]} (${n})` : HEAD[k][0], header: true, total: this.total.get(l)! + 1, rows: [[...keep.map(i => HEAD[k][1][i]), ...(ttl ? ['Expires'] : [])], ...l.map(r => [...keep.map(i => r[i]), ...(ttl ? [this.expiring.has(`${n} ${r[0]}`) ? when(this.expiring.get(`${n} ${r[0]}`)!) : null] : [])])] }); }
    if (!sheets.length) sheets.push({ name: 'Keys', header: true, rows: [['Key', 'Value']] }); const o = tables(sheets, { Keys: this.keys.toLocaleString('en'), ...facts }); o.facts!.Rows = o.facts!.Tables = undefined; return o;
  }
}
export function rdb({ bytes: b }: Input): Opened {
  const r = new Reader(b, true, 9), k = new Keys(), aux: Record<string, string> = {}; let expire = 0, hurt = false;
  const len = (): [number, boolean] => { const c = r.u8(), t = c >> 6; if (t === 0) return [c & 63, false]; if (t === 1) return [(c & 63) << 8 | r.u8(), false]; if (t === 3) return [c & 63, true]; if (c === 0x80) return [r.u32(false), false]; if (c === 0x81) return [r.u64(false), false]; throw new Error('damaged'); }, size = () => { const [n, odd] = len(); if (odd) throw new Error('damaged'); return n; };
  const raw = (): Bytes | number => { const [n, odd] = len(); if (!odd) return r.bytes(n); if (n === 0) return r.i8(); if (n === 1) return r.i16(); if (n === 2) return r.i32(); if (n === 3) { const packed = size(), full = size(); return lzf(r.bytes(packed), full); } throw new Error('damaged'); };
  const bytes = (): Bytes => { const v = raw(); return typeof v === 'number' ? new TextEncoder().encode(String(v)) : v; }, str = (): Val => { const v = raw(); return typeof v === 'number' ? v : guess(v); }, some = (n: number) => { if (n > b.length) throw new Error('damaged'); return n; };
  const old = (): number => { const n = r.u8(); return n === 253 ? NaN : n === 254 ? Infinity : n === 255 ? -Infinity : +r.str(n); }, two = (l: Cell[], f: (a: Cell, b: Cell) => void) => { for (let i = 0; i + 1 < l.length; i += 2) f(l[i], l[i + 1]); };
  const value = (type: number, key: string) => {
    const hash = (f: Cell, v: Cell) => k.put('hashes', [key, f, typeof v === 'string' ? num(v) : v]), z = (m: Cell, s: Cell) => k.put('sorted', [key, m, typeof s === 'string' ? num(s) : s]), set = (l: Cell[]) => { for (const m of l) k.put('sets', [key, l.length, m]); }; let at = 0; const item = (v: Cell) => k.put('lists', [key, at++, v]);
    if (type === 0) { const v = str(); k.put('strings', [key, typeof v === 'string' ? num(v) : v]); }
    else if (type === 1) { for (let n = some(size()); n--;) item(str()); } else if (type === 2) { const l: Cell[] = []; for (let n = some(size()); n--;) l.push(str()); set(l); }
    else if (type === 3 || type === 5) { for (let n = some(size()); n--;) { const m = str(); z(m, type === 5 ? r.f64() : old()); } } else if (type === 4) { for (let n = some(size()); n--;) { const f = str(); hash(f, str()); } }
    else if (type === 9) two(zipmap(bytes()), hash); else if (type === 10) ziplist(bytes()).forEach(item); else if (type === 11) set(intset(bytes())); else if (type === 12) two(ziplist(bytes()), z); else if (type === 13) two(ziplist(bytes()), hash);
    else if (type === 14) { for (let n = some(size()); n--;) ziplist(bytes()).forEach(item); } else if (type === 16) two(listpack(bytes()), hash); else if (type === 17) two(listpack(bytes()), z); else if (type === 18) { for (let n = some(size()); n--;) { const plain = size() === 1, x = bytes(); if (plain) item(guess(x)); else listpack(x).forEach(item); } } else if (type === 20) set(listpack(bytes()));
    else if (type === 15 || type === 19 || type === 21) stream(type, key); else if (type === 7) { size(); size(); size(); size(); for (let op; (op = size());) { if (op === 1 || op === 2) size(); else if (op === 3) r.skip(4); else if (op === 4) r.skip(8); else if (op === 5) raw(); else throw new Error('damaged'); } k.put('other', [key, 'Data of a module']); } else throw new Error(`kind ${type}`);
  };
  const stream = (type: number, key: string) => {
    for (let n = some(size()); n--;) { const id = new Reader(bytes(), false), ms = id.u64(), seq = id.u64(), l = listpack(bytes()); let i = 0; const live = Number(l[i++]), dead = Number(l[i++]), nf = Number(l[i++]), names = l.slice(i, i += nf); i++; for (let e = 0; e < live + dead && i < l.length; e++) { const flag = Number(l[i++]), t = ms + Number(l[i++]), q = seq + Number(l[i++]), f: string[] = []; if (flag & 2) for (const x of names) f.push(`${x}: ${l[i++]}`); else for (let c = Number(l[i++]); c-- > 0; i += 2) f.push(`${l[i]}: ${l[i + 1]}`); i++; if (!(flag & 1)) k.put('streams', [key, `${t}-${q}`, f.join(', ')]); } }
    size(); size(); size(); if (type >= 19) { size(); size(); size(); size(); size(); }
    for (let g = some(size()); g--;) { raw(); size(); size(); if (type >= 19) size(); for (let p = some(size()); p--;) { r.skip(24); size(); } for (let c = some(size()); c--;) { raw(); r.skip(type >= 21 ? 16 : 8); for (let p = some(size()); p--;) r.skip(16); } }
  };
  try {
    for (;;) {
      const op = r.u8(); if (op === 255) break; if (op === 254) k.db = size(); else if (op === 253) expire = r.u32() * 1000; else if (op === 252) expire = r.u64(); else if (op === 251) { size(); size(); } else if (op === 250) { const n = String(str()); aux[n] = String(str()); } else if (op === 249) r.skip(1); else if (op === 248) size(); else if (op === 245) raw(); else if (op === 246) { raw(); raw(); raw(); } else if (op === 244) { size(); size(); size(); }
      else { const key = String(str()); k.keys++; if (expire) k.expiring.set(`${k.db} ${key}`, expire); expire = 0; value(op, key); }
    }
  } catch (e) { hurt = true; if (!k.keys) throw new Error('This snapshot is damaged.'); void e; }
  return k.out({ Server: aux['redis-ver'] ? `Redis ${aux['redis-ver']}` : aux['valkey-ver'] ? `Valkey ${aux['valkey-ver']}` : undefined, Saved: aux.ctime ? when(+aux.ctime * 1000) ?? undefined : undefined, Damage: hurt ? 'The rest of the file could not be read' : undefined });
}
/** The append-only log: every command that changed something. */
export function aof({ bytes: b }: Input): Opened {
  const r = new Reader(b), rows: Cell[][] = [['Command', 'Key', 'Values']]; let hurt = false, n = 0; const line = () => { const p = r.pos, e = b.indexOf(13, p); if (e < 0) throw new Error('cut short'); r.seek(e + 2); return String.fromCharCode(...b.subarray(p, Math.min(e, p + 40))); };
  try { while (!r.end) { const h = line(); if (h[0] === '#') { r.seek(b.indexOf(10, r.pos - 2) + 1); continue; } if (h[0] !== '*') throw new Error('damaged'); const c = +h.slice(1), args: string[] = []; if (!(c > 0 && c < 1e7)) throw new Error('damaged'); for (let i = 0; i < c; i++) { const l = line(); if (l[0] !== '$') throw new Error('damaged'); const x = r.bytes(+l.slice(1)); if (i < 400) args.push(guess(x)); r.skip(2); } n++; if (rows.length <= CAP) rows.push([args[0].toUpperCase(), args[1] ?? null, join(args.slice(2)) || null]); } } catch { hurt = true; if (n === 0) throw new Error('This log is damaged.'); }
  const o = tables([{ name: 'Commands', header: true, rows, total: n + 1 }], { Commands: n.toLocaleString('en'), Damage: hurt ? 'The end of the log is missing' : undefined }); o.facts!.Rows = undefined; return o;
}
