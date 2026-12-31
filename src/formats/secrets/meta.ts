import type { Meta } from '../../core/types.ts';

type B = Uint8Array;
const latin = new TextDecoder('latin1'), text = (h: B, n = h.length) => { const u = h[0] === 0xff && h[1] === 0xfe; return u ? new TextDecoder('utf-16le').decode(h.subarray(2, n * 2)) : latin.decode(h.subarray(h[0] === 0xef && h[1] === 0xbb ? 3 : 0, n)); };
const ext = (n: string) => /\.([a-z0-9_-]{1,24})$/i.exec(n)?.[1].toLowerCase() ?? '';

/* What a DER file is can only be told by its shape. One step into the tree is enough. */
interface N { t: number; at: number; end: number; n: number }
const node = (h: B, p: number, end: number): N | null => { if (p + 2 > end) return null; const t = h[p]; let n = h[p + 1], at = p + 2; if (n === 0x80) return { t, at, end, n: -1 }; if (n > 0x80) { const k = n & 127; if (k > 4 || at + k > h.length) return null; n = 0; for (let i = 0; i < k; i++) n = n * 256 + h[at + i]; at += k; } return { t, at, end: at + n, n }; };
const kids = (h: B, p: N, max = 8) => { const out: N[] = []; for (let at = p.at; out.length < max && at < Math.min(p.end, h.length);) { const c = node(h, at, h.length); if (!c || (c.n < 0 ? false : c.end > p.end)) break; out.push(c); if (c.n < 0) { const i = kids(h, c, 1)[0]; if (i && i.t === 6) { /* its first child still tells */ } break; } at = c.end; } return out; };
const hex = (h: B, n: N, max = 16) => { let s = ''; for (let i = n.at; i < Math.min(n.end, n.at + max, h.length); i++) s += h[i].toString(16).padStart(2, '0'); return s; };
const P7 = '2a864886f70d0107';
function der(h: B, name: string): string {
  const top = node(h, 0, h.length); if (!top || top.t !== 0x30) return ''; const small = h.length < 65536; if (top.n >= 0 && (small ? top.end > h.length + 0 || top.end < h.length - 2 : top.end < h.length)) return '';
  const k = kids(h, top), [a, b, c] = k; if (!a) return '';
  if (a.t === 6) { const o = hex(h, a); if (!o.startsWith(P7)) return small && top.n > 0 ? 'asn1' : ''; const ct = o.slice(16); if (ct === '03') return 'cms-enveloped'; if (ct !== '02') return 'asn1';
    const s = latin.decode(h.subarray(0, 65536)); if (/<key>(ApplicationIdentifierPrefix|TeamIdentifier|ProvisionedDevices)<\/key>/.test(s)) return 'mobileprovision'; if (/<key>PayloadType<\/key>/.test(s)) return 'mobileconfig'; const near = hex(h, { t: 0, at: 0, end: 160, n: 160 }, 160); if (near.includes('2b060104018237' + '0a01')) return 'cat'; if (near.includes('2a864886f70d0109100104')) return 'timestamp';
    const w = b && kids(h, b, 1)[0], sd = w && kids(h, w); return sd?.[1]?.t === 0x31 && sd[1].n === 0 && sd[1].end === sd[1].at ? 'pkcs7' : 'cms-signed'; }
  if (a.t === 10 && a.n === 1 && b?.t === 0xa0) return 'ocsp';
  if (a.t === 2) { if (a.n === 1 && h[a.at] === 3 && b?.t === 0x30 && kids(h, b, 1)[0]?.t === 6 && hex(h, kids(h, b, 1)[0]).startsWith(P7)) return 'pkcs12';
    if (a.n === 1 && h[a.at] < 2) { if (b?.t === 0x30 && c?.t === 4) return 'private-key'; if (b?.t === 4) return 'private-key'; if (b?.t === 2 && k.length >= 6) return 'private-key'; }
    if (b?.t === 2 && k.length === 2 && a.n > 100) return b.n < 6 && h[b.at] ? 'public-key' : 'dh-params'; return small && top.n > 0 ? 'asn1' : ''; }
  if (a.t === 0x30) {
    const i = kids(h, a); if (i[0]?.t === 6 && b?.t === 3) return 'public-key'; if (i[0]?.t === 6 && b?.t === 4) return 'private-key'; if (i[0]?.t === 2 && i[0].n === 1 && b?.t === 0x30 && kids(h, b, 1)[0]?.t === 6 && hex(h, kids(h, b, 1)[0]) === P7 + '02') return 'timestamp';
    if (b?.t === 0x30 && (c?.t === 3 || top.end > h.length)) { const time = (n?: N) => n?.t === 0x17 || n?.t === 0x18; if (i[0]?.t === 0xa0 || i[0]?.t === 2 && i[3]?.t === 0x30 && time(kids(h, i[3], 1)[0])) return 'certificate'; if (time(i[3]) || time(i[2])) return 'crl'; if (i[0]?.t === 2 && i[0].n === 1 && h[i[0].at] === 0) return 'cert-request'; }
  }
  return small && top.n > 4 && (k.length > 0 && k[k.length - 1].end === top.end) && /^(der|asn1?|ber|cer|crt|key|bin|)$/.test(ext(name)) ? 'asn1' : '';
}

