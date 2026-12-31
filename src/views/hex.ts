// The last resort: a file nobody knows still has a shape, words in it, and often whole files inside.
import { size as human } from '../core/bytes.ts';
import { el, type Mount } from '../core/host.ts';
import type { Bytes } from '../core/types.ts';
import { ByteView } from './hex-bytes.ts';
import { curve, KINDS, nameFor, paint, uncurve, unpack, walk, type Find, type Line, type Map2 } from './hex-scan.ts';

const LIGHT: [number, number, number][] = [[226, 227, 231], [58, 130, 255], [250, 178, 96], [80, 66, 168]], DARK: [number, number, number][] = [[42, 43, 47], [84, 150, 255], [222, 156, 92], [92, 78, 182]];
const css = (k: [number, number, number][]) => `
.hx { position: absolute; inset: 0; transition: opacity .22s var(--ease); } .hx[inert] { opacity: 0; pointer-events: none; }
.hx-page { max-width: 880px; margin: 0 auto; padding: 56px 40px 96px; }
.hx-top { display: flex; gap: 40px; align-items: center; } .hx-map { flex: none; width: 264px; height: 264px; border-radius: 16px; image-rendering: pixelated; cursor: crosshair; } .hx-say { min-width: 0; flex: 1; }
.hx h1 { margin: 0 0 10px; font-size: 24px; line-height: 1.2; font-weight: 600; letter-spacing: -.015em; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; } .hx p { margin: 0; font-size: 15px; line-height: 1.5; color: var(--soft); text-wrap: pretty; max-width: 46ch; }
.hx .hx-note { margin-bottom: 10px; color: var(--ink); }
.hx-key { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 22px; color: var(--soft); font-variant-numeric: tabular-nums; } .hx-key span::before { content: ''; display: inline-block; width: 9px; height: 9px; border-radius: 3px; margin-right: 7px; background: var(--c); } .hx-key b { font-weight: 400; color: var(--faint); margin-left: 6px; } ${k.map((c, i) => `.hx-k${i} { --c: rgb(${c.join(' ')}); }`).join(' ')}
.hx-got { display: grid; grid-template-columns: repeat(auto-fill, minmax(124px, 1fr)); gap: 18px 14px; margin-top: 44px; } .hx-got:empty { display: none; }
.hx-got button { all: unset; min-width: 0; animation: in .4s var(--ease) backwards; } .hx-got button:focus-visible .hx-face { outline: 2px solid var(--accent); outline-offset: 2px; } .hx-face { height: 104px; border-radius: 10px; background: var(--wash); display: grid; place-items: center; overflow: hidden; margin-bottom: 8px; transition: background .15s; color: var(--soft); font-size: 20px; font-weight: 600; letter-spacing: -.01em; } .hx-got button:hover .hx-face { background: var(--line); } .hx-got button:active .hx-face { transform: scale(.985); }
.hx-face img { max-width: calc(100% - 16px); max-height: 88px; object-fit: contain; border-radius: 3px; min-width: 0; } .hx-face img.small { image-rendering: pixelated; } .hx-got small { display: block; font-size: 12px; color: var(--faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .hx-got small b { font-weight: 400; color: var(--ink); margin-right: 6px; }
.hx-words { position: relative; margin: 44px -12px 0; font: 12.5px/26px var(--mono); } .hx-words div { position: absolute; left: 0; right: 0; height: 26px; padding: 0 12px; border-radius: 6px; display: flex; gap: 20px; white-space: pre; } .hx-words div:hover { background: var(--wash); } .hx-words span { overflow: hidden; text-overflow: ellipsis; flex: 1; min-width: 0; } .hx-words i { font-style: normal; color: var(--faint); display: none; } .hx-words div:hover i { display: inline; }
.hx-words mark { color: inherit; border-radius: 3px; background: color-mix(in srgb, #ffc400 42%, transparent); } .hx-none { position: absolute; inset: 0; display: grid; place-items: center; font-size: 15px; color: var(--faint); }
@media (max-width: 640px) { .hx-page { padding: 44px 22px 96px; } .hx-say { order: -1; } .hx-top { flex-direction: column; align-items: stretch; gap: 26px; } .hx-map { width: 100%; height: auto; aspect-ratio: 1; max-width: 340px; margin: 0 auto; } }`;
const RANK = ['Picture', 'Drawing', '3D model', 'Document', 'Slides', 'Spreadsheet', 'Book', 'Web page', 'Video', 'Sound', 'Music', 'Font', 'Database', 'Archive', 'Program'], rank = (k: string) => { const i = RANK.indexOf(k); return i < 0 ? 50 : i; };
const PLURAL: Record<string, string> = { Slides: 'slide decks', Music: 'pieces of music', Sound: 'sounds', Text: 'text files', Data: 'packed pieces', Settings: 'settings files', Instruments: 'instrument sets' }, ONE: Record<string, string> = { Slides: 'slide deck', Music: 'piece of music', Text: 'text file', Data: 'packed piece', Settings: 'settings file', Instruments: 'instrument set', '3D model': '3D model' };
const tally = (n: number, k: string) => n === 1 ? `one ${ONE[k] ?? k.toLowerCase()}` : `${n.toLocaleString('en')} ${PLURAL[k] ?? (ONE[k] ?? k.toLowerCase()) + 's'}`;
const list = (a: string[]) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);

