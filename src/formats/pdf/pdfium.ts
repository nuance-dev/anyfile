// The PDF engine: PDFium as WebAssembly. Draws a page to pixels and says where its words and links are.
import { esc } from '../../core/bytes.ts';
import type { Bytes, Page } from '../../core/types.ts';
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
type Engine = WrappedPdfiumModule & { pdfium: { HEAPU8: Uint8Array<ArrayBuffer>; HEAP32: Int32Array; HEAPU32: Uint32Array; HEAPF32: Float32Array; HEAPF64: Float64Array } };

let engine: Promise<Engine> | null = null;
/** The checker runs in Node, where fetch() does not read files. */
export async function asset(u: URL): Promise<Uint8Array> {
  if (u.protocol === 'file:') { const fs = (globalThis as unknown as { process: { getBuiltinModule(n: string): { readFileSync(u: URL): Uint8Array } } }).process.getBuiltinModule('node:fs'); return new Uint8Array(fs.readFileSync(u)); }
  const r = await fetch(u); if (!r.ok) throw new Error(`no ${u}`); return new Uint8Array(await r.arrayBuffer());
}
const start = () => engine ??= (async () => { const { init } = await import('@embedpdf/pdfium'); const p = await init({ wasmBinary: (await asset(new URL('../../../node_modules/@embedpdf/pdfium/dist/pdfium.wasm', import.meta.url))).buffer as ArrayBuffer }); p.PDFiumExt_Init(); return p as Engine; })();

export class Locked extends Error { constructor() { super('locked'); } }
const n2 = (v: number) => +v.toFixed(2), n4 = (v: number) => +v.toFixed(4);

export class Pdf {
  readonly count: number; private readonly p: Engine; private readonly doc: number; private readonly form: number; private readonly tmp: number;
  private constructor(p: Engine, doc: number) { this.p = p; this.doc = doc; this.tmp = p.pdfium.wasmExports.malloc(264) + 7 & ~7; this.count = p.FPDF_GetPageCount(doc); this.form = p.PDFiumExt_InitFormFillEnvironment(doc, p.PDFiumExt_OpenFormFillInfo()); if (this.form) p.FPDF_SetFormFieldHighlightAlpha(this.form, 0); }
  static async open(b: Bytes, password = ''): Promise<Pdf> {
    const p = await start(), at = p.pdfium.wasmExports.malloc(b.length); if (!at) throw new Error('too big'); p.pdfium.HEAPU8.set(b, at);   // the engine reads from here for as long as the file is open
    const doc = p.FPDF_LoadMemDocument(at, b.length, password); if (!doc) { const e = p.FPDF_GetLastError(); p.pdfium.wasmExports.free(at); if (e === 4 || e === 5) throw new Locked(); throw new Error(`not readable (${e})`); }
    return new Pdf(p, doc);
  }
  private f32(at: number) { return this.p.pdfium.HEAPF32[at >> 2]; } private f64(at: number) { return this.p.pdfium.HEAPF64[at >> 3]; }
  private string(get: (at: number, n: number) => number, wide = true) { const n = get(0, 0); if (n <= 0 || n > 1e6) return ''; const m = this.p.pdfium.wasmExports.malloc(n + 2); get(m, n); const s = new TextDecoder(wide ? 'utf-16le' : 'utf-8').decode(this.p.pdfium.HEAPU8.slice(m, m + n)); this.p.pdfium.wasmExports.free(m); return s.replace(/\0+$/, ''); }
  meta(tag: string) { return this.string((a, n) => this.p.FPDF_GetMetaText(this.doc, tag, a, n)).trim(); }
  size(i: number): [number, number] { return this.p.FPDF_GetPageSizeByIndexF(this.doc, i, this.tmp) ? [this.f32(this.tmp), this.f32(this.tmp + 4)] : [612, 792]; }

