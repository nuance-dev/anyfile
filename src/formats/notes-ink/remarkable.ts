// reMarkable pages: flat strokes in versions 3 and 5, a tree of tagged blocks in version 6. Units are screen pixels, 1404 across.
import { Reader, Zip, esc } from '../../core/bytes.ts';
import type { Bytes, Input, Opened, Page } from '../../core/types.ts';
import { book, bounds, hex, n2, strokes, svg, type Leaf, type Stroke } from './ink.ts';
import { onPdf } from './pdf.ts';

const INK = ['#000000', '#909090', '#ffffff', '#fbf719', '#00ff00', '#ffc0cb', '#4e69c9', '#b33e39', '#7d7d7d', '#fff27a', '#a1d87d', '#8bd0e5', '#b782cd', '#f7e851'], MARK = ['#fff27a', '#d0d0d0', '#ffffff', '#fff27a', '#b9f29a', '#ffc4d6'];
const W = 1404, H = 1872;
interface Sheet { strokes: Stroke[]; text: string; top?: number; bottom: number; left: number; right: number }

function pen(tool: number, color: number, rgba?: string): Partial<Stroke> | null {
  if (tool === 8) return null; if (tool === 6) return { color: '#ffffff' }; if (tool === 5 || tool === 18) return { color: rgba ?? MARK[color] ?? INK[color], under: true, flat: true }; if (tool === 23) return { color: rgba ?? INK[color], alpha: .35, under: true };
  return { color: rgba ?? INK[color] ?? '#000000', alpha: tool === 1 || tool === 14 ? .75 : tool === 7 || tool === 13 ? .85 : 1 };
}

function flat(r: Reader, v: number): Sheet {
  const out: Stroke[] = []; r.seek(43); const layers = r.i32(); if (layers < 0 || layers > 1000) throw new Error('bad page');
  for (let l = 0; l < layers; l++) { const n = r.i32(); for (let i = 0; i < n; i++) { const tool = r.i32(), color = r.i32(); r.skip(4); const base = r.f32(); if (v >= 5) r.skip(4); const c = r.i32(); if (c < 0 || c * 24 > r.left) throw new Error('bad stroke'); const p: number[] = [], w: number[] = []; for (let k = 0; k < c; k++) { p.push(r.f32(), r.f32()); r.skip(8); w.push(r.f32()); r.skip(4); } const o = pen(tool, color); if (o && c) out.push({ p, w: tool === 5 || tool === 18 ? 30 : w.some(x => x > 0) ? w : base, ...o }); } }
  return { strokes: out, text: '', bottom: H, left: 0, right: W };
}

type Id = string; const END = 281474976710655;
/** Fields carry their number and size; anything unknown is stepped over by its block's length. */
class Tags {
  r: Reader; end: number; constructor(r: Reader, end: number) { this.r = r; this.end = end; }
  has(i: number, t: number) { if (this.r.pos >= this.end) return false; const p = this.r.pos, v = this.r.varint(); this.r.seek(p); return v === i * 16 + t; }
  need(i: number, t: number) { const v = this.r.varint(); if (v !== i * 16 + t) throw new Error(`field ${i} missing`); }
  raw(): Id { return `${this.r.u8()}:${this.r.varint()}`; }
  id(i: number) { this.need(i, 15); return this.raw(); } int(i: number) { this.need(i, 4); return this.r.u32(); } f32(i: number) { this.need(i, 4); return this.r.f32(); } f64(i: number) { this.need(i, 8); return this.r.f64(); } bool(i: number) { this.need(i, 1); return this.r.u8() !== 0; }
  sub(i: number) { this.need(i, 12); const n = this.r.u32(); if (this.r.pos + n > this.end) throw new Error('bad block'); return new Tags(this.r, this.r.pos + n); }
  done() { this.r.seek(this.end); }
  str(i: number, fmt?: (n: number) => void) { const s = this.sub(i), n = this.r.varint(); this.r.u8(); if (n > s.end - this.r.pos) throw new Error('bad text'); const t = new TextDecoder().decode(this.r.bytes(n)); if (fmt && s.has(2, 4)) fmt(s.int(2)); s.done(); return t; }
  rgba(i: number) { if (!this.has(i, 4)) return undefined; const v = this.int(i); return hex(v >> 16 & 255, v >> 8 & 255, v & 255); }
}
const LINE: Record<number, number> = { 2: 150, 4: 40, 5: 40, 6: 40, 7: 40 }, SIZE: Record<number, number> = { 2: 60, 3: 34 };

