// Microsoft Project. The file says itself where each field of a task lies, so one reader does for the versions since 2000.
import { Reader } from '../../core/bytes.ts';
import type { Bytes, Opened } from '../../core/types.ts';
import { streams } from '../publishing/ole.ts';
import { gantt, type Task } from './gantt.ts';

const TASK = 0x0b40, HOLDER = 0x0c40, EPOCH = Date.UTC(1983, 11, 31), KINDS = ['FF', 'FS', 'SF', 'SS'] as const, wide = new TextDecoder('utf-16le');
const time = (r: Reader, at: number) => { if (at < 0 || at + 4 > r.b.length) return; const m = r.seek(at).u16(), d = r.u16(); return d === 0xffff || d === 0 ? undefined : EPOCH + d * 864e5 + (m === 0xffff ? 0 : m) * 6000; };
/** Numbered blocks, one after another. */
function props(b: Bytes): Map<number, Bytes> { const r = new Reader(b), out = new Map<number, Bytes>(); if (b.length < 16) return out; const n = r.seek(12).u16(); r.seek(16); for (let i = 0; i < n && r.left >= 12; i++) { const s = r.u32(), k = r.u32(); r.skip(4); if (s > r.left) break; out.set(k, r.bytes(s)); if (r.pos & 1) r.skip(1); } return out; }
/** Where each field lies: in the fixed part at an offset, or in the loose part under a key. */
function places(b: Bytes | undefined, family: number) { const at = new Map<number, number>(), key = new Map<number, number>(); if (b) { const r = new Reader(b); for (let i = 0; i + 28 <= b.length; i += 28) { const off = r.seek(i + 4).u16(), k = r.u8(), id = r.seek(i + 12).u32(); if (id >>> 16 !== family) continue; if (off !== 0xffff) { if (!at.has(id & 0xffff)) at.set(id & 0xffff, off); } else key.set(id & 0xffff, k); } } return { at, key }; }
class Table {
  rows: Bytes[] = []; private vars = new Map<string, number>(); private data: Bytes; private v: number;
  constructor(files: Map<string, Uint8Array>, dir: string, v: number, usual: number) {
    this.v = v; const fixed = files.get(`${dir}/FixedData`) ?? new Uint8Array(), meta = files.get(`${dir}/FixedMeta`), vm = files.get(`${dir}/VarMeta`); this.data = files.get(`${dir}/Var2Data`) ?? new Uint8Array();
    if (meta && meta.length > 16) { const r = new Reader(meta), n = r.seek(8).u32(), n0 = meta.length - 16, size = n && n0 % n === 0 ? n0 / n : usual, off: number[] = []; if (size >= 8) for (let p = 16; p + 8 <= meta.length; p += size) off.push(r.seek(p + 4).u32()); const o = [...new Set(off)].filter(x => x < fixed.length).sort((a, b) => a - b); o.forEach((p, i) => this.rows.push(fixed.subarray(p, o[i + 1] ?? fixed.length))); }
    if (vm && vm.length >= 24) { const r = new Reader(vm), n = r.seek(8).u32(), size = v === 9 ? 8 : 12; r.seek(24); for (let i = 0; i < n && r.left >= size; i++) { if (v === 9) { const x = r.u32(); this.vars.set(`${x & 0xffffff}/${x >>> 24}`, r.u32()); } else { const u = r.u32(), o = r.u32(), k = r.u16(); r.skip(2); this.vars.set(`${u}/${k}`, o); } } }
  }
  text(uid: number, key: number) { const o = this.vars.get(`${uid}/${key}`); if (o === undefined || o + 4 > this.data.length) return ''; const r = new Reader(this.data, true, o), n = r.u32(); return n > r.left ? '' : wide.decode(r.bytes(n)).split('\0')[0]; }
}
export function mpp(b: Bytes): Opened {
  const files = streams(b), root = [...files.keys()].map(k => /^(\s*1(9|12|14))\/TBkndTask\//.exec(k)).find(m => m); if (!root) { if (files.has('   1/TBkndTask/FixFix   0')) return mpp8(files); if ([...files.keys()].some(k => /TBkndTask|^\s*1\/|Props8/.test(k))) throw new Error('This plan was saved by a version of Project from before 1998.'); throw new Error('not a Project file'); }
  const dir = root[1], v = +root[2], pr = props(files.get(`${dir}/Props`) ?? new Uint8Array()), t = places(pr.get(0x20014) ?? pr.get(0x3000014), TASK), h = places(pr.get(0x20015) ?? pr.get(0x3000015), HOLDER);
  if (!t.at.has(86) || !t.at.has(35)) throw new Error('This plan is locked with a password.');
  const tasks = new Table(files, `${dir}/TBkndTask`, v, 47), people = new Table(files, `${dir}/TBkndRsc`, v, 37), jobs = new Table(files, `${dir}/TBkndAssn`, v, 34), ties = files.get(`${dir}/TBkndCons/FixedData`), nameKey = v > 9 ? 14 : t.key.get(14) ?? 11, whoKey = v > 9 ? 1 : h.key.get(1) ?? 1, full = Math.max(t.at.get(86)!, t.at.get(23) ?? 0, t.at.get(35)!, t.at.get(36) ?? 0, t.at.get(29) ?? 0, t.at.get(160) ?? 0) + 4;
  const names = new Map<number, string>(); for (const r of people.rows) { const p = h.at.get(27) ?? 0; if (r.length < p + 4) continue; const id = new Reader(r, true, p).u32(); if (id && id < 1e7) names.set(id, people.text(id, whoKey)); }
  const who = new Map<number, string[]>(); for (const r of jobs.rows) { if (r.length < 12) continue; const x = new Reader(r, true, 4), k = x.u32(), n = names.get(x.u32()); if (n) { const l = who.get(k) ?? []; if (!l.includes(n)) l.push(n); who.set(k, l); } }
  const after = new Map<number, Task['after']>(); if (ties) for (let i = 0; i + 20 <= ties.length; i += 20) { const r = new Reader(ties, true, i + 4), from = r.u32(), to = r.u32(), kind = KINDS[r.u16()] ?? 'FS'; if (from === to || from > 1e7) continue; const l = after.get(to) ?? []; l.push({ id: String(from), kind }); after.set(to, l); }
  interface Row { uid: number; id: number; up: number; t: Task } const by = new Map<number, Row>(); let title = '';
  for (const b of tasks.rows) {
    if (b.length < full) continue; const r = new Reader(b), n = (f: number, d = 0) => { const p = t.at.get(f); return p === undefined || p + 4 > b.length ? d : r.seek(p).i32(); }, s = (f: number) => { const p = t.at.get(f); return p === undefined || p + 2 > b.length ? 0 : r.seek(p).u16(); }, uid = n(86, -1), id = n(23, -1); if (uid < 0 || uid > 1e7 || id < 0) continue; const name = tasks.text(uid, nameKey); if (!uid) { title = name; continue; }
    const start = time(r, t.at.get(35)!), end = time(r, t.at.get(36) ?? -1), len = n(29); if (!name && start === undefined) continue;
    by.set(uid, { uid, id, up: n(160, 0), t: { id: String(uid), name, level: 0, start, end, days: len >= 0 ? len / 4800 : undefined, done: Math.min(100, s(32)), milestone: len === 0, who: who.get(uid)?.join(', '), after: after.get(uid) } });
  }
  const list = [...by.values()].sort((a, b) => a.id - b.id), parents = new Set(list.map(r => r.up)); for (const r of list) { let p = by.get(r.up), d = 0; while (p && d < 60 && p !== r) { d++; p = by.get(p.up); } r.t.level = d; if (parents.has(r.uid)) { r.t.group = true; r.t.milestone = false; r.t.days = undefined; } }
  if (!list.length) return empty(title, names); return gantt({ name: title, tasks: list.map(r => r.t), facts: { People: names.size || undefined } });
}
/** A plan with people and no tasks, or with nothing yet. */
function empty(title: string, names: Map<number, string>): Opened {
  const l = [...names.values()].filter(Boolean); return l.length ? { view: { kind: 'table', sheets: [{ name: title || 'People', header: true, rows: [['People'], ...l.map(n => [n])] }] }, facts: { Tasks: 'None' } } : { view: { kind: 'text', text: 'This plan has no tasks and no people.' }, facts: { Title: title || undefined, Tasks: 'None' } };
}
/** Project 98: rows of a fixed size, and texts cut in pieces of 32 bytes that point to the next one. */
function mpp8(files: Map<string, Uint8Array>): Opened {
  const pick = (k: string, loose = false) => files.get(`   1/TBknd${k}/${loose ? 'FixDeferFix' : 'FixFix'}   0`) ?? new Uint8Array();
  const rows = (b: Bytes, ...sizes: number[]) => { const z = sizes.find(s => b.length % s === 0) ?? sizes[0]; return Array.from({ length: Math.floor(b.length / z) }, (_, i) => new Reader(b.subarray(i * z, i * z + z))); };
  const text = (b: Bytes, r: Reader, at: number) => { const r2 = new Reader(b); let o = -1 - r.seek(at).i32(), left = 0, room = 28; const out: Bytes[] = []; if (o <= 0 || o + 8 > b.length) return ''; let next = r2.seek(o).i32(); left = r2.u32(); o += 8; if (left > b.length) return ''; for (let i = 0; left > 0 && i < 65536; i++) { const n = Math.min(left, room, b.length - o); if (n <= 0) break; out.push(b.subarray(o, o + n)); left -= n; if (next <= 0 || next + 4 > b.length) break; o = next + 4; next = r2.seek(next).i32(); room = 32; } const all = new Uint8Array(out.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of out) { all.set(x, p); p += x.length; } return wide.decode(all.subarray(0, all.length & ~1)).split('\0')[0]; };
  const words = pick('Task', true), people = pick('Rsc', true), names = new Map<number, string>(), who = new Map<number, string[]>(), after = new Map<number, Task['after']>();
  for (const r of rows(pick('Rsc'), 196)) { const id = r.i32(); if (id > 0 && !r.seek(164).u16()) names.set(id, text(people, r, 156)); }
  for (const r of rows(pick('Assn'), 204, 238)) { const k = r.seek(16).i32(), n = names.get(r.i32()); if (n) { const l = who.get(k) ?? []; if (!l.includes(n)) l.push(n); who.set(k, l); } }
  for (const r of rows(pick('Cons'), 36)) { const from = r.seek(12).i32(), to = r.i32(), kind = KINDS[r.u16()] ?? 'FS'; if (r.seek(28).i32() || from === to || from < 1) continue; const l = after.get(to) ?? []; l.push({ id: String(from), kind }); after.set(to, l); }
  const list: { id: number; t: Task }[] = []; for (const r of rows(pick('Task'), 316, 366)) {
    const uid = r.i32(), id = r.i32(), gone = r.seek(272).u16(); if (uid < 1 || r.b[8] & 1 || !(gone & 0xc0) && gone & 3 && gone !== 0x31 && gone !== 0x203d) continue; const name = text(words, r, 264), len = r.seek(68).i32(), level = r.seek(48).u16();
    list.push({ id, t: { id: String(uid), name, level: Math.max(0, Math.min(60, level) - 1), start: time(r, 96), end: time(r, 20), days: len >= 0 ? len / 4800 : undefined, done: Math.min(100, r.seek(130).u16()), milestone: len === 0, who: who.get(uid)?.join(', '), after: after.get(uid) } });
  }
  list.sort((a, b) => a.id - b.id); list.forEach((x, i) => { if ((list[i + 1]?.t.level ?? 0) > x.t.level) { x.t.group = true; x.t.milestone = false; x.t.days = undefined; } });
  if (!list.length) return empty('', names); return gantt({ name: '', tasks: list.map(r => r.t), facts: { People: names.size || undefined } });
}
