// Damaged files can claim anything. What they claim is checked here, before the window tries to draw it.
import type { Mesh, Opened, Page, View } from './types.ts';

const no = (): never => { throw new Error('damaged'); }, side = (n: number) => n > 0 && n < 1e7;
const page = (p: Page) => { if (!side(p.w) || !side(p.h) || (p.image?.rgba && p.image.rgba.length < p.image.w * p.image.h * 4)) no(); };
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
    case 'boards': if (v.boards.some(b => !Number.isFinite(b.x + b.y + b.w + b.h) || Math.abs(b.x) + Math.abs(b.y) + b.w + b.h > 1e12)) no(); break;
    case 'volume': if (!(v.w > 0 && v.h > 0 && v.d > 0) || v.data.length < v.w * v.h * v.d) no(); break;
    case 'mesh': v.meshes.forEach(mesh); break;
    case 'notes': if (!(v.length < 1e6)) no(); break;
    case 'audio': if (v.channels && !(v.rate! > 0)) no(); break;
    case 'signal': if (v.channels.some(c => !(c.rate > 0 && c.rate < Infinity))) no(); break;
  }
  return v;
}
export function checked(o: Opened): Opened { possible(o.view); if (o.also) o.also = o.also.filter(a => { try { possible(a.view); return true; } catch { return false; } }); return o; }
