// Outlook's whole mailbox in one file: a small database. Pages of two trees find nodes and blocks; each node holds a heap with properties or a table.
import { inflate, Reader } from '../../core/bytes.ts';
import { near } from '../../core/far.ts';
import type { Bytes, Entry, Far, Opened } from '../../core/types.ts';
import { endOf, file, kindOf, saved, sender, subject, type Item, type Props, type Value } from './mapi.ts';
import { named, value } from './msg.ts';
import { inbox, ROWS, type Row } from './inbox.ts';
import { Names, page, safe, unb64, wall } from './text.ts';

const KEYS = unb64('QTYTYqghbrv0FswEf2ToXR7yyyp0xV410pVHnpYtmohMfYQ/26wxtkhf9sTYOYvnIzs4jsjB3yWxIKVGYE6c+6rTVlFFfFUAB8krnYWbCaCPrbMPY6uJS9enFVpxZkK/JkprmPrqd1OycAUs/Vk6hn7OBuuCeFfHjUOvtBzUW83i6SdPwwhygM+w7/Uobb4wTTSS1Q48IjLl5PmfwtEKgRLh7pGDduOX5mGKF3mkt9yQelyMAqbKad5QGhGTuVKHWPztHTdJG2rgKTOZvWzZlPNAVG/wxnO41j5lGEQf3WcQ8QwZ7K4DoRR7qQv/+KPAogH3LrwkaHUN/rovtdDaPRRTD1azyHqc62VIFxYVnwLMVHyDAA0MC6JiqHbb2e3HxaTcrIV01tCnm66alnFmw2OZuN1zko6EfaVe0V2TsVdRUICJUpRPTgprvI1/bkdGQUBEARHLAz/39OGpjzw6+fvwGTCCCS7JnaCGSe5vTW3ELYE0JYcbiKr8BqESOP1MQnJkEzckanV3Q//mtEs2XOTYNT1FuSzstzErKQdoow5pexieITm+KBpbePUjyiqwrz7+BIzn5ZgyldP2Suim6unz1S9wIPIfBWetVRDOzeMnO9q618Im1JEd0hwiM/j68Vrvz5C2i7W9wL8Ilx5s4mHgxsFZq7tY3l/fYHl+sopH8bTmC2pySIVOnuvi+JRT4LugAuhaCavb47rGfMMQ3TkFljD1N2CCjMkTSmsd8/uPJpfKkRcBxDItbjGV/9kj0QBeedxEOxooxWFXIJA9g7lDvmfSRkJ2wG1bfrIPFik8qQNUDdpd3/a3x2LNjQbTaVyG1hT3pWZ1rLHpRSFwDIefdKQiTG+/H1aqLrN4M1Cwo5K8zxkcp2PLHk0+SxubT+fw7q06tVkE6kBVJVHleok4aFJ7/Ceu1736B/TMjl/vNZyEKxXVdzRJthIKf3GI/Z0YQX2T2Fgszv4kr964NsihgKaZmKgvDoFlc+TCoorU4RHQCIsq8u2aZD/BbPns'), R = KEYS.subarray(0, 256), S = KEYS.subarray(256, 512), I = KEYS.subarray(512);
interface Sub { data: number; sub: number } interface Node extends Sub { nid: number; up: number }
interface Block { at: number; size: number; full: number }
const LONG = new Set([0x1e, 0x1f, 0x102, 0xd]), EIGHT = new Set([5, 6, 7, 0x14, 0x40]);

