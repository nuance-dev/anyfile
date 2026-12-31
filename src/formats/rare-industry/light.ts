// How lamps throw their light: IESNA photometric files, EULUMDAT, and Radiance scenes.
import earcut from 'earcut';
import { decodeText } from '../../core/bytes.ts';
import type { Bytes, Mesh, Opened, View } from '../../core/types.ts';
import { BLUE, boards, Draw, f2, fail, GREEN, heat, INK, lines, nice, ORANGE, SOFT, source, type Facts, type P } from './lib.ts';

interface Lamp { C: number[]; G: number[]; I: number[][]; type: 1 | 2 | 3; facts: Facts; name: string }
const RAD = Math.PI / 180;

export function ies(b: Bytes): Lamp {
  const l = lines(b); let i = l.findIndex(s => /^\s*TILT\s*=/i.test(s)); if (i < 0 || i > 400) fail('This light file has no measurements.');
  const key: Record<string, string> = {}; let last = ''; for (const s of l.slice(0, i)) { const m = /^\s*\[(\w+)\]\s*(.*)$/.exec(s); if (m) { last = m[1].toUpperCase(); if (last !== 'MORE') key[last] = m[2].trim(); } }
  let nums = l.slice(i + 1).join(' ').replace(/,/g, ' ').trim().split(/\s+/).map(Number), at = 0; if (/INCLUDE/i.test(l[i])) at = 2 + 2 * nums[1]; nums = nums.slice(at);
  const [lamps, lumens, mult, nv, nh, type, units, w, len, h, ballast, , watts] = nums; if (!(nv > 1 && nv < 2000 && nh > 0 && nh < 2000) || nums.length < 13 + nv + nh + nv * nh) fail('The measurements in this light file are cut short.');
  const G = nums.slice(13, 13 + nv), C = nums.slice(13 + nv, 13 + nv + nh), I: number[][] = [], k = (mult || 1) * (ballast || 1); for (let c = 0; c < nh; c++) I.push(nums.slice(13 + nv + nh + c * nv, 13 + nv + nh + (c + 1) * nv).map(v => v * k)); if (I.flat().some(v => !Number.isFinite(v))) fail('The measurements in this light file are damaged.');
  const m = units === 1 ? .3048 : 1, sz = [w, len, h].map(v => Math.round(Math.abs(v * m) * 1000));
  return { C, G, I, type: ([1, 2, 3].includes(type) ? type : 1) as 1, name: key.LUMINAIRE || key.LUMCAT || '', facts: { Lamp: key.LUMINAIRE || key.LUMCAT, Maker: key.MANUFAC, Bulb: key.LAMP || key.LAMPCAT, Tested: key.ISSUEDATE || key.DATE, 'Light output': lumens > 0 ? `${nice(lumens * lamps * k)} lm` : undefined, Power: watts > 0 ? `${nice(watts)} W` : undefined, 'Glowing opening': sz.some(v => v > 0) ? sz.filter(v => v > 0).join(' × ') + ' mm' : undefined } };
}
export function ldt(b: Bytes): Lamp {
  const l = lines(b).map(s => s.trim()), n = (i: number) => parseFloat((l[i] ?? '').replace(',', '.')); const sym = n(2), Mc = n(3), Ng = n(5), sets = Math.abs(n(25)); if (!(Mc > 0 && Mc <= 721 && Ng > 1 && Ng <= 721 && sym >= 0 && sym <= 4 && sets >= 0 && sets <= 40)) fail('This is not a EULUMDAT light file.');
  // Several lamp sets are alternatives: the first one counts. Some writers list set by set, others field by field.
  let p = 26 + sets * 6 + 10; const by = sets > 1 && n(28) > 50 ? (k: number) => l[26 + k] : (k: number) => l[26 + k * sets], num = (k: number) => sets ? parseFloat((by(k) ?? '').replace(',', '.')) || 0 : 0, lm = num(2), [m1, m2] = sym === 0 ? [1, Mc] : sym === 1 ? [1, 1] : sym === 2 ? [1, Mc / 2 + 1] : sym === 3 ? [Mc / 4 + 1, 3 * Mc / 4 + 1] : [1, Mc / 4 + 1];
  const data = l.slice(p).join(' ').split(/\s+/).map(s => parseFloat(s.replace(',', '.'))), Cs = data.slice(0, Mc), G = data.slice(Mc, Mc + Ng), nc = m2 - m1 + 1, I: number[][] = [], conv = (n(23) || 1) * (lm || 1000) / 1000; p = Mc + Ng; if (data.length < p + nc * Ng) fail('The measurements in this light file are cut short.');
  for (let c = 0; c < nc; c++) I.push(data.slice(p + c * Ng, p + (c + 1) * Ng).map(v => v * conv)); if ([...Cs, ...G, ...I.flat()].some(v => !Number.isFinite(v))) fail('The measurements in this light file are damaged.');
  const C = sym === 1 ? [0] : Array.from({ length: nc }, (_, k) => Cs[(m1 - 1 + k) % Mc] ?? 0), sz = [n(12), n(13), n(14)];
  return { C, G, I, type: 1, name: l[8], facts: { Lamp: l[8], Maker: l[0], 'Order number': l[9], Bulb: sets ? by(1) : undefined, 'Light output': lm > 0 ? `${nice(lm)} lm` : undefined, Power: num(5) ? `${nice(num(5))} W` : undefined, 'Colour of light': sets && by(3) ? by(3).replace(/^(\d{4})$/, '$1 K') : undefined, Size: sz.some(v => v > 0) ? sz.filter(v => v > 0).map(v => nice(v)).join(' × ') + ' mm' : undefined } };
}

