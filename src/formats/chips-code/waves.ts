// What a simulator or a logic analyser saw: every wire over time.
import { gunzipSync, unzlibSync } from 'fflate';
import { ascii, decodeText, Reader, Zip } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Opened, View } from '../../core/types.ts';
import { timing, type Row } from './timing.ts';

interface Wire { name: string; width: number; t: number[]; v: (string | number)[]; real?: boolean; word?: boolean }   // v: bits as text, or numbers
const MOST = 6e6;
const gcd = (a: number, b: number) => { while (b) [a, b] = [b, a % b]; return a; };
const level = (s: string | number) => typeof s === 'number' ? s : s === '1' || s === 'H' || s === 'h' ? 1 : s === '0' || s === 'L' || s === 'l' ? 0 : NaN;
const number = (s: string | number) => { if (typeof s === 'number') return s; let n = 0; for (const c of s) { const b = level(c); if (b !== b) return NaN; n = n * 2 + b; } return n; };
const shown = (s: string | number, w: Wire): Cell => { if (typeof s === 'number') return +s.toPrecision(7); if (w.width === 1 || w.word) return /^[01]$/.test(s) ? +s : s; let h = ''; const p = s.padStart(Math.ceil(s.length / 4) * 4, /[01]/.test(s[0]) ? '0' : s[0] ?? '0'); for (let i = 0; i < p.length; i += 4) { const q = p.slice(i, i + 4); h += /^[01]+$/.test(q) ? parseInt(q, 2).toString(16).toUpperCase() : /[xXuU]/.test(q) ? 'x' : /[zZ]/.test(q) ? 'z' : 'x'; } return h; };

