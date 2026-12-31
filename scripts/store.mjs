// The Windows app as a package for the Microsoft Store: node scripts/store.mjs <muestro.exe> <x64|arm64> <folder>
// makeappx then packs the folder. The Store signs it, so the name and publisher are the ones the Store gave out (STORE_NAME, STORE_PUBLISHER).
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
const [exe, arch, to] = process.argv.slice(2), F = 'src/formats', version = JSON.parse(readFileSync('package.json', 'utf8')).version;
const id = process.env.STORE_NAME || 'Nuanced.Muestro', publisher = process.env.STORE_PUBLISHER || 'CN=Muestro test';
const metas = (await Promise.all(readdirSync(F).filter(f => existsSync(`${F}/${f}/meta.ts`)).map(f => import(`../${F}/${f}/meta.ts`)))).flatMap(m => m.default);
// Things Windows starts or trusts by their ending. It keeps some more for itself, and passes over those in silence.
const own = new Set('accountpicture-ms application appref-ms appx bat cer chm cmd com cpl crt dll drv exe fon gadget hlp hta inf jse lnk msc msi msp mst ocx pif ps1 psm1 reg scf scr settingcontent-ms shb shs sys ttf url vbe vbs ws wsc wsf wsh'.split(' '));
const ends = [...new Set(metas.flatMap(m => m.ext).map(e => e.toLowerCase().split('.').pop()))].filter(e => /^[a-z0-9][a-z0-9_+$-]*$/.test(e) && e.length < 64 && !own.has(e)).sort();
// one association holds a thousand endings and no more
const safe = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
mkdirSync(`${to}/Assets`, { recursive: true }); cpSync('src-tauri/windows/store', `${to}/Assets`, { recursive: true }); copyFileSync(exe, `${to}/muestro.exe`);
writeFileSync(`${to}/AppxManifest.xml`, `<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10" xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities" IgnorableNamespaces="uap rescap">
  <Identity Name="${safe(id)}" Publisher="${safe(publisher)}" Version="${version}.0" ProcessorArchitecture="${arch}" />
  <Properties>
    <DisplayName>Muestro</DisplayName>
    <PublisherDisplayName>Nuanced</PublisherDisplayName>
    <Logo>Assets\\StoreLogo.png</Logo>
  </Properties>
  <Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.17763.0" MaxVersionTested="10.0.26100.0" /></Dependencies>
  <Resources><Resource Language="en-us" /></Resources>
  <Applications>
    <Application Id="Muestro" Executable="muestro.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="Muestro" Description="Opens any file." BackgroundColor="transparent" Square150x150Logo="Assets\\Square150x150Logo.png" Square44x44Logo="Assets\\Square44x44Logo.png" />
      <Extensions>
${Array.from({ length: Math.ceil(ends.length / 1000) }, (_, i) => `        <uap:Extension Category="windows.fileTypeAssociation">
          <uap:FileTypeAssociation Name="file${i || ''}">
            <uap:DisplayName>File</uap:DisplayName>
            <uap:SupportedFileTypes>
${ends.slice(i * 1000, i * 1000 + 1000).map(e => `              <uap:FileType>.${safe(e)}</uap:FileType>`).join('\n')}
            </uap:SupportedFileTypes>
          </uap:FileTypeAssociation>
        </uap:Extension>`).join('\n')}
      </Extensions>
    </Application>
  </Applications>
  <Capabilities><rescap:Capability Name="runFullTrust" /></Capabilities>
</Package>
`);
console.log(`${id} ${version} ${arch}: ${ends.length} endings`);