const mount: Mount<'hex'> = (host, v, ctx) => {
  const b = ctx.bytes, kinds = ctx.dark ? DARK : LIGHT, quiet = matchMedia('(prefers-reduced-motion: reduce)').matches; el('style', '', host, css(kinds)); if (!b.length) { el('div', 'hx-none', host, v.note ?? 'Empty'); return {}; }
  ctx.shape(b.length < 1024 ? 760 : 960, b.length < 1024 ? 420 : 760); let dead = false, mode = v.note || b.length >= 1024 ? 0 : 1; const rest = () => new Promise<void>(r => setTimeout(r, 0)), wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
  const inside = el('div', 'hx scroll', host), bytes = el('div', 'hx', host); inside.tabIndex = 0; inside.style.outline = 'none'; const page = el('div', 'hx-page', inside), top = el('div', 'hx-top', page), map = el('canvas', 'hx-map', top), say = el('div', 'hx-say', top); el('h1', '', say, ctx.name.split('/').pop()!); if (v.note) el('p', 'hx-note', say, v.note);
  const p = el('p', '', say), key = el('div', 'hx-key', say), got = el('div', 'hx-got', page), box = el('div', 'hx-words', page);
  const view = new ByteView(bytes, b, { kinds, dark: ctx.dark }, () => pill());
  const words: Line[] = [], finds: Find[] = []; let shown = words, m: Map2 | null = null, note = '', open = false, done = false;

  const pill = () => { if (!dead) ctx.pill({ tabs: { names: ['Overview', 'Bytes'], active: mode, on: i => turn(i) }, ...(note || mode && view.a >= 0 ? { text: note || picked() } : {}) }); };
  function picked() { const [a, z] = view.range, n = z - a, d = new DataView(b.buffer, b.byteOffset + a, n), num = n === 1 ? d.getUint8(0) : n === 2 ? d.getUint16(0, true) : n === 4 ? d.getUint32(0, true) : n === 8 ? d.getBigUint64(0, true) : null, f = n === 4 ? d.getFloat32(0, true) : n === 8 ? d.getFloat64(0, true) : 0, a1 = Math.abs(f); return [`Byte ${a.toLocaleString('en')}`, n > 1 ? `${n.toLocaleString('en')} long` : '', num !== null ? num.toLocaleString('en') : '', a1 > 1e-4 && a1 < 1e7 ? String(+f.toPrecision(6)) : ''].filter(Boolean).join('  ·  '); }
  function turn(i: number) { mode = i; inside.inert = !!i; bytes.inert = !i; pill(); if (i) view.fit(); (i ? view.sc.box : inside).focus({ preventScroll: true }); }
  const jump = (at: number, n = 0) => { note = ''; if (n) { view.a = at; view.z = at + n - 1; } turn(1); view.go(at); pill(); };

  /* The words of it */
  const ROW = 26, live = new Map<Line, HTMLElement>(); let q = '';
  function rows() { box.style.height = shown.length * ROW + 'px'; const o = inside.scrollTop - box.offsetTop, a = Math.max(0, Math.floor(o / ROW) - 6), z = Math.min(shown.length, Math.ceil((o + inside.clientHeight) / ROW) + 6), keep = new Set<Line>(); for (let i = a; i < z; i++) { const l = shown[i]; keep.add(l); let e = live.get(l); if (!e) { e = el('div', '', box); const s = el('span', '', e), hit = q ? l.text.toLowerCase().indexOf(q) : -1, t = hit > 40 ? '…' + l.text.slice(hit - 24, hit + 400) : l.text.slice(0, 400), k = q ? t.toLowerCase().indexOf(q) : -1; if (k < 0) s.textContent = t; else { s.append(t.slice(0, k)); el('mark', '', s, t.slice(k, k + q.length)); s.append(t.slice(k + q.length)); } el('i', '', e, l.at.toString(16)); e.onclick = () => jump(l.at, l.wide ? l.text.length * 2 : new TextEncoder().encode(l.text).length); live.set(l, e); } e.style.top = i * ROW + 'px'; } for (const [l, e] of live) if (!keep.has(l)) { e.remove(); live.delete(l); } }
  inside.onscroll = rows; const ro = new ResizeObserver(rows); ro.observe(inside);

  /* The files in it */
  const bodies = (f: Find): Bytes => f.bytes ?? b.slice(f.at, f.end), stem = ctx.name.split('/').pop()!.replace(/\.[^.]*$/, '') || 'file';
  function tiles() {
    const all = finds.map((f, i) => ({ f, i })).sort((x, y) => rank(x.f.kind) - rank(y.f.kind) || x.i - y.i), per = Math.max(2, Math.floor((page.clientWidth - 66) / 138)), max = open ? 1200 : per * 2, cut = all.length > max; got.replaceChildren();
    all.slice(0, cut && !open ? max - 1 : max).forEach(({ f, i }, n) => {
      const t = el('button', '', got), face = el('div', 'hx-face', t), s = el('small', '', t), len = f.bytes?.length ?? f.end - f.at, label = () => { face.replaceChildren(f.ext === 'bin' ? '·  ·  ·' : f.ext); }; if (n < 24) t.style.animationDelay = n * 18 + 'ms'; else t.style.animation = 'none'; el('b', '', s, f.kind); s.append(human(len)); t.onclick = () => { const file = (x: { f: Find; i: number }) => ({ name: `${stem} ${x.i + 1}.${x.f.ext}`, bytes: bodies(x.f) }); let at = n; ctx.enter(file(all[n]).name, bodies(f), all.length < 2 ? undefined : async by => file(all[at = (at + by + all.length) % all.length])); };
      const loose = f.ext === 'svg' && !/<svg[^>]*(viewBox|width)=/.test(new TextDecoder().decode((f.bytes ?? b.subarray(f.at, f.end)).subarray(0, 3000)));
      if (f.pic && len < 2e7 && !loose) { const g = el('img', '', face); g.loading = 'lazy'; g.onerror = label; g.onload = () => { if (g.naturalWidth <= 64) { g.className = 'small'; const k = Math.max(1, Math.floor(72 / Math.max(g.naturalWidth, g.naturalHeight))); g.width = g.naturalWidth * k; } }; g.src = ctx.url({ type: { jpg: 'image/jpeg', svg: 'image/svg+xml' }[f.ext] ?? `image/${f.ext}`, data: bodies(f) }); } else label();
    });
    if (cut && !open) { const t = el('button', '', got); el('div', 'hx-face', t, `+${(all.length - max + 1).toLocaleString('en')}`); el('small', '', t, 'Show all'); t.onclick = () => { open = true; tiles(); rows(); }; }
  }

  /* One true sentence */
  function tell() {
    if (!m) return; const big = m.share.indexOf(Math.max(...m.share)), how = m.share[big] > .9 ? 'almost all' : m.share[big] > .55 ? 'mostly' : 'a mix of', what = ['empty space', 'readable text', 'plain data', 'packed or locked data'], mix = m.share.map((s, i) => [s, i]).sort((x, y) => y[0] - x[0]).filter(x => x[0] > .1).slice(0, 2).map(x => what[x[1]]);
    let head = ''; for (let i = 0; i < Math.min(12, b.length) && b[i] > 32 && b[i] < 127; i++) head += String.fromCharCode(b[i]); const by = new Map<string, number>(); for (const f of finds) by.set(f.kind, (by.get(f.kind) ?? 0) + 1); const inner = [...by].sort((x, y) => rank(x[0]) - rank(y[0])).map(([k, n]) => tally(n, k)); if (inner.length > 4) inner.splice(3, inner.length, 'more');
    p.textContent = [`${human(b.length)}, ${how} ${how === 'a mix of' ? list(mix) : what[big]}.`, head.length >= 3 && m.share[1] < .9 ? `It begins with “${head}”.` : '', inner.length ? `Inside: ${list(inner)}.` : done && !words.length && m.share[3] > .9 ? 'No readable text or embedded files found.' : ''].filter(Boolean).join(' ');
  }
  async function reveal(m: Map2) {
    const c = m.n * m.n, g = map.getContext('2d')!, d = g.createImageData(map.width = map.height = m.n, m.n), t0 = performance.now(); let i = 0; map.onclick = e => { const r = map.getBoundingClientRect(), k = uncurve(m.n, Math.min(m.n - 1, Math.floor((e.clientX - r.left) / r.width * m.n)), Math.min(m.n - 1, Math.floor((e.clientY - r.top) / r.height * m.n))), at = Math.floor(k / c * b.length); if (at < b.length) jump(at, 1); };
    const go = (to: number) => { for (; i < to; i++) { if (m.kind[i] === 255) continue; const [x, y] = curve(m.n, i), [r, gr, bl] = kinds[m.kind[i]], f = m.kind[i] ? .78 + m.tone[i] / 255 * .42 : 1, up = Math.max(0, f - 1) * 1.6, o = (y * m.n + x) * 4, k = Math.min(1, f); d.data[o] = r * k + (255 - r * k) * up; d.data[o + 1] = gr * k + (255 - gr * k) * up; d.data[o + 2] = bl * k + (255 - bl * k) * up; d.data[o + 3] = 255; } g.putImageData(d, 0, 0); };
    if (quiet) return go(c); while (i < c && !dead) { const t = Math.min(1, (performance.now() - t0) / 700); go(Math.ceil(c * (1 - (1 - t) ** 3))); await new Promise(requestAnimationFrame); }
  }
  async function look() {
    const slice = async <T, R>(g: Generator<T, R>, ms = 10, each?: () => void) => { let t = performance.now(); for (;;) { const r = g.next(); if (r.done) return r.value; if (performance.now() - t > ms) { each?.(); await rest(); if (dead) return null; t = performance.now(); } } };
    m = await slice(paint(b)); if (!m || dead) return; KINDS.forEach((k, i) => { if (m!.share[i] >= .005) { const s = el('span', 'hx-k' + i, key, k); el('b', '', s, `${Math.round(m!.share[i] * 100) || 1}%`); } }); tell(); void reveal(m);
    const packed: number[] = []; let last = 0, n = 0; const show = () => { if (performance.now() - last < 250) return; last = performance.now(); if (finds.length !== n && n < 30) { n = finds.length; tiles(); tell(); } if (!q) rows(); };
    await slice(walk(b, words, finds, packed), 10, show); if (dead) return; tiles(); tell(); if (q) sift(q); rows(); view.finds = finds.slice(); if (mode) view.draw();
    const t0 = performance.now(); let fresh = 0, until = 0, held = 0; for (const at of packed) { if (dead || performance.now() - t0 > 6000 || fresh >= 300 || held > 2e8) break; if (at < until || finds.length && view.finds.some(f => at > f.at && at < f.end && f.end < b.length)) continue; const head = await unpack(b, at, 4096); if (!head || head.length < 512) continue; const all = await unpack(b, at, 16e6); if (!all || dead) continue; const k = nameFor(all); if (k.kind === 'Data' && all.length < 1024) continue; finds.push({ at, end: at, bytes: all, ...k }); fresh++; held += all.length; until = at + 32; if (fresh === 8) { tiles(); tell(); rows(); } await wait(0); }
    done = true; if (dead) return; if (fresh) tiles(); tell(); rows();
  }

  /* Find: words in the overview, anything in the bytes. "89 50 4e" looks for those bytes. */
  let job = 0, asked = ''; const sift = (s: string) => { q = s.toLowerCase(); shown = q ? words.filter(w => w.text.toLowerCase().includes(q)) : words; for (const e of live.values()) e.remove(); live.clear(); if (q && inside.scrollTop < box.offsetTop - 60) inside.scrollTop = box.offsetTop - 60; rows(); };
  const count = (end: boolean) => { note = !asked ? '' : view.hits.length ? `${(view.cur + 1).toLocaleString('en')} of ${view.hits.length.toLocaleString('en')}${end ? '' : '+'}` : end ? 'Not found' : 'Looking'; pill(); };
  const show = () => { const h = view.hits[view.cur]; if (h !== undefined) { view.a = -1; view.see(h); } };
  function seek(s: string) {
    clearTimeout(job); view.hits = []; view.cur = -1; asked = s; if (!s) { count(true); view.draw(); return; }
    const hx = /^(0x)?([\da-f]{2}\s+)+[\da-f]{2}$|^0x([\da-f]{2})+$/i.test(s.trim()), pat = hx ? Uint8Array.from(s.replace(/0x|\s/gi, '').match(/../g)!, x => parseInt(x, 16)) : new TextEncoder().encode(s.toLowerCase()), low = (c: number) => !hx && c > 64 && c < 91 ? c + 32 : c, n = pat.length, c0 = pat[0], C0 = !hx && c0 > 96 && c0 < 123 ? c0 - 32 : c0, from = view.top; view.long = n; let i = 0;
    const run = () => { const t = performance.now() + 12; let end = false; for (;;) { const z = Math.min(b.length - n + 1, i + 65536); for (; i < z; i++) { const c = b[i]; if (c !== c0 && c !== C0) continue; let k = 1; while (k < n && low(b[i + k]) === pat[k]) k++; if (k === n) { view.hits.push(i); if (view.cur < 0 && i >= from) { view.cur = view.hits.length - 1; show(); } } } end = i >= b.length - n + 1 || view.hits.length > 2e5; if (end || performance.now() > t) break; } if (end && view.cur < 0 && view.hits.length) { view.cur = 0; show(); } count(end); view.draw(); if (!end) job = window.setTimeout(run); }; run();
  }
  const copy = (e: ClipboardEvent) => { if (!mode || view.a < 0 || (e.target as Element)?.matches?.('input,textarea')) return; e.clipboardData?.setData('text/plain', view.copied()); e.preventDefault(); }; document.addEventListener('copy', copy);

  turn(mode); void look();
  return {
    find(s, next, back) { if (!mode && !next) { asked = ''; sift(s); note = s ? shown.length ? `${shown.length.toLocaleString('en')} found` : 'Not found' : ''; pill(); return shown.length; } if (!mode) { sift(''); turn(1); seek(s); return; } if (next && s === asked && view.hits.length) { view.cur = (view.cur + (back ? view.hits.length - 1 : 1)) % view.hits.length; show(); view.draw(); count(true); } else seek(s); return view.hits.length || undefined; },
    zoom(by) { if (mode) view.zoom(typeof by === 'number' ? (by > 1 ? 1.12 : 1 / 1.12) : 0); },
    key(e) {
      if (e.key === 'h') { turn(1 - mode); return true; } if (!mode) { if (/^(Arrow(Up|Down)|Page(Up|Down)|Home|End| )$/.test(e.key)) inside.focus({ preventScroll: true }); return; }
      const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -view.step, ArrowDown: view.step }[e.key]; if (by && view.a >= 0) { const z = Math.max(0, Math.min(b.length - 1, view.z + by)); view.pick(e.shiftKey ? view.a : z, z); view.see(z); return true; } if (/^(Arrow(Up|Down)|Page(Up|Down)|Home|End| )$/.test(e.key)) view.sc.box.focus({ preventScroll: true });
    },
    dispose() { dead = true; clearTimeout(job); ro.disconnect(); view.dispose(); document.removeEventListener('copy', copy); },
  };
};
export default mount;
