// Molecules: balls and sticks when they are small, ribbons when they are proteins, packed spheres when there are too many to count.
import * as THREE from 'three';
import type { Mount } from '../core/host.ts';
import { alongInk, along, axes, chainInk, element, fold, join, look, lumps, mend, resLabel, ribbon, shade, water, type RGB } from './molecule-build.ts';
import { Hand, Paint } from './molecule-stage.ts';

/** Whether b can be reached from a in a few steps without passing through no: the two share a ring. */
const ring = (near: number[][], a: number, b: number, no: number, left: number): boolean => a === b || left > 0 && (near[a] ?? []).some(k => k !== no && ring(near, k, b, no === a ? no : a, left - 1));

const mount: Mount<'molecule'> = (host, v, ctx) => {
  /* Atoms, in ångström, with the damaged ones left out */
  const keep: number[] = [], where = new Int32Array(v.atoms.length).fill(-1); v.atoms.forEach((a, i) => { if (Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z)) { where[i] = keep.length; keep.push(i); } }); const N = keep.length; if (!N) throw new Error('no atoms');
  const atoms = N === v.atoms.length ? v.atoms : keep.map(i => v.atoms[i]), p = new Float32Array(N * 3), z = new Int8Array(N); atoms.forEach((a, i) => { p[i * 3] = a.x; p[i * 3 + 1] = a.y; p[i * 3 + 2] = a.z; z[i] = element(a.el); });
  let pairs: Uint32Array, order: Uint8Array | null = null; const given = v.bonds?.filter(([a, b]) => a !== b && where[a] >= 0 && where[b] >= 0);
  if (given?.length) {
    pairs = new Uint32Array(given.length * 2); order = new Uint8Array(given.length); given.forEach(([a, b, o], i) => { pairs[i * 2] = where[a]; pairs[i * 2 + 1] = where[b]; order![i] = o === 4 || o === 1.5 ? 4 : Math.max(1, Math.min(3, o ?? 1)); });
    // Drawings on paper have no unit; a usual bond is made a usual length.
    const l = Array.from({ length: Math.min(2000, given.length) }, (_, i) => { const a = pairs[i * 2] * 3, b = pairs[i * 2 + 1] * 3; return Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]); }).sort((a, b) => a - b), m = l[l.length >> 1]; if (m > 0 && (m < .8 || m > 3.2)) for (let i = 0; i < p.length; i++) p[i] *= 1.45 / m;
  } else pairs = v.bonds || N > 250000 ? new Uint32Array() : join(p, z);
  const mid = [0, 1, 2].map(k => { let a = Infinity, b = -Infinity; for (let i = k; i < p.length; i += 3) { if (p[i] < a) a = p[i]; if (p[i] > b) b = p[i]; } return (a + b) / 2; }), flat = (() => { let a = Infinity, b = -Infinity; for (let i = 2; i < p.length; i += 3) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); } return b - a < .01; })(); for (let i = 0; i < p.length; i++) p[i] -= mid[i % 3];

  const chain = fold(atoms, p, z), f = v.ribbon === false ? null : chain, looks = new Map<number, ReturnType<typeof look>>(), of = (q: number) => { let l = looks.get(q); if (!l) looks.set(q, l = look(q, ctx.dark)); return l; };
  if (chain && !order && atoms.some(a => /\d/.test(a.res ?? ''))) pairs = mend(atoms, p, z, chain.poly, pairs);
  const joined = new Uint8Array(N); for (const i of pairs) joined[i] = 1; const wet = atoms.map((a, i) => water(a.res) || !!f && z[i] === 7 && !joined[i]), dry = wet.filter(w => !w).length;
  const residues = f ? f.strands.reduce((a, s) => a + s.count, 0) : 0, trace = residues >= dry, coarse = trace && residues > 60000;   // a virus shell known by one atom a residue: a ball each, the size of a residue

  /* Paint */
  const style = getComputedStyle(host), paper = new THREE.Color(style.getPropertyValue('--desk').trim() || '#f2f2f3').convertLinearToSRGB(); host.style.background = 'var(--desk)';
  const gl = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }), c = gl.domElement; THREE.ColorManagement.enabled && (gl.outputColorSpace = THREE.LinearSRGBColorSpace); gl.setClearColor(new THREE.Color(paper.r, paper.g, paper.b), 1); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'; host.append(c);
  const raw = gl.getContext(), info = raw.getExtension('WEBGL_debug_renderer_info'), weak = /swiftshader|llvmpipe|software|basic render/i.test(String(info ? raw.getParameter(info.UNMASKED_RENDERER_WEBGL) : ''));
  const paint = new Paint(paper, ctx.dark), scene = new THREE.Scene(), spin = new THREE.Group(), cam = new THREE.PerspectiveCamera(28, 1, .1, 1000); spin.matrixAutoUpdate = false; scene.add(spin);

  /** What can be pointed at in the look that is on: x, y, z, radius and which atom. */
  type Set3 = { group: THREE.Group; hit: Float32Array; who: Int32Array };
  const sticks = (list: number[], ribs: boolean): Set3 => {
    const group = new THREE.Group(), n = list.length, big = !ribs && n > 40000, thin = !ribs && !big && n > 1500, R = thin ? .22 : .135, on = new Uint8Array(N); for (const i of list) on[i] = 1;
    const ball = new Float32Array(n * 4), ink = new Uint8Array(n * 4), pos = new Float32Array(n * 3), hit = new Float32Array(n * 4); list.forEach((i, k) => { pos.set(p.subarray(i * 3, i * 3 + 3), k * 3); });
    let occ = pos; if (ribs && f) { const s = f.strands.reduce((a, s) => a + s.pos.length, 0); occ = new Float32Array(s + pos.length); occ.set(pos); let o = pos.length; for (const q of f.strands) { occ.set(q.pos, o); o += q.pos.length; } }
    const crowd = shade(pos, occ, coarse ? 6 : big ? 1.5 : ribs ? 1.6 : thin ? 1.1 : 1.3, coarse ? 11 : big ? 6 : 8), at = new Int32Array(N); if (big) { const far = lumps(pos, coarse ? 14 : 7), w = shade(pos, far.pos, far.weight, coarse ? 40 : 22), k = coarse ? 4 : .55; for (let i = 0; i < crowd.length; i++) crowd[i] += w[i] * k; }
    // Too many to tell carbon from oxygen: a packed crowd wears the colours of its chains, a shade deeper where it is not carbon.
    const rank = new Map<string, number>(chain?.chains.map((c, i) => [c, i])), single = rank.size === 1, spot = new Float32Array(N); if (big && chain && single) { let k = 0; const total = chain.strands.reduce((a, s) => a + s.ids.length, 0); for (const s of chain.strands) for (let j = 0; j < s.ids.length; j++) { const e = s.ids[j + 1] ?? N; for (let i = s.ids[j]; i < e; i++) spot[i] = k / total; k++; } }
    const tone = (i: number): RGB => { const own = of(z[i]).rgb, r = rank.get(atoms[i].chain ?? ''); if (!chain?.poly[i] || r === undefined || ribs) return own; if (big) { const c = single ? alongInk(spot[i]) : chainInk(r); return z[i] === 5 ? c : c.map((x, k) => x * .8 + own[k] * .08) as RGB; } return z[i] === 5 && !single ? chainInk(r) : own; };
    list.forEach((i, k) => { at[i] = k; const l = of(z[i]), r = coarse ? 3.1 : big ? l.vdw : thin && joined[i] ? R : z[i] === 0 ? .27 : ribs && !joined[i] ? .75 : .2 + l.vdw * .13; ball.set(pos.subarray(k * 3, k * 3 + 3), k * 4); ball[k * 4 + 3] = r; hit.set(ball.subarray(k * 4, k * 4 + 4), k * 4); ink.set([...tone(i), 255], k * 4); });
    group.add(paint.balls(ball, ink, crowd)); if (!big && pairs.length) {
      const near: number[][] = []; if (order) for (let b = 0; b < pairs.length; b += 2) { (near[pairs[b]] ??= []).push(pairs[b + 1]); (near[pairs[b + 1]] ??= []).push(pairs[b]); }
      const r = { from: [] as number[], to: [] as number[], inkA: [] as number[], inkB: [] as number[], crowdA: [] as number[], crowdB: [] as number[] };
      for (let b = 0; b < pairs.length; b += 2) {
        const i = pairs[b], j = pairs[b + 1]; if (!on[i] || !on[j]) continue; const o = thin ? 1 : order?.[b >> 1] ?? 1, I = at[i], J = at[j], A = [0, 1, 2].map(k => p[i * 3 + k]), B = [0, 1, 2].map(k => p[j * 3 + k]), d = B.map((x, k) => x - A[k]), len = Math.hypot(...d) || 1;
        // Double bonds lie in the plane of their neighbours, the way they are drawn on paper.
        let s = [0, 0, 0]; if (o > 1) { const m = (o === 4 ? near[i].find(k => k !== j && ring(near, k, j, i, 4)) : undefined) ?? near[i].find(k => k !== j) ?? near[j].find(k => k !== i), q = m === undefined ? [0, 0, 0] : [0, 1, 2].map(k => p[m * 3 + k] - A[k]); let t = (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / len / len; s = q.map((x, k) => x - t * d[k]); if (Math.hypot(...s) < .05) s = Math.abs(d[2]) < .9 * len ? [-d[1], d[0], 0] : [0, -d[2], d[1]]; t = Math.hypot(...s) || 1; s = s.map(x => x / t); }
        const put = (off: number, w: number, a = 0, z1 = 1) => { r.from.push(...A.map((x, k) => x + s[k] * off + d[k] * a), w); r.to.push(...A.map((x, k) => x + s[k] * off + d[k] * z1)); r.inkA.push(...ink.subarray(I * 4, I * 4 + 4)); r.inkB.push(...ink.subarray(J * 4, J * 4 + 4)); r.crowdA.push(...crowd.subarray(I * 4, I * 4 + 4)); r.crowdB.push(...crowd.subarray(J * 4, J * 4 + 4)); };
        if (o === 2) { put(.125, .075); put(-.125, .075); } else if (o === 3) { put(0, .06); put(.17, .06); put(-.17, .06); } else if (o === 4) { put(0, .1); for (const q of [.22, .42, .62]) put(.27, .05, q, q + .13); } else put(0, R);
      }
      if (r.to.length) group.add(paint.rods(r));
    }
    return { group, hit, who: Int32Array.from(list) };
  };
  const folded = (): Set3 => {
    const group = new THREE.Group(), g = f!, one = g.chains.length === 1, total = g.strands.reduce((a, s) => a + s.ids.length, 0), before = g.strands.map((_, k) => g.strands.slice(0, k).reduce((a, s) => a + s.ids.length, 0)), rank = new Map(g.strands.map((s, k) => [s, k])), ink = (s: (typeof g.strands)[0], i: number) => one ? alongInk((before[rank.get(s)!] + i) / Math.max(1, total - 1)) : chainInk(g.chains.indexOf(s.chain));
    group.add(paint.skin(ribbon(g, ink))); const hit: number[] = [], who: number[] = []; for (const s of g.strands) s.ids.forEach((i, k) => { hit.push(s.pos[k * 3], s.pos[k * 3 + 1], s.pos[k * 3 + 2], 1.5); who.push(i); });
    if (g.bases.length) {   // The rungs of the ladder.
      const r = { from: [] as number[], to: [] as number[], inkA: [] as number[], inkB: [] as number[], crowdA: [] as number[], crowdB: [] as number[] }, ball: number[] = [], bi: number[] = [], bc: number[] = [], pt = [0, 0, 0], every = new Float32Array(g.bases.flatMap(b => b.atoms.flatMap(i => [...p.subarray(i * 3, i * 3 + 3)]))), crowd = shade(every, every, 1.6, 8); let k = 0;
      for (const b of g.bases) { const s = g.strands[b.strand], c = ink(s, b.at).map(x => x + (255 - x) * .3), at0 = k; const rod = (A: ArrayLike<number>, B: ArrayLike<number>, I: number, J: number) => { r.from.push(A[0], A[1], A[2], .2); r.to.push(B[0], B[1], B[2]); r.inkA.push(...c, 255); r.inkB.push(...c, 255); r.crowdA.push(...crowd.subarray(I * 4, I * 4 + 4)); r.crowdB.push(...crowd.subarray(J * 4, J * 4 + 4)); };
        b.atoms.forEach((i, a) => { const P = p.subarray(i * 3, i * 3 + 3); ball.push(P[0], P[1], P[2], .2); bi.push(...c, 255); bc.push(...crowd.subarray(k * 4, k * 4 + 4)); hit.push(P[0], P[1], P[2], .6); who.push(i); for (let q = 0; q < a; q++) { const j = b.atoms[q], Q = p.subarray(j * 3, j * 3 + 3); if (Math.hypot(P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]) < 1.75) rod(P, Q, k, at0 + q); } k++; }); along(s, Math.min(s.ids.length - 1, b.at + .5), pt); rod(p.subarray(b.atoms[0] * 3, b.atoms[0] * 3 + 3), pt, at0, at0); }
      group.add(paint.balls(new Float32Array(ball), new Uint8Array(bi), new Float32Array(bc)), paint.rods(r));
    }
    const rest: number[] = []; for (let i = 0; i < N; i++) if (!g.poly[i] && !wet[i] && !atoms[i].ca) rest.push(i); if (rest.length) { const s = sticks(rest, true); group.add(s.group); hit.push(...s.hit); who.push(...s.who); }
    return { group, hit: Float32Array.from(hit), who: Int32Array.from(who) };
  };
  const every = () => { const l: number[] = []; for (let i = 0; i < N; i++) if (!wet[i] || !dry) l.push(i); return sticks(l, false); }, made: (Set3 | undefined)[] = [], modes = f && !coarse ? [folded, every] : [every]; let mode = 0, now: Set3;
  const show = (m: number) => { mode = m; now = made[m] ??= modes[m](); spin.clear(); spin.add(now.group); say(''); wake(); };

  /* Camera */
  const turned = new THREE.Matrix4(), size = [1, 1, 1]; let W = 0, H = 0, raf = 0, last = 0, off = false, fine = false, ease = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0, slow = 0, soft = 1; const still = new THREE.Quaternion(), start = performance.now();
  const wake = () => { fine = false; if (!raf && !off) { last = 0; raf = requestAnimationFrame(tick); } };
  const project = (x: number, y: number) => { const r = host.getBoundingClientRect(); return new THREE.Vector2((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2); };
  const pick = (x: number, y: number) => { const m = project(x, y), t = Math.tan(cam.fov * Math.PI / 360), d = new THREE.Vector3(m.x * t * cam.aspect, m.y * t, -1).normalize(), M = spin.matrix.elements, { hit, who } = now; let best = Infinity, k = -1; const least = 5 * hand.unit;
    for (let i = 0; i < who.length; i++) { const a = hit[i * 4], b = hit[i * 4 + 1], c = hit[i * 4 + 2], X = M[0] * a + M[4] * b + M[8] * c + M[12] - cam.position.x, Y = M[1] * a + M[5] * b + M[9] * c + M[13] - cam.position.y, Z = M[2] * a + M[6] * b + M[10] * c + M[14] - cam.position.z, u = X * d.x + Y * d.y + Z * d.z; if (u <= 0) continue; const q = X * X + Y * Y + Z * Z - u * u, R = Math.max(hit[i * 4 + 3], least); if (q < R * R) { const at = u - Math.sqrt(R * R - q); if (at < best) { best = at; k = i; } } } return k; };
  const hand = new Hand(host, () => wake(), (x, y) => { const k = pick(x, y); if (k < 0) return hand.fit(); const q = new THREE.Vector3().fromArray(now.hit, k * 4).sub(shift).applyQuaternion(hand.q); hand.go(q.x, q.y, 0, Math.min(hand.dist, Math.max(16, home * .3))); });
  // Lying along the window, thin side to the eye. A flat drawing stays the way it was drawn.
  const ax = flat || N < 3 ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : axes(f ? Float32Array.from(f.strands.flatMap(s => [...s.pos])) : p); if (host.clientHeight > host.clientWidth && !flat) { const [a, b, d] = ax; ax[0] = b; ax[1] = a.map(x => -x); ax[2] = d; }
  turned.set(ax[0][0], ax[0][1], ax[0][2], 0, ax[1][0], ax[1][1], ax[1][2], 0, ax[2][0], ax[2][1], ax[2][2], 0, 0, 0, 0, 1); hand.q.setFromRotationMatrix(turned); if (!flat && !f) hand.q.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(.32, -.3, 0)));
  let home = 1; const shift = new THREE.Vector3(), pad = f ? 2.4 : N > 40000 ? 2 : .7; { const q = new THREE.Vector3(), lo = new THREE.Vector3(1e9, 1e9, 1e9), hi = lo.clone().negate(); for (let i = 0; i < N; i++) { if (wet[i] && dry) continue; q.fromArray(p, i * 3).applyQuaternion(hand.q); lo.min(q); hi.max(q); } shift.copy(lo).add(hi).multiplyScalar(.5).applyQuaternion(hand.q.clone().invert()); hi.sub(lo).toArray().forEach((x, k) => { size[k] = x / 2 + pad; }); }
  { const a = Math.min(1.7, Math.max(.8, size[0] / size[1])), k = Math.sqrt(760e3 / a); ctx.shape(Math.round(k * a), Math.round(k)); }
  const radius = (() => { let r = 0; for (let i = 0; i < N; i++) if (!wet[i] || !dry) r = Math.max(r, (p[i * 3] - shift.x) ** 2 + (p[i * 3 + 1] - shift.y) ** 2 + (p[i * 3 + 2] - shift.z) ** 2); return Math.sqrt(r) + 2; })();
  const fit = () => { const t = Math.tan(cam.fov * Math.PI / 360), was = home, h = Math.max(size[1] / t, size[0] / t / cam.aspect) * 1.14 + size[2] * .6; home = Math.max(h, 11); hand.frame(home); hand.least = Math.min(6, home * .5); hand.most = home * 4; if (was === 1 || !hand.touched) hand.go(0, 0, 0, home, true); };

  const draw = (scale: number) => {
    const r = Math.min(4, Math.max(.5, scale)); gl.setPixelRatio(r); gl.setSize(W, H, false); still.copy(hand.q); if (ease < 1) still.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -.55 * (1 - ease)));
    spin.matrix.makeRotationFromQuaternion(still).multiply(new THREE.Matrix4().makeTranslation(-shift.x, -shift.y, -shift.z)); spin.matrixWorldNeedsUpdate = true; cam.position.set(hand.at.x, hand.at.y, hand.dist); cam.near = Math.max(hand.dist * .02, hand.dist - radius * 1.05); cam.far = hand.dist + radius * 1.05 + 1; cam.updateProjectionMatrix();
    const s = paint.shared; (s.turn.value as THREE.Matrix3).setFromMatrix4(spin.matrix); s.near_.value = Math.max(0, hand.dist - radius * .45); s.far_.value = hand.dist + radius; s.haze.value = Math.min(ctx.dark ? .6 : .5, Math.max(0, (radius - 7) / 40)); gl.render(scene, cam);
  };
  const tick = (t: number) => {
    raf = 0; if (off || !W || !H) return; const dt = last ? Math.min(50, t - last) : 16; if (last && t - last > 45) slow++; else slow = Math.max(0, slow - .25); last = t; if (slow > 4 && soft > .5) { soft *= .75; slow = 0; }
    if (ease < 1) { const x = Math.min(1, (performance.now() - start) / 1100); ease = 1 - (1 - x) ** 4; if (hand.busy) ease = 1; } const on = hand.step(dt) || ease < 1, d = Math.min(devicePixelRatio || 1, 2);
    if (on) { draw(d * soft); if (!raf) raf = requestAnimationFrame(tick); return; }
    if (mx >= 0) point(); if (!fine) { fine = true; draw(weak && N > 60000 ? d : d * (d < 2 ? 2 : 1.5)); }   // At rest, once more, twice as fine.
  };

  /* Pointing at something says what it is */
  let mx = -1, my = -1, told = ' '; const names = f && !coarse ? (trace ? ['Ribbon'] : ['Ribbon', 'Atoms']) : [], many = f ? f.chains.length : 0, plain = f ? many > 1 ? `${many} chains` : residues + (f.strands[0].nucleic ? ' bases' : ' residues') : '';
  const say = (s: string) => { s ||= plain; if (s === told && names.length < 2) return; told = s; ctx.pill(names.length > 1 ? { tabs: { names, active: mode, on: i => show(i) }, text: s } : s ? { text: s } : null); };
  const point = () => { const k = pick(mx, my); if (k < 0) return say(''); const a = atoms[now.who[k]], l = of(z[now.who[k]]).name, r = resLabel(a.res), ch = many > 1 && a.chain ? ` in ${a.chain}` : '', solo = mode === 0 && f?.poly[now.who[k]]; say(solo ? r + ch : r && f ? `${l}, ${r}${ch}` : l); };
  const move = (e: PointerEvent) => { if (e.buttons) return; mx = e.clientX; my = e.clientY; if (!raf && !off) { last = 0; raf = requestAnimationFrame(tick); } }, gone = () => { mx = -1; say(''); }; host.addEventListener('pointermove', move); host.addEventListener('pointerleave', gone);
  const ro = new ResizeObserver(() => { W = host.clientWidth; H = host.clientHeight; if (!W || !H) return; cam.aspect = W / H; fit(); if (raf) cancelAnimationFrame(raf); raf = 0; fine = false; last = 0; tick(performance.now()); }); show(0); ro.observe(host); c.addEventListener('webglcontextrestored', wake);
  return { zoom: by => by === 'fit' ? hand.fit() : hand.zoom(by === 'actual' ? hand.dist / home : by), key: e => { if (e.key === ' ' && f && !trace) { show(1 - mode); return true; } }, dispose() { off = true; cancelAnimationFrame(raf); ro.disconnect(); hand.dispose(); host.removeEventListener('pointermove', move); host.removeEventListener('pointerleave', gone); paint.dispose(); gl.dispose(); gl.forceContextLoss(); } };
};
export default mount;
