// The parts of a table that know nothing about the window: how a value reads, how wide it is, how it leaves.
import type { Cell } from '../core/types.ts';

export const blank = (v: Cell | undefined) => v === null || v === undefined || v === '';
/** Floats lose the noise of binary here; copying and the open cell keep every digit. */
export const show = (v: Cell | undefined): string => v === null || v === undefined ? '' : typeof v === 'number' ? Number.isInteger(v) || !Number.isFinite(v) ? String(v) : String(+v.toPrecision(12)) : String(v);
const NUM = /^[-+−(]?\s?(?:[$€£¥₹]|[A-Z]{3}\s)?\s?[-−]?(?:\d{1,3}(?:[,.'  ]\d{3})+|\d+)?(?:[.,]\d+)?(?:e[-+]?\d+)?\s?(?:%|[$€£¥₹])?\)?$/i;
export const numeric = (v: Cell | undefined) => typeof v === 'number' || typeof v === 'string' && v.length < 32 && v !== '' && /\d/.test(v) && !/^0\d/.test(v) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(v) && NUM.test(v.trim());
/** One line of drawable text. The cut keeps a megabyte in one cell from stopping the scroll. */
export const line = (s: string) => { const t = s.length > 600 ? s.slice(0, 600) : s; return /[\x00-\x1f\x7f\u2028\u2029]/.test(t) ? t.replace(/[\x00-\x1f\x7f\u2028\u2029]+/g, ' ').trimStart() : t; };

/** Text measuring and cutting. Digits all get one width, which canvas cannot ask a font for. */
export class Type {
  private w = new Map<string, number>(); private cuts = new Map<string, string>(); private ch = new Map<string, number>(); private digit = 0; private even = true;
  readonly g: CanvasRenderingContext2D; readonly font: string;
  constructor(g: CanvasRenderingContext2D, font: string) { this.g = g; this.font = font; g.font = font; const d = [...'0123456789'].map(c => g.measureText(c).width); this.digit = (Math.max(...d) + d.reduce((a, b) => a + b, 0) / 10) / 2; this.even = d.every(x => Math.abs(x - d[0]) < .01); }
  private figures(s: string) { return !this.even && s.length < 40 && /^[\d\s.,:/+\-−()%$€£¥₹eETZ]+$/.test(s); }
  private char(c: string) { if (c >= '0' && c <= '9') return this.digit; let w = this.ch.get(c); if (w === undefined) { this.g.font = this.font; this.ch.set(c, w = this.g.measureText(c).width); } return w; }
  /** Room to leave on the right so that points stand under each other. */
  shift(have: number, dec: number) { return have < 0 || have >= dec ? 0 : (dec - have) * this.digit + (have ? 0 : this.char('.')); }
  width(s: string) {
    let w = this.w.get(s); if (w !== undefined) return w;
    if (this.figures(s)) { w = 0; for (const c of s) w += this.char(c); } else { this.g.font = this.font; w = this.g.measureText(s).width; }
    if (this.w.size > 40000) this.w.clear(); this.w.set(s, w); return w;
  }
  cut(s: string, max: number) {
    if (this.width(s) <= max) return s; const k = `${Math.round(max)}|${s}`, had = this.cuts.get(k); if (had !== undefined) return had;
    let a = 0, b = s.length; while (a < b) { const m = (a + b + 1) >> 1; if (this.width(s.slice(0, m).trimEnd() + '…') <= max) a = m; else b = m - 1; }
    if (a && /[\ud800-\udbff]/.test(s[a - 1])) a--; const r = a ? s.slice(0, a).trimEnd() + '…' : max > 10 ? '…' : '';
    if (this.cuts.size > 40000) this.cuts.clear(); this.cuts.set(k, r); return r;
  }
  draw(s: string, x: number, y: number) { const g = this.g; if (!this.figures(s)) { g.fillText(s, x, y); return; } for (const c of s) { const w = this.char(c); g.fillText(c, c >= '0' && c <= '9' ? x + (w - g.measureText(c).width) / 2 : x, y); x += w; } }
}

export interface Col { num: boolean; need: number; w: number; set?: boolean; dec: number }
const PLAIN = /^-?\d+(?:\.(\d+))?$/;
/** Digits after the point, or -1 when the value is not a plain number. */
export const decimals = (v: Cell | undefined) => { if (typeof v !== 'number' && typeof v !== 'string' || typeof v === 'string' && v.length > 24) return -1; const m = PLAIN.exec(show(v)); return m ? m[1]?.length ?? 0 : -1; };
const LIMIT = 340, PAD = 24;

/** Looks at the top of the table and evenly through the rest, and measures only the longest of what it saw. */
export function columns(rows: Cell[][], from: number, n: number, head: Cell[] | null, t: Type, th: Type, given?: number[]): Col[] {
  const total = rows.length - from, want = Math.max(40, Math.min(1500, Math.floor(6e5 / Math.max(1, n)))), pick: number[] = [];
  if (total <= want) for (let i = 0; i < total; i++) pick.push(i); else { const top = want >> 2; for (let i = 0; i < top; i++) pick.push(i); for (let i = 0, k = want - top; i < k; i++) pick.push(top + Math.floor((total - top) * i / k)); for (let i = Math.max(top, total - 40); i < total; i++) pick.push(i); }
  // Widths come as pixels, or as character counts from programs that think that way.
  const seen = given?.filter(x => x > 0) ?? [], chars = seen.length > 0 && seen.reduce((a, b) => a + b, 0) / seen.length < 24, out: Col[] = [];
  for (let c = 0; c < n; c++) {
    let nums = 0, full = 0, spill = 0; const decs: number[] = []; const long: [number, string][] = []; let least = -1;
    for (const i of pick) {
      const v = rows[from + i]?.[c]; if (blank(v)) continue; full++; const num = numeric(v); if (num) { nums++; const d = decimals(v); if (d >= 0) decs.push(d); }
      const s = show(v); let len = Math.min(s.length, 600); if (len > least && /[\u2e80-\uffff]/.test(s)) len *= 1.7;
      if (!head && !num && c + 1 < n && blank(rows[from + i]?.[c + 1])) { if (len > 18) { spill = 1; continue; } }
      if (len > least || long.length < 40) { long.push([len, s]); if (long.length > 80) { long.sort((a, b) => b[0] - a[0]); long.length = 40; least = long[39][0]; } }
    }
    // Points line up when decimals are few, or nearly all of one length (a trailing zero went missing).
    let dec = decs.reduce((a, b) => Math.max(a, b), 0); if (dec > 2 && (dec > 8 || decs.filter(d => d >= dec - 1).length < decs.length * .8)) dec = 0;
    let need = spill ? 96 : 0; for (const [, s] of long) need = Math.max(need, t.width(line(s)) + t.shift(decimals(s), dec));
    if (dec) for (const i of pick) { const v = rows[from + i]?.[c], d = decimals(v); if (d >= 0 && d < dec) { const s = show(v); if ((s.length + dec - d + 1) * 9 > need) need = Math.max(need, t.width(s) + t.shift(d, dec)); } } if (head) need = Math.max(need, Math.min(220, th.width(line(show(head[c])))));
    need = Math.ceil(need + (total > pick.length ? Math.min(8, need * .06) : 0)) + PAD; const num = full > 0 && nums / full >= .6, g = given?.[c]; let w = Math.max(full || !blank(head?.[c]) ? 48 : 28, num ? need : Math.min(LIMIT, need));
    if (g === 0) w = 0; else if (g && g > 0) { w = chars ? g * 7 + 5 : g; if (num) w = Math.max(w, need); }
    out.push({ num, dec: num ? dec : 0, need, w, set: g !== undefined && g !== null });
  }
  return out;
}

/** A first row of distinct words above at least one column of numbers is a header. Anything less certain is not. */
export function looksHeaded(rows: Cell[][]) {
  const h = rows[0]; if (!h || rows.length < 3 || h.length < 2 || h.some(v => typeof v !== 'string' || !v.trim() || numeric(v)) || new Set(h).size !== h.length) return false;
  return h.some((_, c) => { let a = 0, b = 0; for (let i = 1; i < Math.min(rows.length, 40); i++) { const v = rows[i]?.[c]; if (blank(v)) continue; b++; if (numeric(v)) a++; } return b > 1 && a / b > .8; });
}

export const tsv = (v: Cell | undefined) => { const s = v === null || v === undefined ? '' : String(v); return /[\t\n\r"]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s; };
