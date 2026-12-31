import type { Input, Open, Opened } from '../../core/types.ts';
import { decodeText, Zip } from '../../core/bytes.ts';
import { imageOf } from './icons.ts';
import { bytes, list, tell, text } from './say.ts';
import { zipVol, type Vol } from './vol.ts';

async function phone(id: string, input: Input): Promise<Opened> {
  const A = await import('./android.ts'), z = new Zip(input.bytes), vol = zipVol(z); let base = '', from = z, note: [string, string | number | undefined][] = [], extra: Vol | null = null;
  if (id === 'apks' || id === 'xapk') {
    // The app proper is one of the packages inside.
    const inner = z.list().filter(e => /\.apk$/i.test(e.path)), info = z.has('manifest.json') ? JSON.parse(await z.text('manifest.json')) : z.has('info.json') ? JSON.parse(await z.text('info.json')) : {}, main = inner.find(e => e.path === `${info.package_name}.apk`) ?? inner.find(e => /(^|\/)base(-master)?\.apk$/.test(e.path)) ?? inner.sort((a, b) => b.size - a.size)[0]; if (!main) throw new Error('There is no app in this file.'); from = new Zip(await z.read(main.path)); note = [['Parts', inner.length], ['Extra data', bytes(z.list().filter(e => /\.obb$/i.test(e.path)).reduce((a, e) => a + e.size, 0))]]; extra = vol;
  }
  const aab = id === 'aab', tree = aab ? A.pxml : A.axml; if (aab) base = 'base/'; const mp = aab ? 'base/manifest/AndroidManifest.xml' : 'AndroidManifest.xml'; if (!from.has(mp)) throw new Error('There is no app in this file.');
  const raw = await from.read(mp), man = raw[0] === 0x3c || raw[0] === 0xef ? (await import('../../core/bytes.ts')).Xml.parse(decodeText(raw)) : tree(raw), rp = aab ? 'base/resources.pb' : 'resources.arsc'; let res = new A.Res(); if (from.has(rp)) try { res = (aab ? A.Res.bundle : A.Res.table)(await from.read(rp)); } catch { /* names stay as numbers */ }
  const m = man.find('manifest'); if (!m) throw new Error('This app is damaged.'); const app = m.one('application'), a = (x: typeof m | undefined, k: string) => { const v = x?.attr[`android:${k}`]; const g = res.get(v); return g && !/^@0x/.test(g) ? g : ''; }, sdk = m.one('uses-sdk'), pack = m.attr.package ?? '', main = m.all('activity').find(x => x.all('category').some(c => /LAUNCHER/.test(c.attr['android:name'] ?? '')));
  const may = [...new Set([...m.of('uses-permission'), ...m.of('uses-permission-sdk-23')].map(p => A.may(p.attr['android:name'] ?? '', pack)).filter(Boolean))], get = async (p: string) => from.has(base + p) ? from.read(base + p) : null, icon = (await A.icon(app?.attr['android:icon'], res, get, tree)) ?? await A.icon(app?.attr['android:roundIcon'] ?? main?.attr['android:icon'], res, get, tree) ?? (z.has('icon.png') ? imageOf(await z.read('icon.png')) : undefined), chips = [...new Set(from.list().map(e => /(?:^|\/)lib\/([^/]+)\//.exec(e.path)?.[1]).filter((x): x is string => !!x))], v = extra ?? vol;
  // Compiled XML is shown as it was written.
  for (const f of v.files.values()) if (!extra && /\.xml$/.test(f.path) && f.get) { const g = f.get; f.size = undefined; f.get = async () => { const b = await g(); try { return b[0] === 3 && !b[1] || aab && b[0] !== 0x3c ? new TextEncoder().encode(A.source(tree(b), res)) : b; } catch { return b; } }; }
  return tell({ title: a(app, 'label') || a(main, 'label') || pack.split('.').pop()! || input.name, icon, vol: v, lines: [['Version', a(m, 'versionName')], ['Needs', (s => s && `${s} or later`)(A.release(a(sdk, 'minSdkVersion')))], ...note, ['Takes up', bytes(v.total || input.bytes.length)], ['May', may.join('\n')]], facts: { Identifier: pack, Build: a(m, 'versionCode'), 'Made for': A.release(a(sdk, 'targetSdkVersion')), Chips: list(chips), 'Test build': a(app, 'debuggable') === 'true' ? 'Yes' : undefined }, also: [{ name: 'Manifest', view: text(A.source(man, res), 'xml') }] });
}

const route: Open = async (id, input) => {
  switch (id) {
    case 'apk': case 'aab': case 'apks': case 'xapk': return phone(id, input);
    case 'ipa': case 'mac-app': case 'dmg': case 'mac-pkg': case 'xar-archive': { const a = await import('./apple.ts'); return id === 'ipa' ? a.ipa(input) : id === 'mac-app' ? a.appZip(input) : id === 'dmg' ? a.dmg(input) : id === 'mac-pkg' ? a.pkg(input) : a.xarFile(input); }
    case 'msi': case 'msix': case 'msixbundle': case 'msu': case 'appinstaller': case 'clickonce': case 'adobe-air': { const w = await import('./windows.ts'); return id === 'msi' ? w.msi(input) : id === 'msix' || id === 'msixbundle' ? w.msix(id, input) : id === 'msu' ? w.msu(input) : id === 'appinstaller' ? w.appinstaller(input) : id === 'clickonce' ? w.clickonce(input) : w.air(input); }
    case 'docker-image': case 'oci-image': case 'vagrant-box': case 'ova': case 'ovf': case 'harmony-hap': case 'tizen-tpk': case 'web-widget': { const c = await import('./containers.ts'); return id === 'docker-image' || id === 'oci-image' ? c.container(input) : id === 'vagrant-box' ? c.box(input) : id === 'ova' ? c.ova(input) : id === 'ovf' ? c.ovf(input) : id === 'harmony-hap' ? c.hap(input) : c.tizen(input); }
    case 'flatpak': return (await import('./flatpak.ts')).flatpak(input);
    case 'ebuild': case 'pkgbuild': case 'apkbuild': case 'rpm-spec': if (id === 'rpm-spec' && !/^(Name:|%\w+)/m.test(decodeText(input.bytes))) throw new Error('This is another kind of recipe'); return { view: text(decodeText(input.bytes), id === 'rpm-spec' ? 'shellscript' : 'bash') };
  }
  const l = await import('./linux.ts'), by: Record<string, (i: Input) => Promise<Opened> | Opened> = { deb: l.deb, rpm: l.rpm, 'alpine-apk': l.alpine, 'alpine-apk3': l.adb, 'arch-package': l.pacman, xbps: l.xbps, ipk: l.ipk, eopkg: l.eopkg, slackware: l.slackware, 'puppy-pet': l.pet, 'gentoo-gpkg': l.gpkg, tcz: l.tcz, snap: l.snap, appimage: l.appimage, flatpakref: l.flatpakref, flatpakrepo: l.flatpakref, conda: l.conda, 'conda-old': l.condaOld, 'homebrew-bottle': l.bottle, 'openbsd-package': l.bsd, 'netbsd-package': l.bsd, 'freebsd-package': l.freebsd, 'haiku-package': l.hpkg, 'solaris-package': l.solaris, makeself: l.makeself, 'synology-spk': l.synology };
  const f = by[id]; if (!f) throw new Error('This kind of package is not supported.'); return f(input);
};
/** What the unpackers throw is not always a sentence. */
const plain = async <T>(f: () => Promise<T>): Promise<T> => { try { return await f(); } catch (e) { const m = e instanceof Error ? e.message : ''; if (/^[A-Z][^\n]*\.$/.test(m) && (e as Error).name === 'Error' || /import|fetch/i.test(m)) throw e; throw new Error('This file is damaged or cut short.'); } };
const open: Open = async (id, input) => { const o = await plain(async () => route(id, input)), read = o.read; return read ? { ...o, read: p => plain(async () => read(p)) } : o; };
export default open;
