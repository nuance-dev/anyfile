import type { Xml } from '../../core/bytes.ts';
import { BLACK, color, hex, pct, type Color, type Scheme } from './color.ts';
import { n2 } from './geom.ts';

export interface Theme { slots: Record<string, Color>; fonts: Record<string, { latin: string; ea: string; cs: string }>; fills: Xml[]; lines: Xml[]; effects: Xml[]; bgs: Xml[]; pics: Scope | null }
export interface Pic { uri: string; w: number; h: number }
/** Where names inside a part lead, and which colours hold there. */
export interface Scope { part: string; rels: Map<string, { to: string; type: string; out: boolean }>; scheme: Scheme; theme: Theme }
export interface Paint { css: string; a: number; pic?: string }
export interface Box { w: number; h: number; rot?: number }

/** What is being drawn now: one page's definitions and the way to its pictures. */
export class Sheet {
  defs: string[] = []; rules = new Set<string>(); private n = 0; private known = new Map<string, string>(); readonly picture: (path: string) => Promise<Pic | null>; missing = new Set<string>();
  constructor(picture: (path: string) => Promise<Pic | null>) { this.picture = picture; }
  /** Adds a definition once and gives its name. make gets the id. */
  def(make: (id: string) => string): string { const k = make('?'); let id = this.known.get(k); if (!id) { id = `p${++this.n}`; this.known.set(k, id); this.defs.push(make(id)); } return id; }
}

const FILLS = /(^|:)(noFill|solidFill|gradFill|blipFill|pattFill|grpFill)$/;
export const fillNode = (x?: Xml) => x?.nodes.find(k => FILLS.test(k.tag));

export async function fill(f: Xml | undefined, sc: Scope, sh: Sheet, box: Box, ph?: Color, group?: () => Promise<Paint | null>): Promise<Paint | null> {
  if (!f) return null; const t = f.tag.slice(f.tag.indexOf(':') + 1);
  if (t === 'solidFill') { const c = color(f, sc.scheme, ph); return c && { css: hex(c), a: c.a }; }
  if (t === 'gradFill') return gradient(f, sc, sh, box, ph);
  if (t === 'pattFill') { const fg = color(f.one('fgClr'), sc.scheme, ph) ?? BLACK, bg = color(f.one('bgClr'), sc.scheme, ph) ?? { r: 1, g: 1, b: 1, a: 1 }; return { css: `url(#${pattern(sh, f.attr.prst ?? 'pct50', fg, bg)})`, a: 1 }; }
  if (t === 'blipFill') return blip(f, sc, sh, box, ph);
  if (t === 'grpFill') return group ? group() : null; return null;
}

