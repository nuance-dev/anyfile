// DjVu books and scans: a table of parts, and on each page a soft background, a sharp mask of letters, their colours, and the words under it all.
import { esc } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, Page } from '../../core/types.ts';
import { iw44, type Picture } from './iw44.ts';
import { jb2, type Blit, type Shape } from './jb2.ts';
import { mmr } from './mmr.ts';
import { bzz } from './zp.ts';

interface Chunk { id: string; b: Bytes }
interface Info { w: number; h: number; dpi: number; turn: number }
const tag = (b: Bytes, p: number) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]), u16 = (b: Bytes, p: number) => b[p] << 8 | b[p + 1], u24 = (b: Bytes, p: number) => b[p] << 16 | b[p + 1] << 8 | b[p + 2], u32 = (b: Bytes, p: number) => u16(b, p) * 65536 + u16(b, p + 2);
const utf8 = new TextDecoder();

/** The chunks of a FORM whose first byte is at p. */
function chunks(b: Bytes, p: number): { kind: string; list: Chunk[] } {
  if (tag(b, p) === 'AT&T') p += 4; if (tag(b, p) !== 'FORM') throw new Error('This page is damaged');
  const end = Math.min(b.length, p + 8 + u32(b, p + 4)), kind = tag(b, p + 8), list: Chunk[] = [];
  for (let q = p + 12; q + 8 <= end;) { const n = u32(b, q + 4), id = tag(b, q); list.push({ id, b: b.subarray(q + 8, Math.min(end, q + 8 + n)) }); q += 8 + n + (n & 1); }
  return { kind, list };
}
const info = (list: Chunk[]): Info => {
  const c = list.find(c => c.id === 'INFO')?.b; if (!c || c.length < 4) throw new Error('This page is damaged'); const f = c.length > 9 ? c[9] & 7 : 1;
  let dpi = c.length > 7 ? c[6] | c[7] << 8 : 300; if (dpi < 25 || dpi > 6000) dpi = 300; const w = u16(c, 0), h = u16(c, 2); if (!w || !h) throw new Error('This page is empty'); if (w * h > 6e8) throw new Error('This page is too big'); return { w, h, dpi, turn: f === 6 ? 3 : f === 2 ? 2 : f === 5 ? 1 : 0 };
};
const paper = (i: Info): [number, number] => { const s = 96 / i.dpi, w = i.w * s, h = i.h * s; return i.turn & 1 ? [h, w] : [w, h]; };

type Part = { id: string; name: string; title: string; kind: number; at: number };
function directory(b: Bytes): { parts: Part[]; bundled: boolean } {
  const bundled = b[0] > 127, n = u16(b, 1), at = bundled ? 3 + n * 4 : 3, d = bzz(b.subarray(at)), parts: Part[] = []; if (d.length < n * 4) throw new Error('The list of pages is damaged');
  let p = n * 4; const str = () => { let e = d.indexOf(0, p); if (e < 0) e = d.length; const s = utf8.decode(d.subarray(p, e)); p = e + 1; return s; };
  for (let i = 0; i < n; i++) { const f = d[n * 3 + i], id = str(), name = f & 128 ? str() : id, title = f & 64 ? str() : ''; parts.push({ id, name, title, kind: f & 63, at: bundled ? u32(b, 3 + i * 4) : -1 }); }
  return { parts, bundled };
}

/* The picture */
const MAX = 11e6;   // dots shown per page: every dot at 300 a inch, half of them each way at 600
interface Ink { w: number; h: number; blits: Blit[] }
function colours(b: Bytes): { rgb: Uint8Array; of?: Uint16Array } {
  const n = u16(b, 1), rgb = new Uint8Array(n * 3); for (let i = 0; i < n; i++) { rgb[i * 3] = b[5 + i * 3]; rgb[i * 3 + 1] = b[4 + i * 3]; rgb[i * 3 + 2] = b[3 + i * 3]; }
  if (b[0] < 128) return { rgb }; const at = 3 + n * 3, m = u24(b, at), d = bzz(b.subarray(at + 3)), of = new Uint16Array(m); for (let i = 0; i < m; i++) { const v = u16(d, i * 2); of[i] = v < n ? v : 0; } return { rgb, of };
}
const jpeg = async (b: Bytes): Promise<Picture> => { const j = (await import('jpeg-js')).default.decode(b, { useTArray: true, maxMemoryUsageInMB: 512 }), rgb = new Uint8ClampedArray(j.width * j.height * 3); for (let i = 0, o = 0; i < j.data.length; i += 4) { rgb[o++] = j.data[i]; rgb[o++] = j.data[i + 1]; rgb[o++] = j.data[i + 2]; } return { w: j.width, h: j.height, rgb }; };

