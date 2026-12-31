// The triangles SolidWorks keeps to draw a file before it is rebuilt: one table for each face, with colours and, in an assembly, places.
import type { Input, Mesh, Opened } from '../../core/types.ts';
import { kernels, members, type Members } from './solidworks.ts';
import { lines, pictures, preview, rims, type RGB } from './see.ts';

interface Face { at: number; end: number; runs: number; strips: number; points: number; pos: number; nor: number }
interface Paint { name: string; material: string; color: RGB; clear: number; at: number }
const FORM = [[12, 100], [12, 100], [4, 8], [4, 8], [1, 8]];

function faces(b: Uint8Array): Face[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), u = (p: number) => p + 4 <= b.length ? v.getUint32(p, true) : -1, out: Face[] = [];
  scan: for (let p = 0; p + 48 < b.length; p++) {
    if (b[p] !== 4 || b[p + 4] !== 8 || b[p + 8] !== 2 || u(p) !== 4 || u(p + 4) !== 8 || u(p + 8) !== 2) continue; const strips = u(p + 12), runs = p + 16; if (!strips || strips > (b.length - runs) / 4) continue;
    let q = runs + strips * 4, points = 0; for (let i = 0; i < strips; i++) points += u(runs + i * 4); const start: number[] = [], count: number[] = [];
    for (const [size, kind] of FORM) { const n = u(q + 12); if (u(q) !== size || u(q + 4) !== kind || n < 0 || n > (b.length - q - 16) / size) continue scan; start.push(q + 16); count.push(n); q += 16 + n * size; }
    if (count[0] !== points || count[1] && count[1] !== points) continue; out.push({ at: p, end: q, runs, strips, points, pos: start[0], nor: count[1] ? start[1] : 0 }); p = q - 1;
  } return out;
}

function framed(b: Uint8Array, p: number): [string, number] | null {
  if (b[p] !== 0xff || b[p + 1] !== 0xfe || b[p + 2] !== 0xff) return null; let n = b[p + 3], s = p + 4; if (n === 255) { n = b[p + 4] | b[p + 5] << 8; s += 2; } if (s + n * 2 > b.length) return null; let t = ''; for (let i = 0; i < n; i++) t += String.fromCharCode(b[s + i * 2] | b[s + i * 2 + 1] << 8); return [t, s + n * 2];
}
function paints(b: Uint8Array, from: number, to: number): Paint[] {
  const out: Paint[] = [], v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let k = from + 12; k + 60 < to; k++) { if (b[k] !== 0xff || b[k + 1] !== 0xfe || b[k - 1] || b[k - 9] || v.getUint32(k - 8, true)) continue; const a = framed(b, k), m = a && framed(b, a[1]); if (!m || m[1] + 48 > to) continue; const s = [0, 1, 2, 3, 4, 5].map(i => v.getFloat64(m[1] + i * 8, true)); if (!s.every(x => x >= 0 && x <= 1.001) || s[0] + s[1] < .1) continue; out.push({ name: a[0], material: m[0], color: [b[k - 12] / 255, b[k - 11] / 255, b[k - 10] / 255], clear: s[4], at: k }); } return out;
}
const BODY = [1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xfe, 0xff], CLASS = [...'uoBodyPropInfo_c'].map(c => c.charCodeAt(0));
const find = (b: Uint8Array, what: number[], from: number, to: number) => { for (let p = from; p + what.length <= to; p++) if (b[p] === what[0] && what.every((x, i) => b[p + i] === x)) return p; return -1; };