function gradient(f: Xml, sc: Scope, sh: Sheet, { w, h, rot = 0 }: Box, ph?: Color): Paint | null {
  const st = (f.one('gsLst')?.of('gs') ?? []).slice(0, 100).map(g => ({ p: pct(g.attr.pos), c: color(g, sc.scheme, ph) ?? BLACK })).sort((a, b) => a.p - b.p); if (!st.length) return null; if (st.length === 1) return { css: hex(st[0].c), a: st[0].c.a };
  const stops = (l: typeof st) => l.map(s => `<stop offset="${n2(s.p * 100)}%" stop-color="${hex(s.c)}"${s.c.a < 1 ? ` stop-opacity="${n2(s.c.a)}"` : ''}/>`).join(''), path = f.one('path'), W = w || 1, H = h || 1;
  if (path) {
    const r = path.one('fillToRect'), l = pct(r?.attr.l), t = pct(r?.attr.t), cx = (l + 1 - pct(r?.attr.r)) / 2, cy = (t + 1 - pct(r?.attr.b)) / 2, far = Math.hypot(Math.max(cx, 1 - cx), Math.max(cy, 1 - cy));
    if (path.attr.path === 'circle') return { css: `url(#${sh.def(id => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(${n2(cx * W)} ${n2(cy * H)}) scale(${n2(far * W)} ${n2(far * H)})">${stops(st)}</radialGradient>`)})`, a: 1 };
    // Rectangular gradients: four wedges that meet in the middle.
    const id = sh.def(id => { const c = [cx * W, cy * H], q = (i: number, x1: number, y1: number, x2: number, y2: number, poly: string) => `<linearGradient id="${id}${i}" gradientUnits="userSpaceOnUse" x1="${n2(x1)}" y1="${n2(y1)}" x2="${n2(x2)}" y2="${n2(y2)}">${stops(st)}</linearGradient><path d="${poly}" fill="url(#${id}${i})" stroke="url(#${id}${i})" stroke-width=".3"/>`, P = (...a: number[]) => `M${a.map(n2).join(' ')}Z`; return `<pattern id="${id}" patternUnits="userSpaceOnUse" x="0" y="0" width="${n2(W)}" height="${n2(H)}">${cx > .001 ? q(1, c[0], 0, 0, 0, P(0, 0, c[0], c[1], 0, H)) : ''}${cy > .001 ? q(2, 0, c[1], 0, 0, P(0, 0, W, 0, c[0], c[1])) : ''}${cx < .999 ? q(3, c[0], 0, W, 0, P(W, 0, W, H, c[0], c[1])) : ''}${cy < .999 ? q(4, 0, c[1], 0, H, P(0, H, W, H, c[0], c[1])) : ''}</pattern>`; });
    return { css: `url(#${id})`, a: 1 };
  }
  const ln = f.one('lin'); let a = (+(ln?.attr.ang ?? 0) || 0) / 60000; if (f.attr.rotWithShape === '0') a -= rot; a = a * Math.PI / 180; const sq = ln?.attr.scaled === '1', c = Math.cos(a), s = Math.sin(a), bw = sq ? 1 : W, bh = sq ? 1 : H, half = (Math.abs(bw * c) + Math.abs(bh * s)) / 2, k = 1000;
  return { css: `url(#${sh.def(id => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n2((bw / 2 - c * half) * k)}" y1="${n2((bh / 2 - s * half) * k)}" x2="${n2((bw / 2 + c * half) * k)}" y2="${n2((bh / 2 + s * half) * k)}" gradientTransform="scale(${sq ? `${(W / k).toFixed(5)} ${(H / k).toFixed(5)}` : 1 / k})">${stops(st)}</linearGradient>`)})`, a: 1 };
}

// Eight rows of eight dots, as Windows has always drawn them.
const PATT: Record<string, string> = { pct5: '8000000008000000', pct10: '8000080080000800', pct20: '8800220088002200', pct25: '8822882288228822', pct30: 'aa44aa11aa44aa11', pct40: 'aa55aa51aa55aa15', pct50: 'aa55aa55aa55aa55', pct60: 'ee55bb55ee55bb55', pct70: '77dd77dd77dd77dd', pct75: 'eebbeebbeebbeebb', pct80: 'eeffbbffeeffbbff', pct90: 'fffffffbffffff7f', ltHorz: 'ff000000ff000000', horz: 'ff00000000000000', narHorz: 'ff00ff00ff00ff00', dkHorz: 'ffff0000ffff0000', ltVert: '8888888888888888', vert: '8080808080808080', narVert: 'aaaaaaaaaaaaaaaa', dkVert: 'cccccccccccccccc', ltDnDiag: '8844221188442211', ltUpDiag: '1122448811224488', dkDnDiag: 'cc663399cc663399', dkUpDiag: '3366cc993366cc99', wdDnDiag: 'c1e070381c0e0783', wdUpDiag: '83070e1c3870e0c1', dnDiag: '8040201008040201', upDiag: '0102040810204080', dashDnDiag: '0000884422110000', dashUpDiag: '0000112244880000', dashHorz: 'f00000000f000000', dashVert: '8080808008080808', cross: 'ff80808080808080', diagCross: '8142241818244281', smGrid: 'ff888888ff888888', lgGrid: 'ff80808080808080', dotGrid: 'aa00800080008000', smCheck: '9966669999666699', lgCheck: 'f0f0f0f00f0f0f0f', trellis: 'ff66ff99ff66ff99', smConfetti: '8008400220011004', lgConfetti: 'b130031bd8c00c8d', zigZag: '8142241881422418', wave: '0018a5c00018a5c0', diagBrick: '0102040818244281', horzBrick: 'ff808080ff080808', weave: '8854224588145122', plaid: 'aa55aa55f0f0f0f0', divot: '0010081000800180', shingle: '0384483004020101', sphere: '778f8f7798f8f877', solidDmnd: '10387cfe7c381000', openDmnd: '8244281028448201', dotDmnd: '8000220008002200' };
function pattern(sh: Sheet, name: string, fg: Color, bg: Color) {
  const b = PATT[name] ?? PATT.pct50, s = .75; let d = ''; for (let y = 0; y < 8; y++) { const r = parseInt(b.slice(y * 2, y * 2 + 2), 16); for (let x = 0; x < 8;) { if (!(r >> 7 - x & 1)) { x++; continue; } let e = x; while (e < 8 && r >> 7 - e & 1) e++; d += `M${x * s} ${y * s}h${(e - x) * s}v${s}h${(x - e) * s}z`; x = e; } }
  return sh.def(id => `<pattern id="${id}" patternUnits="userSpaceOnUse" width="6" height="6"><rect width="6" height="6" fill="${hex(bg)}" fill-opacity="${n2(bg.a)}"/><path d="${d}" fill="${hex(fg)}" fill-opacity="${n2(fg.a)}"/></pattern>`);
}

const REL = (x: Xml | undefined, k = 'embed') => x && Object.entries(x.attr).find(([n]) => n.endsWith(`:${k}`))?.[1];
/** A picture laid into a box from 0,0, cropped and coloured the way the file asks. */
export async function blip(f: Xml, sc: Scope, sh: Sheet, { w, h }: Box, ph?: Color): Promise<Paint | null> {
  const b = f.one('blip'), svg = b?.find('svgBlip'), at = (id?: string) => { const r = id ? sc.rels.get(id) : undefined; return r && !r.out ? r.to : ''; }; let p: Pic | null = null;
  for (const id of [REL(svg), REL(b)]) { const to = at(id); if (to && (p = await sh.picture(to))) break; } if (!p) return null;
  let a = 1; const fx: string[] = []; for (const e of b!.nodes) switch (e.tag.slice(e.tag.indexOf(':') + 1)) {
    case 'alphaModFix': a *= pct(e.attr.amt, 1); break; case 'grayscl': fx.push('<feColorMatrix type="saturate" values="0"/>'); break;
    case 'biLevel': fx.push(`<feColorMatrix type="saturate" values="0"/><feComponentTransfer>${'RGB'.split('').map(c => `<feFunc${c} type="linear" slope="255" intercept="${n2(-255 * pct(e.attr.thresh, .5))}"/>`).join('')}</feComponentTransfer>`); break;
    case 'lum': { const br = pct(e.attr.bright), ct = pct(e.attr.contrast), k = ct >= 1 ? 100 : ct > 0 ? 1 / (1 - ct) : 1 + ct, i = .5 - .5 * k + br * (ct > 0 ? k : 1); if (br || ct) fx.push(`<feComponentTransfer>${'RGB'.split('').map(c => `<feFunc${c} type="linear" slope="${n2(k)}" intercept="${n2(i)}"/>`).join('')}</feComponentTransfer>`); break; }
    case 'duotone': { const [c0, c1] = e.nodes.map(n => color(n, sc.scheme, ph) ?? BLACK); if (c1) fx.push(`<feColorMatrix type="matrix" values=".2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 0 0 0 1 0"/><feComponentTransfer>${(['r', 'g', 'b'] as const).map(c => `<feFunc${c.toUpperCase()} type="table" tableValues="${n2(c0[c])} ${n2(c1[c])}"/>`).join('')}</feComponentTransfer>`); break; }
  }
  const filter = fx.length ? ` filter="url(#${sh.def(id => `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">${fx.join('')}</filter>`)})"` : '', src = f.one('srcRect')?.attr ?? {}, tile = f.one('tile'), uri = p.uri;
  // White made see-through in PowerPoint: multiplying gives the same look on anything light.
  const gone = b!.one('clrChange'), from = gone && color(gone.one('clrFrom'), sc.scheme), clear = from && color(gone.one('clrTo'), sc.scheme)?.a === 0 && Math.min(from.r, from.g, from.b) > .94 ? ' style="mix-blend-mode:multiply"' : '';
  if (tile && p.w && p.h) {
    const sx = pct(tile.attr.sx, 1) || 1, sy = pct(tile.attr.sy, 1) || 1, tw = Math.max(1, p.w * .75 * sx), th = Math.max(1, p.h * .75 * sy), al = tile.attr.algn ?? 'tl', ox = (/r$/.test(al) ? w - tw : /l$/.test(al) ? 0 : (w - tw) / 2) + (+tile.attr.tx || 0) / 12700, oy = (/^b/.test(al) ? h - th : /^t/.test(al) ? 0 : (h - th) / 2) + (+tile.attr.ty || 0) / 12700, fl = tile.attr.flip ?? 'none', mx = /x/.test(fl), my = /y/.test(fl);
    const im = (t: string) => `<image href="${uri}" width="${n2(tw)}" height="${n2(th)}" preserveAspectRatio="none"${t ? ` transform="${t}"` : ''}/>`, id = sh.def(id => `<pattern id="${id}" patternUnits="userSpaceOnUse" x="${n2(ox)}" y="${n2(oy)}" width="${n2(tw * (mx ? 2 : 1))}" height="${n2(th * (my ? 2 : 1))}">${im('')}${mx ? im(`matrix(-1 0 0 1 ${n2(tw * 2)} 0)`) : ''}${my ? im(`matrix(1 0 0 -1 0 ${n2(th * 2)})`) : ''}${mx && my ? im(`matrix(-1 0 0 -1 ${n2(tw * 2)} ${n2(th * 2)})`) : ''}</pattern>`); return { css: `url(#${id})`, a };
  }
  const to = f.one('stretch')?.one('fillRect')?.attr ?? {}, X = pct(to.l) * w, Y = pct(to.t) * h, W = w - X - pct(to.r) * w, H = h - Y - pct(to.b) * h, l = pct(src.l), t = pct(src.t), kw = 1 - l - pct(src.r), kh = 1 - t - pct(src.b); if (!(kw > .0001 && kh > .0001)) return null;
  const iw = W / kw, ih = H / kh, ix = X - l * iw, iy = Y - t * ih; return { css: 'none', a, pic: `<image href="${uri}" x="${n2(ix)}" y="${n2(iy)}" width="${n2(iw)}" height="${n2(ih)}" preserveAspectRatio="none"${a < 1 ? ` opacity="${n2(a)}"` : ''}${filter}${clear}/>` };
}