const PEM = /(?:^|\n)[ \t]*-{4,5} ?BEGIN ([A-Z0-9][\w #.-]{0,60}?) ?-{4,5}[ \t]*(?:\r?\n|$)/, KEYED = /^(pem|crt|cer|cert|der|key|csr|req|crl|p7[bcmsr]|p12|pfx|p8|pub|ppk|gpg|pgp|asc|sig|age|ca-bundle|bundle|txt|id|priv|pk|sec|sign)$/;
const NAMES: [RegExp, string][] = [[/^PGP PUBLIC/, 'pgp-public'], [/^PGP PRIVATE|^PGP SECRET/, 'pgp-private'], [/^PGP SIGNED/, 'pgp-signed'], [/^PGP SIGNATURE/, 'pgp-signature'], [/^PGP|^PGP MESSAGE/, 'pgp-message'], [/^OPENSSH PRIVATE|^SSH2 ENCRYPTED PRIVATE/, 'ssh-private'], [/^SSH2 PUBLIC/, 'ssh-public'], [/^SSH SIGNATURE/, 'ssh-signature'], [/^AGE ENCRYPTED/, 'age'], [/PRIVATE KEY|STATIC KEY|CLIENT KEY|SERVER KEY|SECRET KEY/i, 'private-key'], [/CERTIFICATE REQUEST/, 'cert-request'], [/^(X509 |TRUSTED )?CERTIFICATE$/, 'certificate'], [/CRL$/, 'crl'], [/^(PKCS7|CMS|PKCS #7 SIGNED DATA)$/, 'pkcs7'], [/PUBLIC KEY$/, 'public-key'], [/^(X9\.42 )?DH PARAM/, 'dh-params'], [/^(EC|DSA) PARAMETERS$/, 'private-key']];
function pem(s: string, name: string): string {
  const m = PEM.exec(s); if (!m) return ''; const before = s.slice(0, m.index).trim(); if (before && !KEYED.test(ext(name)) && (before.length > 20000 || /["{}`;<>]|\b(import|const|var|def|function)\b|^#!/.test(before))) return '';
  const all = [...s.matchAll(new RegExp(PEM.source, 'g'))].map(x => NAMES.find(([r]) => r.test(x[1]))?.[1] ?? ''); if (all.includes('private-key')) { if (all[0] === 'certificate') return 'certificate'; if (/^(EC|DSA) PARAMETERS$/.test(m[1]) && all.length === 1) return ''; return 'private-key'; } return all.find(Boolean) ?? '';
}

const KEYTYPE = '(?:sk-)?(?:ssh-(?:rsa|dss|ed25519|ed448)|ecdsa-sha2-nistp\\d{3})(?:@openssh\\.com)?', CERTTYPE = '(?:sk-)?(?:ssh-(?:rsa|dss|ed25519)|ecdsa-sha2-nistp\\d{3}|rsa-sha2-\\d+)-cert-v01@openssh\\.com';
const SSH = new RegExp(`^${KEYTYPE}[ \\t]+AAAA[\\w+/]+=*`), SSHCERT = new RegExp(`^${CERTTYPE}[ \\t]+AAAA`), HOST = new RegExp(`^(?:@(?:cert-authority|revoked)[ \\t]+)?[^\\s"]+[ \\t]+${KEYTYPE}[ \\t]+AAAA`), OPT = new RegExp(`^[a-zA-Z][\\w-]*(?:=[^ ]*"|[, ]).{0,2000}?${KEYTYPE}[ \\t]+AAAA`);
function lines(s: string, name: string): string {
  const e = ext(name), l = s.slice(0, 60000).split(/\r?\n/, 4000).map(x => x.trim()).filter(Boolean), f = l.filter(x => x[0] !== '#'), a = f[0] ?? ''; if (!a) return '';
  if (SSHCERT.test(a)) return 'ssh-cert'; if (SSH.test(a)) return f.length > 1 || /authorized/i.test(name) ? 'authorized-keys' : 'ssh-public'; if (/^(no-|restrict|command=|from=|environment=|permit|cert-authority|expiry-time=|principals=|tunnel=|agent-|port-|pty)/.test(a) && OPT.test(a)) return 'authorized-keys'; if (HOST.test(a)) return 'known-hosts';
  if (/^(otpauth(-migration)?:\/\/)/i.test(a)) return 'otpauth'; if (/^LPA:1\$[\w.-]+\$/i.test(a)) return 'esim'; if (/^HC1:[0-9A-Z $%*+\-./:]{40,}$/.test(a)) return 'covid-certificate'; if (/^shc:\/\d{40,}/.test(a)) return 'smart-health-card';
  if (/^(Bearer |Authorization: Bearer )?eyJ[\w-]{8,}\.[\w-]*\.[\w-]*(\.[\w-]+\.[\w-]+)?(~[\w~.=-]*)?$/i.test(a) && f.length === 1) return 'jwt';
  if (/^PuTTY-User-Key-File-\d: /.test(a)) return 'ppk'; if (/^AGE-(SECRET-KEY|PLUGIN-\w+)-1|^age1[02-9ac-hj-np-z]{50,}$/i.test(a)) return 'age-key'; if (/^\$ANSIBLE_VAULT;\d/.test(a)) return 'ansible-vault';
  if (/^untrusted comment: /.test(a)) return /^untrusted comment: .*(signify|openbsd|verify with [\w.-]+\.pub)/i.test(a) && !/minisign/i.test(a) ? 'signify' : /^(RW|RU|Uk|RWQ)[\w+/]{30,}/.test(f[1] ?? '') ? (/^trusted comment/.test(f[2] ?? '') || /minisign/i.test(a) ? 'minisign' : 'signify') : '';
  if (/^(CLIENT_RANDOM|(CLIENT|SERVER)_(HANDSHAKE_)?TRAFFIC_SECRET(_\d)?|CLIENT_EARLY_TRAFFIC_SECRET|EXPORTER_SECRET|RSA) [\da-f]{16,64} [\da-f]{64,96}$/i.test(a)) return 'key-log';
  if (/^\[Interface\]$/i.test(a) && /^\s*(PrivateKey|Address|ListenPort|DNS)\s*=/im.test(s)) return 'wireguard'; if (/^\s*\[Peer\]\s*$/im.test(s) && /^\s*PublicKey\s*=\s*[\w+/]{43}=/m.test(s)) return 'wireguard';
  if (e === 'ovpn' || /^\s*remote\s+\S+/m.test(s) && /^\s*(client|tls-client|dev\s+(tun|tap)\S*)\s*$/m.test(s) && /^\s*(proto|<ca>|ca|cipher|auth-user-pass|dev)\b/m.test(s) && !/[{};]\s*$/m.test(a)) return 'ovpn';
  if (/^\[connection\]$/.test(a) && /^type=\w/m.test(s) && /^(uuid|id)=/m.test(s)) return 'nm-connection'; if (/^\[[^\]\n]+\]$/.test(a) && /^\s*aws_(access_key_id|secret_access_key|session_token)\s*=/m.test(s)) return 'aws-credentials';
  if (/^(machine\s+\S+|default)(\s+(login|password|account)\s+\S+|$)/.test(a) && /\b(login|password)\s+\S/.test(s) && !/[={(]/.test(a)) return 'netrc'; if (/^[^\s:]+:(\$(apr1|2[aby]|5|6|y)\$[./\w$=-]{12,}|\{SHA\}[\w+/]{27}=)$/.test(a)) return 'htpasswd';
  if (/^\(?(Created|Key|Token|Uid|Use-for-ssh): |^Key: \(/.test(a) && /\((shadowed-|protected-)?private-key/.test(s) || /^\((shadowed-|protected-)?private-key\b/.test(a)) return 'gpg-agent-key';
  if (/^"?(url|name|"?title"?)"?,/i.test(a) && /password/i.test(a) && (/^"?name"?,"?url"?,"?username"?,"?password"?/i.test(a) || /^url,username,password,/i.test(a) || /^"url","username","password",/i.test(a) || /^title,url,username,password/i.test(a) || /^"?group"?,"?title"?,"?username"?,"?password"?/i.test(a))) return 'password-list'; if (/^folder,favorite,type,name,notes,fields,reprompt,login_uri|^"Group","Title","Username","Password"/.test(a)) return 'password-list';
  if (/^\{"itemsCount|^\{.*"(typeName|securityLevel)":"[\w.]+".*\}$/.test(a) && /"securityLevel"|\*\*\*5642bee8/.test(s)) return 'onepif';
  return '';
}

function json(s: string): string {
  const has = (...r: RegExp[]) => r.every(x => x.test(s));
  if (has(/"mediaType"\s*:\s*"application\/vnd\.dev\.sigstore\.bundle/)) return 'sigstore'; if (has(/"base64Signature"\s*:/, /"rekorBundle"|"cert"\s*:/)) return 'sigstore'; if (has(/"payloadType"\s*:\s*"application\/vnd\.in-toto/, /"signatures"\s*:/)) return 'attestation';
  if (has(/"crypto"\s*:\s*\{/i, /"ciphertext"\s*:/, /"kdfparams"\s*:/)) return 'eth-keystore'; if (has(/"keys"\s*:\s*\[\s*\{/, /"kty"\s*:/) || /^\s*\{/.test(s) && has(/"kty"\s*:\s*"(RSA|EC|OKP|oct)"/, /"(n|x|k)"\s*:/) && s.length < 9000 && !/"cnf"/.test(s)) return 'jwks';
  if (has(/"db"\s*:\s*("|\{)/, /"header"\s*:\s*\{\s*"slots"\s*:/)) return 'aegis'; if (has(/"(services|servicesEncrypted)"\s*:/, /"schemaVersion"\s*:/, /"appVersionCode"|"otp"\s*:/)) return 'twofas'; if (has(/"encrypted"\s*:\s*(true|false)/, /"(items|encKeyValidation_DO_NOT_EDIT)"\s*:/, /"(folders|collections|passwordProtected|login|kdfIterations)"\s*:/)) return 'bitwarden';
  if (has(/"verifiableCredential"\s*:\s*\[\s*"eyJ/)) return 'smart-health-card'; if (has(/www\.w3\.org\\?\/(2018\\?\/credentials|ns\\?\/credentials)/, /"(credentialSubject|verifiableCredential)"\s*:/)) return 'verifiable-credential';
  if (has(/"type"\s*:\s*"service_account"/, /"private_key"\s*:/) || has(/^\s*\{\s*"(web|installed)"\s*:\s*\{/, /"client_id"\s*:/, /"(client_secret|auth_uri)"\s*:/)) return 'google-key'; if (has(/"seed_version"\s*:/, /"(keystore|wallet_type)"\s*:/)) return 'electrum';
  if (has(/"protected"\s*:\s*"eyJ/, /"(payload|ciphertext)"\s*:/)) return 'jwt'; return '';
}

function look(h: B, name: string): string {
  if (h.length < 8) return ''; const e = ext(name), c = h[0];
  if (c === 0x30) { const k = der(h, name); if (k) return k; }
  if (c === 0x50 && h[1] === 0x4b) { const s = latin.decode(h.subarray(0, 65536)); if (e === 'pkpasses') return 'pkpasses'; if (e === 'pkpass' || /PK\x03\x04[^]{26}pass\.json/.test(s.slice(0, 4000)) || s.includes('pass.json') && s.includes('manifest.json')) return 'pkpass'; if (e === 'espass') return 'espass'; if (/^PK\x03\x04[^]{26}mimetype(?:[^]{0,40})?application\/vnd\.etsi\.asic-[es]\+zip/.test(s.slice(0, 200)) || /^(asice|asics|sce|scs|bdoc)$/.test(e)) return 'asice'; if (e === '1pux' || s.includes('export.data') && s.includes('export.attributes')) return 'onepux'; return ''; }
  const u32 = (p: number) => h[p] * 2 ** 24 + (h[p + 1] << 16 | h[p + 2] << 8 | h[p + 3]);
  if (c === 0xfe && u32(0) === 0xfeedfeed && u32(4) < 3) return 'jks'; if (c === 0xce && u32(0) === 0xcececece) return 'jceks'; if (c === 0 && (u32(0) === 1 || u32(0) === 2) && u32(4) === 20 && u32(28) > 100 && u32(28) < 1e6) return 'bks';
  if (c === 5 && (h[1] === 2 || h[1] === 1) && /^(keytab|kt|)$/.test(e) && u32(2) > 20 && u32(2) < 4096) return 'keytab'; if (c === 5 && (h[1] === 4 || h[1] === 3) && (e === 'ccache' || /krb5cc/.test(name) || h[1] === 4 && h[2] === 0 && h[3] === 12 && h[5] === 1 && h[7] === 8)) return 'ccache';
  if (h.length > 32 && h[8] === 0x4b && h[9] === 0x42 && h[10] === 0x58 && h[11] === 0x66 && h[4] === 1) return 'kbx';
  if ((c === 7 || c === 6) && h[1] === 2 && h[2] === 0 && h[3] === 0 && h[5] === 0x24 && /RSA[12]/.test(latin.decode(h.subarray(8, 12)))) return 'snk'; if (c === 0 && h[1] === 0x24 && h[2] === 0 && h[3] === 0 && latin.decode(h.subarray(20, 24)) === 'RSA1') return 'snk';
  const s = text(h), t = s.trimStart(); const bdb = h.length > 512 && (u32(12) === 0x62310500 || u32(12) === 0x00053162); if (bdb && (/wallet/i.test(name) || /\x07keymeta|\x0adefaultkey|\x04pool|\x10walletdescriptor|\x04ckey/.test(s)) || t.startsWith('SQLite format 3') && (/^(\xf9\xbe\xb4\xd9|\x0b\x11\x09\x07|\xfa\xbf\xb5\xda|\x1c\x16\x3f\x28|\x0a\x03\xcf\x40)$/.test(s.slice(68, 72)))) return 'bitcoin-wallet';
  if (c >= 0x80 && c < 0xf0) { const k = packets(h, e); if (k) return k; }
  let bin = 0; for (let i = 0; i < Math.min(512, h.length); i++) if (h[i] < 9) bin++; if (bin > 2 && !(h[0] === 0xff && h[1] === 0xfe)) return t.startsWith('age-encryption.org/v1') ? 'age' : '';
  if (t[0] === '{' || t[0] === '[') { const k = json(s); if (k) return k; }
  if (t[0] === '<') { if (/<key>PayloadType<\/key>/.test(s) && (/<key>PayloadContent<\/key>/.test(s) || e === 'mobileconfig')) return 'mobileconfig'; return /<WLANProfile\b[^>]*www\.microsoft\.com\/networking\/WLAN\/profile/.test(s.slice(0, 1000)) ? 'wlan-profile' : ''; }
  return pem(s, name) || lines(s, name);
}
/** Bare OpenPGP packets: the first tag, a sane length and a known version. */
function packets(h: B, e: string): string {
  const c = h[0]; let tag = c >> 2 & 15, p = 1, n = 0; if (c & 64) { tag = c & 63; const l = h[1]; p = l < 192 ? 2 : l < 224 ? 3 : 6; n = l < 192 ? l : l < 224 ? (l - 192 << 8) + h[2] + 192 : 99; } else { const k = c & 3; p = [2, 3, 5, 1][k]; for (let i = 1; i < p; i++) n = n * 256 + h[i]; if (k === 3) n = 99; }
  const v = h[p], known = /^(gpg|pgp|asc|sig|key|pub|sec|sign|kbx|)$/.test(e); if (!known) return '';
  if (tag === 6 && v > 2 && v < 7 && n > 40 && n < 3000 && h[p + 5] < 40) return 'pgp-public'; if (tag === 5 && v > 2 && v < 7 && n > 40) return 'pgp-private'; if (tag === 2 && v > 2 && v < 7 && n > 30 && h[p + 1] < 0x42 && h[p + 2] < 40 && h[p + 3] < 15) return 'pgp-signature'; if (tag === 1 && (v === 3 || v === 6) && n > 40) return 'pgp-message'; if (tag === 3 && v > 3 && v < 7 && n < 80 && h[p + 1] < 14) return 'pgp-message'; if (tag === 8 && v < 4 && /^(gpg|pgp|sig)$/.test(e)) return 'pgp-message'; if (tag === 4 && v === 3 && n === 13) return 'pgp-message'; return '';
}
const seen = new WeakMap<B, [string, string]>(), kind = (h: B, n: string) => { let k = seen.get(h); if (!k || k[0] !== n) { let r = ''; try { r = look(h, n); } catch { /* not one of these */ } seen.set(h, k = [n, r]); } return k[1]; };
const m = (id: string, name: string, ext: string[] = [], more: Partial<Meta> = {}): Meta => ({ id, name, ext, group: 'crypto', sniff: (h, n) => kind(h as B, n) === id, ...more });

export default [
  m('certificate', 'Certificate', ['crt', 'cer', 'pem', 'der', 'cert', 'ca-bundle']), m('cert-request', 'Certificate request', ['csr', 'req', 'certsigningrequest', 'p10']), m('crl', 'Revoked certificates', ['crl']), m('pkcs7', 'Set of certificates', ['p7b', 'p7c', 'spc', 'p7r']), m('cms-signed', 'Signed message', ['p7m', 'p7s']), m('cms-enveloped', 'Encrypted message', ['p7m', 'p7e', 'cms']), m('pkcs12', 'Certificate with its key', ['p12', 'pfx']),
  m('private-key', 'Private key', ['key', 'pem', 'p8', 'pk8']), m('public-key', 'Public key', ['pub', 'pem']), m('dh-params', 'Key exchange numbers', ['pem', 'dh']), m('ocsp', 'Certificate check', ['ors', 'ocsp']), m('timestamp', 'Trusted timestamp', ['tsr', 'tst', 'tsd']), m('cat', 'Windows security catalog', ['cat']), m('asn1', 'ASN.1 data', ['der', 'asn1', 'ber']),
  m('ssh-public', 'SSH public key', ['pub'], { names: ['id_rsa.pub', 'id_ed25519.pub', 'id_ecdsa.pub'] }), m('ssh-private', 'SSH private key', [], { names: ['id_rsa', 'id_ed25519', 'id_ecdsa', 'id_dsa'] }), m('ssh-cert', 'SSH certificate', ['pub']), m('known-hosts', 'Known SSH servers', [], { names: ['known_hosts', 'known_hosts.old', 'ssh_known_hosts'] }), m('authorized-keys', 'Allowed SSH keys', [], { names: ['authorized_keys', 'authorized_keys2'] }), m('ppk', 'PuTTY key', ['ppk']), m('ssh-signature', 'SSH signature', ['sig']),
  m('pgp-public', 'PGP public key', ['asc', 'gpg', 'pgp']), m('pgp-private', 'PGP private key', ['asc', 'gpg', 'pgp']), m('pgp-message', 'PGP message', ['gpg', 'pgp', 'asc']), m('pgp-signature', 'PGP signature', ['sig', 'asc', 'sign']), m('pgp-signed', 'Text signed with PGP', ['asc']), m('kbx', 'GnuPG keyring', ['kbx']), m('gpg-agent-key', 'GnuPG private key', ['key']),
  m('jks', 'Java keystore', ['jks', 'keystore', 'truststore', 'ks']), m('jceks', 'Java keystore (JCEKS)', ['jceks', 'jck']), m('bks', 'Android keystore', ['bks']), m('keytab', 'Kerberos keys', ['keytab', 'kt']), m('ccache', 'Kerberos tickets', ['ccache']), m('kdbx', 'KeePass passwords', ['kdbx'], { sniff: undefined, magic: [{ is: '03 D9 A2 9A 67 FB 4B B5' }, { is: '03 D9 A2 9A 66 FB 4B B5' }] }), m('kdb', 'KeePass 1 passwords', ['kdb'], { sniff: undefined, magic: [{ is: '03 D9 A2 9A 65 FB 4B B5' }] }), m('keychain', 'Mac keychain', ['keychain', 'keychain-db'], { sniff: undefined, magic: [{ is: "'kych" }] }),
  m('age', 'File locked with age', ['age']), m('age-key', 'Key for age', ['agekey', 'key']), m('ansible-vault', 'Ansible vault', ['vault']), m('openssl-enc', 'File locked with OpenSSL', ['enc'], { sniff: undefined, magic: [{ is: "'Salted__" }] }), m('luks', 'Locked Linux disk', ['luks', 'img'], { sniff: undefined, magic: [{ is: "'LUKS\xba\xbe" }] }), m('minisign', 'Minisign signature or key', ['minisig', 'pub', 'key']), m('signify', 'Signify signature or key', ['sig', 'pub', 'sec']),
  m('jwt', 'Web token', ['jwt', 'token']), m('jwks', 'Web keys', ['jwk', 'jwks']), m('sigstore', 'Sigstore signature', ['sigstore', 'sigstore.json']), m('attestation', 'Build attestation', ['intoto.jsonl', 'intoto', 'att']), m('eth-keystore', 'Ethereum wallet', []), m('electrum', 'Electrum wallet', ['wallet']), m('bitcoin-wallet', 'Bitcoin wallet', ['wallet'], { names: ['wallet.dat'] }), m('google-key', 'Google app credentials', []), m('verifiable-credential', 'Verifiable credential', ['jsonld', 'vc'], { group: 'document' }),
  m('otpauth', 'One-time code setup', ['otpauth']), m('aegis', 'Aegis one-time codes', []), m('twofas', '2FAS one-time codes', ['2fas']), m('onepif', '1Password export (1pif)', ['1pif']), m('onepux', '1Password export', ['1pux']), m('bitwarden', 'Bitwarden export', []), m('password-list', 'Exported passwords', []),
  m('ovpn', 'OpenVPN connection', ['ovpn']), m('wireguard', 'WireGuard connection', ['wg']), m('nm-connection', 'Linux network connection', ['nmconnection']), m('wlan-profile', 'Windows Wi-Fi network', []), m('mobileconfig', 'Apple configuration profile', ['mobileconfig']), m('mobileprovision', 'App provisioning profile', ['mobileprovision', 'provisionprofile']), m('netrc', 'Saved logins (netrc)', ['netrc'], { names: ['.netrc', '_netrc', '.authinfo'] }), m('aws-credentials', 'AWS credentials', [], { names: ['credentials'] }), m('htpasswd', 'Web server users', ['htpasswd'], { names: ['.htpasswd', 'htpasswd'] }), m('key-log', 'TLS key log', ['keylog']),
  m('pkpass', 'Wallet pass', ['pkpass'], { group: 'document' }), m('pkpasses', 'Wallet passes', ['pkpasses'], { group: 'document' }), m('espass', 'esPass ticket', ['espass'], { group: 'document' }), m('esim', 'eSIM activation code', ['lpa', 'esim']), m('covid-certificate', 'EU Covid certificate', ['hc1'], { group: 'medical' }), m('smart-health-card', 'SMART Health Card', ['smart-health-card'], { group: 'medical' }), m('asice', 'Signed documents (ASiC)', ['asice', 'asics', 'sce', 'scs', 'bdoc'], { group: 'document' }),
  m('tor-key', 'Tor onion service key', [], { sniff: undefined, magic: [{ is: "'== ed25519v1-" }], names: ['hs_ed25519_public_key', 'hs_ed25519_secret_key'] }), m('snk', '.NET strong name key', ['snk']), m('pvk', 'Windows private key', ['pvk'], { sniff: undefined, magic: [{ is: '1E F1 B5 B0' }] }),
] satisfies Meta[];
