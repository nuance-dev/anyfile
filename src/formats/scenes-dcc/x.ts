// DirectX .x files: text, binary, and either of them squeezed. All three become the same tree of names, numbers and children.
import type { Bytes, Input, Mesh, Opened } from '../../core/types.ts';
import { Reader, ascii, concat, decodeText } from '../../core/bytes.ts';
import { build, count, done, faces, mul, pictures, scale, type Mat, type RGB } from './scene.ts';

interface Item { type: string; name: string; n: number[]; s: string[]; kids: Item[]; refs: string[] }
const item = (type: string, name = ''): Item => ({ type, name, n: [], s: [], kids: [], refs: [] });
async function unzip(b: Bytes, at: number) {
  const { inflateSync } = await import('fflate'); const r = new Reader(b, true, at), out: Bytes[] = []; let last: Bytes = new Uint8Array(0), sum = 0;
  while (r.left > 6) { const size = r.u16(), n = r.u16(), d = r.bytes(Math.min(n, r.left)); if (d[0] !== 0x43 || d[1] !== 0x4b) break; const o: Bytes = inflateSync(d.subarray(2), { dictionary: last as Uint8Array, out: new Uint8Array(size) }); out.push(o); sum += o.length; last = sum > 32768 && o.length < 32768 ? concat(out).subarray(-32768) : o; if (sum > 3e8) break; } return concat(out);
}
type Tok = string | number | { s: string };
function* binary(b: Bytes, wide: boolean): Generator<Tok> {
  const r = new Reader(b); while (r.left >= 2) {
    const t = r.u16(); if (t === 1) yield r.str(r.u32()); else if (t === 2) { yield { s: r.str(r.u32()) }; } else if (t === 3) yield r.i32(); else if (t === 5) r.skip(16); else if (t === 6) { const n = r.u32(); if (n * 4 > r.left) return; for (let i = 0; i < n; i++) yield r.i32(); } else if (t === 7) { const n = r.u32(); if (n * (wide ? 8 : 4) > r.left) return; for (let i = 0; i < n; i++) yield wide ? r.f64() : r.f32(); }
    else if (t === 10) yield '{'; else if (t === 11) yield '}'; else if (t === 31) yield 'template';
  }
}
function* words(s: string): Generator<Tok> {
  const re = /\/\/[^\n]*|#[^\n]*|<[^>]*>|"([^"]*)"|[{}]|[^\s{}",;<>]+/g; let m: RegExpExecArray | null; while ((m = re.exec(s))) { const w = m[0], c = w.charCodeAt(0); if (c === 47 && w[1] === '/' || c === 35 || c === 60) continue; if (m[1] !== undefined) { yield { s: m[1] }; continue; } const v = c === 45 || c === 46 || c === 43 || c >= 48 && c <= 57 ? parseFloat(w) : NaN; if (Number.isNaN(v) || c !== 45 && /[A-Za-z_]/.test(w.replace(/[eE][-+]?\d+$/, ''))) yield w; else yield v; }
}
export async function x(input: Input): Promise<Opened> {
  let b = input.bytes; if (ascii(b, 0, 4) !== 'xof ') throw new Error('not a DirectX model'); const kind = ascii(b, 8, 4).trim().toLowerCase(), wide = ascii(b, 12, 4) === '0064', packed = kind === 'tzip' || kind === 'bzip', body = packed ? await unzip(b, 20) : b.subarray(16), toks = kind === 'bin' || kind === 'bzip' ? binary(body, wide) : words(decodeText(body));
  const root = item(''), stack = [root]; let head: string[] = [], skip = 0;
  for (const t of toks) {
    const top = stack[stack.length - 1]; if (skip) { if (t === '{') skip++; else if (t === '}' && --skip === 1) skip = 0; continue; }
    if (typeof t === 'number') top.n.push(t); else if (typeof t === 'object') top.s.push(t.s); else if (t === 'template') { skip = 1; head = []; }
    else if (t === '{') { const o = item(head[0] ?? '', head[1]); if (stack.length < 500) stack.push(o); if (head.length) top.kids.push(o); head = []; } else if (t === '}') { if (stack.length > 1) { const o = stack.pop()!; if (!o.type) { const up = stack[stack.length - 1]; up.refs.push(head[0] ?? ''); } } head = []; } else head.push(t);
  }
  const named = new Map<string, Item>(), walk = (o: Item) => { for (const k of o.kids) { if (k.name && !named.has(k.name)) named.set(k.name, k); walk(k); } }; walk(root);
  const mats = new Map<Item, Mat>(), mat = (o: Item | undefined): Mat => { if (!o) return { color: [.8, .8, .8], rough: .6 }; let m = mats.get(o); if (!m) { const f = o.kids.find(k => /^TextureFile[nN]ame$/.test(k.type)) ?? o.refs.map(r => named.get(r)).find(k => k && /^TextureFile/i.test(k.type)); mats.set(o, m = { name: o.name, color: o.n.slice(0, 3) as RGB, opacity: o.n[3] > .01 ? o.n[3] : 1, rough: .6, file: f?.s[0] }); } return m; };
  const list: { o: Item; m: number[]; name: string }[] = []; const go = (o: Item, m: number[], name: string, deep: number) => { const t = o.kids.find(k => k.type === 'FrameTransformMatrix')?.n; if (t && t.length >= 16) m = mul(m, t.slice(0, 16)); for (const k of o.kids) if (k.type === 'Mesh') list.push({ o: k, m, name: k.name || name }); else if (k.type === 'Frame' && deep < 400) go(k, m, k.name, deep + 1); }; go(root, scale(1, 1, -1), '', 0);
  const read = (o: Item) => {
    const n = o.n; let i = 0; const V = n[i++] | 0; if (V < 1 || V * 3 > n.length) return null; const p = n.slice(1, 1 + V * 3); i += V * 3; const F = n[i++] | 0, l: number[][] = []; for (let f = 0; f < F && i < n.length; f++) { const c = n[i++]; if (!(c >= 0 && c < 1e5)) break; l.push(n.slice(i, i + c)); i += c; } const { v, at } = faces(l), kid = (t: string) => o.kids.find(k => k.type === t);
    const tc = kid('MeshTextureCoords')?.n, vc = kid('MeshVertexColors')?.n, no = kid('MeshNormals')?.n, ml = kid('MeshMaterialList'); let uv: Float32Array | undefined, col: Float32Array | undefined, nor: Float32Array | undefined;
    if (tc && tc[0] >= V) uv = Float32Array.from({ length: v.length * 2 }, (_, k) => tc[1 + v[k >> 1] * 2 + (k & 1)] ?? 0);
    if (vc) { const c = new Float32Array(V * 3).fill(1); for (let k = 1; k + 4 < vc.length; k += 5) if (vc[k] >= 0 && vc[k] < V) c.set(vc.slice(k + 1, k + 4), vc[k] * 3); col = Float32Array.from({ length: v.length * 3 }, (_, k) => c[v[k / 3 | 0] * 3 + k % 3]); if (col.every(q => q > .99) || col.every(q => q < .01)) col = undefined; }
    if (no && no[0] > 0) { const N = no[0] | 0; let q = 1 + N * 3; const G = no[q++] | 0; if (G === l.length) { nor = new Float32Array(v.length * 3); let c = 0; for (let f = 0; f < G; f++) { const k = no[q++] | 0; for (let j = 0; j < k; j++, q++) if (j < l[f].length) { for (let a = 0; a < 3; a++) nor[c * 3 + a] = no[1 + no[q] * 3 + a] ?? 0; c++; } } if (!nor.some(q => q)) nor = undefined; } }
    const decl = kid('DeclData')?.n; if (decl) { const E = decl[0] | 0, size = (t: number) => [1, 2, 3, 4, 1, 1, 1, 2][t] ?? 1, el = Array.from({ length: Math.min(E, 32) }, (_, k) => decl.slice(1 + k * 4, 5 + k * 4)), step = el.reduce((a, e) => a + size(e[0]), 0), base = 2 + E * 4, buf = new DataView(new ArrayBuffer(4)), f = (k: number) => { buf.setUint32(0, (decl[k] ?? 0) >>> 0); return buf.getFloat32(0); }; let off = 0; for (const e of el) { if (e[2] === 5 && e[0] === 1 && !uv && e[3] === 0) uv = Float32Array.from({ length: v.length * 2 }, (_, k) => f(base + v[k >> 1] * step + off + (k & 1))); if (e[2] === 3 && e[0] === 2 && !nor) { const o2 = off; nor = Float32Array.from({ length: v.length * 3 }, (_, k) => f(base + v[k / 3 | 0] * step + o2 + k % 3)); } off += size(e[0]); } }
    const own = ml ? [...ml.kids.filter(k => k.type === 'Material').map(mat), ...ml.refs.map(q => mat(named.get(q)))] : [mat(undefined)], mi = ml && ml.n.slice(2); return { g: { p, v, at, uv, col, nor, mat: mi && l.map((_, f) => mi[Math.min(f, mi.length - 1)] ?? 0) }, own };
  };
  const got = list.map(q => ({ ...q, r: read(q.o) })), missing = await pictures([...mats.values()], input), meshes: Mesh[] = []; for (const { r, m, name } of got) if (r) meshes.push(...build(r.own.some(q => q.texture) ? { ...r.g, col: undefined } : r.g, r.own, m, name));
  const l = done(meshes, 'There is no model in this file.'); return { view: { kind: 'mesh', meshes: l, up: 'y' }, facts: { Triangles: count(l), Pictures: missing ? `${missing} not next to the file` : undefined } };
}
