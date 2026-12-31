// Clouds written as text: PTS, PTX, XYZ and their many cousins. Numbers are read straight from the bytes, since these files are huge.
import type { Bytes } from '../../core/types.ts';
import { Cloud } from './cloud.ts';

/** Reads rows of numbers without making a string of each. */
export class Rows {
  row = new Float64Array(24); n = 0; at: number; readonly b: Bytes; private junk = false;
  constructor(b: Bytes, at = 0) { this.b = b; this.at = at; }
  /** The next line into row; n is how many numbers it had, -1 for a line that is not numbers. False at the end. */
  next(): boolean {
    const b = this.b, end = b.length; let p = this.at, n = 0; if (p >= end) return false; this.junk = false;
    for (;;) {
      let c = b[p]; while (p < end && (c === 32 || c === 9 || c === 44 || c === 59)) c = b[++p]; if (p >= end || c === 10 || c === 13) { while (p < end && b[p] === 13) p++; if (b[p] === 10) p++; break; }
      let neg = false, v = 0, any = false; if (c === 45 || c === 43) { neg = c === 45; c = b[++p]; } while (c >= 48 && c <= 57) { v = v * 10 + c - 48; any = true; c = b[++p]; }
      if (c === 46) { let d = 0, k = 0; c = b[++p]; while (c >= 48 && c <= 57) { if (k < 15) { d = d * 10 + c - 48; k++; } any = true; c = b[++p]; } v += d / TEN[k]; }
      if (any && (c === 101 || c === 69)) { let q = p + 1, en = false, e = 0; if (b[q] === 45 || b[q] === 43) en = b[q++] === 45; while (b[q] >= 48 && b[q] <= 57) e = e * 10 + b[q++] - 48; v *= 10 ** (en ? -e : e); p = q; c = b[p]; }
      if (any && (p >= end || c === 32 || c === 9 || c === 44 || c === 59 || c === 10 || c === 13)) { if (n < 24) this.row[n++] = neg ? -v : v; }
      else { const w = b[p] | 32; if (!any && w === 110) { if (n < 24) this.row[n++] = NaN; } else this.junk = true; while (p < end && b[p] !== 32 && b[p] !== 9 && b[p] !== 44 && b[p] !== 59 && b[p] !== 10 && b[p] !== 13) p++; }
    }
    this.at = p; this.n = this.junk ? -1 : n; return true;
  }
}
const TEN = Array.from({ length: 16 }, (_, i) => 10 ** i);
const none = () => new Error('This file holds no points.');

export function pts(b: Bytes) {
  const r = new Rows(b); let c: Cloud | undefined, rows = 0; while (r.next()) { if (r.n === 1) { if (!c && r.row[0] >= 1) c = new Cloud(Math.min(r.row[0], b.length / 6), { rgb: true, amp: true }); continue; } if (r.n < 3) { if (!c && rows++ > 20) throw none(); continue; } c ??= new Cloud(b.length / 20, { rgb: true, amp: true }); const v = r.row, k = r.n >= 7 ? 4 : r.n === 6 ? 3 : 0; c.add(v[0], v[1], v[2], k ? v[k] : 0, k ? v[k + 1] : 0, k ? v[k + 2] : 0, r.n === 4 || r.n >= 7 ? v[3] : 0); }
  if (!c) throw none(); c.full = 255; c.metres = true; return c.show();
}

