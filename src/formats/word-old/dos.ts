// Word processors of the character screen. They all keep a line of text with a few codes in it; only the codes differ.
import { ascii } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { all, ebcdic, LOW437, pc, st } from './code.ts';
import { Flow, type Ink } from './flow.ts';

type Of = (b: Bytes) => Opened;
const CH = 6;   // one character, in points
/** Collects characters and hands them over when the look changes. */
class Pen {
  f: Flow; s = ''; constructor(f = new Flow()) { this.f = f; }
  put(t: string) { this.s += t; return this; }
  flush() { if (this.s) { this.f.text(this.s); this.s = ''; } return this; }
  look(i: Ink) { this.flush(); this.f.set(i); return this; }
  flip(k: 'b' | 'i' | 'u' | 's') { return this.look({ [k]: !this.f.ink[k] }); }
  end() { this.flush(); this.f.end(); return this; }
  /** A line that wrapped: the next word follows after one space. */
  soft() { if (this.s ? !/[\s-]$/.test(this.s) : this.f.open) this.s += ' '; return this; }
  page() { this.flush(); this.f.rule('page'); return this; }
  view(o: Parameters<Flow['view']>[0] = {}) { if (this.s) this.end(); return this.f.view({ mono: true, ...o }); }
}

/** Reads fixed lines whose wrapped ends are marked. The common left margin of a wrapped paragraph becomes a real margin. */
class Lines {
  align: Flow['para']['align']; p: Pen; lines: { s: string; look: Ink }[][] = [[]]; width = 0; drop = 0; constructor(p = new Pen()) { this.p = p; }
  put(t: string) { const l = this.lines[this.lines.length - 1], look = this.p.f.ink, e = l[l.length - 1]; if (e && e.look === look) e.s += t; else l.push({ s: t, look }); }
  look(i: Ink) { this.p.f.set(i); } flip(k: 'b' | 'i' | 'u' | 's') { this.look({ [k]: !this.p.f.ink[k] }); }
  soft() { this.lines.push([]); }
  hard() {
    const t = this.lines.map(l => l.map(x => x.s).join('')), lead = (s: string) => /^ */.exec(s)![0].length, keep = this.p.f.ink; let left = 0; this.width = Math.max(this.width, ...t.map(s => s.trimEnd().length));
    if (t.length > 1) { const rest = t.slice(1).filter(s => s.trim()); left = rest.length ? Math.min(...rest.map(lead)) : 0; }
    const first = lead(t[0]), n = this.lines.length; this.lines.forEach((l, i) => { let cut = n > 1 ? i ? lead(t[i]) : first : 0; l.forEach((x, j) => { let s = x.s; if (cut) { const k = Math.min(cut, lead(s)); s = s.slice(k); cut = k === x.s.length ? cut - k : 0; } if (i < n - 1 && j === l.length - 1) { s = s.trimEnd(); if (s.endsWith('\u001f')) s = s.slice(0, -1); else s += ' '; } if (s) { this.p.f.ink = x.look; this.p.f.text(s); } }); });
    this.p.f.ink = keep; this.p.f.end({ align: this.align, left: left * CH, first: n > 1 ? (first - left) * CH : 0 }); this.lines = [[]];
  }
  page() { if (this.lines.length > 1 || this.lines[0].length) this.hard(); this.p.f.rule('page'); }
  /** The margin every line shares is only paper. */
  view(o: Parameters<Flow['view']>[0] = {}) { if (this.lines.length > 1 || this.lines[0].some(x => x.s.trim())) this.hard(); let m = Infinity; const ps = this.p.f.blocks; for (const b of ps) if ('bits' in b) { const x = b.bits[0], s = b.bits.map(v => 't' in v ? v.t : '').join(''); if (!s.trim() || !x || !('t' in x)) continue; const lead = /^ */.exec(s)![0].length; m = Math.min(m, (b.p.left ?? 0) / CH + Math.min(0, (b.p.first ?? 0) / CH) + lead); } if (m > 0 && m < 60) { for (const b of ps) if ('bits' in b) { let d = m * CH; const l = Math.min(b.p.left ?? 0, d), x = b.bits[0]; b.p = { ...b.p, left: (b.p.left ?? 0) - l }; d -= l; if (d > 0 && x && 't' in x) x.t = x.t.slice(Math.min(Math.round(d / CH), /^ */.exec(x.t)![0].length)); } this.width -= m; } return this.p.f.view({ mono: true, width: Math.min(100, this.width || 72), ...o }); }
}
const cut = (b: Bytes, c = 0x1a) => { const i = b.indexOf(c); return i < 0 ? b : b.subarray(0, i); };

