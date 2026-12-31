// Smaller scene formats that need no more than a page each: trueSpace, Quick3D, Metasequoia, loose triangles.
import type { Input, Mesh, Opened } from '../../core/types.ts';
import { Reader, ascii, decodeText } from '../../core/bytes.ts';
import { ID, build, count, done, faces, mul, pictures, smoothed, triangles, type Mat, type Poly, type RGB } from './scene.ts';

interface Part { id: number; up: number; m: number[]; g?: Poly & { f: number[][] }; mats: Map<number, Mat>; name: string }
/** Caligari trueSpace: a list of chunks, as text or in binary, each naming its parent. */
export async function cob(input: Input): Promise<Opened> {
  const b = input.bytes, head = ascii(b, 0, 32), h = /^Caligari V00\.0\d([AB])(L|H)H/.exec(head); if (!h) throw new Error('not a trueSpace file that can be read here'); const parts = new Map<number, Part>(), order: Part[] = [], shaders = new Map<number, Mat>();
  const shape = (p: number[], uv: number[], list: { f: number[]; t: number[]; mat: number }[], holes: Map<number, { f: number[]; t: number[] }[]>): Part['g'] & object => {
    // A hole is joined to the face around it by a thin bridge.
    const F: number[][] = [], T: number[][] = [], M: number[] = []; list.forEach((q, i) => { let f = q.f, t = q.t; for (const o of holes.get(i) ?? []) { let best = Infinity, x = 0, y = 0; for (let a = 0; a < f.length; a++) for (let c = 0; c < o.f.length; c++) { const A = f[a] * 3, C = o.f[c] * 3, d = (p[A] - p[C]) ** 2 + (p[A + 1] - p[C + 1]) ** 2 + (p[A + 2] - p[C + 2]) ** 2; if (d < best) { best = d; x = a; y = c; } } const join = (u: number[], v: number[]) => [...u.slice(0, x + 1), ...v.slice(y), ...v.slice(0, y + 1), ...u.slice(x)]; if (f.length * o.f.length < 1e6) { f = join(f, o.f); t = join(t, o.t); } } F.push(f); T.push(t); M.push(q.mat); });
    const { v, at } = faces(F), k = new Float32Array(v.length * 2); T.forEach((l, i) => l.forEach((x, j) => { k[(at[i] + j) * 2] = uv[x * 2] ?? 0; k[(at[i] + j) * 2 + 1] = 1 - (uv[x * 2 + 1] ?? 0); })); return { p, v, at, uv: k, mat: M, smooth: true, crease: .7, f: F };
  };
  const matrix = (n: () => number) => { const r = Array.from({ length: 12 }, n); return [r[0], r[4], r[8], 0, r[1], r[5], r[9], 0, r[2], r[6], r[10], 0, r[3], r[7], r[11], 1]; }, look = (kind: string, rgb: number[], alpha: number): Mat => ({ color: rgb.map(x => Math.min(1, Math.max(0, x))) as RGB, opacity: alpha < 1 ? alpha : undefined, rough: kind === 'f' ? .85 : kind === 'm' ? .3 : .5, metal: kind === 'm' ? .7 : 0 }), file = (s: string) => /[^\\/:*?"<>|\0-\x1f]+\.(?:jpe?g|png|bmp|tga|gif)/i.exec(s)?.[0];
  const add = (id: number, up: number, name: string, m: number[], g?: Part['g']) => { const p = { id, up, m, g, mats: new Map<number, Mat>(), name }; parts.set(id, p); order.push(p); }, mat = (id: number, up: number, k: number, m: Mat) => { parts.get(up)?.mats.set(k, m); shaders.set(id, m); };

  if (h[1] === 'A') {
    const l = decodeText(b).split(/\r\n|\r|\n/), nums = (s: string | undefined) => (s ?? '').trim().split(/[\s,<>]+/).filter(Boolean).map(Number);
    for (let i = 1; i < l.length; i++) {
      const c = /^(\w{4}) V\d+\.\d+ Id (-?\d+) Parent (-?\d+)/.exec(l[i]); if (!c) continue; const id = +c[2], up = +c[3];
      if (c[1] === 'PolH' || c[1] === 'Grou') {
        const name = l[++i].replace(/^Name /, ''); while (i < l.length && !/^Transform/.test(l[i])) i++; const t = [l[i + 1], l[i + 2], l[i + 3]].flatMap(nums); let k = 0; const m = matrix(() => t[k++] ?? 0); i += 4; if (c[1] === 'Grou') { add(id, up, name, m); continue; }
        while (i < l.length && !/^World Vertices/.test(l[i])) i++; const p: number[] = [], uv: number[] = []; let n = +l[i].slice(14); for (; n > 0 && ++i < l.length; n--) { const v = nums(l[i]); p.push(v[0], v[1], v[2]); } while (++i < l.length && !/^Texture Vertices/.test(l[i])); n = +(l[i] ?? '').slice(16); for (; n > 0 && ++i < l.length; n--) { const v = nums(l[i]); uv.push(v[0], v[1]); }
        while (++i < l.length && !/^Faces/.test(l[i])); n = +(l[i] ?? '').slice(5); const list: { f: number[]; t: number[]; mat: number }[] = [], holes = new Map<number, { f: number[]; t: number[] }[]>(); for (; n > 0 && ++i < l.length; n--) { const f = /^(Face|Hole) verts (\d+)(?: flags -?\d+ mat (-?\d+))?/.exec(l[i]); if (!f) { i--; break; } const v: number[] = []; while (v.length < +f[2] * 2 && ++i < l.length) v.push(...nums(l[i])); const q = { f: v.filter((_, j) => !(j & 1)), t: v.filter((_, j) => j & 1), mat: +(f[3] ?? 0) }; if (f[1] === 'Face') list.push(q); else { const k = list.length - 1; (holes.get(k) ?? holes.set(k, []).get(k)!).push(q); } }
        add(id, up, name, m, shape(p, uv, list, holes));
      } else if (c[1] === 'Mat1') { const k = +(/\d+/.exec(l[++i])?.[0] ?? 0), kind = /shader: (\w)/.exec(l[++i])?.[1] ?? 'p', rgb = nums(l[++i].replace(/^rgb/, '')), a = +(/alpha ([\d.]+)/.exec(l[++i])?.[1] ?? 1), m = look(kind, rgb, a); while (i + 1 < l.length && !/^\w{4} V\d/.test(l[i + 1])) { const t = /^(?:texture:?|environment:?|bump:?)\s*\d*\s*(.*)/.exec(l[++i]); if (t && l[i][0] === 't') m.file = file(t[1]) ?? m.file; } mat(id, up, k, m); }
      else if (c[1] === 'ShBx') { const m = shaders.get(up); let colour = false; while (i + 1 < l.length && !/^\w{4} V\d/.test(l[i + 1])) { i++; const s = /^Shader class: (\w+)/.exec(l[i]); if (s) colour = /^colou?r/.test(s[1]); const f = /^file name: string "(.*)"/.exec(l[i]); if (m && colour && f) m.file = file(f[1]); const q = /^colou?r: colou?r \(([^)]*)\)/.exec(l[i]); if (m && colour && q) m.color = nums(q[1]).map(x => x > 1 ? x / 255 : x) as RGB; } }
    }
  } else {
    const r = new Reader(b, h[2] === 'L', 32), text = () => r.str(r.u16()); let guard = 0;
    while (r.left >= 20 && guard++ < 1e6) {
      const t = r.str(4), v = (r.skip(2), r.u16()), id = r.i32(), up = r.i32(), size = r.i32(), at = r.pos, to = size < 0 ? b.length : at + size; if (t === 'END ') break;
      if (t === 'PolH' || t === 'Grou') try {
        r.skip(2); const name = text(); r.skip(48); const m = matrix(() => r.f32()); if (t === 'Grou') add(id, up, name, m); else {
          const p: number[] = [], uv: number[] = []; let n = r.u32(); if (n * 12 > r.left) throw new Error('damaged'); while (n--) p.push(r.f32(), r.f32(), r.f32()); n = r.u32(); if (n * 8 > r.left) throw new Error('damaged'); while (n--) uv.push(r.f32(), r.f32());
          const list: { f: number[]; t: number[]; mat: number }[] = [], holes = new Map<number, { f: number[]; t: number[] }[]>(); n = r.u32(); if (n * 3 > r.left) throw new Error('damaged'); while (n--) { const hole = r.u8() & 8, c = r.u16(), q = { f: [] as number[], t: [] as number[], mat: hole ? 0 : r.u16() }; for (let i = 0; i < c; i++) { q.f.push(r.u32()); q.t.push(r.u32()); } if (hole) { const k = list.length - 1; (holes.get(k) ?? holes.set(k, []).get(k)!).push(q); } else list.push(q); }
          add(id, up, name, m, shape(p, uv, list, holes));
        }
      } catch { /* one broken shape */ }
      else if (t === 'Mat1') { const k = r.u16(), kind = r.str(1); r.skip(2); const rgb = [r.f32(), r.f32(), r.f32()], m = look(kind, rgb, r.f32()); if (v > 4 && v < 8) m.file = file(ascii(b, r.pos, Math.max(0, Math.min(400, to - r.pos)))); mat(id, up, k, m); }
      else if (t === 'ShBx') { const m = shaders.get(up), s = ascii(b, at, Math.min(2000, to - at)), i = s.search(/colou?r/), j = s.indexOf('reflectance', i); if (m && /texture map/.test(s)) m.file = file(s.slice(Math.max(0, s.indexOf('texture map') + 11), j < 0 ? undefined : j)) ?? m.file; }
      r.seek(to);
    }
  }
  const mats = order.flatMap(p => [...p.mats.values()]), missing = await pictures(mats, input), at = (p: Part, d = 0): number[] => { const u = p.up ? parts.get(p.up) : undefined; return u && d < 100 ? mul(at(u, d + 1), p.m) : p.m; }, meshes: Mesh[] = [];
  for (const p of order) if (p.g) { const top = Math.max(0, ...p.mats.keys()); if (top > 1e5) continue; meshes.push(...build(p.g, Array.from({ length: top + 1 }, (_, i) => p.mats.get(i) ?? { color: [.8, .8, .8], rough: .6 }), at(p), p.name)); } done(meshes, 'There is no shape in this trueSpace file.');
  return { view: { kind: 'mesh', meshes, up: 'z' }, facts: { Shapes: order.filter(p => p.g).length, Triangles: count(meshes), Pictures: missing ? `${missing} not next to the file` : undefined } };
}

