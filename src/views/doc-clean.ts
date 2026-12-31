// Someone else's HTML and CSS, made safe to show: nothing runs, nothing is fetched, nothing reaches outside its box.
import DOMPurify from 'dompurify';
import type { Blobby } from '../core/types.ts';
import { darken } from './doc-dark.ts';

export interface Clean { body: HTMLElement; sheets: CSSStyleSheet[]; fonts: FontFace[]; /** The author chose the colours for the dark too, or in a way that cannot be turned: show it as it is. */ asIs: boolean }
export interface CleanOptions { images?: Record<string, Blobby>; url(b: Blobby): string; dark?: boolean }

const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i, DATA = /^data:(?:image|font|audio|video|application\/(?:x-)?font)[\w.+/-]*[;,]/i;
const LOADS = ['src', 'srcset', 'poster', 'background', 'data', 'href', 'xlink:href'];
const DANGER = /url\(|image\(|image-set\(|src\(|\\|@import|expression\(/i;
const OK_URL = /url\(\s*(?:"(?:blob:|data:|#)[^"]*"|'(?:blob:|data:|#)[^']*'|(?:blob:|data:|#)[^)"'\s]*)\s*\)/gi;

export function clean(html: string, css: string | undefined, o: CleanOptions): Clean {
  const urls = new Map<string, string>(), images = o.images ?? {};
  const keyOf = (u: string) => { const a = u.trim().replace(/^img:/i, ''); for (const k of [a, a.replace(/^\.\//, '')]) { if (Object.hasOwn(images, k)) return k; try { const d = decodeURIComponent(k); if (Object.hasOwn(images, d)) return d; } catch { /* a stray percent sign */ } } };
  const local = (u: string): string | null => { const k = keyOf(u); if (k !== undefined) { let s = urls.get(k); if (!s) urls.set(k, s = o.url(images[k])); return s; } u = u.trim(); return u[0] === '#' || DATA.test(u) ? u : null; };

  if (/<\?xml|xmlns=["']http:\/\/www\.w3\.org\/1999\/xhtml/.test(html.slice(0, 4000))) html = html.replace(/<([a-z][\w]*)((?:\s+[^\s<>=/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*\/>/gi, (m, t: string, a: string) => VOID.test(t) ? m : `<${t}${a}></${t}>`).replace(/^\s*<\?xml[^>]*\?>/, '');
  const root = DOMPurify.sanitize(html, { WHOLE_DOCUMENT: true, RETURN_DOM: true, ADD_TAGS: ['semantics', 'mprescripts', 'none'], ADD_ATTR: ['epub:type', 'target', 'columnalign'], ADD_FORBID_CONTENTS: ['annotation', 'annotation-xml', 'title', 'button', 'select', 'textarea'], FORBID_TAGS: ['form', 'button', 'select', 'textarea', 'dialog', 'title', 'annotation', 'annotation-xml'], SANITIZE_DOM: false, ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|img):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i }) as unknown as HTMLElement;
  const from = (root.matches('body') ? root : root.querySelector('body')) ?? root, body = from.ownerDocument.createElement('div');
  body.className = `doc ${root.className} ${from === root ? '' : from.className}`.trim(); if (from.id) body.id = from.id; for (const a of ['lang', 'dir']) { const v = from.getAttribute(a) ?? root.getAttribute(a) ?? root.getAttribute(`xml:${a}`); if (v) body.setAttribute(a, v); }
  let own = css ?? ''; for (const s of root.querySelectorAll('style')) { own += '\n' + s.textContent; s.remove(); }
  body.append(...from.childNodes); const st = from.getAttribute('style'); if (st) body.setAttribute('style', st);
  const old = (e: Element, a: string, p: string) => { const v = e.getAttribute(a); if (!v) return; const s = (e as HTMLElement).style; if (!s || s.getPropertyValue(p)) return; s.setProperty(p, v); if (!s.getPropertyValue(p)) s.setProperty(p, '#' + v.replace(/^#/, '')); e.removeAttribute(a); };
  for (const [a, p] of [['bgcolor', 'background-color'], ['text', 'color']]) { const v = from.getAttribute(a); if (v) { body.setAttribute(a, v); old(body, a, p); } }

  const themed = /prefers-color-scheme\s*:\s*dark/i.test(own), asIs = !!o.dark && (themed || /(?:color|background)[\w-]*\s*:[^;{}]*var\(/i.test(own)), turn = !!o.dark && !asIs;
  // Bare names of files in the images map are allowed in url() too; the rest is judged after the browser has read it, when escapes can hide nothing.
  const inline = (t: string) => t.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*?))\s*\)/gi, (m, a, b, c) => { const u = a ?? b ?? c ?? ''; if (/^\s*(?:data:|#)/i.test(u)) return m; const l = local(u); return l ? `url("${l}")` : 'none'; });
  const bad = (v: string) => DANGER.test(v) && DANGER.test(v.replace(OK_URL, ''));
  const tidy = (s: CSSStyleDeclaration, adapt = turn) => { if (bad(s.cssText)) { for (const p of [...s]) if (bad(s.getPropertyValue(p)) && !(p === 'content' && !/\(/.test(s.getPropertyValue(p)))) s.removeProperty(p); if (/url\(|image-set\(|src\(/i.test(s.cssText.replace(OK_URL, ''))) s.cssText = ''; } if (adapt) darken(s); };

  for (const e of body.querySelectorAll<HTMLElement>('*')) {
    const t = e.localName;
    if (e.hasAttribute('style')) { const raw = e.getAttribute('style')!; if (/url\(/i.test(raw)) e.setAttribute('style', inline(raw)); if (e.style) tidy(e.style, turn && !(e instanceof SVGElement)); }
    if (t === 'font') old(e, 'color', 'color'); old(e, 'bgcolor', 'background-color'); if (turn && e.hasAttribute('style') && (t === 'font' || /^t[drh]|table|tbody|body$/.test(t))) darken(e.style);
    if (t === 'source' && e.parentElement?.localName === 'picture') { e.remove(); continue; }
    if (t === 'input') { if ((e as HTMLInputElement).type !== 'checkbox') { e.replaceWith((e as HTMLInputElement).type === 'hidden' ? '' : e.getAttribute('value') ?? ''); continue; } e.setAttribute('disabled', ''); }
    for (const a of [...e.attributes]) {
      const n = a.name;
      if (LOADS.includes(n) && t !== 'a') { const l = n === 'srcset' ? null : local(a.value); if (l) { if (t === 'img') { const k = keyOf(a.value); if (k !== undefined) e.dataset.img = k; } if (n === 'background') { e.style.backgroundImage = `url("${l}")`; e.removeAttribute(n); } else e.setAttribute(n, l); } else e.removeAttribute(n); }
      else if (n !== 'style' && /url\(\s*["']?\s*[^#"'\s]/i.test(a.value)) e.removeAttribute(n);
      else if (n === 'autoplay' || n === 'autofocus' || n === 'contenteditable' || n === 'tabindex') e.removeAttribute(n);
    }
    if (t === 'img' && !e.getAttribute('src')) { const alt = e.getAttribute('alt')?.trim(); if (alt) { const s = e.ownerDocument.createElement('span'); s.className = 'doc-gone'; s.textContent = alt; e.replaceWith(s); } else e.remove(); }
  }
  if (body.style.length) { body.setAttribute('style', inline(body.getAttribute('style')!)); tidy(body.style); }

  const fonts: FontFace[] = [], sheets: CSSStyleSheet[] = [];
  if (own.trim()) {
    const walk = (list: CSSRuleList, owner: { deleteRule(i: number): void }) => {
      for (let i = list.length - 1; i >= 0; i--) {
        const r = list[i];
        if (r instanceof CSSFontFaceRule) { const g = (p: string) => r.style.getPropertyValue(p), src = [...g('src').matchAll(OK_URL)].map(m => m[0]).join(', '); if (src) try { fonts.push(new FontFace(g('font-family').replace(/^["']|["']$/g, ''), src, { weight: g('font-weight') || 'normal', style: g('font-style') || 'normal', unicodeRange: g('unicode-range') || 'U+0-10FFFF' })); } catch { /* the text shows in our own face */ } owner.deleteRule(i); continue; }
        if (r instanceof CSSStyleRule) {
          if (/:host|::slotted/i.test(r.selectorText)) { owner.deleteRule(i); continue; }
          const s = r.selectorText.replace(/(^|[\s,>+~(])(?:html|:root)(?:[.#[:][^\s,>+~)]*)?\s*>?\s*(?=body\b)/gi, '$1').replace(/(^|[\s,>+~(])(?:html|body|:root)(?![\w-])/gi, '$1.doc'); if (s !== r.selectorText) r.selectorText = s;
        }
        const st = (r as CSSStyleRule).style; if (st) tidy(st); const sub = (r as CSSMediaRule).cssRules; if (sub?.length) walk(sub, r instanceof CSSKeyframesRule ? { deleteRule() {} } : r as CSSMediaRule);
      }
    };
    try { const s = new CSSStyleSheet(); s.replaceSync(inline(own.replace(/<!--|-->/g, ''))); walk(s.cssRules, s); sheets.push(s); } catch (e) { console.info('[doc] style', String(e)); }
  }
  return { body, sheets, fonts, asIs };
}
export default () => ({});