export const wordstar: Of = b => {
  const f = new Lines(), head = new Flow(), foot = new Flow(); let start = true, center = false, wide = 0, off = false; const n = b.length;
  const spaces = (k: number) => f.put(' '.repeat(Math.max(0, Math.min(k, 200))));
  const col = () => f.lines[f.lines.length - 1].reduce((a, x) => a + x.s.length, 0), blank = () => f.lines[f.lines.length - 1].every(x => !x.s.trim());
  const hard = (at: number) => { if (center) { f.p.f.para = { align: 'center' }; } f.hard(); if (center) { const k = f.p.f.blocks[f.p.f.blocks.length - 1]; if ('bits' in k) { k.p = { align: 'center' }; const x = k.bits[0]; if (x && 't' in x) x.t = x.t.trimStart(); } f.p.f.para = {}; } if ((b[at + 1] & 127) === 13) f.p.f.ink = {}; start = true; };
  for (let i = 0; i < n; i++) {
    const c = b[i], d = c & 127;
    if (c === 0x1d) { const l = b[i + 1] | b[i + 2] << 8, z = i + 2 + l; if (l < 3 || z >= n || b[z] !== 0x1d) continue; const t = b[i + 3]; if (t === 9 && !off) { const w = Math.round((b[i + 6] | b[i + 7] << 8) / 180); spaces(w || 1); } else if (t === 3 || t === 4) { const g = new Flow(); g.text(all(b.subarray(i + 4, z - 3), x => x === 13 ? '\n' : x >= 32 && x < 128 ? String.fromCharCode(x) : '').trim().replace(/^\.\.? ?\w*\n?/, '')); const e = f.lines[f.lines.length - 1]; if (g.open) { f.p.f.notes.list.push(g); f.p.f.notes.end.push(t === 4); e.push({ s: `[${f.p.f.notes.list.length}]`, look: { ...f.p.f.ink, pos: 'super' } }); f.look({}); } } i = z; continue; }
    if (c === 0x1b && b[i + 2] === 0x1c) { f.put(pc(b[i + 1]) < ' ' ? LOW437[b[i + 1]] ?? '' : pc(b[i + 1])); i += 2; start = false; continue; }
    if (start && c === 46) {
      let e = i; while (e < n && (b[e] & 127) !== 13 && b[e] !== 10) e++; const s = all(b.subarray(i, e), x => x >= 32 && x < 127 ? String.fromCharCode(x) : ''), m = /^\.([a-z.][a-z0-9.]?)\s*(.*)$/i.exec(s);
      if (m) { const k = m[1].toLowerCase(), v = m[2].trim(); if (k === 'pa') f.page(); else if (k === 'oc') center = /^(on|1)/i.test(v); else if (/^(he|h1)$/.test(k) && v && !head.blocks.length) head.text(v.replace(/#/g, '1')).end({}); else if (/^(fo|f1)$/.test(k) && v && !foot.blocks.length) foot.text(v.replace(/#/g, '1')).end({}); else if (k === 'rm' && +v > 20) wide = +v; while (e < n && (b[e] & 127) === 13) e++; if ((b[e] & 127) === 10) e++; i = e - 1; continue; }
    }
    if (c === 0x1a) break;
    if (d === 13) { const soft = c === 0x8d; if ((b[i + 1] & 127) === 10) i++; if (soft) { f.soft(); start = true; } else hard(i); continue; }
    if (d === 10) { if (!soft10(b, i)) hard(i); continue; }
    if (c === 0xa0) { if (blank()) f.put(' '); continue; }
    if (d >= 32 && d < 127) { f.put(String.fromCharCode(d)); start = false; continue; }
    if (c === 0x1f) { f.put(b[i + 1] === 0x8d || b[i + 1] === 13 ? '\u001f' : ''); if (b[i + 1] === 0x8d) { const l = f.lines[f.lines.length - 1], x = l.find(y => y.s.endsWith('\u001f')); if (x) x.s = x.s.replace(/-?\u001f$/, '\u001f'); } continue; }
    switch (d) { case 2: case 4: f.flip('b'); break; case 19: f.flip('u'); break; case 25: f.flip('i'); break; case 24: f.flip('s'); break; case 20: f.look({ pos: f.p.f.ink.pos ? undefined : 'super' }); break; case 22: f.look({ pos: f.p.f.ink.pos ? undefined : 'sub' }); break; case 15: f.put('\u00a0'); break; case 9: spaces(8 - col() % 8); break; case 12: f.page(); break; }
  }
  off = true; f.p.f.aside(head, 'top'); const o = () => { f.p.f.aside(foot, 'end'); return f.view(wide > 40 && wide < 110 ? { width: wide } : {}); }; if (f.lines.some(l => l.some(x => x.s.trim()))) f.hard(); return o();
};
const soft10 = (b: Bytes, i: number) => b[i] === 0x8a || (b[i - 1] & 127) === 13;

/** WordStar 2000: every code stands between two DEL characters and says its own name again at the end. */
export const wordstar2000: Of = b => {
  const f = new Lines(); let i = 0;
  while (i < b.length) {
    const c = b[i]; if (c !== 127) { if (c === 10) f.hard(); else if (c === 0x1a) break; else if (c >= 32) f.put(pc(c)); i++; continue; }
    const t = b[i + 1]; if (b[i + 2] === 127) { switch (t) { case 3: f.soft(); break; case 6: f.flip('u'); break; case 5: f.flip('b'); break; case 20: f.put('\t'); break; case 12: f.page(); break; case 1: case 2: f.flip('b'); break; } i += 3; continue; }
    let e = i + 2; while (e < b.length && !(b[e] === t && b[e + 1] === 127)) e++; i = e + 2;
  } return f.view();
};

export const multimate: Of = b => {
  const f = new Pen(); let from = 1024; while (from < b.length && !(b[from + 2] === 0xff && b[from + 4] === 0xb3)) from += 1024; if (from >= b.length) throw new Error('no text');
  let first = true, center = false, step = 1024; for (let s = from + 512; s + 5 < b.length; s += 1024) if (b[s + 2] === 0xff && b[s + 3] === 3 && b[s + 4] === 0xb3) step = 512; const line = () => { f.flush(); f.f.end(center ? { align: 'center' } : {}); center = false; };
  for (let s = from; s < b.length; s += step) {
    const e = Math.min(b.length, s + step); let i = s + 2; const fresh = b[i] === 0xff && b[i + 2] === 0xb3; if (fresh && !first) f.page(); if (fresh) first = false;
    for (; i < e; i++) {
      const c = b[i]; if (c === 0) { if (b[i + 1] === 0) break; continue; } if (c === 0xc1) break;
      if (c === 0xb3 && (i === s + 4 || b[i - 1] === 0xae || b[i - 1] === 0xff)) { while (i < e && b[i] !== 0xae) i++; continue; }
      if (c === 0xff) { const a = b[++i]; f.look({ u: a === 1 || (a & 15) === 1, b: a > 7 && a < 128 && a !== 0x70 }); }
      else if (c === 0xae) line(); else if (c === 0xaf || c === 0x1a) f.put('\t'); else if (c === 0x1d) { center = true; } else if (c === 0x9e) { if (b[i + 1] > 48 && b[i + 1] < 58) i++; } else if (c === 0xc3) { let z = i + 1; while (z < e && b[z] !== 0xc3 && z - i < 40) z++; if (b[z] === 0xc3 && z > i + 1 && /^[\w .-]+$/.test(ascii(b, i + 1, z - i - 1))) { f.put(`${ascii(b, i + 1, z - i - 1)}: `); i = z; if (b[i + 1] === 0xae) i++; } }
      else if (c === 0x9f || c === 0xd7 || c === 0x9d || c === 0xa9) { /* print controls */ } else if (c >= 32) f.put(pc(c));
    }
  } return f.view({ width: 78 });
};

/** Volkswriter and CEOwrite wrap at real line ends and mark only the ends that were typed. */
const typed = (hard: number, bold: number, under: number): Of => b => {
  const f = new Lines(), t = cut(b); let from = 0; let start = true;
  for (let i = from; i < t.length; i++) { const c = t[i]; if (start && c === 46 && (hard === 0x1b || t[i + 1] === 46)) { while (i < t.length && t[i] !== 10) i++; if (/header-start|footer-start/.test(ascii(t, Math.max(0, i - 40), 40).split('\n').pop()!)) { const s = ascii(t, i, 4000), k = s.search(/\.\*(?:header|footer)-end/); if (k > 0) { i += k; while (i < t.length && t[i] !== 10) i++; } } continue; } start = false; if (c === hard) { while (t[i + 1] === 13 || t[i + 1] === 10) { i++; if (t[i] === 10) break; } f.hard(); start = true; } else if (c === 10) { f.soft(); start = true; } else if (c === bold) f.flip('b'); else if (c === under) f.flip('u'); else if (c === 12) f.page(); else if (c >= 32) f.put(pc(c)); }
  return f.view();
};
export const volkswriter = typed(0x14, 0x12, 0x1f), ceowrite = typed(0x1b, 0x1c, 0x1f);

/** Digital's exchange form: everything is printable, braces stand for control characters. */
export const wpsplus: Of = b => {
  const s = ascii(cut(b, 0xff)).replace(/@\0/g, '').replace(/^t\0[\s\S]*?\0\0+/, '').replace(/\|N[\s\S]{0,40}?\|O/g, ''), f = new Lines(), from = s.indexOf('BOTTOM|J'); let i = from < 0 ? 0 : from + 8; if (from >= 0) { const k = s.indexOf('{*{\'', i); if (k > 0 && k - i < 60) i = k + 4; }
  for (; i < s.length; i++) { const c = s[i], d = s[i + 1]; if (c === '{') { i++; if (d === "'") { if (s.startsWith("|J{&{'", i + 1)) { f.soft(); i += 6; } } else if (d === '%') f.look({ u: true }); else if (d === '$') f.look({ u: false }); else if (d === '#') f.look({ b: true }); else if (d === '"') f.look({ b: false }); } else if (c === '|') { i++; if (d === 'J') f.hard(); else if (d === 'L') { /* a new page */ f.page(); } } else if (c >= ' ') f.put(c); }
  return f.view();
};

export const wang: Of = b => {
  const f = new Pen(); let from = 256; while (from < b.length && !(b[from] === 0x86 && b[from + 1] > 47 && b[from + 1] < 58)) from += 256; if (from >= b.length) throw new Error('no text'); let hard = true, first = true;
  for (let s = from - from % 1024; s < b.length; s += 1024) {
    const e = Math.min(b.length, s + 1022); let i = Math.max(s, from); if (b[i] === 0x86) { if (!first) f.page(); first = false; while (i < e && b[i] !== 0x83) i++; i++; hard = true; }
    for (; i < e; i++) { const c = b[i]; if (c === 0x1f && b[i + 1] === 0xff || c === 0) break; if (c === 0x83) { f.end(); hard = true; continue; } if (c === 0x82 || c === 0x84 && !hard) f.put('\t'); else if (c === 0x86) { while (i < e && b[i] !== 0x83) i++; } else if (c >= 32 && c < 128) f.put(String.fromCharCode(c)); else if (c > 0x9f) f.look({ u: true }).put(String.fromCharCode(c & 127)).look({ u: false }); hard = false; }
  } return f.view({ width: 72 });
};

/** Lines stand between their own length, written before and after. */
export const wordmarc: Of = b => {
  const f = new Lines(); let i = 0;
  while (i + 4 <= b.length) {
    const n = b[i] << 8 | b[i + 1], e = i + n - 2; if (n < 5 || e + 2 > b.length || (b[e] << 8 | b[e + 1]) !== n) { i++; continue; } const t = b.subarray(i + 2, e); i = e + 2; if (t[0] === 0x1b && t[1] === 0 && t[2] !== 0x40) continue; let hard = false;
    for (let k = 0; k < t.length; k++) { const c = t[k]; if (c === 0x1b) { const m = t[k + 1], v = t[k + 2]; if (m === 1) { f.look({ u: v === 4 ? true : v === 5 ? false : f.p.f.ink.u }); k += 2; } else if (m === 3 && v === 7) { const was = f.p.f.ink; f.look({ b: true }); if (t[k + 4] !== undefined) f.put(String.fromCharCode(t[k + 4])); f.p.f.ink = was; k += 4; } else if (m === 3) k += 4; else k += 2; } else if (c === 13) hard = true; else if (c === 9) f.put('\t'); else if (c === 12) f.page(); else if (c >= 32) f.put(pc(c)); }
    if (hard) f.hard(); else f.soft();
  } return f.view();
};

/** The first block lists the others in reading order; every line carries its looks as counted runs behind it. */
export const samna: Of = b => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), order: number[] = []; for (let p = 6; p < 512; p += 2) { const n = v.getUint16(p, true); if (!n || (n + 1) * 512 > b.length || order.includes(n)) break; order.push(n); }
  const t = new Uint8Array(order.length * 512); order.forEach((n, i) => t.set(b.subarray(n * 512, n * 512 + 512), i * 512)); const f = new Lines(); let p = 0;
  while (p + 24 < t.length) {
    if (t[p] !== 0xf5) { p++; continue; } const l = t[p + 2] | t[p + 3] << 8, k = t[p + 1]; if (l < 2 || p + l + 4 > t.length || (t[p + l + 2] | t[p + l + 3] << 8) !== (0x10000 - l - 2)) { p++; continue; }
    const n = t[p + 18] | t[p + 19] << 8, e = p + 20 + n; if (k === 1 && t[p + 17] === 2 && n && e <= p + l + 2) { let a = e, left = t[a + 1], look = t[a], hard = false; for (let i = p + 20; i < e; i++) { while (left === 0 && a + 3 < p + l + 2) { a += 2; look = t[a]; left = t[a + 1]; } left--; const u = (look & 32) > 0, w = (look & 64) > 0, o = f.p.f.ink; if (!!o.u !== u || !!o.b !== w) f.look({ u, b: w }); const c = t[i]; if (c === 0x11) hard = true; else if (c === 12) f.page(); else f.put(c === 9 ? '\t' : c === 0 || c === 0xfa ? ' ' : c < 32 ? '' : pc(c)); } if (hard) f.hard(); else f.soft(); }
    p += l + 4;
  } return f.view();
};

/** Borland Sprint: a code opens a look, 0E closes the last one. */
export const sprint: Of = b => {
  const p = new Lines(), t = cut(b), stack: Ink[] = []; let start = true;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]; if (c === 0x0b && start) { while (i < t.length && t[i] !== 10) i++; continue; } if (c === 10) { p.hard(); stack.length = 0; p.p.f.ink = {}; p.align = undefined; start = true; continue; } if (c === 13) continue; start = false;
    if (c === 0x0f) { let d = 1, k = i + 1; while (k < t.length && d) { if (t[k] === 0x0f) d++; if (t[k] === 0x0e) d--; k++; } const w = ascii(t, i + 1, Math.min(40, k - i - 2)); i = k - 1; if (/^BEGIN (HEADER|FOOTER|COMMENT)/i.test(w)) { const s = ascii(t, k, 6000), z = s.search(/\x0fEND (HEADER|FOOTER|COMMENT)/i); if (z >= 0) { i = k + z - 1; } } if (t[i + 1] === 10) i++; start = true; continue; }
    if (c === 6) { p.align = 'center'; continue; } if (c === 0x0e) { p.p.f.ink = stack.pop() ?? {}; continue; } const k: Ink | null = c === 2 ? { b: true } : c === 0x15 ? { u: true } : c === 9 || c === 0x0c || c === 0x1f || c >= 32 ? null : c === 5 || c === 0x10 ? { i: true } : {}; if (k) { stack.push(p.p.f.ink); p.look(k); continue; }
    if (c === 0x1f) p.soft(); else if (c === 12) p.page(); else p.put(c === 9 ? '\t' : pc(c));
  } return p.view();
};

