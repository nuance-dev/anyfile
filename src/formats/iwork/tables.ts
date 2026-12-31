import type { Pb, Store } from './iwa.ts';
import { date, duration, general, number, plainDate } from './format.ts';
import type { Line, Table, TCell } from './model.ts';
import { Styles } from './styles.ts';
import { read, type Maker } from './text.ts';

const MAX = 400000;
/** iWork keeps numbers as 34 digit decimals. */
function decimal(v: DataView, o: number): number { const hi = v.getUint16(o + 14, true), exp = (hi >> 1 & 0x3fff) - 0x1820; let m = BigInt(hi & 1); for (let i = 13; i >= 0; i--) m = m << 8n | BigInt(v.getUint8(o + i)); const n = Number(`${m}e${exp}`); return hi & 0x8000 ? -n : n; }
interface Raw { type: number; n?: number; date?: number; str?: number; rich?: number; style?: number; text?: number; fmt?: number; cond?: number; rule?: number; old?: boolean }
function cell(b: Uint8Array): Raw | undefined {
  const v = new DataView(b.buffer, b.byteOffset, b.length), ver = b[0]; let p = 12; const u = () => { const x = v.getUint32(p, true); p += 4; return x; }, d = () => { const x = v.getFloat64(p, true); p += 8; return x; };
  if (ver === 5) {
    const f = v.getUint32(8, true), r: Raw = { type: b[1] }; if (f & 1) { r.n = decimal(v, p); p += 16; } if (f & 2) r.n = d(); if (f & 4) r.date = d(); if (f & 8) r.str = u(); if (f & 16) r.rich = u(); if (f & 32) r.style = u(); if (f & 64) r.text = u(); if (f & 0x80) r.cond = u(); if (f & 0x100) r.rule = u(); for (let k = 0x200; k <= 0x1000; k <<= 1) if (f & k) u();
    const g: Record<number, number> = {}; for (const k of [0x2000, 0x4000, 0x8000, 0x10000, 0x20000, 0x40000]) if (f & k) g[k] = u(); r.fmt = r.type === 5 ? g[0x8000] : r.type === 7 ? g[0x10000] : r.type === 6 ? g[0x40000] : r.type === 10 ? g[0x4000] ?? g[0x2000] : g[0x2000] ?? g[0x4000]; return r;
  }
  if (ver >= 2 && ver <= 4) {
    const f = v.getUint32(4, true), r: Raw = { type: ver === 4 ? b[1] : b[2], old: true }; if (f & 2) r.style = u(); if (f & 0x80) r.text = u(); if (f & 0x400) u(); if (f & 0x800) u(); if (f & 4) r.fmt = u(); if (f & 8) u(); if (f & 0x100) u(); if (f & 0x200) r.rich = u(); if (f & 0x1000) u(); if (f & 0x2000) u(); if (f & 0x10) r.str = u(); if (f & 0x20) r.n = d(); if (f & 0x40) r.date = d(); return r;
  }
}

export class Tables {
  loc = 'en'; private st: Styles; private s: Store; private mk: Maker; private custom?: Map<string, Pb>; private cases = new Map<Pb, Pb[]>(); private left = MAX; private done = new Map<number, Table>();
  constructor(st: Styles, mk: Maker) { this.st = st; this.s = st.s; this.mk = mk; }
  private find = (f: Pb): Pb | undefined => { const u = f.m(41), key = u && `${u.n(1)} ${u.n(2)}`; if (!key) return; if (!this.custom) { this.custom = new Map(); for (const o of this.s.all(222)) { const c = o.pb.ms(2); o.pb.ms(1).forEach((k, i) => { const d = c[i]?.m(3); if (d) { this.custom!.set(`${k.n(1)} ${k.n(2)}`, d); this.cases.set(d, c[i].ms(4)); } }); } } return this.custom.get(key); };
  /** A format the user made can change with the number: less, equal, more. */
  private pick = (f: Pb, v: number): { f: Pb; bare: boolean } | undefined => { const c = this.find(f); if (!c) return; for (const q of this.cases.get(c) ?? []) { const w = q.n(4) ?? q.n(2) ?? 0, t = q.n(1), ok = t === 0 ? Math.abs(v - w) < 1e-9 : t === 1 ? v < w : t === 2 ? v <= w : t === 3 ? v > w : t === 4 ? v >= w : false, own = q.m(3); if (ok && own) return { f: own, bare: true }; } return { f: c, bare: false }; };
  private list(ref: Pb | undefined, k: number): Map<number, Pb> { const o = this.s.go(ref, k), m = new Map<number, Pb>(); if (o) for (const l of [o, ...o.refs(4).flatMap(i => this.s.get(i)?.pb ?? [])]) for (const e of l.ms(3)) m.set(e.n(1) ?? -1, e); return m; }
  private sizes(buckets: number[], n: number, usual: number, gone: Set<number>): number[] { const o = new Array<number>(n).fill(usual); for (const b of buckets) for (const h of this.s.get(b)?.pb.ms(2) ?? []) { const i = h.n(1) ?? 0; if (i >= n) continue; if (h.n(2)) o[i] = h.n(2)!; if (h.n(3)) gone.add(i); } return o; }

