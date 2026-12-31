import { decodeText, esc, Xml, Zip } from '../../core/bytes.ts';
import type { Bytes, Json, Open, Opened, View } from '../../core/types.ts';
import { hex, octets, parse, tree, type Asn } from './asn1.ts';
import { b64, day, deck, digest, key, lines, lock, locked, plural, seal, UNPROVEN, type Card } from './art.ts';
import { catalog, cert, cms, crl, keyKind, moment, ocsp, pbe, pkcs12, request, stamp, who } from './x509.ts';
import * as conf from './conf.ts'; import * as js from './json.ts'; import * as pgp from './pgp.ts'; import * as ssh from './ssh.ts'; import * as store from './stores.ts';

const latin = new TextDecoder('latin1'), utf8 = new TextDecoder(), JSONS = (s: string) => { try { return JSON.parse(s.replace(/^\ufeff/, '')); } catch { throw new Error('This file is cut short or damaged'); } };
interface Block { label: string; bytes: Bytes; head: string }
const blocks = (s: string): Block[] => [...s.matchAll(/-{4,5} ?BEGIN ([^\n]*?) ?-{4,5}[ \t]*\r?\n?([\s\S]*?)(?:-{4,5} ?END [^\n]*|(?=-{5}BEGIN )|$)/g)].slice(0, 5000).map(m => { const h = /^((?:[\w-]+: ?(?:.*\\\r?\n)*.*\r?\n)+)/.exec(m[2].replace(/^\s+/, '')), body = h ? m[2].replace(/^\s+/, '').slice(h[0].length) : m[2]; return { label: m[1].trim(), head: h?.[0] ?? '', bytes: /static key/i.test(m[1]) ? new Uint8Array() : b64(body.replace(/^=[\w+/]{4}\s*$/m, '')) }; });

/* What a lone value is, by its shape, for PEM and DER alike. Private halves are recognised and never read. */
const OPEN = 'None: anyone with this file can use it', priv = (kind: string, guard: string, more: Parameters<typeof lines>[0] = null): Card => ({ title: 'Private key', image: /^None/.test(guard) ? key() : lock(), lines: lines(['Key', kind], ['Protection', guard], more) });
function privateCard(b: Block | { label: string; bytes: Bytes; head: string }): Card {
  const { label, head } = b; if (/static key/i.test(label)) return { title: 'OpenVPN shared key', image: key(), lines: lines(['Holds', 'A secret shared by both ends, open to anyone with this file']) }; if (/tls-crypt-v2/i.test(label)) return { title: 'OpenVPN client key', image: key(), lines: lines(['Holds', 'A secret key, open to anyone with this file']) };
  if (/SIGSTORE|COSIGN/.test(label)) try { const j = JSON.parse(utf8.decode(b.bytes)); return { title: 'Cosign private key', image: lock(), lines: lines(['Protection', `Password, ${j.kdf?.name ?? ''}`], ['Used for', 'Signing containers and releases']) }; } catch { /* told apart below */ }
  const dek = /DEK-Info: *([\w-]+)/.exec(head)?.[1], named1 = /^(RSA|DSA|EC)\b/.exec(label)?.[1], name = named1 === 'EC' ? 'Elliptic curve' : named1 ?? ''; if (dek) return priv(name, `Password, ${dek.replace(/^AES-(\d+).*/, 'AES-$1').replace(/^DES-EDE3.*/, 'Triple DES')}`);
  try { const a = parse(b.bytes), k = a.kids; if (k[0].tag === 16 && k[1]?.tag === 4) return priv('', `Password, ${pbe(k[0])}`); if (k[1]?.tag === 16) return priv(inner(k), OPEN); if (k[1]?.tag === 2) return priv(k.length >= 8 ? `RSA, ${bitsOf(k[1])} bits` : `DSA, ${bitsOf(k[1])} bits`, OPEN); if (k[1]?.tag === 4) { const p = k.find(x => x.cls === 2 && x.tag === 0)?.kids[0]; return priv(p ? keyKind(fake(p)) : 'Elliptic curve', OPEN); } } catch { return priv(name, /ENCRYPTED/.test(label) ? 'Password' : OPEN, ['Condition', 'Damaged or cut short']); } return priv(name, OPEN);
}
const bitsOf = (a: Asn) => { let i = 0; while (i < a.body.length && !a.body[i]) i++; return i < a.body.length ? (a.body.length - i) * 8 - Math.clz32(a.body[i]) + 24 : 0; };
const fake = (curve: Asn): Asn => ({ kids: [{ kids: [{ body: Uint8Array.of(0x2a, 0x86, 0x48, 0xce, 0x3d, 2, 1), kids: [] }, curve] }] }) as unknown as Asn;
/** Size and kind of a PKCS #8 key; only its public number is measured. */
const inner = (k: Asn[]): string => { const a = keyKind({ kids: [k[1]] } as unknown as Asn); if (/^RSA/.test(a)) try { return `${a}, ${bitsOf(parse(octets(k[2])).kids[1])} bits`; } catch { /* no size then */ } return a; };

