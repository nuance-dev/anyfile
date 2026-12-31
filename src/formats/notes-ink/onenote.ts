import { Reader, decodeText, esc } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { bounds, hex, strokes, svg, type Stroke } from './ink.ts';
import { attached, box, doc, keep, type Images, type Note } from './note.ts';
import { store, type Obj, type Props, type Space, type Store } from './onestore.ts';

const T = { section: 0x60007, series: 0x60008, page: 0x6000b, outline: 0x6000c, element: 0x6000d, text: 0x6000e, image: 0x60011, list: 0x60012, ink: 0x60014, group: 0x60019, table: 0x60022, row: 0x60023, cell: 0x60024, title: 0x6002c, file: 0x60035, manifest: 0x60037 };
const P = { content: 0x24001c1f, kids: 0x24001c20, parts: 0x24001d5f, lists: 0x24001c26, text: 0x1c001c22, ascii: 0x1c003498, pages: 0x2c001d63, title: 0x1c001cf3, title2: 0x1c001d3c, made: 0x18001c65, gone: 0x1c001de9, runs: 0x1c001e12, styles: 0x24001e13, link: 0x1c001e20, mark: 0x14001c0d, bold: 0x8001c04, italic: 0x8001c05, under: 0x8001c06, strike: 0x8001c07, sup: 0x8001c08, sub: 0x8001c09, color: 0x14001c0c, listFormat: 0x1c001c1a, style: 0x2000342c, styleId: 0x1c00345a, picture: 0x20001c3f, fileBox: 0x20001d9b, fileName: 0x1c001d9c, picWidth: 0x140034cd, x: 0x14001c14, y: 0x14001c15, tags: 0x40003489, tagDef: 0x20003488, tagShape: 0x10003464, tagState: 0x10003470, name: 0x1c00349b, inkData: 0x20003415, inkStrokes: 0x24003416, inkProps: 0x20003409, inkDims: 0x1c00340a, inkPath: 0x1c00340b, inkWidth: 0x1400340d, inkColor: 0x1400340f, inkClear: 0xc003414, inkX: 0x14001c46, inkY: 0x14001c47, pageLevel: 0x14001dff };
const refs = (p: Props | undefined, k: number) => (p?.get(k) as string[] | undefined) ?? [], num = (p: Props | undefined, k: number) => { const v = p?.get(k); return typeof v === 'number' ? v : undefined; }, data = (p: Props | undefined, k: number) => { const v = p?.get(k); return v instanceof Uint8Array ? v : undefined; }, float = (p: Props | undefined, k: number) => { const v = num(p, k); return v === undefined ? undefined : new Float32Array(new Uint32Array([v]).buffer)[0]; }, words = (b?: Bytes) => b ? new TextDecoder('utf-16le').decode(b.subarray(0, b.length & ~1)).replace(/\0+$/, '') : undefined;
const bgr = (v: number) => hex(v & 255, v >> 8 & 255, v >> 16 & 255), check = (s: number) => s >= 1 && s <= 12 || [28, 30, 32, 48, 50, 52, 69, 71, 73].includes(s) || s >= 89 && s <= 99;
const vector = (b: Bytes) => { let p = 0; const next = () => { let v = 0, k = 1, c; do { c = b[p++] ?? 0; v += (c & 127) * k; k *= 128; } while (c & 128); return v; }; const n = Math.min(next() >> 1, b.length); return Array.from({ length: n }, () => { const v = next(); return v & 1 ? -Math.floor(v / 2) : v / 2; }); };

