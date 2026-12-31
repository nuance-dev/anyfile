// WordPerfect: a stream of text with codes in it. Four generations of codes, one way of writing them down.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { mac, pc } from './code.ts';
import { Flow, type CellOf, type Ink, type Para } from './flow.ts';
import { SETS, SETS5 } from './wp-sets.ts';

const INTL = '\0åÅæÆäÄáàâãÃçÇëéÉèêíñÑøØõÕöÖüÜúùß', U = 72 / 1200, JUST = ['left', 'justify', 'center', 'right', 'justify', 'left'] as const;
const letter = (set: number, c: number, v5 = false) => { const s = v5 && SETS5[set] || (set === 0 ? '' : SETS[set]); if (set === 0) return c >= 32 && c < 127 ? String.fromCharCode(c) : ''; const g = s?.[c]; return g && g !== '\ufffd' ? g : ''; };
const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
const STEP: Record<string, number> = { xl: 2, vl: 1.5, l: 1.2, s: .8, f: .6 };

/** Where the codes meet the page. */
class Desk {
  f: Flow; on = new Set<string>(); pt = 0; font = ''; color = ''; s = '';
  just: Para['align'] = 'left'; left = 0; right = 0; base = -1; rbase = -1; ind = 0; indR = 0; hang = 0; first = 0; after = 0; line = 1; now: Para['align'] | undefined; mute = 0;
  grid: { rows: CellOf[][]; widths: number[]; keep: Flow } | null = null; depth: number; skip = false;
  constructor(f: Flow, depth = 0) { this.f = f; this.depth = depth; }
  put(t: string) { if (!this.mute) this.s += t; }
  flush() { if (this.s) { this.f.text(this.s); this.s = ''; } }
  look() { this.flush(); const o = this.on, k = [...o].find(x => STEP[x]); const ink: Ink = { b: o.has('b') || undefined, i: o.has('i') || undefined, u: o.has('uu') ? 'double' : o.has('u') || undefined, s: o.has('strike') || undefined, small: o.has('caps') || undefined, pos: o.has('sup') ? 'super' : o.has('sub') ? 'sub' : undefined, color: this.color || (o.has('red') ? '#c0272d' : undefined), font: this.font || undefined, size: this.pt || k ? (this.pt || 12) * (k ? STEP[k] : 1) : undefined }; this.f.ink = ink; }
  attr(name: string | undefined, on: boolean) { if (!name || this.on.has(name) === on) return; if (on) this.on.add(name); else this.on.delete(name); this.look(); }
  get empty() { return !this.s.trim() && !this.f.open; }
  soft() { if (this.s ? !/[\s-]$/.test(this.s) : this.f.open) this.put(' '); }
  tab() { this.put('\t'); }
  indent(both = false) { if (!this.empty) { if (!this.hang) { this.hang = 36; } this.ind += 36; this.put('\t'); } else { this.ind += 36; this.s = ''; } if (both) this.indR += 36; }
  center() { if (this.empty) { this.now = 'center'; this.s = ''; } else this.put('\t'); }
  flushRight() { if (this.empty) { this.now = 'right'; this.s = ''; } else { this.flush(); this.f.push(); } }
  hard() { this.flush(); const l = Math.max(0, this.left + this.ind); this.f.end({ align: this.now ?? this.just, left: l, right: Math.max(0, this.right + this.indR), first: this.hang ? -this.hang : this.first, tab: 36, after: this.after || undefined, line: this.line }); this.now = undefined; this.ind = this.indR = this.hang = 0; }
  end() { this.flush(); if (this.f.open) this.hard(); }
  page() { this.end(); if (!this.grid) this.f.rule('page'); }
  margins(l: number, r: number) { if (l >= 0) { if (this.base < 0 || l < this.base) { this.base = l; } this.left = (l - this.base) * U; } if (r >= 0) { if (this.rbase < 0 || r < this.rbase) this.rbase = r; this.right = (r - this.rbase) * U; } }
  tableOn(widths: number[] = []) { this.end(); if (this.grid) this.tableOff(); this.grid = { rows: [], widths, keep: this.f }; }
  row() { if (!this.grid) this.tableOn(); this.end(); this.grid!.rows.push([]); if (this.grid!.rows.length > 20000) throw new Error('too many rows'); this.f = new Flow(this.grid!.keep); this.look(); }
  cell(span = 1, down = 1, back?: string) { if (!this.grid) this.tableOn(); if (!this.grid!.rows.length) this.row(); this.end(); this.f = new Flow(this.grid!.keep); if (!this.skip) this.grid!.rows[this.grid!.rows.length - 1].push({ flow: this.f, span: Math.min(span, 64), down: Math.min(down, 500), back }); this.look(); }
  tableOff() { const g = this.grid; if (!g) return; this.end(); this.grid = null; this.f = g.keep; this.f.table(g.rows, g.widths); this.look(); }
  done() { this.end(); this.tableOff(); return this.f; }
}
type Run = (b: Bytes, d: Desk) => void;
const inside = (run: Run, b: Bytes, d: Desk) => { const k = new Desk(new Flow(d.f), d.depth + 1); k.pt = d.pt; k.font = d.font; if (d.depth < 4) try { run(b, k); } catch { /* what was read so far stays */ } return k.done(); };

