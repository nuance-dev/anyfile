// Samsung Notes: typed text in one record, ink page by page. Layout after the open MIT notes on the format.
import { Zip, esc } from '../../core/bytes.ts';
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Input, Opened } from '../../core/types.ts';
import { book, bounds, hex, strokes, svg, type Leaf, type Stroke } from './ink.ts';
import { box, doc, keep, type Images } from './note.ts';

const short = (r: Reader) => { const n = r.u16(); return n === 0xffff ? '' : wide(r, n); }, wide = (r: Reader, n: number) => new TextDecoder('utf-16le', { ignoreBOM: true }).decode(r.bytes(n * 2)), uint = (r: Reader) => { let v = 0; for (let i = 0, n = r.u8(); i < n; i++) v += r.u8() * 2 ** (8 * i); return v; };
const argb = (v: number): [string, number] => [hex(v >> 16 & 255, v >> 8 & 255, v & 255), (v >>> 24) / 255], step = (w: number) => (w & 32768 ? -1 : 1) * (w & 32767);
interface Span { t: number; a: number; b: number; v: number; url?: string } interface Obj { at: number; html?: string; img?: number }
interface Text { text: string; spans: Span[]; paras: { t: number; a: number; b: number; v: number; w: number }[]; objs: Obj[] }

const shape = (r: Reader, at: number) => { const u = (p: number) => p + 4 <= r.b.length ? r.v.getUint32(p, true) : -1, k = (p: number) => p + 2 <= r.b.length ? r.v.getUint16(p, true) : -1; const n = u(at); if (n < 6 || k(at + 4) !== 0) return null; const m = u(at + n); if (m < 6 || k(at + n + 4) !== 6) return null; const s = at + n + m; if (k(s + 4) !== 7) return null; return { s, own: s + u(s + 6), mask: u(s + 13), size: u(s) }; };
function textAt(r: Reader, at: number, ver: number, deep = 0): { t: Text; end: number } | null {
  const s = shape(r, at); if (!s || !(s.mask & 1) || s.own + 4 > r.b.length) return null; const n = r.v.getUint32(s.own, true); if (s.own + 4 + n > r.b.length) return null; try { const q = new Reader(r.b.subarray(s.own + 4, s.own + 4 + n)), t = common(q, ver, deep); return q.left ? null : { t, end: s.own + 4 + n }; } catch { return null; }
}
const inner = (r: Reader, ver: number, deep: number) => { const out: Text[] = [], s = shape(r, 0); let at = s ? s.s + s.size : 0; while (at < r.b.length - 6 && out.length < 5000) { const c = textAt(r, at, ver, deep); if (c) { out.push(c.t); at = c.end; } else at++; } return out; };
function common(r: Reader, ver: number, deep: number): Text {
  const text = wide(r, r.u32()), spans: Span[] = [], paras: Text['paras'] = [], objs: Obj[] = [];
  for (let i = r.u32(); i > 0; i--) { const q = new Reader(r.bytes(r.u16())), s: Span = { t: q.u32(), a: q.u32(), b: q.u32(), v: 0 }; q.skip(4); if (s.t === 9) { q.skip(8); const n = q.left >= 4 ? q.u32() : 0; if (n && n !== 0xffffffff) s.url = wide(q, n); } else s.v = q.left >= 4 ? q.i32() : q.left ? q.u8() : 0; spans.push(s); }
  for (let i = r.u32(); i > 0; i--) { const q = new Reader(r.bytes(r.u16())); paras.push({ t: q.u32(), a: q.u32(), b: q.u32(), v: q.left >= 4 ? q.u32() : 0, w: q.left >= 4 ? q.u32() : 0 }); }
  r.skip(17); r.skip(r.u16() * 8);
  if (ver >= 2035) { const f = r.u32(); r.skip(4); if (f & 1) for (let i = r.u32(); i > 0; i--) { const q = new Reader(r.bytes(r.u32())), n = q.u32(), t = q.u32(), b = new Reader(q.bytes(n)), at = q.u32(); if (t === 3) { const s = shape(b, 0); if (s && b.b[s.own + 4] === 2) objs.push({ at, img: b.v.getUint32(s.own + 6, true) }); } else if (deep < 2 && t === 22) { const s = shape(b, 0), cells = inner(b, ver, deep + 1); let c = 0; if (s) { const ta = s.s + s.size; if (b.v.getUint16(ta + 4, true) === 22) c = b.v.getUint32(ta + b.v.getUint32(ta + 6, true), true); } if (c > 0 && cells.length % c === 0) { let h = ''; for (let k = 0; k < cells.length; k += c) h += `<tr>${cells.slice(k, k + c).map(x => `<td>${flow(x)}</td>`).join('')}</tr>`; objs.push({ at, html: `<table>${h}</table>` }); } } else if (deep < 2 && t === 23) { const [, code] = inner(b, ver, deep + 1); if (code) objs.push({ at, html: `<pre><code>${esc(code.text)}</code></pre>` }); } } }
  return { text, spans, paras, objs };
}
/** Paragraph by paragraph, letter runs inside. Styles 0, 1 and 2 are title sizes, 3 is body text. */
function flow(t: Text): string {
  let out = '', at = 0; const obj = new Map(t.objs.map(o => [o.at, o])), num: number[] = [];
  t.text.split('\n').forEach((line, i) => {
    const get = (k: number) => t.paras.findLast(p => p.t === k && i >= p.a && i < p.b), style = get(10)?.v ?? 3, bul = get(5), ind = get(2)?.w || get(2)?.v || 0, end = at + line.length; const cuts = [...new Set([at, end, ...t.spans.flatMap(s => [s.a, s.b]), ...t.objs.flatMap(o => [o.at, o.at + 1])].filter(x => x >= at && x <= end))].sort((a, b) => a - b); let h = '', block = '';
    for (let c = 0; c + 1 < cuts.length; c++) { const a = cuts[c], b = cuts[c + 1], o = obj.get(a); if (o && t.text[a] === '\ufffc') { if (o.img !== undefined) h += `<img src="img:${o.img}">`; else block += o.html ?? ''; continue; } let s = esc(t.text.slice(a, b).replace(/\ufffc/g, '')); if (!s) continue; const on = (k: number) => t.spans.findLast(x => x.t === k && x.a <= a && x.b >= b); if (on(5)?.v) s = `<b>${s}</b>`; if (on(6)?.v) s = `<i>${s}</i>`; if (on(7)?.v) s = `<u>${s}</u>`; if (on(20)?.v) s = `<s>${s}</s>`; const hi = on(17); if (hi && hi.v >>> 24) s = `<mark style="background:${argb(hi.v)[0]}">${s}</mark>`; const u = on(9)?.url; if (u && /^(https?:|mailto:)/.test(u)) s = `<a href="${esc(u)}">${s}</a>`; h += s; }
    const k = bul?.v ?? 0, pad = ind ? ` style="margin-left:${Math.min(ind, 12) * 1.4}em"` : ''; if (!k) num.length = 0; let mark = ''; if (k === 2 || k === 3) mark = box(!!bul?.w || k === 3); else if (k === 1) { num[ind] = (num[ind] ?? 0) + 1; num.length = ind + 1; mark = `<span class="box">${num[ind]}.</span>`; } else if (k) mark = '<span class="box">•</span>';
    const tag = style < 3 ? `h${style + 1}` : 'p'; if (h || !block) out += h ? `<${tag}${tag === 'p' ? ' class="ln"' : ''}${pad}>${mark}${h}</${tag}>` : i ? '<br>' : ''; out += block; at = end + 1;
  });
  return out;
}