/** Numbers from anywhere in the file, through a window that moves along. */
class Look {
  readonly f: Far; private at = 0; private v: DataView = new DataView(new ArrayBuffer(0)); constructor(f: Far) { this.f = f; }
  private go(p: number, n: number) { if (!(p >= this.at && p + n <= this.at + this.v.byteLength)) { const from = Math.floor(p / 8192) * 8192, b = this.f.get(from, 16384); this.at = from; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); } return p - this.at; }
  getUint8(p: number) { const o = this.go(p, 1); return this.v.getUint8(o); }
  getUint16(p: number, le?: boolean) { const o = this.go(p, 2); return this.v.getUint16(o, le); }
  getUint32(p: number, le?: boolean) { const o = this.go(p, 4); return this.v.getUint32(o, le); }
}
export class Pst {
  readonly f: Far; readonly v: Look; readonly wide: boolean; readonly big: boolean; readonly crypt: number; nodes = new Map<number, Node>(); names = new Map<number, number>(); cp = 'windows-1252'; private blocks: [number, number]; private pages = new Map<number, [number, number][] | Map<number, Block>>();
  constructor(b: Bytes | Far) {
    this.f = 'get' in b ? b : near(b); const v = this.v = new Look(this.f); if (this.f.size < 1024 || v.getUint32(0) !== 0x2142444e) throw new Error('not an Outlook data file'); const ver = v.getUint16(10, true); this.wide = ver >= 20; this.big = ver >= 36; this.crypt = v.getUint8(this.wide ? 513 : 461); if (this.crypt === 16) throw new Error('This mailbox is locked by the company that manages it.');
    this.blocks = [this.ptr(this.wide ? 240 : 196), 0]; this.walk(this.ptr(this.wide ? 224 : 188), 0, new Set());
  }
  private ptr(p: number) { return this.wide ? this.v.getUint32(p, true) + this.v.getUint32(p + 4, true) * 4294967296 : this.v.getUint32(p, true); }
  private sheet(at: number) { const [n, l, s, max] = this.big ? [4056, 4061, 4060, 4056] : this.wide ? [488, 491, 490, 488] : [496, 499, 498, 496], c = this.big ? this.v.getUint16(at + n, true) : this.v.getUint8(at + n), size = this.v.getUint8(at + s); if (at <= 0 || at + 512 > this.f.size || !size || c * size > max) throw new Error('This mailbox is damaged.'); return { count: c, level: this.v.getUint8(at + l), size }; }
  private walk(at: number, d: number, seen: Set<number>) {
    if (d > 12 || seen.has(at)) return; seen.add(at); const { count, level, size } = this.sheet(at), w = this.wide ? 8 : 4;
    for (let i = 0; i < count; i++) { const p = at + i * size; if (level) { try { this.walk(this.ptr(p + 2 * w), d + 1, seen); } catch (e) { if (!d && count === 1) throw e; } } else { const nid = this.v.getUint32(p, true); this.nodes.set(nid, { nid, data: this.ptr(p + w), sub: this.ptr(p + 2 * w), up: this.v.getUint32(p + 3 * w, true) }); } }
  }
  /** Blocks are looked up as they are needed: a mailbox may hold millions. */
  private block(bid: number): Block {
    bid = bid - bid % 2; let at = this.blocks[0]; const w = this.wide ? 8 : 4;
    for (let d = 0; d < 12; d++) {
      let l = this.pages.get(at); if (!l) { const { count, level, size } = this.sheet(at); if (level) { const a: [number, number][] = []; for (let i = 0; i < count; i++) a.push([this.ptr(at + i * size), this.ptr(at + i * size + 2 * w)]); l = a; } else { l = new Map(); for (let i = 0; i < count; i++) { const p = at + i * size, id = this.ptr(p), n = this.v.getUint16(p + 2 * w, true); l.set(id - id % 2, { at: this.ptr(p + w), size: n, full: this.big ? this.v.getUint16(p + 2 * w + 2, true) : n }); } } if (this.pages.size > 4000) this.pages.clear(); this.pages.set(at, l); }
      if (l instanceof Map) { const x = l.get(bid); if (!x) break; return x; } let next = -1; for (const [k, p] of l) { if (k - k % 2 > bid) break; next = p; } if (next < 0) break; at = next;
    } throw new Error('A part of this mailbox is missing.');
  }
  private async raw(bid: number): Promise<Bytes> {
    const k = this.block(bid); if (k.at + k.size > this.f.size) throw new Error('This mailbox was cut short.'); let d: Bytes = this.f.get(k.at, k.size); if (k.full && k.full !== k.size && this.big) d = await inflate(d, 'deflate', 1 << 20); if (bid % 4 >= 2) return d;
    if (this.crypt === 1) { const o = new Uint8Array(d.length); for (let i = 0; i < d.length; i++) o[i] = I[d[i]]; return o; }
    if (this.crypt === 2) { const o = new Uint8Array(d.length), key = bid % 4294967296; let w = (key >>> 16 ^ key) & 0xffff; for (let i = 0; i < d.length; i++) { const lo = w & 255, hi = w >> 8; let x = d[i] + lo & 255; x = R[x]; x = x + hi & 255; x = S[x]; x = x - hi & 255; x = I[x]; o[i] = x - lo & 255; w = w + 1 & 0xffff; } return o; }
    return d;
  }
  /** All the data of a node, still in its blocks, because tables and heaps count in blocks. */
  async data(bid: number, d = 0): Promise<Bytes[]> { if (!bid) return []; const b = await this.raw(bid); if (bid % 4 < 2) return [b]; if (b[0] !== 1 || d > 3) throw new Error('This mailbox is damaged.'); const r = new Reader(b, true, 2), n = r.u16(), out: Bytes[] = []; r.skip(4); for (let i = 0; i < n; i++) out.push(...await this.data(this.wide ? r.u64() : r.u32(), d + 1)); return out; }
  async subs(bid: number, out = new Map<number, Sub>(), d = 0): Promise<Map<number, Sub>> { if (!bid || d > 4) return out; const r = new Reader(await this.raw(bid)), t = r.u8(), level = r.u8(), n = r.u16(), id = () => this.wide ? r.u64() : r.u32(); if (t !== 2) return out; if (this.wide) r.skip(4); for (let i = 0; i < n; i++) { const nid = id() % 4294967296, x = id(); if (level) await this.subs(x, out, d + 1); else out.set(nid, { data: x, sub: id() }); } return out; }

