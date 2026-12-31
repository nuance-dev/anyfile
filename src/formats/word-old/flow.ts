// A document as its own program would lay it down: paragraphs, looks, tables, notes. Written once, read by every format here.
import { esc } from '../../core/bytes.ts';
import type { Blobby, Opened } from '../../core/types.ts';

export interface Ink { b?: boolean; i?: boolean; u?: boolean | 'double'; s?: boolean; pos?: 'super' | 'sub'; caps?: boolean; small?: boolean; color?: string; back?: string; size?: number; font?: string; link?: string }
/** Lengths are in points. mark: what stands in front of a list line. */
export interface Para { align?: 'left' | 'right' | 'center' | 'justify'; left?: number; right?: number; first?: number; before?: number; after?: number; line?: number; h?: number; mark?: string; tab?: number; back?: string; rtl?: boolean; rule?: 'top' | 'bottom' }
export interface CellOf { flow: Flow; span?: number; down?: number; back?: string; mid?: boolean }
type Bit = { t: string; ink: Ink } | { img: string; w?: number; h?: number } | { note: number } | { html: string } | { push: true };
type Block = { p: Para; bits: Bit[] } | { rows: CellOf[][]; widths?: number[]; lines: boolean } | { hr: 'line' | 'page' } | { html: string } | { small: Flow; at: 'top' | 'end' };
interface Notes { list: Flow[]; end: boolean[] }