/** PFS:Write and its relatives. A letter with its high bit set is followed by how it looks. */
const pfs = (from: number, blocks: boolean): Of => b => {
  const f = new Pen(); let k = b[from] === 0x0c ? from + 1 : from; const t = b;
  for (; k < t.length; k++) {
    const c = t[k];
    if (blocks && c === 7) { const l = t[k + 1]; if (l > 2 && t[k + l - 1] === 7 && t[k + l - 2] === l) { k += l - 1; continue; } }
    if (blocks ? c === 1 || c === 0 || c === 13 : c === 12 || c === 13) { if (blocks && c === 0 && t[k + 1] === 0) break; f.end(); if (blocks && c === 0 && t[k + 1] === 32) k++; continue; }
    if (c === 12) { f.page(); continue; } if (c === 0 || c === 0x1a) break;
    if (c > 127 && t[k + 1] > 127) { let a = t[++k], more = 0; if (a === 0xc0 && t[k + 1] > 127 && t[k + 1] < 0x90) more = t[++k]; const g = !more && (a & 0x48) !== 0, was = f.f.ink; f.flush(); f.look({ b: (a & 2) > 0, u: (a & 1) > 0, i: !more && (a & 4) > 0, pos: more === 0x84 ? 'super' : more === 0x90 ? 'sub' : undefined }); f.put(g ? pc(c) : String.fromCharCode(c & 127)); f.flush(); f.f.ink = was; continue; }
    if (c >= 32) f.put(pc(c)); else if (c === 9) f.put('\t');
  } return f.view({ width: 78 });
};
export const pfswrite = pfs(1024, true), firstchoice = pfs(512, false);