/** Uneven changes on an even clock: exact when the file allows it, otherwise as fine as memory does. */
function show(wires: Wire[], step: number, facts: Opened['facts'], end = 0, from = 0): Opened {
  const total = wires.length; let ws = wires.filter(w => w.t.length); if (!ws.length) throw new Error('Nothing was recorded in this file.');
  let lo = from, hi = end; for (const w of ws) { if (w.t[0] < lo) lo = w.t[0]; if (w.t[w.t.length - 1] > hi) hi = w.t[w.t.length - 1]; } let g = hi - lo; for (const w of ws) for (let i = 0; i < w.t.length && g !== 1; i++) g = gcd(g, w.t[i] - lo); g = Math.max(g, 1e-12);
  // Wires that move come first; a chip has thousands that never do.
  if (ws.length > 400) ws = [...ws.filter(w => w.t.length > 1), ...ws.filter(w => w.t.length < 2)].slice(0, 400);
  const lanes = ws.filter(w => !w.word), cap = Math.max(2000, Math.min(2e6, Math.floor(3e7 / Math.max(1, lanes.length)))), exact = Math.max(1, Math.round((hi - lo) / g)), n = Math.min(cap, exact), dt = (hi - lo || 1) / n, last = n + 1;
  const cut = (() => { let p = ws[0].name.split('.').slice(0, -1); for (const w of ws) { const q = w.name.split('.').slice(0, -1); let i = 0; while (i < p.length && p[i] === q[i]) i++; p = p.slice(0, i); } return p.length ? p.join('.').length + 1 : 0; })();
  const room = 1.2e7 / Math.max(1, lanes.length);
  const channels = lanes.map(w => { const d = new Float32Array(last).fill(NaN); for (let i = 0; i < w.t.length; i++) { const a = Math.max(0, Math.round((w.t[i] - lo) / dt)), z = i + 1 < w.t.length ? Math.round((w.t[i + 1] - lo) / dt) : last; const v = w.width === 1 && !w.real ? level(w.v[i]) : number(w.v[i]); if (z > a) d.fill(v, a, z); else if (a < last) d[a] = v; } const k = w.width > 1 && !w.real ? Math.max(1, Math.min(64, Math.floor(room / last))) : 1; if (k > 1) { const e = new Float32Array(last * k); for (let i = 0; i < last; i++) e.fill(d[i], i * k, i * k + k); return { name: w.name.slice(cut), rate: k / (dt * step), data: e }; } return { name: w.name.slice(cut), rate: 1 / (dt * step), data: d }; });
  const few = ws.slice(0, 200), rows: Cell[][] = [], U = [[1, 's'], [1e-3, 'ms'], [1e-6, 'µs'], [1e-9, 'ns'], [1e-12, 'ps'], [1e-15, 'fs']] as const, un = U.find(u => (hi - lo) * step >= u[0] * 5) ?? U[5];
  { const at = few.map(() => 0), cur: Cell[] = few.map(() => null), next = few.map(w => w.t[0]); for (;;) { let t = Infinity; for (const x of next) if (x < t) t = x; if (t === Infinity || rows.length >= 20000 || rows.length * few.length > 2e6) break; for (let i = 0; i < few.length; i++) while (next[i] === t) { cur[i] = shown(few[i].v[at[i]], few[i]); next[i] = few[i].t[++at[i]] ?? Infinity; } rows.push([+(t * step / un[0]).toPrecision(10), ...cur]); } }
  const table: View = { kind: 'table', sheets: [{ name: 'Values', header: true, rows: [[`Time (${un[1]})`, ...few.map(w => w.name.slice(cut))], ...rows] }] }, head = { Wires: total > ws.length ? `${ws.length} of ${total} shown` : total, ...exact > n ? { Detail: 'Very short pulses may be missing at this length' } : {}, ...facts };
  // Short recordings also come as a datasheet would print them, bus values written in.
  const plan = (): NonNullable<Opened['also']> => {
    const all = lanes.slice(0, 60), span = Math.min(exact, 300), to = lo + span * g, busy = all.reduce((a, w) => { let i = 0; while (i < w.t.length && w.t[i] < to) i++; return a + i; }, 0); if (all.some(w => w.real) || exact > 400 && busy < Math.max(24, all.length * 2)) return [];
    const N = exact <= 400 ? exact : span, k = Math.max(12, Math.min(40, 2600 / N)), every = [1, 2, 5, 10, 20, 50, 100].find(e => e * k >= 64) ?? 100;
    const rows: Row[] = all.map(w => ({ name: w.name.slice(cut), wide: w.width > 1, spans: w.t.flatMap((t, i) => { const a = (t - lo) / g, z = Math.min(N, i + 1 < w.t.length ? (w.t[i + 1] - lo) / g : N); return a < N && z > a ? [{ a, z, v: w.width > 1 ? String(shown(w.v[i], w)) : /^[01]$/.test(String(w.v[i])) ? String(w.v[i]) : /^[zZ]$/.test(String(w.v[i])) ? 'z' : /^[hH]$/.test(String(w.v[i])) ? '1' : /^[lL]$/.test(String(w.v[i])) ? '0' : 'X' }] : []; }) }));
    // A long one is folded into lines, like a score.
    const names = Math.max(...rows.map(q => q.name.length)) * 7.4, per = Math.max(10, Math.floor(Math.max(700, 1300 - names) / k / every) * every), boards = []; let y = 0;
    for (let a = 0; a < N; a += per) { const z = Math.min(N, a + per), page = timing(rows.map(q => ({ ...q, spans: q.spans.filter(p => p.z > a && p.a < z).map(p => ({ ...p, a: Math.max(p.a, a) - a, z: Math.min(p.z, z) - a })) })), z - a, k, { every, ticks: i => `${+((lo + (i + a) * g) * step / un[0]).toPrecision(6)} ${un[1]}` }); boards.push({ ...page, y }); y += page.h + 24; }
    return [{ name: 'Diagram', view: { kind: 'boards', boards } }];
  };
  return channels.length ? { view: { kind: 'signal', channels, start: lo * step || undefined }, facts: head, also: [...plan(), { name: 'Values', view: table }] } : { view: table, facts: head };
}
const SCALE: Record<string, number> = { s: 1, ms: 1e-3, us: 1e-6, ns: 1e-9, ps: 1e-12, fs: 1e-15 };