/** Candela towards any direction: gamma from straight down, c round the vertical. Mirrors what the file leaves out. */
function field(a: Lamp) {
  const find = (A: number[], v: number): [number, number] | null => { if (v < A[0] - .01 || v > A[A.length - 1] + .01) return null; let lo = 0, hi = A.length - 1; while (hi - lo > 1) { const m = lo + hi >> 1; A[m] <= v ? lo = m : hi = m; } return [lo, hi === lo || A[hi] === A[lo] ? 0 : Math.max(0, Math.min(1, (v - A[lo]) / (A[hi] - A[lo])))]; };
  const get = (g: number, c: number) => { const p = find(a.G, g); if (!p) return 0; const q = a.C.length === 1 ? [0, 0] as [number, number] : find(a.C, c); if (!q) return 0; const r = a.I[q[0]], s = a.I[Math.min(a.I.length - 1, q[0] + (q[1] ? 1 : 0))], n = Math.min(a.G.length - 1, p[0] + 1), u = r[p[0]] * (1 - p[1]) + r[n] * p[1], v = s[p[0]] * (1 - p[1]) + s[n] * p[1]; return u * (1 - q[1]) + v * q[1]; };
  const first = a.C[0], end = a.C[a.C.length - 1];
  if (a.type !== 1) {   // floodlights: angles left and right, up and down, from where the lamp points
    const fold = a.C[0] >= 0, foldG = a.G[0] >= 0; return (g: number, c: number) => { const x = Math.sin(g * RAD) * Math.cos(c * RAD), y = Math.sin(g * RAD) * Math.sin(c * RAD), z = Math.cos(g * RAD); if (z <= 0) return 0; const h = (a.type === 2 ? Math.asin(x) : Math.atan2(x, z)) / RAD, v = (a.type === 2 ? Math.atan2(y, z) : Math.asin(y)) / RAD; return get(foldG ? Math.abs(v) : v, fold ? Math.abs(h) : h); };
  }
  return (g: number, c: number) => { c = ((c % 360) + 360) % 360; if (end <= 90.01 && first < 1) { if (c > 180) c = 360 - c; if (c > 90) c = 180 - c; } else if (end <= 180.01 && first < 1) { if (c > 180) c = 360 - c; } else if (first > 89 && end < 271) { if (c < 90) c = 180 - c; else if (c > 270) c = 540 - c; } else if (c > end) { const t = (c - end) / (360 - end || 1); return get(g, end) * (1 - t) + get(g, first) * t; } return get(g, c); };
}

