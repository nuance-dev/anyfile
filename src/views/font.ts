// A specimen sheet: the name set as large as it goes, a passage at reading sizes, then every character. All of it can be typed over.
import { el, type Mount } from '../core/host.ts';
import { LOOSE, NOTHING, fromPaths, fromPixels, nothing, type Made } from './font-make.ts';
import { look, type Known } from './font-sfnt.ts';
import { WORDS, block } from './font-words.ts';

const CSS = `.font{background:var(--bg);scrollbar-width:thin;scrollbar-color:var(--faint) transparent;overflow-anchor:none}
.font-set{font-family:var(--f);font-synthesis:none;font-variation-settings:var(--v,normal);font-optical-sizing:none}
.font-pad{padding:0 var(--m)}
.font-hero,.font-words{user-select:text;-webkit-user-select:text;cursor:text;outline:none;caret-color:var(--accent);white-space:pre-wrap;overflow-wrap:break-word}
.font-hero:focus-visible,.font-words:focus-visible{outline:none}
.font-hero{text-wrap:balance;margin:0;font-weight:400;font-kerning:normal}
.font-name{color:var(--soft);padding-top:28px;margin-bottom:-12px}
.font-rows{display:grid;gap:0 clamp(24px,4vw,56px);align-items:start}
.font-words{text-wrap:pretty}
.font-grid{position:relative;contain:layout style}
.font-row{position:absolute;left:var(--m);right:var(--m);display:grid}
.font-head{position:absolute;left:var(--m);right:var(--m);color:var(--soft);display:flex;align-items:flex-end;padding:0 0 12px;white-space:nowrap}
.font-cell{all:unset;box-sizing:border-box;position:relative;display:block;overflow:hidden;border-radius:10px;text-align:center;white-space:pre;transition:background .12s}
.font-cell:hover,.font-cell.hit{background:var(--wash)}.font-cell:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.font-cell span{display:inline-block}.font-cell i{position:absolute;inset:auto 0 6px;font:10px/1 var(--sans);color:var(--soft);opacity:0;transition:opacity .12s;font-variant-numeric:tabular-nums}.font-cell:hover i{opacity:1}
.font-one{position:absolute;inset:0;background:var(--bg);outline:none;overflow:hidden;cursor:default}
.font-one:focus-visible{outline:none}
.font-big{position:absolute;white-space:pre;transform-origin:0 0;line-height:1}
.font-rule{position:absolute;left:0;right:0;height:1px;background:var(--line)}
.font-foot{position:absolute;left:0;right:0;bottom:64px;display:flex;justify-content:center;gap:18px;color:var(--soft);font-variant-numeric:tabular-nums}
.font-foot button{all:unset;color:var(--ink)}.font-foot button:focus-visible{outline:2px solid var(--accent);outline-offset:4px;border-radius:4px}`;