export function vcd({ bytes }: Input): Opened {
  const by = new Map<string, Wire>(), scope: string[] = []; let step = 1e-9, t = 0, made = 0, tool = '', p = 0, first = -1; const n = bytes.length, ws = (c: number) => c <= 32;
  const word = () => { while (p < n && ws(bytes[p])) p++; const s = p; while (p < n && !ws(bytes[p])) p++; return p - s > 4096 ? ascii(bytes, s, 4096) : ascii(bytes, s, p - s); };
  const body = () => { const o: string[] = []; for (;;) { const w = word(); if (!w || w === '$end') return o; o.push(w); } };
  while (p < n) {
    const w = word(); if (!w) break; const c = w[0];
    if (c === '#') { t = +w.slice(1); if (first < 0) first = t; } else if (c === '$') {
      if (w === '$timescale') { const m = /(\d+)\s*([munpf]?s)/.exec(body().join('')); if (m) step = +m[1] * SCALE[m[2]]; } else if (w === '$scope') scope.push(body()[1] ?? ''); else if (w === '$upscope') { body(); scope.pop(); } else if (w === '$version') tool = body().join(' ').slice(0, 60);
      else if (w === '$var') { const b = body(), id = b[2]; if (id === undefined || by.has(id) || b[0] === 'parameter' && by.size > 20) continue; const name = b.slice(3).join('').replace(/^\\/, '').replace(/\[\d+:\d+\]$/, ''); by.set(id, { name: [...scope.filter(Boolean), name].join('.'), width: +b[1] || 1, t: [], v: [], real: b[0] === 'real' || b[0] === 'shortreal', word: b[0] === 'string' }); } else if (w === '$comment' || w === '$date' || w === '$attrbegin' || w === '$attrend') body();
    } else {
      const wide = 'bBrRsS'.includes(c), q = by.get(wide ? word() : w.slice(1)); if (!q) continue; const v = wide ? c === 'r' || c === 'R' ? +w.slice(1) : c === 's' || c === 'S' ? w.slice(1) : q.width > 1 && w.length - 1 < q.width ? w.slice(1).padStart(q.width, w[1] === '1' ? '0' : w[1] ?? '0') : w.slice(1) : c;
      const k = q.t.length - 1; if (k >= 0 && q.v[k] === v) continue; if (k >= 0 && q.t[k] === t) q.v[k] = v; else { q.t.push(t); q.v.push(v); if (++made > MOST) break; }
    }
  }
  return show([...by.values()], step, { 'Recorded by': tool || undefined, ...made > MOST ? { Shown: 'The beginning; this recording is very long' } : {} }, t, Math.max(0, first));
}

