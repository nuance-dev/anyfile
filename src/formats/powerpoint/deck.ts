import { esc, inflate, type Xml } from '../../core/bytes.ts';
import type { Bytes, Page } from '../../core/types.ts';
import { chart } from './chart.ts';
import { color, rgb, WHITE, type Color, type Scheme } from './color.ts';
import { eot, Fonts } from './fonts.ts';
import { geometry, loadShapes, n2, reverse, toD, trimEnd, type Seg } from './geom.ts';
import { base64, openPack, sniffImage, type Pack } from './pack.ts';
import { arrow, blip, effects, fill, fillNode, relOf, Sheet, stroke, type Paint, type Pic, type Scope, type Theme } from './paint.ts';
import { table } from './table.ts';
import { placeText, typeface, type Env, type TextStyle } from './text.ts';

const E = 12700, OFFICE = { dk1: '000000', lt1: 'ffffff', dk2: '44546a', lt2: 'e7e6e6', accent1: '4472c4', accent2: 'ed7d31', accent3: 'a5a5a5', accent4: 'ffc000', accent5: '5b9bd5', accent6: '70ad47', hlink: '0563c1', folHlink: '954f72' };
const MAP = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
const yes = (v?: string) => v === '1' || v === 'true';

/** A slide, layout or master, with what it inherits from. */
interface Leaf { part: string; x: Xml; up: Leaf | null; sc: Scope; kind: 'slide' | 'layout' | 'master' }
interface Frame { x: number; y: number; w: number; h: number; rot: number; fh: boolean; fv: boolean }
/** How a group stretches what is inside it. */
interface Fit { sx: number; sy: number; dx: number; dy: number; mirror: boolean; fill?: () => Promise<Paint | null> }

export class Deck {
  pack: Pack; pres: Xml | null = null; main = ''; size: [number, number] = [960, 540]; parts: string[] = []; hidden = 0; layouts = false; fonts = new Fonts(); private themes = new Map<string, Promise<Theme>>(); private leaves = new Map<string, Promise<Leaf>>(); private pics = new Map<string, Promise<Pic | null>>(); private styles = new Map<string, Xml>(); private order: string[] = [];
  constructor(b: Bytes) { this.pack = openPack(b); }

  async start() {
    const p = this.pack, root = await p.rels(''), doc = [...root.values()].find(r => r.type === 'officeDocument')?.to; await loadShapes();
    if (doc && p.has(doc)) this.main = doc; else if (p.has('ppt/presentation.xml')) this.main = 'ppt/presentation.xml';
    if (this.main) {
      const x = await p.xml(this.main), rels = await p.rels(this.main); this.pres = x.one('presentation') ?? null;
      if (this.pres) {
        const z = this.pres.one('sldSz')?.attr; if (z && +z.cx > 0 && +z.cy > 0) this.size = [+z.cx / E, +z.cy / E];
        for (const s of this.pres.one('sldIdLst')?.of('sldId') ?? []) { const r = rels.get(relOf(s, 'id') ?? ''); if (r && p.has(r.to)) this.parts.push(r.to); }
        const ts = [...rels.values()].find(r => r.type === 'tableStyles')?.to; if (ts && p.has(ts)) for (const s of (await p.xml(ts)).all('tblStyle')) this.styles.set(s.attr.styleId, s);
        for (const f of (this.pres.one('embeddedFontLst')?.of('embeddedFont') ?? []).slice(0, 40)) for (const k of ['regular', 'bold', 'italic', 'boldItalic']) { const r = rels.get(relOf(f.one(k), 'id') ?? ''); if (!r || !p.has(r.to)) continue; try { const t = eot(await p.bytes(r.to)); if (t) this.fonts.add(f.one('font')?.attr.typeface ?? '', /bold/i.test(k), /italic/i.test(k), t, `data:font/ttf;base64,${base64(t)}`); } catch { /* the machine's own fonts will do */ } }
      } else if (x.one('sld')) this.parts = [this.main];   // a single slide saved on its own
    }
    this.order = [...this.parts]; if (!this.parts.length) { // templates and themes without slides: what they offer is their layouts
      this.layouts = true; const masters = p.list().filter(n => /slideMasters\/[^/]+\.xml$/.test(n)).sort(); for (const m of masters) { const rels = await p.rels(m), ids = (await p.xml(m)).nodes[0]?.one('sldLayoutIdLst')?.of('sldLayoutId') ?? []; for (const i of ids) { const r = rels.get(relOf(i, 'id') ?? ''); if (r && p.has(r.to)) this.parts.push(r.to); } }
      if (!this.parts.length) this.parts = masters; if (!this.pres) { const z = (await Promise.all(p.list().filter(n => /themeManager|presentation/i.test(n) && /\.xml$/.test(n)).map(n => p.xml(n).catch(() => null)))).map(x => x?.find('sldSz')).find(Boolean); if (z) this.size = [+z.attr.cx / E, +z.attr.cy / E]; else this.size = await this.guessSize(masters[0]); }
    }
    if (!this.parts.length) throw new Error('There are no slides in this file.'); if (!(this.size[0] > 1 && this.size[1] > 1 && this.size[0] < 1e4 && this.size[1] < 1e4)) this.size = [960, 540];
  }
  /** Themes do not say how big their slides are; the title of the master sits in the middle of them. */
  private async guessSize(m?: string): Promise<[number, number]> { if (!m) return [960, 540]; for (const o of (await this.pack.xml(m)).all('xfrm')) { const a = +(o.one('off')?.attr.x ?? 0), w = +(o.one('ext')?.attr.cx ?? 0), W = a * 2 + w; if (a > 0 && w > 5e6) return W > 10.5e6 ? [960, 540] : [720, 540]; } return [960, 540]; }

