import type { Xml } from '../../core/bytes.ts';

/** One stretch of outline: absolute, only moves, lines, cubics and closes. */
export type Seg = ['M' | 'L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];
export interface Outline { segs: Seg[]; fill: string; stroke: boolean }
export interface Geometry { paths: Outline[]; rect: [number, number, number, number] }   // rect: where text goes

const DEG = 60000, rad = (a: number) => a / DEG * Math.PI / 180;
type Env = Map<string, number>;
function base(w: number, h: number): Env {
  const s = Math.min(w, h), e: [string, number][] = [['w', w], ['h', h], ['l', 0], ['t', 0], ['r', w], ['b', h], ['hc', w / 2], ['vc', h / 2], ['ss', s], ['ls', Math.max(w, h)], ['cd2', 180 * DEG], ['cd4', 90 * DEG], ['cd8', 45 * DEG], ['3cd4', 270 * DEG], ['3cd8', 135 * DEG], ['5cd8', 225 * DEG], ['7cd8', 315 * DEG]];
  for (const n of [2, 3, 4, 5, 6, 8, 10, 12, 16, 32]) e.push([`wd${n}`, w / n], [`hd${n}`, h / n], [`ssd${n}`, s / n]); return new Map(e);
}
const val = (e: Env, s: string | undefined) => { if (s === undefined) return 0; const v = e.get(s); if (v !== undefined) return v; const n = +s; return Number.isFinite(n) ? n : 0; };
function run(e: Env, f: string[]): number {
  const x = val(e, f[1]), y = val(e, f[2]), z = val(e, f[3]);
  switch (f[0]) {
    case 'val': return x; case '*/': return z ? x * y / z : 0; case '+-': return x + y - z; case '+/': return z ? (x + y) / z : 0; case '?:': return x > 0 ? y : z;
    case 'abs': return Math.abs(x); case 'max': return Math.max(x, y); case 'min': return Math.min(x, y); case 'pin': return y < x ? x : y > z ? z : y; case 'sqrt': return Math.sqrt(Math.max(0, x)); case 'mod': return Math.hypot(x, y, z);
    case 'sin': return x * Math.sin(rad(y)); case 'cos': return x * Math.cos(rad(y)); case 'tan': return x * Math.tan(rad(y)); case 'at2': return Math.atan2(y, x) * 180 / Math.PI * DEG;
    case 'cat2': return x * Math.cos(Math.atan2(z, y)); case 'sat2': return x * Math.sin(Math.atan2(z, y));
  } return 0;
}

interface Draft { w?: number; h?: number; fill: string; stroke: boolean; cmd: string[] }
interface Plan { av: string[][]; gd: string[][]; rect: string[]; paths: Draft[] }
let book: Map<string, string> | undefined; const plans = new Map<string, Plan>();
export async function loadShapes() { book ??= new Map((await import('./shapes.data.ts')).default.split('\n').map(l => [l.slice(0, l.indexOf('~')), l.slice(l.indexOf('~') + 1)])); }
function preset(name: string): Plan {
  let p = plans.get(name); if (p) return p; const src = book?.get(name) ?? book?.get('rect'); if (!src) throw new Error('shapes are not loaded');
  const [av, gd, rect, ...paths] = src.split('~'), list = (s: string) => s ? s.split(';').map(g => g.split(' ')) : [];
  p = { av: list(av).map(([n, v]) => [n, 'val', v]), gd: list(gd), rect: rect ? rect.split(' ') : ['l', 't', 'r', 'b'], paths: paths.map(t => { const i = t.indexOf('|'), d: Draft = { fill: 'norm', stroke: true, cmd: t.slice(i + 1).split(' ') }; for (const a of t.slice(0, i).split(' ')) if (a === 's') d.stroke = false; else if (a[0] === 'w') d.w = +a.slice(1); else if (a[0] === 'h') d.h = +a.slice(1); else if (a[0] === 'f') d.fill = a.slice(1); return d; }) };
  plans.set(name, p); return p;
}
const gds = (x?: Xml) => (x?.of('gd') ?? []).map(g => [g.attr.name, ...(g.attr.fmla ?? 'val 0').trim().split(/\s+/)]);
function custom(x: Xml): Plan {
  const r = x.one('rect'), at = (p: Xml) => [p.attr.x ?? '0', p.attr.y ?? '0'];
  return { av: gds(x.one('avLst')), gd: gds(x.one('gdLst')), rect: r ? ['l', 't', 'r', 'b'].map(k => r.attr[k] ?? k) : ['l', 't', 'r', 'b'], paths: (x.one('pathLst')?.of('path') ?? []).map(p => {
    const cmd: string[] = []; for (const c of p.nodes) { const t = c.tag.slice(c.tag.indexOf(':') + 1); if (t === 'close') cmd.push('Z'); else if (t === 'arcTo') cmd.push('A', c.attr.wR, c.attr.hR, c.attr.stAng, c.attr.swAng); else { const k = ({ moveTo: 'M', lnTo: 'L', cubicBezTo: 'C', quadBezTo: 'Q' } as Record<string, string>)[t]; if (k) cmd.push(k, ...c.of('pt').flatMap(at)); } }
    return { w: +p.attr.w || undefined, h: +p.attr.h || undefined, fill: p.attr.fill ?? 'norm', stroke: !/^(0|false)$/.test(p.attr.stroke ?? ''), cmd };
  }) };
}

/** w and h in EMU; what comes back is multiplied by k. geom is a:prstGeom or a:custGeom. */
export function geometry(geom: Xml | string | undefined, w: number, h: number, k: number, adjust?: Xml): Geometry {
  const own = typeof geom === 'object' && geom.is('custGeom'), plan = own ? custom(geom) : preset(typeof geom === 'string' ? geom : geom?.attr.prst ?? 'rect'), e = base(w, h);
  for (const [n, ...f] of plan.av) e.set(n, run(e, f)); if (!own) for (const [n, ...f] of gds(adjust ?? (typeof geom === 'object' ? geom.one('avLst') : undefined))) if (n) e.set(n, run(e, f));
  for (const [n, ...f] of plan.gd) e.set(n, run(e, f));
  const paths = plan.paths.map((p): Outline => {
    const sx = k * (p.w ? w / p.w : 1), sy = k * (p.h ? h / p.h : 1), segs: Seg[] = [], c = p.cmd; let i = 1, x = 0, y = 0, x0 = 0, y0 = 0; const n = () => val(e, c[i++]);
    while (i <= c.length) { const op = c[i - 1]; switch (op) {
      case 'M': x0 = x = n(); y0 = y = n(); segs.push(['M', x * sx, y * sy]); break;
      case 'L': x = n(); y = n(); segs.push(['L', x * sx, y * sy]); break;
      case 'C': { const a = [n(), n(), n(), n()]; x = n(); y = n(); segs.push(['C', a[0] * sx, a[1] * sy, a[2] * sx, a[3] * sy, x * sx, y * sy]); break; }
      case 'Q': { const a = n(), b = n(), u = n(), v = n(); segs.push(['C', (x + 2 * a) / 3 * sx, (y + 2 * b) / 3 * sy, (u + 2 * a) / 3 * sx, (v + 2 * b) / 3 * sy, u * sx, v * sy]); x = u; y = v; break; }
      case 'A': { const rx = n(), ry = n(), st = n(), sw = n(); if (!rx && !ry) break; const f = (a: number) => { const t = rad(a), whole = Math.round(t / Math.PI / 2) * Math.PI * 2; return Math.atan2(rx * Math.sin(t), ry * Math.cos(t)) + whole; };
        // The angles are as seen, the curve wants them as drawn; whole turns stay whole.
        const a0 = f(st); let d = Math.abs(sw) >= 360 * DEG ? Math.sign(sw) * Math.PI * 2 : f(st + sw) - a0; if (Math.abs(sw) < 360 * DEG) { while (sw > 0 && d < -1e-9) d += Math.PI * 2; while (sw < 0 && d > 1e-9) d -= Math.PI * 2; while (sw > 0 && d > Math.PI * 2) d -= Math.PI * 2; while (sw < 0 && d < -Math.PI * 2) d += Math.PI * 2; }
        const cx = x - rx * Math.cos(a0), cy = y - ry * Math.sin(a0), m = Math.max(1, Math.ceil(Math.abs(d) / (Math.PI / 2) - 1e-6)), s = d / m, q = 4 / 3 * Math.tan(s / 4);
        for (let j = 0, a = a0; j < m; j++, a += s) { const b = a + s, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b); segs.push(['C', (cx + rx * (ca - q * sa)) * sx, (cy + ry * (sa + q * ca)) * sy, (cx + rx * (cb + q * sb)) * sx, (cy + ry * (sb - q * cb)) * sy, (cx + rx * cb) * sx, (cy + ry * sb) * sy]); x = cx + rx * cb; y = cy + ry * sb; } break; }
      case 'Z': segs.push(['Z']); x = x0; y = y0; break;
    } i++; if (segs.length > 200000) throw new Error('outline too long'); }
    return { segs, fill: p.fill, stroke: p.stroke };
  });
  const r = plan.rect.map(s => val(e, s) * k) as [number, number, number, number]; if (!(r[2] > r[0])) { r[0] = 0; r[2] = w * k; } if (!(r[3] > r[1])) { r[1] = 0; r[3] = h * k; } return { paths, rect: r };
}

