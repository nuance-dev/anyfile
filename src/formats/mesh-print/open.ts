import { inflate } from '../../core/bytes.ts';
import type { Mesh, Open, View } from '../../core/types.ts';

const read: Open = async (id, input) => {
  let b = input.bytes;
  switch (id) {
    case 'stl': return (await import('./solids.ts')).stl(b); case 'obj': return (await import('./solids.ts')).obj(input); case 'mtl': return (await import('./solids.ts')).mtl(input); case 'ply': return (await import('./solids.ts')).ply(input);
    case 'off': return (await import('./solids.ts')).off(b); case 'gts': return (await import('./solids.ts')).gts(b); case 'ctm': return (await import('./solids.ts')).ctm(b); case 'amf': return (await import('./three-mf.ts')).amf(b);
    case '3mf': case 'gcode-3mf': {
      // A sliced project holds both the model and its paths. Its name says which one people mean.
      const { threeMf } = await import('./three-mf.ts'), { plates } = await import('./gcode.ts'), sliced = await plates(b).catch(() => null); if (id === 'gcode-3mf' && sliced) return sliced;
      try { const m = await threeMf(b); return sliced ? { ...m, also: [{ name: 'Sliced', view: sliced.view }, ...m.also ?? []] } : m; } catch (e) { if (sliced) return sliced; throw e; }
    }
    case 'vrml1': return (await import('./scene.ts')).scene(input, 'text', true); case 'inventor': return (await import('./scene.ts')).scene(input, 'text', true); case 'vrml': case 'x3dv': return (await import('./scene.ts')).scene(input, 'text', false); case 'x3d': return (await import('./scene.ts')).scene(input, 'xml', false);
    case 'gcode': case 'cnc': { if (b[0] === 0x1f && b[1] === 0x8b) b = await inflate(b, 'gzip'); return (await import('./gcode.ts')).gcode(b); }
    case 'bgcode': return (await import('./gcode.ts')).bgcode(b); case 'flashforge': return (await import('./gcode.ts')).flashforge(b); case 'ufp': return (await import('./gcode.ts')).ufp(b); case 'makerbot': return (await import('./gcode.ts')).makerbot(b); case 'x3g': return (await import('./gcode.ts')).x3g(b);
  }
  return (await import('./resin.ts')).resin(id, b);
};

/** Damaged numbers would spoil the whole picture: the faces and lines that use them are dropped. */
function mend(m: Mesh): number {
  const p = m.positions, n = p.length / 3 | 0, ok = (i: number) => Math.abs(p[i * 3]) < 1e12 && Math.abs(p[i * 3 + 1]) < 1e12 && Math.abs(p[i * 3 + 2]) < 1e12; let bad = 0, good = -1; for (let i = 0; i < n; i++) if (ok(i)) { if (good < 0) good = i; } else bad++;
  const step = m.mode === 'lines' ? 2 : m.mode === 'points' ? 1 : 3, x = m.indices; if (good < 0) return -1; if (!bad && !x) return 0; const to = (i: number, j: number) => { for (let a = 0; a < 3; a++) p[i * 3 + a] = p[j * 3 + a]; };
  if (x) { let lost = 0; for (let i = 0; i < x.length; i += step) { let fine = true; for (let j = i; j < i + step; j++) if (!(x[j] < n) || bad && !ok(x[j])) fine = false; if (!fine) { lost++; for (let j = i; j < Math.min(i + step, x.length); j++) x[j] = good; } } bad += lost; }
  else for (let i = 0; i < n; i += step) { let fine = true; for (let j = i; j < Math.min(n, i + step); j++) if (!ok(j)) fine = false; if (!fine) for (let j = i; j < Math.min(n, i + step); j++) to(j, good); }
  if (bad) for (let i = 0; i < n; i++) if (!ok(i)) to(i, good); return bad;
}
const open: Open = async (id, input) => {
  let o; try { o = await read(id, input); } catch (e) { const say = e instanceof Error ? e.message : ''; throw /^[A-Z][^\n]*\.$/.test(say) ? e : new Error(input.bytes.length ? 'This file is damaged or cut short.' : 'This file is empty.', { cause: e }); }
  let lost = 0; const tidy = (v: View) => { if (v.kind !== 'mesh') return true; v.meshes = v.meshes.filter(m => { const n = mend(m); if (n) lost++; return n >= 0; }); return v.meshes.length > 0; };
  if (!tidy(o.view)) throw new Error('This file is damaged or cut short.'); if (o.also) o.also = o.also.filter(a => tidy(a.view)); if (lost) o.facts = { ...o.facts, Note: 'Damaged parts are left out' }; return o;
};
export default open;