function tree(r: Reader): Sheet {
  r.seek(43); const groups = new Map<Id, { on: boolean; anchor?: Id; x: number }>(), parent = new Map<Id, Id>(), lines: { g: Id; s: Stroke }[] = [], y = new Map<Id, number>(); let text = '', bottom = 0;
  while (r.left >= 8) {
    const n = r.u32(); r.u8(); r.u8(); const ver = r.u8(), type = r.u8(), end = r.pos + n; if (end > r.b.length) break; const t = new Tags(r, end);
    try {
      if (type === 1) { const a = t.id(1); t.id(2); t.bool(3); parent.set(a, t.sub(4).id(1)); }
      else if (type === 2) { const id = t.id(1); t.sub(2).done(); const v = t.sub(3); v.id(1); const on = v.bool(2); v.done(); const g: { on: boolean; anchor?: Id; x: number } = { on, x: 0 }; if (t.has(7, 12)) { const a = t.sub(7); a.id(1); g.anchor = a.id(2); a.done(); t.sub(8).done(); t.sub(9).done(); const x = t.sub(10); x.id(1); g.x = x.f32(2); } groups.set(id, g); }
      else if (type === 3 || type === 4 || type === 5) {
        const g = t.id(1); t.id(2); t.id(3); t.id(4); t.int(5); if (t.has(6, 12)) { const s = t.sub(6), kind = r.u8();
          if (type === 4 && kind === 2) { const c = s.id(2); if (!parent.has(c)) parent.set(c, g); }
          else if (type === 5 && kind === 3) { const tool = s.int(1), color = s.int(2); s.f64(3); s.f32(4); const pts = s.sub(5), p: number[] = [], w: number[] = []; if (ver >= 2) while (r.pos + 14 <= pts.end) { p.push(r.f32(), r.f32()); r.skip(2); w.push(r.u16() / 4); r.skip(2); } else while (r.pos + 24 <= pts.end) { p.push(r.f32(), r.f32()); r.skip(8); w.push(r.f32()); r.skip(4); } pts.done(); s.id(6); if (s.has(7, 15)) s.id(7); const o = pen(tool, color, s.rgba(8)); if (o && p.length) lines.push({ g, s: { p, w: o.flat ? w[0] || 30 : w, ...o } }); }
          else if (type === 3 && kind === 1) { if (s.has(2, 4)) s.int(2); if (s.has(3, 4)) s.int(3); const color = s.int(4); s.str(5); s.sub(6); const c = Math.min(r.varint(), 5000), at = r.pos; r.skip(c * 32); const rgb = s.rgba(10) ?? MARK[color] ?? '#fff27a'; r.seek(at); for (let i = 0; i < c; i++) { const x = r.f64(), yy = r.f64(), ww = r.f64(), h = r.f64(); lines.push({ g, s: { p: [x, yy, x + ww, yy, x + ww, yy + h, x, yy + h], w: 0, fill: rgb, under: true } }); } }
        }
      } else if (type === 7) ({ text, bottom } = typed(t, y));
    } catch { /* one block that cannot be read costs only itself */ }
    r.seek(end);
  }
  const place = (g: Id): { on: boolean; x: number; y: number } => { let on = true, x = 0, dy = 0, i = 0; for (let c: Id | undefined = g; c && i++ < 50; c = parent.get(c)) { const v = groups.get(c); if (!v) continue; on &&= v.on; if (v.anchor) { x += v.x; dy += y.get(v.anchor) ?? (v.anchor === `0:${END}` ? y.size ? bottom : H : 0); } } return { on, x, y: dy }; }, cache = new Map<Id, ReturnType<typeof place>>();
  const out: Stroke[] = []; for (const { g, s } of lines) { let a = cache.get(g); if (!a) cache.set(g, a = place(g)); if (!a.on) continue; const p = s.p as number[]; for (let i = 0; i < p.length; i += 2) { p[i] += a.x + W / 2; p[i + 1] += a.y; } out.push(s); }
  const b = bounds(out); return { strokes: out, text, top: Math.min(0, b ? b[1] - 20 : 0), bottom: Math.max(H, bottom + 60, b ? b[1] + b[3] + 40 : 0), left: Math.min(0, b ? b[0] - 20 : 0), right: Math.max(W, b ? b[0] + b[2] + 20 : 0) };
}

