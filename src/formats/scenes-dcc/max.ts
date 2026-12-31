// Files of 3D Studio: the binary .3ds and the text .ase.
import type { Input, Mesh, Opened } from '../../core/types.ts';
import { Reader, decodeText } from '../../core/bytes.ts';
import { Words, build, count, done, lines, pictures, triangles, type Mat, type RGB } from './scene.ts';

export async function threeds(input: Input): Promise<Opened> {
  const r = new Reader(input.bytes), end = Math.min(r.b.length, r.seek(2).u32() || r.b.length); if (r.v.getUint16(0, true) !== 0x4d4d && r.v.getUint16(0, true) !== 0x3d3d && r.v.getUint16(0, true) !== 0xc23d) throw new Error('not a 3DS file');
  const mats: Mat[] = [], byName = new Map<string, number>(), tex: { su: number; sv: number; ou: number; ov: number }[] = [], raw: { name: string; p: Float32Array; f: Uint32Array; uv?: Float32Array; groups?: Uint32Array; use: { name: string; list: number[] }[]; hidden: boolean }[] = [];
  function* inside(to: number) { while (r.pos + 6 <= to) { const at = r.pos, id = r.u16(), n = r.u32(); if (n < 6) return; const e = Math.min(to, at + n); yield { id, end: e }; r.seek(at + n); } }
  const colour = (to: number): RGB => { let c: RGB = [.8, .8, .8]; for (const k of inside(to)) { if (k.id === 0x10 || k.id === 0x13) c = [r.f32(), r.f32(), r.f32()]; else if (k.id === 0x11 || k.id === 0x12) c = [r.u8() / 255, r.u8() / 255, r.u8() / 255]; if (k.id < 0x12) break; } return c; }, percent = (to: number) => { for (const k of inside(to)) return k.id === 0x30 ? r.i16() / 100 : k.id === 0x31 ? r.f32() : 0; return 0; };
  const walk = (to: number, deep: number) => {
    for (const k of inside(to)) {
      if (k.id === 0x4d4d || k.id === 0x3d3d) { if (deep < 8) walk(k.end, deep + 1); }
      else if (k.id === 0xafff) { const m: Mat = { rough: .6 }, t = { su: 1, sv: 1, ou: 0, ov: 0 }; for (const c of inside(k.end)) { if (c.id === 0xa000) m.name = r.cstr(); else if (c.id === 0xa020) m.color = colour(c.end); else if (c.id === 0xa050) { const a = 1 - percent(c.end); if (a < 1) m.opacity = a; } else if (c.id === 0xa040) m.rough = Math.max(.2, 1 - percent(c.end) * .8); else if (c.id === 0xa200) for (const x of inside(c.end)) { if (x.id === 0xa300) m.file = r.cstr(); else if (x.id === 0xa354) t.sv = r.f32() || 1; else if (x.id === 0xa356) t.su = r.f32() || 1; else if (x.id === 0xa358) t.ou = r.f32(); else if (x.id === 0xa35a) t.ov = r.f32(); } } byName.set(m.name ?? '', mats.length); mats.push(m); tex.push(t); }
      else if (k.id === 0x4000) {
        const name = r.cstr(); let hidden = false; for (const c of inside(k.end)) { if (c.id === 0x4010) hidden = true; if (c.id !== 0x4100) continue; const o: typeof raw[0] = { name, p: new Float32Array(0), f: new Uint32Array(0), use: [], hidden };
          for (const x of inside(c.end)) {
            if (x.id === 0x4110) { const n = Math.min(r.u16(), (x.end - r.pos) / 12 | 0); o.p = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) o.p[i] = r.f32(); } else if (x.id === 0x4140) { const n = Math.min(r.u16(), (x.end - r.pos) / 8 | 0); o.uv = new Float32Array(n * 2); for (let i = 0; i < n * 2; i++) o.uv[i] = r.f32(); }
            else if (x.id === 0x4120) { const n = Math.min(r.u16(), (x.end - r.pos) / 8 | 0); o.f = new Uint32Array(n * 3); for (let i = 0; i < n; i++) { for (let j = 0; j < 3; j++) o.f[i * 3 + j] = r.u16(); r.skip(2); } for (const y of inside(x.end)) { if (y.id === 0x4130) { const m = r.cstr(), l: number[] = [], q = Math.min(r.u16(), (y.end - r.pos) / 2 | 0); for (let i = 0; i < q; i++) l.push(r.u16()); o.use.push({ name: m, list: l }); } else if (y.id === 0x4150) { o.groups = new Uint32Array(n); for (let i = 0; i < n && r.pos + 4 <= y.end; i++) o.groups[i] = r.u32(); } } }
          } if (o.f.length) raw.push(o); }
      }
    }
  };
  r.seek(0); walk(end, 0); const missing = await pictures(mats, input), meshes: Mesh[] = [], show = raw.some(o => !o.hidden) ? raw.filter(o => !o.hidden) : raw;
  for (const o of show) {
    const F = o.f.length / 3, mat = new Uint32Array(F).fill(mats.length); for (const u of o.use) { const m = byName.get(u.name); if (m !== undefined) for (const i of u.list) if (i < F) mat[i] = m; } let uv: Float32Array | undefined; if (o.uv && o.uv.length / 2 >= o.p.length / 3) { uv = new Float32Array(F * 6); for (let i = 0; i < F * 3; i++) { const t = tex[mat[i / 3 | 0]] ?? { su: 1, sv: 1, ou: 0, ov: 0 }, q = o.f[i]; uv[i * 2] = o.uv[q * 2] * t.su + t.ou; uv[i * 2 + 1] = 1 - (o.uv[q * 2 + 1] * t.sv + t.ov); } }
    meshes.push(...build({ p: o.p, v: o.f, at: triangles(F), uv, mat, groups: o.groups?.some(x => x) ? o.groups : undefined }, [...mats, { color: [.8, .8, .8], rough: .6 }], undefined, o.name));
  }
  const l = done(meshes, 'There is no model in this file.'); return { view: { kind: 'mesh', meshes: l, up: 'z' }, facts: { Objects: show.length, Triangles: count(l), Pictures: missing ? `${missing} not next to the file` : undefined } };
}