class Section {
  s: Store; images: Images; key: string;
  constructor(s: Store, images: Images, key: string) { this.s = s; this.images = images; this.key = key; }
  notes(from: string): Note[] {
    const root = [...this.s.spaces.values()].find(s => s.root(1)?.type === T.section); if (!root) throw new Error('no section here'); const out: Note[] = [], done = new Set<string>();
    for (const a of refs(root.root(1)!.p, P.kids)) for (const id of refs(root.get(a)?.p, P.pages)) { const sp = this.s.spaces.get(id); if (!sp || done.has(id)) continue; done.add(id); try { const n = this.page(sp, from); if (n) out.push(n); } catch { /* a page we cannot read */ } } return out;
  }
  page(sp: Space, from: string): Note | null {
    const man = sp.root(1), meta = sp.root(2)?.p; if (man?.type !== T.manifest || meta?.has(P.gone)) return null; const page = refs(man.p, P.content).map(i => sp.get(i)).find(o => o?.type === T.page); if (!page) return null;
    const made = data(meta, P.made), when = made ? new Reader(made).u64() / 1e4 - 11644473600000 : 0, titles = refs(page.p, P.parts).map(i => sp.get(i)).filter(o => o?.type === T.title).flatMap(o => refs(o!.p, P.kids)).map(i => this.block(sp, i, 0)).join(' ').replace(/<br>/g, ' ').replace(/<[^>]+>/g, ' ').trim();
    const spots = refs(page.p, P.kids).map(i => sp.get(i)).filter((o): o is Obj => !!o).map(o => ({ o, x: float(o.p, P.x) ?? 0, y: float(o.p, P.y) ?? 0 })).sort((a, b) => Math.abs(a.y - b.y) > .3 ? a.y - b.y : a.x - b.x); let html = '', ink: Stroke[] = [], n = 0; const flush = () => { if (ink.length) html += this.draw(ink); ink = []; };
    for (const s of spots) { if (s.o.type === T.ink) { ink.push(...this.ink(sp, s.o, s.x * 48, s.y * 48)); n++; } else { const h = this.block(sp, s.o.id, 0); if (h) { flush(); html += h; } } } flush();
    const title = words(data(meta, P.title)) ?? words(data(page.p, P.title2)); return { title: title?.trim() || unesc(titles) || undefined, date: when > 0 ? when : undefined, html, from };
  }
  draw(l: Stroke[]) { const b = bounds(l); if (!b) return ''; const k = `${this.key}ink${Object.keys(this.images).length}`, w = b[2] + 12, h = b[3] + 12; this.images[k] = { type: 'image/svg+xml', data: new TextEncoder().encode(svg(w, h, `<g transform="translate(${6 - b[0]} ${6 - b[1]})">${strokes(l)}</g>`).svg!.replace('<svg ', `<svg width="${w}" height="${h}" `)) }; return `<p><img class="ink" src="img:${k}" width="${Math.round(w)}"></p>`; }
  ink(sp: Space, o: Obj, x: number, y: number): Stroke[] {
    const sx = (float(o.p, P.inkX) ?? 1) * 48 / 1270, sy = (float(o.p, P.inkY) ?? 1) * 48 / 1270, d = sp.get(refs(o.p, P.inkData)[0]), out: Stroke[] = [];
    for (const id of refs(d?.p, P.inkStrokes)) { const s = sp.get(id), pr = sp.get(refs(s?.p, P.inkProps)[0])?.p, path = data(s?.p, P.inkPath), dims = data(pr, P.inkDims); if (!path || !dims || !pr) continue; const v = vector(path), n = Math.floor(dims.length / 32), m = Math.floor(v.length / n); let xi = -1, yi = -1; for (let i = 0; i < n; i++) { if (dims[i * 32] === 0x8f && dims[i * 32 + 1] === 0x6a) xi = i; if (dims[i * 32] === 0x75 && dims[i * 32 + 1] === 0x9f) yi = i; } if (xi < 0 || yi < 0 || !m) continue;
      const p: number[] = []; let a = 0, b = 0; for (let i = 0; i < m; i++) { a += v[xi * m + i]; b += v[yi * m + i]; p.push(a * sx + x, b * sy + y); } const clear = num(pr, P.inkClear) ?? 0, w = (float(pr, P.inkWidth) ?? 35) * Math.abs(sx); out.push({ p, w: Math.max(.7, w), color: bgr(num(pr, P.inkColor) ?? 0), alpha: 1 - clear / 255, under: clear > 60 }); }
    return out;
  }
  block(sp: Space, id: string, deep: number): string {
    const o = sp.get(id); if (!o || deep > 60) return ''; const p = o.p, kids = () => this.blocks(sp, refs(p, P.kids), deep);
    if (o.type === T.outline || o.type === T.group) return kids(); if (o.type === T.element) return this.blocks(sp, [id], deep); if (o.type === T.text) { const t = this.text(sp, o); return t.html ? `<${t.tag}>${t.html}</${t.tag}>` : ''; }
    if (o.type === T.ink) return this.draw(this.ink(sp, o, 0, 0)); if (o.type === T.image) { const f = this.file(sp, refs(p, P.picture)[0]), k = `${this.key}${id}`, w = float(p, P.picWidth); return f && keep(this.images, k, f) ? `<p><img src="img:${k}"${w && w > .1 && w < 60 ? ` width="${Math.round(w * 48)}"` : ''}></p>` : ''; }
    if (o.type === T.file) return attached(words(data(p, P.fileName)) || 'Attached file'); if (o.type === T.table) return `<table>${refs(p, P.kids).map(r => `<tr>${refs(sp.get(r)?.p, P.kids).map(c => `<td>${this.blocks(sp, refs(sp.get(c)?.p, P.kids), deep + 1).replace(/^<p>((?:(?!<p>)[\s\S])*)<\/p>$/, '$1')}</td>`).join('')}</tr>`).join('')}</table>`; return '';
  }
  /** Paragraph after paragraph; neighbours with a list mark join into one list, children hang under their parent. */
  blocks(sp: Space, ids: string[], deep: number): string {
    if (deep > 60) return ''; let out = '', open = ''; const shut = () => { if (open) out += `</${open}>`; open = ''; };
    for (const id of ids) { const o = sp.get(id); if (!o) continue; if (o.type !== T.element) { shut(); out += this.block(sp, id, deep + 1); continue; }
      const list = refs(o.p, P.lists).map(i => sp.get(i)).find(x => x?.type === T.list), fmt = words(data(list?.p, P.listFormat))?.slice(1) ?? '', kind = list ? fmt.includes('�') ? 'ol' : 'ul' : '', body = refs(o.p, P.content), t0 = sp.get(body[0]), kids = refs(o.p, P.kids).length ? this.blocks(sp, refs(o.p, P.kids), deep + 1) : '', tick = this.tick(sp, o.p) || this.tick(sp, t0?.p);
      if (kind || tick) { const tag = tick ? 'ul class="todo"' : kind; if (open !== tag.slice(0, 2) || (out.lastIndexOf('<ul class="todo">') > out.lastIndexOf('<ul>') ? !tick : !!tick && open === 'ul')) { shut(); open = tag.slice(0, 2); out += `<${tag}>`; } const inner = t0?.type === T.text ? this.text(sp, t0).html : body.map(i => this.block(sp, i, deep + 1)).join(''); out += `<li${tick ? ' class="todo"' : ''}>${tick}${inner}${kids}</li>`; }
      else { shut(); if (t0?.type === T.text && body.length === 1) { const t = this.text(sp, t0); out += t.html.replace(/<br>/g, '').trim() ? `<${t.tag}>${t.html}</${t.tag}>` : ''; } else out += body.map(i => this.block(sp, i, deep + 1)).join(''); if (kids) out += `<div style="margin-left:1.6em">${kids}</div>`; } }
    shut(); return out;
  }
  tick(sp: Space, p?: Props) { for (const t of (p?.get(P.tags) as Props[] | undefined) ?? []) { const s = num(t, P.tagShape) ?? num(sp.get(refs(t, P.tagDef)[0])?.p, P.tagShape), st = num(t, P.tagState) ?? 0; if (s !== undefined && check(s) && !(st & 16)) return box(!!(st & 1)); } return ''; }
  text(sp: Space, o: Obj): { html: string; tag: string } {
    const a = data(o.p, P.ascii), text = words(data(o.p, P.text)) ?? (a ? decodeText(a).replace(/\0+$/, '') : ''), cut = data(o.p, P.runs), at = cut ? Array.from({ length: cut.length >> 2 }, (_, i) => cut[i * 4] | cut[i * 4 + 1] << 8 | cut[i * 4 + 2] << 16) : [], st = refs(o.p, P.styles), id = words(data(sp.get(refs(o.p, P.style)[0])?.p, P.styleId)) ?? '', head = /^h([1-6])$/i.exec(id)?.[1]; let html = '', from = 0, url = '';
    for (let i = 0; i <= at.length; i++) { const to = i < at.length ? Math.min(at[i], text.length) : text.length; let t = text.slice(from, Math.max(from, to)); from = Math.max(from, to); const p = sp.get(st[i])?.p, f = /\ufddf\s*HYPERLINK\s+"([^"]*)"\s*/.exec(t); if (f) { t = t.replace(f[0], ''); url = f[1]; } if (!t) continue; let h = esc(t).replace(/\v|\r\n?|\n/g, '<br>'); const on = (k: number) => p?.get(k) === true, m = num(p, P.mark), c = num(p, P.color);
      if (on(P.bold) && !head) h = `<b>${h}</b>`; if (on(P.italic)) h = `<i>${h}</i>`; if (on(P.strike)) h = `<s>${h}</s>`; if (on(P.sup)) h = `<sup>${h}</sup>`; if (on(P.sub)) h = `<sub>${h}</sub>`; const to2 = url || words(data(p, P.link)) || ''; if (/^(https?:|mailto:)/i.test(to2)) h = `<a href="${esc(to2)}">${h}</a>`; else { if (on(P.under)) h = `<u>${h}</u>`; if (c !== undefined && c >>> 24 === 0 && (c & 0xffffff) && !head) h = `<span style="color:${bgr(c)}">${h}</span>`; } url = ''; if (m !== undefined && m >>> 24 === 0 && (m & 0xffffff) !== 0xffffff) h = `<mark style="background:${bgr(m)}">${h}</mark>`; html += h; }
    return { html, tag: head ? `h${Math.min(6, +head + 1)}` : /code/i.test(id) ? 'pre' : /quote/i.test(id) ? 'blockquote' : 'p' };
  }
  file(sp: Space, id?: string) { const o = id ? sp.get(id) : undefined; if (o?.data) return o.data; const f = o?.file, m = f && /^<ifndf>\{?([0-9a-f-]{36})/i.exec(f); if (!m) return; const g = m[1].toLowerCase().replace(/-/g, ''), le = (a: number, n: number) => g.slice(a, a + n).match(/../g)!.reverse().join(''); return this.s.files.get(le(0, 8) + le(8, 4) + le(12, 4) + g.slice(16)); }
}
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

