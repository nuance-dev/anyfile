import { inflate, Reader } from '../../core/bytes.ts';
import type { Bitmap, Bytes } from '../../core/types.ts';
import { bits, hex, oidOf } from './asn1.ts';
import { b64, buf, day, digest, key, lines, lock, moment, over, plural, seal, secs, some, state, UNPROVEN, type Card } from './art.ts';

const utf8 = new TextDecoder(), ALG: Record<number, string> = { 1: 'RSA', 2: 'RSA', 3: 'RSA', 16: 'ElGamal', 17: 'DSA', 18: 'ECDH', 19: 'ECDSA', 20: 'ElGamal', 22: 'Ed25519', 25: 'X25519', 26: 'X448', 27: 'Ed25519', 28: 'Ed448' }, HASH: Record<number, string> = { 1: 'MD5', 2: 'SHA-1', 3: 'RIPEMD-160', 8: 'SHA-256', 9: 'SHA-384', 10: 'SHA-512', 11: 'SHA-224', 12: 'SHA3-256', 14: 'SHA3-512' }, CIPHER: Record<number, string> = { 1: 'IDEA', 2: 'Triple DES', 3: 'CAST5', 4: 'Blowfish', 7: 'AES-128', 8: 'AES-192', 9: 'AES-256', 10: 'Twofish', 11: 'Camellia-128', 13: 'Camellia-256' };
const CURVE: Record<string, string> = { '1.3.6.1.4.1.11591.15.1': 'Ed25519', '1.3.6.1.4.1.3029.1.5.1': 'Curve25519', '1.2.840.10045.3.1.7': 'P-256', '1.3.132.0.34': 'P-384', '1.3.132.0.35': 'P-521', '1.3.132.0.10': 'secp256k1', '1.3.36.3.3.2.8.1.1.7': 'brainpoolP256', '1.3.36.3.3.2.8.1.1.11': 'brainpoolP384', '1.3.36.3.3.2.8.1.1.13': 'brainpoolP512' };
export interface Packet { tag: number; body: Bytes }
export function packets(b: Bytes): Packet[] {
  const out: Packet[] = []; let p = 0; const join = (l: Bytes[]) => { const o = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let n = 0; for (const x of l) { o.set(x, n); n += x.length; } return o; };
  while (p < b.length && out.length < 200000) { const c = b[p++]; if (!(c & 128)) break; let n = 0, tag: number;
    if (c & 64) { tag = c & 63; const parts: Bytes[] = []; for (;;) { const l = b[p++]; let more = false; if (l < 192) n = l; else if (l < 224) n = (l - 192 << 8) + b[p++] + 192; else if (l === 255) { n = b[p] * 2 ** 24 + (b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]); p += 4; } else { n = 2 ** (l & 31); more = true; } if (!(n >= 0)) break; parts.push(b.subarray(p, p + n)); p += n; if (!more || p >= b.length) break; } out.push({ tag, body: parts.length === 1 ? parts[0] : join(parts) }); }
    else { tag = c >> 2 & 15; const k = c & 3; if (k === 3) n = b.length - p; else for (let i = 0; i < 1 << k; i++) n = n * 256 + b[p++]; if (!(n >= 0)) break; out.push({ tag, body: b.subarray(p, p + n) }); p += n; } }
  return out;
}
/** Every armoured block of a text. */
export const armor = (s: string) => [...s.matchAll(/-----BEGIN PGP (?!SIGNED)([A-Z ]+?)-----[ \t]*\r?\n([\s\S]*?)(?:-----END PGP|$)/g)].map(m => { const at = /^[ \t]*\r?\n/m.exec(m[2]), body = /^[\w-]+: /.test(m[2]) && at ? m[2].slice(at.index) : m[2]; return { kind: m[1], bytes: b64(body.replace(/^=[\w+/]{4}\s*$/m, '')) }; });