function lz4(b: Bytes, size: number): Uint8Array {
  if (size > 1 << 29) throw new Error('This recording is too large.'); const o = new Uint8Array(size); let i = 0, p = 0;
  while (i < b.length && p < size) { const k = b[i++]; let l = k >> 4; if (l === 15) { let c; do { c = b[i++]; l += c; } while (c === 255); } for (; l > 0 && p < size; l--) o[p++] = b[i++]; if (i >= b.length) break; const d = b[i] | b[i + 1] << 8; i += 2; if (!d || d > p) throw new Error('damaged'); l = (k & 15) + 4; if ((k & 15) === 15) { let c; do { c = b[i++]; l += c; } while (c === 255); } for (; l > 0 && p < size; l--, p++) o[p] = o[p - d]; }
  return o;
}
function fastlz(b: Bytes, size: number): Uint8Array {
  if (size > 1 << 29) throw new Error('This recording is too large.'); const o = new Uint8Array(size), two = b[0] >> 5 === 1; let i = 0, p = 0, k = b[i++] & 31;
  for (;;) { if (k >= 32) { let l = (k >> 5) - 1, d = (k & 31) << 8; if (l === 6) { if (two) { let c; do { c = b[i++]; l += c; } while (c === 255); } else l += b[i++]; } const c = b[i++]; d += c; if (two && c === 255 && k % 32 === 31) d = (b[i++] << 8 | b[i++]) + 8191; d++; if (d > p) throw new Error('damaged'); for (l += 3; l > 0 && p < size; l--, p++) o[p] = o[p - d]; } else for (let l = k + 1; l > 0 && p < size; l--) o[p++] = b[i++]; if (i >= b.length || p >= size) return o; k = b[i++]; }
}
/** GTKWave's compressed recordings. */
export function fst(input: Input): Opened {
  let b = input.bytes; const u64 = (r: Reader) => r.u64(false); if (b[0] === 254) { const r = new Reader(b, false, 9), n = u64(r); if (n > 1 << 30) throw new Error('This recording is too large.'); b = gunzipSync(b.subarray(17)); }
  const r = new Reader(b, false), data: [number, number, number][] = []; let step = 1e-9, geom: number[] = [], hier: Uint8Array | null = null, tool = '', end = 0, begin = 0;
  while (r.left > 9) {
    const t = r.u8(), at = r.pos, len = u64(r); if (len < 8) break; const stop = Math.min(b.length, at + len);
    if (t === 0) { begin = u64(r); end = u64(r); r.skip(48); step = 10 ** r.i8(); tool = r.text(128).trim(); }
    else if (t === 3) { const n = u64(r), c = u64(r), z = r.bytes(stop - r.pos), g = new Reader(z.length === n ? z : unzlibSync(z)); for (let i = 0; i < c && !g.end; i++) geom.push(g.varint()); }
    else if (t === 4 || t === 6 || t === 7) { const n = u64(r); if (n > 1 << 29) throw new Error('This recording is too large.'); if (t === 4) hier = gunzipSync(r.bytes(stop - r.pos)); else if (t === 6) hier = lz4(r.bytes(stop - r.pos), n); else { const m = u64(r); hier = lz4(lz4(r.bytes(stop - r.pos), m), n); } }
    else if (t === 1 || t === 5 || t === 8) data.push([t, r.pos, stop]); r.seek(stop);
  }
  if (!hier) throw new Error('The names of the wires are missing.'); const wires: Wire[] = [], h = new Reader(hier), scope: string[] = [];
  while (!h.end) { const t = h.u8(); if (t === 254) { h.u8(); scope.push(h.cstr()); h.cstr(); } else if (t === 255) scope.pop(); else if (t === 252) { h.skip(2); h.cstr(); h.varint(); } else if (t === 253) continue; else if (t < 30) { h.u8(); const name = h.cstr().replace(/\s*\[\d+:\d+\]$/, '').replace(/^\\/, ''), width = h.varint(); if (!h.varint()) { const g = geom[wires.length]; wires.push({ name: [...scope.filter(Boolean), name].join('.'), width: g === 0 ? 64 : g ?? width, t: [], v: [], real: g === 0, word: g === 0xffffffff || t === 21 }); } } else break; }
  let made = 0; const bits = new TextDecoder('latin1'), push = (w: Wire, t: number, v: string | number) => { const k = w.t.length - 1; if (k >= 0 && w.v[k] === v) return; if (k >= 0 && w.t[k] === t) w.v[k] = v; else { w.t.push(t); w.v.push(v); made++; } };
  for (const [type, from, stop] of data) {
    if (made > MOST) break; const q = new Reader(b, false, from), t0 = u64(q); q.skip(16); const un = q.varint(), cn = q.varint(); q.varint(); const fz = q.bytes(cn), frame = new Reader(un === cn ? fz : unzlibSync(fz)); if (!q.varint()) continue; const base = q.pos, pack = q.u8();
    q.seek(stop - 24); const tu = u64(q), tc = u64(q), tn = u64(q), tz = b.subarray(stop - 24 - tc, stop - 24), td = new Reader(tu === tc ? tz : unzlibSync(tz)), time: number[] = []; let tt = 0; for (let i = 0; i < tn && !td.end; i++) time.push(tt += td.varint());
    q.seek(stop - 24 - tc - 8); const cl = u64(q), cs = stop - 32 - tc - cl, ch = new Reader(b.subarray(cs, cs + cl)), at: number[] = [], size: number[] = []; let pv = 0, pi = -1, alias = 0; const put = (d: number) => { pv += d; if (pi >= 0) size[pi] = pv - at[pi]; pi = at.length; at.push(pv); size.push(0); }, gap = (n: number) => { if (at.length + n > wires.length + 10) n = Math.max(0, wires.length + 10 - at.length); for (; n > 0; n--) { at.push(0); size.push(0); } };
    const sv = () => { let v = 0, m = 1, c; do { c = ch.u8(); v += (c & 127) * m; m *= 128; } while (c & 128); return c & 64 ? v - m : v; };
    while (!ch.end && at.length < wires.length + 10) { if (type === 8) { if (ch.b[ch.pos] & 1) { const v = Math.floor(sv() / 2); if (v > 0) put(v); else { if (v < 0) alias = v; at.push(0); size.push(alias); } } else gap(ch.varint() / 2); } else { const v = ch.varint(); if (!v) { at.push(0); size.push(-ch.varint()); } else if (v & 1) put((v - 1) / 2); else gap(v / 2); } }
    if (pi >= 0) size[pi] = cs - base - at[pi]; for (let i = 0; i < at.length; i++) if (size[i] < 0 && !at[i]) { const j = -size[i] - 1; if (j < i) { at[i] = at[j]; size[i] = size[j]; } }
    for (let i = 0; i < wires.length; i++) { const w = wires[i], n = w.word ? 0 : w.real ? 8 : w.width; if (!n || frame.left < n) continue; const v = w.real ? frame.f64(true) : bits.decode(frame.bytes(n)); push(w, t0, v); }
    for (let i = 0; i < wires.length && i < at.length && made <= MOST; i++) {
      if (!at[i] || size[i] <= 0) continue; const w = wires[i], z = new Reader(b.subarray(base + at[i], base + at[i] + size[i])), n = z.varint(), raw = z.bytes(z.left), d = new Reader(!n ? raw : pack === 0x34 ? lz4(raw, n) : pack === 0x46 ? fastlz(raw, n) : unzlibSync(raw)); let k = 0;
      while (!d.end) {
        const v = d.varint(); if (w.width === 1 && !w.real && !w.word) { if (v % 2) { k += Math.floor(v / 16); push(w, time[k], 'xzhuwl-?'[Math.floor(v / 2) % 8]); } else { k += Math.floor(v / 4); push(w, time[k], Math.floor(v / 2) % 2 ? '1' : '0'); } continue; }
        k += Math.floor(v / 2); if (w.word) { const l = d.varint(); push(w, time[k], decodeText(d.bytes(l))); continue; } const len = w.real ? 8 : w.width; let s: string | number;
        if (v % 2) s = w.real ? d.f64(true) : bits.decode(d.bytes(len)); else { const p = d.bytes(len + 7 >> 3); s = ''; for (let j = 0; j < len; j++) s += p[j >> 3] >> 7 - (j & 7) & 1; if (w.real) s = new Reader(Uint8Array.from(s, c => c.charCodeAt(0))).f64(); } if (time[k] === undefined) break; push(w, time[k], s);
      }
    }
  }
  return show(wires, step, { 'Recorded by': tool || undefined, ...made > MOST ? { Shown: 'The beginning; this recording is very long' } : {} }, end, begin);
}

