// A letter. Nothing in it can run, phone home or leave its place.
import DOMPurify from 'dompurify';
import { size } from '../core/bytes.ts';
import { el, type Mount } from '../core/host.ts';
import { Find, HITS, leave, linked } from './mail-find.ts';

const CSS = `.mail{background:var(--bg);scrollbar-width:thin;scrollbar-color:var(--faint) transparent}
.mail-sheet{box-sizing:border-box;max-width:760px;margin:0 auto;padding:56px 40px 104px;min-height:100%}
.mail h1{margin:0 0 22px;font-size:28px;line-height:1.2;font-weight:600;letter-spacing:-.02em;text-wrap:balance;overflow-wrap:anywhere}
.mail-who{display:flex;gap:4px 16px;justify-content:space-between;flex-wrap:wrap;font-size:14px}.mail-who b{font-weight:600}.mail-who span,.mail-to{color:var(--soft)}.mail-who time{color:var(--soft);font-variant-numeric:tabular-nums}
.mail-to{margin-top:2px;overflow-wrap:anywhere}.mail-to button{all:unset;color:var(--soft)}.mail-to button:hover{color:var(--ink)}.mail-to button:focus-visible{outline:2px solid var(--accent);border-radius:3px}
.mail-files{display:flex;flex-wrap:wrap;gap:8px;margin-top:20px}
.mail-file{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:10px;height:44px;max-width:100%;padding:0 14px 0 6px;border-radius:12px;background:var(--wash);transition:background .15s}.mail-file:hover{background:var(--line)}.mail-file:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.mail-file div{flex:none;width:32px;height:32px;border-radius:7px;overflow:hidden;display:grid;place-items:center;color:var(--soft)}.mail-file img{width:100%;height:100%;object-fit:cover}.mail-file b{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mail-file span{color:var(--soft);white-space:nowrap}
.mail-line{height:.5px;background:var(--line);margin:24px 0 28px}.mail-note{margin-top:32px;color:var(--faint);font-size:12px}
@media (max-width:600px){.mail-sheet{padding:32px 20px 96px}.mail h1{font-size:23px}}${HITS}`;
const BODY = `:host{all:initial;display:block;contain:content;color:var(--ink);font:15px/1.6 var(--sans);-webkit-font-smoothing:antialiased;user-select:text;-webkit-user-select:text;cursor:auto}
.body{overflow-wrap:anywhere}.body.plain{white-space:pre-wrap}.body.grid{font:12.5px/1.55 var(--mono);white-space:pre;overflow-x:auto;overflow-wrap:normal}
:where(a){color:var(--accent);text-underline-offset:2px;cursor:pointer}:where(.plain a){text-decoration-color:color-mix(in srgb,currentColor 35%,transparent)}:where(img){max-width:100%;height:auto}:where(p){margin:0 0 1em}:where(blockquote){margin:0 0 1em;padding-left:18px;color:var(--soft)}:where(pre,code){font-family:var(--mono);font-size:.9em}:where(pre){white-space:pre-wrap}:where(.paper p){margin:1em 0}:where(hr){border:0;border-top:.5px solid var(--line)}
.body.paper{color:#000;background:#fff;color-scheme:light;font:14px/1.45 Arial,Helvetica,sans-serif;overflow-wrap:break-word;--soft:#666;--line:rgb(0 0 0/.1);--accent:#0a5cd8}
.any-gone{display:inline-grid;place-items:center;box-sizing:border-box;vertical-align:middle;overflow:hidden;border-radius:4px;background:rgb(128 128 128/.1);color:rgb(128 128 128);font:12px/1.35 var(--sans);text-align:center;max-width:100%;padding:6px}
details>summary{list-style:none;display:inline-grid;place-items:center;width:34px;height:16px;border-radius:8px;background:rgb(128 128 128/.16);color:rgb(128 128 128);margin:12px 0}summary::-webkit-details-marker{display:none}summary:hover{background:rgb(128 128 128/.28)}summary:focus-visible{outline:2px solid var(--accent)}
.quote,.sign{color:var(--soft)}.plain .quote{padding-left:18px}${HITS}`;
const DOTS = '<svg width="14" height="4" viewBox="0 0 14 4" fill="currentColor" aria-label="Earlier messages"><circle cx="2" cy="2" r="1.5"/><circle cx="7" cy="2" r="1.5"/><circle cx="12" cy="2" r="1.5"/></svg>', FILE = '<svg width="18" height="20" viewBox="0 0 18 20" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><path d="M3 1.7h7.2L15.3 7v9.8a1.5 1.5 0 0 1-1.5 1.5H4.2a1.5 1.5 0 0 1-1.5-1.5V3.2A1.5 1.5 0 0 1 4.2 1.7"/><path d="M10 1.9V7h5.1"/></svg>';
const PIC = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;

