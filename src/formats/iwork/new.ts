// Documents from iWork 2013 and later.
import { Draw } from './draw.ts';
import { Html, type Look } from './html.ts';
import { Store, type Pack, type Pb } from './iwa.ts';
import type { Block, Fill, Item, Table } from './model.ts';
import { Styles } from './styles.ts';
import { read } from './text.ts';

export interface Leaf { items: Item[]; back?: Fill; draw?: (h: Html) => string; name?: string }
export interface Doc { kind: 'pages' | 'key' | 'numbers'; w: number; h: number; count: number; leaf(i: number): Leaf; /** Everything in reading order. */ flow?: { blocks: Block[]; loose: Item[] }; sheets?: { name: string; back?: Fill; items: Item[]; tables: { name: string; table: Table }[] }[]; facts: Record<string, string | number | undefined>; notes?: string[] }
const WEB = /\.(jpe?g|png|gif|webp|svg|avif|bmp|tiff?|pdf|heic|heif)$/i, SEEN = /\.(jpe?g|png|gif|webp|avif|bmp)$/i;

export async function load(k: Pack): Promise<Doc> {
  const s = new Store(); let bad = 0; for (const n of k.names()) if (n.startsWith('Index/') && n.endsWith('.iwa')) { try { const b = await k.read(n); if (b) s.add(b); } catch (e) { bad++; if (n === 'Index/Document.iwa') throw e; } }
  const files = new Map<number, string>(), names = new Set(k.names()); for (const o of s.all(11006)) for (const d of o.pb.ms(4)) { const id = d.n(1) ?? 0; for (const n of [d.s(4), d.s(3)]) if (n && names.has('Data/' + n)) { files.set(id, 'Data/' + n); break; } } if (!files.size) for (const n of names) { const m = /^Data\/.*-(\d+)\.\w+$/.exec(n); if (m) files.set(+m[1], n); }
  const pics = (id?: number, small?: number) => { const a = files.get(id ?? -1), b = files.get(small ?? -1); return a && SEEN.test(a) ? a : b && SEEN.test(b) ? b : a && WEB.test(a) ? a : undefined; };
  const st = new Styles(s, pics), dr = new Draw(st), root = s.get(1); let doc: Doc | undefined; const pages = root?.type === 10000 ? root : [...s.all(10000)][0];
  if (pages) doc = paper(s, st, dr, pages.pb); else if (root) { const loc = root.pb.at(3, 1, 1)?.s(4) ?? root.pb.at(8, 1)?.s(4) ?? root.pb.at(3, 1)?.s(4); if (loc) dr.tables.loc = loc; const show = s.go(root.pb, 2); doc = root.pb.has(1) && !show?.m(3) ? sheets(s, dr, root.pb) : show ? slides(s, st, dr, show) : undefined; } if (!doc) throw new Error('This document is damaged.');
  if (bad) doc.facts['Damaged parts'] = bad; return doc;
}

