// What git keeps: whole histories in one file, the list of what is staged, and the small files that steer it.
import { ascii, concat, inflate, Reader as Cursor } from '../../core/bytes.ts';
import type { Bytes, Cell, Entry, Opened } from '../../core/types.ts';
import { also, count, cut, esc, fail, grid, mono, page, row, source, table, text, type Facts, type Reader } from './kit.ts';

type Kind = 'commit' | 'tree' | 'blob' | 'tag'; const KINDS: Record<number, Kind> = { 1: 'commit', 2: 'tree', 3: 'blob', 4: 'tag' };
interface Thing { kind: Kind; data: Uint8Array }
const hex = (b: Bytes) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const utf = new TextDecoder();

/* A pack does not say how long each packed piece is, and the system's own inflate does not tell where it stopped. */
const LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0], DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], DX = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13], ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
interface Code { t: Uint16Array; bits: number }
function build(len: number[]): Code {
  let bits = 1; for (const l of len) if (l > bits) bits = l; const t = new Uint16Array(1 << bits), n = new Array<number>(17).fill(0), next = new Array<number>(17).fill(0); for (const l of len) if (l) n[l]++; for (let i = 1, c = 0; i <= 16; i++) { c = (c + (i > 1 ? n[i - 1] : 0)) << 1; next[i] = c; }
  len.forEach((l, s) => { if (!l) return; let c = next[l]++, r = 0; for (let i = 0; i < l; i++) { r = r << 1 | c & 1; c >>= 1; } for (; r < t.length; r += 1 << l) t[r] = s << 4 | l; }); return { t, bits };
}
let fixed: [Code, Code] | undefined;
/** The piece that starts at b[0], and how many bytes it took. */
function unzlib(b: Bytes, size: number): [Uint8Array, number] {
  const bad = (): never => { throw new Error('damaged'); }; if (b.length < 6 || (b[0] << 8 | b[1]) % 31 || (b[0] & 15) !== 8 || b[1] & 32) bad(); const out = new Uint8Array(size); let n = 0, p = 2, hold = 0, have = 0;
  const need = (k: number) => { while (have < k) { hold |= (p < b.length ? b[p] : 0) << have; if (p++ > b.length + 4) bad(); have += 8; } }, take = (k: number) => { if (!k) return 0; need(k); const v = hold & (1 << k) - 1; hold >>>= k; have -= k; return v; }, sym = (c: Code) => { need(c.bits); const e = c.t[hold & (1 << c.bits) - 1]; if (!e) bad(); hold >>>= e & 15; have -= e & 15; return e >> 4; };
  for (let last = 0; !last;) {
    last = take(1); const kind = take(2); if (kind === 3) bad();
    if (!kind) { p -= have >> 3; hold = have = 0; const l = b[p] | b[p + 1] << 8; p += 4; if (p + l > b.length || n + l > size) bad(); out.set(b.subarray(p, p + l), n); n += l; p += l; continue; }
    let lit: Code, dist: Code; if (kind === 1) [lit, dist] = fixed ??= [build(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)), build(new Array<number>(30).fill(5))];
    else { const hl = take(5) + 257, hd = take(5) + 1, hc = take(4) + 4, cl = new Array<number>(19).fill(0); for (let i = 0; i < hc; i++) cl[ORDER[i]] = take(3); const c = build(cl), len: number[] = []; while (len.length < hl + hd) { const s = sym(c); if (s < 16) len.push(s); else { const v = s === 16 ? len.at(-1) ?? bad() : 0; for (let k = s === 16 ? 3 + take(2) : s === 17 ? 3 + take(3) : 11 + take(7); k--;) len.push(v); } } lit = build(len.slice(0, hl)); dist = build(len.slice(hl, hl + hd)); }
    for (;;) { const s = sym(lit); if (s < 256) { if (n >= size) bad(); out[n++] = s; } else if (s === 256) break; else { if (s > 285) bad(); const l = LB[s - 257] + take(LX[s - 257]), d = sym(dist); if (d > 29) bad(); const o = DB[d] + take(DX[d]); if (o > n || n + l > size) bad(); for (let i = 0; i < l; i++, n++) out[n] = out[n - o]; } }
  }
  p -= have >> 3; if (n !== size || p + 4 > b.length) bad(); return [out, p + 4];
}
function delta(base: Uint8Array, d: Uint8Array): Uint8Array {
  let p = 0; const v = () => { let r = 0, m = 1, c; do { c = d[p++]; r += (c & 127) * m; m *= 128; } while (c & 128); return r; }; if (v() !== base.length) throw new Error('damaged'); const n = v(); if (n > 5e8) throw new Error('too large'); const out = new Uint8Array(n); let at = 0;
  while (p < d.length) { const c = d[p++]; if (c & 128) { let o = 0, l = 0; for (let i = 0; i < 4; i++) if (c & 1 << i) o += d[p++] * 2 ** (8 * i); for (let i = 0; i < 3; i++) if (c & 16 << i) l += d[p++] << 8 * i; l ||= 65536; if (o + l > base.length || at + l > n) throw new Error('damaged'); out.set(base.subarray(o, o + l), at); at += l; } else if (c) { if (at + c > n) throw new Error('damaged'); out.set(d.subarray(p, p + c), at); p += c; at += c; } else throw new Error('damaged'); }
  return out;
}
const sha = async (kind: string, data: Uint8Array, wide: boolean) => hex(new Uint8Array(await crypto.subtle.digest(wide ? 'SHA-256' : 'SHA-1', concat([new TextEncoder().encode(`${kind} ${data.length}\0`), data]) as BufferSource)));

