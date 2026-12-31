// CorelSHOW. A RIFF tree whose slides are spelled out as name=value pairs; what stands on them are whole documents of other programs, each with a drawing of itself.
import type { Bytes, Opened, Page } from '../../core/types.ts';
import { data, image, n2, page, png, svgData, via, type Pic } from '../publishing/draw.ts';
import { ole } from '../vector-legacy/ole.ts';
import { corelMf } from './corelmf.ts';
import { setText, type Pf, type Text } from './words.ts';

interface Node { id: string; a: number; e: number; kids?: Node[] }
type Props = Map<string, string>;
type Words = Text & { fonts: string[]; block: boolean };
const MILS = 72 / 1000, latin = (b: Bytes) => new TextDecoder('windows-1252').decode(b);

/** A metafile that is nothing but one bitmap. */
async function photo(b: Bytes): Promise<Pic | null> {
  const s = latin(b), at = s.indexOf('imaginfo'), a = s.indexOf('RI', at + 8), v = new DataView(b.buffer, b.byteOffset, b.length); if (at < 0 || a < 0 || a > at + 60 || a + 54 > b.length || s.indexOf('imaginfo', a) > 0) return null;
  const u = (q: number) => v.getUint32(a + q, true), bits = a + u(10), w = u(22), h = u(26), bpp = u(34), row = u(38); if (!(w > 0 && h > 0 && w * h < 2e7) || bpp !== 8 && bpp !== 24 || row < w * bpp / 8 || bits + row * (h - 1) > b.length) return null; const pal = bits - 768, o = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = bits + (h - 1 - y) * row, q = bpp === 8 ? pal + b[p + x] * 3 : p + x * 3, z = (y * w + x) * 4; o[z] = b[q + 2]; o[z + 1] = b[q + 1]; o[z + 2] = b[q]; o[z + 3] = 255; } return { href: data('image/png', await png(w, h, o)), w, h };
}
/** A drawing without its sheet of paper. A metafile says how large it is; opened by itself it is given a margin. */
async function bare(id: 'cmx' | 'cdr', b: Bytes): Promise<Pic | null> {
  const o = await (await import('../vector-legacy/open.ts')).default(id, { name: `a.${id}`, ext: id, bytes: b, sibling: async () => null }), p = 'pages' in o.view ? o.view.pages[0] : undefined; if (!p?.svg) return null; let svg = p.svg.replace(/^(<svg[^>]*>(?:<defs>.*?<\/defs>)?)<rect [^>]*fill="#ffffff"\/>/s, '$1'), w = p.w, h = p.h;
  if (id === 'cmx' && b.length > 132) { const v = new DataView(b.buffer, b.byteOffset, b.length), [l, t, r, z] = [116, 120, 124, 128].map(q => v.getInt32(q, true) * v.getFloat64(84, true) * 72), W = r - l, H = t - z; if (W > 1 && H > 1 && W < 2e4 && H < 2e4 && Math.abs(W - w) < w * .2 + 4) { svg = svg.replace(/viewBox="[^"]*"/, `viewBox="${n2(l)} ${n2(-t)} ${n2(W)} ${n2(H)}"`); w = W; h = H; } }
  return { href: svgData(svg), w, h };
}

class Show {
  d: Bytes; v: DataView; root: Node; box: number[]; parts = new Map<string, Node>(); art = new Map<number, Promise<Pic | null>>(); lost = 0; slides: Node[]; grounds: Node[];
  constructor(d: Bytes) {
    this.d = d; this.v = new DataView(d.buffer, d.byteOffset, d.length); this.root = { id: 'RIFF', a: 12, e: Math.min(d.length, 8 + this.v.getUint32(4, true)) }; this.root.kids = this.read(12, this.root.e, 0);
    const p = this.root.kids.find(k => k.id === 'pres'); if (!p) throw new Error('There are no slides in this file.'); for (const k of this.root.kids) if (/^[0-9a-f]{4}$/i.test(k.id)) this.parts.set(k.id.toLowerCase(), k);
    this.box = this.rect(this.say(p).get('rPage')) ?? [-4125, -5500, 4125, 5500]; const all = (t: string) => p.kids!.filter(k => k.id === t); this.slides = all('slid'); this.grounds = all('bkgd');
  }
  read(a: number, e: number, depth: number): Node[] { const o: Node[] = []; while (a + 8 <= e && o.length < 1e5) { let id = latin(this.d.subarray(a, a + 4)); const n = this.v.getUint32(a + 4, true), z = Math.min(e, a + 8 + n); if (id === 'LIST' && a + 12 <= e && depth < 12) { id = latin(this.d.subarray(a + 8, a + 12)); o.push({ id, a: a + 12, e: z, kids: this.read(a + 12, z, depth + 1) }); } else o.push({ id, a: a + 8, e: z }); a += 8 + n + (n & 1); } return o; }
  raw(n: Node) { const k = n.kids?.find(q => q.id === 'defn'); return k ? latin(this.d.subarray(k.a, k.e)) : ''; }
  say(n: Node): Props { const o: Props = new Map(); for (const m of this.raw(n).matchAll(/([^=;]+)=([^;]*);/g)) if (!o.has(m[1])) o.set(m[1], m[2]); return o; }
  rect(s: string | undefined) { const v = s?.split(',').map(Number); return v?.length === 4 && v.every(Number.isFinite) && v[2] > v[0] && v[3] > v[1] ? v : null; }

  /** The words are written between the settings, with their length ahead of them. */
  text(n: Node): Words | null {
    const s = this.raw(n), m = /Text Length=(\d+);/.exec(s); if (!m) return null; const at = m.index + m[0].length, body = s.slice(at, at + +m[1]), rest = s.slice(at + +m[1]), cut = rest.indexOf('# Paragraphs='), t: Words = { type: 99, text: body.replace(/\0+$/, '').replace(/\r\n?|\n/g, '\r'), paras: [], runs: [], fonts: [], block: /Text Type=1;/.test(s) };
    const field = (q: string, k: string) => new RegExp(`(?:^|;)${k}=([^;]*);`).exec(q)?.[1], ink = (q: string | undefined) => { const c = q?.match(/^RGB255,(\d+),(\d+),(\d+)/); return c ? '#' + c.slice(1).map(v => Math.min(255, +v).toString(16).padStart(2, '0')).join('') : undefined; }, font = (f: string) => { let i = t.fonts.indexOf(f); if (i < 0) i = t.fonts.push(f) - 1; return i; };
    const looks = (cut < 0 ? rest : rest.slice(0, cut)).split(/(?=Font Index=)/).slice(1).map(q => ({ at: +(field(q, 'Font Index') ?? 0), cf: { font: font(field(q, 'Font Name') ?? 'Arial'), size: +(field(q, 'Font Size') ?? 18) || 18, bold: field(q, 'Bold') === '1', italic: field(q, 'Italic') === '1', under: field(q, 'Underlined') === '1', color: ink(field(q, 'Color Values')) } }));
    looks.forEach((l, i) => t.runs.push({ n: Math.max(1, (looks[i + 1]?.at ?? 1e9) - l.at), cf: l.cf })); const lines = t.text.split('\r'), size = looks[0]?.cf.size ?? 18;
    (cut < 0 ? '' : rest.slice(cut)).split(/(?=Visible=)/).slice(1).forEach((q, i) => { const mils = (k: string) => (+(field(q, k) ?? 0) || 0) * MILS * 8, shown = field(q, 'Visible') === '1', left = mils('Left'), name = field(q, 'Bullet Font') ?? '', id = +(field(q, 'Bullet ID') ?? 0), common = name === 'CommonBullets', pf: Pf = { bullet: shown, mark: common ? 0x2022 : id || 0x2022, markFont: font(common ? 'Arial' : name), markSize: +(field(q, 'Bullet Size') ?? 100) || 100, markColor: ink(field(q, 'Color Values')), left: left + (shown ? size * 8 : 0), first: left + mils('Indent'), align: +(field(q, 'Justification') ?? 0) }; t.paras.push({ n: (lines[i]?.length ?? 1e9) + 1, level: 0, pf }); });
    return t;
  }

  /** The bytes of a document that stands on a slide: inside it, or numbered at the end of the file. */
  held(n: Node): Bytes | null {
    const k = n.kids?.find(q => q.id === 'data'); if (k) return this.d.subarray(k.a, k.e); const p = this.say(n), part = this.parts.get((+(p.get('RefCount') ?? 0)).toString(16).padStart(4, '0')); if (!part || part.e - part.a < 6) return null;
    const to = this.parts.get(this.v.getUint32(part.a + 2, true).toString(16).padStart(4, '0')) ?? part, b = this.d.subarray(to.a, to.e); for (let i = 0; i < 64 && i + 8 < b.length; i++) if (b[i] === 0xd0 && b[i + 1] === 0xcf && b[i + 2] === 0x11 && b[i + 3] === 0xe0) return b.subarray(i); return null;
  }
  picture(n: Node): Promise<Pic | null> {
    let p = this.art.get(n.a); if (!p) this.art.set(n.a, p = (async () => {
      const b = this.held(n); if (!b) return null; let s: ReturnType<typeof ole>; try { s = ole(b); } catch { return null; } const load = () => import('../vector-legacy/open.ts');
      for (const [k, get] of s) if (/OlePres\d+$/.test(k)) { const q = get(), v = new DataView(q.buffer, q.byteOffset, q.length); try { const c = v.getInt32(0, true); let a = c === -1 ? 8 : 4 + Math.max(0, c); const own = c === -1 ? v.getInt32(4, true) : 3; a += v.getUint32(a, true); a += 28; const body = q.slice(a); if (own === 3 && (v.getUint16(a, true) === 1 || v.getUint32(a, true) === 0x9ac6cdd7)) return await via(load, 'wmf', body); const words = own === 3 ? await corelMf(body) : null; if (words) return { href: svgData(words.svg), w: words.w, h: words.h }; if (own === 14) return await via(load, 'emf', body); if (own === 8) return await via(() => import('../image-classic/open.ts'), 'bmp', body); } catch { /* the next one */ } }
      for (const [k, id] of [['CorelBUDIStream', 'cmx'], ['CDraw', 'cdr']] as const) { const c = s.get(k)?.(); if (c) try { const b = c.slice(), q = id === 'cmx' && await photo(b) || await bare(id, b); if (q) return q; } catch { /* the next one */ } } return null;
    })()); return p;
  }
  async put(n: Node): Promise<string> {
    let o = ''; for (const k of n.kids ?? []) if (k.id === 'elfr' || k.id === 'text' || k.id === 'anfr') {
      const p = this.say(k), r = this.rect(p.get('LogBox')); if (!r || p.get('bSpeakNote') === 'TRUE' || p.get('bPrintable') === 'FALSE' && p.get('bPlayable') === 'FALSE') continue; const x = (r[1] - this.box[1]) * MILS, y = (r[0] - this.box[0]) * MILS, w = (r[3] - r[1]) * MILS, h = (r[2] - r[0]) * MILS, inner = k.kids?.find(q => q.id === 'eldr' || q.id === 'text'); if (!inner) { this.lost++; continue; }
      if (k.id === 'text') { const t = this.text(inner); if (t) o += `<g transform="translate(${n2(x)} ${n2(y)})">${setText(t, new Map(), t.fonts.map(name => ({ name, charset: 0 })), (c, or = '#000000') => c === undefined ? or : c[0] === '#' ? c : '#000000', { w, h, pad: [0, 0, 0, 0], anchor: 0, wrap: t.block, flow: 0 })}</g>`; }
      else { const q = await this.picture(inner); if (q) o += image(q, x, y, w, h); else this.lost++; }
    } return o;
  }
  async slide(i: number): Promise<Page> {
    const s = this.slides[i], p = this.say(s), w = (this.box[3] - this.box[1]) * MILS, h = (this.box[2] - this.box[0]) * MILS, g = p.get('ToggleTemplate') === 'TRUE' ? undefined : this.grounds[+(p.get('TemplateID') ?? 0)] ?? this.grounds[0];
    return { w, h, svg: page(w, h, `<rect width="${n2(w)}" height="${n2(h)}" fill="#ffffff"/>${g ? await this.put(g) : ''}${await this.put(s)}`) };
  }
  notes() { return this.slides.map((s, i) => { const l = (s.kids ?? []).filter(k => k.id === 'text' && this.say(k).get('bSpeakNote') === 'TRUE').map(k => { const q = k.kids?.find(z => z.id === 'text'); return q ? this.text(q)?.text.replace(/\r/g, '\n').trim() ?? '' : ''; }).filter(Boolean); return l.length ? `Slide ${i + 1}\n\n${l.join('\n\n')}` : ''; }).filter(Boolean).join('\n\n\n'); }
}

export function openShow(d: Bytes): Opened {
  const p = new Show(d); if (!p.slides.length) throw new Error('There are no slides in this file.'); const notes = p.notes(), size: [number, number] = [(p.box[3] - p.box[1]) * MILS, (p.box[2] - p.box[0]) * MILS];
  return { view: { kind: 'pages', count: p.slides.length, size }, page: i => p.slide(i), facts: { Slides: p.slides.length }, also: notes ? [{ name: 'Notes', view: { kind: 'text', text: notes, wrap: true } }] : undefined };
}