const DASH: Record<string, number[]> = { dot: [1, 3], sysDot: [1, 1], dash: [4, 3], sysDash: [3, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDot: [3, 1, 1, 1], sysDashDotDot: [3, 1, 1, 1, 1, 1] };
export interface Stroke { css: string; a: number; w: number; attr: string; head?: Xml; tail?: Xml; cmpd?: string }
/** own: the shape's a:ln. from: the theme's, which it changes. */
export async function stroke(own: Xml | undefined, from: Xml | undefined, sc: Scope, sh: Sheet, box: Box, ph?: Color): Promise<Stroke | null> {
  if (!own && !from) return null; const get = (t: string) => own?.one(t) ?? from?.one(t), att = (k: string) => own?.attr[k] ?? from?.attr[k], f = fillNode(own) ?? fillNode(from); if (!f || f.is('noFill')) return null;
  const c = await fill(f, sc, sh, box, ph); if (!c || c.pic) return null; const w = Math.max(.25, Math.min(+(att('w') ?? 9525) / 12700, 1584)); let attr = ` stroke="${c.css}" stroke-width="${n2(w)}"${c.a < 1 ? ` stroke-opacity="${n2(c.a)}"` : ''}`;
  const cap = att('cap') === 'rnd' ? 'round' : att('cap') === 'sq' ? 'square' : ''; if (cap) attr += ` stroke-linecap="${cap}"`; const cust = own?.one('custDash') ?? (own?.one('prstDash') ? undefined : from?.one('custDash')), d = cust ? cust.of('ds').flatMap(s => [pct(s.attr.d, 1), pct(s.attr.sp, 1)]).slice(0, 20) : DASH[get('prstDash')?.attr.val ?? ''];
  if (d?.length) attr += ` stroke-dasharray="${d.map((v, i) => n2(Math.max(.01, (cap ? i & 1 ? v + 1 : v - 1 : v)) * w)).join(' ')}"`; const j = get('miter') && !own?.one('round') && !own?.one('bevel') ? 'miter' : get('bevel') ? 'bevel' : 'round'; attr += ` stroke-linejoin="${j}"${j === 'miter' ? ' stroke-miterlimit="8"' : ''}`;
  const end = (t: string) => { const e = get(t); return e && e.attr.type && e.attr.type !== 'none' ? e : undefined; }; return { css: c.css, a: c.a, w, attr, head: end('headEnd'), tail: end('tailEnd'), cmpd: att('cmpd') };
}

/** An arrowhead with its point at x,y, looking along a. back: how much of the line it stands in for. */
export function arrow(e: Xml, w: number, css: string, op: number): { back: number; draw(x: number, y: number, a: number): string } {
  const k = { sm: 2, med: 3, lg: 5 } as Record<string, number>, u = Math.max(w, 2), L = (k[e.attr.len] ?? 3) * u, W = (k[e.attr.w] ?? 3) * u, t = e.attr.type, h = W / 2;
  const d = t === 'oval' ? '' : t === 'diamond' ? `M${n2(L / 2)} 0L0 ${n2(h)}L${n2(-L / 2)} 0L0 ${n2(-h)}Z` : t === 'stealth' ? `M0 0L${n2(-L)} ${n2(h)}L${n2(-L * .66)} 0L${n2(-L)} ${n2(-h)}Z` : t === 'arrow' ? `M${n2(-L)} ${n2(h)}L0 0L${n2(-L)} ${n2(-h)}` : `M0 0L${n2(-L)} ${n2(h)}V${n2(-h)}Z`, o = op < 1 ? ` opacity="${n2(op)}"` : '';
  return { back: t === 'triangle' ? L * .9 : t === 'stealth' ? L * .6 : t === 'arrow' ? w * .7 : 0, draw: (x, y, a) => { const g = ` transform="translate(${n2(x)} ${n2(y)}) rotate(${n2(a * 180 / Math.PI)})"${o}`; return t === 'oval' ? `<ellipse rx="${n2(L / 2)}" ry="${n2(h)}" fill="${css}"${g}/>` : t === 'arrow' ? `<path d="${d}" fill="none" stroke="${css}" stroke-width="${n2(w)}" stroke-linecap="round" stroke-linejoin="round"${g}/>` : `<path d="${d}" fill="${css}"${g}/>`; } };
}

/** Shadows, glows and soft edges. turn: how far the shape is turned, so its shadow still falls the right way. */
export function effects(list: Xml | undefined, sc: Scope, sh: Sheet, { w, h }: Box, turn: { rot: number; fh: boolean; fv: boolean }, ph?: Color): { filter: string; reflect?: (body: string) => string } {
  const none = { filter: '' }; if (!list) return none; const px = (v?: string) => (+(v ?? 0) || 0) / 12700; let body = '', pad = 0, top = 'SourceGraphic'; const under: string[] = [];
  const flood = (c: Color) => `<feFlood flood-color="${hex(c)}" flood-opacity="${n2(c.a)}"/>`, off = (e: Xml): [number, number] => { let a = (+(e.attr.dir ?? 0) || 0) / 60000; if (e.attr.rotWithShape === '0') a -= turn.rot; const d = px(e.attr.dist); let x = d * Math.cos(a * Math.PI / 180), y = d * Math.sin(a * Math.PI / 180); if (turn.fh) x = -x; if (turn.fv) y = -y; return [x, y]; };
  const soft = list.one('softEdge'); if (soft) { const r = px(soft.attr.rad); body += `<feMorphology in="SourceAlpha" operator="erode" radius="${n2(r * .55)}"/><feGaussianBlur stdDeviation="${n2(r * .4)}" result="s0"/><feComposite in="SourceGraphic" in2="s0" operator="in" result="s1"/>`; top = 's1'; }
  const inn = list.one('innerShdw'); if (inn) { const c = color(inn, sc.scheme, ph); if (c) { const [x, y] = off(inn); body += `<feOffset in="SourceAlpha" dx="${n2(x)}" dy="${n2(y)}"/><feGaussianBlur stdDeviation="${n2(px(inn.attr.blurRad) / 2)}" result="i0"/>${flood(c)}<feComposite in2="i0" operator="out"/><feComposite in2="SourceAlpha" operator="in" result="i1"/><feMerge result="i2"><feMergeNode in="${top}"/><feMergeNode in="i1"/></feMerge>`; top = 'i2'; } }
  const glow = list.one('glow'); if (glow) { const c = color(glow, sc.scheme, ph), r = px(glow.attr.rad); if (c && r) { pad = Math.max(pad, r * 2.2); body += `<feMorphology in="SourceAlpha" operator="dilate" radius="${n2(r * .5)}"/><feGaussianBlur stdDeviation="${n2(r * .45)}" result="g0"/>${flood(c)}<feComposite in2="g0" operator="in" result="g1"/>`; under.push('g1'); } }
  const out = list.one('outerShdw'); if (out && pct(out.attr.sy, 1) > .8 && pct(out.attr.sy, 1) < 1.3 && !+(out.attr.kx ?? 0) && !+(out.attr.ky ?? 0)) { const c = color(out, sc.scheme, ph); if (c && c.a > .01) { const [x, y] = off(out), b = px(out.attr.blurRad), grow = (Math.min(w, h) * (pct(out.attr.sx, 1) - 1)) / 2; pad = Math.max(pad, b * 1.6 + Math.hypot(x, y) + Math.max(0, grow)); body += `${grow > .2 ? `<feMorphology in="SourceAlpha" operator="dilate" radius="${n2(grow)}"/>` : ''}<feOffset${grow > .2 ? '' : ' in="SourceAlpha"'} dx="${n2(x)}" dy="${n2(y)}"/>${b > .05 ? `<feGaussianBlur stdDeviation="${n2(b / 2)}"/>` : ''}<feComponentTransfer result="o0"><feFuncA type="linear" slope="1"/></feComponentTransfer>${flood(c)}<feComposite in2="o0" operator="in" result="o1"/>`; under.unshift('o1'); } }
  const re = list.one('reflection'); let reflect: ((b: string) => string) | undefined; if (re) { const a0 = pct(re.attr.stA, 1), a1 = pct(re.attr.endA), e = pct(re.attr.endPos, 1), dist = px(re.attr.dist), id = sh.def(id => `<linearGradient id="${id}g" gradientUnits="userSpaceOnUse" x1="0" y1="${n2(h)}" x2="0" y2="${n2(h - h * e)}"><stop offset="0" stop-color="#fff" stop-opacity="${n2(a0)}"/><stop offset="1" stop-color="#fff" stop-opacity="${n2(a1)}"/></linearGradient><mask id="${id}" maskUnits="userSpaceOnUse" x="${n2(-w)}" y="${n2(h - h * e)}" width="${n2(w * 3)}" height="${n2(h * e)}"><rect x="${n2(-w)}" y="0" width="${n2(w * 3)}" height="${n2(h)}" fill="url(#${id}g)"/></mask>`); if (a0 > .01 && h > 1) reflect = b => `<g transform="matrix(1 0 0 -1 0 ${n2(2 * h + dist)})" mask="url(#${id})" aria-hidden="true">${b}</g>`; }
  if (!body) return { filter: '', reflect }; if (under.length) body += `<feMerge>${[...under, top].map(i => `<feMergeNode in="${i}"/>`).join('')}</feMerge>`; pad += 4;
  return { filter: ` filter="url(#${sh.def(id => `<filter id="${id}" filterUnits="userSpaceOnUse" x="${n2(-pad - w * .1)}" y="${n2(-pad - h * .1)}" width="${n2(w * 1.2 + pad * 2)}" height="${n2(h * 1.2 + pad * 2)}" color-interpolation-filters="sRGB">${body}</filter>`)})"`, reflect };
}
export { REL as relOf };
