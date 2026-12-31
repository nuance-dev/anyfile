// Corel metafiles: CMX, and CCX clip art, which is the same drawing packed. A list of commands and tables of colours, pens and line styles they point into; the newer kind wraps everything in tags.
import type { Bytes, Page } from '../../core/types.ts';
import { Reader, ascii, concat, inflate } from '../../core/bytes.ts';
import { mul, Pen } from './pen.ts';
import type { M, Stop, Style } from './pen.ts';
import { paint } from './cdr.ts';
import { decode } from './letters.ts';

const CAP = ['butt', 'round', 'square'] as const, JOIN = ['miter', 'round', 'bevel'] as const;
interface Fill { type: number; color?: string; stops?: Stop[]; angle?: number; shape?: number; edge?: number; cx?: number; cy?: number; pic?: number; back?: string }
export async function cmx(b: Bytes): Promise<Page[]> {
  if (ascii(b, 0, 4) !== 'RIFF' && ascii(b, 0, 4) !== 'RIFX') throw new Error('not a Corel metafile');
  const find = (id: string, from = 12) => { const k = [...id].map(c => c.charCodeAt(0)); for (let i = b.indexOf(k[0], from); i >= 0 && i + 8 <= b.length; i = b.indexOf(k[0], i + 1)) if (b[i + 1] === k[1] && b[i + 2] === k[2] && b[i + 3] === k[3]) return i; return -1; };
  const c = find('cont'); if (c < 0) throw new Error('no header'); const le = b[c + 8 + 48] !== 0x34, wide = b[c + 8 + 52] === 0x34, h = new Reader(b, le, c + 8 + 62), unit = h.u16(), k = h.f64() * (unit === 64 ? 72 : 72 / .0254); if (!(k > 0 && k < 100)) throw new Error('no scale');
  let from = c + 8; const pk = ascii(b, 8, 4) === 'CDRX' ? find('pack', from) : -1; if (pk > 0) { const raw = await inflate(b.subarray(pk + 20)); b = concat([b.subarray(0, pk), raw]); from = pk; }
  /** The first chunk of that name whose length fits. */
  const chunk = (id: string) => { for (let i = find(id, from); i >= 0; i = find(id, i + 4)) { const n = new Reader(b, le, i + 4).u32(); if (i + 8 + n <= b.length + 1) return new Reader(b.subarray(i + 8, i + 8 + n), le); } return null; };
  const co = (r: Reader) => (wide ? r.i32() : r.i16()) * k;
  /** Newer files: a tag, its length with these three bytes, its data; 255 ends the group. */
  const tags = (r: Reader): Map<number, Reader> => { const m = new Map<number, Reader>(); for (;;) { const t = r.u8(); if (t === 255) return m; const n = r.u16() - 3, p = r.pos; if (n < 0 || p + n > r.b.length) throw new Error('bad tag'); if (!m.has(t)) m.set(t, new Reader(r.b.subarray(p, p + n), le)); r.skip(n); } };
  const table = <T>(id: string, f: (r: Reader) => T): (T | undefined)[] => { const out: (T | undefined)[] = [undefined], r = chunk(id); if (!r) return out; try { for (let n = r.u16(); n > 0; n--) { if (!wide) { out.push(f(r)); continue; } const t = tags(r); try { out.push(id === 'rclr' ? hue(t) as T : f(t.get(1)!)); } catch { out.push(undefined); } } } catch { /* What was read stays. */ } return out; };
  const comps = (r: Reader, m: number) => { const o = [0, 0, 0, 0]; if (m === 5) { const [x, y, z] = [r.u8(), r.u8(), r.u8()]; return [z, y, x, 0]; } const n = m === 8 || m === 9 ? 1 : m === 10 || m === 11 || m === 12 ? 3 : 4; for (let i = 0; i < n; i++) o[i] = r.u8(); return o; };
  const hue = (t: Map<number, Reader>) => { const a = t.get(1), d = t.get(2); if (a && d) { const m = a.u8(), q = tags2(d); return paint(m, comps(q, m)); } throw new Error('colour'); }, tags2 = (d: Reader) => { if (d.b[0] === 2 && d.b[1] === 7) return tags(new Reader(concat([d.b, new Uint8Array([255])]), le)).get(2)!; return d; };
  const colors = table('rclr', r => { const m = r.u8(); r.u8(); return paint(m, comps(r, m)); }) as (string | undefined)[], kinds = table('rott', r => ({ spec: r.u8(), ends: r.u8() })), pens = table('rpen', r => { const w = Math.abs(wide ? r.i32() : r.u16()) * k; r.skip(6); if (r.u16() === 2) r.skip(48); return w; }), dots = table('rdot', r => { const d: number[] = []; for (let n = r.u16(); n > 0; n--) d.push(r.u16()); return d; }), lines = table('rotl', r => ({ kind: r.u16(), screen: r.u16(), color: r.u16(), heads: r.u16(), pen: r.u16(), dot: r.u16() }));
  const stroke = (id: number): Style => { const l = lines[id], t = l && kinds[l.kind]; if (!l || !t || t.spec & 1 || !(t.spec & 6)) return {}; let w = pens[l.pen] ?? 0; w = w < .1 ? 0 : Math.max(.2, w); const d = dots[l.dot]; return { stroke: colors[l.color] ?? '#000000', w, cap: CAP[t.ends & 15] ?? 'butt', join: JOIN[t.ends >> 4] ?? 'miter', dash: t.spec & 4 && d?.length ? d.map(v => v * (w || .22)) : undefined }; };
  const fill = (r: Reader, t?: Map<number, Reader>): Fill => {
    const type = t ? t.get(1)?.u16() ?? 0 : r.u16(), q = t ? t.get(1)! : r, sub = t ? tags(new Reader(concat([q.b.subarray(2), new Uint8Array([255])]), le)) : null, f: Fill = { type };
    if (type === 1) { const s = sub ? sub.get(1)! : r; f.color = colors[s.u16()]; s.u16(); }
    else if (type === 2) { const s = sub ? sub.get(1)! : r; f.shape = s.u16(); s.u16(); f.edge = s.u16(); f.angle = s.i32() / 1e6; f.cx = wide ? s.i32() : s.i16(); f.cy = wide ? s.i32() : s.i16(); s.u16(); s.u16(); if (wide) s.skip(4); const c = sub ? sub.get(2)! : r; f.stops = []; for (let n = c.u16(); n > 0; n--) { if (wide) { const u = c.u16(), v = c.u16(); f.stops.push([v / 100, colors[u] ?? '#808080']); } else { const u = c.u16(), v = c.u16(); f.stops.push([v / 100, colors[u] ?? '#808080']); } } }
    else if (type === 7 || type === 8) { const s = sub ? sub.get(1)! : r; f.pic = s.u16(); if (!sub) { r.skip(4); r.skip(6); r.skip(2); f.color = colors[r.u16()]; f.back = colors[r.u16()]; r.u16(); } }
    return f;
  };
  const pages: Page[] = []; let pen = new Pen(); const y1: M = [1, 0, 0, -1, 0, 0], r = chunk('page'); if (!r) throw new Error('no page'); let m: M = y1;
  const flush = async () => { if (!pen.any) return; pages.push(await pen.page(null, `Page ${pages.length + 1}`, 1, '#ffffff')); pen = new Pen(); };
  const style = (r: Reader): { s: Style; f?: Fill } => { const a = r.u8(); let f: Fill | undefined, s: Style = {}; if (a & 1) f = wide ? fill(r, tags(r)) : fill(r); if (a & 2) s = stroke(wide ? tags(r).get(1)!.u16() : r.u16()); return { s, f }; };
  const ink = (f: Fill | undefined, p: { x0: number; y0: number; x1: number; y1: number }): string | null => {
    if (!f?.type) return null; if (f.type === 1) return f.color ?? '#808080'; const st = f.stops ?? []; if (f.type !== 2 || st.length < 2) return f.color ?? st[0]?.[1] ?? '#a0a0a0'; const w = p.x1 - p.x0, h = p.y1 - p.y0, x = (p.x0 + p.x1) / 2, y = (p.y0 + p.y1) / 2, e = Math.min(49, f.edge ?? 0) / 100;
    if ((f.shape ?? 0) < 2) { const a = -(f.angle ?? 0) * Math.PI / 180, C = Math.cos(a), N = Math.sin(a), l = (Math.abs(w * C) + Math.abs(h * N)) / 2; return pen.linear(x - C * l, y - N * l, x + C * l, y + N * l, st.map(([o, c]) => [e + o * (1 - 2 * e), c])); }
    return pen.radial(x + w * (f.cx ?? 0) / 100, y - h * (f.cy ?? 0) / 100, Math.hypot(w, h) / 2, st.map(([o, c]) => [(1 - o) * (1 - e), c] as Stop).reverse());
  };
  const fonts: string[] = [], rf = wide ? null : chunk('rfnt'); if (rf) while (rf.pos + 16 < rf.b.length) { const c = rf.u16(); if (rf.pos + c > rf.b.length) break; fonts.push(decode(rf.bytes(c)).replace(/\0.*/s, '').replace(/ (BT|WN)$/, '')); rf.skip(14); }
  const type: { m: M; size: number; font?: string; fill: string | null; stroke?: string; sw?: number } = { m: y1, size: 24, fill: '#000000' }, PT = wide ? 8 : 4; let n = 0;
  while (r.pos + 4 <= r.b.length) {
    const from = r.pos; let s = r.i16(); if (s < 0) s = r.i32(); const code = Math.abs(r.i16()); if (s < 4 || ++n > 2e6) break; const q = new Reader(r.b.subarray(r.pos, Math.min(r.b.length, from + s)), le); r.seek(from + s);
    try {
      if (code === 9) { await flush(); m = y1; }
      else if (!wide && code === 72) { const a = style(q); q.skip(2); const f = [q.f64(), q.f64(), q.f64(), q.f64(), q.f64(), q.f64()]; if (f.every(Number.isFinite)) type.m = mul(m, [f[0], f[1], f[2], f[3], f[4] * k, f[5] * k]); type.fill = a.f?.type ? a.f.color ?? a.f.stops?.[0]?.[1] ?? '#808080' : null; type.stroke = a.s.stroke ?? undefined; type.sw = a.s.w; }
      else if (!wide && code === 85) { q.u8(); type.font = fonts[q.u16() - 1]; type.size = q.u16() * k; }
      else if (!wide && code === 65) { const c = q.u16(); let t = ''; for (let i = 0; i < c; i++) t += String.fromCharCode(q.u16()); const xs: number[] = [], ys: number[] = []; for (let i = 0; i < c; i++) { xs.push(q.i16() * k); ys.push(q.i16() * k); } for (let i = 0, j = 0; i < c; i = j) { while (j < c && ys[j] === ys[i]) j++; pen.text(mul(type.m, [1, 0, 0, -1, 0, ys[i]]), t.slice(i, j), { ...type, xs: xs.slice(i, j) }); } } else if (code === 67 || code === 66 || code === 68) {
        const t = wide ? tags(q) : null, a = t ? style(t.get(1)!) : style(q), g = t ? t.get(2)! : q, p = pen.path(m);
        if (code === 67) { const c = g.u16(), xy: number[] = []; if (c * (PT + 1) > g.b.length + 8) throw new Error('points'); for (let i = 0; i < c * 2; i++) xy.push(co(g)); const h: number[] = []; for (let i = 0; i < c; i++) { const u = g.u8(), x = xy[i * 2], y = xy[i * 2 + 1]; switch (u >> 6) { case 0: p.to(x, y); break; case 1: p.line(x, y); break; case 3: h.push(x, y); continue; default: h.length >= 4 ? p.curve(h[0], h[1], h[2], h[3], x, y) : p.line(x, y); } h.length = 0; if (u >> 6 && u & 8) p.close(); } }
        else { const cx = co(g), cy = co(g), w = co(g), hh = co(g); if (code === 66) { const a1 = g.i32() / 1e6 * Math.PI / 180, a2 = g.i32() / 1e6 * Math.PI / 180, rot = g.i32() / 1e6 * Math.PI / 180, pie = g.u8(); if (Math.abs(a1 - a2) < 1e-6) p.ellipse(cx, cy, w / 2, hh / 2, rot); else { let sw = a2 - a1; while (sw < 0) sw += 2 * Math.PI; p.arc(cx, cy, w / 2, hh / 2, a1, sw, rot); if (pie) p.line(cx, cy).close(); } } else { const rad = co(g), rot = g.i32() / 1e6 * Math.PI / 180, C = Math.cos(rot), S = Math.sin(rot); p.m = [m[0] * C, m[3] * S, -m[0] * S, m[3] * C, m[0] * cx, m[3] * cy]; p.rect(-w / 2, -hh / 2, w, hh, rad); } }
        const f = ink(a.f, p); pen.draw(p, { ...a.s, fill: f, rule: 'evenodd' });
      }
    } catch (e) { if (/too large/.test((e as Error).message)) throw e; }
  }
  await flush(); if (!pages.length) throw new Error('nothing drawn'); return pages;
}