function ink(b: Bytes): { w: number; h: number; strokes: Stroke[]; missed: number } {
  const r = new Reader(b), w = r.seek(22).u32(), h = r.u32(), layers: { n: number; l: Stroke[] }[] = []; let missed = 0; r.seek(r.seek(0).u32());
  const obj = (l: Stroke[] | null, deep = 0) => { const t = r.u8(), kids = r.u16(), n = r.u32() - 32, q = new Reader(r.bytes(n)); r.skip(32); try { const s = t === 1 || t === 15 ? pen(q) : t === 7 || t === 8 ? lines(q, t) : null; if (!s) missed++; else l?.push(...s); } catch { missed++; } if (deep < 20) for (let i = 0; i < kids; i++) obj(l, deep + 1); };
  const n = r.u16(); r.skip(2); try { for (let i = 0; i < n; i++) { const s = r.pos, hs = r.u32(), off = r.b[s + 9] & 1, no = r.v.getUint32(s + 12, true); r.seek(s + hs); const l: Stroke[] = []; for (let k = r.u32(); k > 0; k--) obj(off ? null : l); r.skip(32); layers.push({ n: no, l }); } } catch { missed++; }
  return { w: w > 100 && w < 20000 ? w : 1080, h: h > 100 && h < 60000 ? h : 1527, strokes: layers.sort((a, b) => a.n - b.n).flatMap(x => x.l), missed };
}
function pen(q: Reader): Stroke[] | null {
  let at = 0; while (at + 6 <= q.b.length && q.v.getUint16(at + 4, true) !== 1) { const n = q.v.getUint32(at, true); if (n < 6) return null; at += n; } if (at + 6 > q.b.length) return null;
  const r = new Reader(q.b.subarray(at, at + q.v.getUint32(at, true)), true, 6), end = r.u32(), g = uint(r), st = uint(r), n = r.u16(); if (!n) return null; const p: number[] = [], w: number[] = [];
  if (g & 1) { let x = r.f64(), y = r.f64(); p.push(x, y); for (let i = 1; i < n; i++) { x += step(r.u16()) / 32; y += step(r.u16()) / 32; p.push(x, y); } if (end - r.pos >= 4 + 2 * (n - 1)) { let f = r.f32(); w.push(f); for (let i = 1; i < n; i++) { f += step(r.u16()) / 4096; w.push(f); } } }
  else { const rest = n * (8 + (g & 4 ? 8 : 0)) + 2, big = end - r.pos === n * 16 + rest; if (!big && end - r.pos !== n * 8 + rest) return null; for (let i = 0; i < n * 2; i++) p.push(big ? r.f64() : r.f32()); for (let i = 0; i < n; i++) w.push(r.f32()); }
  r.seek(end); if (st & 2) r.skip(4); const [color, alpha] = argb(st & 4 ? r.u32() : 0xff000000), size = st & 8 ? r.f32() : 2; if (!(size > 0 && size < 2000)) return null; const mark = alpha < .95;
  return [{ p, w: mark || w.length !== n ? size * (mark ? 1 : .45) : w.map(v => size * (.16 + .55 * Math.max(0, Math.min(1, v)))), color, alpha, under: mark }];
}
function lines(q: Reader, t: number): Stroke[] | null {
  let at = 0, width = 0; const out: number[][] = []; while (at + 6 <= q.b.length) { const n = q.v.getUint32(at, true), k = q.v.getUint16(at + 4, true); if (n < 6 || at + n > q.b.length) return null; const r = new Reader(q.b.subarray(at, at + n)), own = r.seek(6).u32(); if (k === 6) width = r.seek(own + 4).f32(); else if (k === t) { r.seek(t === 7 ? 61 : own); let c: number[] = []; for (let i = r.u32(); i > 0; i--) { const m = r.u8(); if (m === 1) { if (c.length) out.push(c); c = [r.f64(), r.f64()]; } else if (m === 2) c.push(r.f64(), r.f64()); else if (m === 3) { const x = c[c.length - 2], y = c[c.length - 1], a = r.f64(), b = r.f64(), d = r.f64(), e = r.f64(); for (let s = 1; s <= 12; s++) { const u = s / 12; c.push((1 - u) ** 2 * x + 2 * (1 - u) * u * a + u * u * d, (1 - u) ** 2 * y + 2 * (1 - u) * u * b + u * u * e); } } else if (m === 6) c.push(c[0], c[1]); else return null; } if (c.length) out.push(c); } at += n; }
  return out.length && width > 0 ? out.map(p => ({ p, w: width })) : null;
}