let turn = 0;
/** Safari draws boxes for the newer colour letters. Without their colour table it draws the same shapes in ink. */
function plain(b: Uint8Array): Uint8Array {
  if (globalThis.CSS.supports('font-tech(color-COLRv1)') || b.length < 12) return b; const d = new DataView(b.buffer, b.byteOffset, b.length), sig = d.getUint32(0), n = d.getUint16(4); if (sig !== 0x10000 && sig !== 0x4f54544f && sig !== 0x74727565 || 12 + n * 16 > b.length) return b;
  for (let i = 0, p = 12; i < n; i++, p += 16) if (d.getUint32(p) === 0x434f4c52) { const at = d.getUint32(p + 8); if (at + 2 > b.length || d.getUint16(at) !== 1) return b; const o = b.slice(), w = new DataView(o.buffer), m = n - 1, e = Math.floor(Math.log2(Math.max(1, m))); o.copyWithin(p, p + 16, 12 + n * 16); o.fill(0, 12 + m * 16, 12 + n * 16); w.setUint16(4, m); w.setUint16(6, 16 << e); w.setUint16(8, e); w.setUint16(10, m * 16 - (16 << e)); return o; }
  return b;
}
const SKIP = /[\p{Cc}\p{Cf}\p{Cs}\p{Z}\p{Variation_Selector}]/u, MARK = /\p{M}/u, U = (c: number) => c >= LOOSE ? `No. ${c - LOOSE + 1}` : `U+${c.toString(16).toUpperCase().padStart(4, '0')}`;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** For fonts that keep their list to themselves: whatever comes out as wide as the empty box is not there. */
function probe(family: string): number[] {
  const g = document.createElement('canvas').getContext('2d')!, out: number[] = []; g.font = `1000px ${family}`; const none = NOTHING * 1000, w = (a: number, z: number) => { let s = ''; for (let c = a; c < z; c++) s += String.fromCodePoint(c); return g.measureText(s).width; };
  for (let a = 0x20; a < 0x20000; a += 64) { if (a >= 0xd800 && a < 0xe000 || Math.abs(w(a, a + 64) - none * 64) < 1) continue; for (let c = a; c < a + 64; c++) if (!SKIP.test(String.fromCodePoint(c)) && Math.abs(w(c, c + 1) - none) > .5) out.push(c); }
  return out;
}