function slides(s: Store, st: Styles, dr: Draw, show: Pb): Doc {
  const size = show.m(4), tree = show.m(3), nodes: Pb[] = [], seen = new Set<number>(); const walk = (id: number | undefined, depth: number) => { if (!id || seen.has(id) || depth > 60) return; seen.add(id); const n = s.get(id)?.pb; if (!n) return; if (n.ref(2)) nodes.push(n); for (const c of n.refs(1)) walk(c, depth + 1); };
  for (const id of tree?.refs(2) ?? []) walk(id, 0); if (!nodes.length) walk(tree?.ref(1), 0); if (!nodes.length) throw new Error('This presentation has no slides.');
  const back = (id: number | undefined) => Styles.first(st.chain(id, [1], [11]), p => p.m(1)), list = (m: Pb) => { const z = m.refs(42); return z.length ? z : m.refs(7); };
  const text = (n: Pb) => { const note = s.go(s.go(n, 27), 1); return note ? read(st, note, dr).map(b => b.runs.map(r => r.t).join('')).join('\n').trim() : ''; };
  const lacks = nodes.some(n => { const m = s.go(n, 2), i = m && (back(m.ref(1)) ?? back(s.go(m, 17)?.ref(1)))?.m(3); return !!i && !st.pics(i.m(6)?.n(1) ?? i.m(7)?.n(1)); });
  return {
    kind: 'key', w: size?.n(1) || 1024, h: size?.n(2) || 768, count: nodes.length, facts: { Slides: nodes.length, 'Skipped slides': nodes.filter(n => n.b(4)).length || undefined, 'Not in the file': lacks ? 'the background picture, which Keynote keeps itself' : undefined }, notes: nodes.map(n => { const m = s.go(n, 2); return m ? text(m) : ''; }),
    leaf(i) {
      const n = nodes[i], m = s.go(n, 2), items: Item[] = []; if (!m) return { items }; const t = s.go(m, 17), fixed = (q: Pb) => new Set([q.ref(5), q.ref(6), q.ref(30), q.ref(20)]);
      if (t) { const not = fixed(t); for (const e of t.ms(28)) not.add(e.ref(2)); for (const id of list(t)) if (!not.has(id)) { const it = dr.item(id); if (it) items.push(it); } }
      const all = list(m), hold = fixed(m); if (n.b(18) && m.ref(20) && !all.includes(m.ref(20)!)) all.push(m.ref(20)!);
      for (const id of all) { const it = dr.item(id); if (!it) continue; if (hold.has(id) && it.kind === 'shape' && !it.text && !it.fill && !it.stroke) continue; items.push(it); } return { items, back: st.fill(back(m.ref(1)) ?? back(t?.ref(1))) };
    },
  };
}

function sheets(s: Store, dr: Draw, root: Pb): Doc {
  const all = root.refs(1).flatMap(id => { const o = s.get(id); return o ? [o.type === 3 && o.pb.m(1) ? o.pb.m(1)! : o.pb] : []; }), list = all.filter(p => !p.b(25)).map((p, i) => { const items = p.refs(2).flatMap(id => dr.item(id) ?? []), tables: { name: string; table: Table }[] = []; const dig = (l: Item[]) => { for (const x of l) if (x.kind === 'table') tables.push({ name: x.table.name, table: x.table }); else if (x.kind === 'group') dig(x.items); }; dig(items); return { name: p.s(1) ?? `Sheet ${i + 1}`, back: dr.st.fill(Styles.first(dr.st.chain(p.ref(22), [1], [3]), q => q.m(1))), items, tables }; });
  if (!list.length) throw new Error('This spreadsheet has no sheets.'); return { kind: 'numbers', w: 0, h: 0, count: 0, leaf: () => ({ items: [] }), sheets: list, facts: { Sheets: list.length, Tables: list.reduce((a, l) => a + l.tables.length, 0) || undefined } };
}

