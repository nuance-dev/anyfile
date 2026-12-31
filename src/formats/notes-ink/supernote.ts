// Supernote notebooks and PDF markups: blocks of <KEY:value> that point at run-length bitmaps, one per layer.
import { Reader, decodeText } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, Page } from '../../core/types.ts';
import { base64, book, dims, mime, unbase64, type Leaf } from './ink.ts';
import { onPdf } from './pdf.ts';
import { png } from './png.ts';

const px = (v: number, a = 255) => (v | v << 8 | v << 16 | a << 24) >>> 0;
const INK = new Uint32Array(256).map((_, i) => px(i)); INK[0x61] = px(0); INK[0x62] = 0; INK[0x63] = INK[0x9d] = px(0x9d); INK[0x64] = INK[0xc9] = px(0xc9); INK[0x65] = INK[0xfe] = INK[0xff] = px(255); INK[0x66] = px(0); INK[0x67] = INK[0x9e] = px(0x9d); INK[0x68] = INK[0xca] = px(0xc9);

/** Colour and length by turns; a length with its top bit set is the upper half of the next one. */
function paint(b: Bytes, out: Uint32Array, blank: boolean) {
  let at = 0, held = -1, hc = 0; const n = out.length, fill = (c: number, l: number) => { const v = INK[c], e = Math.min(n, at + l); if (v) out.fill(v, at, e); at = e; };
  for (let i = 0; i + 1 < b.length && at < n; i += 2) { const c = b[i], l = b[i + 1]; if (held >= 0) { const hi = (held & 127) + 1 << 7; held = -1; if (c === hc) { fill(c, 1 + l + hi); continue; } fill(hc, hi); } if (l === 255) fill(c, blank ? 0x400 : 0x4000); else if (l & 128) { held = l; hc = c; } else fill(c, l + 1); }
  if (held >= 0) for (let i = 7; i >= 0; i--) { const l = (held & 127) + 1 << i; if (l <= n - at) { fill(hc, l); break; } }
}
export async function supernote({ bytes, name, sibling }: Input): Promise<Opened> {
  const r = new Reader(bytes), at = (p: number): Bytes => { if (!(p > 0) || p + 4 > bytes.length) return bytes.subarray(0, 0); r.seek(p); const n = r.u32(); return r.bytes(Math.min(n, r.left)); }, keys = (p: number) => { const m = new Map<string, string>(); for (const x of decodeText(at(p)).matchAll(/<([^:<>]+):([^<>]*)>/g)) m.set(x[1], x[2]); return m; };
  r.seek(bytes.length - 4); const foot = keys(r.u32()), head = keys(+(foot.get('FILE_FEATURE') ?? 24)), dev = head.get('APPLY_EQUIPMENT') ?? ''; let W = 1404, H = 1872; if (dev === 'N5') { W = 1920; H = 2560; }
  const pages = [...foot].filter(([k]) => /^PAGE\d+$/.test(k)).map(([k, v]) => ({ no: +k.slice(4), p: keys(+v) })).sort((a, b) => a.no - b.no); if (!pages.length) throw new Error('no pages'); const flat = ['1090', '1270'];
  const mark = bytes[0] === 0x6d, pdf = mark ? await sibling(name.replace(/\.mark$/i, '')) : null, words: string[] = [];
  for (const { p } of pages) { const t = at(+(p.get('RECOGNTEXT') ?? 0)); if (t.length) try { const j = JSON.parse(new TextDecoder().decode(unbase64(decodeText(t)))); const s = (j.elements ?? []).filter((e: { type: string }) => e.type === 'Text').map((e: { label: string }) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(e.label, c => c.charCodeAt(0))); } catch { return e.label; } }).join('\n'); if (s.trim()) words.push(s); } catch { /* no text for this page */ } }
  const leaves: Leaf[] = pages.map(({ no, p }) => { const side = flat.includes(p.get('ORIENTATION') ?? ''), w = side ? H : W, h = side ? W : H; return { w, h, draw: async (): Promise<Page> => {
    const hidden = new Set([...(p.get('LAYERINFO') ?? '').matchAll(/\{([^{}]+)\}/g)].filter(m => /"isVisible"#false/.test(m[1])).map(m => { const i = +(/"layerId"#(-?\d+)/.exec(m[1])?.[1] ?? 0); return i < 0 ? 'BGLAYER' : i ? `LAYER${i}` : 'MAINLAYER'; }));
    const out = new Uint32Array(w * h); let under: Page['svg']; const order = (p.get('LAYERSEQ') ?? 'MAINLAYER,BGLAYER').split(',').reverse();
    for (const l of order) { if (hidden.has(l)) continue; const k = keys(+(p.get(l) ?? 0)), b = at(+(k.get('LAYERBITMAP') ?? 0)); if (!b.length) continue; const t = mime(b); if (t) { dims(b); under = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/><image width="${w}" height="${h}" preserveAspectRatio="none" href="data:${t};base64,${base64(b)}"/>`; } else paint(b, out, false); }
    const rgba = new Uint8Array(out.buffer);
    if (mark || under) { const over = `<image width="${w}" height="${h}" href="data:image/png;base64,${base64(await png(w, h, rgba))}"/>`; if (under) return { w, h, svg: `${under}${over}</svg>` }; const bare = () => ({ w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/>${over}</svg>` }); return pdf ? onPdf(pdf, no - 1, (pw, ph) => { const s = Math.min(pw / w, ph / h); return `<g transform="translate(${(pw - w * s) / 2} ${(ph - h * s) / 2}) scale(${s})">${over}</g>`; }, bare) : bare(); }
    return { w, h, image: { w, h, rgba } };
  } }; });
  const o = await book(leaves, { Device: { N5: 'Supernote Manta', N6: 'Supernote Nomad', A5X: 'Supernote A5 X', A6X: 'Supernote A6 X', A6X2: 'Supernote Nomad', A5X2: 'Supernote Manta' }[dev], Note: mark && !pdf ? 'Only the handwriting; the PDF is another file' : undefined });
  return words.length ? { ...o, also: [{ name: 'As text', view: { kind: 'text', text: words.join('\n\n'), wrap: true } }] } : o;
}
