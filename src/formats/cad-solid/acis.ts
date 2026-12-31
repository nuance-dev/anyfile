// ACIS models, text (SAT) and binary (SAB). Both are lists of records that point at each other by number.
import { Reader, ascii, decodeText } from '../../core/bytes.ts';
import type { Opened } from '../../core/types.ts';
import { add, across, cross, len, unit, type Body, type Curve, type Face, type Surface, type V3 } from './model.ts';
import { onCurve } from './curves.ts';
import { shown, wire } from './show.ts';

type Tok = number | string | { p: number };
interface Rec { name: string; t: Tok[]; ptr: number[]; from: number }   // ptr: the pointers after the part all records share; from: where the rest starts
interface File { recs: Map<number, Rec>; version: number; scale: number; made: string }
const damaged = () => new Error('This ACIS file is damaged.');

function text(b: Uint8Array): File {
  const s = decodeText(b); let p = 0; const line = () => { const e = s.indexOf('\n', p), l = s.slice(p, e < 0 ? s.length : e); p = e < 0 ? s.length : e + 1; return l; };
  const head = line().trim().split(/\s+/).map(Number), version = head[0]; if (!(version >= 100 && version < 5e5)) throw damaged(); let made = ''; if (version >= 200) { const l = line(), m = /^@?(\d+) /.exec(l); if (m) made = l.slice(m[0].length, m[0].length + +m[1]).trim(); } const units = version >= 200 ? line().trim().split(/\s+/).map(Number) : [1];
  const recs = new Map<number, Rec>(); let n = 0, cur: Tok[] = [], id: number | null = null, name = ''; const re = /\S+/g; re.lastIndex = p;
  for (let m; (m = re.exec(s));) {
    const w = m[0];
    if (w === '#') { if (name) { const at = id ?? n; recs.set(at, record(name, cur, version)); n = at + 1; } name = ''; id = null; cur = []; continue; }
    if (!name) { if (/^-\d+$/.test(w)) { id = -w; continue; } if (/^(End-of|Begin-of|End|Begin)/.test(w)) break; name = w; continue; }
    if (w[0] === '$') cur.push({ p: +w.slice(1) }); else if (w[0] === '@' && /^@\d+$/.test(w)) { const l = +w.slice(1); cur.push(`"${s.slice(re.lastIndex + 1, re.lastIndex + 1 + l)}`); re.lastIndex += l + 1; }
    else { const c = w.charCodeAt(0), v = c < 58 && c !== 34 ? +w : NaN; cur.push(Number.isNaN(v) ? w : v); }
  }
  return { recs, version, scale: units[0], made };
}

function binary(b: Uint8Array): File {
  const wide = /BinaryFile8/.test(ascii(b, 0, 32)), r = new Reader(b); r.seek(/^ACIS BinaryFile/.test(ascii(b, 0, 16)) ? 15 : ascii(b, 0, 16).indexOf('BinaryFile') + 11); const int = () => wide ? r.i64() : r.i32();
  const version = int(); int(); int(); int(); const str = () => { const t = r.u8(); return t === 7 ? r.str(r.u8()) : t === 8 ? r.str(r.u16()) : r.str(r.u32()); }, made = str(); str(); str(); const real = () => { if (r.u8() !== 6) throw damaged(); return r.f64(); }, scale = real(); real(); real();
  const recs = new Map<number, Rec>(); let n = 0, cur: Tok[] = [], name = '', deep = 0, part = '';
  try {
    while (r.left) {
      const t = r.u8(); switch (t) {
        case 2: cur.push(r.u8()); break; case 3: cur.push(r.i16()); break; case 4: cur.push(int()); break; case 5: cur.push(r.f32()); break; case 6: cur.push(r.f64()); break; case 7: cur.push(`"${r.str(r.u8())}`); break; case 8: cur.push(`"${r.str(r.u16())}`); break; case 9: case 18: cur.push(`"${r.str(r.u32())}`); break;
        case 10: cur.push('T'); break; case 11: cur.push('F'); break; case 12: cur.push({ p: int() }); break;
        case 13: case 14: { const w = r.str(r.u8()); if (deep || (name && !part)) cur.push(w); else if (t === 14) part += w + '-'; else { name = part + w; part = ''; } break; }
        case 15: deep++; cur.push('{'); break; case 16: deep--; cur.push('}'); break; case 17: if (name) recs.set(n++, record(name, name === 'transform' ? cur.flatMap((w): Tok[] => typeof w === 'string' && w[0] === '"' ? w.slice(1).trim().split(/\s+/).map(x => Number.isNaN(+x) ? x : +x) : [w]) : cur, version)); if (/^End-of/.test(name)) return { recs, version, scale, made }; name = part = ''; cur = []; deep = 0; break;
        case 19: case 20: cur.push(r.f64(), r.f64(), r.f64()); break; case 21: cur.push(`e${int()}`); break; case 22: cur.push(r.f64(), r.f64()); break; case 23: cur.push(r.i64()); break; default: throw damaged();
      }
    }
  } catch (e) { if (!(e instanceof RangeError) || !recs.size) throw e; }
  return { recs, version, scale, made };
}
/** All records begin with a pointer to attributes; since version 7 a history number and one more pointer follow. */
function record(name: string, t: Tok[], version: number): Rec { let i = 0; if (typeof t[0] === 'object') { i = 1; if (version >= 700) { const k = t.findIndex((x, j) => j > 0 && typeof x === 'object'); i = k > 0 && k < 4 && t.slice(1, k).every(x => typeof x === 'number') ? k + 1 : typeof t[1] === 'number' ? 2 : 1; } } const ptr: number[] = []; for (let k = i; k < t.length; k++) { const x = t[k]; if (typeof x === 'object') ptr.push(x.p); } return { name, t, ptr, from: i }; }