  get(info: Pb): Table | undefined {
    const id = info.ref(2); if (!id) return; const had = this.done.get(id); if (had) return had; const m = this.s.get(id)?.pb; if (!m) return; const st = this.st, s = this.s, F = Styles.first;
    const all = m.n(6) ?? 0, nc = Math.min(m.n(7) ?? 0, 1000), store = m.m(4); if (!all || !nc || !store) return; const nr = Math.min(all, Math.max(200, Math.floor(this.left / Math.max(1, Math.min(nc, 40)))));
    const hidden = { rows: new Set<number>(), cols: new Set<number>() }, cols = this.sizes(store.refs(2), nc, m.n(17) || 98, hidden.cols), rows = this.sizes(store.m(1)?.refs(2) ?? [], nr, m.n(16) || 20, hidden.rows), hr = m.n(9) ?? 0, hc = m.n(10) ?? 0, ft = m.n(11) ?? 0;
    const strs = this.list(store, 4), looks = this.list(store, 5), rich = this.list(store, 17), fmts = this.list(store, 22), oldf = this.list(store, 11), menus = this.list(store, 16), conds = this.list(store, 18), cells: (TCell | undefined)[][] = Array.from({ length: nr }, () => []);
    const props = st.chain(m.ref(3), [1], [11]), flag = (k: number) => F(props, p => p.b(k)), banded = flag(1) ? st.fill(F(props, p => p.m(2))) : undefined;
    const kind = (r: number, c: number) => r < hr ? 1 : r >= all - ft ? 3 : c < hc ? 2 : 0, base = [18, 19, 20, 21].map(k => this.look(m.ref(k))), type = [24, 25, 26, 27].map(k => ({ c: st.char(m.ref(k)), p: st.para(m.ref(k)) }));
    const looked = new Map<number, ReturnType<Tables['look']>>(), lookOf = (k: number | undefined) => { if (k === undefined) return; let l = looked.get(k); if (!l) looked.set(k, l = this.look(looks.get(k)?.ref(4))); return l; };
    const make = (r: number, c: number, raw?: Raw): TCell => {
      const k = kind(r, c), b = base[k], own = lookOf(raw?.style), tx = raw?.text !== undefined ? looks.get(raw.text)?.ref(4) : undefined, t: TCell = { v: null, c: tx ? st.char(tx) : type[k].c, p: tx ? st.para(tx) : type[k].p };
      const l = own ?? b; t.fill = l.fill; if (!own && k === 0 && banded && (r - hr) % 2 === 1) t.fill = banded; else if (own && k === 0 && banded && (r - hr) % 2 === 1 && !l.own) t.fill = banded; if (l.pad) t.pad = l.pad; t.valign = l.valign; t.wrap = l.wrap;
      if (raw?.cond !== undefined && raw.rule !== undefined) { const set = s.go(conds.get(raw.cond), 4), rules = set?.m(3)?.ms(1) ?? [], q = (rules.length ? rules : set?.ms(2) ?? [])[raw.rule], c = s.go(q, 3)?.m(11), f = s.go(q, 2)?.at(11, 1); if (c) t.c = { ...t.c, ...st.charOf([c]) }; if (f) t.fill = st.fill(f) ?? t.fill; } return t;
    };
    const tiles = store.m(3), per = tiles?.n(2) || 256; let count = 0;
    for (const ti of tiles?.ms(1) ?? []) for (const row of s.go(ti, 2)?.ms(5) ?? []) {
      const r = (ti.n(1) ?? 0) * per + (row.n(1) ?? 0); if (r >= nr) continue; const now = row.bytes(6), buf = now?.length ? now : row.bytes(3), off = now?.length ? row.bytes(7) : row.bytes(4); if (!buf || !off) continue; const wide = now?.length && row.b(8) ? 4 : 1, v = new DataView(off.buffer, off.byteOffset, off.length);
      for (let c = 0; c < nc && c * 2 + 2 <= off.length; c++) {
        const o = v.getUint16(c * 2, true); if (o === 0xffff || o * wide + 12 > buf.length) continue; let raw: Raw | undefined; try { raw = cell(buf.subarray(o * wide)); } catch { continue; } if (!raw) continue; const t = cells[r][c] = make(r, c, raw); count++;
        const f = raw.fmt === undefined ? undefined : (raw.old && oldf.size ? oldf : fmts.size ? fmts : oldf).get(raw.fmt)?.m(6), kind = f?.n(1);
        switch (raw.type) {
          case 2: case 10: if (kind === 266 && raw.n !== undefined) { const m = s.go(menus.get(f!.n(39) ?? -1), 4), a = m?.ms(2) ?? [], q = a.length ? a[raw.n] : m?.ms(1)[raw.n], w = q?.m(5)?.s(1) ?? q?.m(4)?.n(1); if (a.length || q) { t.v = w ?? null; break; } } if (raw.n !== undefined) { t.v = raw.n; t.show = kind === 261 ? undefined : number(raw.n, f, this.pick); if (raw.n < 0 && (f?.n(4) === 1 || f?.n(4) === 3) && (kind === 256 || kind === 257 || kind === 258)) t.c = { ...t.c, color: '#ff2600' }; } break; case 3: t.v = strs.get(raw.str ?? -1)?.s(3) ?? ''; break;
          case 5: { const w = raw.date ?? raw.n ?? 0, c = kind === 272 ? this.find(f!)?.s(18) : f?.s(14); t.v = t.show = c ? date(w, c, this.loc) : plainDate(w, this.loc); break; } case 6: t.v = !!raw.n; t.show = kind === 263 || kind === 1 && f?.has(24) ? (raw.n ? '☑' : '☐') : raw.n ? f?.s(44) || 'TRUE' : f?.s(45) || 'FALSE'; if (kind === 263) t.tick = true; break;
          case 7: t.v = t.show = duration(raw.n ?? raw.date ?? 0, f?.n(7) ?? 1, f?.n(15), f?.n(16), f?.b(40) ?? !f?.has(15)); break; case 8: t.v = t.show = '⚠'; break;
          case 9: { const pay = s.go(rich.get(raw.rich ?? -1), 9), store = s.go(pay, 1), blocks = store && read(st, store, this.mk); if (blocks) { t.blocks = blocks; t.v = blocks.map(b => b.runs.map(r => r.t).join('')).join('\n'); if (blocks.length === 1 && blocks[0].runs.every(r => !Object.keys(r.c).length && !r.href && !r.item) && !blocks[0].label) t.blocks = undefined; } break; }
        }
      }
    }
    this.left = Math.max(0, this.left - count);
    if (nr * nc <= 60000) for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) cells[r][c] ??= make(r, c);
    const span = (r: number, c: number, h: number, w: number) => { if (h < 1 || w < 1 || h * w < 2 || r + h > nr || c + w > nc || h * w > 1e5) return; for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) { const t = cells[y][x] ??= make(y, x); if (y === r && x === c) t.span = [h, w]; else t.under = true; } };
    for (const g of s.go(store, 13)?.ms(1) ?? []) { const o = g.m(1)?.u32(1), z = g.m(2)?.u32(1); if (o !== undefined && z !== undefined) span(o & 0xffff, o >>> 16, z & 0xffff, z >>> 16); }
    for (const p of m.m(47)?.m(2)?.ms(3) ?? []) { const t = p.m(2)?.m(1)?.ms(1)[0]?.m(40), y = t?.m(4), x = t?.m(3); if (y && x) { const r = y.n(1) ?? 0, c = x.n(1) ?? 0; span(r, c, (y.n(2) ?? r) - r + 1, (x.n(2) ?? c) - c + 1); } }
    if (nr * nc <= 60000) this.lines(m, props, cells, nr, nc, hr, hc, ft && nr === all ? ft : 0);
    const name = m.s(8) ?? '', nst = m.ref(30), t: Table = { name, cols, rows, cells, heads: [Math.min(hr, nr), Math.min(hc, nc), nr === all ? ft : 0], more: all > nr ? all : undefined, hidden: hidden.rows.size + hidden.cols.size ? hidden : undefined };
    if (m.b(22) && name) t.title = { text: name, c: st.char(nst), p: st.para(nst), h: m.n(33) || 0 }; this.done.set(id, t); return t;
  }
  private look(id: number | undefined) { const c = this.st.chain(id, [1], [11]), F = Styles.first, p = F(c, q => q.m(9)), f = F(c, q => q.m(1)); return { fill: this.st.fill(f), own: !!c[0]?.m(1), valign: F(c, q => q.n(8)), wrap: F(c, q => q.b(3)), pad: p && [p.n(2) ?? 0, p.n(3) ?? 0, p.n(4) ?? 0, p.n(1) ?? 0] as [number, number, number, number] }; }

  /** Lines between cells: first what the table style says, then what was drawn by hand. */
  private lines(m: Pb, props: Pb[], cells: (TCell | undefined)[][], nr: number, nc: number, hr: number, hc: number, ft: number) {
    const st = this.st, F = Styles.first, look = (now: number, old: number): Line | null => { const a = F(props, p => p.m(now)); if (a) return st.line(a) ?? null; const b = F(props, p => p.m(old)); return b && !b.b(4) ? st.line(b.m(1)) ?? null : null; }, on = (k: number, d = true) => F(props, p => p.b(k)) ?? d;
    const H: (Line | null)[][] = Array.from({ length: nr + 1 }, () => new Array(nc).fill(null)), V: (Line | null)[][] = Array.from({ length: nr }, () => new Array(nc + 1).fill(null));
    const bodyH = on(34) ? look(60, 30) : null, bodyV = on(33) ? look(61, 31) : null, hrH = on(43) ? look(48, 23) : null, hrV = on(43) ? look(49, 24) : null, hcH = on(42) ? look(52, 25) : null, hcV = on(42) ? look(53, 26) : null, ftH = on(44) ? look(56, 27) : null, ftV = on(44) ? look(57, 28) : null;
    for (let r = 0; r <= nr; r++) for (let c = 0; c < nc; c++) if (r && r < nr) H[r][c] = r < hr ? hrH : r > nr - ft ? ftH : c < hc ? hcH : bodyH; for (let r = 0; r < nr; r++) for (let c = 1; c < nc; c++) V[r][c] = r < hr ? hrV : r >= nr - ft ? ftV : c < hc ? hcV : bodyV;
    if (on(35) && hr && hr < nr) H[hr].fill(look(46, 4)); if (on(37) && ft && ft < nr) H[nr - ft].fill(look(54, 10)); if (on(36) && hc && hc < nc) { const l = look(51, 8); for (let r = hr; r < nr - ft; r++) V[r][hc] = l; }
    if (on(38)) { const h = look(58, 12), v = look(59, 29); H[0].fill(h); H[nr].fill(h); for (const r of V) { r[0] = v; r[nc] = v; } }
    if (hr && on(39, false)) { const l = look(47, 5); H[0].fill(l); for (let r = 0; r < hr; r++) V[r][0] = V[r][nc] = l; } if (hc && on(39, false)) { const l = look(50, 7); for (let r = hr; r < nr - ft; r++) V[r][0] = l; }
    const side = this.s.go(m, 49), put = (k: number, across: boolean, more: number) => { for (const id of side?.refs(k) ?? []) { const l = this.s.get(id)?.pb, i = (l?.n(1) ?? 0) + more; for (const run of l?.ms(2) ?? []) { const a = run.int(1) ?? 0, n = run.n(2) ?? 0, line = st.line(run.m(3)) ?? null; for (let j = Math.max(0, a); j < Math.min(a + n, across ? nc : nr); j++) { if (across) { if (H[i]) H[i][j] = line; } else if (V[j] && i <= nc) V[j][i] = line; } } } };
    put(4, false, 0); put(5, false, 1); put(6, true, 0); put(7, true, 1);
    for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) { const t = cells[r][c]; if (!t || t.under) continue; const [h, w] = t.span ?? [1, 1]; t.edge = [H[r][c], V[r][c + w], H[r + h][c], V[r][c]]; }
  }
}
export const cellText = (t: TCell | undefined): string => !t || t.v === null ? '' : t.show ?? (typeof t.v === 'number' ? general(t.v) : String(t.v));