  files(): { name: string; size?: number; read(): Uint8Array }[] {
    const p = this.p, out: { name: string; size?: number; read(): Uint8Array }[] = [], n = Math.min(p.FPDFDoc_GetAttachmentCount(this.doc), 20000);
    for (let i = 0; i < n; i++) { const a = p.FPDFDoc_GetAttachment(this.doc, i); if (!a) continue; out.push({ name: this.string((b, l) => p.FPDFAttachment_GetName(a, b, l)) || `File ${i + 1}`, size: p.FPDFAttachment_GetFile(a, 0, 0, this.tmp) ? p.pdfium.HEAPU32[this.tmp >> 2] : undefined, read: () => { if (!p.FPDFAttachment_GetFile(a, 0, 0, this.tmp)) throw new Error('missing'); const n = p.pdfium.HEAPU32[this.tmp >> 2]; if (n > 1e9) throw new Error('too big'); const m = p.pdfium.wasmExports.malloc(n || 1); p.FPDFAttachment_GetFile(a, m, n, this.tmp); const b = p.pdfium.HEAPU8.slice(m, m + n); p.pdfium.wasmExports.free(m); return b; } }); }
    return out;
  }

  /** The size, the words, and unless told not to, pixels wide enough for a sharp screen and a little closer. */
  page(i: number, draw = true, wide = 1900): { w: number; h: number; pw: number; ph: number; rgba: Uint8Array; words: string; letters: number } {
    const p = this.p, page = p.FPDF_LoadPage(this.doc, i); if (!page) throw new Error('page is damaged');
    try {
      if (this.form) p.FORM_OnAfterLoadPage(page, this.form);
      const pw = p.FPDF_GetPageWidthF(page) || 612, ph = p.FPDF_GetPageHeightF(page) || 792, k = Math.min(wide / pw, 16e6 / (wide * ph) * wide / pw, 8000 / Math.max(pw, ph)), w = Math.max(1, Math.round(pw * k)), h = Math.max(1, Math.round(ph * k));
      if (!draw) return { w, h, pw, ph, rgba: new Uint8Array(), ...this.words(page, pw, ph, false) }; const bmp = p.FPDFBitmap_CreateEx(w, h, 4, 0, 0); if (!bmp) throw new Error('too big'); p.FPDFBitmap_FillRect(bmp, 0, 0, w, h, 0xffffffff);
      p.FPDF_RenderPageBitmap(bmp, page, 0, 0, w, h, 0, 0x11); if (this.form) p.FPDF_FFLDraw(this.form, bmp, page, 0, 0, w, h, 0, 0x11);
      const at = p.FPDFBitmap_GetBuffer(bmp), rgba = p.pdfium.HEAPU8.slice(at, at + w * h * 4); p.FPDFBitmap_Destroy(bmp);
      return { w, h, pw, ph, rgba, ...this.words(page, pw, ph, true) };
    } finally { if (this.form) p.FORM_OnBeforeClosePage(page, this.form); p.FPDF_ClosePage(page); }
  }