interface Ty { k: number; name: string; lits?: string[]; base?: Ty; el?: Ty; dims?: Ty[]; range?: [number, number, boolean]; ranges?: [number, number, boolean][]; fields?: { name: string; t: Ty }[] }
/** GHDL's own recordings, which keep the types of VHDL. */
export function ghw({ bytes }: Input): Opened {
  const le = bytes[12] !== 2, r = new Reader(bytes, le, 16), strs = ['']; const types: Ty[] = [], wires: Wire[] = [], sig: { t: Ty; use: [Wire, number][]; }[] = []; let time = 0, made = 0;
  const sl = () => { let v = 0, m = 1, c; do { c = r.u8(); v += (c & 127) * m; m *= 128; } while (c & 128); return c & 64 ? v - m : v; }, name = () => strs[r.varint()] ?? '', type = () => { const t = types[r.varint() - 1]; if (!t) throw new Error('damaged type'); return t; }, root = (t: Ty): Ty => t.k === 34 && t.base ? root(t.base) : t;
  const range = (): [number, number, boolean] => { const a = r.u8(), k = a & 127, d = !!(a & 128); return k === 22 || k === 23 ? [r.u8(), r.u8(), d] : k === 27 ? [r.f64(), r.f64(), d] : [sl(), sl(), d]; }, long = (g: [number, number, boolean]) => Math.max(0, (g[2] ? g[0] - g[1] : g[1] - g[0]) + 1);
  const open = (t: Ty): boolean => t.k === 31 || t.k === 37 || t.k === 39 || t.k === 32 && !!t.fields!.some(f => open(f.t)) || (t.k === 35 || t.k === 38) && false, plain = (t: Ty): Ty => t.k === 37 || t.k === 39 ? plain(t.base!) : t;
  const bounds = (b: Ty, nm: string): Ty => { const a = plain(b); if (a.k === 31) { const ranges = a.dims!.map(range); return { k: 35, name: nm, el: open(a.el!) ? bounds(a.el!, a.el!.name) : a.el, ranges }; } if (a.k === 32) return { k: 32, name: nm, fields: a.fields!.map(f => ({ name: f.name, t: open(f.t) ? bounds(f.t, f.t.name) : f.t })) }; return a; };
  const value = (t: Ty): string | number => { const q = root(t); if (q.k === 22 || q.k === 23) { const n = r.u8(), s = q.lits?.[n] ?? '?'; return s.length === 3 && s[0] === "'" ? s[1] : s === 'false' ? '0' : s === 'true' ? '1' : s; } return q.k === 27 ? r.f64() : sl(); };
  const bit = (t: Ty) => { const l = root(t).lits; return !!l && (l.length === 2 && /^('0'|false)$/.test(l[0]) || l.length === 9 && l[0] === "'U'"); };
  const signal = (t: Ty, nm: string) => {
    const id = (w: Wire, i: number, s: Ty) => { const n = r.varint(); if (n > 1e7) throw new Error('damaged signal'); (sig[n] ??= { t: s, use: [] }).use.push([w, i]); };
    if (t.k === 35) { const n = t.ranges!.reduce((a, g) => a * long(g), 1), e = t.el!; if (n > 1e6) throw new Error('damaged signal'); if (bit(e) && e.k !== 35) { const w: Wire = { name: nm, width: n, t: [], v: [] }; if (n) wires.push(w); for (let i = 0; i < n; i++) id(w, i, e); } else for (let i = 0; i < n; i++) signal(e, `${nm}(${t.ranges![0][2] ? t.ranges![0][0] - i : t.ranges![0][0] + i})`); }
    else if (t.k === 32) for (const f of t.fields!) signal(f.t, `${nm}.${f.name}`); else if (t.k === 38) signal(t.base!, nm); else { const q = root(t), w: Wire = { name: nm, width: 1, t: [], v: [], real: !q.lits, word: !!q.lits && !bit(q) }; wires.push(w); id(w, 0, t); }
  };
  const hit = new Map<Wire, string[]>(), live = new Map<Wire, string[]>(), set = (n: number, v: string | number) => { for (const [w, i] of sig[n].use) if (w.width === 1) { const k = w.t.length - 1; if (k >= 0 && w.v[k] === v) continue; if (k >= 0 && w.t[k] === time) w.v[k] = v; else { w.t.push(time); w.v.push(v); made++; } } else { let a = live.get(w); if (!a) live.set(w, a = Array(w.width).fill('U')); a[i] = String(v); hit.set(w, a); } }, flush = () => { for (const [w, a] of hit) { const k = w.t.length - 1, s = a.join(''); if (k >= 0 && w.v[k] === s) continue; if (k >= 0 && w.t[k] === time) w.v[k] = s; else { w.t.push(time); w.v.push(s); made++; } } hit.clear(); };
  while (r.left >= 4 && made < MOST) {
    const s = r.str(3); r.skip(1); if (s === 'STR') { r.skip(4); const n = r.i32(); r.skip(4); let keep = 0; for (let i = 0; i < n; i++) { let t = strs[strs.length - 1].slice(0, i ? keep : 0), c; const a: number[] = []; for (;;) { c = r.u8(); if (c <= 31 || c >= 128 && c <= 159) break; a.push(c); } t += String.fromCharCode(...a); keep = c & 31; let sh = 5; while (c >= 128) { c = r.u8(); keep |= (c & 31) << sh; sh += 5; } strs.push(t); } }
    else if (s === 'TYP') { r.skip(4); const n = r.i32(); for (let i = 0; i < n; i++) { const k = r.u8(), t: Ty = { k, name: name() }; types.push(t); if (k === 22 || k === 23) { const m = r.varint(); t.lits = []; for (let j = 0; j < m; j++) t.lits.push(name()); } else if (k === 28 || k === 29) { for (let m = r.varint(); m > 0; m--) { r.varint(); sl(); } } else if (k === 34) { t.base = type(); t.range = range(); } else if (k === 31) { t.el = type(); t.dims = []; for (let m = r.varint(); m > 0; m--) t.dims.push(type()); } else if (k === 35) { const b = bounds(type(), t.name); t.el = b.el; t.ranges = b.ranges; } else if (k === 32) { t.fields = []; for (let m = r.varint(); m > 0; m--) { const f = name(); t.fields.push({ name: f, t: type() }); } } else if (k === 37 || k === 39) t.base = type(); else if (k === 38) { const b = type(); t.base = open(b) ? bounds(b, t.name) : b; } else if (k < 25 || k > 27) throw new Error('This recording uses a type that is not known.'); } r.skip(1); }
    else if (s === 'WKT') { r.skip(4); while (r.u8()) r.varint(); }
    else if (s === 'HIE') { r.skip(16); const scope: string[] = []; for (;;) { const k = r.u8(); if (!k) break; if (k === 15) { scope.pop(); continue; } if (k === 1) continue; const nm = name(); if (k === 13) continue; if (k >= 16 && k <= 21) signal(type(), [...scope, nm].join('.')); else if (k <= 14) { if (k === 5) { const t = type(); scope.push(`${nm}(${value(t)})`); } else scope.push(nm); } else throw new Error('damaged names'); } }
    else if (s === 'SNP') { r.skip(4); time = r.i64(); for (let i = 0; i < sig.length; i++) if (sig[i]) set(i, value(sig[i].t)); flush(); } else if (s === 'CYC') { time = r.i64(); for (;;) { let n = 0; for (;;) { const d = r.varint(); if (!d) break; n += d; if (!sig[n]) throw new Error('damaged change'); set(n, value(sig[n].t)); } flush(); const d = sl(); if (d < 0) break; time += d; } }
    else if (s === 'DIR') { r.skip(4); const n = r.i32(); r.skip(n * 8); } else if (s === 'TAI') r.skip(8); else if (!['EOS', 'EOT', 'EOW', 'EOH', 'ESN', 'ECY', 'EOD'].includes(s)) break;
  }
  return show(wires, 1e-15, { 'Recorded by': 'GHDL' }, time);
}