interface Store { things: Map<string, Thing>; missing: number; total: number; cut: boolean }
/** Every object of a pack, with the changes written on top of others put back together. */
async function unpack(b: Bytes, wide = false): Promise<Store> {
  const r = new Cursor(b, false); if (r.str(4) !== 'PACK') fail('This is not a git pack'); const v = r.u32(), total = r.u32(); if (v !== 2 && v !== 3) fail('This git pack is of a kind nobody has used yet'); const w = wide ? 32 : 20;
  const things = new Map<string, Thing>(), at = new Map<number, Thing>(), wait: { at: number; ref: string | number; d: Uint8Array }[] = []; let short = false, room = 0;
  for (let i = 0; i < total; i++) {
    const p0 = r.pos; try {
      let c = r.u8(); const t = c >> 4 & 7; let size = c & 15, m = 16; while (c & 128) { c = r.u8(); size += (c & 127) * m; m *= 128; } if ((room += size) > 1.2e9 || size > 1e9) throw new Error('too large'); if (size > r.left * 1100 + 1000) throw new Error('damaged');
      let ref: string | number = ''; if (t === 6) { c = r.u8(); let o = c & 127; while (c & 128) { c = r.u8(); o = (o + 1) * 128 + (c & 127); } ref = p0 - o; } else if (t === 7) ref = hex(r.bytes(w)); else if (!KINDS[t]) throw new Error('damaged');
      const [d, used] = unzlib(b.subarray(r.pos), size); r.skip(used); if (t < 5) { const o = { kind: KINDS[t], data: d }; at.set(p0, o); things.set(await sha(o.kind, d, wide), o); } else wait.push({ at: p0, ref, d });
    } catch { short = true; break; }
  }
  let left = wait; for (let go = true; go && left.length;) { go = false; const next: typeof wait = []; for (const x of left) { const base = typeof x.ref === 'number' ? at.get(x.ref) : things.get(x.ref); if (!base) { next.push(x); continue; } try { const o = { kind: base.kind, data: delta(base.data, x.d) }; if ((room += o.data.length) > 1.5e9) fail('This pack is too large to open'); at.set(x.at, o); things.set(await sha(o.kind, o.data, wide), o); go = true; } catch { short = true; } } left = next; }
  if (!things.size && total) fail(short ? 'This git pack is damaged' : 'This pack only holds changes to files kept elsewhere'); return { things, missing: left.length, total, cut: short };
}
interface Commit { id: string; tree: string; parents: string[]; who: string; when: number; zone: string; title: string; body: string }
function commit(id: string, d: Uint8Array): Commit {
  const s = utf.decode(d), i = s.indexOf('\n\n'), h = s.slice(0, i < 0 ? s.length : i), a = /^author (.*?) ?<[^>]*> (-?\d+) ([-+]\d{4})/m.exec(h), m = i < 0 ? '' : s.slice(i + 2).trim(), n = m.indexOf('\n'); return { id, tree: /^tree (\w+)/m.exec(h)?.[1] ?? '', parents: [...h.matchAll(/^parent (\w+)/gm)].map(x => x[1]), who: a?.[1] ?? '', when: +(a?.[2] ?? 0) * 1000, zone: a?.[3] ?? '', title: n < 0 ? m : m.slice(0, n), body: n < 0 ? '' : m.slice(n).trim() };
}
function files(s: Store, root: string, w: number): { entries: Entry[]; ids: Map<string, string>; gone: number } {
  const entries: Entry[] = [], ids = new Map<string, string>(); let gone = 0; const walk = (id: string, at: string, deep: number) => {
    const t = s.things.get(id); if (!t || t.kind !== 'tree') { gone++; return; } if (deep > 200 || entries.length > 300000) return; const d = t.data; let p = 0;
    while (p < d.length) { const sp = d.indexOf(32, p), z = d.indexOf(0, sp); if (sp < 0 || z < 0 || z + w >= d.length + 1) break; const mode = ascii(d, p, sp - p), name = utf.decode(d.subarray(sp + 1, z)), k = hex(d.subarray(z + 1, z + 1 + w)); p = z + 1 + w; const path = at + name; if (mode === '40000') { entries.push({ path, dir: true }); walk(k, path + '/', deep + 1); } else if (mode === '160000') entries.push({ path, dir: true }); else { const o = s.things.get(k); entries.push({ path, size: o?.data.length }); ids.set(path, k); } }
  }; walk(root, '', 0); return { entries, ids, gone };
}
const day = (t: number) => t ? new Date(t).toISOString().slice(0, 10) : '';
/** Newest first, with the lines between them drawn the way git log --graph would. */
function history(all: Commit[], names: Map<string, string[]>): string {
  const by = new Map(all.map(c => [c.id, c])), kids = new Map<string, number>(); for (const c of all) for (const p of c.parents) kids.set(p, (kids.get(p) ?? 0) + 1);
  const out: Commit[] = [], ready = all.filter(c => !kids.get(c.id)).sort((a, b) => a.when - b.when); while (ready.length) { const c = ready.pop()!; out.push(c); for (const p of c.parents) { const n = kids.get(p)! - 1; kids.set(p, n); const o = by.get(p); if (!n && o) { let i = ready.length; while (i && ready[i - 1].when > o.when) i--; ready.splice(i, 0, o); } } }
  const HUE = ['#0a6cff', '#e5484d', '#1f9d55', '#c98500', '#8250df', '#0f8a8a', '#d6409f', '#8a6d5b'], X = 14, H = 44; let lanes: (string | null)[] = []; const rows: string[] = [], shown = out.slice(0, 3000);
  for (const c of shown) {
    let me = lanes.indexOf(c.id); const fresh = me < 0; if (fresh) { me = lanes.indexOf(null); if (me < 0) me = lanes.push(null) - 1; } const before = [...lanes], after = lanes.map(l => l === c.id ? null : l), ps = c.parents.filter(p => by.has(p)), to: number[] = [];
    ps.forEach((p, i) => { let l = after.indexOf(p); if (l < 0) { l = i === 0 ? me : after.indexOf(null); if (l < 0) l = after.push(null) - 1; after[l] = p; } to.push(l); });
    const x = (l: number) => 9 + l * X, hue = (l: number) => HUE[l % HUE.length]; let g = ''; before.forEach((b, l) => { if (!b && !(l === me && !fresh)) return; if (b === c.id || l === me) { if (!(fresh && l === me)) g += `<path d="M${x(l)} 0C${x(l)} ${H / 4} ${x(me)} ${H / 4} ${x(me)} ${H / 2}" stroke="${hue(l)}"/>`; } else g += `<path d="M${x(l)} 0V${H}" stroke="${hue(l)}"/>`; });
    to.forEach(l => { g += `<path d="M${x(me)} ${H / 2}C${x(me)} ${H * .75} ${x(l)} ${H * .75} ${x(l)} ${H}" stroke="${hue(l === me ? me : l)}"/>`; }); lanes = after; while (lanes.length && !lanes.at(-1)) lanes.pop(); const wide = Math.min(16, Math.max(before.length, after.length, me + 1));
    rows.push(`<div class="c"><svg width="${wide * X + 8}" height="${H}" viewBox="0 0 ${wide * X + 8} ${H}" fill="none" stroke-width="2">${g}<circle cx="${x(me)}" cy="${H / 2}" r="${c.parents.length > 1 ? 3.5 : 4.5}" fill="${hue(me)}"/></svg><div class="t"><b>${(names.get(c.id) ?? []).map(n => `<span class="tag pub">${esc(n)}</span> `).join('')}${esc(cut(c.title || 'No message', 160))}</b><span>${esc(c.who)}, ${day(c.when)}</span></div>${mono(c.id.slice(0, 7))}</div>`);
  }
  return rows.join('') + (out.length > shown.length ? `<p class="sub">And ${count(out.length - shown.length, 'older commit')}.</p>` : '');
}
const LOG = '.doc { max-width: 52em; } .c { display: flex; align-items: center; gap: .6em; height: 44px; content-visibility: auto; contain-intrinsic-size: auto 44px; } .c svg { flex: none; max-width: none; border-radius: 0; filter: none !important; } .c .t { flex: 1; min-width: 0; line-height: 1.35; } .c b { display: block; font-weight: 500; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .c .t > span { color: var(--soft); font-size: .81em; } .c > .m { color: var(--faint); font-size: .78em; }';

