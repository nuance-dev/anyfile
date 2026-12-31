// What is printed on one page. Every page is kept apart from the others and from the app: its ids, styles and links stay its own.
import DOMPurify from 'dompurify';
import { el, type Ctx } from '../core/host.ts';
import type { Page } from '../core/types.ts';

export interface Ink {
  /** Where the page's text lives, when it has any. */
  root?: ParentNode & Node;
  /** The page is now this many device pixels wide. */
  sharpen?(px: number): void;
  drop(): void;
}

const LOCAL = /^\s*(#|data:(image|font)\/|blob:)/i, FAR = /url\(\s*(["']?)(?!\s*["']?\s*(#|data:))[^)]*\)/gi;
/** Styles that can neither fetch nor reach out of the page. Letters written as escapes are written out first: "u\\72l(" is a url too. */
const tame = (s: string) => !/\\|url\(|image|src\s*\(|cross-fade|:host|slotted/i.test(s) ? s : s.replace(/\\0{0,4}([46][1-9a-f]|[57][\da])\s?/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))).replace(/\\([g-z])/gi, '$1').replace(FAR, 'none').replace(/(-webkit-)?(image-set|cross-fade|\bimage|\bsrc)\s*\(/gi, 'none(').replace(/:host(-context)?\b|::slotted\b/gi, '.none');
const purify = DOMPurify(window);
purify.addHook('uponSanitizeAttribute', (node, d) => { if (/^(src|href|xlink:href|poster|background)$/.test(d.attrName) && !(node.localName === 'a' ? /^\s*(#|https?:|mailto:)/i : LOCAL).test(d.attrValue)) d.keepAttr = false; else if (d.attrName === 'style') d.attrValue = tame(d.attrValue); else if (/url\(\s*["']?\s*(?!#|data:|["'\s])/i.test(d.attrValue)) d.keepAttr = false; });
const wash = (s: string) => purify.sanitize(s, { RETURN_DOM_FRAGMENT: true, FORCE_BODY: true, ADD_TAGS: ['use', 'foreignObject'], ADD_ATTR: ['target'], FORBID_TAGS: ['form', 'input', 'button', 'textarea', 'select', 'audio', 'video'], HTML_INTEGRATION_POINTS: { foreignobject: true, 'annotation-xml': true } });

const BASE = `.page{position:absolute;left:0;top:0;box-sizing:border-box;transform-origin:0 0;overflow:hidden;color:#000;font:14px/1.45 var(--sans)}.page>svg{display:block;position:absolute;inset:0;width:100%;height:100%}a{cursor:pointer}::selection{background:rgb(10 108 255/.26)}`;

/** Fonts are only heard at the top of a document, so a page's own fonts are lifted there while its file is open. Two pages may give one name to different fonts; the second gets a new name. */
export class Fonts {
  private seen = new Map<string, string>(); private taken = new Set<string>(); private made: HTMLStyleElement[] = [];
  /** Takes a page's @font-face rules, returns the names that had to change. */
  add(rules: string[]): [string, string][] {
    const by = new Map<string, string[]>(), out: [string, string][] = [];
    for (const r of rules) { const f = /font-family\s*:\s*("[^"]*"|'[^']*'|[^;}]+)/i.exec(r)?.[1].trim().replace(/^["']|["']$/g, ''); if (f && /url\(\s*["']?data:/i.test(r)) by.set(f, [...by.get(f) ?? [], r]); }
    by.forEach((r, f) => { const key = r.join(''); let as = this.seen.get(key); if (!as) { as = f; for (let n = 2; this.taken.has(as); n++) as = `${f}-${n}`; this.taken.add(as); this.seen.set(key, as); this.made.push(el('style', '', document.head, key.replace(FAR, 'local("")').replace(/font-family\s*:\s*("[^"]*"|'[^']*'|[^;}]+)/gi, () => `font-family:"${as}"`))); } if (as !== f) out.push([f, as]); });
    return out;
  }
  drop() { this.made.forEach(s => s.remove()); }
}

function shadow(html: string, p: Page, box: HTMLElement, fonts: Fonts): Ink {
  const host = el('div', '', box), root = host.attachShadow({ mode: 'open' }), page = el('div', 'page'), svg = p.svg !== undefined; host.style.cssText = 'all:initial;position:absolute;inset:0;contain:strict;user-select:text;-webkit-user-select:text;cursor:auto';
  const f = wash(html)!; root.append(el('style', '', undefined, BASE));
  const faces: string[] = [], styles = f.querySelectorAll('style');
  styles.forEach(s => { s.textContent = tame(s.textContent!).replace(/@import[^;]*(;|$)/gi, '').replace(/@font-face\s*\{[^}]*\}/gi, m => (faces.push(m), '')).replace(/(^|[},\s])(html|body|:root)(?=\s*[,{])/gi, '$1.page'); });
  for (const [was, as] of faces.length ? fonts.add(faces) : []) { const re = new RegExp(`(^|[\\s,:'"])${was.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')}(?=$|[\\s,;'"!}])`, 'g'), to = (t: string) => t.replace(re, (_, a) => a + as); styles.forEach(s => { s.textContent = to(s.textContent!); }); f.querySelectorAll('[font-family],[style*="font"]').forEach(e => { for (const k of ['font-family', 'style']) { const t = e.getAttribute(k); if (t) e.setAttribute(k, to(t)); } }); }
  page.append(f); root.append(page);
  const top = svg ? page.querySelector('svg') : null;
  if (top) { if (!top.hasAttribute('viewBox')) top.setAttribute('viewBox', `0 0 ${parseFloat(top.getAttribute('width') ?? '') || p.w} ${parseFloat(top.getAttribute('height') ?? '') || p.h}`); top.removeAttribute('width'); top.removeAttribute('height'); page.style.cssText = 'inset:0'; return { root: page, drop: () => host.remove() }; }
  page.style.width = `${p.w}px`; page.style.height = `${p.h}px`;
  return { root: page, sharpen: px => { page.style.transform = `scale(${px / devicePixelRatio / p.w})`; }, drop: () => host.remove() };
}

/** An SVG without words is shown as a picture: nothing in it can run, collide or slow the page down. */
async function picture(svg: string, p: Page, box: HTMLElement): Promise<Ink | null> {
  const m = /<svg\b[^>]*>/i.exec(svg); if (!m) return null; let t = m[0];
  const put = (a: string) => { t = t.replace(/^<svg/i, `<svg ${a}`); };
  if (!/\sxmlns\s*=/.test(t)) put('xmlns="http://www.w3.org/2000/svg"'); if (svg.includes('xlink:') && !/xmlns:xlink/.test(t)) put('xmlns:xlink="http://www.w3.org/1999/xlink"');
  if (!/\sviewBox\s*=/.test(t)) { const n = (k: string) => parseFloat(new RegExp(`\\s${k}\\s*=\\s*["']([\\d.]+)`).exec(t)?.[1] ?? ''); put(`viewBox="0 0 ${n('width') || p.w} ${n('height') || p.h}"`); }
  t = t.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/g, ''); put(`width="${p.w}" height="${p.h}"`);
  return img(new Blob([/<!ENTITY/.test(svg.slice(0, m.index)) ? svg.slice(0, m.index).trimStart() : '', t, svg.slice(m.index + m[0].length)], { type: 'image/svg+xml' }), box);
}
async function img(b: Blob, box: HTMLElement): Promise<Ink | null> {
  const u = URL.createObjectURL(b), i = el('img', 'pages-pic'); i.draggable = false; i.src = u;
  try { await i.decode(); } catch { URL.revokeObjectURL(u); return null; }
  box.append(i); return { drop() { i.remove(); URL.revokeObjectURL(u); } };
}

async function bitmap(p: Page, box: HTMLElement, ctx: Ctx): Promise<Ink | null> {
  const b = p.image!; if (b.blob) return img(new Blob([b.blob.data as BlobPart], { type: b.blob.type }), box);
  const bmp = await ctx.bitmap(b), c = el('canvas', 'pages-pic', box), g = c.getContext('2d')!; let was = 0;
  // Drawn at the size it is seen, so scanned type stays smooth when small.
  return { sharpen(px) { const w = Math.max(1, Math.min(bmp.width, Math.round(px), 8192)); if (w === was) return; was = w; c.width = w; c.height = Math.max(1, Math.round(bmp.height * w / bmp.width)); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height); }, drop() { bmp.close(); c.width = 0; c.remove(); } };
}

const WORDS = /<(text|foreignObject|a)[\s>]/i;
export async function ink(p: Page, box: HTMLElement, ctx: Ctx, fonts: Fonts): Promise<Ink> {
  const all: Ink[] = [];
  if (p.image) { const i = await bitmap(p, box, ctx); if (i) all.push(i); }
  if (p.svg !== undefined) all.push((WORDS.test(p.svg) ? null : await picture(p.svg, p, box)) ?? shadow(p.svg, p, box, fonts));
  if (p.html !== undefined) all.push(shadow(p.html, { ...p, svg: undefined }, box, fonts));
  return { root: all.findLast(i => i.root)?.root, sharpen: px => all.forEach(i => i.sharpen?.(px)), drop: () => all.forEach(i => i.drop()) };
}

/* Words, for finding. MARK stands where one piece of text ends and the next begins: it may be a space, or the middle of a word. */
const MARK = '\u0001', SKIP = /^(style|script|title|desc|metadata|defs|template)$/i;
const fold = (s: string) => s.replace(/[\u00a0-\u2fff]/g, c => c === '\u2019' || c === '\u2018' ? "'" : c === '\u201c' || c === '\u201d' ? '"' : c === '\u2010' || c === '\u2011' ? '-' : /\s/.test(c) ? ' ' : c.normalize('NFD')[0]);
export function words(root: Node, at?: [Text, number][]): string {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, n => n.nodeType === 1 && SKIP.test((n as Element).localName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT), out: string[] = []; let n = 0;
  while (w.nextNode()) { const t = w.currentNode; if (t.nodeType !== 3) continue; const s = (t as Text).data; if (!s || /^\s*\n\s*$/.test(s)) continue; at?.push([t as Text, n]); out.push(fold(s), MARK); n += s.length + 1; }
  return out.join('');
}
export const wordsOf = (p: Page) => (p.svg !== undefined && WORDS.test(p.svg)) || p.html !== undefined ? words(new DOMParser().parseFromString(p.html ?? p.svg!, 'text/html').body) : '';
const LIG: [string, string][] = [['ffi', '\ufb03'], ['ffl', '\ufb04'], ['ff', '\ufb00'], ['fi', '\ufb01'], ['fl', '\ufb02']];
export function pattern(q: string): RegExp | null {
  const s = fold(q).trim().toLowerCase(); if (!s) return null; const gap = `${MARK}*`, one = (c: string) => /\s/.test(c) ? `[\\s${MARK}]+` : c.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&'), out: string[] = [];
  for (let i = 0; i < s.length;) { const l = LIG.find(([a]) => s.startsWith(a, i)); if (l) { out.push(`(?:${[...l[0]].map(one).join(gap)}|${l[1]})`); i += l[0].length; } else if (/\s/.test(s[i])) { out.push(one(' ')); while (/\s/.test(s[i] ?? '')) i++; } else { const c = String.fromCodePoint(s.codePointAt(i)!); out.push(one(c)); i += c.length; } }
  return new RegExp(out.join(gap), 'gi');
}
/** Boxes of every match on a page, in parts of the page's own size. */
export function matches(root: Node, re: RegExp, box: HTMLElement): { x: number; y: number; w: number; h: number }[][] {
  const at: [Text, number][] = [], s = words(root, at), b = box.getBoundingClientRect(), out: { x: number; y: number; w: number; h: number }[][] = [];
  const spot = (n: number): [Text, number] => { let a = 0, z = at.length - 1; while (a < z) { const m = a + z + 1 >> 1; at[m][1] <= n ? a = m : z = m - 1; } return [at[a][0], Math.min(n - at[a][1], at[a][0].data.length)]; };
  for (const m of s.matchAll(re)) { const r = document.createRange(), [n, i] = spot(m.index), [e, j] = spot(m.index + m[0].length - 1); r.setStart(n, i); r.setEnd(e, Math.min(j + 1, e.data.length)); out.push([...r.getClientRects()].filter(c => c.width && c.height).map(c => ({ x: (c.left - b.left) / b.width, y: (c.top - b.top) / b.height, w: c.width / b.width, h: c.height / b.height }))); }
  return out;
}