export function ptx(b: Bytes) {
  const r = new Rows(b); let c: Cloud | undefined, scans = 0;
  const row = (n: number) => { if (!r.next()) return null; if (r.n !== n) throw new Error('This scan is damaged.'); return Array.from(r.row.subarray(0, n)); };
  while (r.next()) {
    const head: number = r.n; if (head === 0) continue; if (head !== 1) throw new Error('This scan is damaged.'); const cols = r.row[0], rows = row(1)?.[0] ?? 0, n = cols * rows; if (!(n >= 1 && n < 4e9)) throw new Error('This scan is damaged.');
    for (let i = 0; i < 4; i++) row(3); const m = [0, 1, 2, 3].flatMap(() => row(4) ?? []); if (m.length < 16) break; scans++; c ??= new Cloud(b.length / 24, { rgb: true, amp: true });
    for (let i = 0; i < n && r.next(); i++) { const v = r.row, x = v[0], y = v[1], z = v[2]; const m1 = r.n; if (m1 < 3) { if (m1 === 0) i--; continue; } if (!x && !y && !z) continue; const k = r.n >= 7 ? 4 : 0; c.add(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14], k ? v[4] : 0, k ? v[5] : 0, k ? v[6] : 0, v[3]); }
  }
  if (!c) throw none(); c.full = 255; c.metres = true; const o = c.show(); if (scans > 1) o.facts!.Scans = scans; return o;
}

/** Any table that starts with x, y, z. What the other columns are is read from the header, or seen in the numbers. */
export function xyz(b: Bytes, strict = false) {
  const r = new Rows(b), start = new TextDecoder('latin1').decode(b.subarray(0, 4000)), names = start.split(/\r?\n/).slice(0, 12).map(l => l.replace(/^[\s#/"]+/, '').toLowerCase().split(/["\s,;]+/).filter(Boolean)).find(w => w.includes('x') && w.includes('y') && w.includes('z')), find = (...k: string[]) => names ? names.findIndex(n => k.includes(n)) : -1;
  const taste: number[][] = []; while (taste.length < 400 && r.next()) if (r.n >= 3) taste.push(Array.from(r.row.subarray(0, r.n))); if (taste.length < 3) throw none(); const wide = Math.min(...taste.map(t => t.length)); if (taste.some(t => t.length !== taste[0].length) && strict) throw none();
  const all = (k: number, f: (v: number) => boolean) => taste.every(t => f(t[k])), byte = (k: number) => all(k, v => v >= 0 && v <= 255 && Number.isInteger(v)), small = (k: number) => all(k, v => v >= 0 && v <= 1);
  let x = find('x'), y = find('y'), z = find('z'), cr = find('r', 'red', 'rf'), ca = find('intensity', 'i', 'scalar_intensity', 'reflectance', 'amplitude'), one = false; const cc = find('classification', 'class', 'label', 'scalar_classification'); if (x < 0 || Math.max(x, y, z) >= wide) { x = 0; y = 1; z = 2; } if (cr >= wide - 2) cr = -1; if (ca >= wide) ca = -1;
  if (!names) { for (let k = 3; k + 2 < wide && cr < 0; k++) if (byte(k) && byte(k + 1) && byte(k + 2) && taste.some(t => t[k] + t[k + 1] + t[k + 2] > 6)) cr = k; if (cr < 0) for (let k = 3; k + 2 < wide && cr < 0; k += 3) if (small(k) && small(k + 1) && small(k + 2) && !taste.every(t => Math.abs(Math.hypot(t[k], t[k + 1], t[k + 2]) - 1) < .02)) { cr = k; } if (wide === 4 || cr > 3 && wide > 4) ca = 3; else if (cr === 3 && wide === 7) ca = 6; }
  if (cr >= 0 && small(cr) && small(cr + 1) && small(cr + 2) && taste.some(t => !Number.isInteger(t[cr]))) one = true;
  if (strict && (cr < 0 && !names || taste.length < 50)) throw none();
  const c = new Cloud(b.length / 18, { rgb: cr >= 0, amp: ca >= 0, cls: cc >= 0 }), k = one ? 255 : 1; r.at = 0; let read = 0, junk = 0; while (r.next()) { if (r.n < wide) { if (r.n !== 0) junk++; if (junk > 200 && junk > read) throw none(); continue; } read++; const v = r.row; c.add(v[x], v[y], v[z], cr < 0 ? 0 : v[cr] * k, cr < 0 ? 0 : v[cr + 1] * k, cr < 0 ? 0 : v[cr + 2] * k, ca < 0 ? 0 : v[ca], cc < 0 ? 0 : v[cc]); }
  return c.show();
}
