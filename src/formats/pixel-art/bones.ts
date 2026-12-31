import { Xml, decodeText } from '../../core/bytes.ts';
import type { Input, Opened } from '../../core/types.ts';
import { mime, picture } from './png.ts';
import { type Pix } from './raster.ts';
import { RAD, half, inv, mul, perform, place, type Bone, type Clip, type Draw, type M } from './rig.ts';
import { cutOut, sheets, type Atlas, type Sprite } from './sheet.ts';

type J = Record<string, any>;
const num = (v: unknown, or = 0) => typeof v === 'number' && Number.isFinite(v) ? v : or, list = (v: unknown): J[] => Array.isArray(v) ? v as J[] : [];
export const corners = (m: M, x: number, y: number, w: number, h: number, up = false) => (up ? [[x, y + h], [x + w, y + h], [x + w, y], [x, y]] : [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]).flatMap(([p, q]) => [m[0] * p + m[2] * q + m[4], m[1] * p + m[3] * q + m[5]]);
/** Where a curve through 0,0 and 1,1 stands at p. Handles come as x, y pairs. */
export function ease(c: ArrayLike<number>, p: number): number {
  if (p <= 0) return 0; if (p >= 1) return 1; let i = 0; while (i + 6 <= c.length && c[i + 4] < p) i += 6; const ax = i ? c[i - 2] : 0, ay = i ? c[i - 1] : 0, last = i + 4 >= c.length, dx = last ? 1 : c[i + 4], dy = last ? 1 : c[i + 5]; let lo = 0, hi = 1;
  const at = (a: number, b: number, q: number, d: number, t: number) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * q + t * t * t * d; }; for (let k = 0; k < 24; k++) { const t = (lo + hi) / 2; if (at(ax, c[i], c[i + 2], dx, t) < p) lo = t; else hi = t; } return at(ay, c[i + 1], c[i + 3], dy, lo);
}

/* DragonBones. Time is counted in frames, y points down. */
interface Key { at: number; len: number; f: J }
const keys = (fs: unknown): Key[] => { let at = 0; return list(fs).map(f => { const len = Math.max(0, num(f.duration, 1)), k = { at, len, f }; at += len; return k; }); };
function between(ks: Key[], t: number): [J, J, number] | null {
  if (!ks.length) return null; let i = ks.length - 1; while (i > 0 && ks[i].at > t) i--; const a = ks[i], b = ks[i + 1]; if (!b || !a.len) return [a.f, a.f, 0]; const p = Math.max(0, Math.min(1, (t - a.at) / a.len)), e = a.f.tweenEasing;
  if (Array.isArray(a.f.curve) && a.f.curve.length >= 4) return [a.f, b.f, ease(a.f.curve, p)]; if (typeof e !== 'number' || e === 10) return [a.f, a.f, 0]; if (!e) return [a.f, b.f, p]; const v = e > 1 ? .5 - .5 * Math.cos(p * Math.PI) : e > 0 ? 1 - (1 - p) ** 2 : p * p; return [a.f, b.f, (v - p) * Math.abs(e > 1 ? e - 1 : e) + p];
}
const mixed = (r: [J, J, number] | null, k: string, or: number, sub?: string) => { if (!r) return or; const a = num((sub ? r[0][sub] : r[0])?.[k], or), b = num((sub ? r[1][sub] : r[1])?.[k], or); return a + (b - a) * r[2]; };
const spun = (r: [J, J, number] | null, k: string, sub?: string) => { if (!r) return 0; const a = num((sub ? r[0][sub] : r[0])?.[k]), b = num((sub ? r[1][sub] : r[1])?.[k]), c = num(r[0].clockwise ?? r[0].tweenRotate); return a + (c ? b - a + 360 * (c > 0 ? (b < a ? c : c - 1) : (b > a ? c : c + 1)) : half(b - a)) * r[2]; };
type Art = (name: string) => Pix | undefined;

