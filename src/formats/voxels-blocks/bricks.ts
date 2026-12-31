import { ascii, decodeText, inflate, Reader, Xml, Zip } from '../../core/bytes.ts';
import type { Bytes, Input, Mesh, Opened } from '../../core/types.ts';
import { unlock } from './locked.ts';

type M = number[];   // LDraw order: shift x y z, then the rotation by rows
interface Rec { k: number; c: number; v: number[]; n: string; flip: boolean }
interface File { name: string; recs: Rec[]; part: boolean; title?: string }
interface Shape { c: number; pos: Float32Array; nor: Float32Array }
interface Library { conf: string; get(n: string): File | undefined }

/** The 2000 most used parts of the LDraw library, packed by bricks-parts.mjs. */
let shelf: Promise<Library> | undefined;
const library = () => shelf ??= (async () => {
  const u = new URL('./bricks-parts.bin', import.meta.url); let raw: Bytes; if (u.protocol === 'file:') raw = new Uint8Array(await (await import(/* @vite-ignore */ 'node:fs/promises' as string)).readFile(u)); else { const r = await fetch(u); if (!r.ok) throw new Error('The bricks could not be loaded.'); raw = new Uint8Array(await r.arrayBuffer()); }
  const r = new Reader(await inflate(raw, 'deflate-raw')), text = () => ascii(r.bytes(r.varint())), conf = text(), nums = new Float64Array(r.varint()); for (let i = 0; i < nums.length; i++) { const n = r.varint(); nums[i] = (n % 2 ? -(n + 1) / 2 : n / 2) / 1e4; }
  const names = Array.from({ length: r.varint() }, () => text() + '.dat'), at = new Map<string, number>(), done = new Map<string, File>(), b = r.b; let p = r.pos;
  const skim = () => { while (b[p++] & 128); }, go = () => { let n = 0, m = 1, c; do { c = b[p++]; n += (c & 127) * m; m *= 128; } while (c & 128); return n; };
  for (const n of names) { at.set(n, p); for (let c = go(); c > 0; c--) { const k = go() >> 1; skim(); for (let i = k === 1 ? 13 : k * 3; i > 0; i--) skim(); } }
  return { conf, get(n) { const old = done.get(n); if (old) return old; const o = at.get(n); if (o === undefined) return; p = o; const recs: Rec[] = []; for (let c = go(); c > 0; c--) { const f = go(), k = f >> 1, col = go(), v: number[] = []; for (let i = k === 1 ? 12 : k * 3; i > 0; i--) v.push(nums[go()]); recs.push({ k, c: col >= 4096 ? 0x2000000 + col - 4096 : col, v, n: k === 1 ? names[go()] : '', flip: !!(f & 1) }); } const file = { name: n, recs, part: true }; done.set(n, file); return file; } };
})();

