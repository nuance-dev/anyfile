import { ascii, decodeText } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { frames, run, script, type Cue, type Look, type Track } from './cues.ts';

/* Line 21 captions: two bytes a frame, written to a grid of 15 rows by 32 letters */
const ODD: Record<number, string> = { 0x27: '’', 0x2a: 'á', 0x5c: 'é', 0x5e: 'í', 0x5f: 'ó', 0x60: 'ú', 0x7b: 'ç', 0x7c: '÷', 0x7d: 'Ñ', 0x7e: 'ñ', 0x7f: '█' };
const MORE = [...'®°½¿™¢£♪à\u00a0èâêîôû'], EXT = [[...'ÁÉÓÚÜü‘¡*’—©℠•“”ÀÂÇÈÊËëÎÏïÔÙùÛ«»'], [...'ÃãÍÌìÒòÕõ{}\\^_¦~ÄäÖöß¥¤│ÅåØø┌┐└┘']], INK = ['#ffffff', '#00ff00', '#3d7dff', '#00ffff', '#ff4040', '#ffff00', '#ff00ff'];
type Cell = { t: string; l: Look }; type Grid = (Cell | undefined)[][];
const blank = (): Grid => Array.from({ length: 16 }, () => []);
const same = (a: Look, b: Look) => a.c === b.c && !a.i === !b.i && !a.u === !b.u;
function paint(g: Grid): string {
  const out: string[] = []; for (const r of g) { let h = '', t = '', l: Look = {}; for (let i = 0; i < r.length; i++) { const c = r[i] ?? { t: ' ', l }; if (!same(c.l, l)) { h += run(t, l); t = ''; l = c.l; } t += c.t; } t = t.trimEnd(); h += run(h ? t : t.trimStart(), l); if (h.replace(/<[^>]*>/g, '').trim()) out.push(h.trim()); } return out.join('<br>');
}
class Line21 {
  cues: Cue[] = []; private shown = blank(); private back = blank(); private mode: 'pop' | 'roll' | 'paint' = 'pop'; private rows = 2; private r = 14; private c = 0; private l: Look = {}; private last = -1; private since = 0; private html = ''; private off = false;
  private get grid() { return this.mode === 'pop' ? this.back : this.shown; }
  private show(t: number) { const h = paint(this.shown); if (h === this.html) return; if (this.html && t > this.since) this.cues.push({ s: this.since, e: t, html: this.html }); this.html = h; this.since = t; }
  /** Real files run past the 32nd column; a set would pile those letters up, here they stay readable. */
  private put(t: string) { if (this.c > 63) this.c = 63; this.grid[this.r][this.c++] = { t, l: this.l }; }
  end(t: number) { if (this.html) this.cues.push({ s: this.since, e: Math.max(t, this.since + 2), html: this.html }); return this.cues; }
  feed(a: number, b: number, t: number) {
    a &= 127; b &= 127; if (!a && !b) return;
    if (a >= 0x10 && a < 0x20) { const k = a << 8 | b; if (k === this.last) { this.last = -1; return; } this.last = k; this.off = a >= 0x18; if (this.off) return; return this.control(a, b, t); }
    this.last = -1; if (this.off || a < 0x10) return; for (const c of [a, b]) if (c >= 0x20) this.put(ODD[c] ?? String.fromCharCode(c)); if (this.mode === 'paint') { if (!this.html) this.since = t; this.html = paint(this.shown); }
  }
  private control(a: number, b: number, t: number) {
    if (b >= 0x40) { const row = a === 0x10 ? 10 : ({ 0x11: 0, 0x12: 2, 0x15: 4, 0x16: 6, 0x17: 8, 0x13: 11, 0x14: 13 } as Record<number, number>)[a] + (b >= 0x60 ? 1 : 0), k = b >> 1 & 15; if (this.mode === 'roll' && row !== this.r) { const keep = this.shown.slice(Math.max(0, this.r - this.rows + 1), this.r + 1); this.shown = blank(); keep.forEach((x, i) => { const y = row - keep.length + 1 + i; if (y >= 0) this.shown[y] = x; }); } this.r = row; this.c = k >= 8 ? (k - 8) * 4 : 0; this.l = { c: k < 7 ? INK[k] : '#ffffff', i: k === 7, u: !!(b & 1) }; return; }
    if (a === 0x11 && b >= 0x30) return this.put(MORE[b - 0x30]); if (a === 0x11 && b >= 0x20) { const k = b >> 1 & 7; this.put(' '); this.l = k === 7 ? { ...this.l, i: true, u: !!(b & 1) } : { c: INK[k], u: !!(b & 1) }; return; }
    if ((a === 0x12 || a === 0x13) && b >= 0x20) { if (this.c > 0) this.c--; return this.put(EXT[a - 0x12][b - 0x20]); } if (a === 0x17 && b >= 0x21 && b <= 0x23) { this.c = Math.min(31, this.c + b - 0x20); return; }
    if (a !== 0x14 && a !== 0x15) return;
    switch (b) {
      case 0x20: this.mode = 'pop'; break; case 0x21: if (this.c > 0) this.grid[this.r][--this.c] = undefined; break; case 0x24: this.grid[this.r].length = Math.min(this.grid[this.r].length, this.c); break;
      case 0x25: case 0x26: case 0x27: if (this.mode !== 'roll') { this.show(t); this.shown = blank(); this.show(t); this.r = 14; this.c = 0; } this.mode = 'roll'; this.rows = b - 0x23; break;
      case 0x29: if (this.mode === 'paint' && this.html) { this.shown = blank(); this.show(t); } this.mode = 'paint'; break; case 0x2c: this.show(t); this.shown = blank(); this.show(t); break; case 0x2e: this.back = blank(); break;
      case 0x2d: if (this.mode === 'roll') { const h = paint([this.shown[this.r]]); if (h) this.cues.push({ s: this.since || t, e: t, html: h }); this.html = ''; this.since = t; for (let i = 0; i < 15; i++) this.shown[i] = i > this.r - this.rows && i < this.r ? this.shown[i + 1] : i < this.r ? [] : this.shown[i]; this.shown[this.r] = []; this.c = 0; } break;
      case 0x2f: { const x = this.shown; this.shown = this.back; this.back = x; this.mode = 'pop'; this.show(t); break; }
    }
  }
  /** Rolling text only counts line by line, so what is left on the last row is one more line. */
  rest(t: number) { if (this.mode === 'roll') { const h = paint([this.shown[this.r]]); this.html = ''; if (h) this.cues.push({ s: this.since, e: t + 2, html: h }); return this.cues; } return this.end(t); }
}