export const qanda: Of = b => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), f = new Pen(); let p = b.indexOf(0x80); while (p > 0 && p < 80 && !(v.getUint32(p, true) === 0x80 || v.getUint32(p, true) === 0xc0)) p++; let first = Infinity;
  for (; p + 11 <= b.length && p < first; p += 11) { const n = v.getUint16(p + 4, true), at = v.getUint32(p + 6, true) + 38; if (!n || at + n > b.length || at < p) break; first = Math.min(first, at); for (let i = at; i < at + n; i++) { const c = b[i]; if (c === 255) { const a = b[++i]; if (a === 1) f.end(); else if (a === 2) f.page(); } else if (c === 9) f.put('\t'); else if (c >= 32) f.put(pc(c)); } }
  return f.view({ width: 78 });
};

export const pctype: Of = b => {
  const f = new Pen(); let from = 20, first = true; while (from < b.length - 6 && !(b[from] === 255 && b[from + 3] === 255 && b[from + 6] === 255)) from++; while (b[from] === 255) from++; if (b[from] === 0x1f) from++; else from--; if (from >= b.length - 1) throw new Error('no text');
  for (let i = from; i < b.length; i++) { const c = b[i]; if (c === 0x1a) break; if (c === 13) continue; if (c === 10) { f.end(); first = true; continue; } if (c === 12) { f.page(); first = true; while (i + 1 < b.length && b[i + 1] < 32) i++; continue; } if (c === 255) { i++; continue; } if (c === 0xf0 || c === 0xe1) continue; if (c === 0xa8 && first) { while (i + 1 < b.length && b[i + 1] !== 10) i++; i++; continue; } first = false; if (c === 0xa8) continue; f.put(c < 32 ? '' : pc(c)); }
  return f.view({ width: 78 });
};