export async function sigrok({ bytes }: Input): Promise<Opened> {
  const z = new Zip(bytes), meta = await z.text('metadata'), get = (k: string) => new RegExp(`^${k}\\s*=\\s*(.+)$`, 'm').exec(meta)?.[1].trim(), unit = +(get('unitsize') ?? 1), [, n = '1', x = ''] = /([\d.]+)\s*([kMG]?)Hz/.exec(get('samplerate') ?? '') ?? [], rate = +n * ({ k: 1e3, M: 1e6, G: 1e9 }[x] ?? 1), file = get('capturefile') ?? 'logic-1';
  const parts = (stem: string) => z.list().filter(f => f.path === stem || f.path.startsWith(stem + '-')).sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true })), channels: { name: string; unit?: string; rate: number; data: Float32Array }[] = [], ps = parts(file), total = Math.floor(ps.reduce((a, p) => a + p.size, 0) / unit), names = [...meta.matchAll(/^probe(\d+)\s*=\s*(.+)$/gm)].map(m => [+m[1] - 1, m[2].trim()] as const).filter(p => p[0] < unit * 8);
  const cap = Math.max(1, Math.floor(6e7 / Math.max(1, names.length))), k = Math.max(1, Math.ceil(total / cap));
  if (total && names.length) { const d = names.map(() => new Float32Array(Math.ceil(total / k))); let i = 0, rest = 0; for (const p of ps) { const b = await z.read(p.path); for (let q = rest; q + unit <= b.length; q += unit * k, i++) for (let c = 0; c < names.length; c++) if (i < d[c].length) d[c][i] = b[q + (names[c][0] >> 3)] >> (names[c][0] & 7) & 1; rest = 0; } names.forEach((p, c) => channels.push({ name: p[1], rate: rate / k, data: d[c].subarray(0, i) })); }
  for (const m of meta.matchAll(/^analog(\d+)\s*=\s*(.+)$/gm)) { const q: Bytes[] = []; let n = 0; for (const p of parts(`analog-1-${m[1]}`)) { const b = await z.read(p.path); q.push(b); if ((n += b.length) > 2e8) break; } const d = new Float32Array(n >> 2); let i = 0; for (const b of q) { const r = new Reader(b); while (r.left >= 4) d[i++] = r.f32(); } if (d.length) channels.push({ name: m[2].trim(), unit: 'V', rate, data: d }); }
  if (!channels.length) throw new Error('Nothing was recorded in this file.'); return { view: { kind: 'signal', channels }, facts: { 'Samples a second': rate.toLocaleString('en'), Length: `${+(total / rate).toPrecision(4)} s`, ...k > 1 ? { Detail: `One sample in ${k} is shown` } : {} } };
}