/** Quick3D objects. */
export function q3o(input: Input): Opened {
  const b = input.bytes; if (ascii(b, 0, 8) !== 'quick3Do') throw new Error('not a Quick3D object'); const r = new Reader(b, true, 10), nm = r.u32(), na = r.u32(); r.skip(4); if (r.str(1) !== 'm' || nm > 1e5) throw new Error('This Quick3D file is damaged.');
  const list: { g: Poly; mat: number[] }[] = [], room = (n: number) => { if (!(n <= r.left)) throw new Error('This Quick3D file is damaged.'); };
  for (let m = 0; m < nm; m++) {
    const nv = r.u32(); room(nv * 12); const p = new Float32Array(nv * 3); for (let i = 0; i < p.length; i++) p[i] = r.f32(); const nf = r.u32(); room(nf * 6); const at = new Uint32Array(nf + 1); for (let i = 0; i < nf; i++) at[i + 1] = at[i] + r.u16(); room(at[nf] * 4); const v = new Uint32Array(at[nf]); for (let i = 0; i < v.length; i++) v[i] = r.u32();
    const mat = Array.from({ length: nf }, () => r.i32()), nn = r.u32(); room(nn * 12); const n = new Float32Array(nn * 3); for (let i = 0; i < n.length; i++) n[i] = r.f32(); const nor = nn === nv ? new Float32Array(v.length * 3) : undefined; if (nor) v.forEach((x, i) => { for (let j = 0; j < 3; j++) nor[i * 3 + j] = n[x * 3 + j] ?? 0; });
    // The number of texture points is sometimes given without the points: what follows tells.
    const nu = r.u32(), fits = (q: number) => { if (q < 0 || q + 36 > b.length) return false; const z = new Reader(b, true, q + 36); if (m === nm - 1) return z.str(1) === 'c'; const c = z.u32(); if (!c || c * 12 + 4 > z.left) return false; const f = z.skip(c * 12).u32(); return f > 0 && f * 6 < z.left; }; let uv: Float32Array | undefined;
    if (nu && !fits(r.pos) && fits(r.pos + nu * 8)) { const t = new Float32Array(nu * 2); for (let i = 0; i < t.length; i++) t[i] = r.f32(); if (nu === nv) { uv = new Float32Array(v.length * 2); v.forEach((x, i) => { uv![i * 2] = t[x * 2] ?? 0; uv![i * 2 + 1] = 1 - (t[x * 2 + 1] ?? 0); }); } }
    r.skip(36); list.push({ g: { p, v, at, uv, nor }, mat });
  }
  const mats: Mat[] = [{ color: [.8, .8, .8], rough: .6 }]; if (r.left && r.str(1) === 'c') for (let i = 0; i < na && r.left > 40; i++) { const name = r.cstr(); r.skip(12); const d: RGB = [r.f32(), r.f32(), r.f32()]; r.skip(12); const clear = r.f32(); r.skip(4); mats.push({ name, color: d, opacity: clear > 0 && clear < 1 ? 1 - clear : undefined, rough: .5 }); }
  const meshes = list.flatMap(({ g, mat }) => build({ ...g, mat: mat.map(x => x >= 0 && x < mats.length - 1 ? x + 1 : 0) }, mats)); done(meshes, 'There is no shape in this Quick3D file.'); return { view: { kind: 'mesh', meshes, up: 'z' }, facts: { Shapes: nm, Triangles: count(meshes) } };
}

