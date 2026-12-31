import type { Input, Mesh, Opened } from '../../core/types.ts';
import { decodeText } from '../../core/bytes.ts';
import { ID, build, count, done, faces, lines, move, mul, pictures, smoothed, type Mat, type Poly, type RGB } from './scene.ts';

/** AC3D: plain lines, one object inside another. */
export async function ac(input: Input): Promise<Opened> {
  const L = decodeText(input.bytes).replace(/^\ufeff/, '').split(/\r\n|\n|\r/); if (!/^AC3D/.test(L[0])) throw new Error('not an AC3D file'); let i = 1; const mats: Mat[] = [], pics: Mat[] = [], todo: { g: Poly; own: Mat[]; m: number[]; name: string }[] = [], wire: Mesh[] = [];
  const cut = (s: string) => s.trim().split(/\s+/), str = (s: string) => /"([^"]*)"/.exec(s)?.[1] ?? cut(s)[1] ?? '';
  const object = (up: number[], deep: number) => {
    let name = '', file = '', rep = [1, 1], off = [0, 0], rot: number[] | null = null, loc = [0, 0, 0], sub = 0, crease = 45, p: number[] = []; const surf: { mat: number; flag: number; r: number[]; uv: number[] }[] = [];
    for (; i < L.length;) {
      const l = L[i++], w = cut(l), n = w.slice(1).map(Number);
      if (w[0] === 'name') name = str(l); else if (w[0] === 'data') { let k = n[0] || 0; while (k > 0 && i < L.length) k -= L[i++].length + 1; } else if (w[0] === 'texture') { if (!file) file = str(l); } else if (w[0] === 'texrep') rep = n; else if (w[0] === 'texoff') off = n; else if (w[0] === 'rot') rot = n; else if (w[0] === 'loc') loc = n; else if (w[0] === 'subdiv') sub = n[0]; else if (w[0] === 'crease') crease = n[0];
      else if (w[0] === 'numvert') { const N = Math.min(n[0], L.length - i); p = new Array(N * 3); for (let k = 0; k < N; k++) { const q = cut(L[i++]); for (let j = 0; j < 3; j++) p[k * 3 + j] = +q[j] || 0; } }
      else if (w[0] === 'SURF') { const s = { flag: parseInt(w[1], 16) || 0, mat: 0, r: [] as number[], uv: [] as number[] }; for (; i < L.length;) { const q = cut(L[i]); if (q[0] === 'mat') { s.mat = +q[1]; i++; } else if (q[0] === 'refs') { i++; for (let k = Math.min(+q[1], L.length - i); k > 0; k--) { const e = cut(L[i++]); s.r.push(+e[0]); s.uv.push(+e[1] || 0, +e[2] || 0); } break; } else if (!q[0]) i++; else break; } surf.push(s); }
      else if (w[0] === 'kids') {
        const R = rot && rot.length > 8 ? [rot[0], rot[1], rot[2], 0, rot[3], rot[4], rot[5], 0, rot[6], rot[7], rot[8], 0, 0, 0, 0, 1] : ID, m = mul(up, mul(move(loc[0] || 0, loc[1] || 0, loc[2] || 0), R)), f: number[][] = [], uv: number[] = [], mt: number[] = [], sm: number[] = [];
        const put = (s: typeof surf[0], c: number[]) => { f.push(c.map(k => s.r[k])); for (const k of c) uv.push(s.uv[k * 2] * rep[0] + (off[0] || 0), 1 - (s.uv[k * 2 + 1] * (rep[1] ?? 1) + (off[1] || 0))); mt.push(s.mat); sm.push(s.flag & 16 ? 1 : 0); };
        for (const s of surf) { const t = s.flag & 15, k = s.r.length; if (t === 0) put(s, s.r.map((_, q) => q)); else if (t === 4) for (let q = 0; q < k - 2; q++) put(s, q & 1 ? [q + 1, q, q + 2] : [q, q + 1, q + 2]); else { const seg: number[] = []; for (let q = 0; q < (t === 1 ? k : k - 1); q++) for (const e of [s.r[q], s.r[(q + 1) % k]]) seg.push(p[e * 3] ?? 0, p[e * 3 + 1] ?? 0, p[e * 3 + 2] ?? 0); if (seg.length) wire.push(lines(seg, m, mats[s.mat]?.color, name)); } }
        if (f.length) { const own = mats.map(q => ({ ...q, file: file || undefined })); pics.push(...own); if (f.every(q => q.every(e => e >= 0 && e < p.length / 3))) todo.push({ g: smoothed({ p, ...faces(f), uv: file ? uv : undefined, mat: mt, smooth: sm, crease: crease * Math.PI / 180 }, Math.min(3, sub)), own, m, name }); }
        for (let k = n[0]; k > 0 && i < L.length;) { if (cut(L[i])[0] !== 'OBJECT') { i++; continue; } i++; k--; if (deep < 200) object(m, deep + 1); } return;
      } else if (w[0] === 'OBJECT') { i--; return; }
    }
  };
  while (i < L.length) { const l = L[i++], w = cut(l); if (w[0] === 'MATERIAL') { const t = l.replace(/"[^"]*"/, ' ').trim().split(/\s+/), at = (k: string) => t.indexOf(k) + 1, c = at('rgb'), tr = +t[at('trans')] || 0, sh = +t[at('shi')] || 0; mats.push({ name: str(l), color: [+t[c], +t[c + 1], +t[c + 2]] as RGB, opacity: 1 - tr, rough: Math.max(.3, 1 - sh / 160) }); } else if (w[0] === 'OBJECT') object(ID, 0); }
  const missing = await pictures(pics, input), l = done([...todo.flatMap(t => build(t.g, t.own, t.m, t.name)), ...wire], 'There is no model in this file.'); return { view: { kind: 'mesh', meshes: l, up: 'y' }, facts: { Objects: todo.length || undefined, Triangles: todo.length ? count(l) : undefined, Pictures: missing ? 'not all next to the file' : undefined } };
}