export function saleae({ bytes, name }: Input): Opened {
  const r = new Reader(bytes, true, 8), v = r.i32(), type = r.i32(); if (v > 1 || type > 1) throw new Error('This kind of Saleae file is not known.'); const channels: { name: string; unit?: string; rate: number; data: Float32Array }[] = [], label = name.replace(/\.bin$/i, '').replace(/_/g, ' '), many = v ? r.u64() : 1; let start = 0; if (many > 1e5) throw new Error('This file is damaged.');
  if (type === 0) { const w: Wire = { name: label, width: 1, t: [], v: [] }; let stop = 0, lo = 0; const T: number[] = [], S: number[] = []; for (let c = 0; c < many; c++) { let s = r.u32(), rate = 0; if (v) rate = r.f64(); const a = r.f64(), b = r.f64(), n = r.u64(); if (n * 8 > r.left) throw new Error('This file is cut short.'); if (!c) lo = a; T.push(a); S.push(s ? 1 : 0); for (let i = 0; i < n; i++) { s = s ? 0 : 1; T.push(r.f64()); S.push(s); } stop = b; void rate; } const f = 1e12 / Math.max(1, 10 ** Math.max(0, Math.ceil(Math.log10(Math.max(1e-9, stop - lo))) + 3 - 0)); T.forEach((t, i) => { w.t.push(Math.round((t - lo) * f)); w.v.push(S[i] ? '1' : '0'); }); return show([w], 1 / f, { Length: `${+(stop - lo).toPrecision(4)} s` }, Math.round((stop - lo) * f)); }
  for (let c = 0; c < many; c++) { const a = r.f64(); if (v) r.f64(); const rate = v ? r.f64() : r.u64(), down = r.u64(), n = r.u64(); if (n * 4 > r.left) throw new Error('This file is cut short.'); if (!c) start = a; const b = r.bytes(n * 4), d = new Float32Array(b.slice().buffer); channels.push({ name: many > 1 ? `${label} ${c + 1}` : label, unit: 'V', rate: rate / Math.max(1, down), data: d }); }
  return { view: { kind: 'signal', channels, start: start || undefined }, facts: { 'Samples a second': channels[0]?.rate.toLocaleString('en') } };
}