export function scc(b: Bytes): Promise<Opened> {
  const d = new Line21(); let t = 0; for (const l of decodeText(b).split(/\r?\n/)) { const m = /^\s*(\d+:\d+:\d+([:;.,])\d+)\s+((?:[\da-f]{4}\s*)+)/i.exec(l); if (!m) continue; const t0 = frames(m[1], 30000 / 1001, m[2] !== ':'); m[3].trim().split(/\s+/).forEach((w, i) => { const v = parseInt(w, 16); d.feed(v >> 8, v, t = t0 + i / 29.97); }); } return script([{ cues: d.rest(t) }], { tv: true });
}
const PACKED: Record<string, string> = { P: 'FB8080', Q: 'FC8080', R: 'FD8080', S: '9669', T: '6101', U: 'E1000000', Z: '00' }; 'GHIJKLMNO'.split('').forEach((c, i) => { PACKED[c] = 'FA0000'.repeat(i + 1); });
export function mcc(b: Bytes): Promise<Opened> {
  const text = decodeText(b), rate = /Time Code Rate\s*=\s*(\d+)(DF)?/i.exec(text), n = +(rate?.[1] ?? 30), fps = /^(24|30|60)$/.test(String(n)) && (rate?.[2] || n !== 24) ? n * 1000 / 1001 : n, one = [new Line21(), new Line21()]; let t = 0, digital = false;
  for (const l of text.split(/\r?\n/)) {
    const m = /^(\d+:\d+:\d+[:;]\d+)(?:[.,]\d+)?\s+([\da-z]+)\s*$/i.exec(l); if (!m || m[2].length > 4000) continue; t = frames(m[1], fps, !!rate?.[2]); const hex = m[2].toUpperCase().replace(/[G-UZ]/g, c => PACKED[c] ?? ''), v = hex.match(/../g)?.map(x => parseInt(x, 16)) ?? [];
    let p = v[0] === 0x61 && v[1] === 1 ? 3 : 0; if (v[p] !== 0x96 || v[p + 1] !== 0x69) continue; p += 7; if (v[p] === 0x71) p += 5; if (v[p] !== 0x72) continue; const k = v[p + 1] & 31; p += 2; for (let i = 0; i < k && p + 2 < v.length; i++, p += 3) { const type = v[p] & 3; if (!(v[p] & 4)) continue; if (type < 2) one[type].feed(v[p + 1], v[p + 2], t); else if (v[p + 1] || v[p + 2]) digital = true; }
  }
  const cues = one[0].rest(t); if (!cues.length && digital) throw new Error('This file only has digital captions, which are not read yet.'); const tracks: Track[] = [{ name: 'First', cues }]; const second = one[1].rest(t); if (second.length) tracks.push({ name: 'Second', cues: second }); return script(tracks, { tv: true, facts: { Made: /^Creation Program=(.+)$/m.exec(text)?.[1].trim() } });
}

