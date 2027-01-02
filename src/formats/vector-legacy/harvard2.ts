import { Reader } from '../../core/bytes.ts';
import type { Cell, Opened, Page, View } from '../../core/types.ts';
import type { Bytes } from '../../core/types.ts';
import { INK } from './harvard3.ts';
import { Path, Pen, type M, type Style } from './pen.ts';

// Harvard Graphics 2 for DOS (.cht). The same records as version 3, with other contents: words by line, one row of numbers a series,
// and whatever was added by hand in "Draw", kept as the shapes themselves followed by the strokes that draw them.
const CP = new TextDecoder('windows-1252'), BLANK = 9e29, W = 25882, H = 20000, K = 720 / W;
const pascal = (b: Bytes, at: number) => CP.decode(b.subarray(at + 1, Math.min(b.length, at + 1 + b[at]))).replace(/[\0-\x1f]/g, '').trim();

export async function harvard2(b: Bytes): Promise<Opened> {
  const r = new Reader(b), lines: { t: string; size: number; left: boolean }[] = [], names: string[] = [], rows: number[][] = [], M0: M = [K, 0, 0, -K, 0, H * K]; let xs: number[] | null = null, title = '', p = 12, odd = 0, cut = false; const art: [number, number][] = [];
  while (p + 4 <= b.length) {
    const t = r.seek(p).u16(), n = r.u16(), q = p + 4; p = q + n; if (p > b.length) { cut = true; break; } if (t === 1) break;
    if (t === 2 && n > 1) title = pascal(b.subarray(q, p), 0);
    else if (t === 0x21 && n > 23) { const s = pascal(b.subarray(q, p), 22); if (s) { const size = r.seek(q + 8).f32(); lines.push({ t: s, size: size > 0 && size < 100 ? size : 5, left: b[q + 13] === 1 }); } }
    else if (t === 0x22 && n > 3) names[r.seek(q).u16()] = pascal(b.subarray(q, p), 2);
    else if (t === 0xcf && n > 4) { r.seek(q + 2); const k = Math.min(r.u16(), (n - 4) >> 1); xs = Array.from({ length: k }, () => { const v = r.u16(); return v === 0xffff ? NaN : v; }); }
    else if (t === 0xd0 && n > 4) { const s = r.seek(q).u16(), k = Math.min(r.u16(), (n - 4) >> 2); if (s < 64) rows[s] = Array.from({ length: k }, () => { const v = r.f32(); return v > BLANK || !Number.isFinite(v) ? NaN : v; }); }
    else if (t === 0x12c && n > 8) art.push([q, p]);
  }
  const views: { name: string; view: View }[] = [], count = Math.max(0, ...Array.from(rows, v => v?.length ?? 0));
  if (rows.some(v => v?.some(Number.isFinite))) {
    const x = spread(xs, count), series = rows.flatMap((v, i) => { const at = (v ?? []).flatMap((y, j) => Number.isFinite(y) ? [j] : []); return at.length ? [{ name: names[i] || `Series ${i}`, x: Float64Array.from(at, j => x[j]), y: Float64Array.from(at, j => v[j]) }] : []; });
    views.push({ name: 'Chart', view: { kind: 'chart', series } });
    const used = rows.flatMap((v, i) => v?.some(Number.isFinite) ? [i] : []); views.push({ name: 'Values', view: { kind: 'table', sheets: [{ name: 'Values', header: true, rows: [['', ...used.map(i => names[i] || `Series ${i}`)] as Cell[], ...Array.from({ length: count }, (_, j) => [+x[j].toPrecision(12), ...used.map(i => Number.isFinite(rows[i][j]) ? +rows[i][j].toPrecision(7) : null)] as Cell[])] }] } });
  }
  const pen = new Pen(); let drawn = 0;
  if (!views.length) { let y = H; for (const l of lines) { const s = l.size * H / 100; y -= s * 1.35; pen.text([K, 0, 0, K, l.left ? W * .04 * K : W / 2 * K, (H - y) * K], l.t, { size: s, font: 'Arial', fill: '#ffffff', anchor: l.left ? 'start' : 'middle' }); drawn++; } }
  // Every shape ends with its own length, so they are found from the last to the first and one that is unknown harms no other.
  for (const [from, to] of art) {
    const at: [number, number][] = []; for (let e = to; e > from;) { const n = r.seek(e - 2).u16() * 2; if (n < 14 || e - n < from) { odd++; break; } at.push([e - n, e - 4]); e -= n; }
    for (const [s, e] of at.reverse()) try {
      r.seek(s + 8); const attrs = r.u16(), look = s + 10, size = attrs >= 4 ? r.f32() : 2; let q = look + attrs; const k = r.seek(q).u16(); q += 2 + k * 4; if (q > e) { odd++; continue; }
      let fill = INK[1], ink = INK[1], known = true;
      const shape = (head: number): Path | null => { const n = r.seek(q + 2).u16(), o = q + 2 + head; if (n < 2 || o + n * 4 > e) return null; r.seek(o); const v = Array.from({ length: n * 2 }, () => r.u16()); q = o + n * 4; return new Path(M0).poly(v, true); };
      while (q + 2 <= e && known) {
        const op = r.seek(q).u16(); let o: Path | null;
        if (op === 0x16) { fill = INK[b[q + 6] & 31]; q += 8; }
        else if (op === 0x18 || op === 2 || op === 3) { o = shape(4); if (!o) { known = false; break; } const st: Style = { rule: 'evenodd', join: 'round' }; if (op === 3) { st.stroke = INK[1]; st.w = .7; } else st.fill = fill; pen.draw(o, st); drawn++; }
        else if (op === 9 || op === 12) q += 4; else if (op === 10) { ink = INK[b[q + 2] & 31]; q += 4; }
        else if (op === 8) { const x = r.seek(q + 2).u16(), y = r.u16(), t = pascal(b.subarray(0, e), q + 6); if (t) { pen.text([K, 0, 0, K, x * K, (H - y) * K], t, { size: size > 0 && size < 100 ? size * 200 : 400, font: 'Arial', fill: ink }); drawn++; } break; }
        else known = false;
      }
      if (!known) odd++;
    } catch (x) { if (x instanceof RangeError) odd++; else throw x; }
  }
  if (drawn) { const page: Page = await pen.page([0, 0, W * K, H * K], title || undefined, 1, INK[0]); views.push({ name: views.length ? 'Drawing' : 'Slide', view: { kind: 'pages', pages: [page] } }); }
  if (!views.length) { if (!title) throw new Error(cut ? 'The file is cut short.' : 'There is nothing in this chart.'); views.push({ name: 'Slide', view: { kind: 'text', text: title } as View }); }
  const [first, ...also] = views;
  return { view: first.view, also: also.length ? also : undefined, facts: { Title: title || undefined, Words: views[0].name === 'Chart' && lines.length ? lines.map(l => l.t).join(', ') : undefined, Shown: first.name === 'Chart' ? 'The numbers as a plain chart, not in the original style' : undefined, 'Not drawn': odd ? `${odd} shapes` : undefined, Damaged: cut ? 'The file is cut short' : undefined } };
}

/** Years are written only where one is printed (1960, blank, blank, 1963): the ones between follow. */
function spread(xs: number[] | null, n: number): number[] {
  const out = Array.from({ length: n }, (_, i) => i + 1), at = (xs ?? []).flatMap((v, i) => Number.isFinite(v) && i < n ? [i] : []); if (at.length < 2 || !xs) return out;
  for (let i = 0; i < n; i++) { let j = at.findIndex(k => k >= i); j = j < 0 ? at.length - 1 : Math.max(1, j); const a = at[j - 1], c = at[j]; out[i] = xs[a] + (xs[c] - xs[a]) * (i - a) / (c - a); }
  return out.every((v, i) => !i || v > out[i - 1]) ? out : out.map((_, i) => i + 1);
}
