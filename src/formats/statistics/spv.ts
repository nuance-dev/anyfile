import { Reader, Xml, Zip, esc } from '../../core/bytes.ts';
import type { Blobby, Bytes, Opened } from '../../core/types.ts';
import { clock, stamp } from './frame.ts';

/** One printed value: its words, the footnotes it points at and small letters after it. */
interface Value { text: string; num?: boolean; notes: number[]; subs: string[]; bold?: boolean }
interface Cat { name: Value; leaf: number; merge?: boolean; kids?: Cat[] }
interface Dim { name: Value; hideName: boolean; hideAll: boolean; n: number; kids: Cat[] }
interface Step { key: string; text: string }

class Table {
  private r: Reader; private v = 3; private decimal = '.'; private grouping = ','; private showVars = 0; private showVals = 0; private enc = new TextDecoder('windows-1252'); private strict = new TextDecoder('utf-8', { fatal: true }); private depth = 0;
  constructor(b: Bytes) { this.r = new Reader(b); }
  private bad(): never { throw new Error('unreadable table'); }
  private count(max = 1e6) { const n = this.r.u32(); if (n > max || n > this.r.b.length) this.bad(); return n; }
  private raw() { return this.r.bytes(this.count()); }
  private say(b: Bytes) { try { return this.strict.decode(b); } catch { return this.enc.decode(b); } }
  private str() { return this.say(this.raw()); }
  private peek() { return this.r.b[this.r.pos]; }
  private maybe(x: number) { if (this.peek() === x) { this.r.skip(1); return true; } return false; }
  private must(x: number) { if (this.r.u8() !== x) this.bad(); }
  private jump() { const n = this.count(), at = this.r.pos; this.r.skip(n); return at; }