function paper(s: Store, st: Styles, dr: Draw, root: Pb): Doc {
  const W = root.n(30) || 612, H = root.n(31) || 792, ml = root.n(32) ?? 72, mr = root.n(33) ?? 72, mt = root.n(34) ?? 72, mb = root.n(35) ?? 72, hm = root.n(36) ?? 36, fm = root.n(37) ?? 36, loc = root.at(15, 1)?.s(4); if (loc) dr.tables.loc = loc;
  const body = s.go(root, 4), set = s.go(root, 7), hasBody = set?.b(1) !== false && !!body, float = new Map<number, number[]>(), loose: Item[] = []; for (const g of s.go(root, 3)?.ms(1) ?? []) float.set(g.n(1) ?? 0, [...g.ms(2), ...g.ms(4), ...g.ms(3)].flatMap(e => e.ref(1) ?? []));
  const order = new Map((s.go(root, 20)?.refs(1) ?? []).map((id, i) => [id, i])), stack = (ids: number[]) => ids.sort((a, b) => (order.get(a) ?? -1) - (order.get(b) ?? -1));
  const pinned: [at: number, id: number][] = []; dr.anchored = (id, at) => { if (!pinned.some(p => p[1] === id)) pinned.push([at, id]); }; const flow = hasBody ? read(st, body, dr) : []; const pins = [...pinned]; dr.anchored = () => {};
  const secs = (body?.m(17)?.ms(1) ?? []).flatMap(e => { const o = e.ref(2); return o ? [[e.n(1) ?? 0, o] as [number, number]] : []; }), chars = body ? body.raw(3).reduce<number>((n, v) => n + new TextDecoder().decode(v as Uint8Array).length, 0) : 0;
  interface P { from: number; to: number; sec?: number; first: boolean; box?: { x: number; y: number; w: number; h: number } } const pages: P[] = [];
  const state = [...s.all(10131)][0]?.pb; if (hasBody) for (const [si, sh] of (state?.ms(5) ?? []).entries()) for (const [pi, ph] of sh.ms(1).entries()) { const t = ph.ms(2).map(t => ({ r: t.m(3), o: t.m(8) ?? t.m(1), z: t.m(9) ?? t.m(2) })).filter(t => t.r); if (!t.length) { pages.push({ from: 0, to: 0, sec: secs[si]?.[1], first: !pi }); continue; } const from = Math.min(...t.map(t => t.r!.n(1) ?? 0)), to = Math.max(...t.map(t => (t.r!.n(1) ?? 0) + (t.r!.n(2) ?? 0))), w = t[0].z?.n(1), h = t[0].z?.n(2); pages.push({ from, to, sec: secs[si]?.[1], first: !pi, box: w && h ? { x: t[0].o?.n(1) ?? 0, y: t[0].o?.n(2) ?? 0, w, h } : undefined }); }
  // The saved layout is only used when it covers the text without holes.
  let at = 0; const real = pages.filter(p => p.to > p.from), whole = real.every(p => { const ok = Math.abs(p.from - at) <= 1; at = p.to; return ok; }) && at >= chars - 1; const laid = hasBody && whole && pages.length > 0; if (!laid && hasBody) pages.length = 0;
  if (!hasBody) { const n = Math.max(1, secs.length, ...[...float.keys()].map(k => k + 1)); for (let i = 0; i < Math.min(n, 5000); i++) pages.push({ from: 0, to: 0, sec: secs[Math.min(i, secs.length - 1)]?.[1], first: true }); }
  for (const [i, l] of float) for (const id of l) if (!hasBody || !laid || !pages[i]) { const it = dr.item(id); if (it) loose.push(it); } if (!laid) for (const [at, id] of pins) { const it = dr.item(id); if (!it) continue; const b = flow.filter(b => b.at <= at).at(-1); if (b) b.runs.push({ t: '', c: {}, item: it }); else loose.push(it); }
  const cols = (from: number) => { const e = (body?.m(12)?.ms(1) ?? []).filter(e => (e.n(1) ?? 0) <= from).at(-1), c = Styles.first(st.chain(e?.ref(2), [1], [11]), p => p.b(6) ? null : p.m(7)), q = c?.m(1); return { n: Math.min(10, q?.n(1) ?? (c?.m(2) ? 1 + c.m(2)!.ms(2).length : 1)), gap: q?.n(2) ?? 12 }; };
  const before = (p: P) => { let n = 0; for (const b of flow) for (const r of b.runs) if (r.note && b.at < p.from) n++; return n; };
  return {
    kind: 'pages', w: W, h: H, count: pages.length, flow: flow.length || loose.length ? { blocks: flow, loose: laid ? [] : loose } : undefined, facts: { Pages: pages.length || undefined, Template: undefined },
    leaf(i) {
      const p = pages[i], items: Item[] = [], sec = s.get(p.sec)?.pb, kind = p.first && sec?.b(18) ? 23 : i % 2 === 1 && sec?.b(19) ? 24 : 25, m = s.go(sec, kind) ?? s.go(sec, 25) ?? s.go(sec, 23), bare = kind === 23 && sec?.b(28);
      for (const id of m?.refs(3) ?? []) { const it = dr.item(id); if (it) items.push(it); }
      const over: Item[] = stack([...(float.get(i) ?? []), ...pins.filter(([a]) => a >= p.from && a < p.to).map(q => q[1])]).flatMap(id => dr.item(id) ?? []);
      return { items, draw: h => {
        const look: Look = { page: i + 1, pages: pages.length, notes: { list: [], from: before(p) } }, out: string[] = []; const strip = (refs: number[], css: string) => { const cells = refs.slice(0, 3).map((id, n) => { const b = read(st, s.get(id)?.pb, dr); return b.some(x => x.runs.length) ? `<div style="position:absolute;left:0;right:0;${css};text-align:${['left', 'center', 'right'][refs.length === 3 ? n : 0]}">${h.blocks(b.map(x => ({ ...x, p: { ...x.p, before: 0, after: 0, align: refs.length === 3 && !x.p.align ? [0, 2, 1][n] : x.p.align } })), look)}</div>` : ''; }).join(''); if (cells) out.push(`<div style="position:absolute;left:${ml}px;right:${mr}px;top:0;bottom:0;white-space:pre-wrap;pointer-events:none">${cells}</div>`); };
        if (!bare) { strip(m?.refs(1) ?? [], `top:${hm}px`); strip(m?.refs(2) ?? [], `bottom:${fm}px`); }
        if (p.to > p.from) {
          const b = p.box ?? { x: 0, y: 0, w: W - ml - mr, h: H - mt - mb }, c = cols(p.from), text = h.blocks(read(st, body, dr, p.from, p.to).map((x, j) => j ? x : { ...x, p: { ...x.p, before: 0 } }), look), notes = look.notes!.list;
          out.push(`<div style="position:absolute;left:${ml + b.x}px;top:${mt + b.y}px;width:${b.w}px;height:${b.h}px;white-space:pre-wrap;overflow-wrap:break-word;tab-size:36px${c.n > 1 ? `;column-count:${c.n};column-gap:${c.gap}px;column-fill:auto` : ''}">${wraps(over, ml + b.x, mt + b.y, b.w, b.h)}${text}</div>`);
          if (notes.length) out.push(`<div style="position:absolute;left:${ml}px;right:${mr}px;bottom:${mb}px;background:#fff;white-space:pre-wrap"><div style="width:33%;border-top:.5px solid #000;margin-bottom:5px"></div>${notes.map(n => h.blocks(n.blocks.map((x, j) => j ? x : { ...x, runs: [{ t: `${n.n} `, c: {} }, ...x.runs] }), { page: i + 1 })).join('')}</div>`);
        }
        return out.join('') + over.map(x => h.item(x, look)).join('');
      } };
    },
  };
}

