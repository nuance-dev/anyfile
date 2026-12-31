// Kiwi: a compact binary message format that carries its own schema. Written from its published description.
import type { Bytes } from '../../core/types.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Msg = Record<string, any>;
interface Field { name: string; type: number; array: boolean; id: number }
interface Def { name: string; kind: number; fields: Field[]; by: Field[] }   // kind: 0 enum, 1 struct, 2 message

const utf8 = new TextDecoder(), scratch = new DataView(new ArrayBuffer(4));
class Cursor {
  p = 0; readonly b: Bytes;
  constructor(b: Bytes) { this.b = b; }
  byte() { if (this.p >= this.b.length) throw new RangeError('drawing data ends early'); return this.b[this.p++]; }
  uint() { let r = 0, s = 0, c; do { c = this.byte(); r |= (c & 127) << s; s += 7; } while (c & 128 && s < 35); return r >>> 0; }
  int() { const v = this.uint(); return v & 1 ? ~(v >>> 1) : v >>> 1; }
  big() { let r = 0n, s = 0n, c; do { c = this.byte(); if (s === 56n) { r |= BigInt(c) << s; break; } r |= BigInt(c & 127) << s; s += 7n; } while (c & 128); return r; }
  float() { const a = this.byte(); if (!a) return 0; const b = this.byte(), c = this.byte(), d = this.byte(), v = a | b << 8 | c << 16 | d << 24; scratch.setInt32(0, v << 23 | v >>> 9); return scratch.getFloat32(0); }
  str() { const z = this.b.indexOf(0, this.p); if (z < 0) throw new RangeError('drawing data ends early'); const a = this.p; this.p = z + 1; if (z - a < 24) { let s = ''; for (let i = a; i < z; i++) { const c = this.b[i]; if (c > 127) return utf8.decode(this.b.subarray(a, z)); s += String.fromCharCode(c); } return s; } return utf8.decode(this.b.subarray(a, z)); }
  raw(n: number) { if (n > this.b.length - this.p) throw new RangeError('drawing data ends early'); const a = this.p; this.p += n; return this.b.subarray(a, this.p); }
}

export function schema(b: Bytes): Def[] {
  const c = new Cursor(b), n = c.uint(), out: Def[] = []; if (n > 20000) throw new Error('unreasonable schema');
  for (let i = 0; i < n; i++) { const name = c.str(), kind = c.byte(), m = c.uint(), fields: Field[] = [], by: Field[] = []; if (m > 20000) throw new Error('unreasonable schema'); for (let j = 0; j < m; j++) { const f = { name: c.str(), type: c.int(), array: !!(c.byte() & 1), id: c.uint() }; fields.push(f); by[f.id < 1e6 ? f.id : 0] = f; } out.push({ name, kind, fields, by }); }
  return out;
}

/** Something large that is read only when it is needed. */
export class Late { private readonly go: () => unknown; constructor(go: () => unknown) { this.go = go; } get() { return this.go(); } }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const now = (v: unknown): any => v instanceof Late ? v.get() : v;

/** Reads one root message. `skip` names fields ("Type.field") that are walked over and forgotten, `later` those that are walked over and remembered. */
export function decode(defs: Def[], root: string, b: Bytes, skip: Set<string>, later: Set<string>): Msg {
  const c = new Cursor(b), drop = new Set<Field>(), wait = new Set<Field>(); for (const d of defs) for (const f of d.fields) { const n = `${d.name}.${f.name}`; if (skip.has(n)) drop.add(f); if (later.has(n)) wait.add(f); }
  const one = (c: Cursor, t: number, depth: number): unknown => {
    switch (t) { case -1: return c.byte() !== 0; case -2: return c.byte(); case -3: return c.int(); case -4: return c.uint(); case -5: return c.float(); case -6: return c.str(); case -7: { const v = c.big(); return Number(v & 1n ? ~(v >> 1n) : v >> 1n); } case -8: return Number(c.big()); }
    const d = defs[t]; if (!d || depth > 200) throw new Error('unknown type in drawing data'); if (d.kind === 0) { const v = c.uint(); return d.by[v]?.name ?? v; }
    const o: Msg = {}; if (d.kind === 1) { for (const f of d.fields) o[f.name] = field(c, f, depth + 1); return o; }
    for (;;) { const id = c.uint(); if (!id) return o; const f = d.by[id]; if (!f) throw new Error('unknown field in drawing data'); if (drop.has(f)) pass(c, f, depth + 1); else if (wait.has(f)) { const at = c.p; pass(c, f, depth + 1); o[f.name] = new Late(() => { const k = new Cursor(b); k.p = at; return field(k, f, 0); }); } else o[f.name] = field(c, f, depth + 1); }
  };
  const count = (c: Cursor) => { const n = c.uint(); if (n > b.length - c.p) throw new RangeError('drawing data ends early'); return n; };
  const field = (c: Cursor, f: Field, depth: number): unknown => { if (!f.array) return one(c, f.type, depth); const n = count(c); if (f.type === -2) return c.raw(n); const a: unknown[] = []; for (let i = 0; i < n; i++) a.push(one(c, f.type, depth)); return a; };
  const past = (c: Cursor, t: number, depth: number): void => {
    switch (t) { case -1: case -2: c.byte(); return; case -3: case -4: c.uint(); return; case -5: if (c.byte()) c.raw(3); return; case -6: { const z = b.indexOf(0, c.p); if (z < 0) throw new RangeError('drawing data ends early'); c.p = z + 1; return; } case -7: case -8: c.big(); return; }
    const d = defs[t]; if (!d || depth > 200) throw new Error('unknown type in drawing data'); if (d.kind === 0) { c.uint(); return; } if (d.kind === 1) { for (const f of d.fields) pass(c, f, depth + 1); return; }
    for (;;) { const id = c.uint(); if (!id) return; const f = d.by[id]; if (!f) throw new Error('unknown field in drawing data'); pass(c, f, depth + 1); }
  };
  const pass = (c: Cursor, f: Field, depth: number): void => { if (!f.array) return past(c, f.type, depth); const n = count(c); if (f.type === -2) { c.raw(n); return; } for (let i = 0; i < n; i++) past(c, f.type, depth); };
  const i = defs.findIndex(d => d.name === root); if (i < 0) throw new Error('no drawing in the schema'); return one(c, i, 0) as Msg;
}