interface N { key: string; a: (string | number)[]; kids: N[] }
export async function ase(input: Input): Promise<Opened> {
  const text = decodeText(input.bytes); if (!/^\s*\*3DSMAX_ASCIIEXPORT/i.test(text)) throw new Error('not an ASE file'); const w = new Words(text), root: N = { key: '', a: [], kids: [] }, stack = [root]; let cur: N | null = null, t: string | undefined;
  while ((t = w.next()) !== undefined) { if (!w.quoted && t[0] === '*') { cur = { key: t.slice(1).toUpperCase(), a: [], kids: [] }; stack[stack.length - 1].kids.push(cur); } else if (!w.quoted && t === '{') { if (cur) stack.push(cur); cur = null; } else if (!w.quoted && t === '}') { if (stack.length > 1) stack.pop(); cur = null; } else if (cur && cur.a.length < 40) { const v = w.quoted ? NaN : +t; cur.a.push(Number.isNaN(v) ? t : v); } }
  const one = (n: N | undefined, k: string) => n?.kids.find(x => x.key === k), of = (n: N | undefined, k: string) => n?.kids.filter(x => x.key === k) ?? [], rgb = (n: N | undefined): RGB | undefined => n && n.a.length > 2 ? [+n.a[0], +n.a[1], +n.a[2]] : undefined;
  const mat = (m: N): Mat => ({ name: String(one(m, 'MATERIAL_NAME')?.a[0] ?? ''), color: rgb(one(m, 'MATERIAL_DIFFUSE')), opacity: 1 - +(one(m, 'MATERIAL_TRANSPARENCY')?.a[0] ?? 0), rough: .6, file: String(one(one(m, 'MAP_DIFFUSE') ?? one(m, 'MAP_GENERIC'), 'BITMAP')?.a[0] ?? '') || undefined }), list = of(one(root, 'MATERIAL_LIST'), 'MATERIAL').map(m => { const s = of(m, 'SUBMATERIAL').map(mat); return s.length ? s : [mat(m)]; });
  const missing = await pictures(list.flat(), input), meshes: Mesh[] = [], todo = root.kids.slice(), all: N[] = []; while (todo.length) { const n = todo.shift()!; if (n.key === 'GEOMOBJECT' || n.key === 'SHAPEOBJECT') all.push(n); if (n.key === 'GROUP') todo.unshift(...n.kids); }
  for (const o of all) {
    const name = String(one(o, 'NODE_NAME')?.a[0] ?? ''), wire = rgb(one(o, 'WIREFRAME_COLOR')), own = list[+(one(o, 'MATERIAL_REF')?.a[0] ?? -1)] ?? [{ color: wire, rough: .6 }];
    if (o.key === 'SHAPEOBJECT') { for (const s of of(o, 'SHAPE_LINE')) { const p = s.kids.filter(k => /^SHAPE_VERTEX/.test(k.key)).map(k => k.a.slice(1, 4).map(Number)), seg: number[] = []; for (let i = 0; i < p.length - 1; i++) seg.push(...p[i], ...p[i + 1]); if (one(o, 'SHAPE_CLOSED') && p.length > 2) seg.push(...p[p.length - 1], ...p[0]); if (seg.length) meshes.push(lines(seg, undefined, wire, name)); } continue; }
    const m = one(o, 'MESH'); if (!m) continue; const pts = (k: string, key: string, n: number) => { const l = of(one(m, k), key), out = new Float32Array(l.length * n); l.forEach(x => { const at = Math.min(l.length - 1, Math.max(0, +x.a[0] || 0)); for (let j = 0; j < n; j++) out[at * n + j] = +x.a[j + 1] || 0; }); return out; };
    const p = pts('MESH_VERTEX_LIST', 'MESH_VERTEX', 3), v: number[] = [], id: number[] = [], groups: number[] = []; for (const k of one(m, 'MESH_FACE_LIST')?.kids ?? []) { if (k.key === 'MESH_FACE') { const g = (l: string) => +k.a[k.a.findIndex(x => String(x).toUpperCase() === l) + 1]; v.push(g('A:'), g('B:'), g('C:')); id.push(0); groups.push(0); } else if (k.key === 'MESH_MTLID') id[id.length - 1] = +(k.a[0] ?? 0) % own.length; else if (k.key === 'MESH_SMOOTHING') { let b = 0; for (const q of String(k.a.join(',')).split(/[,\s]+/)) if (q) b |= 1 << +q - 1; groups[groups.length - 1] = b; } }
    const corner = (vk: string, vkey: string, fk: string, fkey: string, n: number) => { const s = pts(vk, vkey, 3), f = of(one(m, fk), fkey); if (!s.length || f.length * 3 < v.length) return; const q = new Float32Array(v.length * n); for (const x of f) for (let j = 0; j < 3; j++) for (let c = 0; c < n; c++) q[(+x.a[0] * 3 + j) * n + c] = s[+x.a[j + 1] * 3 + c]; return q; };
    const uv = corner('MESH_TVERTLIST', 'MESH_TVERT', 'MESH_TFACELIST', 'MESH_TFACE', 2), col = corner('MESH_CVERTLIST', 'MESH_VERTCOL', 'MESH_CFACELIST', 'MESH_CFACE', 3); if (uv) for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i];
    let nor: Float32Array | undefined; const ns = one(m, 'MESH_NORMALS')?.kids ?? []; if (ns.filter(k => k.key === 'MESH_VERTEXNORMAL').length === v.length) { nor = new Float32Array(v.length * 3); let i = 0; for (const k of ns) if (k.key === 'MESH_VERTEXNORMAL') { for (let j = 0; j < 3; j++) nor[i * 3 + j] = +k.a[j + 1]; i++; } if (!nor.some(x => x)) nor = undefined; }
    meshes.push(...build({ p, v, at: triangles(v.length / 3), uv, col: own.some(x => x.texture) ? undefined : col, nor, mat: id, groups: nor ? undefined : groups }, own, undefined, name));
  }
  const l = done(meshes, 'There is no model in this file.'); return { view: { kind: 'mesh', meshes: l, up: 'z' }, facts: { Objects: all.length, Triangles: count(l), Pictures: missing ? `${missing} not next to the file` : undefined } };
}