class Doll {
  bones: J[]; slots: J[]; skin = new Map<string, J[]>(); index = new Map<string, number>(); rest: M[]; rate: number; tracks = new Map<J, { bone: Map<string, Record<string, Key[]>>; slot: Map<string, Record<string, Key[]>>; ffd: Map<string, Key[]>; z: Key[] }>();
  a: J; art: Art; others: Map<string, Doll>;
  constructor(a: J, art: Art, others: Map<string, Doll>, rate: number) {
    this.a = a; this.art = art; this.others = others; this.rate = num(a.frameRate, rate) || 24; const raw = list(a.bone), put = new Set<string>(), out: J[] = []; for (let round = 0; out.length < raw.length && round < raw.length; round++) for (const b of raw) if (!put.has(b.name) && (!b.parent || put.has(b.parent) || !raw.some(o => o.name === b.parent))) { put.add(b.name); out.push(b); }
    this.bones = out; out.forEach((b, i) => this.index.set(b.name, i)); this.slots = list(a.slot).slice().sort((p, q) => num(p.z) - num(q.z)); for (const s of list(a.skin).slice(0, 1)) for (const l of list(s.slot)) this.skin.set(l.name, list(l.display)); this.rest = this.pose(null, 0);
  }
  track(an: J) {
    let t = this.tracks.get(an); if (t) return t; const pick = (l: unknown) => new Map(list(l).map(b => [String(b.name), Object.fromEntries(Object.entries(b).filter(([k]) => /frame$/i.test(k)).map(([k, v]) => [k, keys(v)]))]));
    t = { bone: pick(an.bone), slot: pick(an.slot), ffd: new Map(list(an.ffd).map(f => [`${f.slot}/${f.name}`, keys(f.frame)])), z: keys(an.zOrder?.frame) }; this.tracks.set(an, t); return t;
  }
  pose(an: J | null, t: number): M[] {
    const tr = an && this.track(an), world: M[] = [], turn: number[] = [];
    this.bones.forEach((b, i) => {
      const q = b.transform ?? {}, k = tr?.bone.get(b.name), old = k?.frame ? between(k.frame, t) : null, mv = k?.translateFrame ? between(k.translateFrame, t) : null, ro = k?.rotateFrame ? between(k.rotateFrame, t) : null, sc = k?.scaleFrame ? between(k.scaleFrame, t) : null;
      const x = num(q.x) + mixed(mv, 'x', 0) + mixed(old, 'x', 0, 'transform'), y = num(q.y) + mixed(mv, 'y', 0) + mixed(old, 'y', 0, 'transform'), r = num(q.skY) + spun(ro, 'rotate') + spun(old, 'skY', 'transform'), l = num(q.skX) - num(q.skY) + mixed(ro, 'skew', 0) + (old ? spun(old, 'skX', 'transform') - spun(old, 'skY', 'transform') : 0), sx = num(q.scX, 1) * mixed(sc, 'x', 1) * mixed(old, 'scX', 1, 'transform'), sy = num(q.scY, 1) * mixed(sc, 'y', 1) * mixed(old, 'scY', 1, 'transform');
      const p = b.parent ? this.index.get(b.parent) : undefined; if (p === undefined || p >= i) { world[i] = place(x, y, r, sx, sy, l); turn[i] = r; return; }
      const P = world[p], flip = P[0] * P[3] - P[1] * P[2] < 0; let m = mul(P, place(x, y, r, sx, sy, l)); turn[i] = turn[p] + r;
      if (b.inheritScale === false || b.inheritRotation === false) { const up = Math.atan2(P[1], P[0]) / RAD, g = b.inheritRotation === false ? r : up + (flip ? -r : r), at = m; m = place(at[4], at[5], g, sx, sy, l); if (flip && b.inheritReflection !== false) { m[2] = -m[2]; m[3] = -m[3]; } }
      if (b.inheritTranslation === false) { m[4] = x; m[5] = y; } world[i] = m;
    });
    for (const k of list(this.a.ik)) this.reach(world, k); return world;
  }
  /** Turns one or two bones so that the tip meets its target. */
  reach(world: M[], k: J) {
    const i = this.index.get(k.bone), g = this.index.get(k.target), w = num(k.weight, 1); if (i === undefined || g === undefined || !w) return; const T = world[g], b = this.bones[i], up = k.chain ? this.index.get(b.parent) : undefined, before = world.slice();
    const swing = (j: number, by: number) => { const m = world[j], c = Math.cos(by), s = Math.sin(by); world[j] = [c * m[0] - s * m[1], s * m[0] + c * m[1], c * m[2] - s * m[3], s * m[2] + c * m[3], m[4], m[5]]; }, to = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)) * w;
    if (up === undefined) swing(i, to(Math.atan2(T[5] - world[i][5], T[4] - world[i][4]) - Math.atan2(world[i][1], world[i][0])));
    else {
      const A = world[up], B = world[i], l1 = Math.hypot(B[4] - A[4], B[5] - A[5]), l2 = num(b.length) * Math.hypot(B[0], B[1]), d = Math.hypot(T[4] - A[4], T[5] - A[5]), aim = Math.atan2(T[5] - A[5], T[4] - A[4]); if (!l1 || !l2) return;
      const bend = d >= l1 + l2 || d <= Math.abs(l1 - l2) ? 0 : Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)))), a = aim + (k.bendPositive === false ? bend : -bend); const local = mul(inv(A), B); swing(up, to(a - Math.atan2(B[5] - A[5], B[4] - A[4]))); const N = mul(world[up], local); world[i] = N; swing(i, to(Math.atan2(T[5] - N[5], T[4] - N[4]) - Math.atan2(N[1], N[0])));
    }
    // What hangs on the bones that moved follows them.
    const moved = new Set([i, ...(up === undefined ? [] : [up])]); this.bones.forEach((c, j) => { if (moved.has(j)) return; const p = this.index.get(c.parent); if (p !== undefined && moved.has(p)) { world[j] = mul(world[p], mul(inv(before[p]), before[j])); moved.add(j); } });
  }
  draw(an: J | null, t: number, base: M | null, tint: Draw['tint'], depth = 0): Draw[] {
    const world = an ? this.pose(an, t) : this.rest, tr = an && this.track(an), out: Draw[] = []; let order = this.slots.map((_, i) => i); const z = tr && between(tr.z, t); if (z && Array.isArray(z[0].zOrder) && z[0].zOrder.length) order = shuffled(order.length, z[0].zOrder);
    for (const o of order) {
      const s = this.slots[o], b = this.index.get(s.parent); if (b === undefined) continue; const k = tr?.slot.get(s.name), show = k?.displayFrame ? between(k.displayFrame, t) : null, old = k?.frame ? between(k.frame, t) : null, which = show ? num(show[0].value) : old ? num(old[0].displayIndex) : num(s.displayIndex), d = this.skin.get(s.name)?.[which]; if (!d || which < 0) continue;
      const cf = k?.colorFrame ? between(k.colorFrame, t) : null, c = cf ? (n: string) => mixed(cf, n, 100, 'value') : old && (old[0].color || old[1].color) ? (n: string) => mixed(old, n, 100, 'color') : (n: string) => num(s.color?.[n], 100), col: NonNullable<Draw['tint']> = [c('rM') / 100, c('gM') / 100, c('bM') / 100, c('aM') / 100]; if (tint) for (let i = 0; i < 4; i++) col[i] *= tint[i];
      const q = d.transform ?? {}, B = base ? mul(base, world[b]) : world[b], m = mul(B, place(num(q.x), num(q.y), num(q.skY), num(q.scX, 1), num(q.scY, 1), num(q.skX) - num(q.skY)));
      if (d.type === 'armature') { const kid = this.others.get(d.path ?? d.name); if (kid && kid !== this && depth < 4) { const first = list(kid.a.animation).find(x => x.name === list(kid.a.defaultActions)[0]?.gotoAndPlay) ?? list(kid.a.animation)[0], len = num(first?.duration, 1) / kid.rate, now = first ? (t / this.rate % Math.max(len, .001)) * kid.rate : 0; out.push(...kid.draw(first ?? null, now, m, col, depth + 1)); } continue; }
      const mix = /^add/i.test(s.blendMode ?? '') ? 'add' : /^(multiply|screen)$/i.test(s.blendMode ?? '') ? s.blendMode.toLowerCase() : undefined;
      if (d.type === 'mesh') {
        const from = d.share ? [...this.skin.values()].flat().find(x => x.type === 'mesh' && x.name === d.share) ?? d : d, tex = this.art(d.path ?? d.name), v: number[] = from.vertices, uv: number[] = from.uvs; if (!tex || !Array.isArray(v) || !Array.isArray(uv)) continue; const fr = tr?.ffd.get(`${s.name}/${d.name}`), f = fr ? between(fr, t) : null, w = f ? v.map((n, i) => { const g = (h: J) => num(list(h.vertices)[i - num(h.offset)] as never), a = g(f[0]); return n + a + (g(f[1]) - a) * f[2]; }) : v, xy: number[] = [];
        if (Array.isArray(from.weights)) {
          const W: number[] = from.weights, S = (from.slotPose ?? [1, 0, 0, 1, 0, 0]) as M, bind = new Map<number, M>(), names = list(this.a.bone); for (let i = 0; i + 6 < (from.bonePose?.length ?? 0); i += 7) bind.set(from.bonePose[i], inv(from.bonePose.slice(i + 1, i + 7) as M));
          for (let i = 0, p = 0; i < w.length; i += 2) { const x = S[0] * w[i] + S[2] * w[i + 1] + S[4], y = S[1] * w[i] + S[3] * w[i + 1] + S[5]; let X = 0, Y = 0; for (let n = W[p++] ?? 0; n > 0 && p < W.length; n--) { const id = W[p++], g = W[p++], I = bind.get(id), j = this.index.get(names[id]?.name); if (!I || j === undefined) continue; const N = mul(world[j], I); X += g * (N[0] * x + N[2] * y + N[4]); Y += g * (N[1] * x + N[3] * y + N[5]); } xy.push(...(base ? [base[0] * X + base[2] * Y + base[4], base[1] * X + base[3] * Y + base[5]] : [X, Y])); }
        } else for (let i = 0; i < w.length; i += 2) xy.push(m[0] * w[i] + m[2] * w[i + 1] + m[4], m[1] * w[i] + m[3] * w[i + 1] + m[5]);
        out.push({ tex, xy, uv, tri: from.triangles, tint: col, mix }); continue;
      }
      if (d.type && d.type !== 'image') continue; const tex = this.art(d.path ?? d.name); if (tex) out.push({ tex, xy: corners(m, -num(d.pivot?.x, .5) * tex.w, -num(d.pivot?.y, .5) * tex.h, tex.w, tex.h), tint: col, mix });
    }
    return out;
  }
}
/** Pairs of place and shift: those move, the rest keep their order. */
export function shuffled(n: number, moves: number[]): number[] {
  const out: number[] = new Array(n).fill(-1), gone = new Set<number>(); for (let i = 0; i + 1 < moves.length; i += 2) { const to = moves[i] + moves[i + 1]; if (moves[i] >= 0 && moves[i] < n && to >= 0 && to < n) { out[to] = moves[i]; gone.add(moves[i]); } }
  let k = 0; for (let i = 0; i < n; i++) if (out[i] < 0) { while (gone.has(k)) k++; out[i] = k++; } return out;
}
export const dragonSheet = (t: J): Atlas => ({ images: [String(t.imagePath ?? '')], sizes: [num(t.width) ? [t.width, t.height] : null], sprites: list(t.SubTexture).map(s => ({ name: String(s.name), x: num(s.x), y: num(s.y), w: num(s.width), h: num(s.height), turned: s.rotated ? 1 : 0, ox: -num(s.frameX), oy: -num(s.frameY), fw: num(s.frameWidth, num(s.width)), fh: num(s.frameHeight, num(s.height)), page: 0 }) as Sprite) });
export async function dragon(input: Input): Promise<Opened> {
  const d = JSON.parse(decodeText(input.bytes)) as J, arms = list(d.armature); if (!arms.length) throw new Error('no figure'); const base = input.name.replace(/\.[^.]*$/, ''), stem = base.replace(/_ske$/, ''), beside = async (n: string) => input.sibling(n).catch(() => null), tex = await beside(`${stem}_tex.json`) ?? await beside(`x-${stem}_tex.json`) ?? await beside('texture.json'), art = new Map<string, Pix>();
  if (tex) { try { const t = JSON.parse(decodeText(tex)) as J, a = dragonSheet(t), [sheet] = await sheets(a, { ...input, name: `${stem}_tex.json` }); cutOut(a, [sheet], art); } catch { /* bones only */ } }
  const others = new Map<string, Doll>(), rate = num(d.frameRate, 24); for (const a of arms) others.set(String(a.name), new Doll(a, n => art.get(n), others, rate));
  const used = new Set(arms.flatMap(a => list(a.skin).flatMap(s => list(s.slot).flatMap(l => list(l.display).filter(x => x.type === 'armature').map(x => String(x.path ?? x.name)))))), size = (o: Doll) => (used.has(o.a.name) ? 0 : 1e6) + o.bones.length * Math.min(3, list(o.a.animation).length + 1), main = [...others.values()].sort((p, q) => size(q) - size(p))[0];
  const clips: Clip[] = list(main.a.animation).map(an => ({ name: String(an.name ?? ''), secs: num(an.duration) / main.rate, at: t => main.draw(an, t * main.rate, null, undefined) })); if (!clips.length) clips.push({ name: '', secs: 0, at: () => main.draw(null, 0, null, undefined) });
  const bones: Bone[] = main.bones.map((b, i) => ({ name: String(b.name), m: main.rest[i], length: num(b.length) })); return perform({ clips, bones, up: false, art: art.size > 0, facts: { Figure: String(main.a.name), Bones: bones.length, Figures: arms.length > 1 ? arms.length : undefined, 'Pictures in it': art.size || undefined } });
}