/** ST Writer: lines end with a zero, control characters carry their number behind them. */
export const stwriter: Of = b => {
  const f = new Pen(); let i = b.indexOf(0) + 1, align = 0, small: Flow | null = null; const head = new Flow(), foot = new Flow(), main = f.f;
  for (; i < b.length; i++) {
    const c = b[i]; if (c === 0) { if (small) { f.flush(); small = null; f.f = main; } else { f.flush(); f.f.end(align === 1 ? { align: 'center' } : align > 1 ? { align: 'right' } : {}); } align = 0; continue; } if (c === 0x1a) break;
    if (c === 3) { align++; continue; } if (c === 5) { f.page(); continue; } if (c === 8 || c === 6) { f.flush(); small = c === 8 ? head : foot; f.f = small; continue; }
    if (c < 32) { if (c === 7) { i++; continue; } while (b[i + 1] > 47 && b[i + 1] < 58) i++; continue; } if (c > 127) { const u = f.f.ink; f.flush(); f.f.ink = { ...u, u: true }; f.put(st(c & 127)).flush(); f.f.ink = u; continue; } f.put(st(c));
  } f.flush(); f.f.close(); f.f = main; main.aside(head, 'top').aside(foot, 'end'); return f.view({ width: 80 });
};

export const deskmate: Of = b => {
  const f = new Pen(), t = cut(b); let i = b.indexOf(10) + 1, mid = false;
  for (; i > 0 && i < t.length; i++) { const c = t[i]; if (c === 10) { f.flush(); f.f.end(mid ? { align: 'center' } : {}); mid = false; } else if (c === 3 && t[i + 4] === 4) { mid = t[i + 1] > 0; i += 4; } else if (c === 0x11) f.look({ u: true }); else if (c === 0x10) f.look({ u: false }); else if (c === 12) f.page(); else if (c >= 32) f.put(pc(c)); }
  return f.view({ width: 78 });
};