const MONO = /courier|mono|consol|gothic ?(?:12|13|15|l|pc)|letter gothic|typewriter|terminal|fixed|line ?printer|prestige|pica|elite|topaz|monaco|굴림체|돋움체|바탕체/i;
const SANS = /helv|arial|swiss|univers|optima|geneva|chicago|sans|gothic|futura|verdana|tahoma|calibri|avant|frutiger|gill|triumvirate|dotum|gulim|돋움|굴림|고딕|ゴシック|highway|cg ?omega|lucida|trebuchet|espy|system/i;
const PLAIN = /^(?:times.*|tms ?rmn.*|dutch.*|cg ?times.*|new ?york.*|roman|serif|바탕.*|batang.*|바탕체|신명.*|명조.*|明朝.*|.*(?:mincho|明朝|명조|바탕).*)$/i;
const kind = (f?: string) => !f || /[\x80-\xff]{3}/.test(f) ? '' : MONO.test(f) ? 'mono' : SANS.test(f) && !/serif/i.test(f.replace(/sans.?serif/i, '')) ? 'sans' : PLAIN.test(f) ? 'serif' : f;
const family = (k: string) => k === 'mono' ? 'var(--mono)' : k === 'sans' ? 'Helvetica,Arial,var(--sans)' : k === 'serif' ? 'var(--serif)' : `'${k.replace(/[^\p{L}\p{N} ._-]/gu, '')}',var(--serif)`;
const same = (a: Ink, b: Ink) => a === b || (['b', 'i', 'u', 's', 'pos', 'caps', 'small', 'color', 'back', 'size', 'font', 'link'] as const).every(k => (a[k] || undefined) === (b[k] || undefined));
const n2 = (v: number) => +v.toFixed(2), clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export class Flow {
  ink: Ink = {}; para: Para = {}; blocks: Block[] = []; images: Record<string, Blobby>; notes: Notes; private bits: Bit[] = []; private n = 0;
  constructor(from?: Flow) { this.images = from?.images ?? {}; this.notes = from?.notes ?? { list: [], end: [] }; }
  /** Text in the current look. Line ends become breaks; control characters fall out. */
  text(t: string) { t = t.replace(/[\0-\x08\x0b-\x1f\x7f\ufffe\uffff]/g, ''); if (!t) return this; if ((this.n += t.length) > 3e7) throw new Error('too long'); const l = this.bits[this.bits.length - 1]; if (l && 't' in l && same(l.ink, this.ink)) l.t += t; else this.bits.push({ t, ink: this.ink }); return this; }
  /** Changes the look from here on. */
  set(i: Ink) { this.ink = { ...this.ink, ...i }; return this; }
  img(key: string, blob: Blobby, w?: number, h?: number) { this.images[key] = blob; this.bits.push({ img: key, w, h }); return this; }
  html(h: string) { this.bits.push({ html: h }); return this; }
  /** What follows on this line stands at the right edge. */
  push() { this.bits.push({ push: true }); return this; }
  note(f: Flow, end = false) { this.notes.list.push(f); this.notes.end.push(end); this.bits.push({ note: this.notes.list.length }); return this; }
  get open() { return this.bits.length > 0; }
  end(p: Para = this.para) { this.blocks.push({ p, bits: this.bits }); this.bits = []; return this; }
  close() { if (this.bits.length) this.end(); return this; }
  rule(k: 'line' | 'page' = 'line') { this.close(); this.blocks.push({ hr: k }); return this; }
  block(html: string) { this.close(); this.blocks.push({ html }); return this; }
  table(rows: CellOf[][], widths?: number[], lines = true) { this.close(); rows = rows.filter(r => r.length); if (rows.length) this.blocks.push({ rows, widths, lines }); return this; }
  /** Page headers stand once at the top, page footers once at the end. */
  aside(f: Flow, at: 'top' | 'end') { if (f.close().plain.trim()) this.blocks.push({ small: f, at }); return this; }
  get plain(): string { return this.blocks.map(b => 'bits' in b ? b.bits.map(x => 't' in x ? x.t : '').join('') : 'rows' in b ? b.rows.map(r => r.map(c => c.flow.plain).join('\t')).join('\n') : 'small' in b ? '' : '').join('\n'); }

  private weigh(size: Map<number, number>, font: Map<string, number>) { for (const b of this.blocks) { if ('bits' in b) for (const x of b.bits) { if ('t' in x) { const w = x.t.trim().length; if (w) { const s = x.ink.size ?? 0, f = kind(x.ink.font); size.set(s, (size.get(s) ?? 0) + w); font.set(f, (font.get(f) ?? 0) + w); } } } else if ('rows' in b) for (const r of b.rows) for (const c of r) c.flow.weigh(size, font); } }
  private draw(o: { size: number; font: string; mono: boolean; em(v: number): string }): string {
    this.close(); const out: string[] = []; let blank = 0;
    const look = (k: Ink) => { const s: string[] = []; if (k.size && o.size && Math.abs(k.size / o.size - 1) > .04) s.push(`font-size:${n2(clamp(k.size / o.size, .5, 6))}em`); const f = kind(k.font); if (f && f !== o.font) s.push(`font-family:${family(f)}`); if (k.color && !/^#?0{6}$/.test(k.color)) s.push(`color:${k.color}`); if (k.back) s.push(`background:${k.back}`); if (k.small) s.push('font-variant:small-caps'); if (k.caps) s.push('text-transform:uppercase'); if (k.u === 'double') s.push('text-decoration:underline double'); return s.join(';'); };
    const run = (b: Bit): string => {
      if ('push' in b) return ''; if ('html' in b) return b.html; if ('img' in b) { const w = b.w && b.w > 2 ? ` style="width:${o.em(b.w)}"` : ''; return `<img src="img:${esc(b.img)}"${w}>`; } if ('note' in b) return `<sup><a id="back-${b.note}" href="#fn-${b.note}" role="doc-noteref">${b.note}</a></sup>`;
      const k = b.ink; let t = esc(b.t).replace(/\n/g, '<br>'); if (k.pos) t = k.pos === 'super' ? `<sup>${t}</sup>` : `<sub>${t}</sub>`; if (k.s) t = `<s>${t}</s>`; if (k.u === true) t = `<u>${t}</u>`; if (k.i) t = `<i>${t}</i>`; if (k.b) t = `<b>${t}</b>`; const s = look(k); if (s) t = `<span style="${esc(s)}">${t}</span>`; if (k.link) t = `<a href="${esc(k.link)}">${t}</a>`; return t;
    };
    for (const b of this.blocks) {
      if ('html' in b) { out.push(b.html); blank = 0; continue; }
      if ('hr' in b) { if (out.length && !/^<hr/.test(out[out.length - 1])) out.push(b.hr === 'page' ? '<hr class="pb">' : '<hr>'); blank = 0; continue; }
      if ('small' in b) { const h = `<div class="edge">${b.small.draw(o)}</div>`; if (b.at === 'top') out.unshift(h); else out.push(h); continue; }
      if ('rows' in b) { const sum = b.widths?.reduce((a, c) => a + c, 0) || 0; out.push(`<table${b.lines ? ' border="1"' : ''}${sum ? ` style="width:${o.em(sum)}"` : ''}>${sum && b.widths!.length < 200 ? `<colgroup>${b.widths!.map(w => `<col style="width:${n2(w / sum * 100)}%">`).join('')}</colgroup>` : ''}<tbody>${b.rows.map(r => `<tr>${r.map(c => { const s = [c.back ? `background:${c.back}` : '', c.mid ? 'vertical-align:middle' : ''].filter(Boolean).join(';'); return `<td${c.span && c.span > 1 ? ` colspan="${c.span}"` : ''}${c.down && c.down > 1 ? ` rowspan="${c.down}"` : ''}${s ? ` style="${esc(s)}"` : ''}>${c.flow.draw(o)}</td>`; }).join('')}</tr>`).join('')}</tbody></table>`); blank = 0; continue; }
      const p = b.p, s: string[] = [], has = b.bits.some(x => !('t' in x) || x.t.trim()); if (!has && !p.mark && !p.rule) { if (++blank > 3) continue; } else blank = 0;
      let hang = 0; if (p.mark !== undefined && p.mark !== '') hang = Math.max(-(p.first ?? 0), 0) || Math.max(o.size || 12, 10) * 1.5;
      const left = p.mark ? Math.max(p.left ?? 0, hang) : p.left ?? 0; if (left > 1 || left < -1) s.push(`margin-left:${o.em(Math.max(0, left))}`); if ((p.right ?? 0) > 1) s.push(`margin-right:${o.em(Math.min(p.right!, 200))}`);
      if (p.mark) s.push(`text-indent:-${o.em(hang)}`); else if (p.first && Math.abs(p.first) > 1) s.push(`text-indent:${o.em(Math.max(p.first, -Math.max(0, left)))}`);
      if (p.align && p.align !== 'left') s.push(`text-align:${p.align}`); if ((p.before ?? 0) > .5) s.push(`margin-top:${o.em(Math.min(p.before!, 120))}`); if ((p.after ?? 0) > .5) s.push(`margin-bottom:${o.em(Math.min(p.after!, 120))}`); if (p.line && Math.abs(p.line - 1) > .12) s.push(`line-height:${n2(clamp(p.line, .9, 3) * 1.42)}`);
      if (p.tab && p.tab > 4) s.push(`tab-size:${o.em(p.tab)}`); if (p.back) s.push(`background:${p.back}`); if (p.rule) s.push(`border-${p.rule}:1px solid rgb(128 128 128/.5)`);
      const t = p.h && has ? `h${clamp(p.h, 1, 6)}` : 'p', right = b.bits.findIndex(x => 'push' in x), body = right < 0 ? b.bits.map(run).join('') : `<span class="end">${b.bits.slice(right).map(run).join('')}</span>${b.bits.slice(0, right).map(run).join('')}`;
      out.push(`<${t}${p.rtl ? ' dir="rtl"' : ''}${s.length ? ` style="${esc(s.join(';'))}"` : ''}>${p.mark ? `<span class="mk" style="min-width:${o.em(hang)}">${esc(p.mark)}</span>` : ''}${has ? body : body + '<br>'}</${t}>`);
    }
    return out.join('\n');
  }
  /** width: the measure of the page in points, or in characters when mono. */
  view(o: { width?: number; mono?: boolean; facts?: Opened['facts'] } = {}): Opened {
    this.close(); while (this.blocks.length > 1) { const l = this.blocks[this.blocks.length - 1]; if ('bits' in l && !l.bits.some(x => !('t' in x) || x.t.trim()) || 'hr' in l && l.hr === 'page') this.blocks.pop(); else break; }
    const sz = new Map<number, number>(), fo = new Map<string, number>(); this.weigh(sz, fo); for (const f of this.notes.list) f.close(); const top = <T>(m: Map<T, number>, d: T) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? d, size = top(sz, 0), mono = !!o.mono, font = mono ? 'mono' : top(fo, '') || 'serif', base = size || 12;
    const em = mono ? (v: number) => `${n2(v / 6)}ch` : (v: number) => `${n2(v / base)}em`, ctx = { size, font, mono, em }; let html = this.draw(ctx); if (!html.trim()) throw new Error('nothing to read');
    if (this.notes.list.length) html += `<section class="footnotes"><ol>${this.notes.list.map((f, i) => `<li id="fn-${i + 1}">${f.draw(ctx)}</li>`).join('')}</ol></section>`;
    const boxes = mono && /[\u2500-\u259f]/.test(html), w = mono ? clamp(o.width ?? 80, 40, 132) + 1 : o.width ? clamp(o.width / base, 26, 46) : 38;
    const css = `.doc{max-width:${mono ? `${w}ch` : `${n2(w)}em`};font-family:${family(font)};${mono ? `font-size:14.5px;line-height:${boxes ? 1.2 : 1.5};font-variant-ligatures:none;hyphens:none;text-wrap:wrap;` : 'line-height:1.5;'}}
.doc p,.doc h1,.doc h2,.doc h3,.doc h4,.doc h5,.doc h6{margin:0;white-space:pre-wrap;tab-size:${mono ? 8 : em(36)}}
.doc h1,.doc h2,.doc h3,.doc h4,.doc h5,.doc h6{font:inherit;letter-spacing:inherit;text-wrap:wrap}.doc h1 b,.doc h2 b,.doc h3 b{letter-spacing:-.01em}
.doc .end{float:right;padding-left:1em}.doc .mk{display:inline-block;text-indent:0;white-space:pre}.doc .mk::after{content:"\\00a0"}.doc td p{margin:0}
.doc .edge{font-size:.84em;color:#808086;margin:0 0 2.2em}.doc>.edge:last-child,.doc>.edge:nth-last-child(2):not(:first-child){margin:2.2em 0 0}
.doc hr.pb{border:0;height:0;border-top:1px dashed rgb(128 128 128/.45);background:none;margin:2em 0}.doc .footnotes li>p{display:inline}`;
    return { view: { kind: 'doc', html, css, ...(Object.keys(this.images).length ? { images: this.images } : {}) }, facts: o.facts };
  }
}