function compose(i: Info, ink: Ink | null, back: Picture | null, front: Picture | null, pal: ReturnType<typeof colours> | null) {
  const { w, h } = i; let r = 1; while (w * h / (r * r) > MAX) r++; const W = Math.ceil(w / r), H = Math.ceil(h / r), out = new Uint8ClampedArray(W * H * 4), full = r * r;
  // How much of every shown dot is ink. A dot of the scan counts once, however many letters lie on it.
  let cover: Uint16Array | null = null, tint: Uint16Array | null = null;
  if (ink) {
    const all = cover = new Uint16Array(W * H); if (pal?.of) tint = new Uint16Array(W * H); const seen = new Uint8Array(w * h + 7 >> 3);
    ink.blits.forEach(({ shape: s, left, bottom }, n) => {
      const top = h - bottom - s.h, c = pal?.of ? pal.of[n] ?? 0 : 0;
      for (let y = Math.max(0, -top), e = Math.min(s.h, h - top); y < e; y++) for (let x = Math.max(0, -left), xe = Math.min(s.w, w - left), sy = y * s.w; x < xe; x++) if (s.d[sy + x]) { const X = left + x, Y = top + y, p = Y * w + X, o = r === 1 ? p : (Y / r | 0) * W + (X / r | 0); if (tint) tint[o] = c; if (seen[p >> 3] >> (p & 7) & 1) continue; seen[p >> 3] |= 1 << (p & 7); all[o]++; }
    });
  }
  // The background is coarser than the page by a whole number, and both share the bottom left corner.
  const soft = (p: Picture) => { const k = Math.max(1, Math.ceil(w / p.w)), xs = new Float32Array(W), off = p.h * k - h; for (let x = 0; x < W; x++) xs[x] = Math.min(p.w - 1, Math.max(0, ((x + .5) * r) / k - .5)); let y0 = 0, y1 = 0, fy = 0; return { row(y: number) { const v = Math.min(p.h - 1, Math.max(0, ((y + .5) * r + off) / k - .5)); y0 = Math.floor(v); y1 = Math.min(p.h - 1, y0 + 1); fy = v - y0; }, at(x: number, c: number) { const v = xs[x], x0 = v | 0, x1 = x0 + 1 < p.w ? x0 + 1 : x0, fx = v - x0, d = p.rgb, a = y0 * p.w, b = y1 * p.w, t = d[(a + x0) * 3 + c], u = d[(b + x0) * 3 + c]; return (t + (d[(a + x1) * 3 + c] - t) * fx) * (1 - fy) + (u + (d[(b + x1) * 3 + c] - u) * fx) * fy; } }; };
  const B = back && soft(back), F = front && soft(front), one = pal && !pal.of && pal.rgb.length >= 3 ? pal.rgb : null;
  for (let y = 0; y < H; y++) { B?.row(y); F?.row(y); for (let x = 0; x < W; x++) {
    const p = y * W + x, o = p * 4, c = cover ? cover[p] / full : 0; out[o + 3] = 255;
    for (let k = 0; k < 3; k++) { const b = c < 1 && B ? B.at(x, k) : 255, f = !c ? 0 : tint ? pal!.rgb[tint[p] * 3 + k] : one ? one[k] : F ? F.at(x, k) : 0; out[o + k] = b + (f - b) * c; }
  } }
  return turned(out, W, H, i.turn);
}
/** turn: quarter turns to the right. */
function turned(d: Uint8ClampedArray, w: number, h: number, turn: number) {
  if (!turn) return { w, h, rgba: d }; const s = new Uint32Array(d.buffer), o = new Uint32Array(w * h), W = turn & 1 ? h : w;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [X, Y] = turn === 1 ? [h - 1 - y, x] : turn === 2 ? [w - 1 - x, h - 1 - y] : [y, w - 1 - x]; o[Y * W + X] = s[y * w + x]; }
  return { w: W, h: turn & 1 ? w : h, rgba: new Uint8ClampedArray(o.buffer) };
}