export const manuscript: Of = b => {
  const f = new Flow(), s = all(b, pc), at = s.indexOf('*B0'); for (const l of s.slice(at < 0 ? 0 : at + 3).split('\r\n')) { if (l[0] !== 'T') { if (/^\*[^B]/.test(l) && f.blocks.length) break; continue; } const t = l.slice(1).replace(/-q\?/g, ''), parts = t.replace(/\0/g, '').split('\x1d'), body = parts[0].replace(/\x10 ?\x04?/g, '\t').replace(/[\x01-\x08\x0b-\x1f]/g, ''); if (body.trim()) f.text(body).end({ after: 0 }); else f.end({}); for (let k = 2; k < Math.min(parts.length, 6); k++) f.end({}); }
  return f.view({ mono: true, width: 76 });
};

/** IBM's revisable text: EBCDIC in fields that say their own length. */
export const rft: Of = b => {
  const f = new Lines(); let p = 0, pages = 0; const loud = b.indexOf(0x4f) >= 0 && !b.includes(0x5a, 400);
  while (p + 5 <= b.length) {
    const n = b[p] << 8 | b[p + 1]; if (n < 5) break; const kind = b[p + 2] << 8 | b[p + 3], t = b.subarray(p + 5, Math.min(b.length, p + n)); p += n; if (kind === 0xe104 && pages++) { /* the page number comes before its text */ } if (kind !== 0xe807) continue;
    for (let i = 0; i < t.length; i++) { const c = t[i]; if (c === 0x2b) { const k = t[i + 1], l = t[i + 2] ?? 0; if (k === 0xd1 && l === 2) { if (t[i + 3] === 0x8a) f.look({ b: true }); if (t[i + 3] === 0x8e) f.look({ b: false }); } if (k === 0xd4) { if (t[i + 3] === 0x0a) f.look({ u: true }); if (t[i + 3] === 0x0e) f.look({ u: false }); } i += 1 + Math.max(1, l); } else if (c === 6) f.hard(); else if (c === 0x15 || c === 0x25) { if (t[i + 1] === c || t[i + 1] === 0x40 && t[i + 2] === 0x40 && t[i + 3] === 0x40 || !f.lines[f.lines.length - 1].length) f.hard(); else f.soft(); } else if (c === 5 || c === 0x39) f.put('\t'); else if (c === 0x0c) { /* where the page happened to end */ } else if (c === 0x38) f.look({ pos: f.p.f.ink.pos === 'sub' ? undefined : 'super' }); else if (c === 0x09) f.look({ pos: f.p.f.ink.pos === 'super' ? undefined : 'sub' }); else if (c === 0x41) f.put('\u00a0'); else if (c === 0xca) f.put(''); else if (c >= 0x40 && c < 0xff) f.put(loud && c === 0x4f ? '!' : ebcdic(c)); }
  } return f.view();
};