  /** Clear text over the picture, to select and to find, and the links. Letters of a script the engine has no font for (Chinese, say) are shown here in the system's own. */
  private words(page: number, w: number, h: number, show: boolean): { words: string; letters: number } {
    const p = this.p, m = this.tmp, tp = p.FPDFText_LoadPage(page), out: string[] = []; let letters = 0; const lack = new Map<string, boolean>(), inside = new Map<number, boolean>();
    const looks = new Map<number, string>(), face = (i: number) => { const o = p.FPDFText_GetTextObject(tp, i), t = o ? p.FPDFTextObj_GetFont(o) : 0; let s = looks.get(t); if (s === undefined) { const k = t ? p.FPDFFont_GetFlags(t) : 0, wide = (c: number) => t && p.FPDFFont_GetGlyphWidth(t, c, 100, m + 176) ? this.f32(m + 176) : 0, thin = wide(105); looks.set(t, s = (k > 0 && k & 1) || (thin > 0 && Math.abs(thin - wide(109)) < .5) ? ' font-family="Courier,monospace"' : k > 0 && k & 2 ? ' font-family="Times,serif"' : ''); } return s; };
    const lacks = (i: number, c: number) => { const o = p.FPDFText_GetTextObject(tp, i), font = o ? p.FPDFTextObj_GetFont(o) : 0; if (!font) return ''; let e = inside.get(font); if (e === undefined) inside.set(font, e = p.FPDFFont_GetIsEmbedded(font) !== 0); if (e) return ''; const k = `${font} ${c}`; let l = lack.get(k); if (l === undefined) { const g = p.FPDFFont_GetGlyphPath(font, c, 10); lack.set(k, l = !g || p.FPDFGlyphPath_CountGlyphSegments(g) <= 0); } if (!l || !p.FPDFText_GetFillColor(tp, i, m + 160, m + 164, m + 168, m + 172)) return ''; return `rgb(${[160, 164, 168].map(o => p.pdfium.HEAPU32[m + o >> 2] & 255)})`; };
    // Page space to paper: PDFium knows about crop boxes and turned pages.
    const to = (x: number, y: number): [number, number] => { p.FPDF_PageToDevice(page, 0, 0, 1e6, 1e6, 0, x, y, m + 128, m + 132); return [p.pdfium.HEAP32[m + 128 >> 2] / 1e6 * w, p.pdfium.HEAP32[m + 132 >> 2] / 1e6 * h]; };
    if (tp) {
      type Word = { s: string; x: number; end: number; ink: string }; type Line = { x: number; y: number; ux: number; uy: number; size: number; face: string; words: Word[] };
      let line: Line | null = null, gap = true; const n = Math.min(p.FPDFText_CountChars(tp), 200000);
      const flush = () => { if (line?.words.some(w => w.s.trim())) { const l = line, a = Math.atan2(l.uy, l.ux) * 180 / Math.PI; out.push(`<text font-size="${n2(l.size)}"${l.face} transform="translate(${n2(l.x)} ${n2(l.y)})${Math.abs(a) > .05 ? ` rotate(${n2(a)})` : ''}">${l.words.map(w => `<tspan x="${n2(w.x)}"${w.end - w.x > .1 ? ` textLength="${n2(w.end - w.x)}" lengthAdjust="spacingAndGlyphs"` : ''}${w.ink ? ` fill="${w.ink}"` : ''}>${esc(w.s.trimEnd())}</tspan>${w.s.slice(w.s.trimEnd().length)}`).join('')}</text>`); } line = null; };
      for (let i = 0; i < n; i++) {
        let c = p.FPDFText_GetUnicode(tp, i); if (c === 13 || c === 10) { flush(); continue; } if (c === 2 || c === 0xfffe) c = 45; if (c < 32 || c === 0xffff) continue;
        if (c >= 0xd800 && c < 0xdc00) { const d = p.FPDFText_GetUnicode(tp, i + 1); if (d >= 0xdc00 && d < 0xe000) { c = (c - 0xd800 << 10) + d - 0xdc00 + 0x10000; i++; } else continue; }
        const l: Line | null = line; if (p.FPDFText_IsGenerated(tp, i) === 1) { if (l?.words.length) l.words[l.words.length - 1].s += String.fromCodePoint(c); gap = true; continue; }
        if (!p.FPDFText_GetCharOrigin(tp, i, m, m + 8) || !p.FPDFText_GetLooseCharBox(tp, i, m + 32) || !p.FPDFText_GetMatrix(tp, i, m + 64)) continue;
        letters++; const ink = show && c > 0x2ff ? lacks(i, c) : ''; const ox = this.f64(m), oy = this.f64(m + 8), L = this.f32(m + 32), T = this.f32(m + 36), R = this.f32(m + 40), B = this.f32(m + 44), a = this.f32(m + 64), b = this.f32(m + 68), len = Math.hypot(a, b) || 1, size = p.FPDFText_GetFontSize(tp, i) * (Math.hypot(this.f32(m + 72), this.f32(m + 76)) || 1);
        const [x, y] = to(ox, oy), [x2, y2] = to(ox + a / len, oy + b / len), ul = Math.hypot(x2 - x, y2 - y) || 1, ux = (x2 - x) / ul, uy = (y2 - y) / ul, adv = Math.max(0, Math.abs(a) > Math.abs(b) ? (a > 0 ? R - ox : ox - L) : b > 0 ? T - oy : oy - B);
        const along = l ? (x - l.x) * l.ux + (y - l.y) * l.uy : 0, off = l ? Math.abs((y - l.y) * l.ux - (x - l.x) * l.uy) : 0, last = l?.words.at(-1);
        const same = l && last && off < l.size * .3 && l.ux * ux + l.uy * uy > .99 && Math.abs(size / l.size - 1) < .25 && along > last.x - l.size * .3 && along < last.end + l.size * 4;
        if (!same) { flush(); line = { x, y, ux, uy, size: Math.max(.5, size || 10), face: face(i), words: [{ s: String.fromCodePoint(c), x: 0, end: adv, ink }] }; gap = c === 32; continue; }
        if ((gap && c !== 32) || ink !== last.ink) l.words.push({ s: String.fromCodePoint(c), x: along, end: along + adv, ink }); else { last.s += String.fromCodePoint(c); if (c !== 32) last.end = Math.max(last.end, along + adv); } gap = c === 32;
      }
      flush(); p.FPDFText_ClosePage(tp);
    }
    p.pdfium.HEAP32[m + 200 >> 2] = 0;
    for (let i = 0; i < 5000 && p.FPDFLink_Enumerate(page, m + 200, m + 204); i++) {
      const link = p.pdfium.HEAP32[m + 204 >> 2], annot = p.FPDFLink_GetAnnot(page, link); if (!annot) continue;
      // Link enumeration includes Hidden and NoView annotations, even on screen.
      try { if (p.FPDFAnnot_GetFlags(annot) & (2 | 32)) continue; } finally { p.FPDFPage_CloseAnnot(annot); }
      if (!p.FPDFLink_GetAnnotRect(link, m + 208)) continue;
      const [x0, y0] = to(this.f32(m + 208), this.f32(m + 212)), [x1, y1] = to(this.f32(m + 216), this.f32(m + 220));
      const x = Math.max(0, Math.min(x0, x1)), y = Math.max(0, Math.min(y0, y1)), width = n2(Math.min(w, Math.max(x0, x1)) - x), height = n2(Math.min(h, Math.max(y0, y1)) - y);
      if (!(width > 0 && height > 0)) continue;
      let dest = p.FPDFLink_GetDest(this.doc, link), href = ''; if (!dest) { const act = p.FPDFLink_GetAction(link); if (act) { if (p.FPDFAction_GetType(act) === 3) href = this.string((b, l) => p.FPDFAction_GetURIPath(this.doc, act, b, l), false); else dest = p.FPDFAction_GetDest(this.doc, act); } }
      if (dest) { const d = p.FPDFDest_GetDestPageIndex(this.doc, dest); if (d >= 0) href = `#page=${d + 1}`; }
      if (/^(https?:|mailto:|#)/i.test(href)) out.push(`<a href="${esc(href)}"><rect x="${n2(x)}" y="${n2(y)}" width="${width}" height="${height}"/></a>`);
    }
    return { letters, words: out.length ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n4(w)} ${n4(h)}" fill="transparent" font-family="Helvetica,Arial,sans-serif" style="white-space:pre">${out.join('')}</svg>` : '' };
  }
}

const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
/** Pixels to PNG. A page of text comes to a hundredth of its pixels. */
export async function png(rgba: Uint8Array, w: number, h: number, clear = false): Promise<Uint8Array> {
  const n = clear ? 4 : 3, raw = new Uint8Array((w * n + 1) * h); for (let y = 0, o = 0, i = 0; y < h; y++) { o++; if (clear) { raw.set(rgba.subarray(i, i += w * 4), o); o += w * 4; } else for (let x = 0; x < w; x++, i += 4) { raw[o++] = rgba[i]; raw[o++] = rgba[i + 1]; raw[o++] = rgba[i + 2]; } }
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const out = new Uint8Array(57 + z.length), v = new DataView(out.buffer); out.set([137, 80, 78, 71, 13, 10, 26, 10]); let at = 8;
  const part = (t: string, d: Uint8Array) => { v.setUint32(at, d.length); for (let i = 0; i < 4; i++) out[at + 4 + i] = t.charCodeAt(i); out.set(d, at + 8); let c = -1; for (let i = at + 4; i < at + 8 + d.length; i++) c = CRC[(c ^ out[i]) & 255] ^ c >>> 8; v.setUint32(at + 8 + d.length, ~c >>> 0); at += 12 + d.length; };
  const head = new Uint8Array(13), hv = new DataView(head.buffer); hv.setUint32(0, w); hv.setUint32(4, h); head[8] = 8; head[9] = clear ? 6 : 2; part('IHDR', head); part('IDAT', z); part('IEND', new Uint8Array()); return out;
}
