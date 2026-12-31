import bw from 'bwip-js/generic';
import { concat, esc } from '../../core/bytes.ts';
import type { Bytes, Page } from '../../core/types.ts';

export const f1 = (n: number) => String(Math.round(n * 100) / 100);
/** One bit a pixel, a set bit is ink, the rest see-through. */
export async function mono(w: number, h: number, bits: Bytes, stride = (w + 7) >> 3, ink = [0, 0, 0]): Promise<string> {
  if (w < 1 || h < 1 || w * h > 1.5e8) throw new Error('picture too large'); const row = (w + 7) >> 3, raw = new Uint8Array((row + 1) * h);
  for (let y = 0; y < h; y++) raw.set(bits.subarray(y * stride, y * stride + Math.min(row, stride)), y * (row + 1) + 1);
  return png(w, h, 1, 3, raw, [['PLTE', Uint8Array.of(255, 255, 255, ...ink)], ['tRNS', Uint8Array.of(0)]]);
}
/** Grey (kind 0) or red green blue (kind 2), eight bits each, rows with a leading zero. */
export async function png(w: number, h: number, depth: number, kind: number, raw: Uint8Array, more: [string, Uint8Array][] = []): Promise<string> {
  const z = new Uint8Array(await new Response(new Blob([raw as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const part = (t: string, d: Uint8Array) => { const o = new Uint8Array(d.length + 12), v = new DataView(o.buffer); v.setUint32(0, d.length); for (let i = 0; i < 4; i++) o[4 + i] = t.charCodeAt(i); o.set(d, 8); let c = -1; for (let i = 4; i < d.length + 8; i++) { c ^= o[i]; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } v.setUint32(d.length + 8, ~c >>> 0); return o; };
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, w); v.setUint32(4, h); head[8] = depth; head[9] = kind;
  const b = concat([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), part('IHDR', head), ...more.map(m => part(...m)), part('IDAT', z), part('IEND', new Uint8Array())]);
  let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return 'data:image/png;base64,' + btoa(s);
}

const BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, ...Array(10).fill(556), 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584] as number[];
/** Width of bold sans letters one unit high. */
export const sans = (s: string) => { let n = 0; for (const c of s) { const k = c.codePointAt(0)!; n += k < 127 ? BOLD[k - 32] ?? 0 : k >= 0x1100 && k < 0xe000 && !(k >= 0x2000 && k < 0x2e80) ? 1000 : BOLD[(c.normalize('NFD').codePointAt(0)! | 0) - 32] ?? 580; } return n / 1000; };
export interface Face { size: number; mono?: boolean; bold?: boolean; italic?: boolean; family?: string; fill?: string; under?: boolean }
/** A line of text from x along the baseline y, squeezed or stretched to exactly the width given. */
export const words = (s: string, x: number, y: number, w: number, f: Face) => (s = s.replace(/[\x00-\x1f\x7f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')).trim() && w > 0 ? `<text x="${f1(x)}" y="${f1(y)}" font-size="${f1(f.size)}" font-family="${f.family ?? (f.mono ? "'Liberation Mono','Courier New',Menlo,monospace" : "'Liberation Sans Narrow','Arial Narrow','Helvetica Neue',Helvetica,Arial,sans-serif")}"${f.bold ? ' font-weight="700"' : ''}${f.italic ? ' font-style="italic"' : ''}${f.under ? ' text-decoration="underline"' : ''}${f.fill ? ` fill="${f.fill}"` : ''} textLength="${f1(w)}" lengthAdjust="spacingAndGlyphs" xml:space="preserve">${esc(s)}</text>` : '';

type Raw = { sbs?: number[]; bbs?: number[]; bhs?: number[]; pixs?: number[]; pixx?: number; pixy?: number };
export interface Bars { w: number; h: number; svg: string; plain: string }
const cut = (kind: string, text: string, more: object) => (bw as unknown as { raw(o: object): Raw[] }).raw({ bcid: kind, text, ...more })[0];
/** A barcode from its thin and thick bars. unit: the thinnest bar. wide: how much thicker the thick ones are, where that is a choice. */
export function bars(kind: string, text: string, unit: number, height: number, wide = 0, more: object = {}): Bars {
  const r = cut(kind, text, more); let x = 0, d = ''; if (!r.sbs) return tiles(kind, text, unit, unit, more);
  const two = wide && /39|2of5|codabar|msi|code11/.test(kind); r.sbs.forEach((n, i) => { const w = (two && n > 1 ? wide : n) * unit; if (!(i & 1)) d += `M${f1(x)} 0h${f1(w)}v${f1(height)}h${f1(-w)}z`; x += w; }); return { w: x, h: height, svg: `<path d="${d}"/>`, plain: text };
}
export function tiles(kind: string, text: string, unit: number, tall = unit, more: object = {}): Bars {
  const r = cut(kind, text, more);
  if (kind === 'maxicode') { let d = ''; const u = unit; for (const p of r.pixs!) { const row = Math.floor(p / 30), x = (p % 30 + (row & 1 ? 1 : .5)) * u, y = (row * .866 + .577) * u, a = u * .46, c = u * .53; d += `M${f1(x)} ${f1(y - c)}l${f1(a)} ${f1(c / 2)}v${f1(c)}l${f1(-a)} ${f1(c / 2)}l${f1(-a)} ${f1(-c / 2)}v${f1(-c)}z`; } const cx = 14.5 * u, cy = (16 * .866 + .577) * u; return { w: 30 * u, h: 33 * .866 * u + u * .3, svg: `<path d="${d}"/><g fill="none" stroke="#000" stroke-width="${f1(u * .76)}">${[.95, 2.45, 3.95].map(q => `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(q * u)}"/>`).join('')}</g>`, plain: text }; }
  if (!r.pixs) { if (r.sbs && r.bhs) { let x = 0, d = ''; const top = Math.max(...r.bhs.map((h, i) => h + (r.bbs?.[i] ?? 0))); r.sbs.forEach((n, i) => { const w = n * unit; if (!(i & 1)) { const h = r.bhs![i >> 1] / top * tall, b = (r.bbs?.[i >> 1] ?? 0) / top * tall; d += `M${f1(x)} ${f1(tall - h - b)}h${f1(w)}v${f1(h)}h${f1(-w)}z`; } x += w; }); return { w: x, h: tall, svg: `<path d="${d}"/>`, plain: text }; } throw new Error('no such code'); }
  const w = r.pixx!, h = r.pixy!; let d = ''; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (r.pixs[y * w + x]) { let n = 1; while (x + n < w && r.pixs[y * w + x + n]) n++; d += `M${f1(x * unit)} ${f1(y * tall)}h${f1(n * unit)}v${f1(tall)}h${f1(-n * unit)}z`; x += n; }
  return { w: w * unit, h: h * tall, svg: `<path d="${d}" shape-rendering="crispEdges"/>`, plain: text };
}
/** Code 128 held to one alphabet until told to change, as label printers do. codes: numbers from the first letter on. */
export const code128 = (codes: number[]) => ({ kind: 'code128', text: codes.map(c => '^' + String(c).padStart(3, '0')).join(''), more: { raw: true } });

/** Dots on paper. Everything is placed by a corner and turned in quarter steps, clockwise. */
export class Sheet {
  out: string[] = []; r = 0; b = 0; l = Infinity; t = Infinity; size = 0; up = 0; down = 0;
  /** The point ax, ay of something w by h lands on x, y. */
  pin(x: number, y: number, turn: number, ax: number, ay: number, w: number, h: number, body: string, flip = false) {
    if (!body || ![x, y, ax, ay, w, h].every(Number.isFinite)) return; if ((this.size += body.length) > 6e7) throw new Error('This page is too large to draw');
    const at = (px: number, py: number) => { const u = px - ax, v = py - ay; return turn === 1 ? [x - v, y + u] : turn === 2 ? [x - u, y - v] : turn === 3 ? [x + v, y - u] : [x + u, y + v]; }; for (const [px, py] of [at(0, 0), at(w, h)]) { this.r = Math.max(this.r, px); this.b = Math.max(this.b, py); this.l = Math.min(this.l, px); this.t = Math.min(this.t, py); }
    if (body.includes('<text')) { if (turn === 2) this.down++; else if (!turn) this.up++; }
    this.out.push(`<g transform="translate(${f1(x)} ${f1(y)})${turn ? ` rotate(${turn * 90})` : ''}${ax || ay ? ` translate(${f1(-ax)} ${f1(-ay)})` : ''}"${flip ? ' style="mix-blend-mode:difference" fill="#fff"' : ''}>${flip ? body.replace(/(stroke|fill)="#000"/g, '$1="#fff"') : body}</g>`);
  }
  /** Top left corner at x, y whichever way it is turned. */
  put(x: number, y: number, w: number, h: number, turn: number, body: string, flip = false) { this.pin(x, y, turn, turn === 2 || turn === 3 ? w : 0, turn === 1 || turn === 2 ? h : 0, w, h, body, flip); }
  box(x: number, y: number, w: number, h: number, line: number, round = 0, white = false, flip = false) {
    const c = white ? '#fff' : '#000', t = Math.min(line, w / 2, h / 2); this.put(x, y, w, h, 0, line * 2 >= Math.min(w, h) ? `<rect width="${f1(w)}" height="${f1(h)}" rx="${f1(round)}" fill="${c}"/>` : `<rect x="${f1(t / 2)}" y="${f1(t / 2)}" width="${f1(w - t)}" height="${f1(h - t)}" rx="${f1(round)}" fill="none" stroke="${c}" stroke-width="${f1(t)}"/>`, flip);
  }
  line(x0: number, y0: number, x1: number, y1: number, t: number, white = false) { if (![x0, y0, x1, y1, t].every(Number.isFinite)) return; this.touch(x0, y0); this.touch(x1, y1); this.out.push(`<path d="M${f1(x0)} ${f1(y0)}L${f1(x1)} ${f1(y1)}" stroke="${white ? '#fff' : '#000'}" stroke-width="${f1(t)}"/>`); }
  touch(x: number, y: number) { if (!Number.isFinite(x + y)) return; this.r = Math.max(this.r, x); this.b = Math.max(this.b, y); this.l = Math.min(this.l, x); this.t = Math.min(this.t, y); }
  page(w: number, h: number, scale: number, name?: string, turn = false): Page { w = Math.max(8, Math.min(w, 60000)); h = Math.max(8, Math.min(h, 200000)); return { w: w * scale, h: h * scale, name, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f1(w)} ${f1(h)}" width="${f1(w * scale)}" height="${f1(h * scale)}"><rect width="100%" height="100%" fill="#fff"/><g style="isolation:isolate"${turn ? ` transform="rotate(180 ${f1(w / 2)} ${f1(h / 2)})"` : ''}><rect width="${f1(w)}" height="${f1(h)}" fill="#fff"/>${this.out.join('')}</g></svg>` }; }
}