interface Found { cards: Card[]; also: NonNullable<Opened['also']>; facts: Record<string, string | number | undefined>; view?: View }
async function value(kind: string, bytes: Bytes, out: Found, open: boolean): Promise<void> {
  const a = parse(bytes), look = () => { if (open) out.also.push({ name: 'Structure', view: { kind: 'tree', root: tree(a) } }); };
  switch (kind) {
    case 'certificate': out.cards.push((await cert(a)).card); return look();
    case 'cert-request': out.cards.push(await request(a)); return look();
    case 'public-key': { const spki = a.kids[0]?.tag === 16, k = spki ? keyKind(a) : `RSA, ${bitsOf(a.kids[0])} bits`, f = await digest(bytes); out.cards.push({ title: 'Public key', image: seal(f), lines: lines(['Key', k], ['Use', 'Safe to share. It checks signatures and locks messages for whoever holds the private key'], ['Fingerprint', hex(f)]) }); return look(); }
    case 'dh-params': out.cards.push({ title: 'Key exchange numbers', image: seal(await digest(bytes)), lines: lines(['Kind', 'Diffie-Hellman'], ['Size', `${bitsOf(a.kids[0])} bits`], ['Strength', bitsOf(a.kids[0]) < 2048 ? 'Weak: too short by today’s standards' : ''], ['Use', 'Safe to share. Servers use them to agree on secret keys']) }); return;
    case 'crl': { const c = crl(a); out.facts['Next list'] = day(c.next); const head: Card = { title: who(c.issuer) || 'Revoked certificates', image: seal(await digest(bytes)), lines: lines(['Revoked', plural(c.rows.length, 'certificate')], ['As of', moment(c.at)], ['Next list', moment(c.next)], ['Organisation', c.issuer.O ?? '']) }; if (c.rows.length) { out.view ??= { kind: 'table', sheets: [{ name: 'Revoked', header: true, rows: [['Certificate', 'Revoked', 'Reason'], ...c.rows] }] }; out.also.push({ name: 'About', view: deck([head]) }); } else out.cards.push(head); return; }
    case 'pkcs7': case 'cms-signed': case 'cms-enveloped': case 'timestamp': case 'cat': return message(kind, a, out, look);
    case 'pkcs12': out.cards.push(...await pkcs12(a)); return;
    case 'ocsp': out.cards.push(...ocsp(a).map(c => ({ ...c, image: seal(new Uint8Array(bytes.slice(-40)), !/good/.test(c.title ?? '')) }))); return look();
    default: throw new Error('unknown');
  }
}
async function message(kind: string, a: Asn, out: Found, look: () => void): Promise<void> {
  if (a.kids[0].tag === 16) { if (!a.kids[1]) { out.cards.push({ title: 'Timestamp refused', image: seal(await digest(a.raw)), lines: [['Reason', a.kids[0].kids[1]?.kids[0] ? utf8.decode(octets(a.kids[0].kids[1].kids[0])) : 'Not given']] }); return; } a = a.kids[1]; kind = 'timestamp'; }
  if (kind === 'timestamp') { const s = await stamp(a); out.cards.push(s.card); for (const c of s.certs) try { out.cards.push((await cert(c)).card); } catch { /* left out */ } return look(); }
  const m = await cms(a), certs: Card[] = []; for (const c of m.certs) try { certs.push((await cert(c)).card); } catch { /* left out */ }
  if (m.type.endsWith('.7.3') || m.type.endsWith('.1.23')) { out.cards.push(locked('Encrypted message', ['Opens for', m.to.join('\n')], ['Lock', m.lock])); return; }
  if (m.type !== '1.2.840.113549.1.7.2') throw new Error('unknown');
  if (kind === 'cat' && m.content) { const c = catalog(m.content), named1 = c.rows.some(r => r[0]); out.view = { kind: 'table', sheets: [{ name: 'Files', header: true, rows: [['File', 'Fingerprint', 'Kind', 'Windows version'], ...c.rows].map(r => named1 ? r : r.slice(1)) }] }; out.facts.Made = moment(c.at); for (const [k, v] of Object.entries(c.facts as Record<string, Json>)) if (/^(OS|HWID)/.test(k)) out.facts[k === 'OS' ? 'Windows version' : 'Device'] ??= String(v); if (m.signers.length) out.also.push({ name: 'Signature', view: deck([...m.signers, ...certs]) }); return; }
  if (m.content && kind === 'cms-signed') { const inside = signedView(m.content); if (inside) { out.view = inside; out.also.push({ name: 'Signature', view: deck(m.signers.length ? m.signers : certs) }); out.facts['Signed by'] = m.signers.map(s => s.title).join(', ') || undefined; return; } }
  if (!m.signers.length && !certs.length) out.cards.push({ title: 'Signed message', image: seal(await digest(a.raw)), lines: lines(['Lists of revoked certificates', m.crls ? String(m.crls) : ''], ['Inside', m.content ? plural(m.content.length, 'byte') : 'Nothing']) }); out.cards.push(...m.signers, ...certs.filter(c => !m.signers.some(s => s.title === c.title && s.lines.length > 4)));
}
/** The thing that was signed: mail text, an XML invoice, a PDF. */
function signedView(b: Bytes): View | null {
  const head = latin.decode(b.subarray(0, 2000)); if (/^\s*(<\?xml|<\w)/.test(head)) return { kind: 'text', text: decodeText(b), lang: 'xml' };
  if (/^(Content-|MIME-|From:)/im.test(head)) { const t = decodeText(b), m = /Content-Type: *text\/(plain|html)[^\n]*\n(?:[\w-]+:[^\n]*\n|[ \t][^\n]*\n)*\r?\n([\s\S]*?)(?=\r?\n--|$)/i.exec(t); if (m) return m[1] === 'html' ? { kind: 'mail', html: m[2] } : { kind: 'text', text: m[2].trim(), wrap: true }; }
  const ext = head.startsWith('%PDF') ? 'pdf' : head.startsWith('PK\x03\x04') ? 'zip' : ''; if (ext) return { kind: 'files', entries: [{ path: `Signed file.${ext}`, size: b.length }] };
  let odd = 0; for (const c of b.subarray(0, 4000)) if (c < 9 || c > 13 && c < 32) odd++; return b.length && odd < 3 ? { kind: 'text', text: decodeText(b), wrap: true } : b.length ? { kind: 'files', entries: [{ path: 'Signed file.bin', size: b.length }] } : null;
}
const LABEL: [RegExp, string][] = [[/CERTIFICATE REQUEST/, 'cert-request'], [/^(X509 |TRUSTED )?CERTIFICATE$/, 'certificate'], [/CRL$/, 'crl'], [/^(PKCS7|CMS|PKCS #7)/, 'pkcs7'], [/PUBLIC KEY$/, 'public-key'], [/DH PARAM/, 'dh-params']];
async function pem(kind: string, s: string, out: Found): Promise<void> {
  const all = blocks(s), secret = all.some(b => /PRIVATE|SECRET|STATIC|CLIENT KEY|SERVER KEY/i.test(b.label)), names = [...s.matchAll(/friendlyName: *(.+)/g)].map(m => m[1].trim()); let bad = 0;
  for (const b of all) { if (/^(EC|DSA) PARAMETERS$/.test(b.label)) continue; if (/^OPENSSH PRIVATE|^SSH2 ENCR/.test(b.label)) { try { out.cards.push(...await ssh.sshPrivate(b.bytes)); } catch { out.cards.push(priv('SSH', 'Password')); } continue; } if (/PRIVATE|SECRET|STATIC|CLIENT KEY|SERVER KEY/i.test(b.label)) { const c = privateCard(b); if (names[0] && all.length === 1) c.title = names[0]; out.cards.push(c); continue; }
    let k = LABEL.find(([r]) => r.test(b.label))?.[1]; if (!k) { continue; } if (k === 'pkcs7') { const t = latin.decode(b.bytes.subarray(0, 40)); k = /\x07\x03/.test(t.slice(0, 20)) ? 'cms-enveloped' : kind === 'pkcs7' ? 'cms-signed' : kind; }
    try { await value(k, b.bytes, out, all.length === 1 && !secret); } catch (e) { bad++; if (all.length === 1) throw e; } }
  if (bad) out.facts.Damaged = plural(bad, 'part');
}

const PRIVATE = /^(private-key|ssh-private|ppk|pgp-private|gpg-agent-key|age-key|snk|pvk|tor-key|key-log|wireguard|ovpn|nm-connection|netrc|aws-credentials|htpasswd|password-list|onepif|onepux|bitwarden|otpauth|aegis|twofas|electrum|google-key|jwks|esim|wlan-profile|jwt|bitcoin-wallet|mobileconfig)$/;
const open: Open = async (id, input) => {
  // A damaged file with something private in it must not fall through to a view that would print it.
  try { return await read(id, input); } catch (e) { const s = latin.decode(input.bytes.subarray(0, 1 << 20)); if (!PRIVATE.test(id) || !sure(id, s)) throw e; return { view: deck([locked('Damaged file', ['Holds', 'Something private, so its text is not shown'], ['Problem', 'It is cut short or changed'])]) }; }
};
const sure = (id: string, s: string) => /PRIVATE KEY|SECRET-KEY|PrivateKey\s*=|private-key|"private_key"|PuTTY-User-Key|"(password|secret|seed|d|k)"\s*:|^password=|\bpassword\b|otpauth|_SECRET|CLIENT_RANDOM|aws_secret|<key>|keyMaterial|RSA2|LPA:|eyJ|ed25519v1-secret/im.test(s) || /^(pvk|private-key|password-list|onepux)$/.test(id);

const read: Open = async (id, { bytes: b, name }) => {
  const out: Found = { cards: [], also: [], facts: {} }, text = () => decodeText(b).replace(/^\ufeff/, ''), done = (c: Card[], more: Partial<Opened> = {}): Opened => ({ view: deck(c), ...more }), from = (c: conf.Conf): Opened => ({ view: deck(c.cards), also: c.also, facts: c.facts }), isText = /BEGIN /.test(latin.decode(b.subarray(0, 65536)));
  switch (id) {
    case 'certificate': case 'cert-request': case 'crl': case 'pkcs7': case 'cms-signed': case 'cms-enveloped': case 'pkcs12': case 'private-key': case 'public-key': case 'dh-params': case 'ocsp': case 'timestamp': case 'cat': {
      if (b[0] !== 0x30 && isText) await pem(id, text(), out); else if (id === 'private-key') out.cards.push(privateCard({ label: '', head: '', bytes: b })); else await value(id, b, out, true); if (!out.view && !out.cards.length) throw new Error('Nothing in this file could be read');
      const v = out.view ?? deck(out.cards); if (out.view && out.cards.length) out.also.push({ name: 'Certificates', view: deck(out.cards) }); let inside: Bytes | undefined; if (v.kind === 'files') inside = (await cms(b[0] === 0x30 ? parse(b) : parse(blocks(text())[0].bytes))).content; return { view: v, also: out.also.length ? out.also : undefined, facts: out.facts, ...inside ? { read: () => inside! } : {} }; }
    case 'asn1': { const a = parse(b, true); return { view: { kind: 'tree', root: tree(a) } }; }

    case 'ssh-public': { const s = text(); if (/BEGIN SSH2/.test(s)) { const x = blocks(s)[0], p = await ssh.pub(x.bytes); return done([ssh.pubCard(p, /Comment: *"?([^"\r\n]*)/i.exec(x.head)?.[1] ?? '')]); } return done((await ssh.list(s, false)).map(c => ({ ...c, title: c.title }))); }
    case 'ssh-cert': return done([await ssh.sshCert(text())]);
    case 'authorized-keys': case 'known-hosts': return done(await ssh.list(text(), id === 'known-hosts'));
    case 'ssh-private': await pem(id, text(), out); return done(out.cards);
    case 'ppk': return done([await ssh.ppk(text())]);
    case 'ssh-signature': return done([await ssh.sshSig(blocks(text())[0].bytes)]);

    case 'pgp-public': case 'pgp-private': { const parts = isText ? pgp.armor(text()).map(a => a.bytes) : [b]; const c: Card[] = []; for (const p of parts) c.push(...await pgp.keys(p)); return done(c); }
    case 'pgp-signature': { const c = (isText ? pgp.armor(text()).map(a => a.bytes) : [b]).flatMap(pgp.packets).filter(p => p.tag === 2).map(p => pgp.sigCard(pgp.sig(p.body))); return done(c); }
    case 'pgp-signed': { const s = text(), m = /-----BEGIN PGP SIGNED MESSAGE-----\r?\n(?:[\w-]+: .*\r?\n)*\r?\n([\s\S]*?)\r?\n-----BEGIN PGP SIGNATURE/.exec(s); if (!m) throw new Error('This message is cut short'); const sigs = pgp.armor(s).filter(a => a.kind === 'SIGNATURE').flatMap(a => pgp.packets(a.bytes)).filter(p => p.tag === 2).map(p => pgp.sig(p.body)); return { view: { kind: 'text', text: m[1].replace(/^- /gm, ''), wrap: true }, facts: { Signed: moment(sigs[0]?.at), 'Signed by': sigs[0]?.signer }, also: sigs.length ? [{ name: 'Signature', view: deck(sigs.map(pgp.sigCard)) }] : undefined }; }
    case 'pgp-message': { const m = await pgp.message(isText ? pgp.armor(text())[0].bytes : b), f = m.file; if (!f) return done(m.cards); let odd = 0; for (const c of f.data.subarray(0, 4000)) if (c < 9 || c > 13 && c < 32) odd++; const plain = odd < 2, n = f.name && f.name !== '_CONSOLE' ? f.name : ''; return { view: plain ? { kind: 'text', text: decodeText(f.data), wrap: true } : { kind: 'files', entries: [{ path: n || name.replace(/\.(gpg|pgp|asc)$/i, '') || 'File', size: f.data.length, date: f.date ? +f.date : undefined }] }, read: plain ? undefined : () => f.data.slice(), facts: { File: n || undefined, Signed: moment(m.sigs[0]?.at) || undefined }, also: m.sigs.length ? [{ name: 'Signature', view: deck(m.sigs.map(pgp.sigCard)) }] : undefined }; }
    case 'kbx': { const k = pgp.kbx(b), c: Card[] = []; for (const x of k.keys) try { c.push(...await pgp.keys(x)); } catch { /* the rest still show */ } for (const x of k.certs) try { c.push((await cert(parse(x))).card); } catch { /* the rest still show */ } return done(c.length ? c : [{ title: 'Empty keyring', image: seal(await digest(b)), lines: lines(['Made', moment(k.made)]) }]); }
    case 'gpg-agent-key': { const s = latin.decode(b), g = (k: string) => new RegExp(`^${k}: *(.*)$`, 'm').exec(s)?.[1]?.trim() ?? '', kind = /\((?:\d+:)?rsa|3:rsa/.test(s) ? 'RSA' : /curve[\s\d:]*"?([\w-]+)/.exec(s)?.[1] ?? '', made = /^(\d{4})(\d\d)(\d\d)T/.exec(g('Created')); return done([{ title: 'GnuPG private key', image: /protected-private-key|shadowed/.test(s) ? lock() : key(), lines: lines(['Key', kind], ['Protection', /shadowed-private/.test(s) ? 'Kept on a smart card' : /protected-private/.test(s) ? 'Password' : OPEN], made && ['Made', day(new Date(Date.UTC(+made[1], +made[2] - 1, +made[3])))], ['Note', g('Label')]) }]); }

    case 'jks': case 'jceks': { const r = await store.jks(b, id === 'jceks'); return done(r.cards.length ? r.cards : [locked('Empty keystore')], { facts: { 'Not shown': r.note } }); }
    case 'bks': return done((await store.bks(b)).cards); case 'keytab': return done(await store.keytab(b)); case 'ccache': return done(await store.ccache(b));
    case 'kdbx': return done([store.kdbx(b)]); case 'kdb': return done([store.kdb(b)]); case 'keychain': return done([store.keychain(b)]);
    case 'age': return done([store.age(b)]); case 'age-key': return done(store.ageKeys(text())); case 'ansible-vault': return done([store.vault(text())]); case 'luks': return done([store.luks(b)]);
    case 'openssl-enc': return done([locked('Locked file', ['Opens with', 'A password, in OpenSSL'], ['Size inside', `about ${plural(Math.max(1, b.length - 24), 'byte')}`], ['Lock', 'The file does not say which'])]);
    case 'minisign': case 'signify': { const m = await store.mini(text(), id === 'signify'); return m.text ? { view: { kind: 'text', text: m.text }, also: [{ name: 'Signature', view: deck([m.card]) }] } : done([m.card]); }
    case 'tor-key': return done([await store.tor(b)]); case 'snk': return done([await store.snk(b)]); case 'pvk': return done([store.pvk(b)]); case 'bitcoin-wallet': return done([store.wallet(b)]);

    case 'jwt': return from(await js.jwt(text())); case 'jwks': return from(await js.jwks(JSONS(text()))); case 'sigstore': return from(await js.sigstore(JSONS(text()))); case 'attestation': return from(js.attestation(text()));
    case 'eth-keystore': return from(await js.eth(JSONS(text()))); case 'electrum': return from(js.electrum(JSONS(text()))); case 'google-key': return from(js.google(JSONS(text())));
    case 'verifiable-credential': return done(await js.credential(JSONS(text()))); case 'otpauth': return from(js.otp(text())); case 'aegis': return from(js.aegis(JSONS(text()))); case 'twofas': return from(js.twofas(JSONS(text())));
    case 'onepif': return from(js.onepif(text())); case 'onepux': return from(await js.onepux(b)); case 'bitwarden': return from(js.bitwarden(JSONS(text()))); case 'password-list': return from(js.passwords(text()));

    case 'ovpn': return from(await conf.ovpn(text())); case 'wireguard': return from(conf.wireguard(text(), name)); case 'nm-connection': return from(conf.nm(text())); case 'wlan-profile': return from(conf.wlan(text())); case 'netrc': return from(conf.netrc(text())); case 'aws-credentials': return from(conf.aws(text())); case 'htpasswd': return from(conf.htpasswd(text())); case 'key-log': return { view: conf.keylog(text()) };
    case 'mobileconfig': case 'mobileprovision': { let s: string, by: Card | undefined; if (b[0] === 0x30) { const m = await cms(parse(b)); if (!m.content) throw new Error('This profile is empty'); s = utf8.decode(m.content); by = m.signers[0]; } else s = text(); return from(id === 'mobileconfig' ? await conf.profile(s, by) : await conf.provision(s)); }
    case 'esim': { const p = text().trim().split(/\s/)[0].split('$'); return done([{ title: 'eSIM', image: seal(await digest(new TextEncoder().encode(p[1]))), lines: lines(['Installs from', p[1]], ['Activation code', 'Kept hidden: it works once, for whoever uses it first'], ['Confirmation code', p[4] === '1' ? 'Asked for when installed' : '']) }]); }

    case 'covid-certificate': { const h = await (await import('./health.ts')).hcert(text()); return done(h.cards, { also: [{ name: 'Contents', view: { kind: 'tree', root: h.tree } }] }); } case 'smart-health-card': { const h = await (await import('./health.ts')).shc(text()); return done(h.cards, { also: [{ name: 'Contents', view: { kind: 'tree', root: h.tree } }] }); }
    case 'pkpass': case 'pkpasses': case 'espass': { const p = await import('./pass.ts'), all = id === 'pkpass' ? [await p.pkpass(b)] : id === 'espass' ? [await p.espass(b)] : await p.passes(b); return { view: p.spread(all), facts: all.length === 1 ? all[0].facts : { Passes: all.length } }; }
    case 'asice': return asice(b);
  }
  throw new Error('unknown');
};
/** Signed documents: the files, and who signed them. */
async function asice(b: Bytes): Promise<Opened> {
  const z = new Zip(b), files = z.list().filter(f => !f.dir && f.path !== 'mimetype' && !/^META-INF\//i.test(f.path)), cards: Card[] = []; if (!z.list().some(f => /^META-INF\//i.test(f.path))) throw new Error('No signatures in this file');
  for (const f of z.list()) { if (/^META-INF\/.*\.(p7s|p7m)$/i.test(f.path)) try { cards.push(...(await cms(parse(await z.read(f.path)))).signers); } catch { /* left out */ } if (!/^META-INF\/.*signatures?.*\.xml$/i.test(f.path)) continue; try { for (const s of Xml.parse(await z.text(f.path)).all('Signature')) { const x = s.find('X509Certificate'); if (!x) continue; const c = await cert(parse(b64(x.text))), n = [c.subject.G, c.subject.SN].filter(Boolean).join(' '), at = s.find('SigningTime')?.text; cards.push({ title: n || c.card.title, image: c.card.image, lines: lines(['Signed', at ? moment(new Date(at)) : ''], ['Role', s.find('ClaimedRole')?.text.trim() ?? ''], ['Place', [s.find('City')?.text, s.find('CountryName')?.text].filter(Boolean).join(', ')], ['Vouched for by', c.self ? 'Itself' : who(c.issuer)], ['Timestamp', s.find('SignatureTimeStamp') || s.find('EncapsulatedTimeStamp') ? 'Confirmed by a time service' : ''], UNPROVEN) }); } } catch { /* left out */ } }
  return { view: { kind: 'files', entries: files.map(f => ({ path: f.path, size: f.size, date: f.date })) }, read: p => z.read(p), facts: { Signatures: cards.length, 'Signed by': cards.map(c => c.title).join(', ') || undefined }, also: cards.length ? [{ name: 'Signatures', view: deck(cards) }] : undefined };
}
export default open;
