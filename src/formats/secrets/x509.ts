import type { Bytes, Json } from '../../core/types.ts';
import { alg, big, bits, hex, known, named, octets, oidOf, parse, str, time, walk, type Asn } from './asn1.ts';
import { day, digest, key, lines, lock, moment, over, plural, seal, some, state, UNPROVEN, type Card, type Line } from './art.ts';

/* Names */
const SHORT: Record<string, string> = { '2.5.4.3': 'CN', '2.5.4.10': 'O', '2.5.4.11': 'OU', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST', '1.2.840.113549.1.9.1': 'E', '2.5.4.4': 'SN', '2.5.4.42': 'G' };
export const dn = (a?: Asn) => { const o: Record<string, string> = {}; for (const set of a?.kids ?? []) for (const p of set.kids) if (p.kids.length > 1) { const i = oidOf(p.kids[0].body), k = SHORT[i] ?? i, v = str(p.kids[1]).trim(); if (v) o[k] = o[k] ? `${o[k]}, ${v}` : v; } return o; };
let words: Intl.DisplayNames | undefined; const country = (c?: string) => { if (!c) return ''; try { return (words ??= new Intl.DisplayNames('en', { type: 'region' })).of(c.toUpperCase()) ?? c; } catch { return c; } };
export const who = (n: Record<string, string>) => n.CN || n.O || n.OU || n.E || [n.G, n.SN].filter(Boolean).join(' ') || Object.values(n)[0] || '';
const place = (n: Record<string, string>) => [n.L, n.ST !== n.L && n.ST, country(n.C)].filter(Boolean).join(', ');

/* Keys */
const CURVE: Record<string, number> = { X25519: 256, X448: 448, Ed25519: 256, Ed448: 456 };
export function keyKind(spki?: Asn): string {
  if (!spki?.kids[0]) return ''; const a = alg(spki.kids[0]), p = spki.kids[0].kids[1], b = spki.kids[1];
  if (/^RSA/.test(a) && b) try { return `${a}, ${bits(parse(octets(b)).kids[0].body)} bits`; } catch { return a; }
  if (a === 'Elliptic curve') return p?.tag === 6 ? `Elliptic curve, ${named(oidOf(p.body))}` : 'Elliptic curve'; if ((a === 'DSA' || a === 'Diffie-Hellman') && p?.kids[0]) return `${a}, ${bits(p.kids[0].body)} bits`; return CURVE[a] ? a : a;
}
const general = (a: Asn): string => { switch (a.tag) { case 1: case 2: case 6: return new TextDecoder().decode(a.body); case 7: return a.body.length === 4 ? a.body.join('.') : a.body.length === 16 ? ip6(a.body) : hex(a.body); case 4: return who(dn(a.kids[0])); case 0: { const v = a.kids[1]?.kids[0]; return v && !v.con ? str(v) : ''; } case 8: return named(oidOf(a.body)); default: return ''; } };
const ip6 = (b: Bytes) => { const w = Array.from({ length: 8 }, (_, i) => (b[i * 2] << 8 | b[i * 2 + 1]).toString(16)).join(':'); return w.replace(/(^|:)0(:0)+(:|$)/, '::'); };
const USE = ['Signing', 'Approving', 'Locking keys', 'Locking data', 'Agreeing keys', 'Signing certificates', 'Signing revocations'];
interface Ext { names: string[]; use: string[]; ca?: boolean; path?: number; ext: Set<string>; policy: string[]; sct: number; other: Map<string, string> }
const FULCIO: Record<string, string> = { '1.3.6.1.4.1.57264.1.8': 'Signed in with', '1.3.6.1.4.1.57264.1.12': 'Source', '1.3.6.1.4.1.57264.1.13': 'Commit', '1.3.6.1.4.1.57264.1.9': 'Built by' };
function exts(list?: Asn): Ext {
  const o: Ext = { names: [], use: [], ext: new Set(), policy: [], sct: 0, other: new Map() }; let ku: string[] = [];
  for (const e of list?.kids ?? []) try {
    const id = oidOf(e.kids[0].body), raw = octets(e.kids[e.kids.length - 1]); o.ext.add(id); const v = () => parse(raw);
    if (id === '2.5.29.17') o.names = v().kids.map(general).filter(Boolean); else if (id === '2.5.29.19') { const b = v(); o.ca = !!b.kids[0]?.body[0] && b.kids[0].tag === 1; if (b.kids[1]) o.path = b.kids[1].body[0]; }
    else if (id === '2.5.29.37') o.use = v().kids.map(k => named(oidOf(k.body))); else if (id === '2.5.29.15') { const b = v().body; ku = USE.filter((_, i) => b[1] & 128 >> i); } else if (id === '2.5.29.32') o.policy = v().kids.map(k => oidOf(k.kids[0].body));
    else if (id === '1.3.6.1.4.1.11129.2.4.2') { const b = octets(v()); for (let p = 2; p + 2 < b.length; o.sct++) p += 2 + (b[p] << 8 | b[p + 1]); } else if (FULCIO[id]) o.other.set(FULCIO[id], str(v()));
  } catch { /* an extension that cannot be read says nothing */ }
  if (!o.use.length) o.use = ku; return o;
}
const EV = /^2\.23\.140\.1\.1$/, CHECKED: [RegExp, string][] = [[EV, 'The company was checked in person (EV)'], [/^2\.23\.140\.1\.2\.2$/, 'The organisation was checked'], [/^2\.23\.140\.1\.2\.1$/, 'Only the domain was checked']];

export interface Cert { subject: Record<string, string>; issuer: Record<string, string>; from?: Date; to?: Date; card: Card; self: boolean; ca: boolean; print: Bytes; serial: string }
export async function cert(a: Asn): Promise<Cert> {
  const t = a.kids[0]; if (!t || a.kids.length < 3) throw new Error('This is not a certificate'); let i = t.kids[0].cls === 2 ? 1 : 0; const [serial, , issuerA, valid, subjectA, spki] = t.kids.slice(i, i += 6); if (!spki?.con) throw new Error('This is not a certificate');
  const issuer = dn(issuerA), subject = dn(subjectA), from = time(valid.kids[0]), to = time(valid.kids[1]), x = exts(t.kids.slice(i).find(k => k.cls === 2 && k.tag === 3)?.kids[0]), print = await digest(a.raw), self = hex(issuerA.raw) === hex(subjectA.raw), forever = to && to.getUTCFullYear() === 9999;
  const title = who(subject) || x.names[0] || 'Certificate', names = x.names.filter(n => n !== title);
  return { subject, issuer, from, to, self, ca: !!x.ca, print, serial: big(serial.body), card: { title, image: seal(print, over(to)), lines: lines(
    ['Status', forever ? 'Never expires' : state(from, to)], ['Issued by', self ? 'Itself' : [who(issuer), issuer.O && issuer.O !== who(issuer) && issuer.O].filter(Boolean).join(', ')], ['Organisation', [subject.O !== title && subject.O, subject.OU].filter(Boolean).join(', ')], ['Place', place(subject)], ['Email', subject.E !== title ? subject.E ?? '' : ''],
    ['Valid', `${day(from)} to ${forever ? 'forever' : day(to)}`], names.length ? ['Also for', some(names)] : null, x.ca ? ['May', 'Issue other certificates'] : null, x.use.length && !x.ca ? ['Used for', some(x.use)] : null, [...x.policy].map(p => CHECKED.find(([r]) => r.test(p))).filter(Boolean).slice(0, 1).map((c): Line => ['Vetting', c![1]])[0], ...[...x.other].map((l): Line => l),
    ['Key', keyKind(spki)], ['Signed with', alg(a.kids[1])], x.sct ? ['Public logs', `Recorded in ${plural(x.sct, 'log')}`] : null, ['Serial', big(serial.body)], ['Fingerprint', hex(print)]) } };
}
export async function request(a: Asn): Promise<Card> {
  const [, subjectA, spki, attrs] = a.kids[0].kids; const s = dn(subjectA); let x = exts(); let word = false; for (const at of attrs?.kids ?? []) { const id = oidOf(at.kids[0].body); if (id === '1.2.840.113549.1.9.14' || id === '1.3.6.1.4.1.311.2.1.14') x = exts(at.kids[1]?.kids[0]); if (id === '1.2.840.113549.1.9.7') word = true; }
  const title = who(s) || x.names[0] || 'Certificate request'; return { title, image: seal(await digest(a.raw)), lines: lines(['Status', 'Asked for, not issued yet'], ['Organisation', [s.O !== title && s.O, s.OU].filter(Boolean).join(', ')], ['Place', place(s)], ['Email', s.E !== title ? s.E ?? '' : ''], ['Also for', some(x.names.filter(n => n !== title))], ['Used for', some(x.use)], ['Key', keyKind(spki)], ['Signed with', alg(a.kids[1])], word && ['Challenge password', 'Kept hidden']) };
}
const WHY = ['No reason given', 'Key was stolen', 'Issuer was compromised', 'Details changed', 'Replaced', 'No longer used', 'On hold', '', 'Taken off the list', 'Rights withdrawn', 'Issuer was compromised'];
export function crl(a: Asn) {
  const t = a.kids[0].kids; let i = t[0].tag === 2 ? 1 : 0; i++; const issuer = dn(t[i++]), at = time(t[i++]), next = t[i]?.tag === 23 || t[i]?.tag === 24 ? time(t[i++]) : undefined, list = t[i]?.cls === 0 && t[i].tag === 16 ? t[i].kids : [];
  const rows = list.map(r => { let why = ''; for (const e of r.kids[2]?.kids ?? []) if (oidOf(e.kids[0].body) === '2.5.29.21') why = WHY[octets(e.kids[e.kids.length - 1])[2]] ?? ''; return [big(r.kids[0].body), day(time(r.kids[1])), why]; });
  return { issuer, at, next, rows };
}

/* Messages */
export interface Cms { type: string; content?: Bytes; inner: string; certs: Asn[]; signers: Card[]; crls: number; to: string[]; lock: string }
export async function cms(a: Asn): Promise<Cms> {
  const type = oidOf(a.kids[0].body), d = a.kids[1]?.kids[0], out: Cms = { type, inner: '', certs: [], signers: [], crls: 0, to: [], lock: '' }; if (!d) throw new Error('This message is empty');
  if (type === '1.2.840.113549.1.7.2') {
    const e = d.kids[2]; out.inner = oidOf(e.kids[0].body); const c = e.kids[1]?.kids[0]; if (c) out.content = c.tag === 4 ? octets(c) : c.raw;
    for (const k of d.kids.slice(3)) if (k.cls === 2 && k.tag === 0) out.certs = k.kids.filter(x => x.cls === 0); else if (k.cls === 2 && k.tag === 1) out.crls = k.kids.length;
    const found = await Promise.all(out.certs.map(c => cert(c).catch(() => null))), infos = d.kids[d.kids.length - 1]; if (infos.cls === 0 && infos.tag === 17 && d.kids.length > 3) for (const s of infos.kids) { const id = s.kids[1], n = id.kids?.[1] && id.tag === 16 ? big(id.kids[1].body) : '', c = found.find(c => c && c.serial === n) ?? (n ? null : found.find(c => c && !c.ca)); let when: Date | undefined, stamp = false; for (const g of s.kids) if (g.cls === 2 && g.tag < 2) for (const at of g.kids) { const o = oidOf(at.kids[0].body); if (o === '1.2.840.113549.1.9.5') when = time(at.kids[1]?.kids[0]); if (o === '1.2.840.113549.1.9.16.2.14') stamp = true; }
      const iss = id.tag === 16 && id.kids?.[0] ? who(dn(id.kids[0])) : ''; out.signers.push({ title: c ? c.card.title! : iss ? `Certificate from ${iss}` : 'Unnamed signer', image: c ? c.card.image : seal(await digest(s.raw)), lines: lines(['Signed', moment(when)], ['Email', c?.subject.E ?? ''], ['Organisation', c?.subject.O ?? ''], ['Vouched for by', c ? c.self ? 'Itself' : who(c.issuer) : iss], ['Method', [alg(s.kids[2]), alg(s.kids.find((k, i) => i > 2 && k.cls === 0 && k.tag === 16))].filter(Boolean).join(', ')], stamp && ['Timestamp', 'Confirmed by a time service'], UNPROVEN) }); }
  } else if (type === '1.2.840.113549.1.7.3' || type === '1.2.840.113549.1.9.16.1.23') { const r = d.kids.find(k => k.cls === 0 && k.tag === 17); for (const x of r?.kids ?? []) { const id = x.cls === 0 ? x.kids[1] : null; out.to.push(id?.tag === 16 && id.kids[0] ? `Certificate ${big(id.kids[1].body)} from ${who(dn(id.kids[0]))}` : x.cls === 2 && x.tag === 3 ? 'Anyone with the password' : 'Someone not named'); } const e = d.kids.find(k => k.cls === 0 && k.tag === 16); out.lock = e ? alg(e.kids[1]) : ''; }
  return out;
}

/* A certificate and its key in one locked file. Names of keys stay outside the lock. */
export async function pkcs12(a: Asn): Promise<Card[]> {
  const cards: Card[] = [], safe = a.kids[1], mac = a.kids[2]; let sealed = 0, rounds = 0, how = '';
  const bag = async (list: Asn) => { for (const b of list.kids) { const t = oidOf(b.kids[0].body), v = b.kids[1]?.kids[0], names: string[] = []; for (const at of b.kids[2]?.kids ?? []) if (oidOf(at.kids[0].body) === '1.2.840.113549.1.9.20') names.push(str(at.kids[1].kids[0])); if (t.endsWith('.10.1.3') && v) { try { const c = await cert(parse(octets(v.kids[1].kids[0]))); c.card.lines.unshift(...lines(['Saved as', names[0] ?? ''])); cards.push(c.card); } catch { sealed++; } } else if (t.endsWith('.10.1.2') || t.endsWith('.10.1.1')) cards.push({ title: names[0] || 'Private key', image: key(), lines: lines(['Holds', 'A private key'], ['Protection', t.endsWith('1.2') ? `Password, ${pbe(v?.kids[0])}` : 'None: anyone can use it']) }); else if (t.endsWith('.10.1.6') && v) await bag(v); else sealed++; } };
  const data = safe.kids[1]?.kids[0]; if (data && oidOf(safe.kids[0].body).endsWith('.7.1')) for (const c of parse(octets(data)).kids) { const t = oidOf(c.kids[0].body), v = c.kids[1]?.kids[0]; if (t.endsWith('.7.1') && v) await bag(parse(octets(v))); else if (t.endsWith('.7.6') && v) { sealed++; how = pbe(v.kids[1]?.kids[1]); } }
  if (mac) rounds = mac.kids[2] ? parseInt(hex(mac.kids[2].body, ''), 16) : 1;
  const keys = cards.filter(c => c.lines.some(l => l[1] === 'A private key')).length; if (sealed || !cards.length) cards.unshift({ title: 'Locked with a password', image: lock(), lines: lines(['Inside', [sealed && 'Certificates', keys && (keys > 1 ? `${keys} private keys` : 'a private key')].filter(Boolean).join(' and ').replace(/^a/, 'A')], ['Lock', how], rounds > 1 && ['Password check', `${rounds.toLocaleString('en')} rounds`]) }); return cards;
}
/** How a password locks something: "AES-256, PBKDF2". */
export function pbe(a?: Asn): string { if (!a?.kids[0]) return ''; const o = oidOf(a.kids[0].body); if (o !== '1.2.840.113549.1.5.13') return known(o) ?? 'an old method'; const [kdf, enc] = a.kids[1].kids; let n = 0; for (const k of kdf.kids[1]?.kids ?? []) if (k.tag === 2 && !n) n = parseInt(hex(k.body, ''), 16); return `${alg(enc)}, ${alg(kdf)}${n && alg(kdf) === 'PBKDF2' ? ` with ${n.toLocaleString('en')} rounds` : ''}`; }

export function ocsp(a: Asn): Card[] {
  const basic = a.kids[1]?.kids[0]?.kids[1]; if (!basic) return [{ title: 'No answer', image: seal(a.raw), lines: [['Status', ['Successful', 'The question was malformed', 'The service failed', 'Try again later', '', 'A signature was needed', 'Not allowed'][a.kids[0].body[0]] ?? 'Refused']] }];
  const d = parse(octets(basic)).kids[0], at = d.kids.find(k => k.cls === 0 && k.tag === 24), list = d.kids.find(k => k.cls === 0 && k.tag === 16), by = d.kids.find(k => k.cls === 2 && k.tag === 1);
  return (list?.kids ?? []).map((r): Card => { const [id, st, now, ...more] = r.kids, next = more.find(k => k.cls === 2 && k.tag === 0)?.kids[0], good = st.tag === 0; return { title: good ? 'Certificate is good' : st.tag === 1 ? 'Certificate was revoked' : 'Certificate is not known', image: undefined, lines: lines(['Certificate', big(id.kids[3].body)], st.tag === 1 && ['Revoked', moment(time(st.kids[0]))], st.tag === 1 && st.kids[1] ? ['Reason', WHY[st.kids[1].kids[0]?.body[0]] ?? ''] : null, ['Answered by', by ? who(dn(by.kids[0])) : ''], ['Answered', moment(time(at))], ['As of', moment(time(now))], ['Ask again by', moment(time(next))]) }; });
}
export async function stamp(a: Asn): Promise<{ card: Card; certs: Asn[] }> {
  const c = await cms(a); if (!c.content) throw new Error('This timestamp is empty'); const t = parse(c.content).kids, print = t[2], tsa = t.find(k => k.cls === 2 && k.tag === 0); const at = t.find((k, i) => i > 2 && k.tag === 24); const h = octets(print.kids[1]);
  return { certs: c.certs, card: { title: moment(time(at)), image: seal(await digest(a.raw)), lines: lines(['Proves', 'A file with this fingerprint existed at that moment'], ['Confirmed by', c.signers[0]?.title ?? (tsa ? general(tsa.kids[0]) : '')], ['Made with', alg(print.kids[0])], ['Number', big(t[3].body)], ['Fingerprint', hex(h)], UNPROVEN) } };
}
export function catalog(content: Bytes) {
  const t = parse(content), list = t.kids.find((k, i) => i > 2 && k.tag === 16 && k.cls === 0 && k.kids[0]?.con), at = t.kids.find(k => k.tag === 23 || k.tag === 24), facts: Json = {}; const attr = (o: Asn) => { const v = o.kids[1]?.kids[0]; if (!v) return; const p = v.kids; if (p?.[0]?.tag === 30 && p[2]) return [str(p[0]), new TextDecoder('utf-16le').decode(octets(p[2])).replace(/\0+$/, '')]; };
  const rows = (list?.kids ?? []).map(e => { const tag = octets(e.kids[0]), at = new Map<string, string>(); let kind = ''; for (const o of e.kids[1]?.kids ?? []) { const n = attr(o); if (n) at.set(n[0], n[1]); if (oidOf(o.kids[0].body) === '1.3.6.1.4.1.311.2.1.4') for (const x of walk(o)) if (x.tag === 6 && !x.cls && named(oidOf(x.body)).startsWith('SHA')) kind = named(oidOf(x.body)); } const wide = new TextDecoder('utf-16le').decode(tag).replace(/\0+$/, ''); return [at.get('File') ?? '', /^[\dA-F{}-]{20,}$/i.test(wide) ? wide : hex(tag, ''), kind, at.get('OSAttr') ?? '']; });
  for (const o of t.kids[t.kids.length - 1]?.cls === 2 ? t.kids[t.kids.length - 1].kids[0]?.kids ?? [] : []) { const v = o.kids[1] && octets(o.kids[1]); if (v) try { const p = parse(v).kids; if (p[0]?.tag === 30 && p[2]) facts[str(p[0])] = new TextDecoder('utf-16le').decode(octets(p[2])).replace(/\0+$/, ''); } catch { /* not a named value */ } }
  return { at: time(at), rows, facts };
}
export { moment };