function polar(a: Lamp, I: (g: number, c: number) => number): View {
  const d = new Draw(), R = 300; let top = 0, mc = 0; for (const [i, r] of a.I.entries()) for (const v of r) if (v > top) { top = v; mc = a.C[i]; } if (!(top > 0)) fail('This lamp gives no light in any direction.');
  const raw = top / 4, p = 10 ** Math.floor(Math.log10(raw)), st = [1, 1.5, 2, 2.5, 3, 4, 5, 8, 10].find(m => m * p >= raw)! * p, rings = Math.ceil(top / st - 1e-6), k = R / (rings * st), at = (g: number, r: number, s: 1 | -1): P => [s * Math.sin(g * RAD) * r, Math.cos(g * RAD) * r];
  const curve = (c: number) => { const pts: P[] = []; for (let g = 180; g > 0; g -= 1) pts.push(at(g, I(g, c + 180) * k, -1)); for (let g = 0; g <= 180; g += 1) pts.push(at(g, I(g, c) * k, 1)); return pts; };
  let up = false; for (let g = 95; g <= 180 && !up; g += 5) for (let c = 0; c < 360; c += 30) if (I(g, c) > top * .02) up = true; const most = up ? 180 : 90;
  for (let r = 1; r <= rings; r++) { const q = R * r / rings; d.raw(up ? `<circle r='${f2(q)}' fill='none' stroke='#e2e4e8'/>` : `<path d='M${-q} 0A${q} ${q} 0 0 0 ${q} 0' fill='none' stroke='#e2e4e8'/>`); d.see(-q, 0); d.see(q, q); if (up) d.see(0, -q); }
  for (let g = 0; g <= most; g += 15) for (const s of [1, -1] as const) { if (s < 0 && (g === 0 || g === 180)) continue; d.path([at(g, R / rings * .5, s), at(g, R, s)], g % 90 ? '#eceef1' : '#d2d5da', 1); if (g % 30 === 0) { const [x, y] = at(g, R + 22, s); d.text(x, y + 4, `${g}°`, 12, { at: 'middle', fill: SOFT }); } }
  const planes: [number, string, string][] = a.type === 1 ? a.C.length === 1 ? [[0, ORANGE, 'All round']] : [[90, BLUE, 'Lengthwise'], [0, ORANGE, 'Crosswise']] : [[90, BLUE, 'Up and down'], [0, ORANGE, 'Left and right']];
  if (a.type === 1 && a.C.length > 1 && Math.abs(mc % 90) > 12 && Math.abs(mc % 90) < 78) planes.unshift([mc, GREEN, `Brightest, at ${nice(mc)}°`]);
  for (const [c, col] of planes) { const pts = curve(c); d.path(pts, col, 2.25, `fill='${col}' fill-opacity='.13' stroke-linejoin='round'`, true); }
  for (let r = 1; r <= rings; r++) d.text(5, R * r / rings - 5, nice(st * r, 4), 11, { fill: SOFT }); d.text(5, R + 40, 'candela', 11, { fill: SOFT }); d.circle(0, 0, 3.5, INK);
  let x = -R, y = R + 74; for (const [, col, name] of [...planes].reverse()) { d.path([[x, y - 4], [x + 18, y - 4]], col, 2.5); d.text(x + 26, y, name, 13); x += 60 + name.length * 7; }
  return boards([d.board(30)]);
}
/** What the lamp does to a wall: 35 cm in front of it, seen straight on. */
function onWall(a: Lamp, I: (g: number, c: number) => number): View {
  const W = 760, H = 860, out = new Uint8ClampedArray(W * H * 4), E = new Float32Array(W * H), D = .35, S = 3.1 / W; let upper = 0, lower = 0; for (let g = 5; g < 90; g += 5) { lower += I(g, 90) + I(g, 0); upper += I(180 - g, 90) + I(180 - g, 0); } const lampY = H * (upper > lower * 3 ? .8 : upper > lower * .4 ? .5 : .2), turn = a.type !== 1;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = (i - W / 2) * S, z = (lampY - j) * S, r2 = x * x + z * z + D * D, r = Math.sqrt(r2); const g = Math.acos(Math.max(-1, Math.min(1, turn ? D / r : -z / r))) / RAD, c = turn ? Math.atan2(z, x) / RAD : Math.atan2(D, x) / RAD; E[j * W + i] = I(g, c) * D / r / r2; }
  const s = Array.from(E.filter((_, i) => i % 37 === 0)).sort((p, q) => p - q), key = 2.6 / (s[Math.floor(s.length * .985)] || s[s.length - 1] || 1); let seed = 7;
  for (let i = 0; i < E.length; i++) { const x = i % W, y = i / W | 0; seed = seed * 16807 % 2147483647; const e = E[i] * key + .012, n = (seed / 2147483647 - .5) * 2.4, q = Math.hypot(x - W / 2, y - lampY) / 9, glow = turn ? 0 : 1.6 / (1 + q ** 4) + .1 / (1 + q * q * .25); for (let k = 0; k < 3; k++) { const v = e * [1, .8, .55][k] + glow * [1, .92, .78][k], t = v / (1 + v) * 1.22; out[i * 4 + k] = 255 * Math.pow(Math.min(1, t), 1 / 2.2) + n; } out[i * 4 + 3] = 255; }
  return { kind: 'image', w: W, h: H, rgba: out };
}
function solid(a: Lamp, I: (g: number, c: number) => number): View {
  const N = 144, M = 90, pos = new Float32Array((N + 1) * (M + 1) * 3), col = new Float32Array(pos.length), idx: number[] = []; let top = 0; for (const r of a.I) for (const v of r) top = Math.max(top, v);
  for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) { const g = j * 180 / M, c = i * 360 / N, r = I(g, c) / top, q = (j * (N + 1) + i) * 3, s = Math.sin(g * RAD); pos[q] = r * s * Math.cos(c * RAD); pos[q + 1] = r * s * Math.sin(c * RAD); pos[q + 2] = -r * Math.cos(g * RAD); if (a.type !== 1) { const y = pos[q + 1]; pos[q + 1] = pos[q + 2]; pos[q + 2] = y; } const [x, y, z] = heat(r); col[q] = x; col[q + 1] = y; col[q + 2] = z; if (i < N && j < M) { const p = j * (N + 1) + i; idx.push(p, p + 1, p + N + 1, p + 1, p + N + 2, p + N + 1); } }
  return { kind: 'mesh', up: 'z', meshes: [{ positions: pos, colors: col, indices: Uint32Array.from(idx), rough: .55, name: 'Light in every direction' }] };
}
export function lamp(id: string, b: Bytes): Opened { const a = id === 'ies' ? ies(b) : ldt(b), I = field(a); let top = 0; for (const r of a.I) for (const v of r) top = Math.max(top, v); return { view: polar(a, I), facts: { ...a.facts, Brightest: `${nice(top)} cd` }, also: [{ name: 'On a wall', view: onWall(a, I) }, { name: 'Solid', view: solid(a, I) }] }; }