/** AppleWorks for the Apple II: records of a length and a kind. */
export const appleworks2: Of = b => {
  const f = new Pen(); let p = 300, para: Flow['para'] = {}, left = 0, ind = 0, join = false; if (b[183]) p += 2; const last = () => { f.flush(); f.f.end({ ...para, left: left * CH, first: ind ? -ind * CH : 0 }); join = false; };
  while (p + 2 <= b.length) {
    const v = b[p], k = b[p + 1]; p += 2; if (v === 255 && k === 255) break;
    if (k === 0) { const e = p + v, t = b.subarray(p + 2, Math.min(b.length, e)), n = b[p + 1] & 127, cr = b[p + 1] & 128, ruler = b[p] === 255; p = e; if (ruler) continue; if (join) f.soft(); for (let i = 0; i < Math.min(n, t.length); i++) { const c = t[i]; if (c >= 32) f.put(String.fromCharCode(c < 128 ? c : c & 127)); else switch (c) { case 1: f.look({ b: true }); break; case 2: f.look({ b: false }); break; case 3: f.look({ pos: 'super' }); break; case 4: case 6: f.look({ pos: undefined }); break; case 5: f.look({ pos: 'sub' }); break; case 7: f.look({ u: true }); break; case 8: f.look({ u: false }); break; case 9: f.put('1'); break; case 11: f.put('\u00a0'); break; case 22: f.put('\t'); break; } } if (cr) last(); else join = true; }
    else if (k === 0xd0) { if (join) last(); else f.f.end({}); } else if (k === 0xdf || k === 0xe0) para = { align: 'left' }; else if (k === 0xe1) para = { align: 'center' }; else if (k === 0xdc) para = { align: 'right' }; else if (k === 0xde) ind = v; else if (k === 0xe9) f.page(); else if (k === 0xda) left = Math.max(0, v - 10) * 0;
  } f.flush(); if (f.f.open) last(); return f.view({ width: 78 });
};

