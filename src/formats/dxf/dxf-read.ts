// Splits a DXF file, written as text or as bytes, into sections, tables, blocks and entities.
import { Reader, ascii } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

type Val = string | number;
export class Ent {
  type: string; c: number[] = []; v: Val[] = []; sub: Ent[] = [];
  constructor(type: string) { this.type = type; }
  has(c: number) { return this.c.includes(c); }
  num(c: number, d = 0, from = 0) { const i = this.c.indexOf(c, from); if (i < 0) return d; const n = +this.v[i]; return Number.isFinite(n) ? n : parseFloat(String(this.v[i])) || d; }
  str(c: number, d = '', from = 0) { const i = this.c.indexOf(c, from); return i < 0 ? d : String(this.v[i]); }
  all(c: number) { const o: Val[] = []; for (let i = 0; i < this.c.length; i++) if (this.c[i] === c) o.push(this.v[i]); return o; }
  /** Every point whose x has this code. */
  points(c: number) { const o: [number, number, number][] = []; for (let i = 0; i < this.c.length; i++) if (this.c[i] === c) { let y = 0, z = 0; if (this.c[i + 1] === c + 10) { y = +this.v[i + 1] || 0; if (this.c[i + 2] === c + 20) z = +this.v[i + 2] || 0; } o.push([+this.v[i] || 0, y, z]); } return o; }
  point(c: number): [number, number, number] { return [this.num(c), this.num(c + 10), this.num(c + 20)]; }
  /** Where a subclass begins. */
  after(name: string) { for (let i = 0; i < this.c.length; i++) if (this.c[i] === 100 && this.v[i] === name) return i + 1; return 0; }
}
export interface Layer { color: number; rgb?: number; ltype: string; off: boolean; lw: number; noplot: boolean; h: string }
export interface Line { pat: number[]; marks: { at: number; text: string; x: number; y: number; size: number; rot: number; style: string; upright: boolean }[] }
export interface Block { name: string; base: [number, number, number]; ents: Ent[]; flags: number; path: string }
export interface Doc { version: string; head: Map<string, Ent>; layers: Map<string, Layer>; lines: Map<string, Line>; styles: Map<string, Ent>; dims: Map<string, Ent>; blocks: Map<string, Block>; records: Map<string, string>; model: Ent[]; paper: Ent[]; objects: Map<string, Ent>; layouts: Ent[] }

export const BINARY = 'AutoCAD Binary DXF\r\n\x1a\0';
const PAGE: Record<string, string> = { ansi_932: 'shift_jis', dos932: 'shift_jis', ansi_936: 'gbk', gb2312: 'gbk', ansi_949: 'euc-kr', ansi_950: 'big5', big5: 'big5', ansi_874: 'windows-874', ansi_1250: 'windows-1250', ansi_1251: 'windows-1251', ansi_1252: 'windows-1252', ansi_1253: 'windows-1253', ansi_1254: 'windows-1254', ansi_1255: 'windows-1255', ansi_1256: 'windows-1256', ansi_1257: 'windows-1257', ansi_1258: 'windows-1258', dos866: 'ibm866' };
function decoder(b: Bytes): TextDecoder {
  const h = ascii(b, 0, Math.min(b.length, 65536)), cp = /\$DWGCODEPAGE[\s\0]+(?:3[\s\0]+)?([\w-]+)/i.exec(h)?.[1].toLowerCase(), ver = /\$ACADVER[\s\0]+(?:1[\s\0]+)?AC(\d+)/.exec(h)?.[1]; if (ver && +ver >= 1021) return new TextDecoder('utf-8');
  try { const s = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, Math.min(b.length, 4e6) & ~3)); if (/[^\0-\x7f]/.test(s)) return new TextDecoder('utf-8'); } catch { /* another alphabet */ }
  return new TextDecoder(PAGE[cp ?? ''] ?? 'windows-1252');
}
type Take = (c: number, v: Val) => void;
function readText(b: Bytes, take: Take) {
  const s = decoder(b).decode(b), n = s.length; let i = 0; const row = () => { let e = s.indexOf('\n', i); if (e < 0) { e = s.indexOf('\r', i); if (e < 0 || !old) e = n; } const r = s.slice(i, s[e - 1] === '\r' ? e - 1 : e); i = e + 1; return r; }, old = !s.slice(0, 4000).includes('\n'); let bad = 0, some = 0;
  while (i < n) { const a = row().trim(); if (i > n) break; const p = i, v = row(); if (!/^-?\d{1,4}$/.test(a)) { if (!some || ++bad > 50 + some / 50) throw new Error('not a DXF'); i = p; continue; } some++; take(+a, v); if (+a === 0 && v.trim() === 'EOF') break; }
}
const hex = (b: Bytes) => { let s = ''; for (const x of b) s += x.toString(16).padStart(2, '0'); return s; };
function readBinary(b: Bytes, take: Take) {
  const r = new Reader(b, true, 22), dec = decoder(b), two = b[23] === 0; const str = () => { const z = b.indexOf(0, r.pos), e = z < 0 ? b.length : z, s = dec.decode(b.subarray(r.pos, e)); r.pos = e + 1; return s; };
  try {
    while (!r.end) {
      let c = two ? r.i16() : r.u8(); if (!two && c === 255) c = r.i16(); let v: Val;
      if (c < 0) v = str(); else if (c < 10) v = str(); else if (c < 60) v = r.f64(); else if (c < 80) v = r.i16(); else if (c < 100) v = r.i32(); else if (c < 110) v = str(); else if (c < 150) v = r.f64(); else if (c < 170) v = r.i64(); else if (c < 180) v = r.i16(); else if (c < 240) v = r.f64(); else if (c < 290) v = r.i16(); else if (c < 300) v = r.u8(); else if (c < 310) v = str(); else if (c < 320) v = hex(r.bytes(r.u8())); else if (c < 370) v = str(); else if (c < 390) v = r.i16(); else if (c < 400) v = str(); else if (c < 410) v = r.i16(); else if (c < 420) v = str(); else if (c < 430) v = r.i32(); else if (c < 440) v = str(); else if (c < 460) v = r.i32(); else if (c < 470) v = r.f64(); else if (c < 1000) v = str(); else if (c === 1004) v = hex(r.bytes(r.u8())); else if (c < 1010) v = str(); else if (c < 1060) v = r.f64(); else if (c < 1071) v = r.i16(); else if (c === 1071) v = r.i32(); else throw new Error('damaged');
      take(c, v); if (c === 0 && v === 'EOF') break;
    }
  } catch { /* a cut file keeps what came before */ }
}