  private async theme(part: string): Promise<Theme> {
    let t = this.themes.get(part); if (!t) this.themes.set(part, t = (async () => {
      const slots: Record<string, Color> = {}; for (const k in OFFICE) slots[k] = rgb(OFFICE[k as keyof typeof OFFICE]); const th: Theme = { slots, fonts: { mj: { latin: 'Calibri', ea: '', cs: '' }, mn: { latin: 'Calibri', ea: '', cs: '' } }, fills: [], lines: [], effects: [], bgs: [], pics: null };
      if (!part || !this.pack.has(part)) return th; const x = await this.pack.xml(part), e = x.one('theme')?.one('themeElements') ?? x.nodes[0]; if (!e) return th;
      for (const c of e.one('clrScheme')?.nodes ?? []) { const v = color(c, { slots: {}, map: {} }); if (v) slots[c.tag.slice(c.tag.indexOf(':') + 1)] = v; }
      const f = e.one('fontScheme'); for (const [k, n] of [['mj', 'majorFont'], ['mn', 'minorFont']]) { const g = f?.one(n); if (g) th.fonts[k] = { latin: g.one('latin')?.attr.typeface || 'Calibri', ea: g.one('ea')?.attr.typeface ?? '', cs: g.one('cs')?.attr.typeface ?? '' }; }
      const m = e.one('fmtScheme'); th.fills = m?.one('fillStyleLst')?.nodes ?? []; th.lines = m?.one('lnStyleLst')?.nodes ?? []; th.effects = m?.one('effectStyleLst')?.nodes ?? []; th.bgs = m?.one('bgFillStyleLst')?.nodes ?? []; th.pics = { part, rels: await this.pack.rels(part), scheme: { slots, map: MAP }, theme: th }; return th;
    })()); return t;
  }
  private leaf(part: string, kind: Leaf['kind']): Promise<Leaf> {
    let l = this.leaves.get(part); if (!l) this.leaves.set(part, l = (async (): Promise<Leaf> => {
      const doc = await this.pack.xml(part), x = doc.nodes.find(n => /:?(sld|sldLayout|sldMaster)$/.test(n.tag)) ?? doc.nodes[0]; if (!x) throw new Error('This slide is empty.'); const rels = await this.pack.rels(part), by = (t: string) => [...rels.values()].find(r => r.type === t && !r.out)?.to ?? '';
      let up: Leaf | null = null; if (kind === 'slide') { const p = by('slideLayout'); if (p && this.pack.has(p)) up = await this.leaf(p, 'layout'); } else if (kind === 'layout') { const p = by('slideMaster') || this.pack.list().find(n => /slideMasters\/[^/]+\.xml$/.test(n)) || ''; if (p && this.pack.has(p)) up = await this.leaf(p, 'master'); }
      let theme = up?.sc.theme ?? null; if (kind === 'master' || !theme) theme = await this.theme(by('theme') || this.pack.list().find(n => /theme\/theme1?\.xml$/.test(n)) || ''); const over = by('themeOverride'); if (over && this.pack.has(over)) { const o = (await this.pack.xml(over)).nodes[0], slots = { ...theme.slots }; for (const c of o?.one('clrScheme')?.nodes ?? []) { const v = color(c, { slots: {}, map: {} }); if (v) slots[c.tag.slice(c.tag.indexOf(':') + 1)] = v; } theme = { ...theme, slots }; }
      let map: Record<string, string> = up?.sc.scheme.map ?? MAP; const own = kind === 'master' ? x.one('clrMap') : x.one('clrMapOvr')?.one('overrideClrMapping'); if (own) map = own.attr; return { part, x, up, kind, sc: { part, rels, theme, scheme: { slots: theme.slots, map } as Scheme } };
    })()); return l;
  }