/* EBU 3264: a card of 1024 bytes, then 128 bytes for each subtitle */
const HAT: Record<number, string> = { 0xc1: '\u0300', 0xc2: '\u0301', 0xc3: '\u0302', 0xc4: '\u0303', 0xc5: '\u0304', 0xc6: '\u0306', 0xc7: '\u0307', 0xc8: '\u0308', 0xca: '\u030a', 0xcb: '\u0327', 0xcd: '\u030b', 0xce: '\u0328', 0xcf: '\u030c' };
const HI = '\u00a0¡¢£$¥#§¤‘“«←↑→↓°±²³×µ¶·÷’”»¼½¾¿                ―¹®©™♪¬¦    ⅛⅜⅝⅞ΩÆĐªĦ ĲĿŁØŒºÞŦŊŉĸæđðħıĳŀłøœßþŧŋ\u00ad';
const TELE = ['#000000', '#ff4040', '#00ff00', '#ffff00', '#3d7dff', '#ff00ff', '#00ffff', '#ffffff'];
export function ebu(b: Bytes): Promise<Opened> {
  if (b.length < 1152 || !/^STL\d\d\.\d\d/.test(ascii(b, 3, 8))) throw new Error('This is not a broadcast subtitle file.'); const fps = +ascii(b, 6, 2) || 25, table = ascii(b, 12, 2), page = ascii(b, 0, 3), low = new TextDecoder(({ '437': 'windows-1252', '850': 'windows-1252' } as Record<string, string>)[page] ?? 'windows-1252'), field = (a: number, n: number) => low.decode(b.subarray(a, a + n)).trim() || undefined;
  const other = ({ '01': 'iso-8859-5', '02': 'iso-8859-6', '03': 'iso-8859-7', '04': 'iso-8859-8' } as Record<string, string>)[table], dec = other ? new TextDecoder(other) : null, tele = b[11] === 0x31 || b[11] === 0x32, cues: Cue[] = []; let parts: Bytes[] = [], from = 1024;
  const tc = (p: number) => ((b[p] * 60 + b[p + 1]) * 60 + b[p + 2]) + b[p + 3] / fps;
  for (let p = 1024; p + 128 <= b.length; p += 128) {
    if (b[p + 3] === 0xfe) continue; if (!parts.length) from = p; parts.push(b.subarray(p + 16, p + 128)); if (b[p + 3] !== 0xff && parts.length < 64) continue; const all = parts; parts = []; if (b[from + 15] === 1) continue;
    let h = '', t = '', l: Look = {}, hat = ''; const flush = () => { h += run(t, l); t = ''; }, set = (n: Look) => { flush(); l = { ...l, ...n }; };
    for (const s of all) for (const c of s) {
      if (c === 0x8f) break; if (c === 0x8a) { flush(); h += '<br>'; if (tele) l = {}; continue; } if (c < 8) { set({ c: TELE[c] }); if (t && !/\s$/.test(t) || !t && h && !/(\s|<br>)(<\/\w+>)*$/.test(h)) t += ' '; continue; } if (c < 0x20) { if (c === 0x1d && t && !/\s$/.test(t)) t += ' '; continue; } if (c === 0x80 || c === 0x81) { set({ i: c === 0x80 }); continue; } if (c === 0x82 || c === 0x83) { set({ u: c === 0x82 }); continue; } if (c >= 0x80 && c < 0xa0) continue;
      if (dec) { t += dec.decode(new Uint8Array([c])); continue; } if (HAT[c]) { hat = HAT[c]; continue; } let x = c < 0x7f ? String.fromCharCode(c) : c >= 0xa0 ? HI[c - 0xa0] : ''; if (c === 0x24) x = '¤'; if (hat) { x = (x + hat).normalize('NFC'); hat = ''; } t += x;
    }
    flush(); h = h.replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, '').replace(/(?:\s*<br>\s*)+/g, '<br>'); if (h) cues.push({ s: tc(from + 5), e: tc(from + 9), html: h });
  }
  return script([{ cues }], { tv: true, facts: { Programme: field(16, 32), Episode: field(48, 32), Translated: field(80, 32), 'Frames a second': fps } });
}