  async heap(s: Sub): Promise<Heap> { return new Heap(this, await this.data(s.data), await this.subs(s.sub)); }
  async props(s: Sub, h?: Heap): Promise<Props> { return (h ?? await this.heap(s)).props(); }
  async item(s: Sub, d = 0): Promise<Item> {
    const h = await this.heap(s), p = await h.props(), kids = h.subs, rows = async (n: number) => { const t = [...kids].find(([k]) => k === n)?.[1]; return t ? (await this.heap(t)).table() : []; }, it: Item = { p, people: [], files: [] };
    try { it.people = (await rows(0x692)).map(r => r.p); } catch { /* the letter still opens */ }
    for (const [nid, a] of kids) if ((nid & 31) === 5) try {
      const ah = await this.heap(a), ap = await ah.props(); let inner: Item | null = null; if (ap.get(0x3705) === 5 && d < 6) { const o = ap.get(0x3701), n = o instanceof Uint8Array && o.length >= 4 ? new Reader(o).u32() : 0, sub = ah.subs.get(n); if (sub) inner = await this.item(sub, d + 1); ap.delete(0x3701); } it.files.push({ p: ap, inner: inner ? () => inner! : undefined });
    } catch { /* one lost attachment */ }
    return it;
  }
}
class Heap {
  readonly f: Pst; readonly b: Bytes[]; readonly subs: Map<number, Sub>; readonly sig: number; readonly root: number;
  constructor(f: Pst, b: Bytes[], subs: Map<number, Sub>) { this.f = f; this.b = b; this.subs = subs; if (!b.length || b[0].length < 12 || b[0][2] !== 0xec) throw new Error('This mailbox is damaged.'); this.sig = b[0][3]; this.root = new Reader(b[0], true, 4).u32(); }
  hid(h: number): Bytes { if (!h) return new Uint8Array(); const i = this.f.big ? h >>> 5 & 0x3fff : h >>> 5 & 0x7ff, k = this.f.big ? h >>> 19 : h >>> 16, b = this.b[k]; if (!b || !i) throw new Error('This mailbox is damaged.'); const r = new Reader(b); r.seek(r.u16()); const n = r.u16(); if (i > n) throw new Error('This mailbox is damaged.'); r.skip(2 + (i - 1) * 2); const a = r.u16(), z = r.u16(); return b.subarray(a, z); }
  async get(h: number): Promise<Bytes> { if (!h) return new Uint8Array(); if (!(h & 31)) return this.hid(h); const s = this.subs.get(h); if (!s) throw new Error('A part is missing.'); const l = await this.f.data(s.data); if (l.length === 1) return l[0]; const o = new Uint8Array(l.reduce((a, x) => a + x.length, 0)); let n = 0; for (const x of l) { o.set(x, n); n += x.length; } return o; }
  tree(h: number): { key: number; size: number; list: Bytes[] } { const t = this.hid(h), r = new Reader(t); if (r.u8() !== 0xb5) throw new Error('This mailbox is damaged.'); const key = r.u8(), ent = r.u8(), levels = r.u8(), list: Bytes[] = []; const go = (h: number, l: number) => { if (!h || list.length > 5e6) return; const b = this.hid(h), w = key + (l ? 4 : ent); for (let p = 0; p + w <= b.length; p += w) if (l) go(new Reader(b, true, p + key).u32(), l - 1); else list.push(b.subarray(p, p + w)); }; go(r.u32(), Math.min(levels, 6)); return { key, size: key + ent, list }; }
  private put(p: Props, id: number, v: Value) { if (v === undefined || v === '') return; p.set(id, v); const n = this.f.names.get(id); if (n) p.set(n, v); }
  async props(): Promise<Props> {
    if (this.sig !== 0xbc) throw new Error('This mailbox is damaged.'); const p: Props = new Map(), late: [number, number, Bytes][] = [];
    for (const e of this.tree(this.root).list) { const r = new Reader(e), id = r.u16(), t = r.u16(), h = r.u32(); if (!LONG.has(t) && !EIGHT.has(t)) { this.put(p, id, value(t, e.subarray(4), '')); continue; } try { late.push([id, t, await this.get(h)]); } catch { /* one property less */ } }
    const cp = page(p.get(0x3ffd) as number) || page(p.get(0x3fde) as number) || this.f.cp; for (const [id, t, b] of late) if (b.length >= (EIGHT.has(t) ? 8 : 1)) this.put(p, id, value(t, b, cp)); return p;
  }
  async table(only?: Set<number>): Promise<{ id: number; p: Props }[]> {
    if (this.sig !== 0x7c) throw new Error('This mailbox is damaged.'); const r = new Reader(this.hid(this.root)); r.skip(1); const n = r.u8(); r.skip(4); const bits = r.u16(), w = r.u16(); r.skip(4); const hr = r.u32(); r.skip(4); const cols: { id: number; t: number; at: number; bit: number }[] = []; for (let i = 0; i < n; i++) { const tag = r.u32(), at = r.u16(); r.skip(1); cols.push({ id: tag >>> 16, t: tag & 0xffff, at, bit: r.u8() }); }
    if (!hr || !w) return []; const parts = hr & 31 ? await this.f.data(this.subs.get(hr)?.data ?? 0) : [this.hid(hr)], out: { id: number; p: Props }[] = [];
    for (const b of parts) for (let q = 0; q + w <= b.length; q += w) { const x = b.subarray(q, q + w), p: Props = new Map(), id = new Reader(x).u32(); for (const c of cols) { if (only && !only.has(c.id) || !(x[bits + (c.bit >> 3)] >> 7 - (c.bit & 7) & 1)) continue; try { if (LONG.has(c.t)) this.put(p, c.id, value(c.t, await this.get(new Reader(x, true, c.at).u32()), this.f.cp)); else this.put(p, c.id, value(c.t, x.subarray(c.at, c.at + 8), '')); } catch { /* one cell less */ } } out.push({ id, p }); }
    return out;
  }
}