const mount: Mount<'font'> = async (host, v, ctx) => {
  const id = `af${++turn}`, faces: FontFace[] = [], give = async (name: string, data: BufferSource) => { const f = new FontFace(name, data); await f.load(); document.fonts.add(f); faces.push(f); };
  const ink = getComputedStyle(host).color.match(/\d+/g)!.slice(0, 3).map(Number) as [number, number, number];
  let known: Known = { axes: [], em: 1000 }, codes: number[] = [], nameless = new Set<number>(), px = 0, family = '', failed: unknown;
  const drop = () => faces.forEach(f => document.fonts.delete(f));
  try {
    await give(`${id}n`, nothing()); const make = async (m: Made) => { await give(id, m.bytes); codes = m.codes; nameless = m.nameless; px = m.px ?? 0; family = `${id},${id}n`; };
    if (v.blob) try {
      const b = plain(v.blob.data as Uint8Array); await give(id, b as BufferSource); family = `${id},${id}n`; known = await look(b).catch(() => null) ?? known; codes = known.codes?.length ? known.codes : probe(family);
      const rest = v.glyphs?.filter(g => g.code === undefined && g.d) ?? []; if (rest.length) { const m = fromPaths(rest, v.em, v.up); await give(`${id}x`, m.bytes); family = `${id},${id}x,${id}n`; codes = [...codes, ...m.codes]; nameless = m.nameless; }
    } catch (e) { failed = e; }
    const pix = v.bitmapGlyphs?.length ? v.bitmapGlyphs : null;
    if (!family && pix) { const at = v.glyphs?.length === pix.length ? v.glyphs.map(g => g.code) : null, clear = await Promise.all(pix.map(async b => { if (b.rgba || !b.blob) return b; const i = await ctx.bitmap(b), c = new OffscreenCanvas(i.width, i.height).getContext('2d')!; c.drawImage(i, 0, 0); return { w: i.width, h: i.height, rgba: c.getImageData(0, 0, i.width, i.height).data }; })); await make(fromPixels(clear, at, ink)); }
    if (!family && v.glyphs?.length) await make(fromPaths(v.glyphs, v.em, v.up));
    if (!family) throw failed ?? new Error('no glyphs');
  } catch (e) { drop(); throw e; }

  const have = new Set(codes), gauge = new OffscreenCanvas(1, 1).getContext('2d')!, blank = (c: number) => { const m = gauge.measureText(String.fromCodePoint(c)); return m.actualBoundingBoxRight + m.actualBoundingBoxLeft <= 0 && m.actualBoundingBoxAscent + m.actualBoundingBoxDescent <= 0; }; gauge.font = `200px ${family}`;
  // Icon fonts list letters they have no drawing for.
  const empty = new Set(codes.length < 12000 ? codes.filter(blank) : []), all = codes.filter(c => !empty.has(c) && !SKIP.test(String.fromCodePoint(c))); empty.forEach(c => have.delete(c)); const covers = (s: string) => { for (const c of s) if (!/\s/.test(c) && !have.has(c.codePointAt(0)!)) return false; return true; };
  const dot = have.has(0x25cc) ? '\u25cc' : '\u00a0', show = (c: number) => { const s = String.fromCodePoint(c); return MARK.test(s) ? dot + s : s; };
  el('style', '', host, CSS); const page = el('div', 'scroll font', host); page.style.setProperty('--f', family);

  /* What is set */
  const bare = (s: string) => covers(s) ? s : [...s].filter(c => /[\s\p{L}\p{M}\p{N}]/u.test(c) || have.has(c.codePointAt(0)!)).join(''), fits = (s: string) => covers(bare(s)) ? bare(s) : covers(bare(s.toUpperCase())) ? bare(s.toUpperCase()) : '';
  const texts = WORDS.filter(([k, t]) => covers(k) && fits(t)).map(([, t]) => fits(t)), name = (v.name || ctx.name.replace(/\.[^.]+$/, '')).trim(), own = /[\p{L}\p{N}]/u.test(name) ? fits(name) : '';
  const lead = (t: string) => /[\u3040-\u9fff\uac00-\ud7af]/.test(t) ? t.slice(0, 4) : t.split(/[\s፡]+/).slice(0, 2).join(' ').replace(/[,.،]$/, ''), some = () => { const l = all.filter(c => !MARK.test(String.fromCodePoint(c))), n = Math.min(6, l.length), s = Math.max(1, Math.floor(l.length / (n + 1))); return l.length ? Array.from({ length: n }, (_, i) => String.fromCodePoint(l[Math.min(l.length - 1, (i + (l.length > n ? 1 : 0)) * s)])).join('') : ''; };
  const title = own || (texts[0] ? lead(texts[0]) : some()); if (!title) { drop(); throw new Error('an empty font'); }
  if (!own) el('div', 'font-name font-pad', page, name);
  const type = (e: HTMLElement) => { e.contentEditable = 'plaintext-only'; if (e.contentEditable !== 'plaintext-only') e.contentEditable = 'true'; e.spellcheck = false; e.dir = 'auto'; e.addEventListener('keydown', k => { if (k.key === 'Escape') { e.blur(); k.stopPropagation(); } else if (!k.metaKey && !k.ctrlKey) k.stopPropagation(); }); e.addEventListener('paste', p => { const t = p.clipboardData?.getData('text/plain'); if (t && e.contentEditable === 'true') { p.preventDefault(); document.execCommand('insertText', false, t); } }); return e; };
  const pad = el('div', 'font-pad', page), hero = type(el('h1', 'font-set font-hero', pad, title)), rows = el('div', 'font-pad font-rows', page), blocks: HTMLElement[] = [];
  hero.ariaLabel = 'Type to try this font'; hero.addEventListener('input', () => fitHero()); hero.addEventListener('blur', () => { if (!hero.textContent!.trim()) { hero.textContent = title; fitHero(); } });

  /* Sizes */
  const dpr = devicePixelRatio, snap = (s: number) => px ? Math.max(1, Math.round(s * dpr / px)) * px / dpr : s, probeEl = el('span', 'font-set', page); probeEl.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font-size:100px;left:0;top:0;line-height:1;pointer-events:none';
  const at: Record<string, number> = Object.fromEntries(known.axes.map(a => [a.tag, a.def = a.tag === 'wght' && a.min <= 400 && a.max >= 400 ? 400 : a.def])), vary = (o: Record<string, number>) => Object.entries(o).map(([t, n]) => `"${t}" ${+n.toFixed(3)}`).join(',') || 'normal';
  const wide = (s: string) => { probeEl.textContent = s; return probeEl.getBoundingClientRect().width / 100; }, pen = new OffscreenCanvas(1, 1).getContext('2d')!; pen.font = `200px ${family}`;
  let zoom = 1, M = 0, VW = 0, VH = 0, widest: Record<string, number> | null = null;
  function fitHero() {
    const t = hero.innerText.replace(/\n$/, '') || title, W = VW - 2 * M, most = VH * .5;
    if (!widest) { widest = { ...at }; for (const a of known.axes) { let best = 0; for (const n of [a.def, a.min, a.max]) { probeEl.style.fontVariationSettings = vary({ ...widest, [a.tag]: n }); const w = wide('Hamburgefonstiv 0123'); if (w > best * 1.0001) { best = w; widest[a.tag] = n; } } } }
    // Measured at its widest, so the size holds still while an axis moves.
    probeEl.style.fontVariationSettings = vary(widest); const paras = t.slice(0, 2000).split('\n').map(p => (p.match(/[\u3040-\u9fff\uac00-\ud7af]|[^\s\u3040-\u9fff\uac00-\ud7af]+\s*|\s+/g) ?? ['']).map(wide)), long = Math.max(.1, ...paras.flat()), im = pen.measureText(t.replace(/\n/g, ' ')), up = Math.max(.3, im.actualBoundingBoxAscent / 200), low = Math.max(0, im.actualBoundingBoxDescent / 200), A = im.fontBoundingBoxAscent / 200, D = im.fontBoundingBoxDescent / 200, lh = px ? 1 : Math.max(.94, up + low + .03);
    const lines = (s: number) => paras.reduce((n, p) => { let x = 0, k = 1; for (const w of p) { if (x + w * s > W * .985 && x) { k++; x = 0; } x += w * s; } return n + k; }, 0); let a = 8, z = Math.min(W * .985 / long, 900); if (z < a) a = z; for (let i = 0; i < 22; i++) { const m = (a + z) / 2; ((lines(m) - 1) * lh + up + low) * m <= most ? a = m : z = m; }
    const s = px ? Math.max(1, Math.floor(a * dpr / px)) * px / dpr : a, over = px ? 0 : up - (lh / 2 + (A - D) / 2), under = px ? 0 : low - (lh / 2 - (A - D) / 2), top = Math.max(28, Math.min(72, VH * .08));
    hero.style.fontSize = `${s}px`; hero.style.lineHeight = String(lh); hero.style.marginLeft = `${px || lines(a) > 1 ? 0 : -Math.min(.06 * s, Math.max(0, -im.actualBoundingBoxLeft / 200 * s))}px`; pad.style.paddingTop = `${top + over * s}px`; pad.style.paddingBottom = `${Math.max(36, VH * .075) + under * s}px`;
  }
  function setWords() {
    rows.replaceChildren(); blocks.length = 0; if (!texts.length) return; const small = VW < 640, uniq = (l: number[]) => [...new Set(l.map(s => snap(s * zoom)))], put = (t: string, s: number) => { const e = type(el('p', 'font-set font-words', rows, t)); e.style.cssText = `margin:0 0 ${small ? 24 : 36}px;font-size:${s}px;line-height:${px ? 1.25 : s > 22 ? 1.3 : 1.5}`; blocks.push(e); };
    const one = texts.length === 1, sizes = one ? uniq(small ? [24, 15] : [28, 18, 13]) : [snap((small ? 19 : 20) * zoom)]; rows.style.gridTemplateColumns = small ? 'minmax(0,1fr)' : one ? ['1.7fr', '1.15fr', '.85fr'].slice(0, sizes.length).map(f => `minmax(0,${f})`).join(' ') : `repeat(${Math.min(3, texts.length)},minmax(0,1fr))`; if (one && sizes.length === 1) rows.style.gridTemplateColumns = 'minmax(0,46em)';
    if (one) sizes.forEach(s => put(texts[0], s)); else texts.slice(0, 9).forEach(t => put(t, sizes[0]));
  }

  /* Every character */
  const grid = el('div', 'font-grid', page), HEAD = 64; interface Sec { name: string; from: number; list: number[]; y: number }
  const secs: Sec[] = []; { let was = ''; all.forEach((c, i) => { const n = c >= LOOSE && nameless.has(c) ? '' : block(c); if (n !== was || !secs.length) { secs.push({ name: n, from: i, list: [], y: 0 }); was = n; } secs.at(-1)!.list.push(c); }); }
  const nice = secs.length > 1 && all.length > 60; let cols = 1, cell = 72, fs = 30, cw = 72; const live = new Map<string, HTMLElement>(); let hits = new Set<number>();
  function layGrid() {
    const W = VW - 2 * M; fs = px ? snap(Math.max(30, px * 1) * zoom) : 30 * zoom; if (px && fs > 96 * zoom && px / dpr < fs) fs = px / dpr; const maxw = px ? Math.min(W, Math.max(...all.slice(0, 256).map(c => wide(show(c)))) * fs) : 0; cell = Math.round(Math.max(fs * 2.4, 44, px ? fs + 36 : 0)); const min = Math.max(cell * (VW < 640 ? .84 : 1), maxw + 16); cols = Math.max(1, Math.floor(W / min)); cw = W / cols;
    let y = 0; for (const s of secs) { s.y = y; y += (nice ? HEAD : 0) + Math.ceil(s.list.length / cols) * cell + (nice ? 12 : 0); } grid.style.height = `${y + 72}px`; live.forEach(e => e.remove()); live.clear(); draw();
  }
  function draw() {
    const top = page.scrollTop - grid.offsetTop - 300, end = top + VH + 600, keep = new Set<string>(); let a = 0, z = secs.length - 1; while (a < z) { const m = a + z + 1 >> 1; secs[m].y <= top ? a = m : z = m - 1; }
    for (let i = a; i < secs.length && secs[i].y < end; i++) {
      const s = secs[i], y0 = s.y + (nice ? HEAD : 0); if (nice) { const k = `h${i}`; keep.add(k); if (!live.has(k)) { const h = el('div', 'font-head', grid, s.name || 'Without a character'); h.style.cssText = `top:${s.y}px;height:${HEAD}px`; live.set(k, h); } }
      for (let r = Math.max(0, Math.floor((top - y0) / cell)), n = Math.ceil(s.list.length / cols); r < n && y0 + r * cell < end; r++) { const k = `${i}.${r}`; keep.add(k); if (!live.has(k)) live.set(k, row(s, r, y0 + r * cell)); }
    }
    live.forEach((e, k) => { if (!keep.has(k)) { e.remove(); live.delete(k); } });
  }
  function row(s: Sec, r: number, y: number) {
    const e = el('div', 'font-row', grid); e.style.cssText = `top:${y}px;height:${cell}px;grid-template-columns:repeat(${cols},minmax(0,1fr))`;
    for (let i = r * cols; i < Math.min(s.list.length, (r + 1) * cols); i++) { const c = s.list[i], b = el('button', 'font-cell', e); b.tabIndex = -1; b.dataset.i = String(s.from + i); b.classList.toggle('hit', hits.has(c)); const g = el('span', 'font-set', b, show(c)); g.style.cssText = `font-size:${fs}px;line-height:${cell - (px ? cell - fs & 1 : 0)}px`; if (px) { const w = wide(show(c)) * fs; b.style.textAlign = 'left'; g.style.marginLeft = `${Math.round((cw - w) / 2 * dpr) / dpr - Math.round(((i - r * cols) * cw + M) % 1 * dpr) / dpr}px`; } el('i', '', b, U(c)); }
    return e;
  }
  grid.addEventListener('click', e => { const b = (e.target as Element).closest<HTMLElement>('.font-cell'); if (b) openOne(+b.dataset.i!, b); });
  let raf = 0; page.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); }, { passive: true });

  /* One character, as large as the window. */
  let one: { box: HTMLElement; i: number; from?: HTMLElement } | null = null;
  function openOne(i: number, from?: HTMLElement) {
    if (one) shut(true); const box = el('div', 'font-one', host); box.tabIndex = -1; one = { box, i, from }; box.addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey) return; const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? cols : e.key === 'ArrowUp' ? -cols : 0;
      if (d) { one!.i = Math.max(0, Math.min(all.length - 1, one!.i + d)); one!.from = undefined; paint(); } else if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter' && !(e.target as Element).matches('button')) shut(); else return; e.preventDefault(); e.stopPropagation();
    });
    box.addEventListener('click', e => { if (!(e.target as Element).closest('button')) shut(); }); paint(from?.firstElementChild ?? undefined); box.focus({ preventScroll: true });
  }
  function paint(from?: Element) {
    const { box, i } = one!, c = all[i], t = show(c), m = pen.measureText(t), k = 1 / 200, A = m.fontBoundingBoxAscent * k, D = m.fontBoundingBoxDescent * k, l = m.actualBoundingBoxLeft * k, r = m.actualBoundingBoxRight * k, up = Math.max(px ? 0 : .72, m.actualBoundingBoxAscent * k), low = px ? m.actualBoundingBoxDescent * k : Math.max(.22, m.actualBoundingBoxDescent * k); box.replaceChildren();
    const room = VH - 190; let s = Math.min(room / Math.max(.2, up + low), (VW - 2 * M) * .9 / Math.max(.2, l + r)); if (px) s = Math.max(1, Math.floor(s * dpr / px)) * px / dpr; const base = Math.round((VH - 56 - (up + low) * s) / 2 + up * s), y = base - (.5 + (A - D) / 2) * s, x = (VW - (r - l) * s) / 2;
    if (!px && c < LOOSE) for (const h of [0, known.x, known.cap]) if (h !== undefined) el('div', 'font-rule', box).style.top = `${Math.round(base - h / known.em * s)}px`;
    const g = el('div', 'font-set font-big', box, t); g.style.cssText = `font-size:${s}px;left:${Math.round(x)}px;top:${px ? Math.round(y) : y}px`;
    const foot = el('div', 'font-foot', box); if (!nameless.has(c)) { const b = el('button', '', foot, 'Copy'); b.onclick = () => { void navigator.clipboard?.writeText(String.fromCodePoint(c)).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1200); }); }; } el('span', '', foot, U(c)); if (!nameless.has(c)) el('span', '', foot, block(c));
    if (from && !calm.matches) { const f = from.getBoundingClientRect(), b = box.getBoundingClientRect(), k = fs / s, fy = f.top - b.top + f.height / 2; g.animate([{ transform: `translate(${f.left - b.left - x}px,${fy - .5 * fs - y}px) scale(${k})` }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.22,1,.36,1)' }); box.animate([{ backgroundColor: 'transparent' }, {}], { duration: 200 }); box.querySelectorAll('.font-rule,.font-foot').forEach(e => e.animate([{ opacity: 0 }, { opacity: 0, offset: .4 }, { opacity: 1 }], { duration: 420 })); }
  }
  function shut(now = false) {
    const o = one; if (!o) return; one = null; if (!o.from) reveal(o.i); page.focus({ preventScroll: true }); if (now || calm.matches) return o.box.remove(); o.box.style.pointerEvents = 'none'; o.box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-out', fill: 'forwards' }).onfinish = () => o.box.remove();
  }
  page.tabIndex = -1;
  const where = (i: number) => { let a = 0, z = secs.length - 1; while (a < z) { const m = a + z + 1 >> 1; secs[m].from <= i ? a = m : z = m - 1; } const s = secs[a]; return s.y + (nice ? HEAD : 0) + Math.floor((i - s.from) / cols) * cell; }, reveal = (i: number) => { const y = where(i) + grid.offsetTop; if (y < page.scrollTop || y + cell > page.scrollTop + VH) page.scrollTop = y - VH * .35; draw(); };

  /* Axes */
  let axis = 0; const axes = known.axes, apply = () => { page.style.setProperty('--v', vary(at)); host.style.setProperty('--v', vary(at)); }, neat = (a: typeof axes[0], n: number) => a.max - a.min > 20 ? String(Math.round(n)) : n.toFixed(a.max - a.min > 4 ? 1 : 2);
  const pill = () => { const a = axes[axis]; if (!a) return; ctx.pill({ tabs: axes.length > 1 ? { names: axes.map(x => x.name), active: axis, on: i => { axis = i; pill(); } } : undefined, scrub: { value: at[a.tag] - a.min, max: a.max - a.min, on: n => { cancelAnimationFrame(sweep); at[a.tag] = a.min + n; apply(); pill(); } }, text: axes.length > 1 ? neat(a, at[a.tag]) : `${a.name} ${neat(a, at[a.tag])}` }); };
  let sweep = 0; host.style.setProperty('--f', family); if (axes.length) { axis = Math.max(0, axes.findIndex(a => a.tag === 'wght')); apply(); pill(); }

  const lay = () => { const r = page.getBoundingClientRect(); if (!r.width || r.width === VW && r.height === VH) return; VW = page.clientWidth; VH = r.height; M = Math.round(Math.max(20, Math.min(64, VW * .05))); page.style.setProperty('--m', `${M}px`); fitHero(); setWords(); layGrid(); if (one) paint(); }, ro = new ResizeObserver(lay); lay(); ro.observe(page);
  // A variable font shows once, on its way in, that it can move.
  if (axes.length && !calm.matches) { const a = axes[axis], from = a.def - a.min > (a.max - a.min) * .3 ? a.min : a.max, t0 = performance.now(); const step = (t: number) => { const u = Math.min(1, Math.max(0, t - t0) / 1100), e = 1 - (1 - u) ** 4; at[a.tag] = from + (a.def - from) * e; if (u === 1) at[a.tag] = a.def; apply(); pill(); if (u < 1) sweep = requestAnimationFrame(step); }; sweep = requestAnimationFrame(step); }

  let q = '', found: number[] = [], nth = 0;
  return {
    zoom(by) { const z = by === 'fit' || by === 'actual' ? 1 : Math.max(.6, Math.min(5, zoom * by)); if (z === zoom) return; const i = +(live.size ? [...live.entries()].filter(([k]) => k[0] !== 'h').map(([, e]) => e).find(e => e.getBoundingClientRect().top > 0)?.querySelector<HTMLElement>('.font-cell')?.dataset.i ?? 0 : 0), stay = page.scrollTop > grid.offsetTop; zoom = z; setWords(); layGrid(); if (stay) { page.scrollTop = grid.offsetTop + where(i); draw(); } },
    find(s, next, back) {
      if (s !== q) { q = s; nth = 0; const t = s.trim(), hex = /^(?:u\+|0x|\\u)?([\da-f]{2,6})$/i.exec(t), want = new Set<number>(); if (t) { for (const c of [...t].length <= 3 || !/^[\x20-\x7e]+$/.test(t) ? t : '') want.add(c.codePointAt(0)!); if (hex) want.add(parseInt(hex[1], 16)); } found = all.flatMap((c, i) => want.has(c) ? [i] : []); if (t.length > 2 && !found.length) { const g = secs.filter(x => x.name.toLowerCase().includes(t.toLowerCase())); found = g.map(x => x.from); } hits = new Set(found.map(i => all[i])); page.querySelectorAll<HTMLElement>('.font-cell').forEach(b => b.classList.toggle('hit', hits.has(all[+b.dataset.i!]))); }
      else if (next && found.length) nth = (nth + (back ? -1 : 1) + found.length) % found.length;
      if (found.length) reveal(found[nth]); return s ? found.length : undefined;
    },
    dispose() { ro.disconnect(); cancelAnimationFrame(raf); cancelAnimationFrame(sweep); drop(); },
  };
};
export default mount;