interface Key { v: number; alg: string; at: Date; print: Bytes; id: string }
const mpi = (r: Reader) => { const n = r.u16(false); return r.bytes(n + 7 >> 3), n; };
async function pubkey(b: Bytes): Promise<Key> {
  const r = new Reader(b, false), v = r.u8(), at = secs(r.u32()); if (v < 4) r.skip(2); const a = r.u8(); let len = 0; if (v > 4) len = r.u32(); const start = r.pos; let name = ALG[a] ?? 'Unknown kind';
  if (a <= 3 || a === 17 || a === 16) { const n = r.u16(); r.skip(-2); name += `, ${n} bits`; for (let i = 0; i < (a <= 3 ? 2 : a === 17 ? 4 : 3); i++) mpi(r); } else if (a === 18 || a === 19 || a === 22) { const o = CURVE[oidOf(r.bytes(r.u8()))]; if (o) name = o; mpi(r); if (a === 18) r.bytes(r.u8()); } else if (len) r.skip(len); else r.skip(a === 26 ? 56 : a === 28 ? 57 : 32); void start;
  const body = b.subarray(0, r.pos); let print: Bytes; if (v === 4) { const h = new Uint8Array(body.length + 3); h[0] = 0x99; h[1] = body.length >> 8; h[2] = body.length; h.set(body, 3); print = await digest(h, 'SHA-1'); } else if (v > 4) { const h = new Uint8Array(body.length + 5); h[0] = v === 5 ? 0x9a : 0x9b; new DataView(h.buffer).setUint32(1, body.length); h.set(body, 5); print = await digest(h); } else { const q = new Reader(b, false, start), n = q.u16(); print = q.bytes(n + 7 >> 3).slice(-8); }
  return { v, alg: name, at, print, id: hex(v > 4 ? print.subarray(0, 8) : print.slice(-8), '') };
}
export interface Sig { type: number; hash: string; alg: string; at?: Date; by: string; expires?: number; keyExpires?: number; flags?: number; signer?: string; primary?: boolean; notes: string[] }
export function sig(b: Bytes): Sig {
  const r = new Reader(b, false), v = r.u8(); if (v === 3) { r.skip(1); const type = r.u8(), at = secs(r.u32()), by = hex(r.bytes(8), ''), a = r.u8(); return { type, at, by, alg: ALG[a] ?? '', hash: HASH[r.u8()] ?? '', notes: [] }; }
  const o: Sig = { type: r.u8(), alg: ALG[r.u8()] ?? '', hash: HASH[r.u8()] ?? '', by: '', notes: [] };
  for (let part = 0; part < 2; part++) { const n = v > 5 ? r.u32() : r.u16(), s = new Reader(r.bytes(n), false); while (!s.end) { let l = s.u8(); if (l >= 192 && l < 255) l = (l - 192 << 8) + s.u8() + 192; else if (l === 255) l = s.u32(); if (!l) break; const t = s.u8() & 127, d = s.bytes(l - 1), u = d.length >= 4 ? (d[0] * 2 ** 24 + (d[1] << 16 | d[2] << 8 | d[3])) : 0;
    if (t === 2) o.at = secs(u); else if (t === 3) o.expires = u; else if (t === 9) o.keyExpires = u; else if (t === 16 && !o.by) o.by = hex(d, ''); else if (t === 33) o.by = hex(d.subarray(1), ''); else if (t === 27) o.flags = d[0]; else if (t === 28) o.signer = utf8.decode(d); else if (t === 25) o.primary = !!d[0]; else if (t === 20 && d[0] & 128) { const nl = d[4] << 8 | d[5]; o.notes.push(utf8.decode(d.subarray(8 + nl))); } } }
  return o;
}
const uid = (s: string) => { const m = /^(.*?)\s*(?:\((.*?)\))?\s*<([^>]*)>\s*$/.exec(s); return m ? { name: m[1] || m[3], note: m[2] ?? '', mail: m[3] } : { name: s, note: '', mail: '' }; };
const DOES = (f?: number) => f === undefined ? '' : [f & 1 && 'vouch for others', f & 2 && 'sign', f & 12 && 'receive locked messages', f & 32 && 'sign in'].filter(Boolean).join(', ').replace(/^./, c => c.toUpperCase());
const group4 = (h: string) => h.replace(/(.{4})(?=.)/g, '$1 ');

