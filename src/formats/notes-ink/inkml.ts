// W3C InkML, and the e-paper files that wrap it.
import { Xml, decodeText } from '../../core/bytes.ts';
import type { Input, Opened } from '../../core/types.ts';
import { bounds, dims, mime, picture, sheet, strokes, svg, unbase64, type Stroke } from './ink.ts';

/** Values with the InkML prefixes: ! explicit, ' first difference, " second difference, * no change. */
function trace(s: string, n: number): number[][] {
  const out: number[][] = [], last = new Array(n).fill(0), d1 = new Array(n).fill(0), mode = new Array(n).fill('!');
  for (const pt of s.split(',')) { const v = pt.match(/[!'"*?TF]|-?(?:#[\da-fA-F]+|\d*\.?\d+(?:[eE][-+]?\d+)?)/g); if (!v) continue; let c = 0; for (const t of v) { if (t === '!' || t === "'" || t === '"') { mode[c] = t; continue; } if (c >= n) break; if (t !== '*' && t !== '?' && t !== 'T' && t !== 'F') { const x = t.includes('#') ? parseInt(t.replace('#', ''), 16) : +t; if (mode[c] === '!') { d1[c] = x - last[c]; last[c] = x; } else if (mode[c] === "'") { d1[c] = x; last[c] += x; } else { d1[c] += x; last[c] += d1[c]; } } c++; } if (c >= 2) out.push(last.slice()); }
  return out;
}
export function inkml({ bytes }: Input): Opened {
  const doc = Xml.parse(decodeText(bytes)), root = doc.find('ink'); if (!root) throw new Error('no ink'); const byId = new Map<string, Xml>(), walk = (x: Xml) => { const id = x.attr['xml:id'] ?? x.attr.id; if (id) byId.set(id, x); x.nodes.forEach(walk); }; walk(root);
  const ref = (s?: string) => byId.get((s ?? '').replace(/^#/, ''));
  const format = (x?: Xml) => { const f = x?.is('traceFormat') ? x : x?.find('traceFormat') ?? ref(x?.attr.traceFormatRef) ?? (x?.attr.inkSourceRef ? ref(x.attr.inkSourceRef)?.find('traceFormat') : undefined); return f?.all('channel').map(c => c.attr.name) ?? null; };
  const any = format(root.find('context')) ?? format(root.one('traceFormat')) ?? format(root.find('inkSource'));
  const chan = (t: Xml) => { const c = ref(t.attr.contextRef); return (c && format(c)) || any || ['X', 'Y']; };
  const hi = /^(#?[\da-f]{6}|[a-z]+)$/i, brush = (t: Xml) => { const b = ref(t.attr.brushRef) ?? ref(ref(t.attr.contextRef)?.attr.brushRef); const o: Record<string, string> = {}; const read = (x?: Xml) => { if (!x) return; if (x.attr.brushRef && ref(x.attr.brushRef) !== x) read(ref(x.attr.brushRef)); for (const p of x.all('brushProperty')) o[p.attr.name] = p.attr.value; }; read(b); return o; };
  const at = new Map<Xml, string>(), label = (g: Xml, r: string) => { const own = g.attr.brushRef ?? r; for (const k of g.nodes) { if (k.is('trace')) { if (!k.attr.brushRef && own) k.attr.brushRef = own; at.set(k, own); } else if (k.is('traceGroup')) label(k, own); } }; label(root, '');
  const list: Stroke[] = [], raw: { t: Xml; v: number[][]; c: string[] }[] = []; for (const t of root.all('trace')) { if (t.attr.type === 'penUp') continue; const c = chan(t), v = trace(t.text, Math.max(c.length, 2)); if (v.length) raw.push({ t, v, c }); }
  if (!raw.length) throw new Error('no ink');
  let maxF = 0; for (const r of raw) { const f = r.c.indexOf('F'); if (f >= 0) for (const p of r.v) if (p[f] > maxF) maxF = p[f]; }
  const box = bounds(raw.map(r => ({ p: r.v.flatMap(p => [p[Math.max(0, r.c.indexOf('X'))], p[r.c.indexOf('Y') < 0 ? 1 : r.c.indexOf('Y')]]), w: 0 })))!, span = Math.max(box[2], box[3]) || 1;
  // Widths come in all units; the pen is set against the size of the writing unless it can be trusted.
  const high = raw.map(r => { const y = r.v.map(p => p[r.c.indexOf('Y') < 0 ? 1 : r.c.indexOf('Y')]); return Math.max(...y.slice(0, 5000)) - Math.min(...y.slice(0, 5000)); }).filter(v => v > 0).sort((a, b) => a - b), mid = high[high.length >> 1] || span / 10, pen = Math.min(mid * .07, span * .006) || span * .004;
  for (const { t, v, c } of raw) {
    const x = Math.max(0, c.indexOf('X')), y = c.indexOf('Y') < 0 ? 1 : c.indexOf('Y'), f = c.indexOf('F'), b = brush(t), m = /^#?([\da-f]{6})$/i.exec(b.color ?? ''), tr = +(b.transparency ?? 0), w = +b.width > 0 && +b.width > span / 3000 && +b.width < span / 15 ? +b.width : pen;
    const mark = /maskpen/i.test(b.rasterOp ?? ''), p = v.flatMap(q => [q[x], q[y]]), flat = maxF <= 0 || f < 0 || b.ignorePressure === 'true' || b.ignorePressure === '1' || v.every(q => q[f] === v[0][f]);
    list.push({ p, w: flat ? w : v.map(q => w * (.45 + 1.1 * Math.min(1, q[f] / maxF))), color: m ? '#' + m[1] : hi.test(b.color ?? '') ? b.color : '#1a1a1a', alpha: mark ? .45 : tr > 1 ? 1 - tr / 255 : 1 - tr, flat: b.tip === 'rectangle', under: mark });
  }
  const said = root.all('annotation').find(a => /^(truth|label|transcription)$/i.test(a.attr.type ?? '') && a.text.trim())?.text.trim(), facts = { Strokes: list.length, Reads: said && said.length < 200 ? said : undefined };
  const paper = doc.find('templateImage'); if (paper) { const b = unbase64(paper.text), [w, h] = dims(b); if (w && h && mime(b)) { // The pen counts in its own units; the channel says how many of them make the sheet.
    const ch = root.all('channel').filter(c => c.attr.name === 'X' && +c.attr.max > 0 && c.attr.units !== 'dev').map(c => +c.attr.max)[0], res = +(root.all('channelProperty').find(c => c.attr.channel === 'X' && c.attr.name === 'resolution')?.attr.value ?? 1), k = ch && res && box[0] + box[2] <= ch * res * 1.02 ? w / (ch * res) : box[0] + box[2] > w ? w / (box[0] + box[2]) : 1, cm = root.all('brushProperty').some(b => b.attr.units === 'cm') && ch ? w / (ch / 10) : 0;
    for (const s of list) { s.p = Array.from(s.p, v => v * k); s.w = cm ? 0.05 * cm : typeof s.w === 'number' ? s.w * k : Array.from(s.w, v => v * k); }
    return { view: { kind: 'pages', pages: [svg(w, h, picture(b, 0, 0, w, h) + strokes(list), { paper: '#fff' })] }, facts }; } }
  return { view: { kind: 'pages', pages: [sheet(list, { paper: '#fff' })] }, facts };
}
