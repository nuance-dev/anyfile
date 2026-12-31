// winmail.dat: what Outlook sends when it forgets that others do not run Outlook.
import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { guid } from '../image-legacy/ole.ts';
import { lid, type Item, type Props } from './mapi.ts';
import { value } from './msg.ts';
import { decode, page } from './text.ts';

const TNEF = 0x223e9f78;
function row(r: Reader, cp: string): Props {
  const p: Props = new Map(); let n = r.u32();
  while (n-- > 0 && r.left >= 8) {
    let t = r.u16(), id = r.u16(), l = 0; if (id >= 0x8000) { const g = guid(r.bytes(16), 0), kind = r.u32(); if (kind === 0) l = lid(g, r.u32()); else { const k = r.u32(); r.skip(k + 3 & ~3); } }
    const many = !!(t & 0x1000); t &= 0xfff; const long = t === 0x1e || t === 0x1f || t === 0x102 || t === 0xd, c = many || long ? r.u32() : 1; if (c > r.left) throw new Error('damaged');
    for (let i = 0; i < c; i++) { let b: Bytes; if (long) { const k = r.u32(); b = r.bytes(k); r.skip(-k & 3); } else { const k = t === 0x48 ? 16 : [5, 6, 7, 0x14, 0x40].includes(t) ? 8 : 4; b = r.bytes(k); } if (i) continue; const v = value(t, b, cp); if (v === undefined || v === '') continue; p.set(id, v); if (l) p.set(l, v); }
  } return p;
}
export function tnef(b: Bytes, d = 0): Item {
  const r = new Reader(b); if (r.u32() !== TNEF) throw new Error('not a winmail file'); r.skip(2); const it: Item = { p: new Map(), people: [], files: [] }; let cp = 'windows-1252', f: Item['files'][number] | null = null;
  const date = (x: Bytes) => { const q = new Reader(x); return new Date(Date.UTC(q.u16(), q.u16() - 1, q.u16(), q.u16(), q.u16(), q.u16())); }, txt = (x: Bytes) => decode(x, cp).replace(/\0[\s\S]*$/, '');
  while (r.left >= 11) {
    const level = r.u8(), a = r.u32(), n = r.u32(); if (level !== 1 && level !== 2) break; if (n > r.left) { if (it.files.length || it.p.size) break; throw new Error('damaged'); } const x = r.bytes(n), k = a & 0xffff; r.skip(2);
    try {
      if (k === 0x9007) cp = page(new Reader(x).u32()) || cp; else if (k === 0x9002) { f = { p: new Map() }; it.files.push(f); }
      else if (k === 0x9003) { for (const [i, v] of row(new Reader(x), cp)) it.p.set(i, v); } else if (k === 0x9004) { const q = new Reader(x); let c = q.u32(); while (c-- > 0 && q.left > 4) it.people.push(row(q, cp)); }
      else if (k === 0x9005 && f) { for (const [i, v] of row(new Reader(x), cp)) f.p.set(i, v); const o = f.p.get(0x3701); if (o instanceof Uint8Array && f.p.get(0x3705) === 5 && new Reader(o, true, 16).u32() === TNEF && d < 8) { const sub = o.subarray(16); f.inner = () => tnef(sub, d + 1); f.p.delete(0x3701); } }
      else if (k === 0x800f && f) { if (!f.inner) f.p.set(0x3701, x); } else if (k === 0x8010 && f) { if (!f.p.has(0x3707)) f.p.set(0x3707, txt(x)); } else if (k === 0x8004) it.p.has(0x37) || it.p.set(0x37, txt(x)); else if (k === 0x800c) it.p.has(0x1000) || it.p.set(0x1000, txt(x)); else if (k === 0x8005) it.p.has(0x39) || it.p.set(0x39, date(x)); else if (k === 0x8008) it.p.has(0x1a) || it.p.set(0x1a, txt(x).replace(/^IPM\.Microsoft Mail\.Note$/, 'IPM.Note'));
      else if (k === 0x8000) { const q = new Reader(x); q.skip(4); const c = q.u16(), e = q.u16(); if (!it.p.has(0xc1a)) { it.p.set(0xc1a, txt(q.bytes(Math.min(c, q.left)))); it.p.set(0xc1f, txt(q.bytes(Math.min(e, q.left))).replace(/^smtp:/i, '')); } }
    } catch (e) { if (!(e instanceof RangeError)) throw e; }
  }
  if (!it.p.size && !it.files.length) throw new Error('This file is empty.'); return it;
}