export async function pst(b: Bytes | Far, title = 'Mailbox'): Promise<Opened> {
  const f = new Pst(b); try { const n = f.nodes.get(0x61); if (n) { const p = await f.props(n), g = p.get(2), e = p.get(3); if (g instanceof Uint8Array && e instanceof Uint8Array) f.names = named(e, g); } } catch { /* only the plain fields then */ }
  let top = 0x122; try { const store = f.nodes.get(0x21), e = store && (await f.props(store)).get(0x35e0); if (e instanceof Uint8Array && e.length >= 24) { const n = new Reader(e, true, 20).u32(); if (f.nodes.has(n)) top = n; } } catch { /* start at the root */ }
  const kids = new Map<number, Node[]>(); for (const n of f.nodes.values()) if ((n.nid & 31) === 2 && n.nid !== n.up) (kids.get(n.up) ?? kids.set(n.up, []).get(n.up)!).push(n);
  const letters = new Map<number, Node[]>(); for (const n of f.nodes.values()) if ((n.nid & 31) === 4) (letters.get(n.up) ?? letters.set(n.up, []).get(n.up)!).push(n);
  const entries: Entry[] = [], rows: Row[] = [], where = new Map<string, Node>(), names = new Names(), seen = new Set<number>(), WANT = new Set([0x37, 0x42, 0xe06, 0xe08, 0x1a, 0x39, 0xc1a, 0x3001, 0xe1d, 0x3007, 0xe07]); let own = 0;
  const name = async (n: Node) => { try { const v = (await f.props(n)).get(0x3001); return typeof v === 'string' ? safe(v) : ''; } catch { return ''; } };
  if (top === 0x122) for (const k of kids.get(top) ?? []) if (/^(IPM_SUBTREE|Top of (Personal Folders|Outlook data file|Information Store)|Root - Mailbox)$/i.test(await name(k))) { top = k.nid; for (const j of kids.get(top) ?? []) if (/^IPM_SUBTREE$/i.test(await name(j))) top = j.nid; break; }
  const row = async (p: Props, n: Node, at: string, folder: string, when: Value): Promise<Row> => {
    const e = endOf(kindOf(p)), flags = p.get(0xe07); let about = safe(subject(String(p.get(0x37) ?? p.get(0xe1d) ?? ''))); if (e === 'eml') return { path: at, folder, who: safe(sender(p)) || 'Unknown sender', about: about || 'No subject', at: when instanceof Date ? wall(+when) : undefined, unread: typeof flags === 'number' && !(flags & 9) };
    if (e === 'vcf') about = safe(String(p.get(0x3001) ?? '')) || about; let from: Value; if (e === 'ics') try { const own = await f.props(n); from = own.get(0x1820d) ?? own.get(0x60) ?? own.get(0x18104) ?? own.get(0x18105); } catch { /* no day then */ } return { path: at, folder, about: about || 'No name', at: from instanceof Date ? wall(+from) : undefined, plain: true };
  };
  const walk = async (id: number, path: string, d: number) => {
    if (seen.has(id) || d > 60) return; seen.add(id); const quick = new Map<number, Props>(); const list = letters.get(id) ?? [];
    if (list.length) try { const t = f.nodes.get((id & ~31) | 0xe); if (t) for (const r of await (await f.heap(t)).table(WANT)) quick.set(r.id, r.p); } catch { /* read one by one instead */ }
    for (const n of list) { let p = quick.get(n.nid);
      if (f.big && p) { p.delete(0x42); if (own++ < 5000) try { p.set(0x42, (await f.props(n)).get(0x42)); } catch { /* no sender then */ } }   // the newer cache files keep something else in this column
      if (!p?.get(0x1a)) { try { p = await f.props(n); } catch { continue; } } const full = path + file(p), dot = full.lastIndexOf('.'), at = names.of(full.slice(0, dot), full.slice(dot + 1)), when = p.get(0xe06) ?? p.get(0x39) ?? p.get(0x3007), size = p.get(0xe08); where.set(at, n); entries.push({ path: at, size: typeof size === 'number' && size > 0 ? size : undefined, date: when instanceof Date && Number.isFinite(+when) ? +when : undefined }); if (rows.length <= ROWS) rows.push(await row(p, n, at, path.slice(0, -1), when)); }
    for (const k of kids.get(id) ?? []) { const n = await name(k); if (!n) continue; const p = `${path}${n}/`; entries.push({ path: p, dir: true }); await walk(k.nid, p, d + 1); }
  };
  await walk(top, '', 0); if (!where.size && top !== 0x122) { entries.length = 0; seen.clear(); await walk(0x122, '', 0); } if (!entries.length) throw new Error('This mailbox is empty.');
  return inbox(title, rows, entries, { Items: where.size, Folders: entries.filter(e => e.dir).length }, async p => { const n = where.get(p); if (!n) throw new Error('That item is not in the mailbox.'); return saved(await f.item(n)).bytes; });
}
