// A few facts each, set like a good index card. One card is shown whole; many become a wall, and each opens.
import { el, type Mount } from '../core/host.ts';
import type { View } from '../core/types.ts';
import { Find, HITS, leave, linked } from './mail-find.ts';

type Card = Extract<View, { kind: 'cards' }>['cards'][number];
const CSS = `.cards{background:var(--desk);scrollbar-width:thin;scrollbar-color:var(--faint) transparent;--card:#fff;--rim:0 0 0 .5px rgb(0 0 0/.07),0 1px 2px rgb(0 0 0/.05)}
@media (prefers-color-scheme:dark){.cards{--card:#232326;--rim:0 0 0 .5px rgb(255 255 255/.07),0 1px 2px rgb(0 0 0/.3)}}
.cards-few{min-height:100%;display:flex;flex-wrap:wrap;gap:24px;padding:48px 24px;justify-content:center;align-items:flex-start;align-content:center}
.cards-full{box-sizing:border-box;width:min(460px,100%);background:var(--card);border-radius:18px;overflow:hidden;box-shadow:var(--rim),0 24px 56px -20px rgb(0 0 0/.22);user-select:text;-webkit-user-select:text;cursor:auto}
.cards-full .in{padding:30px 32px 32px}
.cards-top{display:flex;gap:20px;align-items:center;margin-bottom:22px}.cards-top:last-child{margin-bottom:0}
.cards-full h1{margin:0;flex:1;min-width:0;font-size:24px;line-height:1.2;font-weight:600;letter-spacing:-.018em;overflow-wrap:anywhere;text-wrap:balance}
.cards-pic{display:block;object-fit:cover;flex:none;border-radius:14px;width:76px;height:76px}.cards-pic.pix{image-rendering:pixelated}
.cards-pic.wide{width:100%;height:auto;max-height:46vh;border-radius:0;object-fit:contain;background:var(--wash)}
.cards-full dl{margin:0;display:grid;grid-template-columns:fit-content(38%) minmax(0,1fr)}
.cards-full dl>*{padding:8px 0;border-top:.5px solid var(--line)}
.cards-full dt{color:var(--soft);overflow-wrap:anywhere;padding-right:20px}.cards-full dd{margin:0;overflow-wrap:anywhere;white-space:pre-wrap;font-variant-numeric:tabular-nums}
.cards-full .note{grid-column:1/-1}.cards-full .code{font:11.5px/1.6 var(--mono)}
.cards a{color:inherit;text-decoration:underline;text-decoration-color:var(--faint);text-underline-offset:2px;cursor:pointer}.cards a:hover{text-decoration-color:currentColor}
.cards-wall{position:relative;margin:0 auto;max-width:1680px}
.cards-one{all:unset;position:absolute;display:flex;flex-direction:column;justify-content:flex-start;align-items:stretch;box-sizing:border-box;padding:16px 18px;background:var(--card);border-radius:14px;box-shadow:var(--rim);overflow:hidden;transition:box-shadow .2s var(--ease)}
.cards-one:hover{box-shadow:var(--rim),0 10px 28px -10px rgb(0 0 0/.2)}.cards-one:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.cards-one .cards-top{flex:none;gap:12px;margin:0 0 8px;height:40px}.cards-one .cards-pic{width:40px;height:40px;border-radius:10px}
.cards-one b{flex:1;min-width:0;font-size:14px;line-height:18px;font-weight:600;letter-spacing:-.005em;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
.cards-one p{margin:0;flex:none;display:flex;gap:10px;height:21px;line-height:21px;white-space:nowrap}.cards-one p span{color:var(--soft);flex:none;max-width:45%;overflow:hidden;text-overflow:ellipsis}.cards-one p i{font-style:normal;min-width:0;overflow:hidden;text-overflow:ellipsis}
.cards-over{position:absolute;inset:0;overflow:auto;display:grid;place-items:center;padding:32px 20px;background:color-mix(in srgb,var(--desk) 78%,transparent);outline:none}
.cards-none{position:absolute;inset:0;display:grid;place-items:center;color:var(--faint)}${HITS}`;

const HEX = /^(?:[\da-f]{2}[:\s-]?){10,}$/i, TEL = /^\+?[\d\s().-]{6,}$/, CALL = /phone|mobile|cell|tel|home|work|fax|main|iphone/i, flatten = (s: string) => s.replace(/\s+/g, ' ').trim();