/* The words */
interface Zone { x: number; y: number; w: number; h: number; from: number; n: number }
const PLAIN = /[\u0000-\u001f\u007f]+/g;
function words(raw: Bytes, i: Info): string {
  const n = u24(raw, 0), text = raw.subarray(3, 3 + n), out: string[] = []; let p = 3 + n + 1, count = 0; if (p >= raw.length) return '';
  const put = (z: Zone) => { const s = utf8.decode(text.subarray(z.from, z.from + z.n)).replace(PLAIN, ' ').trim(); if (s && z.w > 0 && z.h > 0) out.push(z.h > z.w * 2 && s.length > 2 ? `<text transform="translate(${z.x + z.w * .8} ${i.h - z.y}) rotate(-90)" font-size="${z.w * .9}" textLength="${z.h}" lengthAdjust="spacingAndGlyphs">${esc(s)} </text>` : `<text x="${z.x}" y="${i.h - z.y - z.h * .2}" font-size="${z.h * .9}" textLength="${z.w}" lengthAdjust="spacingAndGlyphs">${esc(s)} </text>`); };
  const zone = (up: Zone | null, prev: Zone | null, deep: number): Zone => {
    if (p + 17 > raw.length || deep > 12 || ++count > 2e5) throw new Error('The words are damaged');
    const t = raw[p], a = (k: number) => u16(raw, p + k) - 32768, w = a(5), h = a(7), z: Zone = { x: a(1), y: a(3), w, h, from: a(9), n: u24(raw, p + 11) }, kids = u24(raw, p + 14); p += 17;
    if (prev) { if (t === 1 || t === 4 || t === 5) { z.x += prev.x; z.y = prev.y - (z.y + h); } else { z.x += prev.x + prev.w; z.y += prev.y; } z.from += prev.from + prev.n; }
    else if (up) { z.x += up.x; z.y = up.y + up.h - (z.y + h); z.from += up.from; }
    // Words are set one by one. Letters inside a word are too small to be worth it.
    if (t >= 6 || !kids) put(z); let last: Zone | null = null; if (t >= 6) { const len = out.length; for (let k = 0; k < kids; k++) last = zone(z, last, deep + 1); out.length = len; } else for (let k = 0; k < kids; k++) last = zone(z, last, deep + 1);
    return z;
  };
  try { zone(null, null, 0); } catch { /* the words before the damage */ }
  return out.length ? `<g fill="transparent" font-family="sans-serif" style="white-space:pre">${out.join('')}</g>` : '';
}

