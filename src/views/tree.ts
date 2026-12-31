import { el, type Mount } from '../core/host.ts';
import { size as bytesOf } from '../core/bytes.ts';
import type { Json } from '../core/types.ts';
import { alike, before, bump, child, count, isBox, keysOf, locate, names, node, pathOf, recount, rowOf, search, spread, written, type Box, type Node, type Spot } from './tree-model.ts';
import { copyText, Scroller } from './tree-scroll.ts';

const css = (d: boolean) => `
.tr { --tk:${d ? '#a9bfdc' : '#3d5a80'}; --tn:${d ? '#efae7c' : '#b3500b'}; --tb:${d ? '#79b0ff' : '#0b5bd3'}; font-size: var(--fs); }
.tr-row { position: absolute; left: 0; right: 0; top: 0; height: var(--lh); line-height: var(--lh); padding: 0 var(--pad) 0 calc(var(--pad) + var(--d) * var(--in)); display: flex; white-space: pre; contain: layout style; font-variant-numeric: tabular-nums; }
.tr-row::before { content: ''; position: absolute; inset: 0 calc(var(--pad) - 24px); border-radius: 7px; pointer-events: none; }
.tr-row:hover::before { background: var(--wash); } .tr-row.on::before { background: color-mix(in srgb, var(--accent) ${d ? 17 : 9}%, transparent); }
.tr-row::after { content: ''; position: absolute; left: calc(var(--pad) - .5px); width: calc(var(--d) * var(--in)); top: 0; bottom: 0; background: repeating-linear-gradient(to right, var(--line) 0 1px, transparent 1px var(--in)); pointer-events: none; }
.tr-chev { position: absolute; width: 18px; height: var(--lh); margin-left: -20px; display: grid; place-items: center; color: var(--faint); opacity: 0; transition: opacity .15s; } .tr-can .tr-chev { opacity: .75; } .tr-can:hover .tr-chev { opacity: 1; color: var(--soft); }
.tr-chev svg { transition: transform .26s var(--ease); } .tr-open > .tr-chev svg { transform: rotate(90deg); }
.tr-in { display: flex; min-width: 0; flex: 1; position: relative; } .tr-in > * { overflow: hidden; text-overflow: ellipsis; }
.tr-k { flex: none; max-width: 46%; min-width: var(--kw); margin-right: 20px; color: var(--tk); } .tr-ix { color: var(--faint); text-align: right; } .tr-v { flex: 0 1 auto; min-width: 0; } .tr-pre, .tr-pre b { color: var(--soft); font-weight: 400; } .tr-pre i { font-style: normal; color: var(--faint); }
.tr-n { flex: none; color: var(--faint); margin-right: 14px; } .tr-num { color: var(--tn); } .tr-bool { color: var(--tb); } .tr-nil { color: var(--faint); } .tr-hint { flex: none; margin-left: 14px; color: var(--faint); }
.tr-c { flex: none; margin-right: 20px; } .tr-r { text-align: right; } .tr-in > .tr-r.tr-num { overflow: visible; direction: rtl; unicode-bidi: plaintext; text-align: right; } .tr-head { color: var(--faint); } .tr-head::before { display: none; } .tr-head .tr-c, .tr-head .tr-k { color: var(--faint); font-size: .9em; }
.tr-gridrow .tr-in, .tr-bar .tr-in { -webkit-mask: linear-gradient(to left, transparent, #000 28px); mask: linear-gradient(to left, transparent, #000 28px); }
.tr-sw { display: inline-block; width: .85em; height: .85em; border-radius: 4px; margin-right: 8px; vertical-align: -.08em; box-shadow: inset 0 0 0 1px ${d ? 'rgb(255 255 255 / .18)' : 'rgb(0 0 0 / .12)'}; } .tr-pic { height: calc(var(--lh) - 6px); max-width: 120px; margin: 3px 12px 3px 0; border-radius: 4px; vertical-align: top; box-shadow: 0 0 0 1px var(--line); flex: none; }
.tr mark { color: inherit; border-radius: 3px; padding: 1px 0; background: ${d ? 'rgb(255 214 92 / .26)' : 'rgb(255 205 40 / .42)'}; } .tr .on mark { background: ${d ? 'rgb(255 196 40 / .5)' : 'rgb(255 190 0 / .85)'}; }
.tr-bar { position: absolute; z-index: 2; left: 0; right: 12px; top: 0; background: color-mix(in srgb, var(--bg) 86%, transparent); -webkit-backdrop-filter: blur(20px) saturate(1.6); backdrop-filter: blur(20px) saturate(1.6); box-shadow: 0 1px 0 var(--line); opacity: 0; pointer-events: none; transition: opacity .18s; font-size: var(--fs); } .tr-bar.on { opacity: 1; pointer-events: auto; }
.tr-way { height: 34px; display: flex; justify-content: center; align-items: center; padding: 0 84px; white-space: nowrap; overflow: hidden; font-size: 12px; } .tr-way button { all: unset; padding: 2px 7px; border-radius: 6px; color: var(--soft); overflow: hidden; text-overflow: ellipsis; max-width: 240px; } .tr-way button:last-child { color: var(--ink); } .tr-way button:hover { background: var(--wash); color: var(--ink); } .tr-way i { color: var(--faint); font-style: normal; }
.tr-bar .tr-row { position: relative; } .tr-bar .tr-row::after { display: none; }
.tr-none { position: absolute; inset: 0; display: grid; place-items: center; font-size: 15px; color: var(--faint); }`;
const CHEV = '<svg width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 1 5.7 4 2.5 7"/></svg>';
const COLOUR = /^(#([\da-f]{6}|[\da-f]{8})|#(?=.*[a-f])[\da-f]{3}|(rgb|hsl)a?\([\d.,%\s/-]+\))$/i, WHEN = /(time|date|stamp|created|modified|updated|expires|accessed|_at|[a-z]At|^ts|^iat|^exp)$/, PIC = /^data:(image\/[\w+.-]+);base64,/;
const SIZES = [9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 23, 26, 30], IN = 20, KEY = 'muestro:tree';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)), tidy = (s: string) => s.replace(/\r?\n/g, ' ↵ ').replace(/[\t\x00-\x1f]/g, ' ');
const when = (k: string, v: number) => { if (!WHEN.test(k)) return ''; const ms = v > 6e11 && v < 4.2e12 ? v : v > 6e8 && v < 4.2e9 ? v * 1000 : 0; return ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : ''; };
const plain = (v: unknown) => typeof v === 'string' ? v : v === null || v === undefined ? 'null' : String(v);
/** One line of what is inside, cut when long. */
function gist(v: Box, max = 160): string { const ks = keysOf(v), n = Math.min(count(v), 24); let s = ''; for (let i = 0; i < n && s.length < max; i++) { const x = child(v, i); s += (i ? '   ' : '') + (ks ? ks[i] + ' ' : '') + (isBox(x) ? many(x) : tidy(plain(x).slice(0, 80))); } return s; }
const many = (v: Box) => { const n = count(v), l = Array.isArray(v); return n ? `${n.toLocaleString('en')} ${l ? n === 1 ? 'item' : 'items' : n === 1 ? 'field' : 'fields'}` : 'empty'; };

