// SVG as it comes from the wild: made safe, given a size, its private entities written out.
import { decodeText } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import type { Drawing } from './draw.ts';

const UNIT: Record<string, number> = { '': 1, px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, em: 16, rem: 16, ex: 8, q: 96 / 101.6 };
const length = (v?: string) => { const m = /^\s*\+?([\d.]+(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec(v ?? ''); const k = m && UNIT[m[2].toLowerCase()]; return m && k ? +m[1] * k : 0; };
const get = (tag: string, k: string) => { const m = new RegExp(`\\s${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag); return m ? m[1] ?? m[2] : undefined; };
/** Without a size or a viewBox the drawing itself says how big it is. */
function reach(s: string): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const see = (x: number, y: number) => { if (Number.isFinite(x) && Number.isFinite(y)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } };
  if (/\stransform\s*=/.test(s)) return null;
  for (const m of s.matchAll(/<(rect|circle|ellipse|line|polygon|polyline|image|path)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    const v = (k: string) => parseFloat(get(m[2], k) ?? '0') || 0; if (m[1] === 'rect' || m[1] === 'image') { see(v('x'), v('y')); see(v('x') + v('width'), v('y') + v('height')); } else if (m[1] === 'circle' || m[1] === 'ellipse') { const a = v('rx') || v('r'), b = v('ry') || v('r'); see(v('cx') - a, v('cy') - b); see(v('cx') + a, v('cy') + b); } else if (m[1] === 'line') { see(v('x1'), v('y1')); see(v('x2'), v('y2')); }
    else if (m[1] !== 'path') { const p = (get(m[2], 'points') ?? '').match(/-?[\d.]+(?:e[+-]?\d+)?/gi)?.map(Number) ?? []; for (let i = 0; i + 1 < p.length; i += 2) see(p[i], p[i + 1]); }
    else { const d = get(m[2], 'd') ?? ''; if (/[a-z]/.test(d.replace(/[ze]/g, '').slice(1)) || /[HVA]/.test(d)) return null; const p = d.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi)?.map(Number) ?? []; for (let i = 0; i + 1 < p.length; i += 2) see(p[i], p[i + 1]); }
  }
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null;
}
export interface Svg extends Drawing { text: string; moving: boolean }
export function svg(b: Bytes): Svg {
  const text = decodeText(b).replace(/^\ufeff/, ''); let s = text.replace(/<(\/?)svg:/g, '<$1').replace(/\sxmlns:svg=/, ' xmlns:unused=');
  const at = /<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/i.exec(s); if (!at) throw new Error('no drawing inside');
  // Old Illustrator files keep namespaces and styles in entities. One pass, with a limit, so that nothing can grow without end.
  const names = new Map<string, string>(); for (const m of s.slice(0, at.index).matchAll(/<!ENTITY\s+([\w.-]+)\s+(?:"([^"]*)"|'([^']*)')\s*>/g)) names.set(m[1], (m[2] ?? m[3]).slice(0, 4000));
  s = s.slice(at.index); let grown = 0; if (names.size) s = s.replace(/&([\w.-]+);/g, (m, k: string) => { const v = names.get(k); if (v === undefined || (grown += v.length) > 4e6) return m; return v; });
  const end = s.lastIndexOf('</svg>'); if (end > 0) s = s.slice(0, end + 6); else if (!/^<svg[^>]*\/>/.test(s)) { const open: string[] = []; s = s.slice(0, s.lastIndexOf('>') + 1); for (const m of s.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)(?:[^>"']|"[^"]*"|'[^']*')*?(\/?)>/g)) if (m[2]) { if (m[1]) open.pop(); else if (!m[3]) open.push(m[2]); } if (open.length > 5000) throw new Error('damaged'); s += open.reverse().map(t => `</${t}>`).join(''); }   // cut short: show what is there
  s = s.replace(/<script\b[\s\S]*?(<\/script\s*>|\/>)/gi, '').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/(href\s*=\s*["'])\s*(?:javascript|https?|file|\/\/)[^"']*/gi, (m, a: string) => /^(xlink:)?href/i.test(m) ? `${a}#` : m);
  let head = /<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/i.exec(s)![0]; const vb = get(head, 'viewBox')?.trim().split(/[\s,]+/).map(Number), box = vb?.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0 ? vb : null, was = head;
  let w = length(get(head, 'width')), h = length(get(head, 'height')); if (box) { if (!w && !h) [w, h] = [box[2], box[3]]; else if (!w) w = h * box[2] / box[3]; else if (!h) h = w * box[3] / box[2]; }
  if (!box) { const r = w && h ? null : reach(s); if (r && (!w || !h)) { const p = Math.max(r[2] - r[0], r[3] - r[1]) * .02; w = r[2] - r[0] + 2 * p; h = r[3] - r[1] + 2 * p; head = head.replace(/^<svg/i, `<svg viewBox="${r[0] - p} ${r[1] - p} ${w} ${h}"`); } else { w ||= 800; h ||= 600; head = head.replace(/\sviewBox\s*=\s*("[^"]*"|'[^']*')/i, '').replace(/^<svg/i, `<svg viewBox="0 0 ${w} ${h}"`); } }
  if (!/\sxmlns\s*=/.test(head)) head = head.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"'); if (!/xmlns:xlink/.test(head) && s.includes('xlink:')) head = head.replace(/^<svg/i, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  const moving = /<animate(Transform|Motion|Color)?[\s>]|<set\s/.test(s) || /@keyframes/.test(s) && /animation(-name)?\s*:/.test(s), shapes = (s.match(/<(path|rect|circle|ellipse|polygon|polyline|line)\b/g) ?? []).length;
  return { svg: head + s.slice(was.length), w, h, text, moving, facts: { Size: `${+w.toFixed(2)} × ${+h.toFixed(2)}`, Shapes: shapes || undefined } };
}