export const n2 = (v: number) => { const s = (Math.round(v * 100) / 100).toString(); return s === '-0' || s === 'NaN' || s.includes('Inf') ? '0' : s; };
export const toD = (s: Seg[]) => s.map(q => q[0] + q.slice(1).map(v => n2(v as number)).join(' ')).join('');
export const boxD = (x: number, y: number, w: number, h: number) => `M${n2(x)} ${n2(y)}h${n2(w)}v${n2(h)}h${n2(-w)}Z`;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Cuts len off the end of an open path and says which way it was going. */
export function trimEnd(segs: Seg[], len: number): { x: number; y: number; a: number } | null {
  for (let i = segs.length - 1; i > 0; i--) {
    const s = segs[i], p = segs[i - 1]; if (s[0] === 'Z' || s[0] === 'M' || p[0] === 'Z') return null; const ax = p[p.length - 2] as number, ay = p[p.length - 1] as number, x = s[s.length - 2] as number, y = s[s.length - 1] as number;
    if (Math.hypot(x - ax, y - ay) < 1e-3 && s[0] === 'L') { segs.splice(i, 1); continue; }
    if (s[0] === 'L') { const d = Math.hypot(x - ax, y - ay), t = Math.max(.02, 1 - len / d); s[1] = lerp(ax, x, t); s[2] = lerp(ay, y, t); return { x, y, a: Math.atan2(y - ay, x - ax) }; }
    if (s[0] === 'C') {
      const P = [ax, ay, ...s.slice(1) as number[]], at = (t: number) => { const u = 1 - t, f = (o: number) => u * u * u * P[o] + 3 * u * u * t * P[o + 2] + 3 * u * t * t * P[o + 4] + t * t * t * P[o + 6]; return [f(0), f(1)]; };
      let t = 1; while (t > .1) { const [u, v] = at(t); if (Math.hypot(u - x, v - y) >= len) break; t -= .02; } const [u, v] = at(t), a = len > 0 ? Math.atan2(y - v, x - u) : Math.atan2(y - P[5], x - P[4]);
      const m = (o: number) => { const a1 = lerp(P[o], P[o + 2], t), b1 = lerp(P[o + 2], P[o + 4], t); return [a1, lerp(a1, b1, t)]; }, X = m(0), Y = m(1); segs[i] = ['C', X[0], Y[0], X[1], Y[1], u, v]; return { x, y, a };
    }
  } return null;
}
export function reverse(segs: Seg[]): Seg[] {
  const out: Seg[] = []; for (let i = segs.length - 1; i >= 0; i--) { const s = segs[i]; if (s[0] === 'Z') return segs; const x = s[s.length - 2] as number, y = s[s.length - 1] as number; if (!out.length) out.push(['M', x, y]); if (s[0] === 'M') { if (i) return segs; break; } const p = segs[i - 1], px = p[p.length - 2] as number, py = p[p.length - 1] as number; out.push(s[0] === 'L' ? ['L', px, py] : ['C', s[3] as number, s[4] as number, s[1] as number, s[2] as number, px, py]); } return out;
}
