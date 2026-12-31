// Where programs spend their time: the recordings of profilers, as flame graphs.
import { Reader, decodeText, inflate, size } from '../../core/bytes.ts';
import type { Bytes, Cell, Input, Json, Opened } from '../../core/types.ts';
import { Stacks, flames, nest, timeline, type Lane, type Part } from './flame.ts';
import { ROWS, count, hex, narrow, plural, sheet, table, took, when } from './kit.ts';

type O = { [k: string]: any };
const obj = (v: unknown): O => v && typeof v === 'object' ? v as O : {}, arr = (v: unknown): any[] => Array.isArray(v) ? v : [], num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(+v) ? +v : 0;
const json = (b: Bytes): Json => JSON.parse(decodeText(b).replace(/^\ufeff/, ''));
const base = (s: string) => s.replace(/[?#].*$/, '').replace(/[\\/]+$/, '').split(/[\\/]/).pop()!;
const samples = (n: number) => plural(n, 'sample');

export function folded({ bytes }: Input): Opened {
  const st = new Stacks(); let bad = 0, good = 0; for (const l of decodeText(bytes).split(/\r?\n/)) { if (!l.trim() || l[0] === '#') continue; const m = /^(.*\S)\s+(\d+(?:\.\d+)?)\s*$/.exec(l.length > 1e5 ? l.slice(-1e5) : l); if (!m) { if (++bad > 5 && bad > good) throw new Error('These are not call stacks'); continue; } good++; st.add(m[1].split(';').map(s => s.trim()), +m[2]); }
  if (!good || bad > good) throw new Error('These are not call stacks'); return flames([{ stacks: st, say: `All, ${count(st.root.v)}`, unit: v => v, label: 'Samples' }], { Samples: count(st.root.v), Stacks: count(good) });
}

export function perfScript({ bytes }: Input): Opened {
  const st = new Stacks(); let who = '', stack: string[] = [], n = 0; const end = () => { if (who && stack.length) { st.add([who, ...stack.reverse()], 1); n++; } stack = []; };
  for (const l of decodeText(bytes).split(/\r?\n/)) { if (!l.trim()) { end(); who = ''; continue; } if (l[0] === '#') continue; const f = /^\s+([\da-f]{4,16})\s+(.+?)(?:\s+\(([^()]*(?:\([^()]*\))?[^()]*)\))?$/.exec(l); if (f) { const s = f[2].replace(/\+0x[\da-f]+$/, ''); stack.push(s === '[unknown]' ? f[3] ? base(f[3]) : 'unknown' : s); continue; } const h = /^\s*(\S.*?)\s+(\d+)(?:\/\d+)?\s+(?:\[\d+\]\s+)?[\d.]+:/.exec(l); if (h) { end(); who = h[1]; } }
  end(); if (!n) throw new Error('There are no call stacks in this file'); return flames([{ stacks: st, say: `All, ${samples(n)}`, unit: v => v, label: 'Samples' }], { Samples: count(n) });
}

const ms = (us: number) => +(us / 1000).toFixed(2);
export function cpuprofile({ bytes }: Input): Opened {
  const j = obj(json(bytes)), st = new Stacks(), of = (n: O) => { const c = obj(n.callFrame ?? n), f = String(c.functionName || '(anonymous)'), u = c.url ? base(String(c.url)) : ''; return u ? `${f} ${u}${num(c.lineNumber) >= 0 && c.lineNumber !== undefined ? `:${num(c.lineNumber) + (n.callFrame ? 1 : 0)}` : ''}` : f; };
  const nodes = new Map<number, { name: string; up: number; hits: number }>(); const old: [O, number][] = j.head ? [[obj(j.head), 0]] : []; while (old.length) { const [n, up] = old.pop()!; nodes.set(num(n.id), { name: of(n), up, hits: num(n.hitCount) }); for (const k of arr(n.children)) old.push([obj(k), num(n.id)]); }
  for (const n of arr(j.nodes)) nodes.set(num(n.id), { name: of(n), up: num(n.parent), hits: num(n.hitCount) }); for (const n of arr(j.nodes)) for (const k of arr(n.children)) { const c = nodes.get(num(k)); if (c) c.up = num(n.id); } if (!nodes.size) throw new Error('This profile is empty');
  const path = new Map<number, string[]>(), walk = (id: number) => { let p = path.get(id); if (p) return p; p = []; for (let i = id, n = 0; i && n < 5000; n++) { const f = nodes.get(i); if (!f) break; if (f.name !== '(root)') p.push(f.name); i = f.up; } path.set(id, p.reverse()); return p; };
  const ids = arr(j.samples), dt = arr(j.timeDeltas), T = num(j.endTime) - num(j.startTime), each = T > 0 && ids.length ? T / ids.length : 1000; let idle = 0; const lane: { t: number; d: number; name: string }[] = []; const open: { name: string; t: number }[] = []; let at = 0;
  if (ids.length) { ids.forEach((id, i) => { const d = Math.max(0, i + 1 < ids.length ? dt[i + 1] !== undefined ? num(dt[i + 1]) : each : each), p = walk(num(id)); if (p[0] === '(idle)') idle += d; else st.add(p, d); if (ids.length < 200000) { let k = 0; while (k < open.length && k < p.length && open[k].name === p[k]) k++; while (open.length > k) { const o = open.pop()!; if (o.name !== '(idle)' && o.name !== '(program)') lane.push({ t: o.t, d: at - o.t, name: o.name }); } for (; k < p.length; k++) open.push({ name: p[k], t: at }); } at += d / 1000; }); while (open.length) { const o = open.pop()!; if (o.name !== '(idle)' && o.name !== '(program)') lane.push({ t: o.t, d: at - o.t, name: o.name }); } } else nodes.forEach((n, id) => { if (n.hits) st.add(walk(id), n.hits * 1000); });
  const more: Opened['also'] = []; if (lane.length) { const l = nest(lane); try { more.push({ name: 'In order', view: timeline([{ name: 'Calls', slices: l }], {}).view }); } catch { /* the merged picture is enough */ } }
  return flames([{ stacks: st, say: `All, ${took(st.root.v / 1000)}`, unit: ms, label: 'Milliseconds' }], { Length: T > 0 ? took(T / 1000) : undefined, Idle: idle > 0 ? took(idle / 1000) : undefined, Samples: count(ids.length || st.n) }, more);
}

export function speedscope({ bytes }: Input): Opened {
  const j = obj(json(bytes)), names = arr(obj(j.shared).frames).map(f => String(obj(f).name ?? '')), parts: Part[] = []; if (!arr(j.profiles).length) throw new Error('There are no profiles in this file');
  for (const p of arr(j.profiles)) {
    const st = new Stacks(), u = String(p.unit ?? 'none'), k = ({ nanoseconds: 1e-6, microseconds: 1e-3, milliseconds: 1, seconds: 1000 } as Record<string, number>)[u], f = (i: unknown) => names[num(i)] ?? '?';
    if (p.type === 'sampled') arr(p.samples).forEach((s, i) => st.add(arr(s).map(f), num(arr(p.weights)[i]) || (arr(p.weights).length ? 0 : 1)));
    else { const open: string[] = []; let at = num(p.startValue); for (const e of arr(p.events)) { const t = num(e.at); if (t > at && open.length) st.add(open, t - at); at = Math.max(at, t); if (e.type === 'O') open.push(f(e.frame)); else open.pop(); } }
    parts.push({ name: String(p.name ?? ''), stacks: st, say: `All, ${k ? took(st.root.v * k) : u === 'bytes' ? size(st.root.v) : count(st.root.v)}`, unit: v => k ? +(v * k).toFixed(3) : v, label: k ? 'Milliseconds' : u === 'bytes' ? 'Bytes' : 'Samples' });
  }
  return flames(parts, { Recorder: typeof j.exporter === 'string' ? j.exporter : undefined });
}

/* pprof: a small protocol buffer, usually compressed */
function* fields(b: Bytes): Generator<[number, number, Bytes | null]> { const r = new Reader(b); while (!r.end) { const k = r.varint(), w = k & 7, f = k >>> 3; if (!f) throw new Error('This is not a profile'); if (w === 0) yield [f, r.varint(), null]; else if (w === 2) { const n = r.varint(); yield [f, 0, r.bytes(n)]; } else if (w === 1) { r.bytes(8); yield [f, 0, null]; } else if (w === 5) { r.bytes(4); yield [f, 0, null]; } else throw new Error('This is not a profile'); } }
const ints = (v: number, b: Bytes | null, to: number[]) => { if (!b) to.push(v); else { const r = new Reader(b); while (!r.end) to.push(r.varint()); } };
export async function pprof({ bytes }: Input): Promise<Opened> {
  const b = bytes[0] === 0x1f && bytes[1] === 0x8b ? await inflate(bytes, 'gzip') : bytes, text: string[] = [], types: [number, number][] = [], runs: { loc: number[]; val: number[] }[] = [], locs = new Map<number, { map: number; at: number; lines: [number, number][] }>(), funs = new Map<number, [number, number]>(), maps = new Map<number, number>(); let time = 0, span = 0, first = -1; const dec = new TextDecoder('utf-8', { fatal: true });
  const pair = (x: Bytes): [number, number] => { let a = 0, c = 0; for (const [f, v] of fields(x)) if (f === 1) a = v; else if (f === 2) c = v; return [a, c]; };
  for (const [f, v, x] of fields(b)) {
    if (f === 1 && x) types.push(pair(x)); else if (f === 2 && x) { const s = { loc: [] as number[], val: [] as number[] }; for (const [g, w, y] of fields(x)) if (g === 1) ints(w, y, s.loc); else if (g === 2) ints(w, y, s.val); runs.push(s); }
    else if (f === 3 && x) { let id = 0, name = 0; for (const [g, w] of fields(x)) if (g === 1) id = w; else if (g === 5) name = w; maps.set(id, name); } else if (f === 4 && x) { let id = 0; const l = { map: 0, at: 0, lines: [] as [number, number][] }; for (const [g, w, y] of fields(x)) if (g === 1) id = w; else if (g === 2) l.map = w; else if (g === 3) l.at = w; else if (g === 4 && y) l.lines.push(pair(y)); locs.set(id, l); }
    else if (f === 5 && x) { let id = 0, name = 0, file = 0; for (const [g, w] of fields(x)) if (g === 1) id = w; else if (g === 2) name = w; else if (g === 4) file = w; funs.set(id, [name, file]); } else if (f === 6) text.push(x ? dec.decode(x) : ''); else if (f === 9) time = v; else if (f === 10) span = v; else if (f === 14) first = v;
  }
  if (!types.length || !runs.length || text[0] !== '') throw new Error('This is not a profile');
  const name = new Map<number, string[]>(); locs.forEach((l, id) => name.set(id, l.lines.length ? l.lines.map(([f]) => text[funs.get(f)?.[0] ?? 0] || '?').reverse() : [`${base(text[maps.get(l.map) ?? 0] || '') || 'unknown'} ${hex(l.at)}`]));
  const order = types.map((_, i) => i), d = types.findIndex(t => t[0] === first && first > 0); order.sort((a, c) => (c === (d < 0 ? types.length - 1 : d) ? 1 : 0) - (a === (d < 0 ? types.length - 1 : d) ? 1 : 0));
  if (order.length === 2 && text[types[order[1]][0]] === 'samples') order.pop();
  const parts = order.map((i): Part => { const st = new Stacks(); for (const s of runs) st.add(s.loc.slice().reverse().flatMap(l => name.get(l) ?? ['?']), s.val[i] ?? 0); const u = text[types[i][1]] ?? '', k = ({ nanoseconds: 1e-6, microseconds: 1e-3, milliseconds: 1, seconds: 1000 } as Record<string, number>)[u], t = text[types[i][0]].replace(/_/g, ' '), by = u === 'bytes'; return { name: ({ 'inuse space': 'Memory in use', 'inuse objects': 'Objects in use', 'alloc space': 'Memory asked for', 'alloc objects': 'Objects made', cpu: 'Processor', delay: 'Waiting' } as Record<string, string>)[t] ?? t[0]?.toUpperCase() + t.slice(1), stacks: st, say: `All, ${k ? took(st.root.v * k) : by ? size(st.root.v) : count(st.root.v)}`, unit: v => k ? +(v * k).toFixed(2) : v, label: k ? 'Milliseconds' : by ? 'Bytes' : 'Count' }; });
  return flames(parts, { Recorded: when(time / 1e6), Length: span ? took(span / 1e6) : undefined, Samples: count(runs.length) });
}

/* Linux perf */
async function symbols(b: Bytes): Promise<((at: number) => string) | null> {
  try { const r = new Reader(b); if (r.u32() !== 0x464c457f || b[4] !== 2 || b[5] !== 1) return null; r.seek(32); const ph = r.u64(), sh = r.u64(); r.seek(54); const pe = r.u16(), pn = r.u16(), se = r.u16(), sn = r.u16(), load: [number, number, number][] = [], out: [number, number, string][] = [];
    for (let i = 0; i < pn; i++) { r.seek(ph + i * pe); if (r.u32() !== 1) continue; r.skip(4); const off = r.u64(), va = r.u64(); r.skip(8); load.push([off, va, r.u64()]); }
    for (let i = 0; i < sn; i++) { r.seek(sh + i * se + 4); const t = r.u32(); if (t !== 2 && t !== 11) continue; r.seek(sh + i * se + 24); const at = r.u64(), len = r.u64(), link = r.u32(); r.seek(sh + link * se + 24); const names = r.u64(); for (let p = at; p + 24 <= at + len && out.length < 1e6; p += 24) { r.seek(p); const n = r.u32(), info = r.u8(); r.skip(3); const v = r.u64(), z = r.u64(); if ((info & 15) === 2 && v) out.push([v, z, narrow(b, names + n, 500)]); } }
    out.sort((a, c) => a[0] - c[0]); return at => { const l = load.find(([o, , z]) => at >= o && at < o + z); if (!l) return ''; const v = at - l[0] + l[1]; let lo = 0, hi = out.length - 1, k = -1; while (lo <= hi) { const m = lo + hi >> 1; if (out[m][0] <= v) { k = m; lo = m + 1; } else hi = m - 1; } return k >= 0 && (v < out[k][0] + out[k][1] || !out[k][1]) ? out[k][2] : ''; };
  } catch { return null; }
}
export async function perfData({ bytes: b, sibling }: Input): Promise<Opened> {
  const r = new Reader(b); if (r.str(8) !== 'PERFILE2') throw new Error('This recording comes from a computer of another kind'); r.skip(8); const as = r.u64(), at = r.u64(), an = r.u64(), dat = r.u64(), dn = Math.min(r.u64() || b.length, b.length - dat); r.seek(at); r.skip(8); r.skip(16); const kind = r.u64(), read = r.u64();
  if (!as || an / as > 4096) throw new Error('This recording is damaged'); if (an > as) for (let i = 1; i < an / as; i++) { r.seek(at + i * as + 24); if (r.u64() !== kind) throw new Error('This recording mixes events that cannot be read together'); } const has = (n: number) => Math.floor(kind / n) % 2 === 1;
  type M = { a: number; z: number; off: number; file: string }; const maps = new Map<number, M[]>(), comm = new Map<number, string>(), up = new Map<number, number>(), found: { pid: number; tid: number; ips: bigint[]; v: number }[] = []; let t0 = Infinity, t1 = 0, p = dat, packed = false;
  while (p + 8 <= dat + dn && found.length < 2e6) {
    r.seek(p); const type = r.u32(); r.skip(2); const n = r.u16(); if (n < 8) break; const end = p + n; if (end > b.length) break;
    if (type === 3) { const pid = r.i32(), tid = r.i32(); comm.set(tid, narrow(b, r.pos, 64)); if (pid === tid) comm.set(pid, narrow(b, r.pos, 64)); } else if (type === 7) { const pid = r.i32(), pp = r.i32(); if (pid !== pp) up.set(pid, pp); }
    else if (type === 1 || type === 10) { const pid = r.i32(); r.skip(4); const a = r.u64(), len = r.u64(), off = r.u64(); if (type === 10) r.skip(32); const l = maps.get(pid) ?? []; l.push({ a, z: a + len, off, file: narrow(b, r.pos, 4096) }); maps.set(pid, l); } else if (type === 81 || type === 83) packed = true;
    else if (type === 9) {
      let ip = 0n, pid = 0, tid = 0, v = 1; if (has(65536)) r.skip(8); if (has(1)) { ip = r.v.getBigUint64(r.pos, true); r.skip(8); } if (has(2)) { pid = r.i32(); tid = r.i32(); } if (has(4)) { const t = r.u64(); t0 = Math.min(t0, t); t1 = Math.max(t1, t); } if (has(8)) r.skip(8); if (has(64)) r.skip(8); if (has(512)) r.skip(8); if (has(128)) r.skip(8); if (has(256)) v = r.u64() || 1;
      if (has(16)) { const g = read & 8, more = (read & 4 ? 1 : 0) + (read & 16 ? 1 : 0), tm = (read & 1) + (read & 2 ? 1 : 0); if (g) { const c = r.u64(); r.skip(8 * (tm + c * (1 + more))); } else r.skip(8 * (1 + tm + more)); }
      const ips: bigint[] = []; if (has(32)) { const c = r.u64(); if (c * 8 > end - r.pos) throw new Error('This recording is damaged'); for (let i = 0; i < c; i++) { const x = r.v.getBigUint64(r.pos, true); r.skip(8); if (x < 0xfffffffffffff000n) ips.push(x); } } if (!ips.length) ips.push(ip); found.push({ pid, tid, ips, v });
    } p = end;
  }
  if (!found.length) throw new Error(packed ? 'This recording was packed by perf and cannot be read yet' : 'No samples were recorded'); const sym = new Map<string, ((at: number) => string) | null>(), files = new Set([...maps.values()].flat().map(m => m.file)); for (const f of [...files].slice(0, 200)) if (f.startsWith('/') || f.includes('\\')) { const s = await sibling(base(f)).catch(() => null); if (s) sym.set(f, await symbols(s)); }
  const st = new Stacks(); let unknown = 0, all = 0; const naming = (pid: number, ip: bigint, leaf: boolean) => { all++; if (ip >= 1n << 63n) { return 'Linux kernel'; } const x = Number(ip) - (leaf ? 0 : 1); for (let q: number | undefined = pid, n = 0; q !== undefined && n < 8; q = up.get(q), n++) { const m = maps.get(q)?.findLast(m => x >= m.a && x < m.z); if (m) { const s = sym.get(m.file)?.(x - m.a + m.off); if (s) return s; unknown++; const f = base(m.file); return leaf || f[0] === '[' ? f : `${f} ${hex(x - m.a + m.off)}`; } } unknown++; return 'unknown'; };
  for (const s of found) { const l = s.ips.map((x, i) => naming(s.pid, x, i === 0)).reverse(), who = comm.get(s.tid) ?? comm.get(s.pid) ?? `Process ${s.pid}`; st.add([who, ...l.filter((x, i) => x !== 'Linux kernel' || l[i - 1] !== x)], 1); }
  return flames([{ stacks: st, say: `All, ${samples(found.length)}`, unit: v => v, label: 'Samples' }], { Samples: count(found.length), Length: t1 > t0 ? took((t1 - t0) / 1e6) : undefined, 'Function names': unknown > all / 2 ? 'Not in the recording' : undefined });
}

/* Chrome and friends */
export function chromeTrace({ bytes }: Input): Opened {
  let j: Json; const t = decodeText(bytes).trim(); try { j = JSON.parse(t); } catch (e) { const c = t.lastIndexOf('}'); let ok: Json | undefined; for (const end of [']', ']}', '']) { try { ok = JSON.parse(t.slice(0, c + 1) + end); break; } catch { /* the next ending */ } } if (ok === undefined) throw e; j = ok; }
  const ev = arr(Array.isArray(j) ? j : obj(j).traceEvents); if (!ev.some(e => obj(e).ph)) throw new Error('Nothing was recorded'); interface L extends Lane { raw: { t: number; d: number; name: string }[]; open: { t: number; name: string }[]; sort: number; pid: string } const lanes = new Map<string, L>(), procs = new Map<string, string>(), psort = new Map<string, number>(), flying = new Map<string, { t: number; name: string }>();
  const lane = (pid: unknown, key: string, name: string, sort = 0) => { const k = `${pid}|${key}`; let l = lanes.get(k); if (!l) lanes.set(k, l = { name, slices: [], raw: [], open: [], marks: [], line: undefined, sort, pid: String(pid ?? '') }); return l; }; let n = 0, last = 0;
  for (const e of ev) {
    if (!e || typeof e !== 'object') continue; const ts = num(e.ts) / 1000, a = obj(e.args), name = String(e.name ?? ''); const th = () => lane(e.pid, `t${e.tid}`, `Thread ${e.tid ?? ''}`.trim(), 0);
    if (e.ph === 'M') { if (name === 'process_name' && a.name) procs.set(String(e.pid), String(a.name)); else if (name === 'process_sort_index') psort.set(String(e.pid), num(a.sort_index)); else if (name === 'thread_name' && a.name) th().name = String(a.name); else if (name === 'thread_sort_index') th().sort = num(a.sort_index); continue; } n++; last = Math.max(last, ts);
    if (e.ph === 'X') th().raw.push({ t: ts, d: num(e.dur ?? e.tdur) / 1000, name }); else if (e.ph === 'B') th().open.push({ t: ts, name }); else if (e.ph === 'E') { const l = th(), o = l.open.pop(); if (o) l.raw.push({ t: o.t, d: ts - o.t, name: o.name || name }); }
    else if (e.ph === 'b' || e.ph === 'S') flying.set(`${e.pid}|${e.cat}|${e.id ?? JSON.stringify(e.id2)}|${name}`, { t: ts, name }); else if (e.ph === 'e' || e.ph === 'F') { const k = `${e.pid}|${e.cat}|${e.id ?? JSON.stringify(e.id2)}|${name}`, o = flying.get(k); if (o) { flying.delete(k); lane(e.pid, `a${e.cat}`, String(e.cat || 'In the background').split(',').pop()!, 1e6).raw.push({ t: o.t, d: ts - o.t, name }); } }
    else if (e.ph === 'C') for (const [k, v] of Object.entries(a)) { if (typeof v !== 'number' && !Number.isFinite(+(v as string))) continue; (lane(e.pid, `c${name}${k}`, Object.keys(a).length > 1 ? `${name} ${k}` : name, 2e6).line ??= []).push({ t: ts, v: num(v) }); } else if (/^[iIRn]$/.test(String(e.ph))) th().marks!.push({ t: ts, name });
  }
  const spread = (raw: L['raw']): Lane['slices'] => { raw.sort((a, b) => a.t - b.t || b.d - a.d); const ends: number[] = []; return raw.map(x => { let d = ends.findIndex(e => e <= x.t + 1e-9); if (d < 0) d = ends.length; ends[d] = x.t + x.d; return { ...x, depth: d }; }); };
  const list = [...lanes.entries()].map(([k, l]) => { for (const o of l.open) l.raw.push({ t: o.t, d: Math.max(0, last - o.t), name: o.name }); l.slices = k.includes('|a') ? spread(l.raw) : nest(l.raw); l.marks!.sort((a, b) => a.t - b.t); l.line?.sort((a, b) => a.t - b.t); l.group = procs.get(l.pid) ?? (l.pid ? `Process ${l.pid}` : 'Process'); return l; }).filter(l => l.slices.length || l.marks!.length || l.line);
  const many = new Set(list.map(l => l.group)).size !== new Set(list.map(l => l.pid)).size; if (many) for (const l of list) l.group += ` (${l.pid})`; list.sort((a, b) => (psort.get(a.pid) ?? 0) - (psort.get(b.pid) ?? 0) || a.pid.localeCompare(b.pid, 'en', { numeric: true }) || a.sort - b.sort);
  const by = new Map<string, [number, number, number]>(); for (const l of list) for (const s of l.slices) { const g = by.get(s.name) ?? [0, 0, 0]; g[0]++; g[1] += s.d; g[2] = Math.max(g[2], s.d); by.set(s.name, g); }
  const o = timeline(list, { Events: count(n) }); if (by.size) o.also = [{ name: 'Events', view: { kind: 'table', sheets: [sheet('Events', ['Event', 'Times', 'Total ms', 'Longest ms'], [...by].sort((a, b) => b[1][1] - a[1][1]).slice(0, 50000).map(([k, g]) => [k, g[0], +g[1].toFixed(3), +g[2].toFixed(3)]))] } }]; return o;
}

export function heapsnapshot({ bytes }: Input): Opened {
  const j = obj(json(bytes)), m = obj(obj(j.snapshot).meta), nf = arr(m.node_fields), w = nf.length, nodes = arr(j.nodes), text = arr(j.strings), kinds = arr(arr(m.node_types)[0]), T = nf.indexOf('type'), N = nf.indexOf('name'), S = nf.indexOf('self_size'); if (!w || T < 0 || N < 0 || S < 0 || !nodes.length) throw new Error('This memory snapshot is empty');
  const say: Record<string, string> = { hidden: '(engine)', array: '(arrays)', string: '(text)', closure: '(functions)', code: '(compiled code)', regexp: '(patterns)', number: '(numbers)', 'concatenated string': '(joined text)', 'sliced string': '(cut text)', symbol: '(symbols)', bigint: '(big numbers)', 'object shape': '(object shapes)' }, by = new Map<string, [number, number, number]>(), long: [string, number][] = []; let all = 0, n = 0;
  for (let i = 0; i + w <= nodes.length; i += w) { const k = String(kinds[nodes[i + T]]), name = String(text[nodes[i + N]] ?? ''), z = num(nodes[i + S]); if (k === 'synthetic') continue; const key = say[k] ?? (name || '(unnamed)').replace(/^((?:<\w+|Detached <\w+)[^>]*>?).*/s, '$1').slice(0, 200), g = by.get(key) ?? [0, 0, 0]; g[0]++; g[1] += z; g[2] = Math.max(g[2], z); by.set(key, g); all += z; n++; if (k === 'string' && z > 100) long.push([name, z]); }
  long.sort((a, b) => b[1] - a[1]); const rows: Cell[][] = [...by].sort((a, b) => b[1][1] - a[1][1]).map(([k, g]) => [k, g[0], g[1], +(g[1] / all * 100).toFixed(1), g[2]]);
  return table([sheet('Objects', ['Kind of object', 'How many', 'Bytes', '%', 'Largest'], rows.slice(0, ROWS)), sheet('Longest text', ['Text', 'Bytes'], long.slice(0, 2000).map(([s, z]) => [s.slice(0, 2000), z]))], { Memory: size(all), Objects: count(n) });
}

/* Python's profiler writes its table with marshal. */
export function pstats({ bytes }: Input): Opened {
  const r = new Reader(bytes), refs: unknown[] = []; let made = 0; const END = Symbol(), get = (d = 0): unknown => {
    if (d > 40 || ++made > 5e6) throw new Error('This is not a Python profile'); const c = r.u8(), t = String.fromCharCode(c & 127); let at = -1; if (c & 128) at = refs.push(null) - 1; const keep = <T>(v: T) => { if (at >= 0) refs[at] = v; return v; };
    switch (t) { case '0': return END; case 'N': return null; case 'T': return keep(true); case 'F': return keep(false); case 'i': return keep(r.i32()); case 'g': return keep(r.f64()); case 'f': return keep(+r.str(r.u8())); case 'l': { const n = r.i32(); let v = 0, m = 1; for (let i = 0; i < Math.abs(n); i++) { v += r.u16() * m; m *= 32768; } return keep(n < 0 ? -v : v); } case 's': case 'u': case 't': case 'a': case 'A': { const n = r.u32(); return keep(new TextDecoder().decode(r.bytes(n))); } case 'z': case 'Z': return keep(r.str(r.u8())); case 'r': return refs[r.u32()];
      case '(': case ')': { const n = t === ')' ? r.u8() : r.u32(); if (n > r.left) throw new Error('This is not a Python profile'); const a: unknown[] = keep([]); for (let i = 0; i < n; i++) a.push(get(d + 1)); return a; } case '{': { const o: [unknown, unknown][] = keep([]); for (;;) { const k = get(d + 1); if (k === END) return o; o.push([k, get(d + 1)]); } } default: throw new Error('This is not a Python profile'); } };
  if ((bytes[0] & 127) !== 0x7b) throw new Error('This is not a Python profile'); const rows: Cell[][] = []; let all = 0, calls = 0;
  for (const [k, v] of get() as [unknown, unknown][]) { const f = arr(k), s = arr(v); if (f.length === 1 && f[0] === 'profiled by') continue; if (f.length !== 3 || s.length < 4) throw new Error('This is not a Python profile'); const own = f[0] === '~'; all += num(s[2]); calls += num(s[1]); rows.push([String(f[2]).replace(/^<(built-in )?(.*)>$/, '$2'), num(s[1]), +num(s[2]).toFixed(6), +num(s[3]).toFixed(6), num(s[1]) ? +(num(s[3]) / num(s[1]) * 1000).toFixed(4) : null, own || !f[0] ? 'built in' : `${base(String(f[0]))}:${f[1]}`]); }
  if (!rows.length) throw new Error('Nothing was recorded'); rows.sort((a, b) => (b[3] as number) - (a[3] as number)); return table([sheet('Functions', ['Function', 'Calls', 'Seconds in itself', 'Seconds with what it calls', 'ms per call', 'Where'], rows)], { Time: took(all * 1000), Calls: count(calls) });
}

/* Valgrind */
export function callgrind({ bytes }: Input): Opened {
  const names = new Map<string, string>(), self = new Map<string, { file: string; own: number[]; under: number; calls: number }>(); let events: string[] = [], file = '', fn = '', cfile = '', cfn = '', call = -1, cmd = '', seen = false, pos = 1;
  const read = (kind: string, s: string) => { const m = /^\((\d+)\)\s*(.*)$/.exec(s.trim()); if (!m) return s.trim(); const k = kind + m[1]; if (m[2]) names.set(k, m[2]); return names.get(k) ?? '?'; }, get = (f: string, at: string) => { let g = self.get(f); if (!g) self.set(f, g = { file: at, own: [], under: 0, calls: 0 }); return g; };
  for (const l of decodeText(bytes).split(/\r?\n/)) {
    if (!l) continue; const c = l.charCodeAt(0); if (c === 43 || c === 45 || c === 42 || c >= 48 && c <= 57) { if (!fn) continue; const p = l.trim().split(/\s+/).slice(pos).map(Number); if (call >= 0) { get(fn, file).under += p[0] || 0; if (cfn !== fn) get(cfn, cfile).calls += call; else get(cfn, cfile).calls += call; call = -1; } else { const o = get(fn, file).own; p.forEach((v, i) => { if (v) o[i] = (o[i] ?? 0) + v; }); } continue; }
    const m = /^(\w+)\s*[=:]\s*(.*)$/.exec(l); if (!m) continue; const [, k, v] = m; if (k === 'events') { events = v.trim().split(/\s+/); seen = true; } else if (k === 'positions') pos = v.trim().split(/\s+/).length; else if (k === 'cmd') cmd = v; else if (k === 'fl' || k === 'fi' || k === 'fe') { const f = read('f', v); if (k === 'fl') file = f; cfile = f; } else if (k === 'fn') { fn = read('n', v); get(fn, file); cfile = file; } else if (k === 'cfi' || k === 'cfl') cfile = read('f', v); else if (k === 'cfn') cfn = read('n', v); else if (k === 'calls') call = parseInt(v, 10) || 0;
  }
  if (!seen || !self.size) throw new Error('This is not a Callgrind profile'); const T = [...self.values()].reduce((a, g) => a + (g.own[0] ?? 0), 0) || 1, SAY: Record<string, string> = { Ir: 'Instructions', Dr: 'Reads', Dw: 'Writes', I1mr: 'Code misses, first cache', D1mr: 'Read misses, first cache', D1mw: 'Write misses, first cache', ILmr: 'Code misses, last cache', DLmr: 'Read misses, last cache', DLmw: 'Write misses, last cache', Cycles: 'Cycles' };
  const say = events.map(e => SAY[e] ?? e), rows = [...self].map(([n, g]): Cell[] => [n, +((g.own[0] ?? 0) / T * 100).toFixed(2), g.own[0] ?? 0, Math.min(T, (g.own[0] ?? 0) + g.under), g.calls || null, ...say.slice(1).map((_, i) => g.own[i + 1] ?? 0), base(g.file)]).sort((a, b) => (b[2] as number) - (a[2] as number));
  return table([sheet('Functions', ['Function', '%', `${say[0]} in itself`, `${say[0]} with what it calls`, 'Called', ...say.slice(1), 'File'], rows.slice(0, ROWS))], { Program: cmd.trim() || undefined, [say[0]]: count(T) });
}
export function massif({ bytes }: Input): Opened {
  const x: number[] = [], heap: number[] = [], more: number[] = [], stack: number[] = []; let unit = 'i', cmd = ''; for (const l of decodeText(bytes).split(/\r?\n/)) { const m = /^(cmd|time_unit|time|mem_heap_B|mem_heap_extra_B|mem_stacks_B)[:=]\s*(.*)$/.exec(l); if (!m) continue; const v = +m[2]; if (m[1] === 'cmd') cmd = m[2]; else if (m[1] === 'time_unit') unit = m[2].trim(); else if (m[1] === 'time') x.push(v); else if (m[1] === 'mem_heap_B') heap.push(v); else if (m[1] === 'mem_heap_extra_B') more.push(v); else stack.push(v); }
  const n = Math.min(x.length, heap.length); if (n < 2) throw new Error('This is not a memory recording'); const top = heap.reduce((a, v) => Math.max(a, v), 0), end = x[n - 1], [k, word] = end >= 2e6 && unit !== 'ms' ? [1e6, unit === 'B' ? 'Megabytes asked for so far' : 'Million instructions'] : [1, unit === 'ms' ? 'Milliseconds' : unit === 'B' ? 'Bytes asked for so far' : 'Instructions'], [q, tall] = top >= 2e6 ? [1e6, 'MB'] : top >= 2000 ? [1e3, 'KB'] : [1, 'Bytes'], X = Float64Array.from(x.slice(0, n), v => v / k); const series = [{ name: 'In use', x: X, y: Float64Array.from(heap.slice(0, n), v => v / q) }]; if (stack.some(v => v)) series.push({ name: 'Stacks', x: X, y: Float64Array.from(stack.slice(0, n), v => v / q) });
  return { view: { kind: 'chart', series, x: word, y: tall }, facts: { Program: cmd || undefined, 'Most at once': size(top), Snapshots: n } };
}