  picture = (path: string): Promise<Pic | null> => { let p = this.pics.get(path); if (!p) this.pics.set(path, p = this.load(path).catch(() => null)); return p; };
  private async load(path: string): Promise<Pic | null> {
    if (!this.pack.has(path)) return null; let b = await this.pack.bytes(path); if (b[0] === 0x1f && b[1] === 0x8b) b = await inflate(b, 'gzip', 200e6); if (b.length < 8) return null; const uri = (t: string, d: Uint8Array, w: number, h: number): Pic => ({ uri: `data:${t};base64,${base64(d)}`, w, h }), k = sniffImage(b); if (k) return uri(k.type, b, k.w, k.h);
    const le = (b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24) >>> 0, svg = (p: Page) => { if (!p.svg) return null; const s = /<svg[^>]*\sxmlns=/.test(p.svg) ? p.svg : p.svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'); return uri('image/svg+xml', new TextEncoder().encode(s.replace(/^<svg/, /<svg[^>]*preserveAspectRatio/.test(s) ? '<svg' : '<svg preserveAspectRatio="none"')), p.w * 4 / 3, p.h * 4 / 3); };
    if (le === 0x9ac6cdd7 || le === 0x00090001 || le === 0x00090002) return svg(await (await import('../vector-legacy/wmf.ts')).wmf(b)); if (le === 1) return svg(await (await import('../vector-legacy/emf.ts')).emf(b));
    if (le === 0x002a4949 || le === 0x2a004d4d || (le & 0xffffff) === 0xbc4949) { const v = (le & 0xffffff) === 0xbc4949 ? (await (await import('../image-modern/jxr.ts')).jxr(b)).view : (await import('../image-film/tiff.ts')).openTiff(b, true).view; if (v.kind !== 'image') return null; if (v.blob) return uri(v.blob.type, new Uint8Array(v.blob.data), v.w, v.h); if (!v.rgba) return null; const { png } = await import('../image-legacy/png.ts'); return uri('image/png', await png({ w: v.w, h: v.h, rgba: new Uint8Array(v.rgba.buffer, v.rgba.byteOffset, v.rgba.byteLength) }), v.w, v.h); } return null;
  }

  async page(i: number): Promise<Page> {
    const part = this.parts[i]; if (!part) throw new Error('There is no such slide.'); const l = await this.leaf(part, /slideMasters\//.test(part) ? 'master' : this.layouts && /slideLayouts\//.test(part) ? 'layout' : 'slide'), sh = new Sheet(this.picture), [w, h] = this.size, d = new Draw(this, sh, i), out = [await d.background(l)];
    const shows = l.x.attr.showMasterSp !== '0' && l.x.attr.showMasterSp !== 'false'; if (l.kind === 'slide' && shows && l.up) { const m = l.up.x.attr.showMasterSp; if (m !== '0' && m !== 'false' && l.up.up) out.push(await d.tree(l.up.up, true)); out.push(await d.tree(l.up, true)); } else if (l.kind === 'layout' && shows && l.up) out.push(await d.tree(l.up, true)); out.push(await d.tree(l, false));
    const css = [...sh.rules].join(''); return { w, h, name: l.x.one('cSld')?.attr.name || undefined, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n2(w)} ${n2(h)}" width="${n2(w)}" height="${n2(h)}">${css ? `<style>${css}</style>` : ''}${sh.defs.length ? `<defs>${sh.defs.join('')}</defs>` : ''}${out.join('')}</svg>` };
  }
  jump(id: string, action: string, sc: Scope, n: number): string {
    const r = sc.rels.get(id); if (r?.out) return /^(https?|mailto):/i.test(r.to) ? r.to : ''; if (/hlinksldjump/.test(action) && r) { const i = this.order.indexOf(r.to); return i >= 0 ? `#page=${i + 1}` : ''; } const m = /hlinkshowjump\?jump=(\w+)/.exec(action)?.[1], k = m === 'nextslide' ? n + 1 : m === 'previousslide' ? n - 1 : m === 'firstslide' ? 1 : m === 'lastslide' ? this.parts.length : 0; return k > 0 && k <= this.parts.length ? `#page=${k}` : '';
  }
  style(id: string) { return this.styles.get(id); } get tables() { return this.styles; }
  /** Words the speaker wrote below the slides, as [slide number, paragraphs]. */
  async notes(): Promise<[number, string, string[]][]> {
    const out: [number, string, string[]][] = []; if (this.layouts) return out; for (let i = 0; i < Math.min(this.parts.length, 1000); i++) try {
      const r = [...(await this.pack.rels(this.parts[i])).values()].find(q => q.type === 'notesSlide'); if (!r || !this.pack.has(r.to)) continue; const say: string[] = []; for (const s of (await this.pack.xml(r.to)).all('sp')) if (s.find('ph')?.attr.type === 'body') for (const p of s.one('txBody')?.of('p') ?? []) say.push(p.nodes.map(n => n.is('br') ? '\n' : n.is('r') || n.is('fld') ? n.one('t')?.text ?? '' : '').join('')); if (!say.some(t => t.trim())) continue;
      const title = (await this.pack.xml(this.parts[i])).all('sp').find(s => /^(title|ctrTitle)$/.test(s.find('ph')?.attr.type ?? '')); out.push([i + 1, title?.one('txBody')?.of('p').map(p => p.all('t').map(t => t.text).join('')).join(' ').trim() ?? '', say]);
    } catch { /* a damaged note is no reason to lose the slides */ } return out;
  }
}

const KIN: Record<string, string> = { ctrTitle: 'title', subTitle: 'body', obj: 'body', tbl: 'body', chart: 'body', dgm: 'body', media: 'body', clipArt: 'body', pic: 'body' };
class Draw {
  deck: Deck; sh: Sheet; n: number; private count = 0;
  constructor(deck: Deck, sh: Sheet, n: number) { this.deck = deck; this.sh = sh; this.n = n; }
  env(sc: Scope): Env { return { sc, sh: this.sh, fonts: this.deck.fonts, page: { n: this.n + 1 + (+(this.deck.pres?.attr.firstSlideNum ?? 1) || 1) - 1, of: this.deck.parts.length }, jump: (id, a, s) => this.deck.jump(id, a, s, this.n + 1) }; }

  async background(l: Leaf): Promise<string> {
    const [w, h] = this.deck.size, box = { w, h }; for (let k: Leaf | null = l; k; k = k.up) {
      const bg = k.x.one('cSld')?.one('bg'); if (!bg) continue; const pr = bg.one('bgPr'), ref = bg.one('bgRef'); let p: Paint | null = null; const sc = { ...k.sc, scheme: l.sc.scheme };
      if (pr) p = await fill(fillNode(pr), sc, this.sh, box); else if (ref) { const i = +ref.attr.idx || 0, ph = color(ref, sc.scheme) ?? WHITE, f = i > 1000 ? k.sc.theme.bgs[i - 1001] : k.sc.theme.fills[i - 1]; p = f ? await fill(f, { ...(k.sc.theme.pics ?? sc), scheme: sc.scheme }, this.sh, box, ph) : null; } if (p?.pic) return `<rect width="${n2(w)}" height="${n2(h)}" fill="#fff"/>${p.pic}`; if (p) return `<rect width="${n2(w)}" height="${n2(h)}" fill="${p.css}"${p.a < 1 ? ` fill-opacity="${n2(p.a)}"` : ''}/>`; break;
    } return `<rect width="${n2(w)}" height="${n2(h)}" fill="#fff"/>`;
  }
  async tree(l: Leaf, under: boolean): Promise<string> {
    const t = l.x.one('cSld')?.one('spTree'), f: Fit = { sx: 1, sy: 1, dx: 0, dy: 0, mirror: false }; if (!t) return ''; let s = await this.kids(t, l, f, under, 0);
    for (const c of (l.x.one('cSld')?.one('controls')?.of('control') ?? []).slice(0, 200)) { const pic = c.one('pic'); if (pic) s += await this.shape(pic, l, f, true); else { const o = await this.vml(c.attr.spid, l); if (o && o.w > 0 && o.h > 0) s += `<image href="${o.uri}" x="${n2(o.x)}" y="${n2(o.y)}" width="${n2(o.w)}" height="${n2(o.h)}" preserveAspectRatio="none"/>`; } } return s;
  }
  /** Pictures of embedded objects that PowerPoint 2007 kept in a drawing of the older kind. */
  private async vml(spid: string | undefined, l: Leaf): Promise<{ uri: string; x: number; y: number; w: number; h: number } | null> {
    const to = [...l.sc.rels.values()].find(r => r.type === 'vmlDrawing')?.to, id = spid && (/^\d+$/.test(spid) ? `_x0000_s${spid}` : spid); if (!to || !id || !this.deck.pack.has(to)) return null; const s = (await this.deck.pack.xml(to)).all('shape').find(q => q.attr.id === id || q.attr['o:spid'] === id), im = s?.one('imagedata'), r = im && (await this.deck.pack.rels(to)).get(im.attr['o:relid'] ?? im.attr['r:id'] ?? ''); if (!r) return null; const p = await this.deck.picture(r.to); if (!p) return null;
    const g = (k: string) => { const m = new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*(-?[\\d.]+)(pt|in|px)?`).exec(s!.attr.style ?? ''); return m ? +m[1] * (m[2] === 'in' ? 72 : m[2] === 'px' ? .75 : 1) : 0; }; return { uri: p.uri, x: g('left'), y: g('top'), w: g('width'), h: g('height') };
  }
  private async kids(t: Xml, l: Leaf, f: Fit, under: boolean, d: number): Promise<string> {
    if (d > 40) return ''; const out: string[] = []; for (const n of t.nodes) { const k = n.tag.slice(n.tag.indexOf(':') + 1); if (!/^(sp|pic|cxnSp|grpSp|graphicFrame)$/.test(k)) continue; if (++this.count > 20000) break; const c = n.nodes.find(q => /:nv\w*Pr$/.test(q.tag))?.one('cNvPr'); if (yes(c?.attr.hidden)) continue; if (under && n.nodes.find(q => /:nv\w*Pr$/.test(q.tag))?.one('nvPr')?.one('ph')) continue;
      let s = ''; try { s = k === 'grpSp' ? await this.group(n, l, f, under, d) : k === 'graphicFrame' ? await this.frame(n, l, f) : await this.shape(n, l, f, k === 'pic'); } catch (e) { this.sh.missing.add(String((e as Error).message)); }
      const hl = c?.one('hlinkClick'), to = hl && s ? this.deck.jump(relOf(hl, 'id') ?? '', hl.attr.action ?? '', l.sc, this.n + 1) : ''; out.push(to && !s.includes('<a ') ? `<a href="${esc(to)}">${s}</a>` : s); } return out.join('');
  }
  private place(x: Xml | undefined, f: Fit): Frame | null {
    const o = x?.one('off')?.attr, e = x?.one('ext')?.attr; if (!x || !e) return null; const rot = (+(x.attr.rot ?? 0) || 0) / 60000, lie = Math.abs(((rot % 180) + 180) % 180 - 90) < 45, sx = lie ? f.sy : f.sx, sy = lie ? f.sx : f.sy; let w = Math.max(0, +e.cx || 0) / E, h = Math.max(0, +e.cy || 0) / E; const cx = ((+(o?.x ?? 0) || 0) / E + w / 2) * f.sx + f.dx, cy = ((+(o?.y ?? 0) || 0) / E + h / 2) * f.sy + f.dy; w *= sx; h *= sy; return { x: cx - w / 2, y: cy - h / 2, w, h, rot, fh: yes(x.attr.flipH), fv: yes(x.attr.flipV) };
  }
  private move(r: Frame) { const flip = r.fh || r.fv; return `translate(${n2(r.x)} ${n2(r.y)})${r.rot ? ` rotate(${n2(r.rot)} ${n2(r.w / 2)} ${n2(r.h / 2)})` : ''}${flip ? ` translate(${r.fh ? n2(r.w) : 0} ${r.fv ? n2(r.h) : 0}) scale(${r.fh ? -1 : 1} ${r.fv ? -1 : 1})` : ''}`; }

  private async group(n: Xml, l: Leaf, f: Fit, under: boolean, d: number): Promise<string> {
    const pr = n.one('grpSpPr'), x = pr?.one('xfrm'), r = this.place(x, f); if (!r) return this.kids(n, l, f, under, d + 1);
    const co = x!.one('chOff')?.attr ?? x!.one('off')?.attr, ce = x!.one('chExt')?.attr ?? x!.one('ext')!.attr, cw = (+(ce?.cx ?? 0) || 0) / E, ch = (+(ce?.cy ?? 0) || 0) / E, sx = cw ? r.w / cw : 1, sy = ch ? r.h / ch : 1, own = fillNode(pr), inner: Fit = { sx, sy, dx: -(+(co?.x ?? 0) || 0) / E * sx, dy: -(+(co?.y ?? 0) || 0) / E * sy, mirror: f.mirror !== (r.fh !== r.fv), fill: own && !own.is('grpFill') ? () => fill(own, l.sc, this.sh, r) : f.fill };
    const s = await this.kids(n, l, inner, under, d + 1); if (!s) return ''; const fx = effects(pr?.one('effectLst'), l.sc, this.sh, r, { rot: r.rot, fh: r.fh, fv: r.fv }); return `<g transform="${this.move(r)}"${fx.filter}>${s}</g>`;
  }

  /** The placeholders a shape takes after, nearest first. */
  private kin(n: Xml, l: Leaf): { list: Xml[]; type: string } | null {
    const ph = (s: Xml) => s.nodes.find(q => /:nv\w*Pr$/.test(q.tag))?.one('nvPr')?.one('ph'), me = ph(n); if (!me) return null; let type = me.attr.type ?? 'obj'; const idx = me.attr.idx, list: Xml[] = []; let up = l.up;
    const all = (k: Leaf) => k.x.one('cSld')?.one('spTree')?.all('sp').concat(k.x.one('cSld')?.one('spTree')?.all('pic') ?? []).filter(ph) ?? [], t = (s: Xml) => ph(s)!.attr.type ?? 'obj';
    if (l.kind === 'slide' && up) {
      // A missing p:ph/@idx denotes zero. Match it before falling back to the first shape of this type.
      const a = all(up), same = (s: Xml) => (ph(s)!.attr.idx ?? '0') === (idx ?? '0');
      const hit = a.find(s => same(s) && (KIN[t(s)] ?? t(s)) === (KIN[type] ?? type))
        ?? (idx !== undefined ? a.find(same) : undefined) ?? a.find(s => t(s) === type)
        ?? a.find(s => (KIN[t(s)] ?? t(s)) === (KIN[type] ?? type) && KIN[type] !== 'body');
      if (hit) { list.push(hit); if (!me.attr.type) type = t(hit); } up = up.up;
    }
    if (up) { const want = KIN[type] ?? type, hit = all(up).find(s => (KIN[t(s)] ?? t(s)) === want); if (hit) list.push(hit); } return { list, type };
  }
  private textStyle(l: Leaf, kin: { list: Xml[]; type: string } | null): TextStyle {
    let m: Leaf | null = l; while (m && m.kind !== 'master') m = m.up; const tx = m?.x.one('txStyles'), t = kin ? KIN[kin.type] ?? kin.type : '', def = this.deck.pres?.one('defaultTextStyle');
    return { lists: [...(kin?.list.map(s => s.one('txBody')?.one('lstStyle')) ?? []), t === 'title' ? tx?.one('titleStyle') : t === 'body' ? tx?.one('bodyStyle') : kin ? tx?.one('otherStyle') : undefined, def ?? tx?.one('otherStyle')], body: kin?.list.map(s => s.one('txBody')?.one('bodyPr')) ?? [] };
  }

  private async shape(n: Xml, l: Leaf, f: Fit, pic: boolean): Promise<string> {
    const { sc } = l, sh = this.sh, pr = n.one('spPr'), kin = this.kin(n, l), prs = [pr, ...(kin?.list.map(s => s.one('spPr')) ?? [])], from = <T>(g: (x: Xml) => T | undefined) => { for (const p of prs) { const v = p && g(p); if (v) return v; } return undefined; };
    const r = this.place(from(p => p.one('xfrm')), f); if (!r) return ''; const st = n.one('style'), ref = (k: string) => { const q = st?.one(k); return q ? { i: +(q.attr.idx ?? 0) || 0, c: color(q, sc.scheme) ?? undefined } : null; }, box = { w: r.w, h: r.h, rot: r.rot };
    const g = geometry(from(p => p.one('custGeom') ?? p.one('prstGeom')) ?? (n.is('cxnSp') ? 'line' : 'rect'), r.w * E, r.h * E, 1 / E);
    let p: Paint | null = null; const fr = ref('fillRef'), own = fillNode(pr) ?? (fr?.i ? undefined : from(fillNode)); if (pic) { const b = n.one('blipFill'); p = b ? await blip(b, sc, sh, box) : null;  }
    let under: Paint | null = null; const flat = own ? await fill(own, sc, sh, box, undefined, f.fill) : fr && fr.i ? await fill(fr.i > 1000 ? sc.theme.bgs[fr.i - 1001] : sc.theme.fills[fr.i - 1], { ...(sc.theme.pics ?? sc), scheme: sc.scheme }, sh, box, fr.c) : null; if (pic) under = flat; else p = flat;
    const lr = ref('lnRef'), ln = await stroke(pr?.one('ln') ?? (lr?.i ? undefined : from(q => q.one('ln'))), lr && lr.i ? sc.theme.lines[lr.i - 1] : undefined, sc, sh, box, lr?.c);
    const er = ref('effectRef'), fx = effects(pr?.one('effectLst') ?? (er?.i ? undefined : from(q => q.one('effectLst'))) ?? (er && er.i ? sc.theme.effects[er.i - 1]?.one('effectLst') : undefined), sc, sh, box, r, er?.c);
    let body = this.draw(g.paths, under, null, box); body += this.draw(g.paths, p, ln, box); const tx = n.one('txBody'); const out: string[] = []; let words = '';
    if (tx && tx.of('p').some(q => q.nodes.some(k => !/:(pPr|endParaRPr)$/.test(k.tag)))) {
      const s = this.textStyle(l, kin), fo = st?.one('fontRef'); if (fo) { s.ink = color(fo, sc.scheme); if (fo.attr.idx && fo.attr.idx !== 'none' && !kin) s.font = typeface(fo.attr.idx === 'major' ? '+mj-lt' : '+mn-lt', sc); }
      let [a, b, c, d] = g.rect; const tf = n.one('txXfrm'), q = tf && this.place(tf, f); if (q) { out.push(`<g transform="${this.move({ ...q, rot: r.rot + q.rot, fh: false, fv: false })}">${(await placeText(tx, s, this.env(sc), 0, 0, q.w, q.h)).svg}</g>`); } else { if (r.fh) [a, c] = [r.w - c, r.w - a]; if (r.fv) [b, d] = [r.h - d, r.h - b];
      words = (await placeText(tx, s, this.env(sc), a, b, c - a, d - b)).svg; if (words && (r.fv || f.mirror)) words = `<g transform="translate(${n2(r.w / 2)} ${n2(r.h / 2)}) ${r.fv ? 'rotate(180)' : ''}${f.mirror ? ' scale(-1 1)' : ''} translate(${n2(-r.w / 2)} ${n2(-r.h / 2)})">${words}</g>`; }
    }
    if (!body && !words) return out.join(''); const still = `translate(${n2(r.x)} ${n2(r.y)})${r.rot ? ` rotate(${n2(r.rot)} ${n2(r.w / 2)} ${n2(r.h / 2)})` : ''}`;
    if (body) { if (fx.reflect) body += fx.reflect(body); out.unshift(`<g transform="${this.move(r)}"${fx.filter}>${body}</g>`); } if (words) out.push(`<g transform="${still}"${body ? '' : fx.filter}>${words}</g>`); return out.join('');
  }
  private draw(paths: { segs: Seg[]; fill: string; stroke: boolean }[], p: Paint | null, ln: Awaited<ReturnType<typeof stroke>>, box: { w: number; h: number }): string {
    const out: string[] = [], sh = this.sh; if (p?.pic) { const d = paths.filter(q => q.fill !== 'none').map(q => toD(q.segs)).join(''); if (d) out.push(`<g clip-path="url(#${sh.def(id => `<clipPath id="${id}"><path d="${d}"/></clipPath>`)})">${p.pic}</g>`); }
    for (const q of paths) {
      if (!q.segs.length) continue; const d = toD(q.segs), paint = p && !p.pic && p.css !== 'none' && q.fill !== 'none', veil = ({ darken: ['#000', .4], darkenLess: ['#000', .2], lighten: ['#fff', .4], lightenLess: ['#fff', .2] } as Record<string, [string, number]>)[q.fill], op = p && p.a < 1 ? ` fill-opacity="${n2(p.a)}"` : '';
      if (!ln || !q.stroke) { if (paint) out.push(`<path d="${d}" fill="${p!.css}"${op} fill-rule="evenodd"/>`); if (veil && (paint || p?.pic)) out.push(`<path d="${d}" fill="${veil[0]}" fill-opacity="${veil[1]}"/>`); continue; }
      if (veil && paint) { out.push(`<path d="${d}" fill="${p!.css}"${op}/><path d="${d}" fill="${veil[0]}" fill-opacity="${veil[1]}"${ln.attr}/>`); continue; }
      let segs = q.segs, tips = ''; if ((ln.head || ln.tail) && segs.at(-1)?.[0] !== 'Z') { segs = segs.map(s => [...s] as Seg); if (ln.tail) { const a = arrow(ln.tail, ln.w, ln.css, ln.a), e = trimEnd(segs, a.back); if (e) tips += a.draw(e.x, e.y, e.a); } if (ln.head) { const a = arrow(ln.head, ln.w, ln.css, ln.a), back = reverse(segs); if (back !== segs) { const e = trimEnd(back, a.back); if (e) tips += a.draw(e.x, e.y, e.a); segs = reverse(back); } } }
      const line = tips ? toD(segs) : d, dbl = ln.cmpd && ln.cmpd !== 'sng' && ln.w > 1.5; let mask = ''; if (dbl) { const m = ln.w; mask = ` mask="url(#${sh.def(id => `<mask id="${id}" maskUnits="userSpaceOnUse" x="${n2(-m)}" y="${n2(-m)}" width="${n2(box.w + m * 2)}" height="${n2(box.h + m * 2)}"><rect x="${n2(-m)}" y="${n2(-m)}" width="${n2(box.w + m * 2)}" height="${n2(box.h + m * 2)}" fill="#fff"/><path d="${line}" fill="none" stroke="#000" stroke-width="${n2(m * (ln.cmpd === 'tri' ? .4 : .34))}"/>${ln.cmpd === 'tri' ? `<path d="${line}" fill="none" stroke="#fff" stroke-width="${n2(m * .16)}"/>` : ''}</mask>`)})"`; }
      if (paint && (tips || dbl)) out.push(`<path d="${d}" fill="${p!.css}"${op} fill-rule="evenodd"/>`); out.push(`<path d="${line}" fill="${paint && !tips && !dbl ? p!.css : 'none'}"${paint && !tips && !dbl ? `${op} fill-rule="evenodd"` : ''}${ln.attr}${mask}/>${tips}`);
    } return out.join('');
  }

  private async frame(n: Xml, l: Leaf, f: Fit): Promise<string> {
    const kin = this.kin(n, l), r = this.place(n.one('xfrm') ?? kin?.list.map(s => s.one('spPr')?.one('xfrm')).find(Boolean), f), g = n.one('graphic')?.one('graphicData'), { sc } = l; if (!r || !g) return ''; const at = (s: string) => s ? `<g transform="${this.move(r)}">${s}</g>` : '';
    const tb = g.one('tbl'); if (tb) return at((await table(tb, this.deck.tables, this.env(sc), this.textStyle(l, null))).svg);
    const ch = g.one('chart'); if (ch) { const to = sc.rels.get(relOf(ch, 'id') ?? '')?.to; if (!to || !this.deck.pack.has(to)) return ''; const x = (await this.deck.pack.xml(to)).one('chartSpace'); if (!x) return ''; const rels = await this.deck.pack.rels(to); let s = sc.scheme; const map = x.one('clrMapOvr')?.attr; if (map && map.bg1) s = { ...s, map }; return at(await chart(x, this.env({ ...sc, part: to, rels, scheme: s }), r.w, r.h)); }
    const dg = g.one('relIds'); if (dg) return this.diagram(dg, l, r);
    const pic = g.find('pic'); if (pic) { const own = pic.one('spPr')?.one('xfrm'); if (own && +(own.one('ext')?.attr.cx ?? 0) > 0) return this.shape(pic, l, f, true); const b = pic.one('blipFill'), p = b && await blip(b, sc, this.sh, r); return p?.pic ? at(p.pic) : ''; } const ole = g.one('oleObj'), o = ole && await this.vml(ole.attr.spid, l); return o ? at(`<image href="${o.uri}" width="${n2(r.w)}" height="${n2(r.h)}" preserveAspectRatio="none"/>`) : '';
  }
  /** SmartArt: PowerPoint keeps the finished drawing next to the data. */
  private async diagram(dg: Xml, l: Leaf, r: Frame): Promise<string> {
    const { pack } = this.deck, { sc } = l, data = sc.rels.get(relOf(dg, 'dm') ?? '')?.to ?? ''; let to = ''; if (data && pack.has(data)) { const id = (await pack.xml(data)).find('dataModelExt')?.attr.relId, q = id ? sc.rels.get(id)?.to : ''; if (q && pack.has(q)) to = q; }
    if (!to) { const q = data.replace(/data(\d*)\.xml$/, 'drawing$1.xml'); if (q !== data && pack.has(q)) to = q; } if (!to) { this.sh.missing.add('diagram'); return ''; }
    const t = (await pack.xml(to)).nodes[0]?.one('spTree'); if (!t) return ''; const leaf: Leaf = { ...l, sc: { ...sc, part: to, rels: await pack.rels(to) }, kind: 'master', up: null }; return `<g transform="${this.move(r)}">${await this.kids(t, leaf, { sx: 1, sy: 1, dx: 0, dy: 0, mirror: false }, false, 1)}</g>`;
  }
}