export async function samsung({ bytes }: Input): Promise<Opened> {
  const z = new Zip(bytes), r = new Reader(await z.read('note.note'), true, 14), ver = r.u32(); short(r); r.skip(4); const made = r.u64(); r.u64(); r.skip(20); const title = textAt(new Reader(r.bytes(r.u32())), 0, ver)?.t.text.trim(), body = textAt(new Reader(r.bytes(r.u32())), 0, ver)?.t;
  const images: Images = {}; if (z.has('media/mediaInfo.dat')) try { const m = new Reader(await z.read('media/mediaInfo.dat'), true, 4); for (let i = m.u16(); i > 0; i--) { const e = new Reader(m.bytes(m.u32())), id = e.u32(), f = `media/${short(e)}`; if (z.has(f) && !/\.(m4a|spi|amr)$/.test(f)) keep(images, String(id), await z.read(f)); } } catch { /* the rest of the list is cut */ }
  const order: string[] = []; if (z.has('pageIdInfo.dat')) try { const p = new Reader(await z.read('pageIdInfo.dat'), true, 32); for (let i = p.u16(); i > 0; i--) { order.push(short(p)); p.skip(32); } } catch { /* by name then */ }
  for (const e of z.list()) if (e.path.endsWith('.page') && !order.includes(e.path.slice(0, -5))) order.push(e.path.slice(0, -5));
  const pages = []; for (const p of order) if (z.has(`${p}.page`)) try { pages.push(ink(await z.read(`${p}.page`))); } catch { /* a page we cannot read */ } while (pages.length && !pages[pages.length - 1].strokes.length) pages.pop();
  const typed = body && (body.text.trim() || body.objs.length) ? doc([{ title, date: made / 1000, html: flow(body) }], images) : null, missed = pages.reduce((a, p) => a + p.missed, 0), facts = { Title: title || undefined, Note: missed ? 'Some objects on the pages are not shown' : undefined };
  if (!pages.some(p => p.strokes.length)) { if (typed) return typed; throw new Error('nothing to show'); }
  const leaves: Leaf[] = pages.map(p => { const b = bounds(p.strokes), h = Math.max(p.h, b ? b[1] + b[3] + 20 : 0); return { w: p.w, h, draw: () => svg(p.w, h, strokes(p.strokes), { paper: '#fcfcfc' }) }; }), o = await book(leaves, facts);
  return typed ? { ...o, also: [{ name: 'Typed text', view: typed.view }] } : o;
}