function show(s: Store, heads: [string, string][], wide: boolean, more: Facts, what: string): Opened {
  const all = [...s.things].filter(([, t]) => t.kind === 'commit').map(([id, t]) => commit(id, t.data)), names = new Map<string, string[]>(), w = wide ? 32 : 20;
  for (const [n, id] of heads) { const o = s.things.get(id), k = o?.kind === 'tag' ? /^object (\w+)/m.exec(utf.decode(o.data))?.[1] ?? id : id; if (n !== 'HEAD' || heads.length === 1) names.set(k, [...names.get(k) ?? [], n.replace(/^refs\/(heads|tags|remotes)\//, '')]); }
  const kids = new Set(all.flatMap(c => c.parents)), pick = heads.find(([n]) => n === 'HEAD') ?? heads.find(([n]) => /\/(main|master|trunk)$/.test(n)) ?? heads[0]; let id: string | undefined = pick?.[1]; const o = id && s.things.get(id); if (o && o.kind === 'tag') id = /^object (\w+)/m.exec(utf.decode(o.data))?.[1];
  const top = all.find(c => c.id === id) ?? all.filter(c => !kids.has(c.id)).sort((a, b) => b.when - a.when)[0] ?? all[0], f = top ? files(s, top.tree, w) : null, first = all.reduce((a, c) => Math.min(a, c.when || Infinity), Infinity);
  const facts: Facts = { Commits: all.length ? all.length.toLocaleString('en-US') : undefined, From: Number.isFinite(first) ? day(first) : undefined, To: day(all.reduce((a, c) => Math.max(a, c.when), 0)) || undefined, People: new Set(all.map(c => c.who)).size || undefined, ...more, Damaged: s.cut ? 'Only a part could be read' : undefined, Missing: s.missing ? `${count(s.missing, 'item')} that build on files kept elsewhere` : undefined };
  const log = all.length ? page(`<h1>${esc(what)}</h1><p class="lede">${count(all.length, 'commit')}</p>${history(all, names)}`, LOG) : null, loose = (): { entries: Entry[]; ids: Map<string, string> } => { const ids = new Map<string, string>(), entries: Entry[] = []; for (const [k, t] of s.things) if (t.kind === 'blob') { ids.set(k.slice(0, 12), k); entries.push({ path: k.slice(0, 12), size: t.data.length }); } return { entries, ids }; };
  const g = f && f.ids.size ? f : loose(), read = (p: string) => s.things.get(g.ids.get(p) ?? '')?.data ?? fail('This file is not kept here, only its name');
  if (!g.entries.length && !log) fail('There is nothing in this pack that can be shown alone');
  return g.entries.length ? { view: { kind: 'files', entries: g.entries }, read, facts, also: log ? [{ name: 'History', view: log }] : undefined } : { view: log!, facts };
}

async function index(b: Bytes): Promise<Opened> {
  const r = new Cursor(b, false, 4), v = r.u32(), n = r.u32(); if (v < 2 || v > 4 || n > b.length / 8) fail('This is not a git index'); const out: Cell[][] = []; let last = new Uint8Array(0), wide = false, total = 0;
  // Nothing in the header tells which hash is used; the second entry only makes sense with the right one.
  if (n > 0) { const ok = (w: number) => { const f = 12 + 40 + w + 2, z = b.indexOf(0, f); return z > f && ((b[f - 2] << 8 | b[f - 1]) & 4095) === Math.min(4095, z - f); }; wide = !ok(20) && ok(32); } const w = wide ? 32 : 20, KIND: Record<number, string> = { 8: '', 10: 'Link', 14: 'Other repository' };
  for (let i = 0; i < n; i++) {
    const at = r.pos; r.skip(8); const m = r.u32(); r.skip(12); const mode = r.u32(); r.skip(8); const size = r.u32(), id = hex(r.bytes(w)), fl = r.u16(); if (v >= 3 && fl & 0x4000) r.skip(2); let name: Uint8Array;
    if (v === 4) { let c = r.u8(), back = c & 127; while (c & 128) { c = r.u8(); back = (back + 1) * 128 + (c & 127); } const z = b.indexOf(0, r.pos); if (z < 0 || back > last.length) fail('This git index is damaged'); name = concat([last.subarray(0, last.length - back), b.subarray(r.pos, z)]); r.seek(z + 1); last = name as Uint8Array<ArrayBuffer>; }
    else { const z = b.indexOf(0, r.pos); if (z < 0) fail('This git index is damaged'); name = b.slice(r.pos, z); r.seek(at + (z - at + 8 & ~7)); }
    total += size; out.push([utf.decode(name), size, m ? new Date(m * 1000).toISOString().slice(0, 16).replace('T', ' ') : '', ['', 'Common ancestor', 'Ours', 'Theirs'][fl >> 12 & 3], KIND[mode >> 12] ?? (mode & 73 ? 'Program' : ''), id.slice(0, 10)]); if (!KIND[mode >> 12] && mode & 73) out.at(-1)![4] = 'Program';
  }
  const clash = out.filter(x => x[3]).length; return { view: { kind: 'table', sheets: [table('Staged files', ['File', 'Size', 'Changed', 'In conflict', 'Kind', 'Content'], out)] }, facts: { Files: n.toLocaleString('en-US'), 'In conflict': clash || undefined, Together: `${(total / 1e6).toFixed(1)} MB` } };
}
function packIndex(b: Bytes): Opened {
  const r = new Cursor(b, false); const rows: Cell[][] = []; if (r.u32() !== 0xff744f63 || r.u32() !== 2) fail('This is not an index of a git pack'); const fan = Array.from({ length: 256 }, () => r.u32()); const n = fan[255]; if (n * 28 > b.length || fan.some((x, i) => i && x < fan[i - 1])) fail('This index of a git pack is damaged');
  const w = b.length - 1072 - 28 * n !== 0 && b.length - 1096 - 40 * n >= 0 && (b.length - 1096 - 40 * n) % 8 === 0 ? 32 : 20, ids = r.pos, off = ids + n * (w + 4), big = off + n * 4; for (let i = 0; i < n; i++) { r.seek(off + i * 4); let o = r.u32(); if (o & 0x80000000) { r.seek(big + (o & 0x7fffffff) * 8); o = r.u64(); } rows.push([hex(b.subarray(ids + i * w, ids + i * w + w)), o]); }
  const order = [...rows].sort((x, y) => (x[1] as number) - (y[1] as number)); order.forEach((x, i) => { x[2] = i + 1 < order.length ? (order[i + 1][1] as number) - (x[1] as number) : null; }); return { view: { kind: 'table', sheets: [table('Objects', ['Object', 'Starts at', 'Packed size'], order)] }, facts: { Objects: n.toLocaleString('en-US'), Note: 'The contents are in the pack beside it' } };
}

/* The small files. */
const SAY: Record<string, string> = { indent_style: 'Indent with', indent_size: 'Indent by', tab_width: 'Tab width', end_of_line: 'Line ends', charset: 'Letters', trim_trailing_whitespace: 'Trim line ends', insert_final_newline: 'End with a new line', max_line_length: 'Longest line' };
const WORD: Record<string, string> = { space: 'Spaces', tab: 'Tabs', lf: 'Unix', crlf: 'Windows', cr: 'Old Mac', true: 'Yes', false: 'No', unset: 'Not set', 'utf-8': 'UTF-8', 'utf-8-bom': 'UTF-8 with mark', off: 'No limit' };
function editorconfig(s: string): Opened {
  const parts: { glob: string; o: Map<string, string> }[] = []; let root = false, now: Map<string, string> | null = null, any = false;
  for (const raw of s.split('\n')) { const l = raw.trim(); if (!l || /^[#;]/.test(l)) continue; const h = /^\[(.+)\]\s*$/.exec(l), kv = /^([^=:]+?)\s*[=:]\s*(.*?)(?:\s+[#;].*)?$/.exec(l); if (h) parts.push({ glob: h[1], o: now = new Map() }); else if (kv) { const k = kv[1].toLowerCase(); any = true; if (now) now.set(k, kv[2]); else if (k === 'root') root = kv[2].toLowerCase() === 'true'; } } if (!any) fail('There are no rules in this file');
  const used = [...new Set(parts.flatMap(p => [...p.o.keys()]))], cols = [...Object.keys(SAY).filter(k => used.includes(k)), ...used.filter(k => !SAY[k] && parts.length && parts.filter(p => p.o.has(k)).length && used.length < 14)], rest = used.filter(k => !cols.includes(k));
  const rows = parts.map(p => [p.glob === '*' ? 'Everything' : p.glob, ...cols.map(k => { const v = p.o.get(k); return v === undefined ? '' : WORD[v.toLowerCase()] ?? v; })]), sheets = [table('Style', ['Files', ...cols.map(k => SAY[k] ?? k)], rows)]; if (rest.length) sheets.push(table('Other rules', ['Files', 'Rule', 'Value'], parts.flatMap(p => rest.filter(k => p.o.has(k)).map(k => [p.glob, k, p.o.get(k)!]))));
  return { view: { kind: 'table', sheets }, facts: { Kinds: count(parts.length, 'kind') + ' of files', Outer: root ? 'Rules from folders above are not used' : undefined }, also: also(s, 'ini') };
}
function owners(s: string): Opened {
  let part = ''; const rows: Cell[][] = []; for (const raw of s.split('\n')) { const l = raw.replace(/(^|\s)#.*$/, '').trim(); if (!l) continue; const h = /^\^?\[([^\]]+)\](?:\[\d+\])?\s*(.*)$/.exec(l); if (h && !/[/*]/.test(h[1])) { part = h[1]; continue; } const p = l.match(/(?:\\\s|\S)+/g) ?? []; rows.push([p[0] === '*' ? 'Everything' : p[0]!.replace(/\\ /g, ' '), p.slice(1).join(', ') || 'Nobody', part]); }
  if (!rows.length) fail('Nobody is named in this file'); if (!rows.some(r => /@/.test(String(r[1])))) fail('This is not a list of owners'); return { view: { kind: 'table', sheets: [table('Owners', ['Files', 'Looked after by', 'Part'], rows)] }, facts: { Rules: rows.length, Owners: new Set(rows.flatMap(r => String(r[1]).split(', ')).filter(x => x.includes('@'))).size }, also: also(s, 'codeowners') };
}
function modules(s: string): Opened {
  const out: Record<string, string>[] = []; for (const l of s.split('\n')) { const h = /^\s*\[submodule\s+"(.+)"\]/.exec(l), kv = /^\s*(\w+)\s*=\s*(.*)$/.exec(l); if (h) out.push({ name: h[1] }); else if (kv && out.length) out.at(-1)![kv[1]] = kv[2]; } if (!out.length) fail('No repositories are named in this file');
  return { view: { kind: 'table', sheets: [table('Repositories inside', ['Folder', 'Comes from', 'Branch', 'Name'], out.map(o => [o.path ?? o.name, o.url ?? '', o.branch ?? '', o.name === o.path ? '' : o.name]))] }, facts: { Repositories: out.length }, also: also(s, 'ini') };
}
function config(s: string): Opened {
  const parts = new Map<string, [string, string][]>(); let now: [string, string][] | null = null; const lines = s.replace(/\\\n/g, ' ').split('\n');
  for (const raw of lines) { const l = raw.trim(); if (!l || /^[#;]/.test(l)) continue; const h = /^\[\s*([\w.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\](.*)$/.exec(l), kv = /^([A-Za-z][\w-]*)\s*(?:=\s*(.*))?$/.exec(h ? h[3].trim() : l); if (h) { const k = h[1].toLowerCase() + (h[2] !== undefined ? ` "${h[2]}"` : ''); if (!parts.has(k)) parts.set(k, []); now = parts.get(k)!; } if (kv && now) now.push([kv[1], (kv[2] ?? 'true').replace(/\s+[#;].*$/, m => /"/.test(m) ? m : '').replace(/^"(.*)"$/, '$1').replace(/\\(["\\])/g, '$1')]); else if (!h) fail('This is not a git config'); }
  if (!parts.size) fail('This is not a git config'); const SECRET = /token|password|secret|passw/i, NAME: Record<string, string> = { user: 'You', alias: 'Shortcuts', core: 'Basics', color: 'Colours' }, first = ['user', 'alias'];
  const say = (k: string) => { const m = /^(\w+) "(.*)"$/.exec(k); return m ? ({ remote: `Remote ${m[2]}`, branch: `Branch ${m[2]}`, url: `Instead of ${m[2]}`, includeif: `Only when ${m[2]}` } as Record<string, string>)[m[1]] ?? `${m[1]} ${m[2]}` : NAME[k] ?? k[0].toUpperCase() + k.slice(1); };
  const html = [...parts].filter(p => p[1].length).sort((a, b) => (first.indexOf(b[0]) - first.indexOf(a[0])) || 0).map(([k, v]) => `<h2>${esc(say(k))}</h2>${grid(v.map(([a, x]) => row([k === 'alias' ? mono(`git ${a}`) : esc(a.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()), 'fit sub'], SECRET.test(a) ? '<span class="sub">Hidden</span>' : k === 'alias' ? `<code>${esc(x.startsWith('!') ? x.slice(1).trim() : `git ${x}`)}</code>` : esc(x.replace(/(\/\/[^/:@\s]+:)[^@\s]+@/, '$1…@')))))}`).join('');
  return { view: page(html, 'h2 { font-size: 1.2em !important; margin-top: 1.8em !important; } td code { background: none; padding: 0; }'), facts: { Shortcuts: parts.get('alias')?.length }, also: /token|password|secret|passw|:\/\/[^/\s]*:[^@/\s]+@/i.test(s) ? undefined : also(s, 'ini') };
}
function attributes(s: string): Opened {
  const rows: Cell[][] = [], SAYS: Record<string, string> = { text: 'Text', '-text': 'Left as it is', 'text=auto': 'Text, when it looks like text', binary: 'Not text', '-diff': 'Changes not shown', 'eol=lf': 'Unix line ends', 'eol=crlf': 'Windows line ends', 'export-ignore': 'Left out of downloads', 'linguist-generated': 'Made by a program', 'linguist-generated=true': 'Made by a program', 'linguist-vendored': 'Somebody else’s code', 'linguist-vendored=true': 'Somebody else’s code', 'linguist-documentation': 'Documentation', 'filter=lfs': 'Kept in large file storage', 'merge=union': 'Both sides kept when merging', '-merge': 'Never merged', 'merge=ours': 'Ours kept when merging', 'merge=binary': 'Never merged by itself' };
  for (const raw of s.split('\n')) { const l = raw.trim(); if (!l || l[0] === '#' || l.startsWith('[attr]')) continue; const p = l.match(/"(?:[^"\\]|\\.)*"|\S+/g) ?? []; if (p.length < 2) continue; const a = p.slice(1), lfs = a.includes('filter=lfs'); rows.push([p[0] === '*' ? 'Everything' : p[0]!.replace(/^"|"$/g, ''), a.filter(x => !lfs || !/^(diff|merge)=lfs$|^-text$/.test(x)).map(x => SAYS[x] ?? (/^diff=/.test(x) ? `Compared as ${x.slice(5)}` : /^linguist-language=/.test(x) ? `Counted as ${x.slice(18)}` : /^working-tree-encoding=/.test(x) ? `Written in ${x.slice(22)}` : x)).join(', ')]); }
  if (!rows.length) fail('There are no rules in this file'); return { view: { kind: 'table', sheets: [table('Rules', ['Files', 'Treated as'], rows)] }, facts: { Rules: rows.length }, also: also(s, 'ini') };
}

const read: Reader = async (id, { name, bytes: b }): Promise<Opened> => {
  switch (id) {
    case 'git-bundle': {
      const wide = /object-format=sha256/.test(ascii(b, 0, 400)); let p = b.indexOf(10) + 1; const heads: [string, string][] = [], need: string[] = []; for (;;) { const e = b.indexOf(10, p); if (e < 0) fail('This git bundle is damaged'); const l = utf.decode(b.subarray(p, e)); p = e + 1; if (!l) break; if (l[0] === '@') { if (/^@filter/.test(l)) need.push('filter'); continue; } if (l[0] === '-') need.push(l.slice(1, 11)); else { const m = /^([\da-f]{40,64}) (.+)$/.exec(l); if (m) heads.push([m[2], m[1]]); } if (heads.length > 200000) break; }
      const s = await unpack(b.subarray(p), wide), n = name.replace(/\.(bundle|gitbundle|git)$/i, ''); return show(s, heads, wide, { Branches: heads.filter(h => /^refs\/heads/.test(h[0])).length || undefined, Tags: heads.filter(h => /^refs\/tags/.test(h[0])).length || undefined, 'Builds on': need.length ? 'An older copy of the same repository' : undefined }, n);
    }
    case 'git-pack': return show(await unpack(b), [], false, {}, 'History');
    case 'git-index': return index(b);
    case 'git-pack-index': return packIndex(b);
    case 'git-object': { const d = await inflate(b, 'deflate', 2e8), z = d.indexOf(0), m = /^(commit|tree|blob|tag) (\d+)$/.exec(ascii(d, 0, Math.min(40, Math.max(0, z)))); if (!m) fail('This is not a git object'); const kind = m![1] as Kind, x = d.subarray(z + 1), s: Store = { things: new Map([['x', { kind, data: x }]]), missing: 0, total: 1, cut: x.length < +m![2] }; if (kind === 'tree') return { view: { kind: 'files', entries: files(s, 'x', 20).entries.filter(e => !e.dir || !e.path.includes('/')) }, read: () => fail('This file is not kept here, only its name'), facts: { Kind: 'A folder as git keeps it' } }; if (kind === 'blob' && x.subarray(0, 8000).includes(0)) return { view: { kind: 'files', entries: [{ path: 'contents', size: x.length }] }, read: () => x, facts: { Kind: 'A file as git keeps it' } }; return { view: source(utf.decode(x)), facts: { Kind: kind === 'commit' ? 'A commit as git keeps it' : kind === 'tag' ? 'A tag as git keeps it' : 'A file as git keeps it' } }; }
    case 'editorconfig': return editorconfig(text(b)); case 'codeowners': return owners(text(b)); case 'gitmodules': return modules(text(b)); case 'gitconfig': return config(text(b)); case 'gitattributes': return attributes(text(b));
    case 'gitignore': { const s = text(b), rules = s.split('\n').filter(l => l.trim() && l[0] !== '#'); return { view: source(s, 'codeowners'), facts: { Leaves: `${count(rules.filter(l => l[0] !== '!').length, 'kind')} of files out`, Keeps: rules.filter(l => l[0] === '!').length ? `${rules.filter(l => l[0] === '!').length} all the same` : undefined } }; }
  } return fail('unknown');
};
export default read;
