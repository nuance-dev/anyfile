import type { Bytes, Mesh } from '../../core/types.ts';
import { undraco } from './decoders.ts';
/** A bare Draco file: one mesh or point cloud. */
export const drc = (b: Bytes) => undraco(b, (d): Mesh => {
  const pick = (kind: number) => d.named.find(a => a.kind === kind), p = pick(0), n = pick(1), c = pick(2), t = pick(3); if (!p || p.size !== 3 || !d.points) throw new Error('no shape inside');
  const col = c && c.size >= 3 ? d.get(c.id, 5121, c.size) : undefined; let colors: Float32Array | undefined; if (col) { colors = new Float32Array(d.points * 3); for (let i = 0; i < d.points; i++) for (let k = 0; k < 3; k++) colors[i * 3 + k] = col[i * c!.size + k] / 255; }
  void t; return { positions: d.get(p.id, 5126, 3) as Float32Array, normals: n?.size === 3 && d.index ? d.get(n.id, 5126, 3) as Float32Array : undefined, colors, indices: d.index?.length ? d.index : undefined, mode: d.index?.length ? 'triangles' : 'points' };
});
