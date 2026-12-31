// Damaged files can claim anything. What they claim is checked here, before the window tries to draw it.
import type { Mesh, Opened, Page, View } from './types.ts';

const no = (): never => { throw new Error('damaged'); }, side = (n: number) => n > 0 && n < 1e7;
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i, DEEP = 10_000, MUCH = 3e6;
interface Part { n: number; refs: (Part | string)[]; sum?: number }
/** Markup can be small and still hold the window for minutes: boxes inside boxes without end, or a drawing that uses itself ten times, ten times over. Throws for those. */
export function calm(s: string | undefined): void {
  if (!s) return; const uses = /<(?:\w+:)?use\b/i.test(s); if (s.length < DEEP * 3 && !uses) return;
  const all = new Map<string, Part>(), top: Part = { n: 0, refs: [] }, open = [top];
  for (const [, close, name, rest] of s.matchAll(/<(\/?)([a-z][\w:-]*)(?![\w:-])([^<>]*)>/gi)) {
    if (close) { if (open.length > 1) open.pop(); continue; } let at = open[open.length - 1]; at.n++;
    if (uses) { const id = /\sid\s*=\s*["']?([^"'\s]+)/.exec(rest)?.[1]; if (id) { const p: Part = { n: 1, refs: [] }; at.refs.push(p); if (!all.has(id)) all.set(id, p); at = p; } if (/^(\w+:)?use$/i.test(name)) { const to = /href\s*=\s*["']?\s*#([^"'\s]+)/i.exec(rest)?.[1]; if (to) at.refs.push(to); } }
    if (rest.endsWith('/') || VOID.test(name)) continue; open.push(at); if (open.length > DEEP) throw new Error('too deep to draw');
  }
  const sum = (p: Part): number => { if (p.sum !== undefined) return p.sum; p.sum = 0; let n = p.n; for (const r of p.refs) { const q = typeof r === 'string' ? all.get(r) : r; if (q) n += sum(q); } return p.sum = n; };
  let n = 0; try { if (uses) n = sum(top); } catch { throw new Error('too deep to draw'); } if (n > MUCH) throw new Error('too much to draw');
}
export const page = (p: Page) => { calm(p.svg); calm(p.html); if (!side(p.w) || !side(p.h) || (p.image?.rgba && p.image.rgba.length < p.image.w * p.image.h * 4)) no(); };
/** Corners that do not exist are left out, with the rest of their triangle. */
function mesh(m: Mesh) {
  const n = Math.floor(m.positions.length / 3), a = m.indices; if (!a) return; let k = 0; while (k < a.length && a[k] < n) k++; if (k === a.length) return;
  const per = m.mode === 'points' ? 1 : m.mode === 'lines' ? 2 : 3, out = new Uint32Array(a.length); let q = 0; for (let i = 0; i + per <= a.length; i += per) { let ok = true; for (let j = 0; j < per; j++) if (!(a[i + j] < n)) ok = false; if (ok) for (let j = 0; j < per; j++) out[q++] = a[i + j]; } m.indices = out.slice(0, q);
}
/** Throws when a view cannot be true. */
export function possible(v: View): View {
  switch (v.kind) {
    case 'image': { if (!v.blob && !(side(v.w) && side(v.h))) no(); const n = v.w * v.h * 4; if (v.rgba && v.rgba.length < n || v.frames?.some(f => f.rgba.length < n)) no(); break; }
    case 'pages': if ('count' in v && v.count !== undefined) { if (!(v.count > 0 && v.count < 1e6) || !side(v.size[0]) || !side(v.size[1])) no(); } else if ('pages' in v) v.pages.forEach(page); break;
    case 'doc': case 'mail': calm(v.html); break;
    case 'boards': v.boards.forEach(b => { calm(b.svg); calm(b.html); }); if (v.boards.some(b => !Number.isFinite(b.x + b.y + b.w + b.h) || Math.abs(b.x) + Math.abs(b.y) + b.w + b.h > 1e12)) no(); break;
    case 'volume': if (!(v.w > 0 && v.h > 0 && v.d > 0) || v.data.length < v.w * v.h * v.d) no(); break;
    case 'mesh': v.meshes.forEach(mesh); break;
    case 'notes': if (!(v.length < 1e6)) no(); break;
    case 'audio': if (v.channels && !(v.rate! > 0)) no(); break;
    case 'signal': if (v.channels.some(c => !(c.rate > 0 && c.rate < Infinity))) no(); break;
  }
  return v;
}
export function checked(o: Opened): Opened { possible(o.view); if (o.also) o.also = o.also.filter(a => { try { possible(a.view); return true; } catch { return false; } }); return o; }