/* 4.2: no header at all */
const SIZE42 = [6, 4, 3, 5, 5, 6, 4, 6, 8, 42, 3, 6, 4, 3, 4, 3, 6, 0, 0, 4, 4, 4, 6, 0, 4, 4, 4, 4, 0, 24, 4, 0, 4, 3, 0, 150, 6, 23, 11, 3, 3, 0, 0, 0, 4, 0, 44, 18, 6, 106, 0, 100, 4, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0];
const run42: Run = (b, d) => {
  for (let i = 0; i < b.length; i++) {
    const c = b[i]; if (c >= 32 && c < 127) { d.put(String.fromCharCode(c)); continue; }
    if (c >= 0xc0 && c < 0xff) { const n = SIZE42[c - 0xc0]; if (c === 0xe1) d.put(pc(b[i + 1])); if (c === 0xc3) d.center(); if (c === 0xc4) d.flushRight(); if (n) { if (b[i + n - 1] !== c) continue; i += n - 1; continue; } let e = i + 1; while (e < b.length && b[e] !== c) e++; if (e >= b.length) continue; if (c === 0xd1 && d.depth === 0) { const k = b.subarray(i + 1, e), z = k.lastIndexOf(0xd1), h = inside(run42, k.subarray(z < 0 ? 2 : z), d); if (h.plain.trim().length > 1) d.f.aside(h, b[i + 1] & 2 ? 'end' : 'top'); } i = e; continue; }
    switch (c) { case 9: d.tab(); break; case 10: d.hard(); break; case 11: case 13: case 0x8c: d.soft(); break; case 12: d.page(); break; case 0x90: d.attr('red', true); break; case 0x91: d.attr('red', false); break; case 0x92: d.attr('strike', true); break; case 0x93: d.attr('strike', false); break; case 0x94: d.attr('u', true); break; case 0x95: d.attr('u', false); break; case 0x9d: d.attr('b', true); break; case 0x9c: d.attr('b', false); break; case 0xb2: d.attr('i', true); break; case 0xb3: d.attr('i', false); break; case 0xa0: d.put('\u00a0'); break; case 0xa9: case 0xaa: case 0xab: d.put('-'); break; }
  }
};
export const wp42 = (b: Bytes): Opened => { const e = b.indexOf(0x1a), d = new Desk(new Flow()); run42(e > b.length - 600 && e > 0 ? b.subarray(0, e) : b, d); return d.done().view({ mono: true, width: 74 }); };

