import { Reader } from '../../core/bytes.ts';
import type { Bytes } from '../../core/types.ts';
import { bits } from './asn1.ts';
import { b64, day, digest, lines, plural, secs, some, state, to64, UNPROVEN, walkArt, type Card } from './art.ts';

const utf8 = new TextDecoder(), take = (r: Reader) => r.bytes(r.u32()), word = (r: Reader) => utf8.decode(take(r)), rd = (b: Bytes) => new Reader(b, false);
export const typeOf = (t: string, n = 0) => { const sk = t.startsWith('sk-') ? ' on a security key' : ''; const c = /nistp(\d+)/.exec(t); return (/rsa/.test(t) ? `RSA${n ? `, ${n} bits` : ''}` : /dss|dsa-|^dsa/.test(t) && !c ? `DSA${n ? `, ${n} bits` : ''}` : c ? `ECDSA, P-${c[1]}` : /ed25519/.test(t) ? 'Ed25519' : /ed448/.test(t) ? 'Ed448' : t) + sk; };
export interface Pub { type: string; kind: string; print: Bytes; words: string }
export async function pub(b: Bytes): Promise<Pub> { const r = rd(b), type = word(r); if (!/^[\w@.-]{3,60}$/.test(type)) throw new Error('This is not an SSH key'); let n = 0; if (type === 'ssh-rsa') { take(r); n = bits(take(r)); } if (type === 'ssh-dss') n = bits(take(r)); const print = await digest(b); return { type, kind: typeOf(type, n), print, words: `SHA256:${to64(print).replace(/=+$/, '')}` }; }
const WEAK = (p: Pub) => /dss/.test(p.type) ? 'Weak: servers no longer accept this kind' : /^RSA, (\d+)/.exec(p.kind) && +/^RSA, (\d+)/.exec(p.kind)![1] < 2048 ? 'Weak: too short by today’s standards' : '';
export const pubCard = (p: Pub, title: string, ...more: Parameters<typeof lines>): Card => ({ title: title || `${p.kind.split(',')[0]} key`, image: walkArt(p.print), lines: lines(...more, ['Key', p.kind], ['Strength', WEAK(p)], ['Fingerprint', p.words]) });