/** One card for every person in a keyring. */
export async function keys(b: Bytes): Promise<Card[]> {
  const out: Card[] = []; let cur: { k: Key; priv: boolean; lock: string; ids: { s: string; primary?: boolean }[]; photo?: Bitmap; subs: { k: Key; flags?: number; end?: Date }[]; end?: Date; flags?: number; by: Set<string>; dead: boolean } | null = null, last: 'key' | 'uid' | 'sub' = 'key';
  const done = () => { if (!cur) return; const { k } = cur, ids = [...cur.ids].sort((a, z) => +!!z.primary - +!!a.primary).map(x => uid(x.s)), main = ids[0], dead = cur.dead || over(cur.end), by = [...cur.by].filter(x => !k.id.endsWith(x) && !x.endsWith(k.id));
    out.push({ title: main?.name || `Key ${group4(k.id)}`, image: cur.photo ?? (cur.priv ? key() : seal(k.print, dead)), lines: lines(cur.priv && ['Holds', 'A private key'], cur.priv && ['Protection', cur.lock], ['Status', cur.dead ? 'Withdrawn by its owner' : cur.end ? state(undefined, cur.end) : 'Never expires'], ['Email', main?.mail ?? ''], ['Note', main?.note ?? ''], ids.length > 1 && ['Also', some(ids.slice(1).map(i => i.mail || i.name), 8)], ['Made', day(k.at)], cur.end && ['Expires', day(cur.end)], ['Key', k.alg], ['Used to', DOES(cur.flags)], ...cur.subs.slice(0, 6).map((s): [string, string] => ['Second key', [s.k.alg, DOES(s.flags).toLowerCase(), s.end && (over(s.end) ? `expired ${day(s.end)}` : `until ${day(s.end)}`)].filter(Boolean).join(', ')]), by.length ? ['Vouched for by', plural(by.length, 'other key')] : null, ['Fingerprint', hex(k.print)]) }); cur = null; };
  for (const p of packets(b)) try {
    if (p.tag === 6 || p.tag === 5) { done(); if (out.length >= 5000) break; const k = await pubkey(p.body); cur = { k, priv: p.tag === 5, lock: p.tag === 5 ? guard(p.body, k) : '', ids: [], subs: [], by: new Set(), dead: false }; last = 'key'; }
    else if (!cur) continue; else if (p.tag === 13) { cur.ids.push({ s: utf8.decode(p.body) }); last = 'uid'; } else if (p.tag === 14 || p.tag === 7) { cur.subs.push({ k: await pubkey(p.body) }); last = 'sub'; }
    else if (p.tag === 17) { const r = new Reader(p.body, false); let l = r.u8(); if (l >= 192 && l < 255) l = (l - 192 << 8) + r.u8() + 192; else if (l === 255) l = r.u32(); if (r.u8() === 1) { const n = r.u16(true); const d = r.b.subarray(r.pos - 2 + n, r.pos - 1 + l); if (d[0] === 0xff && d[1] === 0xd8) cur.photo = { w: 0, h: 0, blob: { type: 'image/jpeg', data: d.slice() } }; } last = 'uid'; }
    else if (p.tag === 2) { const s = sig(p.body); if (s.type === 0x20) cur.dead = true; const mine = s.by.endsWith(cur.k.id) || cur.k.id.endsWith(s.by); if (last === 'sub' && s.type === 0x18) { const x = cur.subs[cur.subs.length - 1]; x.flags = s.flags; if (s.keyExpires) x.end = secs(+x.k.at / 1000 + s.keyExpires); } else if (s.type >= 0x10 && s.type <= 0x13 || s.type === 0x1f) { if (mine) { if (s.keyExpires) cur.end = secs(+cur.k.at / 1000 + s.keyExpires); if (s.flags !== undefined) cur.flags = s.flags; if (s.primary && last === 'uid' && cur.ids.length) cur.ids[cur.ids.length - 1].primary = true; } else if (s.by) cur.by.add(s.by.slice(-16)); } }
  } catch { /* one damaged packet does not spoil the ring */ }
  done(); if (!out.length) throw new Error('No keys in this file'); return out;
}
function guard(b: Bytes, k: Key): string { try { const r = new Reader(b, false); r.skip(6); const a = b[5]; if (k.v > 4) r.skip(4); if (a <= 3) { mpi(r); mpi(r); } else if (a === 17) for (let i = 0; i < 4; i++) mpi(r); else if (a === 16) for (let i = 0; i < 3; i++) mpi(r); else if (a === 18 || a === 19 || a === 22) { r.bytes(r.u8()); mpi(r); if (a === 18) r.bytes(r.u8()); } else r.skip(a === 26 ? 56 : a === 28 ? 57 : 32); const u = r.u8(); if (!u) return 'None: anyone with this file can use it'; if (u < 253) return 'Password'; if (k.v > 4) r.skip(1); const c = CIPHER[r.u8()] ?? ''; if (u === 253) r.u8(); const s = r.u8(); return s === 101 ? 'The secret is on a smart card or left out' : ['Password', c].filter(Boolean).join(', '); } catch { return 'Password'; } }
export const sigCard = (s: Sig): Card => { const b = Uint8Array.from(s.by.match(/../g) ?? [], x => parseInt(x, 16)); return { title: s.signer ? uid(s.signer).name : 'PGP signature', image: seal(b.length >= 12 ? b : new Uint8Array([...b, ...b, 7, 7, 7, 7, 7, 7])), lines: lines(['Signed', moment(s.at)], s.expires ? ['Good until', day(secs(+(s.at ?? 0) / 1000 + s.expires))] : null, ['Covers', s.type === 0 ? 'A file' : s.type === 1 ? 'A text' : s.type === 0x20 || s.type === 0x28 || s.type === 0x30 ? 'Withdraws a key' : s.type >= 0x10 && s.type < 0x14 ? 'Someone’s identity' : ''], ['Method', [s.alg, s.hash].filter(Boolean).join(', ')], [s.by.length > 16 ? 'Signed by key' : 'Key number', s.by.length > 16 ? hex(b) : group4(s.by)], UNPROVEN) }; };

