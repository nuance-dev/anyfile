import { decodeText } from '../../core/bytes.ts';
import type { Input, Opened } from '../../core/types.ts';
import { corners, ease, shuffled } from './bones.ts';
import type { Pix } from './raster.ts';
import { RAD, half, inv, mul, perform, place, type Bone, type Clip, type Draw, type M } from './rig.ts';
import { cutOut, gdx, sheets } from './sheet.ts';

type J = Record<string, any>;
const num = (v: unknown, or = 0) => typeof v === 'number' && Number.isFinite(v) ? v : or, list = (v: unknown): J[] => Array.isArray(v) ? v as J[] : [];
const hue = (s: unknown): [number, number, number, number] => { const t = String(s ?? 'ffffffff'), n = (i: number) => { const v = parseInt(t.slice(i, i + 2), 16); return Number.isNaN(v) ? 1 : v / 255; }; return [n(0), n(2), n(4), n(6)]; };
const angle = (x: number, y: number) => Math.atan2(y, x) / RAD;
/** x, y, turn, width factor, height factor, lean of each axis. */
type Local = [number, number, number, number, number, number, number];
const own = (l: Local): M => [Math.cos((l[2] + l[5]) * RAD) * l[3], Math.sin((l[2] + l[5]) * RAD) * l[3], -Math.sin((l[2] + l[6]) * RAD) * l[4], Math.cos((l[2] + l[6]) * RAD) * l[4], l[0], l[1]];

/** What a track says at t; null before its first key. Since version 4 handles are real times and values, one pair of them per number; before, one curve from 0 to 1 served all. */
function read(ks: J[] | undefined, t: number, get: ((k: J) => number)[], v4: boolean, wrap = false): number[] | null {
  if (!ks?.length || t < num(ks[0].time)) return null; let i = ks.length - 1; while (i > 0 && num(ks[i].time) > t) i--; const a = ks[i], b = ks[i + 1], A = get.map(g => g(a)); if (!b || a.curve === 'stepped') return A;
  const t0 = num(a.time), t1 = num(b.time), p = t1 > t0 ? (t - t0) / (t1 - t0) : 0, B = get.map((g, j) => wrap ? A[j] + half(g(b) - A[j]) : g(b)), c = a.curve;
  if (v4) return A.map((v, j) => { if (!Array.isArray(c) || c.length < j * 4 + 4) return v + (B[j] - v) * p; const h = c.slice(j * 4, j * 4 + 4) as number[]; let lo = 0, hi = 1; const at = (w: number, x: number, y: number, z: number, u: number) => (1 - u) ** 3 * w + 3 * (1 - u) ** 2 * u * x + 3 * (1 - u) * u * u * y + u ** 3 * z; for (let k = 0; k < 22; k++) { const u = (lo + hi) / 2; if (at(t0, h[0], h[2], t1, u) < t) lo = u; else hi = u; } return at(v, h[1], h[3], B[j], lo); });
  const h = Array.isArray(c) ? c as number[] : typeof c === 'number' ? [c, num(a.c2, 0), num(a.c3, 1), num(a.c4, 1)] : null, q = h ? ease(h, p) : p; return A.map((v, j) => v + (B[j] - v) * q);
}
const k = (n: string, or = 0) => (o: J) => num(o[n], or);