const mount: Mount<'tree'> = (host, v, ctx) => {
  const root = v.root, quiet = matchMedia('(prefers-reduced-motion: reduce)').matches; el('style', '', host, css(ctx.dark)); const wrap = el('div', 'tr', host); wrap.style.cssText = 'position:absolute;inset:0';
  if (isBox(root) ? !count(root) : root === undefined) { el('div', 'tr-none', wrap, 'Empty'); return {}; }
  const top = node(isBox(root) ? root : [root], null, 0), bare = !isBox(root); let size = 13, LH = 25, pad = 40, on: Spot | null = null, dead = false; try { size = clamp(+localStorage[KEY] || 13, 9, 30); } catch { /* storage can be off */ }
  const PT = 30, PB = 76, sc = new Scroller(wrap, () => PT + top.rows * LH + PB, () => draw(), () => { reflow(); sc.fit(); }), layer = sc.layer; layer.classList.add('text-ok');
  const bar = el('div', 'tr-bar', wrap), pen = document.createElement('canvas').getContext('2d')!, face = getComputedStyle(wrap).fontFamily;
  const wide = (s: string) => pen.measureText(s.replace(/[\d-]/g, '0')).width * 1.02 + .5;   // figures are set to one width
  const cell = (x: Json | undefined) => x === undefined ? '' : isBox(x) ? Array.isArray(x) && count(x) < 7 && x.every(y => !isBox(y)) ? tidy(x.map(plain).join(', ')) : many(x) : tidy(plain(x).slice(0, 200));

  /* What a folded-out thing looks like: columns, packed numbers, wrapped text or plain rows */
  const room = (depth: number) => sc.vw - pad * 2 - depth * IN;
  /** The widest, unless a few are far wider than the rest. */
  const snug = (w: number[]) => { const p = w[Math.ceil(w.length * .95) - 1] ?? 0, m = w.at(-1) ?? 0; return m < p * 1.4 ? m * 1.03 : p; };
  function shape(nd: Node) {
    const x = nd.v; nd.pack = 1; nd.head = 0; nd.cols = null; nd.lines = null;
    if (!isBox(x)) { nd.lines = fold(plain(x), Math.min(room(nd.depth), size * 54)); nd.n = nd.lines.length; return recount(nd); }
    const n = nd.n = count(x), ks = nd.keys, like = ks && !ks.length ? null : alike(x); nd.keyw = ks ? 0 : Math.ceil(wide(String(n - 1).replace(/./g, '0'))) + 1;
    if (ks) { const w = [...ks.slice(0, 200), ...(n > 400 ? ks.slice(-100) : [])].map(k => wide(k)).sort((a, b) => a - b); nd.keyw = Math.min(Math.ceil(w[Math.ceil(w.length * .95) - 1] ?? 0) + 1, like ? 320 : 220, room(nd.depth) * .4); }
    if (like) {
      const s = spread(x, 60) as Box[], tuple = Array.isArray(s[0]); nd.head = tuple ? 0 : 1; nd.cols = like.map((key, i) => { const xs = s.map(r => tuple ? (r as Json[])[i] : (r as Record<string, Json>)[key]).filter(y => y !== undefined && y !== null), w = xs.map(y => wide(cell(y))).sort((a, b) => a - b); return { key, right: xs.length > 0 && xs.every(y => typeof y === 'number'), w: Math.ceil(clamp(Math.max(snug(w), tuple ? 0 : wide(key) * .92), 14, size * 23)) + 2 }; });
    } else if (!ks && n > 24 && spread(x, 400).every(y => typeof y === 'number' || typeof y === 'boolean' || y === null)) {
      nd.cellw = Math.ceil(Math.max(...spread(x, 2000).map(y => wide(plain(y))))) + 1; const fit = (room(nd.depth) - nd.keyw - 20) / (nd.cellw + 20); nd.pack = [20, 16, 10, 8, 5, 4, 2].find(k => k <= fit) ?? 1; nd.n = Math.ceil(n / nd.pack);
    }
    recount(nd);
  }
  function fold(s: string, w: number) {
    const out: string[] = [], avg = wide(s.slice(0, 2000)) / Math.min(s.length, 2000) || 7;
    for (const l of s.split(/\r?\n/)) { let p = 0; if (!l) out.push(''); while (p < l.length && out.length < 200000) { let n = Math.floor(w / avg); if (out.length < 5000) { while (p + n < l.length && wide(l.slice(p, p + n)) < w) n += 4; while (n > 1 && wide(l.slice(p, p + n)) > w) n--; } if (p + n < l.length) { const c = l.lastIndexOf(' ', p + n); if (c > p + n * .5) n = c - p + 1; } out.push(l.slice(p, p + n)); p += n; } }
    return out;
  }
  function reflow() { pad = sc.vw < 560 ? 26 : 40; LH = Math.round(size * 1.92); pen.font = `${size}px ${face}`; for (const [k, x] of [['--fs', size + 'px'], ['--lh', LH + 'px'], ['--pad', pad + 'px'], ['--in', IN + 'px']]) wrap.style.setProperty(k, x); const again = (nd: Node) => { shape(nd); for (const k of nd.kids.values()) again(k); }; again(top); recount(top, true); wipe(); }

  /* Folding */
  const at = (s: Spot): Json | undefined => s.i < 0 || s.nd.pack > 1 || s.nd.lines ? undefined : child(s.nd.v, s.i);
  const space = (s: Spot) => room(s.nd.depth) - s.nd.keyw - 20;
  const can = (s: Spot) => { const x = at(s); return x === undefined ? false : isBox(x) ? count(x) > 0 : typeof x === 'string' && !PIC.test(x) && (x.includes('\n') || x.length > 30 && (x.length > 600 || wide(x) > space(s))); };
  function unfold(s: Spot) { let k = s.nd.kids.get(s.i); if (k) return k; k = s.nd.shut.get(s.i); if (!k) { k = node(at(s)!, s.nd, s.i); shape(k); } s.nd.shut.delete(s.i); s.nd.kids.set(s.i, k); bump(s.nd); return k; }
  function shutIt(s: Spot) { const k = s.nd.kids.get(s.i); if (!k) return; s.nd.kids.delete(s.i); s.nd.shut.set(s.i, k); bump(s.nd); }
  function toggle(s: Spot, all = false) {
    if (!can(s)) return; const y = PT + rowOf(s) * LH - sc.top, open = s.nd.kids.has(s.i); if (open) shutIt(s); else { const q = [unfold(s)]; if (all) for (let k; (k = q.shift()) && top.rows < 2e5;) if (isBox(k.v)) for (let i = 0; i < Math.min(k.n, 2000); i++) if (isBox(at({ nd: k, i })) && can({ nd: k, i })) q.push(unfold({ nd: k, i })); }
    glide = !quiet; sc.top = PT + rowOf(s) * LH - y; sc.fit(); glide = false;
  }
  /** Open what is small enough to be taken in at a glance. */
  function first() {
    const q: Node[] = [top]; if (bare && can({ nd: top, i: 0 })) unfold({ nd: top, i: 0 });
    for (let k; (k = q.shift());) { if (k.cols || k.pack > 1 || k.lines) continue; const single = k.n === 1; for (let i = 0; i < Math.min(k.n, 80); i++) { const s = { nd: k, i }, x = at(s); if (!isBox(x) || !can(s)) continue; const c = count(x), small = c <= 8 && spread(x, 8).every(y => !isBox(y)) && wide(gist(x)) < space(s) * .8; if (single && c < 1e6 || !small && k.depth < 3 && top.rows + (alike(x) ? Math.min(c, 60) : c) < 160 && c <= 80) q.push(unfold(s)); } }
    // Still an empty window: fold out the largest thing in sight, which is what the file is about.
    for (let t = 0; t < 6 && top.rows * LH < sc.vh * .7; t++) { let best: Spot | null = null, c = 2; for (let r = 0; r < top.rows; r++) { const s = locate(top, r), x = at(s); if (isBox(x) && !s.nd.kids.has(s.i) && !s.nd.cols && count(x) > c) { c = count(x); best = s; } } if (!best) break; unfold(best); }
  }

  /* Drawing */
  let glide = false, re: RegExp | null = null; const live = new Map<string, { e: HTMLElement; y: number; s: Spot; sig: string }>(), spots = new WeakMap<Element, Spot>();
  const wipe = () => { for (const r of live.values()) r.e.remove(); live.clear(); };
  const word = (p: HTMLElement, s: string) => { if (re) { let l = 0; for (const m of s.matchAll(re)) { if (!m[0]) break; if (m.index > l) p.append(s.slice(l, m.index)); el('mark', '', p, m[0]); l = m.index + m[0].length; } p.append(s.slice(l)); } else p.append(s); return p; };
  const kind = (x: unknown) => typeof x === 'number' || typeof x === 'bigint' ? 'tr-num' : typeof x === 'boolean' ? 'tr-bool' : x === null || x === undefined || x === '' ? 'tr-nil' : '';
  function value(p: HTMLElement, x: Json, key: string, open: boolean, hot: boolean) {
    if (isBox(x)) { const n = count(x), a = Array.isArray(x); if (open || !n) { el('span', 'tr-n', p, many(x)); return; } if (a || n > 24) el('span', 'tr-n', p, n.toLocaleString('en')); const g = el('span', 'tr-v tr-pre', p), ks = keysOf(x); let l = 0; for (let i = 0; i < n && l < 200; i++) { const y = child(x, i), t = isBox(y) ? many(y) : y === '' ? 'empty' : tidy(plain(y).slice(0, 90)); if (i) g.append(a && !isBox(y) ? ', ' : '    '); if (ks) { word(el('i', '', g), ks[i]); g.append('  '); l += ks[i].length; } word(isBox(y) ? el('i', '', g) : el('b', '', g), t); l += t.length + 3; } return; }
    if (typeof x === 'string') {
      const pic = x.length < 8e6 && PIC.exec(x); if (pic) { const i = el('img', 'tr-pic', p); i.src = x; i.onclick = e => { e.stopPropagation(); ctx.enter(`${key || 'image'}.${pic[1].slice(6).replace(/\+.*/, '').replace('jpeg', 'jpg')}`, Uint8Array.from(atob(x.slice(pic[0].length)), c => c.charCodeAt(0))); }; el('span', 'tr-v tr-nil', p, bytesOf(Math.floor((x.length - pic[0].length) * .75))); return; }
      if (open) { el('span', 'tr-n', p, `${x.length.toLocaleString('en')} characters`); return; }
      const t = el('span', 'tr-v ' + kind(x), p); if (COLOUR.test(x)) el('span', 'tr-sw', t).style.background = x; let s = x, from = 0; if (hot && re) { re.lastIndex = 0; const m = re.exec(x); re.lastIndex = 0; if (m && m.index > 60) from = m.index - 30; } s = (from ? '…' : '') + x.slice(from, from + 600); word(t, x === '' ? 'empty' : tidy(s)); return;
    }
    word(el('span', 'tr-v ' + kind(x), p), plain(x)); const w = typeof x === 'number' && when(key, x); if (w) el('span', 'tr-hint', p, w);
  }
  function columns(p: HTMLElement, nd: Node, x: Json | null) { let w = room(nd.depth) - nd.keyw - 20; for (let i = 0; i < nd.cols!.length && w > 24; i++) { const c = nd.cols![i], y = x === null ? c.key : Array.isArray(x) ? x[i] : isBox(x) ? (x as Record<string, Json>)[c.key] : undefined, e = el('span', `tr-c${c.right ? ' tr-r' : ''} ${x === null ? '' : isBox(y) ? 'tr-pre' : kind(y)}`, p); e.style.width = Math.min(c.w, w) + 'px'; w -= c.w + 20; if (typeof y === 'string' && x !== null && COLOUR.test(y)) el('span', 'tr-sw', e).style.background = y; if (y !== undefined) x === null ? e.append(c.key) : word(e, y === null ? '' : cell(y as Json)); } }
  function fill(e: HTMLElement, s: Spot, open: boolean, hot: boolean) {
    const { nd, i } = s, p = el('div', 'tr-in'), x = at(s); e.style.setProperty('--d', String(nd.depth)); e.style.setProperty('--kw', nd.keyw + 'px'); e.lastElementChild!.replaceWith(p);
    if (nd.lines) { word(el('span', 'tr-v', p), tidy(nd.lines[i]) || ' '); return; }
    const key = nd.keys ? nd.keys[i] : String(i * nd.pack); if (!bare) { const k = el('span', nd.keys ? 'tr-k' : 'tr-k tr-ix', p); if (nd.cols) k.style.maxWidth = nd.keyw + 'px'; if (i >= 0) word(k, key); }
    if (nd.pack > 1) { const a = nd.v as Json[]; for (let j = i * nd.pack; j < Math.min(a.length, (i + 1) * nd.pack); j++) { const c = el('span', 'tr-c tr-r ' + kind(a[j]), p); c.style.width = nd.cellw + 'px'; word(c, plain(a[j])); } return; }
    if (nd.cols && (i < 0 || isBox(x))) return columns(p, nd, i < 0 ? null : x!);
    value(p, x!, nd.keys ? key : typeof nd.at === 'number' && nd.up?.keys ? nd.up.keys[nd.at] : '', open, hot);
  }
  function draw() {
    if (dead || !sc.vh) return; const a = clamp(Math.floor((sc.top - PT) / LH) - 3, 0, top.rows), b = Math.min(top.rows, Math.ceil((sc.top + sc.vh - PT) / LH) + 3), old = new Map(live); live.clear(); const come: HTMLElement[] = [];
    for (let r = a; r < b; r++) {
      const s = locate(top, r), id = s.nd.id + ':' + s.i, open = s.nd.kids.has(s.i), act = !!on && on.nd === s.nd && on.i === s.i, y = PT + r * LH - sc.top, sig = `${open}${act && re ? 1 : ''}${re?.source ?? ''}`; let q = old.get(id);
      if (!q) { const e = el('div', '', layer); el('span', 'tr-chev', e).innerHTML = CHEV; el('div', '', e); q = { e, y, s, sig: '' }; come.push(e); spots.set(e, s); } else { old.delete(id); if (glide && Math.abs(q.y - y) > .5) q.e.animate([{ translate: `0 ${q.y - y}px` }, { translate: '0 0' }], { duration: 300, easing: 'cubic-bezier(.22,1,.36,1)' }); }
      if (q.sig !== sig) { fill(q.e, s, open, act); q.sig = sig; } q.e.className = `tr-row${s.i < 0 ? ' tr-head' : ''}${s.nd.cols ? ' tr-gridrow' : ''}${open || can(s) ? ' tr-can' : ''}${open ? ' tr-open' : ''}${act ? ' on' : ''}`; q.e.style.transform = `translateY(${y}px)`; q.y = y; live.set(id, q);
    }
    if (glide) for (const e of come) e.animate([{ opacity: 0, translate: '0 -8px' }, { opacity: 1, translate: '0 0' }], { duration: 260, easing: 'ease-out' });
    for (const q of old.values()) { if (glide && q.y > -LH && q.y < sc.vh) { q.e.style.pointerEvents = 'none'; q.e.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: 'forwards' }).onfinish = () => q.e.remove(); } else q.e.remove(); }
    way();
  }

  /* Where you are, once the names above have scrolled away */
  let said = '';
  function way() {
    const edge = Math.floor((sc.top + 34 - PT) / LH), s = top.rows && sc.top > PT ? locate(top, clamp(edge + (edge >= 0 ? 1 : 0), 0, top.rows - 1)) : null, nd = s?.nd, show = !!nd && (!!nd.up && rowOf({ nd: nd.up, i: nd.at }) < edge + 1 || !!nd.head && rowOf({ nd, i: -1 }) < edge); bar.classList.toggle('on', show); if (!show || !nd) return;
    const sig = nd.id + ':' + sc.vw + ':' + size; if (sig === said) return; said = sig; bar.replaceChildren(); const chain: Node[] = []; for (let n: Node | null = nd; n?.up; n = n.up) chain.unshift(n);
    if (chain.length) { const w = el('div', 'tr-way', bar); chain.forEach((n, i) => { if (i) el('i', '', w, '›'); const c = el('button', '', w, String(n.up!.keys ? n.up!.keys[n.at] : n.at)); c.onclick = () => { const t = { nd: n.up!, i: n.at }; pick(t); sc.go(PT + rowOf(t) * LH - 60); }; }); }
    if (nd.head) { const h = el('div', 'tr-row tr-head', bar); el('span', 'tr-chev', h); el('div', '', h); fill(h, { nd, i: -1 }, false, false); }
  }

  /* One row can be held: its place in the file, and copying */
  let done = '', doneT = 0, tally = '';
  const place = (s: Spot) => written(names(root, bare ? [] : pathOf(s))), worth = (s: Spot) => { const x = s.nd.pack > 1 ? (s.nd.v as Json[]).slice(s.i * s.nd.pack, (s.i + 1) * s.nd.pack) : s.nd.lines ? s.nd.v : at(s); try { return isBox(x) ? JSON.stringify(x, (_, y) => typeof y === 'bigint' ? String(y) : y, 2) : plain(x); } catch { return ''; } };
  function pill() {
    if (!on) return ctx.pill(tally ? { text: tally } : null); const s = on, p = place(s), cp = (what: string, t: string) => { void copyText(t); done = what; pill(); clearTimeout(doneT); doneT = window.setTimeout(() => { done = ''; if (!dead) pill(); }, 1200); };
    ctx.pill({ tabs: { names: [done === 'v' ? 'Copied' : 'Copy', ...(p ? [done === 'p' ? 'Copied' : 'Copy path'] : [])], active: -1, on: i => i ? cp('p', p) : cp('v', worth(s)) }, text: tally || (p.length > 52 ? '…' + p.slice(-50) : p) || undefined });
  }
  const pick = (s: Spot | null) => { on = s && s.i >= 0 ? s : null; tally = ''; pill(); };
  let downAt = [0, 0]; layer.onpointerdown = e => { downAt = [e.clientX, e.clientY]; };
  layer.onclick = e => { const r = (e.target as Element).closest('.tr-row'), s = r && spots.get(r); if (Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4 || e.detail > 1 && !getSelection()?.isCollapsed && !(s && can(s))) return; if (!s || s.i < 0) { pick(null); return draw(); } pick(s); if (can(s)) { getSelection()?.removeAllRanges(); toggle(s, e.altKey); } else draw(); };
  const copy = (e: ClipboardEvent) => { if (!on || !getSelection()?.isCollapsed || (e.target as Element)?.matches?.('input,textarea')) return; e.clipboardData?.setData('text/plain', worth(on)); e.preventDefault(); }; document.addEventListener('copy', copy);

  /* Find */
  let hits: Uint32Array[] = [], cur = -1, asked = '', job = 0, ended = false, mine: Spot[] = [], from: number[] = []; const MAX = 200000;
  const tell = () => { tally = !asked ? '' : hits.length ? `${(cur + 1).toLocaleString('en')} of ${hits.length.toLocaleString('en')}${ended && hits.length < MAX ? '' : '+'}` : ended ? 'Not found' : 'Looking'; pill(); };
  function reveal(p: Uint32Array) {
    const mineBefore = mine; mine = []; let nd = top, s: Spot = { nd: top, i: 0 };
    if (!bare) for (let d = 0; d < p.length; d++) { s = { nd, i: Math.floor(p[d] / nd.pack) }; if (d === p.length - 1) break; const x = at(s); if (d === p.length - 2 && nd.cols && isBox(x) && !isBox(child(x, p[d + 1])) && !nd.kids.has(s.i)) { const ks = keysOf(x), k = ks ? ks[p[d + 1]] : String(p[d + 1]); let w = room(nd.depth) - nd.keyw - 20, seen = false; for (const c of nd.cols) { if (c.key === k) { seen = w >= c.w && wide(cell(child(x, p[d + 1]))) <= c.w; break; } w -= c.w + 20; } if (seen) break; } if (!nd.kids.has(s.i)) { unfold(s); mine.push(s); } nd = nd.kids.get(s.i)!; }
    const keep = new Set<Node>(); for (let n: Node | null = s.nd; n; n = n.up) keep.add(n); for (const m of mineBefore.reverse()) { const k = m.nd.kids.get(m.i); if (k && !keep.has(k)) shutIt(m); else if (k) mine.push(m); }
    on = s; sc.fit(); sc.show(PT + rowOf(s) * LH, LH, 84);
  }
  function find(q: string, next?: boolean, back?: boolean) {
    if (next && q === asked) { if (hits.length) { cur = (cur + (back ? hits.length - 1 : 1)) % hits.length; reveal(hits[cur]); tell(); } return hits.length; }
    clearTimeout(job); from = hits[cur] ? [...hits[cur]] : top.rows ? pathOf(locate(top, clamp(Math.floor((sc.top - PT) / LH + 1), 0, top.rows - 1))) : []; asked = q; hits = []; cur = -1; ended = !q; re = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null; if (!q) { mine = []; tell(); draw(); return 0; }
    const g = search(root, new RegExp(re!.source, 'i')); const run = (ms: number) => { const stop = performance.now() + ms; while (!ended && performance.now() < stop) { const r = g.next(); if (r.done || hits.length >= MAX) { ended = true; break; } if (r.value) { hits.push(r.value); if (cur < 0 && !before(r.value, from)) { cur = hits.length - 1; reveal(r.value); } } } if (ended && cur < 0 && hits.length) { cur = 0; reveal(hits[0]); } tell(); if (!ended) job = window.setTimeout(run, 0, 10); };
    on = null; draw(); run(30); return ended ? hits.length : undefined;
  }

  const zoom = (n: number) => { n = clamp(n, 9, 30); if (n === size) return; const s = top.rows ? locate(top, clamp(Math.floor((sc.top - PT) / LH), 0, top.rows - 1)) : null, near = sc.top < PT; size = n; try { if (n === 13) delete localStorage[KEY]; else localStorage[KEY] = String(n); } catch { /* storage can be off */ } reflow(); if (s && !near) sc.top = PT + rowOf({ nd: s.nd, i: Math.min(s.i, s.nd.n - 1) }) * LH; sc.fit(); };
  let pinch = 0; sc.box.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) { pinch = 0; return; } e.preventDefault(); pinch += e.deltaY; if (Math.abs(pinch) > 24) { const up = pinch < 0; pinch = 0; zoom((up ? SIZES.find(x => x > size) : SIZES.findLast(x => x < size)) ?? size); } }, { passive: false });
  const move = (r: number) => { r = clamp(r, 0, top.rows - 1); let s = locate(top, r); if (s.i < 0) { const f = locate(top, clamp(r + (on && rowOf(on) > r ? -1 : 1), 0, top.rows - 1)); if (f.i < 0) return; s = f; } pick(s); sc.show(PT + rowOf(s) * LH, LH, 90); };

  reflow(); first(); sc.fit(); { let w = 0; for (let r = 0; r < Math.min(top.rows, 200); r++) { const s = locate(top, r), x = at(s); w = Math.max(w, s.nd.depth * IN + s.nd.keyw + 20 + (s.nd.cols ? s.nd.cols.reduce((a, c) => a + c.w + 20, 0) : s.nd.pack > 1 ? s.nd.pack * (s.nd.cellw + 20) : isBox(x) ? 200 : wide(plain(x).slice(0, 90)))); } ctx.shape(Math.round(clamp(w + pad * 2 + 20, 560, 1080)), Math.round(clamp(PT + top.rows * LH + 40, 240, 820))); }
  sc.box.focus({ preventScroll: true });
  return {
    find, zoom: by => zoom(typeof by !== 'number' ? 13 : (by > 1 ? SIZES.find(x => x > size) : SIZES.findLast(x => x < size)) ?? size),
    key(e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { move(on ? rowOf(on) + (e.key === 'ArrowDown' ? 1 : -1) : clamp(Math.ceil((sc.top - PT) / LH), 0, top.rows - 1)); return true; }
      if (!on) { if (/^(Page(Up|Down)|Home|End| )$/.test(e.key)) sc.box.focus({ preventScroll: true }); return; } const open = on.nd.kids.has(on.i);
      if (e.key === 'ArrowRight') { if (open) move(rowOf(on) + 1); else toggle(on, e.altKey); return true; } if (e.key === 'ArrowLeft') { if (open) toggle(on); else if (on.nd.up) move(rowOf({ nd: on.nd.up, i: on.nd.at })); return true; }
      if (e.key === 'Enter' || e.key === ' ') { toggle(on, e.altKey); return true; } if (e.key === 'c') { void copyText(place(on)); done = 'p'; pill(); clearTimeout(doneT); doneT = window.setTimeout(() => { done = ''; if (!dead) pill(); }, 1200); return true; }
    },
    dispose() { dead = true; clearTimeout(job); clearTimeout(doneT); sc.dispose(); document.removeEventListener('copy', copy); },
  };
};
export default mount;
