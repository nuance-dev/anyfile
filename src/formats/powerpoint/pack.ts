import { Reader, Xml, Zip } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';

export interface Rel { to: string; type: string; out: boolean }
/** The parts of a file, whether it is a ZIP or one long XML. */
export interface Pack { has(p: string): boolean; list(): string[]; xml(p: string): Promise<Xml>; bytes(p: string): Promise<Uint8Array>; rels(p: string): Promise<Map<string, Rel>> }

const BIG = 400e6;
export function openPack(b: Bytes): Pack {
  if (b[0] === 0xd0 && b[1] === 0xcf) throw new Error('This presentation is locked with a password.');
  const zipped = b[0] === 0x50 && b[1] === 0x4b, seen = new Map<string, Promise<Xml>>(), links = new Map<string, Promise<Map<string, Rel>>>(); let has: Pack['has'], list: Pack['list'], bytes: Pack['bytes'], text: (p: string) => Promise<Xml>;
  if (zipped) {
    const z = new Zip(b), low = new Map<string, string>(); for (const e of z.entries.keys()) low.set(e.toLowerCase(), e); const at = (p: string) => z.has(p) ? p : low.get(p.toLowerCase()) ?? p;
    has = p => z.has(at(p)); list = () => [...z.entries.keys()]; bytes = async p => { const e = z.entries.get(at(p)); if (e && e.size > BIG) throw new Error('A part of this presentation is too big.'); return z.read(at(p)); };
    text = async p => { const raw = await bytes(p); if (raw.length > 120e6) throw new Error('A part of this presentation is too big.'); return Xml.parse(new TextDecoder(raw[0] === 0xff ? 'utf-16le' : 'utf-8').decode(raw)); };
  } else {
    const root = Xml.parse(new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'utf-8').decode(b)), parts = new Map<string, Xml>(); for (const p of root.all('pkg:part')) parts.set((p.attr['pkg:name'] ?? '').replace(/^\//, ''), p); if (!parts.size) throw new Error('This is not a presentation.');
    has = p => parts.has(p); list = () => [...parts.keys()]; const get = (p: string) => { const x = parts.get(p); if (!x) throw new Error(`no ${p}`); return x; };
    text = async p => { const d = get(p).one('pkg:xmlData'); if (!d) throw new Error(`${p} is not text`); const r = new Xml('#root'); r.kids = d.kids; return r; };
    bytes = async p => { const s = get(p).one('pkg:binaryData')?.text ?? ''; return Uint8Array.from(atob(s.replace(/\s+/g, '')), c => c.charCodeAt(0)); };
  }
  const xml = (p: string) => { let x = seen.get(p); if (!x) seen.set(p, x = text(p).then(plain)); return x; };
  const rels = (p: string) => { let r = links.get(p); if (!r) links.set(p, r = (async () => {
    const out = new Map<string, Rel>(), i = p.lastIndexOf('/'), dir = p.slice(0, i + 1), f = `${dir}_rels/${p.slice(i + 1)}.rels`; if (!has(f)) return out;
    for (const x of (await xml(f)).all('Relationship')) { const ext = x.attr.TargetMode === 'External', t = x.attr.Target ?? ''; out.set(x.attr.Id, { to: ext ? t : resolve(dir, t), type: (x.attr.Type ?? '').split('/').pop()!, out: ext }); } return out;
  })()); return r; };
  return { has, list, xml, bytes, rels };
}
function resolve(dir: string, t: string) { const o = t.startsWith('/') ? [] : dir.split('/').filter(Boolean); for (const s of t.split('#')[0].split('/')) if (s === '..') o.pop(); else if (s && s !== '.') o.push(s); return o.join('/'); }

/** Where a file offers a new way and an old way of drawing something, the old one is a picture or a plain shape that anyone can draw. */
function plain(x: Xml): Xml {
  const walk = (n: Xml, d: number) => { if (d > 200) return; if (n.kids.some(k => typeof k !== 'string' && k.tag === 'mc:AlternateContent')) n.kids = n.kids.flatMap(k => { if (typeof k === 'string' || k.tag !== 'mc:AlternateContent') return [k]; const fb = k.one('mc:Fallback'), ch = k.one('mc:Choice'); return (fb?.nodes.length ? fb : ch)?.kids ?? []; }); for (const k of n.nodes) walk(k, d + 1); }; walk(x, 0); return x;
}

export function base64(b: Uint8Array): string { const o: string[] = []; for (let i = 0; i < b.length; i += 24573) o.push(btoa(String.fromCharCode(...b.subarray(i, i + 24573)))); return o.join(''); }

/** Size in CSS pixels of the pictures browsers can draw, and their kind. */
export function sniffImage(b: Uint8Array): { type: string; w: number; h: number } | null {
  const r = new Reader(b, false); try {
    if (b[0] === 0x89 && b[1] === 0x50) { r.seek(16); let w = r.u32(), h = r.u32(); r.seek(33); for (let i = 0; i < 12 && r.left > 12; i++) { const n = r.u32(), t = r.str(4); if (t === 'pHYs') { const x = r.u32(), y = r.u32(); if (r.u8() === 1 && x > 100 && y > 100) { w *= 3779.5 / x; h *= 3779.5 / y; } break; } if (t === 'IDAT') break; r.skip(n + 4); } return { type: 'image/png', w, h }; }
    if (b[0] === 0xff && b[1] === 0xd8) { r.seek(2); let dx = 96, dy = 96; while (r.left > 9) { if (r.u8() !== 0xff) continue; let m = r.u8(); while (m === 0xff) m = r.u8(); if (m === 0 || m === 1 || (m >= 0xd0 && m <= 0xd9)) continue; const n = r.u16(), at = r.pos; if (m === 0xe0 && r.str(4) === 'JFIF') { r.skip(3); const u = r.u8(), x = r.u16(), y = r.u16(); if (u && x > 10 && y > 10) { dx = u === 2 ? x * 2.54 : x; dy = u === 2 ? y * 2.54 : y; } } r.seek(at); if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { r.skip(1); const h = r.u16(), w = r.u16(); return { type: 'image/jpeg', w: w * 96 / dx, h: h * 96 / dy }; } r.seek(at + n - 2); } return { type: 'image/jpeg', w: 0, h: 0 }; }
    if (b[0] === 0x47 && b[1] === 0x49) return { type: 'image/gif', w: b[6] | b[7] << 8, h: b[8] | b[9] << 8 };
    if (b[0] === 0x42 && b[1] === 0x4d) return { type: 'image/bmp', w: Math.abs(new Reader(b, true, 18).i32()), h: Math.abs(new Reader(b, true, 22).i32()) };
    if (r.seek(0).str(4) === 'RIFF' && r.seek(8).str(4) === 'WEBP') return { type: 'image/webp', w: 0, h: 0 };
    const s = new TextDecoder().decode(b.subarray(0, 2048)); if (/<svg[\s>]/i.test(s)) { const m = /viewBox\s*=\s*["']\s*[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)/.exec(s); return { type: 'image/svg+xml', w: m ? +m[1] : 0, h: m ? +m[2] : 0 }; }
  } catch { /* not a picture that can be sized */ } return null;
}