/* 5.0 and 5.1 */
const ATTR5 = ['xl', 'vl', 'l', 's', 'f', 'sup', 'sub', '', 'i', '', 'red', 'uu', 'b', 'strike', 'u', 'caps'], SIZE5 = [4, 9, 11, 3, 3, 5, 6, 7, 4, 5, 6, 6, 8, 10, 10, 12];
const run5 = (fonts: { name: string; size: number }[], pics: Map<number, Bytes>): Run => {
  const run: Run = (b, d) => {
    const r = new Reader(b);
    while (!r.end) {
      const at = r.pos, c = r.u8();
      if (c >= 32 && c < 127) { d.put(String.fromCharCode(c)); continue; }
      if (c >= 0xc0 && c < 0xd0) { const n = SIZE5[c - 0xc0]; if (b[at + n - 1] !== c) continue; const a = b[at + 1]; if (c === 0xc0) d.put(letter(b[at + 2], a, true)); else if (c === 0xc1) { const k = a >> 5; if (k === 7) d.center(); else if (a >> 5 === 6 || (a & 0xe0) === 0x60) d.flushRight(); else if (a & 0x20 && !(a & 0xc0)) { /* margin release */ } else d.tab(); } else if (c === 0xc2) d.indent((a & 1) > 0); else if (c === 0xc3) d.attr(ATTR5[a], true); else if (c === 0xc4) d.attr(ATTR5[a], false); r.seek(at + n); continue; }
      if (c >= 0xd0) {
        const sub = b[at + 1], n = (b[at + 2] | b[at + 3] << 8) + 4, e = at + n; if (e > b.length || b[e - 1] !== c || b[e - 2] !== sub) continue; const g = new Reader(b.subarray(at + 4, e - 4)), left = g.left;
        try {
          if (c === 0xd0) { if (sub === 1) { g.skip(4); d.margins(g.u16(), g.u16()); } else if (sub === 6) { g.skip(1); d.just = JUST[g.u8()] ?? 'left'; } else if (sub === 2) { g.skip(2); d.line = Math.max(1, g.u16() / 256); } }
          else if (c === 0xd1) { if (sub === 0) { g.skip(3); const k = hex(g.u8(), g.u8(), g.u8()); d.color = k === '#000000' ? '' : k; } else if (sub === 1) { const f = fonts[b[at + 4 + 25]]; if (f) { d.font = f.name; d.pt = f.size; } if (n >= 36) { const s = (b[at + 32] | b[at + 33] << 8) / 50; if (s >= 4 && s < 200) d.pt = s; } } d.look(); }
          else if (c === 0xd2 && sub === 11) { g.skip(2); const o = g.u16(); g.skip(20 + 5 * o); g.skip(2); const k = Math.min(32, g.u16()); g.skip(20); const w: number[] = []; for (let i = 0; i < k && g.left > 2; i++) w.push(g.u16() * U); d.tableOn(w); }
          else if (c === 0xdc || c === 0xdd) { if (sub === 0) { g.skip(1); g.skip(1); const s = g.u8(), rows = g.u8(); d.skip = (s & 0x80) > 0; d.cell(s & 127 || 1, rows || 1); d.skip = false; } else if (sub === 1) d.row(); else if (sub === 2) d.tableOff(); }
          else if (c === 0xd6 && left > 10) { g.skip(3); if (sub === 0) { const k = g.u8(); g.skip(2 * (k + 1) + 9); } else g.skip(4); const f = inside(run, g.bytes(g.left), d); d.flush(); d.f.note(trimNote(f), sub === 1); }
          else if (c === 0xd5 && left > 22 && b[at + 11]) { const f = inside(run, b.subarray(at + 22, e - 4), d); if (f.plain.trim()) (d.grid?.keep ?? d.f).aside(f, sub < 2 ? 'top' : 'end'); }
          else if (c === 0xda && sub < 5 && left > 118) { g.skip(1); g.skip(1 + 2 + 1 + 1); const w = g.u16() * U, h = g.u16() * U; const id = b[at + 4 + 111] | b[at + 5 + 111] << 8, p = pics.get(id); if (p) { d.flush(); picture(d, `wpg-${id}`, p, w, h); } }
        } catch { /* one damaged code does not stop the text */ } r.seek(e); continue;
      }
      switch (c) { case 10: case 0x8c: case 0x99: d.hard(); break; case 11: case 13: case 0x90: case 0x91: case 0x93: case 0x94: case 0x95: d.soft(); break; case 12: d.page(); break; case 0xa0: d.put('\u00a0'); break; case 0xa9: case 0xaa: case 0xab: d.put('-'); break; case 0x8b: d.tableOff(); break; }
    }
  }; return run;
};
/** A note begins with its own number; the page already shows one. */
const trimNote = (f: Flow) => { const b = f.blocks[0]; if (b && 'bits' in b) for (const x of b.bits) { if (!('t' in x)) break; x.t = x.t.replace(/^\s+/, ''); if (x.ink.pos && /^\d*$/.test(x.t)) x.t = ''; if (x.t) break; } return f; };
const pending = new WeakMap<Flow['images'], { key: string; data: Bytes }[]>();
const picture = (d: Desk, key: string, data: Bytes, w?: number, h?: number) => { const l = pending.get(d.f.images) ?? []; if (!l.length) pending.set(d.f.images, l); if (l.length < 300) { l.push({ key, data }); d.f.img(key, { type: 'image/svg+xml', data: new Uint8Array() }, w, h); } };
async function pictures(f: Flow) {
  const l = pending.get(f.images); if (!l) return 0; let bad = 0; const { wpg } = await import('../vector-legacy/wpg.ts');
  for (const p of l) { if (f.images[p.key]?.data.length) continue; try { const g = await wpg(p.data); if (!g.svg) throw new Error('empty'); f.images[p.key] = { type: 'image/svg+xml', data: new TextEncoder().encode(/xmlns=/.test(g.svg.slice(0, 400)) ? g.svg : g.svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')) }; } catch { delete f.images[p.key]; bad++; } } return bad;
}

function pool5(b: Bytes) {
  const r = new Reader(b), got = new Map<number, Bytes>(), pics = new Map<number, Bytes>(), seen = new Set<number>(); let p = 16;
  while (p && p + 10 <= b.length && !seen.has(p)) { seen.add(p); r.seek(p); if (r.u16() !== 0xfffb) break; const n = r.u16(); r.u16(); const next = r.u32(); for (let i = 1; i < Math.min(n, 64) && r.left >= 10; i++) { const t = r.u16(), l = r.u32(), at = r.u32(); if (t && t < 0x300 && at + l <= b.length) { if (t === 8) { try { const q = new Reader(b, true, at), k = q.u16(), ls: number[] = []; for (let j = 0; j < k && j < 500; j++) ls.push(q.u32()); let o = at + 2 + 4 * k; ls.forEach((v, j) => { pics.set(j, b.subarray(o, o + v)); o += v; }); } catch { /* no pictures */ } } else got.set(t, b.subarray(at, at + l)); } } p = next; }
  const list = got.get(15) ?? got.get(2), names = got.get(7), out: { name: string; size: number }[] = []; if (list && names) { const five0 = !got.has(15), q = new Reader(list); for (let i = 0; (i + 1) * 86 <= list.length && i < 200; i++) { const o = i * 86, n = q.seek(o + 18).u16(), s = q.seek(o + (five0 ? 22 : 47)).u16() / 50; const m = n < names.length ? q2(names, n) : ''; out.push({ name: plainFont(m), size: s >= 4 && s < 200 ? s : 12 }); } }
  return { fonts: out, pics };
}
const q2 = (b: Bytes, p: number) => { let s = ''; while (p < b.length && b[p]) s += String.fromCharCode(b[p++]); return s; };
/** "Courier 10cpi (PC-8)" is Courier. */
const plainFont = (s: string) => s.replace(/\s*\(.*$/, '').replace(/\s+\d[\d.]*\s*(?:cpi|pt|pitch).*$/i, '').replace(/[ -](?:Bold|Italic|Regular|Roman|Medium|Oblique|Normal|WP|TT)\b.*$/i, '').trim();

/* 6 and later */
const ATTR6 = ATTR5, FIX6 = [4, 5, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 8, 8, 1];
interface Pack { type: number; flags: number; data: Bytes }
const TWO = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc4, 0xc5]);
const run6 = (packs: Pack[]): Run => {
  const text = (id: number): Bytes | null => { const p = packs[id]; if (!p || p.type !== 8) return null; try { const r = new Reader(p.data), n = r.u16(); r.skip(4); let s = 0; for (let i = 0; i < n; i++) s += r.u32(); return p.data.subarray(r.pos, r.pos + s); } catch { return null; } };
  const fontOf = (id: number) => { const p = packs[id]; if (!p || p.type !== 0x55 || p.data.length < 24) return ''; const r = new Reader(p.data, true, 22), n = Math.min(r.u16() >> 1, 80); let s = ''; for (let i = 0; i < n && r.left >= 2; i++) { const w = r.u16(); if (!w) break; s += w >> 8 ? letter(w >> 8, w & 255) : String.fromCharCode(w); } return plainFont(s); };
  const run: Run = (b, d) => {
    let i = 0, undo = false; const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const eol = (sub: number, g: Bytes) => {
      if (sub >= 1 && sub <= 3 || sub >= 0x14 && sub <= 0x16) d.soft(); else if (sub >= 4 && sub <= 6 || sub >= 0x17 && sub <= 0x19) d.hard(); else if (sub === 7 || sub === 8 || sub === 0x1a || sub === 0x1b) d.end(); else if (sub === 9 || sub === 0x1c) d.page(); else if (sub >= 0x11 && sub <= 0x13) d.tableOff();
      else if (sub >= 0x0a && sub <= 0x10) { let span = 1, down = 1, bound = false, back: string | undefined; const r = new Reader(g); try { r.skip(r.u16()); while (r.left > 1) { const t = r.u8(), q = r.pos; let n = ({ 128: 5, 130: 4, 131: 4, 132: 9, 133: 4, 134: 10, 135: 6, 136: 6, 137: 11, 139: 3, 140: 3, 141: 1 } as Record<number, number>)[t]; if (t === 129) n = r.u16(); if (!n) break; if (t === 133) { const s = r.u8(); down = r.u8() || 1; bound = s >= 128; span = s & 127 || 1; } if (t === 134) { const f = [r.u8(), r.u8(), r.u8()], fs = r.u8(), k = [r.u8(), r.u8(), r.u8()]; const c = f.map((x, j) => Math.round(k[j] + (x - k[j]) * Math.min(100, fs) / 100)); if (c.some(x => x < 250) && c.reduce((a, x) => a + x, 0) > 200) back = hex(c[0], c[1], c[2]); } r.seek(q + n - 1); } } catch { /* plain cell */ } if (sub !== 0x0a) d.row(); d.skip = bound; d.cell(span, down, back); d.skip = false; }
    };
    while (i < b.length) {
      const c = b[i]; if (c >= 0xf0) { const n = FIX6[c - 0xf0]; if (c === 0xff || i + n > b.length || b[i + n - 1] !== c) { i++; continue; } const a = b[i + 1]; if (c === 0xf0) { if (!undo) d.put(letter(b[i + 2], a)); } else if (c === 0xf1) undo = a === 0 ? true : a === 1 ? false : undo; else if (c === 0xf2) d.attr(ATTR6[a], true); else if (c === 0xf3) d.attr(ATTR6[a], false); i += n; continue; }
      if (c >= 0xd0) {
        const n = i + 4 <= b.length ? v.getUint16(i + 2, true) : 0, e = i + n; if (n < 9 || e > b.length || b[e - 1] !== c) { i++; continue; } const sub = b[i + 1], ids: number[] = []; let p = i + 5; if (b[i + 4] & 0x80) { const k = b[p++]; for (let j = 0; j < k && p + 2 < e; j++, p += 2) ids.push(v.getUint16(p, true) & 0x7fff); } i = e; if (undo || p + 2 > e) continue; const size = v.getUint16(p, true); p += 2; const g = b.subarray(p, Math.min(e - 3, p + size)), r = new Reader(g);
        try { switch (c) {
          case 0xd0: eol(sub, g); break;
          case 0xd2: if (sub === 0) d.margins(r.u16(), -1); else if (sub === 1) d.margins(-1, r.u16()); break;
          case 0xd3: if (sub === 5) d.just = JUST[r.u8()] ?? 'left'; else if (sub === 1) d.line = Math.max(1, r.u32() / 65536); else if (sub === 0x0b) d.first = r.i16() * U; else if (sub === 0x0a) { const k = r.u32() / 65536; d.after = k > 1 && k < 5 ? (k - 1) * (d.pt || 12) : 0; } else if (sub === 0x0c) { const k = r.i16() * U; d.left = Math.max(0, k); } else if (sub === 0x0d) d.right = Math.max(0, r.i16() * U); break;
          case 0xd4: if (sub === 0x18) { const k = hex(r.u8(), r.u8(), r.u8()); d.color = k === '#000000' ? '' : k; d.look(); } else if (sub === 0x1a || sub === 0x1b) { const s = r.u16() / 50; if (sub === 0x1b && s >= 4 && s < 400) d.pt = s; else if (sub === 0x1a) { const t = ids.map(fontOf).find(Boolean); if (t) d.font = t; r.skip(4); } d.look(); } else if (sub === 0x2a) d.tableOn(); else if (sub === 0x2c) d.grid?.widths.push(r.u16() * U); break;
          case 0xd6: if (sub < 4) for (const k of ids) { const t = text(k); if (t) { const f = inside(run, t, d); (d.grid?.keep ?? d.f).aside(f, sub < 2 ? 'top' : 'end'); break; } } break;
          case 0xd7: if (sub === 0 || sub === 2) for (const k of ids) { const t = text(k); if (t) { const f = inside(run, t, d); d.flush(); d.f.note(trimNote(f), sub === 2); d.mute++; break; } } if ((sub === 1 || sub === 3) && d.mute) d.mute--; break;
          case 0xdf: if (sub < 3) box(ids, g, d); break;
          case 0xe0: { const t = sub >> 3; if (t === 6) d.indent(); else if (t === 7 || t === 11) d.indent(true); else if (t === 8 || t === 9) d.center(); else if (t === 16) d.flushRight(); else if (t === 0) { d.ind = Math.max(0, d.ind - 36); } else d.tab(); break; }
        } } catch { /* one damaged code does not stop the text */ } continue;
      }
      i++; if (undo) continue;
      if (c > 0 && c <= 32) d.put(INTL[c]); else if (c > 32 && c < 127) d.put(String.fromCharCode(c)); else if (c === 0x80) d.put(' '); else if (c === 0x81) d.put('\u00a0'); else if (c === 0x84) d.put('-'); else if (c === 0x87 || c >= 0xb7 && c <= 0xb9 || c >= 0xca && c <= 0xcc) d.hard(); else if (c === 0xb4 || c === 0xc7) d.page(); else if (c >= 0xba && c <= 0xbc || c >= 0xcd && c <= 0xcf) d.soft(); else if (c >= 0xbd && c <= 0xbf) d.tableOff(); else if (TWO.has(c)) { d.row(); d.cell(); } else if (c === 0xc6) d.cell();
    }
  };
  const box = (ids: number[], g: Bytes, d: Desk) => {
    let w = 0, h = 0; try { const r = new Reader(g); r.skip(18); const o = r.u16(); if (o & 0x8000) r.skip(r.u16()); if (o & 0x4000) { const e = r.u16() + r.pos, k = r.u16(); if (k & 0x8000) r.skip(2); if (k & 0x4000) r.skip(2); if (k & 0x2000) r.skip(5); if (k & 0x1000) r.skip(3); if (k & 0x0800) { r.skip(1); w = r.u16() * U; } if (k & 0x0400) { r.skip(1); h = r.u16() * U; } r.seek(e); } } catch { /* its own size */ }
    for (const id of ids) { const p = packs[id]; if (!p) continue; if (p.type === 8) { const t = text(id); if (!t) continue; const f = inside(run, t, d); if (f.plain.trim()) { const keep = d.now; d.end(); d.now = keep; d.f.table([[{ flow: f }]], w ? [w] : undefined); } return; } if (p.type === 0x40 && p.flags & 1) { const r = new Reader(p.data), n = Math.min(r.u16(), 20); for (let i = 0; i < n && r.left >= 2; i++) { const k = r.u16(), q = packs[k]; if (q?.type === 0x6f && q.data.length > 16) { d.flush(); picture(d, `wpg-${k}`, q.data, w || undefined, h || undefined); return; } } } }
  };
  return run;
};

/* Macintosh, 2 to 3.5 */
const ATTR3 = ['b', 'i', 'u', '', '', '', '', '', 'red', 'strike', 'sub', 'sup', 'uu', 'xl', 'vl', 'l', 's', 'f', 'caps'], SIZE3 = [5, 8, 7, 4, 4, 7, 10, 7, 4, 5, 6, 6, 7, 9, 7, 4];
const run3: Run = (b, d) => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let i = 0, undo = false;
  while (i < b.length) {
    const c = b[i], sub = b[i + 1];
    if (c >= 0xc0 && c < 0xd0) { const n = SIZE3[c - 0xc0]; if (b[i + n - 1] !== c) { i++; continue; } if (c === 0xc0) d.put(sub >= 32 && sub !== 255 ? mac(sub) : letter(b[i + 2], b[i + 3])); else if (c === 0xc1) { if (sub === 1) d.center(); else if (sub === 2) d.flushRight(); else if (sub !== 3 && sub !== 4) d.tab(); } else if (c === 0xc2) d.indent(sub === 1); else if (c === 0xc3) d.attr(ATTR3[sub], b[i + 2] === 1); else if (c === 0xcd) undo = sub === 0 ? true : sub === 1 ? false : undo; i += n; continue; }
    if (c >= 0xd0 && c < 0xff) {
      const n = i + 4 < b.length ? v.getUint16(i + 2) + 4 : 0, e = i + n; if (n < 8 || e > b.length || b[e - 1] !== c) { i++; continue; } const r = new Reader(b.subarray(i + 4, e - 4), false); i = e; if (undo) continue;
      try { switch (c) {
        case 0xd0: if (sub === 6) { r.skip(1); d.just = JUST[r.u8()] ?? 'left'; } else if (sub === 1) { r.skip(8); const l = r.i32() / 65536, k = r.i32() / 65536; if (l >= 0 && l < 600 && k >= 0 && k < 600) d.margins(l / U, k / U); } else if (sub === 2) { r.skip(4); d.line = Math.min(4, Math.max(1, r.u32() / 65536)); } break;
        case 0xd1: if (sub === 0) { r.skip(6); const k = hex(r.u16() >> 8, r.u16() >> 8, r.u16() >> 8); d.color = k === '#000000' ? '' : k; } else if (sub === 1) { r.skip(12); const k = r.u8(); let s = ''; for (let j = 0; j < k; j++) s += mac(r.u8()); d.font = s; } else if (sub === 2) { r.skip(2); const s = r.u16(); if (s > 3 && s < 400) d.pt = s; } d.look(); break;
        case 0xd5: if (sub < 4) { r.skip(14); r.skip(r.u16()); r.skip(5); const f = inside(run3, r.bytes(r.u16()), d); if (f.plain.trim()) (d.grid?.keep ?? d.f).aside(f, sub < 2 ? 'top' : 'end'); } break;
        case 0xd6: { r.skip(25); r.skip(4 * r.u16()); r.skip(6 * r.u16()); const f = inside(run3, r.bytes(r.left), d); d.flush(); d.f.note(trimNote(f), sub === 1); break; }
        case 0xdc: if (sub < 2) d.soft(); else if (sub < 5 || sub === 6 || sub === 10 || sub === 11) d.hard(); else if (sub === 5 || sub === 7) d.page(); else if (sub === 8 || sub === 9) d.end(); else if (sub === 12 || sub === 13) d.put('-'); else if (sub === 0x14 || sub === 0x15) { d.row(); d.cell(); } else if (sub === 0x13 || sub === 0x16) d.cell(); else if (sub === 0x17 || sub === 0x18) d.tableOff(); break;
        case 0xe2: if (sub === 1) { d.tableOff(); } break;
      } } catch { /* one damaged code does not stop the text */ } continue;
    }
    i++; if (undo) continue; if (c >= 32 && c < 127) d.put(String.fromCharCode(c)); else if (c === 0x80) d.hard(); else if (c === 0x81) d.page(); else if (c === 0x82) d.tab(); else if (c === 0x84 || c === 0x85) d.indent(c === 0x85); else if (c === 0x96) d.put('-'); else if (c === 0xa0) d.put('\u00a0');
  }
};

/** Everything since version 5 begins with FF "WPC" and says where the text starts. */
export async function wordperfect(id: string, b: Bytes): Promise<Opened> {
  if (id === 'wp4') return wp42(b); const r = new Reader(b, true, 4), from = r.u32(true), from3 = new DataView(b.buffer, b.byteOffset).getUint32(4), type = b[9], major = b[10]; if (b[0] !== 0xff || b[1] !== 0x57 || b[2] !== 0x50 || b[3] !== 0x43) throw new Error('not WordPerfect'); if (b[12] | b[13]) throw new Error('This document is locked with a password.');
  const d = new Desk(new Flow()); let first = '', size = 0, width = 6.5 * 72;
  if (major === 2 && type === 10) {
    const h = r.seek(14).u16(), n = Math.min(r.seek(h + 2).u16(), 20000), packs: Pack[] = [], raw: { flags: number; type: number; l: number; at: number }[] = []; r.seek(h + 14); packs.push({ type: 0, flags: 0, data: new Uint8Array() }); for (let i = 1; i < n && r.left >= 14; i++) { const flags = r.u8(), t = r.u8(); r.skip(4); const l = r.u32(), at = r.u32(); raw.push({ flags, type: t, l, at }); packs.push({ type: t, flags, data: at + l <= b.length ? b.subarray(at, at + l) : new Uint8Array() }); }
    const ini = packs.find(p => p.type === 0x25); if (ini && ini.data.length >= 4) { const q = new Reader(ini.data), pid = q.u16(), s = q.u16() / 50; if (s >= 4 && s < 200) size = s; const p = packs[pid & 0x7fff]; if (p?.type === 0x55) { const z = new Reader(p.data, true, 22), k = Math.min(80, z.u16() >> 1); for (let i = 0; i < k && z.left > 1; i++) { const w = z.u16(); if (!w) break; if (w < 128) first += String.fromCharCode(w); } first = plainFont(first); } }
    d.pt = size || 12; d.font = first; d.look(); const end = r.seek(20).u32(); run6(packs)(b.subarray(from, end > from && end <= b.length ? end : b.length), d);
  } else if (major < 2 && type === 10) { const { fonts, pics } = pool5(b); if (fonts[0]) { d.font = fonts[0].name; d.pt = fonts[0].size; } else d.pt = 12; d.look(); run5(fonts, pics)(b.subarray(from), d); }
  else { d.pt = 12; d.look(); run3(b.subarray(from3 < b.length ? from3 : from), d); }
  const f = d.done(), bad = await pictures(f); return f.view({ width, facts: bad ? { Pictures: `${bad} could not be shown` } : undefined });
}