class Doll {
  v4: boolean; bones: J[]; slots: J[]; bone = new Map<string, number>(); slot = new Map<string, number>(); parent: number[]; rules: J[]; skins: J[]; named: Map<string, J>;
  d: J; art: (n: string) => Pix | undefined;
  constructor(d: J, art: (n: string) => Pix | undefined) {
    this.d = d; this.art = art; this.v4 = parseInt(String(d.skeleton?.spine ?? '3')) >= 4; this.bones = list(d.bones); this.slots = list(d.slots); this.bones.forEach((b, i) => this.bone.set(b.name, i)); this.slots.forEach((s, i) => this.slot.set(s.name, i)); this.parent = this.bones.map((b, i) => { const p = this.bone.get(b.parent); return p === undefined || p >= i ? -1 : p; });
    const old = [...list(d.ik).map(c => ({ ...c, type: 'ik' })), ...list(d.transform).map(c => ({ ...c, type: 'transform' })), ...list(d.path).map(c => ({ ...c, type: 'path' }))] as J[]; this.rules = d.constraints ? list(d.constraints) : old.map((c, i) => ({ c, o: num(c.order, i) })).sort((a, b) => a.o - b.o).map(x => x.c);
    this.named = new Map(Array.isArray(d.skins) ? list(d.skins).map(s => [String(s.name), s.attachments ?? {}] as [string, J]) : Object.entries((d.skins ?? {}) as J)); const base = this.named.get('default') ?? {}, rest = [...this.named].filter(([n]) => n !== 'default'), pictures = (s: J) => Object.values(s).reduce((n: number, l) => n + Object.values(l as J).filter(a => /mesh|region/.test(a.type ?? 'region')).length, 0);
    const best = rest.sort((a, b) => pictures(b[1]) - pictures(a[1]))[0]?.[1]; this.skins = best && this.slots.some(s => s.attachment && !base[s.name]?.[s.attachment]) ? [best, base] : [base];
  }
  find(slot: string, name: string): J | undefined { for (const s of this.skins) { const a = s[slot]?.[name]; if (a) return a; } return undefined; }
  under(i: number, l: Local, world: M[]): M {
    const p = this.parent[i], m = own(l); if (p < 0) return m; const P = world[p], how = this.bones[i].inherit ?? this.bones[i].transform ?? 'normal', x = P[0] * l[0] + P[2] * l[1] + P[4], y = P[1] * l[0] + P[3] * l[1] + P[5]; if (how === 'normal') return mul(P, m); let o: M;
    if (how === 'onlyTranslation') o = m; else if (how === 'noRotationOrReflection') { const n = Math.hypot(P[0], P[1]) || 1e-9, h = Math.abs(P[0] * P[3] - P[1] * P[2]) / n, c = P[0] / n, s = P[1] / n; o = mul(mul([c * n, s * n, -s * h, c * h, 0, 0], [c, -s, s, c, 0, 0]), m); }
    else { const r = l[2] * RAD, ux = P[0] * Math.cos(r) + P[2] * Math.sin(r), uy = P[1] * Math.cos(r) + P[3] * Math.sin(r), n = Math.hypot(ux, uy) || 1, f = how === 'noScale' && P[0] * P[3] - P[1] * P[2] < 0 ? -1 : 1; o = mul([ux / n, uy / n, -uy / n * f, ux / n * f, 0, 0], own([0, 0, 0, l[3], l[4], l[5], l[6]])); }
    return [o[0], o[1], o[2], o[3], x, y];
  }
  /** Works the bones under these out again. */
  follow(set: Set<number>, loc: Local[], world: M[]) { for (let i = 0; i < this.bones.length; i++) if (!set.has(i) && set.has(this.parent[i])) { world[i] = this.under(i, loc[i], world); set.add(i); } }
  /** Keeps a bone where a rule put it. */
  settle(i: number, loc: Local[], world: M[]) { const p = this.parent[i], m = p < 0 ? world[i] : mul(inv(world[p]), world[i]), r = angle(m[0], m[1]); loc[i] = [m[4], m[5], r, Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]) * (m[0] * m[3] - m[1] * m[2] < 0 ? -1 : 1), 0, 0]; const up = angle(m[2], m[3]) - 90; loc[i][6] = half(up - r + (loc[i][4] < 0 ? 180 : 0)); if (loc[i][4] < 0) { /* the lean already turned it */ } }
  pose(an: J | null, t: number, held: (string | null)[]): M[] {
    const v4 = this.v4, loc = this.bones.map((b): Local => {
      const l: Local = [num(b.x), num(b.y), num(b.rotation), num(b.scaleX, 1), num(b.scaleY, 1), num(b.shearX), num(b.shearY)], a = an?.bones?.[b.name] as J | undefined; if (!a) return l; const add = (n: string, i: number, or: number, key = 'value', wrap = false) => { const r = read(a[n], t, [k(key, or)], v4, wrap); if (r) l[i] = or ? l[i] * r[0] : l[i] + r[0]; }, two = (n: string, i: number, or: number) => { const r = read(a[n], t, [k('x', or), k('y', or)], v4); if (r) for (const j of [0, 1]) l[i + j] = or ? l[i + j] * r[j] : l[i + j] + r[j]; };
      if (v4 || a.rotate?.some((q: J) => q.value !== undefined)) add('rotate', 2, 0); else add('rotate', 2, 0, 'angle', true); two('translate', 0, 0); two('scale', 3, 1); two('shear', 5, 0); add('translatex', 0, 0); add('translatey', 1, 0); add('scalex', 3, 1); add('scaley', 4, 1); add('shearx', 5, 0); add('sheary', 6, 0); return l;
    }), world: M[] = []; this.bones.forEach((_, i) => { world[i] = this.under(i, loc[i], world); });
    for (const c of this.rules) if (!c.skin) { if (c.type === 'ik') this.reach(c, an, t, loc, world); else if (c.type === 'transform') this.copy(c, an, t, loc, world); else if (c.type === 'path') this.ride(c, an, t, loc, world, held); } return world;
  }
  reach(c: J, an: J | null, t: number, loc: Local[], world: M[]) {
    const ids = list(c.bones).map(b => this.bone.get(b as never)).filter((n): n is number => n !== undefined), T = world[this.bone.get(c.target) ?? -1]; if (!ids.length || !T) return; const ks = an?.ik?.[c.name] as J[] | undefined, r = read(ks, t, [k('mix', 1)], this.v4), mix = r ? r[0] : num(c.mix, 1); if (!mix) return; let on = c; for (const q of ks ?? []) if (num(q.time) <= t) on = q; const bend = on.bendPositive === false ? -1 : 1;
    const a = ids[0], p = this.parent[a], I = p < 0 ? [1, 0, 0, 1, 0, 0] as M : inv(world[p]), l = loc[a], tx = I[0] * T[4] + I[2] * T[5] + I[4] - l[0], ty = I[1] * T[4] + I[3] * T[5] + I[5] - l[1], d = Math.hypot(tx, ty), turn = (q: Local, to: number) => { q[2] += half(to - q[5] - q[2]) * mix; };
    if (ids.length === 1) { const long = num(this.bones[a].length) * Math.abs(l[3]); if (long && (on.stretch && d > long || on.compress && d < long)) { const s = (d / long - 1) * mix + 1; l[3] *= s; if (c.uniform) l[4] *= s; } turn(l, angle(tx, ty) + (l[3] < 0 ? 180 : 0)); }
    else {
      const b = ids[1], q = loc[b], sx = Math.abs(l[3]), sy = Math.abs(l[4]), ox = q[0] * sx, oy = Math.abs(sx - sy) < 1e-4 ? q[1] * sy : 0, l1 = Math.hypot(ox, oy), l2 = num(this.bones[b].length) * Math.abs(q[3]) * sx, side = (l[3] < 0 ? -1 : 1) * (l[4] < 0 ? -1 : 1), o = Math.atan2(oy, ox); if (!l1 || !d) return;
      if (on.stretch && d > l1 + l2) { const s = (d / (l1 + l2) - 1) * mix + 1; l[3] *= s; if (c.uniform) l[4] *= s; }
      const cos = l2 ? (d * d - l1 * l1 - l2 * l2) / (2 * l1 * l2) : 1, a2 = Math.acos(Math.max(-1, Math.min(1, cos))) * bend * side, a1 = Math.atan2(ty, tx) - Math.atan2(l2 * Math.sin(a2), l1 + l2 * Math.cos(a2)); turn(l, (a1 - o) / RAD + (l[3] < 0 ? 180 : 0)); q[2] += half((a2 + o) / RAD * side + (q[3] < 0 ? 180 : 0) - q[5] - q[2]) * mix; world[a] = this.under(a, l, world);
    }
    const last = ids.slice(0, 2); for (const i of last) world[i] = this.under(i, loc[i], world); this.follow(new Set(last), loc, world);
  }
  copy(c: J, an: J | null, t: number, loc: Local[], world: M[]) {
    const g = this.bone.get(c.target ?? c.source); if (g === undefined) return; const pr = c.properties as J | undefined, has = (n: string) => !pr || !!pr[n]?.to?.[n], K = [['mixRotate', 'rotateMix', 'rotate'], ['mixX', 'translateMix', 'x'], ['mixY', 'translateMix', 'y'], ['mixScaleX', 'scaleMix', 'scaleX'], ['mixScaleY', 'scaleMix', 'scaleY'], ['mixShearY', 'shearMix', 'shearY']], get = (o: J, i: number) => num(o[K[i][0]] ?? o[K[i][1]] ?? (i === 2 ? o.mixX : i === 4 ? o.mixScaleX : undefined), 1), r = read(an?.transform?.[c.name], t, K.map((_, i) => (o: J) => get(o, i)), this.v4), mix = K.map((q, i) => has(q[2]) ? r ? r[i] : get(c, i) : 0); if (!mix.some(Boolean)) return;
    const T = world[g], at = [num(c.rotation), num(c.x), num(c.y), num(c.scaleX), num(c.scaleY), num(c.shearY)], rel = !!(c.relative ?? c.additive), S = loc[g], moved = new Set<number>();
    for (const n of list(c.bones)) {
      const i = this.bone.get(n as never); if (i === undefined) continue; const l = loc[i];
      if (c.local ?? (c.localSource && c.localTarget)) { const from = [S[2], S[0], S[1], S[3], S[4], S[6]], to = [2, 0, 1, 3, 4, 6]; to.forEach((j, q) => { if (!mix[q]) return; if (q === 3 || q === 4) l[j] = rel ? l[j] * ((from[q] - 1 + at[q]) * mix[q] + 1) : l[j] + (from[q] - l[j] + at[q]) * mix[q]; else if (rel) l[j] += (from[q] + at[q]) * mix[q]; else { const e = from[q] - l[j] + at[q]; l[j] += (q === 0 || q === 5 ? half(e) : e) * mix[q]; } }); world[i] = this.under(i, l, world); }
      else {
        const m = world[i].slice() as M, flip = T[0] * T[3] - T[1] * T[2] > 0 ? 1 : -1, ta = angle(T[0], T[1]); if (mix[0]) { const e = half(rel ? ta + at[0] * flip : ta - angle(m[0], m[1]) + at[0] * flip) * mix[0] * RAD, co = Math.cos(e), si = Math.sin(e); [m[0], m[1], m[2], m[3]] = [co * m[0] - si * m[1], si * m[0] + co * m[1], co * m[2] - si * m[3], si * m[2] + co * m[3]]; }
        if (mix[1] || mix[2]) { const x = T[0] * at[1] + T[2] * at[2] + T[4], y = T[1] * at[1] + T[3] * at[2] + T[5]; m[4] += (rel ? x : x - m[4]) * mix[1]; m[5] += (rel ? y : y - m[5]) * mix[2]; }
        for (const q of [3, 4]) if (mix[q]) { const o = (q - 3) * 2, s = Math.hypot(m[o], m[o + 1]) || 1, w = Math.hypot(T[o], T[o + 1]), f = rel ? (w - 1 + at[q]) * mix[q] + 1 : (s + (w - s + at[q]) * mix[q]) / s; m[o] *= f; m[o + 1] *= f; }
        if (mix[5]) { const by = angle(m[2], m[3]), lean = angle(T[2], T[3]) - ta, e = (by + (half(rel ? lean - 90 : lean - (by - angle(m[0], m[1]))) + at[5] * flip) * mix[5]) * RAD, s = Math.hypot(m[2], m[3]); m[2] = Math.cos(e) * s; m[3] = Math.sin(e) * s; }
        world[i] = m; this.settle(i, loc, world);
      }
      moved.add(i); this.follow(new Set([i]), loc, world);
    }
  }
  /** Threads bones along a drawn line. */
  ride(c: J, an: J | null, t: number, loc: Local[], world: M[], held: (string | null)[]) {
    const s = this.slot.get(c.target ?? c.slot), name = s === undefined ? null : held[s], path = name ? this.find(this.slots[s!].name, name) : undefined; if (s === undefined || path?.type !== 'path') return; const tr = an?.path?.[c.name] as J | undefined, one = (n: string) => read(tr?.[n], t, [o => num(o.value ?? o[n])], this.v4)?.[0] ?? num(c[n]), get = [(o: J) => num(o.mixRotate ?? o.rotateMix, 1), (o: J) => num(o.mixX ?? o.translateMix, 1), (o: J) => num(o.mixY ?? o.mixX ?? o.translateMix, 1)], mix = read(tr?.mix, t, get, this.v4) ?? get.map(g => g(c)); if (!mix.some(Boolean)) return;
    const v = this.points(path, s, world, an, t, name!), n = v.length / 2, X: number[] = [], Y: number[] = [], L: number[] = [0], put = (i: number) => [v[i * 2], v[i * 2 + 1]], from = path.closed ? 0 : 1, segs = path.closed ? n / 3 : Math.floor((n - 1) / 3) - (n % 3 === 0 ? 0 : 0); for (let g = 0; g < segs; g++) { const q = [0, 1, 2, 3].map(j => put(path.closed ? (from + 1 + g * 3 + j - 0) % n : from + g * 3 + j)); if (q.some(p => p[0] === undefined)) break; for (let e = X.length ? 1 : 0; e <= 24; e++) { const u = e / 24, w = 1 - u, x = w ** 3 * q[0][0] + 3 * w * w * u * q[1][0] + 3 * w * u * u * q[2][0] + u ** 3 * q[3][0], y = w ** 3 * q[0][1] + 3 * w * w * u * q[1][1] + 3 * w * u * u * q[2][1] + u ** 3 * q[3][1]; if (X.length) L.push(L[L.length - 1] + Math.hypot(x - X[X.length - 1], y - Y[Y.length - 1])); X.push(x); Y.push(y); } }
    const total = L[L.length - 1]; if (X.length < 2 || !total) return; const spot = (d: number): [number, number, number] => { if (path.closed) d = (d % total + total) % total; let j = 1; while (j < L.length - 1 && L[j] < d) j++; const u = (d - L[j - 1]) / (L[j] - L[j - 1] || 1), dx = X[j] - X[j - 1], dy = Y[j] - Y[j - 1]; return [X[j - 1] + dx * u, Y[j - 1] + dy * u, angle(dx, dy)]; };
    const ids = list(c.bones).map(b => this.bone.get(b as never)).filter((q): q is number => q !== undefined), space = one('spacing'), mode = c.spacingMode ?? 'length', spin = c.rotateMode ?? 'tangent', gaps = ids.map(i => { const len = num(this.bones[i].length), real = len * Math.hypot(world[i][0], world[i][1]); return mode === 'percent' ? space * total : mode === 'proportional' ? real : mode === 'fixed' ? space : (len + space) * (len ? real / len : 1); }); if (mode === 'proportional') { const sum = gaps.reduce((a, b) => a + b, 0) || 1; gaps.forEach((g, i) => { gaps[i] = g / sum * space * total; }); }
    let d = one('position') * ((c.positionMode ?? 'percent') === 'percent' ? total : 1); const off = num(c.rotation), spots = [...ids, -1].map((_, i) => { const p = spot(d); d += gaps[i] ?? 0; return p; });
    ids.forEach((i, j) => {
      const m = world[i].slice() as M, p = spots[j], q = spots[j + 1]; m[4] += (p[0] - m[4]) * mix[1]; m[5] += (p[1] - m[5]) * mix[2]; if (spin === 'chainScale' && num(this.bones[i].length)) { const len = num(this.bones[i].length) * Math.hypot(m[0], m[1]), f = (Math.hypot(q[0] - p[0], q[1] - p[1]) / (len || 1) - 1) * mix[0] + 1; m[0] *= f; m[1] *= f; }
      if (mix[0]) { const e = half((spin === 'tangent' ? p[2] : angle(q[0] - p[0], q[1] - p[1])) - angle(m[0], m[1]) + off) * mix[0] * RAD, co = Math.cos(e), si = Math.sin(e); [m[0], m[1], m[2], m[3]] = [co * m[0] - si * m[1], si * m[0] + co * m[1], co * m[2] - si * m[3], si * m[2] + co * m[3]]; } world[i] = m; this.settle(i, loc, world); this.follow(new Set([i]), loc, world);
    });
  }
  /** Corners of a shape in the world, bent by its bones and its own movement. */
  points(a: J, slot: number, world: M[], an: J | null, t: number, name: string): number[] {
    const v = list(a.vertices) as unknown as number[], count = a.uvs ? a.uvs.length : num(a.vertexCount) * 2, bend: { ks: J[] }[] = [], sn = this.slots[slot].name; for (const n of this.named.keys()) { const ks = an?.attachments?.[n]?.[sn]?.[name]?.deform ?? an?.deform?.[n]?.[sn]?.[name] ?? an?.ffd?.[n]?.[sn]?.[name]; if (ks) { bend.push({ ks }); break; } }
    let add: ((i: number) => number) | null = null; if (bend.length) { const ks = bend[0].ks, i0 = ks.reduce((b, q, i) => num(q.time) <= t ? i : b, -1); if (i0 >= 0) { const A = ks[i0], B = ks[i0 + 1], f = B ? read([{ ...A, value: 0 }, { ...B, value: 1 }], t, [k('value')], this.v4)?.[0] ?? 0 : 0, g = (q: J, i: number) => num(q.vertices?.[i - num(q.offset)]); add = i => { const x = g(A, i); return B ? x + (g(B, i) - x) * f : x; }; } }
    const out: number[] = []; if (v.length === count) { const m = world[this.bone.get(this.slots[slot].bone) ?? 0]; for (let i = 0; i + 1 < v.length; i += 2) { const x = v[i] + (add?.(i) ?? 0), y = v[i + 1] + (add?.(i + 1) ?? 0); out.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]); } return out; }
    for (let p = 0, f = 0; p < v.length && out.length < count;) { let X = 0, Y = 0; for (let n = v[p++]; n > 0 && p + 3 < v.length; n--, p += 4, f += 2) { const m = world[v[p]], x = v[p + 1] + (add?.(f) ?? 0), y = v[p + 2] + (add?.(f + 1) ?? 0), w = v[p + 3]; if (!m) continue; X += w * (m[0] * x + m[2] * y + m[4]); Y += w * (m[1] * x + m[3] * y + m[5]); } out.push(X, Y); } return out;
  }
  /** Which picture of a row of pictures shows now. */
  step(seq: J, an: J | null, slot: string, name: string, t: number): number {
    const n = Math.max(1, num(seq.count, 1)); for (const s of this.named.keys()) { const ks = list(an?.attachments?.[s]?.[slot]?.[name]?.sequence); if (!ks.length || num(ks[0].time) > t) continue; let on = ks[0], wait = 0; for (const q of ks) if (num(q.time) <= t) { on = q; wait = num(q.delay, wait); }
      const mode = String(on.mode ?? 'hold'), i = num(on.index) + (mode === 'hold' || !wait ? 0 : Math.floor((t - num(on.time)) / wait + 1e-4)), loop = ((i % n) + n) % n, two = n < 2 ? 0 : i % (n * 2 - 2), swing = two < n ? two : n * 2 - 2 - two; return mode === 'hold' || mode === 'once' ? Math.min(n - 1, i) : mode === 'loop' ? loop : mode === 'pingpong' ? swing : mode === 'onceReverse' ? Math.max(0, n - 1 - i) : mode === 'loopReverse' ? n - 1 - loop : n - 1 - swing; }
    return num(seq.setup);
  }
  held(an: J | null, t: number) { return this.slots.map((s): string | null => { let n = s.attachment ?? null; for (const q of list(an?.slots?.[s.name]?.attachment)) if (num(q.time) <= t) n = q.name ?? null; return n; }); }
  draw(an: J | null, t: number): Draw[] {
    const held = this.held(an, t), world = this.pose(an, t, held), out: Draw[] = []; let order = this.slots.map((_, i) => i), clip: number[] | undefined, until = ''; const od = list(an?.drawOrder ?? an?.draworder); let now: J | null = null; for (const q of od) if (num(q.time) <= t) now = q; if (now?.offsets) order = shuffled(order.length, list(now.offsets).flatMap(o => { const i = this.slot.get(o.slot); return i === undefined ? [] : [i, num(o.offset)]; }));
    for (const i of order) {
      const s = this.slots[i], name = held[i], end = () => { if (clip && s.name === until) clip = undefined; }, first = name ? this.find(s.name, name) : undefined; if (!first || !name) { end(); continue; } let a = first; const type = a.type ?? 'region'; if (type === 'clipping') { clip = this.points(a, i, world, an, t, name); until = a.end ?? ''; continue; }
      for (let j = 0; j < 4 && /^linkedmesh$/i.test(a.type ?? ''); j++) { const p = (a.skin ? this.named.get(a.skin) ?? {} : Object.assign({}, ...this.skins.slice().reverse()))[a.slot ?? s.name]?.[a.parent ?? a.source]; if (!p) break; a = { ...p, path: first.path ?? first.name ?? name, color: first.color }; } if (!/^(region|mesh|skinnedmesh|weightedmesh)$/.test(a.type ?? 'region')) { end(); continue; }
      const seq = a.sequence, tex = this.art(String(a.path ?? a.name ?? name) + (seq ? String(num(seq.start, 1) + this.step(seq, an, s.name, name, t)).padStart(num(seq.digits), '0') : '')), b = this.bone.get(s.bone); if (!tex || b === undefined) { end(); continue; }
      const tr = an?.slots?.[s.name] as J | undefined, c = hue(s.color), ch = [0, 1, 2, 3].map(j => (o: J) => hue(o.color)[j]), all = read(tr?.rgba ?? tr?.color, t, ch, this.v4), rgb = read(tr?.rgb, t, ch.slice(0, 3), this.v4), al = read(tr?.alpha, t, [k('value', 1)], this.v4), dual = read(tr?.rgba2 ?? tr?.twoColor, t, [0, 1, 2, 3].map(j => (o: J) => hue(o.light)[j]), this.v4), m = hue(a.color); [all, rgb, dual].forEach(l => l?.forEach((n, j) => { c[j] = n; })); if (al) c[3] = al[0];
      const tint = c.map((n, j) => Math.max(0, Math.min(1, n)) * m[j]) as [number, number, number, number], mix = s.blend === 'additive' || s.additive ? 'add' : s.blend === 'multiply' || s.blend === 'screen' ? s.blend : undefined;
      if (a.uvs) { const xy = this.points(a, i, world, an, t, name); if (Array.isArray(a.triangles) && xy.length === a.uvs.length) out.push({ tex, xy, uv: a.uvs, tri: a.triangles, tint, mix, clip }); }
      else { const w = num(a.width, tex.w), h = num(a.height, tex.h); out.push({ tex, xy: corners(mul(world[b], place(num(a.x), num(a.y), num(a.rotation), num(a.scaleX, 1), num(a.scaleY, 1))), -w / 2, -h / 2, w, h, true), tint, mix, clip }); }
      end();
    }
    return out;
  }
}
const longest = (v: unknown, deep = 0): number => Array.isArray(v) ? v.reduce((m: number, q) => Math.max(m, num((q as J)?.time)), 0) : v && typeof v === 'object' && deep < 6 ? Math.max(0, ...Object.values(v).map(q => longest(q, deep + 1))) : 0;
export async function spine(d: J, input: Input): Promise<Opened> {
  if (!list(d.bones).length) throw new Error('no bones'); const base = input.name.replace(/\.(json|skel)$/i, '').replace(/\.skel$/i, ''), short = base.replace(/-(pro|ess|ma)$/, ''), art = new Map<string, Pix>();
  for (const n of new Set([base, short, `x-${base}`, `${base}.json`, `${short}-pma`, `${base}.skel`].flatMap(s => [`${s}.atlas`, `${s}.atlas.txt`]))) { const b = await input.sibling(n).catch(() => null); if (!b) continue; try {
    const t = decodeText(b), a = gdx(t), pages = await sheets(a, { ...input, name: n }); if (!pages.some(Boolean)) continue; const dark = /^\s*pma\s*:\s*true/m.test(t); if (dark) for (const p of pages) if (p) for (let i = 0; i < p.rgba.length; i += 4) { const v = p.rgba[i + 3]; if (v && v < 255) for (let j = 0; j < 3; j++) p.rgba[i + j] = Math.min(255, p.rgba[i + j] * 255 / v); }
    cutOut(a, pages, art, s => s.order === undefined || !art.has(s.name) ? s.name : `${s.name}${s.order}`); break; } catch { /* try the next name */ } }
  const doll = new Doll(d, n => art.get(n)), clips: Clip[] = Object.entries((d.animations ?? {}) as J).map(([name, an]) => ({ name, secs: longest(an), at: t => doll.draw(an, t) })); if (!clips.length) clips.push({ name: '', secs: 0, at: () => doll.draw(null, 0) });
  const world = doll.pose(null, 0, doll.held(null, 0)), bones: Bone[] = doll.bones.map((b, i) => ({ name: String(b.name), m: world[i], length: num(b.length) })), skins = [...doll.named.keys()].filter(n => n !== 'default');
  return perform({ clips, bones, up: true, art: art.size > 0, facts: { Bones: bones.length, 'Pictures in it': art.size || undefined, Looks: skins.length ? skins.slice(0, 8).join(', ') : undefined, 'Made with': d.skeleton?.spine ? `Spine ${d.skeleton.spine}` : 'Spine' } });
}