  private number(x: number, f: number) {
    if (x === -Number.MAX_VALUE) return '.'; const type = f >> 16 & 255, d = f & 255, neg = x < 0 ? '-' : '';
    if (type === 17) return x.toExponential(d).toUpperCase(); if ([20, 23, 24, 38, 39].includes(type)) return stamp(x * 1000 - 12219379200000, 'yyyy-MM-dd') ?? '.'; if (type === 22 || type === 41) return stamp(x * 1000 - 12219379200000, 'yyyy-MM-dd HH:mm') ?? '.'; if (type === 21 || type === 25) return clock(x);
    if (type === 40 && x && Math.abs(x) < 0.0001 && d) return x.toExponential(d).replace('.', this.decimal).toUpperCase(); let s = Math.abs(x).toFixed(Math.min(d, 20)); if (!+s) return s.replace('.', this.decimal).replace(/^0(?=\D)/, ''); const [i, frac] = s.split('.'); const group = [3, 4, 32].includes(type) ? i.replace(/\B(?=(\d{3})+$)/g, this.grouping) : i; s = (group === '0' && frac ? '' : group) + (frac ? this.decimal + frac : ''); return `${neg}${type === 4 ? '$' : ''}${s}${type === 31 ? '%' : ''}`;
  }
  private mod(): Pick<Value, 'notes' | 'subs' | 'bold'> {
    const r = this.r; if (this.maybe(0x58)) return { notes: [], subs: [] }; this.must(0x31); const notes = Array.from({ length: this.count(999) }, () => r.u16()), subs = Array.from({ length: this.count(999) }, () => this.str()); let bold = false;
    if (this.v === 1) { this.must(0); r.skip(4); this.maybe(0); this.maybe(0); r.skip(4); this.maybe(0); this.maybe(0); } else { const n = this.count(), end = r.pos + n; if (n) { this.jump(); if (this.maybe(0x31)) bold = r.u8() === 1; } r.seek(end); } return { notes, subs, bold };
  }
  private pick(show: number, by: number, name: string, label: string) { const s = show || by || 2; return !label ? name : s === 1 ? name : s === 3 ? `${name} ${label}` : label; }
  private value(): Value {
    if (++this.depth > 40) this.bad(); try {
      const r = this.r; for (let i = 0; i < 4 && this.peek() === 0; i++) r.skip(1); const kind = this.peek();
      if (kind === 1 || kind === 2) { r.skip(1); const m = this.mod(), f = r.u32(), x = r.f64(); let text = this.number(x, f), num = true; if (kind === 2) { this.str(); const label = this.str(), s = r.u8(); if (label) { text = this.pick(s, this.showVals, text, label); num = false; } } return { text, num, ...m }; }
      if (kind === 3 || kind === 6) { r.skip(1); const text = this.str(), m = this.mod(); this.raw(); this.raw(); if (kind === 3) r.skip(1); return { text, ...m }; }
      if (kind === 4) { r.skip(1); const m = this.mod(); r.skip(4); const label = this.str(); this.str(); const s = r.u8(); return { text: this.pick(s, this.showVals, this.str().trimEnd(), label), ...m }; }
      if (kind === 5) { r.skip(1); const m = this.mod(), name = this.str(), label = this.str(); return { text: this.pick(r.u8(), this.showVars, name, label), ...m }; }
      const m = this.mod(), form = this.str(), args: Value[][] = []; for (let n = this.count(9999); n--;) { const k = r.u32(); if (!k) args.push([this.value()]); else { if (k > 1e5) this.bad(); r.skip(4); args.push(Array.from({ length: k }, () => this.value())); } }
      return { text: this.fill(form, args), ...m, notes: [...m.notes, ...args.flat().flatMap(a => a.notes)] };
    } finally { this.depth--; }
  }
  private fill(form: string, args: Value[][]): string {
    let out = ''; for (let i = 0; i < form.length; i++) {
      const c = form[i]; if (c === '\\') { const n = form[++i] ?? ''; out += n === 'n' ? '\n' : n; continue; }
      if (c === '^') { const m = /^\d+/.exec(form.slice(i + 1)); if (m) { out += args[+m[0] - 1]?.[0]?.text ?? ''; i += m[0].length; continue; } }
      if (c === '[') { const m = /^\[((?:\\.|[^\\:\]])*):((?:\\.|[^\\:\]])*):\](\d+)/.exec(form.slice(i)); if (m) { const list = args[+m[3] - 1] ?? []; let k = 0; while (k < list.length) { const part = k === 0 && m[1] ? m[1] : m[2]; let used = 0; const s = part.replace(/\\(.)|[%^](\d+)/g, (_, e: string, d: string) => { if (e) return e === 'n' ? '\n' : e; used = Math.max(used, +d); return list[k + +d - 1]?.text ?? ''; }); out += s; if (!used) break; k += used; } i += m[0].length - 1; continue; } }
      out += c;
    } return out;
  }
  private cat(): Cat { if (++this.depth > 40) this.bad(); const name = this.value(), r = this.r, merge = r.u8() === 1; r.skip(1); const group = r.u8() === 1; r.skip(4); const leaf = r.i32(), n = this.count(); this.depth++; const kids = group ? Array.from({ length: n }, () => this.cat()) : undefined; this.depth -= 2; return { name, leaf, merge, kids }; }

  html(): string {
    const r = this.r, V = (v: Value) => this.markup(v); r.skip(2); this.v = r.u32(); if (this.v !== 1 && this.v !== 3) this.bad(); r.skip(5 + 4 + 16 + 8);
    // The encoding and the marks used in numbers come after the titles, so the titles are read twice.
    const start = r.pos; let title: Value, corner: Value | null, caption: Value | null, notes: { text: Value; mark: Value | null; show: boolean }[]; let alpha = true, omit = false, showTitle = true, showCaption = true, layer = 0;
    for (let round = 0; ; round++) {
      r.seek(start); this.value(); this.maybe(1); this.value(); this.maybe(1); this.must(0x31); title = this.value(); this.maybe(1); const some = () => this.maybe(0x31) ? this.value() : (this.must(0x58), null); corner = some(); caption = some(); notes = Array.from({ length: this.count(9999) }, () => { const text = this.value(), mark = some(); return { text, mark, show: r.i32() > 0 }; }); if (round) break;
      this.maybe(0); for (let i = 0; i < 8; i++) { r.skip(2); this.raw(); r.skip(4 + 4 + 1 + 8); this.raw(); this.raw(); r.skip(1); this.raw(); this.raw(); if (this.v === 3) r.skip(16); } this.jump(); this.jump(); const set = this.jump(), after = r.pos; if (this.v === 3 && after - set > 16) { r.seek(set + 12); omit = r.u8() === 1; r.skip(1); alpha = r.u8() === 1; r.seek(after); }
      for (let n = this.count(); n--;) r.skip(4); const locale = this.str(), code = /\.(.+)$/.exec(locale)?.[1]; try { if (code) this.enc = new TextDecoder(code); } catch { /* the usual one stays */ } layer = r.u32(); r.skip(3 + 4); this.decimal = String.fromCharCode(r.u8()); const g = r.u8(); this.grouping = g ? String.fromCharCode(g) : ''; for (let n = this.count(99); n--;) this.raw(); const n = this.count(), at = r.pos;
      if (this.v === 3 && n) { r.skip(4); r.skip(1); showTitle = r.u8() !== 10; r.skip(2); this.showVars = r.u8(); this.showVals = r.u8(); r.skip(8 + 17 + 1); showCaption = r.u8() !== 0; } r.seek(at + n); this.body = r.pos;
    }
    r.seek(this.body);
    const dims = Array.from({ length: this.count(99) }, (): Dim => { const name = this.value(); r.skip(6); const hideName = r.u8() === 1, hideAll = r.u8() === 1; r.skip(5); const kids = Array.from({ length: this.count() }, () => this.cat()); let n = 0; const walk = (c: Cat) => { if (c.kids) c.kids.forEach(walk); else n = Math.max(n, c.leaf + 1); }; kids.forEach(walk); return { name, hideName, hideAll, n, kids }; });
    const nl = this.count(99), nr = this.count(99), nc = this.count(99), take = (n: number) => Array.from({ length: n }, () => { const d = r.u32(); if (d >= dims.length) this.bad(); return d; }), layers = take(nl), rows = take(nr), cols = take(nc), cells = new Map<number, Value>(); for (let n = this.count(); n--;) { const i = Number(r.v.getBigUint64(r.pos, true)); r.skip(8); if (this.v === 1) this.maybe(0); cells.set(i, this.value()); }
    // Which layer is on top.
    const at = new Array<number>(dims.length).fill(0), above: string[] = []; for (const d of [...dims.keys()].filter(d => layers.includes(d))) { at[d] = dims[d].n ? layer % dims[d].n : 0; layer = Math.floor(layer / Math.max(1, dims[d].n)); const find = (l: Cat[]): Value | undefined => { for (const c of l) { const f = c.kids ? find(c.kids) : c.leaf === at[d] ? c.name : undefined; if (f) return f; } }; above.push(`${V(dims[d].name)}: ${V(find(dims[d].kids) ?? { text: '', notes: [], subs: [] })}`); }
    this.marks = notes.map((n, i) => n.mark?.text || (alpha ? i < 26 ? String.fromCharCode(97 + i) : `${i + 1}` : `${i + 1}`)); this.used.clear();

    const axis = (list: number[], names: boolean) => {
      let out: { at: [number, number][]; path: (Step | null)[] }[] = [{ at: [], path: [] }];
      for (const d of [...list].reverse()) { const dim = dims[d], leaves: { leaf: number; path: Step[] }[] = [], walk = (l: Cat[], path: Step[], id: string) => l.forEach((c, i) => { const step = { key: `${id}.${i}`, text: V(c.name) }; if (c.kids) walk(c.kids, c.merge ? path : [...path, step], step.key); else leaves.push({ leaf: c.leaf, path: [...path, step] }); }); walk(dim.kids, [], ''); if (dim.hideAll) leaves.forEach(l => { l.path = []; }); const deep = leaves.reduce((m, l) => Math.max(m, l.path.length), 0), head = names && !dim.hideName && !dim.hideAll ? [{ key: 'name', text: V(dim.name) }] : []; if (out.length * leaves.length > 2e5) this.bad(); out = out.flatMap(o => leaves.map(l => ({ at: [...o.at, [d, l.leaf] as [number, number]], path: [...o.path, ...head, ...l.path, ...new Array<null>(deep - l.path.length).fill(null)] }))); } return out;
    };
    let R = axis(rows, false), C = axis(cols, true); if (R.length * C.length > 4e5) this.bad();
    const cell = (a: typeof R[0], b: typeof R[0]) => { for (const [d, x] of a.at) at[d] = x; for (const [d, x] of b.at) at[d] = x; let i = 0; dims.forEach((d, k) => { i = i * d.n + at[k]; }); return cells.get(i); };
    if (omit) { const r2 = R.filter(a => C.some(b => cell(a, b))); C = C.filter(b => R.some(a => cell(a, b))); R = r2; }
    const deepR = R[0]?.path.length ?? 0, deepC = C[0]?.path.length ?? 0, same = (l: typeof R, i: number, j: number, k: number) => { for (let q = 0; q <= k; q++) if (l[i].path[q]?.key !== l[j].path[q]?.key) return false; return true; };
    const span = (l: typeof R, i: number, k: number): [number, number] | null => { const p = l[i].path[k]; if (!p || (i && same(l, i - 1, i, k))) return null; let n = 1, m = 1; while (i + n < l.length && same(l, i, i + n, k)) n++; while (k + m < l[i].path.length && l[i].path[k + m] === null) m++; return [n, m]; }, sp = (c: number, w: number) => `${c > 1 ? ` colspan="${c}"` : ''}${w > 1 ? ` rowspan="${w}"` : ''}`;
    let h = `<table>${showTitle && title.text ? `<caption>${V(title)}</caption>` : ''}`; const nameRow = rows.length > 0 && corner === null ? [...rows].reverse().filter(d => !dims[d].hideName).map(d => V(dims[d].name)).join(' / ') : '';
    if (deepC) { h += '<thead>'; for (let k = 0; k < deepC; k++) { h += '<tr>'; if (!k && deepR) h += `<th${sp(deepR, deepC)}>${corner ? V(corner) : nameRow}</th>`; C.forEach((c, i) => { const s = span(C, i, k); if (s) h += `<th class="c"${sp(s[0], s[1])}>${c.path[k]!.text}</th>`; }); h += '</tr>'; } h += '</thead>'; }
    h += '<tbody>'; R.forEach((a, i) => { h += '<tr>'; for (let k = 0; k < deepR; k++) { const s = span(R, i, k); if (s) h += `<th${sp(s[1], s[0])}>${a.path[k]!.text}</th>`; } for (const b of C) { const v = cell(a, b); h += v ? `<td${v.num ? ' class="n"' : ''}>${V(v)}</td>` : '<td></td>'; } h += '</tr>'; }); h += '</tbody></table>';
    const foot = notes.map((n, i) => n.show && (this.used.has(i) || notes.length < 30) ? `<div class="foot">${esc(this.marks[i])}. ${V(n.text)}</div>` : '').join(''); return `${above.map(a => `<div class="foot">${a}</div>`).join('')}${h}${caption && showCaption ? `<div class="foot">${V(caption)}</div>` : ''}${foot}`;
  }
  private body = 0; private marks: string[] = []; private used = new Set<number>();
  private markup(v: Value) { const up = [...new Set(v.notes)].filter(n => this.marks[n] !== undefined); up.forEach(n => this.used.add(n)); const t = esc(v.text).replace(/\n/g, '<br>'), s = `${v.subs.length ? `<sub>${esc(v.subs.join(','))}</sub>` : ''}${up.length ? `<sup>${esc(up.map(n => this.marks[n]).join(','))}</sup>` : ''}`; return `${v.bold ? `<b>${t}</b>` : t}${s}`; }
}