interface Part { faces: Face[]; paint: (Paint | undefined)[]; place?: number[]; name?: string }
function parts(b: Uint8Array, assembly: boolean): { parts: Part[]; material?: string } {
  const all = faces(b), marks: { at: number; name: string; place: number[] }[] = [], v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (assembly) for (let p = 0, i = 0; p + 40 < b.length; p++) {
    while (i < all.length && all[i].end <= p) i++; if (i < all.length && p >= all[i].at) { p = all[i].end - 1; continue; }
    if (b[p] !== 0xff || b[p + 1] !== 0xfe) continue; const s = framed(b, p); if (!s || !/^[^@/]+@[^@/]+(\/[^@/]+@[^@/]+)*$/.test(s[0]) || b[s[1]] > 1) continue; const turned = b[s[1]], q = s[1] + 1, n = turned ? 13 : 4; if (q + n * 8 > b.length) continue;
    const f = Array.from({ length: n }, (_, k) => v.getFloat64(q + k * 8, true)); if (!f.every(Number.isFinite) || Math.abs(f[n - 1] - 1) > 1e-6 || f.slice(-4, -1).some(x => Math.abs(x) > 1e5) || turned && [0, 3, 6].some(k => Math.abs(Math.hypot(f[k], f[k + 1], f[k + 2]) - 1) > 1e-4)) continue;
    const r = turned ? f : [1, 0, 0, 0, 1, 0, 0, 0, 1], t = f.slice(-4, -1).map(x => x * 1000); marks.push({ at: p, name: s[0], place: [r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, t[0], t[1], t[2], 1] });
  }
  const first = paints(b, Math.max(0, (all[0]?.at ?? 0) - 6000), all[0]?.at ?? 0).pop(), out: Part[] = []; let mark = -1, material = first?.material;
  const begin = (m?: typeof marks[number]) => { out.push({ faces: [], paint: [], place: m?.place, name: m?.name }); }; if (!marks.length) begin();
  let body = 0; all.forEach((f, i) => {
    while (mark + 1 < marks.length && marks[mark + 1].at < f.at) { begin(marks[++mark]); body = 0; } const part = out[out.length - 1]; if (!part) return; part.faces.push(f);
    const next = Math.min(all[i + 1]?.at ?? b.length, marks[mark + 1]?.at ?? b.length), stop = Math.min(next, f.end + 65536), last = next === b.length || next === marks[mark + 1]?.at, c = find(b, CLASS, f.end, stop), g = c < 0 ? find(b, BODY, f.end, stop) : c, found = paints(b, f.end, stop), own = found.find(p => (g < 0 || p.at < g) && p.name !== 'Thread'); part.paint.push(own);
    if (g >= 0 || last) { const whole = g < 0 ? undefined : found.find(p => p.at > g); if (whole) material = whole.material || material; for (let k = body; k < part.paint.length; k++) part.paint[k] ??= whole ?? first; body = part.paint.length; }
  });
  for (const p of out) p.paint.forEach((x, i) => { p.paint[i] = x ?? first; }); return { parts: out, material };
}

function draw(b: Uint8Array, p: Part): Mesh[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), groups = new Map<string, { faces: Face[]; paint?: Paint }>(), out: Mesh[] = [];
  p.faces.forEach((f, i) => { const c = p.paint[i], k = c ? `${c.color} ${c.clear}` : ''; const g = groups.get(k); if (g) g.faces.push(f); else groups.set(k, { faces: [f], paint: c }); });
  const edges: Float32Array[] = [];
  for (const g of groups.values()) {
    const n = g.faces.reduce((a, f) => a + f.points, 0), positions = new Float32Array(n * 3), normals = new Float32Array(n * 3), smooth = g.faces.every(f => f.nor), index: number[] = [], each: { indices: number[] }[] = []; let base = 0;
    for (const f of g.faces) {
      for (let i = 0; i < f.points * 3; i++) { const x = v.getFloat32(f.pos + i * 4, true); positions[base * 3 + i] = Number.isFinite(x) && Math.abs(x) < 1e5 ? x * 1000 : 0; if (f.nor) normals[base * 3 + i] = v.getFloat32(f.nor + i * 4, true); }
      const own: number[] = []; let s = base; for (let i = 0; i < f.strips; i++) { const m = v.getUint32(f.runs + i * 4, true); for (let k = 0; k + 2 < m; k++) k & 1 ? own.push(s + k + 1, s + k, s + k + 2) : own.push(s + k, s + k + 1, s + k + 2); s += m; }
      if (smooth && own.length) { let turn = 0; const P = positions, N = normals; for (let k = 0; k < own.length; k += 3) { const [a, c, d] = [own[k] * 3, own[k + 1] * 3, own[k + 2] * 3], x = P[c] - P[a], y = P[c + 1] - P[a + 1], z = P[c + 2] - P[a + 2], X = P[d] - P[a], Y = P[d + 1] - P[a + 1], Z = P[d + 2] - P[a + 2]; turn += (y * Z - z * Y) * N[a] + (z * X - x * Z) * N[a + 1] + (x * Y - y * X) * N[a + 2]; } if (turn < 0) for (let k = 0; k < own.length; k += 3) { const t = own[k]; own[k] = own[k + 1]; own[k + 1] = t; } }
      for (const x of own) index.push(x); each.push({ indices: own }); base += f.points;
    }
    if (!index.length) continue; out.push({ positions, indices: Uint32Array.from(index), normals: smooth ? normals : undefined, color: g.paint?.color, opacity: g.paint && g.paint.clear > 0 ? Math.max(.15, 1 - g.paint.clear) : undefined }); edges.push(rims(positions, each));
  }
  return [...out, ...edges.filter(e => e.length).map(e => lines(e))];
}