/** Room that the text leaves for what floats over it: one invisible shape on each side. */
export function wraps(items: Item[], x0: number, y0: number, w: number, h: number): string {
  const side: [number, number, number][][] = [[], []]; for (const i of items) { if (i.wrap === undefined || i.kind === 'shape' && !i.fill && !i.stroke && !i.text) continue; const c = i.kind === 'pic' ? i.crop : undefined, l = i.x + (c?.x ?? 0) - x0 - i.wrap, r = l + (c?.w ?? i.w) + 2 * i.wrap, t = i.y + (c?.y ?? 0) - y0 - i.wrap, b = t + (c?.h ?? i.h) + 2 * i.wrap; if (r <= 0 || l >= w || b <= 0 || t >= h) continue; const right = w - r < l; side[right ? 1 : 0].push([Math.max(0, t), Math.min(h, b), Math.min(w, right ? w - l : r)]); }
  return side.map((l, i) => { if (!l.length) return ''; const W = Math.max(...l.map(b => b[2])), H = Math.max(...l.map(b => b[1])), cuts = [...new Set(l.flatMap(b => [b[0], b[1]]))].sort((a, b) => a - b), pts: string[] = [], X = (v: number) => `${(i ? W - v : v).toFixed(1)}px`; pts.push(`${X(0)} 0px`); let last = 0; for (const c of cuts) { const v = Math.max(0, ...l.filter(b => b[0] <= c && b[1] > c).map(b => b[2])); pts.push(`${X(last)} ${c.toFixed(1)}px`, `${X(v)} ${c.toFixed(1)}px`); last = v; } pts.push(`${X(0)} ${H.toFixed(1)}px`); return `<div style="float:${i ? 'right' : 'left'};width:${W.toFixed(1)}px;height:${H.toFixed(1)}px;shape-outside:polygon(${pts.join(',')})"></div>`; }).join('');
}