interface Paint { rgb: number; alpha: number; metal: number; rough: number; edge: number }
const paints = (conf: string) => { const m = new Map<number, Paint>(); for (const l of conf.split('\n')) { const code = /CODE +(\d+)/.exec(l), v = /VALUE +#([\da-fA-F]{6})/.exec(l), e = /EDGE +#([\da-fA-F]{6})/.exec(l), a = /ALPHA +(\d+)/.exec(l); if (code && v) m.set(+code[1], { rgb: parseInt(v[1], 16), alpha: a ? Math.max(.25, +a[1] / 255) : 1, metal: /CHROME/.test(l) ? 1 : /METAL/.test(l) ? .7 : /PEARL/.test(l) ? .35 : 0, rough: /RUBBER/.test(l) ? .75 : /CHROME/.test(l) ? .12 : .32, edge: e ? parseInt(e[1], 16) : 0 }); } return m; };
const colour = (s: string) => /^0x2/i.test(s) || /^#2/.test(s) ? 0x2000000 + parseInt(s.replace(/^0x|^#/i, '').slice(1), 16) : /^0x3/i.test(s) ? 0x3000000 + parseInt(s.slice(3), 16) : parseInt(s, 10) || 0;

/** Reads model text. A file can hold many: "0 FILE name" starts the next one. */
function parse(text: string, first: string) {
  const files = new Map<string, File>(), conf: string[] = []; let f: File = { name: first.toLowerCase(), recs: [], part: false }, cw = false, flip = false, data = false; const start = (n: string) => { f = { name: n.toLowerCase().replace(/\\/g, '/'), recs: [], part: false }; if (!files.has(f.name)) files.set(f.name, f); cw = flip = data = false; }; files.set(f.name, f); let main = '';
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim(); if (!line) continue;
    if (line[0] === '0') {
      const m = /^0\s+(!?\w+)\s*(.*)$/.exec(line); if (!m) continue; const w = m[1].toUpperCase();
      if (w === 'FILE') { start(m[2].trim()); main ||= f.name; } else if (w === 'NOFILE') start('#between'); else if (w === '!DATA') data = true; else if (w === 'BFC') for (const q of m[2].toUpperCase().split(/\s+/)) { if (q === 'CW') cw = true; if (q === 'CCW') cw = false; if (q === 'INVERTNEXT') flip = true; } else if (w === '!COLOUR') conf.push(m[2]); else if (w === '!LDRAW_ORG' && /part|primitive|shortcut/i.test(m[2])) f.part = true; else if (!f.title && !f.recs.length && !/^(!|NAME|AUTHOR)/.test(w) && !/^0\s+(\/\/|LDraw.org Conf|Step)/i.test(line)) f.title = line.slice(1).trim(); continue;
    }
    if (data) continue; const t = line.split(/\s+/), k = +t[0]; if (k === 1 && t.length >= 15) { const v = t.slice(2, 14).map(Number); if (v.every(Number.isFinite)) f.recs.push({ k, c: colour(t[1]), v, n: t.slice(14).join(' ').toLowerCase().replace(/\\/g, '/'), flip }); flip = false; }
    else if ((k === 3 || k === 4) && t.length >= 2 + k * 3) { let v = t.slice(2, 2 + k * 3).map(Number); if (!v.every(Number.isFinite)) continue; if (cw) { const p: number[] = []; for (let i = k - 1; i >= 0; i--) p.push(...v.slice(i * 3, i * 3 + 3)); v = p; } f.recs.push({ k, c: colour(t[1]), v, n: '', flip: false }); }
  }
  const head = files.get(first.toLowerCase())!; return { files, conf, main: head.recs.length ? head : files.get(main) ?? head };
}
const mul = (a: M, b: M): M => { const o: M = []; for (let r = 0; r < 3; r++) o.push(a[3 + r * 3] * b[0] + a[4 + r * 3] * b[1] + a[5 + r * 3] * b[2] + a[r]); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[3 + r * 3] * b[3 + c] + a[4 + r * 3] * b[6 + c] + a[5 + r * 3] * b[9 + c]); return o; };
const ONE: M = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], det = (m: M) => m[3] * (m[7] * m[11] - m[8] * m[10]) - m[4] * (m[6] * m[11] - m[8] * m[9]) + m[5] * (m[6] * m[10] - m[7] * m[9]);

/** Smooth across gentle bends, sharp at edges. Corners that almost meet are the same corner. */
function normals(p: Float32Array) {
  const n = p.length / 3, face = new Float32Array(n), ids = new Uint32Array(n), map = new Map<string, number>(), at: number[][] = [], out = new Float32Array(p.length);
  for (let i = 0; i < n; i++) { const k = `${Math.round(p[i * 3] * 50)},${Math.round(p[i * 3 + 1] * 50)},${Math.round(p[i * 3 + 2] * 50)}`; let v = map.get(k); if (v === undefined) { v = at.length; map.set(k, v); at.push([]); } ids[i] = v; at[v].push(i / 3 | 0); }
  for (let t = 0; t < n; t += 3) { const a = t * 3, ux = p[a + 3] - p[a], uy = p[a + 4] - p[a + 1], uz = p[a + 5] - p[a + 2], vx = p[a + 6] - p[a], vy = p[a + 7] - p[a + 1], vz = p[a + 8] - p[a + 2]; face[t] = uy * vz - uz * vy; face[t + 1] = uz * vx - ux * vz; face[t + 2] = ux * vy - uy * vx; }
  for (let i = 0; i < n; i++) { const f = (i / 3 | 0) * 3, a = face[f], b = face[f + 1], c = face[f + 2], l = Math.hypot(a, b, c) || 1; let x = 0, y = 0, z = 0; const near = at[ids[i]]; if (near.length < 200) for (const q of near) { const g = q * 3, A = face[g], B = face[g + 1], C = face[g + 2], L = Math.hypot(A, B, C) || 1, d = (a * A + b * B + c * C) / l / L; if (d > .82) { x += A; y += B; z += C; } else if (d < -.82) { x -= A; y -= B; z -= C; } } const m = Math.hypot(x, y, z); if (m > 0) { out[i * 3] = x / m; out[i * 3 + 1] = y / m; out[i * 3 + 2] = z / m; } else { out[i * 3] = a / l; out[i * 3 + 1] = b / l; out[i * 3 + 2] = c / l; } } return out;
}