/** Typed text is a list of edits that point at each other; put in order, then set in lines. */
function typed(t: Tags, y: Map<Id, number>): { text: string; bottom: number } {
  t.id(1); const r = t.r, a = t.sub(2), b = a.sub(1), c = b.sub(1), n = Math.min(r.varint(), 200000); interface Ch { id: Id; c: string; f?: number; next?: Ch; prev?: Ch } const head: Ch = { id: '0:0', c: '' }, tail: Ch = { id: '-', c: '', prev: head }; head.next = tail; const at = new Map<Id, Ch>([['0:0', head]]); let wait: { id: Id; l: Id; r: Id; s: string; f?: number; del: number }[] = [];
  for (let i = 0; i < n && r.pos < c.end; i++) { const e = c.sub(0), id = e.id(2), l = e.id(3), rt = e.id(4), del = e.int(5); let s = '', f: number | undefined; if (e.has(6, 12)) s = e.str(6, v => { f = v; }); e.done(); wait.push({ id, l, r: rt, s, f, del }); } b.done();
  for (let moved = true; moved && wait.length;) { moved = false; const rest: typeof wait = []; for (const e of wait) { const l = at.get(e.l); if (!l) { rest.push(e); continue; } moved = true; const [u, k] = e.id.split(':'), from = +k; let prev = (e.r !== '0:0' && at.get(e.r)?.prev) || l; const put = (ch: Ch) => { ch.next = prev.next; ch.prev = prev; prev.next!.prev = ch; prev.next = ch; at.set(ch.id, ch); prev = ch; }; if (e.del) for (let i = 0; i < Math.min(e.del, 100000); i++) put({ id: `${u}:${from + i}`, c: '' }); else if (e.f !== undefined || !e.s) put({ id: e.id, c: '', f: e.f }); else [...e.s].forEach((ch, i) => put({ id: `${u}:${from + i}`, c: ch })); } wait = rest; }
  const style = new Map<Id, number>(), fs = a.sub(2), f1 = fs.sub(1), m = Math.min(r.varint(), 100000); for (let i = 0; i < m && r.pos < f1.end; i++) { const id = t.raw(); t.id(1); const s = t.sub(2); r.u8(); style.set(id, r.u8()); s.done(); } a.done();
  const ps = t.sub(3), x0 = r.f64() + W / 2, y0 = r.f64(); ps.done(); const wide = Math.max(200, Math.min(t.has(4, 4) ? t.f32(4) : 936, 4000));
  let out = '', yy = y0 - 88, start: Ch = head, num = 0; const top = yy; y.set(`0:${END - 1}`, top);
  for (let p: Ch | undefined = head; p;) {
    let run: { t: string; b: boolean; i: boolean }[] = [], bo = false, it = false; const ids: Id[] = [start.id]; p = start.next; while (p && p !== tail && p.c !== '\n' && p.c !== '\u2028') { ids.push(p.id); if (p.f === 1) bo = true; if (p.f === 2) bo = false; if (p.f === 3) it = true; if (p.f === 4) it = false; if (p.c) { const q = run[run.length - 1]; if (q && q.b === bo && q.i === it) q.t += p.c; else run.push({ t: p.c, b: bo, i: it }); } p = p.next; }
    const st = style.get(start.id) ?? 1, size = SIZE[st] ?? 32, lh = LINE[st] ?? 70, ind = st >= 4 ? st === 5 ? 80 : 40 : 0; for (const id of ids) y.set(id, yy); num++;
    // The tablet wraps at its own measure; widths here are close, not exact.
    const lines: typeof run[] = [[]]; let used = 0; for (const q of run) for (const word of q.t.split(/(?<=\s)/)) { const ww = [...word].reduce((s, ch) => s + (/[ilj.,:;'|! ]/.test(ch) ? .28 : /[mwMW@]/.test(ch) ? .85 : /[A-Z\d]/.test(ch) ? .62 : ch.charCodeAt(0) > 0x2e80 ? 1 : .52), 0) * size; if (used + ww > wide - ind && used) { lines.push([]); used = 0; } used += ww; const l = lines[lines.length - 1], z = l[l.length - 1]; if (z && z.b === q.b && z.i === q.i) z.t += word; else l.push({ ...q, t: word }); }
    lines.forEach((l, i) => { yy += i ? st === 2 ? 80 : 40 : lh; const mark = i ? '' : st === 4 ? '•' : st === 5 ? '–' : st === 6 ? '☐' : st === 7 ? '☑' : ''; if (mark) out += `<text x="${n2(x0 + ind - 34)}" y="${n2(yy)}" font-size="${size}">${mark}</text>`; if (l.length) out += `<text x="${n2(x0 + ind)}" y="${n2(yy)}" font-size="${size}"${st === 2 ? ' font-family="Georgia, serif"' : ''}${st === 3 ? ' font-weight="700"' : ''} xml:space="preserve">${l.map(q => q.b || q.i ? `<tspan${q.b ? ' font-weight="700"' : ''}${q.i ? ' font-style="italic"' : ''}>${esc(q.t)}</tspan>` : esc(q.t)).join('')}</text>`; });
    if (!p || p === tail) break; start = p;
  }
  void num; y.set(`0:${END}`, yy); return { text: out && `<g font-family="Helvetica, Arial, sans-serif" fill="#000">${out}</g>`, bottom: yy };
}

const read = (b: Bytes) => { const r = new Reader(b), m = /^reMarkable (?:\.lines|lines with selections) file, version=(\d)/.exec(r.str(43)); if (!m) throw new Error('not a reMarkable page'); return +m[1] >= 6 ? tree(r) : flat(r, +m[1]); };
const draw = (s: Sheet): Page => { const w = s.right - s.left, t = s.top ?? 0, h = s.bottom - t; return svg(w, h, s.text + strokes(s.strokes), { paper: '#fff', box: [s.left, t, w, h] }); };
export const rm = ({ bytes }: Input): Opened => { const s = read(bytes); if (!s.strokes.length && !s.text) throw new Error('empty page'); return { view: { kind: 'pages', pages: [draw(s)] }, facts: { Strokes: s.strokes.length || undefined } }; };

export async function rmdoc({ bytes }: Input): Promise<Opened> {
  const z = new Zip(bytes), cn = z.list().find(e => e.path.endsWith('.content'))?.path; if (!cn) throw new Error('not a reMarkable notebook'); const id = cn.slice(0, -8), c = JSON.parse(await z.text(cn)), info = z.has(`${id}.metadata`) ? JSON.parse(await z.text(`${id}.metadata`)) : {};
  type P = { id: string; deleted?: { value: number }; redir?: { value: number }; idx?: { value: string } }; const cp: P[] | undefined = c.cPages?.pages; const list = (cp ? cp.filter(p => !p.deleted?.value) : ((c.pages as string[] | undefined) ?? []).map((p, i) => ({ id: p, redir: { value: c.redirectionPageMap?.[i] ?? i } }))) as P[];
  if (!list.length) z.list().filter(e => /\/\d+\.rm$/.test(e.path)).sort((a, b) => parseInt(a.path.split('/').pop()!) - parseInt(b.path.split('/').pop()!)).forEach((e, i) => list.push({ id: e.path.split('/').pop()!.slice(0, -3), redir: { value: i } }));
  const pdf = z.has(`${id}.pdf`) ? await z.read(`${id}.pdf`) : null; let n = 0; for (const p of list) if (z.has(`${id}/${p.id}.rm`)) n++; if (!n && !pdf) throw new Error('no pages');
  const leaves: Leaf[] = list.map((p, i) => ({ w: W, h: H, draw: async () => { const f = `${id}/${p.id}.rm`, s = z.has(f) ? read(await z.read(f)) : { strokes: [], text: '', bottom: H, left: 0, right: W }; const k = p.redir?.value ?? (cp ? -1 : i); return pdf && k >= 0 ? onPdf(pdf, k, (w, h) => { const q = Math.min(W / w, H / h); return `<g transform="scale(${1 / q}) translate(${-(W - w * q) / 2} 0)">${s.text}${strokes(s.strokes)}</g>`; }, () => draw(s)) : draw(s); } }));
  return book(leaves, { Title: info.visibleName });
}