const CSS = 'body{font:14px/1.5 var(--sans);max-width:58em}table{border-collapse:collapse;margin:12px 0 4px;width:auto}caption{caption-side:top;text-align:left;font-weight:600;padding:0 0 6px}th{font-weight:500;text-align:left;vertical-align:top}th.c{text-align:center;vertical-align:bottom}thead tr:last-child th{border-bottom:1.5px solid currentColor}td.n{text-align:right;font-variant-numeric:tabular-nums}.foot{font-size:.85em;opacity:.75}pre{white-space:pre-wrap;font-size:.85em}';
/** Text written in the viewer keeps its bold, italics and breaks, not its fonts. */
const words = (s: string) => s.replace(/<(style|head|script)[\s\S]*?<\/\1>/gi, '').replace(/<(?!\/?(b|i|u|br|p|em|strong|sub|sup)\b)[^>]*>/gi, '').replace(/<(\/?\w+)[^>]*>/g, (_, t) => `<${t.toLowerCase()}>`).replace(/^(\s|<br>)+|(\s|<br>)+$/g, '');

/** SPSS output: an outline in XML, each table in a small binary beside it. */
export async function spv(b: Bytes): Promise<Opened> {
  const z = new Zip(b), parts = z.list().map(e => e.path).filter(p => /^outputViewer\d+(_heading)?\.xml$/.test(p)).sort(), images: Record<string, Blobby> = {}; if (!parts.length) throw new Error('This SPSS output is empty or damaged.'); let tables = 0, charts = 0, lost = 0, size = 0;
  const local = (x: Xml) => x.tag.replace(/^.*:/, ''), kid = (x: Xml, t: string) => x.nodes.find(n => local(n) === t);
  const go = async (x: Xml, deep: number): Promise<string> => {
    let h = ''; const label = kid(x, 'label')?.text.trim() ?? ''; if (label && deep) h += `<h${Math.min(6, deep + 1)}>${esc(label)}</h${Math.min(6, deep + 1)}>`;
    for (const n of x.nodes) {
      if (local(n) === 'heading') { if (n.attr.visibility !== 'collapse' || !/^log$/i.test(kid(n, 'label')?.text ?? '')) h += await go(n, deep + 1); continue; } if (local(n) !== 'container' || n.attr.visibility === 'hidden') continue;
      for (const c of n.nodes) {
        const t = local(c); if (t === 'text') { const html = kid(c, 'html')?.text ?? '', s = words(html); if (!s || c.attr.type === 'title') continue; h += c.attr.type === 'log' ? `<pre>${s.replace(/<br>/g, '\n').replace(/<\/?p>/g, '')}</pre>` : `<p>${s}</p>`; continue; }
        if (t === 'table') { if (c.attr.type === 'note') continue; const at = c.nodes.flatMap(k => local(k) === 'tableStructure' ? k.nodes : []).find(k => local(k) === 'dataPath')?.text.trim(); tables++; if (size > 3e7) { lost++; continue; } try { if (!at || !z.has(at)) throw new Error('old kind of table'); const s = new Table(await z.read(at)).html(); size += s.length; h += s; } catch { lost++; h += `<p><i>${esc(kid(n, 'label')?.text.trim() || 'Table')}: this table could not be read.</i></p>`; } continue; }
        if (t === 'image' || t === 'object') { const at = kid(c, 'dataPath')?.text.trim() ?? c.attr.uri; if (at && z.has(at) && /\.(png|jpe?g)$/i.test(at)) { images[at] = { type: /png$/i.test(at) ? 'image/png' : 'image/jpeg', data: await z.read(at) }; h += `<p><img src="img:${esc(at)}"></p>`; } else charts++; continue; } if (t === 'graph' || t === 'model' || t === 'tree') { charts++; h += `<p><i>${esc(kid(n, 'label')?.text.trim() || 'Chart')} (a chart that only SPSS can draw)</i></p>`; }
      }
    } return h;
  };
  let html = ''; for (const p of parts) { const root = Xml.parse(await z.text(p)), top = local(root) === 'heading' ? root : root.nodes.find(n => local(n) === 'heading'); if (top) html += await go(top, /_heading/.test(p) ? 1 : 0); } if (!html) throw new Error('This SPSS output is empty.');
  return { view: { kind: 'doc', html, css: CSS, images }, facts: { Tables: tables || undefined, Charts: charts ? `${charts}, not shown` : undefined, Unread: lost ? `${lost} tables` : undefined } };
}
