import { Reader, Zip, ascii, concat, decodeText, inflate } from '../../core/bytes.ts';
import type { Bytes, Mesh, Opened } from '../../core/types.ts';
import { Floats, extent, hex, mm } from './geo.ts';
import { PRINT, Track, kindOf } from './path.ts';

type RGB = [number, number, number];
interface Run { track: Track; cut: Map<number, Floats>; rapid: Floats; mill: boolean; prints: boolean; odd: boolean; cuts: number }

/** Follows the machine line by line. Numbers are read by hand: "X1E2" is two words here, not a power of ten. */
export function follow(b: Bytes): Run {
  const track = new Track(), cut = new Map<number, Floats>(), rapid = new Floats(), n = b.length, V = new Float64Array(26), H = new Uint8Array(26), pos = [0, 0, 0], off = [0, 0, 0], known = [false, false, false]; let abs = true, ownE = true, e = 0, k = 1, motion = 0, plane = 17, tool = 0, kind = PRINT, w = 0, h = 0, mill = false, prints = false, odd = false, i = b[0] === 0xef ? 3 : 0, cuts = 0, r0 = 0, cycle = 0, down = 0, layerH = 0; const say = new TextDecoder();
  const note = (s: number, t: number) => {
    // Slicers leave notes: what this line is for, how wide, how high.
    while (b[s] === 32) s++; const c = b[s]; if (c !== 84 && c !== 87 && c !== 72 && c !== 70 && c !== 76 && c !== 102 && c !== 116) return; const l = say.decode(b.subarray(s, Math.min(t, s + 90))).trim(); let m;
    if (m = /^(?:TYPE|FEATURE)\s*:\s*(.+)/.exec(l)) kind = kindOf(m[1]); else if (m = /^feature\s+(.+)/.exec(l)) kind = kindOf(m[1]); else if (m = /^(?:LINE_)?WIDTH:\s*([\d.]+)/.exec(l)) w = +m[1]; else if (m = /^(?:LAYER_)?HEIGHT:\s*([\d.]+)/.exec(l)) h = layerH = +m[1]; else if (m = /^tool H([\d.]+) W([\d.]+)/.exec(l)) { h = +m[1]; w = +m[2]; }
  };
  const go = (x: number, y: number, z: number, de: number, fast: boolean, len: number) => {
    const all = known[0] && known[1]; if (all && (x !== pos[0] || y !== pos[1] || z !== pos[2])) {
      if (de > 1e-7 && Math.hypot(x - pos[0], y - pos[1]) > 1e-4) { prints = true; track.line(pos[0], pos[1], pos[2], x, y, z, kind, tool, w || -de / len, h); }
      else if (!prints || !track.segs) { let l = rapid; if (!fast) { l = cut.get(tool) ?? new Floats(); cut.set(tool, l); cuts++; } if (known[2] || !fast) { l.add(pos[0], pos[1], pos[2]); l.add(x, y, z); } }
    } pos[0] = x; pos[1] = y; pos[2] = z;
  };
  while (i < n) {
    H.fill(0); let words = 0, gs = 0, set92 = false, home = false, move = -1; const G: number[] = [];
    for (; i < n; i++) {
      let c = b[i]; if (c === 10 || c === 13) { i++; break; } if (c === 59) { const s = i + 1; while (i < n && b[i] !== 10 && b[i] !== 13) i++; note(s, i); continue; }
      if (c === 40) { const s = i + 1; while (i < n && b[i] !== 41 && b[i] !== 10) i++; if (b[i] === 10) i--; else note(s, i); continue; } if (c === 35 || c === 91) { odd = true; while (i < n && b[i] !== 10) i++; i--; continue; } if (c > 96) c -= 32; if (c < 65 || c > 90) continue; const L = c - 65; let p = i + 1; while (b[p] === 32) p++;
      let neg = false, m = 0, d = 0, any = false; if (b[p] === 45) { neg = true; p++; } else if (b[p] === 43) p++; while (b[p] >= 48 && b[p] <= 57) { m = m * 10 + b[p++] - 48; any = true; } if (b[p] === 46) { p++; while (b[p] >= 48 && b[p] <= 57) { m = m * 10 + b[p++] - 48; d++; any = true; } }
      if (!any) { if (b[p] === 35 || b[p] === 91) odd = true; else if (L !== 6 && L !== 12) { H[L] = 2; } if (words === 0 && L !== 6 && c > 64 && /[A-Z]/.test(String.fromCharCode(b[i + 1] & 95))) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; i--; break; } continue; }
      const v = (neg ? -m : m) / 10 ** d; words++; i = p - 1; if (L === 6) { G.push(v); gs++; } else { V[L] = v; H[L] = 1; } if (L === 12 && (v === 117 || v === 118 || v === 73 || v === 486 || v === 532)) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; i--; }
    }
    if (!words) continue; if (H[19] && !(H[12] && V[12] !== 6)) { const t = V[19]; if (t >= 0 && t < 64) tool = t; }
    if (H[12]) { const M = V[12]; if (M === 82) ownE = true; else if (M === 83) ownE = false; else if (M === 3 || M === 4 || M === 6) mill = true; else if (M === 2 || M === 30) { if (cuts || prints) break; } }
    for (const g of G) { if (g <= 3 && Number.isInteger(g)) move = motion = g, cycle = 0; else if (g === 90) abs = true; else if (g === 91) abs = false; else if (g === 20 || g === 70) k = 25.4; else if (g === 21 || g === 71) k = 1; else if (g === 17 || g === 18 || g === 19) plane = g; else if (g === 92) set92 = true; else if (g === 28) home = true; else if (g === 80) cycle = 0; else if (g === 73 || g >= 81 && g <= 89) { cycle = g; mill = true; } else if (g === 53 || g === 4 || g === 10) move = -2; }
    if (home) { const any = H[23] || H[24] || H[25]; for (let a = 0; a < 3; a++) if (!any || H[23 + a]) { pos[a] = off[a] = 0; known[a] = true; } continue; }
    if (set92) { if (H[4] === 1) e = V[4] * k; for (let a = 0; a < 3; a++) if (H[23 + a] === 1) { off[a] = pos[a] - V[23 + a] * k; known[a] = true; } continue; }
    const X = H[23] === 1, Y = H[24] === 1, Z = H[25] === 1, E = H[4] === 1; if (!(X || Y || Z || E) && !((H[8] || H[9]) && motion > 1) || H[12] && !gs || move === -2) continue;
    const to = (a: number) => H[23 + a] === 1 ? abs ? V[23 + a] * k + off[a] : pos[a] + V[23 + a] * k : pos[a], x = to(0), y = to(1), z = to(2); for (let a = 0; a < 3; a++) if (H[23 + a] === 1) known[a] = true;
    if (cycle) { if (H[17] === 1) r0 = V[17] * k + off[2]; if (Z) down = z; const deep = down, top = Math.max(r0, deep); go(x, y, Math.max(pos[2], top), 0, true, 1); go(x, y, top, 0, true, 1); go(x, y, deep, 0, false, 1); go(x, y, top, 0, true, 1); continue; }
    const absE = abs && ownE, de = E ? absE ? V[4] * k - e : V[4] * k : 0; if (E) e = absE ? V[4] * k : e + de; h = layerH;
    if (motion < 2 || !(H[8] || H[9] || H[10] || H[17])) { const l = Math.hypot(x - pos[0], y - pos[1], z - pos[2]); go(x, y, z, de, motion === 0 && !(de > 0), l || 1); continue; }
    // Arcs: in one of three planes, given by centre or by radius.
    const [a, c, up] = plane === 17 ? [0, 1, 2] : plane === 18 ? [2, 0, 1] : [1, 2, 0], T = [x, y, z], s = [pos[0], pos[1], pos[2]], ij = [H[8] === 1 ? V[8] * k : 0, H[9] === 1 ? V[9] * k : 0, H[10] === 1 ? V[10] * k : 0]; let ca = s[a] + ij[a], cc = s[c] + ij[c]; const cw = motion === 2;
    if (H[17] === 1 && !H[8] && !H[9]) { const R = V[17] * k, dx = T[a] - s[a], dy = T[c] - s[c], q = dx * dx + dy * dy, f = Math.sqrt(Math.max(0, R * R / (q || 1) - .25)) * (cw === R > 0 ? 1 : -1); ca = s[a] + dx / 2 + dy * f; cc = s[c] + dy / 2 - dx * f; }
    const R = Math.hypot(s[a] - ca, s[c] - cc), A0 = Math.atan2(s[c] - cc, s[a] - ca); let sweep = Math.atan2(T[c] - cc, T[a] - ca) - A0; if (cw) { while (sweep >= -1e-9) sweep -= Math.PI * 2; } else while (sweep <= 1e-9) sweep += Math.PI * 2; if (!(R > 1e-6) || R > 1e5) { go(x, y, z, de, false, 1); continue; }
    const N = Math.min(360, Math.max(2, Math.ceil(Math.abs(sweep) / Math.max(.06, Math.min(.35, 2 * Math.acos(Math.max(0, 1 - .02 / R))))))), L = Math.hypot(R * sweep, T[up] - s[up]) || 1; for (let j = 1; j <= N; j++) { const f = j / N, q = [0, 0, 0]; if (j === N) { q[0] = x; q[1] = y; q[2] = z; } else { q[a] = ca + R * Math.cos(A0 + sweep * f); q[c] = cc + R * Math.sin(A0 + sweep * f); q[up] = s[up] + (T[up] - s[up]) * f; } go(q[0], q[1], q[2], de / N, false, L / N); }
  }
  return { track, cut, rapid, mill, prints, odd, cuts };
}