export async function acis(bytes: Uint8Array): Promise<Opened> {
  const bin = /BinaryFile/.test(ascii(bytes, 0, 32)), { recs, version, scale, made } = bin ? binary(bytes) : text(bytes), K = scale > 1e-6 && scale < 1e6 ? scale : 1, get = (i: number | undefined) => i !== undefined && i >= 0 ? recs.get(i) : undefined;
  if (!recs.size) throw damaged();
  const kind = (r: Rec | undefined, k: string) => !!r && (r.name === k || r.name.endsWith(`-${k}`)), reversed = (r: Rec) => { for (let i = r.from; i < r.t.length; i++) { const w = r.t[i]; if (w === 'forward' || w === 'F' || w === 'forward_v') return false; if (w === 'reversed' || w === 'T' || w === 'reverse_v') return true; if (w === '{') break; } return false; };
  const nums = (t: Tok[], at: number, n: number): number[] => { const o: number[] = []; for (let i = at; o.length < n; i++) { const v = t[i]; if (typeof v !== 'number' || !Number.isFinite(v)) throw damaged(); o.push(v); } return o; }, pt = (n: number[], i: number): V3 => [n[i] * K, n[i + 1] * K, n[i + 2] * K], dir = (n: number[], i: number): V3 => [n[i], n[i + 1], n[i + 2]];

  // Free-form shapes are written once and pointed at by number afterwards.
  const shapes = new Map<number, Tok[]>(); { let n = 0; const add1 = (t: Tok[]) => { const open: { at: number; id: number }[] = []; t.forEach((w, i) => { if (w === '{') { const ref = t[i + 1] === 'ref'; open.push({ at: i + 1, id: ref ? -1 : version >= 2400 && typeof t[i + 2] === 'number' ? t[i + 2] as number : n }); if (!ref) n++; } else if (w === '}') { const o = open.pop(); if (o && o.id >= 0) shapes.set(o.id, t.slice(o.at, i)); } }); }; for (const r of recs.values()) if (r.t.includes('{')) add1(r.t); }
  const inside = (r: Rec): Tok[] | null => { const i = r.t.indexOf('{'); if (i < 0) return null; if (r.t[i + 1] === 'ref') return shapes.get(r.t[i + 2] as number) ?? null; let d = 0; for (let j = i; j < r.t.length; j++) { if (r.t[j] === '{') d++; else if (r.t[j] === '}' && !--d) return r.t.slice(i + 1, j); } return null; };
  /** Where a spline starts, not counting those of the shapes it was made from. */
  const splines = (t: Tok[]) => { const o: number[] = []; let d = 0; t.forEach((w, i) => { if (w === '{') d++; else if (w === '}') d--; else if (!d && (w === 'nubs' || w === 'nurbs' || w === '"nubs' || w === '"nurbs')) o.push(i); }); return o; };
  const knots = (t: Tok[], at: number, n: number, deg: number) => { if (!(n > 1 && n < 1e5)) throw damaged(); const v = nums(t, at, n * 2), k: number[] = []; for (let i = 0; i < n; i++) { const m = v[i * 2 + 1]; if (!(m > 0 && m <= deg + 1)) throw damaged(); for (let j = 0; j < m; j++) k.push(v[i * 2]); } if (v[1] <= deg) { k.unshift(k[0]); } if (v[n * 2 - 1] <= deg) k.push(k[k.length - 1]); return k; };
  const curve3 = (t: Tok[]): Curve | null => { for (const i of splines(t)) { const deg = t[i + 1], n = t[i + 3]; if (typeof deg !== 'number' || typeof t[i + 2] !== 'string' || typeof n !== 'number') continue; const rational = String(t[i]).endsWith('nurbs'), k = knots(t, i + 4, n, deg), c = k.length - deg - 1, w = rational ? 4 : 3; if (c < 2 || c > 1e6) throw damaged(); const v = nums(t, i + 4 + n * 2, c * w), poles: V3[] = [], ws: number[] = []; for (let j = 0; j < c; j++) { poles.push(pt(v, j * w)); if (rational) ws.push(v[j * w + 3]); } return { t: 'spline', deg, poles, w: rational ? ws : undefined, knots: k }; } return null; };
  const net = (t: Tok[]): Surface | null => { for (const i of splines(t)) { const du = t[i + 1], dv = t[i + 2]; if (typeof du !== 'number' || typeof dv !== 'number') continue; let j = i + 3; while (typeof t[j] === 'string') j++; const rational = String(t[i]).endsWith('nurbs'), a = t[j], b = t[j + 1]; if (typeof a !== 'number' || typeof b !== 'number') continue; const ku = knots(t, j + 2, a, du), kv = knots(t, j + 2 + a * 2, b, dv), nu = ku.length - du - 1, nv = kv.length - dv - 1, w = rational ? 4 : 3; if (nu < 2 || nv < 2 || nu * nv > 4e6) throw damaged(); const v = nums(t, j + 2 + a * 2 + b * 2, nu * nv * w), poles: V3[] = new Array(nu * nv), ws: number[] = new Array(nu * nv); for (let y = 0, q = 0; y < nv; y++) for (let x = 0; x < nu; x++, q += w) { poles[x * nv + y] = pt(v, q); ws[x * nv + y] = rational ? v[q + 3] : 1; } return { t: 'net', du, dv, nu, nv, poles, w: rational ? ws : undefined, ku, kv }; } return null; };

  const curves = new Map<number, { c: Curve; back: boolean } | null>(), surfaces = new Map<number, { s: Surface; back: boolean } | null>();
  const curve = (i: number) => {
    let o = curves.get(i); if (o !== undefined) return o; const r = get(i); o = null; if (r) {
      if (r.name.startsWith('straight')) { const n = nums(r.t, r.from, 6); o = { c: { t: 'line', o: pt(n, 0), d: unit(dir(n, 3)) }, back: false }; }
      else if (r.name.startsWith('ellipse')) { const n = nums(r.t, r.from, 10), x = dir(n, 6), a = len(x) * K, at = { o: pt(n, 0), z: unit(dir(n, 3)), x: unit(x) }, q = Math.abs(n[9]); o = { c: Math.abs(q - 1) < 1e-9 ? { t: 'circle', at, r: a } : q <= 1 ? { t: 'ellipse', at, a, b: a * q } : { t: 'ellipse', at: { ...at, x: cross(at.z, at.x) }, a: a * q, b: a }, back: false }; }
      else if (r.name.startsWith('intcurve')) { const t = inside(r), c = t && curve3(t); if (c) o = { c, back: reversed(r) }; }
    } curves.set(i, o); return o;
  };
  const surface = (i: number) => {
    let o = surfaces.get(i); if (o !== undefined) return o; const r = get(i); o = null; if (r) {
      if (r.name.startsWith('plane')) { const n = nums(r.t, r.from, 6), z = unit(dir(n, 3)); o = { s: { t: 'plane', at: { o: pt(n, 0), z, x: across(z) } }, back: false }; }
      else if (r.name.startsWith('cone')) { const n = nums(r.t, r.from, 10); let j = r.from + 10; const range = () => { const w = r.t[j]; if (w === 'I' || w === 'F' || w === 'T') j++; if (w === (bin ? 'T' : 'F') && typeof r.t[j] === 'number') j++; }; range(); range(); const [sin, cos] = nums(r.t, j, 2), x = dir(n, 6), a = len(x) * K, at = { o: pt(n, 0), z: unit(dir(n, 3)), x: unit(x) }, back = cos < 0, slope = Math.atan(sin / cos);
        if (Math.abs(n[9] - 1) > 1e-9) { const e: Curve = { t: 'ellipse', at: n[9] <= 1 ? at : { ...at, x: cross(at.z, at.x) }, a: n[9] <= 1 ? a : a * n[9], b: n[9] <= 1 ? a * n[9] : a }; o = { s: Math.abs(sin) < 1e-12 ? { t: 'swept', curve: e, d: at.z } : oval(at, a, a * n[9], slope), back }; }
        else o = { s: Math.abs(sin) < 1e-12 ? { t: 'cylinder', at, r: a } : { t: 'cone', at, r: a, angle: slope }, back }; }
      else if (r.name.startsWith('sphere')) { const n = nums(r.t, r.from, 4); let z: V3 = [0, 0, 1], x: V3 = [1, 0, 0]; if (typeof r.t[r.from + 9] === 'number') { const m = nums(r.t, r.from + 4, 6); x = unit(dir(m, 0)); z = unit(dir(m, 3)); } o = { s: { t: 'sphere', at: { o: pt(n, 0), z, x }, r: Math.abs(n[3]) * K }, back: n[3] < 0 }; }
      else if (r.name.startsWith('torus')) { const n = nums(r.t, r.from, 8), z = unit(dir(n, 3)); o = { s: { t: 'torus', at: { o: pt(n, 0), z, x: across(z) }, R: Math.abs(n[6]) * K, r: Math.abs(n[7]) * K }, back: n[7] < 0 }; }
      else if (r.name.startsWith('spline')) { const t = inside(r), s = t && net(t); if (s) o = { s, back: reversed(r) }; }
    } surfaces.set(i, o); return o;
  };

  const paint = new Map<number, V3>(); for (const r of recs.values()) if (r.name.startsWith('rgb_color')) { const c = r.t.slice(-3) as number[], to = r.ptr[r.ptr.length - 1]; if (to >= 0 && c.every(x => typeof x === 'number' && x >= 0 && x <= 1)) paint.set(to, c as V3); } else if (r.name.startsWith('truecolor')) { const v = r.t[r.t.length - 1], to = r.ptr[r.ptr.length - 1]; if (to >= 0 && typeof v === 'number') paint.set(to, [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255]); }
  const up = (r: Rec | undefined, k: string, depth = 0): number => { if (!r || depth > 6) return -1; for (const p of r.ptr) if (kind(get(p), k)) return p; return -1; };
  const bodies = new Map<number, Body>(), bodyOf = (face: Rec): number => { const shell = get(up(face, 'shell')) ?? get(up(get(up(face, 'subshell')), 'shell')), lump = get(up(shell, 'lump')); return up(lump, 'body'); };
  const body = (i: number) => { let b = bodies.get(i); if (!b) { bodies.set(i, b = { vertices: [], edges: [], faces: [], color: paint.get(i) }); const lump = up(get(i), 'lump'); b.color ??= paint.get(lump); const tr = get(up(get(i), 'transform')); if (tr) { const n = nums(tr.t, tr.from, 13), s = n[12] || 1; b.matrix = [n[0] * s, n[1] * s, n[2] * s, 0, n[3] * s, n[4] * s, n[5] * s, 0, n[6] * s, n[7] * s, n[8] * s, 0, n[9] * K, n[10] * K, n[11] * K, 1]; } } return b; };
  const verts = new Map<string, number>(), edges = new Map<string, number>(); let missed = 0;
  const vertex = (i: number, b: Body, bi: number) => { const k = `${bi} ${i}`; let v = verts.get(k); if (v === undefined) { const p = get(up(get(i), 'point')); if (!p) return -1; v = b.vertices.push(pt(nums(p.t, p.from, 3), 0)) - 1; verts.set(k, v); } return v; };
  const edge = (i: number, b: Body, bi: number): number => { const k = `${bi} ${i}`, old = edges.get(k); if (old !== undefined) return old; edges.set(k, -1); const r = get(i); if (!r) return -1; const ends = r.ptr.filter(p => kind(get(p), 'vertex')), ci = r.ptr.find(p => kind(get(p), 'curve')); if (ci === undefined) return -1; const c = curve(ci); if (!c) return -1; let a = ends.length ? vertex(ends[0], b, bi) : -1, z = ends.length > 1 ? vertex(ends[1], b, bi) : a; if (a < 0 || z < 0) a = z = b.vertices.push(onCurve(c.c, 0)) - 1; const n = b.edges.push({ curve: c.c, a, b: z, same: reversed(r) === c.back }) - 1; edges.set(k, n); return n; };
  for (const [fi, f] of recs) if (kind(f, 'face')) {
    const bi = bodyOf(f), b = body(bi), loops: Face['loops'] = []; let bad = false;
    try {
      let l = up(f, 'loop'); const own = f.ptr.find(p => kind(get(p), 'loop')); l = own ?? l;
      for (const seen = new Set<number>(); l >= 0 && !seen.has(l); ) { seen.add(l); const lr = get(l)!, first = up(lr, 'coedge'), out: Face['loops'][0] = []; let c = first; for (const seen = new Set<number>(); c >= 0; ) { const cr = get(c); if (!cr) break; if (seen.has(c)) { bad = true; break; } seen.add(c); const ei = up(cr, 'edge'), er = get(ei); if (er) { if (er.ptr.some(p => kind(get(p), 'curve'))) { const e = edge(ei, b, bi); if (e < 0) bad = true; else out.push({ edge: e, fwd: !reversed(cr) }); } } c = cr.ptr[0]; if (c === first) break; } if (out.length) loops.push(out); l = kind(get(lr.ptr[0]), 'loop') ? lr.ptr[0] : -1; }
      const si = f.ptr.find(p => kind(get(p), 'surface')), s = si === undefined ? null : surface(si); if (!s || bad) { missed++; continue; }
      b.faces.push({ surface: s.s, same: reversed(f) === s.back, loops, color: paint.get(fi) });
    } catch { missed++; }
  }
  const wires: Float32Array[] = []; if (![...recs.values()].some(r => kind(r, 'face'))) for (const [i, r] of recs) if (kind(r, 'edge')) try { const b: Body = { vertices: [], edges: [], faces: [] }, n = edge(i, b, -i - 2); if (n >= 0) wires.push(wire(b, b.edges[n])); } catch { missed++; }
  const all = [...bodies.values()].filter(b => b.faces.length), want = all.reduce((a, b) => a + b.faces.length, 0), r = await shown(all, wires), lost = missed + Math.max(0, want - r.faces);
  return { view: { kind: 'mesh', meshes: r.meshes, up: 'z' }, facts: { Bodies: all.length || undefined, Faces: r.faces || undefined, 'Made with': made && made.length < 40 ? made : undefined, 'Faces not drawn': lost || undefined } };
}

/** A cone over an ellipse, long enough for anything trimmed out of it. */
function oval(at: { o: V3; z: V3; x: V3 }, a: number, b: number, angle: number): Surface {
  const y = cross(at.z, at.x), g = Math.tan(angle), h = Math.SQRT1_2, far = 50 * Math.max(a, b), low = g > 0 ? Math.max(-far, -a / g * .999999) : -far, high = g < 0 ? Math.min(far, -a / g * .999999) : far, poles: V3[] = [], w: number[] = [];
  for (let k = 0; k < 9; k++) for (const v of [low, high]) { const s = (a + v * g) / a, c = [1, 1, 0, -1, -1, -1, 0, 1, 1][k], d = [0, 1, 1, 1, 0, -1, -1, -1, 0][k]; poles.push(add(add(add(at.o, at.z, v), at.x, a * s * c), y, b * s * d)); w.push(k & 1 ? h : 1); }
  return { t: 'net', du: 2, dv: 1, nu: 9, nv: 2, poles, w, ku: [0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4], kv: [0, 0, 1, 1] };
}