/** Triangles as bare numbers: nine a line, or twelve with a colour first. Lines with one word name what follows. */
export async function raw(input: Input): Promise<Opened> {
  const s = decodeText(input.bytes), by = new Map<string, { p: number[]; c?: RGB; file?: string; name: string }>(); let name = '', good = 0, bad = 0;
  for (const line of s.split(/\r\n|\r|\n/)) {
    const w = line.trim().split(/\s+/); if (!w[0]) continue; const n = w.map(Number); let k = 0; while (k < n.length && isFinite(n[k])) k++;
    if (k === 0 && w.length <= 3) { name = w.join(' '); if (++bad > good + 50) break; continue; } if (k !== 9 && k !== 12 || k < w.length - 1) { bad += 10; if (bad > 40 && bad > good) break; continue; }
    const c = k === 12 ? n.slice(0, 3).map(x => Math.min(1, Math.max(0, x))) as RGB : undefined, file = k < w.length ? w[k] : undefined, key = `${name}|${c}|${file}`; let g = by.get(key); if (!g) by.set(key, g = { p: [], c, file, name }); for (let i = k - 9; i < k; i++) g.p.push(n[i]); good++;
  }
  if (!good || bad > good) throw new Error('These are not triangles written as numbers.'); const l = [...by.values()]; const meshes = l.flatMap(g => build({ p: g.p, v: Uint32Array.from({ length: g.p.length / 3 }, (_, i) => i), at: triangles(g.p.length / 9) }, [{ color: g.c ?? [.8, .8, .8], rough: .6 }], ID, g.name || undefined));
  // Nothing says which way is up: a model that stands on y = 0 but not on z = 0 has y up.
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]; for (const g of l) g.p.forEach((x, i) => { low[i % 3] = Math.min(low[i % 3], x); high[i % 3] = Math.max(high[i % 3], x); }); const stands = (k: number) => Math.abs(low[k]) < .02 * (high[k] - low[k]);
  return { view: { kind: 'mesh', meshes, up: stands(1) && !stands(2) ? 'y' : 'z' }, facts: { Triangles: count(meshes) } };
}