const TYPED = /((?:sk-)?(?:ssh-(?:rsa|dss|ed25519|ed448)|ecdsa-sha2-nistp\d{3})(?:@openssh\.com)?|(?:sk-)?(?:ssh-(?:rsa|dss|ed25519)|ecdsa-sha2-nistp\d{3}|rsa-sha2-\d+)-cert-v01@openssh\.com)[ \t]+(AAAA[\w+/]+=*)[ \t]*(.*)$/;
const MAY: Record<string, string> = { 'no-pty': 'No terminal', 'no-port-forwarding': 'No tunnels', 'no-agent-forwarding': 'No agent forwarding', 'no-X11-forwarding': 'No windows', restrict: 'Everything not listed is off', 'cert-authority': 'Trusts every key this one signs' };
export async function list(text: string, hosts: boolean): Promise<Card[]> {
  const out: Card[] = []; let bad = 0, note = '';
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim(); if (!l) { note = ''; continue; } if (l[0] === '#') { note = l.replace(/^#+\s*/, ''); continue; } const m = TYPED.exec(l); if (!m) { bad++; continue; } if (out.length >= 5000) break;
    try {
      const p = await pub(b64(m[2])), before = l.slice(0, m.index).trim();
      if (hosts) { const [a, b] = before.split(/\s+/), mark = a?.[0] === '@' ? a : '', names = ((mark ? b : a) ?? '').split(','), hidden = names[0].startsWith('|1|'), clean = names.map(n => n.replace(/^\[(.+)\]:(\d+)$/, '$1, port $2')); out.push(pubCard(p, hidden ? 'Hidden name' : clean[0], ['Also known as', some(clean.slice(1))], mark && ['Marked', mark === '@revoked' ? 'Do not trust' : 'Vouches for other servers'], ['Note', m[3]])); }
      else { const o = before.match(/[\w-]+(?:="(?:\\.|[^"\\])*")?/g) ?? [], get = (k: string) => o.find(x => x.toLowerCase().startsWith(`${k}="`))?.slice(k.length + 2, -1).replace(/\\"/g, '"') ?? ''; out.push(pubCard(p, m[3] || note, ['Can only run', get('command')], ['Only from', get('from')], ['Until', get('expiry-time').replace(/^(\d{4})(\d\d)(\d\d).*/, (_, y, mo, d) => day(new Date(Date.UTC(+y, +mo - 1, +d))))], ['Limits', some(o.map(x => MAY[x] ?? '').filter(Boolean))])); }
    } catch { bad++; }
  }
  if (!out.length) throw new Error('No keys in this file'); return out;
}
export async function sshCert(text: string): Promise<Card> {
  const m = TYPED.exec(text.trim()); if (!m) throw new Error('This is not an SSH certificate'); const r = rd(b64(m[2])), type = word(r); take(r); const t = type.replace(/-cert-v01@openssh\.com$/, ''); let n = 0; const start = r.pos;
  if (/^(ssh-rsa|rsa-)/.test(t)) { take(r); n = bits(take(r)); } else if (t === 'ssh-dss') { n = bits(take(r)); take(r); take(r); take(r); } else if (t.startsWith('ecdsa')) { take(r); take(r); } else if (t.startsWith('sk-ecdsa')) { take(r); take(r); take(r); } else if (t.startsWith('sk-')) { take(r); take(r); } else take(r);
  void start; const serial = r.v.getBigUint64(r.pos); r.skip(8); const kind = r.u32(), id = word(r), pr = rd(take(r)), who: string[] = []; while (!pr.end) who.push(word(pr)); const a = r.v.getBigUint64(r.pos), z = r.v.getBigUint64(r.pos + 8); r.skip(16); const max = 0xffffffffffffffffn, from = a ? secs(Number(a)) : undefined, to = z === max ? undefined : secs(Number(z)), crit = rd(take(r)), limits: [string, string][] = [];
  while (!crit.end) { const k = word(crit), v = rd(take(crit)); limits.push([k === 'force-command' ? 'Can only run' : k === 'source-address' ? 'Only from' : k, v.left ? word(v) : 'Yes']); } const ex = rd(take(r)), may: string[] = []; while (!ex.end) { may.push(word(ex).replace(/^permit-/, '').replace(/-/g, ' ')); take(ex); } take(r); const ca = await pub(take(r)), print = await digest(b64(m[2]));
  return { title: id || m[3] || 'SSH certificate', image: walkArt(print), lines: lines(['Status', to ? state(from, to) : 'Never expires'], ['For', kind === 2 ? 'A server' : 'A person'], [kind === 2 ? 'Server names' : 'Can sign in as', some(who) || 'Anyone'], to && ['Valid', `${day(from) || 'always'} to ${day(to)}`], ...limits, ['May use', may.join(', ')], ['Key', typeOf(t, n)], ['Issued by', `${ca.kind}\n${ca.words}`], serial ? ['Serial', String(serial)] : null, ['Comment', m[3]]) };
}
/** Only the public half and the locks are read. */
export async function sshPrivate(b: Bytes): Promise<Card[]> {
  const r = rd(b); if (r.text(15) !== 'openssh-key-v1') throw new Error('unknown'); const cipher = word(r), kdf = word(r), ko = rd(take(r)), n = r.u32(), keys: Pub[] = []; let rounds = 0; if (ko.left > 8) { take(ko); rounds = ko.u32(); } for (let i = 0; i < Math.min(n, 64); i++) keys.push(await pub(take(r))); const notes: string[] = [];
  if (cipher === 'none') try { const s = rd(take(r)); s.skip(8); for (let i = 0; i < keys.length; i++) { const t = word(s), skip = t === 'ssh-rsa' ? 6 : t === 'ssh-dss' ? 5 : t.startsWith('ecdsa') ? 3 : t === 'sk-ssh-ed25519@openssh.com' ? 2 : t.startsWith('sk-ecdsa') ? 3 : 2; for (let j = 0; j < skip; j++) take(s); if (t.startsWith('sk-')) { s.skip(1); take(s); take(s); } notes.push(word(s)); } } catch { /* the name is a nicety */ }
  return keys.map((p, i) => pubCard(p, notes[i] || `${p.kind.split(',')[0]} private key`, ['Holds', 'A private key'], ['Protection', cipher === 'none' ? 'None: anyone with this file can use it' : `Password, ${cipher.replace(/@.*/, '').toUpperCase().replace('AES', 'AES-').replace(/-CTR|-CBC|-GCM/, '')}${kdf === 'bcrypt' ? `, bcrypt with ${plural(rounds, 'round')}` : ''}`]));
}
export async function ppk(text: string): Promise<Card> {
  const g = (k: string) => new RegExp(`^${k}: *(.*?)\\r?$`, 'm').exec(text)?.[1] ?? '', m = /^PuTTY-User-Key-File-(\d): *(\S+)/m.exec(text)!, at = /^Public-Lines: *(\d+)\r?\n/m.exec(text), p = await pub(b64(text.slice(at!.index + at![0].length).split(/\r?\n/).slice(0, Math.min(400, +at![1])).join(''))), enc = g('Encryption');
  return pubCard(p, g('Comment') || 'PuTTY key', ['Holds', 'A private key'], ['Protection', enc === 'none' ? 'None: anyone with this file can use it' : `Password, ${enc.toUpperCase().replace('AES256-CBC', 'AES-256')}${g('Key-Derivation') ? `, ${g('Key-Derivation')} with ${Math.round(+g('Argon2-Memory') / 1024)} MB` : ''}`], ['Made for', `PuTTY ${+m[1] > 2 ? '0.75 or newer' : 'of any age'}`]);
}
export async function sshSig(b: Bytes): Promise<Card> { const r = rd(b); if (r.str(6) !== 'SSHSIG') throw new Error('This is not an SSH signature'); r.u32(); const p = await pub(take(r)), ns = word(r); take(r); const h = word(r); return pubCard(p, 'SSH signature', ['Made for', ns === 'git' ? 'A Git commit or tag' : ns === 'file' ? 'A file' : ns], ['Method', h.toUpperCase().replace('SHA', 'SHA-')], UNPROVEN); }