/* Spriter. The same tree as XML or as JSON; y points up. */
const plain = (x: Xml): J => { const o: J = {}; for (const [k, v] of Object.entries(x.attr)) o[k] = v !== '' && Number.isFinite(+v) && k !== 'name' ? +v : v; for (const n of x.nodes) { const k = n.tag, v = plain(n); if (k === 'mainline' || k === 'bone' || k === 'object') o[k] = v; else (o[k] ??= []).push(v); } return o; };
export async function spriter(input: Input): Promise<Opened> {
  const t = decodeText(input.bytes), root = /^\s*</.test(t.replace(/^\ufeff/, '')) ? plain(Xml.parse(t).find('spriter_data')!) : JSON.parse(t) as J, files = new Map<string, J>(), art = new Map<string, Pix>(), jobs: Promise<void>[] = []; let left = 400;
  for (const d of list(root.folder)) for (const f of list(d.file)) { const id = `${num(+d.id)}/${num(+f.id)}`; files.set(id, f); if (typeof f.name === 'string' && (!f.type || f.type === 'image') && left-- > 0) jobs.push((async () => { const b = await input.sibling(f.name).catch(() => null); if (b && mime(b)) try { art.set(id, await picture(b)); } catch { /* left out */ } })()); }
  await Promise.all(jobs); const all = list(root.entity), who = all.find(e => list(e.animation).length) ?? all[0]; if (!who) throw new Error('nothing in it');
  const posed = (an: J, ms: number) => {
    const main = list(an.mainline?.key), len = num(an.length, 1), lines = list(an.timeline); let k = main[0]; for (const m of main) if (num(m.time) <= ms) k = m; if (!k) return { bones: [] as Bone[], draws: [] as Draw[] };
    const local = (r: J): { v: J; m: M; a: number } => {
      const line = lines.find((l, i) => num(l.id, i) === num(+r.timeline)) ?? {}, ks = list(line.key), i = Math.max(0, ks.findIndex((q, j) => num(q.id, j) === num(+r.key))), A = ks[i] ?? {}, loops = an.looping !== false && an.looping !== 'false', B = ks[i + 1] ?? (loops ? ks[0] : undefined), a = A.bone ?? A.object ?? {}, b = B?.bone ?? B?.object ?? a, t0 = num(A.time); let t1 = B ? num(B.time) : t0; if (B && t1 <= t0) t1 += len;
      let now = ms; if (now < t0) now += len; let p = t1 > t0 ? Math.max(0, Math.min(1, (now - t0) / (t1 - t0))) : 0; const c1 = num(A.c1), c2 = num(A.c2), curve = A.curve_type; if (curve === 'instant') p = 0; else if (curve === 'quadratic') p = 2 * (1 - p) * p * c1 + p * p; else if (curve === 'cubic') p = 3 * (1 - p) ** 2 * p * c1 + 3 * (1 - p) * p * p * c2 + p ** 3;
      const spin = num(A.spin, 1), mixv = (n: string, or: number) => { const v = num(a[n], or); return v + (num(b[n], or) - v) * p; }, a0 = num(a.angle); let a1 = num(b.angle); if (spin > 0 && a1 < a0) a1 += 360; if (spin < 0 && a1 > a0) a1 -= 360; if (!spin) a1 = a0; return { v: a, m: [mixv('x', 0), mixv('y', 0), a0 + (a1 - a0) * p, mixv('scale_x', 1), mixv('scale_y', 1), 0] as M, a: mixv('a', 1) };
    };
    // Sizes multiply down the chain and never shear, so every step keeps angle and size apart.
    const under = (p: M | undefined, c: M): M => { if (!p) return c; const s = Math.sign(p[3] * p[4]) || 1, x = c[0] * p[3], y = c[1] * p[4], co = Math.cos(p[2] * RAD), si = Math.sin(p[2] * RAD); return [p[0] + x * co - y * si, p[1] + x * si + y * co, p[2] + s * c[2], p[3] * c[3], p[4] * c[4], 0]; }, refs = list(k.bone_ref), at = new Map<number, { m: M; a: number }>(), bones: Bone[] = [];
    refs.forEach((r, i) => { const l = local(r), p = r.parent === undefined ? undefined : at.get(num(+r.parent)), m = under(p?.m, l.m), name = String(lines.find((q, j) => num(q.id, j) === num(+r.timeline))?.name ?? ''); at.set(num(r.id, i), { m, a: l.a * (p?.a ?? 1) }); bones.push({ name, m: place(m[0], m[1], m[2], m[3], m[4]), length: num(list(who.obj_info).find(o => o.name === name)?.w, 100) }); });
    const draws = list(k.object_ref).slice().sort((p, q) => num(+p.z_index) - num(+q.z_index)).flatMap((r): Draw[] => { const l = local(r), id = `${num(+l.v.folder)}/${num(+l.v.file)}`, f = files.get(id), tex = art.get(id); if (!tex || l.v.file === undefined) return []; const p = r.parent === undefined ? undefined : at.get(num(+r.parent)), m = under(p?.m, l.m), px = num(l.v.pivot_x, num(f?.pivot_x)), py = num(l.v.pivot_y, num(f?.pivot_y, 1)), w = num(f?.width, tex.w) || tex.w, h = num(f?.height, tex.h) || tex.h; return [{ tex, xy: corners(place(m[0], m[1], m[2], m[3], m[4]), -px * w, -py * h, w, h, true), tint: [1, 1, 1, l.a * (p?.a ?? 1)] }]; });
    return { bones, draws };
  };
  const clips: Clip[] = list(who.animation).map(an => ({ name: String(an.name ?? ''), secs: num(an.length) / 1000, at: s => posed(an, s * 1000).draws })), first = list(who.animation)[0], bones = first ? posed(first, 0).bones : [];
  return perform({ clips, bones, up: true, art: art.size > 0, facts: { Figure: String(who.name ?? ''), Figures: all.length > 1 ? all.length : undefined, Bones: bones.length || undefined, 'Pictures in it': files.size } });
}