const mount: Mount<'cards'> = async (host, v, ctx) => {
  const list = v.cards; if (!list.length) throw new Error('no cards'); el('style', '', host, CSS); const page = el('div', 'scroll cards', host), calm = matchMedia('(prefers-reduced-motion: reduce)'); page.tabIndex = -1; page.addEventListener('click', leave);
  const urls = new Map<Card, Promise<string | HTMLCanvasElement>>();
  const picture = (c: Card, full: boolean): HTMLElement | null => {
    const b = c.image; if (!b) return null; const wide = full && b.w / b.h > 1.5 && b.w > 200, cls = `cards-pic${b.w && b.w <= 64 && b.h <= 64 ? ' pix' : ''}${wide ? ' wide' : ''}`;
    if (b.blob) { const i = el('img', cls); i.alt = ''; let u = urls.get(c); if (!u) urls.set(c, u = Promise.resolve(ctx.url(b.blob))); void u.then(s => { i.src = s as string; }); i.onerror = () => i.remove(); i.onload = () => { if (full && !b.w && i.naturalWidth / i.naturalHeight > 1.5 && i.naturalWidth > 200) { i.classList.add('wide'); i.closest('.cards-full')?.prepend(i); } }; return i; }
    const k = el('canvas', cls); k.width = b.w; k.height = b.h; void ctx.bitmap(b).then(m => { k.getContext('2d')?.drawImage(m, 0, 0); m.close(); }).catch(() => k.remove()); return k;
  };
  const head = (c: Card) => flatten(c.title || c.lines.find(l => l[1])?.[1] || '') || 'Untitled', lines = (c: Card) => c.lines.filter(([, x]) => String(x ?? '').trim() && (c.title || x !== c.lines.find(l => l[1])?.[1]));
  function full(c: Card) {
    const e = el('article', 'cards-full'), pic = picture(c, true), box = el('div', 'in', e), top = el('div', 'cards-top', box); if (pic?.classList.contains('wide')) e.prepend(pic); const title = el('h1', '', top, head(c)); if (!c.title && !c.lines.some(l => l[1])) title.dataset.skipFind = ''; if (pic && !pic.classList.contains('wide')) top.append(pic);
    const l = lines(c); if (l.length) { const d = el('dl', '', box); for (const [k, x] of l) { const t = String(x), code = HEX.test(t.trim()), note = !k || t.length > 240 && !code; if (k) el('dt', note ? 'note' : '', d, k); const v = el('dd', `${note ? 'note' : ''}${code ? ' code' : ''}`, d); if (k && note) { v.style.border = '0'; v.style.paddingTop = '0'; } if (TEL.test(t) && CALL.test(k)) { const a = el('a', '', v, t); a.href = `tel:${t.replace(/[^\d+]/g, '')}`; } else v.append(...linked(t)); } }
    return e;
  }

  if (list.length <= 4) {
    const few = el('div', 'cards-few', page); few.append(...list.map(full)); const find = new Find(few); if (list.length === 1) { const r = few.firstElementChild!.getBoundingClientRect(); ctx.shape(r.width + 96, Math.min(900, r.height + 96)); }
    return { find: (q, n, b) => find.go(q, n, b), zoom: by => { page.style.setProperty('zoom', by === 'fit' || by === 'actual' ? '1' : String(Math.max(.5, Math.min(3, +(page.style.getPropertyValue('zoom') || 1) * by)))); }, dispose: () => find.dispose() };
  }

  /* The wall. Every row is as tall as its fullest card, so what is out of sight need not exist. */
  const wall = el('div', 'cards-wall', page), none = el('div', 'cards-none', host, 'Nothing found'); none.hidden = true; none.style.display = 'none'; const short = list.map(c => lines(c).filter(([, x]) => !HEX.test(String(x).trim())).slice(0, 4)), words = list.map(c => `${c.title ?? ''}\n${c.lines.map(l => l.join(' ')).join('\n')}`.toLowerCase());
  let shown = list.map((_, i) => i), cols = 1, cw = 0, W = 0, H = 0, big = 1, tops: number[] = [], raf = 0; const GAP = 14, live = new Map<number, HTMLElement>();
  const tall = (i: number) => 32 + 40 + (short[i].length ? 8 + short[i].length * 21 : 0);
  function lay() {
    W = wall.clientWidth || page.clientWidth; H = page.clientHeight; const m = W < 600 ? 14 : 28, w = W - 2 * m; cols = Math.max(1, Math.floor((w + GAP) / (272 * big + GAP))); cw = (w - GAP * (cols - 1)) / cols; tops = [m]; for (let r = 0; r * cols < shown.length; r++) { let h = 0; for (let i = r * cols; i < Math.min(shown.length, (r + 1) * cols); i++) h = Math.max(h, tall(shown[i])); tops.push(tops[r] + h + GAP); }
    wall.style.height = `${tops.at(-1)! - GAP + m}px`; none.style.display = shown.length ? 'none' : ''; none.hidden = !!shown.length; live.forEach(e => e.remove()); live.clear(); draw(); wall.dataset.m = String(m);
  }
  function draw() {
    const a = page.scrollTop - 300, z = a + H + 600, m = tops[0]; let lo = 0, hi = tops.length - 1; while (lo < hi) { const k = lo + hi + 1 >> 1; tops[k] <= a ? lo = k : hi = k - 1; } const keep = new Set<number>();
    for (let r = lo; r < tops.length - 1 && tops[r] < z; r++) for (let n = r * cols; n < Math.min(shown.length, (r + 1) * cols); n++) { keep.add(n); if (live.has(n)) continue; const e = small(shown[n]); e.dataset.n = String(n); e.style.cssText = `left:${m + (n % cols) * (cw + GAP)}px;top:${tops[r]}px;width:${cw}px;height:${tops[r + 1] - tops[r] - GAP}px`; live.set(n, e); wall.append(e); }
    live.forEach((e, n) => { if (!keep.has(n)) { e.remove(); live.delete(n); } });
  }
  function small(i: number) { const c = list[i], e = el('button', 'cards-one'), top = el('div', 'cards-top', e); el('b', '', top, head(c)); const p = picture(c, false); if (p) top.append(p); for (const [k, x] of short[i]) { const l = el('p', '', e); if (k) el('span', '', l, k); el('i', '', l, flatten(String(x).slice(0, 200))); } return e; }
  page.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); }, { passive: true }); wall.addEventListener('click', e => { const b = (e.target as Element).closest<HTMLElement>('.cards-one'); if (b) show(+b.dataset.n!, b); });

  let over: HTMLElement | null = null, opened = -1, query = '';
  function show(n: number, from?: HTMLElement, focus = true) {
    opened = n;
    over?.remove(); const o = over = el('div', 'cards-over cards', host), c = full(list[shown[n]]); o.append(c); o.tabIndex = -1; if (focus) o.focus({ preventScroll: true });
    o.addEventListener('click', e => { leave(e); if (e.target === o) shut(); }); o.addEventListener('keydown', e => { if (e.metaKey || e.ctrlKey) return; const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0; if (d) { const t = Math.max(0, Math.min(shown.length - 1, n + d)); if (t !== n) { const r = Math.floor(t / cols); if (tops[r] < page.scrollTop || tops[r + 1] > page.scrollTop + H) { page.scrollTop = tops[r] - H / 3; draw(); } show(t); } } else if (e.key === 'Escape' || e.key === ' ') shut(); else return; e.preventDefault(); e.stopPropagation(); });
    if (from && !calm.matches) { const a = from.getBoundingClientRect(), b = c.getBoundingClientRect(), k = a.width / b.width; c.style.transformOrigin = '0 0'; c.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${k})`, clipPath: `inset(0 0 ${Math.max(0, b.height - a.height / k)}px 0 round 18px)` }, { transform: 'none', clipPath: 'inset(0 0 0 0 round 18px)' }], { duration: 340, easing: 'cubic-bezier(.22,1,.36,1)' }); o.animate([{ backgroundColor: 'transparent' }, {}], { duration: 240 }); }
  }
  function shut() { const o = over; if (!o) return; over = null; opened = -1; page.focus({ preventScroll: true }); if (calm.matches) return o.remove(); o.style.pointerEvents = 'none'; o.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: 'forwards' }).onfinish = () => o.remove(); }
  const ro = new ResizeObserver(() => { if (page.clientWidth !== W || page.clientHeight !== H) lay(); }); lay(); ro.observe(page);
  return {
    // Finding narrows the wall to the cards that match.
    find(q, next, back) {
      if (query !== q) {
        query = q; over?.remove(); over = null; opened = -1;
        const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
        shown = list.map((_, i) => i).filter(i => terms.every(w => words[i].includes(w)));
        page.scrollTop = 0; lay();
      }
      if (next && q.trim() && shown.length) {
        const i = opened < 0 ? (back ? shown.length - 1 : 0) : (opened + (back ? -1 : 1) + shown.length) % shown.length;
        show(i, undefined, false);
      }
      return q ? shown.length : undefined;
    },
    zoom(by) { big = by === 'fit' || by === 'actual' ? 1 : Math.max(.7, Math.min(3, big * by)); lay(); },
    dispose() { ro.disconnect(); cancelAnimationFrame(raf); },
  };
};
export default mount;