export interface Message { cards: Card[]; file?: { name: string; date?: Date; data: Bytes }; sigs: Sig[] }
export async function message(b: Bytes, d = 0): Promise<Message> {
  const out: Message = { cards: [], sigs: [] }, to: string[] = []; let word = '', sealed = '', size = 0;
  for (const p of packets(b)) { const r = new Reader(p.body, false);
    if (p.tag === 1) { const v = r.u8(); if (v === 3) { const id = hex(r.bytes(8), ''); to.push(/^0+$/.test(id) ? 'Someone not named' : `Key ${group4(id)}`); } else { const n = r.u8(); to.push(n ? `Key ${group4(hex(r.bytes(n).subarray(1, 9), ''))}` : 'Someone not named'); } }
    else if (p.tag === 3) { const v = r.u8(); if (v > 4) r.skip(1); word = CIPHER[r.u8()] ?? ' '; } else if (p.tag === 9 || p.tag === 18 || p.tag === 20) { sealed = p.tag === 9 ? 'Old kind, not protected against changes' : p.tag === 20 || p.body[0] === 2 ? `${CIPHER[p.body[1]] ?? ''}, protected against changes` : 'Protected against changes'; size = p.body.length; }
    else if (p.tag === 8 && d < 4) { const a = r.u8(), x = p.body.subarray(1); if (a === 3) throw new Error('This message is packed in a way that is not read yet'); const m = await message(a === 0 ? x : await inflate(x, a === 2 ? 'deflate' : 'deflate-raw', 1 << 28), d + 1); return { cards: [...out.cards, ...m.cards], file: m.file, sigs: [...out.sigs, ...m.sigs] }; }
    else if (p.tag === 11) { r.u8(); const n = r.u8(), name = utf8.decode(r.bytes(n)), t = r.u32(); out.file = { name, date: t ? secs(t) : undefined, data: p.body.subarray(r.pos) }; } else if (p.tag === 2) out.sigs.push(sig(p.body)); }
  if (sealed || to.length || word) out.cards.push({ title: 'Locked message', image: lock(), lines: lines(to.length ? ['For', to.join('\n')] : null, word && [to.length ? 'Also opens with' : 'Opens with', 'A password'], ['Lock', [word.trim(), sealed].filter(Boolean).join(', ')], size ? ['Size inside', `about ${plural(Math.max(1, Math.round(size / 1000)), 'KB', 'KB')}`] : null) }); return out;
}
/** GnuPG's own box of keys: each blob holds one key block or certificate. */
export function kbx(b: Bytes) { const r = new Reader(b, false), keys: Bytes[] = [], certs: Bytes[] = []; let made: Date | undefined; while (r.left >= 20) { const at = r.pos, n = r.u32(), t = r.u8(); if (n < 5 || at + n > b.length) break; if (t === 1) { r.seek(at + 16); made = secs(r.u32()); } else if (t === 2 || t === 3) { r.seek(at + 8); const o = r.u32(), l = r.u32(); if (o + l <= n) (t === 2 ? keys : certs).push(b.subarray(at + o, at + o + l)); } r.seek(at + n); } return { keys, certs, made }; }
export { buf };