const xml = (b: Uint8Array | null) => b ? new TextDecoder().decode(b) : '';
const year = (m: Members) => { const v = Math.max(0, ...m.names.map(n => +(/^_MO_VERSION_(\d+)/.exec(n)?.[1] ?? 0))); return v >= 1000 && v % 1000 < 999 ? `SolidWorks ${Math.floor(v / 1000) + 2007}` : undefined; };
/** The part an instance shows: "bolt-3@frame/…" is another "bolt". */
const model = (name: string) => name.split('/').pop()!.split('@')[0].replace(/-\d+$/, '');

export async function solidworks(id: string, { bytes }: Input): Promise<Opened> {
  const m = members(bytes), made = year(m), pic = async () => { for (const n of ['PreviewPNG', ...m.names.filter(n => /^Images\/|Preview/i.test(n))]) { const d = await m.read(n); const p = d && pictures(d, 4)[0]; if (p) return p; } return null; };
  const list = await m.read('Contents/DisplayLists'), assembly = id === 'sldasm';
  if (list?.length) {
    const got = parts(list, assembly), have = new Map<string, Mesh[]>(), tree = xml(assembly ? await m.read('swXmlContents/COMPINSTANCETREE') : null), hidden = new Set([...tree.matchAll(/<swReference\b[^>]*>/g)].flatMap(([t]) => /swHidden="YES"/.test(t) ? [`${/swName="([^"]*)"/.exec(t)?.[1]}-${/swReferenceNumber="(\d+)"/.exec(t)?.[1]}`] : [])), meshes: Mesh[] = []; let shown = 0, lost = 0;
    for (const p of got.parts) if (p.faces.length && p.name && !have.has(model(p.name))) have.set(model(p.name), draw(list, p));
    for (const p of got.parts) { if (p.name?.split('/').some(s => hidden.has(s.split('@')[0]))) continue; const d = p.name ? have.get(model(p.name)) : draw(list, p); if (!d) { lost++; continue; } if (d.length) shown++; for (const x of d) meshes.push(p.place ? { ...x, matrix: p.place } : x); }
    if (meshes.length) return { view: { kind: 'mesh', meshes, up: 'y' }, facts: { Parts: assembly ? shown : undefined, 'Parts not drawn': assembly && lost ? lost : undefined, Material: assembly ? undefined : got.material?.split('|')[1], 'Saved with': made } };
  }
  if (!assembly) {
    const { shape } = await import('../cad-solid/xt.ts'), { shown } = await import('../cad-solid/show.ts');
    for (const n of m.names.filter(n => /Config-\d+-(Partition|Body)$/.test(n))) for (const k of await kernels(await m.read(n) ?? new Uint8Array())) try { const s = shape(k); if (!s.bodies.length) continue; const r = await shown(s.bodies, []); return { view: { kind: 'mesh', meshes: r.meshes, up: 'y' }, facts: { Faces: r.faces, 'Saved with': made } }; } catch { /* the next one */ }
  }
  const p = await pic(); if (p) return preview(p, { 'Saved with': made }); throw new Error('This SolidWorks file has no shape and no picture.');
}
