// Reading. One column, set like a page of a good book, inside a shadow root so that neither side's style leaks.
import { el, type Mount } from '../core/host.ts';
import type { Bytes } from '../core/types.ts';
import { clean } from './doc-clean.ts';
import { inkOf } from './doc-dark.ts';
import { SHELL, TYPE } from './doc-style.ts';

const places = new WeakMap<Bytes, { top: number; z: number }>();   // coming back from a picture, or from day to night, lands where you were
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches, REF = /^[[(]?(?:\d{1,4}|[*†‡§¶]+|[a-z]|[ivxl]+)[\])]?$/i, BLOCK = 'li,p,dd,aside,td,blockquote,div,section';
const MARKS = 5000;

const mount: Mount<'doc'> = (host, v, ctx) => {
  const box = el('div', '', host), root = box.attachShadow({ mode: 'open' }), { body: made, sheets, fonts, asIs } = clean(v.html, v.css, { images: v.images, url: ctx.url, dark: ctx.dark }), paper = asIs && !/prefers-color-scheme\s*:\s*dark/i.test((v.css ?? '') + v.html), dark = ctx.dark && !paper;
  const sheet = (t: string) => { const s = new CSSStyleSheet(); s.replaceSync(t); return s; }; root.adoptedStyleSheets = [sheet(SHELL(dark)), sheet(TYPE), ...sheets]; if (paper) box.classList.add('paper');
  const scroller = el('div', `scroller${ctx.group === 'book' ? ' book' : ctx.group === 'document' || ctx.group === 'mail' ? '' : ' plain'}${dark && !asIs ? ' dark' : ''}${paper ? ' paper' : ''}`), page = el('div', 'page', scroller); scroller.tabIndex = -1;
  const body = document.importNode(made, true); if (!body.dir) body.dir = 'auto'; if (body.childElementCount > 1500) scroller.classList.add('many');
  for (const f of fonts) f.load().then(l => { if (!gone) document.fonts.add(l); }, () => {}); let gone = false;

  /* Tables may be wider than the text; then they take the room beside it, and only then scroll. */
  for (const t of body.querySelectorAll('table')) { if (t.parentElement!.closest('table') || t.style.float || t.style.position || t.align) continue; const w = document.createElement('div'); let p: Element | null = t.parentElement; while (p && p !== body && /^(section|article|main|figure|div)$/.test(p.localName) && !p.getAttribute('style')) p = p.parentElement; w.className = `doc-wide${p === body && !sheets.length ? ' out' : ''}`; t.replaceWith(w); w.append(t); }
  const pics = [...body.querySelectorAll('img')]; for (const i of pics) { i.decoding = 'async'; if (pics.length > 80) i.loading = 'lazy'; if (dark && !asIs) { const f = () => { try { const k = inkOf(i); if (k) i.classList.add(k === 'turn' ? 'turn' : 'sheet'); } catch { /* shown as it is */ } }; i.addEventListener('load', f, { once: true }); } }
  for (const a of body.querySelectorAll('a[href]')) { const h = a.getAttribute('href')!; if (/^(https?|mailto|tel):/i.test(h) && !a.getAttribute('title')) a.setAttribute('title', h.replace(/^(https?:\/\/|mailto:|tel:)/i, '')); a.removeAttribute('target'); }
  page.append(body); root.append(scroller);
  if (!body.textContent!.trim() && !body.querySelector('img,svg,math,hr,table')) el('div', 'empty', scroller, 'Empty');

  // A page colour chosen by the document fills the window.
  const bg = getComputedStyle(body); if (!/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(bg.backgroundColor)) { scroller.style.backgroundColor = bg.backgroundColor; body.style.backgroundColor = 'transparent'; }

  let z = places.get(ctx.bytes)?.z ?? 1;
  const size = () => { const w = scroller.clientWidth / z; if (!w) return; page.style.setProperty('--w', `${w}px`); scroller.classList.toggle('narrow', w < 600); page.style.setProperty('--m', getComputedStyle(body).maxWidth); }, setZoom = () => { page.style.setProperty('zoom', String(z)); size(); };
  const ro = new ResizeObserver(size); ro.observe(scroller); setZoom(); ctx.shape(860, Math.min(1080, Math.max(420, page.offsetHeight + 40))); if (page.scrollHeight < 500) scroller.classList.add('short');
  const back = places.get(ctx.bytes); if (back) scroller.scrollTop = back.top; scroller.focus({ preventScroll: true });

  /* Some engines measure inside a zoomed box in its own units. */
  const rect = (r: Range | Element) => { const a = r.getBoundingClientRect(), s = scroller.getBoundingClientRect(), k = scroller.clientWidth / (page.getBoundingClientRect().width || 1); return { top: a.top * k - s.top, bottom: a.bottom * k - s.top, left: a.left * k - s.left, width: a.width * k }; };
  const go = (y: number) => scroller.scrollTo({ top: y, behavior: calm() || Math.abs(y - scroller.scrollTop) > scroller.clientHeight * 3 ? 'instant' : 'smooth' });
  const zoomTo = (n: number) => {
    n = Math.min(3, Math.max(.6, n)); if (Math.abs(n - z) < .001) return; closePop(); const s = scroller.getBoundingClientRect(), at = root.elementsFromPoint(s.left + s.width / 2, s.top + 90).find(e => body.contains(e) && e !== body), was = at && rect(at).top, h = at && rect(at).bottom - rect(at).top;
    z = n; setZoom(); if (at && scroller.scrollTop > 4) { const r = rect(at); scroller.scrollTop += r.top - (90 - (90 - was!) / (h || 1) * (r.bottom - r.top)); }
  };

  /* Notes come to the reader; other links go there. */
  let pop: HTMLElement | null = null; const closePop = () => { pop?.remove(); pop = null; };
  const target = (h: string) => { const f = h.slice(1); let d = f; try { d = decodeURIComponent(f); } catch { /* as written */ } for (const k of [f, d]) { const e = root.getElementById(k) ?? body.querySelector(`a[name="${CSS.escape(k)}"]`); if (e) return e; } };
  const note = (a: Element, t: Element) => {
    const mark = `${a.getAttribute('role')} ${a.getAttribute('epub:type')} ${a.getAttribute('class')}`, says = a.textContent!.trim(); if (!(/noteref|footnote-?ref|fn-?ref/i.test(mark) || (REF.test(says) && (a.closest('sup') || a.querySelector('sup') || /foot|note|^fn/i.test(t.id))))) return null;
    const b = t.closest(BLOCK) ?? t; if (b === body || !body.contains(b) || b.contains(a) || !(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) || b.textContent!.trim().length < 2 || b.textContent!.length > 3000) return null; return b;
  };
  const openNote = (a: Element, b: Element) => {
    closePop(); pop = el('div', 'pop', root as unknown as Element); const d = el('div', 'doc', pop); d.dir = body.dir; const c = b.cloneNode(true) as Element; for (const l of c.querySelectorAll('a')) if (/backref|backlink/i.test(`${l.className} ${l.getAttribute('role')}`) || /^[\s↩︎↑^⏎]+$/.test(l.textContent!) && l.textContent!.trim()) l.remove(); for (const e of c.querySelectorAll('[id]')) e.removeAttribute('id');
    if (/^(li|td|dd|aside|div|section)$/.test(c.localName)) d.append(...c.childNodes); else { c.removeAttribute('id'); d.append(c); }
    const r = rect(a), W = scroller.clientWidth, H = scroller.clientHeight, w = pop.offsetWidth, h = pop.offsetHeight; pop.style.left = `${Math.max(16, Math.min(W - w - 16, r.left + r.width / 2 - w / 2))}px`; pop.style.top = `${r.top - h - 10 > 12 ? r.top - h - 10 : Math.min(H - h - 12, r.bottom + 10)}px`;
  };
  const show = (e: Element) => { for (let d = e.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true; go(scroller.scrollTop + rect(e).top - 64); const b = e.closest(`${BLOCK},h1,h2,h3,h4,h5,h6`) ?? e; if (b !== body) { b.classList.remove('here'); void (b as HTMLElement).offsetWidth; b.classList.add('here'); setTimeout(() => b.classList.remove('here'), 1700); } };
  root.addEventListener('click', ev => {
    const e = ev as MouseEvent, t = e.target as Element, a = t.closest('a'), h = a?.getAttribute('href') ?? a?.getAttribute('xlink:href'); if (!pop?.contains(t)) closePop();
    if (a) { e.preventDefault(); if (!h) return; if (h[0] === '#') { const to = target(h); if (!to) { if (h === '#' || h === '#top') go(0); return; } const n = note(a, to); if (n) openNote(a, n); else { closePop(); show(to); } } else if (/^(https?|mailto|tel):/i.test(h)) window.open(h, '_blank', 'noopener,noreferrer'); else if (!/^[a-z][a-z+.-]*:/i.test(h)) { let p = h.split(/[?#]/)[0]; try { p = decodeURIComponent(p); } catch { /* as written */ } ctx.read(p).then(b => { if (!gone && b?.length) ctx.enter(p, b); }, () => {}); } return; }
    const k = (t as HTMLElement).dataset?.img; if (k && v.images?.[k] && !getSelection()?.toString()) {   // the arrows then go through the pictures in the order of the page
      const all = [...new Set([...body.querySelectorAll<HTMLElement>('[data-img]')].map(e => e.dataset.img!).filter(x => v.images![x]))], file = (x: string) => { const { type, data } = v.images![x], n = x.split('/').pop()!; return { name: /\.\w{2,5}$/.test(n) ? n : `${n}.${type.split('/')[1]?.replace(/\+.*/, '') ?? 'png'}`, bytes: data }; }; let at = all.indexOf(k); const f = file(k);
      ctx.enter(f.name, f.bytes, all.length < 2 ? undefined : async by => file(all[at = (at + by + all.length) % all.length]));
    }
  });
  root.addEventListener('auxclick', e => { if ((e.target as Element).closest('a')) e.preventDefault(); });
  const esc = (e: KeyboardEvent) => { if (pop && e.key === 'Escape') { closePop(); e.stopImmediatePropagation(); e.preventDefault(); } }; addEventListener('keydown', esc, true);
  scroller.addEventListener('scroll', () => { places.set(ctx.bytes, { top: scroller.scrollTop, z }); if (pop) closePop(); }, { passive: true });
  scroller.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoomTo(z * Math.exp(-Math.max(-40, Math.min(40, e.deltaY)) * .008)); }, { passive: false });

  /* Find: the whole text once as one string, ranges only for what matched. */
  let index: { text: string; nodes: Text[]; at: number[] } | null = null, hits: Range[] = [], on = -1, asked = '';
  const words = () => { if (index) return index; const w = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), nodes: Text[] = [], at: number[] = [], parts: string[] = []; let n = 0, last: Element | null = null; for (let t = w.nextNode() as Text | null; t; t = w.nextNode() as Text | null) { const b = t.parentElement!.closest(`${BLOCK},h1,h2,h3,h4,h5,h6,pre,th,dt,figcaption,caption`); if (b !== last && n) { parts.push('\u0000'); n++; } last = b; nodes.push(t); at.push(n); parts.push(t.data); n += t.data.length; } return index = { text: parts.join(''), nodes, at }; };
  const marks = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights, H = (window as unknown as { Highlight?: new (...r: Range[]) => { priority: number } }).Highlight;
  const paint = () => { if (!marks || !H) { const s = getSelection(); s?.removeAllRanges(); if (hits[on]) s?.addRange(hits[on]); return; } if (!hits.length) { marks.delete('doc-find'); marks.delete('doc-find-on'); return; } marks.set('doc-find', new H(...hits)); if (hits[on]) { const h = new H(hits[on]); h.priority = 1; marks.set('doc-find-on', h); } };
  const find = (q: string, next?: boolean, prev?: boolean) => {
    if (q !== asked) {
      asked = q; hits = []; on = -1; closePop();
      if (q.trim()) {
        const { text, nodes, at } = words(), re = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s\\u00a0]+').replace(/['’]/g, "['’]").replace(/["“”]/g, '["“”]').replace(/-/g, '[-‐‑–]'), 'gi'); let i = 0;
        for (let m = re.exec(text); m && hits.length < MARKS; m = re.exec(text)) { const s = m.index, e = s + m[0].length; while (i + 1 < at.length && at[i + 1] <= s) i++; let j = i; while (j + 1 < at.length && at[j + 1] < e) j++; const r = document.createRange(); r.setStart(nodes[i], s - at[i]); r.setEnd(nodes[j], e - at[j]); if (nodes[i].parentElement!.getClientRects().length || nodes[i].parentElement!.closest('details')) hits.push(r); }
        let a = 0, b = hits.length; while (a < b) { const m = a + b >> 1; rect(hits[m]).bottom < 0 ? a = m + 1 : b = m; } on = hits.length ? a % hits.length : -1;
      }
    } else if (next && hits.length) on = (on + (prev ? -1 : 1) + hits.length) % hits.length;
    paint(); const h = hits[on]; if (h) { for (let d = h.startContainer.parentElement!.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true; const r = rect(h), H = scroller.clientHeight; if (r.top < 60 || r.bottom > H - 70) go(scroller.scrollTop + r.top - H * .36); } return hits.length;
  };

  /* Code gets its colours when there is time for it. */
  const code = [...body.querySelectorAll<HTMLElement>('pre')].map(p => ({ c: p.querySelector<HTMLElement>(':scope > code') ?? p, lang: /(?:^|\s)(?:language-|lang-|sourceCode\s+|src-)([\w+#-]+)/.exec(`${p.className} ${p.firstElementChild?.className ?? ''} ${p.getAttribute('lang') ?? ''}`)?.[1] })).filter(x => x.lang && !x.c.childElementCount);
  if (code.length) void (async () => {
    const [{ grammar, known }, { css }] = await Promise.all([import('./text-tokens.ts'), import('./text-theme.ts')]); if (gone) return; root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet([...css(dark).matchAll(/^\.t(\d+)\{(.*)\}$/gm)].map(m => `.doc .doc-t${m[1]}{${m[2]}}`).join('\n'))]; let left = 60000;
    for (const { c, lang } of code) { const id = known(lang), t = c.textContent!; if (!id || (left -= t.length) < 0) continue; const { tokens: k } = (await grammar(id))(t, null); if (gone) return; const f = document.createDocumentFragment(); for (let i = 0; i < k.length; i += 2) { const s = t.slice(k[i], k[i + 2] ?? t.length); if (!s) continue; if (k[i + 1]) { const e = document.createElement('span'); e.className = `doc-t${k[i + 1]}`; e.textContent = s; f.append(e); } else f.append(s); } if (f.textContent === t) { c.replaceChildren(f); index = null; } await new Promise(r => setTimeout(r)); }
    if (asked) { const q = asked; asked = ''; find(q); }
  })().catch(e => console.info('[doc] code', String(e)));

  const by = (n: number) => scroller.scrollBy({ top: n, behavior: calm() ? 'instant' : 'smooth' });
  return {
    find, zoom: k => zoomTo(typeof k === 'number' ? z * (k > 1 ? 1.12 : 1 / 1.12) : 1),
    key: e => { if (root.activeElement === scroller) return; const H = scroller.clientHeight - 60, n = ({ ' ': e.shiftKey ? -H : H, PageDown: H, PageUp: -H, ArrowDown: 60, ArrowUp: -60, Home: -1e9, End: 1e9 } as Record<string, number>)[e.key]; if (n === undefined) return; scroller.focus({ preventScroll: true }); by(n); return true; },
    dispose() { gone = true; ro.disconnect(); removeEventListener('keydown', esc, true); fonts.forEach(f => document.fonts.delete(f)); if (hits.length) { marks?.delete('doc-find'); marks?.delete('doc-find-on'); } },
  };
};
export default mount;