export const quill: Of = b => {
  const f = new Pen(), end = Math.min(b.length, (b[10] << 24 | b[11] << 16 | b[12] << 8 | b[13]) >>> 0 || b.length), head = new Flow(), foot = new Flow(); const main = f.f; let k = 0; f.f = head;
  for (let i = 20; i < end; i++) { const c = b[i]; if (c === 0) { f.flush(); f.f.end({}); k++; f.f = k === 1 ? foot : main; continue; } if (c === 14 && k > 1) break; if (c === 15) f.flip('b'); else if (c === 16) f.flip('u'); else if (c === 17) f.look({ pos: f.f.ink.pos ? undefined : 'super' }); else if (c === 18) f.look({ pos: f.f.ink.pos ? undefined : 'sub' }); else if (c === 9) f.put('\t'); else if (c === 12) f.page(); else if (c >= 32) f.put(c < 127 ? String.fromCharCode(c) : ql(c)); }
  f.f = main; main.aside(head, 'top').aside(foot, 'end'); return f.view({ width: 78 });
};
const QL = '©äãâéöõøüçñæœáàâëèêïíìîóòôúùûßȼ¥`ÄÃÅÉÖÕØÜÇÑÆŒαδθλμπφ¡¿§¤«»°÷←→↑↓', ql = (c: number) => QL[c - 127] ?? '';