/* Links and marks: a small language of brackets */
type Sx = string | { q: string } | Sx[];
function parens(s: string): Sx[] {
  const root: Sx[] = [], st = [root]; for (const m of s.matchAll(/\(|\)|"((?:[^"\\]|\\.)*)"|[^\s()"]+/gs)) { const top = st[st.length - 1]; if (m[0] === '(') { if (st.length > 60) break; const n: Sx[] = []; top.push(n); st.push(n); } else if (m[0] === ')') { if (st.length > 1) st.pop(); } else top.push(m[1] !== undefined ? { q: m[1].replace(/\\(["\\])/g, '$1') } : m[0]); } return root;
}
const strOf = (x: Sx | undefined): string => !x ? '' : typeof x === 'string' ? x : Array.isArray(x) ? strOf(x[0] === 'url' ? x[1] : x[0]) : x.q;
function marks(text: string, i: Info, pageOf: (id: string) => number, here: number): string {
  const [W, H] = i.turn & 1 ? [i.h, i.w] : [i.w, i.h], out: string[] = []; void W;
  for (const a of parens(text)) {
    if (!Array.isArray(a) || a[0] !== 'maparea' || out.length > 5000) continue; const url = strOf(a[1]), note = strOf(a[2]), area = a[3]; if (!Array.isArray(area)) continue; const kind = area[0], v = area.slice(1).map(x => +strOf(x)); if (v.length < 4 || v.some(x => !Number.isFinite(x))) continue;
    const opt = new Map(a.slice(4).filter(Array.isArray).map(o => [String(o[0]), strOf(o[1])])), hue = (k: string) => { const c = opt.get(k) ?? ''; return /^#[\da-f]{6}$/i.test(c) ? c : ''; };
    const hi = hue('hilite'), edge = hue('border'), seen = opt.has('border_avis') && !opt.has('none') && edge, paint = `fill="${hi || (kind === 'text' && hue('backclr')) || 'transparent'}"${hi ? ` fill-opacity="${Math.min(1, (+(opt.get('opacity') ?? 50) || 50) / 100)}"` : ''}${seen || (kind === 'text' && edge) ? ` stroke="${edge}" stroke-width="${H / 900}"` : ''}`;
    let s = ''; if (kind === 'rect' || kind === 'text') s = `<rect x="${v[0]}" y="${H - v[1] - v[3]}" width="${Math.abs(v[2])}" height="${Math.abs(v[3])}" ${paint}/>`; else if (kind === 'oval') s = `<ellipse cx="${v[0] + v[2] / 2}" cy="${H - v[1] - v[3] / 2}" rx="${Math.abs(v[2]) / 2}" ry="${Math.abs(v[3]) / 2}" ${paint}/>`;
    else if (kind === 'poly') s = `<polygon points="${v.map((x, n) => n & 1 ? H - x : x).join(' ')}" ${paint}/>`; else if (kind === 'line') s = `<line x1="${v[0]}" y1="${H - v[1]}" x2="${v[2]}" y2="${H - v[3]}" stroke="${hue('lineclr') || '#000'}" stroke-width="${Math.max(1, +(opt.get('width') ?? 1) || 1)}"/>`; if (!s) continue;
    if (kind === 'text' && note) { const px = Math.max(8, Math.min(H / 60, Math.abs(v[3]) * .8)); s += `<foreignObject x="${v[0]}" y="${H - v[1] - v[3]}" width="${Math.abs(v[2])}" height="${Math.abs(v[3])}"><div style="font:${px}px sans-serif;color:${hue('textclr') || '#000'};padding:${px * .2}px;overflow:hidden">${esc(note)}</div></foreignObject>`; }
    let href = ''; if (/^(https?|mailto):/i.test(url)) href = url; else if (url[0] === '#') { const u = url.slice(1), n = /^[+-]\d+$/.test(u) ? here + +u : /^\d+$/.test(u) && pageOf(u) < 0 ? +u - 1 : pageOf(u); if (n >= 0) href = `#page=${n + 1}`; }
    out.push(href ? `<a href="${esc(href)}">${s}</a>` : s);
  }
  return out.join('');
}

export async function djvu({ bytes: b, sibling }: Input): Promise<Opened> {
  const top = chunks(b, 0);
  if (top.kind === 'PM44' || top.kind === 'BM44') { const p = iw44(top.list.filter(c => c.id === top.kind).map(c => c.b)), rgba = new Uint8ClampedArray(p.w * p.h * 4).fill(255); for (let i = 0, o = 0; i < p.rgb.length; i += 3, o += 4) { rgba[o] = p.rgb[i]; rgba[o + 1] = p.rgb[i + 1]; rgba[o + 2] = p.rgb[i + 2]; } return { view: { kind: 'image', w: p.w, h: p.h, rgba }, facts: { Dimensions: `${p.w} × ${p.h}` } }; }
  let parts: Part[] = [{ id: '', name: '', title: '', kind: 1, at: 0 }], bundled = true;
  if (top.kind === 'DJVM') { const d = top.list.find(c => c.id === 'DIRM'); if (!d) throw new Error('The list of pages is missing'); ({ parts, bundled } = directory(d.b)); } else if (top.kind !== 'DJVU') throw new Error('There are no pages in this file');
  const pages = parts.filter(p => p.kind === 1), byId = new Map(parts.map(p => [p.id, p])), forms = new Map<Part, Promise<Chunk[]>>(), letters = new Map<Part, Shape[]>(); if (!pages.length) throw new Error('There are no pages in this file');
  const load = (p: Part): Promise<Chunk[]> => { let f = forms.get(p); if (!f) { f = (async () => { if (bundled) return chunks(b, p.at).list; const s = await sibling(p.name) ?? (p.name === p.id ? null : await sibling(p.id)); if (!s) throw new Error('This page is kept in a file that is not here'); return chunks(s, 0).list; })(); forms.set(p, f); if (forms.size > 60) forms.delete(forms.keys().next().value!); } return f; };
  const pageOf = (id: string) => pages.findIndex(p => p.id === id || p.name === id || (!!p.title && p.title === id));
  const dictOf = (list: Chunk[], own: Part): Shape[] | undefined => { const c = list.find(c => c.id === 'Djbz'); if (!c) return; let s = letters.get(own); if (!s) { s = jb2(c.b).shapes; letters.set(own, s); if (letters.size > 6) letters.delete(letters.keys().next().value!); } return s; };

  async function page(n: number): Promise<Page> {
    const me = pages[n], own = await load(me), i = info(own), all = [...own]; let dict = dictOf(own, me);
    const add = async (list: Chunk[], deep: number) => { for (const c of list) if (c.id === 'INCL' && deep < 5) { const p = byId.get(utf8.decode(c.b).replace(/[\0\s]+$/, '')); if (!p || p === me) continue; const more = await load(p).catch(() => []); all.push(...more); dict ??= dictOf(more, p); await add(more, deep + 1); } }; await add(own, 0);
    const get = (id: string) => all.find(c => c.id === id)?.b, list = (id: string) => all.filter(c => c.id === id).map(c => c.b);
    let ink: Ink | null = null; const mask = get('Sjbz'), fax = get('Smmr'); if (mask) ink = jb2(mask, dict); else if (fax) { const s = mmr(fax); ink = { w: s.w, h: s.h, blits: [{ shape: s, left: 0, bottom: i.h - s.h }] }; }
    const bg = list('BG44'), fg = list('FG44'), bj = get('BGjp'), fj = get('FGjp'), pal = get('FGbz'), back = bg.length ? iw44(bg) : bj ? await jpeg(bj) : null;
    const d = compose(i, ink, back, fg.length ? iw44(fg.slice(0, 1)) : fj ? await jpeg(fj) : null, pal ? colours(pal) : null), [w, h] = paper(i);
    let svg = ''; const tz = get('TXTz'), ta = get('TXTa'); if (tz || ta) try { svg = words(tz ? bzz(tz) : ta!, i); } catch { /* the page is still there to be read */ }
    if (svg && i.turn) svg = `<g transform="${i.turn === 1 ? `translate(${i.h} 0) rotate(90)` : i.turn === 2 ? `translate(${i.w} ${i.h}) rotate(180)` : `translate(0 ${i.w}) rotate(-90)`}">${svg}</g>`;
    let notes = ''; for (const c of all) if (c.id === 'ANTa' || c.id === 'ANTz') try { notes += utf8.decode(c.id === 'ANTz' ? bzz(c.b) : c.b) + '\n'; } catch { /* links are extra */ } if (notes) svg += marks(notes, i, pageOf, n);
    const [W, H] = i.turn & 1 ? [i.h, i.w] : [i.w, i.h];
    return { w, h, image: d, ...(svg ? { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${svg}</svg>` } : {}), ...(me.title ? { name: me.title } : {}) };
  }
  // The first page there is decides the shape of the paper. A missing one shows as missing.
  let first: Info | null = null; for (const p of pages.slice(0, 20)) { try { first = info(await load(p)); break; } catch (e) { if (pages.length === 1) throw e; } } if (!first) throw new Error(bundled ? 'The pages are damaged' : 'The pages are kept in other files that are not here');
  return { view: { kind: 'pages', count: pages.length, size: paper(first) }, page, facts: { Pages: pages.length > 1 ? pages.length : undefined, Scan: `${first.w} × ${first.h}, ${first.dpi} dpi` } };
}