/** Metasequoia documents, version 1 to 4 as text. */
export async function mqo(input: Input): Promise<Opened> {
  const s = decodeText(input.bytes); if (!/^\s*Metasequoia Document/.test(s)) throw new Error('not a Metasequoia document'); const l = s.split(/\r\n|\r|\n/), mats: Mat[] = [], todo: Poly[] = [], names: string[] = [], over: { depth: number; off: boolean }[] = []; let i = 0;
  const nums = (t: string | undefined) => (t ?? '').trim().split(/\s+/).map(Number), arg = (t: string, k: string) => new RegExp(`(?:^|\\s)${k}\\(([^)]*)\\)`).exec(t)?.[1];
  while (i < l.length) {
    const t = l[i++].trim(), o = /^Object "([^"]*)"/.exec(t);
    if (/^Material \d+/.test(t)) while (i < l.length) { const m = l[i++].trim(); if (m === '}') break; if (m[0] !== '"') continue; const c = nums(arg(m, 'col')), f = /\stex\("([^"]*)"\)/.exec(m)?.[1]; mats.push({ name: /^"([^"]*)"/.exec(m)?.[1], color: f ? [1, 1, 1] : c.slice(0, 3) as RGB, opacity: c[3] < 1 ? c[3] : undefined, rough: Math.max(.25, .85 - (+(arg(m, 'spc') ?? 0)) * .4), file: f }); }
    else if (o) {
      const p: number[] = [], f: number[][] = [], uv: number[] = [], mat: number[] = [], v: Record<string, number[]> = {};
      while (i < l.length) {
        const m = l[i++].trim(); if (m === '}') break; const k = /^(\w+)\s*(.*)$/.exec(m); if (!k) continue;
        if (k[1] === 'vertex') { for (let n = parseInt(k[2]); n > 0 && i < l.length; n--) { const q = nums(l[i++]); p.push(q[0] || 0, q[1] || 0, q[2] || 0); } while (i < l.length && l[i++].trim() !== '}'); }
        else if (k[1] === 'face') { for (; i < l.length;) { const q = l[i++].trim(); if (q === '}') break; const a = arg(q, 'V'); if (!a) continue; const x = nums(a); if (x.length < 3) continue; f.push(x); mat.push(+(arg(q, 'M') ?? -1) + 1); const u = arg(q, 'UV') ? nums(arg(q, 'UV')) : []; for (let j = 0; j < x.length; j++) uv.push(u[j * 2] ?? 0, u[j * 2 + 1] ?? 0); } }
        else if (k[2].endsWith('{')) { let d = 1; while (d && i < l.length) { const q = l[i++]; if (q.trimEnd().endsWith('{')) d++; else if (q.trim() === '}') d--; } } else v[k[1]] = nums(k[2]);
      }
      const depth = v.depth?.[0] ?? 0; while (over.length && over[over.length - 1].depth >= depth) over.pop(); const off = v.visible?.[0] === 0 || !!over[over.length - 1]?.off; over.push({ depth, off }); if (off || !f.length) continue;
      const axes = v.mirror?.[0] ? v.mirror_axis?.[0] || 1 : 0; for (const a of [0, 1, 2]) if (axes >> a & 1) { const n = p.length / 3, F = f.length, back: number[] = []; for (let q = 0; q < n * 3; q++) back.push(q % 3 === a ? -p[q] : p[q]); const same = (q: number) => Math.abs(p[q * 3 + a]) < 1e-5 ? q : q + n; let c = 0; for (let q = 0; q < F; q++) { const e = f[q].length, turn = Array.from({ length: e }, (_, j) => e - 1 - j); f.push(turn.map(j => same(f[q][j]))); mat.push(mat[q]); for (const j of turn) uv.push(uv[(c + j) * 2], uv[(c + j) * 2 + 1]); c += e; } p.push(...back); }
      const g: Poly = { p, ...faces(f), uv, mat, smooth: v.shading?.[0] !== 0, crease: (v.facet?.[0] ?? 59.5) * Math.PI / 180 }; todo.push(v.patch?.[0] ? { ...smoothed({ ...g, crease: undefined }, Math.min(3, Math.max(1, Math.ceil(Math.log2((v.segment?.[0] ?? 4) + 1))))) } : g); names.push(o[1]);
    }
  }
  const missing = await pictures(mats, input), all: Mat[] = [{ color: [.8, .8, .8], rough: .6 }, ...mats], meshes = done(todo.flatMap((g, k) => build(g, all, ID, names[k])), 'There is no shape in this document.');
  return { view: { kind: 'mesh', meshes, up: 'y' }, facts: { Shapes: todo.length, Triangles: count(meshes), Pictures: missing ? `${missing} not next to the file` : undefined } };
}