/** Styles that cannot fetch. Escapes are undone first, because "u\\72l(" is a url too. */
export function quiet(css: string): string {
  return css.replace(/\/\*[\s\S]*?(\*\/|$)/g, '').replace(/\\([\da-f]{1,6})\s?/gi, (_, h: string) => { const c = parseInt(h, 16); return c > 31 && c < 0x110000 && c !== 92 ? String.fromCodePoint(c) : ' '; }).replace(/\\/g, '')
    .replace(/@import[^;]*(;|$)/gi, '').replace(/@font-face\s*\{[^}]*(\}|$)/gi, '').replace(/url\(\s*(["']?)(?!\s*["']?\s*data:image\/)[^)]*(\)|$)/gi, 'none').replace(/(-webkit-)?(image-set|cross-fade|image|src)\s*\(/gi, 'none(').replace(/:host(-context)?\b|::slotted\b/gi, '.none').replace(/prefers-color-scheme\s*:\s*dark/gi, 'prefers-color-scheme:none').replace(/(^|[},\s>])(html|body|:root)(?=[\s,{.:#[>])/gi, '$1.body');
}
let gone = 0; const clean = DOMPurify(window);
clean.addHook('uponSanitizeAttribute', (n, d) => {
  const a = d.attrName, v = d.attrValue; if (a === 'style') { d.attrValue = quiet(v); return; }
  if (n.localName === 'a' && a === 'href') { if (!/^\s*(https?:|mailto:|tel:)/i.test(v)) d.keepAttr = false; return; }
  if (n.localName === 'img' && a === 'src') { if (!/^\s*(data:image\/|cid:)/i.test(v)) { d.keepAttr = false; if (/^\s*(https?:)?\/\//i.test(v) && !(parseInt(n.getAttribute('width') ?? '') <= 3 || parseInt(n.getAttribute('height') ?? '') <= 3)) gone++; } return; }
  if (/src|href|background|poster|data|action|ping/i.test(a) && a !== 'data-any' || /url\s*\(|\\/i.test(v)) d.keepAttr = false;
});
const people = (s = '') => (s.match(/(?:"[^"]*"|<[^>]*>|[^,;"<])+/g) ?? []).map(p => { const m = /^(.*?)<([^>]*)>\s*$/s.exec(p.trim()); return m ? { name: m[1].trim().replace(/^["']|["']$/g, ''), at: m[2].trim() } : { name: '', at: p.trim().replace(/^["']|["']$/g, '') }; }).filter(p => p.name || p.at);
const when = (s: string) => { const t = /\d{4}/.test(s) && /\d:\d\d/.test(s) ? Date.parse(s) : NaN; return Number.isNaN(t) ? s : new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeStyle: 'short' }).format(t); };

const mount: Mount<'mail'> = async (host, v, ctx) => {
  el('style', '', host, CSS); const page = el('div', 'scroll mail text-ok', host), sheet = el('article', 'mail-sheet', page), top = el('header', '', sheet); page.addEventListener('click', leave);
  const subject = el('h1', '', top, v.subject?.trim() || 'No subject'); if (!v.subject?.trim()) subject.dataset.skipFind = ''; const from = people(v.from)[0], who = el('div', 'mail-who', top), left = el('div', '', who); if (from) { el('b', '', left, from.name || from.at); if (from.name && from.at) el('span', '', left, `  ${from.at}`).style.whiteSpace = 'pre-wrap'; }
  if (v.date) { const t = el('time', '', who, when(v.date)); t.title = v.date; }
  const to = people(v.to); if (to.length) { const p = el('div', 'mail-to', top), say = (l: typeof to) => l.map(x => x.name || x.at).join(', '); p.title = to.slice(0, 40).map(x => x.name ? `${x.name} <${x.at}>` : x.at).join('\n'); if (to.length <= 4) p.textContent = `to ${say(to)}`; else { p.textContent = `to ${say(to.slice(0, 3))} `; const b = el('button', '', p, `and ${to.length - 3} more`); b.onclick = () => { p.textContent = `to ${say(to)}`; }; } }
  const files = (v.attachments ?? []).filter(a => !a.dir); if (files.length) {
    const box = el('div', 'mail-files', top); for (const a of files) {
      const b = el('button', 'mail-file', box), icon = el('div', '', b), name = a.path.split('/').pop()!; icon.innerHTML = FILE; el('b', '', b, name); const s = el('span', '', b, a.size === undefined ? '' : size(a.size)); b.title = name;
      b.onclick = async () => { try { let at = files.indexOf(a); ctx.enter(a.path, await ctx.read(a.path), files.length < 2 ? undefined : async by => { at = (at + by + files.length) % files.length; const f = files[at]; return ctx.read(f.path).then(bytes => ({ name: f.path, bytes }), () => null); }); } catch { s.textContent = 'cannot be read'; } };
      if (PIC.test(name) && (a.size ?? 0) < 8e6 && files.length < 60) void ctx.read(a.path).then(d => { const i = el('img'); i.alt = ''; i.onload = () => icon.replaceChildren(i); i.src = ctx.url({ type: /svg$/i.test(name) ? 'image/svg+xml' : '', data: d }); }).catch(() => {});
    }
  }
  el('div', 'mail-line', sheet); const out = el('div', '', sheet), root = out.attachShadow({ mode: 'open' }); root.append(el('style', '', undefined, BODY)); const body = el('div', 'body'); root.append(body); let fit = () => {};
  const fold = (first: Node, last?: Node | null) => { const d = document.createElement('details'), s = document.createElement('summary'); s.innerHTML = DOTS; first.parentNode!.insertBefore(d, first); d.append(s); for (let n: Node | null = first; n && n !== last;) { const x: Node | null = n.nextSibling; d.append(n); n = x; } };

  if (v.html?.trim()) {
    gone = 0; const raw = v.html, doc = new DOMParser().parseFromString(raw, 'text/html'), b = doc.body, css = [...doc.querySelectorAll('style')].map(s => quiet(s.textContent ?? '')).join('\n'), back = quiet(b.style.backgroundColor || b.getAttribute('bgcolor') || '');
    const f = clean.sanitize(b.innerHTML, { RETURN_DOM_FRAGMENT: true, USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'audio', 'video', 'picture', 'source', 'link', 'meta', 'base', 'dialog'], FORBID_ATTR: ['srcset', 'id', 'autofocus', 'contenteditable', 'popover'] }) as unknown as DocumentFragment;
    for (const i of f.querySelectorAll('img')) {
      const s = i.getAttribute('src') ?? ''; if (/^\s*data:/i.test(s)) continue;
      if (/^\s*cid:/i.test(s)) {
        i.removeAttribute('src');
        let key = '';
        try { key = decodeURIComponent(s.trim().slice(4).replace(/%(?![\da-f]{2})/gi, '%25')); } catch { /* show the alt text for a damaged ID */ }
        if (key) {
          const a = files.find(a => a.path === key || a.path.endsWith(`/${key}`) || key.startsWith(`${a.path.split('/').pop()}@`));
          const d = await ctx.read(a?.path ?? key).catch(() => null);
          if (d) { i.src = ctx.url({ type: '', data: d }); continue; }
        }
      }
      // Pictures from the web tell the sender when and where the letter was read. Their place is kept.
      const w = parseInt(i.getAttribute('width') || i.style.width), h = parseInt(i.getAttribute('height') || i.style.height), alt = (i.getAttribute('alt') ?? '').trim(); if (w <= 3 || h <= 3) { i.remove(); continue; } const pct = /%/.test(i.getAttribute('width') || i.style.width || ''); if (!alt && !(w >= 24 && h >= 24)) { i.remove(); continue; } const g = document.createElement('span'); g.className = 'any-gone'; g.textContent = alt; if (w >= 24 && !pct) g.style.width = `${w}px`; if (h >= 24) { g.style.height = `${h}px`; if (h < 34) g.style.padding = '2px 6px'; } i.replaceWith(g);
    }
    for (const a of f.querySelectorAll('a[href]')) (a as HTMLAnchorElement).title = a.getAttribute('href')!;
    // A letter with colours of its own was drawn for white paper, and stays on it.
    const drawn = !!back || /bgcolor\s*=|background(-color)?\s*:|<font[^>]+color|[^-\w]color\s*[:=]/i.test(raw); if (drawn) { body.classList.add('paper'); if (back) body.style.backgroundColor = back; if (ctx.dark || back) { out.style.borderRadius = '14px'; body.style.padding = '24px'; out.style.margin = '0 -24px'; } }
    if (css.trim()) root.insertBefore(el('style', '', undefined, css), body); body.append(f);
    const q = [...body.querySelectorAll('.gmail_quote,blockquote[type=cite]')].find(e => !e.parentElement!.closest('.gmail_quote,blockquote[type=cite]')); if (q) { const r = document.createRange(); r.setStart(body, 0); r.setEndBefore(q); const before = r.toString().trim(); r.setStartAfter(q); r.setEndAfter(body.lastChild!); if (before && r.toString().trim().length < 200) fold(q, q.nextSibling); }
    fit = () => { body.style.setProperty('zoom', '1'); const w = body.scrollWidth, c = body.clientWidth; if (w > c + 2 && c) body.style.setProperty('zoom', String(Math.max(.4, c / (w + (parseFloat(getComputedStyle(body).paddingRight) || 0))))); };
  } else if (v.text?.trim()) {
    const L = v.text.replace(/\r\n?/g, '\n').replace(/\s+$/, '').split('\n'), drawn = L.filter(l => /\S {3,}\S.* {3,}\S|[\u2500-\u257f]{2}|^\s*[|+][-=|+ ].*[|+]\s*$/.test(l)).length > 2; body.classList.add(drawn ? 'grid' : 'plain');
    let last = L.length; while (last && (/^\s*>/.test(L[last - 1]) || !L[last - 1].trim())) last--; let cut = last; if (cut < L.length) { for (let k = 1; k <= 3 && cut - k >= 0; k++) if (/:\s*$/.test(L[last - 1]) && /^(on|le|el|am|il|em|op|den|w dniu)\b|\d{4}/i.test(L[last - k]) && L[last - k].trim()) { cut = last - k; break; } if (!L.slice(0, cut).some(l => l.trim())) cut = L.length; }
    let mode = '', run: string[] = [], sign = false, tail: HTMLElement | null = null; const flush = () => { if (!run.length) return; const e = el('div', mode); e.append(...linked(run.join('\n') + (run.at(-1) ? '' : '\n'))); body.append(e); run = []; };
    L.forEach((l, i) => { if (i === cut) { flush(); tail = el('div', 'quote'); } const bare = drawn ? l : l.replace(/^\s*> ?/, ''); if (tail) { run.push(bare); return; } if (/^-- ?$/.test(l)) sign = true; const m = sign ? 'sign' : /^\s*>/.test(l) ? 'quote' : ''; if (m !== mode) { flush(); mode = m; } run.push(m === 'quote' ? bare : l); });
    if (tail) { (tail as HTMLElement).append(...linked(run.join('\n'))); body.append(tail); fold(tail); } else flush();
  } else { body.dataset.skipFind = ''; body.textContent = 'This message has no text.'; body.style.color = 'var(--soft)'; }
  if (gone && v.html) el('div', 'mail-note', sheet, gone === 1 ? 'One picture from the web was not loaded.' : `${gone} pictures from the web were not loaded.`);
  let big = 1; const ro = new ResizeObserver(() => fit()); fit(); ro.observe(sheet); const find = new Find(top, body);
  return { find: (q, n, b) => find.go(q, n, b), zoom(by) { big = by === 'fit' || by === 'actual' ? 1 : Math.max(.6, Math.min(3, big * by)); sheet.style.setProperty('zoom', String(big)); }, key(e) { if (e.key === ' ') { page.scrollBy({ top: (e.shiftKey ? -1 : 1) * page.clientHeight * .85, behavior: 'smooth' }); return true; } }, dispose() { ro.disconnect(); find.dispose(); } };
};
export default mount;
