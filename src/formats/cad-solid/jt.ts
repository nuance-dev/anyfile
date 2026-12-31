import type { Input, Mesh, Opened } from '../../core/types.ts';
import { ascii, inflate, Reader } from '../../core/bytes.ts';
import { loose, net, type Net } from './jt-mesh.ts';

interface Node { type: string; ignore: boolean; attrs: number[]; kids: number[]; file?: string; name?: string; late: string[] }
type RGBA = number[]; type M = number[];
const T = { base: 0x10dd1035, group: 0x10dd101b, instance: 0x10dd102a, lod: 0x10dd102c, partition: 0x10dd103e, range: 0x10dd104c, shape: 0x10dd1059, strips: 0x10dd1077, vertices: 0x10dd107f, part: 0xce357244, meta: 0xce357245, material: 0x10dd1030, transform: 0x10dd1083, text: 0x10dd106e, late: 0xe0b05be5, lodStrips: 0x10dd10ab, lodVertices: 0x10dd10b0, exact: 0x873a70e0 } as const, NAME = new Map<number, string>(Object.entries(T).map(([k, v]) => [v, k])), I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const times = (a: M, b: M): M => { const o = new Array<number>(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
async function unxz(b: Uint8Array) { const x = await import('xz-decompress') as unknown as { XzReadableStream?: new (s: ReadableStream) => ReadableStream; default?: { XzReadableStream: new (s: ReadableStream) => ReadableStream } }, Xz = x.XzReadableStream ?? x.default!.XzReadableStream, r = new Xz(new Blob([b as BlobPart]).stream()).getReader(), out: Uint8Array[] = []; let n = 0; for (;;) { const { done, value } = await r.read(); if (done) break; out.push(value); if ((n += value.length) > 1e9) throw new Error('This model is too big.'); } const o = new Uint8Array(n); n = 0; for (const p of out) { o.set(p, n); n += p.length; } return o; }

export async function jt(input: Input): Promise<Opened> {
  const meshes: Mesh[] = [], found = { parts: 0, missing: new Set<string>(), exact: 0, version: '' }; await load(input.bytes, input, I, undefined, meshes, found, 0);
  if (!meshes.length) throw new Error('There is no shape in this file.'); return { view: { kind: 'mesh', meshes, up: 'z' }, facts: { Parts: found.parts, Version: found.version, Missing: [...found.missing].slice(0, 4).join(', ') || undefined } };
}

async function load(bytes: Uint8Array, input: Input, place: M, tint: RGBA | undefined, meshes: Mesh[], found: { parts: number; missing: Set<string>; exact: number; version: string }, depth: number) {
  const m = /^Version (\d+)\.(\d+)/.exec(ascii(bytes, 0, Math.min(80, bytes.length))); if (!m) throw new Error('This is not a JT model.'); const major = +m[1]; found.version ||= `${m[1]}.${m[2]}`; const file = new Reader(bytes, bytes[80] === 0, 85), where = (r: Reader) => major >= 10 ? r.u64() : r.u32(), toc = where(file), root = hex(file.bytes(16));
  const at = new Map<string, number>(); file.seek(toc); const n = file.i32(); if (n < 1 || n * (major >= 10 ? 32 : 28) > file.left) throw new Error('This model is damaged.'); for (let i = 0; i < n; i++) { const g = hex(file.bytes(16)); at.set(g, where(file)); file.skip(8); }
  const segment = async (g: string) => { const o = at.get(g); if (o === undefined) return undefined; const r = new Reader(bytes, file.le, o + 16), kind = r.i32(), size = r.i32(); if ([1, 2, 3, 4, 17, 18, 20, 24].includes(kind)) { const flag = r.u32(), len = r.i32(), how = r.u8(); if (flag === 2 && how === 2 || flag === 3 && how === 3) { const b = r.bytes(len - 1); return new Reader(how === 2 ? await inflate(b, 'deflate', 1e9) : await unxz(b), file.le); } } return new Reader(bytes.subarray(r.pos, Math.min(bytes.length, o + size)), file.le); };
  /** One object: its type, its number and where it ends. */
  const element = (r: Reader, numbered: boolean) => { const len = r.i32(), end = r.pos + len; if (len < 16 || end > r.b.length) throw new RangeError('past the end'); const type = r.u32(); r.skip(12); if (type === 0xffffffff) return undefined; const known = NAME.get(type); return { type: known, id: numbered ? (r.skip(1), r.i32()) : (r.skip(1), 0), end }; };
  const s = await segment(root); if (!s) throw new Error('This model is damaged.'); const version = (r: Reader) => { if (major > 8) major >= 10 ? r.u8() : r.i16(); }, always = (r: Reader) => major >= 10 ? r.u8() : r.i16(), some = (r: Reader) => { const n = r.i32(); if (n < 0 || n * 4 > r.left) throw new RangeError('count'); return Array.from({ length: n }, () => r.i32()); }, text = (r: Reader) => { const n = r.i32(); if (n < 0 || n > 1e6) throw new RangeError('text'); const o: string[] = []; for (let i = 0; i < n; i++) o.push(String.fromCharCode(r.u16())); return o.join('').replace(/\0.*$/s, ''); };
  const nodes = new Map<number, Node>(), colors = new Map<number, RGBA>(), moves = new Map<number, M>(), props = new Map<number, { text?: string; late?: string }>(); let top: number | undefined;
  for (let e = element(s, true); e; e = element(s, true)) {
    try {
      const { type, id } = e; if (type === 'material') { version(s); s.skip(major >= 10 ? 9 : 5); version(s); const f = s.u16(); s.skip((f & 3) === 3 ? 4 : 16); colors.set(id, [s.f32(), s.f32(), s.f32(), s.f32()]); }
      else if (type === 'transform') { version(s); s.skip(major >= 10 ? 9 : 5); version(s); const f = s.u16(), m = [...I]; for (let i = 0; i < 16; i++) if (f & 0x8000 >> i) m[i] = major > 8 ? s.f64() : s.f32(); if (m.every(Number.isFinite)) moves.set(id, m); }
      else if (type && type in KIDS) { version(s); const node: Node = { type, ignore: (s.u32() & 1) === 1, attrs: some(s), kids: [], late: [] }; nodes.set(id, node); top ??= id; if (KIDS[type]) { version(s); node.kids = type === 'instance' ? [s.i32()] : some(s); if (type === 'partition') { if (major >= 10) always(s); s.skip(4); node.file = text(s); } } }
    } catch (x) { if (!(x instanceof RangeError)) throw x; } s.seek(e.end);
  }
  for (let e = element(s, true); e; e = element(s, true)) { if (e.type === 'text' || e.type === 'late') { version(s); s.skip(4); version(s); props.set(e.id, e.type === 'text' ? { text: text(s) } : { late: hex(s.bytes(16)) }); } s.seek(e.end); }
  try { s.skip(2); for (let i = s.i32(); i > 0; i--) { const node = nodes.get(s.i32()); for (let k = s.i32(); k; k = s.i32()) { const p = props.get(s.i32()); if (!node || !p) continue; if (p.late) node.late.push(p.late); else if (props.get(k)?.text === 'JT_PROP_NAME' && p.text) node.name = p.text.split(';').find(Boolean); } } } catch { /* what was read is enough */ }

  const done = new Map<string, Promise<Net | string | undefined>>(), shape = (g: string) => { let p = done.get(g); if (!p) done.set(g, p = (async () => {
    const r = await segment(g), e = r && element(r, major > 8); if (!r || !e) return undefined; if (e.type === 'exact') return 'exact'; if (e.type !== 'lodStrips' && e.type !== 'lodVertices') return undefined; const got = net(r, major, e.type === 'lodStrips'); if (got && 'lossless' in got) return loose(r, got as never, b => inflate(b, 'deflate', 1e9), b => new Reader(b, file.le)); return got;
  })().catch(e => { if (e instanceof RangeError || e instanceof TypeError || /codec/.test(String(e))) return undefined; throw e; })); return p; };
  /** Draws a branch and says if anything came of it: of several levels of detail only the first that does is drawn. */
  let steps = 0; const walk = async (id: number, m: M, color: RGBA | undefined, name: string | undefined, deep: number): Promise<boolean> => {
    const node = nodes.get(id); if (!node || node.ignore || deep > 200 || ++steps > 2e6) return false; for (const a of node.attrs) { const t = moves.get(a), c = colors.get(a); if (t) m = times(m, t); if (c) color = c; } name = node.type === 'part' || node.type === 'instance' || node.type === 'meta' ? node.name ?? name : name; let drew = false; const exact: string[] = [];
    for (const g of node.late) { const got = await shape(g); if (got === 'exact') exact.push(g); else if (typeof got === 'object' && got.indices.length) { drew = true; const paint = color?.slice(0, 3).map(v => Math.max(0, Math.min(1, v))) as [number, number, number] | undefined; meshes.push({ positions: got.positions, normals: got.normals, indices: got.indices, matrix: m === I ? undefined : m, color: paint, opacity: color && color[3] < 1 && color[3] > 0 ? color[3] : undefined, name }); } }
    if (node.type === 'partition' && node.file && !node.kids.length && id !== top) { const f = node.file.replace(/^.*[\\/]/, ''), b = depth < 6 ? await input.sibling(f) : null; if (b) { await load(b, input, m, color, meshes, found, depth + 1); return true; } found.missing.add(f); }
    for (const k of node.kids) { if (await walk(k, m, color, name, deep + 1)) { drew = true; if (node.type === 'range') break; } }
    if (!drew) for (const g of exact) drew = await solid(g, m, color, name) || drew; if (node.type === 'part' && drew) found.parts++; return drew;
  };
  const solid = async (g: string, m: M, color: RGBA | undefined, name: string | undefined) => { const r = await segment(g), e = r && element(r, major > 8); if (!r || !e) return false; r.skip(major > 8 ? 16 : 12); const b = r.bytes(r.i32()), { shape } = await import('./xt.ts'), { shown } = await import('./show.ts'); try { const x = shape(b), s = await shown(x.bodies, x.wires); for (const q of s.meshes) meshes.push({ ...q, matrix: q.matrix ? times(m, q.matrix) : m, name, color: q.mode === 'lines' ? q.color : q.color ?? color?.slice(0, 3) as [number, number, number] | undefined }); found.exact++; return true; } catch { return false; } };
  if (top !== undefined) await walk(top, place, tint, undefined, 0);
}
const KIDS: Record<string, boolean> = { base: true, group: true, instance: true, lod: true, partition: true, range: true, part: true, meta: true, shape: false, strips: false, vertices: false };