/** Works out the variables and formulas some programs are written with. What cannot be worked out stays as it was. */
function solve(b: Bytes): Bytes {
  const vars = new Map<string, number>(), FN: Record<string, (x: number) => number> = { SIN: x => Math.sin(x * Math.PI / 180), COS: x => Math.cos(x * Math.PI / 180), TAN: x => Math.tan(x * Math.PI / 180), ASIN: x => Math.asin(x) * 180 / Math.PI, ACOS: x => Math.acos(x) * 180 / Math.PI, ATAN: x => Math.atan(x) * 180 / Math.PI, SQRT: Math.sqrt, ABS: Math.abs, ROUND: Math.round, FIX: Math.floor, FUP: Math.ceil, EXP: Math.exp, LN: Math.log };
  let s = '', p = 0; const gap = () => { while (s[p] === ' ' || s[p] === '\t') p++; }, eat = (r: RegExp) => { r.lastIndex = p; const m = r.exec(s); if (m) p = r.lastIndex; return m?.[0]; };
  const key = (deep: number) => { p++; return eat(/<[^<>\n]{1,60}>/y)?.replace(/\s/g, '').toLowerCase() ?? String(value(deep + 1)); };
  const value = (deep: number): number => {
    gap(); if (deep > 24) return NaN; const c = s[p]; if (c === '-') { p++; return -value(deep + 1); } if (c === '+') { p++; return value(deep + 1); } if (c === '#') return vars.get(key(deep)) ?? NaN; if (c === '[') { p++; const v = sum(deep + 1, 0); gap(); if (s[p] !== ']') return NaN; p++; return v; }
    const n = eat(/\d+\.?\d*|\.\d+/y); if (n) return +n; const f = eat(/[a-z]{2,5}/iy)?.toUpperCase(); if (!f || !FN[f]) return NaN; const v = value(deep + 1); gap(); if (f === 'ATAN' && s[p] === '/') { p++; return Math.atan2(v, value(deep + 1)) * 180 / Math.PI; } return FN[f](v);
  };
  const RANK: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2, MOD: 2, '**': 3 };
  const sum = (deep: number, min: number): number => { let v = value(deep); for (;;) { gap(); const at = p, o = eat(/\*\*|[-+*/]|mod/iy)?.toUpperCase(); if (!o || RANK[o] <= min) { p = at; return v; } const w = sum(deep + 1, RANK[o]); v = o === '+' ? v + w : o === '-' ? v - w : o === '*' ? v * w : o === '/' ? v / w : o === '**' ? v ** w : v - w * Math.floor(v / w); } };
  return new TextEncoder().encode(decodeText(b).split(/\r?\n/).map(line => {
    if (!/[#[]/.test(line) || line.length > 2000) return line; s = line.replace(/\([^)]*\)?|;.*/g, ''); p = 0; eat(/\s*(?:N\d+)?\s*/iy); if (/^(?:O|IF|WHILE|GOTO)/i.test(s.slice(p))) return line;
    if (s[p] === '#') { while (s[p] === '#') { const k = key(0); gap(); if (s[p] !== '=') return line; p++; const v = sum(0, 0); if (Number.isNaN(v)) return line; vars.set(k, v); gap(); } return ''; }
    let o = ''; while (p < s.length) { const c = s[p]; if (c !== '#' && c !== '[' && !(c === '-' && /^-\s*[#[]/.test(s.slice(p, p + 9)))) { o += c; p++; continue; } const v = value(0); if (!Number.isFinite(v)) return line; o += v.toFixed(6); } return o;
  }).join('\n'));
}

const short = (s: number) => { const h = s / 3600 | 0, m = Math.round(s % 3600 / 60); return h ? `${h} h ${m} min` : `${Math.max(1, m)} min`; };
/** The few numbers people ask about, from whatever the slicer wrote at the start or the end. */
export function told(text: string): Record<string, string | number | undefined> {
  const g = (...r: RegExp[]) => { for (const x of r) { const m = x.exec(text); if (m?.[1]?.trim()) return m[1].trim(); } }, secs = g(/^;\s*(?:PRINT\.)?TIME:\s*(\d+)/m), clean = (s?: string) => s?.replace(/^"|"$/g, '').split(/;/)[0].trim() || undefined;
  return { 'Print time': g(/estimated printing time \(normal mode\)\s*=\s*(.+)/, /total estimated time:\s*([^;\n]+)/, /^;\s*Build time:\s*(.+)/m) ?? (secs && +secs > 0 ? short(+secs) : undefined), Filament: (v => v ? `${v} g` : undefined)(g(/total filament used \[g\]\s*=\s*([\d.]+)/, /filament used \[g\]\s*=\s*([\d.]+)/, /total filament weight \[g\]\s*:\s*([\d.]+)/)) ?? (v => v && +v > 0 ? `${(+v).toFixed(1)} m` : undefined)(g(/^;\s*Filament used:\s*([\d.]+)m/m)), Material: clean(g(/^;?\s*filament_type\s*=\s*(.+)/m)), Printer: clean(g(/^;?\s*printer_model\s*=\s*(.+)/m, /^;\s*TARGET_MACHINE\.NAME:\s*(.+)/m)), Program: g(/generated (?:by|with)\s+([^\n]*?)(?: on \d.*)?$/im)?.slice(0, 60) };
}
const palette = (text: string): RGB[] => { const at = (k: string) => (new RegExp(`^;?\\s*${k}\\s*=\\s*(.*)$`, 'm').exec(text)?.[1] ?? '').split(/[;,]/).map(x => hex(x.replace(/"/g, ''))), e = at('extruder_colour'), f = at('filament_colour'); return (e.some(x => x) ? e.map((x, i) => x ?? f[i]) : f).map(x => x ? [x[0], x[1], x[2]] : [.7, .7, .7]); };

const LIMIT = 520000;
export function printed(t: Track, colours: RGB[], facts: Record<string, string | number | undefined>, text?: Bytes): Opened {
  const heavy = t.points > LIMIT, meshes = heavy ? t.lines(colours) : t.beads(colours); if (!meshes.length) throw new Error('This file has no movements in it.'); let best = 0, most = 0; for (const [k, n] of t.heights) if (n > most) { most = n; best = k; }
  return { view: { kind: 'mesh', up: 'z', meshes }, facts: { ...facts, Layers: t.layers, 'Layer height': best ? `${best / 1000} mm` : undefined, Size: mm(extent(meshes).size) }, also: [...heavy ? [] : [{ name: 'Lines', view: { kind: 'mesh' as const, up: 'z' as const, meshes: t.lines(colours) } }], ...text && text.length < 4e7 ? [{ name: 'Code', view: { kind: 'text' as const, text: decodeText(text) } }] : []] };
}
const CUTS: RGB[] = [[.16, .5, .93], [.95, .5, .2], [.25, .68, .45], [.68, .42, .85], [.88, .3, .35], [.2, .66, .7]];
export function gcode(b: Bytes, more: Record<string, string | number | undefined> = {}, said = ''): Opened {
  let r = follow(b); if (r.odd && !r.prints && b.length < 6e7) r = follow(solve(b)); const text = ascii(b, 0, Math.min(b.length, 65536)) + '\n' + ascii(b, Math.max(0, b.length - 131072)); if (r.prints && r.track.segs) return printed(r.track, palette(said || text), { ...told(text), ...more }, b);
  if (r.cuts < 2) throw new Error('This file has no movements in it.'); const meshes: Mesh[] = [...r.cut].filter(([, p]) => p.n).map(([t, p], i) => ({ name: `Tool ${t}`, positions: p.done(), color: CUTS[i % CUTS.length], mode: 'lines', size: 1.6 })), size = extent(meshes).size; if (r.rapid.n) meshes.push({ name: 'Rapid moves', positions: r.rapid.done(), color: [.62, .64, .67], opacity: .45, mode: 'lines', size: 1 });
  return { view: { kind: 'mesh', up: 'z', meshes }, facts: { Moves: r.cuts, Tools: r.cut.size > 1 ? r.cut.size : undefined, Size: mm(size), Note: r.odd ? 'Moves that depend on variables are left out' : undefined, ...more }, also: b.length < 4e7 ? [{ name: 'Code', view: { kind: 'text', text: decodeText(b) } }] : undefined };
}

/* Binary G-code */
function shrink(b: Bytes, size: number, W: number, L: number) { const o = new Uint8Array(size); let n = 0, at = 0, bit = 0; const bits = (k: number) => { let v = 0; while (k--) { v = v << 1 | (b[at] >> 7 - bit & 1); if (++bit === 8) { bit = 0; at++; } } return v; }; while (n < size && at < b.length) { if (bits(1)) o[n++] = bits(8); else { const d = bits(W) + 1, c = bits(L) + 1; if (d > n) throw new Error('This file is damaged.'); for (let i = 0; i < c && n < size; i++, n++) o[n] = o[n - d]; } } return o.subarray(0, n); }
function unmeat(b: Bytes) {
  const T = '0123456789. \nGX', o = new Uint8Array(b.length * 2 + 8); let n = 0, on = false, tight = false, i = 0; const ch = (k: number) => k === 11 && tight ? 69 : T.charCodeAt(k);
  while (i < b.length) { const c = b[i++]; if (c === 255 && b[i] === 255) { const m = b[i + 1]; i += 2; if (m === 251) on = true; else if (m === 250) on = false; else if (m === 249) on = tight = false; else if (m === 247) tight = true; else if (m === 246) tight = false; continue; } if (!on) { o[n++] = c; continue; } const lo = c & 15, hi = c >> 4; if (lo === 15) o[n++] = b[i++]; else o[n++] = ch(lo); if (lo === 12) continue; if (hi === 15) o[n++] = b[i++]; else o[n++] = ch(hi); }
  return o.subarray(0, n);
}
export async function bgcode(b: Bytes): Promise<Opened> {
  const r = new Reader(b); if (r.str(4) !== 'GCDE') throw new Error('This file does not hold a print.'); r.u32(); const sum = r.u16(), code: Bytes[] = []; let said = '';
  while (r.left >= 8) {
    const type = r.u16(), pack = r.u16(), full = r.u32(), size = pack ? r.u32() : full; if (type > 5 || pack > 3 || full > 1 << 29) throw new Error('This file is damaged.'); const how = r.u16(); if (type === 5) r.skip(4); if (size > r.left) break; const raw = r.bytes(size); if (sum) r.skip(4); if (type === 5) continue;
    let d = pack === 1 ? await inflate(raw, 'deflate', full + 1024) : pack > 1 ? shrink(raw, full, pack === 2 ? 11 : 12, 4) : raw; if (type === 1) code.push(how ? unmeat(d) : d); else said += decodeText(d).split('\n').map(l => `; ${l}`).join('\n') + '\n';
  }
  if (!code.length) throw new Error('This file is cut short.'); const f = told(said), t = /Producer=(.+)/.exec(said)?.[1], g = gcode(concat(code), { ...f, Program: t?.trim() }, said); return g;
}

/* Prints inside a ZIP */
export async function ufp(b: Bytes) { const z = new Zip(b), e = z.list().find(e => /\.gcode(\.gz)?$/i.test(e.path)); if (!e) throw new Error('There is no print in this file.'); let g = await z.read(e.path); if (g[0] === 0x1f && g[1] === 0x8b) g = await inflate(g, 'gzip'); return gcode(g); }
/** A sliced project: one print for each plate. */
export async function plates(b: Bytes): Promise<Opened | null> {
  const z = new Zip(b), l = z.list().filter(e => /^\/?Metadata\/plate_\d+\.gcode$/i.test(e.path)).sort((a, c) => a.path.localeCompare(c.path, 'en', { numeric: true })); if (!l.length) return null; const all: Opened[] = []; for (const e of l.slice(0, 4)) all.push(gcode(await z.read(e.path)));
  return { ...all[0], facts: { ...all[0].facts, Plates: l.length > 1 ? l.length : undefined }, also: all.length > 1 ? all.slice(1).map((o, i) => ({ name: `Plate ${i + 2}`, view: o.view })) : all[0].also };
}
export function flashforge(b: Bytes) { const at = new Reader(b).seek(0x14).u32(); let p = at > 0x20 && at < b.length ? at : 0; if (!p) { p = 58; while (p < b.length && !(b[p] === 10 && b[p + 1] === 77)) p++; } return gcode(b.subarray(p)); }

/* MakerBot */
export async function makerbot(b: Bytes): Promise<Opened> {
  const z = new Zip(b), e = z.list().find(e => /\.jsontoolpath$/i.test(e.path)); if (!e) throw new Error('There is no print in this file.'); const list = JSON.parse(await z.text(e.path)) as { command?: { function?: string; parameters?: Record<string, number>; metadata?: { relative?: Record<string, boolean> }; tags?: string[] } }[]; if (!Array.isArray(list)) throw new Error('This print is damaged.');
  const t = new Track(), at: Record<string, number> = { x: NaN, y: NaN, z: NaN, a: 0, b: 0 }; let tool = 0; for (const { command: c } of list) {
    if (c?.function === 'change_toolhead') tool = c.parameters?.index ?? 0; if (c?.function !== 'move' || !c.parameters) continue; const p = c.parameters, rel = c.metadata?.relative ?? {}, was = { ...at }; for (const k in at) if (typeof p[k] === 'number') at[k] = rel[k] ? (at[k] || 0) + p[k] : p[k]; const da = at.a - was.a, db = at.b - was.b, d = Math.max(da, db), l = Math.hypot(at.x - was.x, at.y - was.y); if (d > 1e-7 && l > 1e-4 && !c.tags?.some(x => /travel|retract|restart/i.test(x))) t.line(was.x, was.y, was.z, at.x, at.y, at.z, kindOf(c.tags?.join(' ') || 'x'), db > da ? 1 : tool, -d / l, 0);
  }
  let m: Record<string, unknown> = {}; try { m = JSON.parse(await z.text('meta.json')); } catch { /* the path alone is enough */ } const g = Number(m.extrusion_mass_g ?? m.extrusion_mass_a_grams), s = Number(m.duration_s), stuff = Array.isArray(m.materials) ? m.materials[0] : m.material; return printed(t, [], { 'Print time': s > 0 ? short(s) : undefined, Filament: g > 0 ? `${g.toFixed(1)} g` : undefined, Material: typeof stuff === 'string' ? stuff.toUpperCase() : undefined, Printer: typeof m.bot_type === 'string' ? m.bot_type.replace(/_/g, ' ') : undefined });
}
/** Orders for the motors, counted in steps. How many steps make a millimetre depends on the machine named in the file. */
export function x3g(b: Bytes): Opened {
  const r = new Reader(b), t = new Track(), at = [0, 0, 0, 0, 0], SKIP: Record<number, number> = { 129: 16, 130: 12, 131: 7, 132: 7, 133: 4, 134: 1, 135: 5, 137: 1, 138: 2, 141: 5, 143: 1, 144: 1, 145: 2, 146: 5, 147: 5, 148: 4, 150: 2, 151: 1, 152: 1, 154: 1, 156: 1 }; let xy = 88.573186, bot = '', name = '', moves = 0, ready = false; const raw: number[] = [];
  const to = (p: number[], rel: number) => { const was = [...at]; for (let i = 0; i < 5; i++) at[i] = rel >> i & 1 ? at[i] + p[i] : p[i]; moves++; const da = at[3] - was[3], db = at[4] - was[4]; if (ready && (da || db) && (at[0] !== was[0] || at[1] !== was[1])) raw.push(was[0], was[1], was[2], at[0], at[1], at[2], da, db); ready = true; }, five = () => [r.i32(), r.i32(), r.i32(), r.i32(), r.i32()];
  while (!r.end) {
    let c = 0; try {
      c = r.u8(); if (c === 155) { const p = five(); r.u32(); const rel = r.u8(); r.f32(); r.u16(); to(p, rel); } else if (c === 142) { const p = five(); r.u32(); to(p, r.u8()); } else if (c === 139) { const p = five(); r.u32(); to(p, 0); } else if (c === 140) { const p = five(); for (let i = 0; i < 5; i++) at[i] = p[i]; ready = true; }
      else if (c === 136) { r.skip(2); r.skip(r.u8()); } else if (c === 149) { r.skip(4); r.cstr(); } else if (c === 153) { r.u32(); name = r.cstr(); } else if (c === 157) { r.skip(7); const id = r.u16(); r.skip(11); if (id === 0xd314) { xy = 94.139704; bot = 'MakerBot Replicator'; } else if (id === 0xb015) bot = 'MakerBot Replicator 2'; else if (id === 0xb017) bot = 'MakerBot Replicator 2X'; } else if (SKIP[c]) r.skip(SKIP[c]); else break;
    } catch { break; }
  }
  if (moves < 3 || !raw.length) throw new Error('This file has no movements in it.'); let sign = 0; for (let i = 0; i < raw.length; i += 8) sign += Math.sign(raw[i + 6] || raw[i + 7]); sign = sign < 0 ? -1 : 1;
  for (let i = 0; i < raw.length; i += 8) { const da = raw[i + 6] * sign / 96.275, db = raw[i + 7] * sign / 96.275, d = Math.max(da, db); if (d <= 0) continue; const q = [raw[i] / xy, raw[i + 1] / xy, raw[i + 2] / 400, raw[i + 3] / xy, raw[i + 4] / xy, raw[i + 5] / 400]; t.line(q[0], q[1], q[2], q[3], q[4], q[5], PRINT, db > da ? 1 : 0, -d / (Math.hypot(q[3] - q[0], q[4] - q[1]) || 1), 0); }
  return printed(t, [], { Title: name || undefined, Printer: bot || undefined });
}