export async function onenote({ bytes, name }: Input): Promise<Opened> {
  const list = bytes[0] === 0x4d && bytes[1] === 0x53 ? (await import('./cab.ts')).cab(bytes).filter(f => /\.one$/i.test(f.name)) : [{ name, data: bytes }], images: Images = {}, notes: Note[] = []; let bad = 0, why: unknown;
  for (const [i, f] of list.entries()) try { notes.push(...new Section(await sectionStore(f.data), images, `${i}.`).notes(list.length > 1 ? f.name.replace(/\.one$/i, '').replace(/\//g, ' › ') : '')); } catch (e) { bad++; why = e; }
  if (!notes.length) throw why ?? new Error('no pages here'); return doc(notes, images, { Sections: list.length > 1 ? list.length : undefined, Note: bad ? `${bad} sections could not be read` : undefined }, 'Pages');
}
const sectionStore = async (b: Bytes) => b[48] === 0x3f ? store(b) : (await import('./onepack.ts')).pack(b);

/** The file that keeps a notebook's sections in order: their names, colours and groups. */
export function contents({ bytes }: Input): Opened {
  const s = store(bytes), sp = [...s.spaces.values()].find(x => x.root(1)?.p.has(0x24001cf6)); if (!sp) throw new Error('no sections listed'); let n = 0;
  const go = (o: Obj | undefined, deep: number): string => { const l = refs(o?.p, 0x24001cf6).map(i => sp.get(i)).filter((x): x is Obj => !!x).sort((a, b) => (num(a.p, 0x14001cb9) ?? 0) - (num(b.p, 0x14001cb9) ?? 0)); return l.length && deep < 20 ? `<ul>${l.map(x => { const c = num(x.p, 0x14001cbe), name = words(data(x.p, 0x1c001d6b)) ?? ''; if (name) n++; return `<li>${c !== undefined && c >>> 24 === 0 ? `<span style="color:${bgr(c)}">■</span> ` : ''}${esc(name.replace(/\.one$/i, ''))}${go(x, deep + 1)}</li>`; }).join('')}</ul>` : ''; };
  const html = go(sp.root(1), 0); if (!n) throw new Error('no sections listed'); return doc([{ html }], {}, { Sections: n });
}
