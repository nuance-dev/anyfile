import type { Bytes, Meta } from '../../core/types.ts';
const at = (h: Bytes, p: number, s: string) => { for (let i = 0; i < s.length; i++) if (h[p + i] !== s.charCodeAt(i)) return false; return true; };
/** The same bytes are asked for by many types here: read them once. */
const memo = <A extends number[]>(f: (h: Bytes, ...a: A) => string) => { let last: Bytes | null = null, said: Record<string, string> = {}; return (h: Bytes, ...a: A) => { if (h !== last) { last = h; said = {}; } return said[a.join()] ??= f(h, ...a); }; };
const str = memo((h: Bytes, n = 4096) => { let s = ''; for (let i = 0; i < Math.min(n, h.length); i += 2048) s += String.fromCharCode(...h.subarray(i, Math.min(i + 2048, n))); return s; });
const pk = (h: Bytes) => h[0] === 0x50 && h[1] === 0x4b && h[2] === 3 && h[3] === 4, gz = (h: Bytes) => h[0] === 0x1f && h[1] === 0x8b, zst = (h: Bytes) => h[0] === 0x28 && h[1] === 0xb5 && h[2] === 0x2f && h[3] === 0xfd, xz = (h: Bytes) => h[0] === 0xfd && h[1] === 0x37 && h[2] === 0x7a, bz = (h: Bytes) => at(h, 0, 'BZh'), squeezed = (h: Bytes) => gz(h) || zst(h) || xz(h) || bz(h);
/** The names at the front of a ZIP, as far as the first 64 KB go. */
const names = (h: Bytes) => { const o: string[] = []; if (!pk(h)) return o; for (let i = 0; i + 30 < h.length && o.length < 400; i++) { if (h[i] !== 0x50 || h[i + 1] !== 0x4b || h[i + 2] !== 3 || h[i + 3] !== 4) continue; const n = h[i + 26] | h[i + 27] << 8; if (n && n < 400) { let s = ''; for (let k = 0; k < n; k++) s += String.fromCharCode(h[i + 30 + k]); o.push(s); const z = (h[i + 18] | h[i + 19] << 8 | h[i + 20] << 16) + (h[i + 28] | h[i + 29] << 8); i += 29 + n + (h[i + 6] & 8 ? 0 : z); } } return o; };
const has = (h: Bytes, r: RegExp) => names(h).some(n => r.test(n));
/** The names at the front of a tar. */
const tar = (h: Bytes) => { const o: string[] = []; if (h.length < 512 || !h[0]) return o; let sum = 0; for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i]; if (parseInt(str(h.subarray(148, 156)).replace(/\0/g, ' ').trim(), 8) !== sum) return o; let p = 0; while (p + 512 <= h.length && h[p] && o.length < 200) { let s = ''; for (let i = p; i < p + 100 && h[i]; i++) s += String.fromCharCode(h[i]); let n = 0; for (let i = p + 124; i < p + 136; i++) if (h[i] >= 48 && h[i] < 56) n = n * 8 + h[i] - 48; o.push(s); p += 512 + Math.ceil(n / 512) * 512; } return o; };
const inTar = (h: Bytes, r: RegExp) => tar(h).some(n => r.test(n));
const m = (id: string, name: string, ext: string[], x: Partial<Meta> = {}): Meta => ({ id, name, ext, group: 'system', ...x });
/* A little extra weight where a plain archive would score the same. */
const ustar = [{ at: 257, is: "'ustar" }], hsqs = [{ is: "'hsqs" }];
export default [
  m('apk', 'Android app', ['apk'], { sniff: (h, n) => pk(h) && !/\.(aab|apks|xapk|apkm|aar|jar)$/i.test(n) && (has(h, /^(AndroidManifest\.xml|classes\.dex|META-INF\/com\/android\/)/) || /\.apk$/i.test(n)) }),
  m('aab', 'Android app bundle', ['aab'], { sniff: (h, n) => pk(h) && /\.aab$/i.test(n) || has(h, /^(BundleConfig\.pb|base\/manifest\/)/) }),
  m('apks', 'Android app set', ['apks'], { sniff: h => has(h, /^(toc\.pb|splits\/|standalones\/)/) }),
  m('xapk', 'Android app with its data', ['xapk', 'apkm'], { sniff: (h, n) => pk(h) && /\.(xapk|apkm)$/i.test(n) }),
  m('ipa', 'iPhone app', ['ipa', 'tipa'], { sniff: h => has(h, /^Payload\//) }),
  m('mac-app', 'Mac app', ['app.zip', 'app'], { sniff: h => has(h, /^([^/]+\/)?[^/]+\.app\/Contents\//) }),
  m('dmg', 'Mac disk image', ['dmg', 'smi'], { group: 'disk', magic: [{ is: "'encrcdsa" }], sniff: (_, n) => /\.dmg$/i.test(n) }),
  m('mac-pkg', 'Mac installer', ['pkg', 'mpkg'], { magic: [{ is: "'xar!" }] }),
  m('xar-archive', 'XAR archive', ['xar', 'xip', 'safariextz'], { group: 'archive', magic: [{ is: "'xar!" }] }),
  m('msi', 'Windows installer', ['msi', 'msm'], { sniff: (h, n) => h[0] === 0xd0 && h[1] === 0xcf && /\.ms[im]$/i.test(n) }),
  m('msix', 'Windows app', ['msix', 'appx', 'emsix', 'eappx'], { sniff: (h, n) => pk(h) && (/\.(msix|appx)$/i.test(n) || has(h, /^AppxManifest\.xml$/)) }),
  m('msixbundle', 'Windows app bundle', ['msixbundle', 'appxbundle'], { sniff: (h, n) => pk(h) && /\.(msix|appx)bundle$/i.test(n) }),
  m('msu', 'Windows update', ['msu'], { sniff: (h, n) => at(h, 0, 'MSCF') && /\.msu$/i.test(n) }),
  m('appinstaller', 'Windows app link', ['appinstaller'], { sniff: h => /<AppInstaller\s/.test(str(h)) }),
  m('clickonce', 'ClickOnce app', ['application'], { sniff: h => { const s = str(h, 8192); return /urn:schemas-microsoft-com:asm\.v/.test(s) && /<deployment[\s>]/.test(s); } }),
  m('adobe-air', 'Adobe AIR app', ['air'], { sniff: (h, n) => pk(h) && (/\.air$/i.test(n) || has(h, /^META-INF\/AIR\//)) }),
  m('deb', 'Debian package', ['deb', 'udeb', 'ddeb'], { magic: [{ is: "'!<arch>\ndebian-binary" }] }),
  m('rpm', 'RPM package', ['rpm', 'srpm', 'src.rpm'], { magic: [{ is: 'ED AB EE DB' }] }),
  m('alpine-apk', 'Alpine package', ['apk'], { sniff: (h, n) => gz(h) && /\.apk$/i.test(n) }),
  m('alpine-apk3', 'Alpine package, third version', ['apk'], { magic: [{ is: "'ADBd" }, { is: "'ADBc" }, { is: "'ADB.pckg" }] }),
  m('arch-package', 'Arch Linux package', ['pkg.tar.zst', 'pkg.tar.xz', 'pkg.tar.gz', 'pkg.tar'], { sniff: (h, n) => /\.pkg\.tar(\.\w+)?$/i.test(n) && (squeezed(h) || inTar(h, /^\.PKGINFO$/)) }),
  m('xbps', 'Void Linux package', ['xbps'], { sniff: (h, n) => squeezed(h) && /\.xbps$/i.test(n) }),
  m('ipk', 'OpenWrt package', ['ipk', 'opk'], { sniff: (h, n) => /\.(ipk|opk)$/i.test(n) && (gz(h) || at(h, 0, '!<arch>\n')) }),
  m('eopkg', 'Solus package', ['eopkg', 'pisi'], { sniff: h => has(h, /^metadata\.xml$/) && has(h, /^(files\.xml|install\.tar)/) }),
  m('slackware', 'Slackware package', ['txz', 'tgz', 'tbz', 'tlz'], { magic: [{ is: 'FD 37 7A' }, { is: '1F 8B' }], sniff: (h, n) => squeezed(h) && /-(x86_64|i[3456]86|noarch|arm\w*|aarch64|fw)-\d+\w*\.t[xgbl]z$/i.test(n) }),
  m('puppy-pet', 'Puppy Linux package', ['pet'], { sniff: (h, n) => (gz(h) || xz(h)) && /\.pet$/i.test(n) }),
  m('gentoo-gpkg', 'Gentoo package', ['gpkg.tar'], { sniff: h => inTar(h, /^[^/]+\/gpkg-1$/) }),
  m('tcz', 'Tiny Core extension', ['tcz'], { magic: hsqs }),
  m('snap', 'Snap', ['snap'], { magic: hsqs }),
  m('appimage', 'AppImage', ['appimage'], { sniff: (h, n) => at(h, 1, 'ELF') && (at(h, 8, 'AI') || /\.appimage$/i.test(n)) }),
  m('flatpak', 'Flatpak', ['flatpak'], { sniff: (_, n) => /\.flatpak$/i.test(n) }),
  m('flatpakref', 'Flatpak app link', ['flatpakref'], { sniff: h => at(h, 0, '[Flatpak Ref]') }),
  m('flatpakrepo', 'Flatpak store link', ['flatpakrepo'], { sniff: h => at(h, 0, '[Flatpak Repo]') }),
  m('conda', 'Conda package', ['conda'], { sniff: h => has(h, /^(metadata\.json|(pkg|info)-.*\.tar\.zst)$/) && has(h, /\.tar\.zst$/) }),
  m('conda-old', 'Conda package, first version', ['tar.bz2'], { magic: [{ is: '42 5A 68' }], sniff: (h, n) => bz(h) && /-[^-]+-([a-z]\w*_)?\d+\.tar\.bz2$/i.test(n) }),
  m('homebrew-bottle', 'Homebrew bottle', ['bottle.tar.gz'], { sniff: (h, n) => gz(h) && /\.bottle(\.\d+)?\.tar\.gz$/i.test(n) }),
  m('openbsd-package', 'OpenBSD package', ['tgz'], { magic: [{ is: '1F 8B 08 10' }], sniff: h => gz(h) && !!(h[3] & 16) && /untrusted comment: /.test(str(h, 200)) }),
  m('netbsd-package', 'NetBSD package', ['tgz'], { sniff: (h, n) => squeezed(h) && /-\d[\w.]*nb\d+\.tgz$/i.test(n) }),
  m('freebsd-package', 'FreeBSD package', ['pkg'], { sniff: (h, n) => (zst(h) || xz(h)) && /\.pkg$/i.test(n) }),
  m('haiku-package', 'Haiku package', ['hpkg'], { magic: [{ is: "'hpkg" }] }),
  m('solaris-package', 'Solaris package', ['pkg'], { magic: [{ is: "'# PaCkAgE DaTaStReAm" }] }),
  m('makeself', 'Self-unpacking installer', ['run', 'sh'], { sniff: h => at(h, 0, '#!') && /generated using Makeself/.test(str(h, 1024)) }),
  m('synology-spk', 'Synology package', ['spk'], { magic: ustar, sniff: (h, n) => inTar(h, /^(\.\/)?INFO$/) && (inTar(h, /^(\.\/)?package\.tgz$/) || /\.spk$/i.test(n)) }),
  m('docker-image', 'Docker image', ['tar', 'docker'], { magic: ustar, sniff: h => inTar(h, /^[\da-f]{64}(\.json|\/(VERSION|json|layer\.tar)?)$/) || inTar(h, /^manifest\.json$/) && inTar(h, /^(repositories|blobs\/|[\da-f]{64})/) }),
  m('oci-image', 'Container image', ['oci', 'oci.tar'], { magic: ustar, sniff: h => inTar(h, /^oci-layout$/) && !inTar(h, /^manifest\.json$/) }),
  m('vagrant-box', 'Vagrant box', ['box'], { sniff: (h, n) => /\.box$/i.test(n) && (gz(h) || inTar(h, /^(\.\/)?(metadata\.json|Vagrantfile|box\.ovf)$/)) }),
  m('ova', 'Virtual machine', ['ova'], { group: 'disk', sniff: h => /\.ovf$/i.test(tar(h)[0] ?? '') }),
  m('ovf', 'Virtual machine description', ['ovf'], { group: 'disk', sniff: h => /<(\w+:)?Envelope\s[^>]*schemas\.dmtf\.org\/ovf/.test(str(h)) || /<(\w+:)?Envelope\s[^>]*vmware\.com\/schema\/ovf/.test(str(h)) }),
  m('harmony-hap', 'HarmonyOS app', ['hap', 'hsp'], { sniff: (h, n) => pk(h) && /\.(hap|hsp)$/i.test(n) }),
  m('tizen-tpk', 'Tizen app', ['tpk'], { sniff: h => has(h, /^tizen-manifest\.xml$/) }),
  m('web-widget', 'Web widget', ['wgt'], { sniff: (h, n) => pk(h) && /\.wgt$/i.test(n) }),
  m('ebuild', 'Gentoo build recipe', ['ebuild', 'eclass'], { group: 'code' }),
  m('pkgbuild', 'Arch Linux build recipe', ['pkgbuild'], { group: 'code', names: ['PKGBUILD'] }),
  m('apkbuild', 'Alpine build recipe', ['apkbuild'], { group: 'code', names: ['APKBUILD'] }),
  m('rpm-spec', 'RPM build recipe', ['spec'], { group: 'code', sniff: h => { const s = str(h); return /^Name:\s*\S/mi.test(s) && /^(Version|Release|Summary):\s*\S/mi.test(s) && /^%(description|prep|build|install|define|global)/m.test(str(h, 65536)); } }),
] satisfies Meta[];