interface Placed { file: File; m: M; c: number }
class Yard {
  files: Map<string, File>; readonly lib: Library; readonly input?: Input; colours: Map<number, Paint>; private shapes = new Map<File, Shape[]>(); missing = new Map<string, number>(); rough = false; private tried = new Map<string, Promise<File | undefined>>();
  constructor(files: Map<string, File>, lib: Library, conf: string[], input?: Input) { this.files = files; this.lib = lib; this.input = input; this.colours = paints(lib.conf); for (const [k, v] of paints(conf.join('\n'))) this.colours.set(k, v); }
  /** Files inside the model first, then the shelf. "8/" are the plainer round shapes, for models of thousands of parts. */
  get(n: string): File | undefined { const own = this.files.get(n) ?? this.files.get(n.replace(/^(parts|p)\//, '')); if (own) return own; const base = n.replace(/^48\//, ''); return (this.rough ? this.lib.get(`8/${base.replace(/^8\//, '')}`) : undefined) ?? this.lib.get(base) ?? this.lib.get(base.replace(/^(\d+)[a-z]\.dat$/, '$1.dat')) ?? this.lib.get(base.replace(/^(\d+)\.dat$/, '$1a.dat')) ?? this.lib.get(base.replace(/^(\d+)\.dat$/, '$1b.dat')) ?? this.lib.get(base.replace(/^(\d+[a-z]?)p\w+\.dat$/, '$1.dat')); }
  /** Parts of the owner's own, saved next to the model. */
  async nearby(f: File, d = 0): Promise<void> { if (!this.input || d > 20) return; for (const r of f.recs) if (r.k === 1 && !this.get(r.n) && this.tried.size < 200) { let p = this.tried.get(r.n); if (!p) this.tried.set(r.n, p = this.input.sibling(r.n.split('/').pop()!).then(b => { if (!b) return; const q = parse(decodeText(b), r.n); for (const [k, v] of q.files) if (!this.files.has(k)) this.files.set(k, v); return q.main; }).catch(() => undefined)); const g = await p; if (g) await this.nearby(g, d + 1); } }
  place(f: File, m: M, c: number, out: Placed[], d = 0) {
    if (d > 60 || out.length > 60000) return; const loose = f.recs.filter(r => r.k !== 1); if (loose.length) out.push({ file: { name: f.name, recs: loose, part: true }, m, c });
    for (const r of f.recs) { if (r.k !== 1) continue; const g = this.get(r.n); if (!g) { this.missing.set(r.n, (this.missing.get(r.n) ?? 0) + 1); continue; } const M2 = mul(m, r.v), col = r.c === 16 || r.c === 24 ? c : r.c; g.part || /\.dat$/.test(g.name) ? out.push({ file: g, m: M2, c: col }) : this.place(g, M2, col, out, d + 1); }
  }
  /** One part as triangles, by colour. 16 means the colour the part is given. */
  shape(f: File): Shape[] {
    const old = this.shapes.get(f); if (old) return old; const by = new Map<number, number[]>(); let total = 0;
    const walk = (g: File, m: M, c: number, turned: boolean, d: number) => {
      if (d > 40) return; for (const r of g.recs) {
        const col = r.c === 16 || r.c === 24 ? c : r.c; if (r.k === 1) { const h = this.get(r.n); if (h) walk(h, mul(m, r.v), col, turned !== r.flip !== (det(r.v) < 0), d + 1); continue; }
        let a = by.get(col); if (!a) by.set(col, a = []); if ((total += r.k) > 2e6) throw new Error('This model is too large to draw.'); const q: number[][] = []; for (let i = 0; i < r.k; i++) { const x = r.v[i * 3], y = r.v[i * 3 + 1], z = r.v[i * 3 + 2]; q.push([m[0] + m[3] * x + m[4] * y + m[5] * z, m[1] + m[6] * x + m[7] * y + m[8] * z, m[2] + m[9] * x + m[10] * y + m[11] * z]); }
        if (turned) q.reverse(); a.push(...q[0], ...q[1], ...q[2]); if (r.k === 4) a.push(...q[0], ...q[2], ...q[3]);
      }
    };
    walk(f, ONE, 16, false, 0); const out = [...by].filter(([, a]) => a.length).map(([c, a]) => { const pos = Float32Array.from(a); return { c, pos, nor: normals(pos) }; }); this.shapes.set(f, out); return out;
  }
  paint(c: number): Paint { const p = this.colours.get(c); if (p) return p; if (c >= 0x2000000) return { rgb: c & 0xffffff, alpha: c >= 0x3000000 ? .5 : 1, metal: 0, rough: .32, edge: 0 }; return { rgb: 0xa0a5a9, alpha: 1, metal: 0, rough: .32, edge: 0 }; }
  draw(list: Placed[]): Mesh[] {
    this.rough = list.length > 1200; const out: Mesh[] = [], glass = new Map<string, { p: Paint; pos: number[]; nor: number[] }>(); let total = 0;
    for (const { file, m, c } of list) for (const s of this.shape(file)) {
      const p = this.paint(s.c === 16 ? c : s.c), color: [number, number, number] = [(p.rgb >> 16) / 255, (p.rgb >> 8 & 255) / 255, (p.rgb & 255) / 255]; if ((total += s.pos.length) > 2.4e8) throw new Error('This model is too large to draw.');
      // y points down in LDraw and the front looks along -z
      const T = [m[3], -m[6], -m[9], 0, m[4], -m[7], -m[10], 0, m[5], -m[8], -m[11], 0, m[0], -m[1], -m[2], 1]; if (p.alpha >= .99) { out.push({ positions: s.pos, normals: s.nor, color, metal: p.metal, rough: p.rough, matrix: T }); continue; }
      const k = `${p.rgb},${p.alpha}`; let g = glass.get(k); if (!g) glass.set(k, g = { p, pos: [], nor: [] }); for (let i = 0; i < s.pos.length; i += 3) { const [x, y, z] = [s.pos[i], s.pos[i + 1], s.pos[i + 2]], [a, b, e] = [s.nor[i], s.nor[i + 1], s.nor[i + 2]]; for (let r = 0; r < 3; r++) { g.pos.push(T[r] * x + T[4 + r] * y + T[8 + r] * z + T[12 + r]); g.nor.push(T[r] * a + T[4 + r] * b + T[8 + r] * e); } }
    }
    for (const { p, pos, nor } of glass.values()) out.push({ positions: Float32Array.from(pos), normals: Float32Array.from(nor), color: [(p.rgb >> 16) / 255, (p.rgb >> 8 & 255) / 255, (p.rgb & 255) / 255], opacity: p.alpha, rough: .1 }); return out;
  }
}
const lost = (y: Yard) => { let n = 0; for (const c of y.missing.values()) n += c; return n ? `${n} ${n === 1 ? 'part' : 'parts'}: ${[...y.missing.keys()].slice(0, 3).map(k => k.replace(/\.dat$/, '')).join(', ')}${y.missing.size > 3 ? ' and others' : ''}` : undefined; };

async function model(text: string, name: string, input?: Input): Promise<Opened> {
  const { files, conf, main } = parse(text, name), y = new Yard(files, await library(), conf, input); if (![...files.values()].some(f => f.recs.length)) throw new Error('There is nothing to build in this file.'); for (const f of [...files.values()]) await y.nearby(f);
  const list: Placed[] = []; y.place(main, ONE, 16, list); if (!list.length && !y.missing.size) for (const f of files.values()) if (f.recs.length) { y.place(f, ONE, 16, list); break; } const single = main.part; if (!list.length) throw new Error('None of the parts in this model are known here.');
  const title = (main.title ?? '').replace(/^untitled.*$/i, ''); return { view: { kind: 'mesh', up: 'y', meshes: y.draw(list) }, facts: { Name: title || undefined, Bricks: single ? undefined : list.length, 'Not shown': lost(y), Parts: 'from the LDraw library, CC BY' } };
}
export const ldraw = (i: Input): Promise<Opened> => model(decodeText(i.bytes), i.name, i);

export async function studio(i: Input): Promise<Opened> {
  const z = new Zip(i.bytes), all = z.list().filter(e => /(^|\/)model2?\.ldr$/i.test(e.path)), e = all.find(q => /model2\.ldr$/i.test(q.path)) ?? all[0]; if (!e) throw new Error('not a Studio model'); const get = (p: string) => unlock(z, p);
  const o = await model(decodeText(await get(e.path)), 'model.ldr'), thumb = z.list().find(q => /(^|\/)thumbnail\.png$/i.test(q.path)); if (thumb) try { const b = await get(thumb.path), r = new Reader(b, false, 16); o.also = [{ name: 'Picture', view: { kind: 'image', w: r.u32(), h: r.u32(), blob: { type: 'image/png', data: b } } }]; } catch { /* the model is what matters */ } return o;
}

/** LEGO Digital Designer names parts by design number and measures from the middle of a corner stud, in units of 25. Only parts whose place follows from their size are drawn; the saved picture shows the rest. */
export async function lxf(i: Input): Promise<Opened> {
  let xml: string, pic: Bytes | undefined; if (i.bytes[0] === 0x50 && i.bytes[1] === 0x4b) { const z = new Zip(i.bytes), x = z.list().find(e => /\.lxfml$/i.test(e.path)), p = z.list().find(e => /\.png$/i.test(e.path)); if (!x) throw new Error('not a LEGO Digital Designer model'); xml = await z.text(x.path); if (p) pic = await z.read(p.path); } else xml = decodeText(i.bytes);
  const root = Xml.parse(xml).find('LXFML'); if (!root) throw new Error('not a LEGO Digital Designer model'); const lib = await library(), y = new Yard(new Map(), lib, []), list: Placed[] = [], rows = new Map<string, number>(); let odd = 0, all = 0; const lego = new Map<number, number>(); for (const l of LEGO.split(' ')) { const [a, b] = l.split(':'); lego.set(+a, +b); }
  for (const p of root.all('Part')) {
    const id = p.attr.designID ?? '', bones = p.of('Bone'), t = (bones[0]?.attr.transformation ?? p.attr.transformation ?? '').split(',').map(Number), mat = parseInt(p.attr.materials ?? '194'); all++; rows.set(id, (rows.get(id) ?? 0) + 1); const f = lib.get(`${id}.dat`), box = f && plain(id) ? bounds(y, f) : undefined; if (!f || !box || t.length < 12 || !t.every(Number.isFinite) || bones.length > 1) { odd++; continue; }
    const w = box[1][0] - box[0][0], d = box[1][2] - box[0][2], tall = box[1][1], own: M = [w / 2 - 10, -tall, -(d / 2 - 10), 1, 0, 0, 0, 1, 0, 0, 0, 1], R = [t[0], t[3], t[6], t[1], t[4], t[7], t[2], t[5], t[8]], s = [1, -1, -1], m: M = [t[9] * 25, -t[10] * 25, -t[11] * 25, ...R.map((v, k) => v * s[k / 3 | 0] * s[k % 3])]; list.push({ file: f, m: mul(m, own), c: lego.get(mat) ?? 71 });
  }
  if (!all) throw new Error('There is nothing to build in this file.'); const table: Opened['view'] = { kind: 'table', sheets: [{ name: 'Parts', header: true, rows: [['Part', 'Count'], ...[...rows].sort((a, b) => b[1] - a[1])] }] }, name = root.attr.name || undefined;
  const image = (): Opened['view'] => { const r = new Reader(pic!, false, 16); return { kind: 'image', w: r.u32(), h: r.u32(), blob: { type: 'image/png', data: pic! } }; }, facts = { Name: name, Parts: all, 'Not shown': odd ? `${odd} parts` : undefined }, also = [...(pic ? [{ name: 'Picture', view: image() }] : []), { name: 'Parts', view: table }];
  if (list.length && odd <= all * .1) return { view: { kind: 'mesh', up: 'y', meshes: y.draw(list) }, facts, also }; if (pic) return { view: image(), facts: { Name: name, Parts: all, Shown: 'the saved picture' }, also: [{ name: 'Parts', view: table }] }; return { view: table, facts: { Name: name, Parts: all } };
}
/** Rectangular bricks, plates and tiles look the same turned half round, so their size says where they are. */
const PLAIN = new Set('3001 3002 3003 3004 3005 3006 3007 3008 3009 3010 3622 2456 6112 2465 3245 14716 2357 3020 3021 3022 3023 3024 3026 3027 3028 3029 3030 3031 3032 3033 3034 3035 3036 3460 3623 3666 3710 3795 3832 4282 4477 2445 41539 91405 92438 11212 91988 3068 3069 3070 2431 2412 6636 63864 87079 4162 26603 1751 27507 10202 6179 87580 3062 4073 98138 6141'.split(' ')), plain = (id: string) => PLAIN.has(id) && id !== '2357';
const bounds = (y: Yard, f: File) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const s of y.shape(f)) for (let i = 0; i < s.pos.length; i++) { const v = s.pos[i], k = i % 3; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; } return [lo, hi]; };
/** LEGO's own colour numbers and LDraw's. */
const LEGO = '1:15 5:19 18:92 21:4 23:1 24:14 25:6 26:0 28:2 37:10 38:484 40:47 41:36 42:43 43:33 44:46 45:9 47:38 48:34 49:42 102:73 106:25 107:3 111:40 113:45 119:27 124:26 126:52 131:135 135:379 138:28 140:272 141:288 143:41 151:378 154:320 182:57 191:191 192:70 194:71 199:72 208:151 212:212 221:5 222:29 226:226 268:85 283:78 297:297 308:308 311:35 312:84 315:179 316:87 321:321 322:322 323:323 324:30 325:31 326:326 330:330';