/* Radiance scenes: words and numbers, one thing after another. */
interface Mat { color: [number, number, number]; opacity?: number; metal?: number; rough?: number }
export function radiance(b: Bytes): Opened {
  const src = decodeText(b), commands: string[] = [], body = src.split(/\r?\n/).map(l => { const s = l.replace(/#.*$/, ''); if (/^\s*!/.test(s)) { commands.push(s.trim().slice(1)); return ''; } return s; }).join('\n'), t = body.match(/"[^"\n]*"|\S+/g) ?? []; let i = 0, skipped = 0, things = 0;
  const mats = new Map<string, Mat>(), mods = new Map<string, string>(), geo = new Map<string, { p: number[]; n: number[] }>(); const KNOWN = /^(polygon|sphere|bubble|cylinder|tube|cone|cup|ring|source|instance|mesh|alias|plastic|metal|trans|glass|dielectric|interface|light|glow|illum|spotlight|mirror|mist|prism[12]|antimatter|\w+(func|data|text|pict)|plastic2|metal2|trans2|brightfunc|mixfunc|ashik2|WGMDfunc|BSDF|aBSDF|void)$/;
  const into = (m: string) => geo.get(m) ?? geo.set(m, { p: [], n: [] }).get(m)!, tri = (g: { p: number[]; n: number[] }, a: number[], b2: number[], c: number[], n?: number[][]) => { g.p.push(...a, ...b2, ...c); if (!n) { const u = [0, 1, 2].map(k => b2[k] - a[k]), v = [0, 1, 2].map(k => c[k] - a[k]), w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...w) || 1; n = [w, w, w].map(q => q.map(x => x / l)); } g.n.push(...n[0], ...n[1], ...n[2]); };
  const flat = (m: string, v: number[]) => { const P = Array.from({ length: v.length / 3 | 0 }, (_, k) => v.slice(k * 3, k * 3 + 3)); if (P.length < 3) return; const n = [0, 0, 0]; P.forEach((p, k) => { const q = P[(k + 1) % P.length]; n[0] += (p[1] - q[1]) * (p[2] + q[2]); n[1] += (p[2] - q[2]) * (p[0] + q[0]); n[2] += (p[0] - q[0]) * (p[1] + q[1]); }); const ax = [0, 1, 2].sort((x, y) => Math.abs(n[y]) - Math.abs(n[x]))[0], u = (ax + 1) % 3, w = (ax + 2) % 3, f = earcut(P.flatMap(p => [p[u], p[w]])), g = into(m); for (let k = 0; k < f.length; k += 3) { const q = [P[f[k]], P[f[k + 1]], P[f[k + 2]]]; n[ax] > 0 ? tri(g, q[0], q[1], q[2]) : tri(g, q[0], q[2], q[1]); } };
  const spin = (m: string, a: number[], z: number[], r0: number, r1: number, inside = false) => { const d = [0, 1, 2].map(k => z[k] - a[k]), L = Math.hypot(...d); const ax = L ? d.map(x => x / L) : [0, 0, 1], h = Math.abs(ax[2]) < .9 ? [0, 0, 1] : [1, 0, 0], u0 = [h[1] * ax[2] - h[2] * ax[1], h[2] * ax[0] - h[0] * ax[2], h[0] * ax[1] - h[1] * ax[0]], ul = Math.hypot(...u0), u = u0.map(x => x / ul), v = [ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2], ax[0] * u[1] - ax[1] * u[0]], g = into(m), N = 40, sl = L ? (r0 - r1) / L : 0, nl = Math.hypot(1, sl), at = (c: number[], r: number, k: number) => { const q = 2 * Math.PI * k / N; return [0, 1, 2].map(j => c[j] + r * (u[j] * Math.cos(q) + v[j] * Math.sin(q))); }, nn = (k: number) => { const q = 2 * Math.PI * k / N; return [0, 1, 2].map(j => (u[j] * Math.cos(q) + v[j] * Math.sin(q) + ax[j] * sl) / nl * (inside ? -1 : 1)); }; for (let k = 0; k < N; k++) { const A = at(a, r0, k), B = at(a, r0, k + 1), C = at(z, r1, k), D = at(z, r1, k + 1); tri(g, A, B, D, [nn(k), nn(k + 1), nn(k + 1)]); tri(g, A, D, C, [nn(k), nn(k + 1), nn(k)]); } };
  const ball = (m: string, c: number[], r: number) => { const g = into(m), N = 32, H = 16, at = (a: number, e: number) => { const p = 2 * Math.PI * a / N, q = Math.PI * e / H; return [Math.sin(q) * Math.cos(p), Math.sin(q) * Math.sin(p), Math.cos(q)]; }, put = (n: number[]) => n.map((x, k) => c[k] + x * r); for (let e = 0; e < H; e++) for (let a = 0; a < N; a++) { const A = at(a, e), B = at(a + 1, e), C = at(a, e + 1), D = at(a + 1, e + 1); if (e) tri(g, put(A), put(D), put(B), [A, D, B]); if (e < H - 1) tri(g, put(A), put(C), put(D), [A, C, D]); } };
  for (const c of commands) { const w = c.split(/\s+/); if (w[0] === 'genbox' && w.length >= 6) { const [x, y, z] = w.slice(3, 6).map(Number), m = w[1]; if ([x, y, z].every(Number.isFinite) && !c.includes('|')) { things++; for (const q of [[0, 0, 0, 0, y, 0, x, y, 0, x, 0, 0], [0, 0, z, x, 0, z, x, y, z, 0, y, z], [0, 0, 0, x, 0, 0, x, 0, z, 0, 0, z], [0, y, 0, 0, y, z, x, y, z, x, y, 0], [0, 0, 0, 0, 0, z, 0, y, z, 0, y, 0], [x, 0, 0, x, y, 0, x, y, z, x, 0, z]]) flat(m, q); continue; } } skipped++; }
  while (i + 2 < t.length) {
    const mod = t[i++], type = t[i++], id = t[i++]; if (!KNOWN.test(type)) fail('This is not a Radiance scene.'); if (type === 'alias') { mods.set(id, t[i++]); continue; }
    const ns = +t[i++]; if (!(ns >= 0 && ns < 1e5)) fail('This Radiance scene is damaged.'); i += ns; const ni = +t[i++]; if (!(ni >= 0 && ni < 1e5)) fail('This Radiance scene is damaged.'); i += ni; const nr = +t[i++]; if (!(nr >= 0 && nr < 1e7)) fail('This Radiance scene is damaged.'); const v = t.slice(i, i + nr).map(Number); i += nr; if (v.length < nr || v.some(x => !Number.isFinite(x))) break;
    const rgb = v.slice(0, 3) as [number, number, number], g = (c: number[]) => c.map(x => Math.pow(Math.max(0, Math.min(1, x)), 1 / 2.2)) as [number, number, number];
    switch (type) {
      case 'plastic': case 'plastic2': mats.set(id, { color: g(rgb), rough: Math.min(1, .35 + 2 * (v[4] || 0)) }); break; case 'metal': case 'metal2': mats.set(id, { color: g(rgb), metal: .9, rough: Math.min(1, .2 + 2 * (v[4] || 0)) }); break; case 'mirror': mats.set(id, { color: g(rgb), metal: 1, rough: .08 }); break;
      case 'trans': case 'trans2': mats.set(id, { color: g(rgb), opacity: .55, rough: .4 }); break; case 'glass': case 'dielectric': case 'interface': mats.set(id, { color: g(rgb), opacity: .28, rough: .05 }); break;
      case 'light': case 'glow': case 'illum': case 'spotlight': { const m = Math.max(...rgb, 1e-9); mats.set(id, { color: rgb.map(x => .72 + .28 * x / m) as [number, number, number], rough: 1 }); break; }
      case 'polygon': things++; flat(mod, v); break; case 'sphere': case 'bubble': things++; ball(mod, v.slice(0, 3), v[3]); break; case 'cylinder': case 'tube': things++; spin(mod, v.slice(0, 3), v.slice(3, 6), v[6], v[6], type === 'tube'); break; case 'cone': case 'cup': things++; spin(mod, v.slice(0, 3), v.slice(3, 6), v[6], v[7], type === 'cup'); break;
      case 'ring': { things++; const c = v.slice(0, 3), n = v.slice(3, 6), l = Math.hypot(...n) || 1; spin(mod, c, c.map((x, k) => x + n[k] / l * 1e-7), v[6], v[7]); break; } case 'instance': case 'mesh': skipped++; break;
      default: if (/func|data|text|pict|mist|prism|anti|BSDF|ashik/i.test(type)) mods.set(id, mod);
    }
  }
  const find = (m: string, n = 0): Mat => mats.get(m) ?? (mods.has(m) && n < 9 ? find(mods.get(m)!, n + 1) : { color: [.72, .72, .72], rough: .8 });
  const meshes: Mesh[] = [...geo].filter(g => g[1].p.length).map(([m, g]) => ({ positions: Float32Array.from(g.p), normals: Float32Array.from(g.n), name: m, ...find(m) })); if (!meshes.length) fail('Nothing in this Radiance scene can be drawn on its own.');
  return { view: { kind: 'mesh', meshes, up: 'z' }, facts: { Surfaces: things, Materials: mats.size || undefined, Missing: skipped ? `${skipped} ${skipped > 1 ? 'parts are' : 'part is'} made by other programs or files` : undefined }, also: [source(src)] };
}