export function read(b: Bytes): Doc {
  const d: Doc = { version: '', head: new Map(), layers: new Map(), lines: new Map(), styles: new Map(), dims: new Map(), blocks: new Map(), records: new Map(), model: [], paper: [], objects: new Map(), layouts: [] };
  let sec = '', want = false, cur: Ent | null = null, head: Ent | null = null, block: Block | null = null, host: Ent | null = null, table = '', some = 0;
  const done = (e: Ent) => {
    const t = e.type;
    if (sec === 'TABLES') {
      if (t === 'TABLE') { table = e.str(2); return; } const name = e.str(2).toLowerCase();
      if (t === 'LAYER') { const c = e.num(62, 7); d.layers.set(name, { color: Math.abs(c), rgb: e.has(420) ? e.num(420) : undefined, ltype: e.str(6, 'CONTINUOUS'), off: c < 0 || !!(e.num(70) & 1), lw: e.num(370, -3), noplot: e.has(290) && !e.num(290), h: e.str(5).toUpperCase() }); }
      else if (t === 'LTYPE') d.lines.set(name, ltype(e)); else if (t === 'STYLE') { d.styles.set(name, e); d.styles.set(`#${e.str(5)}`, e); } else if (t === 'DIMSTYLE') d.dims.set(name, e); else if (t === 'BLOCK_RECORD') d.records.set(e.str(5).toUpperCase(), e.str(2).toLowerCase());
    } else if (sec === 'BLOCKS' || sec === 'ENTITIES') {
      if (t === 'BLOCK') { block = { name: e.str(2) || e.str(3), base: e.point(10), ents: [], flags: e.num(70), path: e.str(1) }; d.blocks.set(block.name.toLowerCase(), block); host = null; return; }
      if (t === 'ENDBLK') { block = null; host = null; return; } if (t === 'ENDSEC') return; if (t === 'SEQEND') { host = null; return; }
      if (host && (t === 'VERTEX' || t === 'ATTRIB')) { host.sub.push(e); return; } host = t === 'POLYLINE' || (t === 'INSERT' && e.num(66)) ? e : null; some++;
      if (sec === 'BLOCKS') block?.ents.push(e); else (e.num(67) ? d.paper : d.model).push(e);
    } else if (sec === 'OBJECTS') { const h = e.str(5).toUpperCase(); if (h && t !== 'XRECORD') d.objects.set(h, e); if (t === 'LAYOUT') d.layouts.push(e); }
  };
  const take: Take = (c, v) => {
    if (typeof v === 'string') { if (c !== 1 && c !== 3 && c !== 2 && c !== 7 && c !== 8) v = v.trim(); else if (c !== 1 && c !== 3) v = v.trim(); }
    if (c === 0) { if (cur) done(cur); cur = null; if (v === 'SECTION') { want = true; return; } if (v === 'ENDSEC' || v === 'EOF') { sec = ''; block = null; host = null; return; } if (sec === 'TABLES' || sec === 'BLOCKS' || sec === 'ENTITIES' || sec === 'OBJECTS') cur = new Ent(String(v).toUpperCase()); return; }
    if (want && c === 2) { sec = String(v).toUpperCase(); want = false; head = null; return; }
    if (sec === 'HEADER') { if (c === 9) { head = new Ent(''); d.head.set(String(v).trim().toUpperCase(), head); } else head?.c.push(c), head?.v.push(v); return; }
    if (cur && c < 1000 || cur && sec === 'ENTITIES' && c <= 1071) { cur.c.push(c); cur.v.push(v); }
  };
  if (ascii(b, 0, 22) === BINARY) readBinary(b, take); else readText(b, take); if (cur) { sec ||= 'ENTITIES'; done(cur); } void table;
  if (!some) throw new Error('This drawing is empty.'); d.version = d.head.get('$ACADVER')?.str(1).trim() ?? ''; return d;
}
export function ltype(e: Ent): Line {
  const pat: number[] = [], marks: Line['marks'] = []; let m: Line['marks'][0] | null = null, flag = 0;
  for (let i = 0; i < e.c.length; i++) { const c = e.c[i], v = e.v[i]; if (c === 49) { pat.push(+v || 0); m = null; flag = 0; } else if (c === 74) { flag = +v; if (flag & 6 && pat.length) { m = { at: pat.length - 1, text: '', x: 0, y: 0, size: 1, rot: 0, style: '', upright: !!(flag & 1) }; if (flag & 2) marks.push(m); } } else if (m) { if (c === 9) m.text = String(v); else if (c === 44) m.x = +v; else if (c === 45) m.y = +v; else if (c === 46) m.size = +v; else if (c === 50) m.rot = +v; else if (c === 340) m.style = `#${v}`; } }
  return { pat, marks };
}
